import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";

export const store = () => getStore({ name: "genius", consistency: "strong" });
export const ID = /^[0-9a-f-]{36}$/;
export const fail = (error: string, status: number) => Response.json({ error }, { status });

// Страница Genius живёт на GitHub Pages, а функции здесь, поэтому нужны заголовки CORS.
const ORIGINS = ["https://mihaelvelota-collab.github.io"];
type Handler = (req: Request, context: Context) => Promise<Response | void>;
export const open = (handler: Handler): Handler => async (req, context) => {
  const origin = req.headers.get("origin") ?? "", ok = ORIGINS.includes(origin);
  const res = req.method === "OPTIONS" ? new Response(null, { status: 204 }) : await handler(req, context);
  if (res) {
    res.headers.append("vary", "origin");
    if (ok) {
      res.headers.set("access-control-allow-origin", origin);
      res.headers.set("access-control-allow-headers", "authorization, content-type");
      res.headers.set("access-control-allow-methods", "GET, POST, PUT, DELETE");
      res.headers.set("access-control-max-age", "7200");
    }
  }
  return res;
};

const same = (a: string, b: string) => {
  const h = (s: string) => createHmac("sha256", "cmp").update(s).digest();
  return timingSafeEqual(h(a), h(b));
};
export const creatorOk = (name: unknown) =>
  !!process.env.CREATOR_NAME && typeof name === "string" && same(name.trim(), process.env.CREATOR_NAME);

// Аккаунты: пароль хранится только как scrypt-хеш, вход подтверждает подписанный токен.
export type User = { id: string; login: string; salt: string; hash: string; about: string; plugins: string[]; color?: number; recovery?: string; google?: string; pro?: boolean };
export const PLUGINS = ["images", "apps", "device", "search"];
export const userId = (login: string) => createHash("sha256").update(login.normalize("NFKC").trim().toLowerCase()).digest("hex").slice(0, 32);
export const hashPassword = (password: string, salt: string) =>
  new Promise<string>((ok, no) => scrypt(password.normalize("NFKC"), salt, 32, { N: 32768, maxmem: 64 << 20 }, (e, k) => (e ? no(e) : ok(k.toString("hex")))));
export const passwordOk = async (u: User | null, password: string) =>
  same(await hashPassword(password, u?.salt ?? "none"), u?.hash ?? "") && !!u;

let secret: string | undefined;
async function key() {
  if (secret) return secret;
  const s = store();
  await s.set("session-secret", randomBytes(32).toString("hex"), { onlyIfNew: true });
  const v = await s.get("session-secret", { type: "text" });
  if (!v) throw new Error("no session secret");
  return (secret = v);
}
// в подпись входит хеш пароля: удалённый аккаунт или новый пароль сразу отключают старые токены
const sign = async (u: User, until: number) => createHmac("sha256", await key()).update(`${u.id}.${until}.${u.hash}`).digest("hex");
export async function token(u: User) {
  const until = Date.now() + 365 * 86400_000;
  return `${u.id}.${until}.${await sign(u, until)}`;
}
export const getUser = async (id: string) => (await store().get(`user/${id}`, { type: "json" })) as User | null;
export async function auth(req: Request) {
  const m = /^Bearer ([0-9a-f]{32})\.(\d{13})\.([0-9a-f]{64})$/.exec(req.headers.get("authorization") ?? "");
  if (!m || +m[2] < Date.now()) return null;
  const u = await getUser(m[1]);
  return u && same(m[3], await sign(u, +m[2])) ? u : null;
}
export const LOCKED = () => fail("Войдите в аккаунт.", 401);

