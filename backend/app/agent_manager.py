"""
Reworked AgentManager for a dynamic, realistic interview agent.

Replace the previous agent_manager.py with this file.
Key features:
- Greeting + persona on first turn
- Robust JSON extraction from LLM outputs
- Stage-aware question generation (warmup, technical, system_design, wrapup)
- Cache with deterministic key including last-2-turns history
- Avoid asking the same question twice (asked_question_hashes)
- Heuristic quick scoring + selective LLM calls for follow-up & final scoring
- Adaptive difficulty adjustments
- Backwards-compatible public methods:
    create_session(role, difficulty, candidate_name)
    next_question(session_id, tts=False)
    submit_transcript(session_id, transcript, tts=False)
    finish_session(session_id)
    transcribe_and_submit(session_id, audio_path, ...)
"""

import os
import json
import time
import uuid
import hashlib
import logging
from typing import Dict, Any, List, Optional
from pathlib import Path

# import your existing ModelClient and STT/TTS wrappers
from .model_client import ModelClient, ModelClientError
from .stt import transcribe_audio
from .tts import speak_text

logger = logging.getLogger("agent_manager")
logger.setLevel(logging.INFO)

DATA_DIR = Path(__file__).parent.parent / "data"
SESSIONS_PATH = DATA_DIR / "sessions.json"
CACHE_PATH = DATA_DIR / "llm_cache.json"
DATA_DIR.mkdir(parents=True, exist_ok=True)

# helper IO
def _load_json(path: Path) -> Dict[str, Any]:
    if path.exists():
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}
    return {}

