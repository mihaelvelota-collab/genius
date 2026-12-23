const { app, BrowserWindow, Menu, session, shell } = require("electron");
const path = require("node:path");
const SITE = "https://genius-sqrt-chat.netlify.app";
const web = (u) => /^https:\/\//.test(u);
let win;

function open() {
  win = new BrowserWindow({
    width: 1200, height: 820, minWidth: 380, minHeight: 560,
    backgroundColor: "#000000", title: "Genius", icon: path.join(__dirname, "window.png"), autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.loadURL(SITE);
  // нет интернета: показываем страницу с кнопкой повтора
  win.webContents.on("did-fail-load", (_e, code, _d, _url, main) => { if (main && code !== -3) win.loadFile("offline.html"); });
  // чужие ссылки открываются в обычном браузере, а не внутри приложения
  win.webContents.setWindowOpenHandler(({ url }) => { if (web(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => {
    if (new URL(url).origin === SITE) return;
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
