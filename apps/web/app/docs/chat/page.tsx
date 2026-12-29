import { IconChat } from "../../components/Icons";
import { C, Guide, guideMetadata } from "../Guide";

export const metadata = guideMetadata("chat");

export default function Page() {
  return (
    <Guide
      slug="chat"
      icon={<IconChat />}
      title="Keep chat company while you're away."
      lede="The bot answers viewers on your Twitch rerun channel, runs votes, and tells everyone when your main channel goes live."
      sections={[
        {
          id: "connect", title: "Connect Twitch", body: (
            <>
              <p>These features work on Twitch. In Settings, turn on <em>Connect to Twitch</em> and fill in:</p>
              <table>
                <thead><tr><th>Field</th><th>What it&apos;s for</th></tr></thead>
                <tbody>
                  <tr><td>Rerun channel login</td><td>The channel the bot joins. The bot speaks as this account.</td></tr>
                  <tr><td>Rerun channel OAuth token</td><td>Lets the bot chat and change the title. Make it while signed in as the rerun account.</td></tr>
                  <tr><td>Twitch app Client ID</td><td>Needed for go-live alerts, title updates and viewer counts. It must be from the app that made the token.</td></tr>
                  <tr><td>Your main channel login</td><td>The channel to watch for going live.</td></tr>
                </tbody>
              </table>
              <p>The <a href="/self-host#config">install guide</a> lists the steps and the permissions the token needs.</p>
            </>
          ),
        },
        {
          id: "commands", title: "Chat commands", body: (
            <>
              <table>
                <thead><tr><th>Command</th><th>Who</th><th>What it does</th></tr></thead>
                <tbody>
                  <tr><td><C>!now</C></td><td>Everyone</td><td>The current video and how long is left</td></tr>
                  <tr><td><C>!next</C></td><td>Everyone</td><td>What plays next and when</td></tr>
                  <tr><td><C>!live</C></td><td>Everyone</td><td>Whether your main channel is live, with a link when it is</td></tr>
                  <tr><td><C>!vote 2</C></td><td>Everyone</td><td>Votes for option 2 while a vote is open</td></tr>
                  <tr><td><C>!clip</C></td><td>Everyone</td><td>Marks the last moments for <a href="/docs/clips">auto clips</a>, if you set it up. Once every 2 minutes.</td></tr>
                  <tr><td><C>!commands</C> or <C>!help</C></td><td>Everyone</td><td>Lists the commands</td></tr>
                  <tr><td><C>!skip</C></td><td>Moderators and the broadcaster</td><td>Skips to the next video</td></tr>
                </tbody>
              </table>
              <p>The bot sends at most one message every 1.5 seconds, to stay within Twitch&apos;s limits. In a very busy chat, some requests go unanswered.</p>
            </>
          ),
        },
        {
          id: "votes", title: "Let chat pick the next video", body: (
            <>
              <p>
                Turn on <em>Let chat vote on the next video</em>. Each time a video starts, the bot offers 3 random videos from the library, or
                between 2 and 5 if you change it. Viewers have until the video ends. Each person has one vote and can change it.
              </p>
              <p>
                The option in the lead plays next. If nobody votes, the normal order carries on, and a video you queued by hand still goes first.
                Votes need <em>Answer chat commands</em> to be on.
              </p>
            </>
          ),
        },
        {
          id: "alerts", title: "Go-live alerts", body: (
            <>
              <p>
                ForeverStream checks your main channel once a minute. When it goes from offline to live, the bot posts in the rerun channel&apos;s chat.
                Add a Discord webhook link in Settings to post there too.
              </p>
              <p>
                An alert goes out once per stream. If the server starts while you&apos;re already live, it stays quiet, because it didn&apos;t see you go
                live. Discord alerts never ping roles or <C>@everyone</C>.
              </p>
            </>
          ),
        },
        {
          id: "messages", title: "Write your own messages", body: (
            <>
              <p>Every reply is a template in Settings, under Bot messages. These fields get filled in:</p>
              <table>
                <thead><tr><th>Field</th><th>Becomes</th></tr></thead>
                <tbody>
                  <tr><td><C>{"{title}"}</C>, <C>{"{next}"}</C>, <C>{"{remaining}"}</C></td><td>The current video, the next one, and the time left</td></tr>
                  <tr><td><C>{"{main}"}</C>, <C>{"{liveUrl}"}</C>, <C>{"{liveTitle}"}</C>, <C>{"{liveFor}"}</C></td><td>Your main channel, its link, its stream title, and how long it has been live</td></tr>
                  <tr><td><C>{"{options}"}</C></td><td>The numbered list when a vote opens</td></tr>
                  <tr><td><C>{"{leader}"}</C>, <C>{"{votes}"}</C></td><td>The option in the lead and its votes, in the reply to a vote</td></tr>
                </tbody>
              </table>
              <h3>Stream title</h3>
              <p>
                With <em>Update the stream title for each video</em> on, the Twitch title follows the video that&apos;s playing. Keep a rerun label at the start.
                Twitch asks for <C>[Rerun]</C>, so <C>{"[Rerun] {title}"}</C> is a safe choice.
              </p>
            </>
          ),
        },
        {
          id: "problems", title: "If something looks wrong", body: (
            <table>
              <thead><tr><th>What you see</th><th>What to do</th></tr></thead>
              <tbody>
                <tr><td>The bot never answers</td><td>Check that <em>Answer chat commands</em> is on. If the Logs tab says Twitch rejected the token, make a new one while signed in as the rerun account.</td></tr>
                <tr><td>Chat works but alerts and titles don&apos;t</td><td>The Client ID is missing or belongs to a different app than the token.</td></tr>
                <tr><td>Alerts reach chat but not Discord</td><td>Owners can press <em>Send a test message</em> in Settings. If nothing arrives, make a new webhook in Discord.</td></tr>
              </tbody>
            </table>
          ),
        },
      ]}
    />
  );
}
