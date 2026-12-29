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

for (const theme of ["light", "dark"] as const)
  it(`offers the two times and reports a disagreement in ${theme}`, async () => {
    let offset = 0;
    const api = {
      getGoLivePage: async () => ({
        refusal: { code: "go_live.refused", params: { reason: "time_not_synchronised" } },
      }),
      goLiveClockChallenge: async () => ({ boxAt: Date.now() - offset, challengeId: "fresh" }),
    } as unknown as DashboardApi;
    const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", { api }, theme);
    const press = () => el.shadowRoot!.querySelector<WtButton>('wt-button[variant="primary"]');
    await vi.waitFor(() => expect(press()).not.toBeNull());
    press()!.click();
    const times = () => el.shadowRoot!.querySelectorAll("strong");
    await vi.waitFor(() => expect(times()).toHaveLength(2));
    await expectNoA11yViolations(host);
    offset = 31_000;
    press()!.click();
    await vi.waitFor(() => expect(times()[0]!.textContent).not.toBe(times()[1]!.textContent));
    await expectNoA11yViolations(host);
  });
