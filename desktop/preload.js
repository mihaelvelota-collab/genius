const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("geniusDevice", {
  platform: process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "web",
  run: (action, value) => ipcRenderer.invoke("device", String(action), String(value)),
});
contextBridge.exposeInMainWorld("geniusVoice", {
  start: (heard) => { ipcRenderer.removeAllListeners("voice"); ipcRenderer.on("voice", (_e, m) => heard(m)); return ipcRenderer.invoke("voice", "start"); },
  send: (m) => ipcRenderer.invoke("voice", "send", { ...m }),
  stop: () => ipcRenderer.invoke("voice", "stop"),
});
