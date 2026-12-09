import { describe, expect, it } from "vitest";
import { AppError } from "@waitron/shared";
import {
  isSharedDisplay,
  profileAllows,
  validateCapabilities,
  validateInactivityTimeout,
  validateStartingScreen,
  DEFAULT_PROFILE_CAPABILITIES,
  DEFAULT_DEVICE_PROFILES,
} from "./device-profile.js";
import { FORM_FACTORS, CAPABILITY_FLAGS } from "./device-types.js";

describe("validateCapabilities", () => {
  it("accepts a valid flag array unchanged", () => {
    expect(validateCapabilities(["open-cash-drawer", "integrated-card-payment"])).toEqual([
      "open-cash-drawer",
      "integrated-card-payment",
    ]);
  });
  it("dedupes, keeping FIRST-SEEN order (exact output, not a superset)", () => {
    expect(
      validateCapabilities(["open-cash-drawer", "integrated-card-payment", "open-cash-drawer"]),
    ).toEqual(["open-cash-drawer", "integrated-card-payment"]);
  });
  it("accepts the three screen switches", () => {
    expect(validateCapabilities(["show-station", "show-expo", "show-schedule"])).toEqual([
      "show-station",
      "show-expo",
      "show-schedule",
    ]);
  });
  it("accepts an empty array", () => {
    expect(validateCapabilities([])).toEqual([]);
  });
  it("rejects a non-array", () => {
    expect(() => validateCapabilities("integrated-card-payment")).toThrow(AppError);
  });
  it("rejects an unknown flag (fail-closed) with device_profile.invalid", () => {
    try {
      validateCapabilities(["not-a-flag"]);
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe("device_profile.invalid");
      expect((e as AppError).params).toEqual({ reason: "bad_capabilities" });
    }
  });
});

describe("validateCapabilities on a shared display", () => {
  it("refuses a kitchen display a payment or drawer action", () => {
    for (const flag of [
      "take-cash",
      "integrated-card-payment",
      "hand-keyed-card-payment",
      "open-cash-drawer",
    ]) {
      try {
        validateCapabilities(["act-as-kds", flag], "kds");
        throw new Error(`accepted ${flag}`);
      } catch (e) {
        expect(e).toBeInstanceOf(AppError);
        expect((e as AppError).code).toBe("device_profile.invalid");
        expect((e as AppError).params).toEqual({ reason: "shared_display_action" });
      }
    }
  });

  it("accepts a kitchen display taking and handing over orders, and running the pass", () => {
    expect(
      validateCapabilities(["run-the-pass", "take-orders", "hand-over-orders"], "kds"),
    ).toEqual(["run-the-pass", "take-orders", "hand-over-orders"]);
  });

  it("accepts a kitchen display's prepare action and screens", () => {
    expect(validateCapabilities(["act-as-kds", "prepare-orders", "show-expo"], "kds")).toEqual([
      "act-as-kds",
      "prepare-orders",
      "show-expo",
    ]);
  });

  it("accepts the same ordering and payment actions on a named-login form factor", () => {
    expect(validateCapabilities(["take-orders", "take-cash", "open-cash-drawer"], "pos")).toEqual([
      "take-orders",
      "take-cash",
      "open-cash-drawer",
    ]);
  });
});

describe("profileAllows", () => {
  it("allows a named-login profile exactly the actions it lists", () => {
    const profile = { formFactor: "pos", capabilities: ["take-orders", "show-station"] } as const;
    expect(profileAllows(profile, "take-orders")).toBe(true);
    expect(profileAllows(profile, "prepare-orders")).toBe(false);
  });

  it("does not read a screen as permission for the action on it", () => {
    const viewOnly = {
      formFactor: "pos",
      capabilities: ["show-station", "show-expo"],
    } as const;
    expect(profileAllows(viewOnly, "prepare-orders")).toBe(false);
    expect(profileAllows(viewOnly, "hand-over-orders")).toBe(false);
  });

  it("refuses a shared display payment and drawer actions even when listed", () => {
    const stored = {
      formFactor: "kds",
      capabilities: ["take-orders", "take-cash", "open-cash-drawer", "prepare-orders"],
    } as const;
    expect(profileAllows(stored, "take-orders")).toBe(true);
    expect(profileAllows(stored, "take-cash")).toBe(false);
    expect(profileAllows(stored, "open-cash-drawer")).toBe(false);
    expect(profileAllows(stored, "prepare-orders")).toBe(true);
  });

  it("allows a shared display to take orders and hand them over when listed", () => {
    const kds = { formFactor: "kds", capabilities: ["take-orders", "hand-over-orders"] } as const;
    expect(profileAllows(kds, "take-orders")).toBe(true);
    expect(profileAllows(kds, "hand-over-orders")).toBe(true);
  });

  it("derives the shared display from the kds form factor alone", () => {
    expect(isSharedDisplay("kds")).toBe(true);
    expect(isSharedDisplay("pos")).toBe(false);
  });
});

