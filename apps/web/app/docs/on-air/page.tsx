import { IconClock } from "../../components/Icons";
import { C, Guide, guideMetadata } from "../Guide";

export const metadata = guideMetadata("on-air");

export default function Page() {
  return (
    <Guide
      slug="on-air"
      icon={<IconClock />}
      title="Go beyond the loop."
      lede="The On air tab adds your live stream, a weekly plan, and text and images on top of the video. Each part works without the others."
      sections={[
        {
          id: "live", title: "Live relay", body: (
            <>
              <p>
                When you go live, the 24/7 channel shows your live stream instead of the loop. When you stop, the loop picks up where it left off.
                Tick <em>Play my live stream when I&apos;m live</em> and choose where the stream comes from.
              </p>
              <table>
                <thead><tr><th>Source</th><th>What it needs</th><th>How fast it switches</th></tr></thead>
                <tbody>
                  <tr><td>OBS</td><td><a href="/docs/recording#obs">Recording turned on</a>, with OBS streaming to your server</td><td>Within a few seconds</td></tr>
                  <tr><td>Your channel&apos;s page</td><td>A link to your live channel, such as <C>https://www.twitch.tv/yourname</C></td><td>At the next check, every 60 seconds by default</td></tr>
                </tbody>
              </table>
              <p>
                Choose OBS if you can: the quality is better and it doesn&apos;t depend on another site. Reading your stream back from a platform
                may also go against its terms.
              </p>
              <p>If the live stream drops for a moment, ForeverStream tries it again before it goes back to the loop. <em>Skip</em> does nothing while you&apos;re live.</p>
            </>
          ),
        },
        {
          id: "schedule", title: "Schedule", body: (
            <>
              <p>
                A block plays one folder at set times. Put videos in a folder inside the channel&apos;s media folder, such as{" "}
                <C>media/&lt;channel&gt;/highlights</C>, scan the library, and enter <C>highlights</C> as the block&apos;s folder.
              </p>
              <h3>Example week</h3>
              <table>
                <thead><tr><th>Block</th><th>Days</th><th>Time</th><th>Folder</th></tr></thead>
                <tbody>
                  <tr><td>Evening highlights</td><td>Every day</td><td>18:00 to 23:00</td><td><C>highlights</C></td></tr>
                  <tr><td>Weekend marathon</td><td>Sat, Sun</td><td>10:00 to 18:00</td><td><C>marathons</C></td></tr>
                  <tr><td>Quiet nights</td><td>Every day</td><td>23:00 to 06:00</td><td><C>chill</C></td></tr>
                </tbody>
              </table>
              <h3>Good to know</h3>
              <ul>
                <li>Times use the server&apos;s time zone, shown on the tab. Set <C>TZ</C> on the server to change it.</li>
                <li>A block that ends earlier than it starts runs past midnight. Tick the day it starts on.</li>
                <li>A block waits for the current video to end. Tick <em>Switch right at the start time</em> to cut in.</li>
                <li>If two blocks overlap, the one higher in the list plays.</li>
                <li>If a block&apos;s folder has nothing to play, the whole library plays instead.</li>
                <li>Videos you queue and chat votes still come first, and can come from any folder.</li>
                <li>When a block ends, the full rotation starts from the beginning. With <em>Oldest to newest</em>, that means your oldest video again, so smart shuffle suits a channel with daily blocks better.</li>
              </ul>
            </>
          ),
        },
        {
          id: "overlays", title: "Overlays", body: (
            <>
              <p>Overlays are drawn on the video itself, so they look the same on every platform. Changes show from the next video.</p>
              <ul>
                <li><strong>What&apos;s playing:</strong> your text with <C>{"{title}"}</C> and <C>{"{date}"}</C> filled in, for example <C>{"{title} · first streamed {date}"}</C>. While you&apos;re live it shows the live title instead.</li>
                <li><strong>Countdown:</strong> the time until your next stream. Enter weekly times like <C>Mon 19:00</C> or dates like <C>2027-01-05 19:00</C>, separated by commas. It appears 24 hours before by default, and hides while you&apos;re live.</li>
                <li><strong>Image:</strong> a logo or sponsor from <C>media/&lt;channel&gt;/overlays</C>, as PNG, JPG or WebP. It shows at the start of each video, then every few minutes. PNG and WebP can be see-through.</li>
              </ul>
              <p>Put each overlay in its own corner, or they cover each other. Text sizes are for a 1080p picture and shrink to match at 720p.</p>
            </>
          ),
        },
        {
          id: "problems", title: "If something looks wrong", body: (
            <table>
              <thead><tr><th>What you see</th><th>What to do</th></tr></thead>
              <tbody>
                <tr><td>No overlays at all</td><td>They need re-encoding. In Settings, pick a quality other than <em>Send files as they are</em>.</td></tr>
                <tr><td>The image shows but the text doesn&apos;t</td><td>The server has no font. Set <C>OVERLAY_FONT</C> to a .ttf file. The Docker image already includes one.</td></tr>
                <tr><td>Your live stream doesn&apos;t appear</td><td>The 24/7 channel has to be on air already. For OBS, also check that the Uploads tab says it&apos;s recording.</td></tr>
                <tr><td>A block starts at the wrong hour</td><td>Compare your clock with the time zone on the On air tab.</td></tr>
              </tbody>
            </table>
          ),
        },
      ]}
    />
  );
}
