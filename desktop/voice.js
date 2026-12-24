// Голос: внутри Electron распознавания нет, поэтому слушает и говорит маленькое окно Edge или Chrome.
// Связь только внутри компьютера (127.0.0.1) и только по случайному ключу.
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const PORT = 47613; // постоянный, чтобы браузер запомнил разрешение на микрофон
let now = null;

function browser() {
  const e = process.env, bases = [e["ProgramFiles(x86)"], e.ProgramFiles, e.LOCALAPPDATA].filter(Boolean);
  const list = process.platform === "win32"
    ? ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"].flatMap((f) => bases.map((b) => path.join(b, f)))
    : ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"];
  return [e.GENIUS_BROWSER, ...list].filter(Boolean).find((f) => fs.existsSync(f));
}

/** Открывает окно голоса. tell получает события: hear, spoken, error, closed. Возвращает текст ошибки или пустую строку. */
async function start(dir, tell) {
  stop();
  const exe = browser();
  if (!exe) return "Для звонка нужен Edge или Chrome. Установите один из них.";
  const key = crypto.randomBytes(24).toString("hex"), me = (now = { tell, out: null, child: null, server: null, gone: null });
  const over = () => { if (now === me) { stop(); tell({ closed: true }); } };
  me.server = http.createServer((q, r) => {
    const u = new URL(q.url, "http://x"), host = `127.0.0.1:${me.server.address().port}`;
    if (q.headers.host !== host || (q.headers.origin && q.headers.origin !== `http://${host}`)) return r.writeHead(403).end();
    if (u.pathname === "/ear.js") return r.writeHead(200, { "content-type": "text/javascript; charset=utf-8" }).end(fs.readFileSync(path.join(__dirname, "ear.js")));
    if (u.searchParams.get("k") !== key) return r.writeHead(403).end();
    if (u.pathname === "/") return r.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'", "referrer-policy": "no-referrer" }).end(fs.readFileSync(path.join(__dirname, "ear.html")));
    if (u.pathname === "/ev") {
      clearTimeout(me.gone);
      r.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }); r.write(": ok\n\n");
      me.out = r; if (me.last && !me.queue) send(me.last); for (const m of me.queue ?? []) send(m); me.queue = null; // после обновления окошко продолжает слушать
      return r.on("close", () => { if (me.out === r) { me.out = null; me.gone = setTimeout(over, 2500); } });
    }
    if (u.pathname === "/up" && q.method === "POST") {
      let b = ""; q.on("data", (c) => { b += c; if (b.length > 20000) q.destroy(); });
      return q.on("end", () => { r.writeHead(204).end(); try { const m = JSON.parse(b); if (now === me) tell({ hear: typeof m.hear === "string" ? m.hear : undefined, final: !!m.final, spoken: m.spoken, error: m.error ? String(m.error) : undefined }); } catch {} });
    }
    r.writeHead(404).end();
  });
  me.queue = [];
  const listen = (p) => new Promise((ok, no) => me.server.once("error", no).listen(p, "127.0.0.1", ok));
  try { await listen(PORT); } catch { await listen(0); }
  if (now !== me) return "Звонок завершён.";
  me.child = spawn(exe, [`--app=http://127.0.0.1:${me.server.address().port}/?k=${key}`, `--user-data-dir=${path.join(dir, "voice")}`, "--window-size=400,300", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--autoplay-policy=no-user-gesture-required", ...(process.env.GENIUS_BROWSER_ARGS?.split(" ") ?? [])], { stdio: "ignore" });
  me.child.on("error", over); me.gone = setTimeout(over, 30000);
  return "";
}
function send(m) { if (!now) return; if ("listen" in m) now.last = m; if (now.out) now.out.write(`data: ${JSON.stringify(m)}\n\n`); else now.queue?.push(m); }
function stop() {
  const me = now; if (!me) return; now = null;
  clearTimeout(me.gone); me.out?.write(`data: {"end":true}\n\n`);
  setTimeout(() => { me.child?.kill(); me.server?.closeAllConnections(); me.server?.close(); }, 300);
}
module.exports = { start, send, stop, connected: () => !!now?.out };
