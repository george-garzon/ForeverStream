// ForeverStream dashboard. Plain JS, no build step.
import { HELP } from "./help.js";
import { setPicture } from "./thumbs.js";
// Open /?demo to preview the dashboard with sample data and no server calls.
if (new URLSearchParams(location.search).has("demo")) await import("./demo.js");
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const TOKEN_KEY = "foreverstream.token";

let token = localStorage.getItem(TOKEN_KEY) || "";
let me = null;
const CHANNEL_KEY = "foreverstream.channel";
let channelId = localStorage.getItem(CHANNEL_KEY) || "";
let channels = [];
/** Turn /api/x into /api/channels/<current channel>/x. */
const ch = (p) => `/api/channels/${encodeURIComponent(channelId)}${p.slice(4)}`;
/** Tell the layout (desktop.js) what changed. */
const emit = (name, detail) => dispatchEvent(new CustomEvent(`fs:${name}`, { detail }));
const device = /Mac/.test(navigator.platform) ? "Mac" : "PC";
let settings = null;
let library = { items: [], queue: [], jobs: [] };
let status = null;
let statusFetchedAt = 0;

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      "X-ForeverStream": "1",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    showLogin(token ? "That token didn't work. Check it and try again." : "");
    throw new Error("unauthorized");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function fmt(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
function ago(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h}h ${min % 60}m`;
}
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children) node.append(c?.nodeType ? c : document.createTextNode(c ?? ""));
  return node;
}

/** Ask for one line of text. Used instead of prompt(), which the desktop app doesn't have. */
function ask(label, value = "") {
  const box = $("#ask");
  $("#ask-label").textContent = label;
  $("#ask-input").value = value;
  box.returnValue = "cancel";
  return new Promise((resolve) => {
    box.addEventListener("close", () => resolve(box.returnValue === "ok" ? $("#ask-input").value.trim() : null), { once: true });
    box.showModal();
    $("#ask-input").select();
  });
}

/* ---------- Login ---------- */
let loginEmail = "";
function showLogin(message = "") {
  $("#app").hidden = true;
  $("#login-error").textContent = message;
  fetch("/api/auth/setup").then((r) => r.json()).then((s) => {
    const hint = $("#setup-hint");
    if (s.desktop) {
      // The desktop app has no accounts or codes. Its own window signs in by itself.
      for (const id of ["#email-form", "#code-form", "#token-form", "#toggle-token"]) $(id).hidden = true;
      $("#login-title").textContent = "Open the ForeverStream app to use this dashboard";
      $("#login-error").textContent = "";
      hint.hidden = false;
      hint.textContent = `ForeverStream is running on this ${device}. The dashboard opens in the app's own window, already signed in.`;
      return;
    }
    hint.hidden = s.hasUsers && s.mailConfigured;
    hint.textContent = !s.hasUsers
      ? "No accounts yet. Sign in with the admin token first, then add your email on the Team tab."
      : "This server has no mail settings yet, so sign-in codes are printed in the server's console output.";
  }).catch(() => {}).finally(() => {
    // Shown once we know which version to show, unless a sign-in went through meanwhile.
    if ($("#app").hidden) $("#login").hidden = false;
  });
}
function loginStep(step) {
  $("#email-form").hidden = step !== "email";
  $("#code-form").hidden = step !== "code";
  $("#token-form").hidden = step !== "token";
  $("#toggle-token").textContent = step === "token" ? "Sign in with an email code instead" : "Sign in with the admin token instead";
  $("#login-error").textContent = "";
}
$("#toggle-token").addEventListener("click", () => loginStep($("#token-form").hidden ? "token" : "email"));
$("#code-back").addEventListener("click", () => loginStep("email"));
$("#email-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  loginEmail = $("#login-email").value.trim();
  try {
    await api("/api/auth/request", { method: "POST", body: { email: loginEmail } });
    $("#code-sent").textContent = `If ${loginEmail} has an account, a code is on its way. It expires in 10 minutes.`;
    loginStep("code");
    $("#login-code").focus();
  } catch (err) {
    $("#login-error").textContent = err.message;
  }
});
$("#code-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/auth/verify", { method: "POST", body: { email: loginEmail, code: $("#login-code").value } });
    token = "";
    localStorage.removeItem(TOKEN_KEY);
    $("#login-code").value = "";
    loginStep("email");
    boot();
  } catch (err) {
    $("#login-error").textContent = err.message;
  }
});
$("#token-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  token = $("#token").value.trim();
  try {
    await api("/api/me");
    localStorage.setItem(TOKEN_KEY, token);
    $("#token").value = "";
    loginStep("email");
    boot();
  } catch (err) {
    token = "";
    if (err.message !== "unauthorized") $("#login-error").textContent = err.message;
    else $("#login-error").textContent = "That token didn't work. Check it and try again.";
  }
});
$("#logout").addEventListener("click", async () => {
  if (!token) await api("/api/auth/logout", { method: "POST" }).catch(() => {});
  localStorage.removeItem(TOKEN_KEY);
  token = "";
  me = null;
  showLogin();
});

const RANK = { viewer: 0, editor: 1, owner: 2 };
const can = (role) => me && RANK[me.role] >= RANK[role];
/** Feature switches from the server (FEATURE_<NAME>). An older server sends none, and then everything is on. */
const on = (feature) => me?.features?.[feature] !== false;
/** Hides what belongs to a switched-off feature. data-feature lists names; the element shows while any of them is on. */
function applyFeatures() {
  for (const n of $$("[data-feature]")) n.toggleAttribute("data-off", !n.dataset.feature.split(" ").some(on));
  // Don't leave a tab open that is now gone.
  if ($('.tabs [aria-selected="true"]')?.hasAttribute("data-off")) $('.tabs [data-tab="overview"]').click();
}
function applyRole() {
  $$("[data-min-role]").forEach((n) => (n.hidden = !can(n.dataset.minRole)));
  $$("[data-control]").forEach((b) => (b.hidden = !can("editor")));
  $("#add-form").hidden = !can("editor");
  $("#scan").hidden = !can("editor");
  $("#whoami").textContent = me.user ? `${me.user.email} · ${me.role}` : "Admin token · owner";
  if (me.desktop) {
    // One person on their own PC: no accounts to manage, and auto clips needs a separate worker.
    for (const tab of ["team", "account", "clips"]) $(`[data-tab="${tab}"]`).hidden = true;
    $("#logout").hidden = true;
    $("#whoami").textContent = `Streaming from this ${device}`;
    $("#folders").hidden = false;
    $("#scan").textContent = "Scan now";
    $("#library-help").textContent = "Videos play straight from your folders, and new recordings are added a minute or two after they finish. Removing a video never deletes the file. Scan now brings removed videos back.";
    $("#library-empty").textContent = "No videos yet. Add a folder with your recordings.";
    $("#auto-start-label").textContent = "Start streaming when ForeverStream opens";
  }
  applyFeatures();
  showHelp($('.tabs [aria-selected="true"]').dataset.tab);
}

/* ---------- Help ---------- */
/** Show the help for a tab, closed. The full guide is linked when the server knows where the website is (DOCS_URL). */
function showHelp(tab) {
  const help = HELP[tab];
  const box = $("#help");
  box.hidden = !help;
  box.open = false;
  if (!help) return;
  $("#help-title").textContent = help.title;
  $("#help-points").replaceChildren(...help.points.map((p) => el("li", {}, p)));
  const link = $("#help-link");
  link.hidden = !me?.docsUrl;
  if (me?.docsUrl) link.href = `${me.docsUrl}/docs${help.guide && `/${help.guide}`}`;
}

/* ---------- Tabs ---------- */
$$(".tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    $$(".tabs button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    $$("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== b.dataset.tab));
    showHelp(b.dataset.tab);
    if (b.dataset.tab === "logs") loadLogs();
    if (b.dataset.tab === "library") loadLibrary();
    if (b.dataset.tab === "analytics") loadAnalytics();
    if (b.dataset.tab === "uploads") loadVods();
    if (b.dataset.tab === "onair") loadOnAir();
    if (b.dataset.tab === "team") loadTeam();
    if (b.dataset.tab === "channels") loadChannels();
    if (b.dataset.tab === "clips") loadClips();
    if (b.dataset.tab === "account") renderAccount();
  }),
);

/* ---------- Overview ---------- */
const STATE_TEXT = { stopped: "Stopped", starting: "Starting", "on-air": "On air", restarting: "Starting a new broadcast", error: "Reconnecting" };

async function loadStatus() {
  try {
    const res = await fetch(ch("/api/status"));
    status = await res.json();
    statusFetchedAt = Date.now();
    renderStatus();
  } catch { /* offline; try again next tick */ }
}

/** Roughly how far viewers are behind each platform's ingest, in seconds. It can't be measured from here. */
const VIEWER_DELAY = { twitch: 10, kick: 10, youtube: 20, custom: 10 };

/** Where a change of video is: being opened, then on its way to viewers. Null once they should be seeing it. */
function changeover() {
  if (status.loading) return { phase: "loading", text: "Loading next video" };
  const now = status.nowPlaying;
  if (status.state !== "on-air" || typeof now?.sinceSec !== "number") return null;
  const delays = (status.destinations || []).filter((d) => d.state === "connected").map((d) => VIEWER_DELAY[d.platform] ?? 10);
  if (!delays.length) return null;
  const total = Math.max(...delays);
  const passed = now.sinceSec + (Date.now() - statusFetchedAt) / 1000;
  if (passed >= total) return null;
  return { phase: "reaching", text: `Reaching viewers, about ${Math.ceil(total - passed)}s`, share: passed / total };
}

/** Draw the circle: spinning while a video loads, filling while it reaches viewers. */
function drawRing(ring, change) {
  ring.hidden = !change;
  ring.classList.toggle("spin", change?.phase === "loading");
  ring.style.setProperty("--share", change?.phase === "loading" ? "25%" : `${Math.round((change?.share ?? 0) * 100)}%`);
}

/** Ask again soon while a video loads, instead of at the next regular check. */
let soon = null;
function watchLoading() {
  if (!status.loading || soon) return;
  soon = setTimeout(() => {
    soon = null;
    loadStatus();
  }, 700);
}

