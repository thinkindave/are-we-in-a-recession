import type { APIRoute } from "astro";
import { loadSite } from "../lib/data";

export const GET: APIRoute = () =>
  new Response(JSON.stringify({ generatedAt: loadSite().verdicts.generatedAt }), { headers: { "content-type": "application/json" } });
