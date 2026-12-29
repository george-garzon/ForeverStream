// Shared helpers for the popup, options page and background worker.
export const DEFAULTS = { serverUrl: "", adminToken: "", notifyLive: true, notifyItem: false };

export async function getConfig() {
  const sync = await chrome.storage.sync.get(["serverUrl", "notifyLive", "notifyItem"]);
  // The admin token stays on this device only.
  const local = await chrome.storage.local.get(["adminToken"]);
  return { ...DEFAULTS, ...sync, ...local };
}

export function normalizeUrl(raw) {
  const url = new URL(raw.trim());
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Use an http or https address");
  return url.origin;
}

export async function fetchStatus(serverUrl) {
  const res = await fetch(`${serverUrl}/api/status`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Server answered ${res.status}`);
  return res.json();
}

export async function control(serverUrl, adminToken, action) {
  const res = await fetch(`${serverUrl}/api/control/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server answered ${res.status}`);
  return data;
}

export function fmt(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function since(iso) {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h}h ${min % 60}m`;
  return `${Math.floor(h / 24)} days`;
}
