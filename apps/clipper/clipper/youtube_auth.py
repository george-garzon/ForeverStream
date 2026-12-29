"""Get a YouTube refresh token for your own Google OAuth client (Desktop app type).

Run on a computer with a browser:
    python -m clipper.youtube_auth --client-id ID --client-secret SECRET
It prints a link to open, waits for Google to send you back to this computer, and prints the refresh token.
Paste the client ID, secret and refresh token into the dashboard's clip settings."""

from __future__ import annotations

import argparse
import hashlib
import base64
import http.server
import secrets
import urllib.parse

from .youtube import SCOPE, TOKEN_URL, _post_form


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--client-id", required=True)
    ap.add_argument("--client-secret", required=True)
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()

    redirect = f"http://127.0.0.1:{args.port}/"
    state = secrets.token_urlsafe(16)
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": args.client_id, "redirect_uri": redirect, "response_type": "code", "scope": SCOPE,
        "access_type": "offline", "prompt": "consent", "state": state,
        "code_challenge": challenge, "code_challenge_method": "S256",
    })
    print("Open this link, sign in with the Google account that owns your YouTube channel, and allow uploads:\n")
    print(url + "\n")

    result: dict = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if q.get("state", [""])[0] != state or "code" not in q:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b"Sign-in didn't complete. You can close this tab.")
                return
            result["code"] = q["code"][0]
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"Done. You can close this tab and go back to the terminal.")

        def log_message(self, *a):
            pass

    server = http.server.HTTPServer(("127.0.0.1", args.port), Handler)
    while "code" not in result:
        server.handle_request()
    tokens = _post_form(TOKEN_URL, {
        "code": result["code"], "client_id": args.client_id, "client_secret": args.client_secret,
        "redirect_uri": redirect, "grant_type": "authorization_code", "code_verifier": verifier,
    })
    if "refresh_token" not in tokens:
        raise SystemExit("Google didn't return a refresh token. Remove the app's access in your Google account settings and try again.")
    print("Refresh token (keep it secret):\n")
    print(tokens["refresh_token"])


if __name__ == "__main__":
    main()
