import { pastEarlyPress, pastFootChange } from "../src/widgets/early-press.test-helpers.js";
import { expect, vi, type Mock } from "vitest";
import { userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import type { WtShareList, WtStepper } from "@waitron/ui";
import {
  adjustmentStubs,
  draftServer,
  segmentedButton,
  servedMenus,
  type DraftServer,
} from "../src/widgets/test-helpers.js";
import { BAR_PRINTER, SECOND_READER, roleOf } from "./pay-equipment-fixtures.js";
import type { TillApp } from "../src/till-app.js";
import { resized, showView } from "../src/screens/till-table-order-screen.test-helpers.js";
import { currentLocale } from "../src/i18n/t.js";
import type { TillLockScreen } from "../src/screens/till-lock-screen.js";
import type { TillTableOrderScreen } from "../src/screens/till-table-order-screen.js";
import type { TillFloorScreen } from "../src/screens/till-floor-screen.js";
import type { TillBillPayDialog } from "../src/widgets/bill-pay-dialog.js";
import type { TillDeviceSheet } from "../src/widgets/device-sheet.js";
import type { TillPaidScreen } from "../src/widgets/paid-screen.js";
import type { TillSplitEqually } from "../src/widgets/split-equally.js";
import type { CapabilityFlag } from "../src/layout.js";
import type { TillApi } from "../src/api/client.js";
import type { FloorZone, PartyBill, TableParty, TableState } from "../src/api/floor-api.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentResult,
  BillRefundView,
  BillPaymentView,
  TillSaleResult,
} from "../src/api/payments-api.js";
import type { TabLine } from "../src/api/kitchen-api.js";
import type { DeviceEquipment, EquipmentItem, StaffNotice } from "../src/api/device-session-api.js";
import type { ZoneOffers } from "../src/api/menu-api.js";
import { deviceZonesFixture } from "./device-zones.js";

export {
  BAR_PRINTER,
  SECOND_READER,
  equipmentItem,
  receiptPrinterEquipment,
  roleOf,
} from "./pay-equipment-fixtures.js";

export const diskFullNotice: StaffNotice = {
  owner: "box",
  key: "storage.disk_full",
  code: "storage.disk_full",
  severity: "error",
  params: {},
};

export async function pollDiskNotice(el: TillApp): Promise<void> {
  vi.advanceTimersByTime(15_000);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-notice-strip")?.notices).toContainEqual(
      diskFullNotice,
    ),
  );
}

/** A fresh draft server for each test, holding the bills the payment suites open. */
export function resetBillPayDrafts(): void {
  drafts = draftServer();
  drafts.bills.add("wo-5");
  drafts.bills.add("wo-9");
}

export async function discardUnsavedLeave(el: TillApp): Promise<void> {
  await flush(el);
  await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true);
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await flush(el);
}

export const zone: FloorZone = {
  id: "z1",
  name: "Dining room",
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
};

