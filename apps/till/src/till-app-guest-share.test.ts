import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { guestBillLabelsFor } from "@waitron/country-packs";
import { decimal, equalShare, formatMoney, sumDecimals, toScale } from "@waitron/shared";
import {
  answerOwnReceipt,
  balanceOf,
  bill120,
  billOf,
  cardPaymentOf,
  choosePayMethod,
  choosePayWay,
  closeBillPay,
  discardUnsavedLeave,
  deviceSheetOpen,
  dialog,
  emit,
  equipmentWith,
  flush,
  inDialog,
  invoiceOf,
  line,
  money,
  openDeviceSheet,
  offers,
  openTable,
  paidScreen,
  pressPayDish,
  press,
  readyBillCharge,
  resetBillPayDrafts,
  drafts,
  reviewAmount,
  reviewItems,
  showBillFooter,
  splitAmong,
  stubApi,
  tableOrder,
  takenOf,
  text,
  till,
  type,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { equipmentItem } from "../test/pay-equipment-fixtures.js";
import type {
  BillBalance,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentView,
} from "./api/payments-api.js";
import type {
  ItemPaymentAsk,
  ItemPaymentPreview,
  ItemPaymentRequest,
  ItemPaymentResult,
} from "./api/item-payment-types.js";
import type { TabLine } from "./api/kitchen-api.js";
import type { CapabilityFlag } from "./layout.js";
import { fill, setLocale, t } from "./i18n/t.js";
import { moneyPlus, refundableOf } from "./state/bill-payment.js";
import type { TillApp } from "./till-app.js";
import { ShareGuests } from "./widgets/bill-pay-share-guest.js";
import {
  cancelReason,
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
} from "./widgets/test-helpers.js";
import "./till-app.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

const TOTAL = "73.30";
const BARRA = equipmentItem("r-1", "Barra", { provider: "stripe" });

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});

type Outcome = "received" | "pending" | "declined";

/** A box that prices and takes payments on one €73.30 bill, each card ending as `outcomes` says in
 * turn, and received once they run out. */
function boxOf(outcomes: Outcome[] = [], before: BillPaymentView[] = []) {
  const payments = [...before];
  const bill = { id: "wo-4", total: TOTAL };
  const sum = (state: string, part: "applied" | "tip") =>
    toScale(
      sumDecimals(
        payments
          .filter((each) => each.state === state)
          .map((each) => decimal(refundableOf(each)[part])),
      ),
      2,
    );
  const balance = (): BillBalance => {
    const [received, reserved] = [sum("received", "applied"), sum("pending", "applied")];
    const outstanding = (Number(bill.total) - Number(received) - Number(reserved)).toFixed(2);
    return balanceOf({
      workingOrderId: bill.id,
      total: bill.total,
      received,
      reserved,
      outstanding,
      tips: sum("received", "tip"),
      status: Number(received) === Number(bill.total) ? "settled" : "open",
      payments: structuredClone(payments),
    });
  };
  const price = (ask: BillPaymentAsk) => {
    const left = decimal(balance().outstanding);
    const applied =
      ask.kind === "share" ? equalShare(left, ask.shareOf!) : decimal(ask.amount ?? left);
    const tip = ask.method === "card" ? (ask.addedTip ?? "0.00") : "0.00";
    const card = ask.method === "card";
    return {
      kind: "allocated" as const,
      applied: toScale(applied, 2),
      tip,
      change: card ? null : (Number(ask.tendered) - Number(applied)).toFixed(2),
      charged: card ? moneyPlus(applied, tip) : null,
    };
  };
  const take = (request: BillPaymentRequest) => {
    const { applied, tip } = price(request);
    const outcome = request.method === "card" ? (outcomes.shift() ?? "received") : "received";
    const payment = cardPaymentOf({
      id: `pay-${payments.length + 1}`,
      submissionId: request.submissionId,
      kind: request.kind === "share" ? "share" : "contribution",
      shareOf: request.shareOf ?? null,
      method: request.method,
      applied,
      tip,
      state: outcome,
    });
    payments.push(payment);
    const now = balance();
    return {
      outcome: outcome === "pending" ? "timeout" : outcome,
      payment: structuredClone(payment),
      balance: now,
      ...(now.status === "settled" ? { invoice: invoiceOf(TOTAL) } : {}),
    };
  };
  const takeBillPayment = vi.fn(async (_id: string, request: BillPaymentRequest) => take(request));
  return {
    bill,
    payments,
    sent: () => takeBillPayment.mock.calls.map(([, request]) => request),
    tips: () => takeBillPayment.mock.calls.map(([, request]) => request.addedTip ?? null),
    api: {
      getBillBalance: vi.fn(async () => balance()),
      getPartyBills: vi.fn(async () => [
        billOf({
          total: TOTAL,
          outstanding: balance().outstanding,
          hasPayments: payments.length > 0,
        }),
      ]),
      getTabLines: vi.fn(async () => ({
        lines: bill120,
        revision: 0,
        receiptTradingName: "Bar Sur",
      })),
      previewBillPayment: vi.fn(async (_id: string, ask: BillPaymentAsk) => price(ask)),
      takeBillPayment,
    },
  };
}

const CARD_AND_CASH: CapabilityFlag[] = ["print-receipt", "integrated-card-payment", "take-cash"];

/** A €73.30 table's Pay, its whole-bill guest screen showing where the till shows one. */
async function openPay(
  box: { api: object },
  {
    phone = false,
    tillOver = {},
    api: over = {},
  }: { phone?: boolean; tillOver?: object; api?: object } = {},
) {
  if (phone) {
    await pageAt(390, 844);
    onTestFinished(resetPage);
  }
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      tipsEnabled: true,
      cardProvider: "stripe_terminal",
      capabilities: CARD_AND_CASH,
      activeReaders: [{ id: "r-1", name: "Barra", provider: "stripe_terminal" }],
      defaultReaderId: "r-1",
      ...tillOver,
    }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(BARRA)),
    ...(phone
      ? { getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)) }
      : {}),
    putLocale: vi.fn().mockResolvedValue(undefined),
    ...box.api,
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: phone });
  const order = await openTable(el, ["payment.take"]);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  await vi.waitFor(() => expect(guest(el) ?? quietPay(el)).not.toBeNull());
  return el;
}

/** An amount as the guest reads it, its no-break space read as `text` reads one. */
const inSpanish = (value: string) => formatMoney(value, "es-ES").replace(/\s/g, " ");
const guest = (el: TillApp) => dialog(el)?.shadowRoot?.querySelector("till-guest-bill") ?? null;
const share = (el: TillApp) => (guest(el)?.share ? guest(el) : null);
const quietPay = (el: TillApp) => dialog(el)?.shadowRoot?.querySelector("[data-quiet-pay]") ?? null;
const splitShown = (el: TillApp) =>
  dialog(el)?.shadowRoot?.querySelector("till-split-equally") ?? null;
const inGuest = (el: TillApp, selector: string) =>
  guest(el)?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;

async function tap(el: TillApp, selector: string): Promise<void> {
  await guest(el)!.updateComplete;
  const control = inGuest(el, selector) as HTMLElementTagNameMap["wt-button"] | null;
  expect(control, selector).not.toBeNull();
  await control!.updateComplete;
  control!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
  await flush(el);
}

/** The percentage the guest's screen shows chosen, "custom" for a typed amount, null for none. */
function chosen(el: TillApp): string | null {
  const tiles = [
    ...guest(el)!.shadowRoot!.querySelectorAll("[data-guest-tip], [data-guest-custom]"),
  ];
  const pressed = tiles.filter(
    (tile) => tile.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed") === "true",
  );
  expect(pressed.length).toBeLessThan(2);
  return pressed.length === 0 ? null : (pressed[0]!.getAttribute("data-guest-tip") ?? "custom");
}

async function acceptAgreedTip(el: TillApp): Promise<void> {
  const tile = chosen(el);
  expect(tile).not.toBeNull();
  if (tile === "custom") {
    await tap(el, "[data-guest-custom]");
    await tap(el, "[data-guest-tip-done]");
  } else await tap(el, `[data-guest-tip="${tile}"]`);
}

/** Waits for guest `n` of `of`'s share screen. */
async function guestAsked(el: TillApp, n: number, of: number): Promise<void> {
  await expect.poll(() => share(el)?.share).toMatchObject({ guest: n, guests: of });
  await share(el)!.updateComplete;
  expect(quietPay(el)).toBeNull();
}

const tipRow = (el: TillApp) =>
  dialog(el)?.shadowRoot?.querySelector<HTMLElement>("[data-share-tip]") ?? null;
const focused = (el: TillApp) => dialog(el)!.shadowRoot!.activeElement;

/** Waits for guest `n` of `of`'s Pay with `tip` under their share, nobody having been asked. */
async function tipTaken(el: TillApp, n: number, of: number, tip: string): Promise<void> {
  await expect
    .poll(() => dialog(el)?.shadowRoot?.querySelector("wt-top-bar")?.heading)
    .toBe(`Guest ${n} of ${of}`);
  await expect.poll(() => text(tipRow(el)?.querySelector(".share-tip-amount"))).toBe(money(tip));
  expect(guest(el)).toBeNull();
}

/** Presses Change on guest `n` of `of`'s tip, which opens their share. */
async function changeTip(el: TillApp, n: number, of: number): Promise<void> {
  tipRow(el)!.querySelector<HTMLElement>("wt-button")!.click();
  await flush(el);
  await guestAsked(el, n, of);
}

async function split(el: TillApp, guests: number): Promise<void> {
  await splitAmong(el, guests, { guestAsked: true });
}

async function wholeBillTip(el: TillApp, percent: number): Promise<void> {
  await tap(el, "[data-guest-leave-tip]");
  await tap(el, `[data-guest-tip="${percent}"]`);
  await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
}

