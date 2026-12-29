import { IconFilm } from "../../components/Icons";
import { C, Guide, guideMetadata } from "../Guide";

export const metadata = guideMetadata("recording");

export default function Page() {
  return (
    <Guide
      slug="recording"
      icon={<IconFilm />}
      title="Stream once, keep it everywhere."
      lede="Point OBS at your server. It records your stream, passes it on to Twitch or Kick, and files the finished video when you stop."
      sections={[
        {
          id: "flow", title: "What happens to a stream", body: (
            <>
              <ol>
                <li>OBS sends your stream to your server, which saves it exactly as it arrives.</li>
                <li>At the same time, the server passes it on to the platforms under <em>Relay while recording</em>.</li>
                <li>When you stop, the recording becomes an MP4.</li>
                <li>The MP4 is uploaded to YouTube and to cloud storage, if you turned those on.</li>
                <li>It&apos;s added to the 24/7 library, so tonight&apos;s stream can be tomorrow&apos;s rerun.</li>
              </ol>
              <p>The Uploads tab shows each step for each stream. Recordings under 2 minutes stop after step 3, so tests don&apos;t get uploaded. You can change that limit.</p>
            </>
          ),
        },
        {
          id: "obs", title: "Connect OBS", body: (
            <>
              <ol>
                <li>On the Uploads tab, tick <em>Record streams sent from OBS</em> and save.</li>
                <li>Open the UDP port, 9000 by default, on the server&apos;s firewall. On a home network, forward it on your router too if OBS is somewhere else.</li>
                <li>Copy the OBS server address. In OBS, open Settings, Stream, choose <em>Custom</em>, paste it as the server and leave the key empty.</li>
                <li>Add Twitch or Kick under <em>Relay while recording</em> with your <strong>main</strong> channel&apos;s stream key.</li>
              </ol>
              <p>
                From then on, OBS no longer talks to Twitch directly: your live stream reaches viewers through your server. Do a short test
                before a real stream, and make sure the server&apos;s connection can carry it.
              </p>
              <p>The address contains a passphrase that keeps strangers out, so don&apos;t show it on stream. Each channel that records needs its own port.</p>
            </>
          ),
        },
        {
          id: "mp4", title: "Copy or re-encode", body: (
            <p>
              By default the MP4 is a straight copy: fast, with no quality lost. Turn on <em>Re-encode to 1080p30 H.264</em> if your 24/7 channel sends
              files as they are and your recordings don&apos;t match the rest of the library. It takes much longer and uses the CPU while it runs.
            </p>
          ),
        },
        {
          id: "destinations", title: "Where the video goes", body: (
            <>
              <table>
                <thead><tr><th>Place</th><th>Details</th></tr></thead>
                <tbody>
                  <tr><td>24/7 library</td><td>On by default. Files go in the channel&apos;s <C>vods</C> folder.</td></tr>
                  <tr><td>YouTube</td><td>Uses your own Google app. Uploads are private unless you change it, and can go into a playlist. <a href="/self-host#vods">Setup steps</a>.</td></tr>
                  <tr><td>Cloud storage</td><td>Any S3-compatible service, such as Amazon S3, Cloudflare R2, Backblaze B2 or MinIO.</td></tr>
                </tbody>
              </table>
              <p>
                Long recordings fill disks quickly. At 6,000 kbps, an hour of video takes about 2.7 GB. If you keep videos in the cloud and not in
                the library, turn on <em>Delete the local MP4 after it uploads</em>.
              </p>
            </>
          ),
        },
        {
          id: "inbox", title: "Add older streams", body: (
            <p>
              Download them from the platform yourself, then drop them in <C>media/&lt;channel&gt;/inbox</C>. While recording is turned on, the server
              looks there every 30 seconds, waits until a file has finished copying, and treats it like a new recording.
            </p>
          ),
        },
        {
          id: "problems", title: "If something looks wrong", body: (
            <table>
              <thead><tr><th>What you see</th><th>What to do</th></tr></thead>
              <tbody>
                <tr><td>OBS can&apos;t connect</td><td>Check that the port is open for <strong>UDP</strong>, not only TCP, and that the address uses a name or IP that OBS can reach.</td></tr>
                <tr><td>OBS connects but Twitch stays offline</td><td>Check the relay&apos;s stream key and that the relay is on. Changes apply to your next stream.</td></tr>
                <tr><td>YouTube uploads stop after a week</td><td>Google ends sign-ins after 7 days while your app is in testing. Publish the app&apos;s consent screen, then get a new refresh token.</td></tr>
                <tr><td>One step failed</td><td>Fix the cause shown and press <em>Retry</em>. Steps that already worked aren&apos;t repeated.</td></tr>
              </tbody>
            </table>
          ),
        },
      ]}
    />
  );
}
