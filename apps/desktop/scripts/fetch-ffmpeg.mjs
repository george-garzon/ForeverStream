// Download a pinned ffmpeg build for Windows into vendor/ffmpeg and check it against a known hash.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const VERSION = "9.1";
const SHA256 = "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd";
const NAME = `ffmpeg-${VERSION}-essentials_build`;
const URL = `https://github.com/GyanD/codexffmpeg/releases/download/${VERSION}/${NAME}.zip`;

const vendor = path.resolve(import.meta.dirname, "../vendor");
const out = path.join(vendor, "ffmpeg");
const marker = path.join(out, "VERSION");
if (existsSync(marker) && readFileSync(marker, "utf8") === SHA256) process.exit(0);

console.log(`Downloading ffmpeg ${VERSION} (about 115 MB)`);
const res = await fetch(URL);
if (!res.ok) throw new Error(`Download failed: ${res.status}`);
const zip = Buffer.from(await res.arrayBuffer());
const hash = createHash("sha256").update(zip).digest("hex");
if (hash !== SHA256) throw new Error(`ffmpeg download has the wrong hash: ${hash}`);

const tmp = path.join(vendor, "unpack");
rmSync(tmp, { recursive: true, force: true });
rmSync(out, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
mkdirSync(out, { recursive: true });
writeFileSync(path.join(tmp, "ffmpeg.zip"), zip);
// Windows ships bsdtar, which reads zip files. Git Bash's own tar doesn't, so use the full path.
execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", "ffmpeg.zip"], { cwd: tmp });
for (const [from, to] of [["bin/ffmpeg.exe", "ffmpeg.exe"], ["bin/ffprobe.exe", "ffprobe.exe"], ["LICENSE", "LICENSE.txt"], ["README.txt", "README.txt"]]) {
  cpSync(path.join(tmp, NAME, from), path.join(out, to));
}
rmSync(tmp, { recursive: true, force: true });
writeFileSync(marker, SHA256);
console.log("ffmpeg is ready");