describe("validateStartingScreen", () => {
  const caps = ["take-orders", "show-expo", "show-schedule"] as const;

  it("accepts null for the fixed home screen", () => {
    expect(validateStartingScreen(null, caps)).toBeNull();
  });

  it("accepts a navigation screen the profile shows", () => {
    expect(validateStartingScreen("show-expo", caps)).toBe("show-expo");
  });

  for (const bad of ["show-station", "take-orders", "act-as-kds", "counter", 3, ""]) {
    it(`refuses ${JSON.stringify(bad)}`, () => {
      try {
        validateStartingScreen(bad, [...caps, "act-as-kds"]);
        throw new Error("should have thrown");
      } catch (e) {
        expect(e).toBeInstanceOf(AppError);
        expect((e as AppError).params).toEqual({ reason: "bad_starting_screen" });
      }
    });
  }
});

describe("validateInactivityTimeout", () => {
  it("returns a positive integer unchanged", () => {
    expect(validateInactivityTimeout(300, "pos")).toBe(300);
    expect(validateInactivityTimeout(1, "pos")).toBe(1);
  });

  it("rejects 0 — NULL is the 'never' sentinel, so a zero timeout is not a valid value", () => {
    try {
      validateInactivityTimeout(0, "pos");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe("device_profile.invalid");
      expect((e as AppError).params).toEqual({ reason: "bad_inactivity_timeout" });
    }
  });

  it("refuses a wait on a kitchen profile and accepts Never there", () => {
    try {
      validateInactivityTimeout(1_800, "kds");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe("device_profile.invalid");
      expect((e as AppError).params).toEqual({ reason: "shared_display_timeout" });
    }
    expect(validateInactivityTimeout(null, "kds")).toBeNull();
    expect(validateInactivityTimeout(1_800, "pos")).toBe(1_800);
  });

  it("rejects a negative value with device_profile.invalid {bad_inactivity_timeout}", () => {
    try {
      validateInactivityTimeout(-5, "pos");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe("device_profile.invalid");
      expect((e as AppError).params).toEqual({ reason: "bad_inactivity_timeout" });
    }
  });

  it("rejects a non-integer value", () => {
    expect(() => validateInactivityTimeout(1.5, "pos")).toThrow(AppError);
  });
});

describe("DEFAULT_PROFILE_CAPABILITIES", () => {
  it("uses the current Counter permissions for POS defaults", () => {
    expect(
      DEFAULT_DEVICE_PROFILES.find(({ starter }) => starter === "counter")?.capabilities,
    ).toEqual(DEFAULT_PROFILE_CAPABILITIES.pos);
  });

  it("covers every form factor with only known flags", () => {
    for (const ff of FORM_FACTORS) {
      const caps = DEFAULT_PROFILE_CAPABILITIES[ff];
      expect(Array.isArray(caps)).toBe(true);
      for (const c of caps) expect(CAPABILITY_FLAGS).toContain(c);
    }
  });
  it("gives POS the reader + drawer + receipt + screen + cash defaults and the kds act-as-kds", () => {
    expect(DEFAULT_PROFILE_CAPABILITIES.pos).toEqual([
      "integrated-card-payment",
      "open-cash-drawer",
      "print-receipt",
      "show-station",
      "show-expo",
      "show-schedule",
      "take-cash",
      "take-orders",
      "hand-keyed-card-payment",
      "prepare-orders",
      "hand-over-orders",
      "run-the-pass",
      "clock-in",
      "close-deferred",
    ]);
    expect(DEFAULT_PROFILE_CAPABILITIES.kds).toEqual([
      "act-as-kds",
      "prepare-orders",
      "take-orders",
      "hand-over-orders",
    ]);
    const waiterCapabilities = [
      "take-orders",
      "take-cash",
      "integrated-card-payment",
      "hand-keyed-card-payment",
      "print-receipt",
      "prepare-orders",
      "hand-over-orders",
      "clock-in",
    ];
    expect(
      DEFAULT_DEVICE_PROFILES.find(({ starter }) => starter === "waiter")?.capabilities,
    ).toEqual(waiterCapabilities);
    expect(validateCapabilities(["take-cash"])).toEqual(["take-cash"]);
  });
});