async function typeOnPad(el: TillApp, keys: string): Promise<void> {
  for (const key of keys) {
    const pad = inGuest(el, "till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await flush(el);
  }
}

/** The whole bill's guest types that they pay €80.00, a tip of €6.70, or `total`. */
async function wholeBillTotal(el: TillApp, total = "80"): Promise<void> {
  await tap(el, "[data-guest-leave-tip]");
  await tap(el, "[data-guest-custom]");
  await typeOnPad(el, total);
  await tap(el, "[data-guest-tip-done]");
  await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
}

async function charge(el: TillApp): Promise<void> {
  await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
  await userEvent.click(await readyBillCharge(el));
  await flush(el);
}

const nextButton = (el: TillApp) =>
  paidScreen(el)?.shadowRoot?.querySelector<HTMLElement>("[data-pay-next]") ?? null;

async function next(el: TillApp): Promise<void> {
  await expect.poll(() => nextButton(el)).not.toBeNull();
  nextButton(el)!.click();
  await flush(el);
}

/** The Paid screen, in Pay or, once the bill is settled, in the settlement's window. */
const settledShown = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-settlement-document-dialog")
    ?.shadowRoot?.querySelector("till-paid-screen") ?? null;

const nextGuest = (el: TillApp) =>
  settledShown(el)?.shadowRoot?.querySelector<HTMLElement>("[data-pay-next]") ?? null;

const amount = (el: TillApp) => text(inDialog(el, "[data-quiet-pay-amount]"));
const paidRows = (el: TillApp) =>
  paidScreen(el)!
    .querySelector("wt-share-list")
    ?.shares.map(({ detail }) => detail) ??
  dialog(el)!
    .shadowRoot!.querySelector("wt-share-list")!
    .shares.map(({ detail }) => detail);

describe("each guest's tip on their own share of a bill split equally", () => {
  it("sends a guest's share and tip only after the demo reader approves", async () => {
    const box = boxOf();
    const el = await openPay(box, { tillOver: { cardProvider: "simulator" } });
    await tap(el, "[data-guest-skip]");
    await split(el, 3);
    await guestAsked(el, 1, 3);
    await tap(el, '[data-guest-tip="10"]');

    await charge(el);
    const reader = dialog(el)?.shadowRoot?.querySelector("till-card-waiting");
    expect(reader?.amount).toBe(money("26.88"));
    expect(box.sent()).toHaveLength(0);

    await press(el, "[data-demo-reader-captured]");
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.sent()).toHaveLength(1);
    expect(box.sent()[0]).toMatchObject({
      kind: "share",
      shareOf: 3,
      addedTip: "2.44",
      simulationOutcome: "captured",
    });
  });

  it("asks each guest before their Pay: guest 1's 10% is charged once, guest 2 starts with none", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await split(el, 3);

    await guestAsked(el, 1, 3);
    expect(text(inGuest(el, "[data-guest-venue]"))).toBe("Bar Sur");
    const line = text(inGuest(el, "[data-guest-when]"));
    expect(line).toContain(inSpanish(TOTAL));
    expect(text(inGuest(el, "wt-amount-block"))).toBe(inSpanish("24.44"));
    expect(chosen(el)).toBeNull();
    await tap(el, '[data-guest-tip="10"]');

    await expect.poll(() => amount(el)).toBe(money("26.88"));
    await tipTaken(el, 1, 3, "2.44");
    await expect.poll(() => focused(el)?.localName).toBe("wt-top-bar");
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.sent()).toHaveLength(1);
    expect(box.sent()[0]).toMatchObject({ kind: "share", shareOf: 3, addedTip: "2.44" });
    expect(paidRows(el)[0]).toBe(t("split_equally.paid_card_tip").replace("{tip}", money("2.44")));

    await next(el);
    await guestAsked(el, 2, 3);
    expect(chosen(el)).toBeNull();
    await tap(el, "[data-guest-done]");
    expect(tipRow(el)).toBeNull();
    expect(inDialog(el, "[data-quiet-pay-tip]")).toBeNull();
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.sent()).toHaveLength(2);
    expect(box.sent()[1]).toMatchObject({ kind: "share", shareOf: 2 });
    expect(box.sent()[1]).not.toHaveProperty("addedTip");
  });

  it("takes a typed tip on a share when every suggested rate rounds to zero", async () => {
    const el = await openPay(boxOf(), { tillOver: { tipRates: ["0.01"] } });
    await tap(el, "[data-guest-skip]");
    await split(el, 3);
    await guestAsked(el, 1, 3);
    expect(inGuest(el, "[data-guest-tip]")).toBeNull();
    await tap(el, "[data-guest-custom]");
    await typeOnPad(el, "25");
    await tap(el, "[data-guest-tip-done]");
    await expect.poll(() => amount(el)).toBe(money("25.00"));
  });

  it("uses newly saved rates on an open till and keeps the table's agreed rate", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const box = boxOf();
    const getTill = vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "stripe_terminal",
      capabilities: CARD_AND_CASH,
      activeReaders: [{ id: "r-1", name: "Barra", provider: "stripe_terminal" }],
      defaultReaderId: "r-1",
      setupRevision: "before",
    });
    const menuState = vi.fn().mockResolvedValue({
      service: offers.service,
      menus: [],
      unavailable: { products: [], optionLabels: [] },
      defaultMenuId: null,
      liveFields: "same",
      setupRevision: "after",
    });
    const el = await openPay(box, { api: { getTill, menuState } });
    await wholeBillTip(el, 10);
    getTill.mockResolvedValue({
      ...(await getTill()),
      setupRevision: "after",
      tipRates: ["4", "8", "16"],
    });
    vi.advanceTimersByTime(15_000);
    await flush(el);
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.44");
    await changeTip(el, 1, 3);
    expect(
      [...guest(el)!.shadowRoot!.querySelectorAll("[data-guest-tip]")].map((tile) =>
        tile.getAttribute("data-guest-tip"),
      ),
    ).toEqual(["4", "8", "10", "16"]);
    expect(chosen(el)).toBe("10");
    await acceptAgreedTip(el);
    await expect.poll(() => amount(el)).toBe(money("26.88"));
  });

  it.each(["nobody asked", "Change, then Back"])(
    "gives each share the rate agreed on the whole bill (%s)",
    async (steps) => {
      const box = boxOf();
      const el = await openPay(box);
      await wholeBillTip(el, 10);
      await expect.poll(() => amount(el)).toBe(money("80.63"));
      await split(el, 3);
      for (const [index, shareOf] of [3, 2, 1].entries()) {
        await tipTaken(el, index + 1, 3, "2.44");
        await expect.poll(() => focused(el)?.localName).toBe("wt-top-bar");
        if (steps !== "nobody asked") {
          await changeTip(el, index + 1, 3);
          expect(chosen(el)).toBe("10");
          await tap(el, "[data-guest-tip-back]");
          await tipTaken(el, index + 1, 3, "2.44");
          await expect.poll(() => focused(el)?.matches("[data-share-tip-change]")).toBe(true);
        }
        await charge(el);
        await expect.poll(() => box.sent()).toHaveLength(index + 1);
        expect(box.sent()[index]).toMatchObject({ kind: "share", shareOf });
        if (shareOf > 1) await next(el);
      }
      await expect.poll(() => settledShown(el)).not.toBeNull();
      expect(box.tips()).toEqual(["2.44", "2.44", "2.44"]);
    },
  );

  it("shares out a typed total's tip to the cent", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTotal(el);
    await expect.poll(() => amount(el)).toBe(money("80.00"));
    await split(el, 3);
    for (const n of [1, 2, 3]) {
      await tipTaken(el, n, 3, n === 1 ? "2.24" : "2.23");
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(n);
      if (n < 3) await next(el);
    }
    await expect.poll(() => settledShown(el)).not.toBeNull();
    expect(box.tips()).toEqual(["2.24", "2.23", "2.23"]);
  });

  it("shares out the rest of a typed total's tip when the number of guests changes midway", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTotal(el);
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.24");
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-paid-change-count]")!.click();
    await expect.poll(() => splitShown(el)).not.toBeNull();
    await split(el, 3);
    for (const n of [2, 3, 4]) {
      await tipTaken(el, n, 4, n === 4 ? "1.48" : "1.49");
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(n);
      if (n < 4) await next(el);
    }
    await expect.poll(() => settledShown(el)).not.toBeNull();
    expect(box.tips()).toEqual(["2.24", "1.49", "1.49", "1.48"]);
  });

  it("never raises the others' parts of a typed total's tip when a guest takes No tip", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTotal(el);
    await split(el, 3);
    for (const n of [1, 2, 3]) {
      await tipTaken(el, n, 3, n === 1 ? "2.24" : "2.23");
      if (n === 1) {
        await changeTip(el, 1, 3);
        await tap(el, "[data-guest-done]");
        await expect.poll(() => focused(el)?.localName).toBe("wt-top-bar");
      }
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(n);
      if (n < 3) await next(el);
    }
    await expect.poll(() => settledShown(el)).not.toBeNull();
    expect(box.tips()).toEqual([null, "2.23", "2.23"]);
  });

  /** €10.00 agreed on the whole bill, then the bill split between four guests. */
  async function tenEurosForFour(box: ReturnType<typeof boxOf>): Promise<TillApp> {
    const el = await openPay(box);
    await wholeBillTotal(el, "83.30");
    await split(el, 4);
    await tipTaken(el, 1, 4, "2.50");
    return el;
  }

  /** The guest paying gives `tip` in place of their part, on a share of €18.33. */
  async function givesInstead(el: TillApp, tip: string): Promise<void> {
    await changeTip(el, 1, 4);
    await tap(el, "[data-guest-custom]");
    const field = inGuest(el, "wt-price-input")!.shadowRoot!.querySelector("input")!;
    await userEvent.fill(field, moneyPlus("18.33", tip));
    await tap(el, "[data-guest-tip-done]");
    await tipTaken(el, 1, 4, tip);
    await charge(el);
    await next(el);
  }

  it("keeps the others' equal parts of a typed tip once a guest pays cash, also after Pay is opened again", async () => {
    const box = boxOf();
    const el = await tenEurosForFour(box);
    await readyBillCharge(el);
    await choosePayMethod(el, "cash");
    history.back();
    await tipTaken(el, 1, 4, "2.50");
    await choosePayMethod(el, "cash");
    await takeCash(el, { tendered: "40" });
    await next(el);
    await tipTaken(el, 2, 4, "2.50");
    await closeBillPay(el);
    pastEarlyPress();
    tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await split(el, 3);
    for (const n of [2, 3, 4]) {
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(n);
      if (n < 4) await next(el);
    }
    expect(box.tips()).toEqual([null, "2.50", "2.50", "2.50"]);
  });

  it("works out the next guest's part again when the tip an earlier one gave is given back", async () => {
    const box = boxOf();
    const el = await tenEurosForFour(box);
    await givesInstead(el, "4.00");
    await tipTaken(el, 2, 4, "2.00");
    box.payments[0]!.refunds.push({
      appliedAmount: "0.00",
      tipAmount: "4.00",
      state: "completed",
    } as BillPaymentView["refunds"][number]);
    await dialog(el)!.keep!.reread();
    await tipTaken(el, 2, 4, "2.50");
  });

  it("asks the next guest once an earlier one gave the whole of a typed tip", async () => {
    const el = await tenEurosForFour(boxOf());
    await givesInstead(el, "10.00");
    await guestAsked(el, 2, 4);
    expect(chosen(el)).toBeNull();
  });

  it("asks once somebody has paid by phone since the table typed its tip, where Skip leaves none", async () => {
    const box = boxOf();
    const el = await tenEurosForFour(box);
    box.payments.push(
      cardPaymentOf({ id: "phone", applied: "13.30", tip: "0.00", entry: "online" }),
    );
    await dialog(el)!.keep!.reread();
    await guestAsked(el, 1, 4);
    expect(chosen(el)).toBeNull();
    await tap(el, "[data-guest-skip]");
    await charge(el);
    await next(el);
    await guestAsked(el, 2, 4);
    expect(box.tips()).toEqual([null]);
  });

  it("shares out the whole agreed tip when the bill still holds an earlier one", async () => {
    const earlier = cardPaymentOf({
      id: "pay-0",
      applied: "10.00",
      tip: "1.00",
      refunds: [
        {
          id: "refund-1",
          refundId: "refund-1",
          method: "card",
          appliedAmount: "10.00",
          tipAmount: "0.00",
          reason: "wrong bill",
          state: "completed",
          createdAt: "2026-09-30T20:05:00.000Z",
        } as unknown as BillPaymentView["refunds"][number],
      ],
    });
    const box = boxOf([], [earlier]);
    const el = await openPay(box);
    await wholeBillTotal(el);
    await split(el, 3);
    for (const n of [1, 2, 3]) {
      await tipTaken(el, n, 3, n === 1 ? "2.24" : "2.23");
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(n);
      if (n < 3) await next(el);
    }
    expect(box.tips()).toEqual(["2.24", "2.23", "2.23"]);
  });

  it.each<[string, (el: TillApp) => Promise<void>]>([
    ["removes the tip", async (el) => removeTip(el)],
    [
      "types another tip",
      async (el) => {
        await removeTip(el);
        await type(el, "cardTip", "5");
      },
    ],
  ])(
    "opens the share with nothing chosen once the waiter %s on Whole bill",
    async (_name, waiter) => {
      const box = boxOf();
      const el = await openPay(box);
      await wholeBillTip(el, 10);
      await waiter(el);
      await split(el, 3);
      await guestAsked(el, 1, 3);
      expect(chosen(el)).toBeNull();
      await tap(el, "[data-guest-skip]");
      await charge(el);
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(box.tips()).toEqual([null]);
    },
  );

  async function removeTip(el: TillApp) {
    await expect.poll(() => amount(el)).toBe(money("80.63"));
    inDialog(el, "[data-quiet-pay-tip]")!.click();
    await flush(el);
    await expect.poll(() => amount(el)).toBe(money("73.30"));
  }

  it("takes the share only in cash after a tip on the share", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await split(el, 3);
    await guestAsked(el, 1, 3);
    await tap(el, '[data-guest-tip="10"]');
    await expect.poll(() => amount(el)).toBe(money("26.88"));
    await readyBillCharge(el);
    await choosePayMethod(el, "cash");
    await takeCash(el, { tendered: "40" });

    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.sent()).toHaveLength(1);
    expect(box.sent()[0]).toMatchObject({ kind: "share", shareOf: 3, method: "cash" });
    expect(box.sent()[0]).not.toHaveProperty("addedTip");
  });

  it("keeps the tip and asks no second time when the card is refused straight away", async () => {
    const box = boxOf(["declined"]);
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await split(el, 3);
    await guestAsked(el, 1, 3);
    await tap(el, '[data-guest-tip="10"]');
    await charge(el);

    await expect.poll(() => dialog(el)?.refusal?.code).toBe("declined");
    await expect.poll(() => quietPay(el)).not.toBeNull();
    expect(share(el)).toBeNull();
    expect(amount(el)).toBe(money("26.88"));
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.tips()).toEqual(["2.44", "2.44"]);
    expect(box.payments.map(({ state, tip }) => [state, tip])).toEqual([
      ["declined", "2.44"],
      ["received", "2.44"],
    ]);
  });

  it.each<[string, object]>([
    ["tips are off", { tipsEnabled: false }],
    [
      "the device takes no card",
      { cardProvider: "none", activeReaders: [], capabilities: ["print-receipt", "take-cash"] },
    ],
  ])("goes straight to each share's Pay when %s", async (_name, tillOver) => {
    const box = boxOf();
    const el = await openPay(box, { tillOver });
    if (guest(el) !== null) await tap(el, "[data-guest-done]");
    await split(el, 3);
    await expect.poll(() => quietPay(el)).not.toBeNull();
    expect(guest(el)).toBeNull();
    const payCash = async () => {
      await expect
        .poll(() => inDialog(el, "[data-pay-own-receipt] wt-segmented-control"))
        .not.toBeNull();
      await answerOwnReceipt(el, "no");
      await choosePayMethod(el, "cash");
      await takeCash(el, { tendered: "40" });
      await expect.poll(() => paidScreen(el)).not.toBeNull();
    };
    await payCash();
    await next(el);
    await expect.poll(() => quietPay(el)).not.toBeNull();
    expect(guest(el)).toBeNull();
    await payCash();
    expect(box.tips()).toEqual([null, null]);
  });

  it("goes to Pay with no tip when the device stops taking cards while the guest chooses", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTip(el, 10);
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.44");
    await changeTip(el, 1, 3);
    await tap(el, "[data-guest-custom]");
    dialog(el)!.cardReader = "none";

    await expect.poll(() => quietPay(el)).not.toBeNull();
    expect(guest(el)).toBeNull();
    expect(location.pathname).toMatch(/\/payment\/share$/);
    expect(amount(el)).toBe(money("24.44"));
    dialog(el)!.cardReader = "stripe_terminal";
    await flush(el);
    expect(guest(el)).toBeNull();
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.tips()).toEqual([null]);
  });

  it("forgets a share's tip the guest chose when the guests are counted again", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await split(el, 3);
    await guestAsked(el, 1, 3);
    await tap(el, '[data-guest-tip="10"]');
    await expect.poll(() => amount(el)).toBe(money("26.88"));
    await split(el, 2);
    await guestAsked(el, 1, 2);
    expect(chosen(el)).toBeNull();
    await tap(el, "[data-guest-skip]");
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.sent()[0]).toMatchObject({ shareOf: 2 });
    expect(box.tips()).toEqual([null]);
  });

  it("charges the whole bill with neither the share's tip nor the agreed one after going back to it", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTip(el, 10);
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.44");
    await changeTip(el, 1, 3);
    await tap(el, "[data-guest-done]");
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.44");
    history.back();
    await expect.poll(() => splitShown(el)).not.toBeNull();
    history.back();
    await expect.poll(() => splitShown(el)).toBeNull();
    const whole = () =>
      dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        '[data-quiet-pay-way="whole"]',
      )!;
    expect(whole().hint).toBe(money(TOTAL));
    expect(amount(el)).toBe(money("24.44"));
    await choosePayWay(el, "whole");
    await expect.poll(() => amount(el)).toBe(money(TOTAL));
    await charge(el);
    await expect.poll(() => settledShown(el)).not.toBeNull();
    expect(box.tips()).toEqual([null]);
  });

  it("charges the rest of the bill with no tip once a guest has paid part of the agreed one", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTotal(el);
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.24");
    await charge(el);
    await next(el);
    await tipTaken(el, 2, 3, "2.23");
    history.back();
    await expect.poll(() => splitShown(el)).not.toBeNull();
    history.back();
    await expect.poll(() => splitShown(el)).toBeNull();
    await choosePayWay(el, "whole");
    await expect.poll(() => amount(el)).toBe(money("48.86"));
    await charge(el);
    await expect.poll(() => settledShown(el)).not.toBeNull();
    expect(box.tips()).toEqual(["2.24", null]);
  });

  it("goes on to the next guest after the browser's Back from Paid", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTip(el, 10);
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.44");
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(tipRow(el)).toBeNull();
    history.back();

    await tipTaken(el, 2, 3, "2.44");
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.tips()).toEqual(["2.44", "2.44"]);
  });

  it.each([true, false])(
    "steps Back from the custom amount to the share, then to Split equally (phone: %s)",
    async (phone) => {
      const box = boxOf();
      const el = await openPay(box, { phone });
      await tap(el, "[data-guest-skip]");
      await split(el, 3);
      await guestAsked(el, 1, 3);
      const sharePath = location.pathname;
      expect(sharePath).toMatch(/\/payment\/share$/);
      await tap(el, "[data-guest-custom]");
      expect(location.pathname).not.toBe(sharePath);
      await typeOnPad(el, "30");

      if (phone) history.back();
      else await userEvent.keyboard("{Escape}");
      await expect
        .poll(() => text(inGuest(el, "h2")))
        .toBe(guestBillLabelsFor("es-ES").shareHeading);
      await expect.poll(() => location.pathname).toBe(sharePath);
      expect(quietPay(el)).toBeNull();
      await tap(el, "[data-guest-custom]");
      await tap(el, "[data-guest-tip-done]");
      await expect.poll(() => amount(el)).toBe(money("30.00"));
      await expect.poll(() => location.pathname).toBe(sharePath);

      history.back();
      await expect.poll(() => splitShown(el)).not.toBeNull();
      await split(el, 3);
      await guestAsked(el, 1, 3);
      history.back();
      await expect.poll(() => splitShown(el)).not.toBeNull();
      expect(guest(el)).toBeNull();
      expect(location.pathname).toMatch(/\/payment\/split$/);
      history.back();
      await expect.poll(() => quietPay(el)).not.toBeNull();
      expect(guest(el)).toBeNull();
    },
  );

  it("shows neither the row nor an amount while the bill's balance is read, then the agreed part", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTotal(el);
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.24");
    await readyBillCharge(el);
    const balance = dialog(el)!.balance;
    dialog(el)!.balance = null;
    await flush(el);
    expect(guest(el)).toBeNull();
    expect(tipRow(el)).toBeNull();
    expect(amount(el)).toBe("");

    dialog(el)!.balance = balance;
    await flush(el);
    await tipTaken(el, 1, 3, "2.24");
    await charge(el);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    expect(box.tips()).toEqual(["2.24"]);
  });

  it("opens in the language the guests last picked, or the receipt's", async () => {
    const box = boxOf([], [cardPaymentOf({ id: "pay-0", applied: "13.30", tip: "0.00" })]);
    const el = await openPay(box, {
      tillOver: { receiptLanguages: ["es-ES", "en-GB"], invoiceLocale: "es-ES" },
    });
    expect(guest(el)).toBeNull();
    await split(el, 2);
    await guestAsked(el, 1, 2);
    expect(text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("es-ES").shareHeading);
    expect(text(inGuest(el, "[data-guest-venue]"))).toBe("Bar Sur");
    expect(text(inGuest(el, "wt-amount-block"))).toBe(inSpanish("30.00"));
    expect(text(inGuest(el, "[data-guest-when]"))).toContain(inSpanish(TOTAL));
    guest(el)!.dispatchEvent(new CustomEvent("guest-bill-language", { detail: { code: "en-GB" } }));
    await flush(el);
    expect(text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("en-GB").shareHeading);
    await tap(el, "[data-guest-skip]");
    await charge(el);
    await next(el);
    await guestAsked(el, 2, 2);
    expect(text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("en-GB").shareHeading);
    expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.ariaLabel).toBe(
      guestBillLabelsFor("en-GB").shareHeading,
    );
  });

  it("shows a refusal that arrived under the guest's screen once it hands back", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await split(el, 3);
    await guestAsked(el, 1, 3);
    dialog(el)!.refusal = { code: "unread" };
    await flush(el);
    await guestAsked(el, 1, 3);
    await tap(el, '[data-guest-tip="10"]');

    await expect
      .poll(() => quietPay(el)?.querySelector("wt-form-actions")?.error)
      .toBe(t("bill_pay.read_failed"));
  });

  it("opens a phone's device sheet only once the guest hands back", async () => {
    const box = boxOf();
    const el = await openPay(box, { phone: true });
    await tap(el, "[data-guest-skip]");
    await split(el, 3);
    await guestAsked(el, 1, 3);
    dialog(el)!.equipment = equipmentWith(null);
    dialog(el)!.fixedReader = null;
    await flush(el);
    expect(share(el)).not.toBeNull();
    expect(deviceSheetOpen(el)).toBe(false);
    await tap(el, "[data-guest-skip]");
    await expect.poll(() => deviceSheetOpen(el)).toBe(true);
  });

  describe("once another till's payment has changed the share a guest handed back", () => {
    /** Guest 1 of 3 hands back €24.44 with the tip `choose` leaves, asked unless `whole` agreed one;
     * then €13.30 is paid elsewhere, so each share is €20.00. */
    async function handedBack(
      choose: (el: TillApp) => Promise<void>,
      { phone, tillOver }: { phone?: boolean; tillOver?: object } = {},
      whole?: (el: TillApp) => Promise<void>,
    ) {
      const box = boxOf();
      const el = await openPay(box, { phone, tillOver });
      await (whole ? whole(el) : tap(el, "[data-guest-skip]"));
      await split(el, 3);
      if (!whole) {
        await guestAsked(el, 1, 3);
        expect(share(el)!.share!.amount).toBe("24.44");
      }
      await choose(el);
      await readyBillCharge(el);
      const paidElsewhere = () =>
        box.payments.push(cardPaymentOf({ id: "elsewhere", applied: "13.30", tip: "0.00" }));
      return { box, el, paidElsewhere };
    }
    const reread = async (el: TillApp) => {
      await dialog(el)!.keep!.reread();
      await flush(el);
    };
    const tenPercent = async (el: TillApp) => {
      await tap(el, '[data-guest-tip="10"]');
      await expect.poll(() => amount(el)).toBe(money("26.88"));
    };
    const askedAgain = async (el: TillApp) => {
      await guestAsked(el, 1, 3);
      await expect.poll(() => share(el)?.share?.amount).toBe("20.00");
      await expect.poll(() => location.pathname).toMatch(/\/payment\/share$/);
    };

    it.each<[string, (el: TillApp) => Promise<void>]>([
      ["the till reads the bill again", reread],
      ["the box answers Charge with another price", charge],
    ])("asks the guest again, with nothing chosen, when %s", async (_name, found) => {
      const { box, el, paidElsewhere } = await handedBack(tenPercent);
      paidElsewhere();
      await found(el);

      await askedAgain(el);
      expect(chosen(el)).toBeNull();
      expect(box.sent()).toEqual([]);
      await tap(el, '[data-guest-tip="10"]');
      await expect.poll(() => amount(el)).toBe(money("22.00"));
      await charge(el);
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(box.sent()).toHaveLength(1);
      expect(box.sent()[0]).toMatchObject({ shareOf: 3, applied: "20.00", addedTip: "2.00" });
    });

    it("shows the guest the price the box answered Charge with, the bill not yet read again", async () => {
      const { box, el, paidElsewhere } = await handedBack(tenPercent);
      paidElsewhere();
      const price = box.api.previewBillPayment.getMockImplementation()!;
      box.api.previewBillPayment
        .mockImplementation(() => new Promise(() => {}))
        .mockImplementationOnce(price);
      await charge(el);
      await guestAsked(el, 1, 3);
      expect(dialog(el)!.balance!.outstanding).toBe(TOTAL);
      expect(share(el)!.share!.amount).toBe("20.00");
      expect(box.sent()).toEqual([]);
    });

    it("drops the tip and asks nobody on a device that has stopped taking cards", async () => {
      const { el, paidElsewhere } = await handedBack(tenPercent);
      dialog(el)!.cardReader = "none";
      await flush(el);
      expect(amount(el)).toBe(money("26.88"));
      paidElsewhere();
      await reread(el);
      await expect.poll(() => amount(el)).toBe(money("20.00"));
      expect(guest(el)).toBeNull();
    });

    const changedAndBack = async (el: TillApp) => {
      await changeTip(el, 1, 3);
      await tap(el, "[data-guest-tip-back]");
    };
    it.each<[string, (el: TillApp) => Promise<void>, string]>([
      ["10%", (el) => wholeBillTip(el, 10), "2.00"],
      ["a typed total", wholeBillTotal, "2.24"],
    ])(
      "works out the guest's part of %s the table agreed again, asking nobody",
      async (_name, whole, tip) => {
        const { box, el, paidElsewhere } = await handedBack(changedAndBack, {}, whole);
        paidElsewhere();
        await reread(el);
        await tipTaken(el, 1, 3, tip);
        expect(amount(el)).toBe(money(moneyPlus("20.00", tip)));
        await charge(el);
        await expect.poll(() => paidScreen(el)).not.toBeNull();
        expect(box.sent()[0]).toMatchObject({ applied: "20.00", addedTip: tip });
      },
    );

    it("asks a guest who changed the table's tip again, with nothing chosen", async () => {
      const five = async (el: TillApp) => {
        await changeTip(el, 1, 3);
        await tap(el, '[data-guest-tip="5"]');
        await tipTaken(el, 1, 3, "1.22");
        await changeTip(el, 1, 3);
        expect(chosen(el)).toBe("5");
        await tap(el, "[data-guest-tip-back]");
      };
      const { el, paidElsewhere } = await handedBack(five, {}, (el) => wholeBillTip(el, 10));
      paidElsewhere();
      await reread(el);
      await askedAgain(el);
      expect(chosen(el)).toBeNull();
    });

    it("does not ask again when the guest left no tip", async () => {
      const { box, el, paidElsewhere } = await handedBack((el) => tap(el, "[data-guest-done]"));
      paidElsewhere();
      await reread(el);
      await expect.poll(() => amount(el)).toBe(money("20.00"));
      await charge(el);
      expect(guest(el)).toBeNull();
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(box.sent()[0]).toMatchObject({ applied: "20.00" });
      expect(box.tips()).toEqual([null]);
    });

    it("keeps the tip when the bill changes and the share does not", async () => {
      const { box, el } = await handedBack(tenPercent);
      const reads = box.api.previewBillPayment.mock.calls.length;
      box.bill.total = "73.32";
      await reread(el);
      await expect.poll(() => box.api.previewBillPayment.mock.calls.length).toBeGreaterThan(reads);
      await charge(el);
      expect(guest(el)).toBeNull();
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(box.sent()[0]).toMatchObject({ applied: "24.44", addedTip: "2.44" });
    });

    it("keeps a whole bill's tip, and shows the guest nothing again", async () => {
      const box = boxOf();
      const el = await openPay(box);
      await wholeBillTip(el, 10);
      await expect.poll(() => amount(el)).toBe(money("80.63"));
      box.payments.push(cardPaymentOf({ id: "elsewhere", applied: "13.30", tip: "0.00" }));
      await reread(el);
      await expect.poll(() => amount(el)).toBe(money("67.33"));
      await charge(el);
      expect(guest(el)).toBeNull();
      await expect.poll(() => box.tips()).toEqual(["7.33"]);
    });

    it("leaves the waiter in Cash, which takes the new share alone", async () => {
      const { box, el, paidElsewhere } = await handedBack(tenPercent);
      await choosePayMethod(el, "cash");
      paidElsewhere();
      await reread(el);
      expect(guest(el)).toBeNull();
      await takeCash(el, { tendered: "40" });
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(box.sent()).toHaveLength(1);
      expect(box.sent()[0]).toMatchObject({ method: "cash", applied: "20.00" });
      expect(box.tips()).toEqual([null]);
    });

    it("asks the guest again once the waiter goes back from Cash", async () => {
      const { box, el, paidElsewhere } = await handedBack(tenPercent);
      await choosePayMethod(el, "cash");
      paidElsewhere();
      await reread(el);
      expect(guest(el)).toBeNull();
      expect(location.pathname).toMatch(/\/payment\/cash$/);
      history.back();
      await askedAgain(el);
      await tap(el, "[data-guest-done]");
      await charge(el);
      await expect.poll(() => box.tips()).toEqual([null]);
    });

    it("leaves the other card machine's screen to ask the guest again", async () => {
      const { box, el, paidElsewhere } = await handedBack(tenPercent, {
        tillOver: {
          capabilities: [...CARD_AND_CASH, "hand-keyed-card-payment"],
          otherCardMachines: [{ id: "terrace", name: "Terrace terminal", paysInto: "other" }],
        },
      });
      const record = async () => {
        await press(el, "[data-quiet-pay-manual]");
        await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      };
      await record();
      expect(location.pathname).toMatch(/\/payment\/other-card$/);
      paidElsewhere();
      await press(el, "[data-pay-continue]");

      await askedAgain(el);
      expect(inDialog(el, "[data-pay-continue]")).toBeNull();
      expect(box.sent()).toEqual([]);
      await tap(el, '[data-guest-tip="10"]');
      await expect.poll(() => amount(el)).toBe(money("22.00"));
      await readyBillCharge(el);
      await record();
      await press(el, "[data-pay-continue]");
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(box.sent()).toHaveLength(1);
      expect(box.sent()[0]).toMatchObject({
        entry: "manual",
        applied: "20.00",
        addedTip: "2.00",
      });
    });

    it("goes back to Split equally from the guest asked again over the other card machine", async () => {
      const { el, paidElsewhere } = await handedBack(tenPercent, {
        tillOver: { capabilities: [...CARD_AND_CASH, "hand-keyed-card-payment"] },
      });
      await press(el, "[data-quiet-pay-manual]");
      paidElsewhere();
      await reread(el);
      await askedAgain(el);
      await tap(el, "[data-guest-custom]");
      history.back();
      await askedAgain(el);
      history.back();
      await expect.poll(() => splitShown(el)).not.toBeNull();
      expect(guest(el)).toBeNull();
    });

    it("closes a phone's device sheet to ask the guest again", async () => {
      const { box, el, paidElsewhere } = await handedBack(tenPercent, { phone: true });
      await openDeviceSheet(el);
      expect(deviceSheetOpen(el)).toBe(true);
      paidElsewhere();
      await reread(el);
      await askedAgain(el);
      await tap(el, "[data-guest-done]");
      await charge(el);
      expect(deviceSheetOpen(el)).toBe(false);
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(box.tips()).toEqual([null]);
    });

    it("sends no old tip from the second card's question", async () => {
      const box = boxOf([], [cardPaymentOf({ id: "pay-0", state: "pending", applied: "13.30" })]);
      const el = await openPay(box);
      await split(el, 3);
      await guestAsked(el, 1, 3);
      await tap(el, '[data-guest-tip="10"]');
      await expect.poll(() => amount(el)).toBe(money("22.00"));
      await charge(el);
      const take = () => inDialog(el, "[data-pay-card-ask-take]");
      await expect.poll(take).not.toBeNull();
      box.payments.push(cardPaymentOf({ id: "elsewhere", applied: "30.00", tip: "0.00" }));
      take()!.click();
      await flush(el);

      await guestAsked(el, 1, 3);
      await expect.poll(() => share(el)?.share?.amount).toBe("10.00");
      expect(location.pathname).toMatch(/\/payment\/share$/);
      expect(box.sent()).toEqual([]);
    });

    it("leaves the guest's own card alone while it is out, and their tip when it is refused", async () => {
      const { box, el } = await handedBack(tenPercent);
      const take = box.api.takeBillPayment.getMockImplementation()!;
      let refuse!: () => void;
      box.api.takeBillPayment.mockImplementationOnce(async (_id, request) => {
        const own = cardPaymentOf({
          id: "own",
          submissionId: request.submissionId,
          kind: "share",
          shareOf: 3,
          applied: request.applied,
          tip: request.addedTip!,
          state: "pending",
        });
        box.payments.push(own);
        await new Promise<void>((resolve) => (refuse = resolve));
        own.state = "declined";
        return {
          outcome: "declined",
          payment: structuredClone(own),
          balance: await box.api.getBillBalance(),
        };
      });
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(1);
      const quote = dialog(el)!.checkedQuote!;
      dialog(el)!.checkedQuote = { ...quote, preview: { ...quote.preview!, applied: "16.29" } };
      await flush(el);
      dialog(el)!.checkedQuote = quote;
      await reread(el);
      expect(dialog(el)!.balance!.outstanding).toBe("48.86");
      expect(guest(el)).toBeNull();
      refuse();
      await expect.poll(() => dialog(el)?.refusal?.code).toBe("declined");
      await expect.poll(() => amount(el)).toBe(money("26.88"));
      expect(guest(el)).toBeNull();

      box.api.takeBillPayment.mockImplementation(take);
      await charge(el);
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(guest(el)).toBeNull();
      expect(box.tips()).toEqual(["2.44", "2.44"]);
    });

    it("leaves the guest's own card alone while the till does not know whether it was charged", async () => {
      const { box, el } = await handedBack(tenPercent);
      box.api.takeBillPayment.mockImplementationOnce(async (_id, request) => {
        box.payments.push(
          cardPaymentOf({
            id: "own",
            submissionId: request.submissionId,
            kind: "share",
            shareOf: 3,
            applied: request.applied,
            tip: request.addedTip!,
            state: "pending",
          }),
        );
        throw { code: "storage.disk_full" };
      });
      await charge(el);
      await expect.poll(() => dialog(el)?.confirmationLocked).toBe(true);
      await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("48.86");
      expect(guest(el)).toBeNull();

      box.payments[0]!.state = "declined";
      await reread(el);
      await expect.poll(() => dialog(el)?.confirmationLocked).toBe(false);
      await expect.poll(() => amount(el)).toBe(money("26.88"));
      expect(guest(el)).toBeNull();
      await charge(el);
      await expect.poll(() => paidScreen(el)).not.toBeNull();
      expect(box.tips()).toEqual(["2.44", "2.44"]);
    });
  });

  it("shares out no more than was agreed when an earlier guest's tip is given back between guests", async () => {
    const refund = (id: string, appliedAmount: string, tipAmount: string) => ({
      id,
      paymentId: "pay-0",
      submissionId: id,
      appliedAmount,
      tipAmount,
      reason: "wrong bill",
      state: "completed" as const,
      createdAt: "2026-09-30T20:05:00.000Z",
      completedAt: "2026-09-30T20:05:00.000Z",
    });
    const earlier = cardPaymentOf({
      id: "pay-0",
      applied: "10.00",
      tip: "2.00",
      refunds: [refund("refund-1", "10.00", "0.00")],
    });
    const box = boxOf([], [earlier]);
    const el = await openPay(box);
    await wholeBillTotal(el);
    await split(el, 3);
    for (const n of [1, 2, 3]) {
      await tipTaken(el, n, 3, n === 1 ? "2.24" : "2.23");
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(n);
      if (n === 1) {
        box.payments[0]!.refunds.push(refund("refund-2", "0.00", "2.00"));
        await dialog(el)!.keep!.reread();
      }
      if (n < 3) await next(el);
    }
    expect(box.tips()).toEqual(["2.24", "2.23", "2.23"]);
  });

  it("keeps the guest's language, typing and focus when the app draws Pay again", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await wholeBillTip(el, 10);
    await split(el, 3);
    await tipTaken(el, 1, 3, "2.44");
    await changeTip(el, 1, 3);
    const screen = guest(el)!;
    screen.dispatchEvent(new CustomEvent("guest-bill-language", { detail: { code: "en-GB" } }));
    await flush(el);
    const redraw = async () => {
      const facts = dialog(el)!.guestFacts;
      el.requestUpdate();
      await flush(el);
      expect(dialog(el)!.guestFacts).not.toBe(facts);
      expect(guest(el)).toBe(screen);
      expect(screen.picked).toBe("en-GB");
    };
    const tile = inGuest(el, '[data-guest-tip="15"]')!;
    tile.focus();
    await redraw();
    expect(chosen(el)).toBe("10");
    expect(screen.shadowRoot!.activeElement).toBe(tile);

    await tap(el, "[data-guest-custom]");
    await typeOnPad(el, "30");
    const field = inGuest(el, "wt-price-input")!.shadowRoot!.querySelector("input")!;
    field.focus();
    const typed = field.value;
    expect(typed).toBe("30");
    await redraw();
    expect(field.value).toBe(typed);
    expect((field.getRootNode() as ShadowRoot).activeElement).toBe(field);
    await tap(el, "[data-guest-tip-done]");
    await expect.poll(() => amount(el)).toBe(money("30.00"));
  });

  describe("on a printed bill, reopened to be split", () => {
    const printed = billOf({
      total: TOTAL,
      outstanding: TOTAL,
      status: "placed",
      receiptAvailable: true,
      invoiceNumber: "A/7",
    });
    const reopenDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-cancel-credit-dialog");

    async function openPrinted(over: object = {}) {
      const box = boxOf();
      let bills = [printed];
      const balance = box.api.getBillBalance.getMockImplementation()!;
      const splitAfterPrint = vi.fn(async () => {
        box.bill.id = "wo-5";
        bills = [
          { ...printed, status: "abandoned", outstanding: "0.00" },
          billOf({
            workingOrderId: "wo-5",
            reopenedFrom: "wo-4",
            total: TOTAL,
            outstanding: TOTAL,
          }),
        ];
        return { billId: "wo-5", correctiveNumber: "R/3" };
      });
      const el = await openPay(box, {
        tillOver: { capabilities: [...CARD_AND_CASH, "take-orders"] },
        api: {
          getPartyBills: vi.fn(async () => bills),
          getBillBalance: vi.fn(async () => {
            const now = await balance();
            return box.bill.id === "wo-5"
              ? now
              : { ...now, status: "placed" as const, saleId: "printed-sale" };
          }),
          splitAfterPrint,
          ...over,
        },
      });
      return { box, el, splitAfterPrint };
    }

    async function pressWay(el: TillApp, way: "share" | "contribution") {
      await choosePayWay(el, way);
      await expect.poll(() => reopenDialog(el)).not.toBeNull();
      await reopenDialog(el)!.updateComplete;
    }
    const inReopen = (el: TillApp, selector: string) =>
      reopenDialog(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!;
    async function reopen(el: TillApp, way: "share" | "contribution") {
      await pressWay(el, way);
      inReopen(el, "[data-cancel-credit-confirm]").click();
      await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-5");
      await expect.poll(() => splitShown(el) ?? inDialog(el, "[data-amount-pay]")).not.toBeNull();
    }

    it.each<[string, (el: TillApp) => Promise<void>, string[]]>([
      ["10%", (el) => wholeBillTip(el, 10), ["2.44", "2.44", "2.44"]],
      ["a typed total", wholeBillTotal, ["2.24", "2.23", "2.23"]],
    ])("gives each share the part of %s agreed before", async (_name, whole, tips) => {
      const { box, el } = await openPrinted();
      await whole(el);
      await reopen(el, "share");
      await split(el, 3);
      for (const n of [1, 2, 3]) {
        await tipTaken(el, n, 3, tips[n - 1]!);
        await charge(el);
        await expect.poll(() => box.sent()).toHaveLength(n);
        if (n < 3) await next(el);
      }
      expect(box.tips()).toEqual(tips);
      expect(box.api.takeBillPayment.mock.calls.map(([id]) => id)).toEqual([
        "wo-5",
        "wo-5",
        "wo-5",
      ]);
    });

    it("sends no tip with An amount", async () => {
      const { box, el } = await openPrinted();
      await wholeBillTip(el, 10);
      await reopen(el, "contribution");
      await type(el, "amount", "30");
      await reviewAmount(el);
      expect(amount(el)).toBe(money("30.00"));
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(1);
      expect(box.sent()[0]).toMatchObject({ kind: "contribution", amount: "30" });
      expect(box.tips()).toEqual([null]);
    });

    it("sends no tip with the whole of the reopened bill", async () => {
      const { box, el } = await openPrinted();
      await wholeBillTip(el, 10);
      await reopen(el, "share");
      history.back();
      await expect.poll(() => splitShown(el)).toBeNull();
      await expect.poll(() => amount(el)).toBe(money(TOTAL));
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(1);
      expect(box.tips()).toEqual([null]);
    });

    it("opens the share with nothing chosen once the waiter has removed the tip", async () => {
      const { box, el } = await openPrinted();
      await wholeBillTip(el, 10);
      await removeTip(el);
      await reopen(el, "share");
      await split(el, 3);
      await guestAsked(el, 1, 3);
      expect(chosen(el)).toBeNull();
      await tap(el, "[data-guest-skip]");
      await charge(el);
      await expect.poll(() => box.tips()).toEqual([null]);
    });

    it("asks before dropping a tip the waiter typed on Items in place of the agreed one", async () => {
      const { box, el } = await openPrinted({
        previewItemPayment: vi.fn(async (_id: string, ask: ItemPaymentAsk) => ({
          total: "35.00",
          applied: "35.00",
          change: null,
          tip: ask.method === "card" ? (ask.addedTip ?? "0.00") : "0.00",
          bill: {
            lines: [bill120[0]!],
            setMenus: { copies: [], recorded: {}, exact: true, setMenus: [], dishes: [] },
            discounts: [],
          },
        })),
      });
      await wholeBillTip(el, 10);
      await choosePayWay(el, "items");
      await pressPayDish(el, 1);
      await reviewItems(el);
      await itemsAsked(el, "35.00");
      expect(chosen(el)).toBe("10");
      await tap(el, "[data-guest-done]");
      await type(el, "cardTip", "5");
      history.back();
      await expect.poll(() => location.pathname).toMatch(/\/payment\/items$/);
      history.back();
      await expect.poll(() => location.pathname).toMatch(/\/payment\/pay$/);
      await expect.poll(() => amount(el)).toBe(money("78.30"));

      await choosePayWay(el, "share");
      expect(reopenDialog(el)).toBeNull();
      await discardUnsavedLeave(el);
      await expect.poll(() => reopenDialog(el)).not.toBeNull();
      await reopenDialog(el)!.updateComplete;
      inReopen(el, "[data-cancel-credit-confirm]").click();
      await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-5");
      await expect.poll(() => splitShown(el)).not.toBeNull();
      await split(el, 3);
      await guestAsked(el, 1, 3);
      expect(chosen(el)).toBeNull();
      await tap(el, "[data-guest-skip]");
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(1);
      expect(box.tips()).toEqual([null]);
    });

    it("leaves Pay as it was, its tip still on it, when the reopening is cancelled", async () => {
      const { box, el, splitAfterPrint } = await openPrinted();
      await wholeBillTip(el, 10);
      await expect.poll(() => amount(el)).toBe(money("80.63"));
      await pressWay(el, "share");
      inReopen(el, "[data-cancel-credit-close]").click();
      await expect.poll(() => reopenDialog(el)).toBeNull();
      expect(amount(el)).toBe(money("80.63"));
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(1);
      expect(box.tips()).toEqual(["7.33"]);
      expect(box.api.takeBillPayment.mock.calls[0]![0]).toBe("wo-4");
      expect(splitAfterPrint).not.toHaveBeenCalled();
    });
  });

  describe("with a card still in progress on a phone", () => {
    const PENDING_REREAD_MS = 5_000;

    async function guestOnePending(box: ReturnType<typeof boxOf>) {
      const el = await openPay(box, { phone: true });
      await wholeBillTotal(el);
      await split(el, 3);
      await tipTaken(el, 1, 3, "2.24");
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      await charge(el);
      await vi.waitFor(() => expect(inDialog(el, "[data-check-pending]")).not.toBeNull());
      await next(el);
      await tipTaken(el, 2, 3, "2.23");
      return el;
    }

    it("counts its tip in what is left of the agreed one", async () => {
      const box = boxOf(["pending"]);
      const el = await guestOnePending(box);
      for (const n of [2, 3]) {
        await tipTaken(el, n, 3, "2.23");
        await charge(el);
        await vi.waitFor(() => expect(inDialog(el, "[data-pay-card-ask-take]")).not.toBeNull());
        inDialog(el, "[data-pay-card-ask-take]")!.click();
        await flush(el);
        await expect.poll(() => box.sent()).toHaveLength(n);
        if (n < 3) await next(el);
      }
      expect(box.tips()).toEqual(["2.24", "2.23", "2.23"]);
    });

    it("leaves a share's tip out of Whole bill after backing out of the second card's question", async () => {
      const box = boxOf(["pending"]);
      const el = await guestOnePending(box);
      await charge(el);
      const take = () => inDialog(el, "[data-pay-card-ask-take]");
      await expect.poll(take).not.toBeNull();
      await press(el, "[data-pay-card-ask-back]");
      await expect.poll(take).toBeNull();
      history.back();
      await expect.poll(() => splitShown(el)).not.toBeNull();
      history.back();
      await expect.poll(() => splitShown(el)).toBeNull();
      await choosePayWay(el, "whole");
      await expect.poll(() => amount(el)).toBe(money("48.86"));
      await charge(el);
      await expect.poll(take).not.toBeNull();
      take()!.click();
      await flush(el);
      await expect.poll(() => box.sent()).toHaveLength(2);
      expect(box.sent()[1]).toMatchObject({ applied: "48.86" });
      expect(box.tips()).toEqual(["2.24", null]);
    });

    it.each(["[data-guest-custom]", null])(
      "asks guest 1 again once it is declined, from the next guest's screen (over %s)",
      async (over) => {
        const box = boxOf(["pending"]);
        const el = await guestOnePending(box);
        if (over !== null) {
          await changeTip(el, 2, 3);
          await tap(el, over);
        }
        box.payments[0]!.state = "declined";
        await vi.advanceTimersByTimeAsync(PENDING_REREAD_MS);
        await flush(el);

        await expect.poll(() => splitShown(el)).not.toBeNull();
        await expect.poll(() => location.pathname).toMatch(/\/payment\/split$/);
        expect(guest(el)).toBeNull();
        await split(el, 3);
        await tipTaken(el, 1, 3, "2.24");
        await charge(el);
        await expect.poll(() => paidScreen(el)).not.toBeNull();
        expect(box.tips()).toEqual(["2.24", "2.24"]);
        expect(box.sent()[1]).toMatchObject({ kind: "share", shareOf: 3 });
      },
    );
  });
});

