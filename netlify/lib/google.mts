import { createHash, createPublicKey, verify } from "node:crypto";

// Client ID не секретный, он виден в каждом запросе к Google.
export const GOOGLE_ID = "603437355429-0o7te969f1uq4hv5cgcmv5f7qaei3vj4.apps.googleusercontent.com";
let keys: { at: number; list: any[] } = { at: 0, list: [] };
async function key(kid: string) {
  const find = () => keys.list.find((k) => k.kid === kid);
  if (Date.now() - keys.at > 3600_000 || (!find() && Date.now() - keys.at > 60_000)) {
    const r = await fetch("https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`google certs ${r.status}`);
    keys = { at: Date.now(), list: (await r.json()).keys };
  }
  return find();
}
// Проверяет подпись Google. Возвращает только хеш номера аккаунта: почту и имя мы не храним.
export async function googleId(credential: unknown): Promise<string | null> {
  if (typeof credential !== "string" || credential.length > 5000) return null;
  const [h, p, s, extra] = credential.split(".");
  if (!h || !p || !s || extra !== undefined) return null;
  let head: any, body: any;
  try { [head, body] = [h, p].map((x) => JSON.parse(Buffer.from(x, "base64url").toString())); } catch { return null; }
  if (head?.alg !== "RS256" || typeof head.kid !== "string") return null;
  const jwk = await key(head.kid);
  if (!jwk || !verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"))) return null;
  const now = Date.now() / 1000;
  if (!["https://accounts.google.com", "accounts.google.com"].includes(body.iss) || body.aud !== GOOGLE_ID || typeof body.sub !== "string" || !(body.exp > now - 30) || body.iat > now + 300) return null;
  return createHash("sha256").update("google:" + body.sub).digest("hex");
}
