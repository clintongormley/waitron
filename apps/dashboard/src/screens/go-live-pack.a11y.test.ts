import { afterEach, expect, it, vi } from "vitest";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { GoLivePack } from "./go-live-pack.js";
import { LOST, TAKEN, button, packApi, press } from "./go-live-pack.test-support.js";
import "./go-live-pack.js";

registerIcons(DASHBOARD_ICONS);
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});

const refusing = (error: unknown) => {
  const api = packApi();
  api.makeRecoveryPack.mockRejectedValue(error);
  return api;
};
const unconfirmed = () => {
  const api = packApi();
  api.markRecoveryPackReceived.mockRejectedValue(LOST);
  api.getRecoveryPackStatus.mockRejectedValue(LOST);
  return api;
};

for (const theme of ["light", "dark"] as const)
  it.each([
    ["live", "live", packApi, []],
    ["opened again", "again", packApi, []],
    ["shown", "live", packApi, ["make-pack"]],
    ["saved", "live", packApi, ["make-pack", "download"]],
    ["not confirmed", "live", unconfirmed, ["make-pack"]],
    ["not made", "again", () => refusing(LOST), ["make-pack"]],
    ["taken by a colleague", "live", () => refusing(TAKEN), ["make-pack"]],
  ] as const)(
    `has no accessibility violations: %s, in ${theme}`,
    async (_state, opened, api, presses) => {
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      const { el, host } = await mountWidget<GoLivePack>(
        "dashboard-go-live-pack",
        { api: api(), name: "Casa Delgado S.L.", opened },
        theme,
      );
      for (const name of presses) {
        await expect.poll(() => button(el, name)).not.toBeNull();
        await press(el, name);
      }
      await expect.poll(() => button(el, "make-pack")?.loading ?? false).toBe(false);
      await expectNoA11yViolations(host);
    },
  );
