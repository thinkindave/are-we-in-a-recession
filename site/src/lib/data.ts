import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type Verdict = "YES" | "NO";
export type MeasureId = "technical" | "per-capita" | "sahm";

export interface GdpVerdict {
  id: "technical" | "per-capita";
  verdict: Verdict;
  period: string;
  reading: number;
  falls: number;
  progress: number;
  /** Each GDP measure has its own source record, since the two series can end in different quarters. */
  source: "gdp" | "gdp_per_person";
}

export interface SahmVerdict {
  id: "sahm";
  verdict: Verdict;
  period: string;
  reading: number;
  threshold: number;
  progress: number;
  rate: number;
  lowRate: number;
  lowMonth: string;
  rateNeeded: number;
  source: "labour";
}

export interface JobsWarning {
  id: "jobs-hiring";
  state: "Warning" | "Quiet";
  asOf: string;
  reading: number;
  threshold: number;
  unemploymentLeg: number;
  adsLeg: number;
  adsYearChange: number | null;
  source: "job_ads";
}

export interface SourceInfo {
  latest: string;
  nextRelease: string | null;
  nextPeriod: string | null;
  staleAfter: string;
}

export interface Verdicts {
  generatedAt: string;
  /** The last time the data behind a verdict changed (GDP, GDP per person, unemployment). Never after generatedAt. */
  dataUpdatedAt: string;
  yesCount: number;
  totalCount: 3;
  verdicts: [GdpVerdict, GdpVerdict, SahmVerdict];
  warnings: [JobsWarning];
  sources: { gdp: SourceInfo; gdp_per_person: SourceInfo; labour: SourceInfo; job_ads: SourceInfo };
}

export interface PeriodPoint {
  period: string;
  value: number;
}
export interface PathPoint {
  period: string;
  rate: number;
  value: number;
}

export interface Charts {
  technical: { points: PeriodPoint[] };
  perCapita: { points: PeriodPoint[] };
  sahm: {
    points: PeriodPoint[];
    threshold: number;
    usReference: number;
    /** The month ("YYYY-MM") of the RBA forecast file the paths come from. */
    rbaPublished: string;
    forecast: {
      month: string;
      /** When the forecast was logged in the changelog, or null if it never was. */
      loggedAt: string | null;
      rate: number;
      rateLow: number;
      rateHigh: number;
      value: number;
      valueLow: number;
      valueHigh: number;
    };
    /** The RBA path stops at the last quarter the RBA forecast, so it may be empty. */
    paths: { rba: PathPoint[]; flat: PathPoint[]; rising: PathPoint[] };
  };
  jobs: {
    points: { date: string; combined: number; unemployment: number; ads: number }[];
    threshold: number;
    usReference: number;
  };
}

export interface GdpRecord {
  since: string;
  periods: string[];
}
export interface TrackRecord {
  technical: GdpRecord;
  perCapita: GdpRecord;
  sahm: { rows: { years: string; event: string; ours: string; us: string }[] };
  jobs: { rows: { years: string; event: string; highest: number | null; result: string }[] };
}

interface ChangelogBase {
  at: string;
  measure: string;
}
export interface VerdictChange extends ChangelogBase {
  kind: "verdict";
  from: Verdict;
  to: Verdict;
  reading: number;
  period: string;
}
export interface WarningChange extends ChangelogBase {
  kind: "warning";
  from: "Warning" | "Quiet";
  to: "Warning" | "Quiet";
  reading: number;
  period: string;
}
export interface Revision extends ChangelogBase {
  kind: "revision";
  period: string;
  from: Verdict;
  to: Verdict;
}
export interface ForecastEntry extends ChangelogBase {
  kind: "forecast";
  month: string;
  mean: number;
  low: number;
  high: number;
}
export interface ForecastResult extends ChangelogBase {
  kind: "forecast-result";
  month: string;
  actual: number;
  hit: boolean;
}
export type ChangelogEntry = VerdictChange | WarningChange | Revision | ForecastEntry | ForecastResult;

export interface SiteData {
  verdicts: Verdicts;
  charts: Charts;
  trackRecord: TrackRecord;
  changelog: ChangelogEntry[];
}

type Kind = "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";

function kindOf(value: unknown): Kind | "undefined" {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isFinite(value) ? "number" : "undefined";
  if (typeof value === "string") return "string";
  if (typeof value === "boolean") return "boolean";
  return "object";
}

function fail(file: string, path: string, problem: string): never {
  throw new Error(`${file}: ${path} ${problem}`);
}

