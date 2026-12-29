"""Word-timed captions with faster-whisper, written as an ASS subtitle file for FFmpeg to burn in."""

from __future__ import annotations

import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from . import config

_model = None


@dataclass
class Word:
    start: float
    end: float
    text: str


class CaptionsUnavailable(Exception):
    pass


def transcribe(path: str, start: float, length: float) -> list[Word]:
    """Transcribe one clip's audio. Raises CaptionsUnavailable when faster-whisper isn't installed."""
    global _model
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except Exception as exc:  # pragma: no cover - depends on optional install
        raise CaptionsUnavailable("Captions need faster-whisper, which isn't installed in this clipper") from exc
    if _model is None:
        _model = WhisperModel(config.WHISPER_MODEL, device="cpu", compute_type="int8")
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "a.wav"
        subprocess.run(
            [config.FFMPEG, "-hide_banner", "-loglevel", "error", "-ss", f"{start:.2f}", "-t", f"{length:.2f}",
             "-i", path, "-vn", "-ac", "1", "-ar", "16000", str(wav)],
            check=True, timeout=600,
        )
        segments, _info = _model.transcribe(str(wav), word_timestamps=True, vad_filter=True)
        words: list[Word] = []
        for seg in segments:
            for w in seg.words or []:
                text = w.word.strip()
                if text:
                    words.append(Word(float(w.start), float(w.end), text))
        return words


STYLES = {
    # name: (font size, primary colour, highlight colour, outline, uppercase)
    "bold": (78, "&H00FFFFFF", "&H0036C8FF", 6, True),
    "clean": (60, "&H00FFFFFF", "&H00FFE3A9", 3, False),
}


def _ts(t: float) -> str:
    t = max(0.0, t)
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def _esc(text: str) -> str:
    return text.replace("\\", "").replace("{", "(").replace("}", ")").replace("\n", " ")


def write_ass(words: list[Word], path: Path, style: str = "bold", y: int = 1240, per_line: int = 3) -> None:
    """Show words in groups of three, with the word being spoken highlighted."""
    size, colour, highlight, outline, upper = STYLES.get(style, STYLES["bold"])
    lines = [
        "[Script Info]", "ScriptType: v4.00+", "PlayResX: 1080", "PlayResY: 1920", "WrapStyle: 2", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, "
        "StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Cap,DejaVu Sans,{size},{colour},{colour},&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,{outline},0,5,60,60,0,1",
        "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    for i in range(0, len(words), per_line):
        group = words[i:i + per_line]
        for j, w in enumerate(group):
            end = group[j + 1].start if j + 1 < len(group) else w.end
            parts = []
            for k, g in enumerate(group):
                t = _esc(g.text.upper() if upper else g.text)
                parts.append(f"{{\\c{highlight}}}{t}{{\\c{colour}}}" if k == j else t)
            lines.append(f"Dialogue: 0,{_ts(w.start)},{_ts(max(end, w.start + 0.05))},Cap,,0,0,0,,{{\\pos(540,{y})}}{' '.join(parts)}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
