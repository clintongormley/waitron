import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import type { WtShareList, WtStepper, WtTopBar } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import "./bill-pay-dialog.js";
import { payDishCheckbox, splitAmong } from "../../test/bill-pay-app.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { TillPaidScreen } from "./paid-screen.js";
import type { TillSplitEqually } from "./split-equally.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { GuestBillView } from "../state/guest-bill.js";

const originalLocale = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const balanceOf = (over: Partial<BillBalance> = {}): BillBalance => ({
  workingOrderId: "wo-4",
  status: "open",
  total: "73.30",
  received: "0.00",
  reserved: "0.00",
  outstanding: "73.30",
  tips: "0.00",
  payments: [],
  ...over,
});
const payment = (id: string, applied: string, over: Partial<BillPaymentView> = {}) =>
  ({
    id,
    submissionId: `sub-${id}`,
    kind: "share",
    shareOf: 3,
    method: "card",
    entry: "reader",
    applied,
    tip: "0.00",
    tendered: null,
    change: null,
    state: "received",
    createdAt: "2026-11-28T20:00:00Z",
    receivedAt: "2026-11-28T20:00:00Z",
    refunds: [],
    ...over,
  }) satisfies BillPaymentView;

/** A table's Pay, on a till unless `phone`. */
const mount = (phone: boolean, over: Partial<TillBillPayDialog> = {}) =>
  mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    quiet: true,
    way: "whole",
    billName: "Bill 1",
    tableName: "Table 4",
    receiptGuests: 3,
    tipsEnabled: false,
    balance: balanceOf(),
    lines: [],
    quoteContext: "table bill",
    ...(phone
      ? {
          handheld: true,
          takesReaderCard: true,
          cardReader: "stripe_terminal",
        }
      : { cardReader: "simulator", takesManualCard: true }),
    fixedReader: { name: "Reader 1" },
    ...over,
  }).then(({ el }) => el);

const root = (el: TillBillPayDialog) => el.shadowRoot!;
const money = (amount: string) => formatMoney(amount, currentLocale());
const words = (said: string) => said.replace(/\s+/g, " ").trim();
const text = (node: Element | null | undefined) => words(node?.textContent ?? "");
const paid = (el: TillBillPayDialog) => root(el).querySelector<TillPaidScreen>("till-paid-screen");
const inPaid = (el: TillBillPayDialog, selector: string) =>
  paid(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
const split = (el: TillBillPayDialog) =>
  root(el).querySelector<TillSplitEqually>("till-split-equally");
const payTopBar = (el: TillBillPayDialog) =>
  root(el).querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")!;
const rows = (el: TillBillPayDialog) =>
  root(el)
    .querySelector<WtShareList>("till-paid-screen wt-share-list")!
    .shares.map(({ name, detail, amount, state }) => [name, detail, amount, state]);

async function settle(el: TillBillPayDialog): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await el.updateComplete;
    await split(el)?.updateComplete;
    await paid(el)?.updateComplete;
  }
}

