/** Release banner and staleness. Pure: the caller passes `now`. All wording for both lives here. */

const TZ = "Australia/Sydney";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const UPCOMING_WINDOW = 7 * DAY;
const DELAYED_AFTER = 3 * HOUR;
/** Data is expected a week before it counts as stale. */
const STALE_GRACE = 7 * DAY;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface Release {
  latest: string;
  nextRelease: string | null;
  nextPeriod: string | null;
}
export interface Releases {
  labour: Release;
  gdp: Release;
  /** GDP per person has its own release record; it matters on its own only when GDP has moved and it has not. */
  gdp_per_person?: Release;
}
export type BannerKind = "upcoming" | "today" | "updating" | "delayed";
export interface Banner {
  kind: BannerKind;
  source: "labour" | "gdp" | "gdp_per_person";
  /** The full sentence. */
  text: string;
  /** The one-line form for phones. */
  short: string;
}

interface Local {
  y: number;
  m: number; // 1-12
  d: number;
  weekday: number; // 0 = Sunday
  hour: number;
  minute: number;
  zone: "AEDT" | "AEST";
}

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
});

/** The Canberra wall clock at an instant; the zone label comes from the date, never the visitor's settings. */
function local(at: Date): Local {
  const parts = formatter.formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  const [y, m, d, hour, minute, second] = ["year", "month", "day", "hour", "minute", "second"].map((t) => Number(get(t)));
  // Sydney's clock read as if it were UTC, minus the real UTC instant, is Sydney's offset: +11 hours is AEDT, +10 is AEST.
  const offset = (Date.UTC(y!, m! - 1, d!, hour! % 24, minute!, second!) - Math.floor(at.getTime() / 1000) * 1000) / HOUR;
  return {
    y: y!,
    m: m!,
    d: d!,
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")),
    hour: hour! % 24,
    minute: minute!,
    zone: Math.round(offset) === 11 ? "AEDT" : "AEST",
  };
}

function clock(l: Local): string {
  const h = l.hour % 12 === 0 ? 12 : l.hour % 12;
  return `${h}:${String(l.minute).padStart(2, "0")}${l.hour < 12 ? "am" : "pm"} ${l.zone}`;
}

const periodMonth = (period: string): string => MONTHS[Number(period.split("-")[1]) - 1] ?? period;
const periodQuarter = (period: string): string => `${periodMonth(period)} quarter`;

/** GDP has moved but GDP per person has not: only the per-capita verdict is waiting. Only updating or delayed apply. */
function describePerPerson(kind: BannerKind, r: Release): Banner {
  const was = periodQuarter(r.latest);
  if (kind === "delayed") {
    return {
      kind,
      source: "gdp_per_person",
      text: `GDP per person is delayed. The per-capita verdict uses ${was} figures until it arrives.`,
      short: `GDP per person delayed. Showing ${was}.`,
    };
  }
  const fresh = r.nextPeriod ? `${periodQuarter(r.nextPeriod)} ` : "";
  return {
    kind,
    source: "gdp_per_person",
    text: `${fresh}GDP per person data is out. Recalculating the per-capita verdict now; the number below is still the ${was}'s.`,
    short: "GDP per person data is out. Updating.",
  };
}

function describe(source: "labour" | "gdp", kind: BannerKind, r: Release, release: Date): Banner {
  const jobs = source === "labour";
  const noun = jobs ? "jobs" : "GDP";
  const upper = jobs ? "Jobs" : "GDP";
  const rel = local(release);
  const when = clock(rel);
  const tail = jobs ? "The Sahm verdict updates soon after." : "The two GDP verdicts update soon after.";
  const text = (kindName: BannerKind): { text: string; short: string } => {
    switch (kindName) {
      case "upcoming":
        return {
          text: `New ${noun} data is out ${WEEKDAYS[rel.weekday]} ${rel.d} ${MONTHS[rel.m - 1]} at ${when}. ${tail}`,
          short: `New ${noun} data ${WEEKDAYS[rel.weekday]!.slice(0, 3)} ${rel.d} ${MONTHS[rel.m - 1]!.slice(0, 3)}, ${when}.`,
        };
      case "today":
        return { text: `New ${noun} data is out today at ${when}. ${tail}`, short: `New ${noun} data today, ${when}.` };
      case "updating": {
        const fresh = r.nextPeriod ? (jobs ? periodMonth(r.nextPeriod) : periodQuarter(r.nextPeriod)) : "New";
        const old = jobs ? `${periodMonth(r.latest)}'s` : `the ${periodQuarter(r.latest)}'s`;
        return {
          text: `${fresh} ${noun} data is out. Recalculating ${jobs ? "the Sahm verdict" : "the two GDP verdicts"} now; the numbers below are still ${old}.`,
          short: `${upper} data is out. Updating ${jobs ? "the Sahm verdict" : "the GDP verdicts"}.`,
        };
      }
      case "delayed": {
        const was = jobs ? periodMonth(r.latest) : `the ${periodQuarter(r.latest)}`;
        return {
          text: `We couldn't process the latest ${noun} data yet. ${jobs ? "The verdict below is" : "The verdicts below are"} from ${was} and will update once fixed.`,
          short: `Latest ${noun} data delayed. Showing ${jobs ? periodMonth(r.latest) : periodQuarter(r.latest)}.`,
        };
      }
    }
  };
  return { kind, source, ...text(kind) };
}

