"""Upload a clip to YouTube as a Short with the user's own OAuth client and refresh token.

Nothing here creates projects or credentials. See apps/clipper/README.md for the setup steps."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

TOKEN_URL = "https://oauth2.googleapis.com/token"
UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status"
SCOPE = "https://www.googleapis.com/auth/youtube.upload"


class YouTubeError(Exception):
    pass


def _post_form(url: str, data: dict) -> dict:
    req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode(), method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise YouTubeError(f"Google sign-in failed ({e.code}): {e.read()[:300].decode(errors='replace')}") from e


def access_token(client_id: str, client_secret: str, refresh_token: str) -> str:
    if not (client_id and client_secret and refresh_token):
        raise YouTubeError("YouTube needs a client ID, client secret and refresh token in the clip settings")
    data = _post_form(TOKEN_URL, {
        "client_id": client_id, "client_secret": client_secret, "refresh_token": refresh_token, "grant_type": "refresh_token",
    })
    tok = data.get("access_token")
    if not tok:
        raise YouTubeError("Google didn't return an access token")
    return tok


def upload(file: Path, title: str, description: str, privacy: str, category: str, token: str, tags: list[str] | None = None) -> str:
    """Resumable upload. Returns the new video's id."""
    meta = {
        "snippet": {"title": title[:100], "description": description[:4900], "categoryId": category or "20", "tags": (tags or [])[:15]},
        "status": {"privacyStatus": privacy if privacy in ("private", "unlisted", "public") else "private", "selfDeclaredMadeForKids": False},
    }
    body = json.dumps(meta).encode()
    size = file.stat().st_size
    init = urllib.request.Request(UPLOAD_URL, data=body, method="POST", headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": str(size),
    })
    try:
        with urllib.request.urlopen(init, timeout=60) as r:
            location = r.headers.get("Location")
    except urllib.error.HTTPError as e:
        raise YouTubeError(f"YouTube refused the upload ({e.code}): {e.read()[:300].decode(errors='replace')}") from e
    if not location:
        raise YouTubeError("YouTube didn't return an upload address")
    with file.open("rb") as fh:
        put = urllib.request.Request(location, data=fh, method="PUT", headers={"Content-Type": "video/mp4", "Content-Length": str(size)})
        try:
            with urllib.request.urlopen(put, timeout=1800) as r:
                return json.loads(r.read())["id"]
        except urllib.error.HTTPError as e:
            raise YouTubeError(f"The upload failed ({e.code}): {e.read()[:300].decode(errors='replace')}") from e
