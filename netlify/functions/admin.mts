import type { Config } from "@netlify/functions";
import { auth, changeWallet, fail, getUser, isAdmin, isPro, LOCKED, open, store, type User, userId, wallet } from "../lib/common.mts";

type Entry = { at: number; login: string; amount: number; left: number };

export default open(async (req) => {
  const me = await auth(req);
  if (!me) return LOCKED();
  if (!(await isAdmin(me.id))) return fail("Не найдено.", 404);
  const s = store(), headers = { "cache-control": "no-store" };
  const show = async (login: string) => {
    const u = await getUser(userId(login));
    return u && { login: u.login, full: isPro(u), ...(await wallet(u.id)) };
  };

  if (req.method === "GET") {
    if (new URL(req.url).searchParams.has("people")) {
      const keys = (await s.list({ prefix: "user/" })).blobs.slice(0, 500).map((b) => b.key), people: object[] = [];
      for (let i = 0; i < keys.length; i += 25)
        people.push(...(await Promise.all(keys.slice(i, i + 25).map(async (k) => {
          const u = (await s.get(k, { type: "json" })) as User | null;
          return u && { login: u.login, color: u.color ?? 0, full: isPro(u), admin: u.id === me.id, ...(await wallet(u.id)) };
        }))).filter((x) => x !== null));
      return Response.json(people, { headers });
    }
    const q = new URL(req.url).searchParams.get("login");
    if (q !== null) { const u = await show(q); return u ? Response.json(u, { headers }) : fail("Такого имени в Genius нет.", 404); }
    return Response.json(((await s.get("admin-log", { type: "json" })) as Entry[] | null) ?? [], { headers });
  }

  const b = await req.json().catch(() => null), amount = b?.amount;
  if (typeof b?.login !== "string" || !Number.isInteger(amount) || !amount || Math.abs(amount) > 1000) return fail("Количество: от 1 до 1000.", 400);
  const u = await getUser(userId(b.login));
  if (!u) return fail("Такого имени в Genius нет.", 404);
  let done = 0;
  const w = (await changeWallet(u.id, (w) => {
    const points = Math.min(100_000, Math.max(0, w.points + amount)); // забрать больше, чем есть, нельзя
    done = points - w.points;
    return { ...w, points };
  }))!;
  for (let i = 0; done && i < 5; i++) {
    const cur = await s.getWithMetadata("admin-log", { type: "json" });
    const log = [{ at: Date.now(), login: u.login, amount: done, left: w.points }, ...((cur?.data as Entry[]) ?? [])].slice(0, 200);
    if ((await s.setJSON("admin-log", log, cur ? { onlyIfMatch: cur.etag! } : { onlyIfNew: true })).modified) break;
  }
  return Response.json({ login: u.login, amount: done, points: w.points });
});
export const config: Config = { path: "/api/admin", method: ["GET", "POST", "OPTIONS"] };
