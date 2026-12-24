// Проверка на настоящей системе: электронное окно, мост к странице и сами действия.
const { app, BrowserWindow, ipcMain } = require("electron");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert"), path = require("node:path");
const { device } = require("./device.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  ipcMain.handle("device", (_e, a, v) => device(a, v));
  const w = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, "preload.js") } });
  await w.loadFile("offline.html");
  const js = (a, v) => w.webContents.executeJavaScript(`geniusDevice.run(${JSON.stringify(a)},${JSON.stringify(v)})`);
  console.log("platform", await w.webContents.executeJavaScript("geniusDevice.platform"));
  assert.match(await js("open_url", "file:///etc/hosts"), /https/);
  assert.match(await js("open_app", "Нет Такой Программы"), /не найдена/);
  const win = process.platform === "win32", name = win ? "Notepad" : "TextEdit";
  const said = await js("open_app", name); console.log(said);
  await wait(5000);
  if (win) assert.match(execFileSync("tasklist").toString(), /notepad/i); else execFileSync("pgrep", ["-x", "TextEdit"]);
  const volume = await js("volume", "30"); console.log(volume);
  if (!win) console.log("volume now", execFileSync("osascript", ["-e", "output volume of (get volume settings)"]).toString().trim());
  assert.strictEqual(volume, "Громкость 30%");
  // окошко голоса: настоящий браузер открывается, подключается и закрывается
  const voice = require("./voice.js"), got = [];
  assert.strictEqual(await voice.start(app.getPath("userData"), (m) => got.push(m)), "");
  for (let i = 0; i < 60 && !voice.connected(); i++) await wait(500);
  assert.ok(voice.connected(), "voice window did not connect");
  voice.send({ listen: true, lang: "ru-RU" }); voice.send({ say: "Привет", id: 1, lang: "ru-RU" });
  await wait(9000); console.log("voice events", JSON.stringify(got)); voice.stop();
  console.log("OK"); app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
