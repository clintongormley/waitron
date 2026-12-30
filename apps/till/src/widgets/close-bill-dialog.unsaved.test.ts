import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html, nothing } from "lit";
import { state } from "lit/decorators.js";
import { LeaveController } from "@waitron/ui";
import { receiptPrinterEquipment } from "../../test/pay-equipment-fixtures.js";
import { setLocale, t } from "../i18n/t.js";
import "./close-bill-dialog.js";
import type { CloseBillStep } from "./close-bill-dialog.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const ANA = "ana@example.com";
const EVA = "eva@example.com";
type Offer = NonNullable<CloseBillStep["offer"]>;

class CloseLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  @state() step: CloseBillStep | null = null;
  override render() {
    return html`${
      this.step
        ? html`<till-close-bill-dialog
            .step=${this.step}
            .tableName=${"Table 7"}
          ></till-close-bill-dialog>`
        : nothing
    }
    ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("close-leave-test-app", CloseLeaveApp);

async function open(offer: Partial<Offer> = {}) {
  const send = vi.fn();
  const cancel = vi.fn(() => {
    app.step = null;
  });
  const step: CloseBillStep = {
    billName: "Bill 1",
    amount: "52.00",
    overpaid: false,
    busy: false,
    waiting: false,
    offer: {
      extra: "0.00",
      mayPrint: true,
      emailAvailable: true,
      equipment: receiptPrinterEquipment(),
      correctionDue: { fullInvoice: false, emailedTo: ANA },
      ...offer,
    },
    invoice: null,
    customer: null,
    invoiceOffered: true,
    readOnly: false,
    send,
    cancel,
    onChange: vi.fn(),
    onReceipt: vi.fn(),
  };
  const { el: app } = await mountWidget<CloseLeaveApp>("close-leave-test-app", { step });
  const page = () => app.shadowRoot!.querySelector("till-close-bill-dialog");
  await page()!.updateComplete;
  const root = page()!.shadowRoot!;
  await root.querySelector("wt-dialog")!.updateComplete;
  pastEarlyPress();
  const field = () =>
    root.querySelector<HTMLElementTagNameMap["wt-input"]>(".receipt-way wt-input");
  const change = async (from: Element, value: string) => {
    from.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await page()!.updateComplete;
  };
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  return {
    app,
    step,
    send,
    cancel,
    page,
    field,
    question,
    choose: (way: "print" | "email") => change(root.querySelector("wt-segmented-control")!, way),
    type: (address: string) => change(field()!, address),
    close: () => root.querySelector<HTMLElement>("[data-close-bill]")!.click(),
    back: () =>
      root
        .querySelector("wt-top-bar")!
        .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true })),
    answer: (choice: "keep" | "discard") =>
      question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click(),
  };
}
type Opened = Awaited<ReturnType<typeof open>>;
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it.each<[string, (opened: Opened) => unknown]>([
  ["Back", ({ back }) => back()],
  ["Escape", () => userEvent.keyboard("{Escape}")],
])("%s asks before it drops a typed address", async (_, leave) => {
  const opened = await open();
  const { question, cancel, page, field, answer } = opened;
  await opened.choose("email");
  await opened.type(EVA);
  expect(unload()).toBe(true);

  await leave(opened);
  await expect.poll(() => question.open).toBe(true);
  expect(cancel).not.toHaveBeenCalled();
  answer("keep");
  await expect.poll(() => question.open).toBe(false);
  expect([page() !== null, field()!.value]).toEqual([true, EVA]);

  await leave(opened);
  await expect.poll(() => question.open).toBe(true);
  answer("discard");
  await expect.poll(() => cancel.mock.calls.length).toBe(1);
  expect(page()).toBeNull();
  expect(opened.send).not.toHaveBeenCalled();
  expect(unload()).toBe(false);
});

it("asks where the till may only email", async () => {
  const { type, back, question, cancel } = await open({
    mayPrint: false,
    correctionDue: { fullInvoice: false },
  });
  await type(EVA);
  back();
  await expect.poll(() => question.open).toBe(true);
  expect(cancel).not.toHaveBeenCalled();
});

it.each<[string, Partial<Offer>, (opened: Opened) => Promise<void> | void]>([
  ["nothing chosen", {}, () => {}],
  ["Email chosen, with the address filled in", {}, ({ choose }) => choose("email")],
  [
    "Print chosen in place of an email",
    { correctionDue: { fullInvoice: true, files: "new", emailedTo: ANA } },
    ({ choose }) => choose("print"),
  ],
  [
    "the address typed back to the one filled in",
    {},
    async ({ choose, type }) => {
      await choose("email");
      await type(EVA);
      await type(ANA);
    },
  ],
  [
    "Print chosen after an address was typed",
    {},
    async ({ choose, type }) => {
      await choose("email");
      await type(EVA);
      await choose("print");
    },
  ],
])("goes straight back with %s", async (_, offer, change) => {
  const opened = await open(offer);
  await change(opened);
  expect(unload()).toBe(false);
  opened.back();
  await expect.poll(() => opened.cancel.mock.calls.length).toBe(1);
  expect(opened.question.open).toBe(false);
});

it("asks nothing when Close is pressed or the till takes the page away", async () => {
  const { app, choose, type, close, send, cancel, page, question } = await open();
  await choose("email");
  await type(EVA);
  close();
  expect(send.mock.calls).toEqual([[EVA]]);
  app.step = null;
  await app.updateComplete;
  expect(page()).toBeNull();
  expect([question.open, cancel.mock.calls.length, unload()]).toEqual([false, 0, false]);
});

it("asks nothing once another customer has cleared the address", async () => {
  const { app, step, choose, type, back, question, cancel, page } = await open({
    correctionDue: { fullInvoice: true },
  });
  await choose("email");
  await type(EVA);
  app.step = { ...step, customer: { taxId: "B87654323" } };
  await app.updateComplete;
  await page()!.updateComplete;
  expect(unload()).toBe(false);
  back();
  await expect.poll(() => cancel.mock.calls.length).toBe(1);
  expect(question.open).toBe(false);
});
