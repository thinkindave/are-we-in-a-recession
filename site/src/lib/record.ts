import type { TrackRecord } from "./data";

type Row = TrackRecord["jobs"]["rows"][number];

/** "1990" -> "1990", "1990–91" -> "1990": the year a run of months began. */
const startYear = (years: string): string => /^\d{4}/.exec(years)?.[0] ?? years;

function list(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * "Caught 1990 and 2020. Missed 1982. False alarm in 2024." Built from the track record so it cannot go stale.
 * Rows with any other result ("Can't be tested", "Quiet", "Warning") are left out, as are empty groups.
 */
export function recordLine(rows: Row[]): string {
  const years = (result: string) => rows.filter((r) => r.result === result).map((r) => startYear(r.years));
  const caught = years("Caught");
  const missed = years("Missed");
  const false_ = years("False alarm");
  const parts: string[] = [];
  if (caught.length) parts.push(`Caught ${list(caught)}.`);
  if (missed.length) parts.push(`Missed ${list(missed)}.`);
  if (false_.length) parts.push(`${false_.length > 1 ? "False alarms" : "False alarm"} in ${list(false_)}.`);
  return parts.join(" ");
}
