"""Run with: python3 -m unittest discover -s tests (from apps/clipper). Needs ffmpeg for the media tests."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="clipper-test-"))
os.environ["CLIPPER_DATA_DIR"] = str(TMP / "data")
os.environ["MEDIA_DIR"] = str(TMP / "media")
(TMP / "media").mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from clipper import captions, db, presets, render, scoring, signals  # noqa: E402

HAS_FFMPEG = shutil.which("ffmpeg") is not None


def make_video(path: Path, seconds: int = 260, loud_at: int = 200) -> None:
    """Test pattern with a quiet tone that gets much louder for 6 seconds."""
    vol = f"volume='if(between(t,{loud_at},{loud_at + 6}),1.0,0.03)':eval=frame"
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", f"testsrc2=size=640x360:rate=15:duration={seconds}",
        "-f", "lavfi", "-i", f"sine=frequency=330:duration={seconds}",
        "-af", vol, "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", str(path),
    ], check=True)


def chat_log(path: Path, seconds: int = 260, burst_at: int = 60) -> None:
    comments = []
    for t in range(0, seconds, 4):
        comments.append({"content_offset_seconds": t + 0.5, "commenter": {"display_name": f"u{t % 7}"}, "message": {"body": "hello"}})
    for i in range(40):
        comments.append({"content_offset_seconds": burst_at + i * 0.1, "commenter": {"display_name": f"fan{i}"}, "message": {"body": "LUL no way KEKW"}})
    path.write_text(json.dumps({"comments": comments}))


class ChatParsing(unittest.TestCase):
    def test_twitchdownloader_format(self):
        p = TMP / "a.chat.json"
        chat_log(p)
        msgs = signals.parse_chat(p)
        self.assertGreater(len(msgs), 90)
        self.assertEqual(msgs[0].text, "hello")

    def test_ytdlp_live_chat(self):
        p = TMP / "b.live_chat.json"
        line = {"replayChatItemAction": {"actions": [{"addChatItemAction": {"item": {"liveChatTextMessageRenderer": {
            "message": {"runs": [{"text": "let's go "}, {"emoji": {"shortcuts": [":fire:"]}}]}, "authorName": {"simpleText": "sam"}}}}}],
            "videoOffsetTimeMsec": "12500"}}
        p.write_text(json.dumps(line) + "\n")
        msgs = signals.parse_chat(p)
        self.assertEqual((msgs[0].t, msgs[0].user, msgs[0].text), (12.5, "sam", "let's go :fire:"))

    def test_simple_jsonl(self):
        p = TMP / "c.chat.jsonl"
        p.write_text('{"t": 3, "user": "a", "text": "hi"}\n')
        self.assertEqual(signals.parse_chat(p)[0].t, 3.0)


class Scoring(unittest.TestCase):
    def test_chat_burst_becomes_a_moment(self):
        p = TMP / "s.chat.json"
        chat_log(p, 600, 300)
        sig = signals.Signals(duration=600, chat=signals.parse_chat(p), loudness=[-30.0] * 600)
        moments = scoring.score(sig, presets.resolve("funny", None))
        self.assertTrue(moments)
        m = moments[0]
        self.assertLessEqual(m.start, 300)
        self.assertGreaterEqual(m.end, 301)
        self.assertTrue(any("Chat" in r for r in m.reasons))

    def test_loudness_spike_becomes_a_moment(self):
        loud = [-30.0] * 600
        for t in range(400, 405):
            loud[t] = -14.0
        sig = signals.Signals(duration=600, loudness=loud)
        moments = scoring.score(sig, presets.resolve("hype", None))
        self.assertEqual(len(moments), 1)
        self.assertTrue(moments[0].start <= 400 <= moments[0].end)
        self.assertGreaterEqual(moments[0].end - moments[0].start, 20)

    def test_quiet_stream_has_no_moments(self):
        sig = signals.Signals(duration=600, loudness=[-30.0] * 600)
        self.assertEqual(scoring.score(sig, presets.resolve("hype", None)), [])

    def test_cooldown_and_cap(self):
        loud = [-30.0] * 3600
        for start in range(200, 3600, 200):
            for t in range(start, start + 3):
                loud[t] = -12.0
        sig = signals.Signals(duration=3600, loudness=loud)
        moments = scoring.score(sig, presets.resolve("clutch", None), max_clips=4)
        self.assertEqual(len(moments), 4)


class Settings(unittest.TestCase):
    def test_secrets_masked_and_kept(self):
        db.update_settings("chan", {"youtube": {"clientSecret": "s3cret", "enabled": True}, "overrides": {"chatSpike": 3}})
        red = db.redacted(db.get_settings("chan"))
        self.assertEqual(red["youtube"]["clientSecret"], db.MASK)
        db.update_settings("chan", {"youtube": {"clientSecret": db.MASK}})
        s = db.get_settings("chan")
        self.assertEqual(s["youtube"]["clientSecret"], "s3cret")
        self.assertEqual(s["overrides"], {"chatSpike": 3})
        self.assertFalse(db.get_settings("other")["youtube"]["enabled"])


class Captions(unittest.TestCase):
    def test_ass_file(self):
        words = [captions.Word(0.0, 0.4, "no"), captions.Word(0.4, 0.8, "way"), captions.Word(0.8, 1.2, "that"), captions.Word(1.2, 1.6, "worked")]
        p = TMP / "c.ass"
        captions.write_ass(words, p)
        text = p.read_text()
        self.assertIn("Dialogue: 0,0:00:00.00", text)
        self.assertEqual(text.count("Dialogue:"), 4)


@unittest.skipUnless(HAS_FFMPEG, "ffmpeg not installed")
class Media(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.video = TMP / "media" / "stream.mp4"
        make_video(cls.video)
        chat_log(TMP / "media" / "stream.chat.json")

    def test_scan_finds_chat_and_volume_moments(self):
        dur = signals.probe_duration(str(self.video))
        chat = signals.find_chat_log(self.video)
        self.assertIsNotNone(chat)
        sig = signals.extract(str(self.video), dur, chat)
        self.assertGreater(sum(1 for v in sig.loudness if v is not None), 200)
        moments = scoring.score(sig, presets.resolve("hype", None))
        peaks = [m.peak for m in moments]
        self.assertTrue(any(55 <= p <= 70 for p in peaks), peaks)   # chat burst
        self.assertTrue(any(198 <= p <= 210 for p in peaks), peaks)  # loud part

    def test_render_layouts(self):
        for template, cam in (("webcam_top", {"x": 0.7, "y": 0.0, "w": 0.3, "h": 0.3}), ("blur_fill", None)):
            out, thumb = TMP / f"{template}.mp4", TMP / f"{template}.jpg"
            words = [captions.Word(0.5, 1.0, "test"), captions.Word(1.0, 1.5, "caption")]
            notes = render.render(str(self.video), 10, 16, {"template": template, "webcam": cam, "captions": True}, out, thumb, words=words)
            self.assertEqual(signals.probe_size(str(out)), (1080, 1920))
            self.assertAlmostEqual(signals.probe_duration(str(out)), 6, delta=0.5)
            self.assertTrue(thumb.exists())
            self.assertEqual(notes, [])

    def test_missing_webcam_falls_back(self):
        out, thumb = TMP / "fb.mp4", TMP / "fb.jpg"
        notes = render.render(str(self.video), 0, 3, {"template": "webcam_top", "webcam": None, "captions": False}, out, thumb)
        self.assertTrue(any("blurred" in n for n in notes))


if __name__ == "__main__":
    unittest.main()


class YouTubeUpload(unittest.TestCase):
    """Runs the upload against a local stand-in for Google's endpoints, to check the requests we send."""

    def test_token_and_resumable_upload(self):
        import http.server
        import threading
        from clipper import youtube

        seen = {}

        class Fake(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_POST(self):  # noqa: N802
                body = self.rfile.read(int(self.headers["Content-Length"]))
                if self.path == "/token":
                    seen["token_form"] = body.decode()
                    out = b'{"access_token": "AT"}'
                    self.send_response(200)
                else:
                    seen["meta"] = json.loads(body)
                    seen["auth"] = self.headers["Authorization"]
                    self.send_response(200)
                    self.send_header("Location", f"http://127.0.0.1:{port}/put")
                    out = b"{}"
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)

            def do_PUT(self):  # noqa: N802
                seen["bytes"] = len(self.rfile.read(int(self.headers["Content-Length"])))
                out = b'{"id": "abc123"}'
                self.send_response(200)
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)

        srv = http.server.HTTPServer(("127.0.0.1", 0), Fake)
        port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        old = (youtube.TOKEN_URL, youtube.UPLOAD_URL)
        youtube.TOKEN_URL, youtube.UPLOAD_URL = f"http://127.0.0.1:{port}/token", f"http://127.0.0.1:{port}/upload"
        try:
            f = TMP / "up.mp4"
            f.write_bytes(b"x" * 5000)
            tok = youtube.access_token("cid", "sec", "rt")
            vid = youtube.upload(f, "Huge play #shorts", "From a channel.", "unlisted", "20", tok)
        finally:
            youtube.TOKEN_URL, youtube.UPLOAD_URL = old
            srv.shutdown()
        self.assertEqual(vid, "abc123")
        self.assertIn("grant_type=refresh_token", seen["token_form"])
        self.assertEqual(seen["auth"], "Bearer AT")
        self.assertEqual(seen["meta"]["status"]["privacyStatus"], "unlisted")
        self.assertEqual(seen["bytes"], 5000)
