"""SQLite store for per-channel settings, jobs and clips."""

from __future__ import annotations

import copy
import json
import math
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager

from . import config, presets

MASK = "••••••••"

DEFAULT_SETTINGS = {
    "preset": "hype",
    "overrides": {},
    "maxClipsPerVideo": 5,
    "minScore": 0.3,
    "sceneSnap": True,
    "layout": {"template": "webcam_top", "webcam": None, "camShare": 0.38, "gameCenter": 0.5, "captions": True, "captionStyle": "bold"},
    "youtube": {
        "enabled": False,
        "clientId": "", "clientSecret": "", "refreshToken": "",
        "privacy": "private",
        "titleTemplate": "{title} #shorts",
        "descriptionTemplate": "From {channel}.",
        "categoryId": "20",
        "dailyCap": 10,
    },
    "chatClip": {"enabled": True, "cooldownSec": 120, "lengthSec": 30},
}
SECRETS = ("clientSecret", "refreshToken")

_lock = threading.RLock()
_conn: sqlite3.Connection | None = None


def conn() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(config.DATA_DIR / "clipper.db", check_same_thread=False, isolation_level=None)
        _conn.row_factory = sqlite3.Row
        _conn.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS settings (channel TEXT PRIMARY KEY, json TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, channel TEXT, kind TEXT, payload TEXT, status TEXT, message TEXT,
                created REAL, updated REAL);
            CREATE TABLE IF NOT EXISTS clips (
                id TEXT PRIMARY KEY, channel TEXT, item_id TEXT, item_title TEXT, source TEXT,
                start REAL, end REAL, peak REAL, score REAL, reasons TEXT, signals TEXT,
                status TEXT, title TEXT, description TEXT, notes TEXT, error TEXT,
                youtube_id TEXT, origin TEXT, created REAL, reviewed REAL, reviewed_by TEXT, posted REAL);
            CREATE INDEX IF NOT EXISTS clips_channel ON clips(channel, created);
            CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status, created);
        """)
        # Scans and renders that were running when the clipper stopped start again. An upload that was cut off
        # isn't retried by itself: it may have reached YouTube, so the clip goes back to approved with a note.
        _conn.execute("UPDATE jobs SET status='failed', message='Stopped during upload' WHERE status='running' AND kind='post'")
        _conn.execute("UPDATE jobs SET status='queued' WHERE status='running'")
        _conn.execute("UPDATE clips SET status='approved', error=? WHERE status='posting'",
                      ("The clipper stopped during the upload. Check YouTube Studio before posting it again.",))
    return _conn


@contextmanager
def locked():
    with _lock:
        yield conn()


def _merge(base, patch):
    """Merge known keys only, keeping each value's type."""
    if isinstance(base, dict):
        if not isinstance(patch, dict):
            return base
        if not base:  # free-form maps such as preset overrides
            return dict(patch)
        out = dict(base)
        for k, v in patch.items():
            if k in base:
                out[k] = _merge(base[k], v)
        return out
    if base is None:
        return patch
    if isinstance(base, bool):
        return patch if isinstance(patch, bool) else base
    if isinstance(base, (int, float)):
        ok = isinstance(patch, (int, float)) and not isinstance(patch, bool) and math.isfinite(patch)
        return patch if ok else base
    if isinstance(base, (str, list)):
        return patch if isinstance(patch, type(base)) else base
    return patch


def get_settings(channel: str) -> dict:
    with locked() as c:
        row = c.execute("SELECT json FROM settings WHERE channel=?", (channel,)).fetchone()
    s = copy.deepcopy(DEFAULT_SETTINGS)
    if row:
        s = _merge(s, json.loads(row["json"]))
    return s


def redacted(s: dict) -> dict:
    s = copy.deepcopy(s)
    for k in SECRETS:
        if s["youtube"].get(k):
            s["youtube"][k] = MASK
    return s


def update_settings(channel: str, patch: dict) -> dict:
    patch = patch if isinstance(patch, dict) else {}
    cur = get_settings(channel)
    yt = (patch or {}).get("youtube") or {}
    for k in SECRETS:
        if yt.get(k) == MASK:
            yt.pop(k)
    nxt = _merge(cur, patch or {})
    if isinstance(patch.get("overrides"), dict):
        nxt["overrides"] = _clean_overrides(patch["overrides"])
    layout = patch.get("layout") or {}
    if "webcam" in layout:
        nxt["layout"]["webcam"] = _box(layout["webcam"])
    nxt["maxClipsPerVideo"] = max(1, min(20, int(nxt["maxClipsPerVideo"])))
    nxt["minScore"] = max(0.0, min(1.0, float(nxt["minScore"])))
    nxt["youtube"]["dailyCap"] = max(0, min(90, int(nxt["youtube"]["dailyCap"])))
    if nxt["youtube"]["privacy"] not in ("private", "unlisted", "public"):
        nxt["youtube"]["privacy"] = "private"
    with locked() as c:
        c.execute("INSERT INTO settings(channel, json) VALUES(?, ?) ON CONFLICT(channel) DO UPDATE SET json=excluded.json",
                  (channel, json.dumps(nxt)))
    return nxt


