import type { Config } from "@netlify/functions";
import { auth, fail, ID, type Job, LOCKED, open, pay, power, PRICES, refund, release, short, store, take, type Tier, tierOf, waitText } from "../lib/common.mts";

const text = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");

export default open(async (req, context) => {
  const user = await auth(req);
  if (!user) return LOCKED();
  const s = store();

  if (req.method === "GET") {
    const id = context.params?.id ?? "";
    const job = ID.test(id) ? ((await s.get(`job/${id}`, { type: "json" })) as Job | null) : null;
    if (!job || job.uid !== user.id) return fail("Задача не найдена.", 404);
    if (job.status === "work" && Date.now() - job.at > 15 * 60_000) { job.status = "error"; job.error = "Не успел за 15 минут."; await refund(job); }
    const steps = job.crew && job.status === "work" ? await s.get(`steps/${id}`, { type: "json" }) : undefined;
    return Response.json({ status: job.status, result: job.result, error: job.error, steps }, { headers: { "cache-control": "no-store" } });
  }

  const b = await req.json().catch(() => null);
  const kind = b?.kind;
  if (kind !== "image" && kind !== "app") return fail("Неизвестная задача.", 400);
  const have = await tierOf(user), want = power(b.power), max = { full: 50, day: 25, free: 1 }[have];
  // выше своего уровня можно за поинты; приложения за поинты делаются в режиме 25
  const crew = kind === "app" && (b.crew === 4 || b.crew === 10) ? (b.crew as 4 | 10) : undefined;
  const cost = crew === 10 ? (have === "full" ? 0 : PRICES.crew) : want <= max || (kind === "app" && max >= 25) ? 0 : kind === "app" ? PRICES.app : want === 50 ? PRICES.photo50 : PRICES.photo25;
  const tier: Tier = cost ? "paid" : have, level = crew === 10 ? 25 : kind === "app" && (crew || have !== "full") ? (want === 1 ? 1 : 25) : want; // команда не тратит запас режима 50
  const job: Job = { id: crypto.randomUUID(), uid: user.id, kind, at: Date.now(), status: "work", tier, cost, crew, power: level, prompt: text(b.prompt, 6000),
    name: text(b.name, 24), size: text(b.size, 12), icon: text(b.icon, 1500) };
  if (!job.prompt || (kind === "app" && !job.name)) return fail("Не хватает описания.", 400);

  const poor = job.power === 50 ? await short("make", kind === "app" ? 25_000 : 12_000) : null;
  if (poor) return fail(poor, 429);
  const wait = await take(kind, job.at, user.id, tier);
  if (wait) {
    const what = have === "full" ? (kind === "image" ? "2 картинки за 30 минут" : "1 приложение за 5 минут") : `${kind === "image" ? "картинки" : "приложения"} этого уровня на сегодня закончились`;
    return fail(`Лимит: ${what}. Следующий раз через ${waitText(wait)}, а переписываться можно дальше.`, 429);
  }
  if (crew === 10) {
    const busy = await take("crew", job.at, user.id, tier);
    if (busy) {
      await release(kind, job.at, user.id, tier);
      return fail(`Команда из 10 на сегодня закончилась. Следующий раз через ${waitText(busy)}, а команда из 4 работает.`, 429);
    }
  }
  const free = async () => { await release(kind, job.at, user.id, tier); if (crew === 10) await release("crew", job.at, user.id, tier); };
  if (cost && !(await pay(user.id, cost))) {
    await free();
    return fail(`Не хватает поинтов: нужно ${cost}. Их выдаёт администратор.`, 402);
  }
  try {
    await s.setJSON(`job/${job.id}`, job);
    const r = await fetch(new URL("/api/work", req.url), {
      method: "POST", headers: { "content-type": "application/json", authorization: req.headers.get("authorization")! }, body: JSON.stringify({ id: job.id }),
    });
    if (!r.ok) throw new Error(`work ${r.status}`);
  } catch (err) {
    console.error(err);
    await free().catch(console.error);
    await refund(job).catch(console.error);
    return fail("Не получилось начать. Попробуйте ещё раз.", 502);
  }
  return Response.json({ id: job.id });
});
export const config: Config = { path: ["/api/job", "/api/job/:id"], method: ["GET", "POST", "OPTIONS"] };