function capture<T>(el: TillBillPayDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

async function choose(el: TillBillPayDialog, way: string): Promise<void> {
  root(el).querySelector<HTMLElement>(`[data-quiet-pay-way="${way}"]`)!.click();
  await settle(el);
}

/** Answers the latest quote with `applied`, presses Charge, and answers it as the app does. */
async function pay(
  el: TillBillPayDialog,
  quotes: TablePayQuoteRequest[],
  applied: string,
  balance: Partial<BillBalance>,
  taken: TillBillPayDialog["taken"],
  beforeCharge?: string,
): Promise<WtTopBar | null> {
  await expect.poll(() => quotes.length).toBeGreaterThan(0);
  el.checkedQuote = {
    request: quotes.at(-1)!,
    preview: { kind: "allocated", applied, tip: "0.00", change: null, charged: applied },
    cash: null,
    refusal: null,
    revisions: {},
  };
  await settle(el);
  if (beforeCharge !== undefined) {
    root(el).querySelector<HTMLElement>(beforeCharge)!.click();
    await settle(el);
  }
  const confirms = capture(el, "bill-pay-confirm");
  root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
  await settle(el);
  expect(confirms).toHaveLength(1);
  el.busy = true;
  el.readerPaymentInFlight = true;
  await settle(el);
  const waiting = root(el).querySelector("wt-top-bar");
  el.readerPaymentInFlight = false;
  el.busy = false;
  el.balance = balanceOf(balance);
  el.taken = taken;
  await settle(el);
  return waiting;
}

async function next(el: TillBillPayDialog, quotes: TablePayQuoteRequest[]): Promise<void> {
  const asked = quotes.length;
  inPaid(el, "[data-pay-next]")!.click();
  await settle(el);
  await expect.poll(() => quotes.length).toBeGreaterThan(asked);
}

/** Split equally among 3 and Guest 1's €24.44 paid by card, answered as payment p1. */
async function firstPaid(
  el: TillBillPayDialog,
  quotes: TablePayQuoteRequest[],
): Promise<WtTopBar | null> {
  await choose(el, "share");
  await splitAmong(el, 3);
  return pay(
    el,
    quotes,
    "24.44",
    { received: "24.44", outstanding: "48.86", payments: [payment("p1", "24.44")] },
    { change: null, paymentId: "p1" },
  );
}

async function started(phone: boolean, over: Partial<TillBillPayDialog> = {}) {
  const el = await mount(phone, over);
  const quotes = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  return { el, quotes };
}

async function takeAmount(
  el: TillBillPayDialog,
  quotes: TablePayQuoteRequest[],
  paymentId: string | null = "p1",
  facts: Partial<BillPaymentView> = {},
): Promise<void> {
  await choose(el, "contribution");
  await enterAmount(el);
  await pay(
    el,
    quotes,
    "20.00",
    {
      received: "20.00",
      outstanding: "53.30",
      payments: [payment("p1", "20.00", { kind: "contribution", shareOf: null, ...facts })],
    },
    paymentId === null ? { change: null } : { change: null, paymentId },
  );
}

async function enterAmount(el: TillBillPayDialog): Promise<void> {
  const input = root(el)
    .querySelector('wt-price-input[name="amount"]')!
    .shadowRoot!.querySelector("input")!;
  input.value = "20.00";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(el);
  root(el).querySelector<HTMLElement>("[data-amount-continue]")!.click();
  await settle(el);
}

const acmeEmail = { by: "email", address: "acme@example.com" } as const;
const acmeChoice = { medium: "email", recipient: "acme@example.com" } as const;
const acmeRecipient = {
  taxId: "12345678Z",
  legalName: "Acme SL",
  address: "2 Main Street, 08001 Barcelona, Barcelona",
  countryCode: "ES",
} as const;
/** The full invoice the bill is set for, emailed to Harbour Foods. */
const billInvoice = {
  name: "Harbour Foods",
  delivery: { by: "email", address: "harbour@example.com" },
  receiptAllowed: true,
} as const;

/** An amount of €20.00 taken with Separate receipt chosen; the app then shows the
 * bill's choice again, as it does once a payment is taken. */
async function paidOwn(el: TillBillPayDialog, quotes: TablePayQuoteRequest[]): Promise<void> {
  await choose(el, "contribution");
  const input = root(el)
    .querySelector('wt-price-input[name="amount"]')!
    .shadowRoot!.querySelector("input")!;
  input.value = "20.00";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(el);
  const receipt = root(el).querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    "[data-amount-receipt] wt-segmented-control",
  )!;
  await receipt.updateComplete;
  receipt.shadowRoot!.querySelector<HTMLElement>('button[value="separate"]')!.click();
  await settle(el);
  expect(receipt.value).toBe("separate");
  root(el).querySelector<HTMLElement>("[data-amount-continue]")!.click();
  await settle(el);
  await pay(
    el,
    quotes,
    "20.00",
    {
      received: "20.00",
      outstanding: "53.30",
      payments: [payment("p1", "20.00", { kind: "contribution", shareOf: null, hasTicket: true })],
    },
    { change: null, paymentId: "p1" },
  );
  el.ownInvoice = { line: billInvoice };
  await settle(el);
}

