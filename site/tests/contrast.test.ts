import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../src/styles/tokens.css"), "utf-8");
const token = (name: string): string => {
  const hit = new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(css);
  if (!hit) throw new Error(`token --${name} not found`);
  return hit[1]!;
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string): number => {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

// Every text-on-background pair the top of the page uses.
const PAIRS: [string, string, string][] = [
  ["ink", "ground", "body text"],
  ["ink", "sand", "headline on the hero"],
  ["text-secondary", "ground", "secondary text"],
  ["text-secondary", "sand", "hero lines"],
  ["muted", "ground", "data lines"],
  ["muted", "verdict-yes-tint", "data lines on a YES card"],
  ["verdict-no", "ground", "NO"],
  ["verdict-yes", "verdict-yes-tint", "YES"],
  ["verdict-yes", "ground", "YES"],
  ["forecast", "ground", "Warning"],
  ["data", "ground", "links"],
  ["data", "verdict-yes-tint", "links on a YES card"],
  ["measure-technical-fg", "measure-technical-bg", "technical header"],
  ["measure-per-capita-fg", "measure-per-capita-bg", "per-capita header"],
  ["measure-sahm-fg", "measure-sahm-bg", "Sahm header"],
  ["measure-jobs-hiring-fg", "measure-jobs-hiring-bg", "jobs chip"],
];

describe("token contrast", () => {
  for (const [fg, bg, use] of PAIRS) {
    it(`${fg} on ${bg} (${use}) is at least 4.5:1`, () => {
      expect(ratio(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
    });
  }
});

// Method, changelog and footer text.
describe("method, changelog and footer contrast", () => {
  for (const [fg, bg, what] of [["text-secondary", "sand", "method text"], ["ink", "sand", "method headings"], ["muted", "ground", "changelog dates"], ["footer-text", "footer", "footer"], ["verdict-no", "sand", "NO on the share image"], ["verdict-yes", "sand", "YES on the share image"]] as const) {
    it(`${what} is at least 4.5:1`, () => expect(ratio(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5));
  }
});
