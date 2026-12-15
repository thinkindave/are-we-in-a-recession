import type { APIRoute } from "astro";
import { loadSite } from "../lib/data";
import { sitemapXml } from "../lib/seo";

export const GET: APIRoute = () => new Response(sitemapXml(loadSite()), { headers: { "content-type": "application/xml" } });
