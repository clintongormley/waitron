import { describe, expect, it } from "vitest";
import {
  CAPABILITY_FLAGS as sourceCapabilities,
  FORM_FACTORS as sourceFormFactors,
  PROFILE_ACTIONS as sourceActions,
  PROFILE_SCREENS as sourceScreens,
  NAVIGATION_SCREENS as sourceNavigation,
} from "@waitron/layouts/src/device-types.js";
import {
  DEFAULT_DEVICE_PROFILES,
  DEFAULT_PROFILE_CAPABILITIES,
  isSharedDisplay as sourceIsSharedDisplay,
  validateCapabilities,
} from "@waitron/layouts/src/device-profile.js";
import {
  CAPABILITY_FLAGS,
  PURPOSE_CAPABILITIES,
  FORM_FACTORS,
  PROFILE_ACTIONS,
  PROFILE_SCREENS,
  NAVIGATION_SCREENS,
  isSharedDisplay,
  sharedDisplayMay,
} from "./device-profile-types.js";

import { en, es } from "./i18n/strings.js";

describe("device profile browser contract", () => {
  it("preserves the server capability, form factor and navigation choices", () => {
    expect(CAPABILITY_FLAGS).toEqual(sourceCapabilities);
    expect(FORM_FACTORS).toEqual(sourceFormFactors);
    expect(PROFILE_ACTIONS).toEqual(sourceActions);
    expect(PROFILE_SCREENS).toEqual(sourceScreens);
    expect(NAVIGATION_SCREENS).toEqual(sourceNavigation);
  });

  it("starts new profiles with the server starter flags for their purpose", () => {
    const starter = (name: "counter" | "waiter") =>
      DEFAULT_DEVICE_PROFILES.find((profile) => profile.starter === name)!.capabilities;
    expect(PURPOSE_CAPABILITIES.counter).toEqual(
      starter("counter").filter(
        (flag) => flag !== "show-station" && flag !== "show-expo" && flag !== "run-the-pass",
      ),
    );
    expect(PURPOSE_CAPABILITIES.waiter).toEqual(starter("waiter"));
    expect(PURPOSE_CAPABILITIES.station).toEqual(DEFAULT_PROFILE_CAPABILITIES.kds);
    expect(PURPOSE_CAPABILITIES.pass).toEqual([
      ...DEFAULT_PROFILE_CAPABILITIES.kds,
      "run-the-pass",
    ]);
  });

  it("labels the POS form factor in English and Spanish", () => {
    expect(en["device_profiles.form_factor.pos"]).toBe("POS device");
    expect(es["device_profiles.form_factor.pos"]).toBe("Dispositivo TPV");
  });

  it("shows only the actions and screens the server admits for a shared display", () => {
    for (const formFactor of sourceFormFactors)
      expect(isSharedDisplay(formFactor), formFactor).toBe(sourceIsSharedDisplay(formFactor));
    for (const flag of sourceCapabilities) {
      let allowed = true;
      try {
        validateCapabilities([flag], "kds");
      } catch {
        allowed = false;
      }
      expect(sharedDisplayMay(flag), flag).toBe(allowed);
    }
  });
});
