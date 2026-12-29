import { control, fmt, getConfig, since } from "./shared.js";

const $ = (id) => document.getElementById(id);
let cfg;
let status;
let fetchedAt = 0;

function openTab(url) {
  if (url && /^https?:\/\//.test(url)) chrome.tabs.create({ url });
}

function render() {
  if (!status) return;
  $("content").hidden = false;
  $("name").textContent = status.name || "ForeverStream";
  const state = $("state");
  if (status.main?.live) {
    state.textContent = "Main channel live";
    state.className = "pill live";
  } else if (status.onAir) {
    state.textContent = "On air";
    state.className = "pill on";
  } else {
    state.textContent = status.state === "stopped" ? "Off air" : "Reconnecting";
    state.className = "pill";
  }
  const now = status.nowPlaying;
  const pos = now ? now.positionSec + (Date.now() - fetchedAt) / 1000 : 0;
  $("now").textContent = now ? now.title : "Nothing playing";
  $("now-meta").textContent = now ? `${fmt(pos)} of ${fmt(now.durationSec)}${now.originalDate ? ` · from ${new Date(now.originalDate).toLocaleDateString()}` : ""}` : "";
  $("bar").style.width = now && now.durationSec ? `${Math.min(100, (pos / now.durationSec) * 100)}%` : "0";
  $("next").textContent = status.upNext?.title || "—";

  const vote = status.vote;
  $("vote-block").hidden = !vote;
  if (vote) {
    $("vote").replaceChildren(...vote.options.map((o) => {
      const li = document.createElement("li");
      li.textContent = `${o.title} · ${o.votes}`;
      return li;
    }));
  }
  const main = status.main;
  $("main-block").hidden = !main;
  if (main) {
    $("main").textContent = main.live
      ? `${main.channel} is live${main.startedAt ? ` for ${since(main.startedAt)}` : ""}: ${main.title}`
      : `${main.channel} is offline`;
  }
  $("watch").hidden = !status.watchUrl;
  $("watch-live").hidden = !(main?.live && main.url);
  $("skip").hidden = !cfg.adminToken || !status.onAir;
}

async function load() {
  cfg = await getConfig();
  if (!cfg.serverUrl) {
    $("setup").hidden = false;
    $("state").textContent = "Not set up";
    return;
  }
  const cached = await chrome.storage.local.get(["status", "statusAt", "statusError"]);
  if (cached.status) {
    status = cached.status;
    fetchedAt = cached.statusAt || Date.now();
    render();
  }
  const res = await chrome.runtime.sendMessage({ type: "refresh" }).catch(() => null);
  if (res?.status) {
    status = res.status;
    fetchedAt = Date.now();
    $("error").hidden = true;
    render();
  } else {
    const { statusError } = await chrome.storage.local.get("statusError");
    $("error").hidden = false;
    $("error-text").textContent = `Can't reach ${cfg.serverUrl}. ${statusError || ""}`;
  }
}

$("open-options").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("settings").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
$("dashboard").addEventListener("click", (e) => { e.preventDefault(); if (cfg?.serverUrl) openTab(cfg.serverUrl); else chrome.runtime.openOptionsPage(); });
$("retry").addEventListener("click", load);
$("watch").addEventListener("click", () => openTab(status?.watchUrl));
$("watch-live").addEventListener("click", () => openTab(status?.main?.url));
$("skip").addEventListener("click", async () => {
  $("action-error").textContent = "";
  try {
    status = await control(cfg.serverUrl, cfg.adminToken, "skip", cfg.channel || status.channel?.slug);
    fetchedAt = Date.now();
    render();
  } catch (err) {
    $("action-error").textContent = err.message;
  }
});

setInterval(render, 1000);
load();
