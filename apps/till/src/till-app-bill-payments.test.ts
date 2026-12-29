import { appRefusal, pressOrder, appText } from "../test/order-refusal.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { orderBackButton } from "./screens/till-table-order-screen.test-helpers.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";
import type { TillFindBillDialog } from "./widgets/find-bill-dialog.js";
import {
  discardUnsavedLeave,
  heldTable,
  billOf,
  bill120,
  balanceOf,
  paymentOf,
  takenOf,
  cash,
  wholeCard,
  invoiceOf,
  till,
  offers,
  drafts,
  stubApi,
  flush,
  emit,
  text,
  money,
  lock,
  shell,
  floor,
  tableOrder,
  dialog,
  closeBillPay,
  inDialog,
  choosePayWay,
  paymentStart,
  shownBalance,
  balanceShows,
  openTable,
  openDialog,
  showBillFooter,
  type,
  press,
  takeBillPaymentFromDialog,
  answerOwnReceipt,
  equipmentWith,
  splitAmong,
  pressPayDish,
  typeCash,
} from "../test/bill-pay-app.js";
import { openSharedFoundPay, openHeldPayment, takeCash } from "../test/cash-pay.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { mountWidget } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillApi } from "./api/client.js";
import type { TableState } from "./api/floor-api.js";
import type { Draft } from "./api/drafts-api.js";
import type {
  AllocationPreview,
  BillPaymentAsk,
  BillPaymentResult,
  BillPaymentView,
} from "./api/payments-api.js";
import type { PayRequest } from "./widgets/bill-pay-dialog.js";
import { payUnsent } from "./widgets/refusal-box.test-helpers.js";
import {
  api,
  mountApp,
  sent,
  cashShareOfWholeCard,
  itemsPreview,
  idleActivity,
  signOutIdle,
  buildChanged,
  unloadGuarded,
  updateBar,
} from "../test/bill-payment-app-fixture.js";

