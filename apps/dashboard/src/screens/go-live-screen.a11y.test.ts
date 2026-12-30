import { afterEach, expect, it, vi } from "vitest";
import { registerIcons, type WtButton } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { GoLivePack } from "./go-live-pack.js";
import { LOST, button, packApi, press } from "./go-live-pack.test-support.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import {
  goLiveApi,
  goLiveCertificate,
  goLiveIdle,
  goLivePage,
  noCertificate,
} from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

registerIcons(DASHBOARD_ICONS);
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});

const { certificate } = goLivePage;
const holding = (over: object) => ({
  ...goLivePage,
  certificate: { ...certificate, installed: { ...certificate.installed, ...over } },
});
const company = { kind: "company", legalName: "Delgado Catering S.L.", taxId: "B12345674" };

for (const theme of ["light", "dark"] as const) {
  it.each([
    ["with a certificate it can use", { ...goLivePage, stripe: true }, false],
    ["with one that ends soon", holding({ stage: "urgent", daysLeft: 9 }), false],
    ["with one in another name", holding({ nameDiffers: true, holder: company }), false],
    ["with an expired one", holding({ stage: "expired" }), false],
    ["with none", noCertificate, false],
    ["pressed without the tick", goLivePage, true],
    ["pressed with wrong letters", { ...goLivePage, letters: "BAR-2" }, true],
  ])(`has no accessibility violations %s, in ${theme}`, async (_state, page, press) => {
    const props = {
      api: goLiveApi({ getGoLivePage: async () => page }),
      certificate: goLiveCertificate(),
    };
    const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", props, theme);
    const main = () =>
      el.shadowRoot!.querySelector<WtButton>("wt-form-actions > [variant=primary]");
    await vi.waitFor(() => expect(main()).not.toBeNull());
    expect(el.shadowRoot!.querySelector("vf-go-live-certificate-row")).not.toBeNull();
    if (press) {
      main()!.click();
      await vi.waitFor(() => expect(main()!.disabled).toBe(true));
    }
    await expectNoA11yViolations(host);
  });

  it(`has no accessibility violations while it runs and after it failed, in ${theme}`, async () => {
    const run = { ...goLiveIdle, status: "running", step: "saving" };
    const api = goLiveApi({ getGoLive: async () => run });
    const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", { api }, theme);
    const find = (name: string) => el.shadowRoot!.querySelector(name);
    const progress = () => find("dashboard-go-live-progress")!;
    await vi.waitFor(() =>
      expect(progress()?.shadowRoot!.querySelector("[data-state=working]")).toBeTruthy(),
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
