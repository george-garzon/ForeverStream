"use client";

import { useState, type FormEvent } from "react";
import { CHANNELS, LIMITS, PLATFORMS, QUALITY, STORAGE, TIMING } from "../sales";

function Select({ name, label, options }: { name: string; label: string; options: string[] }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select name={name} required defaultValue="">
        <option value="" disabled>Choose</option>
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </label>
  );
}

export function SalesForm() {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!data.has("platforms")) return setError("Pick at least one platform.");
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...Object.fromEntries(data), platforms: data.getAll("platforms") }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? "Your message couldn't be sent. Try again in a minute.");
      }
      setState("sent");
    } catch (err) {
      setError(err instanceof TypeError ? "You seem to be offline. Check your connection and try again." : (err as Error).message);
      setState("idle");
    }
  }

  if (state === "sent")
    return (
      <div className="sales-form sales-sent" role="status">
        <h3>Thanks, <em>we have it.</em></h3>
        <p>We will reply to the email address you gave.</p>
      </div>
    );

  return (
    <form className="sales-form" onSubmit={submit}>
      <div className="field-row">
        <label className="field"><span>Name</span><input name="name" autoComplete="name" required maxLength={LIMITS.name} /></label>
        <label className="field"><span>Email</span><input name="email" type="email" autoComplete="email" required maxLength={LIMITS.email} /></label>
      </div>
      <label className="field"><span>Link to your channel</span><input name="channel" placeholder="twitch.tv/yourname" required maxLength={LIMITS.channel} /></label>

      <fieldset className="field">
        <legend>How much storage do you need?</legend>
        <div className="picks picks-storage">
          {STORAGE.map((s) => (
            <label key={s.value}><input type="radio" name="storage" value={s.value} required /><span>{s.value}<small>{s.hint}</small></span></label>
          ))}
        </div>
        <p className="field-hint">Hours are for 1080p video at 6 Mbps, about 2.7 GB an hour.</p>
      </fieldset>

      <fieldset className="field">
        <legend>Where will it stream?</legend>
        <div className="picks">
          {PLATFORMS.map((p) => (
            <label key={p}><input type="checkbox" name="platforms" value={p} /><span>{p}</span></label>
          ))}
        </div>
      </fieldset>

      <div className="field-row field-row-3">
        <Select name="channels" label="24/7 channels" options={CHANNELS} />
        <Select name="quality" label="Stream quality" options={QUALITY} />
        <Select name="timing" label="When to start" options={TIMING} />
      </div>
      <label className="field"><span>Anything else? (optional)</span><textarea name="notes" rows={3} maxLength={LIMITS.notes} /></label>
      <label className="field-trap" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>

      {error && <p className="field-error" role="alert">{error}</p>}
      <button className="btn btn-primary" disabled={state === "sending"}>{state === "sending" ? "Sending" : "Talk to sales"}</button>
    </form>
  );
}
