const { app, BrowserWindow, ipcMain, Menu, net, session, shell } = require("electron");
const path = require("node:path");
const { device } = require("./device.js");
const HOME = "https://mihaelvelota-collab.github.io/genius/", SPARE = "https://genius-sqrt-chat.netlify.app/";
const ours = (u) => typeof u === "string" && (u.startsWith(HOME) || u.startsWith(SPARE));
const web = (u) => /^https:\/\//.test(u);
let win;

// основная страница на GitHub Pages; если её нет, открываем ту же на Netlify
async function start() {
  const ok = await net.fetch(HOME, { method: "HEAD", signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false);
  win.loadURL(ok ? HOME : SPARE).catch(() => {});
}
// управлять компьютером может только сама страница Genius, не вложенные в неё приложения
ipcMain.handle("device", async (e, action, value) => {
  if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame || !ours(e.senderFrame.url)) throw new Error("denied");
  try { return await device(action, value); } catch (err) { console.error(err); return "Не получилось выполнить"; }
});

function open() {
  win = new BrowserWindow({
    width: 1200, height: 820, minWidth: 380, minHeight: 560,
    backgroundColor: "#000000", title: "Genius", icon: path.join(__dirname, "window.png"), autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, "preload.js") },
  });
  start();
  // нет интернета: показываем страницу с кнопкой повтора
  win.webContents.on("did-fail-load", (_e, code, _d, _url, main) => { if (main && code !== -3) win.loadFile("offline.html"); });
  // чужие ссылки открываются в обычном браузере, а не внутри приложения
  win.webContents.setWindowOpenHandler(({ url }) => { if (web(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => {
    if (ours(url)) return;
    e.preventDefault(); if (web(url)) shell.openExternal(url);
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
  app.setAppUserModelId("app.netlify.genius-sqrt-chat"); // значок и закрепление на панели задач Windows
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_w, permission, done) => done(permission === "pointerLock" || permission === "fullscreen"));
    if (process.platform !== "darwin") Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "editMenu" }, { role: "viewMenu" }]));
    open();
    app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) open(); });
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
