import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRoute } from "astro";
import { dataDir } from "../../lib/data";

/** The four downloads, copied from the data folder the build uses, so a fixture build serves its own fixtures. */
export const CSV_NAMES = ["technical", "per-capita", "sahm", "jobs-hiring"];

export function getStaticPaths() {
  return CSV_NAMES.map((name) => ({ params: { name } }));
}

export const GET: APIRoute = ({ params }) => {
  const body = readFileSync(join(dataDir(), `${params.name}.csv`), "utf-8");
  return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8" } });
};