/** Reads `parent[key]` and checks its kind; `nullable` allows an explicit null. */
function field(file: string, parent: unknown, path: string, key: string | number, kind: Kind, nullable = false): any {
  const here = typeof key === "number" ? `${path}[${key}]` : path ? `${path}.${key}` : key;
  const container = parent as Record<string | number, unknown>;
  const value = container === null || typeof container !== "object" ? undefined : container[key];
  const actual = kindOf(value);
  if (actual === "undefined") fail(file, here, "is missing");
  if (actual === "null" && nullable) return null;
  const ok = kind === "integer" ? actual === "number" && Number.isInteger(value) : actual === kind;
  if (!ok) fail(file, here, `must be ${kind === "integer" ? "an integer" : "a " + kind} but is ${actual}`);
  return value;
}

function fields(file: string, parent: unknown, path: string, spec: Record<string, Kind | `${Kind}?`>): void {
  for (const [key, kind] of Object.entries(spec)) {
    const nullable = kind.endsWith("?");
    field(file, parent, path, key, (nullable ? kind.slice(0, -1) : kind) as Kind, nullable);
  }
}

function each(file: string, parent: unknown, path: string, key: string, spec: Record<string, Kind | `${Kind}?`>): any[] {
  const list = field(file, parent, path, key, "array") as unknown[];
  const here = path ? `${path}.${key}` : key;
  list.forEach((_, i) => {
    field(file, list, here, i, "object");
    fields(file, list[i], `${here}[${i}]`, spec);
  });
  return list;
}

const IDS = ["technical", "per-capita", "sahm"];
const SOURCE_OF: Record<string, string> = { technical: "gdp", "per-capita": "gdp_per_person", sahm: "labour" };
const SOURCE = { latest: "string", nextRelease: "string?", nextPeriod: "string?", staleAfter: "string" } as const;

/** The page's stale warning and banner are driven by these dates, so a bad one must stop the build. */
function checkDate(file: string, path: string, value: unknown): void {
  const m = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})T/.exec(value) : null;
  // Date.parse rolls "31 February" over to March, so the day is checked as written too.
  const real = m ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)) : null;
  const written = real && real.getUTCMonth() === +m![2]! - 1 && real.getUTCDate() === +m![3]!;
  if (typeof value !== "string" || !written || Number.isNaN(Date.parse(value))) {
    fail(file, path, `is not a date (got ${JSON.stringify(value)})`);
  }
}

function checkVerdicts(raw: unknown): Verdicts {
  const f = "verdicts.json";
  field(f, { root: raw }, "", "root", "object");
  fields(f, raw, "", { generatedAt: "string", dataUpdatedAt: "string", yesCount: "integer", totalCount: "integer" });
  const doc = raw as any;
  checkDate(f, "generatedAt", doc.generatedAt);
  checkDate(f, "dataUpdatedAt", doc.dataUpdatedAt);
  if (Date.parse(doc.dataUpdatedAt) > Date.parse(doc.generatedAt)) fail(f, "dataUpdatedAt", "is after generatedAt");
  if (doc.totalCount !== 3) fail(f, "totalCount", `is ${doc.totalCount} but must be 3`);

  const list = field(f, doc, "", "verdicts", "array") as any[];
  IDS.forEach((id, i) => {
    field(f, list, "verdicts", i, "object");
    const here = `verdicts[${i}]`;
    fields(f, list[i], here, { id: "string", verdict: "string", period: "string", reading: "number", progress: "number", source: "string" });
    if (list[i].id !== id) fail(f, `${here}.id`, `is "${list[i].id}" but must be "${id}"`);
    if (list[i].verdict !== "YES" && list[i].verdict !== "NO") fail(f, `${here}.verdict`, `is "${list[i].verdict}" but must be YES or NO`);
    const source = SOURCE_OF[id];
    if (list[i].source !== source) fail(f, `${here}.source`, `is "${list[i].source}" but must be "${source}"`);
    if (id === "sahm") {
      fields(f, list[i], here, { threshold: "number", rate: "number", lowRate: "number", lowMonth: "string", rateNeeded: "number" });
    } else {
      fields(f, list[i], here, { falls: "integer" });
    }
  });
  if (list.length !== IDS.length) fail(f, "verdicts", `has ${list.length} entries but must have ${IDS.length}`);

  const yes = list.filter((v) => v.verdict === "YES").length;
  if (doc.yesCount !== yes) fail(f, "yesCount", `is ${doc.yesCount} but ${yes} verdicts are YES`);

  const warnings = each(f, doc, "", "warnings", {
    id: "string", state: "string", asOf: "string", reading: "number", threshold: "number",
    unemploymentLeg: "number", adsLeg: "number", adsYearChange: "number?", source: "string",
  });
  if (warnings.length !== 1) fail(f, "warnings", `has ${warnings.length} entries but must have 1`);
  if (warnings[0].id !== "jobs-hiring") fail(f, "warnings[0].id", `is "${warnings[0].id}" but must be "jobs-hiring"`);
  if (warnings[0].state !== "Warning" && warnings[0].state !== "Quiet") fail(f, "warnings[0].state", `is "${warnings[0].state}" but must be Warning or Quiet`);

  field(f, doc, "", "sources", "object");
  for (const name of ["gdp", "gdp_per_person", "labour", "job_ads"]) {
    field(f, doc.sources, "sources", name, "object");
    fields(f, doc.sources[name], `sources.${name}`, SOURCE);
    checkDate(f, `sources.${name}.staleAfter`, doc.sources[name].staleAfter);
    if (doc.sources[name].nextRelease !== null) checkDate(f, `sources.${name}.nextRelease`, doc.sources[name].nextRelease);
  }
  return doc as Verdicts;
}