function renderStatus() {
  if (!status) return;
  const change = changeover();
  watchLoading();
  drawRing($("#skip-ring"), change);

  const chip = $("#state-chip");
  chip.className = `chip ${status.state}`;
  $("#state-text").textContent = STATE_TEXT[status.state] || status.state;
  $("#restart-at").textContent = status.nextRestartAt ? `Next new broadcast ${new Date(status.nextRestartAt).toLocaleString()}` : "";
  const down = (status.destinations || []).filter((d) => d.problem);
  const problems = down.length ? [`${down.map((d) => `${d.name} ${d.problem}`).join(". ")}. Trying again.`] : [];
  if (status.youtubeProblem) problems.push(`${status.youtubeProblem}. ${status.state === "on-air" ? "Playing a saved video, then trying again." : "Trying again."}`);
  $("#stream-problem").textContent = problems.join(" ");
  $("#stream-problem").hidden = !problems.length;
  const now = status.nowPlaying;
  const pos = now ? now.positionSec + (Date.now() - statusFetchedAt) / 1000 : 0;
  $("#now-title").textContent = status.loading?.title ?? (now ? now.title : "Nothing yet");
  $("#now-meta").textContent = change ? `${change.text}…` : now
    ? `${now.isStinger ? "Stinger · " : ""}${fmt(pos)} of ${fmt(now.durationSec)}${now.originalDate ? ` · first streamed ${new Date(now.originalDate).toLocaleDateString()}` : ""}`
    : "Press Start when your library and a destination are ready.";
  $("#now-progress").style.width = now && !status.loading && now.durationSec ? `${Math.min(100, (pos / now.durationSec) * 100)}%` : "0";
  $("#next-title").textContent = status.upNext ? status.upNext.title : "—";
  const main = status.main;
  if (main) {
    $("#main-status").textContent = main.live ? `${main.channel} is live` : `${main.channel} is offline`;
    $("#main-meta").textContent = main.live ? `${main.title}${main.startedAt ? ` · for ${ago(main.startedAt)}` : ""}` : `Checked ${new Date(main.checkedAt).toLocaleTimeString()}`;
  }
  const vote = status.vote;
  $("#vote-card").hidden = !vote;
  if (vote) $("#vote-list").replaceChildren(...vote.options.map((o, i) => el("li", {}, `${i + 1}) ${o.title}`, el("strong", {}, `${o.votes}`))));
  const running = status.state !== "stopped";
  $('[data-control="start"]').disabled = running;
  $('[data-control="skip"]').disabled = !running || !!status.loading;
  $('[data-control="restart"]').disabled = !running;
  $('[data-control="stop"]').disabled = !running;
  emit("status", { status, channelId, change });
}

$$("[data-control]").forEach((b) =>
  b.addEventListener("click", async () => {
    $("#control-error").textContent = "";
    if (b.dataset.control === "stop" && !confirm("Stop streaming? Your channel goes offline.")) return;
    b.disabled = true;
    try {
      status = await api(ch(`/api/control/${b.dataset.control}`), { method: "POST" });
      statusFetchedAt = Date.now();
      renderStatus();
    } catch (err) {
      $("#control-error").textContent = err.message;
      b.disabled = false;
    }
  }),
);

function renderQueue() {
  const items = library.queue.map((id) => library.items.find((i) => i.id === id)).filter(Boolean);
  $("#queue-empty").hidden = items.length > 0;
  $("#queue").replaceChildren(
    ...items.map((item, idx) =>
      el("li", {}, item.title, el("button", { class: "btn btn-sm btn-ghost", onclick: async () => {
        await api(ch(`/api/queue/${idx}`), { method: "DELETE" });
        loadLibrary();
      } }, "Remove")),
    ),
  );
}

/* ---------- Library ---------- */
/** Without the sources: reloading those would drop edits that are not saved yet. The timers use this one. */
async function refreshLibrary() {
  library = await api(ch("/api/library"));
  renderLibrary();
  renderQueue();
  renderStingerOptions();
}
async function loadLibrary() {
  await refreshLibrary();
  loadSources().catch(() => {});
}

/** Where a video came from, for the filter: the folder it sits in, or a link. */
function originOf(item) {
  if (item.source.type === "url") return "Link";
  if (item.source.type === "youtube") return "YouTube";
  const file = item.source.path;
  const root = (library.downloadDirs || []).find((d) => file.startsWith(d) && /[\\/]/.test(file[d.length] || ""));
  const parts = (root ? file.slice(root.length + 1) : file).split(/[\\/]/);
  if (parts[0] === "imports") return "Imported";
  if (parts[0] === "vods") return "Recorded";
  if (parts[0] === "sync" && parts.length > 2) return `Synced: ${parts[1]}`;
  return "Folder";
}
function filteredLibrary() {
  const text = $("#f-text").value.trim().toLowerCase();
  // Whole days in this computer's time zone, like the dates in the list.
  const dayStart = (value, plus = 0) => {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d + plus).getTime();
  };
  const from = $("#f-from").value ? dayStart($("#f-from").value) : null;
  const to = $("#f-to").value ? dayStart($("#f-to").value, 1) : null;
  const origin = $("#f-origin").value;
  const state = $("#f-state").value;
  const [minLen, maxLen] = ($("#f-length").value || "-").split("-").map((v) => (v ? Number(v) * 60 : null));
  return library.items.filter((item) => {
    const when = Date.parse(item.originalDate || item.addedAt) || 0;
    if (text && !item.title.toLowerCase().includes(text)) return false;
    if (from !== null && when < from) return false;
    if (to !== null && when >= to) return false;
    if (origin && originOf(item) !== origin) return false;
    if (state === "on" && !item.enabled) return false;
    if (state === "off" && item.enabled) return false;
    if (state === "never" && item.plays > 0) return false;
    if (state === "error" && !item.error) return false;
    if (minLen !== null && item.durationSec < minLen) return false;
    if (maxLen !== null && item.durationSec >= maxLen) return false;
    return true;
  });
}
function renderOriginOptions() {
  const sel = $("#f-origin");
  const current = sel.value;
  const origins = [...new Set(library.items.map(originOf))].sort();
  sel.replaceChildren(el("option", { value: "" }, "Anywhere"), ...origins.map((o) => el("option", { value: o }, o)));
  sel.value = origins.includes(current) ? current : "";
}

function renderFolders() {
  $("#scan-state").textContent = library.scanning ? "Looking for videos…" : "";
  const moved = library.downloadDir !== library.mediaDir;
  $("#download-problem").textContent = library.downloadProblem || "";
  $("#folder-list").replaceChildren(
    el("li", {},
      el("span", { class: "path" }, library.downloadDir),
      el("span", { class: "row gap wrap-row" },
        el("span", { class: "muted" }, "New downloads go here"),
        can("owner") ? el("button", { class: "btn btn-sm", onclick: async () => {
          const folder = await window.foreverstreamDesktop?.pickFolder("downloads");
          if (folder) setDownloads(folder);
        } }, "Change") : "",
        can("owner") && moved ? el("button", { class: "btn btn-sm", onclick: () => setDownloads(null) }, "Use the default") : "",
      ),
    ),
    moved ? el("li", {}, el("span", { class: "path" }, library.mediaDir), el("span", { class: "muted" }, "Recordings and earlier downloads")) : "",
    ...library.folders.filter((folder) => folder !== library.downloadDir).map((folder) => el("li", {},
      el("span", { class: "path" }, folder),
      el("button", { class: "btn btn-sm btn-danger", "aria-label": `Remove ${folder}`, onclick: async () => {
        if (!confirm(`Remove this folder and its videos from the library?\n\n${folder}\n\nThe files stay on your ${device}.`)) return;
        $("#folder-error").textContent = "";
        try {
          await api(ch("/api/library/folders"), { method: "DELETE", body: { path: folder } });
          loadLibrary();
        } catch (err) {
          $("#folder-error").textContent = err.message;
        }
      } }, "Remove"),
    )),
  );
}
async function setDownloads(folder) {
  $("#folder-error").textContent = "";
  try {
    await api(ch("/api/library/downloads"), { method: "PUT", body: { path: folder } });
    loadLibrary();
  } catch (err) {
    $("#folder-error").textContent = err.message;
  }
}
$("#add-folder").addEventListener("click", async () => {
  $("#folder-error").textContent = "";
  try {
    const folder = await window.foreverstreamDesktop?.pickFolder();
    if (!folder) return;
    await api(ch("/api/library/folders"), { method: "POST", body: { path: folder } });
    loadLibrary();
  } catch (err) {
    $("#folder-error").textContent = err.message;
  }
});