export function partyOf(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "v1" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 3,
    },
    id: "v1",
    revision: 3,
    guestCount: 4,
    state: "open",
    name: null,
    displayName: "4",
    openingBillId: "wo-4",
    outstanding: "120.00",
    billCount: 1,
    tableIds: ["t4"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

export function heldTable(partyOver: Partial<TableParty> = {}): TableState {
  return {
    id: "t4",
    label: "4",
    shortName: "4",
    zoneId: "z1",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    tabLineCount: 4,
    tabTotal: "120.00",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: partyOf(partyOver),
  };
}

export function billOf(over: Partial<PartyBill> = {}): PartyBill {
  return {
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId: "wo-4",
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v1",
    label: null,
    billNumber: 1,
    billName: null,
    status: "open",
    total: "120.00",
    outstanding: "120.00",
    hasPayments: false,
    receiptAvailable: false,
    ...over,
  };
}

export function line(over: Partial<TabLine>): TabLine {
  return {
    customerName: "Customer name",
    changesAfterSending: "held-or-waiting",
    stationId: null,
    movable: false,
    id: `line-${over.lineNo}`,
    groupId: null,
    lineNo: 1,
    productId: "p",
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "1.00",
    servedAt: null,
    courseId: null,
    sentAt: "2026-09-30T19:00:00.000Z",
    firedAt: "2026-09-30T19:00:00.000Z",
    state: "queued",
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
    ...over,
  };
}

// The owner's €120.00 bill: Paella, Rib steak, Salad, and two items a guest takes onto a bill of
// their own, Tarta and Vino, €30.00 between them.
export const paella = line({ lineNo: 1, name: "Paella", unitPriceGross: "40.00" });
export const chuleton = line({ lineNo: 2, name: "Rib steak", unitPriceGross: "35.00" });
export const ensalada = line({ lineNo: 3, name: "Salad", unitPriceGross: "15.00" });
export const tarta = line({ lineNo: 4, name: "Tarta", unitPriceGross: "12.00" });
export const vino = line({ lineNo: 5, name: "Vino", unitPriceGross: "18.00" });
export const bill120 = [paella, chuleton, ensalada, tarta, vino];

export function balanceOf(over: Partial<BillBalance> = {}): BillBalance {
  return {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "120.00",
    received: "0.00",
    reserved: "0.00",
    outstanding: "120.00",
    overpaid: "0.00",
    tips: "0.00",
    payments: [],
    ...over,
  };
}

export function paymentOf(over: Partial<BillPaymentView> = {}): BillPaymentView {
  return {
    id: "pay-1",
    submissionId: "sub-1",
    kind: "contribution",
    shareOf: null,
    method: "cash",
    entry: null,
    applied: "50.00",
    tip: "0.00",
    tendered: "50.00",
    change: "0.00",
    state: "received",
    createdAt: "2026-09-30T20:00:00.000Z",
    receivedAt: "2026-09-30T20:00:00.000Z",
    refunds: [],
    ...over,
  };
}

export function receivedCash(total: string, tendered = total, change = "0.00") {
  return takenOf(
    { id: "collection-1", kind: "share", shareOf: 1, applied: total, tendered, change },
    {
      workingOrderId: "wo-debt",
      total,
      received: total,
      outstanding: "0.00",
      status: "settled",
    },
    invoiceOf(total),
  );
}

export function cashCollection(
  total: string,
  tendered = total,
  change = "0.00",
): Pick<TillApi, "getBillBalance" | "previewBillPayment" | "takeBillPayment"> {
  return {
    getBillBalance: vi.fn().mockResolvedValue(
      balanceOf({
        workingOrderId: "wo-debt",
        total,
        outstanding: total,
        status: "placed",
      }),
    ),
    previewBillPayment: vi.fn().mockResolvedValue(cash(total, change)),
    takeBillPayment: vi.fn().mockResolvedValue(receivedCash(total, tendered, change)),
  };
}

export function readerReplies(reply: () => Promise<unknown>) {
  return {
    takeBillPayment: vi.fn(() => reply()),
    checkBillReaderPayment: vi.fn(() => reply()),
  };
}

export function expectReaderChecks(api: TillApi, count: number) {
  expect(api.takeBillPayment).toHaveBeenCalledOnce();
  const [billId, request] = vi.mocked(api.takeBillPayment).mock.calls[0]!;
  expect(api.checkBillReaderPayment).toHaveBeenCalledTimes(count);
  for (const call of vi.mocked(api.checkBillReaderPayment).mock.calls)
    expect(call.slice(0, 2)).toEqual([billId, request.submissionId]);
}

/** A card payment received at the reader: one Keep as tip can put a tip on. */
export function cardPaymentOf(over: Partial<BillPaymentView> = {}): BillPaymentView {
  return paymentOf({ method: "card", entry: "reader", tendered: null, change: null, ...over });
}

export function completedBillRefund(
  over: Partial<BillBalance> = {},
): Pick<TillApi, "getBillBalance" | "getTenderRefundAcknowledgment"> {
  const refund: BillRefundView = {
    id: "refund-1",
    paymentId: "pay-1",
    submissionId: "refund-submission",
    appliedAmount: "1.00",
    tipAmount: "0.00",
    reason: "Charged twice",
    state: "completed",
    createdAt: "2026-09-30T20:10:00.000Z",
    completedAt: "2026-09-30T20:10:00.000Z",
  };
  const balance = balanceOf({
    ...over,
    payments: [paymentOf({ applied: "1.00", tendered: "1.00", left: "0.00", refunds: [refund] })],
  });
  return {
    getBillBalance: vi.fn().mockResolvedValue(balance),
    getTenderRefundAcknowledgment: vi.fn().mockResolvedValue({
      parent: "bill",
      workingOrderId: balance.workingOrderId,
      paymentReference: refund.paymentId,
      refund,
      printQueued: false,
      issuer: { venueName: "Venue", nif: "61000002T" },
      customerName: null,
      method: "cash",
      last4: null,
    } satisfies Awaited<ReturnType<TillApi["getTenderRefundAcknowledgment"]>>),
  };
}

export function takenOf(
  payment: Partial<BillPaymentView>,
  balance: Partial<BillBalance>,
  invoice?: TillSaleResult,
): BillPaymentResult {
  return {
    outcome: "received",
    payment: paymentOf(payment),
    balance: balanceOf(balance),
    ...(invoice === undefined ? {} : { invoice }),
  };
}

export const cash = (applied: string, change: string, tip = "0.00"): AllocationPreview => ({
  kind: "allocated",
  applied,
  tip,
  change,
  charged: null,
});

export function tipPayment(
  before: BillBalance,
  received: string,
  outstanding: string,
  amount = "2.00",
): {
  balance: BillBalance;
  api: Pick<TillApi, "getBillBalance" | "previewBillPayment"> & { useTip: Mock<TillApi["useTip"]> };
} {
  const deposit =
    before.payments.find((p) => p.tip === amount) ??
    cardPaymentOf({ applied: before.received, tip: amount });
  const balance = {
    ...before,
    payments: [deposit],
    tips: amount,
    tipAvailable: amount,
    tipToUse: amount,
  };
  const useTip = vi.fn<TillApi["useTip"]>(async (_, request) => {
    const payment = paymentOf({
      fromTip: true,
      id: "tip",
      submissionId: request.submissionId,
      applied: amount,
      tendered: null,
      change: null,
    });
    const used: BillRefundView = {
      id: "tip-transfer",
      submissionId: "tip-transfer",
      paymentId: deposit.id,
      appliedAmount: "0.00",
      tipAmount: amount,
      forBill: true,
      reason: "Tip used",
      state: "completed",
      createdAt: payment.createdAt,
      completedAt: payment.createdAt,
    };
    const final = outstanding === "0.00";
    return takenOf(
      payment,
      {
        ...before,
        received,
        outstanding,
        tips: "0.00",
        status: final ? "settled" : before.status,
        payments: [{ ...deposit, refunds: [...deposit.refunds, used] }, payment],
        tipsUsed: [{ id: payment.submissionId, at: payment.createdAt, by: "Alex", amount }],
      },
      final ? invoiceOf(before.total) : undefined,
    );
  });
  return {
    balance,
    api: {
      getBillBalance: vi.fn().mockResolvedValue(balance),
      previewBillPayment: vi.fn<TillApi["previewBillPayment"]>(async (_, ask) =>
        cash(ask.amount ?? (useTip.mock.calls.length ? outstanding : before.outstanding), "0.00"),
      ),
      useTip,
    },
  };
}

export async function payWithTip(el: TillApp) {
  await expect.poll(() => inDialog(el, "[data-quiet-pay-use-tip]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-use-tip]");
  pastEarlyPress();
  await press(el, "[data-amount-continue]");
}

export const wholeCard: AllocationPreview = {
  kind: "allocated",
  applied: "120.00",
  tip: "0.00",
  change: null,
  charged: "120.00",
};

/** What an owed print is asked with. */
export const OWED_PRINT = { ifOwed: true, signal: expect.any(AbortSignal) };

export const invoiceOf = (total: string): TillSaleResult => ({
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  orderLabel: "4",
  orderNumber: 7,
  invoiceNumber: "F-0007",
  issuedAt: "2026-09-30T20:30:00.000Z",
  total,
  vatBreakdown: [{ rate: "10", base: "27.27", tax: "2.73" }],
  lines: [{ descriptions: { "es-ES": "Tarta" }, quantity: "1", gross: "12.00" }],
  tender: { method: "cash", change: "0.00" },
  payments: [
    { method: "cash", amount: total, tip: "0.00", tendered: total, change: "0.00", refunds: [] },
  ],
  qr: "https://example.test/vf?nif=B1&num=F-0007&date=30-09-2026&total=30.00",
});

export const formFactor = "pos" as const;

export const till = {
  locale: "en",
  invoiceLocale: "es-ES",
  venueName: "Bar Pepe",
  nif: "B12345678",
  orderFlow: "prepay" as const,
  courses: [] as { id: string; name: string; displayOrder: number }[],
  cardProvider: "none" as const,
  tipsEnabled: true,
  tipRates: ["5", "10", "15"],
  formFactor: formFactor,
  capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
  inactivityTimeoutSeconds: null as number | null,
  nodeId: "n1",
  servers: [],
};

export const orderTakingTill = {
  ...till,
  capabilities: [...till.capabilities, "take-orders" as const],
};

export const offers: ZoneOffers = {
  service: {
    open: true,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    keepOpen: null,
    closedZoneName: null,
  },
  context: {
    dining: null,
    departmentName: "Restaurant",
    zoneId: zone.id,
    departmentId: "department-default",
    serviceMode: "prepay",
  },
  defaultMenuId: null,
  menus: servedMenus([{ id: "cat-default", name: "Menu", isDefault: true, versionId: "v1" }], []),
  offers: [],
};

export let drafts: DraftServer;

export function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    refundDrawers: vi.fn().mockResolvedValue(null),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"])),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "en",
      loginDefault: "en",
    }),
    getTill: vi.fn().mockResolvedValue(till),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
    }),
    getDeviceStationScreen: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    listStaff: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(offers),
    listZoneOffers: vi.fn().mockResolvedValue(offers),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getTablesState: vi.fn().mockResolvedValue([heldTable()]),
    listZones: vi.fn().mockResolvedValue([zone]),
    getPartyBills: vi.fn().mockResolvedValue([billOf()]),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [] }),
    readCustomerChange: vi.fn().mockResolvedValue({
      customer: null,
      latestNumber: "",
      offered: false,
      alwaysMoves: false,
      delivery: {
        default: null,
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      },
      moveDelivery: {
        default: null,
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      },
    }),
    getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 0 }),
    listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [], printProblems: [] }),
    moveDishes: vi.fn().mockResolvedValue({ billId: "wo-check" }),
    recordSale: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    collectOrder: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    pay: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    pendingSimulationOutcome: vi.fn(() => undefined),
    getBillBalance: vi.fn().mockResolvedValue(balanceOf()),
    changeGuestSplit: vi.fn(function (this: TillApi, billId: string) {
      return this.getBillBalance(billId);
    }),
    previewBillPayment: vi.fn().mockResolvedValue(cash("40.00", "10.00")),
    takeBillPayment: vi.fn(),
    previewItemPayment: vi.fn(),
    payForItems: vi.fn(),
    keepOverpaidAsTip: vi.fn(),
    reprint: vi.fn().mockResolvedValue(undefined),
    printReceipt: vi.fn().mockResolvedValue(undefined),
    getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
    logout: vi.fn().mockResolvedValue(undefined),
    ...adjustmentStubs(),
    listDrafts: drafts.listDrafts,
    saveDraft: drafts.saveDraft,
    submitDraft: drafts.submitDraft,
    ...overrides,
  } as unknown as TillApi;
}

