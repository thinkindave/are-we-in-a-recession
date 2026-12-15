import { metaDescription, metaTitle } from "./copy";
import type { SiteData } from "./data";
import { LOOK } from "./measures";
import { ABS_ANA, ABS_LF, INDEED, RBA } from "./panels";

/** Fixed, never taken from the build: a fixture build must not change the canonical address. */
export const SITE_URL = "https://areweinarecession.au/";
export const SITE_NAME = "Are we in a recession?";
const CSVS = ["technical", "per-capita", "sahm", "jobs-hiring"];

export const absolute = (path: string): string => new URL(path, SITE_URL).toString();

/** The three counted verdicts, in page order. Early warnings are never included. */
export function shareRows(site: SiteData): { name: string; verdict: "YES" | "NO" }[] {
  return site.verdicts.verdicts.map((v) => ({ name: LOOK[v.id].name, verdict: v.verdict }));
}

export function shareAlt(site: SiteData): string {
  return `Is Australia in a recession? ${shareRows(site).map((r) => `${r.name}: ${r.verdict}`).join(". ")}.`;
}

export function seoTags(site: SiteData) {
  return {
    title: metaTitle(site),
    description: metaDescription(site),
    canonical: SITE_URL,
    image: absolute("/og.png"),
    alt: shareAlt(site),
  };
}

export function datasetJsonLd(site: SiteData): Record<string, unknown> {
  const t = seoTags(site);
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Is Australia in a recession? Verdicts and the data behind them",
    description: t.description,
    url: SITE_URL,
    dateModified: site.verdicts.dataUpdatedAt,
    creator: { "@type": "Organization", name: "Flat Out Futures" },
    isBasedOn: [ABS_ANA, ABS_LF, RBA, INDEED],
    distribution: CSVS.map((name) => ({
      "@type": "DataDownload",
      encodingFormat: "text/csv",
      contentUrl: absolute(`/data/${name}.csv`),
    })),
  };
}

/** JSON for a <script> tag: "</" and "<!--" can't end the script early. */
export const scriptJson = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");

export function sitemapXml(site: SiteData): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${SITE_URL}</loc>\n    <lastmod>${site.verdicts.dataUpdatedAt}</lastmod>\n  </url>\n</urlset>\n`;
}