function thumb(item) {
  const img = el("img", { alt: "", onerror: (e) => e.target.remove() });
  setPicture(img, ch(`/api/library/${item.id}/thumb?v=${item.sizeBytes ?? 0}`), { lazy: true });
  return img;
}
function renderLibrary() {
  if (me?.desktop) renderFolders();
  renderOriginOptions();
  const shown = filteredLibrary();
  const rows = [...shown].sort((a, b) => (Date.parse(a.originalDate || a.addedAt) || 0) - (Date.parse(b.originalDate || b.addedAt) || 0));
  $("#library-empty").hidden = library.items.length > 0;
  const on = library.items.filter((i) => i.enabled).length;
  $("#lib-count").textContent = library.items.length
    ? `Showing ${shown.length} of ${library.items.length}. ${on} turned on for the rotation.`
    : "";
  $("#bulk-on").disabled = $("#bulk-off").disabled = shown.length === 0;
  $("#library-rows").replaceChildren(
    ...rows.map((item) => {
      const toggle = el("input", { type: "checkbox", "aria-label": `Play ${item.title}`, disabled: !can("editor") });
      toggle.checked = item.enabled;
      toggle.addEventListener("change", () => api(ch(`/api/library/${item.id}`), { method: "PATCH", body: { enabled: toggle.checked } }).then(loadLibrary));
      const title = el("td", {}, item.title, item.error ? el("span", { class: "err" }, item.error) : "");
      return el("tr", {},
        el("td", { class: "thumb" }, thumb(item)),
        el("td", {}, toggle),
        title,
        el("td", {}, fmt(item.durationSec)),
        el("td", {}, item.originalDate ? new Date(item.originalDate).toLocaleDateString() : "—"),
        el("td", { class: "muted small" }, originOf(item)),
        el("td", {}, String(item.plays)),
        can("editor") ? el("td", { class: "actions" },
          el("button", { class: "btn btn-sm", onclick: async () => { await api(ch("/api/queue"), { method: "POST", body: { id: item.id } }); loadLibrary(); } }, "Play next"),
          el("button", { class: "btn btn-sm", onclick: async () => {
            const name = await ask("Title", item.title);
            if (name) { await api(ch(`/api/library/${item.id}`), { method: "PATCH", body: { title: name } }); loadLibrary(); }
          } }, "Rename"),
          el("button", { class: "btn btn-sm btn-danger", onclick: async () => {
            if (!confirm(`Remove "${item.title}" from the library?${item.source.type === "file" ? " The file isn't deleted." : ""}`)) return;
            await api(ch(`/api/library/${item.id}`), { method: "DELETE" });
            loadLibrary();
          } }, "Remove"),
        ) : el("td"),
      );
    }),
  );
  emit("library", library);
  renderJobs();
}
/** Downloads. Rows are kept and updated in place so the bars move smoothly. */
function renderJobs() {
  const list = $("#jobs");
  const jobs = library.jobs.slice(0, 5);
  const rows = new Map([...list.children].map((n) => [n.dataset.id, n]));
  for (const [id, row] of rows) if (!jobs.some((j) => j.id === id)) row.remove();
  jobs.forEach((j, i) => {
    let row = rows.get(j.id);
    if (!row) {
      row = el("li", { "data-id": j.id },
        el("span", { class: "job-title" }),
        el("span", { class: "job-mark" }),
        el("div", { class: "progress", role: "progressbar", "aria-label": "Download progress", "aria-valuemin": "0", "aria-valuemax": "100" }, el("i")),
        el("span", { class: "job-note" }));
    }
    if (list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null);
    const percent = Math.floor(j.percent);
    row.className = `job ${j.status}`;
    $(".job-title", row).textContent = j.title || j.url;
    $(".job-title", row).title = j.url;
    $(".progress", row).setAttribute("aria-valuenow", String(percent));
    $(".progress i", row).style.width = `${j.percent}%`;
    const mark = $(".job-mark", row);
    if (j.status === "running") mark.textContent = `${percent}%`;
    else if (mark.dataset.status !== j.status) {
      const icon = svg("svg", { viewBox: "0 0 20 20", role: "img", "aria-label": j.status === "done" ? "Done" : "Failed" });
      icon.append(svg("path", { d: j.status === "done" ? "M5.5 10.5l3 3 6-7" : "M6.5 6.5l7 7M13.5 6.5l-7 7" }));
      mark.replaceChildren(icon);
    }
    mark.dataset.status = j.status;
    $(".job-note", row).textContent = [
      j.message,
      j.status === "running" && j.bytesPerSec ? `${(j.bytesPerSec / 1e6).toFixed(1)} MB/s` : "",
      j.status === "running" && j.etaSec ? `${fmt(j.etaSec)} left` : "",
    ].filter(Boolean).join(" · ");
  });
}
let pollingJobs = false;
async function pollJobs() {
  if (pollingJobs || !library.jobs.some((j) => j.status === "running")) return;
  pollingJobs = true;
  const channel = channelId;
  try {
    const { jobs } = await api(ch("/api/library/jobs"));
    if (channel !== channelId) return;
    const finished = library.jobs.some((old) => old.status === "running" && jobs.find((j) => j.id === old.id)?.status !== "running");
    library.jobs = jobs;
    renderJobs();
    if (finished) await loadLibrary();
  } catch { /* try again on the next tick */ } finally {
    pollingJobs = false;
  }
}
for (const id of ["#f-text", "#f-from", "#f-to", "#f-origin", "#f-state", "#f-length"]) $(id).addEventListener("input", () => renderLibrary());
$("#f-clear").addEventListener("click", () => {
  for (const id of ["#f-text", "#f-from", "#f-to", "#f-origin", "#f-state", "#f-length"]) $(id).value = "";
  renderLibrary();
});
async function bulkEnable(enabled) {
  const ids = filteredLibrary().map((i) => i.id);
  if (!ids.length) return;
  if (!confirm(`${enabled ? "Turn on" : "Turn off"} ${ids.length} ${ids.length === 1 ? "video" : "videos"}?`)) return;
  try {
    await api(ch("/api/library/bulk"), { method: "POST", body: { ids, enabled } });
    loadLibrary();
  } catch (err) {
    alert(err.message);
  }
}
$("#bulk-on").addEventListener("click", () => bulkEnable(true));
$("#bulk-off").addEventListener("click", () => bulkEnable(false));

/* ---------- Automatic sources ---------- */
let sourcesDraft = [];
const KIND_TEXT = { platform: "Past broadcasts", playlist: "Playlist or channel link", s3: "S3 folder", rclone: "rclone folder" };
async function loadSources() {
  if (!can("editor")) return;
  const { sources } = await api(ch("/api/sources"));
  sourcesDraft = sources;
  renderSources();
}
function renderSources() {
  const list = $("#source-list");
  list.replaceChildren();
  if (!sourcesDraft.length) list.append(el("p", { class: "muted" }, "No automatic sources yet."));
  sourcesDraft.forEach((src, i) => {
    const field = (label, getter, setter, props = {}, hint = "") => {
      const input = el("input", props);
      if (props.type === "checkbox") input.checked = !!getter();
      else input.value = getter() ?? "";
      input.addEventListener("input", () => setter(props.type === "checkbox" ? input.checked : props.type === "number" ? Number(input.value) : input.value));
      input.addEventListener("change", () => setter(props.type === "checkbox" ? input.checked : props.type === "number" ? Number(input.value) : input.value));
      return props.type === "checkbox"
        ? el("label", { class: "check" }, input, " ", label)
        : el("label", {}, label, " ", input, hint ? el("span", { class: "hint" }, hint) : "");
    };
    const fields = [field("Name", () => src.name, (v) => (src.name = v))];
    if (src.kind === "platform") {
      const sel = el("select", {}, el("option", { value: "twitch" }, "Twitch"), el("option", { value: "youtube" }, "YouTube"), el("option", { value: "kick" }, "Kick (not supported)"));
      sel.value = src.platform;
      sel.addEventListener("change", () => { src.platform = sel.value; renderSources(); });
      fields.push(el("label", {}, "Platform ", sel, src.platform === "kick" ? el("span", { class: "hint" }, "Kick has no past broadcasts page tools can read. Import Kick VODs one link at a time instead.") : ""));
      fields.push(field("Your channel name", () => src.username, (v) => (src.username = v), { autocomplete: "off", placeholder: "yourname" }));
    }
    if (src.kind === "playlist") fields.push(field("Playlist or channel link", () => src.url, (v) => (src.url = v), { type: "url", placeholder: "https://www.youtube.com/playlist?list=…" }));
    if (src.kind === "s3") {
      fields.push(
        field("Endpoint", () => src.s3.endpoint, (v) => (src.s3.endpoint = v), { type: "url", placeholder: "https://s3.us-east-1.amazonaws.com" }),
        field("Region", () => src.s3.region, (v) => (src.s3.region = v)),
        field("Bucket", () => src.s3.bucket, (v) => (src.s3.bucket = v)),
        field("Folder (prefix)", () => src.s3.prefix, (v) => (src.s3.prefix = v), { placeholder: "streams/" }),
        field("Access key ID", () => src.s3.accessKeyId, (v) => (src.s3.accessKeyId = v), { autocomplete: "off" }),
        field("Secret access key", () => src.s3.secretAccessKey, (v) => (src.s3.secretAccessKey = v), { type: "password", autocomplete: "off" }),
        field("Path-style addresses (MinIO and most self-hosted storage)", () => src.s3.pathStyle, (v) => (src.s3.pathStyle = v), { type: "checkbox" }),
      );
    }
    if (src.kind === "rclone") fields.push(field("Remote and folder", () => src.remote, (v) => (src.remote = v), { placeholder: "gdrive:Streams" }, "Set the remote up first with rclone config. See the self-host guide."));
    const canStream = src.kind === "playlist" || (src.kind === "platform" && src.platform === "youtube");
    if (canStream) {
      const how = el("select", {}, el("option", { value: "" }, "Download them"), el("option", { value: "stream" }, "Stream from YouTube"));
      how.value = src.stream ? "stream" : "";
      how.addEventListener("change", () => { src.stream = how.value === "stream"; renderSources(); });
      fields.push(el("label", {}, "Videos ", how));
    }
    const streams = canStream && src.stream;
    fields.push(field("Check every (minutes)", () => src.everyMinutes, (v) => (src.everyMinutes = v), { type: "number", min: 15, max: 10080 }));
    if (src.kind !== "rclone") fields.push(field(src.kind === "s3" ? "Most files per check" : streams ? "Most videos to list" : "Keep the newest", () => src.maxItems, (v) => (src.maxItems = v), { type: "number", min: 1, max: streams ? 5000 : 500 }));
    const status = src.lastRunAt
      ? `${src.running ? "Checking now. " : ""}Last checked ${new Date(src.lastRunAt).toLocaleString()}: ${src.lastResult}`
      : src.running ? "Checking now." : src.lastResult || "Not checked yet.";
    list.append(el("div", { class: "source" },
      el("div", { class: "row between wrap-row" },
        el("strong", {}, KIND_TEXT[src.kind] || src.kind),
        el("div", { class: "row gap" },
          field("On", () => src.enabled, (v) => (src.enabled = v), { type: "checkbox" }),
          src.id && src.lastRunAt !== undefined ? el("button", { class: "btn btn-sm", type: "button", onclick: async () => {
            try { await api(ch(`/api/sources/${src.id}/run`), { method: "POST" }); setTimeout(loadSources, 1500); } catch (err) { alert(err.message); }
          } }, "Check now") : "",
          el("button", { class: "btn btn-sm btn-danger", type: "button", onclick: () => { sourcesDraft.splice(i, 1); renderSources(); } }, "Remove"),
        ),
      ),
      el("div", { class: "fields" }, ...fields),
      streams ? el("p", { class: "muted small" }, "Nothing is saved. Videos leave the library when they leave the page, or when you remove this source or switch it to downloading. Keep a saved video in the library too, to play if YouTube can't be reached.") : "",
      el("div", { class: `source-status${src.lastOk === false ? " bad" : ""}` }, status, src.folder && !streams ? ` Files go in ${src.folder}.` : ""),
    ));
  });
}
$$("[data-add-source]").forEach((b) => b.addEventListener("click", () => {
  const kind = b.dataset.addSource;
  sourcesDraft.push({
    id: "", kind, enabled: true, name: kind === "platform" ? "My past broadcasts" : KIND_TEXT[kind], url: "", platform: "twitch", username: "",
    remote: "", everyMinutes: 360, maxItems: 20, stream: false, lastRunAt: null, lastOk: null, lastResult: "",
    s3: { endpoint: "", region: "auto", bucket: "", prefix: "", accessKeyId: "", secretAccessKey: "", pathStyle: true },
  });
  renderSources();
}));
$("#save-sources").addEventListener("click", async () => {
  try {
    const { sources } = await api(ch("/api/sources"), { method: "PUT", body: { sources: sourcesDraft } });
    sourcesDraft = sources;
    renderSources();
    $("#sources-saved").textContent = "Saved. New sources are checked within a minute.";
  } catch (err) {
    $("#sources-saved").textContent = err.message;
  }
  setTimeout(() => ($("#sources-saved").textContent = ""), 5000);
});

