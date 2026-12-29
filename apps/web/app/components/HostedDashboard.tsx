"use client";

import { useState } from "react";
import { PLAN, PROFILES, RANGES, sampleReport, type Metric, type Point, type Range } from "../hosted-sample";
import { postJson } from "../post-json";

const number = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits });
const when = (t: number, step: number) =>
  new Date(t).toLocaleString("en-US", step === 1 ? { hour: "numeric", timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" });

/** The next round number at or above the largest bar: 1, 2, 2.5 or 5 times a power of ten. */
function niceMax(n: number) {
  const power = 10 ** Math.floor(Math.log10(n || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * power).find((m) => m >= n)!;
}

function BarChart({ label, total, metric, points, step }: { label: string; total: string; metric: Metric; points: Point[]; step: number }) {
  const [at, setAt] = useState<number | null>(null);
  const max = metric === "onAirHours" ? step : niceMax(Math.max(...points.map((p) => p[metric])));
  const hovered = at === null ? null : points[at];
  return (
    <div className="card dash-chart">
      <h3>{label}</h3>
      <div className="dash-total">{total}</div>
      <div className="dash-plot" role="img" aria-label={`${label}, ${points.length} bars. The figures are in the table below.`} onPointerLeave={() => setAt(null)}>
        {[max, max / 2, 0].map((v) => <span key={v} className="dash-grid" style={{ bottom: `${(v / max) * 100}%` }}><small>{number(v, 1)}</small></span>)}
        <div className="dash-bars">
          {points.map((p, i) => (
            <span key={p.t} className={at === i ? "is-on" : undefined} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
              <i style={{ height: `${(p[metric] / max) * 100}%` }} />
            </span>
          ))}
        </div>
        {hovered && (
          <div className="dash-tip" style={{ left: `${Math.min(88, Math.max(12, ((at! + 0.5) / points.length) * 100))}%` }}>
            <b>{number(hovered[metric], 1)}</b> {when(hovered.t, step)}
          </div>
        )}
      </div>
      <div className="dash-ends"><span>{when(points[0].t, step)}</span><span>{when(points.at(-1)!.t, step)}</span></div>
      <details>
        <summary>Show as a table</summary>
        <div className="dash-table">
          <table>
            <thead><tr><th>{step === 1 ? "Hour (UTC)" : "Day (UTC)"}</th><th>{label}</th></tr></thead>
            <tbody>{points.map((p) => <tr key={p.t}><td>{when(p.t, step)}</td><td>{number(p[metric], 1)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** What a hosted customer would see on their account page. Every figure is sample data for now. */
export function HostedDashboard({ email, now }: { email: string; now: number }) {
  const [id, setId] = useState(PROFILES[0].id);
  const profile = PROFILES.find((p) => p.id === id)!;
  const stored = PROFILES.reduce((a, p) => a + p.storageGb, 0);
  const [range, setRange] = useState<Range>("7d");
  const [error, setError] = useState("");
  const { points, step, totals, topItems } = sampleReport(profile, range, now);
  const chart = { points, step };

  async function logOut() {
    try {
      await postJson("/api/account/logout", {});
      window.location.assign("/");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="container dash tone-blue">
      <p className="dash-sample"><b>Sample data.</b> This previews a hosted account. Nothing is streaming, and the numbers are made up.</p>
      <header className="dash-head">
        <div>
          <h1>Your profiles</h1>
          <p className="muted">Hosted by ForeverStream for {email}</p>
        </div>
        <button className="btn btn-secondary btn-sm" type="button" onClick={logOut}>Log out</button>
      </header>
      {error && <p className="field-error" role="alert">{error}</p>}

      <div className="dash-profiles" role="group" aria-label="Profile">
        {PROFILES.map((p) => (
          <button key={p.id} type="button" className="card" aria-pressed={p.id === id} onClick={() => setId(p.id)}>
            <b>{p.name}</b>
            <span className={p.now ? "is-live" : undefined}>{p.now ? "On air" : "Stopped"}</span>
            <small>{p.platforms.map((x) => x.name).join(", ")}</small>
          </button>
        ))}
      </div>

      <h2 className="dash-title">{profile.name}</h2>
      <div className="dash-two">
        <div className="card">
          {profile.now ? (
            <>
              <span className="pill-live"><span className="live-dot" /> On air</span>
              <h2>{profile.now.title}</h2>
              <p>{profile.now.position} of {profile.now.length}. Next: {profile.now.next}</p>
              <div className="dash-meter"><i style={{ width: `${profile.now.progress}%` }} /></div>
            </>
          ) : (
            <>
              <h3>Stopped</h3>
              <h2>Nothing is playing</h2>
              <p>This profile was stopped {profile.stoppedDays} days ago.</p>
            </>
          )}
          <h3 className="dash-sub">Streaming platforms</h3>
          <dl>
            {profile.platforms.map((x) => (
              <div key={x.name}><dt>{x.name}<small>{x.account}</small></dt><dd className={profile.now ? "is-live" : undefined}>{profile.now ? "Live" : "Off"}</dd></div>
            ))}
          </dl>
        </div>
        <div className="card">
          <h3>Your plan, shared by all profiles</h3>
          <h2>{stored} GB <small>of {number(PLAN.storageLimitGb)} GB stored</small></h2>
          <p>{number(PLAN.storageLimitGb - stored)} GB left for new videos</p>
          <div className="dash-meter"><i style={{ width: `${(stored / PLAN.storageLimitGb) * 100}%` }} /></div>
          <dl>
            <div><dt>Profiles</dt><dd>{PROFILES.length} of {PLAN.profileLimit}</dd></div>
            <div><dt>Used by {profile.name}</dt><dd>{profile.storageGb} GB</dd></div>
            <div><dt>Stream quality</dt><dd>{PLAN.quality}</dd></div>
          </dl>
          <a href="/#hosted">Ask for more storage or profiles</a>
        </div>
      </div>

      <div className="dash-head">
        <h2 className="dash-title">Analytics</h2>
        <div className="dash-ranges" role="group" aria-label="Time range">
          {RANGES.map((r) => <button key={r.value} type="button" aria-pressed={range === r.value} onClick={() => setRange(r.value)}>{r.label}</button>)}
        </div>
      </div>
      <p className="dash-note">For {profile.name} only. Viewer and chat numbers come from Twitch.</p>
      <dl className="dash-tiles">
        {[
          ["Time on air", `${number(totals.uptimePct, 1)}%`],
          ["Average viewers", number(totals.avgViewers)],
          ["Peak viewers", number(totals.peakViewers)],
          ["Hours watched", number(totals.viewerHours)],
          ["Chat messages", number(totals.chatMessages)],
        ].map(([k, v]) => <div className="card" key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <div className="dash-two">
        <BarChart label="Hours on air" total={`${number(totals.onAirHours)} hours`} metric="onAirHours" {...chart} />
        <BarChart label="Average viewers" total={number(totals.avgViewers)} metric="avgViewers" {...chart} />
        <BarChart label="Peak viewers" total={number(totals.peakViewers)} metric="peakViewers" {...chart} />
        <BarChart label="Chat messages" total={number(totals.chatMessages)} metric="chatMessages" {...chart} />
      </div>
      <div className="card dash-top">
        <h3>Most aired videos</h3>
        <table>
          <thead><tr><th>Video</th><th>Hours on air</th></tr></thead>
          <tbody>{topItems.map((v) => <tr key={v.title}><td>{v.title}</td><td>{number(v.airHours, 1)}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