function stateOf(now: Date, r: Release): { kind: BannerKind; release: Date } | null {
  if (!r.nextRelease) return null;
  if (r.nextPeriod && r.latest >= r.nextPeriod) return null; // the data already covers it
  const release = new Date(r.nextRelease);
  const gap = release.getTime() - now.getTime();
  if (gap <= -DELAYED_AFTER) return { kind: "delayed", release };
  if (gap <= 0) return { kind: "updating", release };
  if (gap > UPCOMING_WINDOW) return null;
  const a = local(now);
  const b = local(release);
  return { kind: a.y === b.y && a.m === b.m && a.d === b.d ? "today" : "upcoming", release };
}

const RANK: Record<BannerKind, number> = { delayed: 0, updating: 1, today: 2, upcoming: 3 };

/** The one banner to show, or null. Delayed beats updating beats today beats the nearest upcoming. */
export function bannerState(now: Date, releases: Releases): Banner | null {
  let best: { banner: Banner; kind: BannerKind; at: number } | null = null;
  for (const source of ["labour", "gdp"] as const) {
    const r = releases[source];
    const s = stateOf(now, r);
    if (!s) continue;
    const better = !best || RANK[s.kind] < RANK[best.kind] || (s.kind === best.kind && s.release.getTime() < best.at);
    if (better) best = { banner: describe(source, s.kind, r, s.release), kind: s.kind, at: s.release.getTime() };
  }
  // When GDP is itself behind, its message already covers both GDP verdicts; this one is only for GDP per person alone.
  const pc = releases.gdp_per_person;
  if (pc && !stateOf(now, releases.gdp)) {
    const s = stateOf(now, pc);
    if (s && (s.kind === "updating" || s.kind === "delayed")) {
      const better = !best || RANK[s.kind] < RANK[best.kind] || (s.kind === best.kind && s.release.getTime() < best.at);
      if (better) best = { banner: describePerPerson(s.kind, pc), kind: s.kind, at: s.release.getTime() };
    }
  }
  return best ? best.banner : null;
}

// ---------- staleness ----------

export interface Expiry {
  staleAfter: string;
}

/** Unparseable or missing means stale: a bad date must never switch the warning off. */
export function isStale(now: Date, source: { staleAfter?: string | undefined }): boolean {
  const at = Date.parse(source.staleAfter ?? "");
  return Number.isNaN(at) || now.getTime() >= at;
}

/** Whole days since the update was expected (a week before it goes stale), or null when that can't be worked out. */
export function daysLate(now: Date, source: { staleAfter?: string | undefined }): number | null {
  const at = Date.parse(source.staleAfter ?? "");
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.floor((now.getTime() - (at - STALE_GRACE)) / DAY));
}

const plural = (n: number): string => `${n} ${n === 1 ? "day" : "days"}`;

export type SourceKind = "labour" | "gdp" | "gdp_per_person" | "job_ads";

function lastGood(kind: SourceKind, latest: string): string {
  if (kind === "labour") return periodMonth(latest);
  if (kind === "gdp" || kind === "gdp_per_person") return periodQuarter(latest);
  const [, m, d] = latest.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]!.slice(0, 3)}`;
}

export function staleLine(kind: SourceKind, latest: string, days: number | null): string {
  if (days === null || !Number.isFinite(days)) return "This data may be out of date.";
  return `Data is ${plural(days)} late. Last good: ${lastGood(kind, latest)}.`;
}

/** The short note phone rows carry. */
export function staleShort(days: number | null): string {
  if (days === null || !Number.isFinite(days)) return "may be out of date";
  return `${plural(days)} late`;
}

// ---------- a tab left open through a release ----------

export const REFRESH_TEXT = "This page has been updated. Refresh to see the latest.";
export const REFRESH_SHORT = "Page updated. Refresh for the latest.";

/** True only when /status.json parses and its generatedAt is later than the page's own. Anything else is false. */
export function isNewer(status: unknown, pageGeneratedAt: string | undefined): boolean {
  const theirs = Date.parse(String((status as { generatedAt?: unknown } | null)?.generatedAt ?? ""));
  const ours = Date.parse(pageGeneratedAt ?? "");
  return !Number.isNaN(theirs) && !Number.isNaN(ours) && theirs > ours;
}
