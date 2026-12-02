import { describe, expect, it } from "vitest";
import type { CapabilityFlag, WireFormFactor } from "./layout.js";
import { kindOfFormFactor, presentationOf } from "./layout.js";

describe("device capability mirror", () => {
  it("carries clock-in as a profile capability", () => {
    const action: CapabilityFlag = "clock-in";
    expect(action).toBe("clock-in");
  });
});

describe("kindOfFormFactor mirror", () => {
  it("maps each known form factor to its device kind", () => {
    expect(kindOfFormFactor("pos")).toBe("pos");
    expect(kindOfFormFactor("kds")).toBe("kds_station");
  });

  it.each(["till", "phone-portrait", "tablet-landscape"])(
    "treats the retired %s wire value as unknown",
    (value) => expect(kindOfFormFactor(value)).toBeUndefined(),
  );

  it("returns undefined for an unknown form factor (graceful widening)", () => {
    expect(kindOfFormFactor("hologram")).toBeUndefined();
  });
});

describe("POS presentation", () => {
  it("keeps an unrecognised wire value on the ordinary wide sign-in presentation", () => {
    const retiredWireValue = "phone-portrait" as WireFormFactor;
    expect(presentationOf(retiredWireValue, true)).toBe("till");
  });

  it.each([
    [true, "phone-portrait"],
    [false, "till"],
  ] as const)("derives the presentation when small screen is %s", (smallScreen, want) => {
    expect(presentationOf("pos", smallScreen)).toBe(want);
  });
});
