import type { Config } from "@netlify/functions";
import { authed, codeOk, cookie, fail } from "../lib/common.mts";

export default async (req: Request) => {
  if (req.method === "GET") return Response.json({ ok: authed(req) }, { headers: { "cache-control": "no-store" } });
  const body = await req.json().catch(() => null);
  if (!codeOk(body?.code)) return fail("Код не подходит.", 401);
  return Response.json({ ok: true }, { headers: { "set-cookie": cookie() } });
};
export const config: Config = {
  path: "/api/login", method: ["GET", "POST"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 15 },
};