/** A €73.20 table bill whose dishes a guest pays for on a bill of their own: Cake and Wine, lines 3
 * and 4, come to €17.70. Each card ends as `outcomes` says in turn, and received once they run out.
 * The last dishes on the bill are paid for as the whole of it. */
function itemsBoxOf(outcomes: ("received" | "declined")[] = []) {
  let lines = [
    line({ lineNo: 1, name: "Rice", unitPriceGross: "30.00" }),
    line({ lineNo: 2, name: "Steak", unitPriceGross: "25.50" }),
    line({ lineNo: 3, name: "Cake", unitPriceGross: "9.20" }),
    line({ lineNo: 4, name: "Wine", unitPriceGross: "8.50" }),
  ];
  const sent: (ItemPaymentRequest | BillPaymentRequest)[] = [];
  const priceOf = (picked: readonly TabLine[]) =>
    toScale(sumDecimals(picked.map(({ unitPriceGross }) => decimal(unitPriceGross))), 2);
  const balance = (): BillBalance => {
    const total = priceOf(lines);
    return balanceOf({ workingOrderId: "wo-4", total, outstanding: total });
  };
  const pickedOf = (ask: ItemPaymentAsk) =>
    lines.filter(({ id }) => ask.picks.some((pick) => pick.lineId === id));
  const price = (ask: ItemPaymentAsk): ItemPaymentPreview => {
    const picked = pickedOf(ask);
    const applied = priceOf(picked);
    const card = ask.method === "card";
    return {
      total: applied,
      applied,
      tip: card ? (ask.addedTip ?? "0.00") : "0.00",
      change: card ? null : (Number(ask.tendered) - Number(applied)).toFixed(2),
      bill: {
        lines: picked,
        setMenus: { copies: [], recorded: {}, exact: true, setMenus: [], dishes: [] },
        discounts: [],
      },
    };
  };
  const outcomeOf = (method: string) =>
    method === "card" ? (outcomes.shift() ?? "received") : "received";
  let paidBills = 0;
  const payForItems = vi.fn(
    async (_id: string, request: ItemPaymentRequest): Promise<ItemPaymentResult> => {
      sent.push(request);
      const { applied, tip, change } = price(request);
      const outcome = outcomeOf(request.method);
      const billId = `wo-${10 + ++paidBills}`;
      if (outcome === "received") lines = lines.filter((each) => !pickedOf(request).includes(each));
      const payment = {
        ...takenOf(
          {
            id: `pay-${paidBills}`,
            method: request.method,
            entry: request.method === "card" ? "reader" : null,
            applied,
            tip,
            tendered: request.method === "cash" ? (request.tendered ?? null) : null,
            change,
            state: outcome === "received" ? "received" : "failed",
          },
          {
            workingOrderId: billId,
            total: applied,
            ...(outcome === "received"
              ? { status: "settled", received: applied, outstanding: "0.00" }
              : { outstanding: applied }),
          },
          outcome === "received" ? invoiceOf(applied) : undefined,
        ),
        outcome,
      };
      return { billId, payment, sourceBalance: balance() };
    },
  );
  const wholePrice = (ask: BillPaymentAsk) => {
    const { outstanding: applied } = balance();
    const tip = ask.method === "card" ? (ask.addedTip ?? "0.00") : "0.00";
    return {
      kind: "allocated" as const,
      applied,
      tip,
      change: ask.method === "card" ? null : (Number(ask.tendered) - Number(applied)).toFixed(2),
      charged: ask.method === "card" ? moneyPlus(applied, tip) : null,
    };
  };
  const takeBillPayment = vi.fn(async (_id: string, request: BillPaymentRequest) => {
    sent.push(request);
    const { applied, tip } = wholePrice(request);
    lines = [];
    return {
      ...takenOf(
        { method: request.method, entry: "reader", applied, tip, tendered: null, change: null },
        { status: "settled", total: applied, received: applied, outstanding: "0.00" },
        invoiceOf(applied),
      ),
    };
  });
  return {
    sent: () => sent,
    tips: () => sent.map((request) => request.addedTip ?? null),
    api: {
      getBillBalance: vi.fn(async () => balance()),
      getPartyBills: vi.fn(async () => [
        billOf({ total: balance().total, outstanding: balance().outstanding }),
      ]),
      getTabLines: vi.fn(async () => ({ lines, revision: 0, receiptTradingName: "Bar Sur" })),
      previewItemPayment: vi.fn(async (_id: string, ask: ItemPaymentAsk) => price(ask)),
      previewBillPayment: vi.fn(async (_id: string, ask: BillPaymentAsk) => wholePrice(ask)),
      payForItems,
      takeBillPayment,
    },
  };
}