export async function flush(el: TillApp, rounds = 3): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

export function emit(source: Element, type: string, detail?: unknown): void {
  if (
    type === "change-line" &&
    typeof detail === "object" &&
    detail !== null &&
    !Object.hasOwn(detail, "expectedEdit")
  ) {
    detail = { ...detail, expectedEdit: (source as TillTableOrderScreen).billEdit };
  }
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

export const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
export const money = (amount: string) => formatMoney(amount, currentLocale());
export const lock = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillLockScreen>("till-lock-screen")!;
export const shell = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>("till-shell")!;
export const floor = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillFloorScreen>("till-floor-screen")!;
export const tableOrder = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;
export const dialog = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillBillPayDialog>("till-bill-pay-dialog");

export async function openCollectionPay(el: TillApp) {
  el.shadowRoot!.querySelector("till-find-bill-dialog")!
    .shadowRoot!.querySelector<HTMLElement>("[data-pay]")!
    .click();
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await flush(el);
  return dialog(el)!;
}

/** A refund on a table: its rows in View payments, and what the order says of it, if anything. */
export async function expectRefundRows(el: TillApp, rows: [string, string][], says = "") {
  const refunding = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
  await expect.poll(refunding, { timeout: 5_000 }).toBeNull();
  await flush(el, 6);
  const order = tableOrder(el);
  expect(text(order.shadowRoot!.querySelector("[data-refund-outcome]"))).toBe(says);
  emit(order, "table-give-back", { excess: null });
  const listed = () =>
    [
      ...(dialog(el)?.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>(
        "[data-payment-refunded] wt-menu-row",
      ) ?? []),
    ].map(({ label, value }) => [label, value]);
  await expect.poll(listed).toEqual(rows);
}

export async function closeBillPay(el: TillApp): Promise<void> {
  emit(dialog(el)!, "bill-pay-close");
  await expect.poll(() => dialog(el)).toBeNull();
  await flush(el);
}

/** The Paid screen that follows a guest's share of Split equally, or null. */
export const paidScreen = (el: TillApp) =>
  dialog(el)?.shadowRoot?.querySelector<TillPaidScreen>("till-paid-screen") ?? null;

/** Finds `selector` in Pay, or in the Paid screen that follows a guest's share of Split equally. */
export const inDialog = (el: TillApp, selector: string) => {
  type Found = HTMLElement & { error: string; disabled: boolean };
  const shown = dialog(el)!.shadowRoot!;
  return (
    shown.querySelector<Found>(selector) ??
    shown.querySelector("till-paid-screen")?.shadowRoot?.querySelector<Found>(selector) ??
    null
  );
};
export const shownBalance = (el: TillApp) => {
  const balance = dialog(el)?.balance;
  if (inDialog(el, "[data-quiet-pay], [data-cash-pay]") !== null && balance != null)
    return balanceShows(balance.total, balance.received, balance.outstanding, balance.reserved);
  return {
    total: text(inDialog(el, "[data-pay-total] dd")),
    received: text(inDialog(el, "[data-pay-received] dd")),
    // Pay leaves the card-in-progress line out while no card holds anything.
    reserved:
      inDialog(el, "[data-pay-reserved]") === null
        ? money("0.00")
        : text(inDialog(el, "[data-pay-reserved] dd")),
    outstanding: text(inDialog(el, "[data-pay-outstanding] dd")),
  };
};
export const balanceShows = (
  total: string,
  received: string,
  outstanding: string,
  reserved = "0.00",
) => ({
  total: money(total),
  received: money(received),
  reserved: money(reserved),
  outstanding: money(outstanding),
});

export async function openTable(
  el: TillApp,
  permissions: string[] = ["payment.take"],
  personId = "p1",
): Promise<TillTableOrderScreen> {
  await flush(el);
  emit(lock(el), "logged-in", { personId, displayName: "Ana", permissions });
  await flush(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", { tableId: "t4", seated: true });
  await flush(el);
  return tableOrder(el);
}

/** Presses Skip on the guest's bill when the open Pay shows it first; otherwise does nothing. */
export async function skipGuestBill(
  el: TillApp,
  settle: (el: TillApp) => Promise<void> = flush,
): Promise<void> {
  const guest = dialog(el)?.shadowRoot?.querySelector("till-guest-bill");
  if (guest == null) return;
  await guest.updateComplete;
  guest.shadowRoot!.querySelector<HTMLElement>("[data-guest-skip]")!.click();
  await settle(el);
}

export async function handBackGuestBill(el: TillApp, control: "done" | "skip" = "done") {
  const guest = () => dialog(el)?.shadowRoot?.querySelector("till-guest-bill") ?? null;
  await expect.poll(guest).not.toBeNull();
  const shown = guest()!;
  await shown.updateComplete;
  shown.shadowRoot!.querySelector<HTMLElement>(`[data-guest-${control}]`)!.click();
  await flush(el);
}

export async function openDialog(
  el: TillApp,
  way: "items" | "contribution" | "share" | "rest",
  recovery?: "settling",
) {
  const order = tableOrder(el);
  pastFootChange();
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  await skipGuestBill(el);
  const pay = dialog(el);
  if (pay === null) {
    if (recovery !== "settling")
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
    return;
  }
  if (way !== "rest" && !pay.busy && !pay.confirmationLocked) {
    const choice = pay.shadowRoot!.querySelector<HTMLInputElement>(
      `[data-quiet-pay-way="${way}"], input[name="way"][value="${way}"]`,
    );
    expect(choice).not.toBeNull();
    choice!.click();
    await flush(el);
  }
}

export async function showBillFooter(order: TillTableOrderScreen): Promise<void> {
  await resized(order);
  await showView(order, "order", { ifShown: true });
}

/** Chooses cash on Pay's Cash screen with its keypad, and waits for the box's read of it unless
 * `answered` is false. */
export async function typeCash(el: TillApp, value: string, answered = true): Promise<void> {
  await reviewItems(el);
  if (inDialog(el, "[data-cash-pay]") === null) await press(el, "[data-quiet-pay-cash]");
  const numericPad = inDialog(el, "till-numeric-pad") as unknown as HTMLElement & { value: string };
  const pad = numericPad.shadowRoot!;
  const typed = [...numericPad.value].map(() => "backspace");
  const tendered = value.replace(",", ".");
  const said = () => inDialog(el, "[data-cash-pay] wt-form-actions")?.error ?? "";
  const before = said();
  const refusal = dialog(el)!.refusal;
  for (const key of [...typed, ...tendered]) {
    pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await flush(el);
  }
  if (!answered) return;
  await expect
    .poll(
      () =>
        dialog(el) === null ||
        inDialog(el, "[data-pay-continue]")?.disabled === false ||
        cashError(el) !== "" ||
        (said() !== "" && said() !== before) ||
        dialog(el)!.refusal !== refusal,
    )
    .toBe(true);
}

/** What the Cash screen says beside the cash chosen; empty when it says nothing. */
export const cashError = (el: TillApp) =>
  inDialog(el, '[data-cash-pay] wt-price-input[name="tendered"]')?.error ||
  (inDialog(el, "[data-cash-pay] #cash-error")?.textContent ?? "").trim();

export async function type(el: TillApp, name: string, value: string): Promise<void> {
  const selector = `:is(wt-input, wt-price-input)[name="${name}"]:not([data-cash-pay] *)`;
  if (inDialog(el, selector) === null) {
    if (name === "tendered") return typeCash(el, value);
    if (name === "cardTip") await press(el, "[data-quiet-pay-tip]");
    if (name === "externalRef") await press(el, "[data-quiet-pay-manual]");
  }
  const input = inDialog(el, selector)!.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await flush(el);
}

const payDialog = (el: TillApp | TillBillPayDialog): TillBillPayDialog =>
  el.localName === "till-bill-pay-dialog" ? (el as TillBillPayDialog) : dialog(el as TillApp)!;

const shareField = (el: TillApp | TillBillPayDialog) =>
  payDialog(el).shadowRoot!.querySelector<WtStepper>('wt-stepper[name="people"]');

const splitScreen = (el: TillApp | TillBillPayDialog) =>
  payDialog(el).shadowRoot!.querySelector<TillSplitEqually>("till-split-equally");

const shareWay = (el: TillApp | TillBillPayDialog) =>
  payDialog(el).shadowRoot!.querySelector<HTMLElement & { selected?: boolean; checked?: boolean }>(
    '[data-quiet-pay-way="share"], input[name="way"][value="share"]',
  );

/** The share's Pay: one guest of Split equally, its list of shares in place of the ways. */
const sharePayList = (el: TillApp | TillBillPayDialog) =>
  payDialog(el).shadowRoot!.querySelector<WtShareList>("[data-quiet-pay] wt-share-list");

async function pressBack(el: TillApp | TillBillPayDialog, bar: Element): Promise<void> {
  const backToSplit = splitScreen(el) === null;
  emit(bar, "wt-back");
  // A history-backed Back changes the screen only after the destination is accepted.
  await expect.poll(() => splitScreen(el) !== null).toBe(backToSplit);
  await settle(el);
}

/** Opens Split equally from the share's way, or from the share's Pay with its Back. */
async function openSplit(el: TillApp | TillBillPayDialog): Promise<void> {
  if (sharePayList(el) !== null)
    return pressBack(el, payDialog(el).shadowRoot!.querySelector("[data-quiet-pay] wt-top-bar")!);
  shareWay(el)!.click();
  await expect.poll(() => splitScreen(el) ?? shareField(el)).not.toBeNull();
  await settle(el);
}

async function settle(el: TillApp | TillBillPayDialog): Promise<void> {
  const pay = payDialog(el);
  if (pay !== el) return flush(el as TillApp);
  for (let i = 0; i < 3; i++) {
    await pay.updateComplete;
    await splitScreen(el)?.updateComplete;
  }
}

/** Splits the bill equally among `n` guests still to pay: on a table, on the Split equally
 * screen (its − and + set `n` beside the guests already paid, then Start); on Counter, with
 * its People stepper. Chooses Split equally first when neither is shown. `el` is the app or the Pay
 * dialog itself. The guest's share screen that follows is skipped, unless `guestAsked`. */
export async function splitAmong(
  el: TillApp | TillBillPayDialog,
  n: number,
  { guestAsked = false } = {},
): Promise<void> {
  if (shareField(el) === null && splitScreen(el) === null) await openSplit(el);
  const screen = splitScreen(el);
  const stepper = shareField(el) ?? screen!.shadowRoot!.querySelector<WtStepper>("wt-stepper")!;
  const target = n + (screen?.byPhone ? 0 : (screen?.paid.length ?? 0));
  while (stepper.value !== target) {
    const step = stepper.value! < target ? 1 : -1;
    const button = stepper.shadowRoot!.querySelector<HTMLButtonElement>(
      `button[data-step="${step}"]`,
    )!;
    expect(button.disabled, `Split equally reaches ${target} guests`).toBe(false);
    button.click();
    await screen?.updateComplete;
    await stepper.updateComplete;
  }
  screen?.shadowRoot!.querySelector<HTMLElement>("wt-button[data-split-start]")!.click();
  await settle(el);
  if (!guestAsked) await skipGuestShare(el);
}

/** Presses Skip on a guest's share screen when Pay shows one; otherwise does nothing. */
export async function skipGuestShare(el: TillApp | TillBillPayDialog): Promise<void> {
  const guest = payDialog(el).shadowRoot!.querySelector("till-guest-bill");
  if (!guest?.share) return;
  await guest.updateComplete;
  guest.shadowRoot!.querySelector<HTMLElement>("[data-guest-skip]")!.click();
  await settle(el);
}

/** The guests the split still waits for. On Counter, the chosen count, null when empty; on a
 * table, the unpaid rows of the Split equally screen while it shows guests of the record, null
 * otherwise. The screen is opened from the way already chosen and closed with its Back; the
 * share's Pay shows the same rows. */
export async function guestsStillToPay(el: TillApp | TillBillPayDialog): Promise<number | null> {
  const field = shareField(el);
  if (field !== null) return field.value || null;
  const onPay = sharePayList(el)?.shares;
  if (onPay !== undefined) {
    const paid = onPay.findIndex(({ state }) => state === "current");
    return paid === 0 ? null : onPay.length - paid;
  }
  const way = shareWay(el);
  if (splitScreen(el) === null) {
    if (way === null || !(way.selected === true || way.checked === true)) return null;
    await openSplit(el);
  }
  const screen = splitScreen(el)!;
  const rows = screen.shadowRoot!.querySelector<WtShareList>("wt-share-list")!.shares.length;
  const paid = screen.paid.length;
  await pressBack(el, screen.shadowRoot!.querySelector("wt-top-bar")!);
  return paid === 0 ? null : rows - paid;
}

/** Where the Split equally screen starts on a table: the stepper's count and its question. The
 * screen is opened from Split equally, as a waiter opens it, and closed with its Back. */
export async function splitStart(
  el: TillApp | TillBillPayDialog,
): Promise<{ count: number; question: string }> {
  if (splitScreen(el) === null) await openSplit(el);
  const screen = splitScreen(el)!;
  const shown = {
    count: screen.shadowRoot!.querySelector<WtStepper>("wt-stepper")!.value!,
    question: screen.shadowRoot!.querySelector("[data-split-question]")!.textContent!.trim(),
  };
  await pressBack(el, screen.shadowRoot!.querySelector("wt-top-bar")!);
  return shown;
}

export async function choosePayWay(
  el: TillApp,
  way: "whole" | "share" | "items" | "contribution",
): Promise<void> {
  await press(el, `[data-quiet-pay-way="${way}"], input[name="way"][value="${way}"]`);
}

export async function choosePayMethod(el: TillApp, method: "card" | "cash" | "manual") {
  await reviewItems(el);
  await reviewAmount(el);
  const radio = inDialog(el, `input[name="method"][value="${method}"]`);
  if (radio !== null) radio.click();
  else {
    const choice = inDialog(el, `[data-quiet-pay-${method}]`);
    expect(choice).not.toBeNull();
    if (method !== "card") choice!.click();
  }
  await flush(el);
}

export const paymentStart = (el: TillApp) =>
  inDialog(
    el,
    "[data-amount-continue], [data-pay-continue], [data-quiet-pay-card], [data-quiet-pay-cash], [data-quiet-pay-manual]",
  );

export async function readyBillCharge(el: TillApp): Promise<HTMLElementTagNameMap["wt-button"]> {
  await reviewAmount(el);
  const charge = () =>
    dialog(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-quiet-pay-card]",
    );
  await expect.poll(() => charge()?.disabled).toBe(false);
  pastFootChange();
  return charge()!;
}

export async function takeBillPaymentFromDialog(el: TillApp): Promise<void> {
  await reviewItems(el);
  await reviewAmount(el);
  if (
    inDialog(el, "[data-pay-continue]") === null &&
    inDialog(el, "[data-quiet-pay-card]") !== null
  ) {
    await userEvent.click(await readyBillCharge(el));
    await flush(el);
    return;
  }
  await press(el, "[data-pay-continue]");
  // Cash with no tip to leave and no question to answer is taken on that one press; a lost
  // answer's Check again is the test's to press.
  const pay = dialog(el);
  if (pay !== null && !pay.confirmationLocked && inDialog(el, "[data-pay-confirm]") !== null)
    await press(el, "[data-pay-confirm]");
}

/** The next guest's button also skips that guest's share screen. */
export async function press(el: TillApp, selector: string): Promise<void> {
  if (/^\[data-(?:pay-continue|quiet-pay-(?:card|cash|manual))\]$/.test(selector)) {
    await reviewItems(el);
    await reviewAmount(el);
  }
  if (selector === "[data-quiet-pay-tip]") await reviewAmount(el);
  const requested = inDialog(el, selector);
  const control =
    requested ??
    (selector === "[data-pay-continue]" ? inDialog(el, "[data-quiet-pay-card]") : null);
  control!.click();
  await flush(el);
  if (selector === "[data-pay-next]" && dialog(el) !== null) await skipGuestShare(el);
}

export async function reviewItems(el: TillApp): Promise<void> {
  const next =
    dialog(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-items-continue]",
    );
  if (next == null) return;
  await expect.poll(() => next.disabled).toBe(false);
  next.click();
  await flush(el);
}

