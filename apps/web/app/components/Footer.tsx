import { Wordmark } from "./Logo";
import { REPO_URL } from "../site";

export function Footer() {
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
              <li><a href="/#clips">Auto clips (coming soon)</a></li>
            </ul>
          </div>
          <div>
            <h4>Self-host</h4>
            <ul>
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
      </div>
    </footer>
  );
}
