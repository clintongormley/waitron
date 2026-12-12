import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { InvoiceDeliveryStatus } from "./api/invoice-delivery-api.js";
import type { DeviceEquipment } from "./api/device-session-api.js";
import type { WtRowActions } from "@waitron/ui";
import { TillApp } from "./till-app.js";
import { TillTicketView } from "./screens/till-ticket-view.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import {
  emit,
  flush,
  invoiceOf,
  lock,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import { equipmentItem, roleOf } from "../test/pay-equipment-fixtures.js";
import { billOptions, listPage, transactionRow } from "../test/find-bill-fixtures.js";

const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
const equipment: DeviceEquipment = { roles: [roleOf("receipt", bar, [bar])] };
const delivered: InvoiceDeliveryStatus = {
  current: null,
  originalCompleted: true,
  originalPrinterId: null,
  history: [],
  actions: { print: null, retryOriginal: null, receiptInstead: null, email: null },
};

const ticket = (el: TillApp) => el.shadowRoot!.querySelector<TillTicketView>("till-ticket-view");
const sheetOpen = (el: TillApp) =>
  ticket(el)?.shadowRoot!.querySelector("wt-row-actions.print-again")?.hasAttribute("data-open") ??
  false;
const back = async (el: TillApp) => {
  const popped = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await popped;
  await flush(el);
};

beforeEach(() => {
  resetBillPayDrafts();
  setLocale("en-GB");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function foundReceipt() {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      deviceId: "dev-1",
      capabilities: ["take-orders", "print-receipt"],
    }),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
    listBills: vi.fn().mockResolvedValue(listPage([])),
    listTransactions: vi.fn().mockResolvedValue(listPage([])),
    getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "F1" }),
    getTransactionReceiptPrint: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getTransactionDeliveries: vi.fn().mockResolvedValue(delivered),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipment),
    getReceiptPrintStatus: vi.fn(),
    reprintTransaction: vi.fn().mockResolvedValue(undefined),
    printTransactionInvoice: vi.fn().mockResolvedValue(undefined),
    getInvoiceDeliveries: vi.fn(),
    printReceipt: vi.fn(),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "staff", displayName: "Staff", permissions: [] });
  await flush(el);
  emit(shell(el), "find-bill");
  await flush(el);
  const findPath = location.pathname;
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ saleId: "sale-history", workingOrderId: null }),
  });
  await flush(el);
  await expect.poll(() => ticket(el)).not.toBeNull();
  return { el, findPath, receiptPath: location.pathname };
}

const openSheet = async (el: TillApp) => {
  await userEvent.click(ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint]")!);
  await flush(el);
  await expect.poll(() => sheetOpen(el)).toBe(true);
};

it("Print again's sheet draws Print 52 px tall with a 16 px label", async () => {
  const { el } = await foundReceipt();
  await openSheet(el);
  const print = ticket(el)!
    .shadowRoot!.querySelector("[data-print-again]")!
    .shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(print).fontSize).toBe("16px");
  // Layout height, as the sheet may still be sliding in.
  expect(print.offsetHeight).toBe(52);
});

it("browser Back with Print again's sheet open closes only the sheet, and Back again leaves for Find a bill", async () => {
  const { el, findPath, receiptPath } = await foundReceipt();
  expect(receiptPath).not.toBe(findPath);
  await openSheet(el);
  const receipt = ticket(el);

  await back(el);
  expect(sheetOpen(el)).toBe(false);
  expect(ticket(el)).toBe(receipt);
  expect(location.pathname).toBe(receiptPath);

  await back(el);
  await expect.poll(() => ticket(el)).toBeNull();
  expect(location.pathname).toBe(findPath);
  expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull();
});

