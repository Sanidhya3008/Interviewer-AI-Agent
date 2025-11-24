import os
import uuid
import aiofiles
from fastapi import UploadFile
from pathlib import Path
import logging

logger = logging.getLogger("media")
logger.setLevel(logging.INFO)

BASE_UPLOAD_DIR = Path(__file__).parent.parent / "data" / "uploads"
BASE_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

async def save_upload_file(upload_file: UploadFile, subdir: str = "uploads") -> str:
    """
    Save an uploaded file (FastAPI UploadFile) to disk asynchronously.
    Returns the saved absolute path.
    """
    ext = Path(upload_file.filename).suffix or ".wav"
    dest_dir = BASE_UPLOAD_DIR / subdir
    dest_dir.mkdir(parents=True, exist_ok=True)
    fname = f"{uuid.uuid4().hex}{ext}"
    dest_path = dest_dir / fname

    try:
        async with aiofiles.open(dest_path, "wb") as out_file:
            while True:
                chunk = await upload_file.read(1024*64)
                if not chunk:
                    break
                await out_file.write(chunk)
        logger.info(f"Saved upload to {dest_path.resolve()}")
        return str(dest_path.resolve())
    finally:
        await upload_file.close()
