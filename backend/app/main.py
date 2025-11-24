# backend/app/main.py
import os
import logging
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from typing import Optional
import uvicorn
import aiofiles

# import your orchestrator and helpers
try:
    from .agent_manager import AgentManager
    from .media import save_upload_file
except Exception as e:
    raise RuntimeError("Failed to import local modules. Ensure agent_manager.py and media.py exist in backend/app.") from e

logger = logging.getLogger("interview_agent")
logger.setLevel(logging.INFO)

app = FastAPI(title="Interview Practice Agent Backend")

# CORS for local dev - adjust origins for production
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Single AgentManager instance for demo (in-memory sessions persisted by AgentManager)
agent = AgentManager()

@app.get("/health")
async def health():
    return {"status": "ok"}

@app.post("/create_session")
async def create_session(role: str = Form(...), difficulty: Optional[str] = Form("medium"), candidate_name: Optional[str] = Form("Candidate")):
    """
    Form-based endpoint to create a session.
    """
    try:
        session = agent.create_session(role=role, difficulty=difficulty, candidate_name=candidate_name)
        return {"ok": True, "session_id": session["id"], "session": session}
    except Exception as e:
        logger.exception("create_session failed")
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/next_question")
async def next_question(session_id: str = Form(...), tts: Optional[bool] = Form(False)):
    """
    Return the next question text and optional tts audio filepath (server-side).
    """
    try:
        res = agent.next_question(session_id, tts=tts)
        return {"ok": True, "result": res}
    except Exception as e:
        logger.exception("next_question failed")
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/submit_answer")
async def submit_answer(session_id: str = Form(...), transcript: str = Form(...), tts: Optional[bool] = Form(False)):
    """
    Submit a text answer (chat fallback).
    """
    try:
        res = agent.submit_transcript(session_id, transcript, tts=tts)
        return {"ok": True, "result": res}
    except Exception as e:
        logger.exception("submit_answer failed")
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/submit_audio")
async def submit_audio(session_id: str = Form(...), file: UploadFile = File(...), stt_model: Optional[str] = Form("tiny"), tts: Optional[bool] = Form(False)):
    """
    Upload audio file; backend saves it, transcribes via stt.py and submits transcript to agent.
    Returns same structure as submit_answer.
    """
    try:
        # save audio to tmp and pass path to AgentManager.transcribe_and_submit
        saved_path = await save_upload_file(file, subdir="uploads")
        result = agent.transcribe_and_submit(session_id=session_id, audio_path=saved_path, stt_model=stt_model, tts=tts)
        return {"ok": True, "result": result}
    except Exception as e:
        logger.exception("submit_audio failed")
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/finish_session")
async def finish_session(session_id: str = Form(...)):
    try:
        feedback = agent.finish_session(session_id)
        return {"ok": True, "feedback": feedback}
    except Exception as e:
        logger.exception("finish_session failed")
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/download_audio")
async def download_audio(path: str):
    """
    Simple helper to download a server-side TTS audio file (returned by next_question / follow-up).
    Use this in frontend to fetch and play audio.
    """
    if not path or not os.path.exists(path):
        raise HTTPException(status_code=404, detail="audio file not found")
    return FileResponse(path, media_type="audio/mpeg", filename=os.path.basename(path))


if __name__ == "__main__":
    port = int(os.getenv("PORT", 8000))
    uvicorn.run("backend.app.main:app", host="0.0.0.0", port=port, reload=True)
