import { afterEach, beforeEach, expect, vi, type Mock } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtCombobox } from "@waitron/ui";
import { cleanupWidgets, drawnText, mountWidget } from "../src/widgets/test-helpers.js";
import type { TillApp } from "../src/till-app.js";
import { setLocale, t } from "../src/i18n/t.js";
import type { CapabilityFlag } from "../src/layout.js";
import type { TillApi } from "../src/api/client.js";
import type {
  AllocationPreview,
  BillPaymentRequest,
  TillSaleResult,
} from "../src/api/payments-api.js";
import type { StaffNotice } from "../src/api/device-session-api.js";
import type { TillPresentedPayDialog } from "../src/widgets/presented-pay-dialog.js";
import { FakeNdefReader, READER_ID } from "./equipment-nfc.js";
import { deviceZonesFixture } from "./device-zones.js";
import {
  dialog,
  emit,
  equipmentItem,
  equipmentWith,
  SECOND_READER,
  tableOrder,
  flush,
  inDialog,
  paymentStart,
  deviceSheet,
  deviceSheetOpen,
  invoiceOf as saleOf,
  openTable,
  skipGuestBill,
  press,
  resetBillPayDrafts,
  showBillFooter,
  stubApi,
  takenOf,
  text,
  till,
  paidScreen,
} from "./bill-pay-app.js";
import { openPartyMenu } from "../src/screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { spanishSecondDeviceName, spanishDeviceName } from "./i18n/till-app-text.js";

export let api: TillApi;

export function setApi(replacement: TillApi): void {
  api = replacement;
}

export async function mountApp(
  {
    smallScreen: fixtureSize = false,
    ...overrides
  }: Record<string, unknown> & { smallScreen?: boolean } = {},
  smallScreen = fixtureSize,
) {
  api = stubApi(overrides);
  return mountWidget<TillApp>("till-app", { api, smallScreen });
}

export const sent = (): BillPaymentRequest[] =>
  vi.mocked(api.takeBillPayment).mock.calls.map(([, request]) => request);

/** The Paid screen's sentence as drawn, or null before the screen draws one. */
export const paidSentence = (el: TillApp) => {
  const block = paidScreen(el)?.shadowRoot?.querySelector("wt-amount-block");
  return block ? drawnText(block) : null;
};

/** The server always names an invoice's type (`readReceiptIssuer`). */
export const invoiceOf = (total: string, invoiceType: "F1" | "F2"): TillSaleResult => ({
  ...saleOf(total),
  invoiceType,
});

export const wholeCard: AllocationPreview = {
  kind: "allocated",
  applied: "120.00",
  tip: "0.00",
  change: null,
  charged: "120.00",
};

export const CLOCK_WAITING: StaffNotice = {
  owner: "box-clock",
  key: "clock.unconfirmed",
  code: "clock.unconfirmed",
  severity: "error",
  params: { agreed: 1, cause: "start" },
};
export const phoneCapabilities = [
  "print-receipt",
  "integrated-card-payment",
  "take-cash",
  "hand-keyed-card-payment",
] as CapabilityFlag[];

/** The phone's equipment when its drawer printer may open a drawer. */
export const drawerEquipment = { ...equipmentWith(SECOND_READER), opensDrawer: true };

type PhoneStubs = Record<string, unknown> & {
  smallScreen: boolean;
  getTill: Mock;
  getDeviceIdentity: Mock;
  getDeviceEquipment: Mock;
  getDeviceZones: Mock;
  previewBillPayment: Mock;
  takeBillPayment: Mock;
};

export function onPhone(
  overrides: Record<string, unknown> = {},
  tillOver: Record<string, unknown> = {},
): PhoneStubs {
  return {
    smallScreen: true,
    getTill: vi.fn().mockResolvedValue({
      ...till,
      formFactor: "pos",
      capabilities: phoneCapabilities,
      cardProvider: "sumup_cloud",
      activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
      defaultReaderId: "r2",
      ...tillOver,
    }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "d1", name: spanishDeviceName, formFactor: "pos" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
    previewBillPayment: vi.fn().mockResolvedValue(wholeCard),
    takeBillPayment: vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { method: "card", entry: "reader", applied: "120.00", tendered: null, change: null },
          { received: "120.00", outstanding: "0.00", status: "settled" },
        ),
      ),
    ...overrides,
  };
}

export async function openPhoneTable(el: TillApp) {
  const order = await openTable(el);
  await showBillFooter(order);
  return order;
}

/** The next guest's button label as `text` reads it, its no-break space read as a space. */
export const nextGuestLabel = (guest: string, amount: string) =>
  t("split_equally.next_guest")
    .replace("{guest}", guest)
    .replace("{amount}", amount)
    .replace(/\s+/g, " ");
