/** Made-up numbers for previewing the hosted account page. Points and totals have the shape of the server's /api/analytics report. */
export type Range = "24h" | "7d" | "30d" | "90d";
export type Metric = "onAirHours" | "avgViewers" | "peakViewers" | "chatMessages";
export interface Point extends Record<Metric, number> { t: number }

const HOUR = 3600_000;
export const RANGES: { value: Range; label: string; hours: number; step: number }[] = [
  { value: "24h", label: "24 hours", hours: 24, step: 1 },
  { value: "7d", label: "7 days", hours: 168, step: 24 },
  { value: "30d", label: "30 days", hours: 720, step: 24 },
  { value: "90d", label: "90 days", hours: 2160, step: 24 },
];

/** A profile is one 24/7 channel on the server: its own videos, chat bot and analytics, sent to any number of platforms. */
export interface Profile {
  id: string;
  name: string;
  platforms: { name: string; account: string }[];
  now: { title: string; position: string; length: string; progress: number; next: string } | null;
  storageGb: number;
  /** Size of the audience compared with the first profile. */
  scale: number;
  /** Days since it was stopped; 0 while it is on air. */
  stoppedDays: number;
  videos: string[];
}
export const PROFILES: Profile[] = [
  {
    id: "night-owl", name: "Night Owl Reruns", storageGb: 380, scale: 1, stoppedDays: 0,
    platforms: [{ name: "Twitch", account: "nightowl_247" }, { name: "YouTube", account: "Night Owl 24/7" }, { name: "Kick", account: "nightowl247" }],
    now: { title: "Speedrun night, part 2", position: "1:12:40", length: "3:08:11", progress: 39, next: "Community games, March" },
    videos: ["Speedrun night, part 2", "Community games, March", "Building a cozy base", "Late night ranked", "Boss rush with chat"],
  },
  {
    id: "speedruns", name: "Speedrun Archive", storageGb: 190, scale: 0.55, stoppedDays: 0,
    platforms: [{ name: "Twitch", account: "nightowl_runs" }, { name: "YouTube", account: "Night Owl Speedruns" }],
    now: { title: "Any% record attempts", position: "0:41:05", length: "2:15:30", progress: 30, next: "Glitchless run, first try" },
    videos: ["Any% record attempts", "Glitchless run, first try", "100% marathon", "Route practice", "Race night"],
  },
  {
    id: "music", name: "Music Nights", storageGb: 70, scale: 0.35, stoppedDays: 2,
    platforms: [{ name: "Twitch", account: "nightowl_music" }, { name: "YouTube", account: "Night Owl Music" }],
    now: null,
    videos: ["Lo-fi building stream", "Piano requests", "Synth jam", "Vinyl evening", "Songwriting with chat"],
  },
];
export const PLAN = { storageLimitGb: 1000, profileLimit: 5, quality: "1080p30" };
const SHARE = [0.21, 0.17, 0.13, 0.1, 0.08];

export function sampleReport(profile: Profile, range: Range, now: number) {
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
    topItems: profile.videos.map((title, i) => ({ title, airHours: onAir * SHARE[i] })),
  };
}
