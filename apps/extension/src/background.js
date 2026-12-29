import { fetchStatus, getConfig } from "./shared.js";

const ALARM = "foreverstream-poll";

async function setBadge(status, error) {
  if (error || !status) {
    await chrome.action.setBadgeText({ text: error ? "!" : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#8f8c85" });
    await chrome.action.setTitle({ title: error ? `ForeverStream: ${error}` : "ForeverStream" });
    return;
  }
  if (status.main?.live) {
    await chrome.action.setBadgeText({ text: "LIVE" });
    await chrome.action.setBadgeBackgroundColor({ color: "#ff4d2e" });
  } else if (status.onAir) {
    await chrome.action.setBadgeText({ text: "24/7" });
    await chrome.action.setBadgeBackgroundColor({ color: "#5b4bd6" });
  } else {
    await chrome.action.setBadgeText({ text: "OFF" });
    await chrome.action.setBadgeBackgroundColor({ color: "#8f8c85" });
  }
  const now = status.nowPlaying?.title;
  await chrome.action.setTitle({ title: now ? `ForeverStream: ${now}` : "ForeverStream" });
}

export async function poll() {
  const cfg = await getConfig();
  if (!cfg.serverUrl) {
    await setBadge(null, null);
    return null;
  }
  const { status: prev } = await chrome.storage.local.get("status");
  try {
    const status = await fetchStatus(cfg.serverUrl, cfg.channel);
    await chrome.storage.local.set({ status, statusAt: Date.now(), statusError: null });
    await setBadge(status, null);
    if (cfg.notifyLive && status.main?.live && prev && prev.main && !prev.main.live) {
      chrome.notifications.create("live", {
        type: "basic",
        iconUrl: "icons/icon-128.png",
        title: `${status.main.channel || "The main channel"} is live`,
        message: status.main.title || "Click to watch.",
        priority: 2,
      });
    }
    if (cfg.notifyItem && status.nowPlaying && prev?.nowPlaying?.id !== status.nowPlaying.id && !status.nowPlaying.isStinger) {
      chrome.notifications.create("item", {
        type: "basic",
        iconUrl: "icons/icon-128.png",
        title: "Now on the 24/7 channel",
        message: status.nowPlaying.title,
      });
    }
    return status;
  } catch (err) {
    await chrome.storage.local.set({ statusError: err.message || "Can't reach the server" });
    await setBadge(null, "Can't reach the server");
    return null;
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  if (details.reason === "install") chrome.runtime.openOptionsPage();
  poll();
});
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  poll();
});
chrome.alarms.onAlarm.addListener((a) => a.name === ALARM && poll());

chrome.notifications.onClicked.addListener(async (id) => {
  const { status } = await chrome.storage.local.get("status");
  const url = id === "live" ? status?.main?.url : status?.watchUrl;
  if (url && /^https?:\/\//.test(url)) chrome.tabs.create({ url });
  chrome.notifications.clear(id);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "refresh") {
    poll().then((status) => sendResponse({ status }));
    return true;
  }
  return false;
});
