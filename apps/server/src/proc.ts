import { spawn, type ChildProcess } from "node:child_process";

/**
 * Stops a tool and everything it started. The yt-dlp app is a launcher around a second process, and that
 * one runs ffmpeg, so stopping only the process we spawned can leave a download running on its own.
 * On Mac and Linux the tool has to be started with `detached`, so it has a process group of its own.
 */
export function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => child.kill());
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch { /* already gone */ }
}
