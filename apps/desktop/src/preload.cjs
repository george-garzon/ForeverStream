const { contextBridge, ipcRenderer } = require("electron");

// All the dashboard gets from the desktop app: which system it is on, the folder picker, and the light or dark setting.
contextBridge.exposeInMainWorld("foreverstreamDesktop", {
  platform: process.platform,
  /** Pass "system", "light" or "dark" to change it. Resolves to the current one. */
  theme: (next) => ipcRenderer.invoke("theme", next),
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
});
