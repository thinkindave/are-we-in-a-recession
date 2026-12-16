/** Chart tooltips: hover, tap or keyboard. One focusable chart with arrow keys between points. The charts work without it. */
import { barTip, dayTip, monthTip } from "../lib/copy";

const MARGIN = 8;

function tipText(el: Element): string {
  const value = Number(el.getAttribute("data-value"));
  const period = el.getAttribute("data-period");
  if (period) return period.length === 7 && el.classList.contains("bar-group") ? barTip(period, value) : monthTip(period, value) + (el.getAttribute("data-unit") ?? "");
  return dayTip(el.getAttribute("data-date") ?? "", value);
}

const tip = document.createElement("div");
tip.className = "chart-tip";
tip.setAttribute("role", "status");
tip.hidden = true;
document.body.append(tip);

let ring: SVGRectElement | null = null;
let shown: { svg: SVGSVGElement; point: Element } | null = null;

function hide(): void {
  shown = null;
  tip.hidden = true;
  tip.textContent = "";
  ring?.remove();
  ring = null;
}

function show(svg: SVGSVGElement, point: Element): void {
  shown = { svg, point };
  const text = tipText(point);
  if (tip.textContent !== text) tip.textContent = text;
  tip.hidden = false;

  ring?.remove();
  const box = (point as SVGGraphicsElement).getBBox();
  ring = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  ring.setAttribute("class", "tip-ring");
  ring.setAttribute("x", String(box.x - 3));
  ring.setAttribute("y", String(box.y - 3));
  ring.setAttribute("width", String(box.width + 6));
  ring.setAttribute("height", String(box.height + 6));
  ring.setAttribute("rx", "3");
  svg.append(ring);

  const r = point.getBoundingClientRect();
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, MARGIN), Math.max(MARGIN, window.innerWidth - w - MARGIN));
  const above = r.top - h - 8;
  const top = above >= MARGIN ? above : Math.min(r.bottom + 8, Math.max(MARGIN, window.innerHeight - h - MARGIN));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function setup(svg: SVGSVGElement): void {
  const points = [...svg.querySelectorAll("[data-value]")];
  if (!points.length) return;
  svg.dataset.tipChart = "";
  svg.setAttribute("tabindex", "0");
  let current = -1;

  const go = (i: number) => {
    current = Math.min(Math.max(i, 0), points.length - 1);
    show(svg, points[current]!);
  };
  const nearest = (clientX: number) => {
    let best = 0;
    let gap = Infinity;
    points.forEach((p, i) => {
      const r = p.getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - clientX);
      if (d < gap) [best, gap] = [i, d];
    });
    return best;
  };

  svg.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") go(nearest(e.clientX));
  });
  svg.addEventListener("pointerleave", (e) => {
    if (e.pointerType === "mouse" && document.activeElement !== svg) hide();
  });
  svg.addEventListener("click", (e) => go(nearest(e.clientX)));
  svg.addEventListener("focus", () => {
    if (current < 0) go(points.length - 1);
    else go(current);
  });
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (e) => {
    const moves: Record<string, () => void> = {
      ArrowRight: () => go(current + 1),
      ArrowLeft: () => go(current - 1),
      Home: () => go(0),
      End: () => go(points.length - 1),
      Escape: hide,
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      move();
    }
  });
}

document.querySelectorAll<SVGSVGElement>(".chart svg").forEach(setup);
document.addEventListener("click", (e) => {
  if (!(e.target as Element).closest?.("svg[data-tip-chart]")) hide();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") hide();
});
// Resizing or turning a phone can swap this drawing for another size; close the tooltip then, or follow the point if not.
window.addEventListener("resize", () => {
  if (!shown) return;
  if (shown.svg.getClientRects().length) show(shown.svg, shown.point);
  else hide();
});
// The point moves on screen when the page scrolls (focusing a chart scrolls it into view), so follow it.
window.addEventListener("scroll", () => shown && show(shown.svg, shown.point), { passive: true });
