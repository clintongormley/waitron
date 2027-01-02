import { html, LitElement } from "lit";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./venue-payments-panel.js";

class VenuePaymentsLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;

  override render() {
    return html`<dashboard-venue-payments-panel
        .canConfigure=${true}
        .api=${this.api}
      ></dashboard-venue-payments-panel>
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
      tipSharing: async () => null,
      getPaymentSettings: async () => ({
        tipsEnabled: false,
        showTipsImmediately: false,
        tipRates: ["5", "10", "15"],
        revision: 0,
      }),
    } as DashboardApi,
  });
  const tips = page.getByRole("switch", { name: "Offer tips before paying" });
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
      tipSharing: async () => null,
      getPaymentSettings: async () => ({
        tipsEnabled: false,
        showTipsImmediately: false,
        tipRates: ["5", "10", "15"],
        revision: 1,
      }),
      savePaymentSettings: async (draft: object) => ({
        ...draft,
        revision: 2,
      }),
    } as unknown as DashboardApi,
  });
  await page.getByRole("switch", { name: "Offer tips before paying" }).click();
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

it("keeps the department edit on Escape and saves only that department", async () => {
  const saved: unknown[] = [];
  const { el } = await mountWidget<VenuePaymentsLeaveApp>("venue-payments-leave-test", {
    api: {
      getPaymentSettings: async () => ({
        tipsEnabled: false,
        showTipsImmediately: false,
        tipRates: [],
        revision: 1,
      }),
      tipSharing: async () => ({
        today: "2026-12-26",
        people: [{ id: "p", displayName: "Ana" }],
        departments: [
          { id: "c", name: "Cafe", choice: null },
          {
            id: "d",
            name: "Deli",
            choice: { method: "own", personIds: ["p"], from: "2026-12-01" },
          },
        ],
      }),
      saveTipSharing: async (edit: unknown) => {
        saved.push(edit);
        return { first: false, choice: { method: "hours", from: "2026-12-26", personIds: ["p"] } };
      },
    } as unknown as DashboardApi,
  });
  await page.getByRole("switch").click();
  await page.getByRole("button", { name: /Deli/ }).click();
  await expect.element(page.getByRole("dialog", { name: "Who gets the tips: Deli" })).toBeVisible();
  await page.getByRole("radio", { name: "Shared" }).click();
  await userEvent.keyboard("{Escape}");
  const dialog = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => dialog.open).toBe(true);
  await dialog.updateComplete;
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await page.getByRole("button", { name: "Save" }).last().click();
  await expect
    .element(page.getByRole("button", { name: /Deli.*By hours · 1 person/ }))
    .toBeVisible();
  expect(saved).toEqual([
    {
      departmentId: "d",
      original: { method: "own", personIds: ["p"], from: "2026-12-01" },
      method: "hours",
      from: "2026-12-26",
      personIds: ["p"],
    },
  ]);
  await expect.element(page.getByRole("button", { name: /Cafe.*Not chosen/ })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Save" })).toBeEnabled();
});