describe("till-bill-pay-dialog: Paid after An amount", () => {
  it("starts another amount blank on the same bill after taking a part payment", async () => {
    const { el, quotes } = await started(true);
    await takeAmount(el, quotes);
    const confirms = capture(el, "bill-pay-confirm");
    const another = inPaid(el, "[data-pay-rest]");
    expect(text(another)).toBe("Another amount");
    another!.click();
    await settle(el);

    expect(paid(el)).toBeNull();
    expect(el.balance?.workingOrderId).toBe("wo-4");
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        'wt-price-input[name="amount"]',
      )?.value,
    ).toBe("");
    expect(text(root(el).querySelector("[data-amount-remainder]"))).toBe(
      `Still to pay after this ${money("53.30")}`,
    );
    expect(confirms).toHaveLength(0);
  });

  it.each([true, false])(
    "opens Whole bill on the same bill when staff choose Pay the rest (phone %s)",
    async (phone) => {
      const { el, quotes } = await started(phone);
      await takeAmount(el, quotes);
      expect(paid(el)?.heading).toBe("Paid");
      expect(text(inPaid(el, "[data-pay-next]"))).toBe(`Pay the rest · ${money("53.30")}`);

      const charges = capture(el, "bill-pay-confirm");
      await next(el, quotes);

      expect(paid(el)).toBeNull();
      expect(el.balance?.workingOrderId).toBe("wo-4");
      expect(quotes.at(-1)?.asked.choice).toEqual({ kind: "whole" });
      expect(charges).toHaveLength(0);
    },
  );

  it("takes Back to Table through the ordinary close path", async () => {
    const { el, quotes } = await started(true);
    await takeAmount(el, quotes);
    expect(paid(el)?.heading).toBe("Paid");
    expect(text(inPaid(el, "[data-pay-close]"))).toBe("Back to Table 4");
    const closed = new Promise((resolve) =>
      el.addEventListener("bill-pay-close", resolve, { once: true }),
    );
    inPaid(el, "[data-pay-close]")!.click();
    await closed;
    expect(el.balance?.outstanding).toBe("53.30");
  });

  it("keeps the original own-receipt printer after the device's equipment changes", async () => {
    const { el, quotes } = await started(false, {
      equipment: { roles: [roleOf("receipt", equipmentItem("printer-1", "Bar"), [])] },
    });
    await takeAmount(el, quotes, "p1", { hasTicket: true });
    expect(paid(el)?.receiptLine).toBe("Own receipt sent to Bar");

    el.equipment = { roles: [roleOf("receipt", equipmentItem("printer-2", "Kitchen"), [])] };
    await settle(el);

    expect(paid(el)?.receiptLine).toBe("Own receipt sent to Bar");
  });

  it.each([
    [
      { by: "email", address: "acme@example.es" },
      "Own invoice is being emailed to acme@example.es",
    ],
    [{ by: "print", printer: "Office" }, "Own invoice goes to Office"],
    [{ by: "print", printer: null }, "Own invoice goes to the A4 printer"],
  ] as const)(
    "on a full-invoice bill, says how the payer's own invoice was sent (%o)",
    async (delivery, line) => {
      const { el, quotes } = await started(false, {
        equipment: { roles: [roleOf("receipt", equipmentItem("printer-1", "Bar"), [])] },
        savedInvoice: { name: "Acme SL", delivery, receiptAllowed: true },
      });
      await takeAmount(el, quotes, "p1", { hasTicket: true });
      expect(paid(el)?.receiptLine).toBe(line);
    },
  );

  it("on a full-invoice bill, keeps the own invoice's address saved when the payment was received", async () => {
    const first = {
      name: "Acme SL",
      delivery: { by: "email", address: "first@example.es" },
      receiptAllowed: true,
    } as const;
    const { el, quotes } = await started(false, { savedInvoice: first });
    await takeAmount(el, quotes, "p1", { hasTicket: true });
    expect(paid(el)?.receiptLine).toBe("Own invoice is being emailed to first@example.es");

    el.savedInvoice = { ...first, delivery: { by: "email", address: "second@example.es" } };
    await settle(el);

    expect(paid(el)?.receiptLine).toBe("Own invoice is being emailed to first@example.es");
  });

  it.each([
    [{ line: null, invoice: { invoiceType: "F2" } }, "Own receipt sent to Bar"],
    [
      {
        line: { name: "Acme SL", delivery: acmeEmail, receiptAllowed: true },
        invoice: { invoiceType: "F1", recipient: acmeRecipient, delivery: acmeChoice },
      },
      "Own invoice is being emailed to acme@example.com",
    ],
  ] as const)(
    "on a full-invoice bill, says what was sent for the payer's own receipt, not the bill's (%o)",
    async (ownInvoice, line) => {
      const { el, quotes } = await started(false, {
        equipment: { roles: [roleOf("receipt", equipmentItem("printer-1", "Bar"), [])] },
        ownReceiptOffered: true,
        savedInvoice: billInvoice,
        ownInvoice,
      });
      await paidOwn(el, quotes);
      expect(paid(el)?.receiptLine).toBe(line);
    },
  );

  it("follows the bill's invoice choice for a payment without its own receipt", async () => {
    const { el, quotes } = await started(false);
    await takeAmount(el, quotes);
    expect(paid(el)?.receiptLine).toBe("Receipt at the end, with the bill");

    el.savedInvoice = { name: "Acme SL", delivery: null, receiptAllowed: true };
    await settle(el);

    expect(paid(el)?.receiptLine).toBe("Full invoice at the end, with the bill");
  });

  it("leaves Paid when another card holds the rest of the bill", async () => {
    const { el, quotes } = await started(true);
    await takeAmount(el, quotes);
    expect(paid(el)?.heading).toBe("Paid");
    const balance = el.balance!;
    el.balance = {
      ...balance,
      reserved: "53.30",
      outstanding: "0.00",
      payments: [
        ...balance.payments,
        payment("p2", "53.30", { state: "pending", receivedAt: null }),
      ],
    };
    await settle(el);

    expect(paid(el)).toBeNull();
    expect(root(el).querySelector("[data-pay-next]")).toBeNull();
  });

  it.each([null, "other-payment"])(
    "keeps the existing result without a matching payment id (%s)",
    async (paymentId) => {
      const { el, quotes } = await started(true);
      await takeAmount(el, quotes, paymentId);
      expect(paid(el)).toBeNull();
      expect(root(el).querySelector("[data-pay-taken]")).not.toBeNull();
    },
  );
});

