import { liveReadFixture } from "../test/live-connection.js";
import { appRefusal } from "../test/order-refusal.js";
import { deferred } from "../test/clock-app.js";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import { TillApi as RealTillApi } from "./api/client.js";
import {
  discardUnsavedLeave,
  heldTable,
  billOf,
  line,
  bill120,
  balanceOf,
  paymentOf,
  invoiceOf,
  till,
  stubApi,
  flush,
  emit,
  expectRefundRows,
  text,
  money,
  tableOrder,
  dialog,
  closeBillPay,
  inDialog,
  choosePayWay,
  shownBalance,
  balanceShows,
  openTable,
  openDialog,
  showBillFooter,
  type,
  press,
  reviewAmount,
  splitAmong,
} from "../test/bill-pay-app.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import {
  cancelReason,
  expectSlidesAway,
  mountWidget,
  panelBackButton,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { SUBMIT_RETRY_PAUSE_MS, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { directBillRefund } from "./screens/till-bill-refund.js";
import type { TillBillRefundDialog } from "./widgets/bill-refund-dialog.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type {
  BillBalance,
  BillPaymentView,
  ZeroCloseResult,
  BillRefundRequest,
  BillRefundResult,
  BillRefundView,
} from "./api/payments-api.js";
import { chooseApprover, shownRefusal } from "./widgets/approval-step.test-helpers.js";
import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import {
  api,
  mountApp,
  setApi,
  idleActivity,
  signOutIdle,
  buildChanged,
  unloadGuarded,
  updateBar,
  acme,
} from "../test/bill-payment-app-fixture.js";

