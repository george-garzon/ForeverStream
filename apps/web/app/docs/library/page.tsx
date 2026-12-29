import { IconLibrary } from "../../components/Icons";
import { C, Guide, guideMetadata } from "../Guide";

export const metadata = guideMetadata("library");

export default function Page() {
  return (
    <Guide
      slug="library"
      icon={<IconLibrary />}
      title="Decide what plays, and in what order."
      lede="The library is the list of videos a channel can play. When it reaches the end, it starts again."
      sections={[
        {
          id: "add", title: "Add videos", body: (
            <>
              <table>
                <thead><tr><th>Way in</th><th>What to do</th><th>Good for</th></tr></thead>
                <tbody>
                  <tr><td>Files</td><td>Copy videos into <C>media/&lt;channel&gt;</C> and press <em>Scan media folder</em>. Subfolders work too.</td><td>Recordings you already have</td></tr>
                  <tr><td>Download</td><td>Paste a YouTube or Twitch video link. The file is saved in the channel&apos;s <C>imports</C> folder at up to 1080p.</td><td>A single past broadcast</td></tr>
                  <tr><td>Stream without saving</td><td>Paste a YouTube video link, or a direct link to a video file or HLS address. Nothing is saved on your server.</td><td>YouTube videos, and files you host elsewhere</td></tr>
                  <tr><td>Automatic sources</td><td>Set up a source once and new videos keep arriving.</td><td>A growing archive</td></tr>
                </tbody>
              </table>
              <p>
                ForeverStream reads MP4, MKV, MOV, FLV, WebM, TS, M4V and AVI files. The library is also scanned each time the server starts.
                Only add videos you own or have permission to rebroadcast.
              </p>
              <h3>Titles and dates</h3>
              <p>
                The title comes from the file&apos;s own metadata, or from its file name. The date does too, or else it&apos;s the day the file was last
                changed. Dates decide the order in <em>Oldest to newest</em> and <em>Newest to oldest</em>, so check them if videos play in an
                odd order. You can rename a video on the Library tab.
              </p>
            </>
          ),
        },
        {
          id: "choose", title: "Turn videos on and off", body: (
            <>
              <p>
                Only videos with <em>On</em> ticked play. To change many at once, filter the list, then press <em>Turn on all shown</em> or{" "}
                <em>Turn off all shown</em>. You can filter by title, date, length, where a video came from, and whether it has ever played.
              </p>
              <p>
                For example, to play only last year&apos;s long streams: clear the filters and turn everything off, set the dates and choose{" "}
                <em>Over 3 hours</em>, then turn on all shown.
              </p>
              <p><em>Remove</em> takes a video off the list and leaves the file alone. If the file is still in the media folder, the next scan adds it back, so turn it off instead if you want it to stay out.</p>
            </>
          ),
        },
        {
          id: "order", title: "Choose the play order", body: (
            <>
              <p>Set <em>Play order</em> in Settings, under Playback.</p>
              <table>
                <thead><tr><th>Order</th><th>What it does</th></tr></thead>
                <tbody>
                  <tr><td>Oldest to newest</td><td>Plays your archive in the order it happened. This is the default.</td></tr>
                  <tr><td>Newest to oldest</td><td>Starts with your latest video and works back.</td></tr>
                  <tr><td>Shuffle</td><td>A random order, shuffled again after each full pass.</td></tr>
                  <tr><td>Smart shuffle</td><td>Videos that have waited longest go first, and recently played ones are held back. Best when regulars watch for hours.</td></tr>
                </tbody>
              </table>
              <h3>What comes first</h3>
              <ol>
                <li>Videos you queued with <em>Play next</em>, in the order you added them.</li>
                <li>The winner of a <a href="/docs/chat#votes">chat vote</a>.</li>
                <li>The rotation. During a <a href="/docs/on-air#schedule">schedule block</a>, that&apos;s the block&apos;s folder and order.</li>
              </ol>
              <h3>Stinger</h3>
              <p>A stinger is a short clip that plays between videos, such as your logo. Add it to the library, then choose it under <em>Stinger between videos</em> in Settings. It has to stay turned on, so it also takes a normal turn in the rotation.</p>
            </>
          ),
        },
        {
          id: "sources", title: "Automatic sources", body: (
            <>
              <p>
                A source checks for new videos on a timer and adds them to the library. It checks every 6 hours unless you change it, and every 15
                minutes at the most. Press <em>Check now</em> to skip the wait.
              </p>
              <ul>
                <li><strong>My past broadcasts:</strong> your channel name on Twitch or YouTube. Kick isn&apos;t supported.</li>
                <li><strong>Playlist or channel link:</strong> a YouTube playlist or channel page.</li>
                <li><strong>S3 folder:</strong> a folder in Amazon S3, Cloudflare R2, Backblaze B2, MinIO or similar storage.</li>
                <li><strong>rclone:</strong> Google Drive, Dropbox and other services. It needs a one-time setup on the server.</li>
              </ul>
              <p>
                Each check looks at the newest 20 videos unless you change that number. Raise it once to fetch an older archive. Videos already
                downloaded aren&apos;t fetched again, and nothing is deleted from your server when it disappears from the source.
              </p>
              <h3 id="stream-youtube">Stream a YouTube playlist without downloading</h3>
              <p>
                For a YouTube playlist or channel, set <em>Videos</em> to <em>Stream from YouTube</em>. The videos are listed in the library and
                play straight from YouTube, so they take no disk space. A playlist has to be public or unlisted. Videos leave the
                library when they leave the playlist.
              </p>
              <p>
                Keep at least one saved video in the library as well. If YouTube can&apos;t be reached, or refuses your server, ForeverStream
                plays a saved one and then goes back to where it was. Without one, the stream stops until YouTube works again. YouTube
                often refuses servers at hosting companies, so this works best from a home connection.
              </p>
              <p>
                Downloading or restreaming from YouTube or Twitch may go against their terms, even for your own channel. Read{" "}
                <a href="/self-host#sources">the setup steps and the note on platform terms</a> before you turn it on.
              </p>
            </>
          ),
        },
        {
          id: "problems", title: "If something looks wrong", body: (
            <table>
              <thead><tr><th>What you see</th><th>What to do</th></tr></thead>
              <tbody>
                <tr><td>A new file isn&apos;t listed</td><td>Check that it&apos;s in this channel&apos;s folder and has finished copying, then scan. Files in <C>inbox</C> and in hidden folders are left out.</td></tr>
                <tr><td>&ldquo;File not found in the media folder&rdquo;</td><td>The file was moved, renamed or deleted. Put it back and scan again.</td></tr>
                <tr><td>A red message under a title</td><td>The video failed to play and is being skipped. Fix the file, then turn it off and on again to give it another try.</td></tr>
                <tr><td>A download failed</td><td>The message next to it is from yt-dlp, the download tool. Private, deleted and members-only videos can&apos;t be downloaded.</td></tr>
              </tbody>
            </table>
          ),
        },
      ]}
    />
  );
}
