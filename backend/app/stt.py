"""
Wrapper for speech-to-text using faster-whisper or whisper.cpp / Whisper (OpenAI's python library) fallback.
Provides:
- transcribe_audio(audio_path, model='tiny', language=None) -> transcript (str)
- Uses VAD trimming (simple silence trim via ffmpeg if available) to reduce unnecessary audio.
"""

import os
import subprocess
import logging
from typing import Optional

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def _trim_silence_with_ffmpeg(in_path: str, out_path: str, silence_threshold_db: int = -40, min_silence_len_ms: int = 300):
    """
    Use ffmpeg to remove long leading/trailing silence. This is optional and reduces transcription time for quiet audio.
    Requires ffmpeg installed on the system.
    """
    try:
        cmd = [
            "ffmpeg", "-y", "-i", in_path,
            "-af", f"silenceremove=start_periods=1:start_silence={min_silence_len_ms/1000}:start_threshold={silence_threshold_db}dB:stop_periods=1:stop_silence={min_silence_len_ms/1000}:stop_threshold={silence_threshold_db}dB",
            out_path
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return out_path
    except Exception as e:
        logger.debug(f"ffmpeg trim failed or ffmpeg not installed: {e}")
        # fallback: return original
        return in_path


def transcribe_audio(audio_path: str, model: str = "tiny", language: Optional[str] = None) -> str:
    """
    Transcribe audio at audio_path to text.
    model: 'tiny'|'base'|'small'|'medium'|'large' etc depending on faster-whisper/whisper availability.
    Returns transcript string.
    """
    # Optionally trim silence for faster transcribing
    try:
        trimmed = audio_path.replace(".wav", ".trimmed.wav").replace(".mp3", ".trimmed.wav")
        trimmed = _trim_silence_with_ffmpeg(audio_path, trimmed)
    except Exception:
        trimmed = audio_path

    # Try faster-whisper first
    try:
        from faster_whisper import WhisperModel
        logger.info("Using faster-whisper for STT")
        # device selection: cpu by default
        device = "cpu"
        model_size = model
        whisper_model = WhisperModel(model_size, device=device, compute_type="int8")
        segments, info = whisper_model.transcribe(trimmed, language=language, beam_size=5)
        transcript = " ".join([segment.text.strip() for segment in segments])
        return transcript
    except Exception as e:
        logger.debug(f"faster-whisper not available or failed: {e}")

    # Fallback to whisper from OpenAI (python package)
    try:
        import whisper
        logger.info("Using whisper (python) for STT fallback")
        w = whisper.load_model(model)
        result = w.transcribe(trimmed)
        return str(result.get("text", "")).strip()
    except Exception as e:
        logger.exception("No STT backend available (faster-whisper or whisper). Install one of them.")
        raise RuntimeError("STT transcription failed: no backend available") from e
