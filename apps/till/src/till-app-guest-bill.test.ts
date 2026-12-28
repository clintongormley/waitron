import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { page, userEvent } from "vitest/browser";
import { COUNTRY_PACKS, guestBillLabelsFor } from "@waitron/country-packs";
import type { TillApi } from "./api/client.js";
import {
  answerOwnReceipt,
  balanceOf,
  bill120,
  billOf,
  closeBillPay,
  discardUnsavedLeave,
  deviceSheetOpen,
  dialog,
  emit,
  floor,
  flush,
  handBackGuestBill as handBack,
  inDialog,
  openTable,
  paymentOf,
  resetBillPayDrafts,
  shell,
  showBillFooter,
  choosePayMethod,
  choosePayWay,
  equipmentWith,
  invoiceOf,
  money,
  paidScreen,
  press,
  pressPayDish,
  readyBillCharge,
  reviewAmount,
  reviewItems,
  splitAmong,
  takeBillPaymentFromDialog,
  type,
  stubApi,
  tableOrder,
  takenOf,
  text,
  till,
} from "../test/bill-pay-app.js";
import { equipmentItem } from "../test/pay-equipment-fixtures.js";
import { takeCash } from "../test/cash-pay.js";
import type { ItemPaymentAsk } from "./api/item-payment-types.js";
import type { BillPaymentAsk } from "./api/payments-api.js";
import { moneyPlus } from "./state/bill-payment.js";
import { twoReaderEquipment } from "../test/pay-equipment-fixtures.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import type { CapabilityFlag } from "./layout.js";
import * as party from "../test/party-app-fixture.js";
import {
  cancelReason,
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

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
    await page.getByRole("button", { name: "Pay · 4", exact: true }).click();

    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
  });

  it("says the bill could not be read, with no total, when Pay from the floor cannot read its lines", async () => {
    await pageAt(390, 844);
    const lines = vi.fn().mockRejectedValue(new Error("offline"));
    const { el } = await party.mountApp(
      {
        getTill: vi.fn(async () => ({
          ...party.till,
          tipsEnabled: true,
          capabilities: ["take-orders", "take-cash"],
        })),
        getTabLines: lines,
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
    await page.getByRole("button", { name: "Pay · 4", exact: true }).click();

    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    const shown = guestBill(el)!;
    await shown.updateComplete;
    const part = (selector: string) => shown.shadowRoot!.querySelector<HTMLElement>(selector);
    // The guest reads Spanish here while the staff's screen is in English.
    expect(part("[data-guest-failed] [role=alert]")?.textContent?.trim()).toBe(
      guestBillLabelsFor("es-ES").failed,
    );
    expect(part("[data-guest-failed]")?.closest("[lang]")?.getAttribute("lang")).toBe("es-ES");
    expect(shown.shadowRoot!.querySelectorAll("[data-guest-row]")).toHaveLength(0);
    expect(part("[data-guest-total]")!.hidden).toBe(true);
    expect(part("[data-guest-skip]")).not.toBeNull();
    const retry = part("[data-first-read-retry]");
    expect(retry?.textContent?.trim()).toBe(readStateCopy("es-ES").retry);
    lines
      .mockClear()
      .mockResolvedValue({ lines: [party.tabLine], revision: 0, receiptTradingName: null });
    retry!.focus();
    await userEvent.click(retry!);
    await expect.poll(() => part("[data-guest-row]")).not.toBeNull();
    expect(lines).toHaveBeenCalledOnce();
    expect(shown.shadowRoot!.activeElement?.id).toBe("guest-bill-heading");
    expect(part("[data-guest-failed]")).toBeNull();
    expect(part("[data-guest-total]")!.hidden).toBe(false);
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

  it("hands Pay back to staff from a bill without tip choices", async () => {
    const { el } = await mountApp(
      tipsVenue({
        tipsEnabled: false,
        tipRates: ["5", "10", "15"],
        capabilities: [...till.capabilities, "hand-keyed-card-payment"],
      }),
    );
    await openPay(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    expect(guestBill(el)!.tipOffered).toBe(false);
    await handBack(el, "done");

    await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
    expect(guestBill(el)).toBeNull();
  });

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

    await vi.waitFor(() => expect(inDialog(el, "[data-payment-refunded]")).not.toBeNull());
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(guestBill(el)).toBeNull();
  });
});

describe("the guest's tip, charged once with the card", () => {
  const readers = [{ id: "r-1", name: "Barra", provider: "stripe_terminal" }];
  const handKeyed = tipsVenue({
    capabilities: ["print-receipt", "take-cash", "hand-keyed-card-payment"] as CapabilityFlag[],
  });
  const withReader = {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      tipsEnabled: true,
      cardProvider: "stripe_terminal",
      capabilities: ["print-receipt", "integrated-card-payment", "take-cash"] as CapabilityFlag[],
      activeReaders: readers,
      defaultReaderId: "r-1",
    }),
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Barra", { provider: "stripe" }))),
  };
  /** The box's price: the whole €120.00 bill, plus any card tip asked for. */
  const previewBillPayment = () =>
    vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      const tip = ask.method === "card" ? (ask.addedTip ?? null) : null;
      if (ask.method === "cash")
        return { kind: "allocated", applied: "120.00", tip: "0.00", change: "0.00", charged: null };
      return {
        kind: "allocated",
        applied: "120.00",
        tip: tip === null ? "0.00" : "12.00",
        change: null,
        charged: tip === null ? "120.00" : "132.00",
      };
    });
  const paid = (method: "card" | "cash", tip: string) =>
    vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { method, applied: "120.00", tip, tendered: null, change: null },
          { received: "120.00", outstanding: "0.00", status: "settled" },
          invoiceOf("120.00"),
        ),
      );
  /** The Paid screen, in Pay or, once the bill is settled, in the settlement's window. */
  const paidShown = (el: TillApp) =>
    paidScreen(el) ??
    el
      .shadowRoot!.querySelector("till-settlement-document-dialog")
      ?.shadowRoot?.querySelector("till-paid-screen") ??
    null;

  async function guestLeaves(el: TillApp, percent: 5 | 10 | 15): Promise<void> {
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    const guest = guestBill(el)!;
    const tap = async (selector: string) => {
      await guest.updateComplete;
      guest
        .shadowRoot!.querySelector(selector)!
        .shadowRoot!.querySelector<HTMLElement>("button")!
        .click();
      await flush(el);
    };
    await tap("[data-guest-leave-tip]");
    await tap(`[data-guest-tip="${percent}"]`);
    await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
  }

  const asked = (api: TillApi) =>
    vi.mocked(api.previewBillPayment).mock.calls.map(([, ask]) => ask);
  const sent = (api: TillApi) =>
    vi.mocked(api.takeBillPayment).mock.calls.map(([, request]) => request);

  it("asks the price with the guest's 10% and charges it once on the reader", async () => {
    const { el, api } = await mountApp({
      ...withReader,
      previewBillPayment: previewBillPayment(),
      takeBillPayment: paid("card", "12.00"),
    });
    await openPay(el);
    await guestLeaves(el, 10);

    await expect.poll(() => asked(api).at(-1)).toMatchObject({ method: "card", addedTip: "12.00" });
    const charge = await readyBillCharge(el);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("132.00"));
    expect(text(charge)).toContain(money("132.00"));
    await userEvent.click(charge);
    await flush(el);

    await vi.waitFor(() => expect(paidShown(el)).not.toBeNull());
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toMatchObject({ method: "card", entry: "reader", addedTip: "12.00" });
  });

  it("on a printed bill, shows the guest's bill and charges the guest's 10% once on the reader", async () => {
    const { el, api } = await mountApp({
      ...withReader,
      getPartyBills: vi.fn(async () => [
        billOf({ status: "placed", receiptAvailable: true, invoiceNumber: "A/7" }),
      ]),
      getBillBalance: vi.fn(async () => balanceOf({ status: "placed", saleId: "printed-sale" })),
      previewBillPayment: previewBillPayment(),
      takeBillPayment: paid("card", "12.00"),
    });
    await openPay(el);
    await guestLeaves(el, 10);

    await expect.poll(() => asked(api).at(-1)).toMatchObject({ method: "card", addedTip: "12.00" });
    const charge = await readyBillCharge(el);
    expect(text(charge)).toContain(money("132.00"));
    await userEvent.click(charge);
    await flush(el);

    await vi.waitFor(() => expect(paidShown(el)).not.toBeNull());
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toMatchObject({ method: "card", entry: "reader", addedTip: "12.00" });
  });

  it.each<[string, (el: TillApp) => Promise<void>]>([
    ["the guest's 10%", (el) => guestLeaves(el, 10)],
    [
      "a tip the waiter typed",
      async (el) => {
        await handBack(el, "skip");
        await type(el, "cardTip", "12");
        await press(el, "[data-quiet-pay-tip]");
      },
    ],
  ])("Remove tip on Pay's tip line drops %s and charges the bill only", async (_, tipped) => {
    const { el, api } = await mountApp({
      ...withReader,
      previewBillPayment: previewBillPayment(),
      takeBillPayment: paid("card", "0.00"),
    });
    await openPay(el);
    await tipped(el);
    await expect.poll(() => asked(api).at(-1)).toHaveProperty("addedTip");
    const removeTip = inDialog(el, "[data-quiet-pay-tip]")!;
    expect(text(removeTip)).toBe("Remove tip");

    await press(el, "[data-quiet-pay-tip]");
    await expect.poll(() => asked(api).at(-1)).not.toHaveProperty("addedTip");
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("120.00"));
    const charge = await readyBillCharge(el);
    expect(text(charge)).toContain(money("120.00"));
    await userEvent.click(charge);
    await flush(el);

    await vi.waitFor(() => expect(paidShown(el)).not.toBeNull());
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toMatchObject({ method: "card", entry: "reader" });
    expect(sent(api)[0]).not.toHaveProperty("addedTip");
  });

  it("charges the guest's 10% once on Other card machine", async () => {
    const { el, api } = await mountApp({
      ...handKeyed,
      previewBillPayment: previewBillPayment(),
      takeBillPayment: paid("card", "12.00"),
    });
    await openPay(el);
    await guestLeaves(el, 10);

    await expect.poll(() => asked(api).at(-1)).toMatchObject({ method: "card", addedTip: "12.00" });
    await choosePayMethod(el, "manual");
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("132.00"));
    await press(el, "[data-pay-continue]");

    await vi.waitFor(() => expect(paidShown(el)).not.toBeNull());
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toMatchObject({ method: "card", addedTip: "12.00", entry: "manual" });
  });

  it("takes cash for the bill only after the guest's 10%", async () => {
    const { el, api } = await mountApp({
      ...handKeyed,
      previewBillPayment: previewBillPayment(),
      takeBillPayment: paid("cash", "0.00"),
    });
    await openPay(el);
    await guestLeaves(el, 10);
    await expect.poll(() => asked(api).at(-1)).toMatchObject({ method: "card", addedTip: "12.00" });
    await takeCash(el, { tendered: "120" });

    await vi.waitFor(() => expect(paidShown(el)).not.toBeNull());
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toMatchObject({ method: "cash" });
    expect(sent(api)[0]).not.toHaveProperty("addedTip");
  });

  it("offers no tip on a phone that can take no card", async () => {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: true,
        formFactor: "pos",
        capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
    const order = await openTable(el);
    await showBillFooter(order);
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    await guestBill(el)!.updateComplete;
    const root = guestBill(el)!.shadowRoot!;
    expect(root.querySelector("[data-guest-leave-tip]")).toBeNull();
    expect(root.querySelector("[data-guest-done]")).not.toBeNull();
  });

  it.each([
    ["that takes cash only", ["print-receipt", "take-cash"], false],
    ["with a card reader", ["print-receipt", "take-cash", "integrated-card-payment"], true],
    ["with Other card machine", ["print-receipt", "take-cash", "hand-keyed-card-payment"], true],
  ] as const)(
    "on a wide till %s, offers the tip only if it can charge a card",
    async (_name, capabilities, offered) => {
      await pageAt(1024, 768);
      onTestFinished(resetPage);
      const reader = (capabilities as readonly CapabilityFlag[]).includes(
        "integrated-card-payment",
      );
      const { el } = await mountApp({
        ...(reader ? withReader : {}),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          tipsEnabled: true,
          capabilities: [...capabilities],
          ...(reader
            ? { cardProvider: "stripe_terminal", activeReaders: readers, defaultReaderId: "r-1" }
            : {}),
        }),
      });
      await openPay(el);
      await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
      await guestBill(el)!.updateComplete;
      const root = guestBill(el)!.shadowRoot!;
      expect(root.querySelectorAll("wt-foot-button-bar wt-button")).toHaveLength(offered ? 2 : 1);
      expect(root.querySelector("[data-guest-leave-tip]") !== null).toBe(offered);
    },
  );
  describe.each([
    ["the guest's 10%", (el: TillApp) => guestLeaves(el, 10), "10"],
    [
      "a tip the waiter typed",
      async (el: TillApp) => {
        await handBack(el, "skip");
        await type(el, "cardTip", "5");
      },
      null,
    ],
  ])("leaving Whole bill with %s", (_name, tip, agreed) => {
    const shares = () =>
      vi.fn(async (_id: string, ask: BillPaymentAsk) => {
        const addedTip = ask.method === "card" ? ask.addedTip : undefined;
        const applied = ask.shareOf === 1 ? "120.00" : "60.00";
        return {
          kind: "allocated",
          applied,
          tip: addedTip ?? "0.00",
          change: null,
          charged: moneyPlus(applied, addedTip ?? "0.00"),
        };
      });

    it(`on Split equally: ${agreed === null ? "the share opens with no tip, and its card payment carries none" : `the share takes ${agreed}% of itself, which its card payment carries`}`, async () => {
      const { el, api } = await mountApp({
        ...handKeyed,
        previewBillPayment: shares(),
        takeBillPayment: vi
          .fn()
          .mockResolvedValue(
            takenOf(
              { kind: "share", shareOf: 2, method: "card", applied: "60.00", change: null },
              { received: "60.00", outstanding: "60.00" },
            ),
          ),
      });
      await openPay(el);
      await tip(el);
      await expect.poll(() => asked(api).at(-1)).toHaveProperty("addedTip");
      await splitAmong(el, 2, { guestAsked: true });
      if (agreed === null) {
        await expect.poll(() => guestBill(el)?.share).toMatchObject({ amount: "60.00", guest: 1 });
        await guestBill(el)!.updateComplete;
        const chosen = [...guestBill(el)!.shadowRoot!.querySelectorAll("[data-guest-tip]")].filter(
          (tile) => tile.shadowRoot!.querySelector("button")!.ariaPressed === "true",
        );
        expect(chosen).toEqual([]);
        guestBill(el)!.shadowRoot!.querySelector<HTMLElement>("[data-guest-done]")!.click();
        await flush(el);
      } else {
        await expect.poll(() => text(inDialog(el, "[data-share-tip] span + span"))).toBe("€6.00");
        expect(guestBill(el)).toBeNull();
      }
      await expect
        .poll(() => inDialog(el, "[data-pay-own-receipt] wt-segmented-control"))
        .not.toBeNull();
      await answerOwnReceipt(el, "no");
      await choosePayMethod(el, "manual");
      await takeBillPaymentFromDialog(el);

      await vi.waitFor(() => expect(paidShown(el)).not.toBeNull());
      expect(sent(api)).toHaveLength(1);
      expect(sent(api)[0]).toMatchObject({ kind: "share", shareOf: 2, method: "card" });
      if (agreed === null) {
        expect(sent(api)[0]).not.toHaveProperty("addedTip");
        expect(asked(api).at(-1)).not.toHaveProperty("addedTip");
      } else {
        expect(sent(api)[0]).toHaveProperty("addedTip", "6.00");
        expect(asked(api).at(-1)).toHaveProperty("addedTip", "6.00");
      }
    });

    it("on An amount: the amount's card payment carries no tip", async () => {
      const { el, api } = await mountApp({ ...handKeyed, previewBillPayment: shares() });
      await openPay(el);
      await tip(el);
      await expect.poll(() => asked(api).at(-1)).toHaveProperty("addedTip");
      await choosePayWay(el, "contribution");
      await type(el, "amount", "40");
      await reviewAmount(el);

      await expect.poll(() => asked(api).at(-1)).toMatchObject({ amount: "40" });
      expect(asked(api).at(-1)).not.toHaveProperty("addedTip");
    });

    it(`on Items: the guest's screen opens on ${agreed === null ? "no tip, and the dishes' card payment carries none" : `${agreed}% of the dishes, which their card payment carries`}`, async () => {
      const payForItems = vi.fn().mockResolvedValue({
        billId: "wo-9",
        payment: takenOf(
          { method: "card", applied: "30.00", change: null },
          {
            workingOrderId: "wo-9",
            status: "settled",
            total: "30.00",
            received: "30.00",
            outstanding: "0.00",
          },
          invoiceOf("30.00"),
        ),
        sourceBalance: balanceOf(),
      });
      const previewItemPayment = vi.fn(async (_id: string, ask: ItemPaymentAsk) => ({
        total: "30.00",
        applied: "30.00",
        tip: ask.method === "card" ? (ask.addedTip ?? "0.00") : "0.00",
        change: null,
        bill: {
          lines: [bill120[3]!, bill120[4]!],
          setMenus: { copies: [], recorded: {}, exact: true, setMenus: [], dishes: [] },
          discounts: [],
        },
      }));
      const { el, api } = await mountApp({
        ...handKeyed,
        previewBillPayment: shares(),
        previewItemPayment,
        payForItems,
      });
      await openPay(el);
      await tip(el);
      await expect.poll(() => asked(api).at(-1)).toHaveProperty("addedTip");
      await choosePayWay(el, "items");
      await pressPayDish(el, 4);
      await pressPayDish(el, 5);
      await reviewItems(el);
      await expect.poll(() => guestBill(el)?.share).toMatchObject({ amount: "30.00", items: true });
      await guestBill(el)!.updateComplete;
      const chosen = [...guestBill(el)!.shadowRoot!.querySelectorAll("[data-guest-tip]")].filter(
        (tile) => tile.shadowRoot!.querySelector("button")!.ariaPressed === "true",
      );
      expect(chosen.map((tile) => tile.getAttribute("data-guest-tip"))).toEqual(
        agreed === null ? [] : [agreed],
      );
      guestBill(el)!
        .shadowRoot!.querySelector<HTMLElement>(
          agreed === null ? "[data-guest-done]" : `[data-guest-tip="${agreed}"]`,
        )!
        .click();
      await flush(el);
      await choosePayMethod(el, "manual");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      await press(el, "[data-pay-continue]");

      await vi.waitFor(() => expect(paidShown(el)).not.toBeNull());
      expect(payForItems).toHaveBeenCalledOnce();
      expect(payForItems.mock.calls[0]![1]).toMatchObject({ method: "card" });
      if (agreed === null) {
        expect(payForItems.mock.calls[0]![1]).not.toHaveProperty("addedTip");
        expect(previewItemPayment.mock.calls.at(-1)![1]).not.toHaveProperty("addedTip");
      } else {
        expect(payForItems.mock.calls[0]![1]).toHaveProperty("addedTip", "3.00");
        expect(previewItemPayment.mock.calls.at(-1)![1]).toHaveProperty("addedTip", "3.00");
      }
      expect(api.takeBillPayment).not.toHaveBeenCalled();
    });
  });

  it("keeps the tip the waiter typed on Items when the browser's Back returns to Whole bill", async () => {
    const { el, api } = await mountApp({
      ...handKeyed,
      previewBillPayment: previewBillPayment(),
      previewItemPayment: vi.fn().mockResolvedValue({
        total: "12.00",
        applied: "12.00",
        tip: "0.00",
        change: null,
        bill: {
          lines: [bill120[3]!],
          setMenus: { copies: [], recorded: {}, exact: true, setMenus: [], dishes: [] },
          discounts: [],
        },
      }),
    });
    await openPay(el);
    await handBack(el, "skip");
    await choosePayWay(el, "items");
    await pressPayDish(el, 4);
    await reviewItems(el);
    await handBack(el, "done");
    await type(el, "cardTip", "5");

    history.back();
    await flush(el);
    await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
    history.back();
    await flush(el);

    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="whole"]')).not.toBeNull();
    await expect.poll(() => asked(api).at(-1)).toMatchObject({ method: "card", addedTip: "5" });
  });

  it("charges the bill and the tip above it once on the reader after the guest types €126.80", async () => {
    const { el, api } = await mountApp({
      ...withReader,
      previewBillPayment: vi.fn(async (_id: string, ask: BillPaymentAsk) => {
        const tip = ask.method === "card" ? (ask.addedTip ?? "0.00") : "0.00";
        const charged = (12000 + Math.round(Number(tip) * 100)) / 100;
        return {
          kind: "allocated",
          applied: "120.00",
          tip,
          change: null,
          charged: charged.toFixed(2),
        };
      }),
      takeBillPayment: paid("card", "6.80"),
    });
    await openPay(el);
    await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
    const guest = guestBill(el)!;
    const tap = async (selector: string) => {
      await guest.updateComplete;
      guest
        .shadowRoot!.querySelector(selector)!
        .shadowRoot!.querySelector<HTMLElement>("button")!
        .click();
      await flush(el);
    };
    await tap("[data-guest-leave-tip]");
    await tap("[data-guest-custom]");
    for (const key of "126.8") {
      const pad = guest.shadowRoot!.querySelector("till-numeric-pad")!;
      pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await flush(el);
    }
    await tap("[data-guest-tip-done]");
    await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());

    await expect.poll(() => asked(api).at(-1)).toMatchObject({ method: "card", addedTip: "6.80" });
    const charge = await readyBillCharge(el);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("126.80"));
    expect(text(charge)).toContain(money("126.80"));
    await userEvent.click(charge);
    await flush(el);

    await vi.waitFor(() => expect(paidShown(el)).not.toBeNull());
    expect(sent(api)).toHaveLength(1);
    expect(sent(api)[0]).toMatchObject({ method: "card", entry: "reader", addedTip: "6.80" });
  });

  describe("tip steps in Pay's docked pane", () => {
    async function openDockedTip(height: number) {
      await pageAt(1024, height);
      onTestFinished(resetPage);
      const face = await loadPhoneFont();
      onTestFinished(() => void document.fonts.delete(face));
      const languages = [
        ...new Set(COUNTRY_PACKS.flatMap((pack) => Object.keys(pack.guestBillLabels ?? {}))),
      ];
      const { el } = await mountApp({
        ...withReader,
        getTill: vi.fn().mockResolvedValue({
          ...(await withReader.getTill()),
          receiptLanguages: languages,
        }),
        previewBillPayment: previewBillPayment(),
      });
      el.parentElement!.style.blockSize = "100%";
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      await openPay(el);
      await vi.waitFor(() => expect(guestBill(el)).not.toBeNull());
      const guest = guestBill(el)!;
      const shadow = guest.shadowRoot!;
      const settle = async () => {
        await flush(el);
        await guest.updateComplete;
        await new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame)));
      };
      const tap = async (selector: string) => {
        await guest.updateComplete;
        shadow.querySelector(selector)!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
        await settle();
      };
      const pickLanguage = async (code: string) => {
        const chip = shadow.querySelector<HTMLElement>(
          'wt-row-actions[data-sheet="guest-language"]',
        )!;
        await userEvent.click(chip.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
        await vi.waitFor(() =>
          expect(chip.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true),
        );
        await userEvent.click(chip.querySelector<HTMLElement>(`[data-choice="${code}"]`)!);
        await settle();
        expect(shadow.querySelector("[data-guest-part]")!.getAttribute("lang")).toBe(code);
      };
      const footTop = () => shadow.querySelector("wt-foot-button-bar")!.getBoundingClientRect().top;
      const headingSize = () => getComputedStyle(shadow.querySelector("h2")!).fontSize;
      await settle();
      expect(guest.getBoundingClientRect()).toMatchObject({ height });
      expect(guest.getBoundingClientRect().width).toBeLessThan(430);

      await tap("[data-guest-leave-tip]");
      return { shadow, languages, pickLanguage, headingSize, footTop, tap, settle };
    }

    it.each([768, 820])(
      "on a 1024×%i till, keeps tip tiles above the foot in every guest language",
      async (height) => {
        const { shadow, languages, pickLanguage, headingSize, footTop } =
          await openDockedTip(height);
        for (const language of languages) {
          await pickLanguage(language);
          expect(headingSize()).toBe("24px");
          for (const tile of shadow.querySelectorAll("[data-guest-tip], [data-guest-custom]"))
            expect(tile.getBoundingClientRect().bottom, language).toBeLessThanOrEqual(footTop());
        }
      },
    );

    for (const [typed, step] of [
      ["", "the empty custom tip keypad"],
      ["5", "the custom tip keypad with 5 entered"],
    ] as const) {
      it.each([
        [768, "22px"],
        [820, "26px"],
      ])(`on a 1024×%i till, fits ${step} in every guest language`, async (height, size) => {
        const { shadow, languages, pickLanguage, headingSize, footTop, tap, settle } =
          await openDockedTip(height);
        await tap("[data-guest-custom]");
        expect(getComputedStyle(shadow.querySelector(".custom-row")!).fontSize).toBe("16px");
        const keys = () => [
          ...shadow.querySelector("till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]"),
        ];
        if (typed) {
          keys()
            .find((key) => key.getAttribute("data-key") === typed)!
            .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
          await settle();
          await tap("[data-guest-tip-done]");
        }
        for (const language of languages) {
          await pickLanguage(language);
          expect(headingSize()).toBe(size);
          expect(shadow.querySelector("wt-price-input")!.error).toBe(
            typed ? guestBillLabelsFor(language).customShort : "",
          );
          for (const key of keys())
            expect(key.getBoundingClientRect().bottom, language).toBeLessThanOrEqual(footTop());
        }
      });
    }
  });

  describe("the browser's Back from the guest's tip", () => {
    async function phonePay(phone = true) {
      if (phone) {
        await pageAt(390, 844);
        onTestFinished(resetPage);
      }
      const api = stubApi({ ...withReader, previewBillPayment: previewBillPayment() });
      const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: phone });
      const order = await openTable(el, ["payment.take"]);
      await showBillFooter(order);
      const tablePath = location.pathname;
      order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
      await flush(el);
      await vi.waitFor(() => expect(heading(el)).toBeTruthy());
      return { el, tablePath, payPath: location.pathname, bill: heading(el) };
    }
    async function tap(el: TillApp, selector: string) {
      const guest = guestBill(el)!;
      await guest.updateComplete;
      guest
        .shadowRoot!.querySelector(selector)!
        .shadowRoot!.querySelector<HTMLElement>("button")!
        .click();
      await flush(el);
    }
    const heading = (el: TillApp) =>
      guestBill(el)?.shadowRoot!.querySelector("h2")?.textContent?.trim();
    const pressed = (el: TillApp) =>
      [...guestBill(el)!.shadowRoot!.querySelectorAll("[data-guest-tip]")].map((tile) =>
        tile.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed"),
      );

    it("on a 390 px phone, goes back from the tip step to the guest's bill, then closes Pay", async () => {
      const { el, tablePath, payPath, bill } = await phonePay();
      await tap(el, "[data-guest-leave-tip]");
      expect(location.pathname).not.toBe(payPath);

      history.back();
      await expect.poll(() => heading(el)).toBe(bill);
      expect(location.pathname).toBe(payPath);
      expect(dialog(el)).not.toBeNull();
      await tap(el, "[data-guest-leave-tip]");
      expect(pressed(el)).toEqual([null, null, null]);

      history.back();
      await expect.poll(() => heading(el)).toBe(bill);
      history.back();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(tablePath);
    });

    it("on a till, Escape on the tip step goes back to the guest's bill", async () => {
      const { el, tablePath, payPath, bill } = await phonePay(false);
      await tap(el, "[data-guest-leave-tip]");

      await userEvent.keyboard("{Escape}");
      await expect.poll(() => heading(el)).toBe(bill);
      await expect.poll(() => location.pathname).toBe(payPath);
      expect(dialog(el)).not.toBeNull();
      await tap(el, "[data-guest-leave-tip]");
      expect(pressed(el)).toEqual([null, null, null]);

      await userEvent.keyboard("{Escape}");
      await expect.poll(() => heading(el)).toBe(bill);
      history.back();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(tablePath);
    });

    async function typeTotal(el: TillApp, keys: string) {
      for (const key of keys) {
        const pad = guestBill(el)!.shadowRoot!.querySelector("till-numeric-pad")!;
        pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
        await flush(el);
      }
    }
    const typed = (el: TillApp) =>
      guestBill(el)!
        .shadowRoot!.querySelector("wt-price-input")!
        .shadowRoot!.querySelector("input")!.value;
    /** The fixture venue words the guest's bill in Spanish first. */
    const words = guestBillLabelsFor("es-ES");

    it("on a 390 px phone, Back on the custom amount goes to the percentages, keeping the total typed", async () => {
      const { el, payPath, bill } = await phonePay();
      await tap(el, "[data-guest-leave-tip]");
      const tipPath = location.pathname;
      await tap(el, "[data-guest-custom]");
      await typeTotal(el, "130");
      expect(heading(el)).toBe(words.customHeading);
      expect(location.pathname).not.toBe(tipPath);

      history.back();
      await expect.poll(() => heading(el)).toBe(words.tipHeading);
      expect(location.pathname).toBe(tipPath);
      await tap(el, "[data-guest-custom]");
      expect(typed(el)).toBe("130,00");

      history.back();
      await expect.poll(() => heading(el)).toBe(words.tipHeading);
      history.back();
      await expect.poll(() => heading(el)).toBe(bill);
      expect(location.pathname).toBe(payPath);
      expect(dialog(el)).not.toBeNull();
    });

    it("on a till, Escape and Back to the percentages each go back one step, leaving none behind", async () => {
      const { el, tablePath, payPath, bill } = await phonePay(false);
      await tap(el, "[data-guest-leave-tip]");
      const tipPath = location.pathname;
      await tap(el, "[data-guest-custom]");
      await typeTotal(el, "125");

      await userEvent.keyboard("{Escape}");
      await expect.poll(() => heading(el)).toBe(words.tipHeading);
      await expect.poll(() => location.pathname).toBe(tipPath);
      await tap(el, "[data-guest-custom]");
      expect(typed(el)).toBe("125,00");
      await tap(el, "[data-guest-custom-back]");
      await expect.poll(() => heading(el)).toBe(words.tipHeading);
      await expect.poll(() => location.pathname).toBe(tipPath);

      history.back();
      await expect.poll(() => heading(el)).toBe(bill);
      expect(location.pathname).toBe(payPath);
      history.back();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(tablePath);
    });

    it("leaves no step behind after Back to the bill", async () => {
      const { el, tablePath, payPath, bill } = await phonePay(false);
      await tap(el, "[data-guest-leave-tip]");
      await tap(el, "[data-guest-tip-back]");
      await expect.poll(() => heading(el)).toBe(bill);
      await expect.poll(() => location.pathname).toBe(payPath);

      history.back();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(tablePath);
    });

    it("on a till, leaves no step behind after tapping the rate, and asks before Back drops the guest's tip", async () => {
      const { el, tablePath, payPath } = await phonePay(false);
      await tap(el, "[data-guest-leave-tip]");
      await tap(el, '[data-guest-tip="10"]');
      await vi.waitFor(() => expect(quietPay(el)).not.toBeNull());
      await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("132.00"));
      expect(location.pathname).toBe(payPath);
      const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes");

      history.back();
      await expect.poll(() => question()?.open).toBe(true);
      await question()!.updateComplete;
      question()!.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await flush(el);
      await expect.poll(() => question()?.open).toBe(false);
      await expect.poll(() => location.pathname).toBe(payPath);
      expect(dialog(el)).not.toBeNull();
      expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("132.00"));

      history.back();
      await discardUnsavedLeave(el);
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(tablePath);
    });
  });

  it("keeps a tip typed on a share when the guests are counted again, where no guest is asked", async () => {
    const { el, api } = await mountApp({
      previewBillPayment: vi.fn(async (_id: string, ask: BillPaymentAsk) => {
        const tip = ask.method === "card" ? (ask.addedTip ?? "0.00") : "0.00";
        const applied = (120 / (ask.shareOf ?? 1)).toFixed(2);
        return { kind: "allocated", applied, tip, change: null, charged: moneyPlus(applied, tip) };
      }),
    });
    await openPay(el);
    await handBack(el, "skip");
    await splitAmong(el, 2);
    await expect
      .poll(() => inDialog(el, "[data-pay-own-receipt] wt-segmented-control"))
      .not.toBeNull();
    await answerOwnReceipt(el, "no");
    await type(el, "cardTip", "5");
    await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("65.00"));

    await splitAmong(el, 3);

    await expect.poll(() => asked(api).at(-1)).toMatchObject({ shareOf: 3, addedTip: "5" });
    await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("45.00"));
  });
});
