import type { LitElement } from "lit";
import { expect, vi } from "vitest";
import type { TillApp } from "../src/till-app.js";
import type { BillRow } from "../src/api/find-bill-types.js";
import { billOptions, billRow, listPage } from "./find-bill-fixtures.js";
import type { TillFindBillDialog } from "../src/widgets/find-bill-dialog.js";
import type { TillPresentedPayDialog } from "../src/widgets/presented-pay-dialog.js";
import type { Tender } from "../src/api/payments-api.js";
import { t } from "../src/i18n/t.js";

/** Takes cash in the open Pay window: `tendered` is what the guest hands over. */
export async function takeCash(el: TillApp, { tendered }: { tendered: string }): Promise<void> {
  const { takeBillPaymentFromDialog, type } = await import("./bill-pay-app.js");
  await type(el, "tendered", tendered);
  await takeBillPaymentFromDialog(el);
}

/** Drivers for the shared Cash screen, inside whichever dialog `host` is. */
const root = (host: LitElement) => host.shadowRoot!;

export const cashScreen = (host: LitElement) => root(host).querySelector("[data-cash-pay]");

export const cashFoot = (host: LitElement) =>
  root(host).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
    "[data-cash-pay] [data-pay-continue]",
  )!;

export const cashField = (host: LitElement) =>
  root(host).querySelector<HTMLElement & { value: string; error: string }>(
    "[data-cash-pay] [name=tendered]",
  );

export const cashTiles = (host: LitElement) => [
  ...root(host).querySelectorAll<HTMLElement & { label: string; selected: boolean }>(
    "[data-cash-tile]",
  ),
];

async function settle(host: LitElement): Promise<void> {
  await host.updateComplete;
  await root(host).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>("wt-dialog")
    ?.updateComplete;
}

/** Clicks the one tile whose label contains `label`. */
export async function chooseCash(host: LitElement, label: string): Promise<void> {
  const matching = cashTiles(host).filter((tile) => tile.label.includes(label));
  if (matching.length !== 1)
    throw new Error(`${matching.length} cash tiles have a label containing "${label}"`);
  matching[0]!.click();
  await settle(host);
}

export async function pressCashKeys(host: LitElement, keys: string[]): Promise<void> {
  const pad = root(host).querySelector("till-numeric-pad")!;
  for (const key of keys) {
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await settle(host);
  }
}

/** Sets the cash field's input to `value` and fires its `input` event. */
export async function typeCash(host: LitElement, value: string): Promise<void> {
  const input = cashField(host)!.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(host);
}

export async function pressCashFoot(host: LitElement): Promise<void> {
  cashFoot(host).click();
  await settle(host);
}