it("closing Print again's sheet without Back leaves no step behind, so Back leaves the receipt", async () => {
  const { el, findPath, receiptPath } = await foundReceipt();
  await openSheet(el);
  await userEvent.keyboard("{Escape}");
  await flush(el);
  await expect.poll(() => sheetOpen(el)).toBe(false);
  await expect.poll(() => location.pathname).toBe(receiptPath);

  await back(el);
  await expect.poll(() => ticket(el)).toBeNull();
  expect(location.pathname).toBe(findPath);
});

it("Forward after Back leaves Print again's sheet closed on the receipt, as Pay and its camera stay closed", async () => {
  const { el, findPath, receiptPath } = await foundReceipt();
  await openSheet(el);
  const receipt = ticket(el);
  expect(location.pathname).not.toBe(receiptPath);
  await back(el);
  expect(sheetOpen(el)).toBe(false);

  const forward = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.forward();
  await forward;
  await flush(el);
  await expect.poll(() => location.pathname).toBe(receiptPath);
  expect(sheetOpen(el)).toBe(false);
  expect(ticket(el)).toBe(receipt);

  await back(el);
  await expect.poll(() => ticket(el)).toBeNull();
  expect(location.pathname).toBe(findPath);
});

/** The veiled page around the sheet, which wt-row-actions draws as its popup. */
const veiledPage = (el: TillApp) =>
  ticket(el)!
    .shadowRoot!.querySelector("wt-row-actions.print-again")!
    .shadowRoot!.querySelector<HTMLElement>('[part="popup"]')!;

it.each([
  ["Escape", () => userEvent.keyboard("{Escape}")],
  [
    "a tap outside it",
    (el: TillApp) => userEvent.click(veiledPage(el), { position: { x: 10, y: 10 } }),
  ],
  [
    "a print sent",
    (el: TillApp) =>
      userEvent.click(ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!),
  ],
] as const)(
  "Forward after closing Print again's sheet by %s leaves it closed on the receipt",
  async (_, close) => {
    const { el, findPath, receiptPath } = await foundReceipt();
    await openSheet(el);
    const receipt = ticket(el);
    await close(el);
    await flush(el);
    await expect.poll(() => sheetOpen(el)).toBe(false);
    await expect.poll(() => location.pathname).toBe(receiptPath);

    const forward = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.forward();
    await forward;
    await flush(el);
    await expect.poll(() => location.pathname).toBe(receiptPath);
    expect(sheetOpen(el)).toBe(false);
    expect(ticket(el)).toBe(receipt);

    await back(el);
    await expect.poll(() => ticket(el)).toBeNull();
    expect(location.pathname).toBe(findPath);
  },
);

it.each([
  ["closed", false],
  ["open", true],
])(
  "signing out on a found receipt with Print again's sheet %s leaves the next person's Back off Find a bill",
  async (_, withSheet) => {
    const { el } = await foundReceipt();
    if (withSheet) await openSheet(el);
    const left = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    emit(shell(el)!, "logout");
    await left;
    await expect.poll(() => lock(el)).not.toBeNull();
    await expect.poll(() => location.pathname).toBe("/pos/tabs/counter");
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
    await expect.poll(() => shell(el)).not.toBeNull();
    expect(ticket(el)).toBeNull();

    await back(el);
    expect(location.pathname).toBe("/pos/tabs/counter");
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBeNull();
    expect(ticket(el)).toBeNull();
  },
);

it.each([
  [
    "a print sent",
    (el: TillApp) =>
      userEvent.click(ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!),
  ],
  [
    "the sheet hidden",
    async (el: TillApp) =>
      ticket(el)!.shadowRoot!.querySelector<WtRowActions>("wt-row-actions.print-again")!.hide(),
  ],
] as const)(
  "the receipt's Back right after %s closes Print again's sheet returns to Find a bill",
  async (_, close) => {
    const { el, findPath } = await foundReceipt();
    await openSheet(el);
    const receipt = ticket(el)!;
    await close(el);
    emit(receipt, "back-to-find-bill");
    await expect.poll(() => ticket(el)).toBeNull();
    await expect.poll(() => location.pathname).toBe(findPath);
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull();
  },
);
