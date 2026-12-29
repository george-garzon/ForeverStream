// Automatic sources and library picking. External tools (yt-dlp, rclone) are replaced by small fake scripts.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SourceSync, platformUrl, localPathForKey, folderFor } from "../dist/sources.js";
import { Library, isPartial, readImportLine } from "../dist/library.js";

function setup() {
  const root = mkdtempSync(path.join(tmpdir(), "fs-src-"));
  const dataDir = path.join(root, "data", "channels", "c1");
  const mediaDir = path.join(root, "media", "chan");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  const env = { dataDir, mediaDir, ffmpeg: "ffmpeg", ffprobe: "ffprobe", ytdlp: "yt-dlp", desktop: true };
  const library = new Library(env, "test");
  // No real videos here: count scans and pretend each file is a 60 s video.
  library.probe = async () => ({ durationSec: 60, date: null, title: null });
  return { root, dataDir, mediaDir, library, sync: new SourceSync(dataDir, library, "test") };
}

/** A fake tool that logs its arguments and runs a bit of shell. */
function fakeTool(dir, name, body) {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' "$@" > "${file}.args"\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

test("platform pages: Twitch and YouTube work, Kick explains why not", () => {
  assert.equal(platformUrl("twitch", "MyName"), "https://www.twitch.tv/myname/videos?filter=archives&sort=time");
  assert.equal(platformUrl("youtube", "@MyName"), "https://www.youtube.com/@MyName/streams");
  assert.throws(() => platformUrl("kick", "myname"), /Kick has no past broadcasts page/);
  assert.throws(() => platformUrl("twitch", "a/../b"), /doesn't look like a channel name/);
});

test("object keys can't escape the source folder", () => {
  assert.equal(localPathForKey("streams/2024/a.mp4", "streams/"), path.join("2024", "a.mp4"));
  assert.equal(localPathForKey("streams/../../etc/x.mp4", "streams/"), null);
  assert.equal(localPathForKey("streams/", "streams/"), null);
  assert.equal(folderFor({ name: "My Past Broadcasts!", id: "x" }), "my-past-broadcasts");
});

test("web pages and whole playlists can't be added as one video, direct links can", async () => {
  const { library } = setup();
  for (const url of ["https://www.youtube.com/watch?v=abc", "https://youtu.be/abc", "https://www.twitch.tv/videos/1"]) {
    await assert.rejects(library.addUrl(url), /Choose "Download/);
  }
  for (const url of ["https://www.youtube.com/playlist?list=PL1", "https://www.youtube.com/@someone"]) {
    await assert.rejects(library.addUrl(url), /Automatic sources/);
  }
  assert.equal(library.items.length, 0);
  for (const url of ["https://example.com/a.mp4", "https://notyoutube.com/a.mp4"]) {
    assert.equal((await library.addUrl(url)).error, null);
  }
});

test("import progress: video then audio is one bar that never goes back", () => {
  const job = { percent: 0, message: "", title: null, bytesPerSec: null, etaSec: null };
  const line = (p, i) => readImportLine(job, "FSPROGRESS " + JSON.stringify({ p, i }));
  const video = { title: "Me at the zoo", vcodec: "av01", acodec: "none" };
  const audio = { title: "Me at the zoo", vcodec: "none", acodec: "opus" };
  line({ downloaded_bytes: 5 }, {});
  assert.equal(job.percent, 0, "chat replay doesn't move the bar");
  line({ downloaded_bytes: 50, total_bytes: 100, speed: 10, eta: 5 }, video);
  assert.deepEqual([job.percent, job.message, job.title, job.bytesPerSec, job.etaSec], [45, "Downloading video", "Me at the zoo", 10, 5]);
  line({ fragment_index: 9, fragment_count: 10, downloaded_bytes: 1, total_bytes_estimate: 1 }, video);
  assert.equal(job.percent, 81, "fragments beat a size estimate");
  line({ downloaded_bytes: 100, total_bytes: 100 }, video);
  line({ downloaded_bytes: 0, total_bytes: 100 }, audio);
  assert.deepEqual([job.percent, job.message], [90, "Downloading audio"]);
  readImportLine(job, "FSPROGRESS {broken");
  readImportLine(job, "[Merger] Merging formats into x.mp4");
  assert.equal(job.percent, 98);
});

test("imports end as done or failed, with yt-dlp's reason", async () => {
  const { root, library } = setup();
  const finish = async (body) => {
    library.env.ytdlp = fakeTool(root, "yt-dlp", body);
    const job = await library.startImport("https://www.youtube.com/watch?v=abc");
    while (job.status === "running") await new Promise((r) => setTimeout(r, 10));
    return job;
  };
  const ok = await finish("exit 0");
  assert.deepEqual([ok.status, ok.percent], ["done", 100]);
  const bad = await finish('echo "ERROR: [youtube] abc: Private video" >&2; echo "WARNING: later noise" >&2; exit 1');
  assert.deepEqual([bad.status, bad.message], ["failed", "[youtube] abc: Private video"]);
});

test("yt-dlp's part files are left out of scans", () => {
  assert.ok(isPartial("2024-01-01 Stream [abc].f137.mp4"));
  assert.ok(isPartial("x.temp.mp4"));
  assert.ok(isPartial("x.mp4.part"));
  assert.ok(!isPartial("2024-01-01 Stream [abc].mp4"));
});

test("settings: validated on save, secrets masked and kept", () => {
  const { sync } = setup();
  assert.throws(() => sync.replace([{ kind: "playlist", name: "Bad", url: "not a link" }]), /full playlist or channel link/);
  assert.throws(() => sync.replace([{ kind: "playlist", name: "Bad", url: "file:///etc/passwd" }]), /only http and https/);
  assert.throws(() => sync.replace([{ kind: "rclone", name: "Bad", remote: "--config=/x" }]), /remote:path/);
  assert.throws(() => sync.replace([{ kind: "platform", name: "Kick", platform: "kick", username: "me" }]), /Kick/);
  sync.replace([{ kind: "s3", name: "Bucket", enabled: true, everyMinutes: 1, maxItems: 9999, s3: { endpoint: "https://s3.example.com", bucket: "b", accessKeyId: "AK", secretAccessKey: "SK" } }]);
  const shown = sync.redacted()[0];
  assert.equal(shown.s3.secretAccessKey, "••••••••");
  assert.equal(shown.everyMinutes, 15, "at least every 15 minutes");
  assert.equal(shown.maxItems, 500);
  sync.replace([shown]);
  assert.equal(sync.sources[0].s3.secretAccessKey, "SK");
  // Saved to disk and read back by a fresh instance.
  const again = new SourceSync(sync.dataDir ?? path.dirname(sync["file"]), null, "t");
  assert.equal(again.sources[0].s3.secretAccessKey, "SK");
});

test("past broadcasts: runs yt-dlp on the channel's archive page and adds new videos", async () => {
  const { root, sync, library, mediaDir } = setup();
  // Fake yt-dlp: writes one video into the output folder and records it in the archive.
  sync.ytdlp = fakeTool(root, "yt-dlp", `
out=""; archive=""; prev=""
for a in "$@"; do
  [ "$prev" = "-o" ] && out="$a"
  [ "$prev" = "--download-archive" ] && archive="$a"
  prev="$a"
done
dir=$(dirname "$out")
if ! grep -q v1 "$archive" 2>/dev/null; then
  echo fake > "$dir/2024-05-01 First stream [v1].mp4"
  echo fake > "$dir/2024-05-02 Second [v2].f137.mp4"
  echo "youtube v1" >> "$archive"
fi
exit 0`);
  sync.replace([{ kind: "platform", name: "My past broadcasts", enabled: true, platform: "twitch", username: "MyName", maxItems: 5 }]);
  sync.runNow(sync.sources[0].id);
  await sync.idle();
  const s = sync.sources[0];
  assert.equal(s.lastOk, true, s.lastResult);
  assert.match(s.lastResult, /Fetched 1 new video, 1 added/);
  const args = readFileSync(sync.ytdlp + ".args", "utf8").split("\n");
  assert.equal(args.at(-2), "https://www.twitch.tv/myname/videos?filter=archives&sort=time");
  assert.equal(args.at(-3), "--", "the link comes after --, so it can't be read as an option");
  assert.ok(args.includes("--download-archive"));
  assert.equal(args[args.indexOf("--match-filter") + 1], "!is_live & live_status!=?is_upcoming", "videos without a live status get through");
  assert.equal(args[args.indexOf("--playlist-end") + 1], "5");
  assert.equal(library.items.length, 1, "the .f137 part file is not added");
  assert.equal(library.items[0].source.path, path.join("sync", "my-past-broadcasts", "2024-05-01 First stream [v1].mp4"));
  assert.ok(existsSync(path.join(mediaDir, library.items[0].source.path)));
  // Second run: nothing new.
  sync.runNow(s.id);
  await sync.idle();
  assert.equal(sync.sources[0].lastResult, "Up to date");
});

test("yt-dlp errors are reported, and a missing yt-dlp says how to fix it", async () => {
  const { root, sync } = setup();
  sync.ytdlp = fakeTool(root, "yt-dlp", `echo "ERROR: [twitch:videos] nobody: This channel does not exist" >&2; exit 1`);
  sync.replace([{ kind: "playlist", name: "P", enabled: true, url: "https://www.youtube.com/playlist?list=PL1" }]);
  sync.runNow(sync.sources[0].id);
  await sync.idle();
  assert.equal(sync.sources[0].lastOk, false);
  assert.match(sync.sources[0].lastResult, /This channel does not exist/);
  sync.ytdlp = path.join(root, "missing-tool");
  sync.runNow(sync.sources[0].id);
  await sync.idle();
  assert.match(sync.sources[0].lastResult, /Could not run yt-dlp/);
});

test("stopping ends a download in progress, including what the tool started", { skip: process.platform === "win32" }, async () => {
  const { root, sync } = setup();
  const pidFile = path.join(root, "child.pid");
  // Like the real yt-dlp app: a launcher that waits on a second process.
  sync.ytdlp = fakeTool(root, "yt-dlp", `sleep 60 &\necho $! > "${pidFile}.tmp"; mv "${pidFile}.tmp" "${pidFile}"\nwait`);
  sync.replace([{ kind: "platform", name: "Past", enabled: true, platform: "twitch", username: "MyName" }]);
  sync.runNow(sync.sources[0].id);
  while (!existsSync(pidFile)) await new Promise((r) => setTimeout(r, 20));
  const pid = Number(readFileSync(pidFile, "utf8"));
  process.kill(pid, 0); // running
  sync.stop();
  await sync.idle();
  await new Promise((r) => setTimeout(r, 100));
  assert.throws(() => process.kill(pid, 0), /ESRCH/);
  assert.equal(sync.sources[0].lastRunAt, null, "a run cut short is tried again on the next start");
  assert.equal(sync.sources[0].lastResult, "", "and isn't shown as an error");
});

test("S3 folder: lists, downloads only new videos, skips unsafe keys", async () => {
  const { sync, library, mediaDir } = setup();
  let gets = 0;
  const files = { "streams/2024/a.mp4": "AAAA", "streams/b.mkv": "BB", "streams/notes.txt": "x", "streams/../evil.mp4": "E" };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    assert.match(req.headers.authorization, /^AWS4-HMAC-SHA256 /);
    if (url.pathname === "/bucket" && url.searchParams.get("list-type") === "2") {
      const keys = Object.entries(files).filter(([k]) => k.startsWith(url.searchParams.get("prefix") ?? ""));
      res.setHeader("Content-Type", "application/xml");
      return res.end(`<?xml version="1.0"?><ListBucketResult>${keys.map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.length}</Size><ETag>"e"</ETag><LastModified>2024-01-01T00:00:00Z</LastModified></Contents>`).join("")}<IsTruncated>false</IsTruncated></ListBucketResult>`);
    }
    const key = decodeURIComponent(url.pathname.replace(/^\/bucket\//, ""));
    if (files[key]) {
      gets++;
      return res.end(files[key]);
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    sync.replace([{ kind: "s3", name: "Bucket", enabled: true, s3: { endpoint: `http://127.0.0.1:${server.address().port}`, region: "auto", bucket: "bucket", prefix: "streams/", accessKeyId: "AK", secretAccessKey: "SK", pathStyle: true } }]);
    sync.runNow(sync.sources[0].id);
    await sync.idle();
    assert.equal(sync.sources[0].lastOk, true, sync.sources[0].lastResult);
    assert.equal(gets, 2);
    assert.equal(readFileSync(path.join(mediaDir, "sync", "bucket", "2024", "a.mp4"), "utf8"), "AAAA");
    assert.ok(!existsSync(path.join(mediaDir, "sync", "evil.mp4")));
    assert.equal(library.items.length, 2);
    sync.runNow(sync.sources[0].id);
    await sync.idle();
    assert.equal(gets, 2, "files already here with the same size aren't downloaded again");
    assert.equal(sync.sources[0].lastResult, "Up to date");
    // Moving downloads doesn't fetch everything again.
    const drive = path.join(path.dirname(mediaDir), "drive");
    mkdirSync(drive);
    await library.setDownloads(drive);
    files["streams/c.mp4"] = "CCC";
    sync.runNow(sync.sources[0].id);
    await sync.idle();
    assert.equal(gets, 3, "only the new file");
    assert.ok(existsSync(path.join(drive, "ForeverStream", "chan", "sync", "bucket", "c.mp4")));
    // Without the drive nothing downloads, and it isn't counted as a check.
    renameSync(drive, drive + "-unplugged");
    sync.runNow(sync.sources[0].id);
    await sync.idle();
    assert.match(sync.sources[0].lastResult, /plugged in/);
    assert.equal(sync.sources[0].lastRunAt, null);
    assert.ok(!existsSync(drive));
  } finally {
    server.close();
  }
});

test("rclone folder: copies with video filters and counts what came in", async () => {
  const { root, sync, library } = setup();
  sync.rclone = fakeTool(root, "rclone", `
for a in "$@"; do dest="$a"; done
echo fake > "$dest/clip.mp4"
echo "INFO  : clip.mp4: Copied (new)" >&2
exit 0`);
  sync.replace([{ kind: "rclone", name: "Drive", enabled: true, remote: "gdrive:Streams" }]);
  sync.runNow(sync.sources[0].id);
  await sync.idle();
  assert.equal(sync.sources[0].lastOk, true, sync.sources[0].lastResult);
  assert.match(sync.sources[0].lastResult, /Fetched 1 new video/);
  const args = readFileSync(sync.rclone + ".args", "utf8").split("\n");
  assert.equal(args[0], "copy", "copy never deletes local files");
  assert.equal(args.at(-3), "gdrive:Streams");
  assert.ok(args.includes("--include") && args.includes("*.mp4"));
  assert.equal(library.items.length, 1);
});

test("library: turn many videos on or off at once", () => {
  const { library } = setup();
  library.items = ["a", "b", "c"].map((id) => ({ id: id.repeat(12), title: id, source: { type: "url", url: "https://x/" + id }, durationSec: 60, addedAt: new Date().toISOString(), originalDate: null, enabled: true, plays: 0, lastPlayedAt: null, error: id === "c" ? "Problem playing" : null }));
  assert.equal(library.setEnabled(["aaaaaaaaaaaa", "bbbbbbbbbbbb", "zzz", 5], false), 2);
  assert.deepEqual(library.items.map((i) => i.enabled), [false, false, true]);
  assert.equal(library.setEnabled(["cccccccccccc"], true), 0, "already on");
  library.items[2].enabled = false;
  assert.equal(library.setEnabled(["cccccccccccc"], true), 1);
  assert.equal(library.items[2].error, null, "turning a video back on gives it another try");
  assert.throws(() => library.setEnabled("all", true), /list/);
});