describe("till-app: a bill payment's refusals and retries", () => {
  it("an unanswered preview lets the Cash screen's button be pressed again once it reaches its time limit", async () => {
    let previews = 0;
    // The press's check, after the Cash screen's read, answers only its abort; with no signal it
    // never answers.
    const previewTender = vi.fn(
      (_billId: string, _ask: BillPaymentAsk, options?: { signal?: AbortSignal }) =>
        new Promise<AllocationPreview>((resolve, reject) => {
          if (previews++ === 1) {
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
            return;
          }
          resolve(cash("40.00", "10.00"));
        }),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const previewBillPayment = vi.fn(
      (id: string, ask: BillPaymentAsk, options: { signal?: AbortSignal }) =>
        ask.tendered === "50" || ask.tendered === "50.00"
          ? previewTender(id, ask, options)
          : Promise.resolve({ ...cash("40.00", "0.00"), charged: "40.00", change: null }),
    );
    const { el } = await mountApp({ previewBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40.00");
    await type(el, "tendered", "50.00");
    await press(el, "[data-pay-continue]");

    await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1_000);
    await flush(el, 4);
    expect(dialog(el)!.busy).toBe(true);

    await vi.advanceTimersByTimeAsync(1_000);
    await flush(el, 4);
    expect(dialog(el)!.busy).toBe(false);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("server.internal"));
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();

    await press(el, "[data-pay-continue]");
    await flush(el);
    expect(previewTender).toHaveBeenCalledTimes(3);
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
  });

  it.each([
    ["open", false],
    ["placed", false],
    ["open", true],
    ["placed", true],
  ] as const)(
    "A773 reopens the original %s whole payment in Find a bill after a settled=%s read",
    async (status, settled) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const selected = {
        ...billRow({
          workingOrderId: "wo-4",
          partyId: "v1",
          total: "120.00",
          stillOwed: settled ? "0.00" : "30.00",
          state: settled ? "paid-not-handed-over" : "unpaid",
          orderStatus: settled ? "settled" : "placed",
          collectionStatus: settled ? null : "waiting_for_payment",
          invoiceNumber: "NEW/99",
        }),
        edit: {
          billId: "wo-4",
          editorVersion: 9,
          editorId: null,
          editorName: null,
          draftId: null,
          draftRevision: null,
        },
      };
      const { el } = await mountApp({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf({ status, receiptAvailable: status === "placed" })]),
        getTill: vi.fn().mockResolvedValue({ ...till }),
        listZoneOffers: vi.fn().mockResolvedValue({
          ...offers,
          context: { ...offers.context },
        }),
        listDefaultZoneOffers: vi.fn().mockResolvedValue({
          ...offers,
          context: { ...offers.context },
        }),
        getTablesState: vi.fn().mockResolvedValue([{ ...heldTable(), zonePolicy: {} }]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([selected])),
        getFindBill: vi.fn().mockResolvedValue(selected),
      });
      const order = await openTable(el);
      emit(order, "pay-tab", { method: "cash", amount: "150.00" });
      await flush(el);
      expect(send).toHaveBeenCalledOnce();
      const original = structuredClone(send.mock.calls[0]);
      emit(shell(el), "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: selected,
      });
      await flush(el);
      const recovery = el.shadowRoot!.querySelector<TillFindBillDialog>("till-find-bill-dialog");
      expect(recovery).not.toBeNull();
      expect(recovery!.unconfirmed).toBe(true);
      expect(recovery!.error).toBe("sale.unconfirmed");
      expect(recovery!.bill!.stillOwed).toBe("120.00");
      emit(recovery!, "find-bill-open-pay", { workingOrderId: "wo-4" });
      await flush(el);
      const locked = el.shadowRoot!.querySelector("till-presented-pay-dialog")!;
      expect((locked.confirmation as { tender?: unknown } | undefined)?.tender).toEqual({
        method: "cash",
        amount: "150.00",
      });
      expect(send).toHaveBeenCalledOnce();
      emit(locked, "presented-pay-resend");
      await flush(el);
      expect(send.mock.calls).toEqual([original, original]);
      expect(status === "open" ? api.collectOrder : api.recordSale).not.toHaveBeenCalled();
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        )!.originalReceiptAvailable,
      ).toBe(status === "open");
    },
  );
  it.each([false, true])(
    "A773 table Pay replays Find collection after partial=%s refresh",
    async (partial) => {
      const send = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const selected = {
        ...billRow({
          workingOrderId: "wo-4",
          partyId: "v1",
          total: "120.00",
          stillOwed: "120.00",
          collectionStatus: "waiting_for_payment",
          invoiceNumber: "OLD/7",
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
      const bills = vi
        .fn()
        .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]);
      const { el } = await mountApp({
        getPartyBills: bills,
        takeBillPayment: send,
        previewBillPayment: vi.fn().mockResolvedValue(keyedCard("120.00")),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([selected])),
        getFindBill: vi.fn().mockResolvedValue(selected),
        getTill: vi.fn().mockResolvedValue({ ...till }),
        listZoneOffers: vi.fn().mockResolvedValue({
          ...offers,
          context: { ...offers.context },
        }),
        listDefaultZoneOffers: vi.fn().mockResolvedValue({
          ...offers,
          context: { ...offers.context },
        }),
        getTablesState: vi.fn().mockResolvedValue([{ ...heldTable(), zonePolicy: {} }]),
      });
      await openTable(el);
      emit(shell(el), "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: selected,
      });
      await flush(el);
      const recovery = el.shadowRoot!.querySelector<TillFindBillDialog>("till-find-bill-dialog")!;
      const pay = await openSharedFoundPay(recovery);
      await type(el, "externalRef", "original");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => pay.confirmationLocked, { timeout: 10000 }).toBe(true);
      const original = structuredClone(sent()[0]);
      expect(original).toMatchObject({
        method: "card",
        entry: "manual",
        applied: "120.00",
        tip: "0.00",
        externalRef: "original",
        submissionId: expect.any(String),
        expectedEdit: { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
        shownInvoice: null,
      });
      await press(el, "[data-pay-back]");
      await expect.poll(() => dialog(el)).toBeNull();
      bills.mockResolvedValue([
        billOf({ status: "open", hasPayments: partial, outstanding: "30.00" }),
      ]);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "40.00" });
      await flush(el);
      expect(send).toHaveBeenCalledTimes(3);
      send.mockResolvedValue(
        takenOf(
          { method: "card", entry: "manual", applied: "120.00", tendered: null, change: null },
          { status: "settled", outstanding: "0.00", received: "120.00" },
          invoiceOf("120.00"),
        ),
      );
      await openDialog(el, "rest");
      expect(dialog(el)!.confirmationLocked).toBe(true);
      await press(el, "[data-pay-confirm]");
      expect(send.mock.calls.map((call) => call.slice(0, 2))).toEqual(
        Array(4).fill(["wo-4", original]),
      );
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        )!.originalReceiptAvailable,
      ).toBe(false);
    },
  );

  it("A773 an unknown whole payment blocks a second partial payment", async () => {
    const send = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ recordSale: send });
    const order = await openTable(el);
    emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    const reads = vi.mocked(api.getBillBalance).mock.calls.length;
    emit(order, "bill-pay", { way: "contribution", lines: [], amount: "30.00" });
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(api.getBillBalance).toHaveBeenCalledTimes(reads);
    expect(api.previewBillPayment).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
    expect(appText(el)).toContain(t("sale.unconfirmed"));
  });

  it.each(["pay-tab", "Find a bill's Pay"])(
    "A773 an unknown partial payment blocks a second whole payment through %s",
    async (event) => {
      const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ takeBillPayment });
      await openTable(el);
      await openDialog(el, "contribution");
      await type(el, "amount", "40");
      await takeCash(el, { tendered: "50" });
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
        .toBe(t("bill_pay.unconfirmed"));
      const original = structuredClone(sent());
      if (event === "pay-tab") emit(tableOrder(el), event, { method: "cash", amount: "120.00" });
      else {
        emit(shell(el), "find-bill");
        await flush(el);
        await discardUnsavedLeave(el);
        await flush(el);
        await openHeldPayment(el, api);
      }
      await flush(el);
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(sent()).toEqual(original);
      expect(dialog(el)!.confirmationLocked).toBe(true);
    },
  );

  it.each(["open", "placed"] as const)(
    "A773 an unanswered %s whole payment survives an operator change",
    async (status) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status })]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
      });
      const order = await openTable(el);
      emit(order, "pay-tab", {
        method: "card",
        amount: "120.00",
        externalRef: "original",
      });
      await flush(el);
      const original = structuredClone(send.mock.calls[0]);
      expect(send).toHaveBeenCalledOnce();
      emit(shell(el), "logout");
      await flush(el);
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
      if (question?.open) await discardUnsavedLeave(el);
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
      await flush(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "150.00" });
      await flush(el);
      expect(send.mock.calls).toEqual([original, original]);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).not.toBeNull();
    },
  );

  it("A773 an unanswered partial payment remains the only request across operator changes", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const recordSale = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment, recordSale });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(sent()[0]);
    const signIn = async (personId: string, displayName: string) => {
      emit(shell(el), "logout");
      await flush(el);
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
      if (question?.open) await discardUnsavedLeave(el);
      emit(lock(el), "logged-in", { personId, displayName, permissions: [] });
      await flush(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
    };
    await signIn("p2", "Luis");
    emit(tableOrder(el), "pay-tab", { method: "cash", amount: "140.00" });
    await flush(el);
    expect(recordSale).not.toHaveBeenCalled();
    const before = structuredClone(sent());
    await signIn("p1", "Ana");
    emit(tableOrder(el), "bill-pay", { way: "contribution", lines: [], amount: "90.00" });
    await flush(el);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    await press(el, "[data-pay-confirm]");
    expect(sent().length).toBeGreaterThan(before.length);
    for (const request of sent().slice(before.length)) expect(request).toEqual(original);
    expect(recordSale).not.toHaveBeenCalled();
  });

  it("allows a new confirmed allocation after replaying an unknown payment is refused", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(sent()[0]);
    const before = sent().length;
    takeBillPayment.mockRejectedValueOnce({
      code: "bill.allocation_changed",
      status: 409,
      preview: cash("30.00", "20.00"),
    });
    await press(el, "[data-pay-confirm]");
    expect(sent()).toHaveLength(before + 1);
    expect(sent().at(-1)).toEqual(original);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("30.00"));
    expect(text(inDialog(el, "[data-cash-change]"))).toContain(money("20.00"));
    vi.mocked(api.previewBillPayment).mockResolvedValue(cash("30.00", "20.00"));
    takeBillPayment.mockResolvedValueOnce(takenOf({ applied: "30.00", change: "20.00" }, {}));
    await takeBillPaymentFromDialog(el);
    expect(sent().at(-1)).toMatchObject({ applied: "30.00", tip: "0.00" });
    expect(sent().at(-1)!.submissionId).not.toBe(original!.submissionId);
  });

  it.each(["open", "placed"] as const)(
    "releases a %s bill's unknown whole-payment request after its authenticated editing refusal",
    async (status) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 })
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status })]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
      });
      const order = await openTable(el);
      emit(order, "pay-tab", { method: "cash", amount: "120.00" });
      await flush(el);
      const original = structuredClone(send.mock.calls[0]);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "130.00" });
      await flush(el);
      expect(send.mock.calls[1]).toEqual(original);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "140.00" });
      await flush(el);
      expect(send.mock.calls[2]![1]).toEqual({
        method: "cash",
        amount: "140.00",
      });
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).not.toBeNull();
    },
  );

  it("keeps the original confirmation visible when Edit is pressed on an unknown payment", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));

    expect(inDialog(el, "[data-pay-back]")!.shadowRoot!.querySelector("button")!.disabled).toBe(
      true,
    );
    await press(el, "[data-pay-back]");
    emit(dialog(el)!, "bill-pay-edit");
    await flush(el);

    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
    expect(
      vi.mocked(api.previewBillPayment).mock.calls.filter(([, ask]) => ask.tendered === "50"),
    ).toHaveLength(2);
    takeBillPayment.mockResolvedValueOnce(takenOf({}, {}));
    await press(el, "[data-pay-confirm]");
    expect(sent().at(-1)).toEqual(sent()[0]);
  });

  it("retains one bill's unknown request while another bill's payment is answered", async () => {
    const takeBillPayment = vi.fn().mockImplementation(async (billId: string) => {
      if (billId === "wo-4") throw new TypeError("Failed to fetch");
      return takenOf({}, { workingOrderId: billId });
    });
    const { el } = await mountApp({
      takeBillPayment,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-check", billNumber: 2 })]),
    });
    await openTable(el);
    const contribute = async () => {
      await openDialog(el, "contribution");
      await type(el, "amount", "40");
      await takeCash(el, { tendered: "50" });
    };
    await contribute();
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(sent()[0]);
    await closeBillPay(el);
    emit(tableOrder(el), "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await contribute();
    expect(sent().at(-1)).toMatchObject({ expectedEdit: { billId: "wo-check" } });
    expect(sent().at(-1)!.submissionId).not.toBe(original!.submissionId);
    await closeBillPay(el);
    emit(tableOrder(el), "take-payment", { workingOrderId: "wo-4" });
    await flush(el);
    takeBillPayment.mockResolvedValueOnce(takenOf({}, {}));
    await openDialog(el, "contribution");
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(text(inDialog(el, "[data-pay-applied] dd"))).toBe(money("40.00"));
    await press(el, "[data-pay-confirm]");

    expect(sent().at(-1)).toEqual(original);
  });

  it("pays a takeaway table bill in full as takeaway (A1522)", async () => {
    const recordSale = vi.fn().mockResolvedValue(invoiceOf("120.00"));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ dining: "takeaway" })]),
      recordSale,
    });
    const order = await openTable(el);
    emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    expect(recordSale.mock.calls[0]![8]).toBe("takeaway");
  });

  it("uses eat-in for an unlisted table bill even when room baskets start takeaway", async () => {
    const recordSale = vi.fn().mockResolvedValue(invoiceOf("120.00"));
    const takeawayZone = {
      ...offers,
      context: { ...offers.context, dining: { policy: "takeaway", startsAs: "takeaway" } },
    };
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const { el } = await mountApp({
      getPartyBills,
      listDefaultZoneOffers: vi.fn().mockResolvedValue(takeawayZone),
      listZoneOffers: vi.fn().mockResolvedValue(takeawayZone),
      recordSale,
    });
    const order = await openTable(el);
    getPartyBills.mockResolvedValue([]);
    (el as unknown as { partyBills: unknown[] }).partyBills = [];
    emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    expect(recordSale.mock.calls[0]![8]).toBe("eat_in");
  });

  it.each(["open", "placed"] as const)(
    "retains the original full-payment body for a %s bill after an unknown answer and ownership refresh",
    async (status) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce({ code: "session.expired", status: 401 })
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status })]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
      });
      const order = await openTable(el);
      emit(order, "pay-tab", { method: "cash", amount: "120.00" });
      await flush(el);
      expect(send).toHaveBeenCalledOnce();
      const original = structuredClone(send.mock.calls[0]);
      const expectedEdit = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };
      expect(original).toEqual(
        status === "open"
          ? [
              [],
              { method: "cash", amount: "120.00" },
              "wo-4",
              undefined,
              undefined,
              undefined,
              undefined,
              expectedEdit,
              "eat_in",
              null,
            ]
          : ["wo-4", { method: "cash", amount: "120.00" }, undefined, expectedEdit, null],
      );

      const priorEdit = drafts.edit;
      drafts.edit = (billId) => ({ ...priorEdit(billId), editorVersion: 2 });
      window.dispatchEvent(new Event("focus"));
      await flush(el);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "130.00" });
      await flush(el);

      expect(send.mock.calls[1]).toEqual(original);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).toBeNull();
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "140.00" });
      await flush(el);
      expect(send.mock.calls[2]).toEqual(original);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).not.toBeNull();
    },
  );

  it.each([
    ["open", "cash", "settled"],
    ["open", "card", "settled"],
    ["placed", "cash", "settled"],
    ["placed", "card", "settled"],
    ["open", "cash", "part-paid"],
    ["open", "card", "part-paid"],
    ["placed", "cash", "part-paid"],
    ["placed", "card", "part-paid"],
  ] as const)(
    "A773 shows the original %s bill's %s confirmation after reopening a %s bill as another operator, with Confirm payment only for one who may take payments",
    async (status, method, refreshed) => {
      const send = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status })]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
      });
      await openTable(el);
      const tender =
        method === "cash"
          ? { method, amount: "150" }
          : { method, amount: "120.00", externalRef: "operation-17" };
      await showBillFooter(tableOrder(el));
      emit(tableOrder(el), "pay-tab", { ...tender });
      await expect.poll(() => send.mock.calls.length, { timeout: 10_000 }).toBe(1);
      await flush(el);
      const original = structuredClone(send.mock.calls[0]);
      const expectedEdit = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };
      expect(original).toEqual(
        status === "open"
          ? [
              [],
              tender,
              "wo-4",
              undefined,
              undefined,
              undefined,
              undefined,
              expectedEdit,
              "eat_in",
              null,
            ]
          : ["wo-4", tender, undefined, expectedEdit, null],
      );
      const confirmation = () => tableOrder(el).shadowRoot!.querySelector("till-tender-pay")!;
      await expect
        .poll(() => confirmation()?.shadowRoot?.querySelector(".confirm") ?? null)
        .not.toBeNull();
      expect(text(confirmation().shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(confirmation().shadowRoot!.querySelector(".pay")).toBeNull();
      expect(confirmation().shadowRoot!.querySelector(".pay-card")).toBeNull();
      expect(confirmation().shadowRoot!.querySelector(".cancel")).toBeNull();
      expect(confirmation().shadowRoot!.querySelector("till-numeric-pad")).toBeNull();
      if (method === "cash") {
        expect(text(confirmation().shadowRoot!.querySelector(".tendered"))).toBe(money("150.00"));
        expect(text(confirmation().shadowRoot!.querySelector(".change .amount"))).toBe(
          money("30.00"),
        );
      } else {
        const ref =
          confirmation().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
            '[name="externalRef"]',
          )!;
        await ref.updateComplete;
        expect(ref.shadowRoot!.querySelector("input")!.value).toBe("operation-17");
        expect(ref.shadowRoot!.querySelector("input")!.disabled).toBe(true);
      }

      const reopenAs = async (personId: string, displayName: string, permissions: string[]) => {
        emit(shell(el), "logout");
        await flush(el);
        const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
        if (question?.open) await discardUnsavedLeave(el);
        emit(lock(el), "logged-in", { personId, displayName, permissions });
        await flush(el);
        emit(shell(el), "screen-select", { screen: "floor" });
        await flush(el);
        emit(floor(el), "open-table", { tableId: "t4", seated: true });
        await flush(el);
        await showBillFooter(tableOrder(el));
      };
      vi.mocked(api.getTablesState).mockResolvedValue([
        heldTable({ guestCount: 9, outstanding: "0.00" }),
      ]);
      vi.mocked(api.getPartyBills).mockResolvedValue([
        billOf({
          status: refreshed === "settled" ? "settled" : "open",
          outstanding: refreshed === "settled" ? "0.00" : "70.00",
          receiptAvailable: true,
          hasPayments: true,
        }),
      ]);
      vi.mocked(api.getTabLines).mockResolvedValue({
        lines: [],
        revision: 1,
        receiptTradingName: null,
      });
      await reopenAs("p2", "Luis", []);
      await expect
        .poll(() => confirmation()?.shadowRoot?.querySelector('[role="status"]') ?? null)
        .not.toBeNull();
      expect(text(confirmation().shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(text(confirmation().shadowRoot!.querySelector('[role="status"]'))).toBe(
        t("sale.unconfirmed"),
      );
      expect(confirmation().shadowRoot!.querySelector(".confirm")).toBeNull();
      expect(tableOrder(el).shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
      expect(tableOrder(el).shadowRoot!.querySelector("[data-order-summary]")).toBeNull();
      expect(send).toHaveBeenCalledOnce();

      await reopenAs("p3", "Ana", ["payment.take"]);
      await expect
        .poll(() => confirmation()?.shadowRoot?.querySelector(".confirm") ?? null)
        .not.toBeNull();
      expect(text(confirmation().shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(send).toHaveBeenCalledOnce();
      send.mockResolvedValueOnce(invoiceOf("120.00"));
      const confirm = confirmation().shadowRoot!.querySelector(".confirm")!;
      await userEvent.click(confirm);
      await flush(el);
      expect(send.mock.calls[1]).toEqual(original);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).not.toBeNull();
    },
  );

  it.each(["cash", "card"] as const)(
    "A773 retains a %s payment in the handheld's embedded table card",
    async (method) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "h1", name: "Handheld", formFactor: "pos" }),
        recordSale: send,
        smallScreen: true,
      });
      const order = await openTable(el);
      expect(order.embedded).toBe(true);
      const tender =
        method === "cash"
          ? { method, amount: "150.00" }
          : { method, amount: "120.00", externalRef: "operation-17" };
      emit(order, "pay-tab", { ...tender });
      await flush(el);
      expect(send).toHaveBeenCalledOnce();
      await showBillFooter(order);
      const recovery = order.shadowRoot!.querySelector("till-tender-pay")!;
      const confirm = recovery.shadowRoot!.querySelector(".confirm");
      expect(confirm).not.toBeNull();
      expect(text(recovery.shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(appRefusal(el)).not.toBeNull();
      await pressOrder(el);
      await flush(el);
      expect(appRefusal(el)).toBeNull();
      await userEvent.click(confirm!);
      await flush(el);
      expect(send.mock.calls).toEqual([
        [
          [],
          tender,
          "wo-4",
          undefined,
          undefined,
          undefined,
          undefined,
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          "eat_in",
          null,
        ],
        [
          [],
          tender,
          "wo-4",
          undefined,
          undefined,
          undefined,
          undefined,
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          "eat_in",
          null,
        ],
      ]);
    },
  );

  it("carries the observed bill editor in the payment preview and accepted request", async () => {
    const { el } = await mountApp({
      takeBillPayment: vi.fn().mockResolvedValue(takenOf({}, {})),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    const expectedEdit = {
      billId: "wo-4",
      editorVersion: 0,
      draftId: null,
      draftRevision: null,
    };
    expect(api.previewBillPayment).toHaveBeenCalledWith(
      "wo-4",
      {
        kind: "contribution",
        amount: "40",
        method: "cash",
        tendered: "50",
        expectedEdit,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(sent()[0]).toMatchObject({ expectedEdit, applied: "40.00", tip: "0.00" });
  });

  it("resends the original payment body after ownership refreshes while its answer is unknown", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    emit(dialog(el)!, "bill-pay-confirm", {});
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(sent()[0]);
    expect(original).toMatchObject({
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
    });

    const priorEdit = drafts.edit;
    drafts.edit = (billId) => ({ ...priorEdit(billId), editorVersion: 2 });
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    takeBillPayment.mockResolvedValueOnce(takenOf({}, {}));
    emit(dialog(el)!, "bill-pay-confirm", {});
    await flush(el);

    expect(sent().at(-1)).toEqual(original);
    expect(text(inDialog(el, "[data-pay-taken]"))).not.toBe("");
  });

  it("shows the new cash figures when the bill changed, and waits before sending again", async () => {
    const changed = cash("30.00", "20.00");
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(async () => {
        vi.mocked(api.previewBillPayment).mockResolvedValue(changed);
        throw { code: "bill.allocation_changed", status: 409, preview: changed };
      })
      .mockResolvedValueOnce(
        takenOf({ applied: "30.00", change: "20.00" }, { received: "120.00", outstanding: "0.00" }),
      );
    const getBillBalance = vi
      .fn()
      .mockResolvedValueOnce(balanceOf())
      .mockResolvedValue(balanceOf({ received: "90.00", outstanding: "30.00" }));
    const { el } = await mountApp({ takeBillPayment, getBillBalance });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(takeBillPayment).toHaveBeenCalledOnce();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("30.00"));
    expect(text(inDialog(el, "[data-cash-change]"))).toContain(money("20.00"));
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.cash_bill_changed"));
    expect(dialog(el)?.balance).toMatchObject({
      total: "120.00",
      received: "90.00",
      outstanding: "30.00",
    });

    await takeBillPaymentFromDialog(el);
    expect(sent()[1]).toMatchObject({ applied: "30.00", tip: "0.00" });
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });

  it("takes nothing when the check of one press answers other amounts, and shows them on the Cash screen", async () => {
    let moved = false;
    const previewBillPayment = vi.fn(async () =>
      moved ? cash("100.00", "20.00") : cash("120.00", "0.00"),
    );
    const takeBillPayment = vi.fn();
    const { el } = await mountApp({
      previewBillPayment,
      takeBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await typeCash(el, "120");
    const checks = previewBillPayment.mock.calls.length;
    moved = true;
    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "[data-cash-pay] wt-form-actions")?.error)
      .toBe(t("bill_pay.cash_bill_changed"));
    expect(previewBillPayment.mock.calls.length).toBe(checks + 1);
    expect(takeBillPayment).not.toHaveBeenCalled();
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("100.00"));
    expect(text(inDialog(el, "[data-pay-continue]"))).toBe(
      `Took ${money("120.00")} · give ${money("20.00")}`,
    );
  });

  it("keeps the Cash screen with the new amounts when the take of one press is refused for a changed bill, and takes them on the next press", async () => {
    let moved = false;
    const previewBillPayment = vi.fn(async () =>
      moved ? cash("100.00", "20.00") : cash("120.00", "0.00"),
    );
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(async () => {
        moved = true;
        throw { code: "bill.allocation_changed", status: 409, preview: cash("100.00", "20.00") };
      })
      .mockResolvedValueOnce(
        takenOf(
          { applied: "100.00", change: "20.00" },
          { received: "120.00", outstanding: "0.00", status: "settled" },
          invoiceOf("100.00"),
        ),
      );
    const { el } = await mountApp({
      previewBillPayment,
      takeBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await typeCash(el, "120");
    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "[data-cash-pay] wt-form-actions")?.error)
      .toBe(t("bill_pay.cash_bill_changed"));
    expect(takeBillPayment).toHaveBeenCalledOnce();
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("100.00"));
    expect(text(inDialog(el, "[data-pay-continue]"))).toBe(
      `Took ${money("120.00")} · give ${money("20.00")}`,
    );

    await press(el, "[data-pay-continue]");
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(2);
    expect(sent()[1]).toMatchObject({ applied: "100.00", tip: "0.00", tendered: "120" });
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });

  const keyedCard = (charged: string) => ({
    kind: "allocated",
    applied: charged,
    tip: "0.00",
    change: null,
    charged,
  });
  const changedTo80 = () => ({
    code: "bill.allocation_changed",
    status: 409,
    preview: keyedCard("80.00"),
  });

  it.each([
    { when: "by the box's check of the press", taken: false },
    { when: "by the box taking it" },
    { when: "when sent again after no answer", unanswered: true },
    { when: "when sent again from Pay opened again", unanswered: true, reopened: true },
  ])(
    "Other card machine refused because the bill changed, $when, returns to Pay saying a charge on the terminal still stands, and forgets the operation number",
    async ({ unanswered = false, reopened = false, taken = true }) => {
      let owed = "120.00";
      let lost = unanswered;
      const previewBillPayment = vi.fn(async () => keyedCard(owed));
      const getBillBalance = vi.fn(async () =>
        owed === "120.00" ? balanceOf() : balanceOf({ received: "40.00", outstanding: owed }),
      );
      const takeBillPayment = vi.fn(async () => {
        if (lost) throw new TypeError("Failed to fetch");
        owed = "80.00";
        throw changedTo80();
      });
      const { el } = await mountApp({ previewBillPayment, getBillBalance, takeBillPayment });
      await openTable(el);
      await openDialog(el, "rest");
      await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      await press(el, "[data-quiet-pay-manual]");
      await type(el, "externalRef", "op-7");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      if (!taken) owed = "80.00";
      await press(el, "[data-pay-continue]");
      if (unanswered) {
        await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
        if (reopened) {
          await closeBillPay(el);
          await openDialog(el, "rest");
          expect(dialog(el)!.confirmationLocked).toBe(true);
        }
        lost = false;
        await press(el, "[data-pay-confirm]");
      }

      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error)
        .toBe(t("tender.owed_changed_manual_card"));
      expect(takeBillPayment.mock.calls.length > 0).toBe(taken);
      expect(inDialog(el, "[name=externalRef]")).toBeNull();
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
      const manual = inDialog(el, "[data-quiet-pay-manual]")!;
      if (!reopened)
        await expect.poll(() => manual.shadowRoot!.activeElement?.localName).toBe("button");

      await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      await press(el, "[data-quiet-pay-manual]");
      await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("80.00"));
      expect(inDialog(el, "[name=externalRef]")).toHaveProperty("value", "");
    },
  );

  it("shows a refusal above the action and reads the balance again", async () => {
    let leftElsewhere = false;
    const payForItems = vi.fn(async () => {
      leftElsewhere = true;
      throw { code: "bill.received_exceeds_total" };
    });
    const getBillBalance = vi.fn(async () =>
      balanceOf(leftElsewhere ? { total: "80.00", outstanding: "80.00" } : {}),
    );
    const getTabLines = vi.fn(async () => ({
      lines: leftElsewhere ? bill120.slice(1) : bill120,
      revision: 0,
    }));
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview("40.00", "10.00")),
      payForItems,
      getBillBalance,
      getTabLines,
    });
    await openTable(el);
    await openDialog(el, "items");
    await pressPayDish(el, 1);
    await takeCash(el, { tendered: "50" });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("bill.received_exceeds_total"));
    expect(paymentStart(el)).toBeNull();
    await press(el, "[data-items-continue]");
    expect(inDialog(el, "[data-pay-lines]")?.getAttribute("aria-invalid")).toBe("true");
    expect(inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
    expect(shownBalance(el)).toEqual(balanceShows("80.00", "0.00", "80.00"));
    expect(dialog(el)!.shadowRoot!.querySelector('[data-pay-line="1"]')).toBeNull();
  });

  it("a cash contribution refused for a full disk says the sale was not recorded", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 });
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.disk_full"));
  });

  it("names the clock date when a cash contribution is refused and Check the time is available", async () => {
    setLocale("en-GB");
    const takeBillPayment = vi.fn().mockRejectedValue({
      code: "clock.unusable",
      clockAt: "2001-01-01T11:00:00.000Z",
      offsetMinutes: 60,
      status: 409,
    });
    const marker = {
      owner: "box-clock",
      key: "clock.check_time",
      code: "clock.check_time",
      severity: "error",
      params: {},
    };
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValue({ ...equipmentWith(null), notices: [marker] });
    const { el } = await mountApp({ takeBillPayment, getDeviceEquipment });
    await openTable(el);
    await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalled());
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(
      t("sale.clock_unusable_check").replace("{date}", "1 Jan 2001"),
    );
  });

  it("says the operator may not take payments when the server refuses them the payment permission", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue({
      code: "authorization.not_permitted",
      status: 403,
      permission: "payment.take",
    });
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("take_payment.not_permitted"));
  });

  it("reads the balance again after a refused preview", async () => {
    let paidElsewhere = false;
    const previewBillPayment = vi.fn(async (_billId: string, ask: { method: string }) => {
      paidElsewhere ||= ask.method === "cash";
      throw { code: "bill.nothing_outstanding" };
    });
    const getBillBalance = vi.fn(async () =>
      paidElsewhere ? balanceOf({ received: "120.00", outstanding: "0.00" }) : balanceOf(),
    );
    const { el } = await mountApp({ previewBillPayment, getBillBalance });
    await openTable(el);
    await openDialog(el, "share");
    await splitAmong(el, 2);
    await type(el, "tendered", "60");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => dialog(el)!.balance?.outstanding).toBe("0.00");

    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("bill.nothing_outstanding"));
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "120.00", "0.00"));
  });

  it("sends a payment that got no answer again with the same submission id", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
      );
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    await expect.poll(() => takeBillPayment.mock.calls.length, { timeout: 5_000 }).toBe(2);
    await expect.poll(() => text(inDialog(el, "[data-pay-taken]"))).not.toBe("");
    expect(sent()[1]).toEqual(sent()[0]);
  });

  it("offers to take a payment that never got an answer again, under the same submission id", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const first = takeBillPayment.mock.calls.length;
    takeBillPayment.mockResolvedValueOnce(
      takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    await press(el, "[data-pay-confirm]");

    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(first + 1);
    expect(new Set(sent().map((request) => request.submissionId)).size).toBe(1);
  });
});