$("#scan").addEventListener("click", async (e) => {
  e.target.disabled = true;
  try {
    const r = await api(ch("/api/library/scan"), { method: "POST" });
    alert(`Scan finished: ${r.added} added, ${r.missing} missing.${r.waiting ? ` ${r.waiting} changed recently and will be added once finished.` : ""}`);
    loadLibrary();
  } finally {
    e.target.disabled = false;
  }
});

$("#add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = $("#add-url").value.trim();
  const mode = $("#add-mode").value;
  try {
    await api(ch(mode === "import" ? "/api/library/import" : "/api/library/url"), { method: "POST", body: { url } });
    $("#add-url").value = "";
    loadLibrary();
  } catch (err) {
    alert(err.message);
  }
});

/* ---------- Destinations ---------- */
const PRESETS = {
  twitch: { name: "Twitch", url: "rtmp://live.twitch.tv/app" },
  youtube: { name: "YouTube", url: "rtmp://a.rtmp.youtube.com/live2" },
  kick: { name: "Kick", url: "" },
  custom: { name: "Custom", url: "rtmp://" },
};
let destDraft = [];

function renderDestinations(list = $("#dest-list"), draft = destDraft, empty = "No destinations yet. Add the channel you'll use for reruns.") {
  list.replaceChildren();
  if (!draft.length) list.append(el("p", { class: "muted" }, empty));
  draft.forEach((d, i) => {
    const node = $("#dest-template").content.firstElementChild.cloneNode(true);
    $(".dest-platform", node).textContent = PRESETS[d.platform]?.name || d.platform;
    const bind = (cls, key, prop = "value") => {
      const input = $(cls, node);
      input[prop] = d[key];
      input.addEventListener("input", () => (d[key] = input[prop]));
      input.addEventListener("change", () => (d[key] = input[prop]));
    };
    bind(".dest-name", "name");
    bind(".dest-url", "url");
    bind(".dest-key", "key");
    bind(".dest-enabled", "enabled", "checked");
    if (d.platform === "kick") $(".dest-url", node).placeholder = "rtmps://… from your Kick dashboard";
    $(".dest-remove", node).addEventListener("click", () => { draft.splice(i, 1); renderDestinations(list, draft, empty); });
    list.append(node);
  });
}
$$("[data-add-dest]").forEach((b) => b.addEventListener("click", () => {
  const p = b.dataset.addDest;
  destDraft.push({ id: "", platform: p, name: PRESETS[p].name, url: PRESETS[p].url, key: "", enabled: true });
  renderDestinations();
}));
$("#save-dest").addEventListener("click", async () => {
  try {
    settings = await api(ch("/api/settings"), { method: "PUT", body: { destinations: destDraft } });
    destDraft = structuredClone(settings.destinations);
    renderDestinations();
    emit("destinations", settings.destinations);
    $("#dest-saved").textContent = "Saved.";
    setTimeout(() => ($("#dest-saved").textContent = ""), 3000);
  } catch (err) {
    $("#dest-saved").textContent = err.message;
  }
});

/* ---------- Sign in with Twitch ---------- */
let twitchTimer = 0;
let twitchWaiting = false;
async function loadTwitchLogin(path = "/api/twitch-login", method = "GET") {
  clearTimeout(twitchTimer);
  const channel = channelId;
  let s;
  try {
    s = await api(ch(path), { method });
  } catch (err) {
    if (channel !== channelId) return;
    $("#twitch-login-message").textContent = err.message;
    // Keep waiting for the approval through a short connection problem.
    if (method === "GET" && twitchWaiting) twitchTimer = setTimeout(loadTwitchLogin, 5000);
    return;
  }
  if (channel !== channelId) return;
  const finished = twitchWaiting && !s.pending && s.account;
  twitchWaiting = !!s.pending;
  renderTwitchLogin(s);
  if (s.pending) twitchTimer = setTimeout(loadTwitchLogin, 2000);
  if (finished || method === "DELETE") await reloadAfterTwitch();
}

function renderTwitchLogin(s) {
  $("#twitch-login").hidden = !s.available;
  for (const label of $$("[data-twitch-manual]")) label.hidden = !!s.account;
  const button = (text, path, method, cls = "btn") => el("button", {
    class: cls, type: "button",
    onclick: (e) => { e.currentTarget.disabled = true; loadTwitchLogin(path, method).finally(() => (e.target.disabled = false)); },
  }, text);
  const text = $("#twitch-login-text");
  const actions = $("#twitch-login-actions");
  if (s.pending) {
    text.textContent = "Open Twitch and approve this code. Use the account your reruns should appear on, not your main channel.";
    actions.replaceChildren(
      el("strong", { class: "twitch-code" }, s.pending.userCode),
      el("a", { class: "btn btn-primary", href: s.pending.url, target: "_blank", rel: "noopener noreferrer" }, "Open Twitch"),
      button("Cancel", "/api/twitch-login/cancel", "POST"),
    );
  } else if (s.account) {
    text.textContent = `Signed in as ${s.account}. Chat, titles and viewer counts use this account. If you sign out, the stream key stays below until you remove it.`;
    actions.replaceChildren(button("Sign out", "/api/twitch-login", "DELETE"), ...(on("TWITCH_LOGIN") ? [button("Use another account", "/api/twitch-login", "POST")] : []));
  } else {
    text.textContent = "Sign in with your rerun account. This fills in your stream key, replacing the one in your first Twitch destination, and turns on chat, titles and viewer counts.";
    actions.replaceChildren(button("Sign in with Twitch", "/api/twitch-login", "POST", "btn btn-primary"));
  }
  $("#twitch-login-message").textContent = s.message;
}

/** Show what the login changed, without dropping other edits that aren't saved yet. */
async function reloadAfterTwitch() {
  settings = await api(ch("/api/settings"));
  const unsaved = destDraft.filter((d) => !d.id && !(d.platform === "twitch" && !d.key));
  destDraft = [...structuredClone(settings.destinations), ...unsaved];
  renderDestinations();
  emit("destinations", settings.destinations);
  for (const input of $$('#settings-form [name^="twitch."], #settings-form [name="watchUrl"]')) {
    const v = getPath(settings, input.name);
    if (input.type === "checkbox") input.checked = !!v;
    else input.value = v ?? "";
  }
}

/* ---------- Settings ---------- */
const getPath = (obj, path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys.at(-1)] = value;
}

function renderStingerOptions() {
  const sel = $("#stinger-select");
  const current = settings?.playback?.stingerId ?? "";
  sel.replaceChildren(el("option", { value: "" }, "None"), ...library.items.map((i) => el("option", { value: i.id }, i.title)));
  sel.value = current || "";
}

function fillSettings() {
  for (const input of $$("#settings-form [name]")) {
    const v = getPath(settings, input.name);
    if (input.type === "checkbox") input.checked = !!v;
    else input.value = v ?? "";
  }
  renderStingerOptions();
}

$("#settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const patch = {};
  for (const input of $$("#settings-form [name]")) {
    let v = input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value;
    if (input.name === "playback.stingerId" && v === "") v = null;
    setPath(patch, input.name, v);
  }
  try {
    settings = await api(ch("/api/settings"), { method: "PUT", body: patch });
    fillSettings();
    $("#settings-saved").textContent = "Saved.";
    loadChannels().catch(() => {}); // the name may have changed
  } catch (err) {
    $("#settings-saved").textContent = err.message;
  }
  setTimeout(() => ($("#settings-saved").textContent = ""), 3000);
});

$("#test-discord").addEventListener("click", async () => {
  try {
    await api(ch("/api/test/discord"), { method: "POST" });
    alert("Test message sent. Check your Discord channel.");
  } catch (err) {
    alert(err.message);
  }
});



/* ---------- On air: live relay, schedule, overlays ---------- */
let onair = null;
let blocksDraft = [];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CORNER_TEXT = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right" };
const ORDER_TEXT = { "": "Same as the channel", sequential: "Oldest to newest", newest: "Newest to oldest", shuffle: "Shuffle", "smart-shuffle": "Smart shuffle" };
for (const sel of $$("[data-corner]")) sel.replaceChildren(...Object.entries(CORNER_TEXT).map(([v, t]) => el("option", { value: v }, t)));

