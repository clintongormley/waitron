import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import "./find-bill-dialog.js";
import type { FindBillPayDetail, TillFindBillDialog } from "./find-bill-dialog.js";
import {
  backFromCash,
  cashBackButton,
  cashKeypad,
  cashScreen,
  deepActive,
  cashField,
  cashFoot,
  pressCollect,
  pressCashFoot,
  pressCashKeys,
} from "../../test/cash-pay.js";

const debt: BillLookupRow = {
  workingOrderId: "collection-1",
  orderNumber: 12,
  label: "Birthday",
  partyName: "Familia Ruiz",
  tables: ["Table 4"],
  invoiceNumber: "A/12",
  openedAt: "2026-10-01T18:00:00.000Z",
  departedAt: null,
  status: "waiting_for_payment",
  stillOwed: "30.00",
};
class CollectionLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  bill = debt;
  takesCash = true;
  closes = 0;
  closedWith: unknown[] = [];
  selections = 0;
  submitted: FindBillPayDetail[] = [];
  override render() {
    return html`<till-find-bill-dialog
        .bill=${this.bill}
        .takesCash=${this.takesCash}
        .takesManualCard=${true}
        @find-bill-close=${(event: CustomEvent) => {
          this.closedWith.push(event.detail);
          this.closes++;
        }}
        @find-bill-selection=${() => this.selections++}
        @find-bill-pay=${(event: CustomEvent<FindBillPayDetail>) => this.submitted.push(event.detail)}
      ></till-find-bill-dialog
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("collection-leave-test-app", CollectionLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
async function mount(props: Partial<CollectionLeaveApp> = {}) {
  const { el: app } = await mountWidget<CollectionLeaveApp>("collection-leave-test-app", props);
  const form = app.shadowRoot!.querySelector("till-find-bill-dialog")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}
function field(form: TillFindBillDialog, name: string) {
  return form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name=${name}]`)!;
}
async function fill(form: TillFindBillDialog, name: string, value: string) {
  const control = field(form, name);
  await control.updateComplete;
  const input = control.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(input), value);
  await form.updateComplete;
  return input;
}
async function cash(form: TillFindBillDialog, keys = ["4", "0"]) {
  await pressCollect(form);
  await pressCashKeys(form, keys);
}
async function reference(form: TillFindBillDialog, value = "receipt-7") {
  click(form, "[data-card]");
  await form.updateComplete;
  return fill(form, "terminal-reference", value);
}
function click(form: TillFindBillDialog, selector: string) {
  form.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
}
async function question(app: CollectionLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
for (const route of ["Back", "Escape"]) {
  it(`collection ${route} on Cash leaves Cash without asking and never collects`, async () => {
    const { app, form } = await mount();
    await cash(form);
    expect(unload()).toBe(true);
    if (route === "Back") await backFromCash(form);
    else await userEvent.keyboard("{Escape}");
    await form.updateComplete;
    expect((await question(app)).open).toBe(false);
    expect(cashScreen(form)).toBeNull();
    expect(form.shadowRoot!.querySelector("[data-cash]")!.getAttribute("variant")).toBe("primary");
    expect(app.closes).toBe(0);
    expect(app.submitted).toEqual([]);
    expect(unload()).toBe(false);
    click(form, "[slot=cancel]");
    await expect.poll(() => app.closes).toBe(1);
    expect((await question(app)).open).toBe(false);
    expect(app.submitted).toEqual([]);
  });
}
for (const [opener, route] of [
  ["[data-cash]", "Escape"],
  ["[data-collect]", "Back"],
] as const) {
  it(`Cash opened from ${opener} takes focus to its keypad, and ${route} hands it back`, async () => {
    const { form } = await mount();
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>(opener)!);
    await form.updateComplete;
    expect(cashScreen(form)).not.toBeNull();
    await expect.poll(deepActive).toBe(cashKeypad(form));
    if (route === "Back") await userEvent.click(cashBackButton(form)!);
    else await userEvent.keyboard("{Escape}");
    await form.updateComplete;
    expect(cashScreen(form)).toBeNull();
    await expect
      .poll(deepActive)
      .toBe(form.shadowRoot!.querySelector(opener)!.shadowRoot!.querySelector("button"));
  });
}
it("Enter pressed on Collect and again once Cash is open leaves Cash open, sending nothing", async () => {
  const { app, form } = await mount();
  form.shadowRoot!.querySelector("[data-collect]")!.shadowRoot!.querySelector("button")!.focus();
  // As a held key, whose repeats start after a pause, by when Cash is drawn and has placed focus.
  await userEvent.keyboard("{Enter>}");
  await new Promise((resolve) => setTimeout(resolve, 100));
  await userEvent.keyboard("{Enter>}{/Enter}");
  await form.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(cashScreen(form)).not.toBeNull();
  expect(app.submitted).toEqual([]);
  expect(deepActive()).toBe(cashKeypad(form));
});
it("Enter on the opened Cash screen takes nothing until the cash covers the bill, then takes it", async () => {
  const { app, form } = await mount();
  await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-collect]")!);
  await new Promise((resolve) => setTimeout(resolve, 100));
  await userEvent.keyboard("{Enter}");
  await form.updateComplete;
  expect(cashScreen(form)).not.toBeNull();
  expect(app.submitted).toEqual([]);
  await userEvent.keyboard("30{Enter}");
  await expect
    .poll(() => app.submitted)
    .toEqual([
      { workingOrderId: "collection-1", tender: { method: "cash", amount: "30" }, invoiced: true },
    ]);
});
it("a Full invoice instead the unsaved question kept leaves a later Escape opening no receipt", async () => {
  const { app, form } = await mount({ bill: { ...debt, receiptSaleId: "s-9" } });
  await reference(form);
  click(form, "[data-full-invoice-instead]");
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  await userEvent.keyboard("{Escape}");
  await question(app);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(app.closedWith).toEqual([null]);
});
it("a press while the unsaved question is open keeps the first press's destination", async () => {
  const deferred = {
    bill: { workingOrderId: "collection-1", revision: 8, total: "30.00" },
    expectedEdit: null,
  } as BillLookupRow["deferred"];
  const { app, form } = await mount({ bill: { ...debt, receiptSaleId: "s-9", deferred } });
  await reference(form);
  click(form, "[data-close-deferred]");
  const q = await question(app);
  expect(q.open).toBe(true);
  click(form, "[data-close-deferred]");
  click(form, "[data-full-invoice-instead]");
  await form.updateComplete;
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(app.closedWith).toEqual([{ deferred: true }]);
});
it("collection defaults are clean, cash on Cash is dirty, and short cash collects nothing", async () => {
  const { app, form } = await mount();
  expect(unload()).toBe(false);
  await pressCollect(form);
  expect(unload()).toBe(false);
  await pressCashKeys(form, ["2", "0"]);
  expect(unload()).toBe(true);
  await pressCashFoot(form);
  expect(app.submitted).toEqual([]);
  await backFromCash(form);
  expect(unload()).toBe(false);
  click(form, "[slot=cancel]");
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("an unedited selected bill closes without warnings", async () => {
  const { app, form } = await mount();
  expect(unload()).toBe(false);
  click(form, "[slot=cancel]");
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
  expect(app.submitted).toEqual([]);
});
it("card collection keeps its reference after refusal and submits the existing exact body", async () => {
  const { app, form } = await mount();
  click(form, "[data-card]");
  await form.updateComplete;
  const input = await fill(form, "terminal-reference", "  receipt-7  ");
  click(form, "[data-collect]");
  expect(app.submitted).toEqual([
    {
      workingOrderId: "collection-1",
      tender: {
        method: "card",
        amount: "30.00",
        externalProvider: "other",
        externalRef: "receipt-7",
      },
      invoiced: true,
    },
  ]);
  expect((await question(app)).open).toBe(false);
  form.error = "sale.error";
  await form.updateComplete;
  click(form, "[slot=cancel]");
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(input.value).toBe("  receipt-7  ");
  expect(app.submitted).toHaveLength(1);
});
it("busy collection cannot go Back, change the cash, resubmit or dismiss with Escape", async () => {
  const { app, form } = await mount();
  await cash(form);
  form.busy = true;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  await backFromCash(form);
  await pressCashKeys(form, ["5"]);
  await pressCashFoot(form);
  await userEvent.keyboard("{Escape}");
  await form.updateComplete;
  expect(cashScreen(form)).not.toBeNull();
  expect(cashField(form)!.value).toBe("40");
  expect(cashFoot(form).loading).toBe(true);
  expect(app.submitted).toEqual([]);
  expect(app.closes).toBe(0);
  expect((await question(app)).open).toBe(false);
});
it("busy collection on the sheet cannot choose Cash or go Back", async () => {
  const { app, form } = await mount();
  click(form, "[data-card]");
  await form.updateComplete;
  form.busy = true;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  click(form, "[data-cash]");
  click(form, "[slot=cancel]");
  await form.updateComplete;
  expect(cashScreen(form)).toBeNull();
  expect(form.shadowRoot!.querySelector("[data-card]")!.getAttribute("variant")).toBe("primary");
  expect(app.closes).toBe(0);
  expect((await question(app)).open).toBe(false);
});
it("disconnect aborts collection Discard and reconnect protects the retained draft", async () => {
  const { app, form } = await mount();
  await reference(form);
  click(form, "[slot=cancel]");
  const q = await question(app);
  expect(q.open).toBe(true);
  const discard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  form.remove();
  await expect.poll(() => q.open).toBe(false);
  discard.click();
  expect(app.closes).toBe(0);
  expect(unload()).toBe(false);
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(field(form, "terminal-reference").value).toBe("receipt-7");
  expect(unload()).toBe(true);
});
it("successful collection close makes an outstanding Discard inert before host removal", async () => {
  const { app, form } = await mount();
  await reference(form);
  click(form, "[slot=cancel]");
  const q = await question(app);
  expect(q.open).toBe(true);
  const discard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  form.closeSaved();
  expect(unload()).toBe(false);
  await expect.poll(() => q.open).toBe(false);
  discard.click();
  expect(field(form, "terminal-reference").value).toBe("receipt-7");
  expect(app.closes).toBe(0);
  expect(app.submitted).toEqual([]);
});
it("a reverted payment method ignores dormant entry fields and returning to a bill seeds clean defaults", async () => {
  const { app, form } = await mount();
  click(form, "[data-card]");
  await form.updateComplete;
  await fill(form, "terminal-reference", "receipt-7");
  form.shadowRoot!.querySelector<HTMLElement>(".methods wt-button")!.click();
  await form.updateComplete;
  expect(unload()).toBe(false);
  await backFromCash(form);
  click(form, "[slot=cancel]");
  await expect.poll(() => app.closes).toBe(1);
  const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
  await expect.poll(() => dialog.open).toBe(false);
  const reopened = await mount();
  for (const shown of [reopened.form, form]) {
    expect(shown.shadowRoot!.querySelector("[data-cash]")!.getAttribute("variant")).toBe("primary");
    expect(cashScreen(shown)).toBeNull();
  }
  expect(unload()).toBe(false);
  expect((await question(app)).open).toBe(false);
});
it("departed collection controls cannot collect or change the retained draft", async () => {
  const { app, form } = await mount();
  const input = await reference(form);
  const collect = form.shadowRoot!.querySelector<HTMLElement>("[data-collect]")!;
  form.remove();
  collect.click();
  click(form, "[slot=cancel]");
  input.value = "receipt-8";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  expect(app.submitted).toEqual([]);
  expect(app.closes).toBe(0);
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(input.value).toBe("receipt-7");
  expect(unload()).toBe(true);
});
it("departed Cash cannot collect, and reconnect protects its cash", async () => {
  const { app, form } = await mount();
  await cash(form);
  const foot = cashFoot(form);
  form.remove();
  foot.click();
  expect(app.submitted).toEqual([]);
  expect(unload()).toBe(false);
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(cashField(form)!.value).toBe("40");
  expect(unload()).toBe(true);
});
it("starting collection invalidates an earlier Discard without losing the failed request draft", async () => {
  const { app, form } = await mount();
  await reference(form);
  click(form, "[slot=cancel]");
  const q = await question(app);
  expect(q.open).toBe(true);
  const discard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  form.busy = true;
  await form.updateComplete;
  await app.updateComplete;
  await q.updateComplete;
  expect(q.open).toBe(false);
  discard.click();
  expect(field(form, "terminal-reference").value).toBe("receipt-7");
  expect(app.closes).toBe(0);
  form.busy = false;
  form.error = "sale.error";
  await form.updateComplete;
  expect(unload()).toBe(true);
  click(form, "[slot=cancel]");
  expect((await question(app)).open).toBe(true);
  expect(app.submitted).toEqual([]);
});

it("a changed selected bill asks before replacing the cash on Cash", async () => {
  const { app, form } = await mount();
  await cash(form);
  const next = { ...debt, workingOrderId: "collection-2", stillOwed: "12.00" };
  app.bill = next;
  app.requestUpdate();
  await app.updateComplete;
  await form.updateComplete;
  const q = await question(app);
  expect(q.open).toBe(true);
  expect(cashField(form)!.value).toBe("40");
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(cashField(form)!.value).toBe("40");
  app.bill = { ...next };
  app.requestUpdate();
  await app.updateComplete;
  await form.updateComplete;
  await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => cashScreen(form)).toBeNull();
  expect(form.shadowRoot!.textContent).toContain("12.00");
  expect(unload()).toBe(false);
  expect(app.submitted).toEqual([]);
});

it("an obsolete selection cannot replace the cash draft when the bill changes as Discard is answered", async () => {
  const { app, form } = await mount();
  await cash(form);
  app.bill = { ...debt, workingOrderId: "collection-2", stillOwed: "12.00" };
  app.requestUpdate();
  await app.updateComplete;
  await form.updateComplete;
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  app.bill = debt;
  app.requestUpdate();
  await form.updateComplete;
  await expect.poll(() => q.open).toBe(false);
  expect(cashField(form)!.value).toBe("");
  expect(form.shadowRoot!.querySelector("[data-quiet-pay-amount]")!.textContent).toContain("30.00");
  expect(app.selections).toBe(1);
  expect(app.submitted).toEqual([]);
});

it("outside-card details alone protect the draft and normalized reverts are clean", async () => {
  const { form } = await mount({ takesCash: false });
  form.sumUpConnected = true;
  await form.updateComplete;
  expect(unload()).toBe(false);
  await fill(form, "externalMachine", " Spare ");
  expect(unload()).toBe(true);
  await fill(form, "externalMachine", "   ");
  expect(unload()).toBe(false);
  const providers = page
    .elementLocator(form)
    .getByRole("radiogroup", { name: t("tender.outside_source") });
  await providers.getByRole("radio", { name: t("tender.outside_other") }).click();
  await form.updateComplete;
  expect(unload()).toBe(true);
  await providers.getByRole("radio", { name: t("tender.outside_sumup") }).click();
  await form.updateComplete;
  expect(unload()).toBe(false);
});