describe("till-app: a bill payment still out holds the bill (A796 default 7)", () => {
  async function contribute(el: TillApp): Promise<void> {
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
  }

  async function reopen(el: TillApp): Promise<void> {
    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    await openDialog(el, "contribution");
  }

  it("a dialog reopened while a payment is out shows that payment, held, and sends nothing", async () => {
    const takeBillPayment = vi.fn(() => new Promise<BillPaymentResult>(() => {}));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await contribute(el);
    expect(takeBillPayment).toHaveBeenCalledOnce();

    await reopen(el);

    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(dialog(el)!.busy).toBe(true);
    expect(paymentStart(el)).toBeNull();
    expect(text(inDialog(el, "[data-pay-applied] dd"))).toBe(money("40.00"));
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    await press(el, "[data-pay-confirm]");
    expect(takeBillPayment).toHaveBeenCalledOnce();
  });

  it("when the out payment is answered, the reopened dialog shows the form and reads the balance", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(() => new Promise<BillPaymentResult>((resolve) => (answer = resolve)))
      .mockResolvedValue(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "80.00", outstanding: "40.00" }),
      );
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await contribute(el);
    const first = sent()[0]!.submissionId;
    await reopen(el);
    const reads = vi.mocked(api.getBillBalance).mock.calls.length;

    answer(
      takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    await flush(el);

    expect(dialog(el)!.busy).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error ?? "").toBe("");
    expect(vi.mocked(api.getBillBalance).mock.calls.length).toBeGreaterThan(reads);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).toBeNull();

    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(takeBillPayment).toHaveBeenCalledTimes(2);
    expect(sent()[1]!.submissionId).not.toBe(first);
  });

  it("when the out payment gets no answer, the reopened dialog becomes the locked confirmation and resends it", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await contribute(el);
    const original = structuredClone(sent()[0]!);
    await reopen(el);
    expect(dialog(el)!.busy).toBe(true);

    await expect.poll(() => dialog(el)!.busy, { timeout: 10_000 }).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    const confirm = inDialog(el, "[data-pay-confirm]")!;
    expect(confirm.disabled).toBe(false);
    expect(text(confirm)).toBe(t("bill_pay.recheck"));
    const before = sent().length;
    takeBillPayment.mockResolvedValueOnce(
      takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    await press(el, "[data-pay-confirm]");

    expect(sent().length).toBe(before + 1);
    expect(sent().at(-1)).toEqual(original);
  });

  it.each(["pay-tab", "Find a bill's Pay"])(
    "a whole payment through %s is refused while a part payment is out",
    async (event) => {
      const takeBillPayment = vi.fn(() => new Promise<BillPaymentResult>(() => {}));
      const { el } = await mountApp({ takeBillPayment });
      await openTable(el);
      await contribute(el);
      await closeBillPay(el);

      const found =
        event === "pay-tab"
          ? (emit(tableOrder(el), event, { method: "cash", amount: "120.00" }), null)
          : await openHeldPayment(el, api);
      await flush(el);

      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(takeBillPayment).toHaveBeenCalledOnce();
      if (event === "pay-tab") expect(appText(el)).toContain(t("bill_pay.sending"));
      else {
        expect(found!.busy).toBe(true);
        expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.sending"));
      }
    },
  );

  it.each(["pay-tab", "Find a bill's Pay"])(
    "a whole payment through %s stays blocked after an unanswered part payment is closed",
    async (event) => {
      const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ takeBillPayment });
      await openTable(el);
      await contribute(el);
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
        .toBe(t("bill_pay.unconfirmed"));
      await closeBillPay(el);
      expect(dialog(el)).toBeNull();

      const before = structuredClone(sent());
      const found =
        event === "pay-tab"
          ? (emit(tableOrder(el), event, { method: "cash", amount: "120.00" }), null)
          : await openHeldPayment(el, api);
      await flush(el);

      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.collectOrder).not.toHaveBeenCalled();
      if (event === "pay-tab") expect(appText(el)).toContain(t("bill_pay.unconfirmed_elsewhere"));
      else {
        expect(found!.confirmationLocked).toBe(true);
        expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
        expect(sent()).toEqual(before);
        await closeBillPay(el);
      }
      if (found !== null) {
        emit(shell(el), "screen-select", { screen: "floor" });
        await flush(el);
        emit(floor(el), "open-table", { tableId: "t4", seated: true });
        await flush(el);
      }
      await openDialog(el, "items");
      await expect.poll(() => dialog(el)!.confirmationLocked, { timeout: 10_000 }).toBe(true);
      expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    },
  );

  it("a payment started while the one before it is still reading the bill keeps the bill held", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValueOnce(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
      )
      .mockImplementation(() => new Promise<BillPaymentResult>(() => {}));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(api.getTablesState).mockImplementation(async () => {
      await held;
      return [heldTable()];
    });
    await contribute(el);
    expect(dialog(el)!.busy).toBe(false);
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    expect(takeBillPayment).toHaveBeenCalledTimes(2);

    release();
    await flush(el);
    await reopen(el);

    expect(dialog(el)!.busy).toBe(true);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
  });

  it("an answered payment holds the bill no longer, even while the reads after its answer never finish", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
      );
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    vi.mocked(api.getTablesState).mockImplementation(() => new Promise<TableState[]>(() => {}));
    await contribute(el);
    expect(takeBillPayment).toHaveBeenCalledOnce();

    await reopen(el);

    expect(dialog(el)!.busy).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    await closeBillPay(el);
    emit(tableOrder(el), "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    expect(appText(el)).not.toContain(t("bill_pay.sending"));
    expect(api.recordSale).toHaveBeenCalledOnce();
  });

  it("a payment out on one bill holds no other bill", async () => {
    const takeBillPayment = vi.fn(async (billId: string) => {
      if (billId === "wo-4") return new Promise<BillPaymentResult>(() => {});
      return takenOf({}, { workingOrderId: billId });
    });
    const { el } = await mountApp({
      takeBillPayment,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-check", billNumber: 2 })]),
    });
    await openTable(el);
    await contribute(el);
    await closeBillPay(el);
    emit(tableOrder(el), "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    await openDialog(el, "contribution");
    expect(dialog(el)!.busy).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(takeBillPayment).toHaveBeenCalledTimes(2);
    expect(sent()[1]).toMatchObject({ expectedEdit: { billId: "wo-check" } });
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });
});

