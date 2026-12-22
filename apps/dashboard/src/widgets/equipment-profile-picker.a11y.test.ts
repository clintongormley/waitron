import { t } from "../i18n/t.js";
import { afterEach, expect, it } from "vitest";
import { codeMessage } from "../i18n/codes.js";
import type {
  EquipmentProfileAssignment,
  EquipmentProfilePicker,
} from "./equipment-profile-picker.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./equipment-profile-picker.js";

afterEach(cleanupWidgets);

const loads: Record<string, EquipmentProfileAssignment["load"]> = {
  loaded: async () => [
    { id: "waiter", name: "Waiter", eligible: true },
    { id: "deli", name: "Deli till", eligible: true },
  ],
  "a greyed profile": async () => [
    { id: "waiter", name: "Waiter", eligible: true },
    { id: "kitchen", name: "Kitchen", eligible: false },
  ],
  "failed load": () => Promise.reject({ code: "management.request_invalid" }),
};

const cases = (["light", "dark"] as const).flatMap((theme) =>
  Object.keys(loads).map((state) => ({ theme, state })),
);

it.each(cases)(
  "the paired reader's step has no axe violations: $state, $theme",
  async ({ theme, state }) => {
    const { el } = await mountWidget<EquipmentProfilePicker>(
      "dashboard-equipment-profile-picker",
      {
        assignment: {
          kind: "reader",
          name: "Terrace Solo",
          selectEligible: true,
          load: loads[state]!,
          save: async () => {},
        },
      },
      theme,
    );
    const root = el.shadowRoot!;
    await expect
      .poll(() =>
        state === "failed load"
          ? root.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim()
          : root.querySelectorAll("input").length,
      )
      .toBe(
        state === "failed load"
          ? `${t("device_profiles.load_failed")} ${codeMessage("management.request_invalid")}`
          : 2,
      );
    const dialog = root.querySelector("wt-dialog")!;
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    await expectNoA11yViolations(el);
  },
);
