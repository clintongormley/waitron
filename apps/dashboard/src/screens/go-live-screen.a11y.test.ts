import { afterEach, expect, it, vi } from "vitest";
import { registerIcons, type WtButton } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { GoLivePack } from "./go-live-pack.js";
import { LOST, button, packApi, press } from "./go-live-pack.test-support.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import { goLiveApi, goLiveIdle, goLivePage, noCertificate } from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

registerIcons(DASHBOARD_ICONS);
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});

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

  it(`has no accessibility violations while it runs and after it failed, in ${theme}`, async () => {
    const run = { ...goLiveIdle, status: "running", step: "waiting", remainingMs: 102_000 };
    const api = goLiveApi({ getGoLive: async () => run });
    const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", { api }, theme);
    const find = (name: string) => el.shadowRoot!.querySelector(name);
    const progress = () => find("dashboard-go-live-progress")!;
    await vi.waitFor(() =>
      expect(progress()?.shadowRoot!.querySelector("[role=timer]")).toBeTruthy(),
    );
    await expectNoA11yViolations(host);
    const failed = { code: "go_live.refused", params: { reason: "space_low", freeable: 5e6 } };
    const detail = { failed, stopped: true };
    progress().dispatchEvent(new CustomEvent("go-live-ended", { detail }));
    await vi.waitFor(() => expect(find("[data-test=back]")).not.toBeNull());
    await expectNoA11yViolations(host);
  });

  it.each([
    ["live", "live", [], []],
    ["opened again", "again", [], ["make-pack"]],
    ["saved", "live", [], ["make-pack", "download"]],
    ["not confirmed", "live", ["markRecoveryPackReceived", "getRecoveryPackStatus"], ["make-pack"]],
    ["not made", "again", ["makeRecoveryPack"], ["make-pack", "make-pack"]],
  ] as const)(
    `has no accessibility violations on the pack page: %s, in ${theme}`,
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
}

for (const theme of ["light", "dark"] as const)
  it(`offers the two times and reports a disagreement in ${theme}`, async () => {
    let offset = 0;
    const api = goLiveApi({
      getGoLivePage: async () => ({
        refusal: { code: "go_live.refused", params: { reason: "time_not_synchronised" } },
      }),
      goLiveClockChallenge: async () => ({ boxAt: Date.now() - offset, challengeId: "fresh" }),
    });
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
