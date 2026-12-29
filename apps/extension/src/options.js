import { fetchChannels, fetchStatus, getConfig, normalizeUrl } from "./shared.js";

const $ = (id) => document.getElementById(id);

async function loadChannels(origin, selected) {
  const sel = $("channel");
  const list = await fetchChannels(origin).catch(() => []);
  sel.replaceChildren(new Option("The server's first channel", ""), ...list.map((c) => new Option(c.name, c.slug)));
  sel.value = list.some((c) => c.slug === selected) ? selected : "";
}

async function init() {
  const cfg = await getConfig();
  $("serverUrl").value = cfg.serverUrl;
  if (cfg.serverUrl && (await chrome.permissions.contains({ origins: [`${cfg.serverUrl}/*`] }))) await loadChannels(cfg.serverUrl, cfg.channel);
  $("adminToken").value = cfg.adminToken;
  $("notifyLive").checked = cfg.notifyLive;
  $("notifyItem").checked = cfg.notifyItem;
}

function ensurePermission(origin) {
  // Must be the first await after the click: Chrome only shows the permission prompt during a user gesture.
  // request() resolves true straight away when access was already granted.
  return chrome.permissions.request({ origins: [`${origin}/*`] });
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const result = $("result");
  try {
    const origin = normalizeUrl($("serverUrl").value);
    if (!(await ensurePermission(origin))) {
      result.textContent = "Chrome needs permission to read that server. Press Save again and choose Allow.";
      return;
    }
    const before = (await getConfig()).serverUrl;
    await chrome.storage.sync.set({ serverUrl: origin, channel: origin === before ? $("channel").value : "", notifyLive: $("notifyLive").checked, notifyItem: $("notifyItem").checked });
    await chrome.storage.local.remove("status");
    await loadChannels(origin, origin === before ? $("channel").value : "");
    await chrome.storage.local.set({ adminToken: $("adminToken").value.trim() });
    $("serverUrl").value = origin;
    await chrome.runtime.sendMessage({ type: "refresh" }).catch(() => null);
    result.textContent = "Saved.";
  } catch (err) {
    result.textContent = err.message;
  }
});

$("test").addEventListener("click", async () => {
  const result = $("result");
  try {
    const origin = normalizeUrl($("serverUrl").value);
    if (!(await ensurePermission(origin))) {
      result.textContent = "Chrome needs permission to read that server first.";
      return;
    }
    const s = await fetchStatus(origin, $("channel").value);
    result.textContent = `Connected to "${s.name}". ${s.onAir ? `On air: ${s.nowPlaying?.title ?? ""}` : "Currently off air."}`;
  } catch (err) {
    result.textContent = `Couldn't connect: ${err.message}`;
  }
});

init();