describe("till-app: A803 quiet Pay follows the dishes on the screen and leaves a sent payment reachable", () => {
  /** A saved draft of the bill on screen, one dish, owned by `ownerId`. */
  function savedDraft(ownerId: string, ownerName: string): Draft {
    return {
      id: `draft-${ownerId}`,
      partyId: "v1",
      billId: "wo-4",
      ownerId,
      ownerName,
      revision: 3,
      takenOverFrom: null,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          id: `draft-line-${ownerId}`,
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
    };
  }
  const unsentEntry = (ownerId: string, ownerName: string) => ({
    billId: "wo-4",
    billNumber: 1,
    ownerId,
    ownerName,
    lineCount: 1,
    savedAt: "2026-10-31T10:00:00.000Z",
  });

  async function payButton(order: TillTableOrderScreen): Promise<HTMLElement> {
    return order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!;
  }

  async function reopenTable(el: TillApp): Promise<TillTableOrderScreen> {
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const order = tableOrder(el);
    await showBillFooter(order);
    return order;
  }

  it("Pay reopens a part payment that got no answer while another person's unsent dish is on the bill", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    drafts.drafts.push(savedDraft("p2", "Luis"));
    vi.mocked(api.getTablesState).mockResolvedValue([
      heldTable({ unsentDrafts: [unsentEntry("p2", "Luis")] }),
    ]);

    const order = await reopenTable(el);
    expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    const sends = takeBillPayment.mock.calls.length;
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(await payUnsent(el)).toBeNull();
    expect(takeBillPayment).toHaveBeenCalledTimes(sends);
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("is not quiet once the waiter removes their own unsent dish, with no floor read", async () => {
    drafts.drafts.push(savedDraft("p1", "Ana"));
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([heldTable({ unsentDrafts: [unsentEntry("p1", "Ana")] })]),
    });
    const order = await openTable(el);
    await showBillFooter(order);
    expect(order.draftStore!.lineCount).toBe(1);
    expect((await payButton(order)).getAttribute("variant")).toBe("secondary");
    expect((await payButton(order)).hasAttribute("unavailable")).toBe(true);
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    order.draftStore!.removeLine(0);
    await flush(el);

    expect(order.party!.unsentDrafts).toHaveLength(1);
    expect((await payButton(order)).getAttribute("variant")).toBe("primary");
    expect((await payButton(order)).hasAttribute("unavailable")).toBe(false);
    await openDialog(el, "items");
    expect(dialog(el)).not.toBeNull();
    expect(await payUnsent(el)).toBeNull();
    expect(vi.mocked(api.getTablesState).mock.calls.length).toBe(floorReads);
  });

  it("leaves the Cash screen's button enabled when the Cash screen's read could not save the New order first", async () => {
    drafts.drafts.push(savedDraft("p1", "Ana"));
    let failing = false;
    const saveDraft = vi.fn(async (...args: Parameters<typeof drafts.saveDraft>) => {
      if (failing) throw new TypeError("Failed to fetch");
      return drafts.saveDraft(...args);
    });
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? cash("120.00", "10.00") : cash("120.00", "0.00"),
    );
    const { el } = await mountApp({
      saveDraft,
      previewBillPayment,
      getTablesState: vi
        .fn()
        .mockResolvedValue([heldTable({ unsentDrafts: [unsentEntry("p1", "Ana")] })]),
    });
    const order = await openTable(el);
    await showBillFooter(order);
    order.draftStore!.removeLine(0);
    await flush(el);
    await openDialog(el, "rest");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
    failing = true;
    // An edit still to save that leaves no dish unsent: the read saves it first.
    order.draftStore!.addProduct(
      {
        id: "water",
        menuId: "cat-default",
        menuItemId: "menu-item-water",
        name: "Water",
        pricingUnit: "each",
        unitPrice: "1.50",
        category: null,
        allergens: null,
      },
      "1",
    );
    order.draftStore!.removeLine(0);
    const cashReads = () =>
      previewBillPayment.mock.calls.filter(([, ask]) => ask.method === "cash").length;

    const tile = [
      ...dialog(el)!.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>(
        "[data-cash-tile]",
      ),
    ].find((each) => each.label === "€130")!;
    tile.click();
    await expect
      .poll(() => inDialog(el, "[data-cash-pay] wt-form-actions")?.error ?? "")
      .toBe(t("table.draft_save_failed"));
    expect(cashReads()).toBe(0);
    expect(paymentStart(el)!.disabled).toBe(false);

    const asked: PayRequest[] = [];
    dialog(el)!.addEventListener("bill-pay-preview", (event) =>
      asked.push((event as CustomEvent<PayRequest>).detail),
    );
    await press(el, "[data-pay-continue]");
    await flush(el);
    expect(asked.map((each) => each.pay)).toEqual([{ method: "cash", tendered: "130.00" }]);
    expect(dialog(el)!.busy).toBe(false);
    expect(inDialog(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
      t("table.draft_save_failed"),
    );
    expect(cashReads()).toBe(0);
  });

  it("is not quiet after the fifteen-second draft read finds another device's dishes gone", async () => {
    drafts.drafts.push(savedDraft("p2", "Luis"));
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([heldTable({ unsentDrafts: [unsentEntry("p2", "Luis")] })]),
    });
    const order = await openTable(el);
    await showBillFooter(order);
    expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    expect((await payButton(order)).getAttribute("variant")).toBe("secondary");
    expect((await payButton(order)).hasAttribute("unavailable")).toBe(true);
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      el.api = { ...api } as unknown as TillApi;
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      drafts.drafts.splice(0);
      await vi.advanceTimersByTimeAsync(15_000);
      await el.updateComplete;
    } finally {
      vi.useRealTimers();
    }
    await flush(el);

    expect(tableOrder(el).shadowRoot!.querySelector("[data-take-over]")).toBeNull();
    expect((await payButton(tableOrder(el))).getAttribute("variant")).toBe("primary");
    expect((await payButton(tableOrder(el))).hasAttribute("unavailable")).toBe(false);
    expect(vi.mocked(api.getTablesState).mock.calls.length).toBe(floorReads);
    await userEvent.click(await payButton(tableOrder(el)));
    await flush(el);
    expect(await payUnsent(el)).toBeNull();
  });

  /** A 40.00 cash contribution sent with no answer on Bill 1 and its dialog closed, then the table
   * opened again with `owner`'s saved one-dish draft of `billId`. */
  async function heldWithUnsent(
    overrides: Record<string, unknown> = {},
    owner: [string, string] = ["p2", "Luis"],
    billId = "wo-4",
  ) {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment, ...overrides });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    await closeBillPay(el);
    drafts.drafts.push({ ...savedDraft(...owner), billId });
    vi.mocked(api.getTablesState).mockResolvedValue([
      heldTable({
        unsentDrafts: [{ ...unsentEntry(...owner), billId, billNumber: billId === "wo-4" ? 1 : 2 }],
      }),
    ]);
    const order = await reopenTable(el);
    return { el, order, takeBillPayment };
  }

  /** The held payment shown by a balance read as `state` on another device. */
  const answeredElsewhere = (state: BillPaymentView["state"]) =>
    balanceOf({
      payments: [
        paymentOf({
          submissionId: sent()[0]!.submissionId,
          applied: "40.00",
          tendered: "50.00",
          change: "10.00",
          state,
        }),
      ],
    });

  it("takes no new payment from a reopened payment that Check again finds declined while the bill has unsent dishes", async () => {
    const { el, order, takeBillPayment } = await heldWithUnsent();
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    takeBillPayment.mockResolvedValueOnce({
      ...takenOf({ applied: "40.00" }, {}),
      outcome: "declined",
    });
    await press(el, "[data-pay-confirm]");
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(false);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.take"));
    const original = sent()[0]!.submissionId;
    const sends = sent().length;
    expect(sent().every((request) => request.submissionId === original)).toBe(true);

    await press(el, "[data-pay-confirm]");

    expect(sent().length).toBe(sends);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(t("bill_pay.unsent"));
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it.each(["declined", "received"] as const)(
    "starts no new preview from a reopened payment another device answered %s while the bill has unsent dishes",
    async (state) => {
      let answered = false;
      const { el, order } = await heldWithUnsent({
        getBillBalance: vi.fn(async () => (answered ? answeredElsewhere(state) : balanceOf())),
      });
      expect(order.billPaymentHeld).toBe(true);
      answered = true;
      await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
      await flush(el);
      await expect.poll(() => paymentStart(el) !== null, { timeout: 10_000 }).toBe(true);
      expect(dialog(el)!.confirmationLocked).toBe(false);
      const previews = vi.mocked(api.previewBillPayment).mock.calls.length;
      await choosePayWay(el, "contribution");
      await type(el, "amount", "10");
      await type(el, "tendered", "10");

      await press(el, "[data-pay-continue]");

      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
        .toBe(t("bill_pay.unsent"));
      expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
    },
  );

  it("saves the waiter's own removal before a new preview from a reopened payment", async () => {
    let answered = false;
    let savedAtPreview: number | undefined;
    const { el, order } = await heldWithUnsent(
      {
        getBillBalance: vi.fn(async () => (answered ? answeredElsewhere("declined") : balanceOf())),
        previewBillPayment: vi.fn(async () => {
          savedAtPreview = drafts.drafts
            .filter((draft) => draft.billId === "wo-4")
            .flatMap((draft) => draft.lines).length;
          return cash("10.00", "0.00");
        }),
      },
      ["p1", "Ana"],
    );
    expect(order.draftStore!.lineCount).toBe(1);
    answered = true;
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    await expect.poll(() => paymentStart(el) !== null, { timeout: 10_000 }).toBe(true);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "10");
    await type(el, "tendered", "10");
    order.draftStore!.removeLine(0);

    await press(el, "[data-pay-continue]");

    await expect.poll(() => savedAtPreview, { timeout: 10_000 }).toBeDefined();
    expect(savedAtPreview).toBe(0);
  });

  it("says in the dialog that the waiter's removal was not saved, and asks for no preview", async () => {
    let answered = false;
    const { el, order } = await heldWithUnsent(
      {
        getBillBalance: vi.fn(async () => (answered ? answeredElsewhere("declined") : balanceOf())),
      },
      ["p1", "Ana"],
    );
    answered = true;
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    await expect.poll(() => paymentStart(el) !== null, { timeout: 10_000 }).toBe(true);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "10");
    await type(el, "tendered", "10");
    const previews = vi.mocked(api.previewBillPayment).mock.calls.length;
    vi.mocked(api.saveDraft).mockRejectedValue(new TypeError("Failed to fetch"));
    order.draftStore!.removeLine(0);

    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("table.draft_save_failed"));
    expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
  });

  it.each(["before choosing", "on Other card machine", "after the box refused"] as const)(
    "late unsent dishes warn only after choosing Other card machine (%s)",
    async (stage) => {
      const manual = stage !== "before choosing";
      const sent = stage === "after the box refused";
      const warning =
        "This bill cannot be paid while it has unsent dishes. Any charge made on the card terminal still stands.";
      const { el } = await mountApp({
        previewBillPayment: vi.fn().mockResolvedValue(wholeCard),
        takeBillPayment: vi.fn().mockRejectedValue({ code: "bill.unsent_dishes", billId: "wo-4" }),
      });
      await openTable(el);
      await openDialog(el, "rest");
      await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      if (manual) {
        await press(el, "[data-quiet-pay-manual]");
        await type(el, "externalRef", "op-7");
      }
      const message = () => inDialog(el, "wt-form-actions")?.error;
      if (sent) {
        await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
        await press(el, "[data-pay-continue]");
        await expect.poll(message).toBe(warning);
      }
      const before = dialog(el)!.refusal;
      drafts.drafts.push(savedDraft("p2", "Luis"));
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => dialog(el)?.refusal, { timeout: 10_000 }).not.toBe(before);
      await expect
        .poll(message)
        .toBe(manual ? warning : "This bill cannot be paid while it has unsent dishes.");
      expect(api.takeBillPayment).toHaveBeenCalledTimes(sent ? 1 : 0);
    },
  );

  it.each(["continue", "take"] as const)(
    "starts no payment from a dialog opened before another person's dishes were read (%s)",
    async (step) => {
      const { el } = await mountApp(
        step === "take" ? { previewBillPayment: cashShareOfWholeCard() } : {},
      );
      const order = await openTable(el);
      await showBillFooter(order);
      await openDialog(el, "share");
      await splitAmong(el, 3);
      await expect
        .poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled, { timeout: 10_000 })
        .toBe(false);
      await type(el, "tendered", "50");
      if (step === "take") {
        await press(el, "[data-pay-continue]");
        await expect
          .poll(() => text(inDialog(el, "[data-pay-confirm]")), { timeout: 10_000 })
          .toBe(t("bill_pay.take"));
        await answerOwnReceipt(el, "no");
        await expect
          .poll(() => inDialog(el, "[data-pay-confirm]")?.disabled, { timeout: 10_000 })
          .toBe(false);
      }
      expect(api.takeBillPayment).not.toHaveBeenCalled();
      const previews = vi.mocked(api.previewBillPayment).mock.calls.length;
      drafts.drafts.push(savedDraft("p2", "Luis"));
      window.dispatchEvent(new Event("focus"));
      await expect
        .poll(() => tableOrder(el).shadowRoot!.querySelector('[data-take-over="draft-p2"]'), {
          timeout: 10_000,
        })
        .not.toBeNull();
      expect(dialog(el)).not.toBeNull();

      if (step === "take") await press(el, "[data-pay-confirm]");

      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
        .toBe(t("bill_pay.unsent"));
      if (step === "continue") expect(inDialog(el, "[data-pay-continue]")!.disabled).toBe(true);
      expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
      expect(api.takeBillPayment).not.toHaveBeenCalled();
    },
    60_000,
  );

  /** The dialog open on Bill 1 with a 40.00 cash contribution typed, then `owner`'s saved one-dish
   * draft read in by the window's focus read. */
  async function dialogThenDraft(owner: [string, string]) {
    const { el } = await mountApp();
    const order = await openTable(el);
    await showBillFooter(order);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await type(el, "tendered", "50");
    drafts.drafts.push(savedDraft(...owner));
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => tableOrder(el).draftStore?.lineCount, { timeout: 10_000 }).toBe(1);
    expect(dialog(el)).not.toBeNull();
    return el;
  }

  it("starts no preview when the waiter's own dish arrives while the dialog is open", async () => {
    const el = await dialogThenDraft(["p1", "Ana"]);
    expect(tableOrder(el).shadowRoot!.querySelector("[data-take-over]")).toBeNull();
    const previews = vi.mocked(api.previewBillPayment).mock.calls.length;

    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(t("bill_pay.unsent"));
    expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
  });

  it("starts no preview while only another person's draft holds dishes", async () => {
    const el = await dialogThenDraft(["p2", "Luis"]);
    const store = tableOrder(el).draftStore!;
    // The sync draws another person's draft into the store as well; emptying the store leaves
    // their draft as the only unsent dishes the dialog can read.
    store.loadFrom(store.id, []);
    await flush(el);
    expect(store.lineCount).toBe(0);
    expect(tableOrder(el).shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    const previews = vi.mocked(api.previewBillPayment).mock.calls.length;

    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(t("bill_pay.unsent"));
    expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
  });

  it("takes down the dialog's unsent sentence once another person's dishes are read away", async () => {
    const el = await dialogThenDraft(["p2", "Luis"]);
    await press(el, "[data-pay-continue]");
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(t("bill_pay.unsent"));

    drafts.drafts.splice(0);
    window.dispatchEvent(new Event("focus"));
    await expect
      .poll(() => tableOrder(el).shadowRoot!.querySelector("[data-take-over]"), {
        timeout: 10_000,
      })
      .toBeNull();
    await flush(el);

    expect(inDialog(el, "wt-form-actions")!.error).toBe("");
  });

  it("leaves another bill's Pay quiet while a payment on Bill 1 has no answer", async () => {
    const { el, order } = await heldWithUnsent(
      {
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
      },
      ["p2", "Luis"],
      "wo-5",
    );
    expect(order.billPaymentHeld).toBe(true);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    const shown = tableOrder(el);
    await showBillFooter(shown);
    expect(shown.orderId).toBe("wo-5");
    expect(shown.billPaymentHeld).toBe(false);
    expect((await payButton(shown)).getAttribute("variant")).toBe("secondary");
    expect((await payButton(shown)).hasAttribute("unavailable")).toBe(true);
    expect((await payButton(shown)).hasAttribute("disabled")).toBe(false);
    await userEvent.click(shown.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(text(await payUnsent(el))).toBe(t("bill_pay.unsent"));
  });

  const banner = (el: TillApp) => appRefusal(el);

  it.each(["back", "floor"] as const)(
    "says no take-over and saves nothing after only viewing another person's draft and tapping the quiet Cash (leaving by %s)",
    async (way) => {
      drafts.drafts.push(savedDraft("p2", "Luis"));
      const otherTable: TableState = {
        ...heldTable({ id: "v2", openingBillId: "wo-9", tableIds: ["t5"] }),
        id: "t5",
        label: "5",
        shortName: "5",
      };
      const { el } = await mountApp({
        getTablesState: vi
          .fn()
          .mockResolvedValue([
            heldTable({ unsentDrafts: [unsentEntry("p2", "Luis")] }),
            otherTable,
          ]),
        getPartyBills: vi.fn(async (partyId: string) => [
          partyId === "v2" ? billOf({ workingOrderId: "wo-9", partyId }) : billOf(),
        ]),
      });
      const order = await openTable(el);
      await showBillFooter(order);
      expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
      const saves = vi.mocked(api.saveDraft).mock.calls.length;
      await userEvent.click(await payButton(order));
      await order.updateComplete;
      expect(text(await payUnsent(el))).toBe(t("bill_pay.unsent"));

      if (way === "back") orderBackButton(order).click();
      else emit(shell(el), "screen-select", { screen: "floor" });
      await waitForTableExit(el);
      await flush(el);

      expect(text(banner(el))).toBe("");
      emit(floor(el), "open-table", { tableId: "t5", seated: true });
      await flush(el);
      expect(tableOrder(el).party?.id).toBe("v2");
      expect(text(banner(el))).toBe("");
      expect(vi.mocked(api.saveDraft).mock.calls.length).toBe(saves);
    },
  );

  it("opens the party's other table from another person's draft with no take-over said and nothing saved", async () => {
    drafts.drafts.push(savedDraft("p2", "Luis"));
    const joined = { unsentDrafts: [unsentEntry("p2", "Luis")], tableIds: ["t4", "t5"] };
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([
          heldTable(joined),
          { ...heldTable(joined), id: "t5", label: "5", shortName: "5" },
        ]),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    const saves = vi.mocked(api.saveDraft).mock.calls.length;

    orderBackButton(order).click();
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t5", seated: true });
    await flush(el);

    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/table/t5/bill/wo-4");
    expect(tableOrder(el).party?.id).toBe("v1");
    expect(text(banner(el))).toBe("");
    expect(vi.mocked(api.saveDraft).mock.calls.length).toBe(saves);
  });

  it("leaves another person's draft for another bill with no take-over said and nothing saved", async () => {
    drafts.drafts.push(savedDraft("p2", "Luis"));
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    const saves = vi.mocked(api.saveDraft).mock.calls.length;

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(text(banner(el))).toBe("");
    expect(vi.mocked(api.saveDraft).mock.calls.length).toBe(saves);
  });
});

