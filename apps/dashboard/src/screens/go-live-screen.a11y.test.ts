import { afterEach, expect, it, vi } from "vitest";
import { registerIcons, type WtButton } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import { goLiveApi, goLiveIdle, goLivePage, noCertificate } from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

const { certificate } = goLivePage;
const expired = {
  ...goLivePage,
  certificate: { ...certificate, installed: { ...certificate.installed, stage: "expired" } },
};

for (const theme of ["light", "dark"] as const) {
  it.each([
    ["with a certificate it can use", goLivePage, false],
    ["with an expired one", expired, false],
    ["pressed with everything empty", noCertificate, true],
  ])(`has no accessibility violations %s, in ${theme}`, async (_state, page, press) => {
    const api = goLiveApi({ getGoLivePage: async () => page });
    const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", { api }, theme);
    const button = () => el.shadowRoot!.querySelector<WtButton>("[data-test=go-live]");
    await vi.waitFor(() => expect(button()).not.toBeNull());
    if (press) {
      button()!.click();
      await vi.waitFor(() => expect(button()!.disabled).toBe(true));
    }
    await expectNoA11yViolations(host);
  });

  it(`has no accessibility violations while it runs, in ${theme}`, async () => {
    const run = { ...goLiveIdle, status: "running", step: "waiting", remainingMs: 102_000 };
    const api = goLiveApi({ getGoLive: async () => run });
    const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", { api }, theme);
    const progress = () => el.shadowRoot!.querySelector("dashboard-go-live-progress");
    await vi.waitFor(() =>
      expect(progress()?.shadowRoot!.querySelector("[role=timer]")).toBeTruthy(),
    );
    await expectNoA11yViolations(host);
  });

  it.each([undefined, true] as const)(
    `has no accessibility violations after a failed run, Preparation closed: %s, in ${theme}`,
    async (goLive) => {
      const error = { code: "go_live.refused", params: { reason: "space_low", freeable: 5e6 } };
      const api = goLiveApi({
        getGoLive: async () => ({ status: "running", shutdown: { phase: "idle" } }),
        getGoLivePage: async () => goLivePage,
      });
      const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", { api }, theme);
      const find = (name: string) => el.shadowRoot!.querySelector(name);
      await vi.waitFor(() => expect(find("dashboard-go-live-progress")).not.toBeNull());
      const detail = { failed: error, stopped: goLive === true };
      find("dashboard-go-live-progress")!.dispatchEvent(
        new CustomEvent("go-live-ended", { detail }),
      );
      await vi.waitFor(() => expect(find("[data-test=back]")).not.toBeNull());
      await expectNoA11yViolations(host);
    },
  );
}