/** The element with focus, found through every open shadow root. */
export function deepActive(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

/** The native button inside the Cash screen's top bar Back. */
export const cashBackButton = (host: LitElement) =>
  root(host)
    .querySelector("[data-cash-pay] wt-top-bar")
    ?.shadowRoot!.querySelector("wt-button")
    ?.shadowRoot!.querySelector("button") ?? null;

/** The Cash screen keypad's key grid, the element that holds the keypad's focus. */
export const cashKeypad = (host: LitElement) =>
  root(host).querySelector("[data-cash-pay] till-numeric-pad")?.shadowRoot!.querySelector(".pad") ??
  null;

/** Fires the Cash screen's top bar `wt-back`. */
export async function backFromCash(host: LitElement): Promise<void> {
  root(host)
    .querySelector("[data-cash-pay] wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await settle(host);
}

/** Expects the presented payment window, for a reader-only bill or an unanswered whole payment. */
export async function openFoundPay(form: TillFindBillDialog): Promise<TillPresentedPayDialog> {
  root(form).querySelector<HTMLElement>("[data-pay]")!.click();
  const app = form.getRootNode() as ShadowRoot;
  await vi.waitFor(() => expect(app.querySelector("till-presented-pay-dialog")).not.toBeNull());
  const pay = app.querySelector("till-presented-pay-dialog")!;
  await settle(pay);
  return pay;
}

export async function openSharedFoundPay(form: TillFindBillDialog) {
  root(form).querySelector<HTMLElement>("[data-pay]")!.click();
  const app = form.getRootNode() as ShadowRoot;
  return vi.waitFor(() => {
    const shown = app.querySelector("till-bill-pay-dialog");
    expect(shown?.busy).toBe(false);
    return shown!;
  });
}

/** Presses Find a bill's Pay, then Cash on the Pay it opens: returns that Pay, on its Cash screen. */
export async function openFoundCash(form: TillFindBillDialog) {
  const pay = await openSharedFoundPay(form);
  root(pay).querySelector<HTMLElement>("[data-quiet-pay-cash]")!.click();
  await settle(pay);
  return pay;
}

/** Find a bill's Pay, Cash, Exact and the foot: the whole amount owed, in cash. */
export async function collectFindBillCashExact(form: TillFindBillDialog): Promise<void> {
  const pay = await openFoundCash(form);
  await chooseCash(pay, t("bill_pay.cash_exact"));
  await submitFoundCash(pay);
}

export async function submitFoundCash(pay: LitElement) {
  await vi.waitFor(() => expect(cashFoot(pay).disabled).toBe(false));
  await pressCashFoot(pay);
}

/** Sends a tender through the presented payment window. */
export async function payFound(
  form: TillFindBillDialog,
  tender: Tender,
): Promise<TillPresentedPayDialog> {
  const app = form.getRootNode() as ShadowRoot;
  const pay = app.querySelector("till-presented-pay-dialog") ?? (await openFoundPay(form));
  const { method, amount, ...card } = tender;
  pay.dispatchEvent(
    new CustomEvent("presented-pay", {
      detail: method === "cash" ? { method, tendered: amount } : { method: "manual", ...card },
      bubbles: true,
      composed: true,
    }),
  );
  return pay;
}

async function findTableBill(el: TillApp, api: object, bill: Partial<BillRow> = {}) {
  const row = {
    ...billRow({
      workingOrderId: "wo-4",
      partyId: "v1",
      total: "120.00",
      stillOwed: "120.00",
      collectionStatus: "waiting_for_payment",
      invoiceNumber: "OLD/7",
      ...bill,
    }),
    edit: {
      billId: "wo-4",
      editorVersion: 7,
      editorId: null,
      editorName: null,
      draftId: null,
      draftRevision: null,
    },
  };
  const { emit, flush, shell } = await import("./bill-pay-app.js");
  Object.assign(api, {
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
    listBills: vi.fn().mockResolvedValue(listPage([row])),
    getFindBill: vi.fn().mockResolvedValue(row),
  });
  if (el.shadowRoot!.querySelector("till-find-bill-screen") === null) {
    emit(shell(el), "find-bill");
    await flush(el);
  }
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await flush(el);
  return el.shadowRoot!.querySelector<TillFindBillDialog>("till-find-bill-dialog")!;
}

export async function openHeldPayment(el: TillApp, api: object) {
  const { dialog, flush } = await import("./bill-pay-app.js");
  const form = await findTableBill(el, api);
  form.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.click();
  await expect.poll(() => dialog(el)).toBeTruthy();
  await flush(el);
  return dialog(el)!;
}

/**
 * Opens Find a bill (unless it is open) and its window on the table's bill, wo-4, owing €120.00
 * unless `bill` changes the found row, and pays what it owes in cash from the Pay its Pay button
 * opens; returns that Pay. `api` is the app's API, given the reads Find a bill makes.
 */
export async function payFoundTableBill(el: TillApp, api: object, bill: Partial<BillRow> = {}) {
  const { flush } = await import("./bill-pay-app.js");
  const form = await findTableBill(el, api, bill);
  const pay = await payFound(form, { method: "cash", amount: bill.stillOwed ?? "120.00" });
  await flush(el);
  return pay;
}

/** Types `reference` as Other card machine's operation number, on the Pay that shows it. */
async function typeOperation(pay: LitElement, reference: string): Promise<void> {
  const input = operationField(pay)!.shadowRoot!.querySelector("input")!;
  input.value = reference;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(pay);
}

/** Other card machine's operation number on Pay, or null while Pay shows another screen. */
export const operationField = (pay: LitElement) =>
  root(pay).querySelector<HTMLElement & { value: string }>("[name=externalRef]");

/** Presses Other card machine on Pay. */
export async function openOtherCard(pay: LitElement): Promise<void> {
  root(pay).querySelector<HTMLElement>("[data-quiet-pay-manual]")!.click();
  await settle(pay);
}

/** Presses Other card machine, types the operation number and presses It went through. */
export async function recordOtherCard(pay: LitElement, reference: string) {
  await openOtherCard(pay);
  await typeOperation(pay, reference);
  root(pay).querySelector<HTMLElement>("[data-quiet-pay-record]")!.click();
  await settle(pay);
}

/** What Pay says above its buttons. */
export const payMessage = (pay: LitElement) =>
  root(pay).querySelector("wt-form-actions")?.error ?? "";

/** The tops of the buttons in the foot of `host`'s Cash screen. */
export const cashFootButtonTops = (host: LitElement): number[] =>
  [...root(host).querySelectorAll("[data-cash-pay] [slot=footer] wt-button")].map(
    (button) => button.getBoundingClientRect().top,
  );

/** Scrolls `node` into view on `host`'s Cash screen, then checks it shows whole between the top bar
 * and the foot, with nothing drawn over its middle. */
export async function expectInReachAboveCashFoot(host: LitElement, node: Element): Promise<void> {
  const foot = () =>
    root(host).querySelector("[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
  node.scrollIntoView({ block: "nearest" });
  // A scroll position is a whole pixel, so a node can end a fraction of one past the foot's top.
  await expect.poll(() => node.getBoundingClientRect().bottom).toBeLessThanOrEqual(foot() + 0.5);
  const box = node.getBoundingClientRect();
  const bar = root(host).querySelector("[data-cash-pay] wt-top-bar")!.getBoundingClientRect();
  expect(box.top).toBeGreaterThanOrEqual(bar.bottom - 0.5);
  const hit = (node.getRootNode() as ShadowRoot).elementFromPoint(
    box.left + box.width / 2,
    box.top + box.height / 2,
  );
  expect(hit !== null && (hit === node || node.contains(hit)), "nothing covers it").toBe(true);
}

/** While a refusal's line shows in the foot of `host`'s Cash screen: the foot's buttons stand where
 * they stood before (`buttonsAt`), and every key, at least 44 px tall, and the change can each be
 * scrolled into view above the foot. */
export async function expectCashRoomGivenUp(host: LitElement, buttonsAt: number[]): Promise<void> {
  expect(buttonsAt.length).toBeGreaterThan(0);
  cashFootButtonTops(host).forEach((top, at) => expect(top).toBeCloseTo(buttonsAt[at]!, 0));
  const keys = [
    ...root(host).querySelector("till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]"),
  ];
  expect(keys).toHaveLength(12);
  for (const key of keys) {
    expect(key.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await expectInReachAboveCashFoot(host, key);
  }
  await expectInReachAboveCashFoot(host, root(host).querySelector("[data-cash-change]")!);
}
