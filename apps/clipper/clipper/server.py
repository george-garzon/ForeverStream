"""HTTP API for the ForeverStream server. Not meant for browsers: every call needs the shared CLIPPER_TOKEN,
and the main server checks who is signed in before it forwards a request here."""

from __future__ import annotations

import hmac
import json
import logging
import os
import re
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import __version__, config, db, presets, render, webcam, worker

log = logging.getLogger("clipper")
CHANNEL = r"([A-Za-z0-9-]{1,64})"
CLIP = r"([a-f0-9]{12})"


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def safe_source(path: str) -> str:
    """Only files inside the media folder, or http(s) links, can be read."""
    if path.startswith(("http://", "https://")):
        return path
    p = Path(path).resolve()
    if config.MEDIA_DIR not in p.parents or not p.is_file():
        raise ApiError(400, "That video isn't in the media folder")
    return str(p)


class Handler(BaseHTTPRequestHandler):
    server_version = f"ForeverStreamClipper/{__version__}"

    def log_message(self, fmt, *args):
        log.debug(fmt, *args)

    # ------------------------------------------------------------ helpers
    def _send(self, status: int, body) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _json(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if n > 2_000_000:
            raise ApiError(413, "Request too large")
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n))
        except json.JSONDecodeError:
            raise ApiError(400, "Invalid JSON")

    def _file(self, path: Path, ctype: str) -> None:
        if not path.exists():
            raise ApiError(404, "Not found")
        size = path.stat().st_size
        start, end = 0, size - 1
        rng = self.headers.get("Range")
        m = re.match(r"bytes=(\d*)-(\d*)", rng or "")
        if m and (m.group(1) or m.group(2)):
            if m.group(1):
                start = int(m.group(1))
                end = int(m.group(2)) if m.group(2) else size - 1
            else:
                start = max(0, size - int(m.group(2)))
            end = min(end, size - 1)
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        with path.open("rb") as fh:
            fh.seek(start)
            left = end - start + 1
            while left > 0:
                chunk = fh.read(min(65536, left))
                if not chunk:
                    break
                self.wfile.write(chunk)
                left -= len(chunk)

    def _auth(self) -> None:
        given = self.headers.get("X-Clipper-Token", "")
        if not config.TOKEN or not hmac.compare_digest(given, config.TOKEN):
            raise ApiError(401, "Missing or wrong clipper token")

    def _dispatch(self, method: str) -> None:
        try:
            url = urlparse(self.path)
            if url.path == "/health":
                return self._send(200, {"ok": True, "version": __version__, "tools": config.tool_status()})
            self._auth()
            self.route(method, url.path, parse_qs(url.query))
        except ApiError as e:
            self._send(e.status, {"error": str(e)})
        except BrokenPipeError:
            pass
        except Exception as e:  # pragma: no cover
            log.exception("request failed")
            self._send(500, {"error": f"Clipper error: {e}"})

    def do_GET(self):  # noqa: N802
        self._dispatch("GET")

    def do_POST(self):  # noqa: N802
        self._dispatch("POST")

    def do_PUT(self):  # noqa: N802
        self._dispatch("PUT")

    def do_DELETE(self):  # noqa: N802
        self._dispatch("DELETE")

    # ------------------------------------------------------------ routes
    def route(self, method: str, path: str, q: dict) -> None:
        m = re.fullmatch(rf"/channels/{CHANNEL}(/.*)?", path)
        if not m:
            raise ApiError(404, "Not found")
        ch, rest = m.group(1), m.group(2) or ""

        if rest == "/overview" and method == "GET":
            return self._send(200, {
                "settings": db.redacted(db.get_settings(ch)),
                "presets": {k: {**v} for k, v in presets.PRESETS.items()},
                "layouts": render.LAYOUTS,
                "tools": config.tool_status(),
                "jobs": db.list_jobs(ch),
                "postsToday": db.posts_today(ch),
            })
        if rest == "/settings" and method == "PUT":
            return self._send(200, db.redacted(db.update_settings(ch, self._json())))
        if rest == "/clips" and method == "GET":
            status = (q.get("status") or [None])[0]
            return self._send(200, {"clips": db.list_clips(ch, status)})
        if rest == "/scan" and method == "POST":
            body = self._json()
            items = body.get("items") or []
            if not items:
                raise ApiError(400, "Pick at least one video")
            ids = []
            for it in items[:50]:
                ids.append(db.add_job(ch, "scan", {"itemId": str(it["id"]), "title": str(it.get("title", ""))[:200],
                                                    "path": safe_source(str(it["path"])), "durationSec": it.get("durationSec")}))
            return self._send(202, {"jobs": ids})
        if rest == "/marker" and method == "POST":
            # A !clip from chat, or a manual marker: clip the moment just before the given time.
            body = self._json()
            s = db.get_settings(ch)["chatClip"]
            t = float(body.get("t", 0))
            length = float(s.get("lengthSec", 30))
            start, end = max(0.0, t - length + 5), t + 5
            cid = db.add_clip(channel=ch, item_id=str(body["itemId"]), item_title=str(body.get("title", ""))[:200],
                              source=safe_source(str(body["path"])), start=start, end=end, peak=t, score=1.0,
                              reasons=[str(body.get("reason") or "Marked from chat")[:120]], signals={}, status="rendering",
                              title=str(body.get("title", ""))[:200], description="", notes=[], origin="marker")
            db.add_job(ch, "render", {"clipId": cid, "title": body.get("title")})
            return self._send(202, {"clipId": cid})
        if rest == "/frame" and method == "POST":
            body = self._json()
            src = safe_source(str(body["path"]))
            out = config.DATA_DIR / f"frame-{ch}.jpg"
            render.frame_jpeg(src, float(body.get("t", 60)), out)
            return self._send(200, {"ok": True})
        if rest == "/frame.jpg" and method == "GET":
            return self._file(config.DATA_DIR / f"frame-{ch}.jpg", "image/jpeg")
        if rest == "/detect-webcam" and method == "POST":
            body = self._json()
            src = safe_source(str(body["path"]))
            dur = float(body.get("durationSec") or 600)
            with tempfile.TemporaryDirectory() as tmp:
                frames = []
                for i, frac in enumerate((0.2, 0.4, 0.6, 0.8)):
                    f = Path(tmp) / f"{i}.jpg"
                    try:
                        render.frame_jpeg(src, dur * frac, f)
                        frames.append(f)
                    except RuntimeError:
                        pass
                try:
                    box = webcam.detect(frames)
                except webcam.DetectUnavailable as e:
                    raise ApiError(501, str(e))
            if not box:
                raise ApiError(404, "No face found. Draw the webcam area by hand.")
            return self._send(200, {"webcam": box})

        cm = re.fullmatch(rf"/clips/{CLIP}(\.mp4|\.jpg|/.*)?", rest)
        if cm:
            cid, sub = cm.group(1), cm.group(2) or ""
            clip = db.get_clip(cid)
            if not clip or clip["channel"] != ch:
                raise ApiError(404, "No such clip")
            out, thumb = worker.clip_paths(cid)
            if sub == ".mp4" and method == "GET":
                return self._file(out, "video/mp4")
            if sub == ".jpg" and method == "GET":
                return self._file(thumb, "image/jpeg")
            if sub == "" and method == "PUT":
                body = self._json()
                fields = {}
                if isinstance(body.get("title"), str):
                    fields["title"] = body["title"].strip()[:100]
                if isinstance(body.get("description"), str):
                    fields["description"] = body["description"][:4900]
                db.update_clip(cid, **fields)
                return self._send(200, db.get_clip(cid))
            if sub == "/approve" and method == "POST":
                if clip["status"] not in ("review", "rejected", "approved"):
                    raise ApiError(409, "Only rendered clips can be approved")
                body = self._json()
                db.update_clip(cid, status="approved", reviewed=time.time(), reviewed_by=str(body.get("by", ""))[:120],
                               **({"title": body["title"].strip()[:100]} if isinstance(body.get("title"), str) else {}))
                return self._send(200, db.get_clip(cid))
            if sub == "/reject" and method == "POST":
                db.update_clip(cid, status="rejected", reviewed=time.time(), reviewed_by=str(self._json().get("by", ""))[:120])
                return self._send(200, db.get_clip(cid))
            if sub == "/trim" and method == "POST":
                body = self._json()
                start = max(0.0, float(clip["start"]) + float(body.get("startDelta", 0)))
                end = max(start + 3, float(clip["end"]) + float(body.get("endDelta", 0)))
                if end - start > 180:
                    raise ApiError(400, "Clips can be at most 3 minutes")
                db.update_clip(cid, start=round(start, 2), end=round(end, 2), status="rendering", error=None)
                db.add_job(ch, "render", {"clipId": cid, "title": clip["title"]})
                return self._send(202, db.get_clip(cid))
            if sub == "/post" and method == "POST":
                if clip["status"] != "approved":
                    raise ApiError(409, "Approve the clip before posting it")
                yt = db.get_settings(ch)["youtube"]
                if not yt["enabled"]:
                    raise ApiError(409, "YouTube posting is off. Turn it on in the clip settings.")
                body = self._json()
                db.add_job(ch, "post", {"clipId": cid, "title": clip["title"], "channelName": body.get("channelName", ""),
                                        "watchUrl": body.get("watchUrl", "")})
                return self._send(202, {"ok": True})
            if sub == "" and method == "DELETE":
                for f in (out, thumb):
                    f.unlink(missing_ok=True)
                db.update_clip(cid, status="deleted")
                return self._send(200, {"ok": True})
        raise ApiError(404, "Not found")


def main() -> None:
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    if not config.TOKEN:
        raise SystemExit("Set CLIPPER_TOKEN to the same value as the ForeverStream server's CLIPPER_TOKEN")
    db.conn()
    worker.start()
    httpd = ThreadingHTTPServer((config.HOST, config.PORT), Handler)
    log.info("Clipper listening on %s:%s (media %s, clips %s)", config.HOST, config.PORT, config.MEDIA_DIR, config.CLIPS_DIR)
    log.info("Tools: %s", config.tool_status())
    httpd.serve_forever()
