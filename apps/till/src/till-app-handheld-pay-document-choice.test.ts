import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import { pressBack, pageEntry, settledAt } from "../test/window-back.js";
import { receiptLine, appRefusal } from "../test/order-refusal.js";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { mountWidget } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type { AllocationPreview, TillSaleResult } from "./api/payments-api.js";
import type { TillProduct } from "./api/menu-api.js";
import type { PresentedPayDetail, TillPresentedPayDialog } from "./widgets/presented-pay-dialog.js";
import { billOptions, billRow, listPage, transactionRow } from "../test/find-bill-fixtures.js";
import {
  balanceOf,
  bill120,
  billOf,
  cash,
  dialog,
  floor,
  emit,
  equipmentWith,
  SECOND_READER,
  lock,
  heldTable,
  money,
  paymentOf,
  shell,
  tableOrder,
  flush,
  inDialog,
  choosePayMethod,
  choosePayWay,
  invoiceOf as saleOf,
  openDialog,
  openTable,
  press,
  takeBillPaymentFromDialog,
  stubApi,
  takenOf,
  text,
  type,
  splitAmong,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import { payFoundTableBill, takeCash } from "../test/cash-pay.js";
import { openPartyMenu } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import {
  invoiceOf,
  wholeCard,
  phoneCapabilities,
  drawerEquipment,
  onPhone,
  openPhoneTable,
  nextGuestLabel,
  inOrder,
  pressPaySheet,
  ticketView,
  documentChoice,
  documentsBack,
  closeDocuments,
  finishFromTable,
  api,
  mountApp,
  setApi,
} from "../test/handheld-pay-app.js";
import { spanishGuestName } from "../test/i18n/till-app-text.js";

describe("the document choice on a handheld", () => {
  const share: AllocationPreview = { ...wholeCard, applied: "40.00", charged: "40.00" };
  const simplified = () => invoiceOf("120.00", "F2");
  const full = () => invoiceOf("120.00", "F1");
  const inChoice = (el: TillApp, selector: string) =>
    documentChoice(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
  async function openDelivery(el: TillApp): Promise<void> {
    await vi.waitFor(() => expect(inChoice(el, "[data-paid-delivery]")).not.toBeNull());
    inChoice(el, "[data-paid-delivery]")!.click();
    await flush(el);
  }

  const sharePaid = (n: number) =>
    paymentOf({
      id: `pay-${n}`,
      receivedAt: `2026-09-30T20:0${n}:00.000Z`,
      submissionId: `sub-${n}`,
      method: "card",
      entry: "reader",
      applied: "40.00",
      tendered: null,
      change: null,
    });
  const shareOf = (outstanding: string, invoice?: TillSaleResult) =>
    takenOf(
      { method: "card", entry: "reader", applied: "40.00", tip: "0.00", change: null },
      {
        total: "120.00",
        received: (120 - Number(outstanding)).toFixed(2),
        outstanding,
        ...(outstanding === "0.00"
          ? { status: "settled" as const, payments: [1, 2, 3].map(sharePaid) }
          : {}),
      },
      invoice,
    );
  const printed = { status: "done" as const, jobId: "job-1", canRetry: false };

  /** Three equal shares paid in turn from the phone, the third answered with `invoice`. */
  async function threeShares(
    invoice: TillSaleResult,
    overrides: Record<string, unknown> = {},
    tillOver: Record<string, unknown> = {},
    cashTendered?: string,
  ) {
    const stubs = onPhone(
      {
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi
          .fn()
          .mockResolvedValueOnce(shareOf("80.00"))
          .mockResolvedValueOnce(shareOf("40.00"))
          .mockResolvedValueOnce(shareOf("0.00", invoice)),
        getReceiptPrintStatus: vi.fn().mockResolvedValue(printed),
        getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
        printReceipt: vi.fn().mockResolvedValue(undefined),
        retryReceipt: vi.fn().mockResolvedValue({ jobId: "job-2" }),
        finishTable: vi.fn().mockResolvedValue(undefined),
        ...overrides,
      },
      tillOver,
    );
    setApi(stubApi(stubs));
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    for (const next of [2, 3]) {
      await takeBillPaymentFromDialog(el);
      await vi.waitFor(() =>
        expect(text(inDialog(el, "[data-pay-next]"))).toBe(
          nextGuestLabel(`Guest ${next}`, money("40.00")),
        ),
      );
      await press(el, "[data-pay-next]");
    }
    if (cashTendered !== undefined) {
      await choosePayMethod(el, "cash");
      await type(el, "tendered", cashTendered);
    }
    await takeBillPaymentFromDialog(el);
    await flush(el);
    return { el };
  }

  function expectShares(el: TillApp, last: string) {
    const screen = inChoice(el, "till-paid-screen")!;
    expect(screen.shadowRoot!.textContent).toContain(money("120.00"));
    expect([...screen.querySelectorAll("[data-history]")]).toMatchObject(
      ["Card", "Card", last].map((label) => ({ label, value: money("40.00") })),
    );
  }

  it("the third share's answer with a simplified invoice shows the document choice with its three payments", async () => {
    const { el } = await threeShares(simplified());

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expectShares(el, "Card");
    expect(ticketView(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(location.pathname).toMatch(/\/bill\/wo-4\/payment\/receipt$/);
    expect(vi.mocked(api.takeBillPayment)).toHaveBeenCalledTimes(3);
    expect(documentChoice(el)!.result.total).toBe("120.00");
    expect(documentChoice(el)!.originalReceiptPrint).toEqual(printed);
    expect(vi.mocked(api.getReceiptPrintStatus)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.getReceiptPrintStatus)).toHaveBeenCalledWith("wo-4");
    expect(vi.mocked(api.getInvoiceDeliveries)).not.toHaveBeenCalled();
    expect(vi.mocked(api.finishTable)).not.toHaveBeenCalled();
  });

  it("a final cash share shows only its own change beside the document choice", async () => {
    const cashShare = paymentOf({
      id: "pay-3",
      receivedAt: "2026-09-30T20:03:00.000Z",
      submissionId: "sub-3",
      method: "cash",
      entry: null,
      applied: "40.00",
      tendered: "50.00",
      change: "10.00",
    });
    const { el } = await threeShares(
      simplified(),
      {
        previewBillPayment: vi.fn<TillApi["previewBillPayment"]>(async (_id, request) =>
          request.method === "cash" ? cash("40.00", "10.00") : share,
        ),
        takeBillPayment: vi
          .fn()
          .mockResolvedValueOnce(shareOf("80.00"))
          .mockResolvedValueOnce(shareOf("40.00"))
          .mockResolvedValueOnce(
            takenOf(
              { method: "cash", entry: null, applied: "40.00", tendered: "50.00", change: "10.00" },
              {
                total: "120.00",
                received: "120.00",
                outstanding: "0.00",
                status: "settled",
                payments: [cashShare, sharePaid(2), sharePaid(1)],
              },
              {
                ...simplified(),
                tender: { method: "card", charged: "40.00", tip: "0.00", reference: null },
                payments: [
                  { method: "card", amount: "40.00", tip: "0.00", reference: null, refunds: [] },
                  { method: "card", amount: "40.00", tip: "0.00", reference: null, refunds: [] },
                  {
                    method: "cash",
                    amount: "40.00",
                    tip: "0.00",
                    tendered: "50.00",
                    change: "10.00",
                    refunds: [],
                  },
                ],
              },
            ),
          ),
      },
      {},
      "50",
    );

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    await documentChoice(el)!.updateComplete;
    expectShares(el, "Cash");
    expect(text(inChoice(el, "[data-settlement-change]"))).toContain(
      `${t("label.change")} ${money("10.00")}`,
    );
  });

  it("the explicit original-print action prints once and reads its status again", async () => {
    const { el } = await threeShares(simplified(), {
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    });
    await openDelivery(el);
    await vi.waitFor(() => expect(inChoice(el, '[data-test="print-receipt"]')).not.toBeNull());

    inChoice(el, '[data-test="print-receipt"]')!.click();
    await flush(el);

    expect(vi.mocked(api.printReceipt)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.printReceipt)).toHaveBeenCalledWith("wo-4");
    expect(vi.mocked(api.getReceiptPrintStatus)).toHaveBeenCalledTimes(2);
    expect(documentChoice(el)!.originalReceiptAvailable).toBe(false);
  });

  it("Back from table Paid delivery returns to Paid, then the bill", async () => {
    const { el } = await threeShares(simplified(), {
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    });
    const paid = await pageEntry(/\/payment\/receipt$/);
    await openDelivery(el);
    await expect.poll(() => inChoice(el, '[data-test="print-receipt"]')).not.toBeNull();
    await settledAt(paid.index + 1, paid.pathname + "/window/1");
    await pressBack(el);
    await settledAt(paid.index, paid.pathname);
    await expect.poll(() => inChoice(el, "[data-paid-delivery]")).not.toBeNull();
    await pressBack(el);
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/table/t4/bill/wo-4");
    await expect.poll(() => documentChoice(el)).toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-4");
  });

  it("a ticket that failed to print is retried from the document choice", async () => {
    const { el } = await threeShares(simplified(), {
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "failed", jobId: "job-1", canRetry: true }),
    });
    await openDelivery(el);
    await vi.waitFor(() => expect(inChoice(el, '[data-test="retry-receipt"]')).not.toBeNull());

    inChoice(el, '[data-test="retry-receipt"]')!.click();
    await flush(el);

    expect(vi.mocked(api.retryReceipt)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.retryReceipt)).toHaveBeenCalledWith("wo-4");
    expect(vi.mocked(api.printReceipt)).not.toHaveBeenCalled();
  });

  it("a device that may not print is offered neither an original, retry nor copy", async () => {
    const { el } = await threeShares(
      simplified(),
      {
        getReceiptPrintStatus: vi
          .fn()
          .mockResolvedValue({ status: "failed", jobId: "job-1", canRetry: true }),
      },
      { capabilities: phoneCapabilities.filter((flag) => flag !== "print-receipt") },
    );
    await vi.waitFor(() => expect(documentChoice(el)?.originalReceiptPrint).not.toBeNull());
    expect(documentChoice(el)!.canPrintReceipt).toBe(false);
    expect(inChoice(el, "[data-paid-delivery]")).toBeNull();
    expect(inChoice(el, '[data-test="print-receipt"]')).toBeNull();
    expect(inChoice(el, '[data-test="retry-receipt"]')).toBeNull();
    expect(inChoice(el, '[data-test="reprint"]')).toBeNull();
  });

  it.each([new TypeError("Failed to fetch"), { code: "server.waiting_sales", status: 503 }])(
    "shows one outage when Paid loses the box after the third share (%#)",
    async (offline) => {
      const invoice = simplified();
      const { el } = await threeShares(invoice, {
        takeBillPayment: vi
          .fn()
          .mockResolvedValueOnce(shareOf("80.00"))
          .mockResolvedValueOnce(shareOf("40.00"))
          .mockImplementationOnce(async () => {
            vi.mocked(api.getPartyBills).mockRejectedValue(offline);
            return shareOf("0.00", invoice);
          }),
        getReceiptPrintStatus: vi.fn().mockRejectedValueOnce(offline).mockResolvedValue(printed),
        requestEmailDelivery: vi.fn(),
        retryEmailDelivery: vi.fn(),
        getReceiptEmailDeliveries: vi.fn().mockResolvedValue(null),
      });
      await expect.poll(() => documentChoice(el)?.originalReceiptReadFailed).toBe(true);
      await expect.poll(() => documentChoice(el)?.paidTable?.retry).toBeDefined();
      const panels = documentChoice(el)!.shadowRoot!.querySelectorAll("[data-first-read-failed]");
      expect(Array.from(panels, (panel) => panel.textContent?.trim())).toHaveLength(1);
      expect(panels[0]?.getAttribute("data-stage")).toBe("unreachable");
      expect(panels[0]?.textContent).toContain(t("server.none_answering"));
      vi.mocked(api.getPartyBills).mockResolvedValue([billOf({ status: "placed" })]);
      inChoice(el, "[data-first-read-retry]")!.click();
      await expect.poll(() => documentChoice(el)?.originalReceiptPrint).toEqual(printed);
      await expect
        .poll(() => documentChoice(el)?.paidTable)
        .toMatchObject({ checking: false, retry: undefined });
      expect(inChoice(el, "[data-first-read-failed]")).toBeNull();
      expect(api.takeBillPayment).toHaveBeenCalledTimes(3);
      expect(api.printReceipt).not.toHaveBeenCalled();
      expect(api.retryReceipt).not.toHaveBeenCalled();
      expect(api.requestEmailDelivery).not.toHaveBeenCalled();
      expect(api.retryEmailDelivery).not.toHaveBeenCalled();
    },
  );

  it.each([
    [new TypeError("Failed to fetch"), "server.none_answering"],
    [new DOMException("Timed out", "AbortError"), "paid.receipt_read_failed"],
  ] as const)(
    "a failed ticket read is checked again from the document choice (%#)",
    async (failure, key) => {
      const getReceiptPrintStatus = vi
        .fn()
        .mockRejectedValueOnce(failure)
        .mockResolvedValue(printed);
      const { el } = await threeShares(simplified(), {
        getReceiptPrintStatus,
        getReceiptEmailDeliveries: vi.fn().mockResolvedValue(null),
      });
      await vi.waitFor(() => expect(documentChoice(el)?.originalReceiptReadFailed).toBe(true));
      expect(text(inChoice(el, "[data-paid-delivery]"))).toBe(t("paid.open_delivery"));
      expect(text(inChoice(el, '.paid-receipt [role="alert"]'))).toContain(t(key));
      await openDelivery(el);
      expect(text(inChoice(el, '[data-test="original-delivery"]'))).toContain(
        t("invoice.print_status_failed"),
      );

      const retry = inChoice(el, '[data-test="original-delivery"] [data-first-read-retry]')!;
      retry.focus();
      expect(retry.matches(":focus-within")).toBe(true);
      retry.click();
      await flush(el);
      await expect.poll(() => inChoice(el, "wt-top-bar")?.matches(":focus-within")).toBe(true);

      expect(getReceiptPrintStatus).toHaveBeenCalledTimes(2);
      expect(documentChoice(el)!.originalReceiptReadFailed).toBe(false);
      expect(text(inChoice(el, '[data-test="original-delivery"]'))).toContain(
        t("invoice.print_done"),
      );
    },
  );

  it("on a handheld, the printed receipt is plain on Paid and Find a bill prints its copy", async () => {
    const receipt = simplified();
    const row = transactionRow({
      saleId: "sale-paid",
      transactionId: "sale-paid",
      workingOrderId: "wo-4",
      invoiceNumber: receipt.invoiceNumber,
      type: "sale",
    });
    const { el } = await threeShares(receipt, {
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([])),
      listTransactions: vi.fn().mockResolvedValue(listPage([row])),
      getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
      reprintTransaction: vi.fn().mockResolvedValue(undefined),
    });
    expect(inChoice(el, "[data-paid-delivery]")).toBeNull();
    await userEvent.click(documentsBack(el));
    await expect.poll(() => documentChoice(el)).toBeNull();
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", { row });
    await flush(el);
    const ticket = ticketView(el)!;
    const ticketAction = (action: string) =>
      ticket.shadowRoot!.querySelector<HTMLElement>(`[data-test="${action}"]`)!;
    await userEvent.click(ticketAction("reprint"));
    await flush(el);
    await userEvent.click(ticket.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!);
    await flush(el);

    expect(api.getTransactionReceipt).toHaveBeenCalledWith("sale-paid", expect.any(Object));
    expect(api.reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-paid", undefined, "p1");
  });

  it("Finish table finishes the table once", async () => {
    const { el } = await threeShares(simplified());
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());

    await finishFromTable(el);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.finishTable).mock.calls[0]![0]).toBe("v1");
  });

  it.each(["button", "browser"] as const)(
    "%s Back returns to the table's order without a new history entry",
    async (back) => {
      const { el } = await threeShares(simplified());
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      const reads = vi.mocked(api.getPartyBills).mock.calls.length;
      const push = vi.spyOn(history, "pushState");
      const replace = vi.spyOn(history, "replaceState");
      const go = vi.spyOn(history, "go");
      try {
        if (back === "button") documentsBack(el).click();
        else history.back();
        await flush(el);

        await expect.poll(() => documentChoice(el)).toBeNull();
        await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4$/);
        expect(tableOrder(el)).not.toBeNull();
        expect(tableOrder(el).checkVisibility()).toBe(true);
        expect(vi.mocked(api.getPartyBills).mock.calls.length).toBe(reads + 1);
        expect(push).not.toHaveBeenCalled();
        expect(replace).not.toHaveBeenCalled();
        expect(go).toHaveBeenCalledExactlyOnceWith(back === "button" ? -5 : -4);
        expect(vi.mocked(api.finishTable)).not.toHaveBeenCalled();
      } finally {
        push.mockRestore();
        replace.mockRestore();
        go.mockRestore();
      }
    },
  );

  it("after Back, Finish table refused because another bill still owes shows the table's refusal", async () => {
    const { el } = await threeShares(simplified(), {
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
    });
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;

    await finishFromTable(el);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
    expect(documentChoice(el)).toBeNull();
    expect(tableOrder(el).checkVisibility()).toBe(true);
    const refusal = inOrder(tableOrder(el), "[data-finish-refusal]");
    expect(refusal).not.toBeNull();
    expect(refusal!.checkVisibility()).toBe(true);
    expect(text(refusal!.querySelector("span"))).toBe(codeMessage("party.bill_outstanding"));
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  });

  it.each([
    ["holds money", { code: "bill.payments_received" }],
    ["changed elsewhere", { code: "draft.out_of_date" }],
    ["taken over", { code: "draft.taken_over" }],
    ["not permitted", { code: "authorization.not_permitted" }],
    ["unanswered", new TypeError("Failed to fetch")],
  ] as const)(
    "after Back, Finish table refused (%s) says so where it can be seen",
    async (_, refusal) => {
      const { el } = await threeShares(simplified(), {
        finishTable: vi.fn().mockRejectedValue(refusal),
      });
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());

      await finishFromTable(el);

      const alert = appRefusal(el);
      expect(alert).not.toBeNull();
      await expect.poll(() => alert!.firstElementChild!.checkVisibility()).toBe(true);
      expect(text(alert)).not.toBe("");
    },
  );

  const unserved = {
    billId: "wo-4",
    billRevision: 0,
    lineId: "line-1",
    name: "Flan",
    quantity: "1.000",
    context: {
      billStatus: "settled",
      stage: "not_started",
      components: [
        {
          id: "ticket-line-1",
          lineId: "line-1",
          state: "queued",
          firedAt: null,
          requestedAt: null,
          stationId: "station-1",
          quantity: "1.000",
          kitchenQuantity: "1.000",
          servedQuantity: "0.000",
          cancelledQuantity: "0.000",
        },
      ],
    },
  };

  /** Finish table answered that a paid dish is not served yet, then the
   * confirmation's send answered `refusal`. */
  async function refusedAfterUnserved(
    refusal: { code: string },
    overrides: Record<string, unknown> = {},
  ) {
    const { el } = await threeShares(simplified(), {
      finishTable: vi
        .fn()
        .mockRejectedValueOnce({ code: "party.unserved_dishes", partyId: "v1", dishes: [unserved] })
        .mockRejectedValue(refusal),
      getCancellation: vi.fn().mockResolvedValue({
        billId: "wo-4",
        billRevision: 0,
        revision: 3,
        context: structuredClone(unserved.context),
      }),
      ...overrides,
    });
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());

    await finishFromTable(el);
    await flush(el, 8);

    const confirm = el.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("till-finish-table-dialog");
    expect(confirm).not.toBeNull();
    await confirm!.updateComplete;
    expect(
      confirm!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.checkVisibility(),
    ).toBe(true);
    confirm!.shadowRoot!.querySelector<HTMLButtonElement>("[data-row-choice]")!.click();
    await confirm!.updateComplete;
    confirm!.shadowRoot!.querySelector<HTMLElement>("[data-reason]")!.click();
    await confirm!.updateComplete;
    pastEarlyPress();
    await userEvent.click(confirm!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
    await flush(el, 8);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("till-finish-table-dialog")).toBeNull();
    return el;
  }

  /** The document choice is gone and the order screen shows the instruction to give the money back. */
  async function holdsMoneyOnOrder(el: TillApp): Promise<void> {
    expect(documentChoice(el)).toBeNull();
    expect(tableOrder(el).checkVisibility()).toBe(true);
    const alert = appRefusal(el);
    expect(alert).not.toBeNull();
    await expect.poll(() => alert!.firstElementChild!.checkVisibility()).toBe(true);
    expect(text(alert)).toBe(t("table.finish_bill_holds_money"));
  }

  it("after Back, Finish table with unserved paid dishes opens confirmation; refusing it because a bill owes shows the table's refusal", async () => {
    const el = await refusedAfterUnserved({ code: "party.bill_outstanding" });

    expect(documentChoice(el)).toBeNull();
    const refusal = inOrder(tableOrder(el), "[data-finish-refusal]");
    expect(refusal).not.toBeNull();
    expect(refusal!.checkVisibility()).toBe(true);
  });

  it.each(["party.bill_outstanding", "bill.payments_received"])(
    "the confirmation for paid dishes not yet served, refused with %s, shows Still to pay as the bills now answer it",
    async (code) => {
      const refused = () => vi.mocked(api.finishTable).mock.calls.length >= 2;
      const el = await refusedAfterUnserved(
        { code },
        {
          // A second bill still owes, so Still to pay shows.
          getPartyBills: vi.fn(async () => [
            billOf(),
            billOf({
              workingOrderId: "wo-5",
              billNumber: 2,
              total: refused() ? "30.00" : "50.00",
              outstanding: refused() ? "30.00" : "50.00",
            }),
          ]),
          getTablesState: vi.fn(async () => [
            heldTable({ outstanding: refused() ? "150.00" : "170.00" }),
          ]),
        },
      );

      expect(documentChoice(el)).toBeNull();
      expect(text(inOrder(tableOrder(el), "[data-party-outstanding]"))).toBe(money("150.00"));
    },
  );

  it("after Back, Finish table refused because a bill holds money keeps the instruction on the table", async () => {
    const { el } = await threeShares(simplified(), {
      finishTable: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    });
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());

    await finishFromTable(el);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
    await holdsMoneyOnOrder(el);
  });

  it("the confirmation for paid dishes not yet served, refused because a bill holds money, leaves the document choice with the instruction", async () => {
    const el = await refusedAfterUnserved({ code: "bill.payments_received" });

    await holdsMoneyOnOrder(el);
  });

  it("an unanswered print-status read leaves Back usable, then Finish table sends once", async () => {
    const { el } = await threeShares(simplified(), {
      getReceiptPrintStatus: vi.fn(() => new Promise(() => {})),
      finishTable: vi.fn(() => new Promise(() => {})),
    });
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    await documentChoice(el)!.updateComplete;
    expect(documentsBack(el).shadowRoot!.querySelector("button")!.disabled).toBe(false);

    await finishFromTable(el);
    await openPartyMenu(tableOrder(el));
    await userEvent.click(inOrder(tableOrder(el), "[data-party-menu] [data-finish-table]")!);
    await flush(el);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
  });

  it("collecting a bill through Find a bill on a handheld opens the document choice", async () => {
    const { el } = await mountApp(
      onPhone({
        previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
        takeBillPayment: vi
          .fn()
          .mockResolvedValue(
            takenOf(
              { applied: "120.00", tendered: "120.00", change: "0.00" },
              { status: "settled", received: "120.00", outstanding: "0.00" },
              simplified(),
            ),
          ),
      }),
    );
    await openPhoneTable(el);

    await payFoundTableBill(el, api, { invoiceNumber: null });

    expect(vi.mocked(api.takeBillPayment)).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
  });

  it("a full invoice opens the document choice", async () => {
    const { el } = await threeShares(full());

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
  });

  it("a share that leaves money owing shows no document choice", async () => {
    const { el } = await mountApp(
      onPhone({
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue(shareOf("80.00")),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() => expect(inDialog(el, "[data-pay-next]")).not.toBeNull());
    expect(documentChoice(el)).toBeNull();
    expect(ticketView(el)).toBeNull();
  });

  it("the sheet's own card still at the reader shows no document choice", async () => {
    const { el } = await mountApp(
      onPhone({
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf(
            { method: "card", entry: "reader", applied: "120.00", state: "pending", change: null },
            { reserved: "120.00", outstanding: "0.00" },
          ),
          outcome: "timeout",
        }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    expect(documentChoice(el)).toBeNull();
    expect(ticketView(el)).toBeNull();
  });

  it("a counter till paying a simplified bill opens the document choice and reads its print status", async () => {
    const getReceiptPrintStatus = vi.fn();
    const { el } = await mountApp({
      getReceiptPrintStatus,
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "120.00", tendered: "120.00", change: "0.00" },
            { received: "120.00", outstanding: "0.00", status: "settled" },
            simplified(),
          ),
        ),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "120");
    await takeCash(el, { tendered: "120" });

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
    expect(getReceiptPrintStatus).toHaveBeenCalledOnce();
  });

  describe("on the presented path", () => {
    it("a no-fiscal cash payment opens the paid choice, refreshes bills and returns to the table", async () => {
      const { el, billsBeforePayment } = await payPresented(
        { ...saleOf("120.00"), qr: "", tender: { method: "cash", change: "30.00" } },
        undefined,
        { method: "cash", tendered: "150.00" },
      );

      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      await documentChoice(el)!.updateComplete;
      expect(ticketView(el)).toBeNull();
      expect(documentChoice(el)!.result.total).toBe("120.00");
      expect(text(inChoice(el, "[data-settlement-change]"))).toContain(
        `${t("label.change")} ${money("30.00")}`,
      );
      await vi.waitFor(() =>
        expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(billsBeforePayment),
      );

      await closeDocuments(el);
      await vi.waitFor(() => expect(documentChoice(el)).toBeNull());
      expect(tableOrder(el)).not.toBeNull();
      expect(ticketView(el)).toBeNull();
      expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
      expect(vi.mocked(api.printReceipt)).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
    });
    it("a simplified invoice opens the document choice with its total", async () => {
      const { el } = await payPresented(simplified());

      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(ticketView(el)).toBeNull();
      expect(documentChoice(el)!.result.total).toBe("120.00");
      expect(vi.mocked(api.getReceiptPrintStatus)).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["cash", { method: "cash", tendered: "150.00" }],
      ["another card machine", { method: "manual", externalRef: "OP-7" }],
    ] as const)(
      "%s with a simplified invoice opens the document choice with its total",
      async (_, detail) => {
        const { el } = await payPresented(simplified(), undefined, detail);

        expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
        expect(ticketView(el)).toBeNull();
        expect(documentChoice(el)!.result.total).toBe("120.00");
      },
    );

    it("a device whose profile allows the drawer is offered Open drawer, which opens it once", async () => {
      const { el } = await payPresented(
        simplified(),
        undefined,
        { method: "cash", tendered: "150.00" },
        { capabilities: [...phoneCapabilities, "open-cash-drawer"] },
        { getDeviceEquipment: vi.fn().mockResolvedValue(drawerEquipment) },
      );
      await vi.waitFor(() => expect(inChoice(el, '[data-test="open-drawer"]')).not.toBeNull());

      await userEvent.click(inChoice(el, '[data-test="open-drawer"]')!);
      await flush(el);

      expect(vi.mocked(api.openDrawer)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(api.openDrawer)).toHaveBeenCalledWith();
    });

    it("a device whose profile allows the drawer but which has no drawer it may open is offered no Open drawer", async () => {
      const { el } = await payPresented(
        simplified(),
        undefined,
        { method: "cash", tendered: "150.00" },
        { capabilities: [...phoneCapabilities, "open-cash-drawer"] },
        {
          getDeviceEquipment: vi
            .fn()
            .mockResolvedValue({ ...equipmentWith(SECOND_READER), opensDrawer: false }),
        },
      );
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      await documentChoice(el)!.updateComplete;

      expect(inChoice(el, '[data-test="open-drawer"]')).toBeNull();
    });

    it("a device whose profile does not allow the drawer is offered no Open drawer", async () => {
      const { el } = await payPresented(
        simplified(),
        undefined,
        { method: "cash", tendered: "150.00" },
        {},
        {
          getDeviceEquipment: vi
            .fn()
            .mockResolvedValue({ ...equipmentWith(SECOND_READER), opensDrawer: false }),
        },
      );
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      await documentChoice(el)!.updateComplete;

      expect(inChoice(el, '[data-test="open-drawer"]')).toBeNull();
    });

    it("a full invoice opens the document choice", async () => {
      const { el } = await payPresented(full());

      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(ticketView(el)).toBeNull();
    });
  });

  /** A presented bill paid on the phone's reader, or from the sheet with `detail`, answered with
   * `invoice`. */
  async function payPresented(
    invoice: TillSaleResult,
    theme?: "light" | "dark",
    detail?: PresentedPayDetail,
    tillOver: Record<string, unknown> = {},
    overrides: Record<string, unknown> = {},
  ) {
    const stubs = onPhone(
      {
        ...overrides,
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
        pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: invoice }),
        collectOrder: vi.fn().mockResolvedValue(invoice),
        printReceipt: vi.fn().mockResolvedValue(undefined),
        getReceiptPrintStatus: vi.fn().mockResolvedValue(printed),
        getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
        openDrawer: vi.fn().mockResolvedValue(undefined),
      },
      tillOver,
    );
    setApi(stubApi(stubs));
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    const sheet = el.shadowRoot!.querySelector<TillPresentedPayDialog>(
      "till-presented-pay-dialog",
    )!;
    await sheet.updateComplete;
    const billsBeforePayment = vi.mocked(api.getPartyBills).mock.calls.length;
    if (detail === undefined)
      sheet.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    else emit(sheet, "presented-pay", detail);
    await flush(el);
    return { el, billsBeforePayment };
  }

  /** A part-paid counter order paid off through Find bill, from a phone, in one last payment. */
  async function payCounterOrder({ tableHeld }: { tableHeld: boolean }) {
    const counter = billRow({ workingOrderId: "wo-counter", label: spanishGuestName });
    const getPartyBills = vi
      .fn()
      .mockResolvedValue([
        billOf(),
        billOf({ workingOrderId: "wo-5", billNumber: 2, total: "30.00", outstanding: "30.00" }),
      ]);
    const { el } = await mountApp(
      onPhone({
        getPartyBills,
        getTablesState: vi.fn().mockResolvedValue([heldTable({ billCount: 2 })]),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([counter])),
        getFindBill: vi.fn().mockResolvedValue(counter),
        retrieveWorkingOrder: vi.fn().mockResolvedValue({
          zoneId: null,
          kitchenNote: {
            scope: { workingOrderId: "wo-counter" },
            note: null,
            revision: 0,
            ownerRevision: 0,
          },
          id: "wo-counter",
          orderNumber: 42,
          label: spanishGuestName,
          discounts: [],
          lines: [],
        }),
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue(
          takenOf(
            { method: "card", entry: "reader", applied: "20.10", tendered: null, change: null },
            {
              workingOrderId: "wo-counter",
              total: "25.10",
              received: "25.10",
              outstanding: "0.00",
              status: "settled",
              payments: [sharePaid(1)],
            },
            {
              ...simplified(),
              total: "25.10",
              orderLabel: spanishGuestName,
              invoiceNumber: "F-COUNTER",
            },
          ),
        ),
        getReceiptPrintStatus: vi.fn().mockResolvedValue(printed),
        getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
      }),
    );
    if (tableHeld) await openPhoneTable(el);
    else {
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
    }
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
      row: counter,
    });
    await flush(el);
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await type(el, "amount", "20.10");
    await choosePayMethod(el, "card");
    await press(el, "[data-pay-continue]");
    const reads = getPartyBills.mock.calls.length;
    await press(el, "[data-pay-confirm]");
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    await flush(el);
    return { el, getPartyBills, reads };
  }

  it.each([
    ["while the last table's party is still held", true],
    ["with no table held", false],
  ])(
    "a counter order paid %s shows its own invoice number, and Done goes home",
    async (_, tableHeld) => {
      const { el } = await payCounterOrder({ tableHeld });

      expect(documentChoice(el)).not.toBeNull();
      expect(ticketView(el)).toBeNull();
      expect(documentChoice(el)!.result.invoiceNumber).toBe("F-COUNTER");

      emit(documentChoice(el)!, "settlement-close");
      await expect.poll(() => documentChoice(el)).toBeNull();

      expect(ticketView(el)).toBeNull();
      expect(floor(el).checkVisibility()).toBe(true);
    },
  );

  it("a counter order paid while a table's party is still held reads none of that party's bills", async () => {
    const { getPartyBills, reads } = await payCounterOrder({ tableHeld: true });

    expect(reads).toBeGreaterThan(0);
    expect(getPartyBills.mock.calls.length).toBe(reads);
  });

  describe("with other bills to pay", () => {
    const billOne = billOf();
    const billTwo = billOf({
      workingOrderId: "wo-5",
      billNumber: 2,
      total: "30.00",
      outstanding: "30.00",
    });
    const billThree = billOf({
      workingOrderId: "wo-9",
      billNumber: 3,
      total: "20.00",
      outstanding: "20.00",
    });
    const settled = (bill: PartyBill): PartyBill => ({
      ...bill,
      status: "settled",
      outstanding: "0.00",
    });
    const firstDrawn = async (el: TillApp) => {
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      await documentChoice(el)!.updateComplete;
    };

    /** Bill 1 of a party paid in three shares from the phone. Bills are read as `before` until the
     * last share is sent, and as `after` from then on: the stub's order is not number order. */
    function payBillOne(
      before: PartyBill[],
      after: () => Promise<PartyBill[]> = async () =>
        before.map((bill) => (bill.workingOrderId === "wo-4" ? settled(bill) : bill)),
      overrides: Record<string, unknown> = {},
    ) {
      const takeBillPayment = vi
        .fn()
        .mockResolvedValueOnce(shareOf("80.00"))
        .mockResolvedValueOnce(shareOf("40.00"))
        .mockResolvedValueOnce(shareOf("0.00", simplified()));
      return threeShares(simplified(), {
        takeBillPayment,
        getPartyBills: vi.fn(async () =>
          takeBillPayment.mock.calls.length >= 3 ? after() : before,
        ),
        getTablesState: vi
          .fn()
          .mockResolvedValue([heldTable({ billCount: before.length, outstanding: "170.00" })]),
        ...overrides,
      });
    }
    const threeBills = [billThree, billOne, billTwo];
    const beer: TillProduct = {
      id: "beer",
      menuItemId: "offer-beer",
      name: "Beer",
      pricingUnit: "each",
      unitPrice: "3.00",
      category: null,
      allergens: null,
    };

    it("Back shows the lowest-numbered bill still to pay, whose own lines are read", async () => {
      const { el } = await payBillOne(threeBills);
      await firstDrawn(el);

      documentsBack(el).click();
      await expect.poll(() => documentChoice(el)).toBeNull();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      expect(vi.mocked(api.getTabLines).mock.lastCall?.[0]).toBe("wo-5");
      expect(tableOrder(el).checkVisibility()).toBe(true);
    });

    it("Back shows a bill paid more than it comes to before a higher-numbered bill still owing", async () => {
      const overpaidTwo = { ...billTwo, outstanding: "0.00", overpaid: "5.00" };
      const { el } = await payBillOne([billThree, billOne, overpaidTwo]);
      await firstDrawn(el);

      documentsBack(el).click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
    });

    it("Back reads the next bill's lines once", async () => {
      const { el } = await payBillOne(threeBills);
      await firstDrawn(el);

      documentsBack(el).click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      expect(vi.mocked(api.getTabLines).mock.calls.filter(([id]) => id === "wo-5")).toHaveLength(1);
    });

    it("while the floor read is out at Back, the next bill's lines are already drawn under its name", async () => {
      const nextLines = [{ ...bill120[0]!, name: "Next bill's dish" }];
      const { el } = await payBillOne(threeBills, undefined, {
        getTabLines: vi.fn(async (id: string) => ({
          lines: id === "wo-5" ? nextLines : bill120,
          revision: 0,
        })),
      });
      await firstDrawn(el);
      await flush(el);
      let answerFloor!: (tables: unknown) => void;
      vi.mocked(api.getTablesState).mockImplementation(
        () => new Promise((resolve) => (answerFloor = resolve as (tables: unknown) => void)),
      );

      documentsBack(el).click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      await expect.poll(() => tableOrder(el).lines).toEqual(nextLines);

      answerFloor([heldTable({ billCount: 3, outstanding: "50.00" })]);
      await expect
        .poll(() => text(inOrder(tableOrder(el), "[data-party-outstanding]")))
        .toBe(money("50.00"));

      expect(tableOrder(el).lines).toEqual(nextLines);
      expect(vi.mocked(api.getTabLines).mock.calls.filter(([id]) => id === "wo-5")).toHaveLength(1);
    });

    it("Back shows the next bill's Still to pay at this table as the floor now answers it", async () => {
      const { el } = await payBillOne(threeBills);
      await firstDrawn(el);
      vi.mocked(api.getTablesState).mockResolvedValue([
        heldTable({ billCount: 3, outstanding: "50.00" }),
      ]);

      documentsBack(el).click();
      await expect.poll(() => documentChoice(el)).toBeNull();
      await expect
        .poll(() => text(inOrder(tableOrder(el), "[data-party-outstanding]")))
        .toBe(money("50.00"));
    });

    it("a floor read failing at Back says the table could not be read again", async () => {
      const { el } = await payBillOne(threeBills);
      await firstDrawn(el);
      vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

      documentsBack(el).click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      await expect.poll(() => text(alert(el))).toBe(t("table.reread_failed"));
    });

    describe("Finish table refused after Back", () => {
      const billOnePaidAndRest = threeBills.map((bill) =>
        bill === billOne ? settled(bill) : bill,
      );
      const allPaidThenRest = () =>
        vi
          .fn<() => Promise<PartyBill[]>>()
          .mockResolvedValueOnce(threeBills.map(settled))
          .mockResolvedValue(billOnePaidAndRest);
      const pressFinish = async (el: TillApp) => {
        await finishFromTable(el);
      };
      const stillToPay = (el: TillApp) => text(inOrder(tableOrder(el), "[data-party-outstanding]"));

      it("because a bill still owes, shows Still to pay as the floor now answers it", async () => {
        const after = allPaidThenRest();
        const { el } = await payBillOne(threeBills, after, {
          finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        });
        await firstDrawn(el);
        vi.mocked(api.getTablesState).mockResolvedValue([
          heldTable({ billCount: 3, outstanding: "50.00" }),
        ]);

        await pressFinish(el);

        expect(documentChoice(el)).toBeNull();
        expect(inOrder(tableOrder(el), "[data-finish-refusal]")).not.toBeNull();
        expect(stillToPay(el)).toBe(money("50.00"));
      });

      it("because a bill holds money, shows Still to pay as the floor now answers it and keeps the instruction", async () => {
        const after = allPaidThenRest();
        const { el } = await payBillOne(threeBills, after, {
          finishTable: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
        });
        await firstDrawn(el);
        vi.mocked(api.getTablesState).mockResolvedValue([
          heldTable({ billCount: 3, outstanding: "50.00" }),
        ]);

        await pressFinish(el);

        expect(documentChoice(el)).toBeNull();
        expect(text(appRefusal(el))).toBe(t("table.finish_bill_holds_money"));
        expect(stillToPay(el)).toBe(money("50.00"));
      });

      it("because a bill holds money, with the floor unreadable too, the instruction stays", async () => {
        const after = allPaidThenRest();
        const { el } = await payBillOne(threeBills, after, {
          finishTable: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
        });
        await firstDrawn(el);
        vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

        await pressFinish(el);

        expect(text(appRefusal(el))).toBe(t("table.finish_bill_holds_money"));
      });
    });

    it("Back reads the balance of the next bill, so what it has already taken is shown", async () => {
      const partPaid = { ...billTwo, hasPayments: true, outstanding: "10.00" };
      const getBillBalance = vi.fn(async (id: string) =>
        balanceOf({ workingOrderId: id, total: "30.00", received: "20.00", outstanding: "10.00" }),
      );
      const { el } = await payBillOne([billThree, billOne, partPaid], undefined, {
        getBillBalance,
      });
      await firstDrawn(el);

      documentsBack(el).click();
      await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
      await flush(el);

      expect(getBillBalance.mock.lastCall?.[0]).toBe("wo-5");
      expect(text(inOrder(tableOrder(el), "[data-bill-received]"))).toContain(money("20.00"));
    });

    it("Back reads the next bill's balance once", async () => {
      const partPaid = { ...billTwo, hasPayments: true, outstanding: "10.00" };
      const getBillBalance = vi.fn(async (id: string) =>
        balanceOf({ workingOrderId: id, total: "30.00", received: "20.00", outstanding: "10.00" }),
      );
      const { el } = await payBillOne([billThree, billOne, partPaid], undefined, {
        getBillBalance,
      });
      await firstDrawn(el);

      documentsBack(el).click();
      await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
      await flush(el);

      expect(getBillBalance.mock.calls.filter(([id]) => id === "wo-5")).toHaveLength(1);
    });

    it("Back reads only once the move is done, so a slow draft save cannot lose the next bill's balance", async () => {
      const partPaid = { ...billTwo, hasPayments: true, outstanding: "10.00" };
      const bills = [billThree, billOne, partPaid];
      const getBillBalance = vi.fn(async (id: string) =>
        balanceOf({ workingOrderId: id, total: "30.00", received: "20.00", outstanding: "10.00" }),
      );
      const { el } = await payBillOne(bills, async () => bills, { getBillBalance });
      await firstDrawn(el);
      await flush(el);
      const saving = vi.mocked(api.saveDraft);
      const save = saving.getMockImplementation()!;
      let answer!: () => void;
      const held = new Promise<void>((resolve) => (answer = resolve));
      saving.mockImplementation(async (...args) => {
        await held;
        return save(...args);
      });
      tableOrder(el).draftStore!.appendLines([{ product: beer, quantity: "1" }]);

      const savesBeforeBack = saving.mock.calls.length;
      documentsBack(el).click();
      await expect.poll(() => saving.mock.calls.length).toBeGreaterThan(savesBeforeBack);
      expect(tableOrder(el).orderId).toBe("wo-4");
      answer();
      await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
      await flush(el);

      expect(getBillBalance.mock.lastCall?.[0]).toBe("wo-5");
      expect(text(inOrder(tableOrder(el), "[data-bill-received]"))).toContain(money("20.00"));
    });

    it("when another till paid the remaining bills, the read after payment refreshes their settled states", async () => {
      const { el } = await payBillOne(threeBills, async () => threeBills.map(settled));
      await firstDrawn(el);
      await vi.waitFor(() =>
        expect(tableOrder(el).bills.every((bill) => bill.status === "settled")).toBe(true),
      );
      await documentChoice(el)!.updateComplete;

      expect(tableOrder(el).bills).toEqual(threeBills.map(settled));
    });

    it("when the read after the payment fails, what the screen showed stays", async () => {
      const { el } = await payBillOne(threeBills, () =>
        Promise.reject(new TypeError("Failed to fetch")),
      );
      await firstDrawn(el);
      await flush(el);
      await documentChoice(el)!.updateComplete;

      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);
      expect(appRefusal(el)).toBeNull();
    });

    const alert = (el: TillApp) => appRefusal(el);

    /** A read that answers only when the test says. */
    function heldRead<T = PartyBill[]>() {
      let answer!: (value: T) => void;
      let fail!: (error: unknown) => void;
      const answered = new Promise<T>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
      return { answered, answer, fail };
    }

    /** Bill 1 paid in three shares, with `afterSecond` answering the bills read after the second
     * and `afterLast` those from the last share on. */
    async function payBillOneAfter(
      afterSecond: () => Promise<PartyBill[]>,
      afterLast: () => Promise<PartyBill[]>,
      overrides: Record<string, unknown> = {},
      tillOver: Record<string, unknown> = {},
    ) {
      const takeBillPayment = vi
        .fn()
        .mockResolvedValueOnce(shareOf("80.00"))
        .mockResolvedValueOnce(shareOf("40.00"))
        .mockResolvedValueOnce(shareOf("0.00", simplified()));
      const getPartyBills = vi.fn(async () => {
        const taken = takeBillPayment.mock.calls.length;
        if (taken === 2) return afterSecond();
        return taken < 3 ? threeBills : afterLast();
      });
      const { el } = await threeShares(
        simplified(),
        {
          takeBillPayment,
          getPartyBills,
          getTablesState: vi
            .fn()
            .mockResolvedValue([heldTable({ billCount: 3, outstanding: "170.00" })]),
          ...overrides,
        },
        tillOver,
      );
      await firstDrawn(el);
      return { el, getPartyBills };
    }

    const readFailed = () => Promise.reject(new TypeError("Failed to fetch"));
    const billOnePaid = threeBills.map((bill) => (bill === billOne ? settled(bill) : bill));

    it("when the bills read before the last payment failed, the read after it lists what is left and ends the alert", async () => {
      const read = heldRead();
      const { el, getPartyBills } = await payBillOneAfter(readFailed, () => read.answered);

      expect(getPartyBills.mock.settledResults.map((result) => result.type)).toContain("rejected");
      expect(text(alert(el))).toBe(t("table.reread_failed"));

      read.answer(billOnePaid);
      await flush(el);
      await documentChoice(el)!.updateComplete;

      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);
      expect(alert(el)).toBeNull();
    });

    it("when the read after the last payment fails too, the alert stays", async () => {
      const read = heldRead();
      const { el } = await payBillOneAfter(readFailed, () => read.answered);

      read.fail(new TypeError("Failed to fetch"));
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(text(alert(el))).toBe(t("table.reread_failed"));
    });

    it("when the 15-second read overtakes the document choice's read and fails, the alert stays once the older read answers", async () => {
      const nativeTimeout = window.setTimeout.bind(window);
      const fifteenSeconds: (() => void)[] = [];
      const timeout = vi.spyOn(window, "setTimeout").mockImplementation(((
        handler: TimerHandler,
        delay?: number,
        ...args: unknown[]
      ) => {
        if (delay === 15_000 && typeof handler === "function")
          fifteenSeconds.push(handler as () => void);
        return nativeTimeout(handler, delay, ...args);
      }) as typeof window.setTimeout);
      try {
        const read = heldRead();
        const afterLast = vi
          .fn<() => Promise<PartyBill[]>>()
          .mockReturnValueOnce(read.answered)
          .mockImplementation(readFailed);
        const { el } = await payBillOneAfter(readFailed, afterLast);
        expect(afterLast).toHaveBeenCalledOnce();
        expect(text(alert(el))).toBe(t("table.reread_failed"));

        for (const fire of fifteenSeconds.splice(0)) fire();
        await flush(el);
        expect(afterLast).toHaveBeenCalledTimes(2);

        read.answer(billOnePaid);
        await flush(el);

        expect(documentChoice(el)).not.toBeNull();
        expect(text(alert(el))).toBe(t("table.reread_failed"));
      } finally {
        timeout.mockRestore();
      }
    });

    it("what a newer re-read says stays once the document choice's older read answers", async () => {
      const read = heldRead();
      const afterLast = vi
        .fn<() => Promise<PartyBill[]>>()
        .mockReturnValueOnce(read.answered)
        .mockImplementation(readFailed);
      const { el } = await payBillOneAfter(async () => threeBills, afterLast, {
        updateOrderLine: vi
          .fn()
          .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
      });
      expect(alert(el)).toBeNull();
      vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

      emit(tableOrder(el), "change-line", { lineNo: 1, lineName: "x", patch: {}, revision: 0 });
      await flush(el);
      expect(afterLast).toHaveBeenCalledTimes(2);
      expect(text(alert(el))).toBe(t("table.reread_failed"));

      read.answer(billOnePaid);
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(text(alert(el))).toBe(t("table.reread_failed"));
    });

    /** Bill 1 paid in three shares with its bills read still out, an earlier failure's alert showing
     * and a Change, sent before the last share, answered: its re-read is out on the floor. */
    async function newerRereadOnTheFloor() {
      const read = heldRead();
      const floor = heldRead<unknown>();
      const change = heldRead<unknown>();
      const afterSecond = vi.fn(() => {
        emit(tableOrder(document.querySelector<TillApp>("till-app")!), "change-line", {
          lineNo: 1,
          lineName: "x",
          patch: {},
          revision: 0,
        });
        return readFailed();
      });
      const afterLast = vi
        .fn<() => Promise<PartyBill[]>>()
        .mockReturnValueOnce(read.answered)
        .mockResolvedValue(billOnePaid);
      const { el } = await payBillOneAfter(afterSecond, afterLast, {
        updateOrderLine: vi.fn(() => change.answered),
      });
      expect(text(alert(el))).toBe(t("table.reread_failed"));
      vi.mocked(api.getTablesState).mockImplementation(() => floor.answered as Promise<never>);

      change.answer({ revision: 1, party: { id: "v1", revision: 4 } });
      await flush(el);
      expect(vi.mocked(api.getTablesState)).toHaveBeenCalled();
      expect(afterLast).toHaveBeenCalledOnce();
      return { el, read, floor };
    }

    it("the document choice's read answering while a newer re-read waits on the floor, with that re-read then fine, ends the alert", async () => {
      const { el, read, floor } = await newerRereadOnTheFloor();

      read.answer(billOnePaid);
      await flush(el);
      floor.answer([heldTable({ billCount: 3, outstanding: "50.00" })]);
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(alert(el)).toBeNull();
    });

    it("the document choice's read answering while a newer re-read waits on the floor, with that floor read then failing, says so", async () => {
      const { el, read, floor } = await newerRereadOnTheFloor();

      read.answer(billOnePaid);
      await flush(el);
      floor.fail(new TypeError("Failed to fetch"));
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(text(alert(el))).toBe(t("table.reread_failed"));
    });

    it("a refused Open drawer stays when the compact document choice's read succeeds", async () => {
      const read = heldRead();
      const recordSale = vi.fn().mockResolvedValue(simplified());
      const { el } = await mountApp(
        onPhone(
          {
            recordSale,
            getPartyBills: vi.fn(async () =>
              recordSale.mock.calls.length > 0 ? read.answered : threeBills,
            ),
            openDrawer: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
            getDeviceEquipment: vi.fn().mockResolvedValue(drawerEquipment),
          },
          { capabilities: [...phoneCapabilities, "open-cash-drawer"] },
        ),
      );
      const order = await openPhoneTable(el);
      emit(order, "pay-tab", { method: "cash", amount: "120.00" });
      await firstDrawn(el);

      await userEvent.click(inChoice(el, '[data-test="open-drawer"]')!);
      await flush(el);
      expect(text(receiptLine(el))).toBe(t("drawer.error"));

      read.answer(billOnePaid);
      await flush(el);

      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);
      expect(text(receiptLine(el))).toBe(t("drawer.error"));
    });

    it("when the document choice's read answers after Back, what the read at Back said stays", async () => {
      const read = heldRead();
      const afterLast = vi
        .fn<() => Promise<PartyBill[]>>()
        .mockReturnValueOnce(read.answered)
        .mockResolvedValue(billOnePaid);
      const { el } = await payBillOneAfter(readFailed, afterLast);
      vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

      documentsBack(el).click();
      await expect.poll(() => documentChoice(el)).toBeNull();
      await expect.poll(() => text(alert(el))).toBe(t("table.reread_failed"));

      read.answer(billOnePaid);
      await flush(el);

      expect(text(alert(el))).toBe(t("table.reread_failed"));
    });

    it("a re-read still out from before the last payment says nothing over the document choice", async () => {
      const earlier = heldRead();
      const { el } = await payBillOneAfter(
        () => earlier.answered,
        async () => billOnePaid,
      );
      await flush(el);
      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);

      earlier.fail(new TypeError("Failed to fetch"));
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(alert(el)).toBeNull();
    });

    it("a re-read whose floor read is still out from before the last payment reads no more bills", async () => {
      const floorRead = heldRead<unknown>();
      const tables = [heldTable({ billCount: 3, outstanding: "170.00" })];
      const { el, getPartyBills } = await payBillOneAfter(
        async () => threeBills,
        async () => billOnePaid,
        {
          getTablesState: vi.fn(() =>
            vi.mocked(api.takeBillPayment).mock.calls.length === 2
              ? floorRead.answered
              : Promise.resolve(tables),
          ),
        },
      );
      await flush(el);
      const reads = getPartyBills.mock.calls.length;

      floorRead.answer(tables);
      await flush(el);

      expect(getPartyBills.mock.calls.length).toBe(reads);
      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);
    });

    it("Done on a table of one bill keeps that bill, with no table still-to-pay", async () => {
      const { el } = await payBillOne([billOne]);
      await firstDrawn(el);

      expect(inChoice(el, '[data-test="finish-table"]')).toBeNull();

      vi.mocked(api.getTablesState).mockResolvedValue([
        heldTable({ billCount: 1, outstanding: "0.00" }),
      ]);
      documentsBack(el).click();
      await expect.poll(() => documentChoice(el)).toBeNull();

      expect(tableOrder(el).orderId).toBe("wo-4");
      // One bill: no table still-to-pay ("Back shows the next bill's Still to pay…" checks the refresh).
      expect(inOrder(tableOrder(el), "[data-party-outstanding]")).toBeNull();
    });

    it("with a draft save refused at Done, the table keeps its bill and says why", async () => {
      const { el } = await payBillOne(threeBills, () => new Promise<PartyBill[]>(() => {}));
      await firstDrawn(el);
      vi.mocked(api.saveDraft).mockRejectedValue(new TypeError("Failed to fetch"));
      tableOrder(el).draftStore!.appendLines([{ product: beer, quantity: "1" }]);

      documentsBack(el).click();
      await expect.poll(() => text(alert(el))).toContain(t("table.draft_save_failed"));
      expect(api.saveDraft).toHaveBeenCalled();
      expect(documentChoice(el)).toBeNull();
      expect(tableOrder(el).orderId).toBe("wo-4");
    });
  });
});
