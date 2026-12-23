import { createHmac, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

export const store = () => getStore({ name: "genius", consistency: "strong" });
export const ID = /^[0-9a-f-]{36}$/;
export const fail = (error: string, status: number) => Response.json({ error }, { status });

// Вход: код лежит в переменной ACCESS_CODE, в cookie хранится только его производная.
const session = () => createHmac("sha256", process.env.ACCESS_CODE!).update("genius-session-v1").digest("hex");
const same = (a: string, b: string) => {
  const h = (s: string) => createHmac("sha256", "cmp").update(s).digest();
  return timingSafeEqual(h(a), h(b));
};
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const codeOk = (code: unknown) =>
  !!process.env.ACCESS_CODE && typeof code === "string" && same(norm(code), norm(process.env.ACCESS_CODE));
export const cookie = () =>
  `genius=${session()}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict`;
export const authed = (req: Request) => {
  if (!process.env.ACCESS_CODE) return false;
  const got = /(?:^|;\s*)genius=([0-9a-f]{64})/.exec(req.headers.get("cookie") ?? "")?.[1];
  return !!got && same(got, session());
};
export const LOCKED = () => fail("Введите код доступа.", 401);

// Лимиты общие для всего сайта: скользящее окно, запись с проверкой версии.
export const LIMITS = { image: { max: 2, ms: 10 * 60_000 }, app: { max: 1, ms: 5 * 60_000 } } as const;
export type Kind = keyof typeof LIMITS;

async function slots(kind: Kind, change: (list: number[]) => number[] | null) {
  const s = store(), key = `limit/${kind}`;
  for (let i = 0; i < 5; i++) {
    const cur = await s.getWithMetadata(key, { type: "json" });
    const list = ((cur?.data as number[]) ?? []).filter((t) => Date.now() - t < LIMITS[kind].ms);
    const next = change(list);
    if (!next) return list;
    const { modified } = await s.setJSON(key, next, cur ? { onlyIfMatch: cur.etag! } : { onlyIfNew: true });
    if (modified) return null;
  }
  throw new Error("limit busy");
}
/** Занимает место. Возвращает 0 или сколько миллисекунд ещё ждать. */
export async function take(kind: Kind, at: number) {
  const full = await slots(kind, (l) => (l.length >= LIMITS[kind].max ? null : [...l, at]));
  return full ? Math.max(1000, full[0] + LIMITS[kind].ms - Date.now()) : 0;
}
export const release = (kind: Kind, at: number) =>
  slots(kind, (l) => (l.includes(at) ? l.filter((t) => t !== at) : null));

export type Job = {
  id: string; kind: Kind; at: number; status: "work" | "done" | "error";
  prompt: string; name?: string; size?: string; icon?: string; error?: string; result?: string;
};
