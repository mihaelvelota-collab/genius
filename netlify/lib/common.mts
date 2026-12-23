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
export const LIMITS = { image: { max: 2, ms: 30 * 60_000 }, app: { max: 1, ms: 5 * 60_000 } } as const;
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
  prompt: string; power: Power; name?: string; size?: string; icon?: string; error?: string; result?: string;
};

// Режимы Chip: чем выше число, тем сильнее модели и дороже ответы.
export const MODES = {
  1: { chat: "gpt-6-luna", effort: "none", chatMax: 2000, app: "gpt-6-luna", appEffort: "low", image: "gpt-image-2.5-flare", quality: "low", icon: "low", big: false },
  25: { chat: "gpt-6-luna", effort: undefined, chatMax: 4000, app: "gpt-6.1-terra", appEffort: "low", image: "gpt-image-2.6-sunburst", quality: "high", icon: "medium", big: false },
  50: { chat: "gpt-6.2-sol", effort: "medium", chatMax: 3000, app: "gpt-6.2-sol", appEffort: "medium", image: "gpt-image-2.6-sunburst", quality: "high", icon: "medium", big: true },
} as const;
export type Power = keyof typeof MODES;
export const power = (v: unknown): Power => (v === 1 || v === 50 ? v : 25);

// Запас токенов режима 50: окно открывается первым запросом и обновляется через 5 часов.
// Половина отложена для переписки, половина для картинок и приложений, чтобы одно не съедало другое.
export const TOKENS = { max: 100_000, half: 50_000, messages: 30, ms: 5 * 3600_000 };
// С запаса списывается не больше этого за сообщение, поэтому их всегда хватает минимум на 30.
export const PER_MESSAGE = Math.floor(TOKENS.half / TOKENS.messages);
export type Pot = "chat" | "make";
type Budget = { start: number; chat: number; make: number };
const fresh = (b: Budget | null) => (b && Date.now() - b.start < TOKENS.ms ? b : null);
const KEY50 = "tokens/50-v2";
export async function budget() {
  const b = fresh((await store().get(KEY50, { type: "json" })) as Budget | null);
  const rest = (p: Pot) => Math.max(0, TOKENS.half - (b?.[p] || 0));
  return { half: TOKENS.half, chat: rest("chat"), make: rest("make"), reset: b ? b.start + TOKENS.ms : null };
}
export async function spend(pot: Pot, n: number) {
  if (!(n > 0)) return;
  const s = store();
  for (let i = 0; i < 8; i++) {
    const cur = await s.getWithMetadata(KEY50, { type: "json" });
    const b = fresh((cur?.data as Budget) ?? null) ?? { start: Date.now(), chat: 0, make: 0 };
    const { modified } = await s.setJSON(KEY50, { ...b, [pot]: b[pot] + Math.round(n) }, cur ? { onlyIfMatch: cur.etag! } : { onlyIfNew: true });
    if (modified) return;
  }
  console.error("token budget not saved", n);
}
/** Текст отказа, если токенов не хватает, иначе null. */
export async function short(pot: Pot, need: number) {
  const b = await budget();
  if (b[pot] >= need) return null;
  const min = b.reset ? Math.max(1, Math.ceil((b.reset - Date.now()) / 60_000)) : 0;
  return `В режиме 50 на ${pot === "chat" ? "сообщения" : "картинки и приложения"} осталось ${b[pot].toLocaleString("ru")} токенов, этого не хватит. Запас обновится через ${Math.floor(min / 60)} ч ${min % 60} мин. ${pot === "make" ? "Переписываться можно дальше, а создавать пока в режиме 25." : "Пока можно выбрать режим 25."}`;
}
