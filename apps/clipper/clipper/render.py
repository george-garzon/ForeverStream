"""Render a moment as a 1080x1920 clip with one FFmpeg pass."""

from __future__ import annotations

import os
import subprocess
import tempfile
from pathlib import Path

from . import captions, config
from .signals import has_audio, probe_size

OUT_W, OUT_H = 1080, 1920
LAYOUTS = {
    "webcam_top": "Webcam on top, stream below",
    "blur_fill": "Full frame on a blurred background",
}


def _even(n: float) -> int:
    return max(2, int(round(n / 2)) * 2)


def build_filter(layout: dict, width: int, height: int, ass_path: str | None) -> tuple[str, str]:
    """Return (filter graph, note). Falls back to the blurred layout when no webcam box is set."""
    template = layout.get("template", "webcam_top")
    cam = layout.get("webcam")
    note = ""
    if template == "webcam_top" and not cam:
        template = "blur_fill"
        note = "No webcam area is set for this channel, so the blurred full-frame layout was used."

    if template == "webcam_top":
        share = min(0.6, max(0.2, float(layout.get("camShare", 0.38))))
        top_h = _even(OUT_H * share)
        bot_h = OUT_H - top_h
        cx, cy = _even(cam["x"] * width), _even(cam["y"] * height)
        cw, ch = _even(cam["w"] * width), _even(cam["h"] * height)
        cw, ch = min(cw, width - cx), min(ch, height - cy)
        gc = min(1.0, max(0.0, float(layout.get("gameCenter", 0.5))))
        graph = (
            f"[0:v]fps=30,split=2[a][b];"
            f"[a]crop={cw}:{ch}:{cx}:{cy},scale={OUT_W}:{top_h}:force_original_aspect_ratio=increase,crop={OUT_W}:{top_h}[top];"
            f"[b]scale=-2:{bot_h},crop={OUT_W}:{bot_h}:(iw-{OUT_W})*{gc:.3f}:0[bot];"
            f"[top][bot]vstack=inputs=2,format=yuv420p"
        )
    else:
        graph = (
            f"[0:v]fps=30,split=2[a][b];"
            f"[a]scale={OUT_W}:{OUT_H}:force_original_aspect_ratio=increase,crop={OUT_W}:{OUT_H},boxblur=24:2,eq=brightness=-0.08[bg];"
            f"[b]scale={OUT_W}:-2[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p"
        )
    if ass_path:
        escaped = ass_path.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
        graph += f",subtitles='{escaped}'"
    graph += "[v]"
    return graph, note


def caption_y(layout: dict) -> int:
    if layout.get("template") == "webcam_top" and layout.get("webcam"):
        share = min(0.6, max(0.2, float(layout.get("camShare", 0.38))))
        return _even(OUT_H * share) + 120
    return int(OUT_H * 0.72)


def _nice():
    if config.NICE and hasattr(os, "nice"):
        try:
            os.nice(config.NICE)
        except OSError:
            pass


def render(source: str, start: float, end: float, layout: dict, out_file: Path, thumb_file: Path, words=None) -> list[str]:
    """Render the clip. Returns notes to show in the review queue (for example, why captions are missing)."""
    notes: list[str] = []
    width, height = probe_size(source)
    length = max(1.0, end - start)
    with tempfile.TemporaryDirectory() as tmp:
        ass = None
        if layout.get("captions", True):
            try:
                if words is None:
                    words = captions.transcribe(source, start, length)
                if words:
                    ass = str(Path(tmp) / "captions.ass")
                    captions.write_ass(words, Path(ass), layout.get("captionStyle", "bold"), caption_y(layout))
                else:
                    notes.append("No speech was found for captions.")
            except captions.CaptionsUnavailable as exc:
                notes.append(str(exc))
            except Exception as exc:  # transcription is best effort
                notes.append(f"Captions failed: {exc}")
        graph, note = build_filter(layout, width, height, ass)
        if note:
            notes.append(note)
        audio = has_audio(source)
        args = [config.FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{start:.2f}", "-t", f"{length:.2f}", "-i", source]
        if not audio:
            args += ["-f", "lavfi", "-t", f"{length:.2f}", "-i", "anullsrc=r=48000:cl=stereo"]
        args += ["-filter_complex", graph, "-map", "[v]", "-map", "0:a:0" if audio else "1:a:0"]
        args += config.video_encoder_args()
        args += ["-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-movflags", "+faststart", "-shortest", str(out_file)]
        proc = subprocess.run(args, capture_output=True, text=True, preexec_fn=_nice, timeout=1800)
        if proc.returncode != 0:
            raise RuntimeError((proc.stderr.strip().splitlines() or ["FFmpeg failed"])[-1])
    subprocess.run(
        [config.FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{min(length / 2, 3):.2f}", "-i", str(out_file),
         "-frames:v", "1", "-vf", "scale=360:-2", str(thumb_file)],
        capture_output=True, timeout=120,
    )
    return notes


def frame_jpeg(source: str, t: float, out_file: Path) -> None:
    """A single frame of the source, for drawing the webcam box in the dashboard."""
    proc = subprocess.run(
        [config.FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{max(0.0, t):.2f}", "-i", source,
         "-frames:v", "1", "-vf", "scale=960:-2", "-q:v", "4", str(out_file)],
        capture_output=True, text=True, timeout=120,
    )
    if proc.returncode != 0 or not out_file.exists():
        raise RuntimeError((proc.stderr.strip().splitlines() or ["Could not read a frame"])[-1])