async function loadOnAir() {
  onair = await api(ch("/api/onair"));
  fillOnAir();
}
function fillOnAir() {
  const s = onair.settings;
  const img = $("#overlay-image");
  img.replaceChildren(el("option", { value: "" }, onair.images.length ? "Pick an image" : "No images yet"), ...onair.images.map((f) => el("option", { value: f }, f)));
  for (const input of $$("#onair-form [name]")) {
    const v = getPath(s, input.name);
    if (input.type === "checkbox") input.checked = !!v;
    else input.value = v ?? "";
  }
  $("#countdown-times").value = s.overlays.countdown.times.join(", ");
  $("#onair-live-state").textContent = onair.live
    ? "You're live: the channel is playing your live stream now."
    : s.live.enabled && s.live.source === "obs" && !onair.recorderOn
      ? "Turn on recording on the Uploads tab, so the server can receive your stream from OBS."
      : "";
  $("#onair-block-now").textContent = onair.block ? `On now: ${onair.block.name}.` : s.schedule.enabled ? "No block is on right now." : "";
  $("#onair-schedule-hint").textContent = `During a block, only videos from its folder play. Outside every block, the whole library plays. Times are in the server's time zone (${onair.timeZone}).`;
  const notes = ["Drawn on the video as it plays. Changes show from the next video."];
  if (onair.copyMode) notes.push("Overlays need a Quality other than \"Send files as they are\" in Settings.");
  if (!onair.fontFound) notes.push("No font was found for text overlays. Set OVERLAY_FONT to a .ttf file.");
  $("#onair-overlay-hint").textContent = notes.join(" ");
  blocksDraft = structuredClone(s.schedule.blocks);
  renderBlocks();
}
function renderBlocks() {
  const list = $("#block-list");
  list.replaceChildren();
  if (!blocksDraft.length) list.append(el("p", { class: "muted" }, "No blocks yet."));
  blocksDraft.forEach((b, i) => {
    const input = (label, key, props = {}) => {
      const inp = el("input", props);
      if (props.type === "checkbox") inp.checked = !!b[key];
      else inp.value = b[key] ?? "";
      inp.addEventListener("input", () => (b[key] = props.type === "checkbox" ? inp.checked : inp.value));
      inp.addEventListener("change", () => (b[key] = props.type === "checkbox" ? inp.checked : inp.value));
      return props.type === "checkbox" ? el("label", { class: "check" }, inp, " ", label) : el("label", {}, label, " ", inp);
    };
    const order = el("select", {}, ...Object.entries(ORDER_TEXT).map(([v, t]) => el("option", { value: v }, t)));
    order.value = b.order || "";
    order.addEventListener("change", () => (b.order = order.value));
    const days = el("div", { class: "row gap wrap-row" }, ...DAY_NAMES.map((d, n) => {
      const box = el("input", { type: "checkbox" });
      box.checked = b.days.includes(n);
      box.addEventListener("change", () => {
        b.days = box.checked ? [...new Set([...b.days, n])].sort() : b.days.filter((x) => x !== n);
      });
      return el("label", { class: "check" }, box, " ", d);
    }));
    list.append(el("div", { class: "block-card" },
      el("div", { class: "row between wrap-row" },
        el("strong", {}, b.name || "Block"),
        el("button", { class: "btn btn-sm btn-danger", type: "button", onclick: () => { blocksDraft.splice(i, 1); renderBlocks(); } }, "Remove"),
      ),
      days,
      el("div", { class: "fields" },
        input("Name", "name"),
        input("Starts", "start", { type: "time" }),
        input("Ends", "end", { type: "time" }),
        input("Folder", "folder", { placeholder: "highlights" }),
        el("label", {}, "Order ", order),
        input("Switch right at the start time, mid-video", "cutIn", { type: "checkbox" }),
      ),
    ));
  });
}
$("#add-block").addEventListener("click", () => {
  blocksDraft.push({ id: "", name: "Evening highlights", days: [0, 1, 2, 3, 4, 5, 6], start: "18:00", end: "23:00", folder: "", order: "", cutIn: false });
  renderBlocks();
});
$("#onair-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const patch = structuredClone(onair.settings);
  for (const input of $$("#onair-form [name]")) {
    setPath(patch, input.name, input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value);
  }
  patch.overlays.countdown.times = $("#countdown-times").value.split(",").map((t) => t.trim()).filter(Boolean);
  patch.schedule.blocks = blocksDraft;
  try {
    onair = await api(ch("/api/onair"), { method: "PUT", body: patch });
    fillOnAir();
    $("#onair-saved").textContent = "Saved.";
  } catch (err) {
    $("#onair-saved").textContent = err.message;
  }
  setTimeout(() => ($("#onair-saved").textContent = ""), 4000);
});

/* ---------- VOD uploads ---------- */
let vods = null;
let relayDraft = [];
const VOD_STATUS = { recording: "Recording", queued: "Waiting", processing: "Working", done: "Done", failed: "Failed", "too-short": "Too short" };
const STEP_TEXT = { pending: "Waiting", running: "Working", done: "Done", failed: "Failed", skipped: "Off" };
const renderRelays = () => renderDestinations($("#relay-list"), relayDraft, "No relays. Recording only.");

async function loadVods() {
  vods = await api(ch("/api/vods"));
  renderVods();
  if (vods.settings && !$("#vod-form").contains(document.activeElement)) fillVodForm();
}
function renderVods() {
  const live = vods.live;
  $("#vod-live").textContent = live
    ? `Recording now: ${fmt((Date.now() - live.since) / 1000)} so far, ${(live.bytes / 1e6).toFixed(0)} MB.`
    : vods.settings?.enabled === false ? "Recording is off. Turn it on below." : "Waiting for OBS.";
  const rows = $("#vod-rows");
  rows.replaceChildren();
  if (!vods.history.length) rows.append(el("tr", {}, el("td", { colspan: 7, class: "muted" }, "No recordings yet.")));
  for (const r of vods.history) {
    const cell = (step) => {
      const st = r.steps[step];
      const text = st.status === "running" && st.detail ? st.detail : STEP_TEXT[st.status] || st.status;
      const td = el("td", { title: st.detail || "" });
      td.append(st.url ? el("a", { href: st.url, target: "_blank", rel: "noopener" }, text) : el("span", { class: st.status === "failed" ? "danger" : "" }, text));
      return td;
    };
    const retry = can("editor") && (r.status === "failed" || r.status === "done") && Object.values(r.steps).some((s) => s.status === "failed")
      ? el("button", { class: "btn btn-sm", onclick: async () => {
          try { await api(ch(`/api/vods/${r.id}/retry`), { method: "POST" }); loadVods(); } catch (err) { alert(err.message); }
        } }, "Retry")
      : "";
    rows.append(el("tr", {},
      el("td", {}, el("strong", {}, r.title), el("div", { class: "muted small" }, `${new Date(r.startedAt).toLocaleString()} · ${VOD_STATUS[r.status] || r.status}`)),
      el("td", {}, r.durationSec ? fmt(r.durationSec) : "–"),
      cell("mp4"), cell("youtube"), cell("storage"), cell("library"),
      el("td", {}, retry),
    ));
  }
}
function fillVodForm() {
  const s = vods.settings;
  for (const input of $$("#vod-form [name]")) {
    const v = getPath(s, input.name);
    if (input.type === "checkbox") input.checked = !!v;
    else input.value = v ?? "";
  }
  $("#vod-obs-url").value = vods.obsUrl || "";
  $("#vod-port-hint").textContent = vods.ports?.length
    ? `Open this UDP port on your firewall. Other channels use ${vods.ports.join(", ")}.`
    : "Open this UDP port on your firewall.";
  relayDraft = structuredClone(s.relay || []);
  renderRelays();
}
$$("[data-add-relay]").forEach((b) => b.addEventListener("click", () => {
  const p = b.dataset.addRelay;
  relayDraft.push({ id: "", platform: p, name: PRESETS[p].name, url: PRESETS[p].url, key: "", enabled: true });
  renderRelays();
}));
$("#vod-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const patch = { relay: relayDraft };
  for (const input of $$("#vod-form [name]")) {
    setPath(patch, input.name, input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value);
  }
  try {
    await api(ch("/api/vods/settings"), { method: "PUT", body: patch });
    $("#vod-saved").textContent = "Saved.";
    vods = await api(ch("/api/vods"));
    fillVodForm();
    renderVods();
  } catch (err) {
    $("#vod-saved").textContent = err.message;
  }
  setTimeout(() => ($("#vod-saved").textContent = ""), 4000);
});
$("#refresh-vods").addEventListener("click", () => loadVods().catch((err) => alert(err.message)));

/* ---------- Logs ---------- */
async function loadLogs() {
  const { logs } = await api("/api/logs");
  $("#logs").textContent = logs.map((l) => `${l.at.slice(11, 19)} ${l.level.toUpperCase().padEnd(5)} ${l.scope}: ${l.message}`).join("\n") || "No log lines yet.";
}
$("#refresh-logs").addEventListener("click", loadLogs);

