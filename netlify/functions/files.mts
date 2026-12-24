import type { Config } from "@netlify/functions";
import { auth, fail, ID, LOCKED, open, store } from "../lib/common.mts";

const none = { "cache-control": "no-store" };

export default open(async (req, context) => {
  const user = await auth(req);
  if (!user) return LOCKED();
  const s = store(), [, , what] = new URL(req.url).pathname.split("/"), id = context.params?.id;
  const mine = `u/${user.id}/`;
  // приложения, созданные до появления аккаунтов, достаются первому зарегистрированному
  const first = (await s.get("owner", { type: "text" })) === user.id;

  if (!id) {
    if (req.method !== "GET") return fail("Не найдено.", 404);
    const kind = what === "chats" ? "chat" : "app";
    const prefixes = [mine + kind + "/", ...(kind === "app" && first ? ["app/"] : [])];
    const keys = (await Promise.all(prefixes.map((prefix) => s.list({ prefix })))).flatMap((l) => l.blobs.map((b) => b.key));
    const list = await Promise.all(keys.map(async (k) => ({ ...(await s.getMetadata(k))?.metadata, id: k.slice(k.lastIndexOf("/") + 1) })));
    return Response.json(list.sort((a: any, b: any) => (kind === "chat" ? b.at - a.at : a.at - b.at)), { headers: none });
  }
  if (!ID.test(id)) return fail("Не найдено.", 404);

  if (what === "img") {
    const img = await s.getWithMetadata(`img/${id}`, { type: "arrayBuffer" });
    if (req.method !== "GET" || !img || (img.metadata.uid && img.metadata.uid !== user.id)) return fail("Не найдено.", 404);
    return new Response(img.data, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
  }

  if (what === "chat") {
    const key = `${mine}chat/${id}`;
    if (req.method === "DELETE") { await s.delete(key); return Response.json({ ok: true }); }
    if (req.method === "PUT") {
      const raw = await req.text();
      if (raw.length > 1_500_000) return fail("Чат слишком длинный. Начните новый.", 413);
      let b: any; try { b = JSON.parse(raw); } catch {}
      if (typeof b?.title !== "string" || !Array.isArray(b.messages)) return fail("Некорректный чат.", 400);
      await s.setJSON(key, { messages: b.messages }, { metadata: { title: b.title.slice(0, 80), at: Date.now() } });
      return Response.json({ ok: true });
    }
    const chat = await s.get(key, { type: "json" });
    return chat ? Response.json(chat, { headers: none }) : fail("Чат не найден.", 404);
  }

  let key = `${mine}app/${id}`;
  let meta = await s.getMetadata(key);
  if (!meta && first) meta = await s.getMetadata((key = `app/${id}`));
  if (!meta) return fail("Не найдено.", 404);
  if (req.method === "DELETE") {
    await s.delete(key);
    if (typeof meta.metadata.icon === "string") await s.delete(`img/${meta.metadata.icon}`);
    return Response.json({ ok: true });
  }
  return Response.json(await s.get(key, { type: "json" }));
});
export const config: Config = {
  path: ["/api/apps", "/api/app/:id", "/api/img/:id", "/api/chats", "/api/chat/:id"], method: ["GET", "PUT", "DELETE", "OPTIONS"],
};
