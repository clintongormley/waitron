import { LitElement, html } from "lit";
import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController, type WtButton, type WtCombobox } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { VenueDefaults } from "../api/venue-api.js";
import { mountWidget, cleanupWidgets } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import {
  editReceipt,
  receiptApi,
  receiptField,
  receiptSave,
  clickReceiptSave,
  deferred,
  receiptRoot,
} from "../testing/department-receipt-editor-fixture.js";
import "./venue-defaults-panel.js";
import "./department-receipt-editor.js";

class ReceiptBoundaryHost extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-venue-defaults-panel .api=${this.api}></dashboard-venue-defaults-panel>
      <dashboard-department-receipt-editor .api=${this.api}></dashboard-department-receipt-editor>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("receipt-boundary-test-host", ReceiptBoundaryHost);
type Card = HTMLElementTagNameMap["dashboard-venue-defaults-panel"];
const stored: VenueDefaults = {
  defaultTakeawayVatRate: "10.00",
  takeawayVat: true,
  vatRates: ["0.00", "4.00", "10.00", "21.00"],
};
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
const vatField = (card: Card) =>
  card.shadowRoot!.querySelector<WtCombobox>("wt-combobox[name=defaultTakeawayVatRate]");
const cardSave = (card: Card) => card.shadowRoot!.querySelector<WtButton>("[data-test=save]");
async function pick(card: Card, language: string) {
  vatField(card)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: language }, bubbles: true, composed: true }),
  );
  await card.updateComplete;
}
async function clickSave(card: Card) {
  await cardSave(card)!.updateComplete;
  await userEvent.click(page.elementLocator(cardSave(card)!.shadowRoot!.querySelector("button")!));
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
async function mount() {
  const receipt = receiptApi();
  const vatWrite = deferred<void>();
  const vatWrites: Partial<VenueDefaults>[] = [];
  let vatReadCount = 0;
  const api = Object.assign(receipt, {
    getVenueDefaults: async () => {
      vatReadCount++;
      return structuredClone(stored);
    },
    putVenueDefaults: async (changes: Partial<VenueDefaults>) => {
      vatWrites.push(changes);
      await vatWrite.promise;
      return { ...stored, ...changes };
    },
  });
  const { el: app } = await mountWidget<ReceiptBoundaryHost>("receipt-boundary-test-host", {
    api: api as unknown as DashboardApi,
  });
  const language = app.shadowRoot!.querySelector("dashboard-venue-defaults-panel")!;
  const el = app.shadowRoot!.querySelector("dashboard-department-receipt-editor")!;
  await expect.poll(() => language.shadowRoot!.querySelector("[data-test=edit]")).toBeTruthy();
  language.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
  await expect.poll(() => vatField(language)).toBeTruthy();
  async function openReceipt() {
    el.subject = { id: "bar", name: "Bar" };
    await expect.poll(() => receiptRoot(el).querySelector("[name=email]")).toBeTruthy();
  }
  return {
    app,
    language,
    el,
    receipt,
    vatWrite,
    vatWrites,
    openReceipt,
    vatReadCount: () => vatReadCount,
  };
}
it.each(["success", "refusal"] as const)(
  "a Defaults %s settles only its draft while a separate receipt is edited",
  async (answer) => {
    const { language, el, receipt, vatWrite, vatWrites, openReceipt } = await mount();
    await pick(language, "4.00");
    await clickSave(language);
    await openReceipt();
    await editReceipt(el, "email", "bar@example.com");
    if (answer === "success") vatWrite.resolve();
    else vatWrite.reject({ code: "product.invalid", params: { field: "defaultTakeawayVatRate" } });
    if (answer === "success")
      await expect.poll(() => language.shadowRoot!.querySelector("[data-test=edit]")).toBeTruthy();
    else await expect.poll(() => cardSave(language)?.loading).toBe(false);
    expect(receiptField(el, "email").value).toBe("bar@example.com");
    expect(receiptSave(el).disabled).toBe(false);
    expect(unload()).toBe(true);
    expect(vatWrites).toEqual([{ defaultTakeawayVatRate: "4.00" }]);
    expect(receipt.putDepartmentReceipt).not.toHaveBeenCalled();
    await editReceipt(el, "email", "");
    expect(unload()).toBe(answer === "refusal");
  },
);
it("a receipt save commits only its authored draft and leaves a staged Defaults draft protected", async () => {
  const { language, el, receipt, vatWrites, openReceipt } = await mount();
  await pick(language, "4.00");
  await openReceipt();
  await editReceipt(el, "email", "bar@example.com");
  const saved = new Promise((resolve) =>
    el.addEventListener("department-receipt-saved", resolve, { once: true }),
  );
  await clickReceiptSave(el);
  await saved;
  expect(receipt.putDepartmentReceipt).toHaveBeenCalledTimes(1);
  expect(vatWrites).toEqual([]);
  expect(unload()).toBe(true);
  await pick(language, "10.00");
  expect(unload()).toBe(false);
});
it("a successful Defaults write retires an old leave choice without cleaning a receipt draft", async () => {
  const { app, language, el, vatWrite, openReceipt } = await mount();
  await pick(language, "4.00");
  await clickSave(language);
  await openReceipt();
  await editReceipt(el, "email", "bar@example.com");
  let left = false;
  const pending = app.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed() {
      left = true;
    },
  });
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  await question.updateComplete;
  const stale = question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  vatWrite.resolve();
  expect(await pending).toBe("stale");
  stale.click();
  await el.updateComplete;
  expect(left).toBe(false);
  expect(receiptField(el, "email").value).toBe("bar@example.com");
  expect(unload()).toBe(true);
  await editReceipt(el, "email", "");
  expect(unload()).toBe(false);
});
it("an unchanged receipt read keeps the outstanding Defaults leave choice current", async () => {
  const { app, language, receipt, openReceipt } = await mount();
  await pick(language, "4.00");
  await openReceipt();
  const pending = app.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed() {},
  });
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  receipt.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(() => receipt.getDepartmentReceipt.mock.calls.length).toBe(2);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(question.open).toBe(true);
  await question.updateComplete;
  await userEvent.click(
    page.elementLocator(question.shadowRoot!.querySelector("[data-choice=keep]")!),
  );
  expect(await pending).toBe("kept");
  expect(vatField(language)!.value).toBe("4.00");
  expect(language.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});

it("an unchanged Defaults read leaves an outstanding receipt leave choice current", async () => {
  const { app, el, receipt, openReceipt, vatReadCount } = await mount();
  await openReceipt();
  await editReceipt(el, "email", "bar@example.com");
  const pending = app.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed() {},
  });
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  receipt.liveData.invalidate([{ type: "settings.business_day" }]);
  await expect.poll(vatReadCount).toBe(2);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(question.open).toBe(true);
  await question.updateComplete;
  await userEvent.click(
    page.elementLocator(question.shadowRoot!.querySelector("[data-choice=keep]")!),
  );
  expect(await pending).toBe("kept");
  expect(receiptField(el, "email").value).toBe("bar@example.com");
  expect(unload()).toBe(true);
});
