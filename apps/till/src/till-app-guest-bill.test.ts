import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { guestBillLabelsFor } from "@waitron/country-packs";
import type { TillApi } from "./api/client.js";
import {
  balanceOf,
  bill120,
  billOf,
  closeBillPay,
  deviceSheetOpen,
  dialog,
  emit,
  floor,
  flush,
  inDialog,
  openTable,
  paymentOf,
  resetBillPayDrafts,
  shell,
  showBillFooter,
  stubApi,
  tableOrder,
  till,
} from "../test/bill-pay-app.js";
import { twoReaderEquipment } from "../test/pay-equipment-fixtures.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import type { CapabilityFlag } from "./layout.js";
import * as party from "../test/party-app-fixture.js";
import {
  cancelReason,
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const tipsVenue = (over: Record<string, unknown> = {}) => ({
  getTill: vi.fn().mockResolvedValue({ ...till, tipsEnabled: true, ...over }),
});

async function mountApp(overrides: Record<string, unknown> = {}) {
  const api = stubApi({
    ...tipsVenue(),
    putLocale: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  return { el, api };
}

async function openPay(el: TillApp): Promise<void> {
  const order =
    el.shadowRoot!.querySelector("till-table-order-screen") ??
    (await openTable(el, ["payment.take"]));
  vi.clearAllMocks();
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
}

const guestBill = (el: TillApp) => dialog(el)?.shadowRoot?.querySelector("till-guest-bill") ?? null;
const quietPay = (el: TillApp) => dialog(el)?.shadowRoot?.querySelector("[data-quiet-pay]") ?? null;

async function handBack(el: TillApp, control: "skip" | "done"): Promise<void> {
  await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
  const shown = guestBill(el)!;
  await shown.updateComplete;
  shown.shadowRoot!.querySelector<HTMLElement>(`[data-guest-${control}]`)!.click();
  await flush(el);
}

describe("the guest's bill in the till", () => {
  it("opens first on Pay from the order screen", async () => {
    const { el } = await mountApp();
    await openPay(el);

    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    expect(quietPay(el)).toBeNull();
  });

  it("opens first on Pay from the floor's Pay", async () => {
    await pageAt(390, 844);
    const { el } = await party.mountApp(
      {
        getTill: vi.fn(async () => ({
          ...party.till,
          tipsEnabled: true,
          capabilities: ["take-orders", "take-cash"],
        })),
        getBillBalance: vi.fn(async (workingOrderId: string) =>
          balanceOf({ workingOrderId, total: "30.00", outstanding: "30.00" }),
        ),
        getTablesState: vi.fn(async () => [
          party.seated({
            signals: [{ kind: "bill_requested", requestedAt: "2026-11-01T12:00:00Z" }],
          }),
        ]),
      },
      { smallScreen: true },
    );
    await party.toFloor(el, ["payment.take"]);
    onTestFinished(resetPage);
    await page.getByRole("button", { name: "Pay · Table 4", exact: true }).click();

    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
  });

  it("says the bill could not be read, with no total, when Pay from the floor cannot read its lines", async () => {
    await pageAt(390, 844);
    const { el } = await party.mountApp(
      {
        getTill: vi.fn(async () => ({
          ...party.till,
          tipsEnabled: true,
          capabilities: ["take-orders", "take-cash"],
        })),
        getTabLines: vi.fn().mockRejectedValue(new Error("offline")),
        getBillBalance: vi.fn(async (workingOrderId: string) =>
          balanceOf({ workingOrderId, total: "30.00", outstanding: "30.00" }),
        ),
        getTablesState: vi.fn(async () => [
          party.seated({
            signals: [{ kind: "bill_requested", requestedAt: "2026-11-01T12:00:00Z" }],
          }),
        ]),
      },
      { smallScreen: true },
    );
    await party.toFloor(el, ["payment.take"]);
    onTestFinished(resetPage);
    await page.getByRole("button", { name: "Pay · Table 4", exact: true }).click();

    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    const shown = guestBill(el)!;
    await shown.updateComplete;
    const part = (selector: string) => shown.shadowRoot!.querySelector<HTMLElement>(selector);
    expect(part("[data-guest-failed]")?.textContent?.trim()).toBe(t("table.error"));
    expect(shown.shadowRoot!.querySelectorAll("[data-guest-row]")).toHaveLength(0);
    expect(part("[data-guest-total]")!.hidden).toBe(true);
    expect(part("[data-guest-skip]")).not.toBeNull();
  });

  it("shows no total beside lines older than the bill's total, and the new total once its lines are read", async () => {
    const { el, api } = await mountApp();
    await openPay(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    const shown = () => guestBill(el)!.shadowRoot!;
    await expect
      .poll(() => shown().querySelector("[data-guest-total]")?.textContent)
      .toContain("120,00");
    const extra = { ...bill120[0]!, id: "line-new", lineNo: 99, unitPriceGross: "10.00" };
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(api.getPartyBills).mockResolvedValue([
      billOf({ revision: 1, total: "130.00", outstanding: "130.00" }),
    ]);
    vi.mocked(api.getBillBalance).mockResolvedValue(
      balanceOf({ revision: 1, total: "130.00", outstanding: "130.00" }),
    );
    vi.mocked(api.getTabLines).mockImplementation(async () => {
      await held;
      return { lines: [...bill120, extra], revision: 1, receiptTradingName: null };
    });
    window.dispatchEvent(new Event("focus"));

    await vi.waitFor(() => expect(vi.mocked(api.getTabLines)).toHaveBeenCalled());
    await flush(el);
    await guestBill(el)!.updateComplete;
    expect(shown().querySelector("[data-guest-total] wt-placeholder")).not.toBeNull();
    expect(shown().querySelector("[data-guest-total]")!.textContent).not.toContain("130,00");
    release();
    await expect
      .poll(() => shown().querySelector("[data-guest-total]")?.textContent)
      .toContain("130,00");
    expect(shown().querySelectorAll("[data-guest-row]").length).toBeGreaterThan(0);
  });

  it("shows no total beside lines newer than Pay's balance, and the new total once the balance is read", async () => {
    const { el, api } = await mountApp();
    await openPay(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    const shown = () => guestBill(el)!.shadowRoot!;
    await expect
      .poll(() => shown().querySelector("[data-guest-total]")?.textContent)
      .toContain("120,00");
    const rows = shown().querySelectorAll("[data-guest-row]").length;
    const extra = { ...bill120[0]!, id: "line-new", lineNo: 99, unitPriceGross: "10.00" };
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(api.getPartyBills).mockResolvedValue([
      billOf({ revision: 1, total: "130.00", outstanding: "130.00" }),
    ]);
    vi.mocked(api.getTabLines).mockResolvedValue({
      lines: [...bill120, extra],
      revision: 1,
      receiptTradingName: null,
    });
    vi.mocked(api.getBillBalance).mockImplementation(async () => {
      await held;
      return balanceOf({ revision: 1, total: "130.00", outstanding: "130.00" });
    });
    window.dispatchEvent(new Event("focus"));

    await expect.poll(() => shown().querySelectorAll("[data-guest-row]").length).toBe(rows + 1);
    expect(shown().querySelector("[data-guest-total] wt-placeholder")).not.toBeNull();
    expect(shown().querySelector("[data-guest-total]")!.textContent).not.toContain("120,00");
    release();
    await expect
      .poll(() => shown().querySelector("[data-guest-total]")?.textContent)
      .toContain("130,00");
  });

  it("keeps the time the guest's bill was first shown when Pay draws again", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-26T20:00:00.000Z") });
    onTestFinished(() => void vi.useRealTimers());
    const { el } = await mountApp();
    await openPay(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    const when = () => guestBill(el)!.shadowRoot!.querySelector("[data-guest-when]")!.textContent;
    await guestBill(el)!.updateComplete;
    const first = when();
    vi.setSystemTime(new Date("2026-11-26T20:02:00.000Z"));
    el.requestUpdate();
    await flush(el);
    await guestBill(el)!.updateComplete;

    expect(when()).toBe(first);
  });

  it("never heads a bill with the trading name read with lines it no longer shows", async () => {
    const { el, api } = await mountApp({
      getTabLines: vi
        .fn()
        .mockResolvedValue({ lines: bill120, revision: 0, receiptTradingName: "Bar Sur" }),
    });
    await openTable(el, ["payment.take"]);
    vi.mocked(api.getTabLines).mockRejectedValue(new Error("offline"));
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await openPay(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    await guestBill(el)!.updateComplete;

    expect(guestBill(el)!.shadowRoot!.querySelector("[data-guest-venue]")!.textContent).not.toBe(
      "Bar Sur",
    );
  });

  it.each([false, true])("Back closes Pay to the table (after Skip: %s)", async (skipped) => {
    const { el } = await mountApp();
    await openPay(el);
    if (skipped) await handBack(el, "skip");
    else await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    history.back();

    await expect.poll(() => dialog(el)).toBeNull();
    expect(tableOrder(el)?.orderId).toBe("wo-4");
  });

  it.each(["skip", "done"] as const)(
    "%s goes on to Pay and Edit does not bring the guest's bill back",
    async (control) => {
      const { el } = await mountApp();
      await openPay(el);
      await handBack(el, control);

      await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
      expect(guestBill(el)).toBeNull();
      emit(dialog(el)!, "bill-pay-edit");
      await flush(el);
      expect(guestBill(el)).toBeNull();
      expect(quietPay(el)).not.toBeNull();
    },
  );

  it("does not show the guest's bill again when a deferred close is cancelled", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: true,
        capabilities: [...till.capabilities, "close-deferred"],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
    });
    await openPay(el);
    await handBack(el, "skip");
    emit(dialog(el)!, "bill-pay-deferred");
    await flush(el);
    const closing = () => el.shadowRoot!.querySelector("till-deferred-close-dialog");
    await vi.waitFor(() => expect(closing()).not.toBeNull());
    emit(closing()!, "deferred-close-cancel");
    await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());

    expect(guestBill(el)).toBeNull();
  });

  it("opens again on a fresh Pay after Pay was closed", async () => {
    const { el } = await mountApp();
    await openPay(el);
    await handBack(el, "skip");
    await closeBillPay(el);
    await openPay(el);

    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
  });

  it("keeps the guest's language pick inside the guest's bill", async () => {
    const { el, api } = await mountApp({
      ...tipsVenue({ receiptLanguages: ["es-ES", "ca-ES"] }),
      setOrderReceiptLanguage: vi.fn(),
    });
    await openPay(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    const staff = currentLocale();
    await guestBill(el)!.updateComplete;
    const chip = guestBill(el)!.shadowRoot!.querySelector<HTMLElement>(
      'wt-row-actions[data-sheet="guest-language"]',
    )!;
    await userEvent.click(chip.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
    await vi.waitFor(() =>
      expect(chip.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true),
    );
    await userEvent.click(chip.querySelector<HTMLElement>('[data-choice="ca-ES"]')!);
    await flush(el);

    expect(vi.mocked(api.putLocale)).not.toHaveBeenCalled();
    expect(vi.mocked(api.setOrderReceiptLanguage)).not.toHaveBeenCalled();
    expect(currentLocale()).toBe(staff);
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
    await guestBill(el)!.updateComplete;
    expect(guestBill(el)!.shadowRoot!.querySelector("h2")!.textContent).toBe(
      guestBillLabelsFor("ca-ES").heading,
    );
  });

  it("sends nothing but Pay's own reads between opening and Skip", async () => {
    const { el, api } = await mountApp(tipsVenue({ receiptLanguages: ["es-ES", "ca-ES"] }));
    await openPay(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    await handBack(el, "skip");

    const watched = /payment|pay$|^pay|sale|collect|receiptlanguage|adjust|discount|locale/i;
    const allowed = new Set(["getBillBalance", "previewBillPayment", "getLocales"]);
    const sent = Object.entries(api as unknown as Record<string, unknown>)
      .filter(([name, fn]) => watched.test(name) && !allowed.has(name) && vi.isMockFunction(fn))
      .filter(([, fn]) => vi.mocked(fn as TillApi["pay"]).mock.calls.length > 0)
      .map(([name]) => name);
    expect(sent).toEqual([]);
  });

  it("on a phone with no ready reader, opens Pay's device sheet by itself after Skip", async () => {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: true,
        formFactor: "pos",
        capabilities: ["print-receipt", "integrated-card-payment", "take-cash"] as CapabilityFlag[],
        cardProvider: "sumup_cloud",
        activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
        defaultReaderId: "r2",
      }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getDeviceEquipment: vi.fn().mockResolvedValue(twoReaderEquipment(null)),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
    const order = await openTable(el);
    await showBillFooter(order);
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    await handBack(el, "skip");

    await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
    await expect.poll(() => deviceSheetOpen(el)).toBe(true);
  });

  it("stays on Pay when a refund leaves nothing received on a Pay that opened holding money", async () => {
    const cashPaid = paymentOf();
    const refund = {
      id: "r-1",
      paymentId: "pay-1",
      submissionId: "rs-1",
      appliedAmount: "50.00",
      tipAmount: "0.00",
      reason: "Charged twice",
      state: "completed" as const,
      createdAt: "2026-09-30T20:10:00.000Z",
      completedAt: "2026-09-30T20:10:00.000Z",
    };
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf({ outstanding: "70.00", hasPayments: true })]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(
          balanceOf({ received: "50.00", outstanding: "70.00", payments: [cashPaid] }),
        ),
      listAdjustmentReasons: vi
        .fn()
        .mockResolvedValue([
          cancelReason,
          { ...cancelReason, id: "Charged twice", name: "Charged twice" },
        ]),
      refundBillPayment: vi.fn().mockResolvedValue({
        refund,
        balance: balanceOf({ payments: [{ ...cashPaid, refunds: [refund] }] }),
      }),
    });
    await openTable(el);
    tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(inDialog(el, '[data-payment-refund="pay-1"]')).not.toBeNull());
    expect(guestBill(el)).toBeNull();
    inDialog(el, '[data-payment-refund="pay-1"]')!.click();
    await flush(el);
    const refunding = el.shadowRoot!.querySelector("till-bill-refund-dialog")!;
    const combo = refunding.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      'wt-combobox[name="reason"]',
    )!;
    await expect
      .poll(() => combo.options.find((option) => option.label === "Charged twice"))
      .toBeDefined();
    emit(combo, "wt-change", {
      value: combo.options.find((option) => option.label === "Charged twice")!.value,
    });
    await flush(el);
    refunding.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
    await flush(el);

    await vi.waitFor(() => expect(inDialog(el, "[data-pay-refunded]")).not.toBeNull());
    expect(guestBill(el)).toBeNull();
  });
});