describe("clock-in profile action", () => {
  it.each(["pos"] as const)(
    "accepts clock-in on %s without making it a starting screen",
    (formFactor) => {
      expect(validateCapabilities(["clock-in"], formFactor)).toEqual(["clock-in"]);
      expect(profileAllows({ formFactor, capabilities: ["clock-in"] }, "clock-in")).toBe(true);
      expect(() => validateStartingScreen("clock-in", ["clock-in"])).toThrowError(
        expect.objectContaining({
          code: "device_profile.invalid",
          params: { reason: "bad_starting_screen" },
        }),
      );
    },
  );

  it("refuses clock-in on a shared display even when stored directly", () => {
    expect(() => validateCapabilities(["clock-in"], "kds")).toThrowError(
      expect.objectContaining({
        code: "device_profile.invalid",
        params: { reason: "shared_display_action" },
      }),
    );
    expect(profileAllows({ formFactor: "kds", capabilities: ["clock-in"] }, "clock-in")).toBe(
      false,
    );
  });
});

describe("DEFAULT_PROFILE_CAPABILITIES and running the pass", () => {
  it("lets the default till run the pass, and gives the default kitchen display the levers but not the pass", () => {
    expect(DEFAULT_PROFILE_CAPABILITIES.pos).toContain("run-the-pass");
    expect(DEFAULT_PROFILE_CAPABILITIES.kds).toEqual([
      "act-as-kds",
      "prepare-orders",
      "take-orders",
      "hand-over-orders",
    ]);
  });
});

describe("DEFAULT_DEVICE_PROFILES", () => {
  it("seeds Counter and Waiter as marked POS starters with a 300 s timeout", () => {
    expect(
      DEFAULT_DEVICE_PROFILES.map(({ name, formFactor, starter, inactivityTimeoutSeconds }) => ({
        name,
        formFactor,
        starter: starter ?? null,
        timeout: inactivityTimeoutSeconds ?? null,
      })),
    ).toEqual([
      { name: "Counter", formFactor: "pos", starter: "counter", timeout: 300 },
      { name: "Kitchen", formFactor: "kds", starter: null, timeout: null },
      { name: "Waiter", formFactor: "pos", starter: "waiter", timeout: 300 },
    ]);
  });

  it("keeps the original permissions for each starter", () => {
    expect(DEFAULT_DEVICE_PROFILES.map((profile) => profile.capabilities)).toEqual([
      DEFAULT_PROFILE_CAPABILITIES.pos,
      DEFAULT_PROFILE_CAPABILITIES.kds,
      [
        "take-orders",
        "take-cash",
        "integrated-card-payment",
        "hand-keyed-card-payment",
        "print-receipt",
        "prepare-orders",
        "hand-over-orders",
        "clock-in",
      ],
    ]);
  });
});

describe("close-deferred profile action", () => {
  it("is in the Counter starter only, not the Waiter starter or the kitchen display", () => {
    expect(DEFAULT_PROFILE_CAPABILITIES.pos).toContain("close-deferred");
    expect(DEFAULT_PROFILE_CAPABILITIES.kds).not.toContain("close-deferred");
    expect(
      DEFAULT_DEVICE_PROFILES.find(({ starter }) => starter === "counter")?.capabilities,
    ).toContain("close-deferred");
    expect(
      DEFAULT_DEVICE_PROFILES.find(({ starter }) => starter === "waiter")?.capabilities,
    ).not.toContain("close-deferred");
  });

  it("is accepted on a till and refused on a shared display", () => {
    expect(validateCapabilities(["close-deferred"], "pos")).toEqual(["close-deferred"]);
    expect(() => validateCapabilities(["close-deferred"], "kds")).toThrow(
      expect.objectContaining({
        code: "device_profile.invalid",
        params: { reason: "shared_display_action" },
      }),
    );
    expect(
      profileAllows({ formFactor: "pos", capabilities: ["close-deferred"] }, "close-deferred"),
    ).toBe(true);
    expect(
      profileAllows({ formFactor: "kds", capabilities: ["close-deferred"] }, "close-deferred"),
    ).toBe(false);
  });
});
