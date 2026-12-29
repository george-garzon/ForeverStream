import { IconSpark } from "../../components/Icons";
import { REPO_URL } from "../../site";
import { C, Guide, guideMetadata } from "../Guide";

export const metadata = guideMetadata("clips");

export default function Page() {
  return (
    <Guide
      slug="clips"
      icon={<IconSpark />}
      tag="Preview"
      title="Turn past streams into short clips."
      lede="Auto clips scans a video for its loudest and busiest moments, makes vertical clips, and waits for you to approve them."
      sections={[
        {
          id: "setup", title: "Turn it on", body: (
            <>
              <p>
                Auto clips is an early version that runs as a separate service next to the server. The{" "}
                <a href="/self-host#clips">install guide</a> has the two settings and the command to start it. Making clips uses a lot of CPU, so the Docker setup limits it to 2 cores to protect
                your stream.
              </p>
            </>
          ),
        },
        {
          id: "find", title: "Find moments", body: (
            <>
              <p>On the Clips tab, choose a video and press <em>Find clips</em>. It looks for two things:</p>
              <ul>
                <li><strong>Volume:</strong> parts much louder than the rest of that stream.</li>
                <li><strong>Chat:</strong> bursts of messages, and words or emotes like &ldquo;clip it&rdquo;. This needs a chat log saved next to the video. Videos you import by link get one when the site offers it.</li>
              </ul>
              <p>Viewers can also type <C>!clip</C> in the rerun channel&apos;s chat to mark what just played.</p>
              <h3>Presets</h3>
              <table>
                <thead><tr><th>Preset</th><th>Looks for</th><th>Clip length</th></tr></thead>
                <tbody>
                  <tr><td>Hype</td><td>Loud moments and a fast chat</td><td>20 to 45 seconds</td></tr>
                  <tr><td>Funny</td><td>Laughter in chat, with smaller spikes</td><td>15 to 30 seconds</td></tr>
                  <tr><td>Clutch (gaming)</td><td>Big spikes only, with a longer lead-in</td><td>30 to 60 seconds</td></tr>
                  <tr><td>Chill or talk</td><td>Chat only. It ignores volume, so it needs a chat log.</td><td>30 to 60 seconds</td></tr>
                </tbody>
              </table>
              <p>Start with a preset and scan one video you know well. Too many weak clips? Raise the lowest score to keep. Missing good ones? Lower the chat spike or volume jump.</p>
            </>
          ),
        },
        {
          id: "layout", title: "Set up the layout", body: (
            <p>
              Clips are 1080x1920, with your webcam on top and the stream below. Under <em>Layout</em>, load a frame and drag a box around your webcam, or
              press <em>Find my webcam</em>. You do this once per channel. If your webcam moves between scenes, use a layout without it. Captions are
              optional, and the first run downloads a speech model.
            </p>
          ),
        },
        {
          id: "review", title: "Review and post", body: (
            <>
              <p>New clips wait under <em>To review</em>. Approve the ones you like and reject the rest. Nothing is posted by itself.</p>
              <p>
                To post to YouTube Shorts, connect your own Google app in the clip settings and tick <em>Allow posting to YouTube</em>. Then press{" "}
                <em>Post to YouTube</em> on an approved clip. Posts are private unless you change that. The{" "}
                <a href={`${REPO_URL}/tree/main/apps/clipper#youtube-shorts-setup`}>setup steps</a> are on GitHub.
              </p>
              <p>Watch out for music: YouTube blocks Shorts over a minute long that have a copyright claim.</p>
            </>
          ),
        },
      ]}
    />
  );
}
