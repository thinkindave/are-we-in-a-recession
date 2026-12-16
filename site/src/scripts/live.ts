/** Keeps the notice, the release list and the stale marks honest after the page was built. The page works without it. */
import { REFRESH_SHORT, REFRESH_TEXT, bannerState, daysLate, isNewer, isStale, staleLine, staleShort, type Releases, type SourceKind } from "../lib/timing";

function setText(el: Element | null, text: string): void {
  if (el && el.textContent !== text) el.textContent = text;
}

function updateBanner(now: Date): void {
  const banner = document.querySelector<HTMLElement>("[data-banner]");
  if (!banner?.dataset.releases) return;
  const state = bannerState(now, JSON.parse(banner.dataset.releases) as Releases);
  const bar = banner.querySelector<HTMLElement>(".bar");
  if (!state) {
    if (bar && !bar.hidden) bar.hidden = true;
    if (banner.dataset.kind) delete banner.dataset.kind;
    return;
  }
  setText(banner.querySelector("[data-banner-long]"), state.text);
  setText(banner.querySelector("[data-banner-short]"), state.short);
  if (banner.dataset.kind !== state.kind) banner.dataset.kind = state.kind;
  if (bar?.hidden) bar.hidden = false;
}

function staleText(el: HTMLElement, days: number | null): { line: string; short: string } {
  try {
    return { line: staleLine(el.dataset.source as SourceKind, el.dataset.latest ?? "", days), short: staleShort(days) };
  } catch {
    return { line: staleLine("labour", "", null), short: staleShort(null) };
  }
}

/** Every card is judged on its own: one that lost its attributes counts as stale, and one failing can't stop the rest. */
function updateStale(now: Date): void {
  document.querySelectorAll<HTMLElement>("[data-source]").forEach((el) => {
    try {
      const source = { staleAfter: el.dataset.staleAfter };
      if (isStale(now, source)) {
        if (el.dataset.stale === undefined) el.dataset.stale = "";
        const text = staleText(el, daysLate(now, source));
        setText(el.querySelector("[data-stale-line]"), text.line);
        setText(el.querySelector("[data-stale-short]"), text.short);
      } else {
        if (el.dataset.stale !== undefined) delete el.dataset.stale;
        setText(el.querySelector("[data-stale-line]"), "");
        setText(el.querySelector("[data-stale-short]"), "");
      }
    } catch {
      el.dataset.stale = "";
    }
  });
}

/** Takes a release off the "What's next" list once it is out, and hides the list when nothing is left on it. */
function updateUpcoming(now: Date): void {
  const list = document.querySelector<HTMLElement>("[data-upcoming]");
  if (!list) return;
  const items = [...list.querySelectorAll<HTMLElement>("[data-release-at]")];
  for (const item of items) item.hidden = Date.parse(item.dataset.releaseAt ?? "") <= now.getTime();
  list.hidden = items.every((item) => item.hidden);
}

// ---------- a tab left open through a release ----------

const CHECK_EVERY = 60_000;
const CHECK_TIMEOUT = 5_000;
let lastCheck = 0;
let newer = false;

/** Asks the server whether a newer build is out. Looks at most once a minute; any failure means "no". Never throws. */
async function pageIsOld(banner: HTMLElement): Promise<boolean> {
  if (newer) return true;
  const started = Date.now();
  if (started - lastCheck < CHECK_EVERY) return false;
  lastCheck = started;
  try {
    const response = await fetch("/status.json", { cache: "no-store", signal: AbortSignal.timeout(CHECK_TIMEOUT) });
    if (!response.ok) return false;
    newer = isNewer(await response.json(), banner.dataset.generatedAt);
  } catch {
    return false;
  }
  return newer;
}

function showRefresh(banner: HTMLElement): void {
  const bar = banner.querySelector<HTMLElement>(".bar");
  setText(banner.querySelector("[data-banner-long]"), REFRESH_TEXT);
  setText(banner.querySelector("[data-banner-short]"), REFRESH_SHORT);
  if (banner.dataset.kind !== "refresh") banner.dataset.kind = "refresh";
  const button = banner.querySelector<HTMLButtonElement>("[data-refresh]");
  if (button) {
    button.hidden = false;
    button.onclick = () => location.reload();
  }
  if (bar?.hidden) bar.hidden = false;
}

async function updateBannerChecked(now: Date): Promise<void> {
  const banner = document.querySelector<HTMLElement>("[data-banner]");
  try {
    if (banner?.dataset.releases) {
      const state = newer || bannerState(now, JSON.parse(banner.dataset.releases) as Releases);
      if (state && (await pageIsOld(banner))) {
        showRefresh(banner);
        return;
      }
    }
  } catch {}
  updateBanner(new Date()); // not `now`: a slow answer must not put an older notice back
}

function tick(): void {
  const now = new Date();
  // The stale check comes first and is synchronous: nothing about the banner or the network can hold it up.
  try {
    updateStale(now);
    updateUpcoming(now);
  } catch {}
  updateBannerChecked(now).catch(() => {});
}

// Registered before the first tick, so nothing that goes wrong in it can stop the page from updating later.
setInterval(tick, 60_000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") tick();
});
tick();
