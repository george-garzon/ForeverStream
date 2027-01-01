import type { Metadata } from "next";
import { IconServer } from "../components/Icons";
import { SectionLabel } from "../components/SectionLabel";
import { REPO_URL } from "../site";

export const metadata: Metadata = {
  title: "Self-host",
  description: "Install ForeverStream with Docker or Node and run your own 24/7 rerun channel.",
};

function Code({ children }: { children: string }) {
  return <pre className="code">{children}</pre>;
}

export default function SelfHost() {
  return (
    <article className="doc tone-blue">
      <SectionLabel icon={<IconServer />}>Self-host guide</SectionLabel>
      <h1>Run ForeverStream on your own machine.</h1>
      <p className="lede">
        One container plays your library around the clock, sends it to every platform you add, and serves the dashboard and the status feed the
        extension reads.
      </p>
      <p>This page covers installing and connecting everything. For how each feature works day to day, read the <a href="/docs">feature guides</a>.</p>

      <h2 id="install">1. Install</h2>
      <h3 id="with-docker">With Docker (recommended)</h3>
      <p>The image includes ffmpeg and yt-dlp. Your settings live in <code className="inline">./data</code> and your videos in <code className="inline">./media</code>.</p>
      <Code>{`git clone ${REPO_URL}.git
cd ForeverStream/apps/server
cp .env.example .env        # then set ADMIN_TOKEN to a long random string
docker compose up -d --build`}</Code>
      <h3 id="without-docker">Without Docker</h3>
      <p>You need Node 20 or newer and ffmpeg. Install yt-dlp too if you want to import past broadcasts from links.</p>
      <Code>{`cd ForeverStream
npm install
npm run build -w @foreverstream/server
ADMIN_TOKEN=your-long-token MEDIA_DIR=/path/to/videos npm start -w @foreverstream/server`}</Code>

      <h2 id="sign-in">2. Sign in</h2>
      <p>
        Set <code className="inline">OWNER_EMAIL</code> to your email and <code className="inline">SMTP_URL</code> to your mail server, then open{" "}
        <code className="inline">http://your-server:8080</code>, enter your email and type the six-digit code you receive. Codes work once, expire in ten
        minutes and are rate limited.
      </p>
      <p>
        Without <code className="inline">SMTP_URL</code>, codes are printed in the server&apos;s console output (<code className="inline">docker compose logs</code>),
        which is fine when you are the only person. The admin token still works as a way in and for scripts. If you left{" "}
        <code className="inline">ADMIN_TOKEN</code> empty, the server makes one on first start and saves it to <code className="inline">data/admin-token</code>.
      </p>
      <h3 id="team-accounts">Team accounts</h3>
      <p>Owners add people on the Team tab. Each person signs in with their own email.</p>
      <table>
        <thead><tr><th>Role</th><th>Can do</th></tr></thead>
        <tbody>
          <tr><td>Owner</td><td>Everything, plus adding and removing channels, managing the team and reading the server log.</td></tr>
          <tr><td>Editor</td><td>Start, stop and skip, manage the library, destinations and settings of every channel.</td></tr>
          <tr><td>Viewer</td><td>See what is playing, the library and analytics. Changes nothing.</td></tr>
        </tbody>
      </table>
      <p>The Account tab lists the devices you are signed in on, and lets you sign any of them out.</p>
      <h3 id="several-channels">Several channels</h3>
      <p>
        One server can run several 24/7 channels, for example your gameplay archive and a separate music channel. Owners add them on the Channels
        tab. Each channel has its own videos, play order, destinations, chat bot, alerts and analytics, and the switcher at the top of the dashboard
        moves between them. A channel&apos;s videos go in its own folder inside the media folder, named after the channel, such as{" "}
        <code className="inline">media/speedrun-archive</code>. Each channel that streams at the same time needs its own share of CPU when it re-encodes.
      </p>
      <h3 id="analytics">Analytics</h3>
      <p>
        For the channel you have open, the Analytics tab shows uptime, hours on air, average and peak viewers, chat messages, commands, votes and the most aired videos for the last
        24 hours, 7, 30 or 90 days. Viewer counts come from the rerun channel on Twitch once a minute, so they need Twitch connected. Numbers are kept
        on your server for 90 days and never name individual viewers.
      </p>

      <h2 id="add-your-videos">3. Add your videos</h2>
      <p>The server starts with one channel, whose videos live in <code className="inline">media/my-channel</code>.</p>
      <ul>
        <li><strong>Files:</strong> copy videos into the channel&apos;s folder (subfolders are fine) and press <em>Scan media folder</em>.</li>
        <li><strong>Past broadcasts:</strong> paste a YouTube or Twitch video link and choose <em>Download</em>. It lands in the channel&apos;s <code className="inline">imports</code> folder.</li>
        <li><strong>Direct links:</strong> choose <em>Stream from the link</em> for a video file or HLS address that ffmpeg can read.</li>
      </ul>
      <p>Only add videos you own or have permission to rebroadcast. Removing an item from the library never deletes the file.</p>
      <h3 id="pick-what-plays">Pick what plays</h3>
      <p>
        Each video has an <em>On</em> box. Only videos that are on go into the rotation. Filter the list by title, date range,
        where a video came from, length, or whether it has been played, then use <em>Turn on all shown</em> or
        {" "}<em>Turn off all shown</em> to change everything the filter shows at once.
      </p>
      <h3 id="sources">Automatic sources</h3>
      <p>Under <em>Automatic sources</em> on the Library tab, a channel can pull in new videos on its own. Each source checks on a timer you set (every 15 minutes at the most) and files land in <code className="inline">media/&lt;channel&gt;/sync/&lt;source&gt;</code>. Nothing is deleted here when it disappears from the source.</p>
      <ul>
        <li><strong>My past broadcasts:</strong> pick Twitch or YouTube and type your channel name. ForeverStream reads that channel&apos;s past broadcasts page with yt-dlp and downloads the newest ones it doesn&apos;t have yet. Kick isn&apos;t supported: it has no past broadcasts page that tools can read, so import Kick VODs one link at a time.</li>
        <li><strong>Playlist or channel link:</strong> any YouTube playlist or channel page that yt-dlp can list. It can also <a href="/docs/library#stream-youtube">stream them without downloading</a>.</li>
        <li><strong>S3 folder:</strong> an S3-compatible bucket and folder (Amazon S3, Cloudflare R2, Backblaze B2, MinIO). Use an access key that can only read that bucket.</li>
        <li><strong>Google Drive, Dropbox and more:</strong> through rclone, which the Docker image includes. Run <code className="inline">docker compose exec foreverstream rclone config --config /data/rclone.conf</code> once to add a remote, then enter it as <code className="inline">remote:folder</code>, for example <code className="inline">gdrive:Streams</code>.</li>
      </ul>
      <p>
        Platforms&apos; terms: YouTube&apos;s terms don&apos;t allow downloading videos except through YouTube&apos;s own
        features or with its written permission, and that includes your own channel. Twitch offers no supported way for
        apps to download VODs. Downloading your own past broadcasts this way may go against those terms and could put your
        account at risk. The safest ways to get your own footage are recording on the Uploads tab, YouTube Studio&apos;s
        download button, and cloud folders you control.
      </p>

      <h2 id="add-a-destination">4. Add a destination</h2>
      <p>Use a separate channel for reruns, so your main channel stays yours.</p>
      <table>
        <thead><tr><th>Platform</th><th>Server address</th><th>Stream key</th></tr></thead>
        <tbody>
          <tr><td>Twitch</td><td><code className="inline">rtmp://live.twitch.tv/app</code></td><td>Creator dashboard, Settings, Stream</td></tr>
          <tr><td>YouTube</td><td><code className="inline">rtmp://a.rtmp.youtube.com/live2</code></td><td>YouTube Studio, Go live, Stream</td></tr>
          <tr><td>Kick</td><td>The RTMPS address shown in your Kick dashboard</td><td>Kick dashboard, Settings, Stream key</td></tr>
          <tr><td>Custom</td><td>Any RTMP or RTMPS address</td><td>Whatever that server expects, or leave it empty</td></tr>
        </tbody>
      </table>
      <p>Then press <em>Start</em> on the Overview tab.</p>

      <h2 id="config">5. Chat bot and go-live alerts (optional)</h2>
      <ol>
        <li>Register an application in the Twitch developer console and copy its <strong>Client ID</strong>.</li>
        <li>Get a user access token for the <strong>rerun</strong> account with the scopes <code className="inline">chat:read chat:edit channel:manage:broadcast</code>.</li>
        <li>In Settings, turn on <em>Connect to Twitch</em>, then fill in the rerun channel login, the token, the Client ID and your main channel login.</li>
        <li>Optional: paste a Discord webhook link to post go-live alerts in your server too.</li>
      </ol>
      <p>Chat commands: <code className="inline">!now</code>, <code className="inline">!next</code>, <code className="inline">!live</code>, <code className="inline">!vote</code> and, for moderators, <code className="inline">!skip</code>. Every reply is a template you can rewrite.</p>

      <h2 id="vods">6. Record and upload your streams (optional)</h2>
      <p>
        The Uploads tab records your own live streams and turns each one into an MP4. It can send the MP4 to YouTube
        (into a playlist, private or unlisted by default), to S3-compatible storage, and into the channel&apos;s 24/7
        library. Everything is off until you turn it on, and the server never downloads anyone else&apos;s streams.
      </p>
      <h3 id="record-from-obs">Record from OBS</h3>
      <ol>
        <li>On the Uploads tab, turn on <em>Record streams sent from OBS</em> and save. The tab shows an SRT address with a passphrase.</li>
        <li>Open the UDP port (9000 by default) on your firewall. With Docker, the compose file already maps <code className="inline">9000:9000/udp</code>. Give each recording channel its own port and add a line for it.</li>
        <li>In OBS, open Settings, Stream, pick <em>Custom</em>, paste the SRT address as the server and leave the key empty.</li>
        <li>To keep streaming to Twitch or Kick, add them under <em>Relay while recording</em>. ForeverStream passes the stream on as it records, so you stream once.</li>
      </ol>
      <p>
        Twitch and Kick don&apos;t offer a way for apps to download your past broadcasts, so recording at the source is
        the reliable way. For older streams, download them yourself from the platform and drop the files in
        {" "}<code className="inline">media/&lt;channel&gt;/inbox</code>. They&apos;re picked up once they stop growing.
      </p>
      <h3 id="where-ffmpeg-comes-in">Where FFmpeg comes in</h3>
      <ul>
        <li><strong>Recording:</strong> FFmpeg listens for OBS on SRT and writes the packets to a file as they arrive, with no re-encoding. The same process relays to Twitch or Kick.</li>
        <li><strong>MP4:</strong> when you stop, FFmpeg copies the recording into an MP4 without re-encoding. With <em>Re-encode to 1080p30</em> on, it makes an H.264 and AAC file with steady keyframes, which plays smoothly in the 24/7 loop.</li>
      </ul>
      <h3 id="youtube-setup">YouTube setup</h3>
      <ol>
        <li>In the Google Cloud console, create a project and turn on the <strong>YouTube Data API v3</strong>.</li>
        <li>Set up the OAuth consent screen. While the app is in testing, add your own Google account as a test user.</li>
        <li>Create an OAuth client ID of type <strong>Desktop app</strong> and copy the client ID and secret.</li>
        <li>
          On the server, run{" "}
          <code className="inline">YT_CLIENT_ID=… YT_CLIENT_SECRET=… node dist/vod/youtube-auth.js</code> (in Docker:{" "}
          <code className="inline">docker compose exec -e YT_CLIENT_ID=… -e YT_CLIENT_SECRET=… foreverstream node dist/vod/youtube-auth.js</code>).
          Open the link it prints on the same machine, sign in with the YouTube account, and copy the refresh token it prints.
        </li>
        <li>On the Uploads tab, paste the client ID, secret and refresh token, add a playlist ID if you want one, and pick private or unlisted.</li>
      </ol>
      <p>
        Things to know: Google allows 100 uploads a day per project by default. Refresh tokens for apps still in
        testing stop working after 7 days, so run the helper again or publish the consent screen.
      </p>
      <h3 id="cloud-storage-setup">Cloud storage setup</h3>
      <ol>
        <li>Create a bucket with your provider (Amazon S3, Cloudflare R2, Backblaze B2, MinIO or another S3-compatible service).</li>
        <li>Create an access key that can write to that bucket only.</li>
        <li>On the Uploads tab, fill in the endpoint, region, bucket, folder prefix and keys. Turn on path-style addresses for MinIO and most self-hosted storage. R2 uses the region <code className="inline">auto</code>.</li>
      </ol>
      <p>Files are saved as <code className="inline">&lt;prefix&gt;&lt;channel&gt;/&lt;date&gt;-&lt;id&gt;.mp4</code>. Large files go up in 64 MB parts.</p>

      <h2 id="onair">7. Live relay, schedule and overlays (optional)</h2>
      <p>The <em>On air</em> tab controls what the channel shows besides the loop. Editors and owners can change it.</p>
      <h3 id="live-relay">Live relay</h3>
      <p>
        When you go live, the channel plays your live stream instead of the loop. When you stop, it picks the loop up where it
        left off. There are two ways to feed it:
      </p>
      <ul>
        <li><strong>From OBS (best):</strong> stream to the SRT address on the Uploads tab with recording on. The server passes a copy straight to the 24/7 channel and switches within a few seconds.</li>
        <li><strong>From your channel link:</strong> paste your live page, such as <code className="inline">https://www.twitch.tv/yourname</code>. The server asks yt-dlp every so often whether you&apos;re live, so the switch can take up to the check interval. Pulling your own stream back from a platform this way may go against its terms.</li>
      </ul>
      <h3 id="schedule">Schedule</h3>
      <p>
        A block picks days, a start and end time, a folder inside the channel&apos;s media folder and an order. During a
        block, only videos in that folder play, for example <code className="inline">highlights</code> in the evening and
        everything overnight. A block that ends before it starts runs past midnight. Times use the server&apos;s time zone,
        set with <code className="inline">TZ</code>. The block takes over after the current video, or straight away if you
        tick <em>Switch right at the start time</em>. Videos you queue and chat votes still come first.
      </p>
      <h3 id="overlays">Overlays</h3>
      <p>
        FFmpeg draws them on the video as it plays, so they need a Quality other than <em>Send files as they are</em>.
        You can show what&apos;s playing, a countdown to your next live stream (weekly times like <code className="inline">Mon 19:00</code>
        or one-off dates), and an image such as a sponsor. Put images in <code className="inline">media/&lt;channel&gt;/overlays</code>.
        The image shows at the start of each video and then every few minutes, for as long as you set. Text overlays need a
        font: the Docker image includes one, and elsewhere you can set <code className="inline">OVERLAY_FONT</code> to a .ttf file.
      </p>

      <h2 id="clips">Auto clips (preview)</h2>
      <p>
        An optional worker finds moments in a channel&apos;s past streams from volume spikes and, when a chat log sits next to the video, chat
        spikes. It renders them as vertical clips with your webcam on top and the stream below, and puts them in a review queue on the Clips tab.
        Approved clips can be posted to YouTube Shorts with your own Google OAuth app. Posting is off until you turn it on.
      </p>
      <pre className="code">{`# apps/server/.env
CLIPPER_URL=http://clipper:8090
CLIPPER_TOKEN=a-long-random-string

docker compose --profile clips up -d --build`}</pre>
      <p>
        The YouTube setup steps, chat log formats and licence notes are in <code className="inline">apps/clipper/README.md</code>. This is an
        early version: tune the presets on your own streams before you trust its picks.
      </p>

      <h2 id="settings-reference">Settings reference</h2>
      <table>
        <thead><tr><th>Setting</th><th>What it does</th></tr></thead>
        <tbody>
          <tr><td>Play order</td><td>Oldest to newest, newest first, shuffle, or smart shuffle, which plays the least recently aired videos first.</td></tr>
          <tr><td>Stinger</td><td>A library clip that plays between videos.</td></tr>
          <tr><td>Quality</td><td>Send files as they are (they must be H.264 and AAC with matching sizes), or re-encode to 720p30, 1080p30 or 1080p60.</td></tr>
          <tr><td>New broadcast every</td><td>Hours before the server ends the broadcast and starts a fresh one, resuming the same video. Twitch ends broadcasts at 48 hours, so the default is 47.5.</td></tr>
          <tr><td>Off-air gap</td><td>Seconds to stay off air during that restart so the platform starts a new broadcast. Default 45.</td></tr>
          <tr><td>Stream title</td><td>Template for the rerun channel title. <code className="inline">{"{title}"}</code> is the video title. Keep a rerun label in it.</td></tr>
        </tbody>
      </table>

      <h2 id="environment-variables">Environment variables</h2>
      <table>
        <thead><tr><th>Variable</th><th>Default</th><th>Meaning</th></tr></thead>
        <tbody>
          <tr><td><code className="inline">ADMIN_TOKEN</code></td><td>generated</td><td>Token for the dashboard and every control API call.</td></tr>
          <tr><td><code className="inline">OWNER_EMAIL</code></td><td>none</td><td>Becomes an owner account on start.</td></tr>
          <tr><td><code className="inline">SMTP_URL</code></td><td>none</td><td>Mail server for sign-in codes, for example <code className="inline">smtps://user:pass@smtp.example.com:465</code>.</td></tr>
          <tr><td><code className="inline">MAIL_FROM</code></td><td>ForeverStream</td><td>Sender of sign-in emails.</td></tr>
          <tr><td><code className="inline">COOKIE_SECURE</code></td><td>false</td><td>Set to true when the dashboard is on HTTPS.</td></tr>
          <tr><td><code className="inline">DOCS_URL</code></td><td>none</td><td>Address of the ForeverStream website, for example <code className="inline">https://example.com</code>. Adds links from the dashboard&apos;s help to the full guides.</td></tr>
          <tr><td><code className="inline">PORT</code></td><td>8080</td><td>Port for the dashboard and API.</td></tr>
          <tr><td><code className="inline">DATA_DIR</code></td><td>./data</td><td>Settings, library and playback position.</td></tr>
          <tr><td><code className="inline">MEDIA_DIR</code></td><td>./media</td><td>Holds one folder of videos per channel.</td></tr>
          <tr><td><code className="inline">FFMPEG_PATH</code>, <code className="inline">FFPROBE_PATH</code>, <code className="inline">YTDLP_PATH</code></td><td>on PATH</td><td>Where to find the tools.</td></tr>
          <tr><td><code className="inline">FEATURE_&lt;NAME&gt;</code></td><td>per feature</td><td>Turns one feature on or off with true or false, for example <code className="inline">FEATURE_CHAT_BOT=true</code>. A feature that is off is hidden in the dashboard and refused by the API. The chat bot, live relay and auto clips are off unless you turn them on. The names are in the <a href={`${REPO_URL}#feature-switches`}>README</a>.</td></tr>
          <tr><td><code className="inline">FEATURES_OFF</code>, <code className="inline">FEATURES_ON</code></td><td>none</td><td>Several features at once, separated by commas, for example <code className="inline">FEATURES_OFF=SOURCES,UPLOADS</code>. <code className="inline">FEATURE_&lt;NAME&gt;</code> wins over both.</td></tr>
        </tbody>
      </table>

      <h2 id="api">API</h2>
      <p>
        Everything except the status feed and sign-in needs either the header <code className="inline">Authorization: Bearer ADMIN_TOKEN</code> or a
        signed-in dashboard session. Requests from a session that change something must also send <code className="inline">X-ForeverStream: 1</code>.
      </p>
      <table>
        <thead><tr><th>Request</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td><code className="inline">GET /api/channels/public</code></td><td>Public. Every channel with its state and what it is playing.</td></tr>
          <tr><td><code className="inline">GET /api/channels/:channel/status</code></td><td>Public. Now playing, up next, vote and main channel status for one channel, by its short name. <code className="inline">GET /api/status</code> gives the first channel.</td></tr>
          <tr><td><code className="inline">POST /api/auth/request</code>, <code className="inline">POST /api/auth/verify</code></td><td>Email a sign-in code, then trade it for a session. Bodies: <code className="inline">{"{ email }"}</code> and <code className="inline">{"{ email, code }"}</code></td></tr>
          <tr><td><code className="inline">GET|POST /api/channels</code>, <code className="inline">PATCH|DELETE /api/channels/:channel</code></td><td>List channels; owners add, rename or remove one. A channel must be stopped before it is removed.</td></tr>
          <tr><td><code className="inline">GET|POST /api/users</code>, <code className="inline">PATCH|DELETE /api/users/:id</code></td><td>Owners only. List, add, change the role of, turn off or remove accounts.</td></tr>
          <tr><td><code className="inline">GET /api/logs</code></td><td>Owners only. Recent log lines for every channel.</td></tr>
        </tbody>
      </table>
      <p>These are per channel, under <code className="inline">/api/channels/:channel</code>:</p>
      <table>
        <thead><tr><th>Request</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td><code className="inline">GET</code>, <code className="inline">PUT .../settings</code></td><td>Read settings (secrets masked) or change them.</td></tr>
          <tr><td><code className="inline">GET .../library</code></td><td>Library items, queue and import jobs.</td></tr>
          <tr><td><code className="inline">POST .../library/scan</code></td><td>Scan the channel&apos;s media folder.</td></tr>
          <tr><td><code className="inline">POST .../library/import</code></td><td>Download a past broadcast with yt-dlp. Body: <code className="inline">{"{ url }"}</code></td></tr>
          <tr><td><code className="inline">POST .../library/url</code></td><td>Add a direct video link. Body: <code className="inline">{"{ url, title? }"}</code></td></tr>
          <tr><td><code className="inline">PATCH</code>, <code className="inline">DELETE .../library/:id</code></td><td>Rename, turn on or off, or remove an entry.</td></tr>
          <tr><td><code className="inline">POST .../queue</code></td><td>Play a video next. Body: <code className="inline">{"{ id }"}</code></td></tr>
          <tr><td><code className="inline">POST .../control/start|stop|skip|restart</code></td><td>Control playback.</td></tr>
          <tr><td><code className="inline">GET .../analytics?range=7d</code></td><td>Totals, a time series and the most aired videos. Ranges: 24h, 7d, 30d, 90d.</td></tr>
        </tbody>
      </table>

      <h2 id="put-it-behind-https">Put it behind HTTPS</h2>
      <p>If the dashboard faces the internet, put a reverse proxy in front of it. With Caddy, this is the whole config:</p>
      <Code>{`stream.example.com {
  reverse_proxy localhost:8080
}`}</Code>

      <h2 id="how-it-stays-on-air">How it stays on air</h2>
      <p>
        Each video is played in real time by its own ffmpeg process into a single long-running relay, which holds the connection to every
        destination. Switching videos never drops the connection. If the relay fails, the server retries with a growing delay and resumes the
        video where it was. Playback position is saved every few seconds, so a server restart resumes too.
      </p>
    </article>
  );
}
