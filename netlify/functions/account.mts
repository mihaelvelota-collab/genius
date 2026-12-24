import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Config } from "@netlify/functions";
import { adminKeyOk, auth, changeWallet, creatorOk, fail, getUser, hashPassword, isAdmin, isPro, LOCKED, open, passwordOk, PLUGINS, PRICES, store, takeSignup, token, type User, userId, wallet } from "../lib/common.mts";
import { googleId } from "../lib/google.mts";

const profile = async (u: User) => ({ login: u.login, about: u.about, plugins: u.plugins, color: u.color ?? 0, google: !!u.google, pro: isPro(u), admin: await isAdmin(u.id), ...(await wallet(u.id)) });
// чей это Google: ссылка хранится отдельно и считается, только если аккаунт её подтверждает
async function byGoogle(g: string) {
  const id = await store().get(`google/${g}`, { type: "text" }), u = id ? await getUser(id) : null;
  return u?.google === g ? u : null;
}
const BAD_GOOGLE = "Google не подтвердил вход. Попробуйте ещё раз.", BUSY = "Этот Google уже привязан к другому аккаунту.";
const color = (n: unknown) => (Number.isInteger(n) && (n as number) >= 0 && (n as number) < 8 ? (n as number) : 0);

// Код восстановления: 100 случайных бит, показывается один раз, у нас остаётся только хеш.
const ABC = "ABCDEFGHJKMNPQRSTVWXYZ0123456789";
const newRecovery = () => [...randomBytes(20)].map((b) => ABC[b % 32]).join("").replace(/.{5}(?=.)/g, "$&-");
const recoveryHash = (s: string) => createHash("sha256").update(s.toUpperCase().replace(/[^A-Z0-9]/g, "")).digest("hex");
const NAME = /^[\p{L}\p{N}_-]{2,24}$/u;

// Не больше max ошибок за час на один ключ: защита от подбора.
async function tooMany(key: string, max: number, add: boolean) {
  const s = store(), k = `fail/${key}`;
  const list = (((await s.get(k, { type: "json" })) as number[] | null) ?? []).filter((t) => Date.now() - t < 3600_000);
  if (add) await s.setJSON(k, [...list, Date.now()].slice(-max));
  return list.length >= max;
}
const WAIT = "Слишком много ошибок. Попробуйте через час.";