/** Items on the dishes of `lineNos`, then Continue. */
async function payForDishes(el: TillApp, lineNos: number[]): Promise<void> {
  await choosePayWay(el, "items");
  for (const lineNo of lineNos) await pressPayDish(el, lineNo);
  await reviewItemsOnly(el);
}

/** The Paid screen's Next guest: choose dishes, the dishes of `lineNos`, then Continue, and waits
 * for the guest's screen on them, priced `price`. */
async function nextGuestPays(el: TillApp, lineNos: number[], price: string): Promise<void> {
  await expect.poll(() => nextGuest(el)).not.toBeNull();
  nextGuest(el)!.click();
  await flush(el);
  await vi.waitFor(() => expect(inDialog(el, "[data-items-continue]")).not.toBeNull());
  for (const lineNo of lineNos) await pressPayDish(el, lineNo);
  await reviewItemsOnly(el);
  await itemsAsked(el, price);
}

/** Waits for the guest's screen on the dishes they pay for, priced `dishes`. */
async function itemsAsked(el: TillApp, dishes: string): Promise<void> {
  await expect.poll(() => share(el)?.share).toMatchObject({ items: true, amount: dishes });
  await share(el)!.updateComplete;
  expect(quietPay(el)).toBeNull();
}

const breakdown = (el: TillApp) => text(inDialog(el, "[data-quiet-pay-breakdown] span"));
const tipButton = (el: TillApp) => text(inDialog(el, "[data-quiet-pay-tip]"));

