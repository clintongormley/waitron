import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { state } from "lit/decorators.js";
import { LeaveController, type WtStepSheetDismissReason } from "@waitron/ui";
import { cleanupWidgets, mountWidget, segmentedButton } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { AdjustmentReason, BillPaymentView } from "../api/payments-api.js";
import type { RefundAsk } from "../state/bill-payment.js";
import "./bill-refund-dialog.js";
import type { TillBillRefundDialog } from "./bill-refund-dialog.js";

const payment: BillPaymentView = {
  id: "pay-1",
  submissionId: "sub-1",
  kind: "contribution",
  shareOf: null,
  method: "cash",
  entry: null,
  applied: "50.00",
  tip: "5.00",
  tendered: "55.00",
  change: "0.00",
  state: "received",
  createdAt: "2026-09-30T20:00:00.000Z",
  receivedAt: "2026-09-30T20:00:00.000Z",
  refunds: [],
};
const noTip: BillPaymentView = { ...payment, tip: "0.00" };
const reasons = ["Charged twice", "Too much", "Other"].map(
  (name) =>
    ({
      id: name,
      name,
      kind: "void",
      actions: ["cancel"],
      noteRequired: name === "Other",
      maxPercentBp: null,
      maxAmount: null,
    }) as AdjustmentReason,
);
class RefundLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  suggested: string | null = null;
  payment = payment;
  overpaid = false;
  @state() private opened = false;
  closes = 0;
  focusAtClose: Element | null = null;
  submitted: RefundAsk[] = [];
  override render() {
    return html` ${
      this.overpaid
        ? html`<button
            @click=${() => {
              this.opened = true;
            }}
          >
            Refund
          </button>`
        : null
    }
    ${
      !this.overpaid || this.opened
        ? html`<till-bill-refund-dialog
            .payment=${this.payment}
            .takesCash=${true}
            .suggested=${this.suggested}
            .overpaid=${this.overpaid ? { excess: "10.00", bill: "Bill 1", payments: [this.payment] } : undefined}
            .reasons=${reasons}
            @bill-refund-close=${() => {
              this.closes++;
              this.focusAtClose = this.shadowRoot!.activeElement;
            }}
            @bill-refund-continue=${(event: CustomEvent<RefundAsk>) => this.submitted.push(event.detail)}
          ></till-bill-refund-dialog>`
        : null
    }
    ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("refund-leave-test-app", RefundLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
async function mount(suggested: string | null = null, paid = payment) {
  const { el: app } = await mountWidget<RefundLeaveApp>("refund-leave-test-app", {
    suggested,
    payment: paid,
  });
  const form = app.shadowRoot!.querySelector("till-bill-refund-dialog")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}
async function fill(form: TillBillRefundDialog, name: string, value: string) {
  const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `[name=${name}]`,
  )!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(input), value);
  await form.updateComplete;
  return input;
}
async function choose(form: TillBillRefundDialog, id: string) {
  form
    .shadowRoot!.querySelector("wt-combobox[name=reason]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: id }, bubbles: true, composed: true }),
    );
  await form.updateComplete;
}
async function pick(form: TillBillRefundDialog, part: "bill" | "tip") {
  segmentedButton(form.shadowRoot!, "wt-segmented-control[name=part]", part)!.click();
  await form.updateComplete;
}
function cancel(form: TillBillRefundDialog) {
  form.shadowRoot!.querySelector<HTMLElement>("[data-refund-close]")!.click();
}
async function question(app: RefundLeaveApp) {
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
async function openOverpaid() {
  const { el: app } = await mountWidget<RefundLeaveApp>("refund-leave-test-app", {
    overpaid: true,
    suggested: "10.00",
  });
  const opener = app.shadowRoot!.querySelector("button")!;
  await userEvent.click(page.elementLocator(opener));
  await app.updateComplete;
  const form = app.shadowRoot!.querySelector("till-bill-refund-dialog")!;
  await form.updateComplete;
  const sheet = form.shadowRoot!.querySelector("wt-step-sheet");
  expect(sheet).not.toBeNull();
  await sheet!.updateComplete;
  const dismiss = (reason: WtStepSheetDismissReason) => {
    sheet!.dispatchEvent(
      new CustomEvent("wt-step-sheet-dismiss", {
        detail: { reason },
        bubbles: true,
        composed: true,
      }),
    );
  };
  return { app, form, opener, sheet: sheet!, dismiss };
}

it.each(["swipe", "backdrop"] as const)(
  "overpaid dismissal by %s keeps an edited refund until staff discard it",
  async (reason) => {
    const { app, form, opener, sheet, dismiss } = await openOverpaid();
    await fill(form, "amount", "9.00");
    dismiss(reason);
    const q = await question(app);
    expect(q.open).toBe(true);
    expect(app.closes).toBe(0);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => app.closes).toBe(1);
    expect(sheet.open).toBe(false);
    expect(app.focusAtClose).toBe(opener);
    expect(app.submitted).toEqual([]);
  },
);

it.each(["close", "cancel"] as const)(
  "overpaid dismissal by %s discards the edited refund once and returns focus",
  async (reason) => {
    const { app, form, opener, sheet, dismiss } = await openOverpaid();
    const input = await fill(form, "amount", "9.00");
    expect(unload()).toBe(true);
    if (reason === "cancel") cancel(form);
    else dismiss(reason);
    await expect.poll(() => app.closes).toBe(1);
    expect(input.value).toBe("10.00");
    expect(sheet.open).toBe(false);
    expect(app.focusAtClose).toBe(opener);
    expect((await question(app)).open).toBe(false);
    expect(app.submitted).toEqual([]);
  },
);

it("overpaid dismissal ignores incidental gestures at the terminal and respects busy", async () => {
  const { app, form, opener, sheet, dismiss } = await openOverpaid();
  form.terminal = true;
  await form.updateComplete;
  dismiss("backdrop");
  dismiss("swipe");
  form.busy = true;
  await form.updateComplete;
  dismiss("escape");
  await sheet.updateComplete;
  expect(sheet.open).toBe(true);
  expect(app.closes).toBe(0);
  expect((await question(app)).open).toBe(false);
  form.busy = false;
  await form.updateComplete;
  dismiss("escape");
  await expect.poll(() => app.closes).toBe(1);
  expect(app.focusAtClose).toBe(opener);
});

it("closing a saved overpaid refund returns focus without starting the draft question", async () => {
  const { app, form, opener, sheet } = await openOverpaid();
  await fill(form, "amount", "9.00");
  expect(unload()).toBe(true);
  await form.closeSaved();
  expect(sheet.open).toBe(false);
  expect(app.shadowRoot!.activeElement).toBe(opener);
  expect(unload()).toBe(false);
  expect((await question(app)).open).toBe(false);
  expect(app.closes).toBe(0);
});

for (const action of ["Escape"]) {
  it(`refund ${action} retains amount and reason until Discard without issuing a refund`, async () => {
    const { app, form } = await mount();
    await pick(form, "bill");
    await fill(form, "amount", "12.50");
    await choose(form, "Other");
    const input = await fill(form, "note", "  Charged twice  ");
    await userEvent.keyboard("{Escape}");
    const q = await question(app);
    expect(q.open).toBe(true);
    expect(app.closes).toBe(0);
    expect(app.submitted).toEqual([]);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => q.open).toBe(false);
    expect(input.value).toBe("  Charged twice  ");
    expect((input.getRootNode() as ShadowRoot).activeElement).toBe(input);
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        "wt-price-input[name=amount]",
      )!.value,
    ).toBe("12.50");
    await userEvent.keyboard("{Escape}");
    await question(app);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => app.closes).toBe(1);
    await form.updateComplete;
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>("[name=amount]")!
        .value,
    ).toBe("");
    expect(form.shadowRoot!.querySelector("wt-segmented-control")!.value).toBe("");
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=reason]")!.value,
    ).toBe("");
    expect(app.submitted).toEqual([]);
    expect(unload()).toBe(false);
  });
}
it("draws the note 8 px under the only way, and counts it as unsaved", async () => {
  const { form } = await mount();
  form.payment = { ...payment, id: "booking", method: "booking_advance" };
  form.takesCash = false;
  await form.updateComplete;
  expect(unload()).toBe(false);
  const note = form.shadowRoot!.querySelector("[name=outside-note]")!;
  const way = note.previousElementSibling!.getBoundingClientRect();
  expect(note.getBoundingClientRect().top - way.bottom).toBe(8);
  await fill(form, "outside-note", "Transfer");
  expect(unload()).toBe(true);
});

it("counts a chosen part alone as unsaved, and keeps it through Escape and the terminal step", async () => {
  const { app, form } = await mount();
  const chosen = () => form.shadowRoot!.querySelector("wt-segmented-control")!.value;
  expect(unload()).toBe(false);
  await pick(form, "tip");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(chosen()).toBe("tip");
  for (const terminal of [true, false]) {
    form.terminal = terminal;
    await form.updateComplete;
  }
  expect(chosen()).toBe("tip");
  expect(app.closes).toBe(0);
});

it("an untouched or reverted refund closes directly", async () => {
  const { app, form } = await mount(null, noTip);
  await choose(form, "Too much");
  expect(unload()).toBe(true);
  await fill(form, "amount", "10.00");
  expect(unload()).toBe(true);
  await fill(form, "amount", "50.00");
  await choose(form, "");
  expect(unload()).toBe(false);
  cancel(form);
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("suggested refund defaults are clean and normalized amount reverts are clean", async () => {
  const { app, form } = await mount("12.50", noTip);
  expect(unload()).toBe(false);
  await fill(form, "amount", "15.00");
  expect(unload()).toBe(true);
  await fill(form, "amount", "12.5");
  expect(unload()).toBe(false);
  cancel(form);
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("invalid refund input remains protected and submission keeps the exact request body", async () => {
  const { app, form } = await mount();
  await pick(form, "bill");
  await fill(form, "amount", "invalid");
  await choose(form, "Too much");
  form.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
  await form.updateComplete;
  expect(app.submitted).toEqual([]);
  expect(unload()).toBe(true);
  await fill(form, "amount", "12.50");
  await choose(form, "Charged twice");
  form.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
  expect(app.submitted).toEqual([
    { appliedAmount: "12.50", tipAmount: "0.00", reason: "Charged twice" },
  ]);
  expect((await question(app)).open).toBe(false);
  form.refusal = { code: "network" };
  await form.updateComplete;
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
});
it("busy refund entry cannot dismiss, resubmit or ask on Escape", async () => {
  const { app, form } = await mount();
  await choose(form, "Too much");
  form.busy = true;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  cancel(form);
  form.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
  await userEvent.keyboard("{Escape}");
  expect(app.submitted).toEqual([]);
  expect(app.closes).toBe(0);
  expect((await question(app)).open).toBe(false);
});
it("disconnect aborts a refund question and reconnect retains the original baseline", async () => {
  const { app, form } = await mount();
  await choose(form, "Too much");
  await userEvent.keyboard("{Escape}");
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
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=reason]")!.value,
  ).toBe("Too much");
  expect(unload()).toBe(true);
});
it("an untouched refund closes without a question or request and ignores delayed native reports", async () => {
  const { app, form } = await mount();
  form.payment = { ...payment, applied: "40.00" };
  await form.updateComplete;
  expect(unload()).toBe(false);
  cancel(form);
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
  const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
  dialog.shadowRoot!.querySelector("dialog")!.dispatchEvent(new Event("close"));
  expect(app.closes).toBe(1);
  expect(app.submitted).toEqual([]);
});
it("departed refund controls cannot submit, dismiss or edit the retained draft", async () => {
  const { app, form } = await mount();
  await choose(form, "Other");
  const input = await fill(form, "note", "Charged twice");
  const submit = form.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!;
  form.remove();
  submit.click();
  cancel(form);
  input.value = "Changed after departure";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  expect(app.submitted).toEqual([]);
  expect(app.closes).toBe(0);
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(input.value).toBe("Charged twice");
  expect(unload()).toBe(true);
});
it("successful refund close invalidates an outstanding Discard before host teardown", async () => {
  const { app, form } = await mount();
  await choose(form, "Charged twice");
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  const discard = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  form.closeSaved();
  expect(unload()).toBe(false);
  await expect.poll(() => q.open).toBe(false);
  discard.click();
  expect(app.closes).toBe(0);
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=reason]")!.value,
  ).toBe("Charged twice");
});
it("terminal confirmation keeps the reason protected until actual acceptance", async () => {
  const { app, form } = await mount();
  await pick(form, "tip");
  await choose(form, "Charged twice");
  form.terminal = true;
  await form.updateComplete;
  form.shadowRoot!.querySelector<HTMLElement>("[data-refund-terminal-done]")!.click();
  expect(app.submitted).toEqual([
    { appliedAmount: "0.00", tipAmount: "5.00", reason: "Charged twice", manualConfirmed: true },
  ]);
  expect((await question(app)).open).toBe(false);
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
});
it("the receipt's address is unsaved until it is back to the one filled in", async () => {
  const { form } = await mount("12.50", noTip);
  form.receiptFor = () => ({
    extra: "12.50",
    mayPrint: false,
    emailAvailable: true,
    equipment: null,
    correctionDue: { fullInvoice: false, emailedTo: "ana@example.com" },
  });
  await form.updateComplete;
  expect(unload()).toBe(false);
  await fill(form, "email", "eva@example.com");
  expect(unload()).toBe(true);
  await fill(form, "email", "ana@example.com");
  expect(unload()).toBe(false);
});
