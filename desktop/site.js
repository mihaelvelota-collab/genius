// Страницы Genius лежат и внутри программы. Если на сайте версия старее или он не открывается, показываем свои.
// Адрес остаётся тем же, поэтому вход в аккаунт сохраняется, а запросы /api идут на настоящий сервер.
const { net, protocol } = require("electron");
const fs = require("node:fs"), path = require("node:path");
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", json: "application/json", png: "image/png", webmanifest: "application/manifest+json" };
async function prepare(site, dir) {
  const own = JSON.parse(fs.readFileSync(path.join(dir, "version.json"), "utf8")).v, origin = new URL(site).origin;
  const live = await net.fetch(site + "version.json", { cache: "no-store", signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).then((j) => j?.v ?? 0, () => 0);
  if (live >= own) return "live";
  protocol.handle("https", (req) => {
    const u = new URL(req.url);
    if (u.origin === origin && req.method === "GET" && !/^\/(api|\.netlify)\//.test(u.pathname)) {
      const name = u.pathname === "/" ? "index.html" : u.pathname.slice(1), file = /^[\w-]+$/.test(name) ? name + ".html" : name;
      if (/^[\w-]+\.\w+$/.test(file) && fs.existsSync(path.join(dir, file))) return new Response(fs.readFileSync(path.join(dir, file)), { headers: { "content-type": TYPES[file.split(".").pop()] ?? "application/octet-stream", "cache-control": "no-store" } });
    }
    return net.fetch(req, { bypassCustomProtocolHandlers: true });
  });
  return "own";
}
module.exports = { prepare };
