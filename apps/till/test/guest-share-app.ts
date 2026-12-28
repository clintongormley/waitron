import { expect, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  addDecimal,
  agreedTipShare,
  decimal,
  equalShare,
  equalShares,
  formatMoney,
  sumDecimals,
  toScale,
} from "@waitron/shared";
import {
  balanceOf,
  bill120,
  billOf,
  cardPaymentOf,
  dialog,
  equipmentWith,
  flush,
  inDialog,
  invoiceOf,
  money,
  openTable,
  paidScreen,
  readyBillCharge,
  showBillFooter,
  splitAmong,
  stubApi,
  text,
  till,
} from "./bill-pay-app.js";
import { deviceZonesFixture } from "./device-zones.js";
import { equipmentItem } from "./pay-equipment-fixtures.js";
import type {
  BillBalance,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentView,
  GuestSplit,
} from "../src/api/payments-api.js";
import type { CapabilityFlag } from "../src/layout.js";
import { moneyPlus, refundableOf } from "../src/state/bill-payment.js";
import type { TillApp } from "../src/till-app.js";
import { mountWidget, pageAt, resetPage } from "../src/widgets/test-helpers.js";

export const TOTAL = "73.30";
export const BARRA = equipmentItem("r-1", "Barra", { provider: "stripe" });

export type Outcome = "received" | "pending" | "declined";

/** A box that prices and takes payments on one €73.30 bill, each card ending as `outcomes` says in
 * turn, and received once they run out. */
