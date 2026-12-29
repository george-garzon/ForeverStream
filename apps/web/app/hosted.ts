/** What the hosted dashboard shows. The website's own API sends these; hosted-sample.ts makes them up. */
export type Range = "24h" | "7d" | "30d" | "90d";
export type Metric = "onAirHours" | "avgViewers" | "peakViewers" | "chatMessages";
export type Action = "start" | "stop" | "skip" | "play-next" | "unqueue" | "enable" | "disable";
export type State = "stopped" | "starting" | "on-air" | "restarting" | "error";

export interface Channel { id: string; name: string; state: State; viewers: number | null }
export interface Status {
  state: State;
  watchUrl: string | null;
  now: { id: string; title: string; isLive: boolean; positionSec: number; durationSec: number } | null;
  next: string | null;
  destinations: { name: string; platform: string }[];
}
export interface Video { id: string; title: string; durationSec: number; date: string | null; plays: number; enabled: boolean; problem: boolean }
export interface Library { videos: Video[]; queue: string[] }
export interface Point extends Record<Metric, number> { t: number }
export interface Report {
  points: Point[];
  /** Hours each point covers. */
  step: number;
  totals: { onAirHours: number; uptimePct: number; avgViewers: number; peakViewers: number; viewerHours: number; chatMessages: number };
  topItems: { title: string; airHours: number }[];
  hasViewerData: boolean;
}
export interface Plan { storageGb?: number; channels?: number; quality?: string }
export interface Account { channels: Channel[]; plan: Plan }
/** Sent with the page, so the first view has data before any script runs. */
export interface First { account: Account; status: { id: string; at: number; data: Status } | null }

/** Where the dashboard gets its data: the website's API, or the sample. */
export interface Source {
  account(): Promise<Account>;
  status(channel: string): Promise<Status>;
  library(channel: string): Promise<Library>;
  report(channel: string, range: Range): Promise<Report>;
  act(channel: string, action: Action, extra?: { video?: string; index?: number }): Promise<void>;
}

export const RANGES: { value: Range; label: string; hours: number; step: number }[] = [
  { value: "24h", label: "24 hours", hours: 24, step: 1 },
  { value: "7d", label: "7 days", hours: 168, step: 24 },
  { value: "30d", label: "30 days", hours: 720, step: 24 },
  { value: "90d", label: "90 days", hours: 2160, step: 24 },
];
