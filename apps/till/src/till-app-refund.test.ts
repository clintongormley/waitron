import { appText } from "../test/order-refusal.js";
import { deferred } from "../test/clock-app.js";
import { loadedAs } from "../test/page-load.js";
import { settledAt } from "../test/window-back.js";
import { balanceOf, paymentOf, pollDiskNotice } from "../test/bill-pay-app.js";
import { BAR_PRINTER, roleOf } from "../test/pay-equipment-fixtures.js";
import type { TillFindBillScreen } from "./screens/till-find-bill-screen.js";
import { transactionRow, listPage, resolvedDates } from "../test/find-bill-fixtures.js";
import { navigationGuardFor } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { formatMoney } from "@waitron/shared";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import { mountWidget, startCounterBasket } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillGiveBackDialog } from "./widgets/give-back-dialog.js";
import { GiveBackSession } from "./state/give-back.js";
import { NO_RECEIPT_PRINTER } from "./widgets/give-back-steps.js";
import { cashToHandOver } from "./widgets/give-back-result.js";
import { InvoiceCorrectionSession } from "./state/invoice-correction.js";
import { TenderRefundSession } from "./state/tender-refund.js";
import {
  APPROVERS,
  splitRefundApi,
  CARD,
  REASONS,
  UNDER_WAY,
  WAITING_TENDER,
  VIEW,
  completedFor,
  refundBackButton,
  previewFor,
  refundAnswer,
} from "./widgets/give-back-dialog.test-helpers.js";
import type { GiveBackRequest, GiveBackWrite } from "./api/give-back-types.js";
import type { RefundableTender } from "./api/tender-refund-types.js";
import {
  coffee,
  counter,
  currentApi,
  emit,
  fakeSessionActivity,
  flush,
  lock,
  mountApp,
  saleResult,
  shell,
  stubApi,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import { diskStopEquipment, ticket } from "../test/till-app-shared.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

describe("A737 post-invoice refund integration", () => {
  const cash: RefundableTender = {
    tenderId: "11111111-1111-4111-8111-111111111111",
    method: "cash",
    last4: null,
    appliedRemaining: "3.00",
    tipRemaining: "0.00",
    pendingRefundId: null,
    manual: false,
  };
  const refundKeys = () =>
    Object.keys(localStorage).filter((key) => key.startsWith("waitron.tender-refund:"));
  const giveBackButton = (el: TillApp) =>
    ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
  beforeEach(() => {
    for (const key of refundKeys()) localStorage.removeItem(key);
  });
  afterEach(() => {
    for (const key of refundKeys()) localStorage.removeItem(key);
  });
  /** The box's answer to a reloaded page asking whether Ana still holds the device's session. */
  const stillSignedIn = { personId: "p1", displayName: "Ana", permissions: [], locale: null };
  /** Waits for a reloaded page to sign its noted person back in without the lock screen. */
  async function signedInAgain(el: TillApp) {
    await vi.waitFor(() =>
      expect((el as unknown as { operatorName: string }).operatorName).toBe("Ana"),
    );
    await flush(el);
    expect(lock(el)).toBeNull();
  }
  async function open(
    overrides: Record<string, unknown> = {},
    invoiceType: "F1" | "F2" = "F2",
    activity?: ReturnType<typeof fakeSessionActivity>,
    permissions: string[] = [],
    signIn: "pin" | "restored" = "pin",
  ) {
    const getRefundableTenders = vi.fn().mockResolvedValue([cash]);
    if (signIn === "restored") loadedAs("reload");
    const mounted = await mountApp({
      refundDrawers: async () => null,
      getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, invoiceType }),
      getRefundableTenders,
      listAdjustmentReasons: vi.fn().mockResolvedValue(REASONS),
      ...overrides,
    });
    const el = mounted.el;
    if (activity) el.sessionActivity = activity as never;
    let basket: TillCounterScreen;
    if (signIn === "restored") {
      await signedInAgain(el);
      await startCounterBasket(el);
      basket = counter(el)!;
    } else basket = await toCounter(el, true, permissions);
    emit(shell(el)!, "find-bill");
    await flush(el);
    const view = el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;
    emit(view, "find-transaction-open", { row: transactionRow() });
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    await ticket(el)!.updateComplete;
    return { el, basket, view, getRefundableTenders };
  }
  const giveBack = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillGiveBackDialog>("till-give-back-dialog");
  const errors = (el: TillApp) => giveBack(el)?.shadowRoot!.querySelector("wt-form-actions")?.error;
  async function openGiveBack(el: TillApp) {
    expect(giveBackButton(el), "the paid receipt offers Give money back").not.toBeNull();
    await userEvent.click(page.elementLocator(giveBackButton(el)!));
    await vi.waitFor(() => expect(giveBack(el)).not.toBeNull());
    await giveBack(el)!.updateComplete;
    return giveBack(el)!;
  }
  const appCapabilities = (el: TillApp) =>
    (el as unknown as { capabilities: readonly string[] }).capabilities;
  it("tells Find a bill which drawer the device has", async () => {
    const equipment = { roles: [], drawerPrinterId: null };
    const { view } = await open({ getDeviceEquipment: vi.fn().mockResolvedValue(equipment) });
    await expect.poll(() => view.equipment).toMatchObject(equipment);
  });
  describe("Give money back", () => {
    it.each([
      "confirmed",
      "counted",
      "receipt counted",
      "receipt unrelated",
      "receipt sent counted",
      "receipt sent split counted",
      "receipt reopened confirmed",
    ])(
      "checks the waiting SumUp bill refund from Refund and refreshes the choices when %s",
      async (decision) => {
        const bill = { workingOrderId: "wo-4", held: "5.00", overpaid: "5.00", destinations: [] };
        const at = new Date(Date.now() - 120000).toISOString();
        const balance = balanceOf({
          workingOrderId: bill.workingOrderId,
          payments: [
            paymentOf({
              method: "card",
              refunds: [
                {
                  id: "r1",
                  paymentId: "pay-1",
                  submissionId: "request",
                  appliedAmount: "5.00",
                  tipAmount: "0.00",
                  reason: "Extra",
                  state: "pending",
                  createdAt: at,
                  completedAt: null,
                  provider: "sumup",
                  sentAt: at,
                  lastLookupAnswer: "none",
                  lastLookupAt: new Date().toISOString(),
                },
              ],
            }),
          ],
        });
        const counted = decision.endsWith("counted");
        const receipt = decision.startsWith("receipt");
        const sent = decision.includes("sent") || decision.includes("reopened");
        const held = { available: false, reason: { code: "tender.refund_in_progress" } };
        const giveBackCall = vi.fn().mockResolvedValue({
          parts: [{ kind: "refund", amount: "5.00", state: "pending", refundId: "r1" }],
          refusal: null,
          underWay: null,
          rest: decision.includes("split")
            ? { purpose: "goodwill", amount: "3.00", extra: "0.00", way: CARD.way }
            : null,
        });
        const getTenderRefund = vi
          .fn()
          .mockResolvedValue({ state: counted ? "failed" : "completed" });
        const result = {
          ...balance,
          payments: balance.payments.map((p) => ({
            ...p,
            refunds: p.refunds.map((r) => ({
              ...r,
              ...(counted
                ? { state: "failed", countedBy: "Ana", countedAt: new Date().toISOString() }
                : { state: "completed", completedAt: new Date().toISOString() }),
            })),
          })),
        };
        const countBillRefund = vi.fn().mockResolvedValue(result);
        const checkBillRefund = vi.fn().mockResolvedValueOnce(balance).mockResolvedValue(result);
        const { el } = await open(
          giving({
            ...(receipt && {
              getTransactionReceipt: vi.fn().mockResolvedValue({
                ...saleResult,
                invoiceType: "F2",
                workingOrderId: "wo-4",
                total: "25.10",
              }),
            }),
            getBillBalance: vi.fn().mockResolvedValue(balance),
            giveBack: giveBackCall,
            getTenderRefund,
            checkBillRefund,
            countBillRefund,
            readGiveBack: vi.fn(async () =>
              sent
                ? VIEW
                : receipt
                  ? {
                      ...VIEW,
                      extraPaid: "0.00",
                      choices: countBillRefund.mock.calls.length
                        ? VIEW.choices
                        : { dishes: held, goodwill: held, extra: held },
                      ways: [{ ...CARD, pending: !countBillRefund.mock.calls.length }],
                      refundIds: [decision === "receipt unrelated" ? "other" : "r1"],
                    }
                  : checkBillRefund.mock.calls.length > 1
                    ? { ...VIEW, extraPaid: "0.00" }
                    : {
                        ...VIEW,
                        billExtra: {
                          ...bill,
                          pending: !countBillRefund.mock.calls.length,
                          destinations: countBillRefund.mock.calls.length
                            ? [{ method: "cash", maximum: "5.00", available: true, reason: null }]
                            : [],
                        },
                      },
            ),
          }),
          "F2",
          undefined,
          ["sale.refund"],
        );
        const locale = currentLocale();
        onTestFinished(() => setLocale(locale));
        setLocale("en");
        let dialog = sent
          ? await pressGoodwill(el, decision.includes("split") ? "8" : "5")
          : await openGiveBack(el);
        if (decision.includes("reopened")) {
          await expect.poll(() => giveBackCall.mock.calls.length).toBe(1);
          emit(dialog, "give-back-close");
          await flush(el);
          dialog = await openGiveBack(el);
        }
        const root = dialog.shadowRoot!;
        const actions = () => root.querySelector("till-refund-waiting")?.shadowRoot;
        if (decision === "receipt unrelated") {
          await expect.poll(() => root.querySelector("[data-check-pending]")).toBeTruthy();
          expect(actions()).toBeUndefined();
          return;
        }
        await expect.poll(() => actions()?.textContent).toContain(t("refund_waiting.count"));
        if (receipt && !sent)
          expect(String(errors(el))).not.toContain(codeMessage("tender.refund_in_progress"));
        expect(root.textContent).toContain(t("refund_waiting.row").replace("{provider}", "SumUp"));
        const message = root.querySelector("till-refund-waiting")!;
        const row = root.querySelector("[data-waiting-refund]")!;
        expect
          .soft(message.getBoundingClientRect().top - row.getBoundingClientRect().bottom)
          .toBeLessThanOrEqual(10);
        if (sent) expect.soft(getComputedStyle(message).textAlign).toBe("start");
        expect.soft(root.textContent).toContain("−\u2060€5.00");
        expect(root.querySelector("[data-check-pending]")).toBeNull();
        expect(root.querySelector("[data-check-again]")).toBeNull();
        pastEarlyPress();
        await userEvent.click(actions()!.querySelector<HTMLElement>("wt-button")!);
        await expect
          .poll(() => actions()?.textContent)
          .toContain(t("refund_waiting.still").replace("{provider}", "SumUp"));
        pastEarlyPress();
        if (counted) {
          await userEvent.click(
            actions()!.querySelector<HTMLElement>(".ask-actions wt-button:last-child")!,
          );
          pastEarlyPress();
          await userEvent.click(
            actions()!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!,
          );
        } else {
          await userEvent.click(actions()!.querySelector<HTMLElement>("wt-button")!);
        }
        await expect.poll(() => actions()).toBeUndefined();
        expect(root.activeElement?.textContent ?? "").toContain(
          counted ? "€5.00 counted as not refunded by Ana" : "SumUp confirmed the refund of €5.00.",
        );
        if (counted) {
          expect(root.textContent).toContain(t("refund_waiting.risk"));
          if (sent) {
            expect(dialog.session.read("sale-1")).toBeNull();
            if (decision.includes("split"))
              expect(root.textContent).toContain("€3.00 was not sent.");
            else expect(root.textContent).not.toContain("was not sent.");
            expect.soft(String(errors(el))).not.toContain(codeMessage("give_back.refund_failed"));
            expect.soft(root.textContent).not.toContain("Nothing was refunded");
            expect(root.querySelector("wt-dialog")?.getAttribute("aria-label")).toContain(
              "Refund counted as not refunded",
            );
          }
          if (!receipt)
            expect(root.querySelector("[data-choice=extra]")?.hasAttribute("disabled")).toBe(false);
          expect(countBillRefund).toHaveBeenCalledExactlyOnceWith("wo-4", "r1", undefined, {
            signal: expect.any(AbortSignal),
          });
          return;
        }
        if (sent) expect(dialog.session.read("sale-1")).toBeNull();
        else await expect.poll(() => root.querySelector("[data-choice=goodwill]")).toBeTruthy();
        expect(root.querySelector("[data-choice=extra]")).toBeNull();
        expect(checkBillRefund.mock.calls).toEqual([
          ["wo-4", "r1", { signal: expect.any(AbortSignal) }],
          ["wo-4", "r1", { signal: expect.any(AbortSignal) }],
        ]);
        expect(actions()).toBeUndefined();
      },
    );

    it("checks a pending day-close refund again and explains a disabled cash offer", async () => {
      const bill = { workingOrderId: "wo-4", held: "5.00", overpaid: "5.00" };
      const cash = {
        method: "cash",
        maximum: "5.00",
        available: false,
        reason: { code: "drawer.no_printer" },
      };
      const readGiveBack = vi
        .fn()
        .mockResolvedValueOnce({ ...VIEW, billExtra: { ...bill, pending: true, destinations: [] } })
        .mockResolvedValue({
          ...VIEW,
          billExtra: { ...bill, pending: false, destinations: [cash] },
        });
      const { el } = await open({ readGiveBack });
      const dialog = await openGiveBack(el);
      const root = dialog.shadowRoot!;
      const extra = () =>
        root.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>("[data-choice=extra]");
      await expect.poll(extra).not.toBeNull();
      expect.soft(extra()!.hint).toBe(formatMoney("5.00", currentLocale()));
      expect(extra()!.hasAttribute("disabled")).toBe(true);
      expect(root.textContent).toContain(codeMessage("bill.refund_in_progress"));
      root.querySelector<HTMLElement>("[data-check-pending]")!.click();
      await expect.poll(() => errors(el)).toContain(t("refund_payout.no_drawer"));
      expect(root.querySelector("[data-check-pending]")).toBeNull();
      expect(extra()!.hasAttribute("disabled")).toBe(true);
    });

    const parts = [{}, { overpaidInAdvances: "2.00" }];
    it.each(parts)("offers day-close money once before the remaining tip %j", async (held) => {
      const cashOffer = { method: "cash" as const, paymentId: "pay-1", maximum: "7.00" };
      const destinations = [{ ...cashOffer, ...VIEW.choices.extra }];
      const billExtra = {
        workingOrderId: "wo-4",
        held: "5.00",
        overpaid: "7.00",
        pending: false,
        destinations,
      };
      const balance = balanceOf({
        status: "settled",
        saleId: "sale-1",
        dayClosed: true,
        overpaid: "7.00",
        ...held,
        total: "48.00",
        received: "50.00",
        outstanding: "-7.00",
        payments: [paymentOf({ held: "5.00", refundableWithoutOwing: "7.00" })],
        refundDestinations: { overpaid: destinations, keptTip: [] },
      });
      const refundBillPayment = vi.fn(async () => ({
        balance: { ...balance, overpaid: "0.00", outstanding: "0.00" },
        refund: {
          id: "r1",
          paymentId: "pay-1",
          method: "cash",
          appliedAmount: "7.00",
          tipAmount: "0.00",
          state: "completed",
        },
      }));
      const api = {
        getBillBalance: vi.fn(async () => balance),
        refundBillPayment,
        readGiveBack: vi.fn(async () =>
          refundBillPayment.mock.calls.length
            ? {
                ...VIEW,
                billExtra: { ...billExtra, held: "0.00", overpaid: "0.00", destinations: [] },
              }
            : { ...VIEW, extraPaid: "5.00", billExtra },
        ),
      };
      const { el } = await open(api, "F2", undefined, ["payment.take", "sale.refund"]);
      const locale = currentLocale();
      onTestFinished(() => setLocale(locale));
      setLocale("en");
      await openGiveBack(el);
      const extras = () =>
        giveBack(el)?.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
          "[data-choice=extra]",
        );
      await expect.poll(() => extras()?.length).toBe(1);
      const offer = extras()![0]!;
      expect(offer.textContent).toMatch(/€7\.00.*€5\.00.*€2\.00/s);
      api.getBillBalance.mockRejectedValueOnce(new Error("unread"));
      expect
        .soft(offer.textContent)
        .toContain("€7.00 overpaid: €5.00 when the day closed and €2.00 since.");
      offer.click();
      const message = () => giveBack(el)?.shadowRoot!.querySelector("[role=status]")?.textContent;
      await expect.poll(() => errors(el)).toContain(t("bill_pay.balance_unavailable"));
      expect(message()).toBeUndefined();
      offer.click();
      const confirm = () =>
        el
          .shadowRoot!.querySelector("till-bill-refund-dialog")
          ?.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]");
      await expect.poll(() => confirm()?.textContent?.trim()).toBe("Refund €7.00");
      confirm()!.click();
      await expect.poll(() => extras()?.[0]?.hint).toBe("€3.00");
      expect(message()).toBe("Refunded €7.00 in cash.");
      expect(errors(el)).not.toContain(t("bill_pay.balance_unavailable"));
      expect(refundBillPayment).toHaveBeenCalledTimes(1);
    });

    /** Closed at 7.00, a guest having paid 5.00 in cash and Acme's booking 10.00. */
    const overAdvance = () => {
      const guest = { paymentId: "guest", amount: "5.00" };
      const acme = { paymentId: "acme", amount: "3.00" };
      const way = { maximum: "8.00", available: true, reason: null };
      const destinations = [
        { ...way, method: "cash" as const, shares: [guest, acme] },
        { ...way, method: "outside_waitron" as const, shares: [acme, guest] },
      ];
      const balance = balanceOf({
        status: "settled",
        saleId: "sale-1",
        total: "7.00",
        overpaid: "8.00",
        overpaidInAdvances: "3.00",
        payments: [
          paymentOf({ id: "guest", method: "cash", applied: "5.00" }),
          paymentOf({
            id: "acme",
            method: "cash",
            booking: true,
            payer: "Acme SL",
            applied: "10.00",
          }),
        ],
        refundDestinations: { overpaid: destinations, keptTip: [] },
      });
      const receipt = { ...saleResult, invoiceType: "F2", workingOrderId: "wo-4" };
      return {
        getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
        getBillBalance: vi.fn(async () => balance),
        getRefundableTenders: vi
          .fn()
          .mockResolvedValue([{ ...cash, appliedRemaining: "5.00", tipRemaining: "0.00" }]),
      };
    };

    it.each([
      ["cash", null, "8.00", "in cash.", "Guests €5.00 · Acme SL €3.00"],
      ["cash", ["cellar"], "8.00", "in cash.", "Guests €5.00 · Acme SL €3.00"],
      ["cash", null, "4.00", "in cash.", undefined],
      ["outside_waitron", null, "8.00", "outside Waitron.", "Acme SL €3.00 · Guests €5.00"],
    ])(
      "says who gets what of a refund: %s, drawers %s, %s",
      async (method, ids, typed, how, names) => {
        const over = overAdvance();
        const { refundDestinations, ...balance } = await over.getBillBalance();
        const destinations = refundDestinations!.overpaid;
        const bill = { workingOrderId: "wo-4", held: "0.00", inAdvances: true, overpaid: "8.00" };
        const refundBillPayment = vi.fn(async (_: string, paymentId: string, ask: object) => ({
          balance,
          refund: { id: "r1", paymentId, method, ...ask, state: "completed" },
        }));
        if (names && !ids && method === "cash")
          refundBillPayment
            .mockImplementationOnce(refundBillPayment.getMockImplementation()!)
            .mockRejectedValueOnce({ code: "drawer.no_printer", status: 400 });
        const api = {
          refundDrawers: async () => ids?.map((id) => ({ id, name: id })) ?? null,
          readGiveBack: async () => ({
            ...VIEW,
            billExtra: { ...bill, pending: false, destinations },
          }),
        };
        const right = ["payment.take", "sale.refund"];
        const { el } = await open({ ...over, ...api, refundBillPayment }, "F2", undefined, right);
        setLocale("en");
        onTestFinished(() => {
          setLocale("es-ES");
          localStorage.removeItem("waitron-dashboard-document-printer:drawer");
        });
        const find = (tag: string, part: string) =>
          el.shadowRoot!.querySelector(tag)?.shadowRoot?.querySelector<HTMLElement>(part);
        const press = async (tag: string, part: string) => {
          await expect.poll(() => find(tag, part)).toBeTruthy();
          find(tag, part)!.click();
          await flush(el);
        };
        await openGiveBack(el);
        await press("till-give-back-dialog", "[data-choice=extra]");
        await press("till-bill-refund-dialog", `[data-way=${method}]`);
        const field = find("till-bill-refund-dialog", "[name=amount]")!;
        const input = field.shadowRoot!.querySelector("input")!;
        input.value = typed;
        input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        const said = (part: string) => find("till-give-back-dialog", part)?.textContent.trim();
        const refund = async () => {
          if (find("till-bill-refund-dialog", "[data-refund-continue]"))
            await press("till-bill-refund-dialog", "[data-refund-continue]");
          return said("[data-pending-status]");
        };
        await expect.poll(refund).toBe(`Refunded €${typed} ${how}`);
        expect(said("[data-refund-payers]")).toBe(names);
      },
    );

    it("opens one window on the receipt, with its sessions", async () => {
      const readGiveBack = vi.fn().mockResolvedValue(VIEW);
      const { el } = await open({ readGiveBack });
      const window = await openGiveBack(el);
      expect([window.saleId, window.invoiceNumber]).toEqual(["sale-1", "F-0001"]);
      expect(readGiveBack).toHaveBeenCalledWith("sale-1", {});
      expect(window.session).toBeInstanceOf(GiveBackSession);
      expect(window.corrections).toBeInstanceOf(InvoiceCorrectionSession);
      expect(window.capabilities).toEqual(appCapabilities(el));
      expect(window.refunds).toBeInstanceOf(TenderRefundSession);

      emit(window, "give-back-close");
      await flush(el);
      expect(giveBack(el)).toBeNull();
    });

    it.each([
      [true, "this device's receipt printer"],
      [false, "no receipt printer"],
    ])("hands the window, where print-receipt is %s, %s", async (prints, said) => {
      const role = roleOf("receipt", null, [BAR_PRINTER]);
      const capabilities = till.capabilities.filter((each) => prints || each !== "print-receipt");
      const { el } = await open({
        readGiveBack: vi.fn().mockResolvedValue(VIEW),
        getTill: vi.fn().mockResolvedValue({ ...till, capabilities }),
        getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [role] }),
      });
      const window = await openGiveBack(el);
      expect(window.receiptPrinter).toEqual(
        said === "no receipt printer" ? NO_RECEIPT_PRINTER : role,
      );
    });

    it("leaves the receipt with the window closed", async () => {
      const { el } = await open({ readGiveBack: vi.fn().mockResolvedValue(VIEW) });
      await openGiveBack(el);
      history.back();
      await expect.poll(() => giveBack(el)).toBeNull();
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => ticket(el)).toBeNull();
      expect(giveBack(el)).toBeNull();
    });

    it("reads what this device saved only when the receipt's payments or windows change, not on every redraw", async () => {
      const { el, view } = await open({
        readGiveBack: vi.fn().mockResolvedValue(VIEW),
        getRefundableTenders: vi.fn().mockResolvedValue([]),
      });
      const read = vi.spyOn(GiveBackSession.prototype, "read");
      try {
        el.requestUpdate();
        await flush(el);
        expect(read).not.toHaveBeenCalled();
        emit(ticket(el)!, "back-to-find-bill");
        await expect.poll(() => ticket(el)).toBeNull();
        emit(view, "find-transaction-open", { row: transactionRow() });
        await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
        await flush(el);
        expect(read).toHaveBeenCalledWith("sale-1");
        expect(giveBackButton(el)).toBeNull();
      } finally {
        read.mockRestore();
      }
    });

    it("closes the window when the person signs out", async () => {
      const { el } = await open({ readGiveBack: vi.fn().mockResolvedValue(VIEW) });
      await openGiveBack(el);
      emit(shell(el)!, "logout");
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(giveBack(el)).toBeNull();
    });

    it("closes the window when the device locks and another person signs in", async () => {
      const activity = fakeSessionActivity();
      const { el } = await open({ readGiveBack: vi.fn().mockResolvedValue(VIEW) }, "F2", activity);
      await openGiveBack(el);
      (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await flush(el);
      expect(lock(el)).not.toBeNull();
      emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
      await flush(el);
      expect(giveBack(el)).toBeNull();
    });

    it("opens on what is left to do when a give-back on the receipt is still under way", async () => {
      const { el } = await open(
        {
          readGiveBack: vi.fn().mockResolvedValue({ ...VIEW, underWay: UNDER_WAY }),
          getInvoiceCorrection: vi.fn().mockResolvedValue(UNDER_WAY),
        },
        "F2",
        undefined,
        ["payment.take", "sale.refund"],
      );
      const window = await openGiveBack(el);
      await vi.waitFor(() =>
        expect(window.shadowRoot!.querySelector("till-give-back-under-way")).not.toBeNull(),
      );
      const view = window.shadowRoot!.querySelector("till-give-back-under-way")!;
      expect(view.saleId).toBe("sale-1");
      expect(view.refunds).toBe(window.refunds);
      expect(view.corrections).toBe(window.corrections);
      expect(view.capabilities).toEqual(appCapabilities(el));
      expect(window.permissions).toEqual(["payment.take", "sale.refund"]);
      expect(view.permissions).toEqual(["payment.take", "sale.refund"]);
    });

    it("opens on the part still to follow the card company's answer, even with no money left to start", async () => {
      const rest = { purpose: "goodwill" as const, amount: "3.00", extra: "0.00", way: "card-1" };
      const giveBackCall = vi.fn().mockResolvedValue({
        parts: [
          { kind: "refund", amount: "2.00", state: "pending", refundId: "refund-1" },
          { kind: "correction", amount: "3.00", state: "not_started" },
        ],
        refusal: null,
        underWay: null,
        rest,
      });
      const { el } = await open({
        readGiveBack: vi.fn().mockResolvedValue(VIEW),
        giveBack: giveBackCall,
      });
      const first = await openGiveBack(el);
      await first.session.submit("sale-1", {
        request: { ...rest, amount: "5.00" },
        reasonId: "r-request",
        note: null,
        refundsSeen: [],
        expected: [{ kind: "refund", amount: "5.00", way: "card-1" }],
      });
      emit(first, "give-back-close");
      await flush(el);
      vi.mocked(currentApi.getRefundableTenders).mockResolvedValue([]);
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => ticket(el)).toBeNull();
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
        row: transactionRow(),
      });
      await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
      await flush(el);

      const window = await openGiveBack(el);
      await vi.waitFor(() =>
        expect(window.shadowRoot!.querySelector("[data-check-again]")).not.toBeNull(),
      );
      const spaced = (words: string) => words.replace(/\s+/g, " ");
      expect(spaced(window.shadowRoot!.querySelector("[data-outcome]")!.textContent!)).toContain(
        spaced(t("give_back.rest").replace("{amount}", formatMoney("3.00", currentLocale()))),
      );
    });

    it("opens Find a bill's money back under way on its receipt, showing what is left, even with no money left to start", async () => {
      const { el, view } = await open({
        readGiveBack: vi.fn().mockResolvedValue({ ...VIEW, underWay: UNDER_WAY }),
        getInvoiceCorrection: vi.fn().mockResolvedValue(UNDER_WAY),
        getRefundableTenders: vi.fn().mockResolvedValue([]),
      });
      expect(giveBackButton(el)).toBeNull();
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => ticket(el)).toBeNull();
      vi.mocked(currentApi.getTransactionReceipt).mockClear();

      emit(view, "find-refund-open", { saleId: "sale-1" });
      await vi.waitFor(() => expect(giveBack(el)).not.toBeNull());
      expect(currentApi.getTransactionReceipt).toHaveBeenCalledWith("sale-1", expect.anything());
      expect(ticket(el)).not.toBeNull();
      expect(giveBack(el)!.saleId).toBe("sale-1");
      await vi.waitFor(() =>
        expect(giveBack(el)!.shadowRoot!.querySelector("till-give-back-under-way")).not.toBeNull(),
      );
    });

    it("offers Refund for a lost last cash part once nothing is left, says to check that the customer has the cash, and then offers it no more", async () => {
      const ended = {
        ...UNDER_WAY,
        state: "filed",
        moneyBack: "6.00",
        left: "0.00",
        fileNow: null,
      };
      const giveInvoiceCorrectionCash = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue({ correction: ended, refunds: [], replayed: true });
      const { el, view } = await open({
        readGiveBack: vi.fn().mockResolvedValue({ ...VIEW, underWay: UNDER_WAY }),
        getInvoiceCorrection: vi.fn().mockResolvedValue(UNDER_WAY),
        getRefundableTenders: vi.fn().mockResolvedValue([{ ...cash, appliedRemaining: "4.00" }]),
        giveInvoiceCorrectionCash,
      });
      const first = await openGiveBack(el);
      const refund = () => first.shadowRoot!.querySelector<HTMLElement>("[data-choice=refund]");
      await vi.waitFor(() => expect(refund()).not.toBeNull());
      pastEarlyPress();
      refund()!.click();
      await vi.waitFor(() => expect(giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
      await vi.waitFor(() =>
        expect(first.shadowRoot!.querySelector("wt-dialog")!.dismissible).toBe(true),
      );
      vi.mocked(currentApi.readGiveBack).mockResolvedValue(VIEW);
      vi.mocked(currentApi.getInvoiceCorrection).mockResolvedValue(ended as never);
      vi.mocked(currentApi.getRefundableTenders).mockResolvedValue([]);
      emit(first, "give-back-close");
      await flush(el);
      const reopenReceipt = async () => {
        emit(ticket(el)!, "back-to-find-bill");
        await expect.poll(() => ticket(el)).toBeNull();
        emit(view, "find-transaction-open", { row: transactionRow() });
        await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
        await flush(el);
      };
      await reopenReceipt();

      const window = await openGiveBack(el);
      const spaced = (words: string) => words.replace(/\s+/g, " ");
      const outcome = () =>
        spaced(
          window
            .shadowRoot!.querySelector("till-give-back-under-way")
            ?.shadowRoot!.querySelector("[data-outcome]")?.textContent ?? "",
        );
      await vi.waitFor(() => expect(outcome()).toContain(spaced(cashToHandOver("4.00", true))));
      expect(giveInvoiceCorrectionCash.mock.calls[1]).toEqual(
        giveInvoiceCorrectionCash.mock.calls[0],
      );

      emit(window, "give-back-close");
      await flush(el);
      expect(giveBackButton(el)).toBeNull();
      await reopenReceipt();
      expect(giveBackButton(el)).toBeNull();
    });

    it("Money back under way opens the billed F1", async () => {
      const { el, view } = await open({
        readGiveBack: vi.fn().mockResolvedValue({ ...VIEW, underWay: UNDER_WAY }),
        getInvoiceCorrection: vi.fn().mockResolvedValue(UNDER_WAY),
      });
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => ticket(el)).toBeNull();
      const getInvoiceDeliveries = vi.fn().mockResolvedValue(null);
      Object.assign(el.api, {
        getInvoiceDeliveries,
        getTransactionReceipt: vi
          .fn()
          .mockResolvedValue({ ...saleResult, invoiceType: "F1", workingOrderId: "bill-9" }),
      });
      emit(view, "find-refund-open", { saleId: "sale-1" });
      await vi.waitFor(() => expect(giveBack(el)).not.toBeNull());
      await vi.waitFor(() => expect(getInvoiceDeliveries).toHaveBeenCalledWith("bill-9"));
    });

    it("keeps Money back under way's end screen after Finish", async () => {
      const allBack = {
        ...UNDER_WAY,
        moneyBack: "6.00",
        left: "0.00",
        fileNow: { gross: "6.00", vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }] },
      };
      const fileInvoiceCorrection = vi.fn().mockResolvedValue({ ...allBack, state: "filed" });
      const { el } = await open({
        readGiveBack: vi.fn().mockResolvedValue({ ...VIEW, underWay: allBack }),
        getInvoiceCorrection: vi.fn().mockResolvedValue(allBack),
        fileInvoiceCorrection,
      });
      const window = await openGiveBack(el);
      const inner = () => window.shadowRoot!.querySelector("till-give-back-under-way")!;
      const finish = () => inner()?.shadowRoot!.querySelector<HTMLElement>("[data-choice=finish]");
      await vi.waitFor(() => expect(finish()).toBeTruthy());

      pastEarlyPress();
      await userEvent.click(page.elementLocator(finish()!));
      await vi.waitFor(() => expect(fileInvoiceCorrection).toHaveBeenCalledOnce());
      await vi.waitFor(() =>
        expect(window.shadowRoot!.querySelector("wt-dialog")!.dismissible).toBe(true),
      );
      await window.updateComplete;
      await inner().updateComplete;

      expect(inner().shadowRoot!.querySelector("[data-outcome]")?.textContent ?? "").toContain(
        t("give_back.refunded_any").replace("{amount}", formatMoney("6.00", currentLocale())),
      );
      expect(finish()).toBeNull();
    });

    /** The reads and writes Give money back sends, each answering at once. */
    const giving = (over: Record<string, unknown> = {}) => ({
      readGiveBack: vi.fn().mockResolvedValue(VIEW),
      previewGiveBack: vi.fn(async (_saleId: string, request: GiveBackRequest) =>
        previewFor(request),
      ),
      listAdjustmentReasons: vi.fn().mockResolvedValue(REASONS),
      listApprovers: vi.fn().mockResolvedValue(APPROVERS),
      giveBack: vi.fn(async (_saleId: string, body: GiveBackWrite) => completedFor(body)),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, "integrated-card-payment"],
      }),
      ...over,
    });
    const inWindow = <T extends Element = HTMLElement>(el: TillApp, selector: string) =>
      giveBack(el)!.shadowRoot!.querySelector<T>(selector);
    async function goodwillMethod(el: TillApp, amount: string) {
      const window = await openGiveBack(el);
      await vi.waitFor(() => expect(inWindow(el, "[data-choice=goodwill]")).not.toBeNull());
      inWindow(el, "[data-choice=goodwill]")!.click();
      await window.updateComplete;
      await vi.waitFor(() => expect(inWindow(el, "wt-combobox[name=reason]")).not.toBeNull());
      emit(inWindow(el, "wt-combobox[name=reason]")!, "wt-change", { value: "complaint" });
      await window.updateComplete;
      const field = inWindow<HTMLElementTagNameMap["wt-price-input"]>(
        el,
        "wt-price-input[name=amount]",
      )!;
      await field.updateComplete;
      await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), amount);
      await window.updateComplete;
      await userEvent.click(page.elementLocator(inWindow(el, "[data-next]")!));
      await window.updateComplete;
      await vi.waitFor(() =>
        expect(inWindow<HTMLElementTagNameMap["wt-button"]>(el, "[data-submit]")?.variant).toBe(
          "primary",
        ),
      );
      return window;
    }

    it("sends the €20 correction to the selected €17 card and shows €3 still open", async () => {
      const api = splitRefundApi();
      const correction = {
        ...UNDER_WAY,
        gross: "20.00",
        moneyBack: "17.00",
        left: "3.00",
        fileNow: null,
      };
      api.getInvoiceCorrection.mockResolvedValue(correction);
      api.giveBack.mockResolvedValue({
        parts: [
          { kind: "correction", amount: "20.00", state: "pending", correctionId: correction.id },
        ],
        refusal: null,
        underWay: correction,
        rest: null,
        replayed: false,
      });
      const { el } = await open(giving(api));
      await goodwillMethod(el, "20");
      const button = () => inWindow(el, "[data-submit]")!;
      const refund = (amount: string) =>
        t("give_back.submit").replace("{amount}", formatMoney(amount, currentLocale()));
      expect(button().textContent?.trim()).toBe(refund("20.00"));
      const card = inWindow<HTMLElementTagNameMap["wt-choice-tile"]>(el, '[data-way="card-1"]')!;
      expect(card.label).toBe(t("bill_refund.card_digits").replace("{last4}", "4242"));
      card.click();
      await vi.waitFor(() => expect(button().textContent?.trim()).toBe(refund("17.00")));
      pastEarlyPress();
      await userEvent.click(page.elementLocator(button()));
      await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledOnce());
      expect(api.giveBack.mock.lastCall![1].request).toEqual({
        purpose: "goodwill",
        amount: "20.00",
        extra: "0.00",
        way: "card-1",
      });
      await vi.waitFor(() =>
        expect(inWindow(el, "[data-choice=refund]")?.textContent?.trim()).toBe(refund("3.00")),
      );
    });

    async function pressGoodwill(el: TillApp, amount = "5") {
      const window = await goodwillMethod(el, amount);
      pastEarlyPress();
      await userEvent.click(page.elementLocator(inWindow(el, "[data-submit]")!));
      await flush(el);
      return window;
    }

    it("Back keeps the refund open while its answer is pending, then closes it before leaving the receipt", async () => {
      const answer = deferred<unknown>();
      const giveBackCall = vi.fn<(saleId: string, body: GiveBackWrite) => Promise<unknown>>(
        () => answer.promise,
      );
      const { el, view } = await open(giving({ giveBack: giveBackCall }));
      const documentPath = location.pathname;
      const index = navigationGuardFor(globalThis.window)!.position.index;
      const window = await pressGoodwill(el);
      await settledAt(index + 1, documentPath + "/window/1");
      const back = () => {
        const popped = new Promise((resolve) =>
          globalThis.addEventListener("popstate", resolve, { once: true }),
        );
        history.back();
        return popped;
      };

      expect(giveBackCall).toHaveBeenCalledOnce();
      await back();
      await settledAt(index + 1, documentPath + "/window/1");
      expect(giveBack(el)).toBe(window);
      expect(ticket(el)).not.toBeNull();

      answer.resolve(completedFor(giveBackCall.mock.calls[0]![1]));
      await expect.poll(() => inWindow(el, "[data-outcome]")).not.toBeNull();
      await back();
      await expect.poll(() => giveBack(el)).toBeNull();
      await settledAt(index, documentPath);
      expect(ticket(el)).not.toBeNull();

      await back();
      await expect.poll(() => ticket(el)).toBeNull();
      expect(view.hidden).toBe(false);
    });

    it.each([
      ["[data-close]", true],
      ["[data-find-bill]", false],
    ] as const)("closes a completed Refund through %s", async (action, receipt) => {
      const { el, view } = await open(giving());
      const window = await pressGoodwill(el);
      await vi.waitFor(() => expect(inWindow(el, "[data-outcome]")).not.toBeNull());

      const closed = new Promise<void>((resolve) =>
        window.addEventListener("give-back-close", () => resolve(), { once: true }),
      );
      expect(inWindow(el, action)).not.toBeNull();
      await userEvent.click(page.elementLocator(inWindow(el, action)!));
      await closed;
      await flush(el);

      expect(giveBack(el)).toBeNull();
      await expect.poll(() => ticket(el) !== null).toBe(receipt);
      expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBe(view);
    });

    const inStep = <T extends Element = HTMLElement>(el: TillApp, selector: string) =>
      inWindow(el, "till-give-back-under-way")?.shadowRoot!.querySelector<T>(selector) ?? null;
    /** Presses Check again in each place that has the box ask the card company about a refund still
     * waiting, whose asking answers as `out` does. */
    const askingAgain: readonly [
      string,
      (el: TillApp, out: () => Promise<unknown>) => Promise<void>,
    ][] = [
      [
        "the box asks about this press's card refund",
        async (el, out) => {
          currentApi.giveBack = vi.fn().mockResolvedValue({
            parts: [{ kind: "refund", amount: "5.00", state: "pending", refundId: "refund-1" }],
            refusal: null,
            underWay: null,
            rest: null,
          });
          currentApi.getTenderRefund = vi.fn().mockResolvedValue({ state: "pending" });
          currentApi.retryTenderRefund = out as never;
          await pressGoodwill(el);
          await vi.waitFor(() => expect(inWindow(el, "[data-check-again]")).not.toBeNull());
          inWindow(el, "[data-check-again]")!.click();
        },
      ],
      [
        "the box asks about a card refund it knows",
        async (el, out) => {
          currentApi.readGiveBack = vi
            .fn()
            .mockResolvedValue({ ...VIEW, ways: [{ ...CARD, pending: true }] });
          currentApi.getRefundableTenders = vi.fn().mockResolvedValue([WAITING_TENDER]);
          currentApi.retryTenderRefund = out as never;
          await openGiveBack(el);
          await vi.waitFor(() => expect(inWindow(el, "[data-check-pending]")).not.toBeNull());
          inWindow(el, "[data-check-pending]")!.click();
        },
      ],
      [
        "the box asks about a card refund of a give-back under way",
        async (el, out) => {
          currentApi.readGiveBack = vi.fn().mockResolvedValue({ ...VIEW, underWay: UNDER_WAY });
          currentApi.getInvoiceCorrection = vi.fn().mockResolvedValue(UNDER_WAY);
          currentApi.getRefundableTenders = vi.fn().mockResolvedValue([WAITING_TENDER]);
          currentApi.retryTenderRefund = out as never;
          await openGiveBack(el);
          await vi.waitFor(() => expect(inStep(el, "[data-choice=check]")).not.toBeNull());
          inStep(el, "[data-choice=check]")!.click();
        },
      ],
    ];

    describe("on a full disk", () => {
      const stop = (el: TillApp) => el.shadowRoot!.querySelector("wt-stop-screen");
      const covering = (el: TillApp) =>
        vi.waitFor(() => expect(stop(el)?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy());
      /** Opens the receipt with a disk the box says is full from `fill()` on. */
      async function filling(over: Record<string, unknown>) {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        onTestFinished(() => void vi.useRealTimers());
        const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
        const { el } = await open({ ...giving(over), getDeviceEquipment });
        const fill = async () => {
          getDeviceEquipment.mockResolvedValue(diskStopEquipment);
          await pollDiskNotice(el);
          await giveBack(el)!.updateComplete;
          await flush(el);
        };
        return { el, fill };
      }
      const closed = async (el: TillApp) => {
        emit(giveBack(el)!, "give-back-close");
        await covering(el);
      };

      it("covers the window while nothing has been sent", async () => {
        const { el, fill } = await filling({});
        await openGiveBack(el);
        await fill();
        await covering(el);
        expect(giveBack(el)).not.toBeNull();
      });

      it("waits while a press is out and while its outcome is shown, then covers the till", async () => {
        const answer = deferred<unknown>();
        const giveBackCall = vi.fn<(saleId: string, body: GiveBackWrite) => Promise<unknown>>(
          () => answer.promise,
        );
        const { el, fill } = await filling({ giveBack: giveBackCall });
        await pressGoodwill(el);
        expect(giveBackCall).toHaveBeenCalledOnce();
        await fill();
        expect(stop(el)).toBeNull();
        answer.resolve(completedFor(giveBackCall.mock.calls[0]![1]));
        await vi.waitFor(() => expect(inWindow(el, "[data-outcome]")).not.toBeNull());
        await flush(el);
        expect(stop(el)).toBeNull();
        await closed(el);
      });

      it.each([
        ["refused", { code: "storage.disk_full", status: 507 }, "wt-form-actions"],
        ["unanswered", new TypeError("Failed to fetch"), "[data-send-again]"],
        [
          "refused until someone approves it",
          { code: "authorization.not_permitted", permission: "sale.refund", status: 403 },
          "till-supervisor-override-dialog",
        ],
      ])("waits while a press is %s, then covers the till", async (_state, error, shown) => {
        const { el, fill } = await filling({ giveBack: vi.fn().mockRejectedValue(error) });
        await pressGoodwill(el);
        await vi.waitFor(() => expect(inWindow(el, shown)).not.toBeNull());
        await fill();
        expect(stop(el)).toBeNull();
        await closed(el);
      });

      it("covers the window again once its refusal is edited away", async () => {
        const { el, fill } = await filling({
          giveBack: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
        });
        await pressGoodwill(el);
        await vi.waitFor(() =>
          expect(
            inWindow<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions")!.error,
          ).toEqual([codeMessage("storage.disk_full")]),
        );
        await fill();
        expect(stop(el)).toBeNull();
        await userEvent.click(page.elementLocator(refundBackButton(giveBack(el)!)));
        emit(inWindow(el, "wt-combobox[name=reason]")!, "wt-change", { value: "other" });
        await covering(el);
      });

      it("waits while the outcome is shown though a window closed earlier is answered, then covers the till", async () => {
        const read = deferred<typeof VIEW>();
        const { el, fill } = await filling({
          readGiveBack: vi
            .fn()
            .mockResolvedValueOnce({ ...VIEW, ways: [{ ...CARD, pending: true }] })
            .mockImplementationOnce(() => read.promise)
            .mockResolvedValue(VIEW),
        });
        const earlier = await openGiveBack(el);
        await vi.waitFor(() => expect(inWindow(el, "[data-check-pending]")).not.toBeNull());
        inWindow(el, "[data-check-pending]")!.click();
        await vi.waitFor(() => expect(currentApi.readGiveBack).toHaveBeenCalledTimes(2));
        const heldAgain = vi.fn<(held: boolean) => void>();
        earlier.addEventListener("give-back-held", (event) =>
          heldAgain((event as CustomEvent<{ held: boolean }>).detail.held),
        );
        emit(earlier, "give-back-close");
        await flush(el);
        expect(giveBack(el)).toBeNull();
        await pressGoodwill(el);
        await vi.waitFor(() => expect(inWindow(el, "[data-outcome]")).not.toBeNull());
        await fill();
        expect(stop(el)).toBeNull();
        read.resolve(VIEW);
        await vi.waitFor(() => expect(heldAgain.mock.lastCall).toEqual([false]));
        await flush(el);
        expect(stop(el)).toBeNull();
        await closed(el);
      });

      it.each(askingAgain)(
        "waits while %s, though the box refuses it for the disk, then covers the till",
        async (_where, ask) => {
          const { el, fill } = await filling({});
          const answer = deferred<never>();
          const out = vi.fn(() => answer.promise);
          await ask(el, out);
          await vi.waitFor(() => expect(out).toHaveBeenCalledOnce());
          await fill();
          expect(stop(el)).toBeNull();
          answer.reject({ code: "storage.disk_full", status: 507 });
          const shown = codeMessage("storage.disk_full").replace(/\s+/g, " ");
          await vi.waitFor(() => {
            const window = giveBack(el)!.shadowRoot!;
            const step = window.querySelector("till-give-back-under-way")?.shadowRoot;
            const said = [window, step].map(
              (at) =>
                `${at?.textContent ?? ""} ${at?.querySelector("wt-form-actions")?.error ?? ""}`,
            );
            expect(said.join(" ").replace(/\s+/g, " ")).toContain(shown);
          });
          await flush(el);
          expect(stop(el)).toBeNull();
          await closed(el);
        },
      );

      it("waits while a step of a give-back under way is out and while its answer is shown, then covers the till", async () => {
        const answer = deferred<unknown>();
        const giveInvoiceCorrectionCash = vi.fn(() => answer.promise);
        const { el, fill } = await filling({
          readGiveBack: vi.fn().mockResolvedValue({ ...VIEW, underWay: UNDER_WAY }),
          getInvoiceCorrection: vi.fn().mockResolvedValue(UNDER_WAY),
          getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["take-cash"] }),
          giveInvoiceCorrectionCash,
        });
        await openGiveBack(el);
        const step = <T extends Element = HTMLElement>(selector: string) =>
          inWindow(el, "till-give-back-under-way")?.shadowRoot!.querySelector<T>(selector);
        await vi.waitFor(() => expect(inWindow(el, "[data-choice=refund]")).toBeTruthy());
        inWindow(el, "[data-choice=refund]")!.click();
        await vi.waitFor(() => expect(giveInvoiceCorrectionCash).toHaveBeenCalledOnce());
        await fill();
        expect(stop(el)).toBeNull();
        answer.resolve({
          correction: { ...UNDER_WAY, moneyBack: "5.00", left: "1.00" },
          refunds: [],
          replayed: false,
        });
        await vi.waitFor(() => expect(step("[data-cash-given]")).toBeTruthy());
        await flush(el);
        expect(stop(el)).toBeNull();
        await closed(el);
      });
    });

    it.each([
      [
        "a press",
        async (el: TillApp, out: () => Promise<never>) => {
          currentApi.giveBack = out as never;
          await pressGoodwill(el);
        },
      ],
      [
        "a press's Send again",
        async (el: TillApp, out: () => Promise<never>) => {
          currentApi.giveBack = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
          await pressGoodwill(el);
          await vi.waitFor(() => expect(inWindow(el, "[data-send-again]")).not.toBeNull());
          currentApi.giveBack = out as never;
          inWindow(el, "[data-send-again]")!.click();
        },
      ],
      [
        "Check again for a card refund of this press",
        async (el: TillApp, out: () => Promise<never>) => {
          currentApi.giveBack = vi.fn().mockResolvedValue({
            parts: [{ kind: "refund", amount: "5.00", state: "pending", refundId: "refund-1" }],
            refusal: null,
            underWay: null,
            rest: null,
          });
          await pressGoodwill(el);
          await vi.waitFor(() => expect(inWindow(el, "[data-check-again]")).not.toBeNull());
          currentApi.getTenderRefund = out as never;
          inWindow(el, "[data-check-again]")!.click();
        },
      ],
      [
        "Check again for a card refund the box knows",
        async (el: TillApp, out: () => Promise<never>) => {
          currentApi.readGiveBack = vi
            .fn()
            .mockResolvedValueOnce({ ...VIEW, ways: [{ ...CARD, pending: true }] })
            .mockImplementation(out);
          await openGiveBack(el);
          await vi.waitFor(() => expect(inWindow(el, "[data-check-pending]")).not.toBeNull());
          inWindow(el, "[data-check-pending]")!.click();
        },
      ],
      [
        "a step of a give-back under way",
        async (el: TillApp, out: () => Promise<never>) => {
          currentApi.readGiveBack = vi.fn().mockResolvedValue({ ...VIEW, underWay: UNDER_WAY });
          currentApi.fileInvoiceCorrection = out as never;
          await openGiveBack(el);
          const stop = () =>
            inWindow(el, "till-give-back-under-way")?.shadowRoot!.querySelector<HTMLElement>(
              "[data-choice=stop]",
            );
          await vi.waitFor(() => expect(stop()).toBeTruthy());
          stop()!.click();
        },
      ],
      ...askingAgain,
    ] as const)(
      "keeps the till from reloading for a box update while %s is out, though the device locked",
      async (_what, send) => {
        const answer = deferred<never>();
        const out = vi.fn(() => answer.promise);
        const activity = fakeSessionActivity();
        const { el } = await open(giving(), "F2", activity);
        const reload = vi.fn();
        el.reload = reload;
        await send(el, out);
        await vi.waitFor(() => expect(out).toHaveBeenCalledOnce());
        (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
        await flush(el);
        expect(lock(el)).not.toBeNull();

        window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
        await flush(el);
        expect(reload).not.toHaveBeenCalled();
        const bar = el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]")!;
        expect(bar).not.toBeNull();
        emit(bar, "wt-banner-action");
        await flush(el);
        expect(reload).not.toHaveBeenCalled();

        answer.reject(new TypeError("Failed to fetch"));
        await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
      },
    );

    it.each(askingAgain)(
      "shows nothing of an answer that arrives after the device locked while %s",
      async (_where, ask) => {
        const answer = deferred<unknown>();
        const out = vi.fn(() => answer.promise);
        const activity = fakeSessionActivity();
        const { el } = await open(giving(), "F2", activity);
        await ask(el, out);
        await vi.waitFor(() => expect(out).toHaveBeenCalledOnce());
        (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
        await flush(el);
        expect(lock(el)).not.toBeNull();
        expect(refundKeys()).toEqual([]);
        answer.resolve(refundAnswer({ state: "completed" }));
        await answer.promise;
        await flush(el);
        expect(lock(el)).not.toBeNull();
        expect(giveBack(el)).toBeNull();
        expect(refundKeys()).toEqual([]);
        expect(out).toHaveBeenCalledOnce();
      },
    );

    it("keeps a press whose answer was lost through a reload, and opens its receipt's window on Send again even when the payments cannot be read, sending it under the same ids", async () => {
      const giveBackCall = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockImplementation(async (_saleId: string, body: GiveBackWrite) => completedFor(body));
      const first = await open(giving({ giveBack: giveBackCall }));
      await pressGoodwill(first.el);
      await vi.waitFor(() => expect(inWindow(first.el, "[data-send-again]")).not.toBeNull());
      expect(refundKeys()).toHaveLength(1);
      first.el.remove();

      const { el } = await open(
        giving({
          giveBack: giveBackCall,
          getRefundableTenders: vi.fn().mockRejectedValue(new TypeError("unavailable")),
        }),
      );
      expect(refundKeys()).toHaveLength(1);
      await openGiveBack(el);
      await vi.waitFor(() => expect(inWindow(el, "[data-send-again]")).not.toBeNull());
      inWindow(el, "[data-send-again]")!.click();
      await vi.waitFor(() => expect(inWindow(el, "[data-outcome]")).not.toBeNull());
      expect(giveBackCall).toHaveBeenCalledTimes(2);
      expect(giveBackCall.mock.calls[1]![1].submissionIds).toEqual(
        giveBackCall.mock.calls[0]![1].submissionIds,
      );
      expect(refundKeys()).toEqual([]);
    });

    it("keeps a press whose answer was lost through a reload that signs the person back in, and sends it again under the same ids", async () => {
      const giveBackCall = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockImplementation(async (_saleId: string, body: GiveBackWrite) => completedFor(body));
      const first = await open(giving({ giveBack: giveBackCall }));
      await pressGoodwill(first.el);
      await vi.waitFor(() => expect(inWindow(first.el, "[data-send-again]")).not.toBeNull());
      expect(refundKeys()).toHaveLength(1);
      first.el.remove();

      const resume = vi.fn().mockResolvedValue(stillSignedIn);
      const { el } = await open(
        giving({ giveBack: giveBackCall, resume }),
        "F2",
        undefined,
        [],
        "restored",
      );
      expect(resume).toHaveBeenCalledExactlyOnceWith("p1");
      expect(refundKeys()).toHaveLength(1);
      await openGiveBack(el);
      await vi.waitFor(() => expect(inWindow(el, "[data-send-again]")).not.toBeNull());
      inWindow(el, "[data-send-again]")!.click();
      await vi.waitFor(() => expect(inWindow(el, "[data-outcome]")).not.toBeNull());
      expect(giveBackCall).toHaveBeenCalledTimes(2);
      expect(giveBackCall.mock.calls[1]![1].submissionIds).toEqual(
        giveBackCall.mock.calls[0]![1].submissionIds,
      );
      expect(refundKeys()).toEqual([]);
    });

    it("clears this person's saved press when the device locks, keeping another device's, and shows nothing of an answer arriving after", async () => {
      let resolve!: (value: unknown) => void;
      const giveBackCall = vi.fn<(saleId: string, body: GiveBackWrite) => Promise<unknown>>(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      );
      const activity = fakeSessionActivity();
      const { el } = await open(giving({ giveBack: giveBackCall }), "F2", activity);
      await pressGoodwill(el);
      expect(giveBackCall).toHaveBeenCalledOnce();
      expect(refundKeys()).toHaveLength(1);
      const foreign = 'waitron.tender-refund:["other-device","p1"]:["give-back","sale-1"]';
      localStorage.setItem(foreign, "foreign");

      (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(refundKeys()).toEqual([foreign]);
      expect(giveBack(el)).toBeNull();
      resolve(completedFor(giveBackCall.mock.calls[0]![1]));
      await giveBackCall.mock.results[0]!.value;
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(ticket(el)).toBeNull();
      expect(giveBack(el)).toBeNull();
      expect(localStorage.getItem(foreign)).toBe("foreign");
    });

    it("clears a press whose answer was lost when the device locks after a reload, before its receipt is opened again", async () => {
      const first = await open(
        giving({ giveBack: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) }),
      );
      await pressGoodwill(first.el);
      await vi.waitFor(() => expect(inWindow(first.el, "[data-send-again]")).not.toBeNull());
      first.el.remove();
      const activity = fakeSessionActivity();
      const { el } = await mountWidget<TillApp>("till-app", {
        api: stubApi(),
        sessionActivity: activity as never,
      });
      await toCounter(el);
      expect(refundKeys()).toHaveLength(1);
      (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await flush(el);
      expect(refundKeys()).toEqual([]);
      expect(lock(el)).not.toBeNull();
    });

    it("clears a press whose answer was lost when the device locks after a reload that signed the person back in", async () => {
      const first = await open(
        giving({ giveBack: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) }),
      );
      await pressGoodwill(first.el);
      await vi.waitFor(() => expect(inWindow(first.el, "[data-send-again]")).not.toBeNull());
      first.el.remove();
      const activity = fakeSessionActivity();
      const resume = vi.fn().mockResolvedValue(stillSignedIn);
      loadedAs("reload");
      const { el } = await mountWidget<TillApp>("till-app", {
        api: stubApi({ resume }),
        sessionActivity: activity as never,
      });
      await signedInAgain(el);
      expect(refundKeys()).toHaveLength(1);
      (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await flush(el);
      expect(refundKeys()).toEqual([]);
      expect(lock(el)).not.toBeNull();
    });

    it("closes the window when the server connection is replaced, and shows nothing of the old connection's late answer", async () => {
      let resolve!: (value: unknown) => void;
      const giveBackCall = vi.fn<(saleId: string, body: GiveBackWrite) => Promise<unknown>>(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      );
      const { el } = await open(giving({ giveBack: giveBackCall }));
      await pressGoodwill(el);
      expect(giveBackCall).toHaveBeenCalledOnce();
      el.api = stubApi();
      await flush(el);
      expect(giveBack(el)).toBeNull();
      resolve(completedFor(giveBackCall.mock.calls[0]![1]));
      await giveBackCall.mock.results[0]!.value;
      await flush(el);
      expect(giveBack(el)).toBeNull();
    });

    it.each(["F1", "F2"] as const)(
      "reads a paid %s's payments again once the window closes, says when that read fails, and keeps the receipt and the basket",
      async (invoiceType) => {
        const { el, basket, getRefundableTenders } = await open(giving(), invoiceType);
        basket.store.addProduct(coffee, "2");
        await flush(el);
        await pressGoodwill(el);
        await vi.waitFor(() => expect(inWindow(el, "[data-outcome]")).not.toBeNull());
        const reads = getRefundableTenders.mock.calls.length;
        getRefundableTenders.mockRejectedValueOnce(new Error("read unavailable"));

        emit(giveBack(el)!, "give-back-close");
        await flush(el);
        await vi.waitFor(() => expect(getRefundableTenders).toHaveBeenCalledTimes(reads + 1));
        expect(getRefundableTenders.mock.calls.at(-1)![0]).toBe("sale-1");
        expect(giveBack(el)).toBeNull();
        await vi.waitFor(() => expect(appText(el)).toContain(t("tender_refund.refresh_failed")));
        expect(ticket(el)!.result).toMatchObject({ invoiceNumber: "F-0001", total: "3.00" });
        expect(basket.store.lines[0]!.quantity).toBe("2");
      },
    );

    it("is offered on a device that cannot take cards while a card refund on the receipt waits, and its Check again reads the receipt, sending nothing", async () => {
      const waiting: RefundableTender = {
        ...cash,
        tenderId: "reader-tender",
        method: "card",
        appliedRemaining: "0.00",
        pendingRefundId: "22222222-2222-4222-8222-222222222222",
      };
      const readGiveBack = vi.fn().mockResolvedValue({
        ...VIEW,
        ways: [
          { ...CARD, moneyLeft: "0.00", extraLeft: "0.00", pending: true, allowedHere: false },
        ],
      });
      const api = giving({
        readGiveBack,
        getTill: vi.fn().mockResolvedValue({ ...till, capabilities: [] }),
        getRefundableTenders: vi.fn().mockResolvedValue([waiting]),
      });
      const { el } = await open(api);
      await openGiveBack(el);
      await vi.waitFor(() => expect(inWindow(el, "[data-check-pending]")).not.toBeNull());
      await userEvent.click(page.elementLocator(inWindow(el, "[data-check-pending]")!));
      await vi.waitFor(() => expect(readGiveBack).toHaveBeenCalledTimes(2));
      expect(api.previewGiveBack).not.toHaveBeenCalled();
      expect(api.giveBack).not.toHaveBeenCalled();
    });

    it("opens while this device's storage is refused, says a press cannot be saved and sends nothing, and still locks on sign-out", async () => {
      const api = giving({
        giveBack: vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")),
      });
      const { el } = await open(api);
      await pressGoodwill(el);
      await vi.waitFor(() => expect(inWindow(el, "[data-send-again]")).not.toBeNull());
      expect(refundKeys()).toHaveLength(1);
      emit(giveBack(el)!, "give-back-close");
      await flush(el);
      const blocked = (original: (this: Storage, key: string) => unknown) =>
        function (this: Storage, key: string) {
          if (key.startsWith("waitron.tender-refund:")) throw new Error("Storage blocked");
          return original.call(this, key);
        };
      const getItem = blocked(Storage.prototype.getItem) as Storage["getItem"];
      const removeItem = blocked(Storage.prototype.removeItem) as Storage["removeItem"];
      const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(getItem);
      const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(removeItem);
      try {
        el.requestUpdate();
        await flush(el);
        await pressGoodwill(el);
        await vi.waitFor(() =>
          expect(
            inWindow<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions")!.error,
          ).toEqual([t("give_back.storage")]),
        );
        expect(api.giveBack).toHaveBeenCalledOnce();
        emit(giveBack(el)!, "give-back-close");
        await flush(el);
        emit(shell(el)!, "logout");
        await flush(el);
        expect(lock(el)).not.toBeNull();
      } finally {
        get.mockRestore();
        remove.mockRestore();
      }
    });

    it("shows the outcome of a press answered after its receipt was left and opened again on Send again, sending nothing more", async () => {
      let resolve!: (value: unknown) => void;
      const giveBackCall = vi.fn<(saleId: string, body: GiveBackWrite) => Promise<unknown>>(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      );
      const { el, view } = await open(giving({ giveBack: giveBackCall }));
      await pressGoodwill(el);
      expect(giveBackCall).toHaveBeenCalledOnce();
      emit(giveBack(el)!, "give-back-close");
      await expect.poll(() => giveBack(el)).toBeNull();
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => ticket(el)).toBeNull();
      emit(view, "find-transaction-open", { row: transactionRow() });
      await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
      await flush(el);
      await openGiveBack(el);
      await vi.waitFor(() => expect(inWindow(el, "[data-send-again]")).not.toBeNull());

      resolve(completedFor(giveBackCall.mock.calls[0]![1]));
      await flush(el);
      await vi.waitFor(() => expect(refundKeys()).toEqual([]));
      inWindow(el, "[data-send-again]")!.click();

      await vi.waitFor(() => expect(inWindow(el, "[data-outcome]")).not.toBeNull());
      expect(inWindow(el, "[data-send-again]")).toBeNull();
      expect(giveBackCall).toHaveBeenCalledOnce();
    });

    it.each(["session.required", "session.not_open"])(
      "locks the till when a press is refused with %s, closing the window and clearing this person's saved press",
      async (code) => {
        const api = giving({ giveBack: vi.fn().mockRejectedValue({ code, status: 401 }) });
        const { el } = await open(api);
        await pressGoodwill(el);
        await vi.waitFor(() => expect(lock(el)).not.toBeNull());
        expect(api.giveBack).toHaveBeenCalledOnce();
        expect(giveBack(el)).toBeNull();
        expect(refundKeys()).toEqual([]);
      },
    );

    it("money given back keeps the search, days and rows shown while leaving the basket intact", async () => {
      let searchRequested!: () => void;
      const searchRequest = new Promise<void>((resolve) => (searchRequested = resolve));
      const listTransactions = vi.fn(async (query: { page: number; q: string }) => {
        if (query.q === "0091 ") searchRequested();
        return {
          ...listPage(
            [query.page === 0 ? transactionRow({ transactionId: "sale-0" }) : transactionRow()],
            101,
            query.page,
          ),
          dates: resolvedDates,
        };
      });
      const { el, view, basket } = await open({ ...giving(), listTransactions });
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => ticket(el)).toBeNull();
      const field = view.shadowRoot!.querySelector<HTMLElement>('wt-input[name="search"]')!;
      const search = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
      await userEvent.fill(page.elementLocator(search), "0091 ");
      await searchRequest;
      expect(listTransactions.mock.calls.at(-1)?.[0]).toMatchObject({ q: "0091 " });
      const more = await vi.waitFor(() => {
        const found = view.shadowRoot!.querySelector<HTMLElement>("[data-list-more]");
        expect(found).not.toBeNull();
        return found!;
      });
      await userEvent.click(page.elementLocator(more));
      await vi.waitFor(() =>
        expect(listTransactions.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1 }),
      );
      basket.store.addProduct(coffee, "2");
      await flush(el);
      const before = listTransactions.mock.calls.at(-1)![0];
      expect(before).toEqual({ q: "0091 ", page: 1, type: "all", dates: { preset: "today" } });
      const later = await vi.waitFor(() => {
        const found = view.shadowRoot!.querySelector<HTMLElement>(
          'button[data-transaction="sale-1"]',
        );
        expect(found, "the row Show more added").not.toBeNull();
        return found!;
      });
      const calledBefore = listTransactions.mock.calls.length;
      await userEvent.click(page.elementLocator(later));
      await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
      await pressGoodwill(el);
      await vi.waitFor(() => expect(inWindow(el, "[data-outcome]")).not.toBeNull());
      emit(giveBack(el)!, "give-back-close");
      await flush(el);
      expect(giveBack(el)).toBeNull();
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => ticket(el)).toBeNull();
      expect(view.shadowRoot!.querySelector('wt-input[name="search"]')).toBe(field);
      const rows = () =>
        [...view.shadowRoot!.querySelectorAll<HTMLElement>("button[data-transaction]")].map(
          (row) => row.dataset.transaction,
        );
      await vi.waitFor(() => expect(rows()).toEqual(["sale-0", "sale-1"]));
      await expect
        .poll(() => listTransactions.mock.calls.slice(calledBefore).map(([query]) => query))
        .toEqual([{ ...before, page: 0, dates: { preset: "unchosen" } }, before]);
      expect(search.value).toBe("0091 ");
      expect(basket.store.lines[0]!.quantity).toBe("2");
    });
  });

  it.each([
    ["offers the refund of a booking's payment", "other", true],
    ["does not offer a cash payment's refund", "cash", false],
  ] as const)("on a device that takes no cash, %s", async (_, method, offered) => {
    const { el } = await open({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: [] }),
      getRefundableTenders: vi.fn().mockResolvedValue([{ ...cash, method }]),
    });
    await flush(el);
    expect(giveBackButton(el) !== null).toBe(offered);
  });

  it("does not offer a refund for an unsupported-only invoice", async () => {
    const { el } = await open({
      getRefundableTenders: vi.fn().mockResolvedValue([{ ...cash, method: "voucher" }]),
    });
    await flush(el);
    expect(giveBackButton(el)).toBeNull();
  });

  it("an old refundable-balance read cannot expose Refund on a newer unsupported invoice", async () => {
    let resolve!: (value: RefundableTender[]) => void;
    const getRefundableTenders = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<RefundableTender[]>((done) => {
            resolve = done;
          }),
      )
      .mockResolvedValue([{ ...cash, method: "voucher" }]);
    const { el, view } = await open({ getRefundableTenders });
    emit(ticket(el)!, "back-to-find-bill");
    await expect.poll(() => ticket(el)).toBeNull();
    emit(view, "find-transaction-open", { row: transactionRow({ saleId: "sale-2" }) });
    await flush(el);
    resolve([cash]);
    await flush(el);
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    expect(giveBackButton(el)).toBeNull();
  });
});
