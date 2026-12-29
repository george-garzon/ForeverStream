# ForeverStream

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/shots/app-library-dark.webp" />
  <img src="apps/web/public/shots/app-library-light.webp" alt="The ForeverStream Mac app: the Library tab with a grid of past streams, and the channel on air" width="100%" />
</picture>

Replay your past streams around the clock on a second channel you own. ForeverStream is open source and self-hosted.

**[Download the desktop app](https://github.com/george-garzon/ForeverStream/releases)** for Mac (Apple silicon) or Windows.

| Part | Folder | What it is |
|---|---|---|
| Website | `apps/web` | Next.js marketing site and docs: landing page, feature guides, self-host guide, extension page |
| Server | `apps/server` | The 24/7 streaming app with a web dashboard (email-code sign-in, team accounts, analytics) |
| Desktop app | `apps/desktop` | Mac and Windows app (preview): the server and dashboard in one installer, playing recordings straight from your computer |
| Extension | `apps/extension` | Chrome extension: now playing, up next, live badge and go-live notifications |
| Auto clips | `apps/clipper` | Optional Python worker: finds moments from chat and volume, renders vertical clips, review queue, YouTube Shorts |
| Design | `taste/foreverstream` | The design taste canvas: tokens, rules and reference pieces |

## What the server does

- Runs several 24/7 channels on one server, each with its own videos (`media/<channel>`), destinations, chat bot and analytics.
- Plays a library of your videos (media folder, direct links, YouTube and Twitch imports via yt-dlp, or YouTube playlists streamed without downloading) in order, newest first, shuffle or smart shuffle, forever.
- Sends one encode to several RTMP destinations at once (Twitch, YouTube, Kick, any RTMP server) without dropping the connection between videos.
- Starts a new broadcast before Twitch's 48-hour limit and resumes the same video. Retries on failures and resumes after a server restart.
- On air: relay your live stream when you're on and go back to the loop after, schedule blocks that play one folder at set times, and FFmpeg overlays (now playing, countdown to your next live stream, a sponsor image).
- Optional stinger clip between videos, a rerun label in the stream title, and title updates per video on Twitch.
- Twitch chat bot (`!now`, `!next`, `!live`, `!vote`, `!skip` for mods), chat voting on the next video, and go-live alerts in chat and Discord when your main channel starts.
- Automatic sources: pull new videos from your Twitch or YouTube past broadcasts, a YouTube playlist, an S3 folder, or Google Drive and Dropbox through rclone. Pick what plays with filters (date range, source, length, never played) and turn whole filtered sets on or off.
- VOD uploader: records your own stream from OBS over SRT (with a passphrase) using FFmpeg, relays it on to Twitch or Kick, then makes an MP4 (copied without re-encoding, or normalized to 1080p30) and sends it to YouTube with a playlist (private by default), S3-compatible storage and the 24/7 library. Setup steps are in the self-host guide under "Record and upload your streams".
- Dashboard with sign-in by emailed one-time code, owner, editor and viewer roles, analytics (uptime, viewers, chat, most aired videos) and a public status feed for the extension.
- Monetization in the Analytics tab: progress toward YouTube, Twitch and Kick earning thresholds, a check of each channel's setup against their rules for reruns, and the earnings each platform's API shares. Thresholds and sources are in `apps/server/src/monetization/requirements.ts`; the research behind them is in [docs/monetization-research.md](docs/monetization-research.md).

## Run it

```sh
# Server (Docker, includes ffmpeg and yt-dlp)
cd apps/server
cp .env.example .env    # set ADMIN_TOKEN and OWNER_EMAIL, optionally SMTP_URL
docker compose up -d --build
# Dashboard: http://localhost:8080   (preview it with sample data at http://localhost:8080/?demo)

# Or without Docker (needs Node 20+ and ffmpeg)
npm install
npm run build -w @foreverstream/server
ADMIN_TOKEN=change-me OWNER_EMAIL=you@example.com npm start -w @foreverstream/server

# Windows desktop app (details in apps/desktop/README.md)
npm install && npm install --prefix apps/desktop
npm run dist --prefix apps/desktop    # writes apps/desktop/dist/ForeverStream-Setup-<version>.exe

# Website
npm run dev:web                       # http://localhost:3000
docker build -f apps/web/Dockerfile -t foreverstream-web .   # self-host the site
# Coolify: Docker Compose build pack with docker-compose.coolify.yml (website only; steps are in the file)

# Extension
npm run build -w @foreverstream/extension
# chrome://extensions > Developer mode > Load unpacked > apps/extension/dist/extension
```

### Hosted customers

A customer you host logs in on the website and runs their channel at `/account`: start, stop, skip, play next, turn videos on and off, and analytics. Stream keys and settings stay on their server. To connect a customer, add them to `hosts.json` in the website's `DATA_DIR`. No restart is needed.

```json
{
  "customer@example.com": {
    "url": "https://their-server.example.com",
    "token": "that server's ADMIN_TOKEN",
    "channels": ["short-name"],
    "plan": { "storageGb": 500, "channels": 3, "quality": "1080p30" }
  }
}
```

`channels` and `plan` are optional. Set `channels` whenever customers share a server: without it, the customer can run every channel there. The file holds admin tokens, so keep it readable only by the website, and use `https` addresses.

### Channel pages for hosted customers

A customer whose video storage you host gets a public page at `/channel/<name>` with their past streams, a library of collections (games, series, topics) and a player. They pick the name, choose what shows and sort their videos at `/account/channel`.

1. Set the `HOSTED_S3_*` values from `apps/web/.env.example` to the bucket you keep customers' videos in.
2. On the customer's server, turn on S3 storage in the VOD uploader with that bucket and a prefix of their own, such as `customers/night-owl/`.
3. Name the same folder in `hosts.json` in the website's `DATA_DIR`, by the email the customer logs in with. It goes in the same entry as `url` and `token`:

```json
{ "customer@example.com": { "url": "…", "token": "…", "storage": "customers/night-owl/" } }
```

Remove `storage` and the page goes offline at once; links to videos already open keep playing for up to a day. Everything in the folder is offered to that customer, so never give two customers the same one.

Full setup, settings and API reference: the self-host page of the website (`apps/web/app/self-host/page.tsx`).

How each feature works: the guides at `/docs` on the website (`apps/web/app/docs`). The dashboard has a short version on each tab (`apps/server/public/help.js`); set `DOCS_URL` to the website's address to link them to the full guides. When a feature changes, update both.

## Use it responsibly

Only rebroadcast content you own or have permission to use, label the channel as reruns, and follow each platform's current rules.
