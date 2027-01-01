import { IconArrow } from "./Icons";
import { LogoMark } from "./Logo";

/** Stands in for the login form while the ACCOUNTS feature is switched off (FEATURE_ACCOUNTS). */
export function ComingSoon() {
  return (
    <div className="auth">
      <a className="auth-home" href="/"><IconArrow width={16} height={16} style={{ transform: "rotate(180deg)" }} /> Home</a>
      <div className="auth-card">
        <a href="/" aria-label="ForeverStream home"><LogoMark size={48} /></a>
        <h1>Coming soon</h1>
        <p className="auth-sub">Accounts aren&apos;t open yet. You can self-host ForeverStream for free today.</p>
        <a className="btn btn-dark" href="/self-host" style={{ marginTop: 28 }}>Self-host free</a>
        <p className="auth-switch">Want us to host it? <a href="/#hosted">Talk to us</a></p>
      </div>
    </div>
  );
}