describe("till-bill-pay-dialog: between guests of Split equally", () => {
  it("on a till, Paid follows Guest 1's share and Next opens Guest 2 with the split kept", async () => {
    const { el, quotes } = await started(false);
    const waiting = await firstPaid(el, quotes);

    expect(waiting).toMatchObject({ heading: "Split equally", subtitle: "Bill 1 · Guest 1 of 3" });
    expect(paid(el)).not.toBeNull();
    expect(text(inPaid(el, "[data-pay-next]"))).toBe(`Next: Guest 2 · ${money("24.43")}`);
    await next(el, quotes);

    expect(paid(el)).toBeNull();
    expect(payTopBar(el).heading).toBe("Guest 2 of 3");
    expect(root(el).querySelector('wt-stepper[name="people"]')).toBeNull();
    await expect.poll(() => quotes.at(-1)?.asked.choice).toEqual({ kind: "share", shareOf: 2 });
  });

  it("on a till, a share's card left at the reader ends the split, so a later decline is not counted", async () => {
    const { el, quotes } = await started(false);
    await firstPaid(el, quotes);
    await next(el, quotes);
    await pay(
      el,
      quotes,
      "24.43",
      {
        received: "24.44",
        reserved: "24.43",
        outstanding: "24.43",
        payments: [payment("p1", "24.44"), payment("p2", "24.43", { state: "pending" })],
      },
      { change: null, paymentId: "p2", pending: "24.43" },
    );

    expect(paid(el)).toBeNull();
    expect(root(el).querySelector("[data-pay-next]")).toBeNull();
    expect(root(el).querySelector('input[name="way"][value="share"]')).not.toBeNull();

    el.balance = balanceOf({
      received: "24.44",
      outstanding: "48.86",
      payments: [payment("p1", "24.44"), payment("p2", "24.43", { state: "declined" })],
    });
    await settle(el);
    root(el).querySelector<HTMLElement>('input[name="way"][value="share"]')!.click();
    await settle(el);
    const screen = split(el)!.shadowRoot!;
    expect(screen.querySelector<WtStepper>("wt-stepper")!.value).toBe(2);
    expect(text(screen.querySelector("[data-split-question]"))).toBe(
      t("split_equally.question_left"),
    );
    expect(text(screen.querySelector("wt-button[data-split-start]"))).toBe(
      `Start with Guest 1 · ${money("24.43")}`,
    );
  });

  it("on a phone, a card at the reader shows under Split equally, and once declined the next-guest window has no count", async () => {
    const { el, quotes } = await started(true);
    await choose(el, "share");
    await splitAmong(el, 3);
    const taken = { change: null, paymentId: "p1", pending: "24.44" };
    await pay(
      el,
      quotes,
      "24.44",
      {
        reserved: "24.44",
        outstanding: "48.86",
        payments: [payment("p1", "24.44", { state: "pending" })],
      },
      taken,
    );

    expect(rows(el)[0]).toEqual(["Guest 1", "card in progress", money("24.44"), "pending"]);
    expect(root(el).querySelector("till-paid-screen [data-pay-uncertain]")).not.toBeNull();
    expect(root(el).querySelector('till-paid-screen [role="status"]')).toBeNull();
    expect(inPaid(el, "[data-paid-tick]")!.checkVisibility()).toBe(false);
    expect(paid(el)!.heading).toBe("Split equally");

    el.cardEnded(taken, false);
    await settle(el);
    expect(paid(el)).toBeNull();
    expect(text(root(el).querySelector("[data-pay-next]"))).toBe(t("bill_pay.next"));
  });

  it("on a phone, Paid names the guest and what was taken, lists every guest and offers the next, focus on the back", async () => {
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(414, 896));
    const { el, quotes } = await started(true);
    await firstPaid(el, quotes);
    await next(el, quotes);
    const waiting = await pay(
      el,
      quotes,
      "24.43",
      {
        received: "48.87",
        outstanding: "24.43",
        payments: [payment("p1", "24.44"), payment("p2", "24.43")],
      },
      { change: null, paymentId: "p2" },
    );

    expect(waiting).toMatchObject({ heading: "Split equally", subtitle: "Bill 1 · Guest 2 of 3" });
    const screen = paid(el)!;
    expect([screen.heading, screen.subtitle, screen.backLabel]).toEqual([
      "Paid",
      `Bill 1 · ${money("24.43")} left`,
      "Table 4",
    ]);
    expect(text(inPaid(el, '[role="status"]'))).toBe(
      `Guest 2 paid ${money("24.43")} by card ${t("paid.receipt_at_end")}`,
    );
    expect(rows(el)).toEqual([
      ["Guest 1", "card · no tip", money("24.44"), "paid"],
      ["Guest 2", "card · no tip", money("24.43"), "paid"],
      ["Guest 3", "next", money("24.43"), "current"],
    ]);
    expect(text(inPaid(el, "[data-pay-next]"))).toBe(`Next: Guest 3 · ${money("24.43")}`);
    expect(root(el).querySelector("[data-pay-payments]")).toBeNull();
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    const back = screen
      .shadowRoot!.querySelector("wt-top-bar")!
      .shadowRoot!.querySelector("wt-button")!;
    expect(back.shadowRoot!.contains(focused)).toBe(true);
  });

  it("says where Guest 1's own receipt went, and puts a share on a full-invoice bill's invoice", async () => {
    const asked = await started(false, {
      ownReceiptOffered: true,
      equipment: { roles: [roleOf("receipt", equipmentItem("p1", "Bar"), [])] },
    });
    await choose(asked.el, "share");
    await splitAmong(asked.el, 3);
    await pay(
      asked.el,
      asked.quotes,
      "24.44",
      { received: "24.44", outstanding: "48.86", payments: [payment("p1", "24.44")] },
      { change: null, paymentId: "p1" },
      'input[name="ownReceipt"][value="yes"]',
    );
    expect(paid(asked.el)!.receiptLine).toBe("Own receipt sent to Bar");
    cleanupWidgets();

    const acme = { name: "Acme SL", delivery: null, receiptAllowed: false };
    const invoiced = await started(false, {
      invoiceChoiceOffered: true,
      invoice: acme,
      savedInvoice: acme,
    });
    await firstPaid(invoiced.el, invoiced.quotes);
    expect(paid(invoiced.el)!.receiptLine).toBe("Full invoice at the end, with the bill");
  });

  it("on a full-invoice bill, keeps Guest 1's own invoice address saved when their share was received", async () => {
    const first = {
      name: "Acme SL",
      delivery: { by: "email", address: "first@example.es" },
      receiptAllowed: true,
    } as const;
    const { el, quotes } = await started(false, { ownReceiptOffered: true, savedInvoice: first });
    await choose(el, "share");
    await splitAmong(el, 3);
    await pay(
      el,
      quotes,
      "24.44",
      { received: "24.44", outstanding: "48.86", payments: [payment("p1", "24.44")] },
      { change: null, paymentId: "p1" },
      'input[name="ownReceipt"][value="yes"]',
    );
    expect(paid(el)!.receiptLine).toBe("Own invoice is being emailed to first@example.es");

    el.savedInvoice = { ...first, delivery: { by: "email", address: "second@example.es" } };
    await settle(el);

    expect(paid(el)!.receiptLine).toBe("Own invoice is being emailed to first@example.es");
  });

  it.each([
    [{ line: null, invoice: { invoiceType: "F2" } }, "Own receipt sent to Bar"],
    [
      {
        line: { name: "Acme SL", delivery: acmeEmail, receiptAllowed: true },
        invoice: { invoiceType: "F1", recipient: acmeRecipient, delivery: acmeChoice },
      },
      "Own invoice is being emailed to acme@example.com",
    ],
  ] as const)(
    "on a full-invoice bill, says what was sent for Guest 1's own receipt, not the bill's (%o)",
    async (ownInvoice, line) => {
      const { el, quotes } = await started(false, {
        equipment: { roles: [roleOf("receipt", equipmentItem("printer-1", "Bar"), [])] },
        ownReceiptOffered: true,
        savedInvoice: billInvoice,
        ownInvoice,
      });
      await choose(el, "share");
      await splitAmong(el, 3);
      await pay(
        el,
        quotes,
        "24.44",
        { received: "24.44", outstanding: "48.86", payments: [payment("p1", "24.44")] },
        { change: null, paymentId: "p1" },
        'input[name="ownReceipt"][value="yes"]',
      );
      el.ownInvoice = { line: billInvoice };
      await settle(el);
      expect(paid(el)!.receiptLine).toBe(line);
    },
  );

  it("follows the bill's invoice choice for Guest 1's share without its own receipt", async () => {
    const { el, quotes } = await started(false);
    await firstPaid(el, quotes);
    expect(paid(el)!.receiptLine).toBe("Receipt at the end, with the bill");

    el.savedInvoice = { name: "Acme SL", delivery: null, receiptAllowed: true };
    await settle(el);

    expect(paid(el)!.receiptLine).toBe("Full invoice at the end, with the bill");
  });

  it("on a till, Paid and the guest's row show what the reader captured, and Next is the bill's next share", async () => {
    const { el, quotes } = await started(false);
    await choose(el, "share");
    await splitAmong(el, 3);
    await pay(
      el,
      quotes,
      "24.44",
      {
        received: "23.44",
        outstanding: "49.86",
        captureWarning: { requestedAmount: "24.44", reportedAmount: "23.44" },
        payments: [payment("p1", "23.44")],
      },
      { change: null, paymentId: "p1" },
    );

    expect(text(inPaid(el, '[role="status"]'))).toBe(
      `Guest 1 paid ${money("23.44")} by card ${t("paid.receipt_at_end")}`,
    );
    expect(rows(el)[0]).toEqual(["Guest 1", "card · no tip", money("23.44"), "paid"]);
    expect(root(el).querySelector("till-paid-screen [data-capture-warning]")).not.toBeNull();
    expect(root(el).querySelector("till-paid-screen [data-pay-payments]")).toBeNull();
    expect(text(inPaid(el, "[data-pay-next]"))).toBe(`Next: Guest 2 · ${money("24.93")}`);
    await next(el, quotes);
    await expect.poll(() => quotes.at(-1)?.asked.choice).toEqual({ kind: "share", shareOf: 2 });
  });

  it("on a phone, a card at the reader that settles for less shows what it took", async () => {
    const { el, quotes } = await started(true);
    await choose(el, "share");
    await splitAmong(el, 3);
    await pay(
      el,
      quotes,
      "24.44",
      {
        reserved: "24.44",
        outstanding: "48.86",
        payments: [payment("p1", "24.44", { state: "pending" })],
      },
      { change: null, paymentId: "p1", pending: "24.44" },
    );
    el.balance = balanceOf({
      received: "23.44",
      outstanding: "49.86",
      payments: [payment("p1", "23.44", { tip: "1.00" })],
    });
    el.taken = { change: null, settled: true };
    await settle(el);

    expect(text(inPaid(el, '[role="status"]'))).toBe(
      `Guest 1 paid ${money("24.44")} by card ${t("paid.receipt_at_end")}`,
    );
    expect(rows(el)[0]).toEqual(["Guest 1", `card · tip ${money("1.00")}`, money("23.44"), "paid"]);
  });

  it("keeps saying where Guest 1's own receipt went after the device's receipt printer changes", async () => {
    const { el, quotes } = await started(false, {
      ownReceiptOffered: true,
      equipment: { roles: [roleOf("receipt", equipmentItem("p1", "Bar"), [])] },
    });
    await choose(el, "share");
    await splitAmong(el, 3);
    await pay(
      el,
      quotes,
      "24.44",
      { received: "24.44", outstanding: "48.86", payments: [payment("p1", "24.44")] },
      { change: null, paymentId: "p1" },
      'input[name="ownReceipt"][value="yes"]',
    );
    el.equipment = { roles: [roleOf("receipt", equipmentItem("p2", "Kitchen"), [])] };
    await settle(el);

    expect(paid(el)!.receiptLine).toBe("Own receipt sent to Bar");
  });

  /** A phone's between-guests screen for Guest 1, titled Split equally: own receipt Yes, its card still at the reader. */
  async function cardAtReader() {
    const { el, quotes } = await started(true, {
      ownReceiptOffered: true,
      equipment: { roles: [roleOf("receipt", equipmentItem("p1", "Bar"), [])] },
    });
    await choose(el, "share");
    await splitAmong(el, 3);
    await pay(
      el,
      quotes,
      "24.44",
      {
        reserved: "24.44",
        outstanding: "48.86",
        payments: [payment("p1", "24.44", { state: "pending" })],
      },
      { change: null, paymentId: "p1", pending: "24.44" },
      'input[name="ownReceipt"][value="yes"]',
    );
    return el;
  }

  /** The card goes through, the device's receipt printer by then `printer`. */
  async function cardThrough(el: TillBillPayDialog, printer: ReturnType<typeof equipmentItem>) {
    el.equipment = { roles: [roleOf("receipt", printer, [])] };
    await settle(el);
    el.balance = balanceOf({
      received: "24.44",
      outstanding: "48.86",
      payments: [payment("p1", "24.44")],
    });
    el.taken = { change: null, settled: true };
    await settle(el);
  }

  it("on a phone, the own receipt waits beside a card at the reader", async () => {
    const el = await cardAtReader();

    const waiting = "Own receipt prints when the card goes through";
    const line = [...paid(el)!.shadowRoot!.querySelectorAll("div")].find(
      (shown) => text(shown) === waiting,
    );
    expect(line?.checkVisibility()).toBe(true);
    expect(text(inPaid(el, "wt-amount-block"))).toBe(`Guest 1: card at the reader ${waiting}`);
    expect(paid(el)!.heading).toBe("Split equally");
    expect(inPaid(el, "[data-paid-tick]")?.checkVisibility() ?? false).toBe(false);
  });

  // The box picks the printer when the card goes through, not when it reached the reader.
  it("on a phone, a card that goes through later names the printer the device has then", async () => {
    const el = await cardAtReader();
    const announcer = inPaid(el, '[role="status"]');
    await cardThrough(el, equipmentItem("p2", "Kitchen"));
    expect(paid(el)!.receiptLine).toBe("Own receipt sent to Kitchen");
    expect(inPaid(el, '[role="status"]')).toBe(announcer);
  });

  it("on a phone, a card that goes through after the printer was switched off says it was not printed", async () => {
    const el = await cardAtReader();
    await cardThrough(el, equipmentItem("p1", "Bar", { available: false }));
    expect(paid(el)!.receiptLine).toBe("Own receipt not printed: Bar is switched off");
  });

  it.each([
    [null, "Own receipt sent to Bar"],
    [
      { line: { name: "Acme SL", delivery: acmeEmail, receiptAllowed: true } },
      "Own invoice is being emailed to acme@example.com",
    ],
  ] as const)(
    "Check again keeps the guest's own receipt and the invoice it first named, which the request sent again still asks for (%o)",
    async (ownInvoice, line) => {
      const { el, quotes } = await started(false, {
        ownReceiptOffered: true,
        equipment: { roles: [roleOf("receipt", equipmentItem("p1", "Bar"), [])] },
        ownInvoice,
      });
      await choose(el, "share");
      await splitAmong(el, 3);
      await expect.poll(() => quotes.length).toBeGreaterThan(0);
      const preview = {
        kind: "allocated",
        applied: "24.44",
        tip: "0.00",
        change: null,
        charged: "24.44",
      } as const;
      el.checkedQuote = {
        request: quotes.at(-1)!,
        preview,
        cash: null,
        refusal: null,
        revisions: {},
      };
      await settle(el);
      root(el).querySelector<HTMLElement>('input[name="ownReceipt"][value="yes"]')!.click();
      const confirms = capture(el, "bill-pay-confirm");
      root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
      await settle(el);
      el.busy = true;
      await settle(el);
      // As the app holds a request left unanswered: its confirmation, locked, offering Check again.
      el.busy = false;
      el.asked = quotes.at(-1)!.asked;
      el.preview = preview;
      el.confirmationLocked = true;
      el.refusal = { code: "network" };
      el.ownInvoice = { line: billInvoice };
      await settle(el);

      expect(text(root(el).querySelector("[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
      root(el).querySelector<HTMLElement>("[data-pay-confirm]")!.click();
      await settle(el);
      expect(confirms).toHaveLength(2);
      el.busy = true;
      await settle(el);
      el.busy = false;
      el.confirmationLocked = false;
      el.refusal = null;
      el.asked = null;
      el.preview = null;
      el.balance = balanceOf({
        received: "24.44",
        outstanding: "48.86",
        payments: [payment("p1", "24.44")],
      });
      el.taken = { change: null, paymentId: "p1" };
      await settle(el);

      expect(paid(el)!.receiptLine).toBe(line);
    },
  );

  it("keeps Paid's next and back inside Pay", async () => {
    for (const control of ["[data-pay-next]", "[data-pay-close]"]) {
      const { el, quotes } = await started(true);
      const heard: string[] = [];
      for (const type of ["paid-next", "paid-back"])
        el.addEventListener(type, () => heard.push(type));
      await firstPaid(el, quotes);
      inPaid(el, control)!.click();
      await settle(el);
      expect(heard).toEqual([]);
      cleanupWidgets();
    }
  });

  it("a payment taken on another device mid-split changes Next's amount and shows the bill's payments", async () => {
    const { el, quotes } = await started(true);
    await choose(el, "share");
    await splitAmong(el, 3);
    await pay(
      el,
      quotes,
      "24.44",
      {
        received: "44.44",
        outstanding: "28.86",
        payments: [payment("p1", "24.44"), payment("p9", "20.00", { kind: "contribution" })],
      },
      { change: null, paymentId: "p1" },
    );

    expect(text(inPaid(el, "[data-pay-next]"))).toBe(`Next: Guest 2 · ${money("14.43")}`);
    expect(
      root(el).querySelectorAll("till-paid-screen [data-pay-payments] [data-payment]"),
    ).toHaveLength(2);
  });

  it.each([
    ["Counter on a phone", true, { counter: true }, "share"],
    ["An amount with a share result on a phone", true, {}, "contribution"],
    ["An amount with a share result on a till", false, {}, "contribution"],
    ["Items on a phone", true, {}, "items"],
    ["Items on a till", false, {}, "items"],
  ] as const)(
    "%s keeps today's window or form after a part payment",
    async (_, phone, over, way) => {
      const lines = [
        {
          lineNo: 1,
          lineId: "line-1",
          name: "Paella",
          quantity: "1",
          total: "20.00",
          unitTotal: null,
        },
        {
          lineNo: 2,
          lineId: "line-2",
          name: "Sea bass",
          quantity: "1",
          total: "53.30",
          unitTotal: null,
        },
      ];
      const { el, quotes } = await started(phone, { ...over, lines });
      await choose(el, way);
      if (way === "share") await splitAmong(el, 3);
      else if (way === "items") {
        payDishCheckbox(el, 1).click();
        await settle(el);
      } else if (way === "contribution") await enterAmount(el);
      await pay(
        el,
        quotes,
        way === "share" ? "24.44" : "20.00",
        {
          received: "20.00",
          outstanding: "53.30",
          payments: [
            payment("p1", "20.00", way === "items" ? { kind: "contribution", shareOf: null } : {}),
          ],
        },
        { change: null, paymentId: "p1" },
        way === "items" ? "[data-items-continue]" : undefined,
      );

      expect(paid(el)).toBeNull();
      expect(root(el).querySelector("[data-pay-next]") !== null).toBe(phone);
    },
  );

  it.each([true, false])(
    "a paid guest's share refunded elsewhere under Paid ends the split: the next-guest window on a phone, today's form on a till (phone %s)",
    async (phone) => {
      const { el, quotes } = await started(phone);
      await firstPaid(el, quotes);
      expect(paid(el)).not.toBeNull();

      el.balance = balanceOf({
        outstanding: "73.30",
        payments: [
          payment("p1", "24.44", {
            refunds: [
              {
                id: "r1",
                paymentId: "p1",
                submissionId: "sub-r1",
                appliedAmount: "24.44",
                tipAmount: "0.00",
                reason: "",
                state: "completed",
                createdAt: "2026-11-28T20:05:00Z",
                completedAt: "2026-11-28T20:05:00Z",
              },
            ],
          }),
        ],
      });
      await settle(el);

      expect(paid(el)).toBeNull();
      expect(root(el).querySelector("[data-pay-next]") !== null).toBe(phone);
      expect(root(el).querySelector('input[name="way"][value="share"]') !== null).toBe(!phone);
    },
  );

  it("puts a refusal other than the slip's above the foot's buttons", async () => {
    const { el, quotes } = await started(true);
    await firstPaid(el, quotes);
    el.refusal = { code: "take_payment.not_permitted", text: "Not allowed here." };
    await settle(el);

    const message = root(el).querySelector('till-paid-screen [slot="message"]')!;
    expect(text(message)).toContain("Not allowed here.");
    expect(message.querySelector('.form-message[role="alert"]')).not.toBeNull();
    const next = inPaid(el, "[data-pay-next]")!;
    expect(message.assignedSlot?.closest("wt-foot-button-bar")).not.toBeNull();
    expect(message.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      next.getBoundingClientRect().top,
    );
    expect(root(el).querySelector('.share-paid [role="alert"]')).toBeNull();
  });

  it("Change the number of guests opens Split equally with the paid guest kept, and re-shares among the new count", async () => {
    const { el, quotes } = await started(true);
    await firstPaid(el, quotes);
    root(el).querySelector<HTMLElement>("till-paid-screen [data-paid-change-count]")!.click();
    await settle(el);

    const screen = split(el)!;
    expect(screen.paid).toHaveLength(1);
    const stepper = screen.shadowRoot!.querySelector<WtStepper>("wt-stepper")!;
    expect(stepper.value).toBe(3);
    stepper.shadowRoot!.querySelector<HTMLButtonElement>('button[data-step="1"]')!.click();
    await settle(el);
    screen.shadowRoot!.querySelector<HTMLElement>("wt-button[data-split-start]")!.click();
    await settle(el);
    expect(payTopBar(el).heading).toBe("Guest 2 of 4");

    payTopBar(el).dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
    await settle(el);
    split(el)!
      .shadowRoot!.querySelector("wt-top-bar")!
      .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
    await settle(el);
    expect(root(el).querySelector('[data-quiet-pay-way="share"]')).toHaveProperty("selected", true);
  });

  it.each([true, false])(
    "money owed with no guest left in the split keeps today's window or form (phone %s)",
    async (phone) => {
      const { el, quotes } = await started(phone);
      await choose(el, "share");
      await splitAmong(el, 2);
      await pay(
        el,
        quotes,
        "36.65",
        { received: "36.65", outstanding: "36.65", payments: [payment("p1", "36.65")] },
        { change: null, paymentId: "p1" },
      );
      await next(el, quotes);
      await pay(
        el,
        quotes,
        "36.65",
        {
          total: "83.30",
          received: "73.30",
          outstanding: "10.00",
          payments: [payment("p1", "36.65"), payment("p2", "36.65")],
        },
        { change: null, paymentId: "p2" },
      );

      expect(paid(el)).toBeNull();
      expect(root(el).querySelector("[data-pay-next]") !== null).toBe(phone);
    },
  );

  it("Back to Table 4 and the top bar's back both close Pay", async () => {
    for (const control of ["[data-pay-close]", "wt-top-bar"]) {
      const { el, quotes } = await started(true);
      const closed = capture(el, "bill-pay-close");
      await firstPaid(el, quotes);
      expect(text(inPaid(el, "[data-pay-close]"))).toBe("Back to Table 4");
      const target = inPaid(el, control)!;
      if (control === "wt-top-bar")
        target.dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
      else target.click();
      await expect.poll(() => closed.length).toBe(1);
      cleanupWidgets();
    }
  });

  it("on a phone on its side, the list sits beside the amount", async () => {
    await page.viewport(844, 390);
    onTestFinished(() => page.viewport(414, 896));
    const { el, quotes } = await started(true);
    await firstPaid(el, quotes);

    const amount = inPaid(el, "wt-amount-block")!.getBoundingClientRect();
    const list = root(el).querySelector("till-paid-screen wt-share-list")!.getBoundingClientRect();
    const change = root(el)
      .querySelector("till-paid-screen [data-paid-change-count]")!
      .getBoundingClientRect();
    expect(list.left).toBeGreaterThanOrEqual(amount.right);
    expect(change.left).toBeGreaterThanOrEqual(amount.right);
    expect(list.top).toBeLessThan(amount.bottom);
  });

  it("reads its words in Spanish", async () => {
    setLocale("es");
    const { el, quotes } = await started(true);
    await firstPaid(el, quotes);

    expect(paid(el)!.label).toBe(es["split_equally.guest_paid"].replace("{guest}", "Comensal 1"));
    expect(paid(el)!.receiptLine).toBe("Ticket al final, con la cuenta");
    expect(text(inPaid(el, "[data-pay-next]"))).toBe(
      words(
        es["split_equally.next_guest"]
          .replace("{guest}", "Comensal 2")
          .replace("{amount}", money("24.43")),
      ),
    );
    expect(text(root(el).querySelector("till-paid-screen [data-paid-change-count]"))).toBe(
      es["split_equally.change_count"],
    );
    expect(rows(el)[1]![1]).toBe(es["split_equally.next"]);
  });
});

describe("till-bill-pay-dialog: the guest's bill", () => {
  const guestBill: GuestBillView = {
    venueName: "Casa Delgado",
    table: "4",
    shownAt: "2026-11-26T20:58:00.000Z",
    languages: ["en-GB"],
    language: "en-GB",
    rows: [],
    billDiscounts: [],
    total: "73.30",
    failed: false,
  };
  const shown = (el: TillBillPayDialog) => root(el).querySelector("till-guest-bill");

  it("opens on the guest's bill, named by its heading", async () => {
    const el = await mount(true, { guestBill });
    await settle(el);

    expect(shown(el)).not.toBeNull();
    expect(root(el).querySelector("[data-quiet-pay]")).toBeNull();
    expect(root(el).querySelector("wt-dialog")).toMatchObject({
      fullScreen: true,
      ariaLabel: "Here is your bill",
    });
  });

  it("re-sends the guest's done as Pay's own event", async () => {
    const el = await mount(true, { guestBill });
    await settle(el);
    const resent = capture(el, "bill-pay-guest-done");
    const inner = capture(el, "guest-bill-done");
    await shown(el)!.updateComplete;
    shown(el)!.shadowRoot!.querySelector<HTMLElement>("[data-guest-skip]")!.click();

    expect(resent).toHaveLength(1);
    expect(inner).toHaveLength(0);
  });

  it("keeps a card being taken on screen over the guest's bill", async () => {
    const { el, quotes } = await started(true);
    await expect.poll(() => quotes.length).toBeGreaterThan(0);
    el.checkedQuote = {
      request: quotes.at(-1)!,
      preview: { kind: "allocated", applied: "73.30", tip: "0.00", change: null, charged: "73.30" },
      cash: null,
      refusal: null,
      revisions: {},
    };
    await settle(el);
    root(el).querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    el.busy = true;
    el.readerPaymentInFlight = true;
    el.guestBill = guestBill;
    await settle(el);

    expect(root(el).querySelector("till-card-waiting")).not.toBeNull();
    expect(shown(el)).toBeNull();
  });

  it("keeps Paid on screen over the guest's bill", async () => {
    const { el, quotes } = await started(true);
    await takeAmount(el, quotes);
    el.guestBill = guestBill;
    await settle(el);

    expect(paid(el)?.heading).toBe("Paid");
    expect(shown(el)).toBeNull();
  });
});
