import os
import shutil
import subprocess
from functools import lru_cache
from pathlib import Path

DATA_DIR = Path(os.environ.get("CLIPPER_DATA_DIR", "./clipper-data")).resolve()
CLIPS_DIR = Path(os.environ.get("CLIPS_DIR", str(DATA_DIR / "clips"))).resolve()
MEDIA_DIR = Path(os.environ.get("MEDIA_DIR", "./media")).resolve()
PORT = int(os.environ.get("CLIPPER_PORT", "8090"))
HOST = os.environ.get("CLIPPER_HOST", "0.0.0.0")
# Shared secret with the ForeverStream server. Every request must carry it.
TOKEN = os.environ.get("CLIPPER_TOKEN", "")
FFMPEG = os.environ.get("FFMPEG_PATH", "ffmpeg")
FFPROBE = os.environ.get("FFPROBE_PATH", "ffprobe")
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "small")
# "auto" prefers OpenH264 (LGPL-friendly) when the FFmpeg build has it, then libx264.
ENCODER = os.environ.get("CLIP_ENCODER", "auto")
# Lower CPU priority for renders so the 24/7 stream keeps its share.
NICE = int(os.environ.get("CLIPPER_NICE", "10"))

for d in (DATA_DIR, CLIPS_DIR):
    d.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def encoders() -> str:
    try:
        return subprocess.run([FFMPEG, "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=30).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def video_encoder_args() -> list[str]:
    choice = ENCODER
    if choice == "auto":
        choice = "libopenh264" if " libopenh264 " in encoders() else "libx264"
    if choice == "libopenh264":
        return ["-c:v", "libopenh264", "-b:v", "6M", "-maxrate", "8M"]
    if choice == "libx264":
        return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21"]
    return ["-c:v", choice, "-b:v", "6M"]


def tool_status() -> dict:
    return {
        "ffmpeg": shutil.which(FFMPEG) is not None,
        "captions": _has_module("faster_whisper"),
        "webcamDetect": _has_module("mediapipe"),
    }


def _has_module(name: str) -> bool:
    try:
        __import__(name)
        return True
    except Exception:
        return False
