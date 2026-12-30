import { liveReadFixture } from "../test/live-connection.js";
import { appRefusal } from "../test/order-refusal.js";
import { deferred } from "../test/clock-app.js";
import { TillApi as RealTillApi } from "./api/client.js";
import { ServerRouter, withServerTarget } from "./api/server-router.js";
import {
  billOf,
  bill120,
  balanceOf,
  paymentOf,
  cardPaymentOf,
  takenOf,
  wholeCard,
  invoiceOf,
  till,
  flush,
  emit,
  text,
  money,
  lock,
  shell,
  floor,
  dialog,
  closeBillPay,
  inDialog,
  choosePayWay,
  choosePayMethod,
  paymentStart,
  shownBalance,
  paidScreen,
  balanceShows,
  openTable,
  openDialog,
  type,
  press,
  takeBillPaymentFromDialog,
  readyBillCharge,
  answerOwnReceipt,
  deviceSheet,
  equipmentItem,
  equipmentWith,
  diskFullNotice,
  pollDiskNotice,
  roleOf,
  BAR_PRINTER,
  expectReaderChecks,
  readerReplies,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, pageAt, resetPage } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { SUBMIT_RETRY_PAUSE_MS } from "./state/draft-sync.js";
import { clockTime, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { CapabilityFlag } from "./layout.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentAsk,
  BillPaymentResult,
  BillPaymentView,
  TillSaleResult,
} from "./api/payments-api.js";
import { api, mountApp, sent } from "../test/bill-payment-app-fixture.js";

/** The confirmation's red line, as a person reads it: the dialog draws it above its footer. */
const confirmationLine = (el: TillApp) =>
  text(
    dialog(el)!
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-error]"),
  );

/** The confirmation offers Check again, with no link. */
function expectCheckAgainWithoutLink(el: TillApp): void {
  expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
  expect(inDialog(el, "[data-recovery]")).toBeNull();
}