export async function reviewAmount(el: TillApp): Promise<void> {
  const next = inDialog(el, "[data-amount-continue]");
  if (next === null) return;
  await expect.poll(() => next.disabled).toBe(false);
  next.click();
  await flush(el);
}

export const payDishRow = (el: TillBillPayDialog, lineNo: number) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(
    `[data-pay-line="${lineNo}"]`,
  );

export const payDishCheckbox = (el: TillBillPayDialog, lineNo: number) =>
  payDishRow(el, lineNo)!.shadowRoot!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

export const payDishStepper = (el: TillBillPayDialog, lineNo: number) =>
  payDishRow(el, lineNo)!.querySelector("wt-stepper")!;

export async function pressPayDish(el: TillApp, lineNo: number): Promise<void> {
  payDishCheckbox(dialog(el)!, lineNo).click();
  await flush(el);
}

/** Pay's device button and sheet. */
export const deviceSheet = (el: TillApp) =>
  (
    dialog(el) ?? el.shadowRoot!.querySelector("till-presented-pay-dialog")
  )?.shadowRoot?.querySelector<TillDeviceSheet>("till-device-sheet") ?? null;

/** Whether Pay's device sheet is open, as its button tells a screen reader. */
export function deviceSheetOpen(el: TillApp): boolean {
  const trigger = deviceSheet(el)
    ?.shadowRoot?.querySelector("wt-row-actions")
    ?.shadowRoot?.querySelector('[part="trigger"]');
  return trigger?.getAttribute("aria-expanded") === "true";
}

