// Действия на компьютере. Список закрытый, значения проверяются здесь же: команда из чата напрямую не выполняется.
const { shell } = require("electron");
const { execFile } = require("node:child_process");
const run = (file, args) => new Promise((ok, no) => execFile(file, args, { timeout: 20000, windowsHide: true, maxBuffer: 8 << 20 }, (e, out) => (e ? no(e) : ok(out))));
const ps = (script) => run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
const win = process.platform === "win32";
const norm = (s) => s.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Точное совпадение, иначе самое короткое название, где эти слова есть целиком или в начале.
function find(list, name) {
  const n = norm(name);
  if (!n) return null;
  const by = (f) => list.filter((a) => f(norm(a.Name))).sort((a, b) => a.Name.length - b.Name.length)[0];
  return by((x) => x === n) || by((x) => ` ${x} `.includes(` ${n} `)) || by((x) => x.startsWith(n)) || null;
}

async function device(action, value) {
  value = String(value ?? "").trim();
  if (action === "open_url") {
    let u; try { u = new URL(value); } catch {}
    if (u?.protocol !== "https:") return "Можно открывать только https-адреса";
    await shell.openExternal(u.href);
    return "Открыто";
  }
  if (action === "open_app") {
    if (!value || value.length > 80) return "Не понял название программы";
    if (win) {
      const list = JSON.parse(await ps("[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-StartApps | Select-Object Name,AppID)"));
      const app = find(list, value);
      if (!app) return `Программа «${value}» не найдена`;
      await run("explorer.exe", ["shell:AppsFolder\\" + app.AppID]).catch(() => {}); // explorer и при успехе возвращает код 1
      return `Открыто: ${app.Name}`;
    }
    if (/[/\\]/.test(value) || value.startsWith("-")) return "Не понял название программы";
    try { await run("/usr/bin/open", ["-a", value]); return `Открыто: ${value}`; } catch { return `Программа «${value}» не найдена`; }
  }
  if (action === "volume") {
    const n = Number(value);
    if (!/^\d{1,3}$/.test(value) || n > 100) return "Громкость должна быть от 0 до 100";
    // Windows меняет громкость клавишами с шагом 2
    if (win) await ps(`$w=New-Object -ComObject WScript.Shell; 1..50|%{$w.SendKeys([char]174)}; for($i=0;$i -lt ${Math.round(n / 2)};$i++){$w.SendKeys([char]175)}`);
    else await run("/usr/bin/osascript", ["-e", `set volume output volume ${n}`]);
    return `Громкость ${n}%`;
  }
  if (action === "lock") {
    if (win) await run("rundll32.exe", ["user32.dll,LockWorkStation"]);
    else await run("/usr/bin/pmset", ["displaysleepnow"]);
    return "Готово";
  }
  return "Такого действия нет";
}
module.exports = { device, find };
