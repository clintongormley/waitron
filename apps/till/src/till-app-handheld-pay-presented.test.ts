import { deferred } from "../test/clock-app.js";
import { pressBack, pageEntry, settledAt } from "../test/window-back.js";
import { appRefusal, appText, expectRefusal } from "../test/order-refusal.js";
import { refusalText } from "./widgets/pay-refusal.js";
import { describe, expect, it, vi, type Mock } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import type { WtCombobox } from "@waitron/ui";
import { liveReadFixture } from "../test/live-connection.js";
import { mountWidget } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { TillApi as RealTillApi } from "./api/client.js";
import { ServerRouter, withServerTarget } from "./api/server-router.js";
import type { CapabilityFlag } from "./layout.js";
import type { PartyBill } from "./api/floor-api.js";
import type {
  BillPaymentRequest,
  BillPaymentResult,
  PayOutcome,
  TillSaleResult,
} from "./api/payments-api.js";
import type { DeviceEquipment, EquipmentItem } from "./api/device-session-api.js";
import type { PresentedPayDetail } from "./widgets/presented-pay-dialog.js";
import type { TillTenderPay } from "./widgets/tender-pay.js";
import { READER_ID } from "../test/equipment-nfc.js";
import { billOptions, billRow, json, listPage } from "../test/find-bill-fixtures.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import type { BillRow } from "./api/find-bill-types.js";
import {
  balanceOf,
  cash as cashPreview,
  BAR_PRINTER,
  billOf,
  dialog,
  closeBillPay,
  discardUnsavedLeave,
  drafts,
  floor,
  emit,
  equipmentItem,
  equipmentWith,
  SECOND_READER,
  lock,
  money,
  paymentOf,
  roleOf,
  shell,
  tableOrder,
  flush,
  inDialog,
  paymentStart,
  openDeviceSheet,
  choosePayMethod,
  choosePayWay,
  invoiceOf as saleOf,
  skipGuestBill,
  press,
  takeBillPaymentFromDialog,
  showBillFooter,
  stubApi,
  takenOf,
  text,
  till,
  splitAmong,
} from "../test/bill-pay-app.js";
import {
  cashFoot,
  cashScreen,
  chooseCash,
  openHeldPayment,
  pressCashFoot,
} from "../test/cash-pay.js";
import {
  invoiceOf,
  wholeCard,
  CLOCK_WAITING,
  phoneCapabilities,
  onPhone,
  openPhoneTable,
  inOrder,
  pressPaySheet,
  THIRD_READER,
  presented,
  closePresentedPay,
  inPresented,
  devicesOf,
  documentChoice,
  closeDocuments,
  rowSummary,
  onFloorWithCounter,
  api,
  mountApp,
  setApi,
} from "../test/handheld-pay-app.js";
import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";

