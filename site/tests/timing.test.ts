import { describe, expect, it } from "vitest";
import { bannerState, daysLate, isStale, staleLine, staleShort } from "../src/lib/timing";

const labour = { latest: "2026-10", nextRelease: "2026-12-17T00:30:00Z", nextPeriod: "2026-11" };
const gdp = { latest: "2026-06", nextRelease: "2026-12-17T00:30:00Z", nextPeriod: "2026-09" };
const far = { latest: "2026-09", nextRelease: "2027-03-03T00:30:00Z", nextPeriod: "2026-12" };
const at = (iso: string) => new Date(iso);
const ms = (iso: string, delta: number) => new Date(Date.parse(iso) + delta);
const RELEASE = "2026-12-17T00:30:00Z";
const HOUR = 3_600_000;

describe("bannerState boundaries (jobs)", () => {
  const releases = { labour, gdp: far };
  it("is null more than 7 x 24 hours out, and upcoming from exactly 7 x 24 hours", () => {
    expect(bannerState(ms(RELEASE, -168 * HOUR - 1), releases)).toBeNull();
    expect(bannerState(ms(RELEASE, -168 * HOUR), releases)?.kind).toBe("upcoming");
  });
  it("says upcoming with the full wording", () => {
    expect(bannerState(at("2026-12-15T07:00:00Z"), releases)?.text).toBe(
      "New jobs data is out Thursday 17 December at 11:30am AEDT. The Sahm verdict updates soon after.",
    );
    expect(bannerState(at("2026-12-15T07:00:00Z"), releases)?.short).toBe("New jobs data Thu 17 Dec, 11:30am AEDT.");
  });
  it("switches to today at midnight Canberra time (13:00 UTC the day before in summer)", () => {
    expect(bannerState(at("2026-12-16T12:59:59.999Z"), releases)?.kind).toBe("upcoming");
    const today = bannerState(at("2026-12-16T13:00:00Z"), releases)!;
    expect(today.kind).toBe("today");
    expect(today.text).toBe("New jobs data is out today at 11:30am AEDT. The Sahm verdict updates soon after.");
    expect(today.short).toBe("New jobs data today, 11:30am AEDT.");
  });
  it("is updating from the exact release time", () => {
    expect(bannerState(ms(RELEASE, -1), releases)?.kind).toBe("today");
    const s = bannerState(at(RELEASE), releases)!;
    expect(s.kind).toBe("updating");
    expect(s.text).toBe("November jobs data is out. Recalculating the Sahm verdict now; the numbers below are still October's.");
    expect(s.short).toBe("Jobs data is out. Updating the Sahm verdict.");
  });
  it("is delayed from exactly 3 hours after", () => {
    expect(bannerState(ms(RELEASE, 3 * HOUR - 1), releases)?.kind).toBe("updating");
    const s = bannerState(ms(RELEASE, 3 * HOUR), releases)!;
    expect(s.kind).toBe("delayed");
    expect(s.text).toBe("We couldn't process the latest jobs data yet. The verdict below is from October and will update once fixed.");
    expect(s.short).toBe("Latest jobs data delayed. Showing October.");
  });
  it("uses AEST in May, taken from the date", () => {
    const may = { labour: { ...labour, nextRelease: "2027-05-13T01:30:00Z", nextPeriod: "2027-04", latest: "2027-03" }, gdp: { ...far, nextRelease: "2027-09-01T00:30:00Z" } };
    expect(bannerState(at("2027-05-10T00:00:00Z"), may)?.text).toBe(
      "New jobs data is out Thursday 13 May at 11:30am AEST. The Sahm verdict updates soon after.",
    );
    expect(bannerState(at("2027-05-10T00:00:00Z"), may)?.short).toBe("New jobs data Thu 13 May, 11:30am AEST.");
  });
  it("is null with no release date", () => {
    expect(bannerState(at(RELEASE), { labour: { ...labour, nextRelease: null }, gdp: far })).toBeNull();
  });
});

describe("bannerState (GDP)", () => {
  const releases = { labour: far, gdp };
  it("words each state for GDP", () => {
    expect(bannerState(at("2026-12-15T07:00:00Z"), releases)?.text).toBe(
      "New GDP data is out Thursday 17 December at 11:30am AEDT. The two GDP verdicts update soon after.",
    );
    expect(bannerState(at("2026-12-15T07:00:00Z"), releases)?.short).toBe("New GDP data Thu 17 Dec, 11:30am AEDT.");
    expect(bannerState(at("2026-12-16T13:00:00Z"), releases)?.short).toBe("New GDP data today, 11:30am AEDT.");
    const upd = bannerState(at(RELEASE), releases)!;
    expect(upd.text).toBe("September quarter GDP data is out. Recalculating the two GDP verdicts now; the numbers below are still the June quarter's.");
    expect(upd.short).toBe("GDP data is out. Updating the GDP verdicts.");
    const late = bannerState(ms(RELEASE, 3 * HOUR), releases)!;
    expect(late.text).toBe("We couldn't process the latest GDP data yet. The verdicts below are from the June quarter and will update once fixed.");
    expect(late.short).toBe("Latest GDP data delayed. Showing June quarter.");
  });
});

describe("bannerState with two sources", () => {
  const other = { latest: "2026-06", nextRelease: "2026-12-18T00:30:00Z", nextPeriod: "2026-09" };
  it("shows delayed before updating before today before upcoming", () => {
    // jobs delayed (3h after), GDP upcoming
    expect(bannerState(ms(RELEASE, 4 * HOUR), { labour, gdp: other })?.kind).toBe("delayed");
    // jobs updating, GDP today? GDP release is tomorrow 00:30 UTC = same Canberra day as 11:30am on the 18th: not yet today
    expect(bannerState(ms(RELEASE, HOUR), { labour, gdp: other })?.kind).toBe("updating");
    // jobs today, GDP upcoming
    expect(bannerState(at("2026-12-16T14:00:00Z"), { labour, gdp: other })?.kind).toBe("today");
    // both upcoming: the nearer one
    const both = bannerState(at("2026-12-15T07:00:00Z"), { labour, gdp: { ...other, nextRelease: "2026-12-16T00:30:00Z" } })!;
    expect(both.source).toBe("gdp");
    expect(bannerState(at("2026-12-15T07:00:00Z"), { labour, gdp: other })?.source).toBe("labour");
  });
});

describe("staleness", () => {
  const source = { staleAfter: "2026-12-24T00:30:00Z" };
  it("is stale from exactly staleAfter", () => {
    expect(isStale(at("2026-12-24T00:29:59.999Z"), source)).toBe(false);
    expect(isStale(at("2026-12-24T00:30:00Z"), source)).toBe(true);
  });
  it("counts whole days from staleAfter minus 7 days", () => {
    expect(daysLate(at("2026-12-17T00:30:00Z"), source)).toBe(0);
    expect(daysLate(at("2026-12-26T00:29:59Z"), source)).toBe(8);
    expect(daysLate(at("2026-12-26T00:30:00Z"), source)).toBe(9);
  });
  it("words the stale line by kind of data", () => {
    expect(staleLine("job_ads", "2026-12-04", 9)).toBe("Data is 9 days late. Last good: 4 Dec.");
    expect(staleLine("labour", "2026-10", 1)).toBe("Data is 1 day late. Last good: October.");
    expect(staleLine("gdp", "2026-09", 12)).toBe("Data is 12 days late. Last good: September quarter.");
    expect(staleShort(9)).toBe("9 days late");
    expect(staleShort(1)).toBe("1 day late");
  });
});
