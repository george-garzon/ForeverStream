# ForeverStream auto clips (first version)

A separate worker that finds clip-worthy moments in a channel's past streams, renders them as 1080x1920 clips and puts them in a review queue in the dashboard. Approved clips can be posted to YouTube Shorts with your own Google OAuth app. Posting is off by default.

## How it works

| Step | What happens | Tool |
|---|---|---|
| Volume | Short-term loudness every 100 ms, compared with the stream's own median | FFmpeg `ebur128` |
| Scene cuts | Hard cuts, so clips start and end cleanly | FFmpeg scene detection |
| Chat | Messages per 5 s against the 2 minutes before, plus preset keywords and emotes | chat log next to the video |
| Score | Each second gets a 0 to 1 score; spikes become moments with lead-in, a minimum and maximum length and a cooldown | `clipper/scoring.py` |
| Render | Webcam on top and stream below, or the full frame on a blurred background, with burned-in captions | FFmpeg, one pass |
| Captions | Word timestamps, shown three words at a time with the spoken word lit up | faster-whisper (optional) |
| Webcam finder | Suggests the webcam box; you confirm or draw it | MediaPipe face detector (optional) |
| Post | Resumable upload of an approved clip | YouTube Data API `videos.insert` |

Presets (hype, funny, clutch, chill) are starting values from the research and should be tuned on real streams. Every value can be overridden per channel.

Chat logs are read from a file next to the video with the same name: `video.chat.json` (TwitchDownloader or chat-downloader JSON), `video.live_chat.json` (yt-dlp YouTube chat replay), `video.rechat.json`, `video.chat.jsonl` or `video.chat.csv` with `t,user,text`. Past broadcasts imported from the dashboard save the chat replay automatically when the site offers one. Without a chat log, only volume is used.

Viewers can also type `!clip` in the 24/7 channel's chat. That marks the last 25 seconds of the rerun for the review queue (one per 2 minutes).

## Run it

With Docker, from `apps/server`:

```sh
# in .env
CLIPPER_URL=http://clipper:8090
CLIPPER_TOKEN=a-long-random-string

docker compose --profile clips up -d --build
```

Without Docker (needs Python 3.11+ and FFmpeg):

```sh
cd apps/clipper
pip install -r requirements-ml.txt   # optional: captions and webcam finder
CLIPPER_TOKEN=a-long-random-string MEDIA_DIR=/path/to/media python3 -m clipper
# and start the ForeverStream server with CLIPPER_URL=http://127.0.0.1:8090 and the same CLIPPER_TOKEN
```

The clipper reads the media folder read-only and listens only for the ForeverStream server, which checks who is signed in before it forwards anything. Captions download the Whisper model (`WHISPER_MODEL`, default `small`) from Hugging Face the first time they run.

## YouTube Shorts setup

You do this once, with the Google account that owns the YouTube channel. Nothing is created for you.

1. In the Google Cloud console, create a project and enable **YouTube Data API v3**.
2. Under **Google Auth Platform**, set up the consent screen as **External** and add yourself as a test user.
3. Create an **OAuth client** of type **Desktop app**. Copy its client ID and client secret.
4. On a computer with a browser, get a refresh token:
   ```sh
   cd apps/clipper
   python3 -m clipper.youtube_auth --client-id YOUR_ID --client-secret YOUR_SECRET
   ```
   Open the link it prints, allow uploads, and copy the refresh token it prints.
5. In the dashboard, open **Clips**, paste the three values under **YouTube Shorts**, pick who can see new posts (private by default), turn on **Allow posting to YouTube** and save.

Notes:

- While the consent screen is in **Testing**, Google expires refresh tokens after 7 days. Publishing the app (it stays unverified, which is fine for your own channel) avoids that.
- The default quota allows about 100 uploads a day per project. The daily cap in the dashboard defaults to 10.
- Clips are posted one at a time when you press **Post to YouTube** on an approved clip. Nothing posts on its own.
- Vertical videos up to 3 minutes count as Shorts. Shorts over 1 minute with a copyright claim are blocked, so keep game music in mind.

## Licences

The clipper's own code is plain Python. FFmpeg from Debian or Alpine includes GPL parts such as libx264. If you plan to sell a product built on this, use an LGPL FFmpeg build with OpenH264 (`CLIP_ENCODER=auto` picks it when present) and have the licences checked. YOLO (AGPL) is deliberately not used.

## Tests

```sh
cd apps/clipper && python3 -m unittest discover -s tests
```