/** Opens Pay's device sheet with its button, as a waiter does, and returns it. */
export async function openDeviceSheet(el: TillApp): Promise<TillDeviceSheet> {
  await (dialog(el) ?? el.shadowRoot!.querySelector("till-presented-pay-dialog"))?.updateComplete;
  const sheet = deviceSheet(el);
  expect(sheet, "Pay draws the device button").not.toBeNull();
  await sheet!.updateComplete;
  if (!deviceSheetOpen(el)) {
    const trigger = sheet!
      .shadowRoot!.querySelector("wt-row-actions")!
      .shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
    await userEvent.click(trigger);
    await flush(el);
  }
  await sheet!.updateComplete;
  return sheet!;
}

/** A part payment of 30.00 in cash on `bill`, which the box takes, leaving 90.00 owed. */
export function partPaymentApi(bill: Partial<PartyBill> = {}): Record<string, unknown> {
  return {
    previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
    takeBillPayment: vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "30.00", tendered: "30.00" },
          { received: "30.00", outstanding: "90.00" },
        ),
      ),
    getPartyBills: vi.fn(async () => [billOf(bill)]),
  };
}

/** Opens Pay on table 4 and types a part payment of `amount` on An amount's keypad. */
export async function toTake(el: TillApp, amount = "30"): Promise<void> {
  await openTable(el);
  await openDialog(el, "contribution");
  await type(el, "amount", amount);
}