export const inOrder = (order: Element, selector: string) =>
  order.shadowRoot!.querySelector<HTMLElement>(selector);

export async function pressPaySheet(el: TillApp, order: Element): Promise<void> {
  inOrder(order, "[data-pay-sheet]")!.click();
  await flush(el);
  await skipGuestBill(el);
}

export const THIRD_READER = equipmentItem(READER_ID, "Lector 3", {
  portable: true,
  provider: "sumup",
});
export const FOURTH_READER = equipmentItem("c45f83b1-3333-4333-8333-333333333333", "Lector 4", {
  portable: true,
  provider: "sumup",
});
export const MARC = { deviceId: "d2", deviceName: spanishSecondDeviceName, personName: "Marc" };
export const presented = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillPresentedPayDialog>("till-presented-pay-dialog");
export async function closePresentedPay(el: TillApp): Promise<void> {
  emit(presented(el)!, "presented-pay-close");
  await expect.poll(() => presented(el)).toBeNull();
  await flush(el);
}

export const inPresented = (el: TillApp, selector: string) =>
  presented(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
export const devicesOf = (el: TillApp) => deviceSheet(el)!;
export const devicesOpen = deviceSheetOpen;
export const continueButton = (el: TillApp) => paymentStart(el)!;
export const ticketView = (el: TillApp) => el.shadowRoot!.querySelector("till-ticket-view");
export const documentChoice = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog");

export function documentsBack(el: TillApp): HTMLElementTagNameMap["wt-button"] {
  const choice = documentChoice(el)!.shadowRoot!;
  const paid = choice.querySelector("till-paid-screen")?.shadowRoot;
  return (
    paid?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay-close]") ??
    paid?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay-next]") ??
    choice.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-settlement-done]")!
  );
}

export async function closeDocuments(el: TillApp): Promise<void> {
  documentsBack(el).click();
  await flush(el);
}

export async function finishFromTable(el: TillApp): Promise<void> {
  await closeDocuments(el);
  await expect.poll(() => documentChoice(el) === null).toBe(true);
  const order = tableOrder(el);
  await openPartyMenu(order);
  await userEvent.click(inOrder(order, "[data-party-menu] [data-finish-table]")!);
  await flush(el);
}

/** The devices named by the equipment dropdowns. */
export async function rowSummary(el: TillApp): Promise<string> {
  await (dialog(el) ?? presented(el))!.updateComplete;
  const devices = devicesOf(el);
  await devices.updateComplete;
  return (
    text(devices.shadowRoot!.querySelector("[data-pay-equipment-summary]")) ||
    [...devices.shadowRoot!.querySelectorAll<WtCombobox>("wt-combobox")]
      .map((box) => text(box.shadowRoot!.querySelector(".trigger")))
      .join(" · ")
  );
}

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

export const payScanner = (el: TillApp) => inDialog(el, "till-equipment-scanner");

export async function openPayQr(el: TillApp): Promise<void> {
  const row = dialog(el)!.shadowRoot!.querySelector("till-pay-equipment")!;
  await row.updateComplete;
  await userEvent.click(row.shadowRoot!.querySelector<HTMLElement>("[data-pay-qr]")!);
  await expect.poll(() => payScanner(el)).not.toBeNull();
}

export async function checkQrReturnToPay(el: TillApp): Promise<void> {
  const payPath = location.pathname;
  expect(payPath).toMatch(/^\/app\/.*\/payment\/pay$/);
  const media = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockReturnValue(new Promise(() => {}));
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => {
    media.mockRestore();
    push.mockRestore();
    replace.mockRestore();
  });
  for (const close of [
    () => history.back(),
    () => userEvent.keyboard("{Escape}"),
    () => press(el, "[data-pay-scan-back]"),
  ]) {
    push.mockClear();
    await openPayQr(el);
    expect(push).toHaveBeenCalledOnce();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "qr"));
    await close();
    await expect.poll(() => payScanner(el)).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(inDialog(el, '[name="amount"]')).toHaveProperty("value", "3.50");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  }
  replace.mockClear();
  history.forward();
  await expect.poll(() => replace.mock.calls.length).toBe(1);
  expect(location.pathname).toBe(payPath);
  expect(payScanner(el)).toBeNull();
}

export async function nfcReader(): Promise<FakeNdefReader> {
  await vi.waitFor(() => expect(FakeNdefReader.instances.at(-1)?.signal).toBeDefined());
  return FakeNdefReader.instances.at(-1)!;
}

export const onFloorWithCounter = (): PhoneStubs =>
  onPhone({
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["z1"], ["room"], null)),
  });
