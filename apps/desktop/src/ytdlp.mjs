// Keeps a current yt-dlp next to the app's data. It changes often because the sites it reads do, so it isn't bundled.
import { net } from "electron";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

const LATEST = "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest";
const ASSET = process.platform === "darwin" ? "yt-dlp_macos" : "yt-dlp.exe";

export async function updateYtdlp(exe) {
  const versionFile = exe + ".version";
  const current = existsSync(exe) && existsSync(versionFile) ? readFileSync(versionFile, "utf8") : null;
  const res = await net.fetch(LATEST, { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const release = await res.json();
  if (release.tag_name === current) return;
  const asset = release.assets.find((a) => a.name === ASSET);
  if (!asset?.digest?.startsWith("sha256:")) throw new Error("The release has no checksum");
  const file = await net.fetch(asset.browser_download_url);
  if (!file.ok) throw new Error(`Download answered ${file.status}`);
  const data = Buffer.from(await file.arrayBuffer());
  if ("sha256:" + createHash("sha256").update(data).digest("hex") !== asset.digest) throw new Error("The download doesn't match its checksum");
  mkdirSync(path.dirname(exe), { recursive: true });
  writeFileSync(exe + ".new", data);
  chmodSync(exe + ".new", 0o755);
  renameSync(exe + ".new", exe); // fails while a download is running; the next check tries again
  writeFileSync(versionFile, release.tag_name);
}
