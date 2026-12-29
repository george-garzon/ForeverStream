// The dashboard's layout: a channel rail, a sidebar and an on-air dock. The desktop app and browsers share it.
// Preview the app's version without the app at /?demo&desktop.
import { setPicture } from "./thumbs.js";

const native = window.foreverstreamDesktop;
/** The desktop app, or a preview of it. Everything else is a browser, which also has accounts and phone screens. */
const inApp = !!native || new URLSearchParams(location.search).has("desktop");
start();

function start() {
  const $ = (sel, root = document) => root.querySelector(sel);
  const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });
  const mac = native ? native.platform === "darwin" : /Mac/.test(navigator.platform);
  document.documentElement.classList.add("desktop", inApp ? (mac ? "mac" : "win") : "browser");
  if (inApp) document.title = "ForeverStream";
  if (native) document.documentElement.classList.add("native");

  const PATHS = {
    overview: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1Z"/>',
    library: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="m10.5 9.5 4 2.5-4 2.5Z"/>',
    destinations: '<circle cx="12" cy="12" r="1.8"/><path d="M8 16a5.5 5.5 0 0 1 0-8M16 8a5.5 5.5 0 0 1 0 8M5.2 18.8a9.5 9.5 0 0 1 0-13.6M18.8 5.2a9.5 9.5 0 0 1 0 13.6"/>',
    onair: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
    uploads: '<path d="M12 16V5M7.5 9 12 4.5 16.5 9M4.5 16v2.5a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V16"/>',
    analytics: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
    clips: '<circle cx="6.5" cy="7" r="2.5"/><circle cx="6.5" cy="17" r="2.5"/><path d="M8.7 8.3 20 17M8.7 15.7 20 7"/>',
    logs: '<path d="M5 7h14M5 12h14M5 17h9"/>',
    settings: '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="16" r="2.5"/>',
    channels: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
    team: '<circle cx="9" cy="9" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M15.5 6.5a3 3 0 0 1 0 5M17 14.5a5.5 5.5 0 0 1 3.5 4.5"/>',
    account: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    play: '<path d="M8 5.5v13l10.5-6.5Z" fill="currentColor"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>',
    skip: '<path d="M6 6v12l9-6Z" fill="currentColor"/><path d="M18 6v12"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  };
  const icon = (name) => {
    const box = make("span", "icon");
    box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] ?? PATHS.logs}</svg>`;
    return box;
  };

  /* ---------- Frame ---------- */
  const app = $("#app");
  const nav = $(".tabs");
  const rail = make("nav", "rail");
  rail.setAttribute("aria-label", "Channels");
  const sidebar = make("aside", "sidebar");
  const sheet = make("div", "sheet");
  const bar = make("header", "bar");
  const pageTitle = make("h1", "", { textContent: "Overview" });
  const channelName = make("div", "channel-name");
  bar.append(pageTitle);
  const main = $("main.wrap");
  main.before(sheet);
  sheet.append(bar, main);

  /* ---------- Library: recordings first, where they come from folded away ---------- */
  const libraryActions = make("div", "bar-actions", { hidden: true });
  libraryActions.append($("#scan-state"), $("#scan"), ...(inApp ? [$("#add-folder")] : [])); // folders are picked in the app
  bar.append(libraryActions);
  const sources = make("details", "card sources");
  const addForm = $("#add-form");
  $("#jobs").before(sources);
  sources.before($("#folder-error"));
  sources.append(make("summary", "", { textContent: inApp ? "Folders and links" : "Add videos" }), $("#library-help"), $("#folders"), addForm.nextElementSibling);
  $("#folders").after(addForm);
  let sourcesSet = false;

  /* ---------- Sidebar ---------- */
  const tabs = new Map([...nav.querySelectorAll("button")].map((b) => [b.dataset.tab, b]));
  const groups = [["Channel", ["overview", "library", "destinations", "onair", "uploads"]], ["Insights", ["analytics", "clips", "logs"]], ["App", ["settings", "channels", "team", "account"]]];
  const placed = new Set(groups.flatMap(([, ids]) => ids));
  groups[0][1].push(...[...tabs.keys()].filter((id) => !placed.has(id)));
  for (const [label, ids] of groups) {
    const group = make("div", "nav-group");
    group.append(make("p", "nav-label", { textContent: label }));
    for (const id of ids) {
      const b = tabs.get(id);
      if (!b) continue;
      const name = b.textContent.trim();
      b.prepend(icon(id));
      b.addEventListener("click", () => {
        pageTitle.textContent = name;
        main.scrollTop = 0;
        libraryActions.hidden = id !== "library";
      });
      // The bar already says which page this is.
      const heading = $(`[data-panel="${id}"] h2`);
      if (heading?.textContent.trim() === name) heading.classList.add("in-bar");
      group.append(b);
    }
    nav.append(group);
  }
  const open = (id) => tabs.get(id)?.click();

  /* ---------- On-air dock ---------- */
  const dock = make("section", "dock");
  dock.setAttribute("aria-label", "Stream");
  const dockState = make("span", "dock-state");
  const dockTitle = make("button", "dock-title", { type: "button", title: "Open Overview", onclick: () => open("overview") });
  const dockProgress = make("div", "progress");
  const dockFill = make("i", "");
  dockProgress.append(dockFill);
  const control = (name) => $(`[data-control="${name}"]`);
  const toggle = make("button", "dock-btn", { type: "button", onclick: () => press(control("stop").disabled ? "start" : "stop") });
  const skip = make("button", "dock-btn", { type: "button", title: "Skip to the next video", onclick: () => press("skip") });
  skip.setAttribute("aria-label", "Skip");
  const skipRing = make("span", "ring", { hidden: true });
  skipRing.setAttribute("aria-hidden", "true");
  skip.append(icon("skip"), skipRing);
  /** Errors show under the controls on Overview, so go there when there is one. */
  function press(name) {
    control(name).click();
    const error = $("#control-error");
    const watch = new MutationObserver(() => {
      if (error.textContent) open("overview");
    });
    watch.observe(error, { childList: true });
    setTimeout(() => watch.disconnect(), 15000);
  }
  const text = make("div", "dock-text");
  text.append(dockState, dockTitle);
  const line = make("div", "dock-line");
  line.append(text, skip, toggle);
  dock.append(line, dockProgress);

  const head = make("div", "side-head");
  const watching = make("span", "watching", { hidden: true });
  head.append(channelName, watching);
  sidebar.append(head, nav, dock);
  const oldTop = $(".top");
  oldTop.classList.add("sr-only"); // keeps the channel select and sign-out that app.js uses
  oldTop.inert = true;
  app.prepend(rail, sidebar, sheet);
  if (!inApp) {
    const who = make("div", "who");
    who.append($("#whoami"), $("#logout"));
    sidebar.append(who);
    phoneMenu();
  }

  /** On a phone the channels and pages slide in from a menu button, and the dock stays at the bottom. */
  function phoneMenu() {
    const phone = matchMedia("(max-width: 760px)");
    const button = make("button", "menu-btn", { type: "button", title: "Menu" });
    button.setAttribute("aria-label", "Menu");
    button.append(icon("menu"));
    bar.prepend(button);
    const shade = make("div", "shade", { onclick: () => show(false) });
    app.append(shade);
    function show(open, { focus = true } = {}) {
      const closed = phone.matches && !open;
      app.classList.toggle("menu-open", phone.matches && open);
      button.setAttribute("aria-expanded", String(phone.matches && open));
      rail.inert = sidebar.inert = closed;
      sheet.inert = phone.matches && open;
      if (focus && phone.matches) (open ? $('[aria-selected="true"]', nav) : button)?.focus();
    }
    function fit() {
      if (phone.matches) sheet.append(dock);
      else $(".who", sidebar).before(dock);
      show(false, { focus: false });
    }
    button.addEventListener("click", () => show(true));
    nav.addEventListener("click", (e) => e.target.closest("button") && show(false));
    rail.addEventListener("click", (e) => e.target.closest("button") && show(false));
    addEventListener("keydown", (e) => e.key === "Escape" && app.classList.contains("menu-open") && show(false));
    phone.addEventListener("change", fit);
    fit();
  }

  /* ---------- Now playing stage ---------- */
  const now = $(".now");
  const stage = make("div", "stage");
  const picture = make("img", "", { alt: "", hidden: true });
  picture.addEventListener("load", () => (picture.hidden = false));
  picture.addEventListener("error", () => (picture.hidden = true));
  const chipRow = now.firstElementChild;
  stage.append(picture, $("#state-chip"));
  $("#now-meta").after($("#restart-at"));
  chipRow.remove();
  now.prepend(stage);

  /* ---------- First steps ---------- */
  const steps = make("div", "card steps", { hidden: true });
  steps.append(make("h2", "", { textContent: "Get your channel on air" }));
  const step = (title, note, action, run) => {
    const row = make("div", "step");
    const mark = make("span", "step-mark");
    mark.append(icon("check"));
    const words = make("div", "step-text");
    words.append(make("strong", "", { textContent: title }), make("span", "", { textContent: note }));
    row.append(mark, words, make("button", "btn btn-sm", { type: "button", textContent: action, onclick: run }));
    steps.append(row);
    return row;
  };
  const addVideos = inApp
    ? step("Add your recordings", "Choose the folder OBS saves to. Nothing is copied or uploaded.", "Add a folder", () => { open("library"); $("#add-folder").click(); })
    : step("Add your recordings", "Copy videos into this channel's media folder and scan it, or paste a link.", "Open the library", () => open("library"));
  const addPlace = step("Choose where to stream", "Add your rerun channel on Twitch, YouTube or Kick and its stream key.", "Add a destination", () => open("destinations"));
  $('[data-panel="overview"]').prepend(steps);
  const ready = { videos: null, place: null };
  function renderSteps() {
    addVideos.classList.toggle("done", !!ready.videos);
    addPlace.classList.toggle("done", !!ready.place);
    steps.hidden = ready.videos === null || ready.place === null || (ready.videos && ready.place);
  }

  /* ---------- OBS on Mac: coming soon ---------- */
  // The Mac app's ffmpeg has no SRT, which OBS uses to send a stream here. Show that instead of settings that can't work.
  if (inApp && mac) {
    const soon = () => make("span", "soon", { textContent: "Coming soon" });
    const live = $("#onair-form").elements;
    const obs = $('option[value="obs"]', live["live.source"]);
    obs.disabled = true;
    obs.textContent = "Straight from OBS (coming soon)";
    live["live.enabled"].addEventListener("change", () => {
      if (live["live.enabled"].checked && live["live.source"].value === "obs") live["live.source"].value = "link";
    });
    const record = $("#vod-form").elements;
    record.enabled.disabled = true;
    record.enabled.closest("label").append(" ", soon());
    for (const input of [$("#vod-obs-url"), record["ingest.port"], record["ingest.passphrase"], record["ingest.latencyMs"]]) input.closest("label").hidden = true;
    $("#relay-list").closest(".card").hidden = true;
    record.enabled.closest(".card").querySelector("p").textContent = "Recording straight from OBS isn't ready on Mac yet. For now, let OBS save to a folder and add that folder in the Library. New recordings show up a minute or two after they finish.";
  }

  /* ---------- Appearance ---------- */
  // The app itself switches theme, so the window frame, menus and dialogs change with the page. A browser remembers its own.
  const THEME_KEY = "foreverstream.theme";
  const browserTheme = async (next) => {
    const root = document.documentElement.classList;
    if (next) {
      root.remove("theme-light", "theme-dark");
      if (next === "system") localStorage.removeItem(THEME_KEY);
      else {
        root.add(`theme-${next}`);
        localStorage.setItem(THEME_KEY, next);
      }
    }
    return root.contains("theme-light") ? "light" : root.contains("theme-dark") ? "dark" : "system";
  };
  const theme = native?.theme ?? (inApp ? null : browserTheme);
  if (theme) {
    const card = make("div", "card appearance");
    const choices = make("div", "segmented");
    choices.setAttribute("role", "group");
    choices.setAttribute("aria-label", "Appearance");
    const mark = (now) => choices.childNodes.forEach((b) => b.setAttribute("aria-pressed", String(b.value === now)));
    for (const [value, label] of [["system", "System"], ["light", "Light"], ["dark", "Dark"]]) {
      choices.append(make("button", "", { type: "button", value, textContent: label, onclick: async () => mark(await theme(value)) }));
    }
    card.append(make("h2", "", { textContent: "Appearance" }), choices);
    // Viewers can't open Settings, so in a browser it's with the other personal settings.
    $(`[data-panel="${inApp ? "settings" : "account"}"]`).prepend(card);
    theme().then(mark);
  }

  /* ---------- Channel rail ---------- */
  let current = "";
  let channels = [];
  let state = "stopped";
  const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  const people = (n) => `${n.toLocaleString("en")} watching`;
  const stateOf = (c) => (c.id === current ? state : c.state);
  /** Null when the channel is off air, or on air without a count (Twitch not connected). */
  const viewersOf = (c) => (stateOf(c) === "on-air" && typeof c.viewers === "number" ? c.viewers : null);
  let railKey = "";
  function renderRail() {
    const canAdd = !tabs.get("channels").hidden;
    const key = JSON.stringify([canAdd, current, channels.map((c) => [c.id, c.name, stateOf(c), viewersOf(c)])]);
    if (key === railKey) return; // rebuilding on every tick would drop keyboard focus
    railKey = key;
    const here = channels.find((c) => c.id === current);
    channelName.textContent = here?.name ?? "ForeverStream";
    const count = here ? viewersOf(here) : null;
    watching.hidden = count === null;
    if (count !== null) {
      watching.textContent = compact.format(count);
      watching.title = `${people(count)} on Twitch`;
    }
    const hadFocus = rail.contains(document.activeElement);
    rail.replaceChildren(...channels.map((c, i) => {
      const viewers = viewersOf(c);
      const b = make("button", `avatar tone-${i % 6}`, { type: "button", title: viewers === null ? c.name : `${c.name}: ${people(viewers)}`, textContent: initials(c.name) });
      b.setAttribute("aria-label", `${c.name}${stateOf(c) === "stopped" ? "" : viewers === null ? ", streaming" : `, live, ${people(viewers)}`}`);
      if (c.id === current) b.setAttribute("aria-current", "true");
      if (stateOf(c) !== "stopped") b.append(make("span", `badge ${stateOf(c)}${viewers === null ? "" : " count"}`, { textContent: viewers === null ? "" : compact.format(viewers) }));
      b.addEventListener("click", () => {
        const select = $("#channel-select");
        select.value = c.id;
        select.dispatchEvent(new Event("change"));
      });
      return b;
    }));
    const add = make("button", "avatar add", { type: "button", title: "Add a channel", onclick: () => { open("channels"); $("#channel-name").focus(); } });
    add.setAttribute("aria-label", "Add a channel");
    add.append(icon("plus"));
    if (canAdd) rail.append(add);
    if (hadFocus) $("[aria-current]", rail)?.focus();
  }

  addEventListener("fs:channels", (e) => {
    ({ channels, channelId: current } = e.detail);
    renderRail();
  });
  addEventListener("fs:library", (e) => {
    if (!sourcesSet) sources.open = e.detail.items.length === 0;
    sourcesSet = true;
    ready.videos = e.detail.items.some((i) => i.enabled && !i.error);
    renderSteps();
  });
  addEventListener("fs:destinations", (e) => {
    ready.place = e.detail.some((d) => d.enabled && d.url);
    renderSteps();
  });
  let shown = "";
  let lastToggle = "";
  addEventListener("fs:status", (e) => {
    const { status, channelId, change } = e.detail;
    state = status.state;
    if (channels.length) renderRail();
    const on = state !== "stopped";
    dock.className = `dock ${state}`;
    dockState.textContent = change?.phase === "loading" ? "Loading" : change ? change.text.replace("Reaching viewers, about", "To viewers in") : $("#state-text").textContent;
    dockState.title = change?.text ?? "";
    const from = $("#skip-ring");
    skipRing.hidden = from.hidden;
    skipRing.className = from.className;
    skipRing.style.cssText = from.style.cssText;
    dockTitle.textContent = status.loading?.title ?? status.nowPlaying?.title ?? (on ? "Starting" : "Not streaming");
    dockFill.style.width = $("#now-progress").style.width;
    skip.disabled = !on || !!status.loading;
    skip.hidden = toggle.hidden = control("start").hidden; // viewers can only look
    if (lastToggle !== String(on)) {
      lastToggle = String(on);
      toggle.replaceChildren(icon(on ? "stop" : "play"));
      toggle.title = on ? "Stop streaming" : "Start streaming";
      toggle.setAttribute("aria-label", toggle.title);
      toggle.classList.toggle("stop", on);
    }
    const item = status.nowPlaying ?? status.upNext;
    const src = item ? `/api/channels/${encodeURIComponent(channelId)}/library/${item.id}/thumb` : "";
    if (src !== shown) {
      shown = src;
      picture.hidden = true;
      if (src) setPicture(picture, src);
      else {
        picture.removeAttribute("src");
        delete picture.dataset.path;
      }
    }
  });

  /* ---------- Shortcuts ---------- */
  const visible = () => [...nav.querySelectorAll("button")].filter((b) => !b.hidden);
  // In a browser these keys switch the browser's own tabs.
  if (inApp) addEventListener("keydown", (e) => {
    if (!(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey || $("dialog[open]")) return;
    const target = e.key === "," ? tabs.get("settings") : /^[1-9]$/.test(e.key) ? visible()[Number(e.key) - 1] : null;
    if (!target) return;
    e.preventDefault();
    target.click();
  });
}
