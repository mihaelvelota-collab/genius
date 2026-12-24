const { app, BrowserWindow, ipcMain, Menu, session, shell } = require("electron");
const path = require("node:path");
const { device } = require("./device.js"), voice = require("./voice.js"), { prepare } = require("./site.js");
const SITE = "https://genius-sqrt-chat.netlify.app/", PAGES = app.isPackaged ? path.join(process.resourcesPath, "site") : path.join(__dirname, "../docs");
const ours = (u) => typeof u === "string" && u.startsWith(SITE);
const web = (u) => /^https:\/\//.test(u);
let win;

let ready; // один раз за запуск решаем, чьи страницы новее: сайта или программы
async function start() {
  await (ready ??= prepare(SITE, PAGES));
  win.loadURL(SITE).catch(() => {});
}
const mine = (e) => e.senderFrame && e.senderFrame === e.sender.mainFrame && ours(e.senderFrame.url);
ipcMain.handle("voice", async (e, what, m) => {
  if (!mine(e)) throw new Error("denied");
  if (what === "start") return voice.start(app.getPath("userData"), (x) => { if (!e.sender.isDestroyed()) e.sender.send("voice", x); });
  if (what === "send") voice.send(m); else voice.stop();
});
// управлять компьютером может только сама страница Genius, не вложенные в неё приложения
ipcMain.handle("device", async (e, action, value) => {
  if (!mine(e)) throw new Error("denied");
  try { return await device(action, value); } catch (err) { console.error(err); return "Не получилось выполнить"; }
});

function open() {
  win = new BrowserWindow({
    width: 1200, height: 820, minWidth: 380, minHeight: 560,
    backgroundColor: "#000000", title: "Genius", icon: path.join(__dirname, "window.png"), autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, "preload.js") },
  });
  start();
  win.webContents.on("did-start-navigation", (d) => { if (d.isMainFrame && !d.isSameDocument) voice.stop(); });
  win.on("closed", () => voice.stop());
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
  app.on("window-all-closed", () => { voice.stop(); if (process.platform !== "darwin") app.quit(); });
}
