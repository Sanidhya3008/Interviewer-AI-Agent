"""
ModelClient with OpenAI + Gemini (google.genai) support.

Gemini integration uses the google.genai client library:
  from google import genai
  client = genai.Client()
  response = client.models.generate_content(model="gemini-2.5-flash", contents="...")

This wrapper:
- Keeps OpenAI support (if openai package is installed and MODEL_PROVIDER=openai)
- Uses google.genai when MODEL_PROVIDER=gemini
- Provides robust extraction of text from Gemini responses
- Implements retry/backoff and logging
- Exposes generate_text(prompt, temperature, max_tokens, json_only=False) which returns dict {"text": str, "raw": <raw response>}
"""

import os
import time
import json
import logging
from typing import List, Dict, Any, Optional
from pathlib import Path
from dotenv import load_dotenv
import requests

# Optional imports (OpenAI may not be installed; genai may not be installed)
try:
    import openai
except Exception:
    openai = None

try:
    import google.generativeai as genai
except Exception:
    genai = None

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


class ModelClientError(Exception):
    pass


class ModelClient:
    def __init__(self):
        # Load .env from repo root if present
        env_path = Path(__file__).resolve().parent.parent / ".env"
        if env_path.exists():
            load_dotenv(dotenv_path=env_path)
            logger.info(f"Loaded .env file from {env_path}")
        else:
            logger.debug(".env not found; relying on environment variables")

        self.provider = os.getenv("MODEL_PROVIDER", "gemini").lower()
        self.openai_api_key = os.getenv("OPENAI_API_KEY")
        self.gemini_api_key = os.getenv("GOOGLE_API_KEY") or os.getenv("GENAI_API_KEY")
        self.openai_model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
        self.gemini_model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

        # Retry/timeouts
        self.timeout = int(os.getenv("LLM_TIMEOUT", "30"))
        self.retries = int(os.getenv("LLM_RETRIES", "2"))

        if self.provider == "openai" and openai is None:
            raise ModelClientError(
                "OpenAI requested but openai Python package is not available. "
                "Install openai or set MODEL_PROVIDER to 'gemini'."
            )

        if self.provider == "openai":
            openai.api_key = self.openai_api_key

        # initialize genai client lazily in _ensure_genai_client if needed
        self._genai_client = None

        logger.info(f"ModelClient configured for provider: {self.provider}, openai_model={self.openai_model}, gemini_model={self.gemini_model}")

    # ---------------- OpenAI call (unchanged) ----------------
    def _call_openai(self, system: str, messages: List[Dict[str, str]], temperature=0.0, max_tokens=512, **kwargs):
        assert openai is not None, "openai library not available"
        payload = {"model": self.openai_model, "messages": messages, "temperature": temperature, "max_tokens": max_tokens}
        payload.update(kwargs or {})

        last_err = None
        for attempt in range(self.retries + 1):
            try:
                start = time.time()
                resp = openai.ChatCompletion.create(**payload, request_timeout=self.timeout)
                elapsed = time.time() - start
                logger.info(f"OpenAI call elapsed {elapsed:.2f}s")
                choice = resp["choices"][0]["message"]["content"]
                usage = resp.get("usage")
                return {"text": choice, "raw": resp, "usage": usage}
            except Exception as e:
                last_err = e
                logger.warning(f"OpenAI call failed (attempt {attempt}): {e}")
                time.sleep(0.5 + attempt * 0.5)

        raise ModelClientError(f"OpenAI call failed after {self.retries} retries: {last_err}")

    # ---------------- Gemini (google.genai) call ----------------
    def _ensure_genai_client(self):
        if self._genai_client:
            return self._genai_client

        if genai is None:
            raise ModelClientError("Gemini provider selected but google.generativeai package is not installed.")

        api_key = self.gemini_api_key
        if not api_key:
            raise ModelClientError("Gemini API key not found. Please set GOOGLE_API_KEY or GENAI_API_KEY in your environment or .env file.")

        try:
            genai.configure(api_key=api_key)
            model = genai.GenerativeModel(self.gemini_model)
            self._genai_client = model
            return model
        except Exception as e:
            raise ModelClientError(f"Failed to initialize Gemini client: {e}")

    def _call_gemini(self, system: str, messages: list[dict[str, str]], temperature=0.0, max_tokens=512, **kwargs):
        """
        Use google.genai.GenerativeModel to call Gemini.
        """
        model = self._ensure_genai_client()

        # Build prompt text from messages if provided
        prompt_text = ""
        if messages:
            parts = []
            for m in messages:
                role = m.get("role", "user")
                content = m.get("content", "")
                parts.append(f"{role.upper()}: {content}")
            prompt_text = "\n".join(parts)
        else:
            prompt_text = system or ""
        
        contents = prompt_text

        try:
            generation_config = genai.types.GenerationConfig(
                temperature=float(temperature),
                max_output_tokens=int(max_tokens),
            )
        except AttributeError: # In case genai.types is not available
            generation_config = {"temperature": float(temperature), "max_output_tokens": int(max_tokens)}


        last_err = None
        for attempt in range(self.retries + 1):
            try:
                start = time.time()
                response = model.generate_content(contents, generation_config=generation_config)
                elapsed = time.time() - start
                logger.info(f"Gemini (genai) call elapsed {elapsed:.2f}s (attempt {attempt})")

                if response.candidates and response.candidates[0].finish_reason.name != "STOP":
                    logger.warning(f"Gemini response finished with reason: {response.candidates[0].finish_reason.name}")
                    if response.candidates[0].finish_reason.name == "RECITATION":
                         return {"text": "", "raw": {}, "usage": None}


                text = response.text
                
                # For now, just return an empty dict for raw, as the response object is not directly serializable
                raw = {}
                usage = None

                return {"text": text, "raw": raw, "usage": usage}
            except Exception as e:
                last_err = e
                logger.warning(f"genai call failed (attempt {attempt}): {e}")
                if attempt < self.retries:
                    time.sleep(0.5 + attempt * 0.5)

        raise ModelClientError(f"Gemini (genai) call failed after {self.retries} retries: {last_err}")

    # ------------ Public chat wrapper ------------
    def chat(self, system: str, user_message: str, temperature=0.0, max_tokens=512, messages: Optional[List[Dict[str, str]]] = None, **kwargs) -> Dict[str, Any]:
        """
        Backwards-compatible chat wrapper. If messages is None, we build messages from system/user.
        """
        if messages is None:
            messages = [{"role": "system", "content": system}, {"role": "user", "content": user_message}]

        if self.provider == "openai":
            return self._call_openai(system, messages, temperature=temperature, max_tokens=max_tokens, **kwargs)
        elif self.provider == "gemini":
            # use genai client
            return self._call_gemini(system, messages, temperature=temperature, max_tokens=max_tokens, **kwargs)
        else:
            raise ModelClientError(f"Unknown MODEL_PROVIDER {self.provider}")

    # ------------ Convenience generate_text with small options ------------
    def generate_text(self, prompt: str, temperature=0.0, max_tokens=512, json_only=False) -> Dict[str, Any]:
        """
        Simple wrapper for lightweight generation. json_only=True hints that the LLM should return JSON-only.
        Returns: {"text": "<raw text>", "raw": <raw response>}
        """
        try:
            # For compatibility with AgentManager, we pass prompt as user_message (system empty)
            return self.chat(system="", user_message=prompt, temperature=temperature, max_tokens=max_tokens)
        except Exception as e:
            logger.exception("generate_text failed")
            raise ModelClientError(str(e))
