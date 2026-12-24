import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Config } from "@netlify/functions";
import { auth, codeOk, creatorOk, fail, getUser, hashPassword, LOCKED, open, passwordOk, PLUGINS, store, token, type User, userId } from "../lib/common.mts";

const profile = (u: User) => ({ login: u.login, about: u.about, plugins: u.plugins, color: u.color ?? 0 });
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
      if ((await s.get("owner", { type: "text" })) === u.id) await s.delete("owner");
      await s.delete(`user/${u.id}`);
      return Response.json({ ok: true });
    }
    return Response.json(profile(u), { headers: { "cache-control": "no-store" } });
  }
  if (what === "name") {
    const login = (new URL(req.url).searchParams.get("login") ?? "").normalize("NFKC").trim();
    return Response.json({ ok: NAME.test(login), free: NAME.test(login) && !(await getUser(userId(login))) }, { headers: { "cache-control": "no-store" } });
  }
  if (req.method !== "POST") return fail("Не найдено.", 404);

  if (what === "recovery") { // новый код восстановления из настроек
    const u = await auth(req);
    if (!u) return LOCKED();
    const recovery = newRecovery();
    await s.setJSON(`user/${u.id}`, { ...u, recovery: recoveryHash(recovery) });
    return Response.json({ recovery }, { headers: { "cache-control": "no-store" } });
  }

  if (what === "creator") {
    if (await tooMany("creator", 15, false)) return fail(WAIT, 429);
    if (!creatorOk(b?.name)) { await tooMany("creator", 15, true); return fail("Такого творца нет.", 401); }
    return Response.json({ code: process.env.ACCESS_CODE }, { headers: { "cache-control": "no-store" } });
  }

  const login = typeof b?.login === "string" ? b.login.normalize("NFKC").trim() : "", password = b?.password;
  if (!NAME.test(login)) return fail("Имя: от 2 до 24 букв, цифр, «_» или «-».", 400);
  if (typeof password !== "string" || password.length < 8 || password.length > 200) return fail("Пароль должен быть не короче 8 символов.", 400);
  const id = userId(login);

  if (what === "register") {
    if (await tooMany("code", 30, false)) return fail(WAIT, 429);
    if (!codeOk(b.code)) { await tooMany("code", 30, true); return fail("Код доступа не подходит.", 401); }
    const salt = randomBytes(16).toString("hex"), recovery = newRecovery();
    const u: User = { id, login, salt, hash: await hashPassword(password, salt), color: color(b.color), recovery: recoveryHash(recovery), about: "", plugins: ["images", "apps", "device"] };
    if (!(await s.setJSON(`user/${id}`, u, { onlyIfNew: true })).modified) return fail("Такое имя уже занято.", 409);
    await s.set("owner", id, { onlyIfNew: true });
    return Response.json({ token: await token(u), recovery, ...profile(u) });
  }

  if (what === "recover") {
    if (await tooMany("r-" + id, 10, false)) return fail(WAIT, 429);
    const u = await getUser(id), given = Buffer.from(recoveryHash(typeof b.recovery === "string" ? b.recovery : ""));
    if (!u?.recovery || !timingSafeEqual(given, Buffer.from(u.recovery))) { await tooMany("r-" + id, 10, true); return fail("Имя или код восстановления не подходят.", 401); }
    const recovery = newRecovery();
    u.salt = randomBytes(16).toString("hex"); u.hash = await hashPassword(password, u.salt); u.recovery = recoveryHash(recovery);
    await s.setJSON(`user/${id}`, u);
    return Response.json({ token: await token(u), recovery, ...profile(u) });
  }

  if (await tooMany(id, 10, false)) return fail(WAIT, 429);
  const u = await getUser(id);
  if (!(await passwordOk(u, password))) { await tooMany(id, 10, true); return fail("Имя или пароль не подходят.", 401); }
  return Response.json({ token: await token(u!), ...profile(u!) });
});
export const config: Config = {
  path: ["/api/login", "/api/register", "/api/creator", "/api/me", "/api/name", "/api/recover", "/api/recovery"], method: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 60 },
};
