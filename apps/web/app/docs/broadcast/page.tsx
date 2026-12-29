import { IconBroadcast } from "../../components/Icons";
import { C, Guide, guideMetadata } from "../Guide";

export const metadata = guideMetadata("broadcast");

export default function Page() {
  return (
    <Guide
      slug="broadcast"
      icon={<IconBroadcast />}
      title="Send one stream to every platform."
      lede="ForeverStream encodes the video once and sends the same stream to each destination you turn on."
      sections={[
        {
          id: "destinations", title: "Add a destination", body: (
            <>
              <p>
                On the Destinations tab, add a platform, paste its stream key and save. Then press <em>Start</em> on the Overview tab. Use a
                separate channel for reruns, so your main channel stays yours. The{" "}
                <a href="/self-host">install guide</a> lists where each platform keeps its stream key.
              </p>
              <p>
                A stream key works like a password: anyone who has it can stream to your channel. ForeverStream hides saved keys in the
                dashboard and in its logs.
              </p>
              <p>
                Saving a change to destinations or quality while you&apos;re on air reconnects the stream, so viewers see a short break. The video
                carries on from where it was.
              </p>
            </>
          ),
        },
        {
          id: "quality", title: "Pick a quality", body: (
            <>
              <table>
                <thead><tr><th>Quality</th><th>When to use it</th></tr></thead>
                <tbody>
                  <tr><td>Send files as they are</td><td>Your server is small and your files all match: H.264 video, AAC audio, and the same size and frame rate. Overlays don&apos;t work in this mode.</td></tr>
                  <tr><td>720p 30fps</td><td>You want mixed files to play smoothly on a modest machine.</td></tr>
                  <tr><td>1080p 30fps</td><td>The default, and a good fit for most archives.</td></tr>
                  <tr><td>1080p 60fps</td><td>Fast games. Plan for about 4 CPU cores per channel.</td></tr>
                </tbody>
              </table>
              <p>
                Every setting except the first re-encodes, which evens out files of different sizes and adds black bars where the shape
                doesn&apos;t match. If the CPU can&apos;t keep up, choose a faster <em>Encoder preset</em> first, then a lower quality.
              </p>
              <p>The default video bitrate is 4,500 kbps. Your upload speed has to cover video and audio together, once for each destination.</p>
            </>
          ),
        },
        {
          id: "restarts", title: "Planned restarts", body: (
            <>
              <p>
                Twitch ends broadcasts at 48 hours. ForeverStream ends its own first, after 47.5 hours by default, waits 45 seconds so the platform
                sees a new broadcast, and picks the same video up where it stopped. The Overview tab shows when the next one is due.
              </p>
              <p>
                Streaming to YouTube? It may not save live streams longer than 12 hours. Set <em>Start a new broadcast every</em> to 11.5 if
                you want each one kept as a video. The setting applies to every destination on the channel.
              </p>
            </>
          ),
        },
        {
          id: "recovery", title: "When the connection drops", body: (
            <>
              <p>
                ForeverStream retries after 2 seconds, then waits longer each time, up to a minute. It resumes the video from where it was. If one
                file won&apos;t play, it&apos;s marked in the library and skipped.
              </p>
              <p>
                Turn on <em>Start streaming when the server starts</em> in Settings, so the channel also comes back by itself after a reboot or a power
                cut.
              </p>
            </>
          ),
        },
        {
          id: "problems", title: "If something looks wrong", body: (
            <table>
              <thead><tr><th>What you see</th><th>What to do</th></tr></thead>
              <tbody>
                <tr><td><em>Start</em> shows an error</td><td>You need at least one destination that&apos;s on, and one video that&apos;s on and can play.</td></tr>
                <tr><td>One platform is offline, the others are fine</td><td>A destination that drops out doesn&apos;t stop the rest, but it only reconnects with the next broadcast. Check its key, then press <em>New broadcast</em>.</td></tr>
                <tr><td>The state stays on &ldquo;Reconnecting&rdquo;</td><td>Owners can read the reason on the Logs tab. A wrong stream key or server address is the usual cause.</td></tr>
                <tr><td>Kick won&apos;t connect</td><td>Copy the address from your Kick dashboard. It&apos;s different from Twitch&apos;s and starts with <C>rtmps://</C>.</td></tr>
                <tr><td>Viewers report stutter</td><td>Check the server&apos;s CPU. If you send files as they are, switch to 720p or 1080p 30fps.</td></tr>
              </tbody>
            </table>
          ),
        },
      ]}
    />
  );
}
