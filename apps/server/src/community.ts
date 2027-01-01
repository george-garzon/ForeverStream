import type { Analytics } from "./analytics.js";
import { isOn } from "./features.js";
import type { Settings } from "./config.js";
import { duration, fill } from "./format.js";
import type { LibraryItem } from "./library.js";
import { logger } from "./log.js";
import type { Playlist } from "./playlist.js";
import type { Streamer } from "./streamer.js";
import { Helix, TwitchChat, type ChatMessage, type LiveStatus } from "./twitch.js";


export interface VoteState {
  options: { id: string; title: string; votes: number }[];
  openedAt: string;
}

/** Chat bot, go-live watcher, title updates, votes and Discord alerts. */
export class Community {
  chat: TwitchChat | null = null;
  helix: Helix | null = null;
  main: LiveStatus | null = null;
  vote: VoteState | null = null;
  private voters = new Map<string, number>();
  private poll: NodeJS.Timeout | null = null;
  private configKey = "";

  /** Set by the channel when auto clips is available: marks the moment just played. */
  onClip: ((user: string) => Promise<void>) | null = null;
  private lastClip = 0;
  /** Live status of the rerun channel itself, for viewer counts. */
  rerun: LiveStatus | null = null;

  private log: ReturnType<typeof logger>;

  constructor(private getSettings: () => Settings, private streamer: Streamer, private playlist: Playlist, private analytics: Analytics, scope = "community") {
    this.log = logger(scope);
    streamer.on("item", (now: { item: LibraryItem; isStinger: boolean }) => {
      if (!now.isStinger) void this.onItem(now.item);
    });
  }

  get mainUrl(): string | null {
    const m = this.getSettings().twitch.mainChannel;
    return m ? `https://twitch.tv/${m.toLowerCase()}` : null;
  }

  close(): void {
    this.chat?.close();
    this.chat = null;
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    this.configKey = "closed";
  }

  /** (Re)connect when the relevant settings change. */
  configure(): void {
    const t = this.getSettings().twitch;
    const key = JSON.stringify([t.enabled, t.rerunChannel, t.oauthToken, t.clientId, t.mainChannel, isOn("CHAT_BOT")]);
    if (key === this.configKey) return;
    this.configKey = key;
    this.chat?.close();
    this.chat = null;
    this.helix = null;
    this.rerun = null;
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    if (!t.enabled) return;

    if (t.clientId && t.oauthToken) this.helix = new Helix(t.clientId, t.oauthToken);
    // With the chat bot switched off, ForeverStream doesn't join chat at all: no commands, votes, !clip or alerts in chat.
    if (t.rerunChannel && t.oauthToken && isOn("CHAT_BOT")) {
      this.chat = new TwitchChat(t.rerunChannel, t.oauthToken, t.rerunChannel);
      this.chat.on("message", (m: ChatMessage) => this.onChat(m));
      this.chat.connect();
    }
    if (this.helix && (t.mainChannel || t.rerunChannel)) {
      void this.checkMain();
      this.poll = setInterval(() => void this.checkMain(), 60_000);
    }
  }

  private values(extra: Record<string, string | number | null> = {}): Record<string, string | number | null> {
    const s = this.getSettings();
    const now = this.streamer.now;
    const next = this.playlist.peek();
    const remaining = now ? now.item.durationSec - this.streamer.positionSec : 0;
    return {
      title: now?.item.title ?? "nothing",
      next: next?.title ?? "to be decided",
      remaining: duration(remaining),
      main: s.twitch.mainChannel || "The streamer",
      liveUrl: this.mainUrl,
      liveTitle: this.main?.title ?? "",
      liveFor: this.main?.startedAt ? duration((Date.now() - Date.parse(this.main.startedAt)) / 1000) : "",
      channel: s.channelName,
      ...extra,
    };
  }