/* ---------- Analytics ---------- */
let range = "7d";
$$("[data-range]").forEach((b) => b.addEventListener("click", () => {
  range = b.dataset.range;
  $$("[data-range]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  loadAnalytics();
}));

function tile(label, value, sub = "") {
  return el("div", { class: "tile" }, el("div", { class: "label" }, label), el("div", { class: "value" }, value), sub ? el("div", { class: "sub" }, sub) : "");
}

function pointLabel(t, step) {
  const d = new Date(t);
  return step === "hour" ? d.toLocaleString([], { weekday: "short", hour: "numeric" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

const SVGNS = "http://www.w3.org/2000/svg";
function svg(tag, attrs = {}) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

/** Single-series bar chart: one hue, rounded data ends on the baseline, hover tooltip, table view. */
function barChart(card, points, key, step) {
  const label = card.dataset.label;
  const values = points.map((p) => p[key]);
  const total = key === "onAirHours" || key === "chatMessages" ? values.reduce((a, b) => a + b, 0) : Math.max(0, ...values);
  const max = Math.max(1, ...values);
  const W = 600, H = 160, padL = 34, padB = 20, gap = 2;
  const bw = (W - padL) / values.length;
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img", "aria-label": `${label}, ${range}` });
  for (const f of [0, 0.5, 1]) {
    const y = (H - padB) * (1 - f);
    root.append(svg("line", { class: "grid", x1: padL, x2: W, y1: y, y2: y }));
    const t = svg("text", { class: "axis", x: padL - 6, y: y + 4, "text-anchor": "end" });
    t.textContent = String(+(max * f).toFixed(max * f < 10 ? 1 : 0));
    root.append(t);
  }
  const wrap = el("div", { class: "chart" });
  const tip = el("div", { class: "chart-tip", hidden: true });
  values.forEach((v, i) => {
    const h = (v / max) * (H - padB);
    const x = padL + i * bw + gap / 2;
    const w = Math.max(1, bw - gap);
    const r = Math.min(4, w / 2, h);
    const y = H - padB - h;
    // Rounded top only, square on the baseline.
    const d = h > 0
      ? `M${x},${H - padB} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${H - padB} Z`
      : "";
    const hit = svg("rect", { class: "bar-hit", x: padL + i * bw, y: 0, width: bw, height: H - padB });
    const bar = svg("path", { class: "bar", d });
    hit.addEventListener("mouseenter", () => {
      bar.classList.add("active");
      tip.hidden = false;
      tip.textContent = `${pointLabel(points[i].t, step)}: ${v}`;
      tip.style.left = `${((padL + i * bw + bw / 2) / W) * 100}%`;
      tip.style.top = `${(y / H) * 100}%`;
    });
    hit.addEventListener("mouseleave", () => { bar.classList.remove("active"); tip.hidden = true; });
    root.append(hit, bar);
  });
  for (const i of [0, Math.floor(values.length / 2), values.length - 1]) {
    const t = svg("text", { class: "axis", x: padL + i * bw + bw / 2, y: H - 4, "text-anchor": i === 0 ? "start" : i === values.length - 1 ? "end" : "middle" });
    t.textContent = pointLabel(points[i].t, step);
    root.append(t);
  }
  wrap.append(root, tip);
  const table = el("table", { class: "chart-table", hidden: true },
    el("thead", {}, el("tr", {}, el("th", {}, step === "hour" ? "Hour" : "Day"), el("th", {}, label))),
    el("tbody", {}, ...points.map((p) => el("tr", {}, el("td", {}, pointLabel(p.t, step)), el("td", {}, String(p[key]))))));
  const toggle = el("button", { class: "link", type: "button", onclick: () => {
    table.hidden = !table.hidden;
    toggle.textContent = table.hidden ? "Show as table" : "Hide table";
  } }, "Show as table");
  const totalText = key === "onAirHours" ? `${total.toFixed(1)} hours in total` : key === "chatMessages" ? `${total} in total` : `Highest: ${total}`;
  card.replaceChildren(el("h3", {}, label), el("div", { class: "chart-total" }, totalText), wrap, toggle, table);
}

async function loadAnalytics() {
  if (!on("ANALYTICS")) return loadMonetization();
  const a = await api(ch(`/api/analytics?range=${range}`));
  const t = a.totals;
  $("#tiles").replaceChildren(
    tile("Uptime", `${t.uptimePct}%`, `${t.onAirHours} hours on air`),
    tile("Average viewers", a.hasViewerData ? String(t.avgViewers) : "—", a.hasViewerData ? `Peak ${t.peakViewers} · ${t.viewerHours} hours watched` : "No viewer data yet"),
    tile("Chat", String(t.chatMessages), `${t.commands} commands · ${t.votes} votes`),
    tile("Videos played", String(t.plays), `${t.restarts} restarts · ${t.errors} reconnects · ${t.alerts} live alerts`),
  );
  $("#viewer-note").hidden = a.hasViewerData;
  if (on("MONETIZATION")) loadMonetization();
  $$("[data-chart]").forEach((card) => barChart(card, a.points, card.dataset.chart, a.step));
  $("#top-items").replaceChildren(...(a.topItems.length
    ? a.topItems.map((i) => el("tr", {}, el("td", {}, i.title), el("td", {}, String(i.airHours))))
    : [el("tr", {}, el("td", { colspan: "2", class: "muted" }, "Nothing aired in this period yet."))]));
}

/* ---------- Monetization ---------- */
const PLATFORM_NAMES = { youtube: "YouTube", twitch: "Twitch", kick: "Kick" };
const SOURCE_TEXT = { measured: "Measured by ForeverStream", twitch: "From Twitch", youtube: "From YouTube", manual: "Typed in below" };
const SEVERITY_TEXT = { risk: "Blocks earning", warn: "Worth fixing", check: "Check yourself" };
const LINE_STATUS = { "not-connected": "Not connected", "needs-permission": "Needs permission", "not-offered": "Not in the API", error: "Couldn't read" };

const num = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 1 });
const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const sourceLinks = (sources) => el("div", { class: "sources" }, ...sources.map((src) => el("a", { href: src.url, target: "_blank", rel: "noopener noreferrer" }, src.label)));

async function loadMonetization(refresh = false) {
  let m;
  try {
    m = await api(ch(`/api/monetization${refresh ? "?refresh=1" : ""}`));
  } catch (err) {
    $("#money-sub").textContent = `Couldn't load monetization: ${err.message}`;
    return;
  }
  const none = m.platforms.length === 0;
  $("#money-sub").textContent = `Rules checked on ${longDate(m.checkedAt)} from each platform's own pages. They change often, so confirm on the platform before you rely on a number.`;
  $("#money-empty").hidden = !none;
  $("#money-refresh").hidden = none || !can("editor");
  for (const id of ["#money-policy-card", "#money-progress-card", "#money-inputs-card"]) $(id).hidden = none;
  $("#money-earnings-card").hidden = none || !m.earnings;
  if (none) return;
  renderPolicy(m.policy);
  renderProgress(m);
  if (m.earnings) renderEarnings(m);
  renderMoneyInputs(m);
}
$("#money-refresh").addEventListener("click", () => loadMonetization(true));

function renderPolicy(findings) {
  $("#money-policy").replaceChildren(...(findings.length ? findings.map((f) => {
    const fix = f.fix && can("editor")
      ? el("button", { class: "btn btn-sm", type: "button", onclick: async (e) => {
          e.target.disabled = true;
          try {
            settings = await api(ch("/api/settings"), { method: "PUT", body: f.fix.patch });
            fillSettings();
            loadMonetization();
          } catch (err) {
            e.target.disabled = false;
            alert(err.message);
          }
        } }, f.fix.label)
      : "";
    return el("li", { class: "finding" },
      el("div", { class: "head" }, el("span", { class: `pill ${f.severity}` }, SEVERITY_TEXT[f.severity]), `${PLATFORM_NAMES[f.platform]}: ${f.title}`),
      el("p", {}, f.detail),
      el("div", { class: "foot" }, fix, el("a", { href: f.source.url, target: "_blank", rel: "noopener noreferrer" }, f.source.label)));
  }) : [el("li", { class: "muted" }, "Nothing in this channel's setup goes against the rules checked here.")]));
}

function reqRow(r) {
  const known = r.value !== null;
  const value = r.metric === "verified" ? (known ? (r.value ? "Yes" : "No") : "Not known") : known ? `${num(r.value)} of ${num(r.target)}` : `Not known · needs ${num(r.target)}`;
  return el("div", { class: "req" },
    el("div", { class: "meta" }, el("span", {}, r.label + (r.window ? ` ${r.window}` : "")), el("span", {}, value)),
    el("div", { class: `meter${r.met ? " met" : ""}`, role: "progressbar", "aria-label": r.label, "aria-valuemin": "0", "aria-valuemax": String(r.target), "aria-valuenow": known ? String(Math.min(r.value, r.target)) : undefined },
      el("i", { style: `width:${Math.round((r.share ?? 0) * 100)}%` })),
    known ? el("div", { class: "from" }, SOURCE_TEXT[r.source]) : "");
}

function renderProgress(m) {
  $("#money-progress-note").textContent = `Hours and days are what this server sent, from the last ${m.historyDays} days of analytics. Viewer numbers come from the Twitch rerun channel only, so they're used for Twitch alone. Each platform counts its own numbers, so treat these as a guide.`;
  $("#money-progress").replaceChildren(...m.platforms.map((p) => el("div", { class: "money-platform" },
    el("h3", {}, PLATFORM_NAMES[p]),
    el("div", { class: "money-grid" }, ...(m.progress[p] ?? []).map((prog) => {
      const state = prog.eligible === true ? ["met", "Reached"] : prog.eligible === false ? ["short", "Not yet"] : ["", "Needs numbers"];
      const when = prog.upcoming ? `Starts ${longDate(prog.effectiveFrom)}.` : prog.effectiveUntil ? `Until ${longDate(prog.effectiveUntil)}.` : "";
      return el("div", { class: "program" },
        el("div", { class: "head" }, el("div", {}, el("h4", {}, prog.name), el("div", { class: "muted small" }, prog.unlocks)),
          el("span", { class: `pill ${prog.upcoming ? "upcoming" : state[0]}` }, prog.upcoming ? "Coming" : state[1])),
        when || prog.appliesTo ? el("div", { class: "muted small" }, [when, prog.appliesTo].filter(Boolean).join(" ")) : "",
        ...prog.requirements.map((r) => (r.anyOf
          ? el("div", { class: "either" }, el("div", { class: "from" }, "Either of these"), ...r.anyOf.map(reqRow))
          : reqRow(r))),
        prog.alsoNeeded.length ? el("ul", {}, ...prog.alsoNeeded.map((a) => el("li", {}, a))) : "",
        sourceLinks(prog.sources));
    })))));
}

function renderEarnings(m) {
  const read = m.earningsReadAt ? ` Read ${new Date(m.earningsReadAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : "";
  $("#money-earnings").replaceChildren(...m.earnings.map((e) => el("div", { class: "program" },
    el("div", { class: "head" }, el("div", {}, el("h4", {}, PLATFORM_NAMES[e.platform]), el("div", { class: "muted small" }, (e.account ? `Account: ${e.account}.` : "") + read))),
    el("div", {}, ...e.lines.map((l) => el("div", { class: "earn-row" },
      el("div", { class: "meta" }, el("span", {}, l.label), l.status === "ok" ? el("strong", {}, l.value) : el("span", { class: "pill" }, LINE_STATUS[l.status])),
      el("p", {}, l.note)))))));
}

function renderMoneyInputs(m) {
  const editable = can("editor");
  const form = $("#money-inputs");
  form.replaceChildren(...m.platforms.map((p) => el("fieldset", {},
    el("legend", {}, PLATFORM_NAMES[p]),
    el("div", { class: "money-fields" }, ...m.manualFields[p].map((f) => {
      const v = m.inputs[p]?.[f.metric];
      const name = `${p}.${f.metric}`;
      if (f.boolean) {
        return el("label", { class: "check" }, el("input", { type: "checkbox", name, checked: v === 1, disabled: !editable }), f.label);
      }
      return el("label", {}, f.label,
        el("input", { type: "number", min: "0", step: "any", inputmode: "decimal", name, value: v ?? "", disabled: !editable }),
        f.hint ? el("span", { class: "hint" }, f.hint) : "");
    })))),
    editable ? el("div", { class: "row wrap-row" }, el("button", { class: "btn btn-primary btn-sm", type: "submit" }, "Save numbers"), el("span", { class: "muted small", id: "money-saved" }, "")) : "");
}
$("#money-inputs").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = {};
  for (const input of $$("input", e.target)) {
    const [p, metric] = input.name.split(".");
    body[p] ??= {};
    body[p][metric] = input.type === "checkbox" ? input.checked : input.value === "" ? null : Number(input.value);
  }
  try {
    await api(ch("/api/monetization/inputs"), { method: "PUT", body });
    await loadMonetization();
    $("#money-saved").textContent = "Saved.";
  } catch (err) {
    $("#money-saved").textContent = err.message;
  }
});

/* ---------- Team ---------- */
async function loadTeam() {
  if (!can("owner")) return;
  const { users } = await api("/api/users");
  $("#team-rows").replaceChildren(...users.map((u) => {
    const role = el("select", { "aria-label": `Role for ${u.email}` },
      ...["viewer", "editor", "owner"].map((r) => el("option", { value: r }, r[0].toUpperCase() + r.slice(1))));
    role.value = u.role;
    role.addEventListener("change", async () => {
      try { await api(`/api/users/${u.id}`, { method: "PATCH", body: { role: role.value } }); $("#team-error").textContent = ""; }
      catch (err) { $("#team-error").textContent = err.message; role.value = u.role; }
    });
    const isMe = me.user && me.user.id === u.id;
    return el("tr", {},
      el("td", {}, u.name, u.disabled ? el("span", { class: "err" }, "Turned off") : ""),
      el("td", {}, u.email),
      el("td", {}, role),
      el("td", {}, u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "Never"),
      el("td", { class: "actions" },
        el("button", { class: "btn btn-sm", onclick: async () => {
          try { await api(`/api/users/${u.id}`, { method: "PATCH", body: { disabled: !u.disabled } }); loadTeam(); }
          catch (err) { $("#team-error").textContent = err.message; }
        } }, u.disabled ? "Turn on" : "Turn off"),
        el("button", { class: "btn btn-sm btn-danger", onclick: async () => {
          if (!confirm(`Remove ${u.email}? They're signed out everywhere.`)) return;
          try { await api(`/api/users/${u.id}`, { method: "DELETE" }); loadTeam(); }
          catch (err) { $("#team-error").textContent = err.message; }
        } }, isMe ? "Leave" : "Remove"),
      ),
    );
  }));
}
$("#invite-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/users", { method: "POST", body: { email: $("#invite-email").value, name: $("#invite-name").value, role: $("#invite-role").value } });
    $("#invite-email").value = "";
    $("#invite-name").value = "";
    $("#team-error").textContent = "Added. They can sign in with their email now.";
    loadTeam();
  } catch (err) {
    $("#team-error").textContent = err.message;
  }
});

