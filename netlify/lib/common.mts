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
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const codeOk = (code: unknown) =>
  !!process.env.ACCESS_CODE && typeof code === "string" && same(norm(code), norm(process.env.ACCESS_CODE));
export const creatorOk = (name: unknown) =>
  !!process.env.CREATOR_NAME && typeof name === "string" && same(name.trim(), process.env.CREATOR_NAME);

// Аккаунты: пароль хранится только как scrypt-хеш, вход подтверждает подписанный токен.
export type User = { id: string; login: string; salt: string; hash: string; about: string; plugins: string[]; color?: number; recovery?: string; google?: string };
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
  id: string; uid: string; kind: Kind; at: number; status: "work" | "done" | "error";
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
