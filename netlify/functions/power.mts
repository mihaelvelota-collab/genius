import type { Config } from "@netlify/functions";
import { auth, budget, LOCKED, open } from "../lib/common.mts";

export default open(async (req) =>
  (await auth(req)) ? Response.json(await budget(), { headers: { "cache-control": "no-store" } }) : LOCKED());
export const config: Config = { path: "/api/power", method: ["GET", "OPTIONS"] };
