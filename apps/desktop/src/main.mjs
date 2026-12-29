import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerSaveBlocker, session, shell, Tray } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Server } from "./server.mjs";
import { updateYtdlp } from "./ytdlp.mjs";

const here = import.meta.dirname;
const mac = process.platform === "darwin";
const icon = (name) => path.join(here, "../assets", name);

// Lets tests run next to an installed copy without touching its data.
const testDir = process.env.FOREVERSTREAM_USER_DATA;
if (testDir) app.setPath("userData", path.resolve(testDir));
app.setAppUserModelId("app.foreverstream.desktop");

let win = null;
let tray = null;
let server = null;
let channels = [];
let blocker = null;
let quitting = false;
let crashes = [];

const running = () => channels.filter((c) => c.state !== "stopped");

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", showWindow);
  app.on("activate", showWindow); // Mac: the Dock icon
  app.on("window-all-closed", () => { /* keep streaming from the tray */ });
  app.on("before-quit", onQuit);
  app.whenReady().then(main).catch(fatal);
}

function fatal(err) {
  quitting = true;
  dialog.showErrorBox("ForeverStream couldn't start", `${err.message}\n\nDetails are in ${path.join(app.getPath("userData"), "logs")}`);
  app.exit(1);
}

async function main() {
  // On a Mac the default menu is what makes copy, paste and Cmd+Q work.
  if (!mac) Menu.setApplicationMenu(null);
  const userData = app.getPath("userData");
  const resources = app.isPackaged ? process.resourcesPath : path.join(here, "..");
  const dataDir = path.join(userData, "data");
  const mediaDir = testDir ? path.join(userData, "media") : path.join(app.getPath("videos"), "ForeverStream");
  mkdirSync(dataDir, { recursive: true });
  const ytdlp = path.join(userData, "tools", mac ? "yt-dlp" : "yt-dlp.exe");

  server = new Server({
    entry: path.join(resources, app.isPackaged ? "server" : "staged/server", "dist/index.js"),
    ffmpegDir: path.join(resources, app.isPackaged ? "ffmpeg" : "vendor/ffmpeg"),
    dataDir, mediaDir, ytdlp,
    onExit: () => void restartServer(),
  });

  // The window signs in by itself: requests to the local server, and only those, get the token here.
  session.defaultSession.webRequest.onBeforeSendHeaders((details, done) => {
    const ours = server.base && details.url.startsWith(server.base + "/");
    done({ requestHeaders: ours ? { ...details.requestHeaders, Authorization: `Bearer ${server.token}` } : details.requestHeaders });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));

  const themeFile = path.join(userData, "theme");
  const THEMES = ["system", "light", "dark"];
  const savedTheme = existsSync(themeFile) ? readFileSync(themeFile, "utf8") : "";
  if (THEMES.includes(savedTheme)) nativeTheme.themeSource = savedTheme;

  const fromDashboard = (event) => server.base && event.senderFrame?.url.startsWith(server.base + "/");
  ipcMain.handle("theme", (event, next) => {
    if (fromDashboard(event) && THEMES.includes(next)) {
      nativeTheme.themeSource = next;
      writeFileSync(themeFile, next);
    }
    return nativeTheme.themeSource;
  });
  ipcMain.handle("pick-folder", async (event, purpose) => {
    if (!fromDashboard(event)) return null;
    const res = await dialog.showOpenDialog(win, purpose === "downloads"
      ? { title: "Choose where downloads go", message: "Choose where downloads go", buttonLabel: "Save downloads here", properties: ["openDirectory", "createDirectory"] }
      : { title: "Choose a folder with your recordings", buttonLabel: "Add folder", properties: ["openDirectory"] });
    return res.canceled ? null : res.filePaths[0];
  });

  await server.start();
  if (mac && !app.isPackaged) app.dock.setIcon(icon("icon-mac.png"));
  tray = new Tray(nativeImage.createFromPath(icon(mac ? "tray-mac.png" : "tray.png")));
  if (!mac) tray.on("click", showWindow); // on a Mac a click opens the menu
  await refresh();
  setInterval(() => void refresh(), 3000);
  if (!process.argv.includes("--hidden")) showWindow();

  const update = () => updateYtdlp(ytdlp).catch((err) => console.warn(`yt-dlp update: ${err.message}`));
  void update();
  setInterval(update, 24 * 3600_000);
}

