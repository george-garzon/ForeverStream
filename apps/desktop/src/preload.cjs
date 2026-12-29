const { contextBridge, ipcRenderer } = require("electron");

// The only thing the dashboard can ask of the desktop app: show the folder picker.
contextBridge.exposeInMainWorld("foreverstreamDesktop", {
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
});
