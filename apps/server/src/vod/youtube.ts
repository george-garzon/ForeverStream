import { open, stat } from "node:fs/promises";

/**
 * YouTube uploads with the user's own OAuth client and refresh token (scope youtube, so the video can be added
 * to a playlist). Nothing here creates projects or credentials; see the self-host guide.
 */
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
export const PLAYLIST_URL = "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet";
export const SCOPE = "https://www.googleapis.com/auth/youtube";

const CHUNK = 64 * 256 * 1024; // 16 MiB, a multiple of 256 KiB as the API requires

export interface YouTubeCreds {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export const urls = { token: TOKEN_URL, upload: UPLOAD_URL, playlist: PLAYLIST_URL };

async function errorText(res: Response): Promise<string> {
  return (await res.text().catch(() => "")).slice(0, 300);
}

export async function accessToken(c: YouTubeCreds): Promise<string> {
  if (!c.clientId || !c.clientSecret || !c.refreshToken) throw new Error("YouTube needs a client ID, client secret and refresh token");
  const res = await fetch(urls.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: "refresh_token" }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Google sign-in failed (${res.status}): ${await errorText(res)}`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Google didn't return an access token");
  return data.access_token;
}

/**
 * Resumable upload in 16 MiB chunks, so a dropped connection only repeats one chunk.
 * Returns the new video's id.
 */
export async function uploadVideo(
  file: string,
  meta: { title: string; description: string; privacy: string; categoryId: string },
  token: string,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const size = (await stat(file)).size;
  const privacy = ["private", "unlisted", "public"].includes(meta.privacy) ? meta.privacy : "private";
  const init = await fetch(urls.upload, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(size),
    },
    body: JSON.stringify({
      snippet: { title: meta.title.slice(0, 100), description: meta.description.slice(0, 4900), categoryId: meta.categoryId || "20" },
      status: { privacyStatus: privacy, selfDeclaredMadeForKids: false },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!init.ok) throw new Error(`YouTube refused the upload (${init.status}): ${await errorText(init)}`);
  const location = init.headers.get("location");
  if (!location) throw new Error("YouTube didn't return an upload address");

  const fh = await open(file, "r");
  try {
    let offset = 0;
    let attempts = 0;
    while (offset < size) {
      const len = Math.min(CHUNK, size - offset);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, offset);
      let res: Response;
      try {
        res = await fetch(location, {
          method: "PUT",
          headers: { "Content-Length": String(len), "Content-Range": `bytes ${offset}-${offset + len - 1}/${size}` },
          body: new Uint8Array(buf),
          signal: AbortSignal.timeout(10 * 60_000),
        });
      } catch (err) {
        if (++attempts > 5) throw err;
        await new Promise((r) => setTimeout(r, 2000 * attempts));
        offset = await resumeOffset(location, size);
        continue;
      }
      if (res.status === 308) {
        const range = res.headers.get("range");
        // No Range header means YouTube kept nothing yet, so start again from the beginning.
        offset = range ? Number(range.split("-")[1]) + 1 : 0;
        attempts = 0;
        onProgress?.(offset / size);
        continue;
      }
      if (res.ok) {
        onProgress?.(1);
        const data = (await res.json()) as { id: string };
        return data.id;
      }
      if (res.status >= 500 && ++attempts <= 5) {
        await new Promise((r) => setTimeout(r, 2000 * attempts));
        offset = await resumeOffset(location, size);
        continue;
      }
      throw new Error(`The upload failed (${res.status}): ${await errorText(res)}`);
    }
    throw new Error("The upload ended without a video id");
  } finally {
    await fh.close();
  }
}

async function resumeOffset(location: string, size: number): Promise<number> {
  const res = await fetch(location, { method: "PUT", headers: { "Content-Length": "0", "Content-Range": `bytes */${size}` } });
  const range = res.headers.get("range");
  return res.status === 308 && range ? Number(range.split("-")[1]) + 1 : 0;
}

export async function addToPlaylist(playlistId: string, videoId: string, token: string): Promise<void> {
  const res = await fetch(urls.playlist, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Couldn't add the video to the playlist (${res.status}): ${await errorText(res)}`);
}