describe("each guest's tip on the dishes they pay for", () => {
  it("asks the guest on the dishes' price, and charges the dishes with the tip they chose", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await payForDishes(el, [3, 4]);

    await itemsAsked(el, "17.70");
    expect(text(inGuest(el, "wt-amount-block"))).toBe(inSpanish("17.70"));
    expect(chosen(el)).toBeNull();
    await tap(el, '[data-guest-tip="10"]');

    await expect.poll(() => amount(el)).toBe(money("19.47"));
    expect(share(el)).toBeNull();
    expect(breakdown(el)).toBe(
      fill(t("bill_pay.items_breakdown"), { amount: money("17.70"), tip: money("1.77") }),
    );
    expect(tipButton(el)).toBe(t("bill_pay.remove_tip"));
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(1);
    expect(box.sent()[0]).toMatchObject({ method: "card", addedTip: "1.77" });
    expect(box.api.takeBillPayment).not.toHaveBeenCalled();
  });

  it.each([
    ["No tip", "[data-guest-done]"],
    ["Skip", "[data-guest-skip]"],
  ])("charges the dishes with no tip after %s", async (_name, handBack) => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    await tap(el, handBack);
    await expect.poll(() => amount(el)).toBe(money("17.70"));
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(1);
    expect(box.sent()[0]).toMatchObject({ method: "card" });
    expect(box.sent()[0]).not.toHaveProperty("addedTip");
  });
});

