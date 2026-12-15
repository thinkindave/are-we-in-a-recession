/** Pieces every chart shares: its sizes, font size, escaping, and the opening of the svg. */

/**
 * Each chart is drawn three times and CSS shows the one that fits, so text stays readable at any width without
 * JavaScript. `w` is the viewBox width. With the widths in Panel.astro where CSS swaps drawings (560 and 820 px), it keeps
 * chart text between 11 and 17.5 px from a 390 px phone up.
 */
export interface ChartSize {
  name: "phone" | "tablet" | "desktop";
  w: number;
}
export const PHONE: ChartSize = { name: "phone", w: 380 };
export const TABLET: ChartSize = { name: "tablet", w: 560 };
export const DESKTOP: ChartSize = { name: "desktop", w: 850 };

export const FONT = 12.5;

export function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export const n2 = (x: number) => String(Math.round(x * 100) / 100);

export function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "chart";
}

/** The opening <svg>, <title> and <desc>. Ids come from the title, so give each chart its own. */
export function svgOpen(title: string, desc: string, height: number, size: ChartSize = PHONE): string[] {
  const id = size === PHONE ? slug(title) : `${slug(title)}-${size.name}`;
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size.w} ${height}" width="100%" role="img" aria-labelledby="${titleId} ${descId}" style="display:block;overflow:visible;font-family:var(--font-body)">`,
    `<title id="${titleId}">${esc(title)}</title>`,
    `<desc id="${descId}">${esc(desc)}</desc>`,
  ];
}
