import { expect, test } from "vitest";
import { readableTextColor, isHexColor } from "./category-color.js";

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = hex
      .replace("#", "")
      .match(/../g)!
      .map((h) => parseInt(h, 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
}

test("the whole RGB cube gets readable text at a coarse step", () => {
  for (let r = 0; r <= 255; r += 51)
    for (let g = 0; g <= 255; g += 51)
      for (let b = 0; b <= 255; b += 51) {
        const hex = "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("");
        expect(contrast(hex, readableTextColor(hex))).toBeGreaterThanOrEqual(4.5);
      }
});

test("isHexColor accepts #rrggbb lower case only", () => {
  expect(isHexColor("#dd9e5f")).toBe(true);
  expect(isHexColor("#DD9E5F")).toBe(false);
  expect(isHexColor("dd9e5f")).toBe(false);
  expect(isHexColor("#fff")).toBe(false);
  expect(isHexColor("")).toBe(false);
});

test("a nearly black colour gets white text", () => {
  // Channels this dark take the straight-line arm of the sRGB curve; getting that arm wrong puts
  // black text on a near-black chip, which is unreadable rather than merely suboptimal.
  for (const hex of ["#000000", "#050505", "#00040a", "#0a0a0a"]) {
    expect(readableTextColor(hex)).toBe("#ffffff");
    expect(contrast(hex, "#ffffff")).toBeGreaterThan(contrast(hex, "#000000"));
  }
});

test("picks the better of black and white even where the two contrast almost equally", () => {
  for (const hex of ["#006dfb", "#007eac"]) {
    const chosen = readableTextColor(hex);
    const rejected = chosen === "#000000" ? "#ffffff" : "#000000";
    expect(contrast(hex, chosen)).toBeGreaterThan(contrast(hex, rejected));
  }
});

test("isHexColor rejects a hex colour with anything before or after it", () => {
  expect(isHexColor("#dd9e5f;color:red")).toBe(false);
  expect(isHexColor("#dd9e5fff")).toBe(false);
  expect(isHexColor("#dd9e5f ")).toBe(false);
  expect(isHexColor("x#dd9e5f")).toBe(false);
  expect(isHexColor(" #dd9e5f")).toBe(false);
  expect(isHexColor("background:#dd9e5f")).toBe(false);
});
