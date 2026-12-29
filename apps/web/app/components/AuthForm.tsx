"use client";

import { useState, type FormEvent } from "react";
import { postJson } from "../post-json";
import { IconArrow, IconMail } from "./Icons";
import { LogoMark } from "./Logo";

const copy = {
  login: { title: "Log in to ForeverStream", button: "Log in with email", ask: "Don't have an account?", other: "/register", link: "Register here" },
  register: { title: "Register for ForeverStream", button: "Register with email", ask: "Already have an account?", other: "/login", link: "Log in here" },
};

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const t = copy[mode];
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get("code");
    setBusy(true);
    setError("");
    try {
      if (step === "email") {
        await postJson("/api/account/code", { email, mode });
        setStep("code");
      } else {
        await postJson("/api/account/verify", { email, code });
        window.location.assign("/account"); // a full load, so the header picks up the new session
        return;
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="auth">
      <a className="auth-home" href="/"><IconArrow width={16} height={16} style={{ transform: "rotate(180deg)" }} /> Home</a>
      <div className="auth-card">
        <a href="/" aria-label="ForeverStream home"><LogoMark size={48} /></a>
        <h1>{step === "email" ? t.title : "Check your email"}</h1>
        <p className="auth-sub" role="status">
          {step === "email" ? "Your channel, live while you sleep." : <>We sent an email to <b>{email.trim()}</b>. The code in it works for 10 minutes.</>}
        </p>
        <form key={step} className="auth-form field" onSubmit={submit}>
          {step === "email" ? (
            <input name="email" type="email" aria-label="Email" placeholder="you@example.com" autoComplete="email" autoFocus required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
          ) : (
            <input name="code" className="auth-code" aria-label="6-digit code" placeholder="000000" inputMode="numeric" autoComplete="one-time-code" pattern="\s*(\d\s*){6}" title="The 6 digits from the email" autoFocus required />
          )}
          {error && <p className="field-error" role="alert">{error}</p>}
          <button className="btn btn-dark" disabled={busy}>
            {step === "email" ? <><IconMail /> {busy ? "Sending" : t.button}</> : busy ? "Checking" : "Continue"}
          </button>
        </form>
        {step === "email" ? (
          <p className="auth-switch">{t.ask} <a href={t.other}>{t.link}</a></p>
        ) : (
          <p className="auth-switch"><button type="button" onClick={() => { setStep("email"); setError(""); }}>Use another email or send a new code</button></p>
        )}
      </div>
    </div>
  );
}
