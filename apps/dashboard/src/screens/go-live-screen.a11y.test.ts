import { afterEach, expect, it, vi } from "vitest";
import { registerIcons, type WtButton } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import { goLivePage, noCertificate } from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

const { certificate } = goLivePage;
const expired = {
  ...goLivePage,
  certificate: { ...certificate, installed: { ...certificate.installed, stage: "expired" } },
};

for (const theme of ["light", "dark"] as const)
  it.each([
    ["with a certificate it can use", goLivePage, false],
    ["with an expired one", expired, false],
    ["pressed with everything empty", noCertificate, true],
  ])(`has no accessibility violations %s, in ${theme}`, async (_state, page, press) => {
    const api = { getGoLivePage: async () => page } as unknown as DashboardApi;
    const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", { api }, theme);
    const button = () => el.shadowRoot!.querySelector<WtButton>("[data-test=go-live]");
    await vi.waitFor(() => expect(button()).not.toBeNull());
    if (press) {
      button()!.click();
      await vi.waitFor(() => expect(button()!.disabled).toBe(true));
    }
    await expectNoA11yViolations(host);
  });