/** No title bar of its own: the dashboard draws up to the edge, around the system's window buttons. */
const overlay = () => ({ color: "#00000000", symbolColor: nativeTheme.shouldUseDarkColors ? "#f3f4f6" : "#111111", height: 44 });
function frame() {
  if (mac) return { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 12, y: 18 }, vibrancy: "sidebar", backgroundColor: "#00000000" };
  return { titleBarStyle: "hidden", titleBarOverlay: overlay(), backgroundColor: nativeTheme.shouldUseDarkColors ? "#101217" : "#edf1f6" };
}
nativeTheme.on("updated", () => {
  if (process.platform === "win32") win?.setTitleBarOverlay(overlay());
});

function showWindow() {
  if (!server?.base) return;
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 1220, height: 820, minWidth: 860, minHeight: 560,
    title: "ForeverStream", icon: icon("icon.png"), ...frame(),
    webPreferences: { preload: path.join(here, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!server.base || !url.startsWith(server.base + "/")) event.preventDefault();
  });
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
    explainTrayOnce();
  });
  win.on("closed", () => (win = null));
  void win.loadURL(server.base + "/");
}

function explainTrayOnce() {
  const marker = path.join(app.getPath("userData"), "tray-explained");
  if (existsSync(marker)) return;
  writeFileSync(marker, "");
  new Notification({ title: "ForeverStream is still running", body: mac ? "Find it in the menu bar. Click the icon to quit." : "Find it in the tray, next to the clock. Right-click the icon to quit.", icon: icon("icon.png") }).show();
}

/** Keep the tray and the PC's sleep setting in step with what is streaming. */
let menuFor = "";
async function refresh() {
  if (!server.base) return;
  try {
    channels = (await server.api("GET", "/api/channels")).channels;
  } catch {
    return;
  }
  const active = running().length > 0;
  if (active && blocker === null) blocker = powerSaveBlocker.start("prevent-app-suspension");
  if (!active && blocker !== null) {
    powerSaveBlocker.stop(blocker);
    blocker = null;
  }
  const key = JSON.stringify(channels.map((c) => [c.id, c.name, c.state, c.nowPlaying]));
  if (key === menuFor) return;
  menuFor = key;
  tray.setToolTip(active ? `ForeverStream: ${running().length === 1 ? running()[0].nowPlaying ?? "starting" : `${running().length} channels on`}`.slice(0, 120) : "ForeverStream: stopped");
  buildMenu();
}

function buildMenu() {
  const items = channels.map((c) => {
    const on = c.state !== "stopped";
    return { label: `${on ? "Stop" : "Start"} ${c.name.replaceAll("&", "&&")}`, click: () => void control(c, on ? "stop" : "start") };
  });
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open dashboard", click: showWindow },
    { type: "separator" },
    ...items,
    { type: "separator" },
    {
      label: mac ? "Open when I sign in" : "Open when I sign in to Windows", type: "checkbox", enabled: app.isPackaged,
      checked: app.isPackaged && app.getLoginItemSettings({ args: ["--hidden"] }).openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ["--hidden"] }),
    },
    { label: "Quit", click: () => app.quit() },
  ]));
}

async function control(channel, action) {
  try {
    await server.api("POST", `/api/channels/${channel.id}/control/${action}`);
  } catch (err) {
    showWindow();
    dialog.showErrorBox(`Couldn't ${action} ${channel.name}`, err.message);
  }
  void refresh();
}

/** Bring the server back after a crash, and put the channels that were streaming back on air. */
async function restartServer() {
  if (quitting) return;
  crashes = [...crashes.filter((t) => Date.now() - t < 10 * 60_000), Date.now()];
  if (crashes.length > 5) return fatal(new Error("The server keeps stopping."));
  const resume = running();
  await new Promise((r) => setTimeout(r, 2000));
  if (quitting) return;
  try {
    await server.start();
  } catch (err) {
    return fatal(err);
  }
  for (const c of resume) await server.api("POST", `/api/channels/${c.id}/control/start`).catch(() => {});
  if (win) void win.loadURL(server.base + "/");
}

function onQuit(event) {
  if (quitting || !server?.child) return;
  event.preventDefault();
  if (running().length) {
    const choice = dialog.showMessageBoxSync({
      type: "question", title: "ForeverStream", buttons: ["Keep streaming", "Quit"], defaultId: 0, cancelId: 0,
      message: "Quit and stop streaming?", detail: "Your channel goes offline. Next time you press Start, the video picks up where it stopped.",
    });
    if (choice === 0) return;
  }
  quitting = true;
  void server.stop().finally(() => app.quit());
}