describe("till-app: giving back a bill payment", () => {
  const partly = billOf({ outstanding: "70.00", hasPayments: true });
  const cashPaid = paymentOf();
  const keyedCard = paymentOf({
    method: "card",
    entry: "manual",
    applied: "50.00",
    tendered: null,
    change: null,
    refundNeeds: { toCard: "sale.refund", inCash: "sale.refund" },
  });
  const readerCard = paymentOf({
    ...keyedCard,
    entry: "reader",
    refundNeeds: { toCard: "payment.take", inCash: "sale.refund" },
  });
  const refundOf = (over: Partial<BillRefundView> = {}): BillRefundView => ({
    id: "r-1",
    paymentId: "pay-1",
    submissionId: "rs-1",
    appliedAmount: "50.00",
    tipAmount: "0.00",
    reason: "Charged twice",
    state: "completed",
    createdAt: "2026-09-30T20:10:00.000Z",
    completedAt: "2026-09-30T20:10:00.000Z",
    ...over,
  });
  const holding = (payment: BillPaymentView) =>
    balanceOf({ received: "50.00", outstanding: "70.00", payments: [payment] });
  const givenBack = (payment: BillPaymentView, refund: BillRefundView): BillRefundResult => ({
    replayed: false,
    refund,
    balance: balanceOf({ payments: [{ ...payment, refunds: [refund] }] }),
  });
  it("checks a missing SumUp refund from the table and reloads the bill", async () => {
    const refund = refundOf({
      state: "pending",
      completedAt: null,
      provider: "sumup",
      sentAt: "2020-01-01T10:00:00Z",
      lastLookupAnswer: "none",
    });
    const balance = balanceOf({
      received: "150.00",
      outstanding: "-30.00",
      overpaid: "30.00",
      payments: [{ ...readerCard, applied: "150.00", refunds: [refund] }],
    });
    const getBillBalance = vi.fn().mockResolvedValue(balance);
    const checkBillRefund = vi.fn(async () => {
      getBillBalance.mockResolvedValue(
        balanceOf({ received: "120.00", outstanding: "0.00", payments: [readerCard] }),
      );
      return balance;
    });
    const { el } = await mountApp({
      getBillBalance,
      checkBillRefund,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
    });
    const order = await openTable(el);
    const waiting = () => order.shadowRoot!.querySelector("till-refund-waiting");
    await expect.poll(waiting).not.toBeNull();
    waiting()!.shadowRoot!.querySelector<HTMLElement>("wt-button")!.click();
    await expect.poll(waiting).toBeNull();
    expect(checkBillRefund).toHaveBeenCalledExactlyOnceWith(balance.workingOrderId, refund.id, {
      signal: expect.any(AbortSignal),
    });
  });

  const manager = [{ personId: "m-1", displayName: "Marta" }];
  const chargedTwice = { ...cancelReason, id: "Charged twice", name: "Charged twice" };
  const refundReasons = () => ({
    listAdjustmentReasons: vi.fn().mockResolvedValue([cancelReason, chargedTwice]),
  });

  const refundDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillBillRefundDialog>("till-bill-refund-dialog");
  const inRefund = (el: TillApp, selector: string) =>
    refundDialog(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(selector);
  const approval = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog[data-refund-approval]",
    );
  const refunds = () =>
    vi
      .mocked(api.refundBillPayment)
      .mock.calls.map(([billId, paymentId, request]) => ({ billId, paymentId, request }));
  const notPermitted = {
    code: "authorization.not_permitted",
    status: 403,
    permission: "sale.refund",
  };
  /** The server as it answers an operator who cannot give refunds: refused without a PIN, and a
   * refund carrying one answered by `withPin`. */
  const needsApproval =
    (withPin: (request: BillRefundRequest) => Promise<unknown>) =>
    (_billId: string, _paymentId: string, request: BillRefundRequest) =>
      request.override === undefined ? Promise.reject(notPermitted) : withPin(request);

  /** The bill holding `payment`, its dialog open, and a refund of it asked with `reason`. */
  async function askRefund(
    overrides: Record<string, unknown>,
    payment: BillPaymentView,
    reason = "Charged twice",
  ): Promise<TillApp> {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(payment)),
      listApprovers: vi.fn().mockResolvedValue(manager),
      ...refundReasons(),
      ...overrides,
    });
    await signInAndAskRefund(el, payment, reason);
    return el;
  }

  async function signInAndAskRefund(
    el: TillApp,
    payment: BillPaymentView,
    reason = "Charged twice",
    way = payment.method === "card" && payment.id,
  ): Promise<void> {
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, `[data-payment-refund="${payment.id}"]`);
    await chooseRefundReason(el, reason, () => {
      if (way) inRefund(el, `[data-way="${way}"]`)!.click();
    });
  }

  async function typeRefund(el: TillApp, amount: string): Promise<void> {
    const field = inRefund(el, 'wt-price-input[name="amount"]')!;
    const input = field.shadowRoot!.querySelector("input")!;
    input.value = amount;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await refundDialog(el)!.updateComplete;
  }

  async function chooseRefundReason(
    el: TillApp,
    reason: string,
    beforeSubmit?: () => void,
  ): Promise<void> {
    const combo = inRefund(
      el,
      'wt-combobox[name="reason"]',
    ) as HTMLElementTagNameMap["wt-combobox"];
    await expect
      .poll(() => combo.options.find((option) => option.label === reason)?.value)
      .toBeDefined();
    combo.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: combo.options.find((option) => option.label === reason)!.value },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    beforeSubmit?.();
    await flush(el);
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
  }

  async function pinPad(el: TillApp, digits: string): Promise<void> {
    const override = approval(el)!;
    await chooseApprover(override, "m-1");
    for (const digit of digits) {
      override
        .shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!
        .click();
      await override.updateComplete;
    }
    override.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
    await flush(el);
  }

  it("passes the wide table's order edge to a refund opened from Pay", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(1180, 820);
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(cashPaid)),
      ...refundReasons(),
    });
    const order = await openTable(el);
    await openDialog(el, "rest");
    await press(el, `[data-payment-refund="${cashPaid.id}"]`);
    const edge = order.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect().left;
    expect(edge).toBeGreaterThan(0);
    expect(refundDialog(el)!.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBeCloseTo(
      edge,
      0,
    );
  });

  it("an accepted refund clears dirty input before the following bill read starts", async () => {
    const refunded = givenBack(cashPaid, refundOf());
    let accepted = false;
    const dirtyAtRead: boolean[] = [];
    const getTablesState = vi.fn(async () => {
      if (accepted) {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        dirtyAtRead.push(event.defaultPrevented);
      }
      return [heldTable()];
    });
    const el = await askRefund(
      {
        getTablesState,
        refundBillPayment: vi.fn(async () => {
          accepted = true;
          return refunded;
        }),
      },
      cashPaid,
    );
    await expect.poll(() => dirtyAtRead.length).toBeGreaterThan(0);
    expect(dirtyAtRead).toEqual([false]);
    expect(refundDialog(el)).toBeNull();
    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: {
          submissionId: expect.any(String),
          appliedAmount: "50.00",
          tipAmount: "0.00",
          reason: "Charged twice",
        },
      },
    ]);
  });

  it("gives back the cash payment of an operator who can give refunds with no PIN, and asks for none", async () => {
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(cashPaid, refundOf()));
    const el = await askRefund({ refundBillPayment }, cashPaid);

    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: {
          submissionId: expect.any(String),
          appliedAmount: "50.00",
          tipAmount: "0.00",
          reason: "Charged twice",
        },
      },
    ]);
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(approval(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(inDialog(el, "[data-payment-refunded] wt-menu-row")).toMatchObject({
      label: "Refunded in cash",
      value: "−€50.00",
    });
  });

  const earlierCard = {
    ...readerCard,
    id: "reader",
    applied: "12.00",
    receivedAt: "2026-09-30T20:01:00.000Z",
  };
  const laterCash = {
    ...cashPaid,
    id: "later",
    applied: "3.00",
    tendered: "3.00",
    receivedAt: "2026-09-30T20:06:00.000Z",
  };
  it.each(["success", "second refused", "card only", "switch", "lost", "chosen drawer"])(
    "splits one Cash refund with one PIN or selects the card (%s)",
    async (outcome) => {
      const chosen = outcome === "chosen drawer";
      const drawerKey = "waitron-dashboard-document-printer:drawer";
      if (chosen) onTestFinished(() => localStorage.removeItem(drawerKey));
      let offline = outcome === "lost";
      const switched = outcome === "switch";
      const takesCash = outcome !== "card only";
      const card = { ...earlierCard, applied: "1.00", held: "7.00" };
      const cash = {
        ...laterCash,
        refundNeeds: { inCash: "payment.take" as const },
        applied: "0.00",
        held: "3.00",
      };
      const paid = refundOf({ paymentId: cash.id, appliedAmount: "3.00" });
      const back: BillRefundView[] = [];
      const fromCard = (refund: BillRefundView) => {
        back.push(refund);
        return givenBack(card, refund);
      };
      const balance = (partial: boolean) =>
        balanceOf({
          total: "1.00",
          received: "1.00",
          outstanding: partial ? "-7.00" : "-10.00",
          overpaid: partial ? "7.00" : "10.00",
          payments: [{ ...card, refunds: back }, partial ? { ...cash, refunds: [paid] } : cash],
          refundDestinations: {
            keptTip: [],
            overpaid: [
              {
                method: "cash",
                ...(partial
                  ? { paymentId: card.id }
                  : {
                      shares: [
                        { paymentId: card.id, amount: "7.00" },
                        { paymentId: cash.id, amount: "3.00" },
                      ],
                    }),
                maximum: partial ? "7.00" : "10.00",
                available: true,
                reason: null,
              },
              {
                method: "card",
                paymentId: card.id,
                maximum: "7.00",
                available: true,
                reason: null,
              },
            ],
          },
        });
      let partial = false;
      const { el } = await mountApp({
        refundDrawers: async () => (chosen ? [{ id: "bar", name: "Bar" }] : null),
        listApprovers: vi.fn().mockResolvedValue(manager),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: takesCash
            ? [...till.capabilities, "take-cash"]
            : ["integrated-card-payment"],
        }),
        getPartyBills: vi.fn(async () => [
          billOf({
            hasPayments: true,
            outstanding: partial ? "-7.00" : "-10.00",
            overpaid: partial ? "7.00" : "10.00",
          }),
        ]),
        getBillBalance: vi.fn(async () => balance(partial)),
        refundBillPayment: vi
          .fn()
          .mockImplementationOnce(async () => {
            if (chosen)
              return fromCard(
                refundOf({ paymentId: card.id, appliedAmount: "7.00", method: "cash" }),
              );
            if (!takesCash)
              return givenBack(card, refundOf({ paymentId: card.id, appliedAmount: "2.00" }));
            partial = true;
            return { refund: paid, balance: balance(true) };
          })
          .mockImplementation(async () => {
            if (offline) throw new TypeError("Failed to fetch");
            if (outcome !== "success" && refunds().length === 2)
              throw { code: "drawer.no_printer", status: 409 };
            return fromCard(
              refundOf({
                id: "r-2",
                paymentId: card.id,
                appliedAmount: "2.00",
                ...(!switched && { method: "cash" }),
              }),
            );
          }),
      });
      const order = await openTable(el, takesCash ? [] : ["payment.take"]);
      const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
      await expect.poll(button).not.toBeNull();
      button()!.click();
      await expect.poll(() => refundDialog(el)).not.toBeNull();
      const submit = () => inRefund(el, "[data-refund-continue]")!;
      expect(text(submit())).toBe(takesCash ? "Refund €10.00" : "Refund €7.00");
      const input = inRefund(el, 'wt-price-input[name="amount"]')!.shadowRoot!.querySelector(
        "input",
      )!;
      if (chosen) {
        const drawer = () => inRefund(el, "wt-combobox[name=drawer]");
        await expect.poll(drawer).not.toBeNull();
        drawer()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
        submit().click();
        await expect.poll(() => approval(el)).not.toBeNull();
        await pinPad(el, "1234");
        await expect.poll(() => refunds().length).toBeGreaterThan(0);
        expect(refunds()).toMatchObject([
          {
            paymentId: card.id,
            request: {
              appliedAmount: "10.00",
              drawer: "bar",
              split: true,
              cashInstead: true,
              overpaid: true,
              override: { personId: "m-1", pin: "1234" },
            },
          },
        ]);
        await expectRefundRows(el, [["Refunded in cash", "−€7.00"]]);
        expect(localStorage.getItem(drawerKey)).toBe("bar");
        return;
      }
      input.value = takesCash ? "5.00" : "2.00";
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await refundDialog(el)!.updateComplete;
      if (!takesCash) {
        expect(text(submit())).toBe("Refund €2.00");
        submit().click();
        await expect
          .poll(refunds)
          .toMatchObject([{ paymentId: card.id, request: { appliedAmount: "2.00" } }]);
        expect(refunds()[0]!.request).not.toHaveProperty("cashInstead");
        return;
      }
      expect(text(submit())).toBe("Refund €5.00");
      submit().click();
      await expect.poll(() => approval(el)).not.toBeNull();
      expect(vi.mocked(api.listApprovers).mock.calls[0]![0]).toBe("sale.refund");
      expect(refunds()).toEqual([]);
      await pinPad(el, "1234");
      const override = { personId: "m-1", pin: "1234" };
      await expect
        .poll(() => (offline ? refunds().slice(0, 2) : refunds()))
        .toMatchObject([
          { paymentId: cash.id, request: { appliedAmount: "3.00", overpaid: true, override } },
          {
            paymentId: card.id,
            request: { appliedAmount: "2.00", cashInstead: true, overpaid: true, override },
          },
        ]);
      expect(refunds()[0]!.request).not.toHaveProperty("cashInstead");
      const both: [string, string][] = [
        ["Refunded in cash", "−€2.00"],
        ["Refunded in cash", "−€3.00"],
      ];
      if (outcome === "success") {
        await expectRefundRows(el, both);
        return;
      }
      await expect
        .poll(() => text(inRefund(el, "[slot=footer] [data-pay-refunded]")), { timeout: 3000 })
        .toBe("Refunded €3.00 in cash.");
      const error = inRefund(el, "wt-form-actions")!.shadowRoot!.querySelector("[data-error]");
      const gap = submit().getBoundingClientRect().top - error!.getBoundingClientRect().bottom;
      expect(gap).toBeGreaterThanOrEqual(11.9);
      expect(gap).toBeLessThanOrEqual(12.1);
      offline = false;
      if (switched) inRefund(el, '[data-way="reader"]')!.click();
      await expect.poll(() => text(submit())).toBe("Refund €2.00");
      submit().click();
      await expect.poll(() => approval(el)).not.toBeNull();
      await pinPad(el, "1234");
      if (switched) {
        await expectRefundRows(el, [["Refunded to the card", "−€2.00"], both[1]!]);
        expect(refunds().at(-1)!.request).not.toHaveProperty("cashInstead");
        return;
      }
      await expectRefundRows(el, both);
      expect(refunds().at(-1)).toMatchObject({
        paymentId: card.id,
        request: { appliedAmount: "2.00", cashInstead: true, override },
      });
      expect(refunds().at(-1)!.request.submissionId).toBe(refunds()[1]!.request.submissionId);
      expect(refunds()[1]!.request.submissionId).not.toBe(refunds()[0]!.request.submissionId);
    },
  );

  it("refunds the box's single €5 share in cash from the card despite €3 later cash", async () => {
    const card = earlierCard;
    const cash = laterCash;
    const due = { total: "10.00", outstanding: "-5.00", overpaid: "5.00" };
    const { el } = await mountApp({
      listApprovers: vi.fn().mockResolvedValue(manager),
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ ...due, hasPayments: true })]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          ...due,
          received: "15.00",
          payments: [card, cash],
          refundDestinations: {
            keptTip: [],
            overpaid: [
              {
                method: "cash",
                paymentId: card.id,
                maximum: "5.00",
                available: true,
                reason: null,
              },
              {
                method: "card",
                paymentId: card.id,
                maximum: "5.00",
                available: true,
                reason: null,
              },
            ],
          },
        }),
      ),
      refundBillPayment: vi
        .fn()
        .mockResolvedValue(
          givenBack(card, refundOf({ paymentId: card.id, method: "cash", appliedAmount: "5.00" })),
        ),
    });
    const order = await openTable(el);
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await expect.poll(() => refundDialog(el)).not.toBeNull();
    expect(text(inRefund(el, "[data-refund-continue]"))).toBe("Refund €5.00");
    expect(inRefund(el, "[data-refund-payment-choice]")).toBeNull();
    inRefund(el, "[data-refund-continue]")!.click();
    await expect
      .poll(() => approval(el)?.reason)
      .toBe("Enter a PIN with Give cash refunds permission");
    expect(refunds()).toEqual([]);
    await pinPad(el, "1234");
    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: card.id,
        request: {
          submissionId: expect.any(String),
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: "Overpaid",
          overpaid: true,
          cashInstead: true,
          override: { personId: "m-1", pin: "1234" },
        },
      },
    ]);
  });

  it("opens Refund directly from the overpaid Table bill and picks the newest cash payment", async () => {
    const newestCash = { ...cashPaid, id: "cash-new", receivedAt: "2026-09-30T20:06:00.000Z" };
    const oldCash = { ...cashPaid, id: "cash-old", createdAt: "2026-09-30T20:01:00.000Z" };
    const card = { ...readerCard, id: "card", createdAt: "2026-09-30T20:08:00.000Z" };
    const withPin = vi.fn().mockResolvedValue(givenBack(newestCash, refundOf()));
    const { el } = await mountApp({
      listApprovers: vi.fn().mockResolvedValue(manager),
      refundBillPayment: needsApproval(withPin),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "150.00",
          outstanding: "-30.00",
          overpaid: "30.00",
          payments: [card, oldCash, newestCash],
        }),
      ),
      ...refundReasons(),
    });
    const order = await openTable(el);
    const orderPath = location.pathname;
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await flush(el);

    expect(dialog(el) !== null).toBe(false);
    expect(refundDialog(el)?.payment.id).toBe("cash-new");
    const refund = refundDialog(el);
    const refundPath = location.pathname;
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => approval(el)).not.toBeNull();
    history.back();
    await expect.poll(() => approval(el)).toBeNull();
    expect(location.pathname).toBe(refundPath);
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBeGreaterThan(0);
    expect(refundDialog(el)).toBe(refund);
    expect(approval(el)).toBeNull();
    expect(location.pathname).toBe(refundPath);
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => approval(el)).not.toBeNull();
    replace.mockClear();
    await pinPad(el, "1234");
    await expect.poll(() => location.pathname).toBe(orderPath);
    expect(dialog(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(
      replace.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
    ).not.toContain(orderPath + "/payment/pay");
  });

  it("Escape on the overpaid Table bill's Refund closes it at once, and it slides away", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "150.00",
          outstanding: "-30.00",
          overpaid: "30.00",
          payments: [cashPaid],
        }),
      ),
      ...refundReasons(),
    });
    el.style.setProperty("--wt-duration-move", "9s");
    const order = await openTable(el);
    const orderPath = location.pathname;
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await flush(el);
    const refund = refundDialog(el)!;
    expect(refund.overpaid).toBeTruthy();
    await endSlideOf(refund);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => location.pathname).toBe(orderPath);
    await vi.waitFor(() => expect(refund.inert || !refund.isConnected).toBe(true));
    await expectSlidesAway(refund);
  });

  it.each([
    ["the box cannot read the payments", t("bill_pay.balance_unavailable")],
    ["another till has already settled the excess", codeMessage("bill.not_overpaid", "en")],
    ["a card refund is already pending", codeMessage("bill.refund_in_progress", "en")],
  ])("Refund stays on the bill and says why when %s", async (reason, wording) => {
    const getBillBalance = vi.fn().mockResolvedValue(
      balanceOf({
        received: "150.00",
        outstanding: "-30.00",
        overpaid: "30.00",
        payments: [cashPaid],
      }),
    );
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance,
    });
    const order = await openTable(el);
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    if (reason === "the box cannot read the payments")
      getBillBalance.mockRejectedValue(new Error("unread"));
    else if (reason === "another till has already settled the excess")
      getBillBalance.mockResolvedValue(
        balanceOf({ status: "settled", outstanding: "0.00", payments: [cashPaid] }),
      );
    else
      getBillBalance.mockResolvedValue(
        balanceOf({
          received: "150.00",
          outstanding: "-30.00",
          overpaid: "30.00",
          payments: [
            {
              ...readerCard,
              applied: "150.00",
              refunds: [refundOf({ state: "pending", completedAt: null })],
            },
          ],
        }),
      );

    button()!.click();
    await expect.poll(() => text(appRefusal(el))).toBe(wording);
    expect(dialog(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
  });

  it.each(["Refund", "View payments"])(
    "refunds day-close excess from %s without opening the receipt",
    async (entry) => {
      const balance = balanceOf({
        status: "placed",
        dayClosed: true,
        saleId: "day-close-sale",
        received: "150.00",
        outstanding: "-30.00",
        overpaid: "30.00",
        payments: [
          paymentOf({
            applied: "152.00",
            tip: "3.00",
            tendered: "155.00",
            refunds: [refundOf({ appliedAmount: "2.00" })],
          }),
        ],
      });
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([
          billOf({
            status: balance.status,
            invoiceNumber: "A/45",
            receiptAvailable: true,
            hasPayments: true,
            outstanding: balance.outstanding,
            overpaid: balance.overpaid,
          }),
        ]),
        getBillBalance: vi.fn().mockResolvedValue(balance),
        refundBillPayment: vi
          .fn()
          .mockResolvedValue(givenBack(balance.payments[0]!, refundOf({ appliedAmount: "30.00" }))),
        ...refundReasons(),
      });
      const order = await openTable(el);
      const direct = entry === "Refund";
      const button = () =>
        order.shadowRoot!.querySelector<HTMLElement>(
          direct ? "[data-give-back]" : "[data-view-payments]",
        );
      await expect.poll(button).not.toBeNull();
      button()!.click();
      if (!direct) {
        await expect.poll(() => dialog(el)).not.toBeNull();
        await expect.poll(() => inDialog(el, '[data-payment-refund="pay-1"]')).not.toBeNull();
        await press(el, '[data-payment-refund="pay-1"]');
      }

      await expect.poll(() => refundDialog(el)?.suggested).toBe("30.00");
      expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
      expect(dialog(el) === null).toBe(direct);
      const amount = () =>
        refundDialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
          'wt-price-input[name="amount"]',
        )!;
      const changeAmount = async (value: string) => {
        const input = amount().shadowRoot!.querySelector("input")!;
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        await refundDialog(el)!.updateComplete;
      };
      await changeAmount("31.00");
      inRefund(el, "[data-refund-continue]")!.click();
      await refundDialog(el)!.updateComplete;
      expect(amount().error).toBe(
        t("bill_refund.amount_invalid").replace("{amount}", money("30.00")),
      );
      await changeAmount("30.00");
      inRefund(el, "[data-refund-continue]")!.click();
      await expect
        .poll(() => vi.mocked(api.refundBillPayment).mock.calls[0]?.slice(0, 3))
        .toEqual([
          "wo-4",
          "pay-1",
          expect.objectContaining({ appliedAmount: "30.00", tipAmount: "0.00", overpaid: true }),
        ]);
    },
  );

  it("shows the lower amount after the box refuses a stale direct refund", async () => {
    const cash = { method: "cash", paymentId: "pay-1", available: true, reason: null } as const;
    const due = { overpaid: "9.00", outstanding: "-9.00", hasPayments: true };
    const balance = (maximum: string, refunds: BillRefundView[] = []) =>
      balanceOf({
        overpaid: maximum,
        outstanding: `-${maximum}`,
        payments: [paymentOf({ applied: "129.00", refunds })],
        refundDestinations: { keptTip: [], overpaid: [{ ...cash, maximum }] },
      });
    const getBillBalance = vi.fn().mockResolvedValue(balance("9.00"));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf(due)]),
      getBillBalance,
      ...refundReasons(),
      refundBillPayment: vi.fn(async () => {
        getBillBalance.mockResolvedValue(balance("5.00", [refundOf({ appliedAmount: "4.00" })]));
        throw { code: "bill.overpaid_changed", status: 409, params: { overpaid: "5.00" } };
      }),
    });
    emit(await openTable(el), "table-give-back", { excess: "9.00" });
    await expect.poll(() => refundDialog(el)).not.toBeNull();
    expect(inRefund(el, '[name="amount"]')).toMatchObject({ value: "9.00" });
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => inRefund(el, '[name="amount"]')).toMatchObject({ value: "5.00" });
    expect(inRefund(el, "wt-form-actions")!.error).toBe(codeMessage("bill.overpaid_changed"));
    expect(refunds().map(({ request }) => request)).toMatchObject([
      { appliedAmount: "9.00", overpaid: true },
    ]);
  });

  it("offers nothing again from the order's Refund once another till has refunded all of the excess", async () => {
    const paid = paymentOf({ applied: "150.00" });
    const over = balanceOf({
      received: "150.00",
      outstanding: "-30.00",
      overpaid: "30.00",
      payments: [paid],
    });
    const refund = refundOf({ appliedAmount: "30.00" });
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(over),
      ...refundReasons(),
      refundBillPayment: vi.fn(async () => {
        const settled = { received: "120.00", outstanding: "0.00" };
        vi.mocked(api.getBillBalance).mockResolvedValue(
          balanceOf({ ...settled, payments: [{ ...paid, refunds: [refund] }] }),
        );
        throw { code: "bill.not_overpaid", status: 409 };
      }),
    });
    const order = await openTable(el);
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await expect.poll(() => refundDialog(el)).not.toBeNull();
    const amount = () => inRefund(el, '[name="amount"]');
    expect(amount()).toMatchObject({ value: "30.00" });
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => refundDialog(el)?.overpaid?.excess).toBe("0.00");
    await flush(el);
    expect.soft(amount()).toMatchObject({ value: "" });
    await chooseRefundReason(el, "Charged twice");
    expect(refundDialog(el)).not.toBeNull();
    expect(refunds()).toHaveLength(1);
  });

  it("drops a direct card refund's waiting notice once the bill read shows it complete", async () => {
    const payment = { ...readerCard, applied: "150.00" };
    const before = balanceOf({
      received: "150.00",
      outstanding: "-30.00",
      overpaid: "30.00",
      payments: [payment],
    });
    const pending = refundOf({ state: "pending", completedAt: null, appliedAmount: "30.00" });
    const completed = refundOf({ appliedAmount: "30.00" });
    const getBillBalance = vi.fn().mockResolvedValue(before);
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance,
      refundBillPayment: vi.fn().mockResolvedValue({
        refund: pending,
        balance: { ...before, payments: [{ ...payment, refunds: [pending] }] },
      }),
    });
    const order = await openTable(el);
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await expect.poll(() => refundDialog(el)).not.toBeNull();
    inRefund(el, `[data-way="${payment.id}"]`)!.click();
    inRefund(el, "[data-refund-continue]")!.click();
    const outcome = () => text(order.shadowRoot!.querySelector("[data-refund-outcome]"));
    await expect.poll(outcome).toBe(t("bill_refund.pending").replace("{amount}", money("30.00")));

    getBillBalance.mockResolvedValue(givenBack(payment, completed).balance);
    emit(order, "bill-balance-retry");
    await expect.poll(outcome).toBe("");
    await expectRefundRows(el, [["Refunded to the card", "−€30.00"]]);
  });

  it("closes after a full refund of the last payment on a zero-total bill", async () => {
    const bill = billOf({ total: "0.00", outstanding: "0.00", hasPayments: true, reopened: true });
    const holding = balanceOf({
      total: "0.00",
      received: "50.00",
      outstanding: "-50.00",
      overpaid: "50.00",
      payments: [cashPaid],
    });
    const refund = refundOf();
    const refunded = balanceOf({
      total: "0.00",
      outstanding: "0.00",
      payments: [{ ...cashPaid, left: "0.00", refunds: [refund] }],
    });
    const ticket = { ...invoiceOf("0.00"), payments: [] };
    const reply = deferred<ZeroCloseResult>();
    const recordSale = vi.fn();
    const closeZeroBill = vi.fn().mockReturnValue(reply.promise);
    const printReceipt = vi.fn();
    const requestEmailDelivery = vi.fn();
    const getPartyBills = vi
      .fn()
      .mockResolvedValue([{ ...bill, holdsMoney: true, overpaid: "50.00" }]);
    const getBillBalance = vi.fn().mockResolvedValue(holding);
    const { el } = await mountApp({
      ...refundReasons(),
      getPartyBills,
      getBillBalance,
      getTabLines: vi
        .fn()
        .mockResolvedValue({ lines: [line({ unitPriceGross: "0.00" })], revision: 0 }),
      refundBillPayment: vi.fn(async () => {
        getPartyBills.mockResolvedValue([bill]);
        getBillBalance.mockResolvedValue(refunded);
        return { refund, balance: refunded };
      }),
      ...{ recordSale, closeZeroBill, printReceipt, requestEmailDelivery },
    });
    const order = await openTable(el);
    await expect.poll(() => order.shadowRoot!.querySelector("[data-give-back]")).not.toBeNull();
    order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
    await flush(el);
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    await expectRefundRows(el, [["Refunded in cash", "−€50.00"]]);
    await closeBillPay(el);
    expect(refundDialog(el)).toBeNull();
    expect(dialog(el)).toBeNull();

    const foot = () => [
      ...order.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
        "[data-order-foot-bar] [data-foot]",
      ),
    ];
    const off = () => foot().map(({ disabled }) => disabled);
    await expect.poll(off).toEqual([false, false]);
    expect(foot().map(text)).toEqual(["Print corrected receipt", "Email corrected receipt"]);
    pastEarlyPress();
    foot()[0]!.click();
    foot()[0]!.click();
    await expect.poll(off).toEqual([true, true]);
    const correction = { saleId: "sale-2", fullInvoice: false, way: "printed" as const };
    reply.resolve({ ...ticket, correction });
    await flush(el);
    expect(closeZeroBill.mock.calls).toEqual([
      ["wo-4", expect.objectContaining({ receipt: { medium: "print" } })],
    ]);
    for (const other of [recordSale, printReceipt, requestEmailDelivery])
      expect(other).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it.each([
    ["0.00", false],
    ["0.00", true],
    ["5.00", false],
  ] as const)(
    "prints a handheld's correction with one payment of zero, starting no reader, after reading %s (takes cash: %s)",
    async (latestTotal, takesCash) => {
      const balance = balanceOf({
        total: "0.00",
        outstanding: "0.00",
        payments: [{ ...cashPaid, left: "0.00", refunds: [refundOf()] }],
      });
      const ticket = { ...invoiceOf("0.00"), payments: [] };
      const wire = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== "POST")
          return Response.json({ ...balance, total: latestTotal, outstanding: latestTotal });
        return latestTotal === "0.00"
          ? Response.json({ outcome: "settled", balance, invoice: ticket })
          : Response.json(
              { error: { code: "management.request_invalid", params: { field: "amount" } } },
              { status: 400 },
            );
      });
      const client = new RealTillApi("", wire);
      const { el } = await mountApp({
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: "pos",
          capabilities: [
            "take-orders",
            "print-receipt",
            "integrated-card-payment",
            ...(takesCash ? ["take-cash"] : []),
          ],
        }),
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            billOf({ total: "0.00", outstanding: "0.00", hasPayments: true, reopened: true }),
          ]),
        getBillBalance: vi.fn().mockResolvedValue(balance),
        getTabLines: vi.fn().mockResolvedValue({
          lines: [line({ unitPriceGross: "0.00" })],
          revision: 0,
        }),
        closeZeroBill: client.closeZeroBill.bind(client),
        smallScreen: true,
      });
      const order = await openTable(el);
      expect(order.handheld).toBe(true);
      expect(order.takesCash).toBe(takesCash);
      const print = () => order.shadowRoot!.querySelector<HTMLElement>('[data-foot="close-print"]');
      await expect.poll(() => text(print())).toBe("Print corrected receipt");
      pastEarlyPress();
      print()!.click();
      await flush(el);

      const writes = wire.mock.calls.filter(([, request]) => request?.method === "POST");
      expect(writes).toHaveLength(1);
      expect(api.takeBillPayment).not.toHaveBeenCalled();
      expect(writes[0]![0]).toBe("/api/working-orders/wo-4/payments");
      expect(JSON.parse(String(writes[0]![1]!.body))).toEqual({
        kind: "contribution",
        ...(takesCash ? { method: "cash", tendered: "0.00" } : { method: "card", entry: "reader" }),
        ...{ receipt: { medium: "print" }, revision: 0 },
        amount: "0.00",
        applied: "0.00",
        tip: "0.00",
        dining: "eat_in",
        expectedEdit: expect.any(Object),
        submissionId: expect.any(String),
        shownInvoice: null,
      });
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      if (latestTotal !== "0.00")
        await expect
          .poll(() => text(order.shadowRoot!.querySelector("[data-order-foot-bar]")))
          .toContain(codeMessage("bill.allocation_changed"));
    },
  );

  it("offers Print and Email for a free dish with a kept tip once the balance is known", async () => {
    const bill = billOf({
      total: "0.00",
      outstanding: "0.00",
      hasPayments: true,
      holdsMoney: true,
    });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([bill]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          total: "0.00",
          outstanding: "0.00",
          tips: "2.00",
          payments: [{ ...cashPaid, tip: "2.00", tendered: "52.00", refunds: [refundOf()] }],
        }),
      ),
      getTabLines: vi
        .fn()
        .mockResolvedValue({ lines: [line({ unitPriceGross: "0.00" })], revision: 0 }),
    });
    const order = await openTable(el);
    await showBillFooter(order);
    expect(order.shadowRoot!.querySelector('[data-foot="close-print"]')).not.toBeNull();
    expect(order.shadowRoot!.querySelector('[data-foot="close-email"]')).not.toBeNull();
    expect(order.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    order.billBalance = null;
    await order.updateComplete;
    expect(order.shadowRoot!.querySelector("[data-bill-payments]")).not.toBeNull();
    expect(order.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
  });

  const acknowledgmentOf = (refund: BillRefundView, workingOrderId = "wo-4") => ({
    parent: "bill" as const,
    workingOrderId,
    paymentReference: refund.paymentId,
    refund,
    printQueued: false,
    issuer: { venueName: "Venue", nif: "61000002T" },
    customerName: null,
    method: "cash" as const,
    last4: null,
  });

  it("retries a refused acknowledgment print without refunding twice", async () => {
    const refund = refundOf();
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(cashPaid, refund));
    const reprintTenderRefund = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue(undefined);
    const el = await askRefund(
      {
        refundBillPayment,
        getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgmentOf(refund)),
        reprintTenderRefund,
      },
      cashPaid,
    );
    await press(el, '[data-payment-refund-ack="r-1"]');
    const root = () => el.shadowRoot!.querySelector("till-refund-acknowledgment")?.shadowRoot;
    const print = () => root()?.querySelector<HTMLElement>("[data-refund-reprint]");
    await expect.poll(print).toBeTruthy();
    print()!.click();
    await expect
      .poll(() => root()?.querySelector(".form-message")?.textContent)
      .toContain(t("refund_ack.print_failed"));
    print()!.click();
    await expect.poll(print).toBeNull();
    expect(root()!.querySelector(".form-message")).toBeNull();
    expect(reprintTenderRefund).toHaveBeenCalledTimes(2);
    expect(refundBillPayment).toHaveBeenCalledOnce();
  });

  it("opens the completed payment refund's acknowledgment and prints it once on request", async () => {
    const refund = refundOf();
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(cashPaid, refund));
    const getTenderRefundAcknowledgment = vi.fn().mockResolvedValue(acknowledgmentOf(refund));
    const reprintTenderRefund = vi.fn().mockResolvedValue(undefined);
    const el = await askRefund(
      {
        refundBillPayment,
        getTenderRefundAcknowledgment,
        reprintTenderRefund,
      },
      cashPaid,
    );
    expect(reprintTenderRefund).not.toHaveBeenCalled();
    await press(el, '[data-payment-refund-ack="r-1"]');
    const receipt = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    await expect.poll(() => receipt()).not.toBeNull();
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledWith(refund.id);
    expect(receipt()!.shadowRoot!.textContent).not.toContain(t("tender_refund.completed"));
    expect(reprintTenderRefund).not.toHaveBeenCalled();
    receipt()!.shadowRoot!.querySelector<HTMLElement>("[data-refund-reprint]")!.click();
    await expect
      .poll(() => receipt()!.shadowRoot!.querySelector("[data-refund-reprint]"))
      .toBeNull();
    expect(reprintTenderRefund).toHaveBeenCalledExactlyOnceWith(refund.id, undefined);
    expect(refundBillPayment).toHaveBeenCalledOnce();
    receipt()!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!.click();
    await expect.poll(() => receipt()).toBeNull();
    expect(dialog(el)).not.toBeNull();
    expect(inDialog(el, "[data-payment-refunded]")).not.toBeNull();
  });

  it("Back from a refund acknowledgment keeps the Pay form", async () => {
    const refund = refundOf();
    const acknowledgment = acknowledgmentOf(refund);
    const reply = deferred<typeof acknowledgment>();
    const getTenderRefundAcknowledgment = vi.fn().mockReturnValue(reply.promise);
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockResolvedValue(givenBack(cashPaid, refund)),
        getTenderRefundAcknowledgment,
      },
      cashPaid,
    );
    await choosePayWay(el, "contribution");
    await type(el, "amount", "3.50");
    await reviewAmount(el);
    const payPath = location.pathname;
    expect(payPath).toMatch(/^\/app\/.*\/payment\/amount-review$/);
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      push.mockRestore();
      replace.mockRestore();
    });
    const receipt = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const link = '[data-payment-refund-ack="r-1"]';

    const closeMethods = [
      () => history.back(),
      () => userEvent.keyboard("{Escape}"),
      () => receipt()!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!.click(),
    ];
    for (const [index, close] of closeMethods.entries()) {
      push.mockClear();
      await press(el, link);
      if (index === 0) {
        expect(getTenderRefundAcknowledgment).toHaveBeenCalledOnce();
        expect(receipt()).toBeNull();
        expect(push).not.toHaveBeenCalled();
        expect(location.pathname).toBe(payPath);
        reply.resolve(acknowledgment);
      }
      await expect.poll(receipt).not.toBeNull();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(payPath.replace(/amount-review$/, "refund-acknowledgment"));

      await close();
      await expect.poll(receipt).toBeNull();
      expect(location.pathname).toBe(payPath);
      expect(dialog(el)?.checkedQuote?.request.asked.choice).toEqual({
        kind: "contribution",
        amount: "3.50",
      });
      await expect.poll(() => dialog(el)?.shadowRoot?.activeElement).toBe(inDialog(el, link));
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    }

    replace.mockClear();
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBe(1);
    expect(location.pathname).toBe(payPath);
    expect(receipt()).toBeNull();
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledTimes(3);
  });

  it("Back from a refund acknowledgment returns to the share form", async () => {
    const refund = refundOf({ appliedAmount: "20.00" });
    const balance = balanceOf({
      received: "30.00",
      outstanding: "90.00",
      payments: [{ ...cashPaid, refunds: [refund] }],
    });
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockResolvedValue({ refund, balance }),
        changeGuestSplit: vi.fn().mockResolvedValue(balance),
        getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgmentOf(refund)),
      },
      cashPaid,
    );
    await splitAmong(el, 3);
    const sharePath = location.pathname;
    const guest = () =>
      dialog(el)
        ?.shadowRoot?.querySelector("wt-share-list")
        ?.shares.find((share) => share.state === "current")?.name;
    expect(sharePath).toMatch(/\/payment\/share$/);
    expect(guest()).toBe("Guest 1");

    await press(el, '[data-payment-refund-ack="r-1"]');
    const receipt = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    await expect.poll(receipt).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "refund-acknowledgment"));

    history.back();
    await expect.poll(receipt).toBeNull();
    expect(location.pathname).toBe(sharePath);
    expect(guest()).toBe("Guest 1");
  });

  it("replaces the acknowledgment's address when the API changes", async () => {
    const refund = refundOf();
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockResolvedValue(givenBack(cashPaid, refund)),
        getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgmentOf(refund)),
      },
      cashPaid,
    );
    const payPath = location.pathname;
    await press(el, '[data-payment-refund-ack="r-1"]');
    expect(location.pathname).toBe(payPath.replace(/pay$/, "refund-acknowledgment"));
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());

    el.api = { ...api } as TillApi;
    await expect.poll(() => location.pathname).toBe(payPath);
    expect(el.shadowRoot!.querySelector("till-refund-acknowledgment")).toBeNull();
    expect(replace).toHaveBeenCalledOnce();
  });

  it("refuses a refund acknowledgment that answers for another bill and says it could not be opened", async () => {
    const refund = refundOf();
    const getTenderRefundAcknowledgment = vi
      .fn()
      .mockResolvedValue(acknowledgmentOf(refund, "wo-other"));
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockResolvedValue(givenBack(cashPaid, refund)),
        getTenderRefundAcknowledgment,
      },
      cashPaid,
    );
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await press(el, '[data-payment-refund-ack="r-1"]');
    await expect
      .poll(() =>
        [
          ...dialog(el)!.shadowRoot!.querySelectorAll<HTMLElement & { error: string }>(
            "wt-form-actions",
          ),
        ].map((actions) => actions.error),
      )
      .toContain(t("refund_ack.load_failed"));
    expect(push).not.toHaveBeenCalled();
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledWith(refund.id);
    expect(el.shadowRoot!.querySelector("till-refund-acknowledgment")).toBeNull();
  });

  it("gives back a cash payment with a manager's PIN when the operator cannot, under the same submission id, opens no drawer from the till, and shows the bill after it", async () => {
    const refunded = givenBack(cashPaid, refundOf());
    let latest = holding(cashPaid);
    const refundBillPayment = vi.fn(
      needsApproval(async () => {
        latest = refunded.balance;
        return refunded;
      }),
    );
    const getTabLines = vi.fn().mockResolvedValue({ lines: bill120, revision: 0 });
    const openDrawer = vi.fn();
    const el = await askRefund(
      { refundBillPayment, getBillBalance: vi.fn(async () => latest), getTabLines, openDrawer },
      cashPaid,
    );

    expect(api.listApprovers).toHaveBeenCalledOnce();
    expect(approval(el)!.authorizers).toEqual(manager);
    const readsBefore = getTabLines.mock.calls.length;
    await pinPad(el, "1234");

    const ask = { appliedAmount: "50.00", tipAmount: "0.00", reason: "Charged twice" };
    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: { submissionId: expect.any(String), ...ask },
      },
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: {
          submissionId: refunds()[0]!.request.submissionId,
          ...ask,
          override: { personId: "m-1", pin: "1234" },
        },
      },
    ]);
    expect(approval(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "0.00", "120.00"));
    expect(inDialog(el, '[data-payment-refunded="pay-1"] wt-menu-row')).toMatchObject({
      label: t("find_page.history_cash"),
      value: "−" + money("50.00"),
    });
    expect(inDialog(el, "[data-payment-refund]")).toBeNull();
    expect(getTabLines.mock.calls.length).toBeGreaterThan(readsBefore);
    expect(openDrawer).not.toHaveBeenCalled();
  });

  it("keeps the temporary balance explanation when closing the refund editor", async () => {
    const refundBillPayment = vi
      .fn()
      .mockResolvedValue(
        givenBack(
          readerCard,
          refundOf({ state: "failed", refusalReason: "provider_balance_unavailable" }),
        ),
      );
    const el = await askRefund({ refundBillPayment }, readerCard);
    expect(refundDialog(el)).toBeNull();
    expect(text(inDialog(el, "[data-pay-refunded]"))).toBe(
      `${t("bill_refund.failed").replace("{amount}", money("50.00"))} The card provider cannot refund this yet.`,
    );
  });

  it("asks for a PIN before recording a terminal refund from a day-closed excess", async () => {
    const refundBillPayment = vi.fn();
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      listApprovers: vi.fn().mockResolvedValue(manager),
      ...refundReasons(),
      getBillBalance: vi.fn().mockResolvedValue({
        ...holding(keyedCard),
        status: "placed",
        dayClosed: true,
        overpaid: "50.00",
        outstanding: "0.00",
      }),
      refundBillPayment,
    });
    const order = await openTable(el);
    emit(order, "refund-excess", { excess: "50.00" });
    await flush(el);
    expect(text(inRefund(el, ".body"))).not.toContain("Reason");
    expect(inRefund(el, '[name="reason"]')).toBeNull();
    inRefund(el, `[data-way="${keyedCard.id}"]`)!.click();
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);
    expect(approval(el)).not.toBeNull();
    expect(refundBillPayment).not.toHaveBeenCalled();
    await pinPad(el, "1234");
    expect(refunds()[0]!.request).toMatchObject({ reason: "Overpaid", overpaid: true });
  });

  it("opens on the whole payment in the regular Pay window", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(holding(keyedCard));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance,
      ...refundReasons(),
    });
    await openTable(el);
    getBillBalance.mockResolvedValue({ ...holding(keyedCard), overpaid: "20.00" });
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    expect(inRefund(el, '[name="amount"]')).toMatchObject({ value: "50.00" });
  });

  it.each(["cash", "typed", "terminal"])(
    "updates the limit when another till refunds while open (%s)",
    async (mode) => {
      const typed = mode === "typed";
      const payment = mode === "terminal" ? keyedCard : cashPaid;
      const stream = liveReadFixture();
      const getBillBalance = vi.fn().mockResolvedValue(holding(payment));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([partly]),
        getBillBalance,
        listApprovers: vi.fn().mockResolvedValue(manager),
        refundBillPayment: vi
          .fn()
          .mockResolvedValue(givenBack(payment, refundOf({ appliedAmount: "40.00" }))),
        ...refundReasons(),
        readLiveEvents: stream.read,
      });
      await openTable(el);
      stream.event("ready");
      await flush(el);
      await openDialog(el, "rest");
      await press(el, '[data-payment-refund="pay-1"]');
      if (typed) await typeRefund(el, "45.00");
      getBillBalance.mockResolvedValue(
        holding({ ...payment, refunds: [refundOf({ appliedAmount: "10.00" })] }),
      );
      stream.event("change", '[{"type":"bill_payments"}]');
      await expect
        .poll(() => inRefund(el, "[data-refunded]")?.textContent)
        .toContain("€10.00 refunded");
      expect(inRefund(el, '[name="amount"]')).toMatchObject({
        value: typed ? "45.00" : "40.00",
        error: typed ? "The amount must be over 0 and up to €40.00." : "",
      });
      expect(inRefund(el, '[data-way="cash"]')).toMatchObject({ hint: "up to €40.00" });
      if (mode === "terminal") {
        await chooseRefundReason(el, "Charged twice", () =>
          inRefund(el, '[data-way="pay-1"]')!.click(),
        );
        expect(text(inRefund(el, "[data-refund-terminal]"))).toContain(money("40.00"));
        inRefund(el, "[data-refund-terminal-done]")!.click();
        await flush(el);
        await pinPad(el, "1234");
        expect(refunds()[0]!.request).toMatchObject({
          appliedAmount: "40.00",
          manualConfirmed: true,
        });
      }
      if (typed) {
        expect(inRefund(el, "[data-refund-continue]")).toMatchObject({ disabled: true });
        await typeRefund(el, "35.00");
        expect(inRefund(el, '[name="amount"]')!.error).toBe("");
      }
    },
  );

  it("keeps the venue clock when the refund reply omits it", async () => {
    const refund = refundOf({ appliedAmount: "10.00" });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue({ ...holding(cashPaid), timeZone: "Pacific/Auckland" }),
      ...refundReasons(),
      refundBillPayment: vi.fn(async () => givenBack(cashPaid, refund)),
    });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    await typeRefund(el, "10.00");
    await chooseRefundReason(el, "Charged twice");
    await expect.poll(() => refundDialog(el)).toBeNull();
    expect(dialog(el)!.balance!.timeZone).toBe("Pacific/Auckland");
    await press(el, '[data-payment-refund="pay-1"]');
    expect(inRefund(el, "[data-refunded]")?.textContent).toContain("09:10");
  });

  it("offers what is left once the box refuses an amount another till has partly refunded", async () => {
    const elsewhere = { ...cashPaid, refunds: [refundOf({ appliedAmount: "10.00" })] };
    const getBillBalance = vi.fn().mockResolvedValue(holding(cashPaid));
    const refundBillPayment = vi.fn(async () => {
      getBillBalance.mockResolvedValue(holding(elsewhere));
      throw { code: "bill.refund_exceeds_payment", status: 409 };
    });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance,
      ...refundReasons(),
      refundBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    await chooseRefundReason(el, "Charged twice");
    expect(refunds()).toMatchObject([{ request: { appliedAmount: "50.00" } }]);
    expect(inRefund(el, '[name="amount"]')).toMatchObject({
      value: "40.00",
      error: codeMessage("bill.refund_exceeds_payment"),
    });
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    expect(refunds()[1]).toMatchObject({ request: { appliedAmount: "40.00" } });
  });

  it.each([
    ["all of it", { applied: "57.00", tip: "3.00" }, "30.00", "30.00", "0.00", "27.00"],
    ["part of it", { applied: "150.00", tip: "3.00" }, "30.00", "20.00", "10.00", "10.00"],
    ["more than the payment", { applied: "30.00", tip: "3.00" }, "40.00", null, "0.00", "30.00"],
  ])(
    "never offers more of an issued bill's excess, or a tip, once another till refunds %s",
    async (_, paid, excess, fromOwn, left, most) => {
      const own = paymentOf({ id: "own", ...paid });
      const reduced = {
        ...own,
        refunds: fromOwn ? [refundOf({ paymentId: "own", appliedAmount: fromOwn })] : [],
      };
      const issued = (overpaid: string, payment = own) =>
        balanceOf({
          status: overpaid === "0.00" ? "settled" : "placed",
          saleId: "sale-1",
          outstanding: `-${overpaid}`,
          ...(overpaid !== "0.00" && { overpaid }),
          payments: [payment, paymentOf({ id: "other", applied: "130.00" })],
        });
      const getBillBalance = vi.fn().mockResolvedValue(issued(excess));
      const { el } = await mountApp({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf({ status: "placed", hasPayments: true, overpaid: excess })]),
        getBillBalance,
        ...refundReasons(),
        refundBillPayment: vi.fn(async () => {
          getBillBalance.mockResolvedValue(issued(left, reduced));
          throw { code: "bill.overpaid_changed", status: 409 };
        }),
      });
      emit(await openTable(el), "table-give-back", { excess: null });
      await expect
        .poll(() => dialog(el) && inDialog(el, '[data-payment-refund="own"]'))
        .toBeTruthy();
      await press(el, '[data-payment-refund="own"]');
      const amount = () => inRefund(el, '[name="amount"]');
      expect(amount()).toMatchObject({ value: "30.00" });
      inRefund(el, "[data-refund-continue]")!.click();
      await expect.poll(() => refundDialog(el)!.refusal?.code).toBe("bill.overpaid_changed");
      await flush(el);
      const gone = left === "0.00";
      expect(amount()).toMatchObject({ value: gone ? "" : most });
      if (gone) {
        await chooseRefundReason(el, "Charged twice");
        expect(amount()).toMatchObject({
          value: "",
          error: t("bill_refund.amount_invalid").replace("{amount}", money(most)),
        });
        expect(refunds()).toHaveLength(1);
        await typeRefund(el, most);
      }
      inRefund(el, "[data-refund-continue]")!.click();
      await expect.poll(() => refunds().length).toBe(2);
      expect(refunds()[1]!.request).toMatchObject({ appliedAmount: most, tipAmount: "0.00" });
    },
  );

  it.each(["no answer", "a separate terminal", "a newer press"])(
    "keeps the amount already sent after a refusal: %s",
    async (why) => {
      const paid =
        why === "a separate terminal"
          ? { ...keyedCard, refundNeeds: readerCard.refundNeeds }
          : cashPaid;
      const elsewhere = holding({ ...paid, refunds: [refundOf({ appliedAmount: "10.00" })] });
      const read = deferred<BillBalance>();
      const getBillBalance = vi.fn().mockResolvedValue(holding(paid));
      const refundBillPayment = vi.fn(async () => {
        if (refundBillPayment.mock.calls.length > 1 && why === "a newer press")
          return new Promise<never>(() => {});
        if (why === "a newer press") getBillBalance.mockReturnValue(read.promise);
        else getBillBalance.mockResolvedValue(elsewhere);
        throw why === "no answer"
          ? new TypeError("Failed to fetch")
          : { code: "bill.refund_exceeds_payment", status: 409 };
      });
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([partly]),
        getBillBalance,
        ...refundReasons(),
        refundBillPayment,
      });
      await openTable(el);
      await openDialog(el, "rest");
      await press(el, '[data-payment-refund="pay-1"]');
      await chooseRefundReason(el, "Charged twice", () =>
        inRefund(el, '[data-way="pay-1"]')?.click(),
      );
      inRefund(el, "[data-refund-terminal-done]")?.click();
      await expect
        .poll(() => refundDialog(el)?.refusal?.code, { timeout: 10_000 })
        .toBe(why === "no answer" ? "network" : "bill.refund_exceeds_payment");
      if (why === "a newer press") inRefund(el, "[data-refund-continue]")!.click();
      read.resolve(elsewhere);
      await flush(el, 5);
      expect(refundDialog(el)!.payment).toEqual(paid);
    },
  );

  it("asks for a fresh PIN before sending cash for a keyed card and shows the drawer refusal", async () => {
    const refundBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "drawer.no_printer", status: 409 })
      .mockResolvedValueOnce(givenBack(keyedCard, refundOf({ method: "cash" })));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(keyedCard)),
      listApprovers: vi.fn().mockResolvedValue(manager),
      ...refundReasons(),
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
      refundBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    await chooseRefundReason(el, "Charged twice", () => {
      const cash = inRefund(el, '[data-way="cash"]');
      expect(cash).not.toBeNull();
      cash!.click();
    });
    expect(approval(el)?.reason).toBe("Enter a PIN with Give cash refunds permission");
    expect(inRefund(el, "[data-refund-terminal]")).toBeNull();
    expect(refunds()).toEqual([]);
    await pinPad(el, "1234");
    expect(approval(el)).toBeNull();
    expect(location.pathname).toMatch(/\/payment\/refund$/);
    expect(inRefund(el, "wt-form-actions")!.error).toBe("This device has no cash drawer assigned.");
    expect(refunds()[0]).toEqual({
      billId: "wo-4",
      paymentId: "pay-1",
      request: {
        submissionId: expect.any(String),
        appliedAmount: "50.00",
        tipAmount: "0.00",
        reason: "Charged twice",
        cashInstead: true,
        override: { personId: "m-1", pin: "1234" },
      },
    });

    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    expect(refunds()).toHaveLength(1);
    await pinPad(el, "1234");
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(inDialog(el, "[data-payment-refunded] wt-menu-row")).toMatchObject({
      label: "Refunded in cash",
      value: "−€50.00",
    });
  });

  describe("asks for a PIN only when the operator lacks the right the box names", () => {
    const supervisor = ["payment.take", "sale.refund"];
    const card = readerCard;

    async function askAs(
      permissions: string[],
      payment: BillPaymentView,
      refundBillPayment: ReturnType<typeof vi.fn>,
      cash = false,
    ): Promise<TillApp> {
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([partly]),
        getBillBalance: vi.fn().mockResolvedValue(holding(payment)),
        listApprovers: vi.fn().mockResolvedValue(manager),
        ...refundReasons(),
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
        refundBillPayment,
      });
      await openTable(el, permissions);
      await openDialog(el, "rest");
      await press(el, `[data-payment-refund="${payment.id}"]`);
      await chooseRefundReason(el, "Charged twice", () => {
        inRefund(el, `[data-way="${cash ? "cash" : payment.id}"]`)!.click();
      });
      return el;
    }

    it("a supervisor gives cash back for a card payment with no PIN step and no override", async () => {
      const refundBillPayment = vi
        .fn()
        .mockResolvedValue(givenBack(card, refundOf({ method: "cash" })));
      const el = await askAs(supervisor, card, refundBillPayment, true);
      expect(approval(el)).toBeNull();
      expect(api.listApprovers).not.toHaveBeenCalled();
      expect(refunds()).toHaveLength(1);
      expect(refunds()[0]!.request).toMatchObject({ cashInstead: true });
      expect(refunds()[0]!.request).not.toHaveProperty("override");
    });

    it("staff giving cash back for the same card payment see the PIN step before anything is sent", async () => {
      const refundBillPayment = vi.fn();
      const el = await askAs(["payment.take"], card, refundBillPayment, true);
      expect(approval(el)).not.toBeNull();
      expect(refundBillPayment).not.toHaveBeenCalled();
    });

    // The Pay window is not offered without payment.take; an overpaid bill's Give back is.
    it("a person lacking payment.take giving an overpaid card payment back to the card is offered its holders to approve", async () => {
      const payment = { ...card, applied: "150.00" };
      const refundBillPayment = vi.fn();
      const { el } = await mountApp({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
          ]),
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            received: "150.00",
            outstanding: "-30.00",
            overpaid: "30.00",
            payments: [payment],
          }),
        ),
        listApprovers: vi.fn().mockResolvedValue(manager),
        refundBillPayment,
      });
      const order = await openTable(el, ["sale.refund"]);
      const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
      await expect.poll(button).not.toBeNull();
      button()!.click();
      await expect.poll(() => refundDialog(el)).not.toBeNull();
      inRefund(el, `[data-way="${payment.id}"]`)!.click();
      inRefund(el, "[data-refund-continue]")!.click();
      await expect.poll(() => approval(el)).not.toBeNull();
      expect(refundBillPayment).not.toHaveBeenCalled();
      expect(api.listApprovers).toHaveBeenCalledWith("payment.take", expect.anything());
    });

    it("staff giving cash back for a card payment are offered holders of sale.refund to approve", async () => {
      const el = await askAs(["payment.take"], card, vi.fn(), true);
      expect(approval(el)).not.toBeNull();
      expect(api.listApprovers).toHaveBeenCalledWith("sale.refund", expect.anything());
    });

    it("offers the holders of the right a refusal names, when the box named none ahead", async () => {
      const unnamed: BillPaymentView = { ...card, refundNeeds: undefined };
      const el = await askRefund(
        {
          refundBillPayment: vi
            .fn()
            .mockRejectedValue({ ...notPermitted, permission: "payment.take" }),
        },
        unnamed,
      );
      await expect.poll(() => approval(el)).not.toBeNull();
      expect(api.listApprovers).toHaveBeenCalledWith("payment.take", expect.anything());
    });

    it("staff refunding a card payment in full to the card see no PIN step", async () => {
      const refundBillPayment = vi.fn().mockResolvedValue(givenBack(card, refundOf()));
      const el = await askAs(["payment.take"], card, refundBillPayment);
      expect(approval(el)).toBeNull();
      expect(refunds()).toHaveLength(1);
      expect(refunds()[0]!.request).not.toHaveProperty("override");
      expect(refunds()[0]!.request).not.toHaveProperty("cashInstead");
    });

    it("a supervisor records a hand-keyed card's terminal refund with no PIN step", async () => {
      const keyed: BillPaymentView = {
        ...keyedCard,
        refundNeeds: { toCard: "sale.refund", inCash: "sale.refund" },
      };
      const refundBillPayment = vi.fn().mockResolvedValue(givenBack(keyed, refundOf()));
      const el = await askAs(supervisor, keyed, refundBillPayment);
      expect(text(inRefund(el, "[data-refund-terminal]"))).toBe(
        t("bill_refund.terminal_no_pin").replace("{amount}", money("50.00")),
      );
      inRefund(el, "[data-refund-terminal-done]")!.click();
      await flush(el);
      expect(approval(el)).toBeNull();
      expect(refunds()).toHaveLength(1);
      expect(refunds()[0]!.request).toMatchObject({ manualConfirmed: true });
      expect(refunds()[0]!.request).not.toHaveProperty("override");
    });
  });

  it("gives back a hand-keyed card on its terminal first, then records it with one manager's PIN", async () => {
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(keyedCard, refundOf()));
    const el = await askRefund({ refundBillPayment }, keyedCard);

    expect(approval(el)).toBeNull();
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(refundBillPayment).not.toHaveBeenCalled();
    expect(text(inRefund(el, "[data-refund-terminal]"))).toBe(
      t("bill_refund.terminal").replace("{amount}", money("50.00")),
    );
    inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);
    expect(approval(el)).not.toBeNull();
    await pinPad(el, "1234");

    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: {
          submissionId: expect.any(String),
          appliedAmount: "50.00",
          tipAmount: "0.00",
          reason: "Charged twice",
          manualConfirmed: true,
          override: { personId: "m-1", pin: "1234" },
        },
      },
    ]);
    expect(api.listApprovers).toHaveBeenCalledOnce();
    expect(refundDialog(el)).toBeNull();
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(inDialog(el, '[data-payment-refunded="pay-1"] wt-menu-row')).toMatchObject({
      value: "−€50.00",
    });
  });

  it("shows above the action a card taken at a reader that the server cannot give back, and asks for no terminal", async () => {
    const refundBillPayment = vi
      .fn()
      .mockRejectedValue({ code: "bill.refund_unsupported", status: 422, paymentId: "pay-1" });
    const el = await askRefund({ refundBillPayment }, readerCard);

    expect(refunds()).toHaveLength(1);
    expect(refunds()[0]!.request).not.toHaveProperty("manualConfirmed");
    expect(approval(el)).toBeNull();
    expect(inRefund(el, "[data-refund-terminal]")).toBeNull();
    expect(inRefund(el, "wt-form-actions")!.error).toBe(codeMessage("bill.refund_unsupported"));
  });

  it("names the refused approver on Refund", async () => {
    const el = await askRefund(
      { refundBillPayment: needsApproval(() => Promise.reject(notPermitted)) },
      cashPaid,
    );
    await pinPad(el, "7777");
    expect(inRefund(el, "wt-form-actions")!.error).toBe(
      "This person does not have permission to grant approval.",
    );
  });

  it("keeps the PIN prompt open after a wrong PIN, saying so, and reads the bill again", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(holding(cashPaid));
    const el = await askRefund(
      {
        getBillBalance,
        refundBillPayment: needsApproval(() =>
          Promise.reject({ code: "pin.invalid", status: 401 }),
        ),
      },
      cashPaid,
    );
    const readsBefore = getBillBalance.mock.calls.length;
    await pinPad(el, "0000");

    expect(approval(el)!.error?.code).toBe("pin.invalid");
    expect(shownRefusal(approval(el)!)).toBe(t("override.pin_invalid"));
    expect(refundDialog(el)).not.toBeNull();
    expect(getBillBalance.mock.calls.length).toBeGreaterThan(readsBefore);
  });

  it.each([
    [
      "takes the bill's new balance from a refund's answer, reading",
      0,
      () => givenBack(cashPaid, refundOf()),
    ],
    [
      "reads the balance once after a refused refund, and reads",
      1,
      () => Promise.reject({ code: "bill.refund_in_progress", status: 409 }),
    ],
  ] as const)("%s the bill's lines and bills again", async (_case, balanceReads, answer) => {
    const readCounts = () => ({
      balance: vi.mocked(api.getBillBalance).mock.calls.length,
      bills: vi.mocked(api.getPartyBills).mock.calls.length,
      lines: vi.mocked(api.getTabLines).mock.calls.length,
    });
    let atSend = { balance: 0, bills: 0, lines: 0 };
    const refundBillPayment = vi.fn(async () => {
      atSend = readCounts();
      return answer();
    });
    const el = await askRefund({ refundBillPayment }, cashPaid);
    await expect.poll(() => readCounts().bills).toBeGreaterThan(atSend.bills);
    await flush(el);

    expect(refundBillPayment).toHaveBeenCalledOnce();
    expect(readCounts()).toEqual({
      balance: atSend.balance + balanceReads,
      bills: atSend.bills + 1,
      lines: atSend.lines + 1,
    });
  });

  it("counts the approver's wait down in the refund's PIN prompt after too many wrong PINs", async () => {
    const el = await askRefund(
      {
        refundBillPayment: needsApproval(() =>
          Promise.reject({ code: "pin.throttled", retryAfterSeconds: 2, status: 429 }),
        ),
      },
      cashPaid,
    );
    await pinPad(el, "7777");

    expect(approval(el)!.error?.code).toBe("pin.throttled");
    expect(shownRefusal(approval(el)!)).toBe(
      `${t("override.pin_throttled")} ${t("login.throttled").replace("{n}", "2")}`,
    );
    expect(refundDialog(el)).not.toBeNull();
    expect(refundDialog(el)!.busy).toBe(false);
  });

  it("shows a refund the server refused above the refund's action, and reads the bill and its lines again", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(holding(cashPaid));
    const getTabLines = vi.fn().mockResolvedValue({ lines: bill120, revision: 0 });
    const el = await askRefund(
      {
        getBillBalance,
        getTabLines,
        refundBillPayment: needsApproval(() =>
          Promise.reject({ code: "bill.refund_in_progress", status: 409 }),
        ),
      },
      cashPaid,
    );
    const reads = [getBillBalance.mock.calls.length, getTabLines.mock.calls.length];
    await pinPad(el, "1234");

    expect(approval(el)).toBeNull();
    expect(inRefund(el, "wt-form-actions")!.error).toBe(codeMessage("bill.refund_in_progress"));
    expect(getBillBalance.mock.calls.length).toBeGreaterThan(reads[0]!);
    expect(getTabLines.mock.calls.length).toBeGreaterThan(reads[1]!);
  });

  it("says a card refund is waiting for the card provider", async () => {
    const el = await askRefund(
      {
        refundBillPayment: vi
          .fn()
          .mockResolvedValue(
            givenBack(readerCard, refundOf({ state: "pending", completedAt: null })),
          ),
      },
      readerCard,
    );

    expect(text(inDialog(el, "[data-pay-refunded]"))).toBe(
      t("bill_refund.pending").replace("{amount}", money("50.00")),
    );
  });

  it.each([true, false])(
    "opens an overpaid bill on the card its unanswered refund went to (unanswered %s)",
    (unconfirmed) => {
      const cards = ["pay-1", "pay-2"].map((id) => ({ ...readerCard, id }));
      const pay = {
        balance: { ...holding(cards[0]!), overpaid: "20.00", payments: cards },
        refusal: null,
      } as unknown as Parameters<typeof directBillRefund>[1];
      const order = { surface: "table", billId: "wo-1", visit: 1 } as const;
      const key = '["wo-1","pay-2"]';
      const sent = { submissionId: "s", key, request: {} as never, unconfirmed };
      expect(directBillRefund(1, pay, order, () => true, undefined, sent)).toMatchObject({
        payment: { id: unconfirmed ? "pay-2" : "pay-1" },
      });
    },
  );

  it("opens an overpaid bill on the unanswered refund's card only until the box refuses it", async () => {
    const payments = ["pay-1", "pay-2"].map((id) => ({ ...readerCard, id }));
    const way = { maximum: "30.00", available: true, reason: null };
    const overpaid = payments.map(({ id }) => ({ ...way, method: "card" as const, paymentId: id }));
    const refundDestinations = { keptTip: [], overpaid };
    const over = { received: "150.00", outstanding: "-30.00", overpaid: "30.00" };
    const refundBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ ...over, hasPayments: true })]),
      getBillBalance: vi.fn(async () => balanceOf({ ...over, payments, refundDestinations })),
      refundBillPayment,
      ...refundReasons(),
    });
    const order = await openTable(el);
    const opensOn = async (id: string) => {
      order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
      await expect.poll(() => refundDialog(el)).not.toBeNull();
      await expect.poll(() => inRefund(el, `[data-way="${id}"]`)).toHaveProperty("selected", true);
    };
    const sendAndClose = async (error: string) => {
      inRefund(el, "[data-refund-continue]")!.click();
      const said = () => inRefund(el, "wt-form-actions")!.error;
      await expect.poll(said, { timeout: 5_000 }).toBe(error);
      inRefund(el, "[data-refund-close]")!.click();
      await expect.poll(() => refundDialog(el)).toBeNull();
    };
    await opensOn("pay-1");
    inRefund(el, '[data-way="pay-2"]')!.click();
    await sendAndClose(t("bill_refund.unconfirmed"));
    await opensOn("pay-2");
    refundBillPayment.mockRejectedValue({ code: "bill.refund_in_progress", status: 409 });
    await sendAndClose(codeMessage("bill.refund_in_progress"));
    await opensOn("pay-1");
  });

  it("sends a refund that got no answer again under the same submission id", async () => {
    const refundBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(givenBack(cashPaid, refundOf()));
    const el = await askRefund({ refundBillPayment }, cashPaid);

    await expect.poll(() => refundBillPayment.mock.calls.length, { timeout: 5_000 }).toBe(2);
    await expect.poll(() => refundDialog(el)).toBeNull();
    const [first, again] = refunds();
    expect(again!.request.submissionId).toBe(first!.request.submissionId);
  });

  it("allows Cash from after an unanswered card refund", async () => {
    const refundBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const refundDrawers = async () => [{ id: "bar", name: "Bar" }];
    const el = await askRefund({ refundBillPayment, refundDrawers }, readerCard);
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5000 })
      .toBe(t("bill_refund.unconfirmed"));
    inRefund(el, '[data-way="cash"]')!.click();
    await expect
      .poll(() => inRefund(el, "wt-combobox[name=drawer]")?.hasAttribute("disabled"))
      .toBe(false);
  });

  it.each([true, false])(
    "says a refund that never got an answer may have succeeded, and gives the same id to the same refund again (chosen drawer %s)",
    async (chosen) => {
      const refundBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const key = "waitron-dashboard-document-printer:drawer";
      if (chosen) {
        localStorage.setItem(key, "bar");
        onTestFinished(() => localStorage.removeItem(key));
      }
      const el = await askRefund(
        {
          refundBillPayment,
          refundDrawers: async () => (chosen ? [{ id: "bar", name: "Bar" }] : null),
        },
        cashPaid,
      );

      await expect
        .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
        .toBe(t("bill_refund.unconfirmed"));
      if (chosen)
        expect(inRefund(el, "wt-combobox[name=drawer]")?.hasAttribute("disabled")).toBe(true);
      inRefund(el, "[data-refund-continue]")!.click();
      await flush(el);
      await expect.poll(() => refundBillPayment.mock.calls.length, { timeout: 5_000 }).toBe(6);

      const ids = new Set(refunds().map(({ request }) => request.submissionId));
      expect(ids.size).toBe(1);
      if (!chosen) return;
      inRefund(el, "[data-refund-close]")!.click();
      await expect.poll(() => refundDialog(el)).toBeNull();
      await press(el, '[data-payment-refund="pay-1"]');
      await expect
        .poll(() => inRefund(el, "wt-combobox[name=drawer]")?.hasAttribute("disabled"))
        .toBe(false);
    },
  );

  it.each([
    ["", "a payment"],
    ["TX1", "a payment"],
    ["", "an overpaid bill"],
    ["TX1", "an overpaid bill"],
  ])(
    "sends the note %j through the PIN, and locks it while that refund of %s has no answer, also reopened",
    async (typed, of) => {
      const shares = ["pay-1", "pay-2"].map((paymentId) => ({ paymentId, amount: "15.00" }));
      const payments = shares.map(({ paymentId: id }) => ({ ...cashPaid, id }));
      const way = { method: "outside_waitron" as const, shares, available: true, reason: null };
      const cash = { ...way, method: "cash" as const, maximum: "30.00" };
      const refundDestinations = { keptTip: [], overpaid: [cash, { ...way, maximum: "30.00" }] };
      const excess = { received: "150.00", outstanding: "-30.00", overpaid: "30.00" };
      const over = of === "an overpaid bill" && { ...excess, refundDestinations };
      const owed = { received: "100.00", outstanding: "20.00", ...over };
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ ...owed, hasPayments: true })]),
        getBillBalance: vi.fn(async () => balanceOf({ ...owed, payments })),
        listApprovers: vi.fn().mockResolvedValue(manager),
        refundBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        ...refundReasons(),
      });
      const order = await openTable(el);
      if (!over) await openDialog(el, "rest");
      const note = () => inRefund(el, "[name=outside-note]");
      const said = () => inRefund(el, "wt-form-actions")!.error;
      const unsure = "The refund got no answer, so it may have succeeded.";
      const opened = () => [!!note(), said()];
      const open = async (doubt = false, id = "pay-1") => {
        if (over) order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
        else await press(el, `[data-payment-refund="${id}"]`);
        await expect.poll(() => refundDialog(el)).not.toBeNull();
        await expect.poll(opened).toEqual(doubt ? [true, unsure] : [false, ""]);
        inRefund(el, '[data-way="cash"]')!.click();
        await expect.poll(opened).toEqual([false, doubt ? unsure : ""]);
        inRefund(el, '[data-way="outside_waitron"]')!.click();
        await expect.poll(note).not.toBeNull();
      };
      const close = async () => {
        inRefund(el, "[data-refund-close]")!.click();
        await expect.poll(() => refundDialog(el)).toBeNull();
      };
      const send = async (calls: number, disabled = true) => {
        if (over) inRefund(el, "[data-refund-continue]")!.click();
        else await chooseRefundReason(el, "Charged twice");
        await expect.poll(() => approval(el)).not.toBeNull();
        emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
        await expect.poll(() => refunds().length, { timeout: 5_000 }).toBe(calls);
        await expect.poll(() => approval(el), { timeout: 5_000 }).toBeNull();
        await expect.poll(note).toMatchObject({ disabled, value: typed });
      };
      await open();
      expect(note()).toMatchObject({ disabled: false, value: "" });
      emit(note()!, "wt-change", { value: typed });
      await send(3);
      await send(6);
      await close();
      if (!over) {
        await open(false, "pay-2");
        expect(note()).toMatchObject({ disabled: false, value: "" });
        await close();
      }
      await open(true);
      expect(note()).toMatchObject({ disabled: true, value: typed });
      await send(9);
      const refused = { code: "bill.refund_in_progress", status: 409 };
      vi.mocked(api.refundBillPayment).mockRejectedValueOnce(refused);
      await send(10, false);
      expect(said()).toBe(codeMessage("bill.refund_in_progress"));
      inRefund(el, '[data-way="cash"]')!.click();
      await expect.poll(opened).toEqual([false, ""]);
      inRefund(el, '[data-way="outside_waitron"]')!.click();
      await send(13);
      const { outsideNote, submissionId } = refunds()[0]!.request;
      expect(outsideNote).toBe(typed || undefined);
      for (const { request } of refunds()) expect(request).toEqual(refunds()[0]!.request);
      payments[0]!.refunds = [refundOf({ submissionId, appliedAmount: "15.00" })];
      await close();
      if (!over) await closeBillPay(el).then(() => openDialog(el, "rest"));
      await open();
      expect(note()).toMatchObject({ disabled: false, value: "" });
    },
  );

  it.each([
    ["a new number once the bill lists the first", true, true],
    ["the first one's number while the bill does not list it", false, true],
    ["the first one's number when the bill lists it only behind the open window", true, false],
    ["the first one's number when the bill lists it behind the window that sent it", true, null],
  ])("after a lost answer, sends the same part refund with %s", async (_, saved, payClosed) => {
    const stream = liveReadFixture();
    let again = false;
    let offline = false;
    const back: BillRefundView[] = [];
    const paid = () => ({ ...cashPaid, refunds: [...back] });
    const refundBillPayment = vi.fn(
      async (_bill: string, _payment: string, { submissionId }: BillRefundRequest) => {
        offline = !again;
        let refund = back.find((each) => each.submissionId === submissionId);
        if (!refund && (saved || !offline)) {
          refund = refundOf({ id: submissionId, submissionId, appliedAmount: "10.00" });
          back.push(refund);
        }
        if (offline) throw new TypeError("Failed to fetch");
        return { replayed: false, refund, balance: holding(paid()) };
      },
    );
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn(async () => {
        if (offline) throw new TypeError("Failed to fetch");
        return { ...holding(paid()), timeZone: "Pacific/Auckland" };
      }),
      ...refundReasons(),
      refundBillPayment,
      readLiveEvents: stream.read,
    });
    await openTable(el);
    stream.event("ready");
    await flush(el);
    const refundTen = async () => {
      await typeRefund(el, "10.00");
      await chooseRefundReason(el, "Charged twice");
    };
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    await refundTen();
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
      .toBe(t("bill_refund.unconfirmed"));
    if (payClosed) offline = false;
    again = true;
    if (payClosed !== null) {
      inRefund(el, "[data-refund-close]")!.click();
      await expect.poll(() => refundDialog(el)).toBeNull();
      if (payClosed) {
        await closeBillPay(el);
        await openDialog(el, "rest");
      }
      await press(el, '[data-payment-refund="pay-1"]');
    }
    if (!payClosed) {
      expect(inRefund(el, "wt-form-actions")!.error).toBe(t("bill_refund.unconfirmed"));
      offline = false;
      stream.event("change", '[{"type":"bill_payments"}]');
      await expect.poll(() => dialog(el)!.balance!.payments[0]!.refunds).toHaveLength(1);
      await expect
        .poll(() => inRefund(el, "[data-refunded]")?.textContent)
        .toMatch(/€10.00 refunded.*09:10/);
      expect(inRefund(el, "wt-form-actions")!.error).toBe("");
      const value = payClosed === null ? "10.00" : "50.00";
      expect(inRefund(el, '[name="amount"]')).toMatchObject({ value });
    }
    await refundTen();
    await expect.poll(() => refundDialog(el)).toBeNull();
    const ids = new Set(refunds().map(({ request }) => request.submissionId));
    expect([ids.size, back.length]).toEqual(saved && payClosed ? [2, 2] : [1, 1]);
  });

  // The server checks the approver's PIN before it looks the submission id up, so a wrong PIN says
  // nothing of whether the refund that got no answer was made.
  it("gives a refund that got no answer the same submission id after a wrong PIN, and again with the right one", async () => {
    const withPin = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await askRefund({ refundBillPayment: vi.fn(needsApproval(withPin)) }, cashPaid);
    await pinPad(el, "1234");
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
      .toBe(t("bill_refund.unconfirmed"));

    withPin
      .mockRejectedValueOnce({ code: "pin.invalid", status: 401 })
      .mockResolvedValueOnce(givenBack(cashPaid, refundOf()));
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    await pinPad(el, "0000");
    expect(approval(el)!.error?.code).toBe("pin.invalid");
    emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
    await flush(el);

    expect(refundDialog(el)).toBeNull();
    const ids = refunds().map(({ request }) => request.submissionId);
    expect(new Set(ids).size).toBe(1);
    expect(refunds().at(-1)!.request.override).toEqual({ personId: "m-1", pin: "1234" });
  });

  it("says who can approve could not be read, above the refund's action", async () => {
    const el = await askRefund(
      {
        refundBillPayment: needsApproval(vi.fn()),
        listApprovers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      },
      cashPaid,
    );

    expect(approval(el)).toBeNull();
    expect(inRefund(el, "wt-form-actions")!.error).toBe(t("bill_refund.approvers_failed"));
  });

  it("gives up reading who can approve at the time limit, and says it could not be read", async () => {
    let refuse: (error: unknown) => void = () => {};
    const refundBillPayment = vi.fn(
      () => new Promise<BillRefundResult>((_resolve, reject) => (refuse = reject)),
    );
    const listApprovers = vi.fn(
      (_permission: unknown, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        ),
    );
    const el = await askRefund({ refundBillPayment, listApprovers }, cashPaid);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      refuse(notPermitted);
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(listApprovers).toHaveBeenCalledOnce();
      expect(refundDialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      await refundDialog(el)!.updateComplete;

      expect(refundDialog(el)!.busy).toBe(false);
      expect(approval(el)).toBeNull();
      expect(inRefund(el, "wt-form-actions")!.error).toBe(t("bill_refund.approvers_failed"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers the Void reasons read for Give back, and reads them again after a failed read", async () => {
    const charged = { ...cancelReason, id: "r-charged", name: "Charged twice" };
    const reread = deferred<(typeof charged)[]>();
    const listAdjustmentReasons = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockReturnValueOnce(reread.promise)
      .mockResolvedValue([charged]);
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(cashPaid, refundOf()));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(cashPaid)),
      listAdjustmentReasons,
      refundBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, `[data-payment-refund="${cashPaid.id}"]`);
    await expect.poll(() => refundDialog(el)!.reasons).toBeNull();
    await expect.poll(() => refundDialog(el)!.reasonsLoading).toBe(false);

    inRefund(el, "[data-reasons-retry] [data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);
    await new Promise((resolve) => setTimeout(resolve, 50));
    reread.resolve([charged]);
    await expect.poll(() => refundDialog(el)!.reasons).toEqual([charged]);
    expect(listAdjustmentReasons).toHaveBeenCalledTimes(2);
    expect(inRefund(el, "[data-reasons-retry]")).toBeNull();
    const heading = inRefund(el, "wt-dialog")!.shadowRoot!.querySelector("h2");
    await vi.waitFor(() =>
      expect(deepActiveElement(), "focus on the window's heading").toBe(heading),
    );

    inRefund(el, "wt-combobox[name=reason]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "r-charged" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    expect(refunds().map(({ request }) => request.reason)).toEqual(["Charged twice"]);
  });

  it("shows the refusal naming the bill, not Give money back on the advance, when its payment is refunded after that bill took it off", async () => {
    const advancePaid = paymentOf({ hasTicket: true, saleId: "advance-sale" });
    const refundBillPayment = vi.fn().mockRejectedValue({
      code: "advance.taken_off_final_invoice",
      status: 409,
      saleId: "advance-sale",
      finalSaleId: "final-sale",
      invoiceNumber: "A/45",
      finalMoneyLeft: "20.00",
    });
    const el = await askRefund(
      {
        getPartyBills: vi
          .fn()
          .mockResolvedValue([{ ...partly, invoiceNumber: "A/45", status: "placed" }]),
        refundBillPayment,
        getTransactionReceipt: vi.fn(),
      },
      advancePaid,
    );

    expect(refundBillPayment).toHaveBeenCalledOnce();
    expect(inRefund(el, "wt-form-actions")!.error).toBe(
      "This advance payment was taken off the bill A/45, so dishes or goodwill cannot be refunded from this receipt or invoice.",
    );
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
    expect(api.getTransactionReceipt).not.toHaveBeenCalledWith("advance-sale", expect.anything());
  });

  it("puts a refusal of the reason under the reason", async () => {
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockRejectedValue({
          code: "management.request_invalid",
          status: 400,
          field: "reason",
        }),
      },
      cashPaid,
    );

    expect(inRefund(el, 'wt-combobox[name="reason"]')!.error).toBe(
      codeMessage("management.request_invalid"),
    );
  });

  it.each([
    ["wo-5", "Bill 2: This order already has a card payment in progress."],
    ["wo-unlisted", "Another bill: This order already has a card payment in progress."],
    ["wo-4", "This order already has a card payment in progress."],
  ])(
    "names the bill a refund waits for when it is another one: %s",
    async (workingOrderId, said) => {
      const el = await askRefund(
        {
          getPartyBills: vi
            .fn()
            .mockResolvedValue([partly, billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
          refundBillPayment: vi
            .fn()
            .mockRejectedValue({ code: "order.payment_in_flight", status: 409, workingOrderId }),
        },
        cashPaid,
      );

      expect(inRefund(el, "wt-form-actions")!.error).toBe(said);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "says a refund was refused by a box handing over, in %s",
    async (locale) => {
      const refundBillPayment = vi
        .fn()
        .mockRejectedValue({ code: "handover.stepping_down", status: 503 });
      const el = await askRefund(
        { getTill: vi.fn().mockResolvedValue({ ...till, locale }), refundBillPayment },
        cashPaid,
      );

      expect(refundBillPayment).toHaveBeenCalledOnce();
      const error = inRefund(el, "wt-form-actions")!.error;
      expect(error).toBe(codeMessage("handover.stepping_down"));
      expect(error).toMatch(locale === "es-ES" ? /traspasando el local/ : /handing over/);
    },
  );

  const refundUnconfirmedWords = (locale: string) =>
    locale === "es-ES" ? /puede que se haya completado/ : /may have succeeded/;

  it.each(["en-GB", "es-ES"])(
    "says a refund may have succeeded when its resend after no answer is refused by a box handing over, in %s",
    async (locale) => {
      const refundBillPayment = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValue({ code: "handover.stepping_down", status: 503 });
      const el = await askRefund(
        { getTill: vi.fn().mockResolvedValue({ ...till, locale }), refundBillPayment },
        cashPaid,
      );

      await expect.poll(() => refundBillPayment.mock.calls.length, { timeout: 5_000 }).toBe(2);
      await flush(el);
      const error = inRefund(el, "wt-form-actions")!.error;
      expect(error).not.toBe(codeMessage("handover.stepping_down"));
      expect(error).not.toMatch(locale === "es-ES" ? /traspasando el local/ : /handing over/);
      expect(error).toBe(t("bill_refund.unconfirmed"));
      expect(error).toMatch(refundUnconfirmedWords(locale));
      const ids = new Set(refunds().map(({ request }) => request.submissionId));
      expect(ids.size).toBe(1);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "says a refund that got no answer may have succeeded through a wrong PIN and a box handing over, in %s",
    async (locale) => {
      const withPin = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const el = await askRefund(
        {
          getTill: vi.fn().mockResolvedValue({ ...till, locale }),
          refundBillPayment: vi.fn(needsApproval(withPin)),
        },
        cashPaid,
      );
      await pinPad(el, "1234");
      await expect
        .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
        .toBe(t("bill_refund.unconfirmed"));

      withPin
        .mockRejectedValueOnce({ code: "pin.invalid", status: 401 })
        .mockRejectedValue({ code: "handover.stepping_down", status: 503 });
      inRefund(el, "[data-refund-continue]")!.click();
      await flush(el);
      await pinPad(el, "0000");
      expect(approval(el)!.error?.code).toBe("pin.invalid");
      emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
      await flush(el);

      const error = inRefund(el, "wt-form-actions")!.error;
      expect(error).not.toBe(codeMessage("handover.stepping_down"));
      expect(error).not.toMatch(locale === "es-ES" ? /traspasando el local/ : /handing over/);
      expect(error).toBe(t("bill_refund.unconfirmed"));
      expect(error).toMatch(refundUnconfirmedWords(locale));
      const ids = new Set(refunds().map(({ request }) => request.submissionId));
      expect(ids.size).toBe(1);
    },
  );

  it("asks once who can approve for two presses, and sends once for two approvals", async () => {
    let approvers: (list: typeof manager) => void = () => {};
    const listApprovers = vi.fn(
      () => new Promise<typeof manager>((resolve) => (approvers = resolve)),
    );
    let refunded: (result: BillRefundResult) => void = () => {};
    const withPin = vi.fn(() => new Promise<BillRefundResult>((resolve) => (refunded = resolve)));
    const refundBillPayment = vi.fn(needsApproval(withPin));
    const el = await askRefund({ listApprovers, refundBillPayment }, cashPaid);
    const ask = { appliedAmount: "50.00", tipAmount: "0.00", reason: "Charged twice" };
    emit(refundDialog(el)!, "bill-refund-continue", ask);
    approvers(manager);
    await flush(el);
    expect(refundBillPayment).toHaveBeenCalledOnce();
    expect(listApprovers).toHaveBeenCalledOnce();

    const approve = () => emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
    approve();
    approve();
    await flush(el);
    expect(refundDialog(el)?.busy).toBe(true);
    const go = vi.spyOn(history, "go");
    onTestFinished(() => go.mockRestore());
    history.back();
    await expect.poll(() => go.mock.calls.some(([distance]) => distance === 1)).toBe(true);
    await expect.poll(() => location.pathname).toMatch(/\/payment\/refund-approval$/);
    expect(approval(el)).not.toBeNull();
    refunded(givenBack(cashPaid, refundOf()));
    await flush(el);
    expect(withPin).toHaveBeenCalledOnce();
    expect(approval(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(location.pathname).toMatch(/\/payment\/pay$/);
  });

  it.each([
    ["who can approve", "approvers", "resolve"],
    ["a failed read of who can approve", "approvers", "reject"],
    ["a refund", "refund", "resolve"],
    ["a refusal", "refund", "reject"],
  ] as const)(
    "changes nothing when %s arrives after the operator has logged out",
    async (_case, request, settle) => {
      let answer: { resolve: (value: unknown) => void; reject: (error: unknown) => void } = {
        resolve: () => {},
        reject: () => {},
      };
      const later = () => new Promise((resolve, reject) => (answer = { resolve, reject }));
      const getBillBalance = vi.fn().mockResolvedValue(holding(cashPaid));
      const el = await askRefund(
        request === "approvers"
          ? {
              getBillBalance,
              refundBillPayment: needsApproval(vi.fn()),
              listApprovers: vi.fn(later),
            }
          : { getBillBalance, refundBillPayment: needsApproval(vi.fn(later)) },
        cashPaid,
      );
      if (request === "refund") {
        const override = approval(el)!;
        emit(override, "override-confirm", { personId: "m-1", pin: "1234" });
        await flush(el);
      }
      const reads = getBillBalance.mock.calls.length;

      emit(tableOrder(el), "logout");
      await discardUnsavedLeave(el);
      await flush(el);
      if (settle === "resolve")
        answer.resolve(request === "approvers" ? manager : givenBack(cashPaid, refundOf()));
      else answer.reject({ code: "bill.refund_in_progress" });
      await flush(el);

      expect(refundDialog(el)).toBeNull();
      expect(approval(el)).toBeNull();
      expect(dialog(el)).toBeNull();
      expect(getBillBalance).toHaveBeenCalledTimes(reads);
    },
  );

  it("keeps the next operator's refund that got no answer when an earlier operator's refund is answered late", async () => {
    let answer: (value: BillRefundResult) => void = () => {};
    const refundBillPayment = vi
      .fn()
      .mockImplementationOnce(() => new Promise<BillRefundResult>((resolve) => (answer = resolve)))
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await askRefund({ refundBillPayment }, cashPaid);
    emit(tableOrder(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    await signInAndAskRefund(el, cashPaid);
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
      .toBe(t("bill_refund.unconfirmed"));
    const unanswered = refunds().at(-1)!.request.submissionId;

    answer(givenBack(cashPaid, refundOf()));
    await flush(el);
    refundBillPayment.mockResolvedValueOnce(givenBack(cashPaid, refundOf()));
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);

    expect(refunds().at(-1)!.request.submissionId).toBe(unanswered);
  });

  it("resends the next operator's unanswered refund under its own id when an earlier operator's refund is refused while it is out", async () => {
    let refuseEarlier: (error: unknown) => void = () => {};
    let failNext: (error: unknown) => void = () => {};
    const refundBillPayment = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<BillRefundResult>((_resolve, reject) => (refuseEarlier = reject)),
      )
      .mockImplementationOnce(
        () => new Promise<BillRefundResult>((_resolve, reject) => (failNext = reject)),
      )
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await askRefund({ refundBillPayment }, cashPaid);
    emit(tableOrder(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    await signInAndAskRefund(el, cashPaid);
    const [earlier, next] = refunds().map(({ request }) => request.submissionId);
    expect(next).not.toBe(earlier);

    refuseEarlier({ code: "session.expired", status: 401 });
    await flush(el);
    failNext(new TypeError("Failed to fetch"));
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
      .toBe(t("bill_refund.unconfirmed"));
    refundBillPayment.mockResolvedValueOnce(givenBack(cashPaid, refundOf()));
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);

    expect(refunds().at(-1)!.request.submissionId).toBe(next);
  });

  it("sends the next operator's same refund under the id of one that got no answer after its operator logged out", async () => {
    let failEarlier: (error: unknown) => void = () => {};
    const refundBillPayment = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<BillRefundResult>((_resolve, reject) => (failEarlier = reject)),
      )
      .mockResolvedValue(givenBack(cashPaid, refundOf()));
    const el = await askRefund({ refundBillPayment }, cashPaid);
    emit(tableOrder(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      failEarlier(new TypeError("Failed to fetch"));
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    await signInAndAskRefund(el, cashPaid);

    const [earlier, next] = refunds().map(({ request }) => request.submissionId);
    expect(next).toBe(earlier);
  });

  it("asks for no approver when the operator's own refund is refused after they logged out", async () => {
    let refuse: (error: unknown) => void = () => {};
    const refundBillPayment = vi.fn(
      () => new Promise<BillRefundResult>((_resolve, reject) => (refuse = reject)),
    );
    const el = await askRefund({ refundBillPayment }, cashPaid);

    emit(tableOrder(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    refuse(notPermitted);
    await flush(el);

    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(approval(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
  });

  it.each(["browser Back", "Cancel", "Escape"])(
    "%s closes only the refund approval PIN prompt",
    async (close) => {
      const withPin = vi.fn();
      const push = vi.spyOn(history, "pushState");
      onTestFinished(() => push.mockRestore());
      const el = await askRefund({ refundBillPayment: needsApproval(withPin) }, cashPaid);
      const refund = refundDialog(el);
      expect(refund).not.toBeNull();
      expect(approval(el)).not.toBeNull();
      expect(
        push.mock.calls.filter(([, , url]) =>
          new URL(String(url), location.href).pathname.endsWith("/payment/refund-approval"),
        ),
      ).toHaveLength(1);

      if (close === "browser Back") history.back();
      else if (close === "Escape") await userEvent.keyboard("{Escape}");
      else approval(el)!.shadowRoot!.querySelector<HTMLElement>(".cancel")!.click();

      await expect.poll(() => approval(el) === null).toBe(true);
      expect(location.pathname).toMatch(/^\/app\/.*\/payment\/refund$/);
      expect(refundDialog(el)).toBe(refund);
      expect(inRefund(el, '[name="reason"]')).toHaveProperty("value", "Charged twice");
      await expect
        .poll(() => refund?.shadowRoot?.activeElement)
        .toBe(inRefund(el, "[data-refund-continue]"));
      expect(withPin).not.toHaveBeenCalled();
    },
  );

  it("can reopen approval if Escape dismissed it before the box refused a PIN", async () => {
    const reply = deferred<BillRefundResult>();
    const el = await askRefund(
      { refundBillPayment: needsApproval(vi.fn(() => reply.promise)) },
      cashPaid,
    );
    await pinPad(el, "1234");
    expect(refundDialog(el)?.busy).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => approval(el) === null).toBe(true);
    expect(location.pathname).toMatch(/\/payment\/refund$/);
    expect(refundDialog(el)?.busy).toBe(true);
    reply.reject({ code: "pin.invalid", status: 401 });
    await expect.poll(() => refundDialog(el)?.busy).toBe(false);
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => approval(el)?.shadowRoot?.querySelector("wt-dialog")?.open).toBe(true);
    expect(location.pathname).toMatch(/\/payment\/refund-approval$/);
  });

  it("Back asks about a typed approval PIN and keeps the separate Refund draft", async () => {
    const el = await askRefund({ refundBillPayment: needsApproval(vi.fn()) }, cashPaid);
    const prompt = approval(el)!;
    await chooseApprover(prompt, "m-1");
    const pad = prompt.shadowRoot!.querySelector("till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>('[data-key="1"]')!.click();
    await prompt.updateComplete;
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    history.back();
    await expect.poll(() => question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(approval(el)).toBe(prompt);
    expect(pad.value).toBe("1");
    history.back();
    await discardUnsavedLeave(el);
    await expect.poll(() => approval(el)).toBeNull();
    expect(refundDialog(el)).not.toBeNull();
    expect(inRefund(el, '[name="reason"]')).toHaveProperty("value", "Charged twice");
  });

  it("goes back to the refund when the PIN prompt is cancelled, and retains it until Discard", async () => {
    const withPin = vi.fn();
    const el = await askRefund({ refundBillPayment: needsApproval(withPin) }, cashPaid);
    approval(el)!.shadowRoot!.querySelector<HTMLElement>(".cancel")!.click();
    await flush(el);

    await expect.poll(() => approval(el)).toBeNull();
    expect(refundDialog(el)).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await question.updateComplete;
    expect(question.open).toBe(true);
    expect(refundDialog(el)).not.toBeNull();
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(
      refundDialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        '[name="reason"]',
      )!.value,
    ).toBe("Charged twice");
    await userEvent.keyboard("{Escape}");
    await flush(el);
    expect(question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => refundDialog(el)).toBeNull();
    expect(dialog(el)).not.toBeNull();
    expect(withPin).not.toHaveBeenCalled();
  });

  it("shows the box-update bar instead of reloading while a refund still waits for the server after an idle sign-out, and locks its note once the answer is lost", async () => {
    const reload = vi.fn();
    let lose!: (error: unknown) => void;
    const activity = idleActivity();
    setApi(
      stubApi({
        getPartyBills: vi.fn().mockResolvedValue([partly]),
        getBillBalance: vi.fn().mockResolvedValue(holding(cashPaid)),
        listApprovers: vi.fn().mockResolvedValue(manager),
        ...refundReasons(),
        refundBillPayment: vi.fn(() => new Promise((_, reject) => (lose = reject))),
      }),
    );
    const { el } = await mountWidget<TillApp>("till-app", {
      api,
      sessionActivity: activity as never,
      reload,
    });
    const asked = [cashPaid, "Charged twice", "outside_waitron"] as const;
    await signInAndAskRefund(el, ...asked);
    emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
    await expect.poll(refunds).toHaveLength(1);

    await signOutIdle(el, activity);
    expect(refundDialog(el)).toBeNull();
    expect(unloadGuarded()).toBe(false);
    buildChanged();
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
    lose(new TypeError("Failed to fetch"));
    await signInAndAskRefund(el, ...asked);
    await expect.poll(() => inRefund(el, "[name=outside-note]")).toHaveProperty("disabled", true);
    expect(refunds()).toHaveLength(1);
  });
});

describe("till-app: Refund on a payment that has its own ticket", () => {
  const advanceTender = {
    tenderId: "11111111-1111-4111-8111-111111111111",
    method: "cash",
    last4: null,
    appliedRemaining: "30.00",
    tipRemaining: "0.00",
    pendingRefundId: null,
    manual: false,
  };

  function withAdvance(bill: Partial<PartyBill> = {}) {
    return {
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
      getPartyBills: vi.fn(async () => [billOf(bill)]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "30.00",
          outstanding: "90.00",
          payments: [paymentOf({ applied: "30.00", hasTicket: true, saleId: "advance-sale" })],
        }),
      ),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("30.00")),
      getRefundableTenders: vi.fn().mockResolvedValue([advanceTender]),
      readGiveBack: vi.fn(() => new Promise(() => {})),
      refundBillPayment: vi.fn(),
    };
  }

  it("offers Keep alone when only advances hold the excess and no refund is available", async () => {
    const advance = withAdvance({
      total: "55.00",
      outstanding: "0.00",
      overpaid: "5.00",
      hasPayments: true,
    });
    advance.getBillBalance = vi.fn().mockResolvedValue(
      balanceOf({
        total: "55.00",
        received: "60.00",
        outstanding: "-5.00",
        overpaid: "5.00",
        payments: [
          paymentOf({ applied: "30.00", hasTicket: true, saleId: "older-sale" }),
          paymentOf({
            id: "pay-2",
            applied: "30.00",
            hasTicket: true,
            saleId: "advance-sale",
            receivedAt: "2026-09-30T21:00:00.000Z",
          }),
        ],
      }),
    );
    const { el } = await mountApp(advance);
    const order = await openTable(el);
    await expect
      .poll(() => text(order.shadowRoot!.querySelector("[data-overpaid] [data-keep-as-tip]")))
      .toBe("Keep €5.00 as tip");
    expect(order.shadowRoot!.querySelector("[data-overpaid] [role=status]")).toBeNull();
    expect(order.shadowRoot!.querySelector("[data-give-back]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("opens Give money back on that ticket, no bill refund, and the receipt's Back returns to that bill, not the floor", async () => {
    const { el } = await mountApp(withAdvance());
    await openTable(el);
    const billPath = location.pathname;
    expect(billPath).toMatch(/\/table\/[^/]+\/bill\/[^/]+$/);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.getRefundableTenders).toHaveBeenCalledWith("advance-sale", {});
    expect(api.readGiveBack).toHaveBeenCalledWith("advance-sale", {});
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")!.saleId).toBe("advance-sale");
    expect(dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(api.refundBillPayment).not.toHaveBeenCalled();
    const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
    const back = panelBackButton(
      ticket()!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!,
    );
    expect(
      ticket()!.shadowRoot!.querySelector<HTMLElement & { backLabel: string }>(
        "[data-back-to-find-bill]",
      )!.backLabel,
    ).toBe(t("action.back"));
    back.click();
    await vi.waitFor(() => expect(ticket()).toBeNull());
    await expect.poll(() => location.pathname).toBe(billPath);
    expect(el.shadowRoot!.querySelector("till-find-bill-screen:not([hidden])")).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("opens Give money back on that ticket, and no bill refund, once the table's receipt took it off", async () => {
    const takenOff = withAdvance({ invoiceNumber: "A/45", status: "placed" });
    takenOff.getBillBalance = vi.fn().mockResolvedValue(
      balanceOf({
        status: "placed",
        received: "30.00",
        outstanding: "90.00",
        payments: [
          paymentOf({
            applied: "30.00",
            hasTicket: true,
            saleId: "advance-sale",
            takenOffBy: { saleId: "table-sale", invoiceNumber: "A/45" },
            left: "30.00",
            tipLeft: "0.00",
            givenBack: "0.00",
          }),
        ],
      }),
    );
    const { el } = await mountApp(takenOff);
    await openTable(el);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.getRefundableTenders).toHaveBeenCalledWith("advance-sale", {});
    expect(api.readGiveBack).toHaveBeenCalledWith("advance-sale", {});
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")!.saleId).toBe("advance-sale");
    expect(dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("opens Give money back on the full invoice the ticket was made into, not on the receipt it replaced", async () => {
    const swapped = withAdvance();
    swapped.getBillBalance = vi.fn().mockResolvedValue(
      balanceOf({
        received: "30.00",
        outstanding: "90.00",
        payments: [
          paymentOf({
            applied: "30.00",
            hasTicket: true,
            saleId: "advance-sale",
            fullInvoiceSaleId: "full-invoice-sale",
            ticket: {
              invoiceNumber: "F/13",
              kind: "full",
              issuedOn: "2026-11-25",
              total: "30.00",
              vatBreakdown: [{ rate: "10.00", base: "27.27", tax: "2.73" }],
            },
          }),
        ],
      }),
    );
    swapped.getTransactionReceipt = vi.fn(async (saleId: string) =>
      saleId === "full-invoice-sale"
        ? { ...invoiceOf("30.00"), invoiceNumber: "F/13", invoiceType: "F1" as const }
        : { ...invoiceOf("30.00"), invoiceNumber: "S/90", invoiceType: "F2" as const },
    );
    const { el } = await mountApp(swapped);
    await openTable(el);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    const giveBack = el.shadowRoot!.querySelector("till-give-back-dialog")!;
    expect([giveBack.saleId, giveBack.invoiceNumber, giveBack.fullInvoice]).toEqual([
      "full-invoice-sale",
      "F/13",
      true,
    ]);
    expect(api.getTransactionReceipt).not.toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("opens Give money back on the full invoice of an advance on a full-invoice bill", async () => {
    const invoiced = withAdvance({ invoiceType: "F1", recipient: acme });
    invoiced.getTransactionReceipt = vi
      .fn()
      .mockResolvedValue({ ...invoiceOf("30.00"), invoiceNumber: "F/14", invoiceType: "F1" });
    const { el } = await mountApp(invoiced);
    await openTable(el);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    const giveBack = el.shadowRoot!.querySelector("till-give-back-dialog")!;
    expect([giveBack.saleId, giveBack.invoiceNumber, giveBack.fullInvoice]).toEqual([
      "advance-sale",
      "F/14",
      true,
    ]);
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("keeps the bill refund once the table's invoice exists", async () => {
    const { el } = await mountApp(withAdvance({ invoiceNumber: "F-0007", status: "placed" }));
    await openTable(el);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).not.toBeNull();
    expect(api.getTransactionReceipt).not.toHaveBeenCalledWith("advance-sale", expect.anything());
  });
});
