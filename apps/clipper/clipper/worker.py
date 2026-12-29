"""One background worker: scan recordings for moments, render clips, post approved clips."""

from __future__ import annotations

import json
import logging
import threading
import time
from pathlib import Path

from . import config, db, presets, render, scoring, signals, youtube

log = logging.getLogger("clipper.worker")


def clip_paths(cid: str) -> tuple[Path, Path]:
    return config.CLIPS_DIR / f"{cid}.mp4", config.CLIPS_DIR / f"{cid}.jpg"


def fill(template: str, values: dict) -> str:
    out = template
    for k, v in values.items():
        out = out.replace("{" + k + "}", str(v or ""))
    return out


def do_scan(job) -> str:
    p = json.loads(job["payload"])
    channel = job["channel"]
    s = db.get_settings(channel)
    preset = presets.resolve(s["preset"], s.get("overrides"))
    source = p["path"]
    duration = float(p.get("durationSec") or 0) or signals.probe_duration(source)
    chat_log = signals.find_chat_log(Path(source)) if not source.startswith("http") else None
    db.set_job_message(job["id"], "Measuring volume" + (" and reading chat" if chat_log else ""))
    sig = signals.extract(source, duration, chat_log, with_scenes=s.get("sceneSnap", True))
    moments = scoring.score(sig, preset, max_clips=s["maxClipsPerVideo"], min_score=s["minScore"])
    added = 0
    for m in moments:
        if db.clip_exists(channel, p["itemId"], m.peak):
            continue
        cid = db.add_clip(
            channel=channel, item_id=p["itemId"], item_title=p.get("title"), source=source,
            start=m.start, end=m.end, peak=m.peak, score=m.score, reasons=m.reasons, signals=m.signals,
            status="rendering", title=p.get("title"), description="", notes=[], origin="scan",
        )
        db.add_job(channel, "render", {"clipId": cid, "title": p.get("title")})
        added += 1
    where = f"chat from {sig.chat_source} and volume" if sig.chat_source else "volume only (no chat log found)"
    return f"Found {len(moments)} moments using {where}; {added} new"


def do_render(job) -> str:
    p = json.loads(job["payload"])
    clip = db.get_clip(p["clipId"])
    if not clip or clip["status"] == "deleted":
        return "Clip was removed"
    source = db.source_of(clip["id"])
    layout = db.get_settings(job["channel"])["layout"]
    out, thumb = clip_paths(clip["id"])
    try:
        notes = render.render(source, clip["start"], clip["end"], layout, out, thumb)
    except Exception as exc:
        db.update_clip(clip["id"], status="failed", error=str(exc)[:500])
        raise
    latest = db.get_clip(clip["id"])
    if not latest or latest["status"] == "deleted":
        # Deleted while it rendered: don't bring it back.
        out.unlink(missing_ok=True)
        thumb.unlink(missing_ok=True)
        return "Clip was removed while rendering"
    db.update_clip(clip["id"], status="review", notes=notes, error=None)
    return "Rendered" + (f" ({'; '.join(notes)})" if notes else "")


def do_post(job) -> str:
    p = json.loads(job["payload"])
    channel = job["channel"]
    clip = db.get_clip(p["clipId"])
    if not clip or clip["status"] != "approved":
        return "Skipped: only approved clips are posted"
    yt = db.get_settings(channel)["youtube"]
    if not yt["enabled"]:
        return "Skipped: YouTube posting is off"
    if db.posts_today(channel) >= yt["dailyCap"]:
        db.update_clip(clip["id"], error="Daily YouTube limit reached. It can be posted tomorrow.")
        return "Skipped: daily limit reached"
    out, _ = clip_paths(clip["id"])
    values = {"title": clip["title"] or clip["item_title"], "channel": p.get("channelName", ""), "watchUrl": p.get("watchUrl", "")}
    title = fill(yt["titleTemplate"], values).strip() or "Clip"
    description = fill(yt["descriptionTemplate"], values)
    db.update_clip(clip["id"], status="posting")
    try:
        token = youtube.access_token(yt["clientId"], yt["clientSecret"], yt["refreshToken"])
        vid = youtube.upload(out, title, description, yt["privacy"], yt["categoryId"], token)
    except Exception as exc:
        db.update_clip(clip["id"], status="approved", error=str(exc)[:500])
        raise
    db.update_clip(clip["id"], status="posted", youtube_id=vid, posted=time.time(), error=None)
    return f"Posted to YouTube as {vid} ({yt['privacy']})"


HANDLERS = {"scan": do_scan, "render": do_render, "post": do_post}


def loop(stop: threading.Event) -> None:
    while not stop.is_set():
        job = db.next_job()
        if not job:
            stop.wait(2)
            continue
        try:
            msg = HANDLERS[job["kind"]](job)
            db.finish_job(job["id"], "done", msg)
            log.info("%s %s: %s", job["kind"], job["id"], msg)
        except Exception as exc:  # keep the worker alive
            log.exception("job %s failed", job["id"])
            db.finish_job(job["id"], "failed", str(exc))


def start() -> threading.Event:
    stop = threading.Event()
    threading.Thread(target=loop, args=(stop,), daemon=True, name="clipper-worker").start()
    return stop
