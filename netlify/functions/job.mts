import type { Config } from "@netlify/functions";
import { auth, fail, ID, type Job, LIMITS, LOCKED, open, power, release, short, store, take } from "../lib/common.mts";

const text = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");

export default open(async (req, context) => {
  const user = await auth(req);
  if (!user) return LOCKED();
  const s = store();

  if (req.method === "GET") {
    const id = context.params?.id ?? "";
    const job = ID.test(id) ? ((await s.get(`job/${id}`, { type: "json" })) as Job | null) : null;
    if (!job || job.uid !== user.id) return fail("Задача не найдена.", 404);
    if (job.status === "work" && Date.now() - job.at > 15 * 60_000) { job.status = "error"; job.error = "Не успел за 15 минут."; }
    return Response.json({ status: job.status, result: job.result, error: job.error }, { headers: { "cache-control": "no-store" } });
  }

  const b = await req.json().catch(() => null);
  const kind = b?.kind;
  if (kind !== "image" && kind !== "app") return fail("Неизвестная задача.", 400);
  const job: Job = { id: crypto.randomUUID(), uid: user.id, kind, at: Date.now(), status: "work", power: power(b.power), prompt: text(b.prompt, 6000),
    name: text(b.name, 24), size: text(b.size, 12), icon: text(b.icon, 1500) };
  if (!job.prompt || (kind === "app" && !job.name)) return fail("Не хватает описания.", 400);

  const poor = job.power === 50 ? await short("make", kind === "app" ? 25_000 : 12_000) : null;
  if (poor) return fail(poor, 429);
  const wait = await take(kind, job.at);
  if (wait) {
    const m = Math.ceil(wait / 60_000), l = LIMITS[kind];
    return fail(`Лимит: ${kind === "image" ? `${l.max} картинки за 30 минут` : `${l.max} приложение за 5 минут`}. Подождите ещё ${m} мин., а переписываться можно дальше.`, 429);
  }
  try {
    await s.setJSON(`job/${job.id}`, job);
    const r = await fetch(new URL("/api/work", req.url), {
      method: "POST", headers: { "content-type": "application/json", authorization: req.headers.get("authorization")! }, body: JSON.stringify({ id: job.id }),
    });
    if (!r.ok) throw new Error(`work ${r.status}`);
  } catch (err) {
    console.error(err);
    await release(kind, job.at).catch(console.error);
    return fail("Не получилось начать. Попробуйте ещё раз.", 502);
  }
  return Response.json({ id: job.id });
});
export const config: Config = { path: ["/api/job", "/api/job/:id"], method: ["GET", "POST", "OPTIONS"] };
