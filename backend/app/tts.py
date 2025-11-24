"""
Simple TTS wrapper using gTTS (free Google TTS) as default.
- speak_text(text, out_path=None) -> returns filepath to audio (mp3)
- If you prefer Coqui, replace implementation with Coqui TTS call.
"""

import os
import uuid
import logging
from gtts import gTTS
from pathlib import Path

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

TTS_DIR = Path(__file__).parent.parent / "data" / "uploads" # Storing TTS output in data/uploads as per user request
TTS_DIR.mkdir(parents=True, exist_ok=True)


def speak_text(text: str, out_path: str = None, lang: str = "en") -> str:
    """
    Convert text to speech using gTTS. Returns path to mp3 file.
    """
    if out_path is None:
        out_path = TTS_DIR / f"tts_{uuid.uuid4().hex}.mp3"
    
    # Ensure the directory exists. Although we created TTS_DIR, if a specific out_path is provided, its directory might not exist.
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)

    try:
        tts = gTTS(text=text, lang=lang)
        tts.save(str(out_path))
        logger.info(f"TTS generated: {out_path.resolve()}")
        return str(out_path.resolve())
    except Exception as e:
        logger.exception("gTTS failed")
        raise


if __name__ == "__main__":
    # small manual test
    p = speak_text("Hello. This is a test from gTTS.")
    print("Saved to", p)
