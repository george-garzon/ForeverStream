// Download a pinned ffmpeg build for Windows or a Mac with Apple silicon into vendor/ffmpeg and check it against a known hash.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const VERSION = "9.1";
const SHA256 = "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd";
const NAME = `ffmpeg-${VERSION}-essentials_build`;
const URL = `https://github.com/GyanD/codexffmpeg/releases/download/${VERSION}/${NAME}.zip`;

const vendor = path.resolve(import.meta.dirname, "../vendor");
const out = path.join(vendor, "ffmpeg");
const marker = path.join(out, "VERSION");
if (process.platform === "darwin") {
  await fetchMac();
  process.exit(0);
}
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

async function fetchMac() {
  if (process.arch !== "arm64") throw new Error("Only Macs with Apple silicon are supported so far");
  const release = "b6.1.1";
  const files = [
    ["ffmpeg-darwin-arm64", "ffmpeg", "a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584"],
    ["ffprobe-darwin-arm64", "ffprobe", "bb2db6f5d8cef919da12fbf592119a987202a8c060a886f3cab091f9cab90b64"],
    ["darwin-arm64.LICENSE", "LICENSE.txt", "cb48bf09a11f5fb576cddb0431c8f5ed0a60157a9ec942adffc13907cbe083f2"],
    ["darwin-arm64.README", "README.txt", "05ba4b92c96605434b1aaae3eedf5a2c280c9607bf78ffca9a5b536d9af2dc6a"],
  ];
  const id = files.map((f) => f[2]).join();
  if (existsSync(marker) && readFileSync(marker, "utf8") === id) return;
  console.log("Downloading ffmpeg for Mac (about 90 MB)");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [name, to, sha256] of files) {
    const res = await fetch(`https://github.com/eugeneware/ffmpeg-static/releases/download/${release}/${name}`);
    if (!res.ok) throw new Error(`Download failed: ${res.status}`);
    const data = Buffer.from(await res.arrayBuffer());
    const got = createHash("sha256").update(data).digest("hex");
    if (got !== sha256) throw new Error(`${name} has the wrong hash: ${got}`);
    writeFileSync(path.join(out, to), data);
    if (!to.endsWith(".txt")) chmodSync(path.join(out, to), 0o755);
  }
  writeFileSync(marker, id);
  console.log("ffmpeg is ready");
}
