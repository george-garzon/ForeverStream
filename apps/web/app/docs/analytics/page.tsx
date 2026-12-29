import { IconVote } from "../../components/Icons";
import { REPO_URL } from "../../site";
import { Guide, guideMetadata } from "../Guide";

export const metadata = guideMetadata("analytics");

export default function Page() {
  return (
    <Guide
      slug="analytics"
      icon={<IconVote />}
      title="See whether the channel is working."
      lede="The Analytics tab covers the channel you have open, over the last 24 hours, 7, 30 or 90 days."
      sections={[
        {
          id: "numbers", title: "What the numbers mean", body: (
            <>
              <table>
                <thead><tr><th>Number</th><th>How it&apos;s counted</th></tr></thead>
                <tbody>
                  <tr><td>Uptime</td><td>The share of the whole period the channel was on air. A channel you started yesterday shows a low number for 30 days.</td></tr>
                  <tr><td>Hours on air</td><td>Time spent streaming, including stingers and your live relay.</td></tr>
                  <tr><td>Average and peak viewers</td><td>Read from your Twitch rerun channel once a minute while it&apos;s on air.</td></tr>
                  <tr><td>Chat messages, commands and votes</td><td>Counted by the bot in the Twitch rerun channel&apos;s chat.</td></tr>
                  <tr><td>Most aired videos</td><td>The 10 videos with the most time on air. This is how long they played, not how many people watched.</td></tr>
                </tbody>
              </table>
              <p>
                Viewer and chat numbers cover Twitch only, and need <a href="/docs/chat#connect">Twitch connected</a>. YouTube and Kick viewers
                aren&apos;t included. Numbers stay on your server for 90 days and never name individual viewers.
              </p>
            </>
          ),
        },
        {
          id: "monetization", title: "Monetization", body: (
            <>
              <p>Below the charts, ForeverStream compares the channel with the earning rules of each platform you stream to. It has four parts:</p>
              <ul>
                <li><strong>Rules for reruns:</strong> checks your setup against each platform&apos;s rules for repeated content. Some findings have a button that fixes the setting for you.</li>
                <li><strong>Progress to earning:</strong> how close you are to each program, such as Twitch Affiliate or the YouTube Partner Program.</li>
                <li><strong>Earnings:</strong> what each platform&apos;s API shares. Only owners see this part.</li>
                <li><strong>Numbers ForeverStream can&apos;t read:</strong> type these in from each platform&apos;s own dashboard to complete the progress bars.</li>
              </ul>
              <p>
                Reaching a number doesn&apos;t mean you&apos;ll be accepted. Platforms review channels, and reruns get extra attention. Kick refuses
                pre-recorded streams in its Partner Program, and YouTube can turn down channels that are mostly repeated or reused content.
              </p>
              <p>
                Rules change often. The tab shows the date they were last checked, and links to each platform&apos;s page. The{" "}
                <a href={`${REPO_URL}/blob/main/docs/monetization-research.md`}>research behind the numbers</a> is on GitHub.
              </p>
            </>
          ),
        },
        {
          id: "problems", title: "If something looks wrong", body: (
            <table>
              <thead><tr><th>What you see</th><th>What to do</th></tr></thead>
              <tbody>
                <tr><td>Viewers show a dash</td><td>Connect Twitch in Settings and add the Client ID. Counting starts from then, so earlier days stay empty.</td></tr>
                <tr><td>The Monetization part is empty</td><td>Add a Twitch, YouTube or Kick destination and turn it on.</td></tr>
                <tr><td>Earnings look out of date</td><td>They&apos;re read at most every 10 minutes. Editors and owners can press <em>Check again</em>.</td></tr>
              </tbody>
            </table>
          ),
        },
      ]}
    />
  );
}