/* ---------- Account ---------- */
async function renderAccount() {
  me = await api("/api/me");
  $("#account-info").textContent = me.user
    ? `${me.user.name} · ${me.user.email} · ${me.role}`
    : "You're signed in with the admin token, which has full access. Add your email on the Team tab to sign in with a code instead.";
  $("#sessions").replaceChildren(...(me.sessions.length ? me.sessions.map((s) => el("li", {},
    el("span", {}, `${s.current ? "This device · " : ""}${s.userAgent.split(") ")[0].replace("(", "") || "Unknown device"} · last used ${new Date(s.lastSeenAt).toLocaleString()}`),
    s.current ? "" : el("button", { class: "btn btn-sm", onclick: async () => { await api(`/api/me/sessions/${s.id}`, { method: "DELETE" }); renderAccount(); } }, "Sign out"),
  )) : [el("li", {}, "No email sign-ins for this login.")]));
}

/* ---------- Auto clips ---------- */
let clipOverview = null;
let clipFilter = "review";
let camBox = null;

const STATUS_TEXT = { rendering: "Rendering", review: "To review", approved: "Approved", posting: "Posting", posted: "Posted", rejected: "Rejected", failed: "Failed" };

async function loadClips({ withSettings = true } = {}) {
  let ov;
  try {
    ov = await api(ch("/api/clips/overview"));
  } catch (err) {
    $("#clips-on").hidden = true;
    $("#clips-off").hidden = false;
    $("#clips-off-text").textContent = err.message;
    return;
  }
  clipOverview = ov;
  $("#clips-off").hidden = true;
  $("#clips-on").hidden = false;
  $$("#clips-on [data-min-role]").forEach((n) => (n.hidden = !can(n.dataset.minRole)));
  const t = ov.tools;
  $("#clip-tools").textContent = `Captions ${t.captions ? "on" : "unavailable"} · webcam finder ${t.webcamDetect ? "on" : "unavailable"}`;
  $("#clip-item").replaceChildren(...library.items.filter((i) => !i.error).map((i) => el("option", { value: i.id }, i.title)));
  $("#clip-jobs").replaceChildren(...ov.jobs.slice(0, 6).map((j) =>
    el("li", {}, `${j.kind === "scan" ? "Scan" : j.kind === "render" ? "Render" : "Post"}${j.title ? ` · ${j.title}` : ""}: ${j.status === "queued" ? "waiting" : j.status}${j.message ? ` · ${j.message}` : ""}`)));
  if (withSettings) fillClipSettings();
  await loadClipList();
}

async function loadClipList() {
  const q = clipFilter ? `?status=${clipFilter}` : "";
  const { clips } = await api(ch(`/api/clips/clips${q}`));
  const visible = clips.filter((c) => c.status !== "deleted");
  $("#clip-empty").hidden = visible.length > 0;
  $("#clip-grid").replaceChildren(...visible.map(clipCard));
}

function clipCard(c) {
  const media = ch(`/api/clips/clips/${c.id}`);
  const ready = ["review", "approved", "posted", "posting", "rejected"].includes(c.status);
  const title = el("input", { value: c.title || c.item_title || "", "aria-label": "Clip title", maxlength: "100", disabled: !can("editor") });
  const act = async (path, body) => {
    $("#clip-error").textContent = "";
    try { await api(ch(`/api/clips/clips/${c.id}${path}`), { method: "POST", body }); await loadClips(); }
    catch (err) { $("#clip-error").textContent = err.message; }
  };
  const yt = clipOverview?.settings.youtube;
  const buttons = [];
  if (can("editor")) {
    if (c.status === "review" || c.status === "rejected") buttons.push(el("button", { class: "btn btn-sm btn-primary", onclick: () => act("/approve", { title: title.value }) }, "Approve"));
    if (c.status === "review" || c.status === "approved") buttons.push(el("button", { class: "btn btn-sm", onclick: () => act("/reject", {}) }, "Reject"));
    if (c.status === "approved" && yt?.enabled) buttons.push(el("button", { class: "btn btn-sm btn-primary", onclick: () => {
      if (confirm(`Post "${title.value}" to YouTube as ${yt.privacy}?`)) act("/post", {});
    } }, "Post to YouTube"));
    if (ready && c.status !== "posted") {
      buttons.push(el("button", { class: "btn btn-sm", title: "Start 5 seconds earlier", onclick: () => act("/trim", { startDelta: -5 }) }, "−5s start"));
      buttons.push(el("button", { class: "btn btn-sm", title: "End 5 seconds later", onclick: () => act("/trim", { endDelta: 5 }) }, "+5s end"));
    }
  }
  if (ready) buttons.push(el("a", { class: "btn btn-sm", href: `${media}.mp4`, download: `${(title.value || "clip").replace(/[^\w -]+/g, "")}.mp4` }, "Download"));
  title.addEventListener("change", () => api(ch(`/api/clips/clips/${c.id}`), { method: "PUT", body: { title: title.value } }).catch(() => {}));
  const len = Math.round(c.end - c.start);
  return el("article", { class: "clip" },
    ready ? el("video", { controls: true, preload: "none", poster: `${media}.jpg`, src: `${media}.mp4`, playsinline: true }) : el("div", { class: "placeholder" }, c.status === "failed" ? "Render failed" : "Rendering…"),
    el("div", { class: "clip-body" },
      el("span", { class: `badge ${c.status}` }, STATUS_TEXT[c.status] || c.status),
      title,
      el("div", { class: "meta" }, `${c.item_title || ""} · ${fmt(c.start)} to ${fmt(c.end)} (${len}s) · score ${Math.round((c.score || 0) * 100)}`),
      c.reasons?.length ? el("ul", { class: "reasons" }, ...c.reasons.map((r) => el("li", {}, r))) : "",
      c.youtube_id ? el("div", { class: "meta" }, `On YouTube: ${c.youtube_id}`) : "",
      ...(c.notes || []).map((n) => el("div", { class: "meta" }, n)),
      c.error ? el("div", { class: "error" }, c.error) : "",
      el("div", { class: "actions-row" }, ...buttons),
    ),
  );
}