// Лимиты: скользящее окно, запись с проверкой версии. Бесплатные аккаунты делят небольшой дневной запас,
// поэтому посторонние не могут потратить все кредиты сайта.
const DAY = 86400_000;
type Limit = { key: string; max: number; ms: number };
export type Kind = "image" | "app";
export type What = Kind | "chat" | "crew";
export const isPro = (u: User) => u.pro !== false; // аккаунты до появления бесплатных уже вводили код
// full: полный доступ по паролю, day: премиум на день, paid: разовая покупка за поинты, free: бесплатно
export type Tier = "full" | "day" | "paid" | "free";
const DAILY: Record<Exclude<Tier, "full">, Record<Exclude<What, "crew">, [number, number]>> = { // [одному, всем вместе] за сутки
  free: { chat: [20, 60], image: [2, 4], app: [1, 2] },
  day: { chat: [60, 150], image: [3, 6], app: [2, 4] },
  paid: { chat: [0, 0], image: [5, 8], app: [3, 5] },
};
const limits = (what: What, uid: string, tier: Tier): Limit[] => {
  if (what === "crew") return [{ key: "crew10", max: 3, ms: DAY }]; // большая команда дорогая: 3 раза в сутки на весь сайт
  if (tier === "full") return what === "chat" ? [] : [{ key: what, ...(what === "image" ? { max: 2, ms: 30 * 60_000 } : { max: 1, ms: 5 * 60_000 }) }];
  const [mine, all] = DAILY[tier][what];
  return [{ key: `${tier}/${what}/${uid}`, max: mine, ms: DAY }, { key: `${tier}-all/${what}`, max: all, ms: DAY }];
};
async function slots({ key, ms }: Limit, change: (list: number[]) => number[] | null) {
  const s = store(), k = `limit/${key}`;
  for (let i = 0; i < 6; i++) {
    const cur = await s.getWithMetadata(k, { type: "json" });
    const list = ((cur?.data as number[]) ?? []).filter((t) => Date.now() - t < ms);
    const next = change(list);
    if (!next) return list;
    const { modified } = await s.setJSON(k, next, cur ? { onlyIfMatch: cur.etag! } : { onlyIfNew: true });
    if (modified) return null;
  }
  throw new Error("limit busy");
}
const free1 = (l: Limit, at: number) => slots(l, (x) => (x.includes(at) ? x.filter((t) => t !== at) : null));
/** Занимает место во всех лимитах. Возвращает 0 или сколько миллисекунд ещё ждать. */
async function takeAll(list: Limit[], at: number) {
  for (const [i, l] of list.entries()) {
    const full = await slots(l, (x) => (x.length >= l.max ? null : [...x, at]));
    if (full) {
      for (const done of list.slice(0, i)) await free1(done, at);
      return Math.max(1000, Math.min(...full) + l.ms - Date.now());
    }
  }
  return 0;
}
export const take = (what: What, at: number, uid: string, tier: Tier) => takeAll(limits(what, uid, tier), at);
export const release = async (what: What, at: number, uid: string, tier: Tier) => { for (const l of limits(what, uid, tier)) await free1(l, at); };
export const takeSignup = () => takeAll([{ key: "signup", max: 30, ms: DAY }], Date.now());
export const waitText = (ms: number) => { const m = Math.ceil(ms / 60_000); return m < 60 ? `${m} мин.` : `${Math.floor(m / 60)} ч ${m % 60} мин.`; };

export type Job = {
  id: string; uid: string; kind: Kind; at: number; status: "work" | "done" | "error";
  prompt: string; power: Power; tier: Tier; cost: number; crew?: 4 | 10; name?: string; size?: string; icon?: string; error?: string; result?: string;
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

// Поинты лежат отдельно от аккаунта и меняются с проверкой версии: одновременные списания не теряются.
export type Wallet = { points: number; until: number };
export const PRICES = { photo25: 5, photo50: 10, app: 15, crew: 40, day: 30 };
export const wallet = async (uid: string): Promise<Wallet> => ((await store().get(`points/${uid}`, { type: "json" })) as Wallet | null) ?? { points: 0, until: 0 };
export async function changeWallet(uid: string, change: (w: Wallet) => Wallet | null): Promise<Wallet | null> {
  const s = store(), key = `points/${uid}`;
  for (let i = 0; i < 8; i++) {
    const cur = await s.getWithMetadata(key, { type: "json" });
    const next = change((cur?.data as Wallet) ?? { points: 0, until: 0 });
    if (!next) return null;
    if ((await s.setJSON(key, next, cur ? { onlyIfMatch: cur.etag! } : { onlyIfNew: true })).modified) return next;
  }
  throw new Error("wallet busy");
}
export const pay = (uid: string, n: number) => changeWallet(uid, (w) => (w.points >= n ? { ...w, points: w.points - n } : null));
export type Step = { name: string; state: "wait" | "work" | "done" | "fail" };
/** Возвращает поинты за неудачную задачу, не больше одного раза. */
export async function refund(job: Job) {
  if (!job.cost || !(await store().set(`refund/${job.id}`, "1", { onlyIfNew: true })).modified) return;
  await changeWallet(job.uid, (w) => ({ ...w, points: w.points + job.cost }));
}
export const tierOf = async (u: User): Promise<"full" | "day" | "free"> => (isPro(u) ? "full" : (await wallet(u.id)).until > Date.now() ? "day" : "free");
export const isAdmin = async (uid: string) => (await store().get("admin", { type: "text" })) === uid;
export const adminKeyOk = (k: unknown) => !!process.env.ADMIN_KEY && typeof k === "string" && same(k.trim().toUpperCase(), process.env.ADMIN_KEY);
