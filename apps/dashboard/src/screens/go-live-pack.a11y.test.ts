import { afterEach, expect, it, vi } from "vitest";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { GoLivePack } from "./go-live-pack.js";
import { LOST, button, packApi, press } from "./go-live-pack.test-support.js";
import "./go-live-pack.js";

registerIcons(DASHBOARD_ICONS);
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});

for (const theme of ["light", "dark"] as const)
  it.each([
    ["live", "live", [], []],
    ["opened again", "again", [], ["make-pack"]],
    ["saved", "live", [], ["make-pack", "download"]],
    ["not confirmed", "live", ["markRecoveryPackReceived", "getRecoveryPackStatus"], ["make-pack"]],
    ["not made", "again", ["makeRecoveryPack"], ["make-pack", "make-pack"]],
  ] as const)(
    `has no accessibility violations: %s, in ${theme}`,
    async (_state, opened, failing, presses) => {
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      const api = packApi();
      for (const call of failing) api[call].mockRejectedValue(LOST);
      const props = { api, name: "Casa Delgado S.L.", opened };
      const { el, host } = await mountWidget<GoLivePack>("dashboard-go-live-pack", props, theme);
      for (const name of presses) {
        await expect.poll(() => button(el, name)).not.toBeNull();
        await press(el, name);
      }
      await expect.poll(() => button(el, "make-pack")?.loading ?? false).toBe(false);
      await expectNoA11yViolations(host);
    },
  );
