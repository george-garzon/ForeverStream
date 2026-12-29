import type { Metadata } from "next";
import { IconPuzzle } from "../components/Icons";
import { SectionLabel } from "../components/SectionLabel";
import { REPO_URL } from "../site";

export const metadata: Metadata = {
  title: "Chrome extension",
  description: "The ForeverStream Guide for Chrome: now playing, up next and go-live notifications from your own server.",
};

export default function Extension() {
  return (
    <article className="doc tone-violet">
      <SectionLabel icon={<IconPuzzle />}>Chrome extension</SectionLabel>
      <h1>ForeverStream Guide for Chrome.</h1>
      <p className="lede">
        A toolbar button that shows what your 24/7 channel is playing, what is next, and whether the main channel is live. It reads only the public
        status feed of the server you point it at.
      </p>

      <h2 id="what-it-does">What it does</h2>
      <ul>
        <li>Follows the channel you pick, when your server runs several.</li>
        <li>The badge reads <strong>24/7</strong> while reruns are on air and <strong>LIVE</strong> while the main channel is live.</li>
        <li>The popup shows now playing with progress, up next, the current chat vote and the main channel.</li>
        <li>A desktop notification when the main channel goes live, and optionally when a new rerun starts.</li>
        <li>With your admin token saved, a Skip button for the current video. The token stays on that device and is never synced.</li>
      </ul>

      <h2 id="install-it">Install it</h2>
      <p>Until it is listed in the Chrome Web Store, load it from the repository:</p>
      <pre className="code">{`git clone ${REPO_URL}.git
cd ForeverStream
npm run build -w @foreverstream/extension`}</pre>
      <ol>
        <li>Open <code className="inline">chrome://extensions</code> and turn on <strong>Developer mode</strong>.</li>
        <li>Press <strong>Load unpacked</strong> and choose <code className="inline">apps/extension/dist/extension</code>.</li>
        <li>The settings page opens. Enter your server address, for example <code className="inline">https://stream.example.com</code>, and allow access when Chrome asks.</li>
      </ol>
      <p>The build also writes a zip file in <code className="inline">apps/extension/dist</code>, ready for a Chrome Web Store upload.</p>

      <h2 id="permissions">Permissions</h2>
      <table>
        <thead><tr><th>Permission</th><th>Why</th></tr></thead>
        <tbody>
          <tr><td>Storage</td><td>Saves your server address and preferences.</td></tr>
          <tr><td>Alarms</td><td>Checks the status feed once a minute.</td></tr>
          <tr><td>Notifications</td><td>Go-live and new-rerun alerts.</td></tr>
          <tr><td>Access to your server</td><td>Asked for only for the one address you enter.</td></tr>
        </tbody>
      </table>
    </article>
  );
}
