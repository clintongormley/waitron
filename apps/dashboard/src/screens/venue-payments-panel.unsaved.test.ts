import { html, LitElement } from "lit";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./venue-payments-panel.js";

class VenuePaymentsLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;

  override render() {
    return html`<dashboard-venue-payments-panel .api=${this.api}></dashboard-venue-payments-panel>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("venue-payments-leave-test", VenuePaymentsLeaveApp);
afterEach(cleanupWidgets);

it("keeps an unsaved switch when the manager chooses to stay on the page", async () => {
  const { el } = await mountWidget<VenuePaymentsLeaveApp>("venue-payments-leave-test", {
    api: {
      getPaymentSettings: async () => ({
        tipsEnabled: false,
        testProviders: false,
        testProvidersAvailable: true,
        revision: 0,
      }),
    } as DashboardApi,
  });
  const tips = page.getByRole("switch", { name: "Offer tips at the till" });
  await tips.click();
  const leaving = el.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed() {},
  });
  const dialog = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => dialog.open).toBe(true);
  await dialog.updateComplete;
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  expect(await leaving).toBe("kept");
  await expect.element(tips).toBeChecked();
});

it("leaves without asking once the change is saved", async () => {
  const { el } = await mountWidget<VenuePaymentsLeaveApp>("venue-payments-leave-test", {
    api: {
      getPaymentSettings: async () => ({
        tipsEnabled: false,
        testProviders: false,
        testProvidersAvailable: false,
        revision: 1,
      }),
      savePaymentSettings: async (draft: object) => ({
        ...draft,
        testProvidersAvailable: false,
        revision: 2,
      }),
    } as unknown as DashboardApi,
  });
  await page.getByRole("switch", { name: "Offer tips at the till" }).click();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect.element(save).toBeDisabled();
  const dialog = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  const leaving = el.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed() {},
  });
  expect(await leaving).toBe("proceeded");
  expect(dialog.open).toBe(false);
});