export function boxOf(outcomes: Outcome[] = [], before: BillPaymentView[] = []) {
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
  const phones: { split: { people: number; tip: string | null } | null } = { split: null };
  /** The phones' split as the box works it out: who is left, and each one's share and tip. */
  const splitOf = (outstanding: string): { split?: GuestSplit } => {
    if (phones.split === null) return {};
    const covered = payments.filter(({ kind, entry }) => kind === "share" || entry === "online");
    const left = phones.split.people - covered.length;
    if (left < 1 || Number(outstanding) === 0) return {};
    const shares = equalShares(decimal(outstanding), left);
    const total = phones.split.tip;
    let paid = sumDecimals([decimal("0.00"), ...covered.map(({ tip }) => decimal(tip))]);
    const tips = shares.map((_share, index) => {
      if (total === null) return "0.00";
      const part = agreedTipShare(decimal(total), paid, left - index, covered.length + index);
      paid = addDecimal(paid, part ?? decimal("0.00"));
      return part ?? "0.00";
    });
    const tip = total === null ? null : { amount: total };
    return { split: { left, paid: covered.length, shares, tips, tip } };
  };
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
      ...splitOf(outstanding),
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
    phones,
    /** The next guest pays their share and part of the tip on a phone. */
    phonePays: () => {
      const { shares, tips } = balance().split!;
      const id = `phone-${payments.length + 1}`;
      payments.push(cardPaymentOf({ id, applied: shares[0]!, tip: tips[0]!, entry: "online" }));
    },
    sent: () => takeBillPayment.mock.calls.map(([, request]) => request),
    tips: () => takeBillPayment.mock.calls.map(([, request]) => request.addedTip ?? null),
    api: {
      getBillBalance: vi.fn(async () => balance()),
      changeGuestSplit: vi.fn(
        async (_id: string, _submission: string, asked: { people: number; paid: number }) => {
          const { split } = balance();
          if (split) phones.split!.people = Math.max(split.paid + 1, asked.people + asked.paid);
          return balance();
        },
      ),
      getPartyBills: vi.fn(async () => [
        billOf({
          total: bill.total,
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

export const CARD_AND_CASH: CapabilityFlag[] = [
  "print-receipt",
  "integrated-card-payment",
  "take-cash",
];

/** A €73.30 table's Pay, its whole-bill guest screen showing where the till shows one. */
export async function openPay(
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
export const inSpanish = (value: string) => formatMoney(value, "es-ES").replace(/\s/g, " ");
export const guest = (el: TillApp) =>
  dialog(el)?.shadowRoot?.querySelector("till-guest-bill") ?? null;
export const share = (el: TillApp) => (guest(el)?.share ? guest(el) : null);
export const quietPay = (el: TillApp) =>
  dialog(el)?.shadowRoot?.querySelector("[data-quiet-pay]") ?? null;
export const splitShown = (el: TillApp) =>
  dialog(el)?.shadowRoot?.querySelector("till-split-equally") ?? null;
export const inGuest = (el: TillApp, selector: string) =>
  guest(el)?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;

export async function tap(el: TillApp, selector: string): Promise<void> {
  await guest(el)!.updateComplete;
  const control = inGuest(el, selector) as HTMLElementTagNameMap["wt-button"] | null;
  expect(control, selector).not.toBeNull();
  await control!.updateComplete;
  control!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
  await flush(el);
}

/** The percentage the guest's screen shows chosen, "custom" for a typed amount, null for none. */
export function chosen(el: TillApp): string | null {
  const tiles = [
    ...guest(el)!.shadowRoot!.querySelectorAll("[data-guest-tip], [data-guest-custom]"),
  ];
  const pressed = tiles.filter(
    (tile) => tile.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed") === "true",
  );
  expect(pressed.length).toBeLessThan(2);
  return pressed.length === 0 ? null : (pressed[0]!.getAttribute("data-guest-tip") ?? "custom");
}

export async function acceptAgreedTip(el: TillApp): Promise<void> {
  const tile = chosen(el);
  expect(tile).not.toBeNull();
  if (tile === "custom") {
    await tap(el, "[data-guest-custom]");
    await tap(el, "[data-guest-tip-done]");
  } else await tap(el, `[data-guest-tip="${tile}"]`);
}

/** Waits for guest `n` of `of`'s share screen. */
export async function guestAsked(el: TillApp, n: number, of: number): Promise<void> {
  await expect.poll(() => share(el)?.share).toMatchObject({ guest: n, guests: of });
  await share(el)!.updateComplete;
  expect(quietPay(el)).toBeNull();
}

export const tipRow = (el: TillApp) =>
  dialog(el)?.shadowRoot?.querySelector<HTMLElement>("[data-share-tip]") ?? null;
export const focused = (el: TillApp) => dialog(el)!.shadowRoot!.activeElement;

/** Waits for guest `n` of `of`'s Pay with `tip` under their share, nobody having been asked. */
export async function tipTaken(el: TillApp, n: number, of: number, tip: string): Promise<void> {
  await expect
    .poll(() => dialog(el)?.shadowRoot?.querySelector("wt-top-bar")?.heading)
    .toBe(`Guest ${n} of ${of}`);
  await expect.poll(() => text(tipRow(el)?.querySelector(".share-tip-amount"))).toBe(money(tip));
  expect(guest(el)).toBeNull();
}

/** Presses Change on guest `n` of `of`'s tip, which opens their share. */
export async function changeTip(el: TillApp, n: number, of: number): Promise<void> {
  tipRow(el)!.querySelector<HTMLElement>("wt-button")!.click();
  await flush(el);
  await guestAsked(el, n, of);
}

export async function split(el: TillApp, guests: number): Promise<void> {
  await splitAmong(el, guests, { guestAsked: true });
}

export async function wholeBillTip(el: TillApp, percent: number): Promise<void> {
  await tap(el, "[data-guest-leave-tip]");
  await tap(el, `[data-guest-tip="${percent}"]`);
  await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
}

export async function typeOnPad(el: TillApp, keys: string): Promise<void> {
  for (const key of keys) {
    const pad = inGuest(el, "till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await flush(el);
  }
}

/** The whole bill's guest types that they pay €80.00, a tip of €6.70, or `total`. */
export async function wholeBillTotal(el: TillApp, total = "80"): Promise<void> {
  await tap(el, "[data-guest-leave-tip]");
  await tap(el, "[data-guest-custom]");
  await typeOnPad(el, total);
  await tap(el, "[data-guest-tip-done]");
  await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
}

export async function charge(el: TillApp): Promise<void> {
  await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
  await userEvent.click(await readyBillCharge(el));
  await flush(el);
}

export const nextButton = (el: TillApp) =>
  paidScreen(el)?.shadowRoot?.querySelector<HTMLElement>("[data-pay-next]") ?? null;

export async function next(el: TillApp): Promise<void> {
  await expect.poll(() => nextButton(el)).not.toBeNull();
  nextButton(el)!.click();
  await flush(el);
}

/** The Paid screen, in Pay or, once the bill is settled, in the settlement's window. */
export const settledShown = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-settlement-document-dialog")
    ?.shadowRoot?.querySelector("till-paid-screen") ?? null;

export const nextGuest = (el: TillApp) =>
  settledShown(el)?.shadowRoot?.querySelector<HTMLElement>("[data-pay-next]") ?? null;

export const amount = (el: TillApp) => text(inDialog(el, "[data-quiet-pay-amount]"));
export const paidRows = (el: TillApp) =>
  paidScreen(el)!
    .querySelector("wt-share-list")
    ?.shares.map(({ detail }) => detail) ??
  dialog(el)!
    .shadowRoot!.querySelector("wt-share-list")!
    .shares.map(({ detail }) => detail);
