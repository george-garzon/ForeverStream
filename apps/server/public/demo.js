// Demo mode for the dashboard: answers every API call with sample data, so the dashboard can be
// previewed without a server. Loaded only by demo.html, never by the real dashboard.
(() => {
  const now = Date.now();
  const iso = (msAgo) => new Date(now - msAgo).toISOString();
  const H = 3600_000;
  const titles = [
    "Speedrun night, part 2", "Community games, March", "Building a cozy base", "Late night ranked",
    "Boss rush with chat", "Charity marathon, hour 1", "First playthrough, episode 7", "Q&A and chill",
  ];
  const items = titles.map((t, i) => ({
    id: (0xa1b2c3d4e500 + i).toString(16),
    title: t,
    source: { type: "file", path: `${t}.mp4` },
    durationSec: 3600 + i * 1730,
    addedAt: iso(40 * 86400_000),
    originalDate: iso((60 - i * 6) * 86400_000),
    enabled: i !== 6,
    plays: 31 - i * 3,
    lastPlayedAt: iso(i * H),
    error: null,
  }));
  const status = () => ({
    name: "Night Owl Reruns",
    state: "on-air",
    onAir: true,
    watchUrl: "https://example.com/watch",
    sessionStartedAt: iso(31 * H),
    nextRestartAt: new Date(now + 16.5 * H).toISOString(),
    nowPlaying: { id: items[0].id, title: items[0].title, isStinger: false, positionSec: 4360 + Math.floor((Date.now() - now) / 1000), durationSec: 11291, originalDate: items[0].originalDate },
    upNext: { id: items[1].id, title: items[1].title, durationSec: items[1].durationSec },
    vote: { options: [{ id: items[2].id, title: items[2].title, votes: 7 }, { id: items[4].id, title: items[4].title, votes: 4 }, { id: items[7].id, title: items[7].title, votes: 2 }], openedAt: iso(20 * 60_000) },
    main: { live: false, title: "", game: "", startedAt: null, viewers: 0, checkedAt: iso(40_000), url: "https://example.com/main", channel: "nightowl" },
    destinations: [{ name: "Twitch", platform: "twitch" }, { name: "YouTube", platform: "youtube" }],
  });
  const settings = {
    channelName: "Night Owl Reruns", watchUrl: "https://example.com/watch", autoStart: true,
    playback: { order: "smart-shuffle", stingerId: null, repeatGap: 0.5 },
    output: { quality: "1080p30", videoBitrateKbps: 4500, audioBitrateKbps: 160, restartAfterHours: 47.5, restartGapSec: 45, preset: "veryfast" },
    destinations: [
      { id: "d1", name: "Twitch", platform: "twitch", url: "rtmp://live.twitch.tv/app", key: "••••••••", enabled: true },
      { id: "d2", name: "YouTube", platform: "youtube", url: "rtmp://a.rtmp.youtube.com/live2", key: "••••••••", enabled: true },
    ],
    titleTemplate: "[24/7 Rerun] {title}",
    twitch: { enabled: true, rerunChannel: "nightowl_247", oauthToken: "••••••••", clientId: "sample-client-id", mainChannel: "nightowl", updateTitle: true, commands: true, liveAlerts: true },
    discordWebhookUrl: "••••••••",
    votes: { enabled: true, options: 3 },
    messages: {
      liveAlert: "🔴 {main} is live right now: {liveTitle}. Come say hi at {liveUrl}", now: "Now playing: {title}. {remaining} left.",
      next: "Up next: {next}. Starts in {remaining}.", live: "{main} has been live for {liveFor}: {liveUrl}",
      offline: "{main} is offline right now. You're watching a rerun. Follow to get notified!",
      voteOpen: "Vote for what plays next! {options}. Type !vote and a number.", voteCounted: "Vote counted. Option {leader} leads with {votes} votes.",
      commands: "Commands: !now, !next, !live, !vote <number>",
    },
  };
  const users = [
    { id: "00000000-0000-4000-8000-000000000001", email: "owner@example.com", name: "Sam (you)", role: "owner", createdAt: iso(40 * 86400_000), lastLoginAt: iso(5 * 60_000), disabled: false },
    { id: "00000000-0000-4000-8000-000000000002", email: "mod@example.com", name: "Riley", role: "editor", createdAt: iso(20 * 86400_000), lastLoginAt: iso(26 * H), disabled: false },
    { id: "00000000-0000-4000-8000-000000000003", email: "editor@example.com", name: "Jordan", role: "viewer", createdAt: iso(9 * 86400_000), lastLoginAt: null, disabled: false },
  ];
  function analytics(range) {
    const hours = { "24h": 24, "7d": 168, "30d": 720, "90d": 2160 }[range];
    const step = hours <= 168 ? 1 : 24;
    const start = Math.floor(now / H) * H - (hours - 1) * H;
    const points = [];
    for (let t = start; t <= now; t += step * H) {
      const hr = new Date(t).getUTCHours();
      const wave = 0.55 + 0.45 * Math.sin(((hr - 9) / 24) * 2 * Math.PI);
      const avg = Math.round((18 + 26 * wave + ((t / H) % 7)) * 10) / 10;
      points.push({
        t: new Date(t).toISOString(),
        onAirHours: step === 1 ? (t % (37 * H) < H ? 0.9 : 1) : 23.6,
        avgViewers: avg,
        peakViewers: Math.round(avg * 1.6),
        chatMessages: Math.round((40 + 120 * wave) * step * (step === 1 ? 1 : 0.6)),
        chatters: Math.round(6 + 14 * wave),
      });
    }
    const sum = (k) => Math.round(points.reduce((a, p) => a + p[k], 0) * 10) / 10;
    return {
      range, step: step === 1 ? "hour" : "day",
      totals: {
        onAirHours: sum("onAirHours"), uptimePct: 98.7, avgViewers: 31.4, peakViewers: Math.max(...points.map((p) => p.peakViewers)),
        viewerHours: Math.round(sum("onAirHours") * 31.4), chatMessages: sum("chatMessages"), commands: Math.round(sum("chatMessages") * 0.08),
        votes: Math.round(sum("chatMessages") * 0.05), alerts: Math.ceil(hours / 30), plays: Math.round(hours / 2.6), restarts: Math.ceil(hours / 47.5),
        errors: 1, statusHits: hours * 40,
      },
      points,
      topItems: items.slice(0, 6).map((i, n) => ({ id: i.id, title: i.title, airHours: Math.round((hours * 0.24) / (n + 1)) })),
      hasViewerData: true,
    };
  }
  const signedOut = location.hash === "#sign-in";
  const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    let p = url.pathname.replace(/^.*?\/api\//, "/api/");
    const method = (init.method || "GET").toUpperCase();
    const demoChannels = [
      { id: "c1", slug: "night-owl", name: "Night Owl Reruns", state: "on-air", onAir: true, nowPlaying: items[0].title, mainLive: false },
      { id: "c2", slug: "speedrun-archive", name: "Speedrun Archive", state: "on-air", onAir: true, nowPlaying: "Any% world record attempts", mainLive: false },
      { id: "c3", slug: "music-nights", name: "Music Nights", state: "stopped", onAir: false, nowPlaying: null, mainLive: false },
    ];
    if (p === "/api/channels" && method === "GET") return json({ channels: demoChannels });
    p = p.replace(/^\/api\/channels\/[^/]+(?=\/)/, "/api");
    if (p === "/api/auth/setup") return json({ hasUsers: true, mailConfigured: true });
    if (p === "/api/auth/request") return json({ ok: true });
    if (p === "/api/auth/verify") return json({ error: "This is a demo, so no code works here." }, 401);
    if (p === "/api/status") return json(status());
    if (signedOut) return json({ error: "Sign in first" }, 401);
    if (p === "/api/me") return json({ via: "session", role: "owner", user: users[0], mailConfigured: true, sessions: [
      { id: "aaaaaaaaaaaaaaaa", createdAt: iso(3 * 86400_000), lastSeenAt: iso(60_000), userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Chrome", current: true },
      { id: "bbbbbbbbbbbbbbbb", createdAt: iso(12 * 86400_000), lastSeenAt: iso(30 * H), userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2) Safari", current: false },
    ] });
    if (p === "/api/vods/settings") return json({ error: "Saving is off in the demo." }, 400);
    if (p === "/api/vods") {
      const step = (status, detail = "", url) => ({ status, detail, ...(url ? { url } : {}) });
      return json({
        live: { id: "v0", since: Date.now() - 2.3 * H, bytes: 4.1e9 },
        ports: [9001],
        obsUrl: "srt://your-server:9000?passphrase=demo-passphrase-123&pbkeylen=32&latency=300000",
        settings: {
          enabled: true, ingest: { port: 9000, passphrase: "••••••••", latencyMs: 300 },
          relay: [{ id: "r1", platform: "twitch", name: "Twitch", url: "rtmp://live.twitch.tv/app", key: "••••••••", enabled: true }],
          minDurationSec: 120, titleTemplate: "{title}", normalize: false, library: true, inbox: true, deleteLocalAfterUpload: false,
          youtube: { enabled: true, clientId: "1234-demo.apps.googleusercontent.com", clientSecret: "••••••••", refreshToken: "••••••••", playlistId: "PLdemo", privacy: "unlisted", titleTemplate: "{title} | {date}", descriptionTemplate: "Streamed live on {date}.", categoryId: "20" },
          s3: { enabled: false, endpoint: "", region: "auto", bucket: "", accessKeyId: "", secretAccessKey: "", prefix: "vods/", pathStyle: true },
        },
        history: [
          { id: "a1b2c3d4", source: "recording", title: "Late night ranked grind", startedAt: iso(26 * H), endedAt: iso(21 * H), durationSec: 5 * 3600 + 312, sizeBytes: 9.2e9, file: null, status: "done",
            steps: { mp4: step("done", "Copied into MP4 without re-encoding"), youtube: step("done", "Uploaded as unlisted and added to the playlist", "https://www.youtube.com/"), storage: step("skipped", "Off"), library: step("done", "Added to the 24/7 library") } },
          { id: "e5f6a7b8", source: "inbox", title: "Charity marathon part 2", startedAt: iso(50 * H), endedAt: iso(50 * H), durationSec: 3 * 3600 + 1800, sizeBytes: 6.4e9, file: null, status: "failed",
            steps: { mp4: step("done", "Copied into MP4 without re-encoding"), youtube: step("failed", "YouTube said: quotaExceeded"), storage: step("skipped", "Off"), library: step("done", "Added to the 24/7 library") } },
        ],
      });
    }
    if (p === "/api/onair") {
      if (method !== "GET") return json({ error: "Saving is off in the demo." }, 400);
      return json({
        live: false, fontFound: true, copyMode: false, recorderOn: true, timeZone: "America/New_York", images: ["sponsor.png"],
        block: { id: "b1", name: "Evening highlights", days: [1, 2, 3, 4, 5], start: "18:00", end: "23:00", folder: "highlights", order: "shuffle", cutIn: false },
        settings: {
          live: { enabled: true, source: "obs", link: "", checkSec: 60, title: "🔴 LIVE now" },
          schedule: { enabled: true, blocks: [
            { id: "b1", name: "Evening highlights", days: [1, 2, 3, 4, 5], start: "18:00", end: "23:00", folder: "highlights", order: "shuffle", cutIn: false },
            { id: "b2", name: "Overnight full streams", days: [0, 1, 2, 3, 4, 5, 6], start: "23:00", end: "07:00", folder: "", order: "smart-shuffle", cutIn: true },
          ] },
          overlays: {
            nowPlaying: { enabled: true, text: "{title} · {date}", corner: "bottom-left", size: 34 },
            countdown: { enabled: true, text: "Live in {countdown}", times: ["Mon 19:00", "Thu 19:00"], withinHours: 24, corner: "top-right", size: 34 },
            image: { enabled: false, file: "sponsor.png", corner: "top-left", widthPct: 18, everyMin: 10, forSec: 20 },
          },
        },
      });
    }
    if (p === "/api/settings") return json(settings);
    if (p === "/api/library") return json({ items, queue: [items[3].id], jobs: [{ id: "j1", url: "https://example.com/past-broadcast", status: "running", message: "[download]  62.4% of 1.82GiB at 9.1MiB/s ETA 01:20", startedAt: iso(120_000) }] });
    if (p === "/api/analytics") return json(analytics(url.searchParams.get("range") || "7d"));
    if (p === "/api/users") return method === "GET" ? json({ users }) : json({ error: "Adding people is off in the demo." }, 400);
    if (p.startsWith("/api/clips")) return json({ error: "Auto clips needs its own service, so it isn't in this demo." }, 503);
    if (p === "/api/logs") return json({ logs: [
      { at: iso(31 * H), level: "info", scope: "stream", message: "Broadcast started to Twitch, YouTube" },
      { at: iso(2 * H), level: "info", scope: "stream", message: `Now playing: ${items[7].title}` },
      { at: iso(75 * 60_000), level: "info", scope: "stream", message: `Now playing: ${items[0].title}` },
      { at: iso(60_000), level: "info", scope: "community", message: "Connected to chat as nightowl_247" },
    ] });
    if (method !== "GET") return json({ error: "Buttons don't change anything in the demo." }, 409);
    return json({ error: "Not found" }, 404);
  };
  addEventListener("DOMContentLoaded", () => {
    const tab = location.hash.slice(1);
    if (tab && tab !== "sign-in") setTimeout(() => document.querySelector(`[data-tab="${tab}"]`)?.click(), 300);
  });
})();