describe("till-app: a bill payment on the card reader", () => {
  const readers = [
    { id: "5b1c3a52-0000-4000-8000-000000000001", name: "Bar", provider: "stripe_terminal" },
    { id: "5b1c3a52-0000-4000-8000-000000000002", name: "Terrace", provider: "stripe_terminal" },
  ];
  const withReader = {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "stripe_terminal",
      capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
      activeReaders: readers,
      defaultReaderId: readers[0]!.id,
    }),
    // Pay's device sheet shows the till holding Terrace, and Charge names it.
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue(
        equipmentWith(equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "stripe" })),
      ),
  };
  const cardPreview: AllocationPreview = {
    kind: "allocated",
    applied: "40.00",
    tip: "0.00",
    change: null,
    charged: "40.00",
  };
  const onReader = (
    outcome: BillPaymentResult["outcome"],
    state: BillPaymentView["state"],
    balance: Partial<BillBalance>,
  ): BillPaymentResult => ({
    ...takenOf({ method: "card", applied: "40.00", tendered: null, change: null, state }, balance),
    outcome,
  });

  it("a lost Charge releases the amount on automatic check", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const checkBillReaderPayment = vi.fn().mockRejectedValue({ code: "not_received" });
    const { el } = await mountApp({
      ...withReader,
      takeBillPayment,
      checkBillReaderPayment,
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await readyBillCharge(el);
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => inDialog(el, "wt-form-actions")?.error).toBe("Payment request failed.");
    expect(checkBillReaderPayment).toHaveBeenCalledWith(
      "wo-4",
      takeBillPayment.mock.calls[0]![1].submissionId,
      expect.objectContaining({ closeIfMissing: true }),
    );
    expect(inDialog(el, "[data-quiet-pay-card]")?.textContent).toContain(money("40.00"));
    expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
  });

  describe("refused by the till itself while no box answers", () => {
    /** A real client behind the router's refusal. The box goes silent before the confirm, or, with
     * `earlierUnanswered`, during the first attempt, which then gets no answer. */
    async function payWhileSilent(method: "cash" | "card", earlierUnanswered: boolean) {
      let answering = true;
      const router = new ServerRouter({
        origin: "https://deli.test",
        fetchImpl: async () => {
          if (!answering) throw new TypeError("Failed to fetch");
          return Response.json({ acceptingSales: true, term: 1 });
        },
      });
      await router.probeNow();
      const checking = earlierUnanswered && method === "card";
      const wire = vi.fn<typeof fetch>(async (url, init) => {
        if (earlierUnanswered && wire.mock.calls.length === 1) {
          answering = false;
          await router.probeNow();
          throw new TypeError("Failed to fetch");
        }
        if (checking) {
          if (String(url).endsWith("/check")) return Response.json({ billId: "wo-4" });
          if (init?.method === "GET")
            return Response.json(
              balanceOf({
                received: "40.00",
                outstanding: "80.00",
                payments: [
                  cardPaymentOf({ applied: "40.00", submissionId: sent()[0]!.submissionId }),
                ],
              }),
            );
        }
        return Response.json(
          method === "cash"
            ? takenOf(
                { applied: "40.00", change: "10.00" },
                { received: "40.00", outstanding: "80.00" },
              )
            : onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      });
      const client = new RealTillApi("", withServerTarget(wire, router));
      const takeBillPayment = vi.fn(client.takeBillPayment.bind(client));
      const checkBillReaderPayment = vi.fn(client.checkBillReaderPayment.bind(client));
      const { el } = await mountApp({
        takeBillPayment,
        checkBillReaderPayment,
        ...(method === "card"
          ? { ...withReader, previewBillPayment: vi.fn().mockResolvedValue(cardPreview) }
          : {}),
      });
      await openTable(el);
      await openDialog(el, "contribution");
      await type(el, "amount", "40");
      if (method === "cash") await type(el, "tendered", "50");
      else await choosePayMethod(el, "card");
      if (method === "card") await readyBillCharge(el);
      if (!earlierUnanswered) {
        answering = false;
        await router.probeNow();
      }
      await takeBillPaymentFromDialog(el);
      const last = checking ? checkBillReaderPayment : takeBillPayment;
      const attempts = earlierUnanswered && !checking ? 2 : 1;
      await expect.poll(() => last.mock.calls.length, { timeout: 5_000 }).toBe(attempts);
      await expect(last.mock.results[attempts - 1]!.value).rejects.toEqual({
        code: "server.waiting_sales",
        status: 503,
      });
      await expect.poll(() => inDialog(el, "wt-form-actions")?.error ?? "").not.toBe("");
      const said = inDialog(el, "wt-form-actions")!.error;
      const reachedBox = wire.mock.calls.length;

      answering = true;
      await router.probeNow();
      if (earlierUnanswered) await press(el, "[data-pay-confirm]");
      else await takeBillPaymentFromDialog(el);
      await expect.poll(() => last.mock.calls.length).toBe(attempts + 1);
      if (checking) {
        await expect.poll(() => paidScreen(el)?.sentence).toBe("€40.00 by card");
        expect(paidScreen(el)?.subtitle).toBe(`Bill 1 · ${money("80.00")} left`);
      } else await expect.poll(() => text(inDialog(el, "[data-pay-taken]"))).not.toBe("");
      const ids = sent().map((request) => request.submissionId);
      if (checking) {
        expectReaderChecks(api, 2);
        expect(wire.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
          ["https://deli.test/api/working-orders/wo-4/payments", "POST"],
          [`https://deli.test/api/working-orders/wo-4/payments/${ids[0]}/check`, "POST"],
          ["https://deli.test/api/working-orders/wo-4/payments", "GET"],
        ]);
      } else expect(checkBillReaderPayment).not.toHaveBeenCalled();
      return { said, reachedBox, ids, wire };
    }

    it.each(["cash", "card"] as const)(
      "says no box is taking sales for a first %s attempt, which never left the till, and sends it with the same id once one answers",
      async (method) => {
        const { said, reachedBox, ids, wire } = await payWhileSilent(method, false);
        expect(reachedBox).toBe(0);
        expect(said).toBe(codeMessage("server.waiting_sales"));
        expect(said).not.toBe(t("bill_pay.unconfirmed"));
        expect(new Set(ids).size).toBe(1);
        expect(wire).toHaveBeenCalledTimes(1);
      },
    );

    it.each(["cash", "card"] as const)(
      "keeps a %s payment unconfirmed when an earlier attempt got no answer, and checks it under the same id",
      async (method) => {
        const { said, reachedBox, ids, wire } = await payWhileSilent(method, true);
        expect(reachedBox).toBe(1);
        expect(said).toBe(t("bill_pay.unconfirmed"));
        expect(new Set(ids).size).toBe(1);
        expect(wire).toHaveBeenCalledTimes(method === "card" ? 3 : 2);
      },
    );
  });

  /** The box's card quote: the amount asked for, or, for the whole bill, what `outstanding` says. */
  const cardQuote = (outstanding: () => string) =>
    vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      const applied = ask.amount === undefined ? outstanding() : Number(ask.amount).toFixed(2);
      return { ...cardPreview, applied, charged: applied };
    });

  async function takeOnReader(
    reply: () => Promise<unknown>,
    overrides: Record<string, unknown> = {},
  ) {
    const { el } = await mountApp({
      ...withReader,
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      ...readerReplies(reply),
      ...overrides,
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    return el;
  }

  it.each([
    { code: "server.internal", status: 502 },
    { code: "server.internal", status: 404 },
    { status: 500 },
    {},
  ])(
    "A1399: keeps the same complete card confirmation after an uncertain server answer %j",
    async (error) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        )
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "80.00", outstanding: "40.00" }),
        );
      const el = await takeOnReader(takeBillPayment);

      expect(dialog(el)!.confirmationLocked).toBe(true);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(inDialog(el, "[data-pay-confirm]")!.textContent).toContain(t("bill_pay.recheck"));
      expect(sent()).toHaveLength(1);

      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 1);
      expect(dialog(el)!.confirmationLocked).toBe(true);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));

      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 2);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));

      await type(el, "amount", "40");
      await takeBillPaymentFromDialog(el);
      expect(sent()).toHaveLength(2);
      expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
      expect(sent()[1]!.amount).toBe(sent()[0]!.amount);
    },
  );

  it.each(["lost request", "server error"])(
    "keeps checking the original reader submission when the box has no record after a %s",
    async (failure) => {
      const lost = failure === "lost request";
      const el = await takeOnReader(
        vi
          .fn()
          .mockRejectedValueOnce(
            lost ? new TypeError("Failed to fetch") : { code: "server.internal", status: 502 },
          )
          .mockResolvedValueOnce(undefined)
          .mockResolvedValueOnce(
            onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
          ),
      );
      if (lost) await expect.poll(() => dialog(el)?.busy, { timeout: 10_000 }).toBe(false);
      else await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 1);
      expect(dialog(el)!.confirmationLocked).toBe(true);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 2);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    },
  );

  it("A1399: checks a cash payment under its original id after a server error", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal", status: 502 })
      .mockResolvedValueOnce(takenOf({}, { received: "40.00", outstanding: "80.00" }));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "40" });
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));

    await press(el, "[data-pay-confirm]");
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toEqual(sent()[0]);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it("keeps the reader Stop and charged-card advice usable before covering the till", async () => {
    let refuse!: (error: unknown) => void;
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((_, reject) => (refuse = reject)),
    );
    const cancelBillReaderPayment = vi.fn().mockResolvedValue({ outcome: "requested" });
    const equipment = equipmentWith(
      equipmentItem(readers[0]!.id, readers[0]!.name, { provider: "sumup" }),
    );
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipment);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const el = await takeOnReader(takeBillPayment, {
      getDeviceEquipment,
      cancelBillReaderPayment,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "sumup_cloud",
        capabilities: ["print-receipt", "integrated-card-payment"],
        activeReaders: readers.map((reader) => ({ ...reader, provider: "sumup_cloud" })),
        defaultReaderId: readers[0]!.id,
      }),
    });
    const diskWindow = () => el.shadowRoot!.querySelector("wt-stop-screen");
    getDeviceEquipment.mockResolvedValue({
      ...equipment,
      notices: [diskFullNotice],
    });
    await pollDiskNotice(el);
    expect(diskWindow()).toBeNull();
    const stop = inDialog(el, "[data-pay-cancel-reader]")!;
    await userEvent.click(stop.shadowRoot!.querySelector("button")!);
    expect(cancelBillReaderPayment).toHaveBeenCalledOnce();
    refuse({ code: "sale.charged_not_recorded", reason: "disk_full", status: 507 });
    await vi.waitFor(() =>
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full")),
    );
    expectCheckAgainWithoutLink(el);
    expect(diskWindow()).toBeNull();
    await closeBillPay(el);
    await vi.waitFor(() =>
      expect(diskWindow()?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy(),
    );
  });

  it("keeps Open recovery beside Check again when a charged card's refusal names a recovery page", async () => {
    const el = await takeOnReader(
      vi.fn().mockRejectedValue({
        code: "sale.charged_not_recorded",
        reason: "issuance_refused",
        recoveryUrl: "/recovery/fiscal-conflict",
        status: 409,
      }),
    );

    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(inDialog(el, "a[data-recovery]")?.getAttribute("href")).toBe(
      "/recovery/fiscal-conflict",
    );
  });

  it("A1399: keeps known-charge advice while checking the same payment after a full disk", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "sale.charged_not_recorded",
        reason: "disk_full",
        status: 507,
      })
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnReader(takeBillPayment);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(sent()).toHaveLength(1);
    expectCheckAgainWithoutLink(el);

    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 1);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it("A1399: a pending balance row does not erase known-charge advice", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "sale.charged_not_recorded",
        reason: "disk_full",
        status: 507,
      })
      .mockResolvedValueOnce(
        onReader("pending", "pending", { reserved: "40.00", outstanding: "80.00" }),
      )
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const getBillBalance = vi.fn(async () => {
      const original = sent().at(-1);
      return original === undefined
        ? balanceOf()
        : balanceOf({
            reserved: "40.00",
            outstanding: "80.00",
            payments: [
              paymentOf({
                submissionId: original.submissionId,
                method: "card",
                entry: "reader",
                state: "pending",
                applied: "40.00",
                tip: "0.00",
                tendered: null,
                change: null,
              }),
            ],
          });
    });
    const el = await takeOnReader(takeBillPayment, { getBillBalance });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
    expect(dialog(el)!.confirmationLocked).toBe(true);
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 1);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 2);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it.each([
    { code: "payment.provider_credential_rejected", status: 400 },
    { code: "clock.unusable", status: 409 },
  ])("A1399: a coded refusal with a pending row holds that submission %j", async (error) => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(
        onReader("pending", "pending", { reserved: "40.00", outstanding: "80.00" }),
      )
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      )
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "80.00", outstanding: "40.00" }),
      );
    const getBillBalance = vi.fn(async () => {
      const original = sent().at(-1);
      return original === undefined
        ? balanceOf()
        : balanceOf({
            reserved: "40.00",
            outstanding: "80.00",
            payments: [
              paymentOf({
                submissionId: original.submissionId,
                method: "card",
                entry: "reader",
                state: "pending",
                applied: "40.00",
                tip: "0.00",
                tendered: null,
                change: null,
              }),
            ],
          });
    });
    const el = await takeOnReader(takeBillPayment, { getBillBalance });
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
    expectCheckAgainWithoutLink(el);
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 1);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(confirmationLine(el)).toBe(
      `${t("card.payment_unconfirmed")} ${t("bill_pay.recheck_or_manager")}`,
    );
    expectCheckAgainWithoutLink(el);
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 2);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    await type(el, "amount", "40");
    await takeBillPaymentFromDialog(el);
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });

  it.each([
    ["phone", "a table's card"],
    ["wide till", "a table's card"],
    ["phone", "the card for a dish added to a reopened bill whose new customer waits"],
  ])(
    "on a %s, opens Paid and asks for one print when Check again finds %s approved after Back",
    async (device, card) => {
      const waits = card !== "a table's card";
      const [applied, before] = waits ? ["20.00", "100.00"] : ["120.00", "0.00"];
      const earlier = waits ? [paymentOf({ applied: before, tendered: before })] : [];
      const issued = { ...invoiceOf("120.00"), invoiceType: waits ? "F1" : "F2" } as const;
      // Holds the till's own recheck, so that only the press asks.
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => void vi.useRealTimers());
      if (device === "wide till") {
        await pageAt(1024, 768);
        onTestFinished(resetPage);
      }
      const answer = (state: "pending" | "received") => {
        const { submissionId } = sent()[0]!;
        const payment = cardPaymentOf({ id: "late", submissionId, applied, tip: "0.00", state });
        const held =
          state === "pending"
            ? ({ received: before, reserved: applied } as const)
            : ({ received: "120.00", status: "settled" } as const);
        const balance = balanceOf({
          outstanding: "0.00",
          ...held,
          payments: [...earlier, payment],
        });
        return { outcome: state === "pending" ? "timeout" : state, payment, balance };
      };
      const printReceipt = vi.fn().mockResolvedValue(undefined);
      const { el } = await mountApp({
        ...withReader,
        smallScreen: device === "phone",
        previewBillPayment: vi.fn().mockResolvedValue({ ...wholeCard, applied, charged: applied }),
        takeBillPayment: vi.fn(async () => answer("pending")),
        checkBillReaderPayment: vi.fn(async () => answer("received")),
        getBillBalance: vi.fn(async () =>
          sent().length === 0
            ? balanceOf({ received: before, outstanding: applied, payments: earlier })
            : answer("pending").balance,
        ),
        ...(waits && {
          getPartyBills: vi
            .fn()
            .mockResolvedValue([
              billOf({ outstanding: applied, hasPayments: true, reopened: true }),
            ]),
        }),
        getFiledTicket: vi.fn().mockResolvedValue(issued),
        printReceipt,
      });
      await openTable(el);
      await openDialog(el, "rest");
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => dialog(el)?.busy).toBe(false);
      await closeBillPay(el);
      await openDialog(el, "rest");
      expect(printReceipt).not.toHaveBeenCalled();

      const check = inDialog(el, "[data-quiet-pay-card]")!;
      expect(text(check)).toBe("Check again");
      check.click();

      const paid = () => el.shadowRoot!.querySelector("till-settlement-document-dialog");
      await expect.poll(() => paid()?.shadowRoot!.querySelector("till-paid-screen")).toBeTruthy();
      expect(dialog(el)).toBeNull();
      emit(paid()!, "settlement-close");
      await flush(el);
      expect(printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
      expect(sent()).toHaveLength(1);
    },
  );

  it("a payment Check again left pending still offers a manager once Pay is opened again", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "sale.charged_not_recorded", reason: "partial_refund" })
      .mockResolvedValueOnce(
        onReader("pending", "pending", { reserved: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnReader(takeBillPayment);
    const charged = t("bill_pay.charged_not_recorded");
    expect(confirmationLine(el)).toBe(charged);
    await press(el, "[data-pay-confirm]");
    expect(confirmationLine(el)).toBe(`${charged} ${t("bill_pay.recheck_or_manager")}`);

    await closeBillPay(el);
    await openDialog(el, "share");

    expect(confirmationLine(el)).toBe(`${charged} ${t("bill_pay.recheck_or_manager")}`);
    expectCheckAgainWithoutLink(el);
  });

  it("a later answer that the charged card cannot be recorded for another cause replaces the full disk, and offers a manager", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "sale.charged_not_recorded", reason: "disk_full" })
      .mockRejectedValue({ code: "sale.charged_not_recorded", reason: "issuance_refused" });
    const el = await takeOnReader(takeBillPayment);
    expect(confirmationLine(el)).toBe(t("sale.charged_disk_full"));

    await press(el, "[data-pay-confirm]");

    expect(confirmationLine(el)).toBe(
      `${t("bill_pay.charged_not_recorded")} ${t("bill_pay.recheck_or_manager")}`,
    );
  });

  it("A1399: a cash full-disk refusal without a row keeps the form unlocked", async () => {
    const { el } = await mountApp({
      takeBillPayment: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "40" });
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.disk_full"));
    expect(paymentStart(el)).not.toBeNull();
  });

  it("A1399: reopening a held payment keeps its known-charge advice", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue({
      code: "sale.charged_not_recorded",
      reason: "disk_full",
      status: 507,
    });
    const el = await takeOnReader(takeBillPayment);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));

    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    await openDialog(el, "share");

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
    expect(sent()).toHaveLength(1);
  });

  it.each([
    { code: "server.internal", status: 500 },
    { code: "storage.disk_full", status: 507 },
  ])("A1399: a failed recheck cannot replace an earlier known-charge warning %j", async (error) => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "sale.charged_not_recorded",
        reason: "disk_full",
        status: 507,
      })
      .mockRejectedValueOnce(error);
    const el = await takeOnReader(takeBillPayment);
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 1);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
  });

  it.each([
    ["clock_unusable", "bill_pay.charged_clock_unusable"],
    ["clock_unconfirmed", "bill_pay.charged_clock_unconfirmed"],
  ] as const)(
    "A1399: a charged clock stop retains its cause through a recheck: %s",
    async (reason, key) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code: "sale.charged_not_recorded", reason, status: 409 })
        .mockRejectedValueOnce({ code: "server.internal", status: 500 });
      const el = await takeOnReader(takeBillPayment);
      const expected = t(key);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(expected);
      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 1);
      expect(dialog(el)!.confirmationLocked).toBe(true);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(expected);
      expectCheckAgainWithoutLink(el);
    },
  );

  it.each(["reader.not_held", "reader.payment_in_progress", "device.profile_changed"])(
    "A1399: a known charge keeps its pending hold after a recheck refused %s",
    async (code) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({
          code: "sale.charged_not_recorded",
          reason: "disk_full",
          status: 507,
        })
        .mockRejectedValueOnce({ code, status: 409 })
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      const getBillBalance = vi.fn(async () => {
        const original = sent()[0];
        return original === undefined
          ? balanceOf()
          : balanceOf({
              reserved: "40.00",
              outstanding: "80.00",
              payments: [
                paymentOf({
                  submissionId: original.submissionId,
                  method: "card",
                  entry: "reader",
                  state: "pending",
                  applied: "40.00",
                  tip: "0.00",
                  tendered: null,
                  change: null,
                }),
              ],
            });
      });
      const el = await takeOnReader(takeBillPayment, { getBillBalance });
      await press(el, "[data-pay-confirm]");
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
      expect(dialog(el)!.confirmationLocked).toBe(true);
      expectReaderChecks(api, 1);
      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 2);
      expect(dialog(el)!.confirmationLocked).toBe(false);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    },
  );

  it("A1399: a received balance row ends a known-charge hold without another send", async () => {
    let received = false;
    const getBillBalance = vi.fn(async () => {
      const original = sent()[0];
      return original === undefined
        ? balanceOf()
        : balanceOf({
            received: received ? "40.00" : "0.00",
            reserved: received ? "0.00" : "40.00",
            outstanding: "80.00",
            payments: [
              paymentOf({
                submissionId: original.submissionId,
                method: "card",
                entry: "reader",
                state: received ? "received" : "pending",
                applied: "40.00",
                tip: "0.00",
                tendered: null,
                change: null,
              }),
            ],
          });
    });
    const el = await takeOnReader(
      vi
        .fn()
        .mockRejectedValue({ code: "sale.charged_not_recorded", reason: "disk_full", status: 507 }),
      { getBillBalance },
    );
    expect(dialog(el)!.confirmationLocked).toBe(true);
    received = true;
    await closeBillPay(el);
    await openDialog(el, "contribution");
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(inDialog(el, "wt-form-actions")!.error).toBe("");
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(sent()).toHaveLength(1);
  });

  async function knownChargeCompleted(
    getFiledTicket: unknown,
    overrides: Record<string, unknown> = {},
  ) {
    let received = false;
    const older = paymentOf({
      id: "older-payment",
      submissionId: "older-submission",
      applied: "80.00",
    });
    const getBillBalance = vi.fn(async () => {
      const original = sent()[0];
      return balanceOf({
        status: received ? "settled" : "open",
        received: received ? "120.00" : "80.00",
        reserved: original !== undefined && !received ? "40.00" : "0.00",
        outstanding: original === undefined ? "40.00" : "0.00",
        payments:
          original === undefined
            ? [older]
            : [
                older,
                paymentOf({
                  id: "original-payment",
                  submissionId: original.submissionId,
                  method: "card",
                  entry: "reader",
                  state: received ? "received" : "pending",
                  applied: "40.00",
                  tip: "0.00",
                  tendered: null,
                  change: null,
                }),
              ],
      });
    });
    const el = await takeOnReader(
      vi
        .fn()
        .mockRejectedValue({ code: "sale.charged_not_recorded", reason: "disk_full", status: 507 }),
      { getBillBalance, getFiledTicket, ...overrides },
    );
    expect(dialog(el)!.confirmationLocked).toBe(true);
    return {
      el,
      async finish() {
        received = true;
        await closeBillPay(el);
        await openDialog(el, "share", "settling");
      },
    };
  }

  it("A1399: a fully settled known charge reads its ticket without a card resend", async () => {
    const getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00"));
    const equipmentAt = (reader: (typeof readers)[number]) => {
      const equipment = equipmentWith(
        equipmentItem(reader.id, reader.name, { provider: "stripe" }),
      );
      return {
        ...equipment,
        roles: [...equipment.roles, roleOf("payment_slip", equipmentItem("slips", "Slips"), [])],
      };
    };
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentAt(readers[1]!));
    const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
    const { el, finish } = await knownChargeCompleted(getFiledTicket, {
      getDeviceEquipment,
      printPaymentSlip,
    });
    getDeviceEquipment.mockResolvedValue(equipmentAt(readers[0]!));
    await finish();
    expect(dialog(el)).toBeNull();
    const receipt = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    expect(receipt.paid?.reader).toBe("Terrace");
    const paid = receipt.shadowRoot!.querySelector("till-paid-screen")!;
    expect(paid.shadowRoot!.textContent).toContain(money("120.00"));
    expect(paid.textContent).not.toContain("Terrace");
    expect(paid.shadowRoot!.querySelector("[data-print-payment-slip]")?.textContent).toContain(
      money("40.00"),
    );
    expect([...paid.querySelectorAll("[data-history]")]).toMatchObject([
      { label: "Cash", value: money("80.00") },
      { label: "Card", value: money("40.00") },
    ]);
    await page.getByRole("button", { name: "Print payment slip" }).click({ timeout: 2000 });
    await expect
      .element(page.getByText("Slip sent to the printer"), { timeout: 2000 })
      .toBeVisible();
    expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "original-payment");
    expect(getFiledTicket).toHaveBeenCalledWith("wo-4");
    expect(sent()).toHaveLength(1);
  });

  it("A1399: a settled known charge stays recorded when reading its receipt fails", async () => {
    const { el, finish } = await knownChargeCompleted(
      vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    );
    await finish();
    expect(dialog(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).toBeNull();
    expect(appRefusal(el)?.textContent).toContain(t("bill_pay.ticket_unread"));
    expect(sent()).toHaveLength(1);
  });

  it.each(["received", "refused"] as const)(
    "A1399: a receipt read answered %s after another sign-in stays off that screen",
    async (outcome) => {
      let answer: (value: TillSaleResult) => void = () => {};
      let refuse: (error: unknown) => void = () => {};
      const getFiledTicket = vi.fn(
        () =>
          new Promise<TillSaleResult>((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      const { el, finish } = await knownChargeCompleted(getFiledTicket);
      await finish();
      expect(getFiledTicket).toHaveBeenCalledOnce();
      emit(shell(el), "logout");
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
      await flush(el);
      if (outcome === "received") answer(invoiceOf("120.00"));
      else refuse({ code: "server.internal", status: 500 });
      await flush(el);
      expect(dialog(el)).toBeNull();
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).toBeNull();
      expect(appRefusal(el)?.textContent ?? "").not.toContain(t("bill_pay.ticket_unread"));
      expect(sent()).toHaveLength(1);
    },
  );

  it("A532 leaves cash payment waits subject to the ordinary idle sign-out", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 30 }),
      takeBillPayment: vi.fn(() => new Promise(() => {})),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      emit(el, "pointerdown");
      await vi.advanceTimersByTimeAsync(30_000);
      expect((el as unknown as { operatorName: string }).operatorName).toBe("");
      expect(dialog(el)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("A532 leaves hand-keyed card waits subject to the ordinary idle sign-out", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 30 }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment: vi.fn(() => new Promise(() => {})),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "manual");
    await takeBillPaymentFromDialog(el);
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
    expect(sent()[0]).toMatchObject({ entry: "manual", method: "card" });
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      emit(el, "pointerdown");
      await vi.advanceTimersByTimeAsync(30_000);
      expect((el as unknown as { operatorName: string }).operatorName).toBe("");
      expect(dialog(el)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("A532 keeps its own reader payment signed in beyond the idle time, then restarts the full idle period", async () => {
    let answer!: (value: BillPaymentResult) => void;
    const take = vi.fn(
      () =>
        new Promise<BillPaymentResult>((resolve) => {
          answer = resolve;
        }),
    );
    const el = await takeOnReader(take, {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "stripe_terminal",
        capabilities: ["print-receipt", "integrated-card-payment"],
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
        inactivityTimeoutSeconds: 30,
      }),
    });
    expect(take).toHaveBeenCalledOnce();
    const operator = (el as unknown as { operatorName: string }).operatorName;
    expect(operator).not.toBe("");
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      emit(el, "pointerdown");
      await vi.advanceTimersByTimeAsync(30_001);
      expect((el as unknown as { operatorName: string }).operatorName).toBe(operator);
      answer(onReader("received", "received", { received: "40.00", outstanding: "80.00" }));
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
      await vi.advanceTimersByTimeAsync(29_999);
      expect((el as unknown as { operatorName: string }).operatorName).toBe(operator);
      await vi.advanceTimersByTimeAsync(1);
      expect((el as unknown as { operatorName: string }).operatorName).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["en-GB", "es-ES"])(
    "replays the same reader payment after a fingerprint refusal in %s",
    async (locale) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValue({ code: "fiscal.fingerprint_mismatch", status: 409 });
      const el = await takeOnReader(takeBillPayment);
      setLocale(locale);
      try {
        await flush(el);
        expect(inDialog(el, "wt-form-actions")!.error).toBe(
          codeMessage("fiscal.fingerprint_mismatch"),
        );
        expect(sent()).toHaveLength(1);
        const original = structuredClone(sent()[0]);
        expect(original).toMatchObject({
          method: "card",
          entry: "reader",
          readerId: readers[1]!.id,
          submissionId: expect.any(String),
        });
        expect(paymentStart(el)!.disabled).toBe(false);
        await takeBillPaymentFromDialog(el);
        expect(sent()).toEqual([original, original]);
        expect(
          el.shadowRoot!.querySelector("till-ticket-view, till-settlement-document-dialog"),
        ).toBeNull();
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it("charges the card on the reader the till holds, and shows the bill's new balance", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnReader(takeBillPayment);

    expect(sent()).toEqual([
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "contribution",
        amount: "40",
        method: "card",
        applied: "40.00",
        tip: "0.00",
        entry: "reader",
        readerId: readers[1]!.id,
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "40.00", "80.00"));
  });

  const stopErrors: Partial<Record<string, unknown>> = {
    "profile-refusal": { code: "device.forbidden_action", action: "pay", status: 403 },
    "request-timeout": { code: "server.internal", status: 408 },
    "server-error": { code: "server.internal", status: 500 },
    disconnected: new TypeError("Failed to fetch"),
  };
  it.each([
    ["requested", "declined", "No payment was taken.", "stripe"],
    ["unknown", "declined", "No payment was taken.", "stripe"],
    ["unknown", "declined", null, "stripe", "expired_card"],
    ["requested", "declined", "No payment was taken."],
    ["requested", "received", null],
    ["refused", "declined", null],
    ["unavailable", "declined", null],
    ["profile-refusal", "declined", null],
    ["request-timeout", "declined", null],
    ["server-error", "declined", null],
    ["disconnected", "declined", null],
  ] as const)(
    "keeps waiting after a %s stop and uses the original %s payment answer (case %#)",
    async (
      stopOutcome,
      finalOutcome,
      message,
      provider: "sumup" | "stripe" = "sumup",
      failureReason?: string,
    ) => {
      let settle!: (result: BillPaymentResult) => void;
      const takeBillPayment = vi.fn(
        () =>
          new Promise<BillPaymentResult>((resolve) => {
            settle = resolve;
          }),
      );
      const cancelBillReaderPayment = vi.fn().mockResolvedValue({ outcome: stopOutcome });
      const stopError = stopErrors[stopOutcome];
      if (stopError !== undefined) cancelBillReaderPayment.mockRejectedValueOnce(stopError);
      const sumUp = {
        getDeviceEquipment: vi
          .fn()
          .mockResolvedValue(
            equipmentWith(equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "sumup" })),
          ),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "sumup_cloud",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
          activeReaders: readers.map((reader) => ({ ...reader, provider: "sumup_cloud" })),
          defaultReaderId: readers[0]!.id,
        }),
      };
      const el = await takeOnReader(takeBillPayment, {
        cancelBillReaderPayment,
        ...(provider === "sumup" ? sumUp : withReader),
      });
      try {
        expect(text(inDialog(el, "[data-pay-cancel-reader]"))).toBe("Cancel payment");
        await press(el, "[data-pay-cancel-reader]");
        expect(cancelBillReaderPayment).toHaveBeenCalledWith(
          "wo-4",
          sent()[0]!.submissionId,
          expect.anything(),
        );
        expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
        const retry = stopOutcome === "refused";
        expect(inDialog(el, "[data-pay-cancel-reader]") !== null).toBe(retry);
        const status = inDialog(el, "[data-pay-stop-status]")!.textContent;
        if (stopOutcome === "profile-refusal") {
          expect(status).toContain(t("card_reader.not_set_up"));
        } else if (stopError !== undefined || stopOutcome === "unknown") {
          expect(status).toContain(t("bill_pay.stop_unknown"));
        } else if (stopOutcome === "unavailable") {
          expect(status?.trim()).toBe("The card reader is not ready to cancel the payment.");
        } else {
          expect(status).toContain(
            stopOutcome === "requested" ? "Stop requested" : "Could not stop the reader",
          );
        }
        if (stopOutcome === "refused") {
          await press(el, "[data-pay-cancel-reader]");
          expect(cancelBillReaderPayment).toHaveBeenCalledTimes(2);
          expect(cancelBillReaderPayment.mock.calls[1]!.slice(0, 2)).toEqual([
            "wo-4",
            sent()[0]!.submissionId,
          ]);
          expect(takeBillPayment).toHaveBeenCalledOnce();
        }
        const waiting = inDialog(el, "till-card-waiting")!;
        const prompt = waiting.shadowRoot!.querySelector("[data-pay-collecting]");
        expect(prompt !== null).toBe(
          stopOutcome === "refused" ||
            stopOutcome === "unavailable" ||
            stopOutcome === "profile-refusal",
        );
        expect(inDialog(el, "[data-pay-taken]")).toBeNull();
      } finally {
        settle(
          finalOutcome === "received"
            ? onReader("received", "received", { received: "40.00", outstanding: "80.00" })
            : { ...onReader("declined", "failed", {}), failureReason },
        );
        await flush(el);
      }
      if (finalOutcome === "received") {
        expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
      } else {
        expect(inDialog(el, "wt-form-actions")!.error).toBe(message ?? t("bill_pay.card_declined"));
        await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
      }
      expect(inDialog(el, "[data-pay-cancel-reader]")).toBeNull();
    },
  );

  it("says a declined card took nothing, above the action, and tries it again as a new payment", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValueOnce(onReader("declined", "failed", {}))
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnReader(takeBillPayment);

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.card_declined"));
    expect(inDialog(el, "[data-pay-taken]")).toBeNull();
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "0.00", "120.00"));
    await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
    expect(text(inDialog(el, "[data-quiet-pay-card]"))).toBe("Try again");

    await takeBillPaymentFromDialog(el);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it.each(["en-GB", "es-ES"])(
    "A1399: a replay recorded as failed does not claim the bank declined it in %s",
    async (locale) => {
      const takeBillPayment = vi
        .fn()
        .mockResolvedValueOnce(onReader("failed", "failed", {}))
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      const el = await takeOnReader(takeBillPayment);
      try {
        setLocale(locale);
        await flush(el);

        expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.payment_failed"));
        expect(inDialog(el, "[data-pay-taken]")).toBeNull();
        await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);

        await takeBillPaymentFromDialog(el);
        expect(sent()).toHaveLength(2);
        expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
        expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
      } finally {
        setLocale("en");
      }
    },
  );

  it("keeps the same card confirmation after a network failure followed by a server error", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await takeOnReader(takeBillPayment);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));

    takeBillPayment.mockRejectedValueOnce({ code: "server.internal", status: 503 });
    await press(el, "[data-pay-confirm]");
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
    expect(inDialog(el, "[data-pay-confirm]")!.textContent).toContain(t("bill_pay.recheck"));
    takeBillPayment.mockResolvedValueOnce(
      onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
    );
    await press(el, "[data-pay-confirm]");

    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(new Set(sent().map((request) => request.submissionId)).size).toBe(1);
  });

  it.each([409, 500])(
    "tries the card again as a new payment after a definitive profile-change refusal with status %s",
    async (status) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code: "device.profile_changed", status })
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      const el = await takeOnReader(takeBillPayment);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("device.profile_changed"));

      await takeBillPaymentFromDialog(el);

      expect(sent()).toHaveLength(2);
      expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    },
  );

  it.each(["reader.not_held", "reader.payment_in_progress"])(
    "tries the card again as a new payment after the reader refused to start it with %s",
    async (code) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code, status: 409 })
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      const el = await takeOnReader(takeBillPayment);
      if (code === "reader.not_held") {
        // Shown under Card reader in the device sheet, which opens; Charge is behind it.
        expect(dialog(el)!.equipmentErrors.card_terminal).toBe(t("bill_pay.reader_not_held"));
        expect(inDialog(el, "wt-form-actions")!.error).toBe("");
        deviceSheet(el)!.hide();
        await flush(el);
      } else expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage(code));

      await takeBillPaymentFromDialog(el);

      expect(sent()).toHaveLength(2);
      expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    },
  );

  it("says a reader that could not reach the card network took nothing", async () => {
    const el = await takeOnReader(
      vi.fn().mockResolvedValue(onReader("network_unavailable", "failed", {})),
    );
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.card_unreachable"));
  });

  async function lateContribution(allMethods = false) {
    const stream = liveReadFixture();
    let latest = balanceOf();
    const getBillBalance = vi.fn(async () => latest);
    const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
    const payment = cardPaymentOf({ applied: "40.00" });
    const pending = { ...payment, state: "pending" as const, receivedAt: null };
    const held = takenOf(pending, {
      reserved: "40.00",
      outstanding: "80.00",
      payments: [pending],
    });
    const terminal = equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "stripe" });
    const el = await takeOnReader(
      vi.fn(async () => {
        const { submissionId } = sent()[0]!;
        for (const row of [payment, pending, held.payment]) row.submissionId = submissionId;
        latest = held.balance;
        return { ...held, outcome: "timeout" };
      }),
      {
        getTill: allMethods
          ? vi.fn().mockResolvedValue({
              ...(await withReader.getTill()),
              capabilities: [
                "print-receipt",
                "take-cash",
                "integrated-card-payment",
                "hand-keyed-card-payment",
              ],
            })
          : withReader.getTill,
        getBillBalance,
        printPaymentSlip,
        previewBillPayment: cardQuote(() => latest.outstanding),
        readLiveEvents: stream.read,
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            roleOf("card_terminal", terminal, [terminal]),
            roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
          ],
        }),
      },
    );
    stream.event("ready");
    await flush(el);
    expect(dialog(el)!.taken?.pending).toBe("40.00");
    expect(paidScreen(el)).toBeNull();
    async function update(balance: BillBalance) {
      latest = balance;
      stream.event("change", '[{"type":"bill_payments"}]');
      await expect.poll(() => dialog(el)?.balance?.revision).toBe(balance.revision);
      await flush(el);
    }
    const confirm = (revision: number) =>
      update(balanceOf({ revision, received: "40.00", outstanding: "80.00", payments: [payment] }));
    const declined = { ...pending, state: "declined" as const };
    const decline = () => update(balanceOf({ revision: 1, payments: [declined] }));
    const checkDeclined = async () => {
      const result = takenOf(declined, { payments: [declined] });
      latest = result.balance;
      return result;
    };
    return {
      el,
      update,
      confirm,
      decline,
      checkDeclined,
      stream,
      printPaymentSlip,
      getBillBalance,
      payment,
      held,
    };
  }

  it("retries the balance on Paid without repeating the card payment", async () => {
    const { el, getBillBalance, confirm } = await lateContribution();
    await confirm(1);
    expect(paidScreen(el)).not.toBeNull();
    getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await dialog(el)!.rereadBalance!();
    await expect.poll(() => dialog(el)?.refusal?.code).toBe("unread");
    expect(paidScreen(el)?.querySelector("[data-first-read-failed]")?.textContent).toContain(
      t("server.none_answering"),
    );
    const router = new ServerRouter({ origin: location.origin, fetchImpl: vi.fn() });
    vi.spyOn(router, "waiting", "get").mockReturnValue(true);
    vi.spyOn(router, "noBoxAnswering", "get").mockReturnValue(true);
    el.router = router;
    await flush(el);
    expect(inDialog(el, "wt-banner[data-no-box]")).toBeNull();
    getBillBalance.mockClear();
    inDialog(el, "[data-first-read-retry]")!.click();
    await expect.poll(() => dialog(el)?.refusal).toBeNull();
    expect(getBillBalance).toHaveBeenCalledOnce();
    expect(paidScreen(el)).not.toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it("clears a failed balance read when Check again returns the balance", async () => {
    const { el, getBillBalance, held } = await lateContribution();
    getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await dialog(el)!.rereadBalance!();
    await flush(el);
    expect(dialog(el)?.refusal?.code).toBe("unread");
    api.checkBillReaderPayment = vi.fn().mockResolvedValue(held);
    await press(el, '[data-payment="pay-1"] [data-check-pending]');
    expect(dialog(el)?.refusal).toBeNull();
  });

  it("distinguishes a refused pending row check from an unknown payment and clears it on a reply", async () => {
    const { el, held } = await lateContribution();
    api.checkBillReaderPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        status: 403,
        permission: "payment.take",
      })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(held);
    const check = () => press(el, '[data-payment="pay-1"] [data-check-pending]');
    const line = () => inDialog(el, "[data-quiet-pay] wt-form-actions")!.error;
    await check();
    expect(line()).toBe(t("take_payment.not_permitted"));
    await check();
    expect(line()).toBe(t("bill_pay.unconfirmed"));
    await check();
    expect(line()).toBeFalsy();
    expect(sent()).toHaveLength(1);
  });

  it.each([
    ["replace", "cash"],
    ["replace", "card"],
    ["replace", "card", "10"],
    ["replace", "manual"],
    ["count-paid", "cash"],
  ] as const)(
    "replaces a fully held table card only on confirmation (%s, %s) #%#",
    async (decision, method, tip?: string) => {
      const { el, held, update } = await lateContribution(true);
      const waiting: BillPaymentView = { ...held.payment, canChoose: true, tip: "5.00" };
      const balance = {
        ...held.balance,
        revision: 2,
        received: "80.00",
        outstanding: "0.00",
        payments: [waiting],
      };
      await update(balance);
      expect(inDialog(el, '[data-quiet-pay-way="whole"]')).toHaveProperty("hint", money("40.00"));
      const line = () => inDialog(el, "[data-quiet-pay] wt-form-actions")!.error;
      expect(line()).toContain(money("45.00"));
      if (decision === "count-paid") {
        api.checkBillReaderPayment = vi
          .fn()
          .mockRejectedValue({ code: "clock.unconfirmed", status: 409 });
        await press(el, "[data-count-paid]");
        expect(line()).toContain("waiting for its time");
      }
      if (decision === "count-paid") {
        await pageAt(390, 844);
        setLocale("es");
        el.requestUpdate();
        await flush(el, 5);
        await document.fonts.ready;
        const check = inDialog(el, "[data-check-pending]")!;
        const count = inDialog(el, "[data-count-paid]")!;
        expect(text(check)).toBe(t("bill_pay.recheck"));
        const box = check.closest("li")!.getBoundingClientRect();
        expect(check.getBoundingClientRect().left - box.left).toBeGreaterThanOrEqual(8);
        expect(box.right - count.getBoundingClientRect().right).toBeGreaterThanOrEqual(8);
        expect(box.bottom - count.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(8);
        expect(check.getBoundingClientRect().top).toBe(count.getBoundingClientRect().top);
        for (const loading of [false, true]) {
          check.toggleAttribute("loading", loading);
          await flush(el);
          for (const label of [check, count]) {
            const range = document.createRange();
            range.selectNodeContents(label);
            expect
              .soft(range.getClientRects(), `${text(label)} (loading=${loading})`)
              .toHaveLength(1);
          }
        }
        check.removeAttribute("loading");
        await flush(el);
        check.style.fontSize = "150%";
        const height = (label: HTMLElement) =>
          label.shadowRoot!.querySelector("button")!.getBoundingClientRect().height;
        expect(height(check)).toBe(height(count));
      }
      const cashButton = () => inDialog(el, "[data-quiet-pay-cash]");
      expect(cashButton()?.disabled).toBe(false);
      expect(inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
      const payment = { ...held.payment, readerChoice: decision };
      const outstanding = decision === "replace" ? "40.00" : "0.00";
      api.previewBillPayment = tip
        ? vi.fn().mockResolvedValue({
            ...cardPreview,
            applied: outstanding,
            charged: "50.00",
            tip: "10.00",
          })
        : cardQuote(() => outstanding);
      if (tip) {
        await type(el, "cardTip", tip);
        expect.soft(text(inDialog(el, "[data-quiet-pay-card]"))).toContain(money("50.00"));
      }
      api.checkBillReaderPayment = vi.fn().mockResolvedValue({
        ...held,
        payment,
        balance: {
          ...balance,
          revision: 3,
          outstanding,
          reserved: decision === "replace" ? "0.00" : "40.00",
          payments: [payment],
        },
      });
      await press(el, "[data-quiet-pay-" + method + "]");
      expect(api.checkBillReaderPayment).toHaveBeenCalledWith(
        "wo-4",
        waiting.submissionId,
        expect.objectContaining({ choice: "replace" }),
      );
      if (method === "card") {
        expect(inDialog(el, "[data-pay-card-ask-take]")).toBeNull();
        await expect.poll(() => sent().length).toBe(2);
        expect(sent()[1]).toMatchObject({ applied: "40.00", entry: "reader" });
        if (tip) expect(sent()[1]).toMatchObject({ addedTip: tip });
        return;
      }
      if (decision === "count-paid") {
        const paid = paidScreen(el);
        expect(paid?.heading).toBe(t("paid.title"));
        expect(paid!.querySelector('[slot="result"] [data-check-pending]')).not.toBeNull();
        expect(
          paid!.shadowRoot!.querySelector(".large-success-mark")!.getClientRects(),
        ).toHaveLength(0);
      }
      if (method === "manual") await type(el, "externalRef", "op-7");
      else expect(!!inDialog(el, "[data-cash-pay]")).toBe(decision === "replace");
      expect(sent()).toHaveLength(1);
    },
  );

  it("offers a reader choice when time passes without a live payment event", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const { el, held, getBillBalance, update } = await lateContribution();
    const covered = { ...held.balance, revision: 2, received: "80.00", outstanding: "0.00" };
    await update(covered);
    expect(inDialog(el, "[data-count-paid]")).toBeNull();
    getBillBalance.mockResolvedValue({
      ...covered,
      payments: [{ ...held.payment, canChoose: true }],
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await flush(el);
    expect(inDialog(el, "[data-count-paid]")).not.toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it.each([
    "declined",
    "received",
    "split",
    "short",
    "covered",
    "tip",
    "two",
    "two-charged",
  ] as const)(
    "follows a counted card on its receipt until the reader answers %s",
    async (state) => {
      const { el, held, update, getBillBalance, stream, printPaymentSlip } =
        await lateContribution();
      const earlier =
        state === "split"
          ? [paymentOf({ id: "cash", submissionId: "cash", applied: "80.00", tendered: "80.00" })]
          : [];
      const waiting: BillPaymentView = { ...held.payment, canChoose: true };
      const full = {
        ...held.balance,
        revision: 2,
        outstanding: "0.00",
        received: "80.00",
        payments: [...earlier, waiting],
      };
      await update(full);
      const at = "2026-12-16T19:14:00.000Z";
      const payment = {
        ...held.payment,
        tip: state === "tip" ? "5.00" : "0.00",
        readerChoice: "count-paid" as const,
        readerCheckedAt: at,
      };
      const other = { ...payment, id: "second", submissionId: "second-send", applied: "80.00" };
      const balance = {
        ...full,
        ...(state.startsWith("two") ? { received: "0.00", reserved: "120.00" } : {}),
        revision: 3,
        saleId: "sale",
        payments: state.startsWith("two") ? [payment, other] : [...earlier, payment],
      };
      getBillBalance.mockResolvedValue(balance);
      api.getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00"));
      api.getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "done", printerName: "Bar" });
      const check = vi.fn().mockResolvedValue({ ...held, payment, balance });
      api.checkBillReaderPayment = check;
      await press(el, "[data-count-paid]");
      const result = () =>
        el
          .shadowRoot!.querySelector("till-settlement-document-dialog")
          ?.shadowRoot?.querySelector("till-paid-screen");
      await expect.poll(result).toBeTruthy();
      const screen = result()!;
      expect(text(screen)).toContain(state === "tip" ? "€45.00 by card" : "€40.00 by card");
      expect(text(screen)).toContain(t("bill_pay.counted_pending"));
      expect(text(screen)).toContain(`Last checked ${clockTime(Date.parse(at))}.`);
      await expect
        .poll(() => text(screen.querySelector(".receipt-status")))
        .toBe("Receipt printed on Bar");
      const tick = () =>
        screen.shadowRoot!.querySelector(".large-success-mark")!.getClientRects().length;
      expect(tick()).toBe(0);
      expect(screen.shadowRoot!.querySelector("[data-print-payment-slip]")).toBeNull();
      const amountSize = (root: ParentNode) =>
        getComputedStyle(
          root.querySelector("wt-amount-block")!.shadowRoot!.querySelector('[part="amount"]')!,
        ).fontSize;
      expect(amountSize(screen)).toBe(amountSize(screen.shadowRoot!));
      if (state === "tip") expect(text(screen.querySelector(".paid-facts"))).toContain("€5.00");
      const two = state.startsWith("two");
      const charged = state === "split" || state === "received" || state === "two-charged";
      const settled = !two && (charged || state === "covered");
      const applied = state === "short" ? "30.00" : payment.applied;
      const answer: BillPaymentView = {
        ...payment,
        readerChoice: undefined,
        applied,
        state: charged || state === "short" ? "received" : "declined",
      };
      const received = state === "short" ? "110.00" : settled ? "120.00" : "80.00";
      const final: BillBalance = {
        ...balance,
        reserved: two ? "80.00" : "0.00",
        payments: two ? [answer, other] : [...earlier, answer],
        received: two ? (charged ? "40.00" : "0.00") : received,
        outstanding: charged || settled ? "0.00" : state === "short" ? "10.00" : "40.00",
        status: settled ? "settled" : "placed",
      };
      getBillBalance.mockResolvedValue(final);
      const again = screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-rest]")!;
      expect(text(again)).toBe(t("bill_pay.recheck"));
      if (two) {
        check.mockResolvedValueOnce({ payment: answer, balance: final });
        again.click();
        await expect.poll(() => text(screen)).toContain("€80.00 by card");
        if (!charged) {
          expect(screen.heading).toBe(t("bill_pay.balance"));
          expect(text(screen.querySelector("[data-pay-outstanding]"))).toContain("€40.00");
          expect(screen.shadowRoot!.textContent).toContain("was declined.");
        }
        expect(tick()).toBe(0);
        expect(text(screen)).toContain("€80.00 by card");
        expect(screen.payRest).toBe(t("bill_pay.recheck"));
        screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
        await expect.poll(() => screen.isConnected).toBe(false);
        getBillBalance.mockClear();
        const orderReads = vi.mocked(api.getTabLines).mockClear();
        stream.event("change", '[{"type":"bill_payments"}]');
        await expect.poll(() => orderReads.mock.calls.length).toBeGreaterThan(0);
        await flush(el, 10);
        expect(getBillBalance).not.toHaveBeenCalled();
        return;
      }
      const reading = deferred<unknown>();
      check.mockReturnValueOnce(reading.promise);
      again.focus();
      again.click();
      await flush(el);
      expect.soft(again).toHaveProperty("loading", true);
      reading.resolve({ payment: answer, balance: final, outcome: answer.state });
      await expect.poll(() => screen.payRest).toBeNull();
      expect(check).toHaveBeenLastCalledWith(
        "wo-4",
        payment.submissionId,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(text(screen)).not.toContain(t("bill_pay.counted_pending"));
      expect.soft(screen.matches(":focus-within")).toBe(true);
      expect.soft(screen.querySelector('[slot="result"] [role="alert"]')).toBeNull();
      if (state === "covered") expect(screen.querySelector("[data-pay-outstanding]")).toBeNull();
      else if (!charged)
        expect
          .soft(getComputedStyle(screen.querySelector("[data-pay-outstanding] dd")!).marginLeft)
          .toBe("0px");
      expect(tick()).toBe(charged ? 1 : 0);
      const slip = screen.shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]");
      if (charged) {
        if (state === "split") {
          expect(screen.shadowRoot!.textContent).toContain("€120.00");
          expect([...screen.querySelectorAll("[data-history]")]).toMatchObject([
            { label: "Cash", value: "€80.00" },
            { label: "Card", value: "€40.00" },
          ]);
        } else {
          expect(screen.shadowRoot!.textContent).toContain("€40.00 by card");
          expect.soft(text(screen.querySelector(".paid-facts"))).toContain("Paid by");
        }
        expect(slip).toBeTruthy();
        slip!.click();
        await vi.waitFor(() => expect(printPaymentSlip).toHaveBeenCalledWith("wo-4", payment.id));
      } else if (state === "short") {
        expect(text(screen)).toContain("The earlier card payment of €30.00 was successful.");
        const line = screen.querySelector('[slot="result"]')!;
        expect(getComputedStyle(line).textAlign).toBe("center");
        expect(getComputedStyle(line).marginTop).toBe("16px");
        expect(getComputedStyle(line).color).toBe(
          getComputedStyle(screen.querySelector(".receipt-status")!).color,
        );
        expect(text(screen.querySelector("[data-pay-outstanding]"))).toContain("€10.00");
      } else if (state === "covered") expect(text(screen)).not.toContain("still owed");
      else if (state === "tip") {
        expect(screen.shadowRoot!.textContent).toContain(
          "The earlier card payment of €45.00 was declined. €40.00 is still owed.",
        );
        expect(text(screen.querySelector("[data-pay-outstanding]"))).toContain("€40.00");
      } else
        expect(
          text(screen.shadowRoot!.querySelector('[slot="footer"] [slot="message"]')),
        ).toContain("The earlier card payment of €40.00 was declined.");
      expect(sent()).toHaveLength(1);
    },
  );

  it("counts the original pending card only when offered and keeps Check again", async () => {
    const { el, held } = await lateContribution();
    const row = '[data-payment="pay-1"] ';
    const count = row + "[data-count-paid]";
    expect(inDialog(el, count)).toBeNull();
    const reply = (payment: BillPaymentView) => ({
      ...held,
      payment,
      balance: { ...held.balance, payments: [payment] },
    });
    const check = vi
      .fn()
      .mockResolvedValueOnce(reply({ ...held.payment, canChoose: true }))
      .mockRejectedValueOnce({ code: "clock.unconfirmed", status: 409 })
      .mockResolvedValueOnce(reply({ ...held.payment, readerChoice: "count-paid" }));
    api.checkBillReaderPayment = check;
    await press(el, row + "[data-check-pending]");
    expect(text(inDialog(el, count))).toContain("Count as paid");
    await press(el, count);
    expect(inDialog(el, "[data-quiet-pay] wt-form-actions")!.error).toBe(
      "Payment not recorded: the box is waiting for its time to be confirmed. The order stays open.",
    );
    expect(inDialog(el, row + "[data-check-pending]")).not.toBeNull();
    await press(el, count);
    expect(check).toHaveBeenLastCalledWith(
      "wo-4",
      held.payment.submissionId,
      expect.objectContaining({ choice: "count-paid" }),
    );
    expect(inDialog(el, count)).toBeNull();
    expect(inDialog(el, row + "[data-check-pending]")).not.toBeNull();
    expect(text(inDialog(el, "[data-payment]"))).toContain("Pending: no answer yet");
    expect(sent()).toHaveLength(1);
  });

  it("shows the last check and a decision made on another till without charging again", async () => {
    const { el, held } = await lateContribution();
    const row = () => text(inDialog(el, '[data-payment="pay-1"]'));
    expect(row()).not.toContain("Last checked");
    const at = "2026-12-16T19:14:00.000Z";
    const payment = { ...held.payment, readerCheckedAt: at, readerChoice: "count-paid" };
    api.checkBillReaderPayment = vi.fn().mockResolvedValue({
      ...held,
      payment,
      balance: { ...held.balance, payments: [payment] },
    });
    await press(el, '[data-payment="pay-1"] [data-check-pending]');
    expect(row()).toContain(`Last checked ${clockTime(Date.parse(at))}.`);
    expect(row()).toContain("Pending: no answer yet");
    expect(inDialog(el, '[data-payment="pay-1"] [data-check-pending]')).not.toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it("checks the pending row without charging again and releases a declined amount", async () => {
    const { el, payment, checkDeclined } = await lateContribution();
    const check = vi.fn(checkDeclined);
    api.checkBillReaderPayment = check;
    const selector = '[data-payment="pay-1"] [data-check-pending]';
    expect(inDialog(el, selector)).not.toBeNull();
    await press(el, selector);
    await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("120.00"));
    expect(check).toHaveBeenCalledWith("wo-4", payment.submissionId, expect.anything());
    expect(sent()).toHaveLength(1);
    expect(inDialog(el, selector)).toBeNull();
    expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
  });

  it("asks on Pay before taking another card and keeps the amount on Back", async () => {
    const { el } = await lateContribution(true);
    await readyBillCharge(el);
    expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    expect(inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("80.00"));
    expect(inDialog(el, "[data-pay-uncertain], [data-pay-reserved]")).toBeNull();
    expect(inDialog(el, "[data-payment]")!.querySelector("wt-menu-row")!.label).toBe(
      "Card · " + money("40.00"),
    );
    expect(text(inDialog(el, "[data-payment]"))).toContain(t("bill_pay.refund_waiting"));
    const pending = inDialog(el, "[data-check-pending]")!;
    expect(pending.getBoundingClientRect().bottom).toBeLessThan(
      inDialog(el, "[data-quiet-pay-way]")!.getBoundingClientRect().top,
    );
    await choosePayWay(el, "contribution");
    await type(el, "amount", "25");
    await userEvent.click(await readyBillCharge(el));
    await expect.poll(() => inDialog(el, "[data-quiet-pay] [data-pay-card-ask]")).not.toBeNull();
    expect(inDialog(el, 'input[name="way"]')).toBeNull();
    expect(inDialog(el, "[data-quiet-pay] wt-top-bar till-device-sheet")).not.toBeNull();
    const question = inDialog(el, "[data-pay-card-ask]")!;
    const warning = question.previousElementSibling;
    expect(warning).toHaveProperty("error", t("deferred_close.payment_unconfirmed"));
    expect(warning!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      question.getBoundingClientRect().top,
    );
    await press(el, "[data-pay-card-ask-back]");
    expect(sent()).toHaveLength(1);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("25.00"));
    await userEvent.click(await readyBillCharge(el));
    await press(el, "[data-pay-card-ask-take]");
    await expect.poll(() => sent().length).toBe(2);
    expect(sent()[1]).toMatchObject({ kind: "contribution", amount: "25", entry: "reader" });
  });

  it("keeps Pay open and shows the amount still owed after a late decline", async () => {
    const { el, decline } = await lateContribution();
    await decline();
    await readyBillCharge(el);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("120.00"));
    expect(text(inDialog(el, '[data-payment="pay-1"]'))).toContain(t("bill_pay.state_declined"));
    expect(paidScreen(el)).toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
    expect(inDialog(el, "[data-quiet-pay] wt-form-actions")?.error).toBeTruthy();
    expect(inDialog(el, "[data-pay-taken]")).toBeNull();
  });

  it("keeps the next guest's amount focused after a late decline", async () => {
    const { el, decline } = await lateContribution();
    await choosePayWay(el, "contribution");
    expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
    await type(el, "amount", "25");
    const amount = inDialog(el, 'wt-price-input[name="amount"]')!;
    const field = amount.shadowRoot!.querySelector("input")!;
    field.focus();
    await decline();
    expect(paidScreen(el)).toBeNull();
    expect(field.matches(":focus")).toBe(true);
    expect(amount).toHaveProperty("value", "25");
    const refusal = () => inDialog(el, ".amount-pay-figures .form-message")?.textContent ?? "";
    expect(refusal()).toBeTruthy();
    await type(el, "amount", "26");
    await expect.poll(refusal).toBe("");
    expect(inDialog(el, "[data-pay-taken]")).toBeNull();
  });

  it("does not open Paid for an older reader contribution reply after settlement", async () => {
    const { el, getBillBalance, payment } = await lateContribution();
    const earlier = deferred<BillBalance>();
    getBillBalance.mockReturnValueOnce(earlier.promise);
    const read = dialog(el)!.rereadBalance!();
    getBillBalance.mockResolvedValue(
      balanceOf({
        status: "settled",
        received: "120.00",
        outstanding: "0.00",
        payments: [
          payment,
          cardPaymentOf({ id: "pay-2", submissionId: "sub-2", applied: "80.00" }),
        ],
      }),
    );
    await dialog(el)!.rereadBalance!();
    await flush(el);
    expect(paidScreen(el)).toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
    earlier.resolve(balanceOf({ received: "40.00", outstanding: "80.00", payments: [payment] }));
    await read;
    await flush(el);
    expect(paidScreen(el)).toBeNull();
  });

  it("shows Paid on a wide till when a live update confirms a reader contribution after timeout", async () => {
    const { el, confirm, printPaymentSlip } = await lateContribution();
    await confirm(1);
    expect(paidScreen(el)?.sentence).toBe("€40.00 by card");
    expect(paidScreen(el)?.next).toContain("€80.00");
    await confirm(2);
    expect(paidScreen(el)?.next).toContain("€80.00");
    await press(el, "[data-print-payment-slip]");
    expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "pay-1");
  });

  it("keeps an empty amount open if the previous guest’s card confirms before the first key", async () => {
    const { el, confirm } = await lateContribution();
    await choosePayWay(el, "contribution");
    await confirm(1);
    expect(paidScreen(el)).toBeNull();
    expect(inDialog(el, '[data-amount-pay] wt-price-input[name="amount"]')).toHaveProperty(
      "value",
      "",
    );
    emit(inDialog(el, "[data-amount-pay] wt-top-bar")!, "wt-back");
    await expect.poll(() => inDialog(el, "[data-amount-pay]")).toBeNull();
    expect(paidScreen(el)).not.toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).not.toBeNull();
  });

  it("offers the slip if the reader replies after Back from an empty amount", async () => {
    const { el, confirm } = await lateContribution();
    await choosePayWay(el, "contribution");
    emit(inDialog(el, "[data-amount-pay] wt-top-bar")!, "wt-back");
    await expect.poll(() => inDialog(el, "[data-amount-pay]")).toBeNull();
    await confirm(1);
    expect(paidScreen(el)).not.toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).not.toBeNull();
  });

  it("keeps the next guest's amount when the last guest's reader contribution confirms late", async () => {
    const { el, confirm } = await lateContribution();
    await choosePayWay(el, "contribution");
    expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
    await type(el, "amount", "25");
    await answerOwnReceipt(el, "yes");
    const amount = inDialog(el, 'wt-price-input[name="amount"]')!;
    const field = amount.shadowRoot!.querySelector("input")!;
    field.focus();
    await confirm(1);
    expect(paidScreen(el)).toBeNull();
    expect(field.matches(":focus")).toBe(true);
    expect(amount).toHaveProperty("value", "25");
    expect(inDialog(el, "[data-amount-pay] [data-pay-taken]")).not.toBeNull();
    expect(inDialog(el, 'wt-segmented-control[name="ownReceipt"]')).toHaveProperty(
      "value",
      "separate",
    );
    expect(sent()).toHaveLength(1);
  });

  it("does not jump to Paid on a later update after the next guest clears their amount", async () => {
    const { el, confirm } = await lateContribution();
    await choosePayWay(el, "contribution");
    await type(el, "amount", "25");
    await confirm(1);
    await type(el, "amount", "");
    await confirm(2);
    expect(paidScreen(el)).toBeNull();
    expect(inDialog(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "");
  });

  it("shows a card still at the reader as in progress with its amount held on the bill, prints no slip, and reads the bill again", async () => {
    const getTabLines = vi.fn().mockResolvedValue({ lines: bill120, revision: 0 });
    const readsAtTake: number[] = [];
    let outstanding = "120.00";
    const takeBillPayment = vi.fn(async () => {
      readsAtTake.push(getTabLines.mock.calls.length);
      outstanding = "80.00";
      return onReader("timeout", "pending", { reserved: "40.00", outstanding });
    });
    const printer = equipmentItem("slips", "Slips");
    const terminal = equipmentItem(readers[1]!.id, readers[1]!.name, {
      provider: "stripe",
    });
    const el = await takeOnReader(takeBillPayment, {
      getTabLines,
      previewBillPayment: cardQuote(() => outstanding),
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [
          roleOf("card_terminal", terminal, [terminal]),
          roleOf("payment_slip", printer, [printer]),
        ],
      }),
    });

    expect(takeBillPayment.mock.calls).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ method: "card", entry: "reader" });
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "0.00", "80.00", "40.00"));
    expect(text(inDialog(el, "[data-pay-uncertain]"))).toContain(money("40.00"));
    expect(text(inDialog(el, "[data-pay-reserved]"))).toContain(money("40.00"));
    await readyBillCharge(el);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("80.00"));
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
    expect(paymentStart(el)).not.toBeNull();
    expect(getTabLines.mock.calls.length).toBeGreaterThan(readsAtTake[0]!);
  });

  it("offers no reader to a handheld whose profile lacks integrated card payment: its card is keyed on a separate terminal", async () => {
    const phoneFormFactor = "pos" as const;
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: phoneFormFactor,
        capabilities: ["print-receipt", "hand-keyed-card-payment"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "d1",
        name: "Mobile",
        formFactor: "pos",
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment,
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const grid = el;
    emit(grid.shadowRoot!.querySelector("till-table-order-screen")!, "bill-pay", {
      way: "contribution",
      lines: [],
    });
    await flush(el);
    await type(el, "amount", "40");
    await expect.poll(() => inDialog(el, "[data-pay-own-receipt]")).not.toBeNull();
    await answerOwnReceipt(el, "no");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
    await choosePayMethod(el, "manual");

    expect(inDialog(el, 'wt-input[name="externalRef"]')).not.toBeNull();
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => sent().map(({ entry }) => entry)).toEqual(["manual"]);
  });

  it("offers no reader to a till whose profile lacks integrated card payment: its card is keyed on a separate terminal", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        ),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "manual");

    expect(inDialog(el, 'wt-input[name="externalRef"]')).not.toBeNull();
    await takeBillPaymentFromDialog(el);
    expect(sent()[0]!.entry).toBe("manual");
  });

  it("a contribution on a terminal the box does not talk to, refused for a full disk, adds the card advice", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "manual");
    await takeBillPaymentFromDialog(el);

    expect(sent()[0]!.entry).toBe("manual");
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.disk_full_manual_card"));
    expect(dialog(el)!.confirmationLocked).toBe(false);
  });

  it("a contribution on a terminal the box does not talk to, refused because this is no longer the main server, adds the card advice", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment: vi
        .fn()
        .mockRejectedValue({ code: "fiscal.chain_handed_over", status: 409, nodeId: "this-box" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "manual");
    await takeBillPaymentFromDialog(el);

    expect(sent()[0]!.entry).toBe("manual");
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.chain_handed_over_manual_card"));
  });

  /** A handheld whose profile declares the integrated reader, taking a card on the second reader. */
  async function takeOnHandheldReader(takeBillPayment: unknown): Promise<TillApp> {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: "pos",
        capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "d1",
        name: "Mobile",
        formFactor: "pos",
      }),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue(
          equipmentWith(equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "stripe" })),
        ),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment,
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const grid = el;
    emit(grid.shadowRoot!.querySelector("till-table-order-screen")!, "bill-pay", {
      way: "contribution",
      lines: [],
    });
    await flush(el);
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    return el;
  }

  it("charges the card on the reader named in a handheld's equipment when its profile has the reader", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnHandheldReader(takeBillPayment);

    expect(sent()).toEqual([
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "contribution",
        amount: "40",
        method: "card",
        applied: "40.00",
        tip: "0.00",
        entry: "reader",
        readerId: readers[1]!.id,
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it("tells a handheld the same as a till when the server refuses the device the reader", async () => {
    const refused = { code: "device.forbidden_action", status: 403, action: "pay" };
    const says = t("card_reader.not_set_up");
    const onTill = await takeOnReader(vi.fn().mockRejectedValue(refused));
    expect(inDialog(onTill, "wt-form-actions")!.error).toBe(says);
    cleanupWidgets();

    const onHandheld = await takeOnHandheldReader(vi.fn().mockRejectedValue(refused));
    expect(inDialog(onHandheld, "wt-form-actions")!.error).toBe(says);
  });

  it("says the profile does not allow it, not that the reader is not set up, for another refused action", async () => {
    const refused = {
      code: "device.forbidden_action",
      status: 403,
      action: "hand-keyed-card-payment",
    };
    const el = await takeOnReader(vi.fn().mockRejectedValue(refused));
    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("device.forbidden_action"));
    expect(inDialog(el, "wt-form-actions")!.error).not.toBe(t("card_reader.not_set_up"));
  });

  it("stops saying to tap or insert the card once the reader payment is refused", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    const el = await takeOnReader(
      vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    );
    const prompt = () =>
      inDialog(el, "till-card-waiting")?.shadowRoot?.querySelector("[data-pay-collecting]") ?? null;
    expect(text(prompt())).toBe("Tap or insert the card");

    refuse({ code: "device.forbidden_action", status: 403, action: "pay" });
    await flush(el);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("card_reader.not_set_up"));
    expect(prompt()).toBeNull();
  });

  describe("till-app: the charge names the reader the handheld's row shows", () => {
    /** A handheld with a checked 40.00 card quote or a 40.00 cash confirmation. */
    async function handheldConfirming(
      takeBillPayment: unknown,
      method: "card" | "cash",
    ): Promise<TillApp> {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: "pos",
          capabilities: [
            "print-receipt",
            "integrated-card-payment",
            "take-cash",
          ] as CapabilityFlag[],
          cardProvider: "stripe_terminal",
          activeReaders: readers,
          defaultReaderId: readers[0]!.id,
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "d1",
          name: "Mobile",
          formFactor: "pos",
        }),
        getDeviceEquipment: vi
          .fn()
          .mockResolvedValue(
            equipmentWith(equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "stripe" })),
          ),
        ...(method === "card"
          ? { previewBillPayment: vi.fn().mockResolvedValue(cardPreview) }
          : {}),
        takeBillPayment,
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-table-order-screen")!, "bill-pay", {
        way: "contribution",
        lines: [],
      });
      await flush(el);
      await type(el, "amount", "40");
      await choosePayMethod(el, method);
      if (method === "cash") {
        await type(el, "tendered", "50");
        await press(el, "[data-pay-continue]");
      } else await readyBillCharge(el);
      return el;
    }

    async function confirm(el: TillApp, detail?: Record<string, unknown>): Promise<void> {
      const pay = dialog(el)!;
      const quote = pay.asked === null ? pay.checkedQuote : null;
      emit(pay, "bill-pay-confirm", quote === null ? detail : { ...detail, quote });
      await flush(el);
    }

    const received = () =>
      onReader("received", "received", { received: "40.00", outstanding: "80.00" });

    it("a confirm carrying the row's reader charges that reader", async () => {
      const el = await handheldConfirming(vi.fn().mockResolvedValue(received()), "card");
      await confirm(el, { readerId: readers[1]!.id });

      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({
        method: "card",
        entry: "reader",
        readerId: readers[1]!.id,
      });
    });

    it("a confirm carrying no reader sends the card entry as asked", async () => {
      const el = await handheldConfirming(vi.fn().mockResolvedValue(received()), "card");
      await confirm(el);

      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ method: "card", entry: "reader" });
      expect(sent()[0]).not.toHaveProperty("readerId");
    });

    it("a cash payment sends no reader even when the confirm names one", async () => {
      const el = await handheldConfirming(
        vi
          .fn()
          .mockResolvedValue(
            takenOf(
              { method: "cash", applied: "40.00", tendered: "50.00", change: "10.00" },
              { received: "40.00", outstanding: "80.00" },
            ),
          ),
        "cash",
      );
      await confirm(el, { readerId: readers[1]!.id });

      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ method: "cash" });
      expect(sent()[0]).not.toHaveProperty("readerId");
      expect(sent()[0]).not.toHaveProperty("entry");
    });

    it.each([
      ["names another reader", { readerId: readers[0]!.id }],
      ["names no reader", undefined],
    ])(
      "a locked card whose confirm %s checks only the first submission",
      async (_label, resendDetail) => {
        const answers: ((error: unknown) => void)[] = [];
        const takeBillPayment = vi.fn(
          () => new Promise<BillPaymentResult>((_resolve, reject) => answers.push(reject)),
        );
        const el = await handheldConfirming(takeBillPayment, "card");
        const check = vi.fn(
          () => new Promise<BillPaymentResult>((_resolve, reject) => answers.push(reject)),
        );
        api.checkBillReaderPayment = check;
        await confirm(el, { readerId: readers[1]!.id });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            answers[attempt]!(new TypeError("Failed to fetch"));
            await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
          }
        } finally {
          vi.useRealTimers();
        }
        answers[2]!(new TypeError("Failed to fetch"));
        await flush(el);
        expect(dialog(el)!.confirmationLocked).toBe(true);
        expectReaderChecks(api, 2);
        expect(sent()[0]!.readerId).toBe(readers[1]!.id);

        await confirm(el, resendDetail);
        expectReaderChecks(api, 3);
      },
    );
  });

  describe("till-app: a reader refusal that cannot speak for an earlier attempt (A796 default 7)", () => {
    const received = () =>
      onReader("received", "received", { received: "40.00", outstanding: "80.00" });
    const shownText = (root: ParentNode): string =>
      [...root.querySelectorAll("*")]
        .map((node) => (node.shadowRoot === null ? "" : shownText(node.shadowRoot)))
        .join(" ") + ` ${root.textContent ?? ""}`;

    // Each send waits to be answered, so only the retry pauses run on fake timers.
    function heldSends() {
      const answers: ((error: unknown) => void)[] = [];
      const takeBillPayment = vi.fn(
        () => new Promise<BillPaymentResult>((_resolve, reject) => answers.push(reject)),
      );
      return { takeBillPayment, answers };
    }

    async function unansweredBefore(answers: ((error: unknown) => void)[], sends: number) {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        for (let attempt = 0; attempt < sends - 1; attempt++) {
          answers[attempt]!(new TypeError("Failed to fetch"));
          await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
        }
      } finally {
        vi.useRealTimers();
      }
      expect(answers).toHaveLength(sends);
    }

    async function lockedConfirmation() {
      const { takeBillPayment, answers } = heldSends();
      const el = await takeOnReader(takeBillPayment);
      await unansweredBefore(answers, 3);
      answers[2]!(new TypeError("Failed to fetch"));
      await flush(el);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      return { el, takeBillPayment };
    }

    async function takenOnlyAfterClosure(el: TillApp, takeBillPayment: ReturnType<typeof vi.fn>) {
      expect(dialog(el)!.confirmationLocked).toBe(true);
      const checks = vi.mocked(api.checkBillReaderPayment).mock.calls.length;
      takeBillPayment.mockRejectedValueOnce({ code: "not_received" });
      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, checks + 1);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.not_received"));
      takeBillPayment.mockResolvedValueOnce(received());
      await takeBillPaymentFromDialog(el);
      expect(sent().at(-1)!.submissionId).not.toBe(sent()[0]!.submissionId);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    }

    it.each(["reader.not_held", "reader.payment_in_progress"])(
      "a card whose first attempt got no answer and whose retry was refused %s keeps the first card unconfirmed",
      async (code) => {
        const { takeBillPayment, answers } = heldSends();
        const el = await takeOnReader(takeBillPayment);
        await unansweredBefore(answers, 2);
        answers[1]!({ code, status: 409 });
        await flush(el);
        expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
        expectReaderChecks(api, 1);
        expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(codeMessage(code));

        await takenOnlyAfterClosure(el, takeBillPayment);
      },
    );

    it("a locked resend refused reader.not_held keeps the first card unconfirmed", async () => {
      const { el, takeBillPayment } = await lockedConfirmation();

      takeBillPayment.mockRejectedValueOnce({ code: "reader.not_held", status: 409 });
      await press(el, "[data-pay-confirm]");
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(codeMessage("reader.not_held"));

      await takenOnlyAfterClosure(el, takeBillPayment);
    });

    it("an uncertain server answer checked again, then refused reader.not_held, keeps the first card unconfirmed", async () => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal", status: 502 })
        .mockRejectedValueOnce({ code: "reader.not_held", status: 409 });
      const el = await takeOnReader(takeBillPayment);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(dialog(el)!.confirmationLocked).toBe(true);

      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 1);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(codeMessage("reader.not_held"));

      await takenOnlyAfterClosure(el, takeBillPayment);
    });

    it("a locked resend refused device.profile_changed never claims the first card was not charged", async () => {
      const { el, takeBillPayment } = await lockedConfirmation();

      takeBillPayment.mockRejectedValueOnce({ code: "device.profile_changed", status: 409 });
      await press(el, "[data-pay-confirm]");
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(
        codeMessage("device.profile_changed"),
      );

      await takenOnlyAfterClosure(el, takeBillPayment);
    });
  });
});
