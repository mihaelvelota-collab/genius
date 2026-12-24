const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("geniusDevice", {
  platform: process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "web",
  run: (action, value) => ipcRenderer.invoke("device", String(action), String(value)),
});
