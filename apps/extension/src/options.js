import { fetchStatus, getConfig, normalizeUrl } from "./shared.js";

const $ = (id) => document.getElementById(id);

async function init() {
  const cfg = await getConfig();
  $("serverUrl").value = cfg.serverUrl;
  $("adminToken").value = cfg.adminToken;
  $("notifyLive").checked = cfg.notifyLive;
  $("notifyItem").checked = cfg.notifyItem;
}

async function ensurePermission(origin) {
  const perm = { origins: [`${origin}/*`] };
  if (await chrome.permissions.contains(perm)) return true;
  return chrome.permissions.request(perm);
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
    await chrome.storage.sync.set({ serverUrl: origin, notifyLive: $("notifyLive").checked, notifyItem: $("notifyItem").checked });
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
    const s = await fetchStatus(origin);
    result.textContent = `Connected to "${s.name}". ${s.onAir ? `On air: ${s.nowPlaying?.title ?? ""}` : "Currently off air."}`;
  } catch (err) {
    result.textContent = `Couldn't connect: ${err.message}`;
  }
});

init();