/** Answers the Pay window's own-receipt question. */
export async function answerOwnReceipt(el: TillApp, answer: "yes" | "no"): Promise<void> {
  const root = dialog(el)!.shadowRoot!;
  const selector = 'wt-segmented-control[name="ownReceipt"]';
  const receipt = root.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(selector);
  expect(receipt).not.toBeNull();
  await receipt!.updateComplete;
  const wanted = answer === "yes" ? "separate" : "part";
  if (receipt!.value === wanted) return;
  segmentedButton(root, selector, wanted)!.click();
  await flush(el);
}

export function equipmentWith(reader: EquipmentItem | null): DeviceEquipment {
  return {
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", reader, reader === null ? [SECOND_READER] : [reader]),
    ],
  };
}

export async function chooseCounterDining(el: TillApp, takeaway = true, answers: boolean[] = []) {
  const screen = el.shadowRoot!.querySelector("till-counter-screen")!;
  emit(screen.shadowRoot!.querySelector("till-tender-pay")!, "check-before-tender", {
    resolve: (ok: boolean) => answers.push(ok),
  });
  await flush(el);
  const sheet = el.shadowRoot!.querySelector("till-late-send-dialog")!.shadowRoot!;
  sheet.querySelectorAll<HTMLElement>("wt-choice-tile")[takeaway ? 1 : 0]!.click();
  await flush(el);
  sheet.querySelector<HTMLElement>("[data-confirm]")!.click();
  await flush(el);
}