describe("a presented bill on a handheld", () => {
  const placedBill = billOf({ status: "placed", receiptAvailable: true });
  const ticket = () => invoiceOf("120.00", "F2");
  const editOfBill = expect.objectContaining({ billId: "wo-4" });

  async function openPresented(overrides: Record<string, unknown> = {}, tillOver = {}) {
    const stubs = onPhone(
      {
        getPartyBills: vi.fn().mockResolvedValue([placedBill]),
        pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: ticket() }),
        collectOrder: vi.fn().mockResolvedValue(ticket()),
        ...overrides,
      },
      tillOver,
    );
    const { el } = await mountApp(stubs);
    const order = await openPhoneTable(el);
    const readsBefore = stubs.getDeviceEquipment.mock.calls.length;
    await pressPaySheet(el, order);
    await presented(el)?.updateComplete;
    return { el, order, stubs, readsBefore };
  }

  async function sheetMessage(el: TillApp): Promise<string> {
    await presented(el)!.updateComplete;
    return presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      "wt-form-actions",
    )!.error;
  }

  async function takeOnReader(el: TillApp): Promise<void> {
    inPresented(el, "[data-quiet-pay-card]")!.click();
    await flush(el);
  }

  async function payFromSheet(el: TillApp, detail: PresentedPayDetail): Promise<void> {
    emit(presented(el)!, "presented-pay", detail);
    await flush(el);
  }

  it("refreshes the presented Pay amount from the bill family on a live payment change", async () => {
    const stream = liveReadFixture();
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({ readLiveEvents: stream.read, getPartyBills });
    expect(stream.reads.at(-1)?.types).toContain("bill_payments");
    stream.event("ready");
    await flush(el);
    expect(presented(el)?.amount).toBe("120.00");
    const reads = getPartyBills.mock.calls.length;
    getPartyBills.mockResolvedValue([{ ...placedBill, outstanding: "80.00", hasPayments: true }]);

    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);

    expect(getPartyBills.mock.calls).toHaveLength(reads + 1);
    expect(presented(el)?.amount).toBe("80.00");
    expect(text(inPresented(el, "[data-quiet-pay] [data-quiet-pay-amount]"))).toBe(money("80.00"));
  });

  it("browser Back closes presented Pay and returns to the bill", async () => {
    const { el } = await openPresented();
    expect(location.pathname).toMatch(/\/bill\/wo-4\/payment\/pay$/);

    history.back();

    await expect.poll(() => presented(el)).toBeNull();
    expect(location.pathname).toMatch(/\/bill\/wo-4$/);
  });

  it("browser Back keeps presented Pay open while the reader answers", async () => {
    let answer!: (result: PayOutcome) => void;
    const tender = new Promise<PayOutcome>((resolve) => (answer = resolve));
    const pay = vi.fn(() => tender);
    const { el } = await openPresented({ pay });
    const payPath = location.pathname;
    await takeOnReader(el);
    await expect.poll(() => pay.mock.calls.length).toBe(1);

    const go = vi.spyOn(history, "go");
    try {
      history.back();
      await expect.poll(() => go.mock.calls).toEqual([[1]]);
      await expect.poll(() => location.pathname).toBe(payPath);
      expect(presented(el)?.busy).toBe(true);
    } finally {
      go.mockRestore();
      answer({ outcome: "declined" });
      await flush(el);
    }
    await expect.poll(() => presented(el)?.busy).toBe(false);
    expect(location.pathname).toBe(payPath);
  });

  it("a sheet opened before another person's dish was read collects nothing", async () => {
    const { el } = await openPresented();
    drafts.drafts.push({
      id: "draft-luis",
      partyId: "v1",
      billId: "wo-4",
      ownerId: "p2",
      ownerName: "Luis",
      revision: 3,
      takenOverFrom: null,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          id: "draft-line-1",
          sourceLineId: null,
          source: null,
          menuItemId: "menu-item-cafe-0",
          variantId: null,
          menuVersionId: null,
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          makeAt: "switched-off",
          noMerge: false,
          unavailable: false,
        },
      ],
    });
    window.dispatchEvent(new Event("focus"));
    await expect
      .poll(() => tableOrder(el).shadowRoot!.querySelector('[data-take-over="draft-luis"]'), {
        timeout: 10_000,
      })
      .not.toBeNull();
    expect(presented(el)).not.toBeNull();

    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(vi.mocked(api.collectOrder)).not.toHaveBeenCalled();
    expect(text(appRefusal(el))).toContain("Luis has taken over this order.");
  });

  it("Pay opens the presented bill's sheet on its whole amount and reads the equipment again", async () => {
    const { el, stubs, readsBefore } = await openPresented();

    const sheet = presented(el);
    expect(sheet).not.toBeNull();
    expect(sheet!.open).toBe(true);
    expect(sheet!.amount).toBe("120.00");
    expect(sheet!.tableName).toBe("4");
    expect(text(inPresented(el, "[data-quiet-pay] [data-quiet-pay-amount]"))).toBe(money("120.00"));
    expect(inPresented(el, "[data-pay-way]")).toBeNull();
    expect(inPresented(el, "wt-dialog")).toHaveProperty("fullScreen", true);
    expect(sheet!.takesReaderCard).toBe(true);
    expect(sheet!.takesCash).toBe(true);
    expect(sheet!.takesManualCard).toBe(true);
    expect(dialog(el)).toBeNull();
    expect(stubs.getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
  });

  it("does not offer Stop while checking an earlier card submission", async () => {
    const pay = vi.fn((_req, options: { onSubmission(id: string, checking: boolean): void }) => {
      options.onSubmission("table-submission", true);
      return new Promise<PayOutcome>(() => {});
    });
    const { el } = await openPresented({ pay });
    await takeOnReader(el);
    expect(pay).toHaveBeenCalledOnce();
    expect(inPresented(el, "till-card-waiting")).toBeNull();
    expect(inPresented(el, "[data-pay-collecting]")).toBeNull();
    expect(inPresented(el, "[data-quiet-pay-card]")).toHaveProperty("loading", true);
    expect(cardLabel(el)).toBe(t("bill_pay.recheck"));
    expect(inPresented(el, "[data-pay-cancel-reader]")).toBeNull();
  });

  it.each([
    ["requested", "declined", "stripe"],
    ["unknown", "declined", "stripe"],
    ["unknown", "declined", "stripe", "bill_pay.card_declined", "expired_card"],
    ["unknown", "declined", "sumup", "bill_pay.card_declined"],
    ["requested", "declined"],
    ["requested", "captured"],
    ["refused", "declined"],
    ["sending", "declined"],
  ] as const)(
    "keeps presented Pay open for the result after stop %s, then shows %s (case %#)",
    async (
      stopOutcome,
      outcome,
      provider: "sumup" | "stripe" = "sumup",
      message?: "bill_pay.card_declined",
      failureReason?: string,
    ) => {
      let resolve!: (outcome: PayOutcome) => void;
      const promise = new Promise<PayOutcome>((settle) => {
        resolve = settle;
      });
      const pay = vi.fn((_req, options?: { onSubmission(id: string): void }) => {
        options?.onSubmission("table-submission");
        return promise;
      });
      const cancel = vi.fn().mockResolvedValue({
        outcome: stopOutcome === "unknown" ? "unknown" : "requested",
      });
      if (stopOutcome === "refused")
        cancel.mockRejectedValueOnce({ code: "reader.not_held", status: 409 });
      if (stopOutcome === "sending") cancel.mockReturnValueOnce(new Promise(() => {}));
      const { el } = await openPresented({
        pay,
        cancelBillReaderPayment: cancel,
        ...(provider === "stripe"
          ? {
              getDeviceEquipment: vi
                .fn()
                .mockResolvedValue(
                  equipmentWith(equipmentItem("r2", "Lector 2", { provider: "stripe" })),
                ),
            }
          : {}),
      });
      await takeOnReader(el);
      const stop = () => inPresented(el, "[data-pay-cancel-reader]");
      try {
        await expect.poll(stop).not.toBeNull();
        const button = stop()!.shadowRoot!.querySelector("button")!;
        const status = inPresented(el, "[data-pay-stop-status]")!;
        expect(status.textContent).toBe("");
        if (stopOutcome === "sending") {
          expect(button.getBoundingClientRect().height).toBe(44);
          button.focus();
          await userEvent.keyboard("{Enter}");
        } else {
          await userEvent.click(button);
        }
        await expect
          .poll(() => cancel.mock.calls[0]?.slice(0, 2))
          .toEqual(["wo-4", "table-submission"]);
        await expect
          .poll(() => text(inPresented(el, "[data-pay-stop-status]")))
          .toContain(
            stopOutcome === "refused"
              ? codeMessage("reader.not_held")
              : t(stopOutcome === "unknown" ? "bill_pay.stop_unknown" : "bill_pay.stop_requested"),
          );
        expect(stop()).toBeNull();
        expect(inPresented(el, "[data-pay-stop-status]")).toBe(status);
        expect(presented(el)!.shadowRoot!.activeElement).toBe(status);
        expect(presented(el)!.busy).toBe(true);
      } finally {
        resolve(
          outcome === "captured" ? { outcome, ticket: ticket() } : { outcome, failureReason },
        );
        await flush(el);
      }
      if (outcome === "captured") {
        expect(presented(el)).toBeNull();
        expect(documentChoice(el)).not.toBeNull();
      } else {
        expect(presented(el)!.busy).toBe(false);
        expect(stop()).toBeNull();
        expect(await sheetMessage(el)).toBe(
          t(
            message ??
              (stopOutcome === "refused" ? "bill_pay.card_declined" : "bill_pay.no_payment_taken"),
          ),
        );
        expect(inPresented(el, "[data-quiet-pay-card]")).toHaveProperty("disabled", false);
      }
      expect(pay).toHaveBeenCalledOnce();
    },
  );

  it.each([false, true])(
    "offers a slip after a confirmed reader payment only if the reader leaves printing to Waitron (own slip: %s)",
    async (printsOwnSlipAutomatically) => {
      const printer = roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]);
      const reader = roleOf("card_terminal", SECOND_READER, [SECOND_READER]);
      reader.resolved = { ...reader.resolved!, printsOwnSlipAutomatically };
      const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
      const { el } = await openPresented({
        getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [printer, reader] }),
        pay: vi.fn().mockResolvedValue({
          outcome: "captured",
          ticket: { ...saleOf("120.00"), slipPaymentId: "reader-payment" },
        }),
        printPaymentSlip,
      });
      await payFromSheet(el, { method: "card", readerId: "r2" });
      expect(printPaymentSlip).not.toHaveBeenCalled();
      const button = documentChoice(el)!.shadowRoot!.querySelector<HTMLElement>(
        "[data-print-payment-slip]",
      );
      expect(button === null).toBe(printsOwnSlipAutomatically);
      if (button === null) return;
      button.click();
      await flush(el);
      expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "reader-payment");
    },
  );

  it.each([true, false])(
    "offers the confirmed reader payer a slip when a printer is available: %s",
    async (printer) => {
      const balance = balanceOf({ status: "placed", received: "110.00", outstanding: "10.00" });
      const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
      const { el } = await openPresented({
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            ...(printer ? [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])] : []),
            roleOf("card_terminal", SECOND_READER, [SECOND_READER]),
          ],
        }),
        getBillBalance: vi.fn().mockResolvedValue(balance),
        pay: vi.fn().mockResolvedValue({ outcome: "partial", balance, slipPaymentId: "part" }),
        printPaymentSlip,
      });
      await payFromSheet(el, { method: "card", readerId: "r2" });
      expect(printPaymentSlip).not.toHaveBeenCalled();
      expect(inDialog(el, "[data-pay-taken]") !== null).toBe(printer);
      if (!printer) return;
      await press(el, "[data-print-payment-slip]");
      expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "part");
    },
  );

  it("says the reader prints the slip on the receipt choice when the box answers that the reader is set to print its own", async () => {
    const reader = roleOf("card_terminal", SECOND_READER, [SECOND_READER]);
    reader.resolved = { ...reader.resolved!, printsOwnSlipAutomatically: false };
    const { el } = await openPresented({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]), reader],
      }),
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: { ...saleOf("120.00"), slipPaymentId: "reader-payment" },
      }),
      printPaymentSlip: vi.fn().mockResolvedValue({ slip: "reader" }),
    });
    await payFromSheet(el, { method: "card", readerId: "r2" });
    documentChoice(el)!
      .shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]")!
      .click();
    await flush(el);
    const choice = documentChoice(el)!.shadowRoot!;
    expect(text(choice.querySelector("[data-payment-slip-reader]"))).toBe(
      t("payment_slip.reader_prints"),
    );
    expect(choice.querySelector("[data-payment-slip-queued]")).toBeNull();
    expect(choice.querySelector("[data-print-payment-slip]")).toBeNull();
  });

  it("says the reader prints the slip in the Pay window's payment-taken block when the box answers that the reader is set to print its own", async () => {
    const balance = balanceOf({ status: "placed", received: "110.00", outstanding: "10.00" });
    const { el } = await openPresented({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [
          roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
          roleOf("card_terminal", SECOND_READER, [SECOND_READER]),
        ],
      }),
      getBillBalance: vi.fn().mockResolvedValue(balance),
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance, slipPaymentId: "part" }),
      printPaymentSlip: vi.fn().mockResolvedValue({ slip: "reader" }),
    });
    await payFromSheet(el, { method: "card", readerId: "r2" });
    await press(el, "[data-print-payment-slip]");
    await vi.waitFor(() =>
      expect(
        text(dialog(el)!.shadowRoot!.querySelector(".taken-block [data-payment-slip-reader]")),
      ).toBe(t("payment_slip.reader_prints")),
    );
    expect(inDialog(el, "[data-payment-slip-queued]")).toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
  });

  it("keeps a failed balance read in the Pay window after a short presented capture", async () => {
    const balance = balanceOf({ status: "placed", received: "110.00", outstanding: "10.00" });
    const getBillBalance = vi.fn().mockResolvedValue(balance);
    const { el } = await openPresented({
      getBillBalance,
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance }),
    });
    getBillBalance.mockRejectedValue(new Error("offline"));
    await payFromSheet(el, { method: "card", readerId: "r2" });
    expect(dialog(el)).not.toBeNull();
    expect(inDialog(el, "[data-first-read-failed]")?.textContent).toContain(
      t("bill_pay.balance_unavailable"),
    );
    getBillBalance.mockResolvedValue(balance);
    inDialog(el, "[data-first-read-retry]")!.click();
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("10.00");
    expect(api.pay).toHaveBeenCalledOnce();
  });

  it("a takeaway presented bill is charged on the reader as takeaway (A1522)", async () => {
    const { el } = await openPresented({
      getPartyBills: vi.fn().mockResolvedValue([{ ...placedBill, dining: "takeaway" }]),
    });
    await takeOnReader(el);
    expect(vi.mocked(api.pay).mock.calls[0]![0].dining).toBe("takeaway");
  });

  it("Paid shows the presented reader payment after an earlier cash payment", async () => {
    const { el } = await openPresented({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...placedBill, outstanding: "45.00", hasPayments: true }]),
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: {
          ...ticket(),
          payment: paymentOf({
            applied: "45.00",
            tip: "3.00",
            method: "card",
            entry: "reader",
            tendered: null,
            change: null,
          }),
        },
      }),
    });
    await takeOnReader(el);
    await expect
      .element(page.getByText(`${money("48.00")} by card`), { timeout: 2000 })
      .toBeVisible();
  });

  it("a full invoice's presented bill paid on the reader names the invoice's customer", async () => {
    const recipient = {
      taxId: "P1234567",
      identifierType: "passport" as const,
      identifierCountryCode: "FR",
      legalName: "Example Guest",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    };
    const { el } = await openPresented({
      getPartyBills: vi.fn().mockResolvedValue([{ ...placedBill, invoiceType: "F1", recipient }]),
    });
    await takeOnReader(el);
    expect(vi.mocked(api.pay).mock.calls[0]![0].shownInvoice).toEqual({
      taxId: "P1234567",
      identifierType: "passport",
      identifierCountryCode: "FR",
    });
  });

  it("a reader refused for a changed invoice reads the bill again before the next payment", async () => {
    const receipt = { ...placedBill, invoiceType: "F2" };
    const fullInvoice = {
      ...placedBill,
      invoiceType: "F1",
      recipient: { taxId: "B12345674", legalName: "Example Trading SL" },
    };
    const getPartyBills = vi.fn().mockResolvedValue([fullInvoice]);
    let answerRead: (bills: unknown[]) => void = () => {};
    const pay = vi.fn().mockImplementation(async (request) => {
      if (request.shownInvoice !== null) {
        getPartyBills.mockImplementation(() => new Promise((resolve) => (answerRead = resolve)));
        throw { code: "invoice.choice_changed" };
      }
      return { outcome: "captured", ticket: ticket() };
    });
    const { el } = await openPresented({ getPartyBills, pay });
    await payFromSheet(el, { method: "card", readerId: "r2" });
    expect(pay.mock.calls[0]![0].shownInvoice).toEqual({ taxId: "B12345674" });
    expect(await sheetMessage(el)).toBe(codeMessage("invoice.choice_changed"));
    expect(presented(el)!.busy).toBe(true);
    answerRead([receipt]);
    await flush(el);
    expect(presented(el)!.busy).toBe(false);
    await payFromSheet(el, { method: "card", readerId: "r2" });
    expect(pay.mock.calls[1]![0].shownInvoice).toBeNull();
    expect(presented(el)).toBeNull();
  });

  it.each(["cash", "manual"])("checks a presented bill again on each %s press", async (method) => {
    const code = "fiscal.taxpayer_domicile_missing";
    const previewBillPayment = vi.fn().mockRejectedValueOnce({ code }).mockResolvedValue(wholeCard);
    const { el } = await openPresented({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...placedBill, receiptAvailable: false, invoiceType: "F1" }]),
      previewBillPayment,
    });
    const press = () => userEvent.click(inPresented(el, `[data-quiet-pay-${method}]`)!);
    await press();
    await expect.poll(() => sheetMessage(el)).toBe(codeMessage(code));
    expect(inPresented(el, ".other-card-steps, [data-cash-pay]")).toBeNull();
    expect(previewBillPayment).toHaveBeenCalledTimes(1);
    await press();
    await expect
      .poll(() => inPresented(el, method === "cash" ? "[data-cash-pay]" : ".other-card-steps"))
      .not.toBeNull();
    expect(previewBillPayment).toHaveBeenCalledTimes(2);
    expect(api.collectOrder).not.toHaveBeenCalled();
  });

  it("reads a changed bill before giving manual charge instructions", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const previewBillPayment = vi
      .fn()
      .mockResolvedValue({ ...wholeCard, applied: "80.00", charged: "80.00" });
    const { el } = await openPresented({ getPartyBills, previewBillPayment });
    getPartyBills.mockResolvedValue([{ ...placedBill, outstanding: "80.00", hasPayments: true }]);
    await userEvent.click(inPresented(el, "[data-quiet-pay-manual]")!);
    await flush(el);
    expect(inPresented(el, ".other-card-steps")).toBeNull();
    expect(presented(el)?.amount).toBe("80.00");
    expect(await sheetMessage(el)).toBe(codeMessage("bill.allocation_changed"));
  });

  it.each(["manual", "cash"])(
    "leaves Pay while %s checks and ignores its answer",
    async (method) => {
      const check = deferred<typeof wholeCard>();
      const previewBillPayment = vi.fn().mockReturnValue(check.promise);
      const { el } = await openPresented({ previewBillPayment });
      const way = (name: string) => inPresented(el, `[data-quiet-pay-${name}]`)!;
      await userEvent.click(way(method));
      expect(previewBillPayment).toHaveBeenCalledOnce();
      expect.soft(way(method)).toHaveProperty("loading", true);
      expect.soft(way("card")).toHaveProperty("loading", false);
      history.back();
      try {
        await expect.poll(() => presented(el)).toBeNull();
      } finally {
        check.resolve(wholeCard);
        await flush(el);
      }
      expect(presented(el)).toBeNull();
    },
  );

  it("returns a copied bill to the copied bill question on preview refusal", async () => {
    const { el } = await openPresented({
      previewBillPayment: vi
        .fn()
        .mockRejectedValue({ code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" }),
    });
    await userEvent.click(inPresented(el, "[data-quiet-pay-cash]")!);
    await flush(el);
    expect(presented(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
  });

  it.each(["fiscal.taxpayer_domicile_missing", "invoice.choice_changed"])(
    "keeps the charge warning for %s on Back and recheck",
    async (code) => {
      const refusal = { code, status: 409 };
      const previewBillPayment = vi.fn().mockResolvedValue(wholeCard);
      const { el } = await openPresented({
        previewBillPayment,
        collectOrder: vi.fn().mockRejectedValue(refusal),
      });
      const manual = () => userEvent.click(inPresented(el, "[data-quiet-pay-manual]")!);
      await manual();
      emit(inPresented(el, 'wt-input[name="externalRef"]')!, "wt-change", { value: "OP-7" });
      pastEarlyPress();
      await userEvent.click(inPresented(el, "[data-pay-continue]")!);
      await flush(el);
      emit(inPresented(el, "wt-top-bar")!, "wt-back");
      await discardUnsavedLeave(el);
      await expect.poll(() => inPresented(el, "[data-quiet-pay-manual]")).not.toBeNull();
      expect(await sheetMessage(el)).toContain(t("recovery.manual_card"));
      previewBillPayment.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await manual();
      await flush(el);
      expect.soft(await sheetMessage(el)).toContain(t("recovery.manual_card"));
      previewBillPayment.mockRejectedValueOnce(refusal);
      await manual();
      await flush(el);
      expect(await sheetMessage(el)).toContain(t("recovery.manual_card"));
      await manual();
      await flush(el);
      expect(inPresented(el, ".other-card-steps")).not.toBeNull();
      expect(await sheetMessage(el)).toContain(t("recovery.manual_card"));
    },
  );

  it("another card machine with no operation number sends none", async () => {
    const { el } = await openPresented();
    await payFromSheet(el, { method: "manual" });

    expect(vi.mocked(api.collectOrder).mock.calls[0]).toEqual([
      "wo-4",
      { method: "card", amount: "120.00", owed: "120.00" },
      undefined,
      editOfBill,
      null,
    ]);
  });

  it("a practice phone pays a presented bill without seeded hardware", async () => {
    const practice = onPhone(
      { getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)) },
      { cardProvider: "simulator", activeReaders: [] },
    );
    const pay = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ outcome: "captured", ticket: ticket() });
    const pendingSimulationOutcome = vi.fn(() =>
      pay.mock.calls.length === 1 ? "captured" : undefined,
    );
    const { el } = await openPresented({
      getTill: practice.getTill,
      getDeviceEquipment: practice.getDeviceEquipment,
      pendingSimulationOutcome,
      pay,
    });
    expect(inPresented(el, "[data-quiet-pay-card]")).toHaveProperty("disabled", false);
    await takeOnReader(el);
    expect(api.pay).not.toHaveBeenCalled();
    await userEvent.click(inPresented(el, "[data-demo-reader-captured]")!);
    await flush(el);
    expect(vi.mocked(api.pay)).toHaveBeenCalledOnce();
    expect(vi.mocked(api.pay).mock.calls[0]![0]).toEqual({
      dining: "eat_in",
      expectedEdit: editOfBill,
      id: "wo-4",
      lines: [],
      shownInvoice: null,
      simulationOutcome: "captured",
    });
    expect(await sheetMessage(el)).toBe(t("sale.unconfirmed"));
    expect(pendingSimulationOutcome).toHaveBeenLastCalledWith("wo-4");
    await takeOnReader(el);
    expect(pay).toHaveBeenCalledTimes(2);
    expect(pay.mock.calls[1]![0]).toEqual(pay.mock.calls[0]![0]);
    expect(pay.mock.calls.map(([, options]) => options)).toEqual(
      Array(2).fill({ owed: "120.00", onSubmission: expect.any(Function) }),
    );
    expect(presented(el)).toBeNull();
    expect(documentChoice(el)).not.toBeNull();
  });

  it.each(["reader", "cash"])(
    "resumes the same presented %s payment after an allergy answer",
    async (method) => {
      const { allergyView } = await import("../test/allergy-app-fixture.js");
      const pay = vi
        .fn()
        .mockRejectedValueOnce({ code: "allergy.unanswered", partyId: "v1" })
        .mockResolvedValue(
          method === "reader" ? { outcome: "captured", ticket: ticket() } : ticket(),
        );
      const { el } = await openPresented({
        [method === "reader" ? "pay" : "collectOrder"]: pay,
        previewPartyAllergy: vi
          .fn()
          .mockResolvedValue(allergyView(null, { kind: "lines", orderId: "wo-4", lineNos: [] })),
        savePartyAllergy: vi.fn().mockResolvedValue(allergyView("none")),
      });
      if (method === "cash") await payFromSheet(el, { method: "cash", tendered: "150.00" });
      else await userEvent.click(inPresented(el, "[data-quiet-pay-card]")!);
      const question = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");
      await expect.poll(question).not.toBeNull();
      expect(pay).toHaveBeenCalledOnce();
      await userEvent.click(question()!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
      await expect.poll(() => pay.mock.calls.length).toBe(2);
      expect(pay.mock.calls[1]![0]).toEqual(pay.mock.calls[0]![0]);
      if (method === "cash") expect(pay.mock.calls[1]).toEqual(pay.mock.calls[0]);
      else expect(pay.mock.calls[1]![0].readerId).toBe("r2");
    },
  );

  it("Charge sends the whole presented bill to the chosen reader, then shows the document choice", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: ticket(),
        captureWarning: { requestedAmount: "120.00", reportedAmount: "125.00" },
      }),
    });
    const charge = inPresented(el, "[data-quiet-pay-card]");
    expect(text(charge)).toContain(money("120.00"));
    await userEvent.click(charge!);
    await flush(el);

    expect(vi.mocked(api.pay)).toHaveBeenCalledOnce();
    expect(vi.mocked(api.pay).mock.calls[0]![0]).toEqual({
      dining: "eat_in",
      expectedEdit: editOfBill,
      id: "wo-4",
      lines: [],
      readerId: "r2",
      shownInvoice: null,
    });
    expect(vi.mocked(api.takeBillPayment)).not.toHaveBeenCalled();
    expect(vi.mocked(api.collectOrder)).not.toHaveBeenCalled();
    expect(presented(el)).toBeNull();
    expect(documentChoice(el)).not.toBeNull();
    expect(documentChoice(el)!.captureMessage).toContain(money("125.00"));
  });

  it.each([
    ["empty Cash", "browser Back"],
    ["typed Cash", "browser Back"],
    ["Other card machine", "browser Back"],
    ["the demo reader", "browser Back"],
    ["typed Cash", "the Back arrow"],
    ["Other card machine", "the Back arrow"],
  ])("%s on a presented table bill returns to Pay with %s", async (step, back) => {
    const demo = step === "the demo reader";
    const manual = step === "Other card machine";
    const { el } = await openPresented(
      demo ? { getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)) } : {},
      demo ? { cardProvider: "simulator", activeReaders: [] } : {},
    );
    const pay = await pageEntry(/\/payment\/pay$/);
    const choice = demo ? "card" : manual ? "manual" : "cash";
    const field = manual ? 'wt-input[name="externalRef"]' : 'wt-price-input[name="tendered"]';
    await userEvent.click(inPresented(el, `[data-quiet-pay-${choice}]`)!);
    const child = demo ? "[data-demo-reader-captured]" : field;
    await expect.poll(() => inPresented(el, child)).not.toBeNull();
    if (step === "typed Cash" || manual) {
      emit(inPresented(el, field)!, "wt-change", { value: manual ? "OP-7" : "150" });
      await presented(el)!.updateComplete;
    }
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await settledAt(pay.index + 1, `${pay.pathname}/window/1`);

    if (back === "browser Back") await pressBack(el);
    else
      await userEvent.click(inPresented(el, "wt-top-bar")!.shadowRoot!.querySelector("wt-button")!);
    if (manual) {
      await expect.poll(() => question.open).toBe(true);
      await userEvent.click(question.shadowRoot!.querySelector("[data-choice=discard]")!);
    }
    await expect
      .poll(() => presented(el)?.shadowRoot!.querySelector(`[data-quiet-pay-${choice}]`))
      .toBeTruthy();
    expect(question.open).toBe(false);
    await settledAt(pay.index, pay.pathname);
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();

    await pressBack(el);
    await expect.poll(() => presented(el)).toBeNull();
    await settledAt(pay.index - 1, pay.pathname.replace(/\/payment\/pay$/, ""));
  });

  it("the presented Cash screen sends €90 once for an €80.52 bill", async () => {
    const { el } = await openPresented({
      getPartyBills: vi.fn().mockResolvedValue([{ ...placedBill, outstanding: "80.52" }]),
      previewBillPayment: vi
        .fn()
        .mockResolvedValue({ ...wholeCard, applied: "80.52", charged: "80.52" }),
    });
    const cash = inPresented(el, "[data-quiet-pay-cash]");
    expect(text(cash)).toBe(t("tender.cash"));
    await userEvent.click(cash!);
    await presented(el)!.updateComplete;
    [
      ...presented(el)!.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>(
        "[data-cash-tile]",
      ),
    ]
      .find((tile) => tile.label === "€90")!
      .click();
    await presented(el)!.updateComplete;
    inPresented(el, "[data-cash-pay] [data-pay-continue]")!.click();
    await flush(el);

    expect(vi.mocked(api.collectOrder).mock.calls).toEqual([
      ["wo-4", { method: "cash", amount: "90.00", owed: "80.52" }, undefined, editOfBill, null],
    ]);
    expect(presented(el)).toBeNull();
  });

  it("wide presented Pay and Cash fill the order column at the bill's balance", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    await page.viewport(1280, 900);
    try {
      const { el, order } = await openPresented({ smallScreen: false });
      await expect.poll(() => order.wide).toBe(true);
      const edge = inOrder(order, "[data-draft-pane]")!.getBoundingClientRect().left;
      expect(edge).toBeGreaterThan(0);
      const bar = el
        .shadowRoot!.querySelector("till-shell")!
        .shadowRoot!.querySelector("[data-floor-bar]")!;
      expect(bar.getBoundingClientRect().left).toBeCloseTo(edge, 0);
      expect(bar.getBoundingClientRect().right).toBe(innerWidth);
      await expect
        .poll(() => inOrder(order, ".browsing")!.getBoundingClientRect().bottom)
        .toBe(innerHeight);
      const panel = presented(el)!.shadowRoot!.querySelector("wt-dialog")!;
      expect(panel.fullScreen).toBe(true);
      expect(panel.panelInset).toBeCloseTo(edge, 0);
      await userEvent.click(inPresented(el, "[data-quiet-pay-cash]")!);
      await presented(el)!.updateComplete;

      expect(text(inPresented(el, "[data-cash-pay] [data-quiet-pay-amount]"))).toBe(
        money("120.00"),
      );
      expect(panel.panelInset).toBeCloseTo(edge, 0);
      await expect
        .poll(() => panel.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().bottom)
        .toBeCloseTo(innerHeight, 0);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("the Cash screen stays up while its payment is sent", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn(() => new Promise<TillSaleResult>(() => {})),
    });
    await userEvent.click(inPresented(el, "[data-quiet-pay-cash]")!);
    const sheet = presented(el)!;
    await sheet.updateComplete;
    await chooseCash(sheet, t("bill_pay.cash_exact"));
    await pressCashFoot(sheet);
    await flush(el);
    el.requestUpdate();
    await flush(el);

    expect(api.collectOrder).toHaveBeenCalledOnce();
    expect(sheet.busy).toBe(true);
    expect(sheet.confirmation).not.toBeUndefined();
    expect(cashScreen(sheet)).not.toBeNull();
    expect(cashFoot(sheet).loading).toBe(true);
  });

  it("another card machine's form stays up while its payment is sent", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn(() => new Promise<TillSaleResult>(() => {})),
    });
    await userEvent.click(inPresented(el, "[data-quiet-pay-manual]")!);
    await payFromSheet(el, { method: "manual", externalRef: "OP-7" });
    el.requestUpdate();
    await flush(el);

    expect(api.collectOrder).toHaveBeenCalledOnce();
    expect(presented(el)!.busy).toBe(true);
    expect(presented(el)!.confirmation).not.toBeUndefined();
    expect(inPresented(el, "[data-presented-pay-resend]")).toBeNull();
    expect(inPresented(el, "[data-pay-continue]")).toHaveProperty("loading", true);
  });

  it.each([
    ["wo-4", ""],
    ["wo-5", "4 · Bill 2. "],
  ])(
    "names only another bill when unsent dishes on %s block presented Cash",
    async (billId, prefix) => {
      const { el } = await openPresented({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([placedBill, billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
        collectOrder: vi
          .fn()
          .mockRejectedValue({ code: "bill.unsent_dishes", status: 409, billId }),
      });
      await payFromSheet(el, { method: "cash", tendered: "120.00" });
      expect(presented(el)!.refusal?.text).toBe(prefix + t("bill_pay.unsent"));
    },
  );

  it("cash is collected with what was handed over, then the document choice shows", async () => {
    const { el } = await openPresented();
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
    expect(vi.mocked(api.collectOrder).mock.calls[0]).toEqual([
      "wo-4",
      { method: "cash", amount: "150.00", owed: "120.00" },
      undefined,
      editOfBill,
      null,
    ]);
    expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
    expect(presented(el)).toBeNull();
    expect(documentChoice(el)).not.toBeNull();
  });

  it("Done replaces the receipt address with the bill, and one Back leaves it", async () => {
    const { el } = await openPresented();
    await payFromSheet(el, { method: "cash", tendered: "120.00" });
    expect(location.pathname).toMatch(/\/bill\/wo-4\/payment\/receipt$/);
    const replace = vi.spyOn(history, "replaceState");
    try {
      const done =
        documentChoice(el)!.shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!;
      done.click();
      await expect.poll(() => documentChoice(el)).toBeNull();
      expect(location.pathname).toMatch(/\/bill\/wo-4$/);
      expect(replace).toHaveBeenCalledTimes(1);
    } finally {
      replace.mockRestore();
    }
    history.back();
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z1");
    expect(floor(el)).not.toBeNull();
  });

  it("cash handed over beyond the bill shows the change to give back on the document choice", async () => {
    const { el } = await openPresented({
      collectOrder: vi
        .fn()
        .mockResolvedValue({ ...ticket(), tender: { method: "cash", change: "30.00" } }),
    });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    const paid = documentChoice(el)!;
    await paid.updateComplete;
    expect(text(paid.shadowRoot!.querySelector("[data-settlement-change]"))).toBe(
      `${t("label.change")} ${money("30.00")}`,
    );
  });

  it("a card on another machine shows no change on the document choice", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn().mockResolvedValue({
        ...ticket(),
        tender: { method: "card", charged: "120.00", tip: "0.00", reference: "op-1" },
      }),
    });
    await payFromSheet(el, { method: "manual", externalRef: "op-1" });

    const paid = documentChoice(el)!;
    await paid.updateComplete;
    expect(paid.shadowRoot!.querySelector("[data-settlement-change]")).toBeNull();
  });

  it("another card machine is collected as a card of the whole amount with its operation number", async () => {
    const { el } = await openPresented();
    const manual = inPresented(el, "[data-quiet-pay-manual]");
    expect(text(manual)).toBe(t("bill_pay.method_other_terminal"));
    await userEvent.click(manual!);
    await presented(el)!.updateComplete;
    emit(inPresented(el, 'wt-input[name="externalRef"]')!, "wt-change", { value: "OP-7" });
    await presented(el)!.updateComplete;
    pastEarlyPress();
    await userEvent.click(inPresented(el, "[data-pay-continue]")!);
    await flush(el);

    expect(vi.mocked(api.collectOrder).mock.calls[0]).toEqual([
      "wo-4",
      {
        method: "card",
        amount: "120.00",
        owed: "120.00",
        externalRef: "OP-7",
        externalProvider: "other",
      },
      undefined,
      editOfBill,
      null,
    ]);
    expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
  });

  it("pays on the venue's listed machine and remembers it; a refusal naming it rereads setup", async () => {
    const key = `waitron.otherCardMachine.${till.nif}`;
    localStorage.setItem(key, "terrace");
    onTestFinished(() => localStorage.removeItem(key));
    const collectOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "management.request_invalid", field: "otherCardMachineId" })
      .mockResolvedValue(ticket());
    const { el, stubs } = await openPresented(
      { collectOrder },
      {
        otherCardMachines: [
          { id: "bar", name: "Bar terminal", paysInto: "other" },
          { id: "terrace", name: "Terrace terminal", paysInto: "other" },
        ],
      },
    );
    const record = async () => {
      pastEarlyPress();
      await userEvent.click(inPresented(el, "[data-pay-continue]")!);
      await flush(el);
    };
    await userEvent.click(inPresented(el, "[data-quiet-pay-manual]")!);
    await presented(el)!.updateComplete;
    const reads = stubs.getTill.mock.calls.length;
    await record();
    await expect.poll(() => stubs.getTill.mock.calls.length).toBe(reads + 1);
    expect(inPresented(el, "wt-combobox")).toHaveProperty("error", t("other_card.removed"));
    emit(inPresented(el, "wt-combobox")!, "wt-change", { value: "bar" });
    await presented(el)!.updateComplete;
    await record();
    const on = (otherCardMachineId: string) => ({
      method: "card",
      amount: "120.00",
      owed: "120.00",
      otherCardMachineId,
    });
    expect(collectOrder.mock.calls.map((call) => call[1])).toEqual([on("terrace"), on("bar")]);
    expect(localStorage.getItem(key)).toBe("bar");
  });

  describe("a payment on a listed machine that got no answer", () => {
    const key = `waitron.otherCardMachine.${till.nif}`;
    const bar = { id: "bar", name: "Bar terminal", paysInto: "other" } as const;
    const terrace = { id: "terrace", name: "Terrace terminal", paysInto: "other" } as const;
    const onTerrace = {
      method: "card",
      amount: "120.00",
      owed: "120.00",
      externalRef: "OP-7",
      otherCardMachineId: "terrace",
    };

    /** Terrace terminal chosen and recorded with OP-7, no answer, and the sheet opened again on it. */
    async function lockedOnTerrace(collectOrder: Mock) {
      localStorage.removeItem(key);
      onTestFinished(() => localStorage.removeItem(key));
      const opened = await openPresented({ collectOrder }, { otherCardMachines: [bar, terrace] });
      const { el, order } = opened;
      await userEvent.click(inPresented(el, "[data-quiet-pay-manual]")!);
      await presented(el)!.updateComplete;
      emit(inPresented(el, "wt-combobox")!, "wt-change", { value: "terrace" });
      emit(inPresented(el, 'wt-input[name="externalRef"]')!, "wt-change", { value: "OP-7" });
      await presented(el)!.updateComplete;
      pastEarlyPress();
      await userEvent.click(inPresented(el, "[data-pay-continue]")!);
      await flush(el);
      expect(presented(el)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
      await pressPaySheet(el, order);
      await presented(el)!.updateComplete;
      expect(inPresented(el, "[data-presented-pay-resend]")).not.toBeNull();
      return opened;
    }

    it("still names the machine once setup drops it; refused for it, the payment is let go and the picker says so", async () => {
      const collectOrder = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce({
          code: "management.request_invalid",
          field: "otherCardMachineId",
          status: 400,
        })
        .mockResolvedValue(ticket());
      const { el, stubs } = await lockedOnTerrace(collectOrder);
      (el as unknown as { otherCardMachines: unknown[] }).otherCardMachines = [bar];
      await flush(el);
      expect(text(inPresented(el, "[data-outside-card-details]"))).toBe("Terrace terminal");

      const reads = stubs.getTill.mock.calls.length;
      inPresented(el, "[data-presented-pay-resend]")!.click();
      await flush(el);
      await expect.poll(() => stubs.getTill.mock.calls.length).toBe(reads + 1);
      expect(presented(el)!.confirmation).toBeUndefined();
      expect(inPresented(el, "[data-presented-pay-resend]")).toBeNull();
      expect(inPresented(el, "wt-combobox")).toHaveProperty("value", "");
      expect(inPresented(el, "wt-combobox")).toHaveProperty("error", t("other_card.removed"));
      expect(inPresented(el, 'wt-input[name="externalRef"]')).toHaveProperty("value", "OP-7");
      expect(localStorage.getItem(key)).toBeNull();

      emit(inPresented(el, "wt-combobox")!, "wt-change", { value: "bar" });
      await presented(el)!.updateComplete;
      pastEarlyPress();
      await userEvent.click(inPresented(el, "[data-pay-continue]")!);
      await flush(el);
      expect(collectOrder.mock.calls.map((call) => call[1])).toEqual([
        onTerrace,
        onTerrace,
        { ...onTerrace, otherCardMachineId: "bar" },
      ]);
      expect(collectOrder.mock.calls[2]![2]).toBeUndefined();
      expect(localStorage.getItem(key)).toBe("bar");
    });

    it("Confirm payment, answered, remembers the machine", async () => {
      const collectOrder = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(ticket());
      const { el } = await lockedOnTerrace(collectOrder);
      inPresented(el, "[data-presented-pay-resend]")!.click();
      await flush(el);
      expect(collectOrder.mock.calls.map((call) => call[1])).toEqual([onTerrace, onTerrace]);
      expect(localStorage.getItem(key)).toBe("terrace");
    });
  });

  it.each(["card", "cash"] as const)(
    "the party's kitchen note is saved before a %s payment is sent",
    async (method) => {
      let saved!: (value: unknown) => void;
      const { el, order } = await openPresented({
        setKitchenNote: vi.fn(() => new Promise((resolve) => (saved = resolve))),
      });
      await closePresentedPay(el);
      const note = order.shadowRoot!.querySelector<HTMLElement>("till-order-kitchen-note")!;
      emit(note, "save-kitchen-note", {
        ...(note as unknown as { opening: object }).opening,
        scopeKey: (note as unknown as { scopeKey: string }).scopeKey,
        visit: (note as unknown as { visit: number }).visit,
        revision: 0,
        note: "Together",
      });
      await flush(el);
      expect(vi.mocked(api.setKitchenNote)).toHaveBeenCalledOnce();
      await pressPaySheet(el, order);
      if (method === "card") await takeOnReader(el);
      else await payFromSheet(el, { method: "cash", tendered: "150.00" });
      expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
      expect(vi.mocked(api.collectOrder)).not.toHaveBeenCalled();

      saved({
        scope: { partyId: "v1" },
        note: "Together",
        revision: 1,
        ownerRevision: 4,
      });
      await flush(el);
      expect(
        method === "card" ? vi.mocked(api.pay) : vi.mocked(api.collectOrder),
      ).toHaveBeenCalledOnce();
    },
  );

  it("a declined card keeps the sheet open, saying so in today's words", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockResolvedValue({ outcome: "declined", failureReason: "generic_decline" }),
    });
    await takeOnReader(el);

    expect(presented(el)!.open).toBe(true);
    expect(presented(el)!.busy).toBe(false);
    expect(presented(el)!.refusal).toEqual({ code: "declined" });
    expect(
      presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
        .error,
    ).toBe(t("bill_pay.card_declined"));
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
  });

  it.each([
    ["network_unavailable", "card_network"],
    ["timeout", "card_timeout"],
  ] as const)("a card the reader answered %s keeps the sheet open as %s", async (outcome, code) => {
    const { el } = await openPresented({ pay: vi.fn().mockResolvedValue({ outcome }) });
    await takeOnReader(el);

    expect(presented(el)!.refusal).toEqual({ code });
  });

  /** Card, Cash and Other card machine on Pay: offered, greyed out, or not shown. */
  const tenders = (el: TillApp) =>
    ["card", "cash", "manual"].map((way) => {
      const button = inPresented(el, `[data-quiet-pay-${way}]`) as
        HTMLElementTagNameMap["wt-button"] | null;
      return button === null ? "none" : button.unavailable ? "greyed" : "on";
    });
  const cardLabel = (el: TillApp) =>
    inPresented(el, "[data-quiet-pay-card]")!.textContent!.replace(/\s+/g, " ").trim();
  /** A reader send under submission `sub-1` that the box answers with `outcome`. */
  const readerSend = (outcome: "timeout" | "declined") =>
    vi.fn(async (_req: unknown, options?: { onSubmission?: (id: string) => void }) => {
      options?.onSubmission?.("sub-1");
      return { outcome };
    });

  it("Charge sends the amount the presented Pay shows, and a bill that changed at the box is refused, says so and is read again", async () => {
    const pay = vi
      .fn()
      .mockRejectedValue({ code: "bill.allocation_changed", workingOrderId: "wo-4" });
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({ pay, getPartyBills });
    const reads = getPartyBills.mock.calls.length;

    await takeOnReader(el);

    expect(pay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "wo-4" }),
      expect.objectContaining({ owed: "120.00" }),
    );
    expect(presented(el)!.refusal?.code).toBe("bill.allocation_changed");
    expect(await sheetMessage(el)).toBe(codeMessage("bill.allocation_changed"));
    await expect.poll(() => getPartyBills.mock.calls.length).toBe(reads + 1);
  });

  it.each([
    ["is settled", async () => [{ ...placedBill, status: "settled", outstanding: "0.00" }]],
    [
      "cannot be read",
      async () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ] as const)(
    "Charge refused because the bill changed closes Pay and says the payment was not recorded when the bill read again %s",
    async (_how, bills) => {
      const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
      const pay = vi.fn(async () => {
        getPartyBills.mockImplementation(bills);
        throw { code: "bill.allocation_changed", workingOrderId: "wo-4" };
      });
      const { el } = await openPresented({ pay, getPartyBills });

      await takeOnReader(el);

      await expectRefusal(el, t("tender.owed_changed"));
      expect(presented(el)).toBeNull();
    },
  );

  it("Check again after a reader timeout, refused because the bill changed, never says the payment was not recorded on a bill read again as settled", async () => {
    const pay = readerSend("timeout");
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({ pay, getPartyBills });
    await takeOnReader(el);
    getPartyBills.mockResolvedValue([{ ...placedBill, status: "settled", outstanding: "0.00" }]);
    pay.mockRejectedValue({ code: "bill.allocation_changed", workingOrderId: "wo-4" });

    await takeOnReader(el);

    await vi.waitFor(() => expect(presented(el)!.amount).toBe("0.00"));
    await flush(el);
    expect(presented(el)!.refusal?.code).toBe("bill.allocation_changed");
    expect(page.getByText(t("tender.owed_changed")).query()).toBeNull();
  });

  it("after a reader timeout the presented Pay takes only Check again, Cash and Other card machine greyed, until a resend of that submission is declined", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    expect(tenders(el)).toEqual(["on", "on", "on"]);

    await takeOnReader(el);

    expect(presented(el)!.refusal).toEqual({ code: "card_timeout" });
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    expect(cardLabel(el)).toBe(t("bill_pay.recheck"));
    pay.mockImplementation(readerSend("declined"));
    await takeOnReader(el);
    expect(presented(el)!.refusal).toEqual({ code: "declined" });
    expect(tenders(el)).toEqual(["on", "on", "on"]);
    expect(cardLabel(el)).toBe(t("bill_pay.retry"));
  });

  it("a live read of a table's bill with only Pay's card unconfirmed asks for no balance, and Pay's card stays unconfirmed", async () => {
    const stream = liveReadFixture();
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const getBillBalance = vi.fn(async () => balanceOf());
    const { el } = await openPresented({
      pay: readerSend("timeout"),
      readLiveEvents: stream.read,
      getPartyBills,
      getBillBalance,
    });
    stream.event("ready");
    await flush(el);
    await takeOnReader(el);
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    getBillBalance.mockClear();
    const reads = getPartyBills.mock.calls.length;

    stream.event("change", '[{"type":"bill_payments"}]');
    await expect.poll(() => getPartyBills.mock.calls.length).toBeGreaterThan(reads);
    await flush(el, 6);

    expect(getBillBalance).not.toHaveBeenCalled();
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
  });

  it.each(["cash", "manual"])(
    "after a reader timeout the presented Pay shows Check again and no link, and greyed %s sends nothing and says why",
    async (way) => {
      const pay = readerSend("timeout");
      const { el, stubs } = await openPresented({ pay });
      await takeOnReader(el);
      expect(inPresented(el, "[data-recovery]")).toBeNull();
      expect(cardLabel(el)).toBe(t("bill_pay.recheck"));
      /** Calls to every box request other than a read, by name. */
      const sends = () =>
        Object.entries(stubs)
          .filter(([name, stub]) => !/^(get|read|list)/.test(name) && vi.isMockFunction(stub))
          .map(([name, stub]) => [name, (stub as ReturnType<typeof vi.fn>).mock.calls.length]);
      const before = sends();

      inPresented(el, `[data-quiet-pay-${way}]`)!.click();
      await flush(el);

      expect(sends()).toEqual(before);
      expect(pay).toHaveBeenCalledTimes(1);
      expect(inPresented(el, "[data-cash-pay]")).toBeNull();
      expect(inPresented(el, '[name="externalRef"]')).toBeNull();
      expect(await sheetMessage(el)).toBe(t("deferred_close.payment_unconfirmed"));
    },
  );

  it("Check again answered as still pending keeps the unconfirmed message even after reopening Pay", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    const line = () =>
      text(
        inPresented(el, "wt-form-actions")!.shadowRoot!.querySelector<HTMLElement>(
          '[role="alert"]',
        )!,
      );
    await takeOnReader(el);
    expect(line()).toBe(`${t("card.no_answer")}. ${t("card.pending_check")}`);

    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-1");
      return { outcome: "timeout", pending: true } as never;
    });
    await takeOnReader(el);

    const unconfirmed = t("deferred_close.payment_unconfirmed");
    expect(line()).toBe(unconfirmed);
    expect(inPresented(el, "[data-recovery]")).toBeNull();
    emit(presented(el)!, "presented-pay-close");
    await vi.waitFor(() => expect(presented(el)).toBeNull());
    emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-4" });
    await vi.waitFor(() => expect(presented(el)).not.toBeNull());
    await flush(el);
    expect(line()).toBe(unconfirmed);

    pay.mockImplementation(readerSend("declined"));
    await takeOnReader(el);
    expect(line()).toBe(t("bill_pay.card_declined"));
  });

  it.each(["disk_full", "clock_unusable", "clock_unconfirmed"])(
    "Check again answered as still pending offers no manager for a card the box has yet to record for %s",
    async (reason) => {
      const answer = (outcome: () => unknown) =>
        vi.fn(async (_req: unknown, options?: { onSubmission?: (id: string) => void }) => {
          options?.onSubmission?.("sub-1");
          return (await outcome()) as never;
        });
      const pay = answer(() =>
        Promise.reject({ code: "sale.charged_not_recorded", reason, status: 507 }),
      );
      const { el } = await openPresented({ pay });
      await takeOnReader(el);

      pay.mockImplementation(answer(() => ({ outcome: "timeout", pending: true })));
      await takeOnReader(el);

      expect(pay).toHaveBeenCalledTimes(2);
      const line = inPresented(el, "wt-form-actions")!.shadowRoot!.querySelector<HTMLElement>(
        '[role="alert"]',
      )!;
      expect(text(line)).toBe(t("deferred_close.payment_unconfirmed"));
    },
  );

  const presentedLine = (el: TillApp) =>
    text(
      inPresented(el, "wt-form-actions")!.shadowRoot!.querySelector<HTMLElement>('[role="alert"]'),
    );

  it.each([
    { outcome: "declined", said: "bill_pay.card_declined" },
    { outcome: "network_unavailable", said: "bill_pay.card_unreachable" },
  ] as const)(
    "Check again answered as $outcome on a bill that owes another amount by then says both, and offers to charge the new amount",
    async ({ outcome, said }) => {
      const pay = readerSend("timeout");
      const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
      const { el } = await openPresented({ pay, getPartyBills });
      await takeOnReader(el);
      getPartyBills.mockResolvedValue([{ ...placedBill, outstanding: "32.00" }]);
      pay.mockImplementation(async (_req, options) => {
        options?.onSubmission?.("sub-1");
        return { outcome, owedChanged: true } as never;
      });

      await takeOnReader(el);

      await vi.waitFor(() => expect(presented(el)!.amount).toBe("32.00"));
      expect(presentedLine(el)).toBe(`${t(said)} ${codeMessage("bill.allocation_changed")}`);
      expect(cardLabel(el)).toBe(
        t("bill_pay.charge_on_reader").replace("{amount}", () => formatMoney("32.00", "en")),
      );
    },
  );

  it.each([
    { outcome: "declined", said: "bill_pay.card_declined", retries: true },
    { outcome: "network_unavailable", said: "bill_pay.card_unreachable", retries: false },
  ] as const)(
    "Check again answered as $outcome for another amount, the bill read again owing what Pay shows, says only that the card was not taken",
    async ({ outcome, said, retries }) => {
      const pay = readerSend("timeout");
      const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
      const { el } = await openPresented({ pay, getPartyBills });
      const charge = cardLabel(el);
      await takeOnReader(el);
      getPartyBills.mockClear();
      pay.mockImplementation(async (_req, options) => {
        options?.onSubmission?.("sub-1");
        return { outcome, owedChanged: true } as never;
      });

      await takeOnReader(el);

      await vi.waitFor(() => expect(getPartyBills).toHaveBeenCalled());
      await flush(el);
      expect(presented(el)!.amount).toBe(placedBill.outstanding);
      expect(presentedLine(el)).toBe(t(said));
      expect(cardLabel(el)).toBe(retries ? t("bill_pay.retry") : charge);
    },
  );

  it("Check again answered as declined on a bill that owes the same says only that, and offers Try again", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    await takeOnReader(el);
    pay.mockImplementation(readerSend("declined"));

    await takeOnReader(el);

    expect(presentedLine(el)).toBe(t("bill_pay.card_declined"));
    expect(cardLabel(el)).toBe(t("bill_pay.retry"));
  });

  it("Check again answered as declined, another device having paid part of the bill since, shows what the presented bill still owes", async () => {
    const pay = readerSend("timeout");
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({ pay, getPartyBills });
    await takeOnReader(el);
    getPartyBills.mockResolvedValue([{ ...placedBill, outstanding: "32.00" }]);
    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-1");
      return { outcome: "declined", owedChanged: true } as never;
    });

    await takeOnReader(el);

    await vi.waitFor(() => expect(presented(el)!.amount).toBe("32.00"));
    expect(tenders(el)).toEqual(["on", "on", "on"]);
    expect(presented(el)!.refusal?.code).toBe("declined");
  });

  /** The table's Pay closed on a reader timeout and opened again, the box then holding that card as
   * `state` and the table's bills as `bills`. */
  async function reopenedOnceEnded(
    state: "received" | "failed",
    bills: () => Promise<PartyBill[]>,
  ) {
    const dropWholeBill = vi.fn();
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({
      pay: readerSend("timeout"),
      dropWholeBill,
      getPartyBills,
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          payments: [paymentOf({ method: "card", entry: "reader", submissionId: "sub-1", state })],
        }),
      ),
    });
    await takeOnReader(el);
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    emit(presented(el)!, "presented-pay-close");
    await vi.waitFor(() => expect(presented(el)).toBeNull());
    getPartyBills.mockClear().mockImplementation(bills);
    emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-4" });
    await vi.waitFor(() => expect(presented(el)).not.toBeNull());
    return { el, dropWholeBill, getPartyBills };
  }

  it("the presented Pay opened again once the box has ended the card as not taken offers every way", async () => {
    const { el, dropWholeBill } = await reopenedOnceEnded("failed", async () => [placedBill]);

    await vi.waitFor(() => expect(tenders(el)).toEqual(["on", "on", "on"]));
    expect(dropWholeBill).toHaveBeenCalledExactlyOnceWith("wo-4", "sub-1");
  });

  it.each(["failed", "received"] as const)(
    "the presented Pay opened again on a card the box has ended as %s says the bill changed only when it owes another amount",
    async (state) => {
      const changed = await reopenedOnceEnded(state, async () => [
        { ...placedBill, outstanding: "32.00" },
      ]);
      await vi.waitFor(() => expect(tenders(changed.el)).toEqual(["on", "on", "on"]));
      expect(presentedLine(changed.el)).toBe(codeMessage("bill.allocation_changed"));
      changed.el.remove();

      const same = await reopenedOnceEnded(state, async () => [placedBill]);
      await vi.waitFor(() => expect(tenders(same.el)).toEqual(["on", "on", "on"]));
      expect(presentedLine(same.el)).toBe("");
    },
  );

  it("the presented Pay opened again once the box has ended the card as not taken, another device having paid part of the bill since, offers every way for what is still owed", async () => {
    const { el } = await reopenedOnceEnded("failed", async () => [
      { ...placedBill, outstanding: "32.00" },
    ]);

    await vi.waitFor(() => expect(tenders(el)).toEqual(["on", "on", "on"]));
    expect(presented(el)!.amount).toBe("32.00");
  });

  it("the presented Pay opened again on a card the box has taken stays, with only Check again, when the bill cannot be read again", async () => {
    const { el, getPartyBills } = await reopenedOnceEnded("received", async () => {
      throw new TypeError("Failed to fetch");
    });

    await vi.waitFor(() => expect(getPartyBills).toHaveBeenCalled());
    await flush(el);
    expect(presented(el)).not.toBeNull();
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
  });

  it("the presented Pay opened again once the box has taken part of the bill on the card offers every way for what is still owed", async () => {
    const { el } = await reopenedOnceEnded("received", async () => [
      { ...placedBill, outstanding: "32.00" },
    ]);

    await vi.waitFor(() => expect(tenders(el)).toEqual(["on", "on", "on"]));
    expect(presented(el)!.amount).toBe("32.00");
  });

  it("the presented Pay closed after a reader timeout and opened again says a payment could not be confirmed, until the reader answers", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    const closeAndOpen = async () => {
      emit(presented(el)!, "presented-pay-close");
      await vi.waitFor(() => expect(presented(el)).toBeNull());
      emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-4" });
      await vi.waitFor(() => expect(presented(el)).not.toBeNull());
      await flush(el);
    };
    await takeOnReader(el);

    await closeAndOpen();

    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    expect(await sheetMessage(el)).toBe(t("deferred_close.payment_unconfirmed"));
    pay.mockImplementation(readerSend("declined"));
    await takeOnReader(el);
    expect(await sheetMessage(el)).toBe(t("bill_pay.card_declined"));
    await closeAndOpen();
    expect(tenders(el)).toEqual(["on", "on", "on"]);
    expect(await sheetMessage(el)).toBe("");
  });

  it("a decline of a different submission gives the presented Pay back every way to pay", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    await takeOnReader(el);
    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-2");
      return { outcome: "declined" } as never;
    });

    await takeOnReader(el);

    expect(presented(el)!.refusal).toEqual({ code: "declined" });
    expect(tenders(el)).toEqual(["on", "on", "on"]);
  });

  it("after a reader timeout, a resend the box refuses as already in progress, then a declined new Charge, gives Pay back every way to pay", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    await takeOnReader(el);
    pay.mockRejectedValueOnce({ code: "reader.payment_in_progress", status: 409 });
    await takeOnReader(el);
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-2");
      return { outcome: "declined" } as never;
    });

    await takeOnReader(el);

    expect(presented(el)!.refusal).toEqual({ code: "declined" });
    expect(tenders(el)).toEqual(["on", "on", "on"]);
  });

  it("a Charge that failed to reach the box before any payment was sent leaves Pay offering every way to pay", async () => {
    const pay = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await openPresented({ pay });

    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(t("sale.unconfirmed"));
    expect(tenders(el)).toEqual(["on", "on", "on"]);
    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-2");
      return { outcome: "declined" } as never;
    });
    await takeOnReader(el);
    expect(tenders(el)).toEqual(["on", "on", "on"]);
  });

  it("after a reader timeout, a device that can no longer use the reader says so on Pay, not that it takes no payments", async () => {
    const { el } = await openPresented({ pay: readerSend("timeout") });
    await takeOnReader(el);
    const app = el as unknown as { capabilities: readonly string[] };

    app.capabilities = app.capabilities.filter((flag) => flag !== "integrated-card-payment");
    await flush(el);

    expect(tenders(el)).toEqual(["none", "greyed", "greyed"]);
    const text = presented(el)!.shadowRoot!.textContent!;
    expect(text).toContain(t("card_reader.not_set_up"));
    expect(text).not.toContain(t("bill_pay.no_method"));
  });

  it("a card the reader did not answer for says so in the pay card's words", async () => {
    const { el } = await openPresented({ pay: vi.fn().mockResolvedValue({ outcome: "timeout" }) });
    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(`${t("card.no_answer")}. ${t("card.pending_check")}`);
  });

  it("a card refused for good says the sale was refused, on the sheet", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue({ code: "fiscal.record_invalid" }),
    });
    await takeOnReader(el);

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t("sale.refused"));
    expect(appText(el)).not.toContain(t("sale.refused"));
  });

  it("a card with no answer from the server says to check the sale, on the sheet", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await takeOnReader(el);

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t("sale.unconfirmed"));
  });

  it.each([true, false])(
    "a card on the reader refused by a box handing over names the handover only when no earlier tap went unanswered (earlier unanswered: %s)",
    async (unanswered) => {
      const steppingDown = { code: "handover.stepping_down", status: 503 };
      const pay = unanswered
        ? vi
            .fn()
            .mockRejectedValueOnce(new TypeError("Failed to fetch"))
            .mockRejectedValue(steppingDown)
        : vi.fn().mockRejectedValue(steppingDown);
      const { el } = await openPresented({ pay });
      if (unanswered) {
        await takeOnReader(el);
        expect(await sheetMessage(el)).toBe(t("sale.unconfirmed"));
      }
      await takeOnReader(el);

      expect(pay).toHaveBeenCalledTimes(unanswered ? 2 : 1);
      expect(await sheetMessage(el)).toBe(
        unanswered ? t("sale.unconfirmed") : codeMessage("handover.stepping_down"),
      );
    },
  );

  it("a reader card charged but not recorded because invoices are stopped says both and links to recovery", async () => {
    const answer = json(
      {
        error: {
          code: "sale.charged_not_recorded",
          params: { reason: "issuance_refused", recoveryUrl: "/recovery/fiscal-conflict" },
        },
      },
      507,
    );
    const owed = {
      workingOrderId: "wo-4",
      status: "placed",
      total: "120.00",
      outstanding: "120.00",
      payments: [],
    };
    const box = new RealTillApi("", async (_, init) =>
      init?.method === "POST" ? answer : json(owed),
    );
    const { el } = await openPresented({ pay: box.pay.bind(box) });
    await takeOnReader(el);

    await vi.waitFor(async () =>
      expect(await sheetMessage(el)).toBe("Card charged. New invoices are stopped."),
    );
    const link = inPresented(el, "[data-recovery]");
    expect(link?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    expect(text(link)).toBe("Open recovery");
  });

  it("a card refused while a payment is in flight says so as the pay card does", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue({ code: "order.payment_in_flight" }),
    });
    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(t("sale.payment_in_flight"));
  });

  it("a card refused because this device may not take card payments says so", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue({ code: "device.forbidden_action", action: "pay" }),
    });
    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(t("card_reader.not_set_up"));
  });

  it.each([
    [{ code: "order.payment_in_flight" }, "sale.payment_in_flight"],
    [
      { code: "authorization.not_permitted", permission: "payment.take" },
      "take_payment.not_permitted",
    ],
    [{ code: "fiscal.record_invalid" }, "sale.refused"],
    [{ code: "something.else" }, "sale.error"],
    [{ code: "storage.disk_full", status: 507 }, "sale.disk_full"],
  ] as const)("a cash send refused as %o says %s, as the pay card does", async (error, key) => {
    const { el } = await openPresented({ collectOrder: vi.fn().mockRejectedValue(error) });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t(key));
    expect(appText(el)).not.toContain(t(key));
  });

  it("a cash send refused for a wrong clock shows the date the box's clock reads, on the sheet", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn().mockRejectedValue({
        code: "clock.unusable",
        clockAt: "2001-01-01T11:00:00.000Z",
        offsetMinutes: 60,
        status: 409,
      }),
    });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(await sheetMessage(el)).toBe(t("sale.clock_unusable").replace("{date}", "1 Jan 2001"));
  });

  it("a cash send refused for a wrong clock names the date while Check the time is available", async () => {
    const marker = {
      owner: "box-clock",
      key: "clock.check_time",
      code: "clock.check_time",
      severity: "error",
      params: {},
    };
    const { el } = await openPresented({
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue({ ...equipmentWith(SECOND_READER), notices: [marker] }),
      collectOrder: vi.fn().mockRejectedValue({
        code: "clock.unusable",
        clockAt: "2001-01-01T11:00:00.000Z",
        offsetMinutes: 60,
        status: 409,
      }),
    });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(await sheetMessage(el)).toBe(
      t("sale.clock_unusable_check").replace("{date}", "1 Jan 2001"),
    );
  });

  it.each([
    { method: "cash", tendered: "150.00" },
    { method: "manual", externalRef: "OP-4417" },
  ] as const)(
    "a sheet send of $method the till refuses itself while no box answers says no box is taking sales",
    async (detail) => {
      const { el } = await openPresented({
        collectOrder: vi.fn().mockRejectedValue({ code: "server.waiting_sales", status: 503 }),
      });
      await payFromSheet(el, detail);

      expect(presented(el)!.open).toBe(true);
      const said = await sheetMessage(el);
      expect(said).not.toBe(t("sale.error"));
      expect(said).toBe(codeMessage("server.waiting_sales"));
    },
  );

  it("a sheet send on a terminal the box does not talk to, refused for a full disk, adds the card advice", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await payFromSheet(el, { method: "manual", externalRef: "OP-4417" });

    expect(await sheetMessage(el)).toBe(t("sale.disk_full_manual_card"));
  });

  it.each([
    [{ code: "storage.disk_full", status: 507 }, "sale.disk_full"],
    [
      {
        code: "sale.charged_not_recorded",
        workingOrderId: "wo-1",
        reason: "disk_full",
        status: 507,
      },
      "sale.charged_disk_full",
    ],
  ] as const)("a reader card refused as %o says %s on the sheet", async (error, key) => {
    const { el } = await openPresented({ pay: vi.fn().mockRejectedValue(error) });
    await takeOnReader(el);

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t(key));
  });

  it("a reader card refused for a wrong clock shows the date the box's clock reads", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue({
        code: "clock.unusable",
        clockAt: "2001-01-01T11:00:00.000Z",
        offsetMinutes: 60,
        status: 409,
      }),
    });
    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(t("sale.clock_unusable").replace("{date}", "1 Jan 2001"));
  });

  it("a cash send refused as paid meanwhile says so on the sheet and reads the bills again", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    });
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t("bill.pay_with_bill_payments"));
    expect(appText(el)).not.toContain(t("bill.pay_with_bill_payments"));
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  });

  it("an opening read answering after a cash send was refused while it was out picks up no reader", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue({
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER, THIRD_READER]),
      ],
    });
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentWith(SECOND_READER));
    const { el } = await mountApp(
      onPhone({
        getPartyBills: vi.fn().mockResolvedValue([placedBill]),
        collectOrder: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
        getDeviceEquipment,
        setDeviceEquipment,
      }),
    );
    const order = await openPhoneTable(el);
    let answer!: (equipment: DeviceEquipment) => void;
    getDeviceEquipment.mockImplementationOnce(
      () => new Promise<DeviceEquipment>((resolve) => (answer = resolve)),
    );
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(typeof answer).toBe("function"));
    await payFromSheet(el, { method: "cash", tendered: "150.00" });
    expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
    expect(presented(el)!.open).toBe(true);
    expect(presented(el)!.busy).toBe(false);

    answer({
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER]),
      ],
    });
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("a cash send with no answer closes the sheet, leaving the bill's one Pay", async () => {
    const { el, order } = await openPresented({
      collectOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(presented(el)).toBeNull();
    expect(order.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")).toBeNull();
    expect(inOrder(order, "[data-pay-sheet]")).not.toBeNull();
  });

  const lookBackgrounds = new Map<string, string>();
  it.each([
    ["light", 390],
    ["light", 1280],
    ["dark", 390],
    ["dark", 1280],
  ] as const)("looks right opened from the bill, %s at %i px", async (theme, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      setLocale("es-ES");
      setApi(
        stubApi(
          onPhone({ getPartyBills: vi.fn().mockResolvedValue([placedBill]) }, { locale: "es-ES" }),
        ),
      );
      const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await presented(el)!.updateComplete;
      const panel = presented(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(innerHeight, 0);
      expect(currentLocale()).toBe("es-ES");
      const background = getComputedStyle(panel).backgroundColor;
      lookBackgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") expect(background).not.toBe(lookBackgrounds.get(`light-${width}`));
      const shot = `__screenshots__/look/a796-presented-from-bill-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-presented-from-bill-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const take = inPresented(el, "[data-quiet-pay-card]")!.getBoundingClientRect();
      await commands.writeFile(
        `src/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          takeInside: take.right <= box.right && take.left >= box.left,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("Close shuts the sheet without a payment", async () => {
    const { el } = await openPresented();
    await closePresentedPay(el);

    expect(presented(el)).toBeNull();
    expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
    expect(vi.mocked(api.collectOrder)).not.toHaveBeenCalled();
  });
});

describe("an unanswered presented payment on a handheld", () => {
  const placedBill = billOf({ status: "placed", receiptAvailable: true });
  const noAnswer = () => new TypeError("Failed to fetch");
  const asked = {
    cash: { method: "cash", tendered: "150.00" },
    manual: { method: "manual", externalRef: "operation-17" },
  } as const satisfies Record<string, PresentedPayDetail>;
  const tenderOf = {
    cash: { method: "cash", amount: "150.00", owed: "120.00" },
    manual: { method: "card", amount: "120.00", externalRef: "operation-17", owed: "120.00" },
  } as const;

  /** The bill's sheet opened, `method` sent from it, and the sheet opened again after no answer. */
  async function sentWithNoAnswer(
    method: "cash" | "manual",
    collectOrder: ReturnType<typeof vi.fn>,
  ) {
    const { el } = await mountApp(
      onPhone({ getPartyBills: vi.fn().mockResolvedValue([placedBill]), collectOrder }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    emit(presented(el)!, "presented-pay", asked[method]);
    await flush(el);
    expect(presented(el)).toBeNull();
    await pressPaySheet(el, order);
    await presented(el)!.updateComplete;
    return { el, order };
  }

  async function expectLockedOn(el: TillApp, method: "cash" | "manual"): Promise<void> {
    const sheet = presented(el)!;
    await sheet.updateComplete;
    expect(sheet.open).toBe(true);
    expect(sheet.confirmation?.tender).toEqual(tenderOf[method]);
    expect(inPresented(el, "[data-presented-pay-resend]")).not.toBeNull();
    expect(inPresented(el, "till-pay-equipment")).toBeNull();
    expect(text(inPresented(el, '[role="status"]'))).toBe(t("sale.unconfirmed"));
    if (method === "cash")
      expect(text(inPresented(el, "[data-pay-tendered] dd"))).toBe(money("150.00"));
    else {
      const ref = inPresented(el, 'wt-input[name="externalRef"]') as HTMLElement & {
        value: string;
        disabled: boolean;
      };
      expect(ref.value).toBe("operation-17");
      expect(ref.disabled).toBe(true);
    }
  }

  /** A share taken from the open bill's sheet gets no answer — or, with `out`, is still waiting for
   * one — the sheet is closed, and the bill is then presented: the table is opened again on it. */
  async function partUnconfirmedThenPresented(
    out = false,
    takeBillPayment: Mock = out
      ? vi.fn(() => new Promise<BillPaymentResult>(() => {}))
      : vi.fn().mockRejectedValue(noAnswer()),
  ) {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const { el } = await mountApp(
      onPhone({
        getPartyBills,
        takeBillPayment,
        previewBillPayment: vi.fn().mockResolvedValue({
          ...wholeCard,
          applied: "40.00",
          charged: "40.00",
        }),
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    if (out) expect(takeBillPayment).toHaveBeenCalledOnce();
    else
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
        .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(
      (takeBillPayment.mock.calls.at(-1) as unknown as [string, BillPaymentRequest])[1],
    );
    await closeBillPay(el);
    getPartyBills.mockResolvedValue([placedBill]);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const order = tableOrder(el);
    await showBillFooter(order);
    return { el, order, takeBillPayment, original };
  }

  it("Pay on a bill presented after a share got no answer opens that share, locked on Check again", async () => {
    const { el, order, takeBillPayment, original } = await partUnconfirmedThenPresented();
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());

    await pressPaySheet(el, order);

    expect(presented(el)).toBeNull();
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(location.pathname).toMatch(/\/payment\/pay$/);
    expect(push).toHaveBeenCalledOnce();
    takeBillPayment.mockResolvedValueOnce(
      takenOf(
        { method: "card", entry: "reader", applied: "40.00", tendered: null, change: null },
        { received: "40.00", outstanding: "80.00" },
      ),
    );
    await press(el, "[data-pay-confirm]");
    expect(takeBillPayment.mock.calls.at(-1)![1]).toEqual(original);
    expect(api.collectOrder).not.toHaveBeenCalled();
  });

  it("Pay on a bill presented while a share is still waiting for its answer opens that share, held, and sends nothing", async () => {
    const { el, order, takeBillPayment } = await partUnconfirmedThenPresented(true);
    const sends = takeBillPayment.mock.calls.length;

    await pressPaySheet(el, order);

    expect(presented(el)).toBeNull();
    await vi.waitFor(() => expect(dialog(el)?.confirmationLocked).toBe(true));
    expect(dialog(el)!.busy).toBe(true);
    expect(paymentStart(el)).toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    await press(el, "[data-pay-confirm]");
    expect(takeBillPayment).toHaveBeenCalledTimes(sends);
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();
  });

  it("a share answered while Pay's held sheet is open leaves the form whose Pay items lists the bill's items", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((resolve) => (answer = resolve)),
    );
    const { el, order } = await partUnconfirmedThenPresented(true, takeBillPayment);
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(dialog(el)?.confirmationLocked).toBe(true));

    answer(
      takenOf(
        { method: "card", entry: "reader", applied: "40.00", tendered: null, change: null },
        { received: "40.00", outstanding: "80.00" },
      ),
    );
    await flush(el);
    await vi.waitFor(() => expect(dialog(el)!.confirmationLocked).toBe(false));
    await choosePayWay(el, "items");

    expect(inDialog(el, "[data-items-none]")).toBeNull();
    expect(dialog(el)!.shadowRoot!.querySelectorAll("wt-dish-pick-row").length).toBeGreaterThan(0);
  });

  it.each([
    ["cash", asked.cash],
    ["another card machine", asked.manual],
    ["a card on the reader", { method: "card", readerId: "r2" }],
  ] as const)(
    "%s sent from a presented sheet still open when a bill payment began holding the bill is refused on the sheet",
    async (_name, detail: PresentedPayDetail) => {
      const takeBillPayment = vi.fn(() => new Promise<BillPaymentResult>(() => {}));
      const { el } = await mountApp(
        onPhone({
          getPartyBills: vi.fn().mockResolvedValue([placedBill]),
          takeBillPayment,
          previewBillPayment: vi
            .fn()
            .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" }),
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      emit(order, "bill-pay", { way: "share", lines: [] });
      await flush(el);
      await choosePayWay(el, "share");
      await splitAmong(el, 3);
      await choosePayMethod(el, "card");
      await takeBillPaymentFromDialog(el);
      expect(takeBillPayment).toHaveBeenCalledOnce();

      emit(presented(el)!, "presented-pay", detail);
      await flush(el);
      await presented(el)!.updateComplete;

      expect(
        presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
          "wt-form-actions",
        )!.error,
      ).toBe(t("bill_pay.sending"));
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(api.pay).not.toHaveBeenCalled();
    },
  );

  it("a whole payment from Find a bill stays blocked on the phone and Check again reopens the unanswered share", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(noAnswer());
    const { el } = await mountApp(
      onPhone({
        takeBillPayment,
        previewBillPayment: vi
          .fn()
          .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    await closeBillPay(el);

    const before = takeBillPayment.mock.calls.length;
    const found = await openHeldPayment(el, api);
    expect(found.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(takeBillPayment).toHaveBeenCalledTimes(before);
    await closeBillPay(el);
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.recordSale).not.toHaveBeenCalled();
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await showBillFooter(tableOrder(el));
    await pressPaySheet(el, tableOrder(el));
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
  });

  /** Signs out, signs in as Luis with `permissions` and opens the table again. */
  async function signInAgain(el: TillApp, permissions: string[]) {
    emit(shell(el), "logout");
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
    if (question?.open) await discardUnsavedLeave(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions });
    await flush(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const order = tableOrder(el);
    await showBillFooter(order);
    return order;
  }

  /** Signs in again as Luis, who may take payments, and presses the bill's Pay. */
  async function signInAgainAndReopen(el: TillApp): Promise<void> {
    await pressPaySheet(el, await signInAgain(el, ["payment.take"]));
  }

  async function resend(el: TillApp): Promise<void> {
    inPresented(el, "[data-presented-pay-resend]")!.click();
    await flush(el);
  }

  it.each(["cash", "manual"] as const)(
    "a %s payment with no answer reopens the sheet locked on it, and its action sends it again; answered, the document choice shows",
    async (method) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(invoiceOf("120.00", "F2"));
      const { el, order } = await sentWithNoAnswer(method, send);

      expect(order.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
      await expectLockedOn(el, method);
      await resend(el);

      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[0]).toEqual([
        "wo-4",
        tenderOf[method],
        undefined,
        expect.objectContaining({ billId: "wo-4" }),
        null,
      ]);
      expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
      expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
      expect(presented(el)).toBeNull();
      expect(documentChoice(el)).not.toBeNull();
    },
  );

  it("Pay reopens the locked sheet on a payment sent before payments paused for the time", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentWith(SECOND_READER));
      const { el } = await mountApp(
        onPhone({
          getPartyBills: vi.fn().mockResolvedValue([placedBill]),
          collectOrder: vi.fn().mockRejectedValue(noAnswer()),
          getDeviceEquipment,
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      emit(presented(el)!, "presented-pay", asked.cash);
      await flush(el);
      expect(presented(el)).toBeNull();
      getDeviceEquipment.mockResolvedValue({
        ...equipmentWith(SECOND_READER),
        notices: [CLOCK_WAITING],
      });
      vi.advanceTimersByTime(15_000);
      await flush(el);
      expect((el as unknown as { staffNotices: unknown[] }).staffNotices).toContainEqual(
        CLOCK_WAITING,
      );

      await pressPaySheet(el, order);

      expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).toBeNull();
      await expectLockedOn(el, "cash");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a resend with no answer keeps the sheet open and locked on the same payment", async () => {
    const send = vi.fn().mockRejectedValue(noAnswer());
    const { el } = await sentWithNoAnswer("cash", send);
    await resend(el);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    await expectLockedOn(el, "cash");
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
  });

  it("a resend refused as not recorded frees the bill: the sheet then opens unlocked", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce({ code: "draft.out_of_date" });
    const { el, order } = await sentWithNoAnswer("cash", send);
    await resend(el);
    await closePresentedPay(el);
    await pressPaySheet(el, order);
    await presented(el)!.updateComplete;

    expect(presented(el)!.confirmation).toBeUndefined();
    expect(inPresented(el, "[data-presented-pay-resend]")).toBeNull();
    expect(inPresented(el, "[data-quiet-pay-card]")).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["cash", "sale.disk_full"],
    ["manual", "sale.disk_full_manual_card"],
  ] as const)(
    "a %s resend refused for a full disk says so on the sheet in that tender's words",
    async (method, key) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(noAnswer())
        .mockRejectedValueOnce({ code: "storage.disk_full", status: 507 });
      const { el } = await sentWithNoAnswer(method, send);
      await resend(el);
      await presented(el)!.updateComplete;

      expect(send).toHaveBeenCalledTimes(2);
      expect(
        presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
          "wt-form-actions",
        )!.error,
      ).toBe(t(key));
    },
  );

  it("a hand-keyed card resend refused by a box handing over stays locked as unconfirmed without reporting a terminal charge", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce({ code: "handover.stepping_down", status: 503 });
    const { el } = await sentWithNoAnswer("manual", send);
    await resend(el);
    await presented(el)!.updateComplete;

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    const error = presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      "wt-form-actions",
    )!.error;
    expect(error ?? "").not.toContain(t("sale.chain_handed_over_manual_card"));
    expect(error ?? "").not.toContain(codeMessage("handover.stepping_down"));
    await expectLockedOn(el, "manual");
  });

  it.each(["cash", "manual"] as const)(
    "a %s resend the till refuses itself while no box answers stays locked as unconfirmed, and goes out with the same id once one answers",
    async (method) => {
      let answering = true;
      const router = new ServerRouter({
        origin: "https://deli.test",
        fetchImpl: async () => {
          if (!answering) throw noAnswer();
          return Response.json({ acceptingSales: true, term: 1 });
        },
      });
      await router.probeNow();
      const posted: string[] = [];
      const wire: typeof fetch = async (_url, options) => {
        if (options?.method === "GET") return Response.json(balanceOf({ status: "placed" }));
        posted.push(String(options?.body));
        if (posted.length === 1) {
          answering = false;
          await router.probeNow();
          throw noAnswer();
        }
        return Response.json({ outcome: "settled", invoice: invoiceOf("120.00", "F2") });
      };
      const client = new RealTillApi("", withServerTarget(wire, router));
      const send = vi.fn(client.collectOrder.bind(client));
      const { el } = await sentWithNoAnswer(method, send);
      await resend(el);

      await expect(send.mock.results[1]!.value).rejects.toMatchObject({
        code: "server.waiting_sales",
        status: 503,
      });
      expect(posted).toHaveLength(1);
      const error = presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-form-actions",
      )!.error;
      expect(error ?? "").toBe("");
      await expectLockedOn(el, method);

      answering = true;
      await router.probeNow();
      await resend(el);
      expect(posted).toHaveLength(2);
      expect(JSON.parse(posted[1]!).submissionId).toBe(JSON.parse(posted[0]!).submissionId);
    },
  );

  it("a part payment of the bill is refused as unconfirmed", async () => {
    const send = vi.fn().mockRejectedValue(noAnswer());
    const { el, order } = await sentWithNoAnswer("cash", send);
    await closePresentedPay(el);
    emit(order, "bill-pay", { way: "contribution", lines: [], amount: "30.00" });
    await flush(el);

    expect(dialog(el)).toBeNull();
    expect(api.previewBillPayment).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
    expect(appText(el)).toContain(t("sale.unconfirmed"));
  });

  it.each(["cash", "manual"] as const)(
    "a %s payment with no answer stays locked after signing out and in as another person",
    async (method) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(invoiceOf("120.00", "F2"));
      const { el } = await sentWithNoAnswer(method, send);
      await closePresentedPay(el);

      await signInAgainAndReopen(el);

      await expectLockedOn(el, method);
      await resend(el);
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
      expect(documentChoice(el)).not.toBeNull();
    },
  );
  it.each(["cash", "manual"] as const)(
    "a %s payment with no answer shows its warning, without Pay or a resend, to another person who may not take payments",
    async (method) => {
      const send = vi.fn().mockRejectedValue(noAnswer());
      const { el } = await sentWithNoAnswer(method, send);
      await closePresentedPay(el);

      const order = await signInAgain(el, []);

      const tender = order.shadowRoot!.querySelector("till-tender-pay");
      await expect
        .poll(() => tender?.shadowRoot?.querySelector('[role="status"]') ?? null)
        .not.toBeNull();
      expect(text(tender!.shadowRoot!.querySelector('[role="status"]'))).toBe(
        t("sale.unconfirmed"),
      );
      expect(text(tender!.shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(tender!.shadowRoot!.querySelector(".confirm")).toBeNull();
      expect(inOrder(order, "[data-pay-sheet]")).toBeNull();
      expect(presented(el)).toBeNull();
      expect(send).toHaveBeenCalledOnce();
    },
  );

  it("a resend carries the original request after another person's draft has changed the bill", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValueOnce(invoiceOf("120.00", "F2"));
    const { el } = await sentWithNoAnswer("cash", send);
    const original = structuredClone(send.mock.calls[0]);
    expect(original[3]).toEqual({
      billId: "wo-4",
      editorVersion: 0,
      draftId: null,
      draftRevision: null,
    });
    await closePresentedPay(el);
    drafts.drafts.push({
      id: "draft-luis",
      partyId: "v1",
      billId: "wo-4",
      ownerId: "p2",
      ownerName: "Luis",
      revision: 3,
      takenOverFrom: null,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          id: "draft-line-1",
          sourceLineId: null,
          source: null,
          menuItemId: "menu-item-cafe-0",
          variantId: null,
          menuVersionId: null,
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          makeAt: "switched-off",
          noMerge: false,
          unavailable: false,
        },
      ],
    });

    await signInAgainAndReopen(el);
    await expectLockedOn(el, "cash");
    await resend(el);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(original);
    expect(documentChoice(el)).not.toBeNull();
  });
});