describe("each guest's tip on the dishes they pay for, as the waiter moves about Pay", () => {
  it.each([
    ["nothing agreed", null, null, null],
    ["10% agreed", 10, "10", "0.92"],
  ] as const)(
    "asks again on the dishes' new price after Back to the picks (%s)",
    async (_name, agreed, opens, tip) => {
      const box = itemsBoxOf();
      const el = await openPay(box);
      if (agreed === null) await tap(el, "[data-guest-skip]");
      else await wholeBillTip(el, agreed);
      await payForDishes(el, [3, 4]);
      await itemsAsked(el, "17.70");
      await tap(el, '[data-guest-tip="15"]');
      await expect.poll(() => amount(el)).toBe(money("20.36"));

      history.back();
      await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
      expect(guest(el)).toBeNull();
      await pressPayDish(el, 4);
      await reviewItemsOnly(el);
      await itemsAsked(el, "9.20");
      expect(chosen(el)).toBe(opens);
      await tap(el, "[data-guest-skip]");
      await expect
        .poll(() => amount(el))
        .toBe(money(tip === null ? "9.20" : moneyPlus("9.20", tip)));
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(1);
      expect(box.tips()).toEqual([tip]);
    },
  );

  it("takes the dishes alone in cash after a tip on them", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    await tap(el, '[data-guest-tip="10"]');
    await expect.poll(() => amount(el)).toBe(money("19.47"));
    await takeCash(el, { tendered: "20" });
    await expect.poll(() => box.sent()).toHaveLength(1);
    expect(box.sent()[0]).toMatchObject({ method: "cash", tendered: "20" });
    expect(box.sent()[0]).not.toHaveProperty("addedTip");
  });

  it.each([
    ["with tips off", { tipsEnabled: false }, "card"],
    [
      "on a device that takes cash only",
      {
        capabilities: ["print-receipt", "take-cash"],
        cardProvider: "none",
        activeReaders: [],
        defaultReaderId: null,
      },
      "cash",
    ],
  ] as const)("asks the guest nothing %s", async (_name, tillOver, method) => {
    const box = itemsBoxOf();
    const el = await openPay(box, { tillOver });
    if (guest(el) !== null) await tap(el, "[data-guest-skip]");
    await payForDishes(el, [3, 4]);
    await expect.poll(() => amount(el)).toBe(money("17.70"));
    expect(guest(el)).toBeNull();
    if (method === "card") await charge(el);
    else await takeCash(el, { tendered: "20" });
    await expect.poll(() => box.sent()).toHaveLength(1);
    expect(guest(el)).toBeNull();
    expect(box.sent()[0]).toMatchObject({ method });
    expect(box.sent()[0]).not.toHaveProperty("addedTip");
  });

  it("steps Back from the custom amount to the guest's first view, then to the picks", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    const reviewPath = location.pathname;
    await tap(el, "[data-guest-custom]");
    expect(location.pathname).not.toBe(reviewPath);
    await typeOnPad(el, "20");

    history.back();
    await expect.poll(() => text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("es-ES").shareHeading);
    await expect.poll(() => location.pathname).toBe(reviewPath);
    expect(quietPay(el)).toBeNull();

    history.back();
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    expect(guest(el)).toBeNull();
    await reviewItemsOnly(el);
    await itemsAsked(el, "17.70");
    expect(chosen(el)).toBeNull();
  });
});