$$("[data-clip-filter]").forEach((b) => b.addEventListener("click", () => {
  clipFilter = b.dataset.clipFilter;
  $$("[data-clip-filter]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  loadClipList();
}));

$("#clip-scan").addEventListener("click", async () => {
  try { await api(ch("/api/clips/scan"), { method: "POST", body: { itemIds: [$("#clip-item").value] } }); await loadClips(); }
  catch (err) { $("#clip-error").textContent = err.message; }
});
$("#clip-scan-all").addEventListener("click", async () => {
  if (!confirm("Scan every video in this channel? Big libraries take a while and use CPU.")) return;
  try { await api(ch("/api/clips/scan"), { method: "POST", body: { all: true } }); await loadClips(); }
  catch (err) { $("#clip-error").textContent = err.message; }
});

function fillClipSettings() {
  const s = clipOverview.settings;
  const presetSel = $("#clip-preset");
  presetSel.replaceChildren(...Object.entries(clipOverview.presets).map(([k, p]) => el("option", { value: k }, p.label)));
  $("#clip-template").replaceChildren(...Object.entries(clipOverview.layouts).map(([k, label]) => el("option", { value: k }, label)));
  for (const input of $$("#clip-settings [name]")) {
    const v = getPath(s, input.name);
    if (input.type === "checkbox") input.checked = !!v;
    else input.value = v ?? "";
  }
  showPresetHint();
  camBox = s.layout.webcam;
  $("#cam-text").textContent = camBox ? "Webcam area set." : "No webcam area yet.";
  drawCamBox();
}
function showPresetHint() {
  const p = clipOverview.presets[$("#clip-preset").value];
  if (!p) return;
  $("#clip-preset-hint").textContent = `Chat ${p.chatSpike}x, volume ${p.loudLU == null ? "off" : `+${p.loudLU} LU`}, ${p.minLen} to ${p.maxLen}s clips, ${p.leadIn}s lead-in`;
}
$("#clip-preset").addEventListener("change", showPresetHint);

$("#clip-settings").addEventListener("submit", async (e) => {
  e.preventDefault();
  const patch = { overrides: {}, layout: { webcam: camBox } };
  for (const input of $$("#clip-settings [name]")) {
    let v = input.type === "checkbox" ? input.checked : input.type === "number" || input.type === "range" ? (input.value === "" ? null : Number(input.value)) : input.value;
    if (input.name.startsWith("overrides.")) {
      if (v !== null) patch.overrides[input.name.slice(10)] = v;
      continue;
    }
    setPath(patch, input.name, v);
  }
  try {
    clipOverview.settings = await api(ch("/api/clips/settings"), { method: "PUT", body: patch });
    fillClipSettings();
    $("#clip-saved").textContent = "Saved.";
  } catch (err) {
    $("#clip-saved").textContent = err.message;
  }
  setTimeout(() => ($("#clip-saved").textContent = ""), 3000);
});

/* Webcam box: drag on the frame. Stored as 0-1 fractions of the frame. */
function drawCamBox() {
  const box = $("#cam-box");
  box.hidden = !camBox || $("#frame-wrap").hidden;
  if (!camBox) return;
  box.style.left = `${camBox.x * 100}%`;
  box.style.top = `${camBox.y * 100}%`;
  box.style.width = `${camBox.w * 100}%`;
  box.style.height = `${camBox.h * 100}%`;
}
$("#frame-load").addEventListener("click", async () => {
  $("#cam-text").textContent = "Loading a frame…";
  try {
    await api(ch("/api/clips/frame"), { method: "POST", body: { itemId: $("#clip-item").value, t: Number($("#frame-time").value) } });
    $("#frame-img").src = `${ch("/api/clips/frame.jpg")}?v=${Date.now()}`;
    $("#frame-wrap").hidden = false;
    $("#cam-text").textContent = "Drag across your webcam, then save.";
    drawCamBox();
  } catch (err) {
    $("#cam-text").textContent = err.message;
  }
});
$("#cam-detect").addEventListener("click", async () => {
  $("#cam-text").textContent = "Looking for a face…";
  try {
    const r = await api(ch("/api/clips/detect-webcam"), { method: "POST", body: { itemId: $("#clip-item").value } });
    camBox = r.webcam;
    $("#cam-text").textContent = "Found it. Check the box, adjust it if needed, then save.";
    if ($("#frame-wrap").hidden) $("#frame-load").click();
    drawCamBox();
  } catch (err) {
    $("#cam-text").textContent = err.message;
  }
});
$("#cam-clear").addEventListener("click", () => { camBox = null; drawCamBox(); $("#cam-text").textContent = "Cleared. Save to use the blurred layout."; });
{
  const wrap = $("#frame-wrap");
  let startPt = null;
  const pt = (e) => {
    const r = wrap.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  wrap.addEventListener("pointerdown", (e) => { startPt = pt(e); wrap.setPointerCapture(e.pointerId); });
  wrap.addEventListener("pointermove", (e) => {
    if (!startPt) return;
    const p = pt(e);
    camBox = { x: Math.min(startPt.x, p.x), y: Math.min(startPt.y, p.y), w: Math.abs(p.x - startPt.x), h: Math.abs(p.y - startPt.y) };
    drawCamBox();
  });
  wrap.addEventListener("pointerup", () => {
    startPt = null;
    if (camBox && (camBox.w < 0.03 || camBox.h < 0.03)) camBox = null;
    drawCamBox();
    $("#cam-text").textContent = camBox ? "Webcam area drawn. Save to keep it." : "Drag a bigger box.";
  });
}
setInterval(() => {
  const open = $(".tabs button[aria-selected=true]")?.dataset.tab;
  if (open === "clips" && clipOverview && clipOverview.jobs.some((j) => j.status === "queued" || j.status === "running")) loadClips({ withSettings: false }).catch(() => {});
}, 5000);

/* ---------- Boot ---------- */
async function loadChannels() {
  ({ channels } = await api("/api/channels"));
  if (!channels.some((c) => c.id === channelId)) channelId = channels[0]?.id || "";
  localStorage.setItem(CHANNEL_KEY, channelId);
  const sel = $("#channel-select");
  sel.replaceChildren(...channels.map((c) => el("option", { value: c.id }, `${c.onAir ? "● " : ""}${c.name}`)));
  sel.value = channelId;
  renderChannelList();
}

function renderChannelList() {
  $("#all-channels-card").hidden = channels.length < 2;
  $("#all-channels").replaceChildren(...channels.map((c) => el("li", {},
    el("button", { class: `channel-row${c.id === channelId ? " current" : ""}`, onclick: () => switchChannel(c.id) },
      el("span", { class: `dot-sm ${c.state}` }),
      el("strong", {}, c.name),
      el("span", { class: "muted small" }, c.onAir ? (c.nowPlaying || "On air") : c.state === "stopped" ? "Stopped" : "Reconnecting"),
    ))));
  if (can("owner")) renderChannelAdmin();
  emit("channels", { channels, channelId });
}

async function switchChannel(id) {
  channelId = id;
  localStorage.setItem(CHANNEL_KEY, id);
  $("#channel-select").value = id;
  status = null;
  await loadChannelData();
  renderChannelList();
}

async function loadChannelData() {
  if (can("editor")) {
    settings = await api(ch("/api/settings"));
    destDraft = structuredClone(settings.destinations);
    fillSettings();
    renderDestinations();
    emit("destinations", settings.destinations);
    twitchWaiting = false;
    void loadTwitchLogin();
  }
  await Promise.all([loadStatus(), loadLibrary()]);
  const open = $(".tabs button[aria-selected=true]")?.dataset.tab;
  if (open === "analytics") loadAnalytics();
  if (open === "clips") loadClips();
}

function renderChannelAdmin() {
  $("#channel-admin").replaceChildren(...channels.map((c) => el("tr", {},
    el("td", {}, c.name),
    el("td", {}, el("code", {}, c.slug)),
    el("td", {}, c.onAir ? "On air" : c.state === "stopped" ? "Stopped" : "Reconnecting"),
    el("td", { class: "actions" },
      el("button", { class: "btn btn-sm", onclick: async () => {
        const name = await ask("Channel name", c.name);
        if (!name) return;
        try { await api(`/api/channels/${c.id}`, { method: "PATCH", body: { name } }); await loadChannels(); }
        catch (err) { $("#channel-error").textContent = err.message; }
      } }, "Rename"),
      el("button", { class: "btn btn-sm btn-danger", onclick: async () => {
        if (!confirm(`Remove "${c.name}"? Its settings and stats are set aside and its videos stay in the media folder.`)) return;
        try { await api(`/api/channels/${c.id}`, { method: "DELETE" }); await loadChannels(); await switchChannel(channelId); }
        catch (err) { $("#channel-error").textContent = err.message; }
      } }, "Remove"),
    ))));
}

$("#channel-select").addEventListener("change", (e) => switchChannel(e.target.value));
$("#channel-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const created = await api("/api/channels", { method: "POST", body: { name: $("#channel-name").value } });
    $("#channel-name").value = "";
    $("#channel-error").textContent = me.desktop ? "Created. Now add a folder in its Library tab." : `Created. Put its videos in the media folder under ${created.slug}/.`;
    await loadChannels();
    await switchChannel(created.id);
  } catch (err) {
    $("#channel-error").textContent = err.message;
  }
});

async function boot() {
  me = await api("/api/me");
  $("#login").hidden = true;
  $("#app").hidden = false;
  applyRole();
  // First, so a browser that has never been here has a channel to ask for.
  await loadChannels();
  await loadChannelData();
}

setInterval(() => { if (!$("#app").hidden && channelId) loadStatus(); }, 5000);
setInterval(() => { if (!$("#app").hidden) loadChannels().catch(() => {}); }, 15000);
setInterval(() => { if (!$("#app").hidden) renderStatus(); }, 1000);
setInterval(() => { if (!$("#app").hidden && library.scanning) refreshLibrary().catch(() => {}); }, 4000);
// The desktop app adds new recordings by itself. Keep the open list current.
setInterval(() => { if (me?.desktop && !$('[data-panel="library"]').hidden) refreshLibrary().catch(() => {}); }, 30000);
setInterval(() => { if (!$("#app").hidden) pollJobs(); }, 1000);

boot().catch(() => showLogin());