describe("till-app: a pick from the presented bill's sheet", () => {
  function readers(chosen: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", chosen, [SECOND_READER, THIRD_READER]),
      ],
    };
  }

  const row = devicesOf;
  const take = (el: TillApp) =>
    presented(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-quiet-pay-card]",
    )!;

  async function note(el: TillApp): Promise<Element | null> {
    await presented(el)!.updateComplete;
    await row(el).updateComplete;
    return row(el).shadowRoot!.querySelector('[data-pay-note="card_terminal"]');
  }

  async function pickReader(el: TillApp, label: string): Promise<void> {
    await openDeviceSheet(el);
    const combobox = row(el).shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith(label),
    );
    if (!option) throw new Error(`no option ${label}`);
    await userEvent.click(option);
    await flush(el);
  }

  async function presentedSheet(setDeviceEquipment: unknown) {
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(readers(SECOND_READER)),
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
        setDeviceEquipment,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    return { el, order };
  }

  it("a reader pick is saved once, holds Take until answered, and Take then names it", async () => {
    let answer!: () => void;
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>((resolve) => (answer = () => resolve(readers(THIRD_READER)))),
    );
    const { el, order } = await presentedSheet(setDeviceEquipment);

    await pickReader(el, "Lector 3");
    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(setDeviceEquipment.mock.calls[0]).toEqual([
      { role: "card_terminal", selection: { id: READER_ID }, via: "list", takeOver: false },
      expect.anything(),
    ]);
    expect(text(await note(el))).toBe(t("pay_equipment.saving"));
    expect(take(el).disabled).toBe(true);

    vi.mocked(api.getDeviceEquipment).mockResolvedValue(readers(THIRD_READER));
    answer();
    await flush(el);
    expect(await note(el)).toBeNull();
    expect(take(el).disabled).toBe(false);
    expect(
      row(el).shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="cardReaderId"]')!.value,
    ).toBe(READER_ID);
    expect(await rowSummary(el)).toContain("Lector 3");

    await closePresentedPay(el);
    await pressPaySheet(el, order);
    expect(await note(el)).toBeNull();
    expect(await rowSummary(el)).toContain("Lector 3");
  });

  it("a refused pick says why under its field, and the reopened sheet does not", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "reader.payment_in_progress", status: 409 });
    const { el, order } = await presentedSheet(setDeviceEquipment);

    await pickReader(el, "Lector 3");
    await row(el).updateComplete;
    const field = () =>
      row(el).shadowRoot!.querySelector<WtCombobox & { error: string }>(
        'wt-combobox[name="cardReaderId"]',
      )!;
    expect(field().error).toBe(codeMessage("reader.payment_in_progress"));

    await closePresentedPay(el);
    await pressPaySheet(el, order);
    await openDeviceSheet(el);
    expect(field().error).toBe("");
  });

  it("an open bill's sheet opened after a pick from the presented sheet is not held", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(readers(THIRD_READER));
    const { el, order } = await presentedSheet(setDeviceEquipment);
    await pickReader(el, "Lector 3");
    await closePresentedPay(el);

    emit(order, "bill-pay", { way: "whole", lines: [] });
    await flush(el);
    await skipGuestBill(el);

    expect(dialog(el)).not.toBeNull();
    expect(dialog(el)!.equipmentSaving).toBeNull();
    expect(dialog(el)!.equipmentBusy).toBe(false);
    expect(paymentStart(el)!.disabled).toBe(false);
  });
});

