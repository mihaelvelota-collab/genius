import type { Config } from "@netlify/functions";
import { authed, budget, LOCKED } from "../lib/common.mts";

export default async (req: Request) =>
  authed(req) ? Response.json(await budget(), { headers: { "cache-control": "no-store" } }) : LOCKED();
export const config: Config = { path: "/api/power", method: "GET" };