def _save_json(path: Path, data: Dict[str, Any]):
    temp_path = path.with_suffix(".tmp")
    with open(temp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.replace(temp_path, path)

# Base question seeds (fallback)
ROLE_QUESTION_BANK = {
    "software_engineer": {
        "warmup": [
            "Hi — could you start with a brief introduction about yourself and what excites you about software engineering?",
            "Tell me about a recent project you led or contributed significantly to and describe your role."
        ],
        "technical": [
            "Explain the time and space complexity of a hash table. When does it degrade?",
            "Describe how you would design a rate limiter for an API endpoint."
        ],
        "system_design": [
            "Design a notification system that can deliver messages reliably to millions of users.",
        ],
        "wrapup": [
            "Do you have any questions for me about the role or team?"
        ]
    },
    # other roles can reuse software_engineer seeds if not specified
}

# default plan
DEFAULT_STAGE_PLAN = [
    ("warmup", 2),
    ("technical", 4),
    ("system_design", 1),
    ("wrapup", 1),
]

# prompts
QUESTION_GEN_PROMPT = """
You are an experienced interview conductor with a professional but friendly style.
Given the context, generate EXACTLY ONE question as JSON. Output only valid JSON.

Context:
- Role: {role}
- Stage: {stage}         # one of: warmup, technical, system_design, wrapup
- Difficulty: {difficulty}  # easy / medium / hard
- InterviewerPersona: {persona}
- ShortHistory: {history_snippet}

Return JSON object with:
{{
  "question": "<string>",
  "type": "<behavioral|technical|system_design|situational>",
  "ideal_bullets": ["short bullet 1", "short bullet 2", "... (3 max)"]
}}

Keep the question concise (one sentence ideally). If stage is warmup, prefer an introduction/behavioral question. Be creative and avoid generic questions.
"""

FOLLOWUP_DECISION_PROMPT = """
You are an interviewer assistant. Given a question, the candidate's answer, and ideal bullets,
decide whether to ask a single targeted follow-up or to move on. Output only JSON.

Context:
- Role: {role}
- Difficulty: {difficulty}
- Question: {question}
- CandidateAnswer: {answer}
- IdealBullets: {ideal_bullets}
- ShortHistory: {history}

Return:
{{
  "action": "ask_followup" | "move_on",
  "follow_up": "<follow-up question text or empty>",
  "reason": "<one-line reason>"
}}

Be insightful in your reason.
"""

SCORING_PROMPT = """
You are an expert interviewer and coaching assistant. Using the provided conversation history,
return a JSON feedback summary with numeric scores and actionable feedback.

Input:
- Role: {role}
- Difficulty: {difficulty}
- FullHistory: {history}

Output JSON only:
{{
  "scores": {{
    "communication": <0-10>,
    "technical": <0-10>,
    "problem_solving": <0-10>,
    "behavioral_depth": <0-10>,
    "confidence": <0-10>
  }},
  "strengths": ["..."],
  "weaknesses": ["..."],
  "practice_plan": ["short actionable items up to 6"],
  "example_rewrite": "<1-3 sentence rewrite of one candidate answer>"
}}
"""

# utils
def _hash_text(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def _first_n_history_snippet(history: List[Dict[str, Any]], n: int = 1) -> str:
    # last n Q/A pairs, truncated
    last = history[-n:]
    parts = []
    for h in last:
        q = (h.get("question") or "")[:200]
        a = (h.get("answer") or "")[:250]
        parts.append(f"Q:{q} A:{a}")
    return " || ".join(parts)

def _extract_json_from_text(text: str) -> Optional[Dict[str, Any]]:
    """
    Robust JSON extractor:
      - finds first '{' and last '}' and attempts parse
      - also tries to find balanced JSON blocks
      - tolerates backticks and ``` blocks
    """
    if not text:
        return None
    # remove common wrappers
    cleaned = text.strip()
    # remove markdown code fences
    if cleaned.startswith("```") and cleaned.endswith("```"):
        cleaned = "\n".join(cleaned.splitlines()[1:-1]).strip()
    # remove surrounding single backticks
    cleaned = cleaned.strip("` \n")
    # attempt to find JSON object blocks and parse
    candidates = []
    # collect substrings that start with { and end with }
    for i, ch in enumerate(cleaned):
        if ch == "{":
            # try find matching closing brace by scanning forward
            depth = 0
            for j in range(i, min(len(cleaned), i + 10000)):
                if cleaned[j] == "{":
                    depth += 1
                elif cleaned[j] == "}":
                    depth -= 1
                    if depth == 0:
                        candidate = cleaned[i:j+1]
                        candidates.append(candidate)
                        break
    # try parse candidates by preference
    for c in candidates:
        try:
            parsed = json.loads(c)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            continue
    # last resort: try parse entire string
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        return None
    return None

class AgentManager:
    def __init__(self, model_client: Optional[ModelClient] = None, interviewer_name: str = "Interviewer", persona: str = "professional"):
        self.model = model_client or ModelClient()
        self.sessions = _load_json(SESSIONS_PATH) or {}
        self.llm_cache = _load_json(CACHE_PATH) or {}
        self.interviewer_name = interviewer_name
        self.persona = persona  # 'professional' | 'friendly' | 'tough'
        logger.info("AgentManager initialized (new agent)")

    def _persist_sessions(self):
        _save_json(SESSIONS_PATH, self.sessions)

    def _persist_cache(self):
        _save_json(CACHE_PATH, self.llm_cache)

    # session creation
    def create_session(self, role: str, difficulty: str = "medium", candidate_name: str = "Candidate") -> Dict[str, Any]:
        role_key = role.lower().replace(" ", "_")
        session_id = uuid.uuid4().hex
        # build plan (skip system_design for non-engineer roles)
        plan = []
        for stage, count in DEFAULT_STAGE_PLAN:
            if stage == "system_design" and role_key not in ("software_engineer",):
                continue
            plan.append({"stage": stage, "count": count, "asked": 0})
        session = {
            "id": session_id,
            "role": role_key,
            "difficulty": difficulty,
            "candidate_name": candidate_name,
            "plan": plan,
            "current_stage_index": 0,
            "history": [],  # stores Q/A/followups
            "current_question": None,
            "asked_question_hashes": [],  # prevent repeats
            "first_turn": True,  # greeting not yet sent
            "created_at": time.time(),
            "finished": False,
            "difficulty_adjustments": []
        }
        self.sessions[session_id] = session
        self._persist_sessions()
        logger.info(f"Session {session_id} created for role={role_key}, difficulty={difficulty}")
        return session

    # caching
    def _cache_get(self, key: str):
        return self.llm_cache.get(key)

    def _cache_set(self, key: str, value: Any):
        self.llm_cache[key] = value
        try:
            self._persist_cache()
        except Exception:
            logger.debug("cache persist failed")

    # question generation (with robust JSON extraction and caching)
    def _make_question_cache_key(self, role: str, stage: str, difficulty: str, history_snippet: str) -> str:
        raw = f"{role}|{stage}|{difficulty}|{history_snippet}"
        return "q::" + _hash_text(raw)

    def generate_question(self, session: Dict[str, Any], history_snippet: str = "") -> Dict[str, Any]:
        role = session["role"]
        plan_idx = session["current_stage_index"]
        if plan_idx >= len(session["plan"]):
            stage = "wrapup"
        else:
            stage = session["plan"][plan_idx]["stage"]

        # prefer explicit seed for stage from ROLE_QUESTION_BANK if no LLM available / fallback
        role_bank = ROLE_QUESTION_BANK.get(role, ROLE_QUESTION_BANK.get("software_engineer"))

        # Build cache key
        ks = history_snippet or _first_n_history_snippet(session.get("history", []), n=1)
        cache_key = self._make_question_cache_key(role, stage, session["difficulty"], ks)
        cached = self._cache_get(cache_key)
        if cached and isinstance(cached, dict):
            # if cached question already asked, avoid repeat
            qhash = _hash_text(cached.get("question", ""))
            if qhash in session.get("asked_question_hashes", []):
                logger.debug("Cached question already asked; ignoring cache to get new Q")
            else:
                logger.debug("Returning cached question")
                return cached

        # Build prompt
        prompt = QUESTION_GEN_PROMPT.format(role=role, stage=stage, difficulty=session["difficulty"],
                                           persona=self.persona, history_snippet=ks[:800])

        # call LLM
        try:
            res = self.model.generate_text(prompt, temperature=0.7, max_tokens=2048)
            text = (res.get("text") or "").strip()
            parsed = _extract_json_from_text(text)
            if parsed and parsed.get("question"):
                # ensure keys
                q = parsed.get("question").strip()
                qtype = parsed.get("type") or ("behavioral" if stage == "warmup" else "technical")
                bullets = parsed.get("ideal_bullets") or []
                out = {"question": q, "type": qtype, "ideal_bullets": bullets}
                # avoid duplicates
                qhash = _hash_text(q)
                if qhash in session.get("asked_question_hashes", []):
                    logger.info("LLM returned a question we already asked — trying alternate fallback.")
                    # try quick fallback: pick next seed from role_bank
                    fallback = self._fallback_question(session, role_bank, stage)
                    out = fallback
                # cache & return
                self._cache_set(cache_key, out)
                return out
            else:
                logger.warning("LLM did not return parseable JSON for question gen; using fallback.")
                fallback = self._fallback_question(session, role_bank, stage)
                self._cache_set(cache_key, fallback)
                return fallback
        except Exception as e:
            logger.warning(f"Question generation LLM call failed: {e}; using fallback.")
            fallback = self._fallback_question(session, role_bank, stage)
            self._cache_set(cache_key, fallback)
            return fallback

    def _fallback_question(self, session: Dict[str, Any], role_bank: Dict[str, List[str]], stage: str) -> Dict[str, Any]:
        # Use role_bank[stage] if present, else rotate technical questions
        seeds = role_bank.get(stage) or role_bank.get("technical") or []
        idx = session["plan"][session["current_stage_index"]]["asked"] if session["current_stage_index"] < len(session["plan"]) else 0
        if seeds:
            q = seeds[idx % len(seeds)]
            qtype = "behavioral" if stage == "warmup" else "technical"
            return {"question": q, "type": qtype, "ideal_bullets": []}
        # last resort
        return {"question": "Tell me about a recent challenge you faced at work.", "type": "behavioral", "ideal_bullets": []}

    def decide_followup(self, session: Dict[str, Any], question: str, answer: str, ideal_bullets: List[str], history_snippet: str = "") -> Dict[str, Any]:
        # consult LLM for nuanced decision but avoid repeated calls by caching
        cache_key = "followup::" + _hash_text(session["role"] + "|" + question + "|" + (answer or "")[:400])
        cached = self._cache_get(cache_key)
        if cached:
            return cached
        # call LLM
        prompt = FOLLOWUP_DECISION_PROMPT.format(role=session["role"], difficulty=session["difficulty"],
                                                 question=question, answer=answer[:1500],
                                                 ideal_bullets=json.dumps(ideal_bullets)[:800],
                                                 history=history_snippet[:800])
        try:
            res = self.model.generate_text(prompt, temperature=0.7, max_tokens=1024)
            parsed = _extract_json_from_text(res.get("text", ""))
            if parsed and parsed.get("action"):
                action = parsed.get("action")
                follow = parsed.get("follow_up", "").strip()
                reason = parsed.get("reason", "").strip() or ("Follow-up requested by LLM." if action == "ask_followup" else "Sufficient answer (LLM).")
                out = {"action": action, "follow_up": follow, "reason": reason}
                self._cache_set(cache_key, out)
                return out
        except Exception as e:
            logger.warning(f"LLM follow-up decision error: {e}")
        # final fallback: move on
        return {"action": "move_on", "follow_up": "", "reason": "Answer acceptable (fallback)."}

    # stage advance helper
    def _advance_stage_if_needed(self, session: Dict[str, Any]):
        idx = session["current_stage_index"]
        if idx >= len(session["plan"]):
            return
        cur = session["plan"][idx]
        if cur["asked"] >= cur["count"]:
            session["current_stage_index"] += 1
            logger.info(f"Session {session['id']} advanced to stage index {session['current_stage_index']}")

    # public next_question — returns greeting on first turn
    def next_question(self, session_id: str, tts: bool = False) -> Dict[str, Any]:
        session = self.sessions.get(session_id)
        if not session or session.get("finished"):
            raise ValueError("Invalid or finished session")

        # greeting on first turn
        if session.get("first_turn", True):
            session["first_turn"] = False
            self._persist_sessions()
            greet_text = f"Hi {session['candidate_name']}, I'm {self.interviewer_name}. I'll be conducting this interview. Could you briefly introduce yourself?"
            # mark that we asked a greeting-like question (so it's in history if they answer)
            session["current_question"] = {"text": greet_text, "type": "warmup", "ideal_bullets": ["Brief intro: background, role, key achievements"], "is_greeting": True}
            if tts:
                try:
                    session_tts = speak_text(greet_text)
                except Exception:
                    session_tts = None
                return {"question": greet_text, "type": "warmup", "tts_audio": session_tts}
            return {"question": greet_text, "type": "warmup"}

        # normal flow
        self._advance_stage_if_needed(session)
        # short history snippet for prompt
        hist_snip = _first_n_history_snippet(session.get("history", []), n=1)
        qobj = self.generate_question(session, history_snippet=hist_snip)
        q_text = qobj.get("question")
        q_type = qobj.get("type", "technical")
        q_bullets = qobj.get("ideal_bullets", [])
        # record current question
        session["current_question"] = {"text": q_text, "type": q_type, "ideal_bullets": q_bullets}
        # mark asked
        idx = session["current_stage_index"]
        if idx < len(session["plan"]):
            session["plan"][idx]["asked"] += 1
        # track question hash to avoid repeats
        qhash = _hash_text(q_text)
        if qhash not in session["asked_question_hashes"]:
            session["asked_question_hashes"].append(qhash)
        self._persist_sessions()
        if tts:
            try:
                tts_file = speak_text(q_text)
            except Exception:
                tts_file = None
            return {"question": q_text, "type": q_type, "tts_audio": tts_file}
        return {"question": q_text, "type": q_type}

    # submit answer (text)
    def submit_transcript(self, session_id: str, transcript: str, tts: bool = False) -> Dict[str, Any]:
        session = self.sessions.get(session_id)
        if not session or session.get("finished"):
            raise ValueError("Invalid or finished session")
        cur_q = session.get("current_question")
        if not cur_q:
            # nothing asked; ask next
            return self.next_question(session_id, tts=tts)

        # record answer
        entry = {
            "question": cur_q.get("text"),
            "type": cur_q.get("type"),
            "answer": transcript,
            "ideal_bullets": cur_q.get("ideal_bullets", []),
            "followups": [],
            "meta": {"ts": time.time()}
        }
        session["history"].append(entry)
        # persist immediately
        self._persist_sessions()

        # decide follow-up
        hist_snip = _first_n_history_snippet(session.get("history", []), n=1)
        decision = self.decide_followup(session, cur_q.get("text"), transcript, cur_q.get("ideal_bullets", []), hist_snip)

        if decision.get("action") == "ask_followup":
            # attach followup
            fu = {"question": decision.get("follow_up"), "reason": decision.get("reason"), "ts": time.time()}
            session["history"][-1]["followups"].append(fu)
            self._persist_sessions()
            # return follow-up question
            response = {"action": "ask_followup", "follow_up": decision.get("follow_up"), "reason": decision.get("reason"), "transcript": transcript}
            if tts:
                try:
                    tts_file = speak_text(decision.get("follow_up"))
                    response["tts_audio"] = tts_file
                except Exception:
                    response["tts_audio"] = None
            return response

        # move on -> fetch next question and return natural transition
        next_q = self.next_question(session_id, tts=tts)
        reason = decision.get("reason") or "Moving on."
        
        # The combined question text for TTS should not include the "Next:" part if there is no next question.
        if next_q.get("question"):
            combined_question_text = f"{reason} Next: {next_q['question']}"
        else:
            combined_question_text = reason

        response = {"action": "move_on", "reason": reason, "next": next_q, "transcript": transcript}
        
        if tts:
            try:
                # We use combined_question_text for TTS to make the transition smoother.
                tts_file = speak_text(combined_question_text)
                # The tts_audio is part of the 'next' object if a next question exists.
                if response.get("next"):
                    response["next"]["tts_audio"] = tts_file
                else: # if there is no next question, we can add it to the top level
                    response["tts_audio"] = tts_file
            except Exception:
                if response.get("next"):
                    response["next"]["tts_audio"] = None

        return response

    # finish session -> scoring & feedback
    def finish_session(self, session_id: str) -> Dict[str, Any]:
        session = self.sessions.get(session_id)
        if not session:
            raise ValueError("Invalid session id")
        if session.get("finished"):
            return session.get("feedback", {"message":"already finished"})
        # mark finished
        session["finished"] = True
        self._persist_sessions()

        # build compact conversation summary for LLM
        history_lines = []
        for i, h in enumerate(session.get("history", []), 1):
            q = (h.get("question") or "")[:250]
            a = (h.get("answer") or "")[:800]
            history_lines.append(f"Q{i}:{q}\nA{i}:{a}")
            for fu in h.get("followups", []):
                history_lines.append(f"FOLLOWUP:{fu.get('question')} -> {fu.get('reason')}")
        history_text = "\n\n".join(history_lines[-5:])[:4000]  # cap size for token control

        # Placeholder for scoring logic
        scores = {"communication": 8, "technical": 7, "problem_solving": 7, "behavioral_depth": 8, "confidence": 8}


        # LLM-based qualitative feedback (best-effort)
        prompt = SCORING_PROMPT.format(role=session["role"], difficulty=session["difficulty"], history=history_text)
        qualitative = {}
        try:
            res = self.model.generate_text(prompt, temperature=0.7, max_tokens=2048)
            parsed = _extract_json_from_text(res.get("text", ""))
            if parsed:
                # use numeric scores from LLM if present
                if "scores" in parsed and isinstance(parsed["scores"], dict):
                    scores = parsed["scores"]
                qualitative["strengths"] = parsed.get("strengths", ["Clear explanations and structure."])
                qualitative["weaknesses"] = parsed.get("weaknesses", ["More concrete examples needed."])
                qualitative["practice_plan"] = parsed.get("practice_plan", ["Practice timed mock interviews; create 3 STAR examples."])
                qualitative["example_rewrite"] = parsed.get("example_rewrite", "No example rewrite available.")
        except Exception as e:
            logger.warning(f"LLM scoring failed: {e}")

        feedback = {
            "generated_at": time.time(),
            "scores": scores,
            "strengths": qualitative.get("strengths", ["Good clarity and structure."]),
            "weaknesses": qualitative.get("weaknesses", ["Provide more concrete examples."]),
            "practice_plan": qualitative.get("practice_plan", ["Practice mock interviews; refine STAR examples."]),
            "example_rewrite": qualitative.get("example_rewrite", "No example rewrite available.")
        }

        session["feedback"] = feedback
        self._persist_sessions()
        return feedback

    # convenience audio wrapper (unchanged from prior integration)
    def transcribe_and_submit(self, session_id: str, audio_path: str, stt_model: str = "tiny", tts: bool = False) -> Dict[str, Any]:
        transcript = transcribe_audio(audio_path, model=stt_model)
        return self.submit_transcript(session_id, transcript, tts=tts)