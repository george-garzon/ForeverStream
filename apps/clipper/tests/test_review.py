"""Review-queue rules and request checks found in the bug review."""

import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="clipper-review-"))
os.environ.setdefault("CLIPPER_DATA_DIR", str(TMP / "data"))
os.environ.setdefault("MEDIA_DIR", str(TMP / "media"))
os.environ["CLIPPER_TOKEN"] = "t0ken"
Path(os.environ["MEDIA_DIR"]).mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from clipper import config, db, server, worker  # noqa: E402

config.TOKEN = "t0ken"


def new_clip(status="review", channel="a"):
    return db.add_clip(channel=channel, item_id="v1", item_title="T", source="/x.mp4", start=10, end=40, peak=30,
                       score=0.9, reasons=[], signals={}, status=status, title="T", description="", notes=[], origin="scan")


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def call(self, method, path, body=None, token="t0ken", raw=None):
        c = http.client.HTTPConnection("127.0.0.1", self.httpd.server_port)
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        c.request(method, path, body=data, headers={"X-Clipper-Token": token, "Content-Type": "application/json"})
        r = c.getresponse()
        out = json.loads(r.read() or b"{}")
        c.close()
        return r.status, out

    def test_needs_token(self):
        self.assertEqual(self.call("GET", "/channels/a/clips", token="nope")[0], 401)

    def test_nan_and_missing_fields_are_400(self):
        cid = new_clip()
        self.assertEqual(self.call("POST", f"/channels/a/clips/{cid}/trim", raw=b'{"startDelta": NaN}')[0], 400)
        self.assertEqual(self.call("POST", "/channels/a/marker", {"t": 5})[0], 400)
        self.assertEqual(self.call("POST", "/channels/a/frame", {})[0], 400)
        self.assertEqual(self.call("PUT", "/channels/a/settings", raw=b"[1]")[0], 400)

    def test_path_outside_media_refused(self):
        status, _ = self.call("POST", "/channels/a/marker", {"itemId": "v", "path": "/etc/passwd", "t": 30})
        self.assertEqual(status, 400)

    def test_other_channel_cannot_see_clip(self):
        cid = new_clip(channel="a")
        self.assertEqual(self.call("POST", f"/channels/b/clips/{cid}/approve", {})[0], 404)

    def test_posted_clip_cannot_be_rejected_or_trimmed(self):
        cid = new_clip(status="posted")
        self.assertEqual(self.call("POST", f"/channels/a/clips/{cid}/reject", {})[0], 409)
        self.assertEqual(self.call("POST", f"/channels/a/clips/{cid}/trim", {"endDelta": 5})[0], 409)
        self.assertEqual(db.get_clip(cid)["status"], "posted")

    def test_post_needs_approval(self):
        cid = new_clip(status="review")
        self.assertEqual(self.call("POST", f"/channels/a/clips/{cid}/post", {})[0], 409)


class Settings(unittest.TestCase):
    def test_non_finite_numbers_ignored(self):
        s = db.update_settings("s", {"minScore": float("nan"), "maxClipsPerVideo": float("inf")})
        self.assertEqual(s["minScore"], 0.3)
        self.assertEqual(s["maxClipsPerVideo"], 5)

    def test_overrides_cleaned(self):
        s = db.update_settings("s", {"overrides": {"chatSpike": 3, "loudLU": None, "evil": 1, "cooldown": float("nan"),
                                                   "keywords": ["clip", 5], "weights": {"chat": 2, "x": 1}}})
        self.assertEqual(s["overrides"], {"chatSpike": 3, "loudLU": None, "keywords": ["clip"], "weights": {"chat": 2.0}})


class Worker(unittest.TestCase):
    def test_deleted_while_rendering_stays_deleted(self):
        cid = new_clip(status="rendering")
        out, thumb = worker.clip_paths(cid)

        def fake_render(source, start, end, layout, o, t):
            db.update_clip(cid, status="deleted")  # someone deletes it mid-render
            o.write_bytes(b"x")
            t.write_bytes(b"x")
            return []

        real = worker.render.render
        worker.render.render = fake_render
        try:
            msg = worker.do_render({"payload": json.dumps({"clipId": cid}), "channel": "a"})
        finally:
            worker.render.render = real
        self.assertIn("removed", msg)
        self.assertEqual(db.get_clip(cid)["status"], "deleted")
        self.assertFalse(out.exists() or thumb.exists())

    def test_interrupted_upload_not_retried(self):
        cid = new_clip(status="posting")
        jid = db.add_job("a", "post", {"clipId": cid})
        with db.locked() as c:
            c.execute("UPDATE jobs SET status='running' WHERE id=?", (jid,))
        db._conn = None  # simulate a restart
        db.conn()
        clip = db.get_clip(cid)
        self.assertEqual(clip["status"], "approved")
        self.assertIn("YouTube Studio", clip["error"])
        with db.locked() as c:
            self.assertEqual(c.execute("SELECT status FROM jobs WHERE id=?", (jid,)).fetchone()[0], "failed")


if __name__ == "__main__":
    unittest.main()