describe("collecting a presented counter bill directly from Find a bill", () => {
  const presentedCounter = billRow({
    workingOrderId: "wo-presented",
    orderStatus: "placed",
    partyId: null,
    collectionStatus: null,
    state: "unpaid",
    total: "9.90",
    paid: "0.00",
    stillOwed: "9.90",
  });
  const findDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-dialog");
  const inFind = (el: TillApp, selector: string) =>
    findDialog(el)?.shadowRoot!.querySelector<HTMLElement>(selector) ?? null;
  const stage = (el: TillApp) => (el as unknown as { stage: string }).stage;
  const noCounterTill = {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
  };
  const tableStartTill = {
    getDeviceZones: vi.fn().mockResolvedValue({
      ...deviceZonesFixture(["bar"], ["z1"]),
      startingZoneId: "z1",
    }),
  };

  async function collectExact(el: TillApp) {
    inFind(el, "[data-pay]")!.click();
    await expect.poll(() => dialog(el)?.busy).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
    await chooseCash(dialog(el)!, t("bill_pay.cash_exact"));
    await expect.poll(() => cashFoot(dialog(el)!).disabled).toBe(false);
    await takeBillPaymentFromDialog(el);
  }

  async function openRow(
    row: BillRow,
    device: Record<string, unknown>,
    overrides: Record<string, unknown> = {},
    fromCounter?: string,
  ) {
    const { el } = await mountApp({
      ...device,
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([row])),
      getFindBill: vi.fn().mockResolvedValue(row),
      retrievePlacedOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
      retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
      getTabLines: vi.fn().mockRejectedValue({ code: "tab.not_open" }),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: row.workingOrderId,
          status: "placed",
          total: row.total,
          outstanding: row.stillOwed,
        }),
      ),
      previewBillPayment: vi.fn().mockResolvedValue(cashPreview("9.90", "0.00")),
      takeBillPayment: vi.fn().mockResolvedValue(
        takenOf(
          { kind: "share", shareOf: 1, applied: "9.90", tendered: "9.90" },
          {
            workingOrderId: row.workingOrderId,
            total: "9.90",
            received: "9.90",
            outstanding: "0.00",
            status: "settled",
          },
          saleOf("9.90"),
        ),
      ),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "job-1", canRetry: false }),
      getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
      ...overrides,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(stage(el)).toBe("order");
    if (fromCounter !== undefined) {
      expect(floor(el).checkVisibility()).toBe(true);
      emit(shell(el), "counter-zone-selected", { zoneId: fromCounter, counterFloor: true });
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-counter-screen")?.selectedServiceZoneId).toBe(
        fromCounter,
      );
    }
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    await flush(el);
    return el;
  }

  const devices = [
    ["a handheld on Floor with a permitted Counter", onFloorWithCounter()],
    ["a till with no counter zones", noCounterTill],
  ] as const;

  const wideFloorHome = { getDeviceZones: onFloorWithCounter().getDeviceZones };
  it.each([
    ...devices.map(([label, device]) => [label, device, undefined] as const),
    ["a handheld opening Find a bill from Counter with Floor home", onFloorWithCounter(), "z1"],
    ["a wide till opening Find a bill from Counter with Floor home", wideFloorHome, "z1"],
  ] as const)(
    "on %s, it opens Find a bill's collecting dialog on what it owes, reads no order into the basket, and cash collects it once",
    async (_, device, fromCounter) => {
      const row =
        device === wideFloorHome
          ? { ...presentedCounter, collectionStatus: "waiting_for_payment" as const }
          : presentedCounter;
      const el = await openRow(row, device, {}, fromCounter);
      await vi.waitFor(() => expect(inFind(el, "[data-pay]")).not.toBeNull());
      expect(text(findDialog(el)!.shadowRoot!.querySelector("strong"))).toContain(money("9.90"));
      expect(el.shadowRoot!.querySelector("till-find-bill-screen")!.checkVisibility()).toBe(true);
      expect(api.retrievePlacedOrder).not.toHaveBeenCalled();
      expect(api.retrieveWorkingOrder).not.toHaveBeenCalled();
      expect(api.getTabLines).not.toHaveBeenCalled();
      expect(stage(el)).toBe("order");

      await collectExact(el);
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(api.takeBillPayment).toHaveBeenCalledTimes(1);
      expect(vi.mocked(api.takeBillPayment).mock.calls[0]!.slice(0, 2)).toEqual([
        "wo-presented",
        expect.objectContaining({
          method: "cash",
          kind: "share",
          shareOf: 1,
          applied: "9.90",
          tendered: "9.90",
        }),
      ]);
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.retrievePlacedOrder).not.toHaveBeenCalled();
      expect(api.getTabLines).not.toHaveBeenCalled();
      expect(stage(el)).toBe("order");
      await closeDocuments(el);
      await expect.poll(() => documentChoice(el)).toBeNull();
      expect(floor(el)?.checkVisibility()).toBe(true);
    },
  );

  it.each([
    ...devices,
    ["a till with counter zones whose starting zone is a table zone", tableStartTill],
    ["a till with counter zones", {}],
  ] as const)("on %s, browser Back from Bills goes home", async (name, device) => {
    const { el } = await mountApp({
      ...device,
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([])),
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    const app = el as unknown as { activeTabKey?: string; drill?: { kind: string } };
    // Away from home first, so the check after Back shows that Back moved the till there.
    if (device === tableStartTill) {
      app.activeTabKey = "counter";
      await flush(el);
    }
    emit(shell(el), "find-bill");
    await flush(el);
    expect(app.drill?.kind).toBe("find-bill");
    const toCounter = name === "a till with counter zones";
    history.back();
    await expect.poll(() => app.drill).toBeUndefined();
    await expect.poll(() => app.activeTabKey).toBe(toCounter ? "counter" : "floor");
  });

  const screens = ["show-station", "show-expo", "show-schedule"] as CapabilityFlag[];
  const onTill = (capabilities: CapabilityFlag[]) => ({
    getTill: vi
      .fn()
      .mockResolvedValue({ ...till, capabilities: [...till.capabilities, ...capabilities] }),
  });
  it.each([
    ["a handheld", "show-schedule", "till-schedule-screen"],
    ["a handheld", "show-station", "till-station-screen"],
    ["a handheld", "show-expo", "till-pass-screen"],
    ["a till with no counter zones", "show-schedule", "till-schedule-screen"],
    ["a till with no counter zones", "show-expo", "till-pass-screen"],
    ["a till with counter zones", "show-schedule", "till-schedule-screen"],
    ["a till with counter zones", "show-expo", "till-pass-screen"],
    [
      "a till with counter zones whose starting zone is a table zone",
      "show-schedule",
      "till-schedule-screen",
    ],
    [
      "a till with counter zones whose starting zone is a table zone",
      "show-expo",
      "till-pass-screen",
    ],
  ] as const)("on %s, %s's back button names where it goes", async (name, open, tag) => {
    const device =
      name === "a handheld"
        ? onPhone({}, { capabilities: [...phoneCapabilities, ...screens] })
        : name === "a till with no counter zones"
          ? { ...noCounterTill, ...onTill(screens) }
          : name === "a till with counter zones"
            ? onTill(screens)
            : { ...tableStartTill, ...onTill(screens) };
    const { el } = await mountApp({
      ...device,
      ...(open === "show-station" || open === "show-expo"
        ? {
            getDeviceIdentity: vi.fn().mockResolvedValue({
              deviceId: "d1",
              name: "Device",
              formFactor: "pos",
              kitchenScreens: [
                {
                  kind: open === "show-station" ? "station" : "pass",
                  available: true,
                  stations: [],
                  zones: null,
                },
              ],
            }),
          }
        : {}),
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(shell(el), open);
    await flush(el);
    const back = el.shadowRoot!.querySelector(tag)!.shadowRoot!.querySelector("wt-top-bar")!;
    const toCounter = name === "a till with counter zones";
    if (open !== "show-schedule") {
      const label = back.shadowRoot!.querySelector('[part="back-label"]');
      expect(text(label)).toBe(toCounter ? "Counter" : "Tables");
      await expect
        .element(
          page.elementLocator(back).getByRole("button", {
            name: toCounter ? "Back to counter" : "Back to Tables",
            exact: true,
          }),
        )
        .toBeVisible();
    } else {
      await expect
        .element(
          page.elementLocator(back).getByRole("button", {
            name: toCounter ? "Back to counter" : "Back",
            exact: true,
          }),
        )
        .toBeVisible();
    }
  });

  it("on a till with counter zones, it loads into the counter as before, with no collecting dialog", async () => {
    const el = await openRow(presentedCounter, {});
    await vi.waitFor(() => expect(api.retrievePlacedOrder).toHaveBeenCalledTimes(1));
    await flush(el);
    expect(findDialog(el)).toBeNull();
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it.each([
    ["device.cash_not_allowed", "en"],
    ["device.cash_not_allowed", "es"],
    ["device.forbidden_action", "en"],
    ["device.forbidden_action", "es"],
  ] as const)(
    "a collection refused with %s says so in its own words (%s)",
    async (code, locale) => {
      setLocale(locale);
      const el = await openRow(presentedCounter, onPhone(), {
        takeBillPayment: vi.fn().mockRejectedValue({ code, action: "hand-keyed-card-payment" }),
      });
      await vi.waitFor(() => expect(inFind(el, "[data-pay]")).not.toBeNull());
      await collectExact(el);
      await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledTimes(1));
      await flush(el);
      const pay = dialog(el)!;
      await vi.waitFor(() => expect(pay.refusal).not.toBeNull());
      const shown = refusalText(pay.refusal!);
      expect(shown).toBe(codeMessage(code));
      expect(shown).not.toBe(t("sale.error"));
    },
  );
});
