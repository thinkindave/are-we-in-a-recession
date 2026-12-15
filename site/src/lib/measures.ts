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