describe("each guest's tip on the dishes they pay for, the tip agreed on the whole bill shared out", () => {
  /** The whole bill's guest types that they pay €79.90 on the €73.20 bill, a tip of €6.70. */
  async function agreeTotal(el: TillApp): Promise<void> {
    await tap(el, "[data-guest-leave-tip]");
    await tap(el, "[data-guest-custom]");
    await typeOnPad(el, "79.9");
    await tap(el, "[data-guest-tip-done]");
    await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
  }

  it("opens on 10% of the dishes, which the card carries", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await wholeBillTip(el, 10);
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    expect(chosen(el)).toBe("10");
    await acceptAgreedTip(el);
    await expect.poll(() => amount(el)).toBe(money("19.47"));
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(1);
    expect(box.tips()).toEqual(["1.77"]);
  });

  it("gives each guest their part of a typed total, of what is left of it after each", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await agreeTotal(el);
    const parts: [number[], string, string][] = [
      [[3, 4], "17.70", "1.62"],
      [[2], "25.50", "2.33"],
      [[1], "30.00", "2.75"],
    ];
    for (const [index, [dishes, price, part]] of parts.entries()) {
      if (index === 0) {
        await payForDishes(el, dishes);
        await itemsAsked(el, price);
      } else await nextGuestPays(el, dishes, price);
      expect(chosen(el)).toBe("custom");
      await acceptAgreedTip(el);
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(index + 1);
      expect(box.sent()[index]).toMatchObject({ method: "card", addedTip: part });
    }
    expect(box.tips()).toEqual(["1.62", "2.33", "2.75"]);
  });

  it.each([
    ["10%", (el: TillApp) => wholeBillTip(el, 10)],
    ["a typed total", agreeTotal],
  ] as const)(
    "opens Pay the rest on the whole bill's guest screen, nothing chosen, in the receipt's language, with %s agreed",
    async (_name, agree) => {
      const box = itemsBoxOf();
      const el = await openPay(box, {
        tillOver: { receiptLanguages: ["es-ES", "en-GB"], invoiceLocale: "es-ES" },
      });
      await agree(el);
      await payForDishes(el, [3, 4]);
      await itemsAsked(el, "17.70");
      guest(el)!.dispatchEvent(
        new CustomEvent("guest-bill-language", { detail: { code: "en-GB" } }),
      );
      await flush(el);
      await acceptAgreedTip(el);
      const first = dialog(el);
      await charge(el);
      await expect.poll(() => box.sent()).toHaveLength(1);
      const rest = () =>
        settledShown(el)?.shadowRoot?.querySelector<HTMLElement>("[data-pay-rest]") ?? null;
      await expect.poll(rest).not.toBeNull();
      rest()!.click();
      await flush(el);

      await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("55.50");
      expect(dialog(el)).not.toBe(first);
      await expect.poll(() => guest(el)).not.toBeNull();
      await guest(el)!.updateComplete;
      expect(guest(el)!.share).toBeNull();
      expect(inGuest(el, "[data-guest-share-step]")).toBeNull();
      expect(text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("es-ES").heading);
      expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.ariaLabel).toBe(
        guestBillLabelsFor("es-ES").heading,
      );
      await tap(el, "[data-guest-leave-tip]");
      expect(chosen(el)).toBeNull();
    },
  );

  it("counts no tip from a refused card in what is left of a typed total", async () => {
    const box = itemsBoxOf(["declined"]);
    const el = await openPay(box);
    await agreeTotal(el);
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    await acceptAgreedTip(el);
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(1);
    await expect.poll(() => quietPay(el)).not.toBeNull();
    expect(share(el)).toBeNull();
    await expect.poll(() => amount(el)).toBe(money("19.32"));
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(2);
    expect(box.tips()).toEqual(["1.62", "1.62"]);
    await nextGuestPays(el, [2], "25.50");
    expect(chosen(el)).toBe("custom");
    await acceptAgreedTip(el);
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(3);
    expect(box.tips()).toEqual(["1.62", "1.62", "2.33"]);
  });
});

describe("a tip given back on a payment for dishes paid for under the agreed tip", () => {
  it("counts as unpaid again once the refund is answered", async () => {
    const taken = cardPaymentOf({ id: "pay-1", applied: "10.00", tip: "1.62" });
    const box = boxOf([], [taken]);
    const refund = {
      id: "refund-1",
      paymentId: "pay-1",
      submissionId: "refund-submission",
      appliedAmount: "0.00",
      tipAmount: "1.62",
      reason: "Charged twice",
      state: "completed" as const,
      createdAt: "2026-09-30T20:10:00.000Z",
      completedAt: "2026-09-30T20:10:00.000Z",
    };
    const refundBillPayment = vi.fn(async () => ({
      refund,
      balance: { ...(await box.api.getBillBalance()), payments: [{ ...taken, refunds: [refund] }] },
    }));
    const el = await openPay(box, {
      api: {
        refundBillPayment,
        listAdjustmentReasons: vi
          .fn()
          .mockResolvedValue([{ ...cancelReason, id: "Charged twice", name: "Charged twice" }]),
      },
    });
    // The payment stands for one taken for dishes under the agreement, which the till records.
    const table = dialog(el)!.tableTip;
    table.agree({ kind: "total", tip: "6.70", before: [] });
    table.itemsPaid("wo-4", taken, "wo-4", "wo-11");
    expect(toScale(table.itemsTips, 2)).toBe("1.62");

    await vi.waitFor(() => expect(inDialog(el, '[data-payment-refund="pay-1"]')).not.toBeNull());
    inDialog(el, '[data-payment-refund="pay-1"]')!.click();
    await flush(el);
    const refunding = el.shadowRoot!.querySelector("till-bill-refund-dialog")!;
    const combo = refunding.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      'wt-combobox[name="reason"]',
    )!;
    await expect.poll(() => combo.options.length).toBeGreaterThan(0);
    emit(combo, "wt-change", { value: combo.options[0]!.value });
    await flush(el);
    refunding.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
    await flush(el);

    await expect.poll(() => refundBillPayment).toHaveBeenCalledOnce();
    await expect.poll(() => toScale(table.itemsTips, 2)).toBe("0.00");
  });
});

describe("a card for dishes paid for under the agreed tip, the bill holding it read again", () => {
  it("counts no tip from it once the read shows it refused", async () => {
    const { closeBillPay, tableOrder } = await import("../test/bill-pay-app.js");
    const taken = cardPaymentOf({ id: "pay-1", applied: "10.00", tip: "1.62", state: "pending" });
    const box = boxOf([], [taken]);
    const el = await openPay(box);
    // The payment stands for one taken for dishes under the agreement, which the till records.
    const table = dialog(el)!.tableTip;
    table.agree({ kind: "total", tip: "6.70", before: [] });
    table.itemsPaid("wo-4", taken, "wo-4", "wo-11");
    expect(toScale(table.itemsTips, 2)).toBe("1.62");
    await closeBillPay(el);
    box.payments[0] = { ...taken, state: "failed" };
    const reads = box.api.getBillBalance.mock.calls.length;

    await showBillFooter(tableOrder(el));
    tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await expect.poll(() => box.api.getBillBalance.mock.calls.length).toBeGreaterThan(reads);
    await expect.poll(() => toScale(table.itemsTips, 2)).toBe("0.00");
  });
});

