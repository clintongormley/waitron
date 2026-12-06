import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { VenuePaymentsPanel } from "./venue-payments-panel.js";
import "./venue-payments-panel.js";

afterEach(cleanupWidgets);

for (const theme of ["light", "dark"] as const) {
  it.each([true, false])(`is accessible in ${theme} with tips on: %s`, async (tipsEnabled) => {
    const { host } = await mountWidget<VenuePaymentsPanel>(
      "dashboard-venue-payments-panel",
      {
        api: {
          getPaymentSettings: async () => ({
            tipsEnabled,
            testProviders: false,
            testProvidersAvailable: false,
            revision: 1,
          }),
        } as DashboardApi,
      },
      theme,
    );
    const tips = page.getByRole("switch", { name: "Offer tips at the till" });
    await (tipsEnabled
      ? expect.element(tips).toBeChecked()
      : expect.element(tips).not.toBeChecked());
    await expectNoA11yViolations(host);
  });
}
