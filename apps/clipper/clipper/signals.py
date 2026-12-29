"""Signal extraction: chat logs, audio loudness and scene cuts, each as per-second data."""

from __future__ import annotations

import csv
import json
import re
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from . import config


@dataclass
class ChatMessage:
    t: float
    user: str
    text: str


@dataclass
class Signals:
    duration: int
    chat: list[ChatMessage] = field(default_factory=list)
    chat_source: str | None = None
    # Short-term loudness (LUFS) per second, None where unknown.
    loudness: list[float | None] = field(default_factory=list)
    scene_cuts: list[float] = field(default_factory=list)


# ---------------------------------------------------------------- chat logs

def find_chat_log(video: Path) -> Path | None:
    """Look for a chat log saved next to the video. yt-dlp, TwitchDownloader and chat-downloader names are all tried."""
    stem = video.with_suffix("")
    for suffix in (".chat.json", ".live_chat.json", ".rechat.json", ".chat.jsonl", ".chat.csv"):
        p = Path(str(stem) + suffix)
        if p.exists():
            return p
    return None


def _yt_runs(runs: list) -> str:
    out = []
    for r in runs or []:
        if "text" in r:
            out.append(r["text"])
        elif "emoji" in r:
            sc = (r["emoji"].get("shortcuts") or [""])[0]
            out.append(sc or r["emoji"].get("emojiId", ""))
    return "".join(out)


def parse_chat(path: Path) -> list[ChatMessage]:
    """Parse TwitchDownloader / yt-dlp rechat JSON, yt-dlp YouTube live_chat JSON lines, chat-downloader JSON,
    or a simple JSON lines / CSV file with t, user and text."""
    raw = path.read_text(encoding="utf-8", errors="replace")
    msgs: list[ChatMessage] = []
    if path.suffix == ".csv":
        for row in csv.DictReader(raw.splitlines()):
            try:
                msgs.append(ChatMessage(float(row.get("t") or row.get("time") or 0), row.get("user", ""), row.get("text", "")))
            except ValueError:
                continue
        return sorted(msgs, key=lambda m: m.t)

    stripped = raw.lstrip()
    if stripped.startswith("{") and '"comments"' in stripped[:5000]:
        data = json.loads(raw)
        for c in data.get("comments", []):
            body = (c.get("message") or {}).get("body") or ""
            if not body and (c.get("message") or {}).get("fragments"):
                body = "".join(f.get("text", "") for f in c["message"]["fragments"])
            user = (c.get("commenter") or {}).get("display_name") or (c.get("commenter") or {}).get("name") or ""
            msgs.append(ChatMessage(float(c.get("content_offset_seconds", 0)), user, body))
        return sorted(msgs, key=lambda m: m.t)

    if stripped.startswith("["):
        for c in json.loads(raw):
            t = c.get("time_in_seconds")
            if t is None:
                continue
            author = c.get("author") or {}
            msgs.append(ChatMessage(float(t), author.get("name", "") if isinstance(author, dict) else str(author), c.get("message") or ""))
        return sorted(msgs, key=lambda m: m.t)

    # JSON lines: yt-dlp live_chat or simple {t, user, text}
    for line in raw.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except json.JSONDecodeError:
            continue
        if "t" in obj and "text" in obj:
            msgs.append(ChatMessage(float(obj["t"]), str(obj.get("user", "")), str(obj["text"])))
            continue
        replay = obj.get("replayChatItemAction")
        if not replay:
            continue
        try:
            t = int(replay.get("videoOffsetTimeMsec", 0)) / 1000
        except (TypeError, ValueError):
            continue
        for action in replay.get("actions", []):
            item = (action.get("addChatItemAction") or {}).get("item") or {}
            r = item.get("liveChatTextMessageRenderer") or item.get("liveChatPaidMessageRenderer")
            if not r:
                continue
            text = _yt_runs((r.get("message") or {}).get("runs", []))
            user = (r.get("authorName") or {}).get("simpleText", "")
            msgs.append(ChatMessage(t, user, text))
    return sorted(msgs, key=lambda m: m.t)


# ---------------------------------------------------------------- media analysis

_PTS = re.compile(r"pts_time:([0-9.]+)")
_LOUD = re.compile(r"lavfi\.r128\.S=(-?[0-9.]+|-inf|nan)")


def probe_duration(path: str) -> float:
    out = subprocess.run(
        [config.FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
        capture_output=True, text=True, timeout=120,
    )
    try:
        return float(out.stdout.strip())
    except ValueError:
        return 0.0


def probe_size(path: str) -> tuple[int, int]:
    out = subprocess.run(
        [config.FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", path],
        capture_output=True, text=True, timeout=120,
    )
    try:
        w, h = out.stdout.strip().split(",")[:2]
        return int(w), int(h)
    except ValueError:
        return 1920, 1080


def has_audio(path: str) -> bool:
    out = subprocess.run(
        [config.FFPROBE, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", path],
        capture_output=True, text=True, timeout=120,
    )
    return bool(out.stdout.strip())


def loudness_per_second(path: str, duration: int) -> list[float | None]:
    """Short-term loudness from FFmpeg's EBU R128 meter (every 100 ms), reduced to the loudest value per second."""
    per_sec: list[float | None] = [None] * duration
    if not has_audio(path):
        return per_sec
    proc = subprocess.Popen(
        [config.FFMPEG, "-hide_banner", "-nostats", "-i", path, "-vn",
         "-af", "ebur128=metadata=1,ametadata=mode=print:key=lavfi.r128.S", "-f", "null", "-"],
        stderr=subprocess.PIPE, stdout=subprocess.DEVNULL, text=True,
    )
    t = 0.0
    assert proc.stderr
    for line in proc.stderr:
        m = _PTS.search(line)
        if m:
            t = float(m.group(1))
            continue
        m = _LOUD.search(line)
        if m and m.group(1) not in ("-inf", "nan"):
            v = float(m.group(1))
            s = int(t)
            if 0 <= s < duration and v > -70:
                cur = per_sec[s]
                per_sec[s] = v if cur is None else max(cur, v)
    proc.wait()
    return per_sec


def scene_cuts(path: str, threshold: float = 0.35) -> list[float]:
    """Times of hard scene changes, from a small, low-frame-rate copy of the video."""
    proc = subprocess.run(
        [config.FFMPEG, "-hide_banner", "-nostats", "-i", path, "-an",
         "-vf", f"fps=4,scale=160:-2,select='gt(scene,{threshold})',showinfo", "-f", "null", "-"],
        capture_output=True, text=True,
    )
    return [float(m.group(1)) for line in proc.stderr.splitlines() if "showinfo" in line for m in [_PTS.search(line)] if m]


def extract(path: str, duration: float, chat_log: Path | None, with_scenes: bool = True) -> Signals:
    d = max(1, int(duration))
    sig = Signals(duration=d)
    if chat_log:
        sig.chat = parse_chat(chat_log)
        sig.chat_source = chat_log.name
    sig.loudness = loudness_per_second(path, d)
    if with_scenes:
        sig.scene_cuts = scene_cuts(path)
    return sig
