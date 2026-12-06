import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { PaymentsSettingsPanel } from "./payments-settings-panel.js";
import "./payments-screen.js";

afterEach(cleanupWidgets);

for (const theme of ["light", "dark"] as const) {
  it.each([true, false])(
    `is accessible in ${theme} on a Prepare box with test accounts on: %s`,
    async (testProviders) => {
      const { host } = await mountWidget<PaymentsSettingsPanel>(
        "dashboard-payments-settings",
        {
          api: {
            getPaymentSettings: async () => ({
              tipsEnabled: true,
              testProviders,
              testProvidersAvailable: true,
              revision: 1,
            }),
          } as DashboardApi,
        },
        theme,
      );
      const providers = page.getByRole("switch", { name: "Use card providers' test accounts" });
      await (testProviders
        ? expect.element(providers).toBeChecked()
        : expect.element(providers).not.toBeChecked());
      await expectNoA11yViolations(host);
    },
  );
}
