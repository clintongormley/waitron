import { describe, expect, it } from "vitest";
import { FLOOR_MAP_FILLS, FLOOR_MAP_OUTLINES } from "@waitron/ui";
import { FILL_OF, MAP_PRECEDENCE, type MapKind } from "./floor-look.js";
import { KEY_BORDERS, KEY_COLOURS } from "./floor-key.js";

// `fillOf` paints these kinds' tables from its fallbacks rather than from FILL_OF.
const FALLBACK_FILLS: Partial<Record<MapKind, string>> = { reserved: "reserved", free: "free" };

describe("the floor key's list", () => {
  it("has one Colours row for every fill the map draws, except the plain one", () => {
    const fills = KEY_COLOURS.map(({ fill }) => fill);
    expect(new Set(fills).size).toBe(fills.length);
    expect([...fills].sort()).toEqual(FLOOR_MAP_FILLS.filter((fill) => fill !== "plain").sort());
  });

  // A table with no party that is neither free nor reserved is drawn plain: it needs clearing or
  // moving, so the key shows the plain fill only under that border, as the map shows it.
  it("draws the plain fill only under the clearing border", () => {
    expect(
      KEY_BORDERS.filter(({ fill }) => fill === "plain").map(({ outline }) => outline),
    ).toEqual(["clearing"]);
  });

  it("has one Borders row for every outline the map draws", () => {
    const outlines = KEY_BORDERS.map(({ outline }) => outline);
    expect(new Set(outlines).size).toBe(outlines.length);
    expect([...outlines].sort()).toEqual([...FLOOR_MAP_OUTLINES].sort());
  });

  it("names every kind under the Colours row of the fill the map paints it", () => {
    for (const [kind, fill] of Object.entries(FILL_OF))
      expect(KEY_COLOURS.find((row) => row.fill === fill)?.kinds, kind).toContain(kind);
    for (const row of KEY_COLOURS)
      for (const kind of row.kinds)
        expect(FILL_OF[kind] ?? FALLBACK_FILLS[kind], kind).toBe(row.fill);
  });

  it("names every kind the map draws once, under a colour or a border", () => {
    const named = [...KEY_COLOURS, ...KEY_BORDERS].flatMap(({ kinds }) => kinds);
    expect(new Set(named).size).toBe(named.length);
    expect([...named].sort()).toEqual([...MAP_PRECEDENCE].sort());
  });
});
