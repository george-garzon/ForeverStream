import { Wordmark } from "./Logo";
import { HOSTED, REPO_URL } from "../site";

/** `clips` is the AUTO_CLIPS feature switch. */
export function Footer({ clips }: { clips: boolean }) {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <Wordmark />
            <p className="muted" style={{ maxWidth: 320, fontSize: 14 }}>
              Your past streams, playing around the clock on a channel you own. Open source and self-hosted.
            </p>
          </div>
          <div>
            <h4>Product</h4>
            <ul>
              <li><a href="/#features">Features</a></li>
              <li><a href="/#how">How it works</a></li>
              <li><a href="/extension">Chrome extension</a></li>
              {HOSTED && <li><a href="/#hosted">Hosted plan</a></li>}
              {clips && <li><a href="/#clips">Auto clips (coming soon)</a></li>}
            </ul>
          </div>
          <div>
            <h4>Docs</h4>
            <ul>
              <li><a href="/docs">Feature guides</a></li>
              <li><a href="/self-host">Install guide</a></li>
              <li><a href="/self-host#config">Configuration</a></li>
              <li><a href="/self-host#api">API</a></li>
            </ul>
          </div>
          <div>
            <h4>Project</h4>
            <ul>
              <li><a href={REPO_URL}>GitHub</a></li>
              <li><a href={`${REPO_URL}/issues`}>Report an issue</a></li>
              <li><a href="/#faq">FAQ</a></li>
            </ul>
          </div>
        </div>
        <div className="footer-base">
          <span>© {new Date().getFullYear()} ForeverStream</span>
          <span>Not affiliated with Twitch, YouTube or Kick.</span>
        </div>
        <div className="footer-sign">
          <img src="/mascot.webp" alt="The ForeverStream mascot, a smiling camera holding a clapperboard" width={960} height={971} loading="lazy" decoding="async" draggable={false} />
          <span aria-hidden="true">FOREVER</span>
        </div>
      </div>
    </footer>
  );
}
