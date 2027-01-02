import { describe, expect, it } from "vitest";
import {
  mayTakeOver,
  equipmentRole,
  checkEquipmentPick,
  equipmentChanges,
} from "./equipment-takeover.js";

describe("mayTakeOver", () => {
  it.each([
    ["scan", undefined, true],
    ["scan", false, true],
    ["list", true, true],
    ["list", false, false],
    ["list", undefined, false],
    ["manage", true, false],
    ["manage", undefined, false],
  ] as const)("via %s with takeOver %s answers %s", (via, takeOver, expected) => {
    expect(mayTakeOver(via, takeOver)).toBe(expected);
  });
});

describe("equipment held by a device", () => {
  const holders = new Map([
    ["mine", "phone"],
    ["theirs", "till"],
  ]);
  const role = (chosenId: string | null, defaultId: string | null) =>
    equipmentRole(
      "phone",
      chosenId,
      defaultId,
      (id) => holders.get(id) ?? null,
      (id) => id !== "fixed",
    );

  it("does not fall back to a held default when the choice cannot be used", () => {
    expect(role("theirs", "mine")).toEqual({
      chosenId: "theirs",
      chosenHolderDeviceId: "till",
      defaultId: "mine",
      defaultHolderDeviceId: "phone",
      resolvedId: null,
    });
    expect(role("free", "mine").resolvedId).toBeNull();
    expect(role(null, "mine").resolvedId).toBe("mine");
    expect(role("fixed", "mine").resolvedId).toBe("fixed");
    expect(role(null, null).resolvedId).toBeNull();
  });

  it("refuses an unavailable or unlisted pick even on a scan", () => {
    const scan = { deviceId: "phone", via: "scan" } as const;
    expect(checkEquipmentPick(scan, false, { holderDeviceId: null })).toEqual({
      ok: false,
      refusal: "not_permitted",
    });
    expect(checkEquipmentPick(scan, true, undefined)).toEqual({
      ok: false,
      refusal: "not_permitted",
    });
  });

  it("names the previous holder only for a permitted takeover", () => {
    const pick = { deviceId: "phone", via: "list" } as const;
    const held = { holderDeviceId: "till" };
    expect(checkEquipmentPick(pick, true, held)).toEqual({
      ok: false,
      refusal: "held",
      holderDeviceId: "till",
    });
    expect(checkEquipmentPick({ ...pick, takeOver: true }, true, held)).toEqual({
      ok: true,
      previousHolderDeviceId: "till",
    });
    for (const holderDeviceId of [null, "phone"]) {
      expect(checkEquipmentPick(pick, true, { holderDeviceId })).toEqual({
        ok: true,
        previousHolderDeviceId: null,
      });
    }
  });

  const settle = (
    choice: string | null,
    fallback: string | null,
    acquire = true,
    busyId: string | null = null,
  ) =>
    equipmentChanges(
      "phone",
      role(choice, fallback),
      acquire,
      (id) => id !== "fixed",
      (id) => id !== busyId,
    );

  it("keeps the choice unless acquiring and it belongs to someone else or is busy", () => {
    expect(settle("mine", "free")).toEqual({ clear: false, keep: "mine", take: null });
    expect(settle("free", "mine")).toEqual({ clear: false, keep: "free", take: "free" });
    expect(settle("fixed", "free")).toEqual({ clear: false, keep: "fixed", take: null });
    expect(settle("theirs", "free")).toEqual({ clear: true, keep: "free", take: "free" });
    expect(settle("busy", "free", true, "busy")).toEqual({
      clear: true,
      keep: "free",
      take: "free",
    });
    expect(settle("busy", "busy", true, "busy")).toEqual({ clear: true, keep: "busy", take: null });
  });

  it("never acquires a replacement for the previous holder", () => {
    expect(settle(null, "free", false)).toEqual({ clear: false, keep: "free", take: null });
    expect(settle("theirs", "free", false)).toEqual({ clear: false, keep: "theirs", take: null });
  });

  it("leaves a held default alone and releases everything when there is no default or choice", () => {
    expect(settle(null, "theirs")).toEqual({ clear: false, keep: "theirs", take: null });
    expect(settle(null, null)).toEqual({ clear: false, keep: null, take: null });
  });
});