def _finite(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _clean_overrides(o: dict) -> dict:
    """Overrides are free-form, so keep only the preset keys, with values of the right kind."""
    out: dict = {}
    for k, v in o.items():
        if k not in presets.TUNABLE:
            continue
        if k in ("keywords", "emotes"):
            if isinstance(v, list):
                out[k] = [str(x)[:40] for x in v if isinstance(x, str) and x.strip()][:50]
        elif k == "weights":
            if isinstance(v, dict):
                out[k] = {wk: float(wv) for wk, wv in v.items() if wk in ("chat", "loud", "words") and _finite(wv)}
        elif v is None and k == "loudLU":
            out[k] = None
        elif _finite(v):
            out[k] = v
    return out


def _box(b):
    if not isinstance(b, dict):
        return None
    try:
        x, y, w, h = (float(b[k]) for k in ("x", "y", "w", "h"))
    except (KeyError, TypeError, ValueError):
        return None
    x, y = min(max(x, 0.0), 0.98), min(max(y, 0.0), 0.98)
    w, h = min(max(w, 0.02), 1 - x), min(max(h, 0.02), 1 - y)
    return {"x": round(x, 4), "y": round(y, 4), "w": round(w, 4), "h": round(h, 4)}


# ---------------------------------------------------------------- jobs

def add_job(channel: str, kind: str, payload: dict) -> str:
    jid = uuid.uuid4().hex[:12]
    now = time.time()
    with locked() as c:
        c.execute("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?)", (jid, channel, kind, json.dumps(payload), "queued", "", now, now))
    return jid


def next_job():
    with locked() as c:
        row = c.execute(
            "SELECT * FROM jobs WHERE status='queued' ORDER BY CASE kind WHEN 'post' THEN 0 WHEN 'render' THEN 1 ELSE 2 END, created LIMIT 1"
        ).fetchone()
        if row:
            c.execute("UPDATE jobs SET status='running', updated=? WHERE id=?", (time.time(), row["id"]))
        return row


def finish_job(jid: str, status: str, message: str = "") -> None:
    with locked() as c:
        c.execute("UPDATE jobs SET status=?, message=?, updated=? WHERE id=?", (status, message[:500], time.time(), jid))


def set_job_message(jid: str, message: str) -> None:
    with locked() as c:
        c.execute("UPDATE jobs SET message=?, updated=? WHERE id=?", (message[:500], time.time(), jid))


def list_jobs(channel: str, limit: int = 30) -> list[dict]:
    with locked() as c:
        rows = c.execute("SELECT * FROM jobs WHERE channel=? ORDER BY created DESC LIMIT ?", (channel, limit)).fetchall()
    out = []
    for r in rows:
        p = json.loads(r["payload"] or "{}")
        out.append({"id": r["id"], "kind": r["kind"], "status": r["status"], "message": r["message"],
                    "title": p.get("title") or p.get("itemTitle"), "created": r["created"], "updated": r["updated"]})
    return out


# ---------------------------------------------------------------- clips

CLIP_FIELDS = ("id", "channel", "item_id", "item_title", "source", "start", "end", "peak", "score", "reasons", "signals",
               "status", "title", "description", "notes", "error", "youtube_id", "origin", "created", "reviewed", "reviewed_by", "posted")


def add_clip(**kw) -> str:
    cid = uuid.uuid4().hex[:12]
    row = {k: None for k in CLIP_FIELDS}
    row.update(kw)
    row["id"] = cid
    row["created"] = time.time()
    for k in ("reasons", "signals", "notes"):
        if not isinstance(row[k], str):
            row[k] = json.dumps(row[k] or [])
    with locked() as c:
        c.execute(f"INSERT INTO clips({','.join(CLIP_FIELDS)}) VALUES({','.join('?' * len(CLIP_FIELDS))})", tuple(row[k] for k in CLIP_FIELDS))
    return cid


def update_clip(cid: str, **kw) -> None:
    if not kw:
        return
    for k in ("reasons", "signals", "notes"):
        if k in kw and not isinstance(kw[k], str):
            kw[k] = json.dumps(kw[k])
    cols = ", ".join(f"{k}=?" for k in kw)
    with locked() as c:
        c.execute(f"UPDATE clips SET {cols} WHERE id=?", (*kw.values(), cid))


def get_clip(cid: str) -> dict | None:
    with locked() as c:
        r = c.execute("SELECT * FROM clips WHERE id=?", (cid,)).fetchone()
    return _clip(r) if r else None


def _clip(r) -> dict:
    d = dict(r)
    for k in ("reasons", "signals", "notes"):
        try:
            d[k] = json.loads(d[k] or "[]")
        except json.JSONDecodeError:
            d[k] = []
    d.pop("source", None)
    return d


def list_clips(channel: str, status: str | None = None, limit: int = 100) -> list[dict]:
    q = "SELECT * FROM clips WHERE channel=?"
    args: list = [channel]
    if status:
        q += " AND status=?"
        args.append(status)
    q += " ORDER BY created DESC LIMIT ?"
    args.append(limit)
    with locked() as c:
        return [_clip(r) for r in c.execute(q, args).fetchall()]


def source_of(cid: str) -> str | None:
    with locked() as c:
        r = c.execute("SELECT source FROM clips WHERE id=?", (cid,)).fetchone()
    return r["source"] if r else None


def posts_today(channel: str) -> int:
    day = time.time() - 86400
    with locked() as c:
        return c.execute("SELECT COUNT(*) FROM clips WHERE channel=? AND posted>?", (channel, day)).fetchone()[0]


def clip_exists(channel: str, item_id: str, peak: float, window: float = 20) -> bool:
    with locked() as c:
        return c.execute("SELECT 1 FROM clips WHERE channel=? AND item_id=? AND ABS(peak-?)<? AND status!='rejected' LIMIT 1",
                         (channel, item_id, peak, window)).fetchone() is not None
