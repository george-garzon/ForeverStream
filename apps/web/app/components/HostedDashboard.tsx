"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RANGES, type Account, type Action, type Channel, type First, type Library, type Range, type Report, type Source, type State, type Status } from "../hosted";
import { sampleSource } from "../hosted-sample";
import { postJson } from "../post-json";
import { BarChart, number } from "./HostedChart";
import { IconHome, IconLibrary, IconNext, IconPlay, IconStop, IconUser, IconVote } from "./Icons";
import { LogoMark } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

const PAGES = [
  { id: "overview", label: "Overview", icon: <IconHome /> },
  { id: "videos", label: "Videos", icon: <IconLibrary /> },
  { id: "analytics", label: "Analytics", icon: <IconVote /> },
  { id: "account", label: "Account", icon: <IconUser /> },
] as const;
type PageId = (typeof PAGES)[number]["id"];

const STATES: Record<State, string> = { stopped: "Stopped", starting: "Starting", "on-air": "On air", restarting: "Starting a new broadcast", error: "Reconnecting" };
const PLATFORMS: Record<string, string> = { twitch: "Twitch", youtube: "YouTube", kick: "Kick", custom: "Other" };
const PAGE_SIZE = 50;

const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();
const stateClass = (s: State) => `dash-state${s === "on-air" ? " is-on" : s === "stopped" ? "" : " is-busy"}`;
function clock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api/hosted${path}`, { cache: "no-store" }).catch(() => {
    throw new Error("You seem to be offline. Check your connection.");
  });
  if (res.status === 401) window.location.assign("/login");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? "Something went wrong. Try again in a minute.");
  return data;
}
const websiteSource = (): Source => ({
  account: () => get(""),
  status: (c) => get(`/${c}/status`),
  library: (c) => get(`/${c}/library`),
  report: (c, range) => get(`/${c}/report?range=${range}`),
  act: (c, action, extra) => postJson(`/api/hosted/${c}`, { action, ...extra }),
});

/** Runs a customer's channels from the website. Everyday controls only: stream keys and settings stay on the server. */
/** `analytics` is the ANALYTICS feature switch: while it is off, the Analytics page is left out. */
export function HostedDashboard({ email, sample = false, channelPage = false, first = null, analytics = true }: { email: string; sample?: boolean; channelPage?: boolean; first?: First | null; analytics?: boolean }) {
  const pages = PAGES.filter((p) => analytics || p.id !== "analytics");
  const [source] = useState<Source>(() => (sample ? sampleSource() : websiteSource()));
  const [account, setAccount] = useState<Account | null>(first?.account ?? null);
  const [id, setId] = useState("");
  const [page, setPage] = useState<PageId>("overview");
  // Kept with the channel they belong to, so a slow answer never shows under another channel's name.
  const [status, setStatus] = useState<First["status"]>(first?.status ?? null);
  const [library, setLibrary] = useState<{ id: string; data: Library } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const current = useRef("");
  const channel = account?.channels.find((c) => c.id === id) ?? account?.channels[0];
  const channelId = channel?.id ?? "";
  useEffect(() => { current.current = channelId; }, [channelId]);

  const loadAccount = useCallback(async () => setAccount(await source.account()), [source]);
  const loadStatus = useCallback(async (c: string) => {
    const data = await source.status(c);
    if (current.current === c) setStatus({ id: c, at: Date.now(), data });
  }, [source]);
  const loadLibrary = useCallback(async (c: string) => {
    const data = await source.library(c);
    if (current.current === c) setLibrary({ id: c, data });
  }, [source]);

  // Regular checks. They wait while the tab is hidden and catch up when it comes back.
  const [offline, setOffline] = useState("");
  useEffect(() => {
    const check = async () => {
      if (document.hidden) return;
      try {
        await Promise.all([loadAccount(), channelId ? loadStatus(channelId) : null]);
        setOffline("");
      } catch (err) {
        setOffline((err as Error).message);
      }
    };
    void check();
    const timer = setInterval(check, 10_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [channelId, loadAccount, loadStatus]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const live = status?.id === channelId ? status.data : null;
  const videos = library?.id === channelId ? library.data : null;
  const playing = live?.now ?? null;
  // The queue moves on when a new video starts.
  useEffect(() => {
    if (channelId) loadLibrary(channelId).catch((err: Error) => setError(err.message));
  }, [channelId, playing?.id, loadLibrary]);

  const state: State = live?.state ?? channel?.state ?? "stopped";
  const on = state !== "stopped";
  const position = playing && status ? Math.min(playing.positionSec + Math.max(0, now - status.at) / 1000, playing.durationSec || Infinity) : 0;
  const progress = playing?.durationSec ? (position / playing.durationSec) * 100 : 0;

  async function act(action: Action, extra?: { video?: string; index?: number }) {
    if (busy || !channelId) return;
    if (action === "stop" && !window.confirm(`Stop ${channel!.name}? It goes offline for everyone watching.`)) return;
    setBusy(true);
    setError("");
    try {
      await source.act(channelId, action, extra);
      await Promise.all([loadStatus(channelId), loadLibrary(channelId), loadAccount()]);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  async function logOut() {
    try {
      await postJson("/api/account/logout", {});
      window.location.assign("/");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const bubble = (c: Channel) => {
    const s = c.id === channelId ? state : c.state;
    if (s === "stopped") return null;
    return <span className={`dash-bubble${s === "on-air" ? " is-on" : ""}`}>{s === "on-air" && c.viewers !== null ? compact(c.viewers) : ""}</span>;
  };
  const label = (c: Channel) => `${c.name}${c.state === "stopped" ? "" : c.viewers === null ? ", streaming" : `, live, ${number(c.viewers)} watching`}`;
  const watching = state === "on-air" ? channel?.viewers ?? null : null;

  return (
    <div className="dash tone-blue">
      <nav className="dash-rail" aria-label="Channels">
        <a className="dash-home" href="/" aria-label="ForeverStream home"><LogoMark size={36} /></a>
        {account?.channels.map((c, i) => (
          <button key={c.id} type="button" className="dash-avatar" data-tone={i % 6} title={label(c)} aria-label={label(c)} aria-current={c.id === channelId || undefined}
            onClick={() => { setId(c.id); setError(""); }}>
            {initials(c.name)}{bubble(c)}
          </button>
        ))}
      </nav>

      <aside className="dash-side">
        <div className="dash-name">
          <span>{channel?.name ?? "ForeverStream"}</span>
          {watching !== null && <span className="dash-watching" title={`${number(watching)} watching on Twitch`}>{compact(watching)}</span>}
        </div>
        <nav className="dash-nav" aria-label="Pages">
          {pages.map((p) => <button key={p.id} type="button" aria-current={page === p.id ? "page" : undefined} onClick={() => setPage(p.id)}>{p.icon}{p.label}</button>)}
        </nav>
        {channel && (
          <section className="dash-dock" aria-label="Stream">
            <div className="dash-dock-line">
              <div className="dash-dock-text">
                <span className={stateClass(state)}>{STATES[state]}</span>
                <span>{playing?.title ?? (on ? "Starting" : "Not streaming")}</span>
              </div>
              <button type="button" className="dash-round" aria-label="Skip to the next video" title="Skip" disabled={!on || busy} onClick={() => act("skip")}><IconNext /></button>
              <button type="button" className={`dash-round${on ? " is-stop" : ""}`} aria-label={on ? "Stop streaming" : "Start streaming"} title={on ? "Stop" : "Start"} disabled={busy} onClick={() => act(on ? "stop" : "start")}>
                {on ? <IconStop /> : <IconPlay />}
              </button>
            </div>
            {playing && <div className="dash-meter"><i style={{ width: `${progress}%` }} /></div>}
          </section>
        )}
      </aside>

      <div className="dash-sheet">
        <header className="dash-bar">
          <h1>{PAGES.find((p) => p.id === page)!.label}</h1>
          <ThemeToggle />
        </header>
        <div className="dash-page" key={`${page}-${channelId}`}>
          {sample && <p className="dash-notice"><b>Sample data.</b> This previews a hosted account. The buttons work, but nothing is really streaming.</p>}
          {offline && <p className="field-error" role="status">{offline}</p>}
          {error && <p className="field-error" role="alert">{error}</p>}
          {page === "account" ? (
            <AccountPage email={email} account={account} channelPage={channelPage} onLogOut={logOut} />
          ) : !account ? (
            !offline && <p className="muted">Loading your channels…</p>
          ) : !channel ? (
            <div className="card"><h2>Your channel is being set up</h2><p>It shows up here as soon as it&apos;s ready.</p></div>
          ) : page === "overview" ? (
            <div className="dash-overview">
              <div className="card dash-now">
                <div className="dash-stage"><span className={stateClass(state)}>{STATES[state]}</span></div>
                <h3>Now playing</h3>
                <h2>{playing?.title ?? (on ? "Starting" : "Nothing is playing")}</h2>
                <p>{playing ? (playing.isLive || !playing.durationSec ? "Your live stream" : `${clock(position)} of ${clock(playing.durationSec)}`) : on ? "The first video is on its way." : "Press Start to go back on air."}</p>
                {playing && <div className="dash-meter"><i style={{ width: `${progress}%` }} /></div>}
                <div className="dash-actions">
                  {on ? (
                    <>
                      <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => act("skip")}>Skip</button>
                      <button className="btn btn-secondary is-stop" type="button" disabled={busy} onClick={() => act("stop")}>Stop</button>
                    </>
                  ) : <button className="btn btn-primary" type="button" disabled={busy || !live} onClick={() => act("start")}>Start</button>}
                  {live?.watchUrl && <a className="btn btn-secondary" href={live.watchUrl} target="_blank" rel="noreferrer">Watch</a>}
                </div>
              </div>
              <div className="dash-stack">
                <div className="card">
                  <h3>Up next</h3>
                  <h2>{live?.next ?? "Nothing yet"}</h2>
                  {!!videos?.queue.length && (
                    <ul className="dash-list" aria-label="Queue">
                      {videos.queue.map((v, i) => (
                        <li key={`${v}-${i}`}>
                          <span className="dash-grow">{videos.videos.find((x) => x.id === v)?.title ?? "Removed video"}</span>
                          <button className="btn btn-secondary is-small" type="button" disabled={busy} onClick={() => act("unqueue", { video: v, index: i })}>Remove</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="card">
                  <h3>Streaming to</h3>
                  {live?.destinations.length ? (
                    <ul className="dash-list">
                      {live.destinations.map((d, i) => <li key={i}><span className="dash-grow">{PLATFORMS[d.platform] ?? d.platform}{d.name.toLowerCase() !== d.platform && <small>{d.name}</small>}</span></li>)}
                    </ul>
                  ) : <p>{live ? "No platform is connected yet." : "Loading…"}</p>}
                </div>
              </div>
            </div>
          ) : page === "videos" ? (
            <Videos library={videos} busy={busy} playing={playing?.id} act={act} />
          ) : (
            <Analytics source={source} channel={channelId} />
          )}
        </div>
      </div>
    </div>
  );
}

function Videos({ library, busy, playing, act }: { library: Library | null; busy: boolean; playing?: string; act: (action: Action, extra: { video: string }) => void }) {
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE_SIZE);
  if (!library) return <p className="muted">Loading your videos…</p>;
  const found = library.videos
    .filter((v) => v.title.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => (Date.parse(b.date ?? "") || 0) - (Date.parse(a.date ?? "") || 0));
  return (
    <>
      <div className="dash-tools">
        <input type="search" placeholder="Search videos" aria-label="Search videos" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE_SIZE); }} />
        <span className="muted">{number(library.videos.filter((v) => v.enabled).length)} of {number(library.videos.length)} turned on</span>
      </div>
      <div className="card">
        {!found.length && <p>{library.videos.length ? "No videos match that search." : "No videos yet."}</p>}
        <ul className="dash-list">
          {found.slice(0, shown).map((v) => (
            <li key={v.id}>
              <input type="checkbox" className="dash-switch" checked={v.enabled} disabled={busy} aria-label={`Play ${v.title}`} onChange={() => act(v.enabled ? "disable" : "enable", { video: v.id })} />
              <span className={`dash-grow${v.enabled ? "" : " is-off"}`}>
                {v.title}
                <small className={v.problem ? "is-bad" : undefined}>
                  {v.problem ? "This video can't be played right now" : `${clock(v.durationSec)}${v.date ? ` · ${new Date(v.date).toLocaleDateString()}` : ""} · ${number(v.plays)} ${v.plays === 1 ? "play" : "plays"}`}
                </small>
              </span>
              {v.id === playing ? <span className="dash-state is-on">Playing</span>
                : v.enabled && !v.problem && <button className="btn btn-secondary is-small" type="button" disabled={busy} onClick={() => act("play-next", { video: v.id })}>Play next</button>}
            </li>
          ))}
        </ul>
        {found.length > shown && <button className="btn btn-secondary" type="button" onClick={() => setShown(shown + PAGE_SIZE)}>Show more</button>}
      </div>
    </>
  );
}

function Analytics({ source, channel }: { source: Source; channel: string }) {
  const [range, setRange] = useState<Range>("7d");
  const [report, setReport] = useState<{ range: Range; data: Report } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let left = false;
    source.report(channel, range).then((data) => { if (!left) { setReport({ range, data }); setError(""); } }, (err: Error) => { if (!left) setError(err.message); });
    return () => { left = true; };
  }, [source, channel, range]);
  let body: ReactNode = <p className="muted">Loading…</p>;
  if (error) body = <p className="field-error" role="alert">{error}</p>;
  else if (report?.range === range) {
    const { totals, points, step, topItems, hasViewerData } = report.data;
    const chart = { points, step };
    body = (
      <>
        {!hasViewerData && <p className="dash-notice">There are no viewer numbers for this time yet. They come from Twitch.</p>}
        <dl className="dash-tiles">
          {[
            ["Time on air", `${number(totals.uptimePct, 1)}%`],
            ["Average viewers", hasViewerData ? number(totals.avgViewers) : "–"],
            ["Peak viewers", hasViewerData ? number(totals.peakViewers) : "–"],
            ["Hours watched", hasViewerData ? number(totals.viewerHours) : "–"],
            ["Chat messages", number(totals.chatMessages)],
          ].map(([k, v]) => <div className="card" key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <div className="dash-two">
          <BarChart label="Hours on air" total={`${number(totals.onAirHours)} hours`} metric="onAirHours" {...chart} />
          {hasViewerData && <BarChart label="Average viewers" total={number(totals.avgViewers)} metric="avgViewers" {...chart} />}
          {hasViewerData && <BarChart label="Peak viewers" total={number(totals.peakViewers)} metric="peakViewers" {...chart} />}
          <BarChart label="Chat messages" total={number(totals.chatMessages)} metric="chatMessages" {...chart} />
        </div>
        {topItems.length > 0 && (
          <div className="card dash-top">
            <h3>Most aired videos</h3>
            <table>
              <thead><tr><th>Video</th><th>Hours on air</th></tr></thead>
              <tbody>{topItems.map((v, i) => <tr key={i}><td>{v.title}</td><td>{number(v.airHours, 1)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </>
    );
  }
  return (
    <>
      <div className="dash-ranges" role="group" aria-label="Time range">
        {RANGES.map((r) => <button key={r.value} type="button" aria-pressed={range === r.value} onClick={() => setRange(r.value)}>{r.label}</button>)}
      </div>
      {body}
    </>
  );
}

function AccountPage({ email, account, channelPage, onLogOut }: { email: string; account: Account | null; channelPage: boolean; onLogOut: () => void }) {
  const plan = account?.plan;
  return (
    <div className="card">
      <h3>Logged in as</h3>
      <h2>{email}</h2>
      <dl>
        {account && <div><dt>Channels</dt><dd>{account.channels.length}{plan?.channels ? ` of ${plan.channels}` : ""}</dd></div>}
        {plan?.storageGb && <div><dt>Storage in your plan</dt><dd>{number(plan.storageGb)} GB</dd></div>}
        {plan?.quality && <div><dt>Stream quality</dt><dd>{plan.quality}</dd></div>}
      </dl>
      <p>To change stream keys, add videos or get more space, ask us and we&apos;ll set it up.</p>
      <div className="dash-actions">
        {channelPage && <a className="btn btn-primary" href="/account/channel">Your channel page</a>}
        <a className="btn btn-secondary" href="/#hosted">Contact us</a>
        <button className="btn btn-secondary" type="button" onClick={onLogOut}>Log out</button>
      </div>
    </div>
  );
}
