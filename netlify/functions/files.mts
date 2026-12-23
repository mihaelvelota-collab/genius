import type { Config, Context } from "@netlify/functions";
import { authed, fail, ID, LOCKED, store } from "../lib/common.mts";

export default async (req: Request, context: Context) => {
  if (!authed(req)) return LOCKED();
  const s = store(), { pathname } = new URL(req.url), id = context.params?.id;
  if (pathname === "/api/apps") {
    const { blobs } = await s.list({ prefix: "app/" });
    const apps = await Promise.all(blobs.map(async ({ key }) => ({ id: key.slice(4), ...(await s.getMetadata(key))?.metadata })));
    return Response.json(apps.sort((a: any, b: any) => a.at - b.at), { headers: { "cache-control": "no-store" } });
  }
  if (!id || !ID.test(id)) return fail("Не найдено.", 404);
  if (pathname.startsWith("/api/img/")) {
    const data = await s.get(`img/${id}`, { type: "stream" });
    return data ? new Response(data, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" } }) : fail("Не найдено.", 404);
  }
  if (req.method === "DELETE") {
    const icon = (await s.getMetadata(`app/${id}`))?.metadata.icon;
    await s.delete(`app/${id}`);
    if (typeof icon === "string") await s.delete(`img/${icon}`);
    return Response.json({ ok: true });
  }
  const app = await s.get(`app/${id}`, { type: "json" });
  return app ? Response.json(app) : fail("Не найдено.", 404);
};
export const config: Config = { path: ["/api/apps", "/api/app/:id", "/api/img/:id"], method: ["GET", "DELETE"] };
