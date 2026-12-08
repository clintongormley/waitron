import { describe, expect, it } from "vitest";
import { printerDetail } from "./printer-detail.js";

describe("printerDetail", () => {
  it.each([
    ["58mm", "58 mm"],
    ["80mm", "80 mm"],
    ["a4", "A4"],
    ["letter", "Letter"],
    ["receipt", "receipt paper"],
  ] as const)("names %s paper as %s", (paper, words) => {
    expect(printerDetail("en-GB", { paper })).toBe(words);
  });

  it.each([
    ["busy", "80 mm · busy"],
    ["switched_off", "80 mm · switched off"],
  ] as const)("puts the %s state after the paper", (state, words) => {
    expect(printerDetail("en-GB", { paper: "80mm", state })).toBe(words);
  });

  it("gives the state alone when the paper is not known", () => {
    expect(printerDetail("en-GB", { state: "busy" })).toBe("busy");
    expect(printerDetail("en-GB", { state: "switched_off" })).toBe("switched off");
  });

  it("gives nothing when neither is known", () => {
    expect(printerDetail("en-GB", {})).toBe("");
  });

  it("falls back to English for a language it has no words for", () => {
    expect(printerDetail("fr-FR", { paper: "receipt", state: "busy" })).toBe(
      "receipt paper · busy",
    );
  });
});
