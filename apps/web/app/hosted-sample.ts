import { RANGES, type Metric, type Point, type Range, type Report, type Source, type Status, type Video } from "./hosted";

/** Made-up channels for previewing the hosted dashboard. Buttons work, but only change this copy. */
const HOUR = 3600_000;

/** A profile is one 24/7 channel on the server: its own videos, chat bot and analytics, sent to any number of platforms. */
interface Profile {
  id: string;
  name: string;
  platforms: { name: string; account: string }[];
  /** Size of the audience compared with the first profile. */
  scale: number;
  /** Days since it was stopped; 0 while it is on air. */
  stoppedDays: number;
  videos: string[];
}
const PROFILES: Profile[] = [
  {
    id: "night-owl", name: "Night Owl Reruns", scale: 1, stoppedDays: 0,
    platforms: [{ name: "Twitch", account: "nightowl_247" }, { name: "YouTube", account: "Night Owl 24/7" }, { name: "Kick", account: "nightowl247" }],
    videos: ["Speedrun night, part 2", "Community games, March", "Building a cozy base", "Late night ranked", "Boss rush with chat"],
  },
  {
    id: "speedruns", name: "Speedrun Archive", scale: 0.55, stoppedDays: 0,
    platforms: [{ name: "Twitch", account: "nightowl_runs" }, { name: "YouTube", account: "Night Owl Speedruns" }],
    videos: ["Any% record attempts", "Glitchless run, first try", "100% marathon", "Route practice", "Race night"],
  },
  {
    id: "music", name: "Music Nights", scale: 0.35, stoppedDays: 2,
    platforms: [{ name: "Twitch", account: "nightowl_music" }, { name: "YouTube", account: "Night Owl Music" }],
    videos: ["Lo-fi building stream", "Piano requests", "Synth jam", "Vinyl evening", "Songwriting with chat"],
  },
];
const PLAN = { storageGb: 1000, channels: 5, quality: "1080p30" };
const SHARE = [0.21, 0.17, 0.13, 0.1, 0.08];

function sampleReport(profile: Profile, range: Range, now: number): Report {
  const { hours, step } = RANGES.find((r) => r.value === range)!;
  const count = hours / step;
  const last = Math.floor(now / (step * HOUR)) * step * HOUR;
  const points: Point[] = Array.from({ length: count }, (_, i) => {
    const t = last - (count - 1 - i) * step * HOUR;
    const n = t / (step * HOUR);
    const wave = step === 1 ? 0.5 + 0.5 * Math.sin(((new Date(t).getUTCHours() - 9) / 24) * 2 * Math.PI) : 0.5 + 0.3 * Math.sin(n / 2.3) + 0.2 * Math.sin(n / 0.9);
    const on = now - t >= profile.stoppedDays * 24 * HOUR;
    const avgViewers = on ? Math.round((22 + 26 * wave) * profile.scale) : 0;
    return {
      t,
      onAirHours: !on ? 0 : step === 1 ? (n % 37 === 0 ? 0.9 : 1) : n % 9 === 0 ? 22.8 : 23.9,
      avgViewers,
      peakViewers: Math.round(avgViewers * (1.5 + 0.2 * Math.sin(n))),
      chatMessages: on ? Math.round((30 + 70 * wave) * profile.scale * (step === 1 ? 1 : 18)) : 0,
    };
  });
  const sum = (m: Metric) => points.reduce((a, p) => a + p[m], 0);
  const onAir = sum("onAirHours");
  const viewerHours = points.reduce((a, p) => a + p.avgViewers * p.onAirHours, 0);
  return {
    points,
    step,
    totals: {
      onAirHours: onAir,
      uptimePct: (onAir / hours) * 100,
      avgViewers: onAir ? viewerHours / onAir : 0,
      peakViewers: Math.max(...points.map((p) => p.peakViewers)),
      viewerHours,
      chatMessages: sum("chatMessages"),
    },
    hasViewerData: true,
    topItems: profile.videos.map((title, i) => ({ title, airHours: onAir * SHARE[i] })),
  };
}

const VIEWERS = [1284, 37, 0];
const missing = () => Promise.reject(new Error("Not found"));

/** Answers like the website's API would, from memory. */
export function sampleSource(): Source {
  const channels = PROFILES.map((profile, n) => ({
    profile,
    on: profile.stoppedDays === 0,
    at: 0,
    startedAt: Date.now() - (n + 1) * 22 * 60_000,
    queue: [] as string[],
    videos: profile.videos.map((title, i): Video => ({
      id: `${n}${i}`.padStart(12, "0"), title, durationSec: 5400 + i * 1730 + n * 900, date: new Date(Date.now() - (60 - i * 6) * 24 * HOUR).toISOString(), plays: 31 - i * 3, enabled: i !== 4, problem: false,
    })),
  }));
  type Entry = (typeof channels)[number];
  const find = (id: string) => channels.find((c) => c.profile.id === id);
  const nextIndex = (c: Entry) => {
    const queued = c.videos.findIndex((v) => v.id === c.queue[0]);
    if (queued >= 0) return queued;
    for (let i = 1; i <= c.videos.length; i++) if (c.videos[(c.at + i) % c.videos.length].enabled) return (c.at + i) % c.videos.length;
    return c.at;
  };
  return {
    account: async () => ({ plan: PLAN, channels: channels.map((c, i) => ({ id: c.profile.id, name: c.profile.name, state: c.on ? "on-air" as const : "stopped" as const, viewers: c.on ? VIEWERS[i] : null })) }),
    status: async (id): Promise<Status> => {
      const c = find(id);
      if (!c) return missing();
      const v = c.videos[c.at];
      return {
        state: c.on ? "on-air" : "stopped",
        watchUrl: null,
        now: c.on ? { id: v.id, title: v.title, isLive: false, positionSec: (Date.now() - c.startedAt) / 1000, durationSec: v.durationSec } : null,
        next: c.videos[nextIndex(c)].title,
        destinations: c.profile.platforms.map((p) => ({ name: p.account, platform: p.name.toLowerCase() })),
      };
    },
    library: async (id) => {
      const c = find(id);
      return c ? { videos: c.videos.map((v) => ({ ...v })), queue: [...c.queue] } : missing();
    },
    report: async (id, range) => {
      const c = find(id);
      return c ? sampleReport(c.profile, range, Date.now()) : missing();
    },
    act: async (id, action, extra) => {
      const c = find(id);
      if (!c) return missing();
      const v = c.videos.find((x) => x.id === extra?.video);
      if (action === "stop") c.on = false;
      else if (action === "start") Object.assign(c, { on: true, startedAt: Date.now() });
      else if (action === "skip") {
        const next = nextIndex(c);
        if (c.videos[next].id === c.queue[0]) c.queue.shift();
        Object.assign(c, { at: next, startedAt: Date.now() });
      } else if (action === "play-next" && v) c.queue.push(v.id);
      else if (action === "unqueue") c.queue.splice(extra?.index ?? 0, 1);
      else if (v) v.enabled = action === "enable";
    },
  };
}