describe("the tip agreed on the whole bill, as dishes are paid for and the box answers", () => {
  /** The whole bill's guest types that they pay €79.90 on the €73.20 bill, a tip of €6.70. */
  async function agreeTotal(el: TillApp): Promise<void> {
    await expect.poll(() => guest(el)).not.toBeNull();
    await tap(el, "[data-guest-leave-tip]");
    await tap(el, "[data-guest-custom]");
    await typeOnPad(el, "79.9");
    await tap(el, "[data-guest-tip-done]");
    await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
  }

  const restButton = (el: TillApp) =>
    settledShown(el)?.shadowRoot?.querySelector<HTMLElement>("[data-pay-rest]") ?? null;

  /** The guest pays for the Cake and the Wine with their €1.62 part of the €6.70 agreed. */
  async function payCakeAndWine(el: TillApp): Promise<void> {
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    expect(share(el)?.share?.opens).toEqual({ tip: "1.62" });
    await acceptAgreedTip(el);
    await charge(el);
  }

  /** Pays the rest, which opens on the whole bill's guest screen. */
  async function payTheRest(el: TillApp): Promise<void> {
    await expect.poll(() => restButton(el)).not.toBeNull();
    restButton(el)!.click();
    await flush(el);
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("55.50");
    await expect.poll(() => guest(el)).not.toBeNull();
    expect(guest(el)!.share).toBeNull();
  }

  /** The bill is printed: paying for dishes, the box reopens what is left of it as `wo-5`. */
  function reopensPrinted(box: ReturnType<typeof itemsBoxOf>): void {
    const pay = box.api.payForItems.getMockImplementation()!;
    const balance = box.api.getBillBalance.getMockImplementation()!;
    const party = box.api.getPartyBills.getMockImplementation()!;
    let reopened = false;
    box.api.payForItems.mockImplementation(async (id, request) => {
      const result = await pay(id, request);
      reopened = true;
      return { ...result, sourceBalance: { ...result.sourceBalance, workingOrderId: "wo-5" } };
    });
    box.api.getBillBalance.mockImplementation(async () => {
      const current = await balance();
      return reopened ? { ...current, workingOrderId: "wo-5" } : current;
    });
    box.api.getPartyBills.mockImplementation(async () => {
      const current = await party();
      return reopened
        ? [{ ...current[0]!, workingOrderId: "wo-5", reopenedFrom: "wo-4" }]
        : current;
    });
  }

  it("offers the guests left no tip when they split the rest equally after Skip on Pay the rest", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await agreeTotal(el);
    await payCakeAndWine(el);
    await payTheRest(el);
    expect(dialog(el)!.tableTip.on("wo-4")).toMatchObject({ kind: "total", tip: "6.70" });
    await tap(el, "[data-guest-skip]");
    await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
    expect(dialog(el)!.tableTip.on("wo-4")).toBeNull();
    await split(el, 2);

    await guestAsked(el, 1, 2);
    expect(share(el)?.share?.opens).toBeNull();
    expect(chosen(el)).toBeNull();
  });

  it("shares out the tip the guest paying the rest picks on its whole bill when the rest is then split", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await agreeTotal(el);
    await payCakeAndWine(el);
    await payTheRest(el);
    await wholeBillTip(el, 10);
    await expect.poll(() => amount(el)).toBe(money("61.05"));
    await split(el, 2);

    await tipTaken(el, 1, 2, "2.78");
    await changeTip(el, 1, 2);
    expect(share(el)?.share?.opens).toEqual({ percent: 10 });
    expect(chosen(el)).toBe("10");
    expect(box.tips()).toEqual(["1.62"]);
  });

  /** The Cake and the Wine's €1.62 card, under the €6.70 agreed, charges nothing, and the box keeps
   * them on their own bill wo-11, leaving the rest of the bill on wo-5. */
  async function keptOnOwnBill(api: object = {}) {
    const box = itemsBoxOf();
    const party = box.api.getPartyBills.getMockImplementation()!;
    const source = box.api.getBillBalance.getMockImplementation()!;
    let declined = false;
    const failed = cardPaymentOf({ id: "pay-1", applied: "17.70", tip: "1.62", state: "failed" });
    const kept = balanceOf({
      workingOrderId: "wo-11",
      total: "17.70",
      outstanding: "17.70",
      status: "open",
      payments: [failed],
    });
    const rest = async () => ({ ...(await source()), workingOrderId: "wo-5" });
    box.api.payForItems.mockImplementationOnce(async () => {
      declined = true;
      return {
        billId: "wo-11",
        payment: { ...takenOf(failed, kept), outcome: "declined" },
        sourceBalance: await rest(),
      };
    });
    box.api.getPartyBills.mockImplementation(async () =>
      declined
        ? [
            billOf({ workingOrderId: "wo-5", billNumber: 2, total: "55.50", outstanding: "55.50" }),
            billOf({
              workingOrderId: "wo-11",
              billNumber: 3,
              total: "17.70",
              outstanding: "17.70",
            }),
          ]
        : await party(),
    );
    const getBillBalance = vi.fn(async (id: string) =>
      id === "wo-11" ? kept : id === "wo-5" ? await rest() : await source(),
    );
    const el = await openPay(box, { api: { getBillBalance, ...api } });
    await agreeTotal(el);
    await payCakeAndWine(el);
    await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-11");
    await flush(el);

    return { box, el, kept, getBillBalance };
  }

  const restBill = balanceOf({ workingOrderId: "wo-5", total: "55.50", outstanding: "55.50" });
  /** Guest 1 of 2's part of the agreed tip on the rest of the bill, wo-5. */
  const firstOfTwo = (el: TillApp) =>
    new ShareGuests(() => dialog(el)!.tableTip).share("27.75", { paidCount: 0 }, "2", restBill)
      .opens;

  it("keeps the agreement, the refused card's tip uncounted, when the box keeps the dishes on their own bill", async () => {
    const { el } = await keptOnOwnBill();

    const table = dialog(el)!.tableTip;
    expect(table.on("wo-5")).toMatchObject({ kind: "total", tip: "6.70" });
    expect(table.on("wo-11")).toBeNull();
    expect(firstOfTwo(el)).toEqual({ tip: "3.35" });
  });

  it("counts a tip taken on the whole of the kept dishes' bill against what is left of the agreement", async () => {
    // The box lists the kept bill's edit state, without which Pay's read of its amount is refused.
    drafts.bills.add("wo-11");
    const { box, el, kept, getBillBalance } = await keptOnOwnBill();
    const settled = { ...kept, status: "settled" as const, received: "17.70", outstanding: "0.00" };
    box.api.previewBillPayment.mockImplementation(async (id: string, ask: BillPaymentAsk) => {
      const applied = id === "wo-11" ? "17.70" : "55.50";
      const tip = ask.addedTip ?? "0.00";
      return { kind: "allocated", applied, tip, change: null, charged: moneyPlus(applied, tip) };
    });
    box.api.takeBillPayment.mockImplementation(async (_id: string, request: BillPaymentRequest) => {
      const payment = cardPaymentOf({ id: "pay-2", applied: "17.70", tip: request.addedTip! });
      settled.payments = [...kept.payments, payment];
      return takenOf(payment, settled, invoiceOf("17.70"));
    });
    const read = getBillBalance.getMockImplementation()!;
    getBillBalance.mockImplementation(async (id: string) =>
      id === "wo-5"
        ? restBill
        : id === "wo-11" && settled.payments.length > 1
          ? settled
          : await read(id),
    );
    const tab = await box.api.getTabLines();
    box.api.getTabLines.mockImplementation(async (...[id]: unknown[]) => ({
      ...tab,
      lines: tab.lines.filter(({ lineNo }) => (id === "wo-11") === lineNo > 2),
    }));
    history.back();
    await expect
      .poll(() => inDialog(el, '[data-quiet-pay-way="whole"], input[name="way"][value="whole"]'))
      .not.toBeNull();
    await choosePayWay(el, "whole");
    await type(el, "cardTip", "2.30");
    await expect.poll(() => amount(el)).toBe(money("20.00"));
    await charge(el);
    await expect.poll(() => settledShown(el)).not.toBeNull();
    expect(box.api.takeBillPayment).toHaveBeenCalledOnce();
    const [paidOn, taken] = box.api.takeBillPayment.mock.calls[0]!;
    expect([paidOn, taken.addedTip]).toEqual(["wo-11", "2.30"]);
    settledShown(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
    await flush(el);
    await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-5");

    const opens = firstOfTwo(el);
    expect(opens).toEqual({ tip: "2.20" });
    const each = (opens as { tip: string }).tip;
    expect(moneyPlus(taken.addedTip!, moneyPlus(each, each))).toBe("6.70");
    await expect.poll(() => guest(el)).not.toBeNull();
    expect(guest(el)!.share).toBeNull();
  });

  it("carries the agreement to the bill the box reopens a printed bill as", async () => {
    const box = itemsBoxOf();
    reopensPrinted(box);
    const el = await openPay(box);
    await agreeTotal(el);
    await payCakeAndWine(el);
    await payTheRest(el);

    expect(dialog(el)!.balance?.workingOrderId).toBe("wo-5");
    expect(firstOfTwo(el)).toEqual({ tip: "2.54" });
  });

  describe("on two bills of one table", () => {
    async function twoBills() {
      const box = itemsBoxOf();
      const source = box.api.getBillBalance.getMockImplementation()!;
      const second = await source();
      const el = await openPay(box, {
        api: {
          getPartyBills: vi.fn(async () => [
            billOf({ total: "73.20", outstanding: "73.20" }),
            billOf({ workingOrderId: "wo-5", billNumber: 2, total: "73.20", outstanding: "73.20" }),
          ]),
          getBillBalance: vi.fn(async (id: string) =>
            id === "wo-5" ? { ...second, workingOrderId: id } : await source(),
          ),
        },
      });
      const toSecondBill = async () => {
        if (dialog(el) !== null) await closeBillPay(el);
        emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-5" });
        await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-5");
        await showBillFooter(tableOrder(el));
        pastEarlyPress();
        tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
        await flush(el);
        await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-5");
      };
      return { box, el, toSecondBill };
    }

    it("leaves the second bill's agreement alone when the first bill's answer comes late", async () => {
      const { box, el, toSecondBill } = await twoBills();
      const pay = box.api.payForItems.getMockImplementation()!;
      let answer = () => {};
      const answered = vi.fn();
      box.api.payForItems.mockImplementationOnce(async (id, request) => {
        await new Promise<void>((resolve) => (answer = resolve));
        const result = await pay(id, request);
        answered();
        return result;
      });
      await agreeTotal(el);
      await payCakeAndWine(el);
      await expect.poll(() => box.api.payForItems).toHaveBeenCalled();
      await toSecondBill();
      await agreeTotal(el);
      answer();
      await expect.poll(() => answered).toHaveBeenCalled();
      await flush(el);

      // The first bill's payment took the Cake and the Wine off the lines both bills read.
      await payForDishes(el, [1]);
      await itemsAsked(el, "30.00");
      expect(share(el)?.share?.opens).toEqual({ tip: "2.75" });
    });

    it("asks the second bill's guest on the whole bill after dishes were paid for on the first", async () => {
      const { el, toSecondBill } = await twoBills();
      await agreeTotal(el);
      await payCakeAndWine(el);
      await expect.poll(() => restButton(el)).not.toBeNull();
      settledShown(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-close]")!.click();
      await expect.poll(() => settledShown(el)).toBeNull();
      await toSecondBill();

      await expect.poll(() => guest(el)).not.toBeNull();
      expect(guest(el)!.share).toBeNull();
    });
  });

  it("counts no tip from a card for dishes that a phone later learns was refused", async () => {
    const box = itemsBoxOf();
    const child = cardPaymentOf({
      id: "late-items",
      state: "pending",
      applied: "17.70",
      tip: "1.62",
    });
    const held = balanceOf({
      workingOrderId: "wo-9",
      total: "17.70",
      reserved: "17.70",
      outstanding: "0.00",
      payments: [child],
    });
    let refused = false;
    const source = box.api.getBillBalance.getMockImplementation()!;
    const read = vi.fn(async (billId: string) => {
      if (billId !== "wo-9") return await source();
      return refused
        ? {
            ...held,
            reserved: "0.00",
            outstanding: "17.70",
            payments: [{ ...child, state: "failed" as const }],
          }
        : held;
    });
    box.api.payForItems.mockImplementationOnce(async () => ({
      billId: "wo-9",
      payment: { ...takenOf(child, held), outcome: "timeout" },
      sourceBalance: await source(),
    }));
    const el = await openPay(box, { phone: true, api: { getBillBalance: read } });
    await agreeTotal(el);
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    await acceptAgreedTip(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    await charge(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-check-pending]")).not.toBeNull());
    refused = true;
    await vi.advanceTimersByTimeAsync(5000);
    await expect.poll(() => inDialog(el, "[data-check-pending]")).toBeNull();
    expect(read).toHaveBeenCalledWith("wo-9", expect.anything());
    vi.useRealTimers();

    for (const lineNo of [3, 4]) await pressPayDish(el, lineNo);
    await reviewItemsOnly(el);
    await itemsAsked(el, "17.70");
    expect(share(el)?.share?.opens).toEqual({ tip: "1.62" });
  });

  it("asks the guest again when the box prices their dishes otherwise at Charge", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    await tap(el, '[data-guest-tip="10"]');
    await expect.poll(() => amount(el)).toBe(money("19.47"));
    await readyBillCharge(el);
    const preview = box.api.previewItemPayment.getMockImplementation()!;
    box.api.previewItemPayment.mockImplementation(async (id, ask) => ({
      ...(await preview(id, ask)),
      total: "15.00",
      applied: "15.00",
    }));
    await charge(el);

    await itemsAsked(el, "15.00");
    expect(chosen(el)).toBeNull();
    expect(box.sent()).toEqual([]);
  });

  it("asks nobody after An amount's Next when nothing was agreed and no dishes were paid for", async () => {
    const box = boxOf();
    const el = await openPay(box);
    await tap(el, "[data-guest-skip]");
    await choosePayWay(el, "contribution");
    await type(el, "amount", "20");
    await reviewAmount(el);
    await charge(el);
    await expect.poll(() => box.sent()).toHaveLength(1);
    await next(el);

    await expect.poll(() => quietPay(el)).not.toBeNull();
    expect(guest(el)).toBeNull();
  });

  it("steps Back from the custom amount on Pay the rest's whole bill to the tip tiles", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box);
    await agreeTotal(el);
    await payCakeAndWine(el);
    await payTheRest(el);
    await tap(el, "[data-guest-leave-tip]");
    const tipsPath = location.pathname;
    await tap(el, "[data-guest-custom]");
    expect(inGuest(el, "[data-guest-custom-step]")).not.toBeNull();
    expect(location.pathname).not.toBe(tipsPath);

    history.back();
    await expect.poll(() => inGuest(el, "[data-guest-custom-step]")).toBeNull();
    await expect.poll(() => location.pathname).toBe(tipsPath);
    expect(inGuest(el, '[data-guest-tip="10"]')).not.toBeNull();
    expect(guest(el)!.share).toBeNull();
    expect(dialog(el)?.balance?.outstanding).toBe("55.50");
  });

  it("opens Next guest: choose dishes's guest in the language the guest paying for dishes picked", async () => {
    const box = itemsBoxOf();
    const el = await openPay(box, {
      tillOver: { receiptLanguages: ["es-ES", "en-GB"], invoiceLocale: "es-ES" },
    });
    await agreeTotal(el);
    await payForDishes(el, [3, 4]);
    await itemsAsked(el, "17.70");
    expect(text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("es-ES").shareHeading);
    guest(el)!.dispatchEvent(new CustomEvent("guest-bill-language", { detail: { code: "en-GB" } }));
    await flush(el);
    await acceptAgreedTip(el);
    const first = dialog(el);
    await charge(el);

    await nextGuestPays(el, [2], "25.50");
    expect(dialog(el)).not.toBe(first);
    expect(text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("en-GB").shareHeading);
    expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.ariaLabel).toBe(
      guestBillLabelsFor("en-GB").shareHeading,
    );
  });

  it.each(["an open", "a printed"])(
    "opens Next guest: choose dishes's guest on %s bill in the language picked on the dishes, no tip agreed",
    async (bill) => {
      const box = itemsBoxOf();
      if (bill === "a printed") reopensPrinted(box);
      const el = await openPay(box, {
        tillOver: { receiptLanguages: ["es-ES", "en-GB"], invoiceLocale: "es-ES" },
      });
      expect(text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("es-ES").heading);
      await tap(el, "[data-guest-skip]");
      await payForDishes(el, [3, 4]);
      await itemsAsked(el, "17.70");
      guest(el)!.dispatchEvent(
        new CustomEvent("guest-bill-language", { detail: { code: "en-GB" } }),
      );
      await flush(el);
      await tap(el, "[data-guest-done]");
      const first = dialog(el);
      await charge(el);

      await nextGuestPays(el, [2], "25.50");
      expect(dialog(el)).not.toBe(first);
      expect(dialog(el)!.balance?.workingOrderId).toBe(bill === "a printed" ? "wo-5" : "wo-4");
      expect(text(inGuest(el, "h2"))).toBe(guestBillLabelsFor("en-GB").shareHeading);
      expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.ariaLabel).toBe(
        guestBillLabelsFor("en-GB").shareHeading,
      );
    },
  );
});

/** Presses Continue under the dishes chosen, as `reviewItems` does, but leaves the guest's screen
 * that follows to the test. */
async function reviewItemsOnly(el: TillApp): Promise<void> {
  const next = () =>
    dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-items-continue]",
    );
  await expect.poll(() => next()?.disabled).toBe(false);
  next()!.click();
  await flush(el);
}
