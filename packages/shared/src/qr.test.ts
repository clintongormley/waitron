import { createCanvas, loadImage } from "@napi-rs/canvas";
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { qrModules, qrPngDataUrl, qrSvg } from "./qr.js";

/**
 * Read the error-correction level from a matrix's format information (ISO/IEC 18004 §7.9): 15 bits
 * stored twice — once as an L-shape beside the top-left finder pattern, and again split between the
 * top-right and bottom-left finder patterns — masked with 101010000010010, whose top two bits are the
 * level (01 = L, 00 = M, 11 = Q, 10 = H) and whose last ten are a BCH check. Independent of the
 * encoder: it only reads the dark and light modules.
 */
function formatInfoLevel(m: readonly (readonly boolean[])[]): "L" | "M" | "Q" | "H" {
  const size = m.length;
  let vertical = 0;
  let horizontal = 0;
  for (let i = 0; i < 15; i++) {
    const row = i < 6 ? i : i < 8 ? i + 1 : size - 15 + i;
    const col = i < 8 ? size - 1 - i : i < 9 ? 7 : 14 - i;
    if (m[row]![8]) vertical |= 1 << i;
    if (m[8]![col]) horizontal |= 1 << i;
  }
  expect(horizontal, "the two copies of the format information agree").toBe(vertical);
  const bits = vertical ^ 0b101010000010010;
  let remainder = bits;
  for (let b = 14; b >= 10; b--) if (remainder & (1 << b)) remainder ^= 0b10100110111 << (b - 10);
  expect(remainder, "the format information's BCH check holds").toBe(0);
  return (["M", "L", "H", "Q"] as const)[bits >> 13]!;
}

const LINK =
  "https://waitron.example/connect?venue=front-room&returnTo=%2Ftable%2F12&device=handheld&source=help";

describe("qrModules", () => {
  it("returns a square matrix of the link's grid size", () => {
    const m = qrModules(LINK);
    expect(m).toHaveLength(41);
    expect(m.every((row) => row.length === 41)).toBe(true);
  });

  it("encodes at error-correction level M, read back from the format information", () => {
    expect(formatInfoLevel(qrModules(LINK))).toBe("M");
    expect(formatInfoLevel(qrModules("Waitron 30-40 mm", { version: 9 }))).toBe("M");
  });

  it("reads back levels L, Q and H from codes with explicit levels (negative controls for the reader)", () => {
    expect(formatInfoLevel(qrModules(LINK, { errorCorrectionLevel: "L" }))).toBe("L");
    expect(formatInfoLevel(qrModules(LINK, { errorCorrectionLevel: "Q" }))).toBe("Q");
    expect(formatInfoLevel(qrModules(LINK, { errorCorrectionLevel: "H" }))).toBe("H");
  });

  it("keeps rows as rows (a transposed matrix fails the format check)", () => {
    const m = qrModules(LINK);
    const transposed = m.map((row, r) => row.map((_, c) => m[c]![r]!));
    expect(() => formatInfoLevel(transposed)).toThrow();
  });

  it("preserves byte mode for raw input that looks like numeric text", () => {
    const digits = "1".repeat(32);
    expect(qrModules(digits)).toHaveLength(21);
    expect(qrModules(new TextEncoder().encode(digits))).toHaveLength(29);
  });

  it("forces the QR version when asked", () => {
    expect(qrModules("Waitron 30-40 mm", { version: 7 })).toHaveLength(45);
    expect(qrModules("Waitron 30-40 mm", { version: 9 })).toHaveLength(53);
  });
});

describe("qrSvg", () => {
  it("returns an empty string when the link is missing", () => {
    expect(qrSvg("")).toBe("");
  });

  it("draws the link as a single path with a four-square white border", async () => {
    const svg = qrSvg(LINK);
    expect(svg.match(/<path\b/g)).toHaveLength(1);
    expect(svg).toMatch(/<path[^>]*\bd="M/);

    expect(svg).toContain('viewBox="0 0 49 49"');
    const side = 49 * 8;
    const sizedSvg = svg.replace("<svg ", `<svg width="${side}" height="${side}" `);
    const image = await loadImage(Buffer.from(sizedSvg));
    const canvas = createCanvas(side, side);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    expect([...data.subarray(0, 4)]).toEqual([255, 255, 255, 255]);
    const code = jsQR(data, canvas.width, canvas.height);
    expect(code?.data).toBe(LINK);
    expect(code?.location.topLeftCorner.x).toBeCloseTo(32);
    expect(code?.location.topLeftCorner.y).toBeCloseTo(32);
  });
});

it("exports a PNG at the requested width with a four-square white border", async () => {
  const width = 392;
  const png = await qrPngDataUrl(LINK, width);
  expect(png).toMatch(/^data:image\/png;base64,/);
  const image = await loadImage(Buffer.from(png.split(",")[1]!, "base64"));
  expect(image.width).toBe(width);
  expect(image.height).toBe(width);
  const canvas = createCanvas(width, width);
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, width, width);
  expect([...data.subarray(0, 4)]).toEqual([255, 255, 255, 255]);
  // The 41-square grid plus eight squares of border makes each square eight pixels wide.
  const firstBlack = data.findIndex((channel, index) => index % 4 === 0 && channel === 0) / 4;
  expect(firstBlack).toBe(32 * width + 32);
});