  private async checkMain(): Promise<void> {
    const s = this.getSettings();
    if (!this.helix) return;
    if (s.twitch.mainChannel) try {
      const status = await this.helix.liveStatus(s.twitch.mainChannel);
      const wasLive = this.main?.live ?? null;
      this.main = status;
      if (status.live && wasLive === false && s.twitch.liveAlerts && isOn("LIVE_ALERTS")) {
        const msg = fill(s.messages.liveAlert, this.values());
        this.log.info(`Main channel went live: ${status.title}`);
        this.chat?.say(msg);
        void this.discord(msg);
        this.analytics.count("alerts");
      }
    } catch (err) {
      this.log.warn(`Could not check the main channel: ${(err as Error).message}`);
    }
    if (s.twitch.rerunChannel && this.streamer.state === "on-air") {
      try {
        this.rerun = await this.helix.liveStatus(s.twitch.rerunChannel);
        if (this.rerun.live) this.analytics.viewers(this.rerun.viewers);
      } catch (err) {
        this.rerun = null; // an old count is worse than none
        this.log.warn(`Could not read viewer count: ${(err as Error).message}`);
      }
    }
  }

  async discord(content: string): Promise<void> {
    const url = this.getSettings().discordWebhookUrl;
    if (!url) return;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) this.log.warn(`Discord webhook answered ${res.status}`);
    } catch (err) {
      this.log.warn(`Discord webhook failed: ${(err as Error).message}`);
    }
  }

  private async onItem(item: LibraryItem): Promise<void> {
    const s = this.getSettings();
    if (this.helix && s.twitch.updateTitle && s.twitch.rerunChannel && isOn("TITLE_UPDATES")) {
      this.helix.setTitle(s.twitch.rerunChannel, fill(s.titleTemplate, { title: item.title, channel: s.channelName }))
        .catch((err) => this.log.warn(`Could not update the stream title: ${(err as Error).message}`));
    }
    this.vote = null;
    this.voters.clear();
    this.playlist.voteWinner = null;
    if (s.votes.enabled && this.chat) {
      const options = this.playlist.candidates(s.votes.options, item.id);
      if (options.length >= 2) {
        this.vote = { options: options.map((o) => ({ id: o.id, title: o.title, votes: 0 })), openedAt: new Date().toISOString() };
        const list = this.vote.options.map((o, i) => `${i + 1}) ${o.title}`).join("  ");
        this.chat.say(fill(s.messages.voteOpen, this.values({ options: list })));
      }
    }
  }

  private onChat(m: ChatMessage): void {
    const s = this.getSettings();
    this.analytics.chatter(m.user);
    if (!s.twitch.commands) return;
    const [cmd, arg] = m.text.trim().toLowerCase().split(/\s+/);
    if (["!now", "!next", "!live", "!commands", "!help", "!vote", "!skip"].includes(cmd)) this.analytics.count("commands");
    const reply = (template: string, extra = {}) => this.chat?.say(`@${m.user} ${fill(template, this.values(extra))}`);
    switch (cmd) {
      case "!now":
        reply(s.messages.now);
        break;
      case "!next":
        reply(s.messages.next);
        break;
      case "!live":
        reply(this.main?.live ? s.messages.live : s.messages.offline);
        break;
      case "!commands":
      case "!help":
        reply(s.messages.commands);
        break;
      case "!vote": {
        if (!this.vote) return;
        const n = Number(arg);
        if (!Number.isInteger(n) || n < 1 || n > this.vote.options.length) return;
        const prev = this.voters.get(m.user);
        if (prev !== undefined) this.vote.options[prev].votes--;
        this.voters.set(m.user, n - 1);
        this.vote.options[n - 1].votes++;
        this.analytics.count("votes");
        const leader = [...this.vote.options].map((o, i) => ({ ...o, n: i + 1 })).sort((a, b) => b.votes - a.votes)[0];
        this.playlist.voteWinner = leader.id;
        reply(s.messages.voteCounted, { leader: leader.n, votes: leader.votes });
        break;
      }
      case "!clip": {
        if (!this.onClip || !this.streamer.now || this.streamer.now.isStinger) return;
        const now = Date.now();
        if (now - this.lastClip < 120_000) return;
        this.lastClip = now;
        this.analytics.count("commands");
        this.onClip(m.user).then(
          () => this.chat?.say(`@${m.user} Clip marked. It goes to the review queue.`),
          (err) => this.log.warn(`!clip failed: ${(err as Error).message}`),
        );
        return;
      }
      case "!skip":
        if (m.isMod) this.streamer.skip();
        break;
    }
  }
}