describe("till-app: a box update while a bill payment still waits for the server", () => {
  it("shows the bar instead of reloading after an idle sign-out closed the payment dialog", async () => {
    const reload = vi.fn();
    const activity = idleActivity();
    const api = stubApi({ takeBillPayment: vi.fn(() => new Promise(() => {})) });
    const { el } = await mountWidget<TillApp>("till-app", {
      api,
      sessionActivity: activity as never,
      reload,
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    expect(api.takeBillPayment).toHaveBeenCalledOnce();

    await signOutIdle(el, activity);
    expect(dialog(el)).toBeNull();
    expect(unloadGuarded()).toBe(false);
    buildChanged();
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });
});

const refusingCash = (refusal: object) =>
  vi.fn(async (_id: string, ask: BillPaymentAsk) => {
    if (ask.method === "cash") throw refusal;
    return wholeCard;
  });

describe("A773 unsent-dish payment refusal", () => {
  const refused = {
    code: "bill.unsent_dishes",
    status: 409,
    billId: "wo-4",
    owners: [
      { personId: "p2", name: "Alex", quantity: "2.500" },
      { personId: "p3", name: "Bea <chef>", quantity: "1.000" },
    ],
  };

  it("names the other bill when its dishes prevent payment", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
      previewBillPayment: refusingCash({ ...refused, billId: "wo-5" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40.00");
    await type(el, "tendered", "40.00");
    await press(el, "[data-pay-continue]");
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(`4 · Bill 2. ${t("bill_pay.unsent")}`);
  });

  it.each(["preview", "take"])(
    "keeps the shown bill and approved simple refusal after %s refuses",
    async (stage) => {
      const { el } = await mountApp(
        stage === "preview"
          ? { previewBillPayment: refusingCash(refused) }
          : { takeBillPayment: vi.fn().mockRejectedValue(refused) },
      );
      const order = await openTable(el);
      await openDialog(el, "contribution");
      await type(el, "amount", "40.00");
      await type(el, "tendered", "40.00");
      await press(el, "[data-pay-continue]");
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
        .toBe("This bill cannot be paid while it has unsent dishes.");
      expect(api.takeBillPayment).toHaveBeenCalledTimes(stage === "take" ? 1 : 0);
      expect(dialog(el)!.shadowRoot!.querySelector("chef")).toBeNull();
      expect(tableOrder(el)).toBe(order);
      expect(order.orderId).toBe("wo-4");
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(paymentStart(el)!.disabled).toBe(false);
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    },
  );
});

describe("a payment refused over another bill its dishes came from", () => {
  const overpaid = "This bill has been paid more than it comes to.";
  it.each([
    ["preview", "bill.overpaid", "wo-5", `Bill 2: ${overpaid}`],
    ["take", "bill.overpaid", "wo-5", `Bill 2: ${overpaid}`],
    [
      "take",
      "sale.correction_exceeds_total",
      "wo-5",
      "Bill 2: That is more than is left of this receipt after the money already refunded.",
    ],
    ["take", "bill.overpaid", "wo-4", overpaid],
    ["preview", "bill.overpaid", "wo-unlisted", `Another bill: ${overpaid}`],
    ["take", "bill.overpaid", "wo-unlisted", `Another bill: ${overpaid}`],
  ])("at the %s, %s naming %s says so", async (stage, code, workingOrderId, said) => {
    const refusal = { code, status: 409, workingOrderId };
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
      ...(stage === "preview"
        ? { previewBillPayment: refusingCash(refusal) }
        : { takeBillPayment: vi.fn().mockRejectedValue(refusal) }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40.00");
    await type(el, "tendered", "40.00");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 }).toBe(said);
  });
});

it("a payment that may have succeeded is said of the bill being paid, though its resend was refused over another", async () => {
  const { el } = await mountApp({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
    takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  await openTable(el);
  await openDialog(el, "contribution");
  await type(el, "amount", "40.00");
  await type(el, "tendered", "40.00");
  await press(el, "[data-pay-continue]");
  const said = () => inDialog(el, "wt-form-actions")?.error;
  await expect.poll(said, { timeout: 10_000 }).toBe(t("bill_pay.unconfirmed"));

  const take = vi.mocked(api.takeBillPayment);
  take.mockClear();
  take.mockRejectedValue({ code: "bill.overpaid", status: 409, workingOrderId: "wo-5" });
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => take.mock.calls.length).toBe(1);
  await flush(el, 6);

  expect(said()).toBe(t("bill_pay.unconfirmed"));
});

it("A773 keeps the approved refusal when the refused payment's follow-up balance read fails", async () => {
  const { el } = await mountApp({
    getBillBalance: vi
      .fn()
      .mockResolvedValueOnce(balanceOf())
      .mockResolvedValueOnce(balanceOf())
      .mockRejectedValue(new TypeError("offline")),
    previewBillPayment: refusingCash({
      code: "bill.unsent_dishes",
      billId: "wo-4",
      owners: [{ personId: "alex", name: "Alex", quantity: "2.000" }],
    }),
  });
  await openTable(el);
  await openDialog(el, "contribution");
  await type(el, "amount", "40.00");
  await type(el, "tendered", "40.00");
  await press(el, "[data-pay-continue]");
  await expect
    .poll(() => inDialog(el, "wt-form-actions")?.error)
    .toBe("This bill cannot be paid while it has unsent dishes.");
});