function checkCharts(doc: any): Charts {
  const f = "charts.json";
  field(f, { doc }, "", "doc", "object");
  for (const key of ["technical", "perCapita"]) {
    field(f, doc, "", key, "object");
    each(f, doc[key], key, "points", { period: "string", value: "number" });
  }
  field(f, doc, "", "sahm", "object");
  const s = doc.sahm;
  each(f, s, "sahm", "points", { period: "string", value: "number" });
  fields(f, s, "sahm", { threshold: "number", usReference: "number", rbaPublished: "string" });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s.rbaPublished)) fail(f, "sahm.rbaPublished", `is not a month (got ${JSON.stringify(s.rbaPublished)})`);
  field(f, s, "sahm", "forecast", "object");
  fields(f, s.forecast, "sahm.forecast", { loggedAt: "string?", month: "string", rate: "number", rateLow: "number", rateHigh: "number", value: "number", valueLow: "number", valueHigh: "number" });
  if (s.forecast.loggedAt !== null) checkDate(f, "sahm.forecast.loggedAt", s.forecast.loggedAt);
  field(f, s, "sahm", "paths", "object");
  for (const name of ["rba", "flat", "rising"]) each(f, s.paths, "sahm.paths", name, { period: "string", rate: "number", value: "number" });
  field(f, doc, "", "jobs", "object");
  each(f, doc.jobs, "jobs", "points", { date: "string", combined: "number", unemployment: "number", ads: "number" });
  fields(f, doc.jobs, "jobs", { threshold: "number", usReference: "number" });
  return doc as Charts;
}

function checkTrackRecord(doc: any): TrackRecord {
  const f = "track_record.json";
  field(f, { doc }, "", "doc", "object");
  for (const key of ["technical", "perCapita"]) {
    field(f, doc, "", key, "object");
    fields(f, doc[key], key, { since: "string", periods: "array" });
  }
  field(f, doc, "", "sahm", "object");
  each(f, doc.sahm, "sahm", "rows", { years: "string", event: "string", ours: "string", us: "string" });
  field(f, doc, "", "jobs", "object");
  each(f, doc.jobs, "jobs", "rows", { years: "string", event: "string", highest: "number?", result: "string" });
  return doc as TrackRecord;
}

const CHANGELOG_FIELDS: Record<string, Record<string, Kind>> = {
  verdict: { from: "string", to: "string", reading: "number", period: "string" },
  warning: { from: "string", to: "string", reading: "number", period: "string" },
  revision: { period: "string", from: "string", to: "string" },
  forecast: { month: "string", mean: "number", low: "number", high: "number" },
  "forecast-result": { month: "string", actual: "number", hit: "boolean" },
};

function checkChangelog(doc: unknown): ChangelogEntry[] {
  const f = "changelog.json";
  field(f, { doc }, "", "doc", "array");
  (doc as unknown[]).forEach((_, i) => {
    field(f, doc, "", i, "object");
    const here = `[${i}]`;
    const entry = (doc as any[])[i];
    fields(f, entry, here, { at: "string", kind: "string", measure: "string" });
    const spec = CHANGELOG_FIELDS[entry.kind];
    if (!spec) fail(f, `${here}.kind`, `is "${entry.kind}", which is not a known kind`);
    fields(f, entry, here, spec);
  });
  return doc as ChangelogEntry[];
}

function read(dir: string, file: string): unknown {
  let text: string;
  try {
    text = readFileSync(join(dir, file), "utf-8");
  } catch (error) {
    throw new Error(`${file}: cannot read it in ${dir} (${(error as Error).message})`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file}: is not valid JSON (${(error as Error).message})`);
  }
}

/** The folder the build reads: `dir`, else $DATA_DIR, else ../data/published. */
export function dataDir(dir?: string): string {
  return resolve(dir ?? process.env.DATA_DIR ?? join(process.cwd(), "..", "data", "published"));
}

/** Reads the four published files from `dir`, else $DATA_DIR, else ../data/published, and checks them. */
export function loadSite(dir?: string): SiteData {
  const where = dataDir(dir);
  return {
    verdicts: checkVerdicts(read(where, "verdicts.json")),
    charts: checkCharts(read(where, "charts.json")),
    trackRecord: checkTrackRecord(read(where, "track_record.json")),
    changelog: checkChangelog(read(where, "changelog.json")),
  };
}
