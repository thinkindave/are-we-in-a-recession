import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import type { APIRoute } from "astro";
import satori from "satori";
import { updatedLine } from "../lib/copy";
import { loadSite } from "../lib/data";
import { shareRows } from "../lib/seo";

// satori reads ttf/otf/woff, not woff2, so the share image uses the woff files from the @fontsource packages (read from disk, never fetched).
const font = (pkg: string, file: string) => readFileSync(join(process.cwd(), "node_modules", "@fontsource", pkg, "files", file));

const el = (type: string, style: Record<string, unknown>, children?: unknown) => ({ type, props: { style: { display: "flex", ...style }, children } });

export const GET: APIRoute = async () => {
  const site = loadSite();
  const rows = shareRows(site).map((r) =>
    el("div", { justifyContent: "space-between", alignItems: "center", borderTop: "2px solid #DDD0B8", padding: "22px 0", fontSize: 40 }, [
      el("div", { fontWeight: 400, color: "#16191D" }, r.name),
      el("div", { fontWeight: 700, color: r.verdict === "YES" ? "#B4361F" : "#3F4752" }, r.verdict),
    ]),
  );
  const tree = el("div", { width: 1200, height: 630, flexDirection: "column", justifyContent: "space-between", background: "#EFE6D6", padding: "56px 72px", boxSizing: "border-box", fontFamily: "Inter" }, [
    el("div", { flexDirection: "column" }, [
      el("div", { fontFamily: "Newsreader", fontWeight: 500, fontSize: 84, lineHeight: 1.05, color: "#16191D", marginBottom: 32 }, "Is Australia in a recession?"),
      ...rows,
    ]),
    el("div", { justifyContent: "space-between", fontSize: 26, color: "#3A414A" }, [el("div", {}, "areweinarecession.au"), el("div", {}, updatedLine(site, false))]),
  ]);
  const svg = await satori(tree as never, {
    width: 1200,
    height: 630,
    fonts: [
      { name: "Inter", data: font("inter", "inter-latin-400-normal.woff"), weight: 400, style: "normal" },
      { name: "Inter", data: font("inter", "inter-latin-700-normal.woff"), weight: 700, style: "normal" },
      { name: "Newsreader", data: font("newsreader", "newsreader-latin-500-normal.woff"), weight: 500, style: "normal" },
    ],
  });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng();
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png" } });
};
