import type { Measure } from "./copy";

export interface MeasureLook {
  name: string;
  /** Anchor of the measure's panel, which arrives in a later task. */
  anchor: string;
  /** Prefix of the --measure-* colour tokens. */
  token: "technical" | "per-capita" | "sahm" | "jobs-hiring";
}

export const LOOK: Record<Measure["id"], MeasureLook> = {
  technical: { name: "Technical recession", anchor: "technical", token: "technical" },
  "per-capita": { name: "Per-capita recession", anchor: "per-capita", token: "per-capita" },
  sahm: { name: "Sahm indicator", anchor: "sahm", token: "sahm" },
  "jobs-hiring": { name: "Jobs and hiring", anchor: "jobs-hiring", token: "jobs-hiring" },
};

/** Inline custom properties that give a card its measure colours. */
export const colours = (id: Measure["id"]): string =>
  `--bg: var(--measure-${LOOK[id].token}-bg); --fg: var(--measure-${LOOK[id].token}-fg);`;

import type { SiteData } from "./data";
import { daysLate, isStale, staleLine, staleShort, type SourceKind } from "./timing";

/**
 * The data attributes that let live.ts re-judge staleness, plus the text for the moment of the build.
 * `stale` is judged at `generatedAt`, so the page is right without JavaScript up to the day it was built.
 */
export function staleInfo(site: SiteData, source: SourceKind) {
  const info = site.verdicts.sources[source];
  const now = new Date(site.verdicts.generatedAt);
  const stale = isStale(now, info);
  const days = daysLate(now, info);
  return {
    attrs: {
      "data-source": source,
      "data-latest": info.latest,
      "data-stale-after": info.staleAfter,
      ...(stale ? { "data-stale": "" } : {}),
    },
    line: stale ? staleLine(source, info.latest, days) : "",
    short: stale ? staleShort(days) : "",
  };
}