export default open(async (req) => {
  const what = new URL(req.url).pathname.split("/")[2], s = store();
  const b = req.method === "POST" || req.method === "PUT" ? await req.json().catch(() => null) : null;

  if (what === "me") {
    const u = await auth(req);
    if (!u) return LOCKED();
    if (req.method === "PUT") {
      if (typeof b?.about === "string") u.about = b.about.trim().slice(0, 1000);
      if (Array.isArray(b?.plugins)) u.plugins = PLUGINS.filter((p) => b.plugins.includes(p));
      if (b?.color !== undefined) u.color = color(b.color);
      await s.setJSON(`user/${u.id}`, u);
    }
    if (req.method === "DELETE") {
      for (const { key } of (await s.list({ prefix: `u/${u.id}/` })).blobs) await s.delete(key);
      if (u.google) await s.delete(`google/${u.google}`);
      if ((await s.get("owner", { type: "text" })) === u.id) await s.delete("owner");
      if (await isAdmin(u.id)) await s.delete("admin");
      await s.delete(`points/${u.id}`);
      await s.delete(`user/${u.id}`);
      return Response.json({ ok: true });
    }
    return Response.json(await profile(u), { headers: { "cache-control": "no-store" } });
  }
  if (what === "name") {
    const login = (new URL(req.url).searchParams.get("login") ?? "").normalize("NFKC").trim();
    return Response.json({ ok: NAME.test(login), free: NAME.test(login) && !(await getUser(userId(login))) }, { headers: { "cache-control": "no-store" } });
  }
  if (what === "google" && (req.method === "PUT" || req.method === "DELETE")) { // привязать или отвязать в настройках
    const u = await auth(req);
    if (!u) return LOCKED();
    const g = req.method === "PUT" ? await googleId(b?.google) : undefined;
    if (g === null) return fail(BAD_GOOGLE, 400);
    if (g) {
      const other = await byGoogle(g);
      if (other && other.id !== u.id) return fail(BUSY, 409);
      await s.set(`google/${g}`, u.id);
    }
    if (u.google && u.google !== g) await s.delete(`google/${u.google}`);
    u.google = g;
    await s.setJSON(`user/${u.id}`, u);
    return Response.json(await profile(u));
  }
  if (req.method !== "POST") return fail("Не найдено.", 404);

  let g: string | null = null;
  if (b?.google !== undefined) {
    g = await googleId(b.google);
    if (!g) return fail(BAD_GOOGLE, 400);
  }
  if (what === "google") {
    const u = g && (await byGoogle(g));
    return Response.json(u ? { token: await token(u), ...(await profile(u)) } : { unknown: true }, { headers: { "cache-control": "no-store" } });
  }

  if (what === "day") { // премиум на сутки за поинты
    const u = await auth(req);
    if (!u) return LOCKED();
    if (isPro(u)) return fail("У вас уже полный доступ.", 400);
    const w = await changeWallet(u.id, (w) => (w.points < PRICES.day ? null : { points: w.points - PRICES.day, until: Math.max(w.until, Date.now()) + 86400_000 }));
    return w ? Response.json(await profile(u)) : fail(`Не хватает поинтов: нужно ${PRICES.day}.`, 402);
  }

  if (what === "recovery") { // новый код восстановления из настроек
    const u = await auth(req);
    if (!u) return LOCKED();
    const recovery = newRecovery();
    await s.setJSON(`user/${u.id}`, { ...u, recovery: recoveryHash(recovery) });
    return Response.json({ recovery }, { headers: { "cache-control": "no-store" } });
  }

  if (what === "creator") {
    if (await tooMany("creator", 15, false)) return fail(WAIT, 429);
    if (adminKeyOk(b?.name)) { // ключ администратора срабатывает один раз
      const u = await auth(req);
      if (!u) return Response.json({ login: null });
      if (!(await s.set("admin", u.id, { onlyIfNew: true })).modified && !(await isAdmin(u.id))) return fail("Администратор уже есть.", 409);
      if (!isPro(u)) { u.pro = true; await s.setJSON(`user/${u.id}`, u); }
      return Response.json(await profile(u));
    }
    if (!creatorOk(b?.name)) { await tooMany("creator", 15, true); return fail("Такого творца нет.", 401); }
    const u = await auth(req); // вошедшему сразу открываем полный доступ, остальным после входа
    if (u && !isPro(u)) { u.pro = true; await s.setJSON(`user/${u.id}`, u); }
    return Response.json(u ? await profile(u) : { login: null });
  }

  const linked = what === "recover" && g ? await byGoogle(g) : null;
  if (what === "recover" && g && !linked) return fail("К этому Google не привязан аккаунт Genius.", 404);
  const login = linked ? linked.login : typeof b?.login === "string" ? b.login.normalize("NFKC").trim() : "", password = b?.password;
  if (!NAME.test(login)) return fail("Имя: от 2 до 24 букв, цифр, «_» или «-».", 400);
  if (typeof password !== "string" || password.length < 8 || password.length > 200) return fail("Пароль должен быть не короче 8 символов.", 400);
  const id = userId(login);

  if (what === "register") {
    if (g && (await byGoogle(g))) return fail(BUSY, 409);
    if (await getUser(id)) return fail("Такое имя уже занято.", 409);
    if (await takeSignup()) return fail("Сегодня зарегистрировалось слишком много людей. Попробуйте завтра.", 429);
    const salt = randomBytes(16).toString("hex"), recovery = newRecovery();
    const u: User = { id, login, salt, hash: await hashPassword(password, salt), color: color(b.color), recovery: recoveryHash(recovery), google: g ?? undefined, pro: false, about: "", plugins: ["images", "apps", "device"] };
    if (!(await s.setJSON(`user/${id}`, u, { onlyIfNew: true })).modified) return fail("Такое имя уже занято.", 409);
    if (g) await s.set(`google/${g}`, id);
    await s.set("owner", id, { onlyIfNew: true });
    return Response.json({ token: await token(u), recovery, ...(await profile(u)) });
  }

  if (what === "recover") {
    if (await tooMany("r-" + id, 10, false)) return fail(WAIT, 429);
    const u = linked ?? (await getUser(id)), given = Buffer.from(recoveryHash(typeof b.recovery === "string" ? b.recovery : ""));
    if (!u || (!linked && (!u.recovery || !timingSafeEqual(given, Buffer.from(u.recovery))))) { await tooMany("r-" + id, 10, true); return fail("Имя или код восстановления не подходят.", 401); }
    const recovery = newRecovery();
    u.salt = randomBytes(16).toString("hex"); u.hash = await hashPassword(password, u.salt); u.recovery = recoveryHash(recovery);
    await s.setJSON(`user/${id}`, u);
    return Response.json({ token: await token(u), recovery, ...(await profile(u)) });
  }

  if (await tooMany(id, 10, false)) return fail(WAIT, 429);
  const u = await getUser(id);
  if (!(await passwordOk(u, password))) { await tooMany(id, 10, true); return fail("Имя или пароль не подходят.", 401); }
  return Response.json({ token: await token(u!), ...(await profile(u!)) });
});
export const config: Config = {
  path: ["/api/login", "/api/register", "/api/creator", "/api/me", "/api/name", "/api/recover", "/api/day", "/api/google", "/api/recovery"], method: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 60 },
};
