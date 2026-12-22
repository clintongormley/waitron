import type { BillEditExpected } from "./api/order-types.js";
import { refusalText } from "./widgets/pay-refusal.js";
import {
  coffeeName,
  spanishPaymentCannotIssueFullInvoice,
  spanishOverSimplifiedInvoiceLimit,
  spanishNoDepartmentForSale,
} from "../test/i18n/till-app-text.js";
import { appText } from "../test/order-refusal.js";
import { deferred } from "../test/clock-app.js";
import {
  balanceOf,
  cashCollection,
  receivedCash,
  pollDiskNotice,
  type as typePay,
  inDialog,
  takeBillPaymentFromDialog,
  cash,
  press,
  dialog as sharedPay,
} from "../test/bill-pay-app.js";
import { equipmentItem, receiptPrinterEquipment, roleOf } from "../test/pay-equipment-fixtures.js";
import type { TillFindBillScreen } from "./screens/till-find-bill-screen.js";
import { billRow, transactionRow } from "../test/find-bill-fixtures.js";
import {
  backFromCash,
  chooseCash,
  collectFindBillCashExact,
  openFoundCash,
  openSharedFoundPay,
  recordOtherCard,
  submitFoundCash,
  pressCashKeys,
  typeCash,
} from "../test/cash-pay.js";
import { page, userEvent } from "vitest/browser";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { formatMoney } from "@waitron/shared";
import { mountWidget } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { currentLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { CardOutcome } from "./widgets/tender-pay.js";
import type { CapabilityFlag } from "./layout.js";
import type { PayOutcome, Tender, TillSaleResult } from "./api/payments-api.js";
import {
  coffee,
  counter,
  currentApi,
  emit,
  flush,
  lock,
  mountApp,
  placedResult,
  saleResult,
  shell,
  stubApi,
  tenderPay,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import {
  alertShown,
  recoveryLink,
  heldSummary,
  diskStopEquipment,
  counterOrderAfterCard,
  ticket,
  closeTicket,
  printAgain,
  selectTab,
  floor,
  openFindBillFromMore,
  selectDebt,
} from "../test/till-app-shared.js";

describe("till-app", () => {
  it("a failed recordSale keeps the counter and the basket, showing a non-fatal error", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({ code: "sale.rejected" }),
    });
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledOnce();
    // The held-list refresh is gated to the SUCCESS path: a rejected pay must not re-read the list
    // (only the one call on entering the counter).
    expect(currentApi.listWorkingOrders).toHaveBeenCalledOnce();
    expect(ticket(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
    expect(store.lines).toHaveLength(1); // basket intact — the sale in progress is not lost
    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.error"));
    expect(appText(el)).not.toContain("sale.rejected"); // never leaks the raw code
  });

  /* A sale the FISCAL FILING refuses is permanent: the same basket rung up again builds the same
   * record and is refused again. The operator has no terminal — the till screen is their only
   * window — so telling them to try again is the one piece of advice that cannot work. */
  it.each([
    ["fiscal.record_invalid"],
    ["fiscal.foreign_recipient_unsupported"],
    ["sale.number_reused"],
  ])("a permanent fiscal refusal (%s) says to stop, not to retry", async (code) => {
    const { el } = await mountApp({ recordSale: vi.fn().mockRejectedValue({ code }) });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.refused"));
    // The retry message must NOT be what is shown — the whole point of the third key.
    expect(banner.textContent).not.toContain(t("sale.error"));
    expect(appText(el)).not.toContain(code); // never leaks the raw code
    // Same non-fatal handling as every other refusal: still on the counter, basket intact.
    expect(ticket(el)).toBeNull();
    expect(c.store.lines).toHaveLength(1);
  });

  it("tells a CARD operator what to do about the money already on the terminal", async () => {
    /* `method: "card"` on this event is a MANUAL bank-terminal charge: the operator put the card
     * through the terminal and then keyed its operation number into the till
     * (`ConfirmPaymentDetail`, widgets/tender-pay.ts). So by the time a permanent fiscal refusal
     * arrives, the customer HAS been charged and the till has no record of the sale. This pins that
     * the card tender reaches the same permanent-refusal message at all; what that message must and
     * must not SAY is pinned on the menus themselves, in `i18n/strings.test.ts`, where both
     * languages can be checked without depending on which locale a rendered banner happens to be in. */
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({ code: "fiscal.record_invalid" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "card", amount: "5", externalRef: "OP-4417" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.refused"));
  });

  describe("a full disk, a card charged but not recorded, and a wrong clock on the counter's pay", () => {
    const diskFull = { code: "storage.disk_full", status: 507 };

    async function payCash(refusal: object) {
      const { el } = await mountApp({ recordSale: vi.fn().mockRejectedValue(refusal) });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      return alertShown(el)!.textContent!;
    }

    async function payReader(refusal: object) {
      const { el } = await mountApp({ pay: vi.fn().mockRejectedValue(refusal) });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "1");
      await el.updateComplete;
      emit(c, "collect-card", {});
      await flush(el);
      return alertShown(el)!.textContent!;
    }

    it.each([false, true])(
      "offers module recovery on a counter reader refusal with charged=%s",
      async (charged) => {
        const { el } = await mountApp({
          pay: vi.fn().mockRejectedValue({
            code: charged ? "sale.charged_not_recorded" : "sif.allocation_invalid",
            reason: charged ? "issuance_refused" : "conflict_requires_administrator",
            recoveryUrl: "/recovery/fiscal-conflict",
            status: 409,
          }),
        });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "1");
        await el.updateComplete;
        emit(c, "collect-card", {});
        await flush(el);
        expect(recoveryLink(el)?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
        if (charged) expect(alertShown(el)!.textContent).toContain(t("recovery.charged"));
      },
    );

    it("keeps the separate terminal charge visible beside module recovery", async () => {
      const { el } = await mountApp({
        recordSale: vi.fn().mockRejectedValue({
          code: "sif.allocation_invalid",
          recoveryUrl: "/recovery/fiscal-conflict",
          status: 409,
        }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "card", amount: "5", externalRef: "OP-4417" });
      await flush(el);
      expect(alertShown(el)!.textContent).toContain(t("recovery.manual_card"));
      expect(recoveryLink(el)?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    });

    it("a cash sale refused for a full disk says the sale was not recorded", async () => {
      const text = await payCash(diskFull);
      expect(text).toContain(t("sale.disk_full"));
      expect(text).not.toContain(codeMessage("storage.disk_full"));
    });

    const charged = { code: "sale.charged_not_recorded", workingOrderId: "wo-1", status: 507 };
    const recoveryUrl = "/recovery/fiscal-conflict";
    it.each([
      ["sale.disk_full", "cash", diskFull],
      ["sale.disk_full_manual_card", "manual", diskFull],
      ["sale.unconfirmed", "cash", new TypeError("Failed to fetch")],
      ["sale.charged_disk_full", "reader", { ...charged, reason: "disk_full" }],
      ["recovery.charged", "reader", { ...charged, recoveryUrl }],
    ] as const)(
      "keeps %s advice for %s visible during the disk stop",
      async (advice, method, refusal) => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        onTestFinished(() => void vi.useRealTimers());
        const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
        const { promise, reject } = deferred<never>();
        const sentDuringStop = advice === "sale.charged_disk_full";
        const send = vi
          .fn()
          .mockImplementation(() => (sentDuringStop ? promise : Promise.reject(refusal)));
        const { el } = await mountApp({ recordSale: send, pay: send, getDeviceEquipment });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "2");
        await el.updateComplete;
        const detail =
          method === "cash"
            ? { method, amount: "5" }
            : { method: "card", amount: "5", externalRef: "OP-4417" };
        if (method === "reader") emit(c, "collect-card", {});
        else emit(c, "confirm-payment", detail);
        await flush(el);
        expect(send).toHaveBeenCalledOnce();
        getDeviceEquipment.mockResolvedValue(diskStopEquipment);
        await pollDiskNotice(el);
        if (sentDuringStop) reject(refusal);
        await vi.waitFor(() => {
          const warning = el.shadowRoot!.querySelector("wt-stop-screen");
          expect(warning?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy();
          expect(warning?.textContent).toContain(t(advice));
          if (advice === "recovery.charged")
            expect(warning?.querySelector("a[data-recovery]")?.getAttribute("href")).toBe(
              recoveryUrl,
            );
        });
      },
    );

    it("a reader card pay refused for a full disk says the sale was not recorded", async () => {
      const text = await payReader(diskFull);
      expect(text).toContain(t("sale.disk_full"));
      expect(text).not.toContain(codeMessage("storage.disk_full"));
      expect(text).not.toContain(t("sale.disk_full_manual_card"));
    });

    it("a sale on a terminal the box does not talk to, refused for a full disk, adds the card advice", async () => {
      const { el } = await mountApp({ recordSale: vi.fn().mockRejectedValue(diskFull) });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "card", amount: "5", externalRef: "OP-4417" });
      await flush(el);
      const text = alertShown(el)!.textContent!;
      expect(text).toContain(t("sale.disk_full_manual_card"));
      const refused = t("sale.refused");
      const cardAdvice = refused.slice(refused.lastIndexOf(". ") + 2);
      expect(cardAdvice.length).toBeGreaterThan(0);
      expect(t("sale.disk_full_manual_card").endsWith(` ${cardAdvice}`)).toBe(true);
    });

    it("a card charged but not recorded for a full disk names the disk", async () => {
      const text = await payReader({
        code: "sale.charged_not_recorded",
        workingOrderId: "wo-1",
        reason: "disk_full",
        status: 507,
      });
      expect(text).toContain(t("sale.charged_disk_full"));
    });

    it("a card charged but not recorded for another reason does not name the disk", async () => {
      const text = await payReader({
        code: "sale.charged_not_recorded",
        workingOrderId: "wo-1",
        reason: "something_else",
        status: 507,
      });
      expect(text).toContain(codeMessage("sale.charged_not_recorded"));
      expect(text).not.toContain(t("sale.charged_disk_full"));
    });

    it("a wrong clock names its date while Check the time is available", async () => {
      const marker = {
        owner: "box-clock",
        key: "clock.check_time",
        code: "clock.check_time",
        severity: "error",
        params: {},
      };
      const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [marker] });
      const { el } = await mountApp({
        getDeviceEquipment,
        pay: vi.fn().mockRejectedValue({
          code: "clock.unusable",
          clockAt: "2001-01-01T11:00:00.000Z",
          offsetMinutes: 60,
          status: 409,
        }),
      });
      const c = await toCounter(el);
      await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalled());
      c.store.addProduct(coffee, "1");
      await el.updateComplete;
      emit(c, "collect-card", {});
      await flush(el);
      expect(alertShown(el)!.textContent!).toContain(
        t("sale.clock_unusable_check").replace("{date}", "1 ene 2001"),
      );
    });

    it("a wrong clock shows the date the box's clock reads", async () => {
      expect(currentLocale()).toBe("es-ES");
      const text = await payReader({
        code: "clock.unusable",
        clockAt: "2001-01-01T11:00:00.000Z",
        offsetMinutes: 60,
        status: 409,
      });
      expect(text).toContain(t("sale.clock_unusable").replace("{date}", "1 ene 2001"));
      expect(text).not.toContain(t("sale.refused"));
    });

    it.each([
      [0, "27 oct 2024"],
      [60, "28 oct 2024"],
    ])(
      "a wrong clock at offset %i shows the date in the reading's own offset (%s)",
      async (offsetMinutes, date) => {
        const text = await payCash({
          code: "clock.unusable",
          clockAt: "2024-10-27T23:30:00.000Z",
          offsetMinutes,
          status: 409,
        });
        expect(text).toContain(t("sale.clock_unusable").replace("{date}", date));
      },
    );

    it("a wrong clock whose reading does not parse shows the code table's sentence", async () => {
      const text = await payCash({
        code: "clock.unusable",
        clockAt: "not a time",
        offsetMinutes: 60,
        status: 409,
      });
      expect(text).toContain(codeMessage("clock.unusable"));
    });

    it("a wrong clock with no clockAt at all shows the code table's sentence", async () => {
      const text = await payCash({ code: "clock.unusable", offsetMinutes: 60, status: 409 });
      expect(text).toContain(codeMessage("clock.unusable"));
    });

    it("a wrong clock without a reading shows the code table's sentence", async () => {
      const text = await payCash({
        code: "clock.unusable",
        clockAt: "2001-01-01T11:00:00.000Z",
        status: 409,
      });
      expect(text).toContain(codeMessage("clock.unusable"));
    });

    it("a cash sale refused while the start's time is unconfirmed explains why the payment was not recorded", async () => {
      const text = await payCash({ code: "clock.unconfirmed", status: 409 });
      expect(text).toContain(t("sale.clock_unconfirmed"));
      expect(text).not.toContain(t("sale.error"));
    });

    it("a reader card pay refused while the start's time is unconfirmed explains why the payment was not recorded", async () => {
      const text = await payReader({ code: "clock.unconfirmed", status: 409 });
      expect(text).toContain(t("sale.clock_unconfirmed"));
    });

    it("a card charged while the start's time is unconfirmed names the unrecorded charge", async () => {
      const text = await payReader({
        code: "sale.charged_not_recorded",
        workingOrderId: "wo-1",
        reason: "clock_unconfirmed",
        status: 507,
      });
      expect(text).toContain(t("sale.charged_clock_unconfirmed"));
      expect(text).not.toContain(codeMessage("sale.charged_not_recorded"));
    });

    it("a charged card stopped by an unusable clock says recording will not charge again", async () => {
      const text = await payReader({
        code: "sale.charged_not_recorded",
        workingOrderId: "wo-1",
        reason: "clock_unusable",
        status: 507,
      });
      expect(text).toContain(t("sale.charged_clock_unusable"));
    });
  });

  it("still says to retry when the refusal is an ordinary one", async () => {
    // The control in the other direction: without it, wiring every refusal to `sale.refused` would
    // pass the two cases above while telling an operator to stop for a fault a retry would clear.
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({ code: "sale.tender_shortfall" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.error"));
    expect(banner.textContent).not.toContain(t("sale.refused"));
  });

  it("says the operator may not take payments when the server refuses them the payment permission", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "authorization.not_permitted",
        status: 403,
        permission: "payment.take",
      }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("take_payment.not_permitted"));
    expect(banner.textContent).not.toContain(t("sale.error"));
    expect(ticket(el)).toBeNull();
    expect(c.store.lines).toHaveLength(1);
  });

  it("still says to retry when the server refuses a sale for another permission", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({
        code: "authorization.not_permitted",
        status: 403,
        permission: "sale.void",
      }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.error"));
  });

  it("clears a prior sale error when the next payment attempt starts", async () => {
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce({ code: "sale.rejected" })
      .mockResolvedValueOnce(saleResult);
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" }); // rejected → error banner
    await flush(el);
    expect(alertShown(el)).not.toBeNull();

    emit(c, "confirm-payment", { method: "cash", amount: "5" }); // retried → succeeds
    await flush(el);
    expect(ticket(el)).not.toBeNull();
    expect(alertShown(el)).toBeNull();
  });

  it("single-flight: a second confirm-payment while recordSale is pending files the sale EXACTLY ONCE", async () => {
    // The double-file safety (CLAUDE.md §5): two chained verifactu_records for one basket are
    // unrepairable. First recordSale never settles, so the sale stays in flight; a second
    // confirm-payment dispatched in that window (double-tap / laggy link) must be a no-op.
    const recordSale = vi.fn(() => new Promise<TillSaleResult>(() => {}));
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" }); // first — raises submitting, awaits
    await el.updateComplete;
    expect(counter(el)!.busy).toBe(true); // in flight → the pay affordance is disabled

    emit(c, "confirm-payment", { method: "cash", amount: "5" }); // second — guarded, a no-op
    await el.updateComplete;

    expect(recordSale).toHaveBeenCalledOnce();
  });

  it("resets the busy state after a REJECTED sale so the counter re-enables for a retry", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({ code: "sale.rejected" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    // Back on the counter, and `submitting` was cleared in the `finally` — the pay affordance is live
    // again so the operator can retry. (Without the finally reset, busy would stay true and stick.)
    expect(counter(el)).not.toBeNull();
    expect(counter(el)!.busy).toBe(false);
  });

  it("resets the busy state after a SUCCESSFUL sale so a later sale is not blocked", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(ticket(el)).not.toBeNull();

    // A fresh sale must fire a SECOND recordSale — proving `submitting` was cleared after the first
    // success rather than left stuck (a stuck flag would make this confirm-payment a silent no-op).
    closeTicket(el);
    await flush(el);
    counter(el)!.store.addProduct(coffee, "1");
    await el.updateComplete;
    emit(counter(el)!, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(currentApi.recordSale).toHaveBeenCalledTimes(2);
  });

  // ---------------------------------------------------------------------------------------------
  // collect-card (integrated card terminal): same shape as confirm-payment (single-flight,
  // dirty-retrieved-order re-sync, held-list refresh on success) but branching on the server's DATA
  // outcome instead of assuming a ticket — a decline/timeout/network_unavailable must never wedge the
  // till (CLAUDE.md §5). These tests dispatch the event directly.
  // ---------------------------------------------------------------------------------------------

  describe("collect-card (integrated card terminal)", () => {
    const withReaderTill = () =>
      vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "stripe_terminal",
        capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
      });
    const tapPayCard = (el: TillApp): void => {
      Object.assign(el, { stage: "collect", collectFlow: "ticket_then_pay" });
      el.requestUpdate();
      emit(counter(el)!, "collect-card", {});
    };

    it("forwards the selected simulator outcome when paying the bill", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountWidget<TillApp>("till-app", {
        api: stubApi({
          getTill: vi.fn().mockResolvedValue({
            ...till,
            cardProvider: "simulator",
            capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
          }),
          pay,
        }),
      });
      const c = await toCounter(el);
      emit(c, "collect-card", { simulationOutcome: "declined" });
      await flush(el);

      expect(pay).toHaveBeenCalledWith(expect.objectContaining({ simulationOutcome: "declined" }));
    });

    it.each([false, true])(
      "pays over the integrated terminal with the mapped lines(+tip), then shows the ticket (simulator=%s)",
      async (simulatedCardPayment) => {
        const result = {
          ...saleResult,
          simulatedCardPayment,
          tender: { method: "card" as const, change: "0.00" },
        };
        const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: result });
        const { el } = await mountApp({ pay });
        const c = await toCounter(el);
        const store = c.store;
        store.addProduct(coffee, "2");
        await el.updateComplete;
        const workingOrderId = store.id; // the walk-up's stable id — the same pay-idempotency key

        emit(c, "collect-card", { tip: "0.50" });
        await flush(el);

        expect(pay).toHaveBeenCalledWith({
          dining: "eat_in",
          expectedEdit: null,
          id: workingOrderId,
          lines: [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
          tip: "0.50",
          shownInvoice: null,
        });
        const view = ticket(el)!;
        expect(view).not.toBeNull();
        expect(view.result).toBe(result);
      },
    );

    it("omits tip from the request when the event detail carries neither", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "1");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(pay).toHaveBeenCalledWith({
        dining: "eat_in",
        expectedEdit: null,
        id: c.store.id,
        lines: [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" }],
        shownInvoice: null,
      });
    });

    it("success: refreshes the held-orders list so a just-paid parked order drops off", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
      const { el } = await mountApp({
        pay,
        listWorkingOrders: vi.fn().mockResolvedValueOnce([heldSummary]).mockResolvedValue([]),
      });
      const c = await toCounter(el);
      expect(c.heldOrders).toEqual([heldSummary]); // one call on entering the counter
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      // once on entering the counter, once after the successful pay — the settled order drops off.
      expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
      expect(ticket(el)).not.toBeNull();
    });

    it("declined: stays on the counter with the basket intact and records the outcome for the widget", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountApp({ pay, retrieveWorkingOrder: vi.fn(counterOrderAfterCard) });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      // A decline is data, never a fault: no ticket, still on the counter, basket untouched, and no
      // sale.error banner — the operator retries the card or switches tender, nothing is lost.
      expect(ticket(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
      expect(c.store.lines).toHaveLength(1);
      expect(alertShown(el)).toBeNull();
      expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toEqual({
        outcome: "declined",
      });
      // The held list is re-read only on a captured outcome — nothing settled here, so no re-read.
      expect(currentApi.listWorkingOrders).toHaveBeenCalledOnce();
    });

    it.each(["timeout", "network_unavailable"] as const)(
      "%s: also stays on the counter with the basket intact and records the outcome",
      async (outcome) => {
        const pay = vi.fn().mockResolvedValue({ outcome });
        const { el } = await mountApp({ pay, retrieveWorkingOrder: vi.fn(counterOrderAfterCard) });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "2");
        await el.updateComplete;

        emit(c, "collect-card", {});
        await flush(el);

        expect(ticket(el)).toBeNull();
        expect(counter(el)).not.toBeNull();
        expect(c.store.lines).toHaveLength(1);
        expect(alertShown(el)).toBeNull();
        expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toEqual({ outcome });
      },
    );

    it("clears a prior declined outcome when the next collect-card attempt starts", async () => {
      const pay = vi
        .fn()
        .mockResolvedValueOnce({ outcome: "declined" })
        .mockResolvedValueOnce({ outcome: "captured", ticket: saleResult });
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {}); // first — declines
      await flush(el);
      expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toEqual({
        outcome: "declined",
      });

      Object.assign(el, { stage: "collect", collectFlow: "ticket_then_pay" });
      el.requestUpdate();
      emit(counter(el)!, "collect-card", {}); // retry — captures
      await flush(el);
      expect(ticket(el)).not.toBeNull();
    });

    // cardOutcome must not survive the basket it describes being replaced: a decline on basket A must
    // not leak into whatever basket the operator moves to next via Park or Retrieve. `.cardOutcome` is
    // threaded through `till-counter-screen`/`till-tender-pay`, so a stale value would reach the
    // rendered card_outcome screen.
    it("park: a declined cardOutcome does not survive into the NEXT (empty) basket", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);
      expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toEqual({
        outcome: "declined",
      });

      // Switch tender instead of retrying the card: park the (still-declined) basket for later.
      emit(counter(el)!, "park-order", { label: "Table 4" });
      await flush(el);

      // store.clear() re-minted a fresh id — this is now an UNRELATED next-customer basket, and it
      // must not show the previous basket's decline.
      expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toBeUndefined();
    });

    it("retrieve: a declined cardOutcome does not survive into a DIFFERENT retrieved order's basket", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);
      expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toEqual({
        outcome: "declined",
      });

      // Retrieve a DIFFERENT order (wo-1) into the basket instead of retrying the card.
      emit(counter(el)!, "retrieve-order", { id: "wo-1" });
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);

      // loadFrom swapped in wo-1's lines — the decline described the basket that was just replaced,
      // not this one.
      expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toBeUndefined();
      expect(c.store.id).toBe("wo-1");
    });

    it("discard: an UNRELATED held order being discarded does not touch the current basket's cardOutcome", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      const declinedBasketId = c.store.id;

      emit(c, "collect-card", {});
      await flush(el);
      expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toEqual({
        outcome: "declined",
      });

      emit(counter(el)!, "discard-order", { id: "some-other-held-order" });
      await flush(el);

      // The current basket (and its decline) is untouched — discard never reached `#store`.
      expect((el as unknown as { cardOutcome?: CardOutcome }).cardOutcome).toEqual({
        outcome: "declined",
      });
      expect(c.store.id).toBe(declinedBasketId);
      expect(c.store.lines).toHaveLength(1);
    });

    it("a genuine fault (thrown, incl. the recovery-corruption 500) surfaces sale.error, basket intact, no ticket", async () => {
      const pay = vi.fn().mockRejectedValue({ code: "server.internal" });
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(ticket(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
      expect(c.store.lines).toHaveLength(1);
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("sale.error"));
      expect(appText(el)).not.toContain("server.internal"); // never leaks the raw code
    });

    it("a PERMANENT fiscal refusal surfaces sale.refused, not the retry message", async () => {
      // The integrated terminal captures BEFORE the fiscal record is attempted (`finalizeCapture`,
      // apps/server/src/till-sale.ts), so this is the path where the customer's card is most
      // certainly already charged when the refusal arrives. Retrying files nothing new, so the
      // message must say to stop — and must never claim no money was taken.
      const pay = vi.fn().mockRejectedValue({ code: "fiscal.record_invalid" });
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("sale.refused"));
      expect(banner.textContent).not.toContain(t("sale.error"));
      expect(c.store.lines).toHaveLength(1); // basket intact, like every other refusal
    });

    it("says the till is not set up for the reader when the server refuses it the reader", async () => {
      const pay = vi
        .fn()
        .mockRejectedValue({ code: "device.forbidden_action", status: 403, action: "pay" });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "stripe_terminal",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        pay,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("card_reader.not_set_up"));
      expect(banner.textContent).not.toContain(t("sale.error"));
      expect(c.store.lines).toHaveLength(1);
    });

    it("says the till changed profile when the server refuses the reader payment for it", async () => {
      const pay = vi.fn().mockRejectedValue({ code: "device.profile_changed", status: 409 });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "stripe_terminal",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        pay,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(pay).toHaveBeenCalledTimes(1);
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(codeMessage("device.profile_changed"));
      expect(banner.textContent).not.toContain(t("sale.error"));
      expect(appText(el)).not.toContain("device.profile_changed");
      expect(c.store.lines).toHaveLength(1);
    });

    it.each([
      {
        refusal: { code: "device.forbidden_action", status: 403, action: "pay" },
        says: "card_reader.not_set_up" as const,
      },
      { refusal: { code: "server.internal", status: 500 }, says: "sale.error" as const },
    ])(
      "puts the pay card back to its choices, with $refusal.code explained in the banner, after the reader payment is refused",
      async ({ refusal, says }) => {
        const pay = vi.fn().mockRejectedValue(refusal);
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue({
            ...till,
            cardProvider: "stripe_terminal",
            capabilities: [
              "print-receipt",
              "integrated-card-payment",
              "take-cash",
            ] as CapabilityFlag[],
          }),
          pay,
        });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "2");
        await flush(el);

        Object.assign(el, { stage: "collect", collectFlow: "ticket_then_pay" });
        el.requestUpdate();
        emit(counter(el)!, "collect-card", {});
        await flush(el);

        expect(pay).toHaveBeenCalledTimes(1);
        const banner = alertShown(el)!;
        expect(banner.textContent).toContain(t(says));
        await tenderPay(el).updateComplete;
        const card = tenderPay(el).shadowRoot!;
        expect(card.querySelector(".collecting")).toBeNull();
        expect(card.querySelector("[data-counter-pay], .pay")).not.toBeNull();
        expect(card.querySelector("[data-counter-pay], .pay-card")).not.toBeNull();
      },
    );

    it("puts the pay card back to its choices for the next sale after a reader payment is captured", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "stripe_terminal",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        pay,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await flush(el);

      Object.assign(el, { stage: "collect", collectFlow: "ticket_then_pay" });
      el.requestUpdate();
      emit(counter(el)!, "collect-card", {});
      await flush(el);
      expect(ticket(el)).not.toBeNull();
      closeTicket(el);
      await flush(el);

      await tenderPay(el).updateComplete;
      const card = tenderPay(el).shadowRoot!;
      expect(card.querySelector(".collecting")).toBeNull();
      expect(card.querySelector("[data-counter-pay], .pay-card")).not.toBeNull();
    });

    it("says the operator may not take payments when the server refuses them the reader payment", async () => {
      const pay = vi.fn().mockRejectedValue({
        code: "authorization.not_permitted",
        status: 403,
        permission: "payment.take",
      });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "stripe_terminal",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        pay,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("take_payment.not_permitted"));
      expect(banner.textContent).not.toContain(t("sale.error"));
      expect(c.store.lines).toHaveLength(1);
    });

    it("a lost collect-card response leaves an edited order unconfirmed", async () => {
      const pay = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      const store = c.store;

      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      store.addProduct(coffee, "1"); // edit → dirty → the pre-pay sync is attempted
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(pay).toHaveBeenCalledOnce();
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("sale.unconfirmed"));
      expect(banner.textContent).not.toContain(t("sale.error"));
    });

    it("the integrated pay itself network-failing shows sale.unconfirmed (the fiscal request was reached)", async () => {
      // The other side: once `pay` IS called, a network failure of THAT request is
      // `sale.unconfirmed` — the charge may have captured and filed, so a human checks before retrying.
      const pay = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ pay, retrieveWorkingOrder: vi.fn(counterOrderAfterCard) });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(pay).toHaveBeenCalled();
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("sale.unconfirmed"));
    });

    it("single-flight: a second collect-card while pay is pending fires exactly once", async () => {
      // Same double-file safety as confirm-payment's single-flight test (CLAUDE.md §5): the first pay
      // never resolves, so a second collect-card dispatched in that window (double-tap / laggy link)
      // must be a no-op.
      const pay = vi.fn(() => new Promise<PayOutcome>(() => {}));
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {}); // first — raises submitting, awaits
      await el.updateComplete;
      expect(counter(el)!.busy).toBe(true); // in flight → the pay affordance is disabled

      emit(c, "collect-card", {}); // second — guarded, a no-op
      await el.updateComplete;

      expect(pay).toHaveBeenCalledOnce();
    });

    it("a collect-card ignored while a reader payment runs starts nothing, and that payment's refusal still puts the pay card back to its choices", async () => {
      let refuse: (reason: unknown) => void = () => undefined;
      const pay = vi.fn(() => new Promise<PayOutcome>((_resolve, reject) => (refuse = reject)));
      const { el } = await mountApp({ getTill: withReaderTill(), pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await flush(el);

      tapPayCard(el);
      await flush(el);
      emit(c, "collect-card", {});
      await flush(el);
      await tenderPay(el).updateComplete;
      expect(pay).toHaveBeenCalledOnce();
      expect(tenderPay(el).busy).toBe(true);

      refuse({ code: "server.internal", status: 500 });
      await flush(el);
      await tenderPay(el).updateComplete;
      expect(tenderPay(el).busy).toBe(false);
      expect(
        tenderPay(el).shadowRoot!.querySelector("[data-counter-pay], .pay-card"),
      ).not.toBeNull();
    });

    const deadEnd = {
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: coffeeName,
          quantity: "2",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    };
    const noDeadEnds = { sends: false, deadEnds: [], stations: [] };
    /** The station lookup a tap's own pre-check makes answers at once; the next one waits. */
    function heldStationLookup() {
      let answer: ((value: unknown) => void) | undefined;
      let hold = false;
      const askSaleDeadEnds = vi.fn(() => {
        if (!hold) return Promise.resolve(noDeadEnds);
        hold = false;
        return new Promise((resolve) => (answer = resolve));
      });
      return {
        askSaleDeadEnds,
        holdNext: () => (hold = true),
        answer: (value: unknown) => answer!(value),
        held: () => answer !== undefined,
      };
    }
    it("retries a whole-order payment only after the refused save's routing choice", async () => {
      const lookup = heldStationLookup();
      const pay = vi
        .fn()
        .mockRejectedValueOnce({ code: "station.no_replacement" })
        .mockRejectedValue({ code: "server.internal", status: 500 });
      const { el } = await mountApp({
        getTill: withReaderTill(),
        askSaleDeadEnds: lookup.askSaleDeadEnds,
        pay,
      });
      const c = await toCounter(el);
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      c.store.addProduct(coffee, "1");
      await flush(el);

      tapPayCard(el);
      lookup.holdNext();
      await flush(el);
      await tenderPay(el).updateComplete;
      expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
      expect(lookup.held()).toBe(true);
      expect(pay).toHaveBeenCalledOnce();

      lookup.answer(deadEnd);
      await flush(el);
      const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
      expect(dialog).not.toBeNull();
      await tenderPay(el).updateComplete;
      expect(pay).toHaveBeenCalledOnce();

      dialog
        .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
        .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
      await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
      await flush(el);
      await tenderPay(el).updateComplete;
      expect(pay).toHaveBeenCalledTimes(2);
      expect(c.orderInFlight).toBe(false);
      expect(
        tenderPay(el).shadowRoot!.querySelector("[data-counter-pay], .pay-card"),
      ).not.toBeNull();
    });

    it("shows the decline again when a retried reader payment is declined again", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountApp({ getTill: withReaderTill(), pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await flush(el);

      tapPayCard(el);
      await flush(el);
      await tenderPay(el).updateComplete;
      expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();

      tenderPay(el).shadowRoot!.querySelector<HTMLElement>(".retry")!.click();
      await flush(el);
      await tenderPay(el).updateComplete;
      expect(pay).toHaveBeenCalledTimes(2);
      expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
      expect(tenderPay(el).shadowRoot!.querySelector(".pay-card")).toBeNull();
    });

    it("Retry after a decline shows that payments are paused, and charges nothing, once they wait for the time", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
        const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
        const { el } = await mountApp({ getTill: withReaderTill(), pay, getDeviceEquipment });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "2");
        await flush(el);
        tapPayCard(el);
        await flush(el);
        await tenderPay(el).updateComplete;
        expect(pay).toHaveBeenCalledOnce();
        const waiting = {
          owner: "box-clock",
          key: "clock.unconfirmed",
          code: "clock.unconfirmed",
          severity: "error",
          params: { agreed: 1, cause: "start" },
        } as const;
        getDeviceEquipment.mockResolvedValue({ roles: [], notices: [waiting] });
        vi.advanceTimersByTime(15_000);
        await flush(el);
        expect((el as unknown as { staffNotices: unknown[] }).staffNotices).toContainEqual(waiting);

        tenderPay(el).shadowRoot!.querySelector<HTMLElement>(".retry")!.click();
        await flush(el);

        expect(pay).toHaveBeenCalledOnce();
        expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).not.toBeNull();
        expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("puts the pay card back to its choices when a basket edit is refused before the reader charges", async () => {
      const pay = vi
        .fn()
        .mockRejectedValue({ code: "tab.portions_too_many", status: 400, limit: 99 });
      const { el } = await mountApp({ getTill: withReaderTill(), pay });
      const c = await toCounter(el);
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      c.store.addProduct(coffee, "1");
      await flush(el);

      tapPayCard(el);
      await flush(el);
      await tenderPay(el).updateComplete;

      expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
      expect(pay).toHaveBeenCalledOnce();
      expect(tenderPay(el).busy).toBe(false);
      expect(
        tenderPay(el).shadowRoot!.querySelector("[data-counter-pay], .pay-card"),
      ).not.toBeNull();
    });

    it("resets the busy state after a declined outcome so the counter re-enables for a retry", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountApp({ pay });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(counter(el)!.busy).toBe(false);
    });

    it("sends edits to a retrieved basket with its reader payment", async () => {
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
      const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
      const { el } = await mountApp({ updateWorkingOrder, pay });
      const c = await toCounter(el);
      const store = c.store;

      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      store.addProduct(coffee, "1"); // the edit AFTER retrieve
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(updateWorkingOrder).not.toHaveBeenCalled();
      expect(pay).toHaveBeenCalledWith({
        dining: "eat_in",
        expectedEdit: null,
        id: "wo-1",
        lines: [
          { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" },
          { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" },
        ],
        edit: { revision: 3, label: "Table 4" },
        shownInvoice: null,
      });
    });

    it("retrieve → collect-card (unedited): no re-sync, files the stored lock straight through", async () => {
      // The integrated route's mirror of the unedited retrieve→pay test: an UNEDITED retrieve must NOT
      // re-sync.
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
      const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
      const { el } = await mountApp({ updateWorkingOrder, pay });
      const c = await toCounter(el);

      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);

      emit(c, "collect-card", {});
      await flush(el);

      expect(updateWorkingOrder).not.toHaveBeenCalled();
      expect(pay).toHaveBeenCalledWith({
        dining: "eat_in",
        expectedEdit: null,
        id: "wo-1",
        lines: [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
        shownInvoice: null,
      });
    });
  });

  // ---------------------------------------------------------------------------------------------
  // Integrated card wiring: `cardProvider`/`tipsEnabled`, read once from `GET /api/till` (#boot), and
  // `cardOutcome` all reach the REAL nested `till-tender-pay` through `till-counter-screen`.
  // ---------------------------------------------------------------------------------------------

  describe("integrated card wiring: threaded from GET /api/till to the widget", () => {
    it("defaults cardProvider 'none'/tipsEnabled false, reproducing the #62 manual path unchanged", async () => {
      const { el } = await mountApp(); // the till fixture defaults cardProvider: "none"
      await toCounter(el);
      expect(tenderPay(el).cardProvider).toBe("none");
      expect(tenderPay(el).tipsEnabled).toBe(false);
    });

    it("threads a real integrated cardProvider + tipsEnabled through to the widget", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "stripe_on_device",
          tipsEnabled: true,
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
      });
      await toCounter(el);
      expect(tenderPay(el).cardProvider).toBe("stripe_on_device");
      expect(tenderPay(el).tipsEnabled).toBe(true);
    });

    it("carries a keep-card reason to the real counter widget and Cancel retains the unpaid basket", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined", failureReason: "stolen_card" });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale: "en-GB",
          cardProvider: "stripe_terminal",
          capabilities: [
            "print-receipt",
            "integrated-card-payment",
            "take-cash",
          ] as CapabilityFlag[],
        }),
        pay,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "collect-card", {});
      await flush(el);
      const payWidget = tenderPay(el);
      expect(payWidget.shadowRoot!.querySelector(".prompt")!.textContent).toBe(
        "Card declined: the bank asks you to keep this card.",
      );
      expect(payWidget.shadowRoot!.querySelector(".retry")).toBeNull();
      expect(payWidget.shadowRoot!.querySelector(".wait")).toBeNull();
      expect(c.store.lines).toHaveLength(1);
      payWidget.shadowRoot!.querySelector<HTMLElement>(".switch-tender")!.click();
      await flush(el);
      await vi.waitFor(() =>
        expect(tenderPay(el).shadowRoot!.querySelector("[data-counter-pay], .pay")).not.toBeNull(),
      );
      expect(c.store.lines).toHaveLength(1);
      expect(ticket(el)).toBeNull();
      expect(pay).toHaveBeenCalledOnce();
    });

    it.each(["floor", "lock"] as const)(
      "shows the disk warning on %s after leaving a declined card on the Counter",
      async (destination) => {
        const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        onTestFinished(() => void vi.useRealTimers());
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue({
            ...till,
            cardProvider: "stripe_terminal",
            capabilities: ["print-receipt", "integrated-card-payment", "take-orders"],
          }),
          getDeviceEquipment,
          pay: vi.fn().mockResolvedValue({ outcome: "declined" }),
        });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "2");
        await el.updateComplete;
        emit(c, "collect-card", {});
        await vi.waitFor(() =>
          expect(tenderPay(el).shadowRoot!.querySelector(".switch-tender")).toBeTruthy(),
        );

        getDeviceEquipment.mockResolvedValue(diskStopEquipment);
        await pollDiskNotice(el);
        const warning = () => el.shadowRoot!.querySelector("wt-stop-screen");
        expect(warning()).toBeNull();

        if (destination === "floor") selectTab(el, "floor");
        else emit(c, "logout");
        await flush(el);
        expect(destination === "floor" ? floor(el) : lock(el)).toBeTruthy();
        if (destination === "lock") vi.advanceTimersByTime(15_000);
        await vi.waitFor(() =>
          expect(warning()?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy(),
        );
      },
    );

    it("threads a declined cardOutcome through to the widget, driving its card_outcome view", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "stripe_terminal",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        pay,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(tenderPay(el).cardOutcome).toEqual({ outcome: "declined" });
      expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------------------------------------
  // Prepare & collect: per-mode control selection (end-to-end, not just the widget in isolation).
  // ---------------------------------------------------------------------------------------------

  describe("per-mode pay control", () => {
    it("boots into Mode P (prepay, the default): tender-pay shows the unchanged Pay flow and reads no kitchen queue", async () => {
      const { el } = await mountApp(); // the till fixture defaults orderFlow: "prepay"
      const c = await toCounter(el);
      expect(tenderPay(el).mode).toBe("prepay");
      expect(tenderPay(el).stage).toBe("order");
      expect(currentApi.getStationQueue).not.toHaveBeenCalled();
      expect(c.products).toEqual([
        expect.objectContaining({
          id: "cafe",
          productId: "cafe",
          menuItemId: "menu-item-cafe-0",
          unitPrice: "1.50",
        }),
      ]);
    });

    it("boots into ticket-then-pay with its order stage and the station list read, and reads no kitchen queue", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      });
      await toCounter(el);
      expect(tenderPay(el).mode).toBe("ticket_then_pay");
      expect(tenderPay(el).stage).toBe("order");
      expect(currentApi.listStations).toHaveBeenCalledOnce();
      expect(currentApi.getStationQueue).not.toHaveBeenCalled();
    });

    it("place-order (fresh basket): parks then places and moves to the collect stage, and reads no kitchen queue", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      const id = c.store.id;
      expect(c.store.persisted).toBe(false); // a fresh walk-up basket, never parked

      emit(c, "place-order");
      await flush(el);

      expect(currentApi.parkOrder).toHaveBeenCalledWith({
        dining: "eat_in",
        id,
        lines: [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
        label: undefined,
      });
      expect(currentApi.placeOrder).toHaveBeenCalledWith(id, null);
      expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
      expect(c.store.persisted).toBe(true); // marked persisted after the successful park
      expect(tenderPay(el).stage).toBe("collect"); // Place → Collect
      expect(counter(el)).not.toBeNull(); // stays on the counter (no ticket for a mere place)
      expect(ticket(el)).toBeNull();
      expect(currentApi.getStationQueue).not.toHaveBeenCalled();
    });

    it("pays a newly placed counter bill by reader using its stored lines", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        pay,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      emit(c, "place-order");
      await flush(el);
      expect(tenderPay(el).stage).toBe("collect");

      emit(c, "collect-card", {});
      await flush(el);
      expect(pay).toHaveBeenCalledWith(expect.objectContaining({ id: c.store.id, lines: [] }));
    });

    it("place-order on an UNEDITED retrieved order does NOT re-sync — placeOrder files the stored composition", async () => {
      // Symmetric with the unedited retrieve→pay path: retrieving adopts the order's id and marks it
      // persisted+clean (loadFrom). An UNEDITED retrieved order must NOT re-sync before placing, and
      // must never re-park either (a re-park of the same id would idempotently REPLAY the existing open
      // order server-side).
      // `placeOrder` files the STORED composition straight.
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      });
      const c = await toCounter(el);

      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      expect(c.store.persisted).toBe(true);
      expect(c.store.dirty).toBe(false); // retrieved but never edited

      emit(c, "place-order");
      await flush(el);

      expect(currentApi.parkOrder).not.toHaveBeenCalled();
      expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
      expect(currentApi.placeOrder).toHaveBeenCalledWith("wo-1", null);
      expect(tenderPay(el).stage).toBe("collect");
    });

    it("place-order on an EDITED retrieved order re-syncs the edit via updateWorkingOrder before placing", async () => {
      // The mirror of the pay path's retrieve→edit→pay: an edit made after retrieve must be re-locked
      // (`updateWorkingOrder`) BEFORE placing, or the server places the STORED lock and silently drops
      // the edit. Retrieve wo-1 (coffee×2), add a second coffee, then place: `updateWorkingOrder` carries the
      // EDITED composition and runs BEFORE `placeOrder`.
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
      const placeOrder = vi.fn().mockResolvedValue(placedResult);
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        updateWorkingOrder,
        placeOrder,
      });
      const c = await toCounter(el);

      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      c.store.addProduct(coffee, "1"); // the edit AFTER retrieve → the basket is dirty
      await el.updateComplete;

      emit(c, "place-order");
      await flush(el);

      expect(currentApi.parkOrder).not.toHaveBeenCalled();
      expect(updateWorkingOrder).toHaveBeenCalledWith("wo-1", {
        dining: "eat_in",
        lines: [
          { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }, // retrieved
          { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" }, // the edit
        ],
        label: "Table 4",
        revision: 3,
        expectedEdit: null,
      });
      expect(placeOrder).toHaveBeenCalledWith("wo-1", null);
      expect(updateWorkingOrder.mock.invocationCallOrder[0]!).toBeLessThan(
        placeOrder.mock.invocationCallOrder[0]!,
      );
      expect(tenderPay(el).stage).toBe("collect");
    });

    it("place-order on an edited retrieved order already placed elsewhere keeps the edits and shows place.error", async () => {
      const updateWorkingOrder = vi.fn().mockRejectedValue({ code: "working_order.not_open" });
      const placeOrder = vi.fn().mockRejectedValue({ code: "working_order.not_open" });
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        updateWorkingOrder,
        placeOrder,
      });
      const c = await toCounter(el);

      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      c.store.addProduct(coffee, "1"); // edit → dirty → re-sync attempted
      await el.updateComplete;

      emit(c, "place-order");
      await flush(el);

      expect(tenderPay(el).stage).toBe("order"); // NOT advanced to collect — the place failed
      expect(ticket(el)).toBeNull();
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("place.error"));
      expect(appText(el)).not.toContain("working_order.not_open"); // raw code never leaks
    });

    it("a failed place keeps the counter, the order stage and the basket, showing a non-fatal error", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        parkOrder: vi.fn().mockRejectedValue({ code: "working_order.rejected" }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "place-order");
      await flush(el);

      expect(currentApi.placeOrder).not.toHaveBeenCalled(); // never reached — the park failed first
      expect(tenderPay(el).stage).toBe("order"); // never advanced
      expect(counter(el)).not.toBeNull();
      expect(c.store.lines).toHaveLength(1); // basket intact
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("place.error"));
      expect(appText(el)).not.toContain("working_order.rejected");
    });

    it.each([
      [{ code: "storage.disk_full", status: 507 }, () => codeMessage("storage.disk_full")],
      [{ code: "server.internal", status: 500 }, () => t("place.error")],
    ])("place-order refused %o shows that refusal's sentence", async (refused, shown) => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        placeOrder: vi.fn().mockRejectedValue(refused),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "place-order");
      await flush(el);

      expect(currentApi.placeOrder).toHaveBeenCalledOnce();
      expect(alertShown(el)!.textContent!.trim()).toBe(shown());
    });

    it.each(["en-GB", "es-ES"])(
      "place-order refused while the start's time is unconfirmed says it can't be recorded (%s)",
      async (locale) => {
        const { el } = await mountApp({
          zonePolicy: { serviceMode: "ticket_then_pay" },
          getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", locale }),
          placeOrder: vi.fn().mockRejectedValue({ code: "clock.unconfirmed", status: 409 }),
        });
        const c = await toCounter(el);
        expect(currentLocale()).toBe(locale);
        c.store.addProduct(coffee, "2");
        await el.updateComplete;

        emit(c, "place-order");
        await flush(el);

        const shown = alertShown(el)!.textContent!.trim();
        expect(shown).toBe(codeMessage("clock.unconfirmed", locale));
        expect(shown).not.toBe(codeMessage("server.internal", locale));
      },
    );

    it("place: a PERMANENT fiscal refusal surfaces place.refused, which says nothing about money", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        placeOrder: vi.fn().mockRejectedValue({ code: "fiscal.record_invalid" }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "place-order");
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("place.refused"));
      expect(banner.textContent).not.toContain(t("place.error"));
      expect(banner.textContent).not.toContain(t("sale.refused"));
      expect(c.store.lines).toHaveLength(1); // basket intact
    });

    it("place: a fresh-basket park network failure shows place.error, not place.unconfirmed", async () => {
      // `parkOrder` is the preliminary save on a fresh basket; a network failure of it means the
      // `placeOrder` request was never made. `placeOrder` is never reached.
      const parkOrder = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        parkOrder,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "place-order");
      await flush(el);

      expect(currentApi.placeOrder).not.toHaveBeenCalled();
      expect(tenderPay(el).stage).toBe("order"); // never advanced
      expect(c.store.lines).toHaveLength(1); // basket kept
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("place.error"));
      expect(banner.textContent).not.toContain(t("place.unconfirmed"));
    });

    it("place: the placeOrder request network-failing shows place.unconfirmed (the request was reached)", async () => {
      // The other side: park succeeded and `placeOrder` IS called, so the reply to THAT request was lost.
      const placeOrder = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        placeOrder,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "place-order");
      await flush(el);

      expect(currentApi.parkOrder).toHaveBeenCalled();
      expect(placeOrder).toHaveBeenCalled();
      expect(tenderPay(el).stage).toBe("order"); // never advanced — the place failed
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("place.unconfirmed"));
    });

    it("place single-flight: a second place-order while the first is pending places EXACTLY ONCE", async () => {
      const parkOrder = vi.fn(() => new Promise(() => {}));
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        parkOrder,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "place-order"); // first — raises the guard, awaits
      await el.updateComplete;
      expect(counter(el)!.busy).toBe(true); // in flight → the Place affordance is disabled
      emit(c, "place-order"); // second — guarded, a no-op
      await flush(el);

      expect(parkOrder).toHaveBeenCalledOnce();
    });

    it.each([
      ["cash", "confirm-payment", { method: "cash", amount: "5" }, "recordSale"],
      ["an integrated card", "collect-card", {}, "pay"],
    ] as const)(
      "Pay by %s at the order stage of a ticket_then_pay zone pays the open order and never reads the kitchen queue",
      async (_method, event, detail, route) => {
        const getStationQueue = vi.fn().mockResolvedValue({ items: [], notices: [] });
        const { el } = await mountApp({
          zonePolicy: { serviceMode: "ticket_then_pay" },
          getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
          getStationQueue,
        });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "2");
        await el.updateComplete;

        emit(c, event, detail);
        await flush(el);

        expect(currentApi[route]).toHaveBeenCalledOnce();
        expect(currentApi.placeOrder).not.toHaveBeenCalled();
        expect(currentApi.collectOrder).not.toHaveBeenCalled();
        expect(ticket(el)).not.toBeNull();
        expect(getStationQueue).not.toHaveBeenCalled();
      },
    );

    it("Pay by an integrated card at the order stage of an ticket_then_pay zone issues the invoice now, so the original receipt is offered", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({
          ...till,
          orderFlow: "ticket_then_pay",
        }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      expect(ticket(el)!.originalReceiptAvailable).toBe(true);
    });

    it("collect-order: settles the placed order and shows the ticket", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      });
      const c = await toCounter(el);
      expect(location.pathname).toBe("/app/tabs/counter/pane/basket");
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      const id = c.store.id;
      emit(c, "place-order");
      await flush(el);
      expect(tenderPay(el).stage).toBe("collect");
      const push = vi.spyOn(history, "pushState");
      onTestFinished(() => push.mockRestore());

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);

      expect(currentApi.collectOrder).toHaveBeenCalledWith(
        id,
        { method: "cash", amount: "5" },
        undefined,
        null,
        null,
      );
      const view = ticket(el)!;
      expect(view).not.toBeNull();
      // The ticket renders the SERVER collect result (its `lines` are the filed placed composition),
      // not the local basket — a local edit between place and collect can't diverge the printed list.
      expect(view.result).toBe(saleResult);
      expect(push).not.toHaveBeenCalled();
      history.back();
      await expect.poll(() => ticket(el)).toBeNull();
      expect(location.pathname).toBe("/app/tabs/counter");
      expect(currentApi.collectOrder).toHaveBeenCalledOnce();
    });

    it("ignores invoice reads and releases their busy gate after closing and reopening recovery", async () => {
      let finish!: (value: TillSaleResult) => void;
      let finishNew!: (value: TillSaleResult) => void;
      const getTransactionReceipt = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishNew = resolve;
            }),
        );
      const { el } = await mountApp({ getTransactionReceipt });
      await toCounter(el, false);
      const show = async () => {
        await openFindBillFromMore(el);
        await el.updateComplete;
        return el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;
      };
      const first = await show();
      first.dispatchEvent(
        new CustomEvent("find-transaction-open", {
          detail: { row: transactionRow({ saleId: "sale-old", workingOrderId: "wo-old" }) },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
      first.dispatchEvent(new CustomEvent("find-bill-back", { bubbles: true, composed: true }));
      await expect.poll(() => location.pathname).toBe("/app/tabs/counter");
      await el.updateComplete;
      const reopened = await show();
      expect(reopened.busy).toBe(false);
      reopened.dispatchEvent(
        new CustomEvent("find-transaction-open", {
          detail: { row: transactionRow({ saleId: "sale-new", workingOrderId: "wo-new" }) },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
      finish({ ...saleResult, invoiceType: "F1", invoiceNumber: "FF/7" });
      await flush(el);
      expect(ticket(el)).toBeNull();
      expect(reopened.busy).toBe(true);
      finishNew({ ...saleResult, invoiceType: "F1", invoiceNumber: "FF/8" });
      await flush(el);
      expect(ticket(el)?.result.invoiceNumber).toBe("FF/8");
      expect(currentApi.collectOrder).not.toHaveBeenCalled();
    });

    it("opens a filed F1 from Find a bill with its original delivery controls", async () => {
      const filed = { ...saleResult, invoiceType: "F1" as const, invoiceNumber: "FF/7" };
      const getTransactionReceipt = vi.fn().mockResolvedValue(filed);
      const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
      const { el } = await mountApp({
        getTransactionReceipt,
        getReceiptPrintStatus,
        getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
        reprintTransaction: vi.fn().mockResolvedValue(undefined),
      });
      await toCounter(el);
      await openFindBillFromMore(el);
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;
      dialog.dispatchEvent(
        new CustomEvent("find-transaction-open", {
          detail: { row: transactionRow({ saleId: "sale-filed", workingOrderId: "wo-filed" }) },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
      expect(ticket(el)?.result).toEqual(filed);
      expect(ticket(el)?.originalReceiptPrint).toEqual({ status: "not_queued" });
      await printAgain(el);
      expect(currentApi.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-filed");
      expect(currentApi.reprintTransaction).not.toHaveBeenCalled();
      expect(getTransactionReceipt).toHaveBeenCalledWith("sale-filed", {
        signal: expect.any(AbortSignal),
      });
      expect(getReceiptPrintStatus).toHaveBeenCalledWith("wo-filed");
      expect(currentApi.collectOrder).not.toHaveBeenCalled();
      expect(currentApi.recordSale).not.toHaveBeenCalled();
      expect(
        el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!.active,
      ).toBe(false);
    });

    it("keeps invoice recovery open after a read failure and permits retry", async () => {
      const getTransactionReceipt = vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValueOnce({ ...saleResult, invoiceType: "F1" });
      const { el } = await mountApp({ getTransactionReceipt });
      await toCounter(el);
      await openFindBillFromMore(el);
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;
      const open = () =>
        dialog.dispatchEvent(
          new CustomEvent("find-transaction-open", {
            detail: { row: transactionRow({ saleId: "sale-filed", workingOrderId: "wo-filed" }) },
            bubbles: true,
            composed: true,
          }),
        );
      open();
      await flush(el);
      expect(ticket(el)).toBeNull();
      expect(appText(el)).toContain(t("find_bill.invoice_load_failed"));
      expect(dialog.busy).toBe(false);
      open();
      await flush(el);
      expect(ticket(el)?.result.invoiceType).toBe("F1");
      expect(currentApi.collectOrder).not.toHaveBeenCalled();
    });

    const collectionEdit = (version = 7) => ({
      billId: "wo-debt",
      editorId: null,
      editorName: null,
      editorVersion: version,
      draftId: null,
      draftRevision: null,
    });
    const debtSelection = (edit: unknown = collectionEdit()) => ({
      ...billRow({
        workingOrderId: "wo-debt",
        partyId: "party-debt",
        collectionStatus: "waiting_for_payment",
        stillOwed: "30.00",
        invoiceNumber: "A/12",
      }),
      edit,
    });
    async function openCollection(el: TillApp) {
      await toCounter(el);
      await openFindBillFromMore(el);
      await el.updateComplete;
      return selectDebt(el);
    }
    async function expectCashCollection(
      applied: string,
      tendered: string,
      expectedEdit: BillEditExpected | null,
    ) {
      await expect.poll(() => vi.mocked(currentApi.takeBillPayment).mock.calls.length).toBe(1);
      const [id, request] = vi.mocked(currentApi.takeBillPayment).mock.calls[0]!;
      expect(id).toBe("wo-debt");
      expect(request).toStrictEqual({
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered,
        applied,
        tip: "0.00",
        expectedEdit,
        shownInvoice: null,
        submissionId: expect.any(String),
      });
      expect(currentApi.collectOrder).not.toHaveBeenCalled();
    }

    it("A773 Find a bill carries the selected bill's released edit version into collection", async () => {
      const { el } = await mountApp({
        ...cashCollection("30.00"),
        getFindBill: vi.fn().mockResolvedValue(debtSelection()),
      });
      const form = await openCollection(el);
      await collectFindBillCashExact(form);
      await flush(el);
      await expectCashCollection("30.00", "30.00", {
        billId: "wo-debt",
        editorVersion: 7,
        draftId: null,
        draftRevision: null,
      });
    });
    const clockWaiting = {
      owner: "box-clock",
      key: "clock.unconfirmed",
      code: "clock.unconfirmed",
      severity: "error",
      params: { agreed: 1, cause: "start" },
    } as const;
    const pausedDialog = (el: TillApp) =>
      el.shadowRoot!.querySelector("till-payments-paused-dialog");
    it("Find a bill shows that payments are paused, not the collection, while they wait for the time", async () => {
      const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [clockWaiting] });
      const { el } = await mountApp({
        getFindBill: vi.fn().mockResolvedValue(debtSelection()),
        getDeviceEquipment,
      });
      await toCounter(el);
      await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalled());
      await flush(el);
      await openFindBillFromMore(el);
      await el.updateComplete;
      const view = el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen")!;
      emit(view, "find-bill-open", { row: billRow({ workingOrderId: "wo-debt" }) });
      await vi.waitFor(() => expect(pausedDialog(el)).not.toBeNull());
      expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
      expect(view.busy).toBe(false);
      expect(currentApi.collectOrder).not.toHaveBeenCalled();
    });
    function collectionMethods() {
      return {
        ...cashCollection("30.00"),
        previewBillPayment: vi.fn().mockImplementation((_id, ask) =>
          ask.method === "cash"
            ? cash("30.00", "0.00")
            : {
                kind: "allocated",
                applied: "30.00",
                tip: "0.00",
                charged: "30.00",
                change: null,
              },
        ),
      };
    }
    function receivedManual() {
      const result = receivedCash("30.00");
      return {
        ...result,
        payment: {
          ...result.payment,
          method: "card",
          entry: "manual",
          tendered: null,
          change: null,
        },
      };
    }
    async function unansweredCard(over: Record<string, unknown> = {}) {
      const collect = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const lookup = vi.fn().mockResolvedValue(debtSelection());
      const { el } = await mountApp({
        ...collectionMethods(),
        getFindBill: lookup,
        takeBillPayment: collect,
        ...over,
      });
      const form = await openCollection(el);
      const pay = await openSharedFoundPay(form);
      await typePay(el, "externalRef", "original");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => pay.confirmationLocked, { timeout: 10000 }).toBe(true);
      expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
      const first = structuredClone(collect.mock.calls[0]!.slice(0, 2));
      expect(first).toMatchObject([
        "wo-debt",
        {
          method: "card",
          entry: "manual",
          externalRef: "original",
          applied: "30.00",
          tip: "0.00",
          shownInvoice: null,
          submissionId: expect.any(String),
          expectedEdit: { billId: "wo-debt", editorVersion: 7, draftId: null, draftRevision: null },
        },
      ]);
      expect(collect.mock.calls.map((call) => call.slice(0, 2))).toEqual(Array(3).fill(first));
      return { el, form, pay, lookup, collect, first };
    }
    it("Find a bill still reopens a collection sent with no answer while payments wait for the time", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
        const { el, form } = await unansweredCard({ getDeviceEquipment });
        const payPath = location.pathname;
        const go = vi.spyOn(history, "go");
        onTestFinished(() => go.mockRestore());
        history.back();
        await expect.poll(() => go.mock.calls.at(-1)).toEqual([1]);
        await expect.poll(() => location.pathname).toBe(payPath);
        expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBe(form);
        expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
        await press(el, "[data-pay-back]");
        await expect.poll(() => sharedPay(el)).toBeNull();
        emit(form, "find-bill-close");
        await expect.poll(() => el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
        getDeviceEquipment.mockResolvedValue({ roles: [], notices: [clockWaiting] });
        vi.advanceTimersByTime(15_000);
        await flush(el);
        expect((el as unknown as { staffNotices: unknown[] }).staffNotices).toContainEqual(
          clockWaiting,
        );

        const reopened = await selectDebt(el);

        expect(pausedDialog(el)).toBeNull();
        expect((reopened as unknown as { unconfirmed: boolean }).unconfirmed).toBe(true);
        expect((await openSharedFoundPay(reopened)).confirmationLocked).toBe(true);
        expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
      } finally {
        vi.useRealTimers();
      }
    });
    it("A773 Find a bill refuses missing table edit metadata before collection", async () => {
      const { el } = await mountApp({
        ...cashCollection("30.00"),
        getFindBill: vi.fn().mockResolvedValue({ ...debtSelection(), edit: undefined }),
      });
      const pay = await openFoundCash(await openCollection(el));
      await chooseCash(pay, t("bill_pay.cash_exact"));
      await submitFoundCash(pay);
      await flush(el);
      await expect.poll(() => pay.refusal?.code).toBe("draft.out_of_date");
      await expect.element(page.getByText(codeMessage("draft.out_of_date"))).toBeVisible();
      expect(currentApi.takeBillPayment).not.toHaveBeenCalled();
      expect(currentApi.collectOrder).not.toHaveBeenCalled();
      expect(ticket(el)).toBeNull();
    });
    it("A773 Find a bill retains the original collection tender and edit after a lost answer", async () => {
      const { el, collect, first, pay } = await unansweredCard();
      collect.mockResolvedValue(receivedManual());
      expect(inDialog(el, "[data-quiet-pay-cash]")).toBeNull();
      emit(pay, "bill-pay-confirm", { tendered: "40.00" });
      await expect.poll(() => ticket(el)).not.toBeNull();
      expect(collect.mock.calls[3]!.slice(0, 2)).toEqual(first);
      expect(ticket(el)!.originalReceiptAvailable).toBe(false);
    });
    const slipPrinter = {
      roles: [roleOf("payment_slip", equipmentItem("s1", "Slips"), [])],
      notices: [],
    };
    it("Find a bill offers to print the slip after collection", async () => {
      const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
      const { el } = await mountApp({
        getFindBill: vi.fn().mockResolvedValue(debtSelection()),
        getDeviceEquipment: vi.fn().mockResolvedValue(slipPrinter),
        ...cashCollection("30.00"),
        printPaymentSlip,
      });
      const form = await openCollection(el);
      await collectFindBillCashExact(form);
      await flush(el);
      await expect.poll(() => ticket(el)).not.toBeNull();
      expect(printPaymentSlip).not.toHaveBeenCalled();
      const documents = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
      const paid = documents.shadowRoot!.querySelector("till-paid-screen")!;
      paid.shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]")!.click();
      await flush(el);
      expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-debt", "collection-1");
    });
    it("Find a bill resends the same collection after no answer", async () => {
      const collect = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({
        getFindBill: vi.fn().mockResolvedValue(debtSelection()),
        ...cashCollection("30.00"),
        takeBillPayment: collect,
      });
      const form = await openCollection(el);
      await collectFindBillCashExact(form);
      await expect.poll(() => sharedPay(el)?.confirmationLocked, { timeout: 10000 }).toBe(true);
      expect(collect).toHaveBeenCalledTimes(3);
      collect.mockResolvedValue(receivedCash("30.00"));
      await press(el, "[data-pay-confirm]");
      await expect.poll(() => ticket(el)).not.toBeNull();
      expect(collect).toHaveBeenCalledTimes(4);
      const requests = collect.mock.calls.map((call) => call.slice(0, 2));
      expect(requests).toEqual(Array(4).fill(requests[0]));
    });
    describe("Find a bill's pay on a full disk and a wrong clock", () => {
      async function findBillRefused(refusal: object, tender: Tender) {
        const { el } = await mountApp({
          getFindBill: vi.fn().mockResolvedValue(debtSelection()),
          ...cashCollection(tender.amount),
          takeBillPayment: vi.fn().mockRejectedValue(refusal),
        });
        const form = await openCollection(el);
        if (tender.method === "cash") await collectFindBillCashExact(form);
        else await recordOtherCard(await openSharedFoundPay(form), tender.externalRef!);
        await flush(el);
        const pay = el.shadowRoot!.querySelector("till-bill-pay-dialog")!;
        await pay.updateComplete;
        return pay.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
          .error;
      }

      it("a cash payment refused for a full disk says the sale was not recorded", async () => {
        expect(
          await findBillRefused(
            { code: "storage.disk_full", status: 507 },
            { method: "cash", amount: "30.00" },
          ),
        ).toBe(t("sale.disk_full"));
      });

      it("a payment on a terminal the box does not talk to, refused for a full disk, adds the card advice", async () => {
        expect(
          await findBillRefused(
            { code: "storage.disk_full", status: 507 },
            { method: "card", amount: "30.00", externalRef: "OP-4417" },
          ),
        ).toBe(t("sale.disk_full_manual_card"));
      });

      it("a payment refused for a wrong clock shows the date the box's clock reads", async () => {
        expect(currentLocale()).toBe("es-ES");
        expect(
          await findBillRefused(
            {
              code: "clock.unusable",
              clockAt: "2001-01-01T11:00:00.000Z",
              offsetMinutes: 60,
              status: 409,
            },
            { method: "cash", amount: "30.00" },
          ),
        ).toBe(t("sale.clock_unusable").replace("{date}", "1 ene 2001"));
      });
    });
    it.each(["paid", "refused"])(
      "A773 Find a bill ignores a collection answer from a replaced API (%s)",
      async (outcome) => {
        const answer = deferred<ReturnType<typeof receivedCash>>();
        const collect = vi.fn(() => answer.promise);
        const { el } = await mountApp({
          getFindBill: vi.fn().mockResolvedValue(debtSelection()),
          ...cashCollection("30.00"),
          takeBillPayment: collect,
        });
        const form = await openCollection(el);
        await collectFindBillCashExact(form);
        await vi.waitFor(() => expect(collect).toHaveBeenCalledOnce());
        const retry = vi.fn().mockResolvedValue(receivedCash("30.00"));
        el.api = stubApi({
          ...cashCollection("30.00"),
          getFindBill: vi.fn().mockResolvedValue(debtSelection()),
          takeBillPayment: retry,
        });
        await el.updateComplete;
        if (outcome === "paid") answer.resolve(receivedCash("30.00"));
        else answer.reject({ code: "draft.out_of_date", status: 409 });
        await flush(el);
        expect(ticket(el)).toBeNull();
        await expect.poll(() => sharedPay(el)?.confirmationLocked).toBe(true);
        await press(el, "[data-pay-confirm]");
        await expect.poll(() => ticket(el)).not.toBeNull();
        expect(retry).toHaveBeenCalledOnce();
        expect(retry.mock.calls[0]!.slice(0, 2)).toEqual(collect.mock.calls[0]!.slice(0, 2));
      },
    );
    it.each(["draft.out_of_date", "draft.taken_over"])(
      "A773 Find a bill shows %s and permits a fresh collection after a confirmed refusal",
      async (code) => {
        const collect = vi
          .fn()
          .mockRejectedValueOnce({ code, status: 409 })
          .mockResolvedValue(receivedManual());
        const { el } = await mountApp({
          getFindBill: vi.fn().mockResolvedValue(debtSelection()),
          ...collectionMethods(),
          takeBillPayment: collect,
        });
        const form = await openCollection(el);
        await collectFindBillCashExact(form);
        await expect.element(page.getByText(codeMessage(code))).toBeVisible();
        expect(form.unconfirmed).toBe(false);
        const pay = sharedPay(el)!;
        await backFromCash(pay);
        await flush(el);
        await typePay(el, "externalRef", "fresh-choice");
        await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
        await takeBillPaymentFromDialog(el);
        await flush(el);

        await expect.poll(() => collect.mock.calls.length).toBe(2);
        expect(collect.mock.calls[1]!.slice(0, 2)).toMatchObject([
          "wo-debt",
          {
            method: "card",
            entry: "manual",
            externalRef: "fresh-choice",
            applied: "30.00",
            shownInvoice: null,
            expectedEdit: {
              billId: "wo-debt",
              editorVersion: 7,
              draftId: null,
              draftRevision: null,
            },
          },
        ]);
        expect(collect.mock.calls[1]![1].submissionId).not.toBe(
          collect.mock.calls[0]![1].submissionId,
        );
      },
    );
    it("A773 Find a bill keeps the original request through a retry authentication refusal", async () => {
      const { el, form, collect, first, pay } = await unansweredCard();
      expect(form.unconfirmed).toBe(true);
      collect
        .mockRejectedValueOnce({ code: "session.required", status: 401 })
        .mockResolvedValue(receivedManual());
      await press(el, "[data-pay-confirm]");
      await expect.poll(() => collect.mock.calls.length).toBe(4);
      expect(form.unconfirmed).toBe(true);
      expect(pay.confirmationLocked).toBe(true);
      await press(el, "[data-pay-confirm]");
      await expect.poll(() => collect.mock.calls.length).toBe(5);
      expect(collect.mock.calls.map((call) => call.slice(0, 2))).toEqual(Array(5).fill(first));
    });
    it("A773 Find a bill does not collect a different bill through an old confirmation", async () => {
      const { el } = await mountApp({
        ...cashCollection("30.00"),
        getFindBill: vi.fn().mockResolvedValue(debtSelection()),
      });
      const form = await openCollection(el);
      emit(form, "find-bill-open-pay", { workingOrderId: "wo-other" });
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")).toBeNull();
      expect(sharedPay(el)).toBeNull();
      expect(currentApi.takeBillPayment).not.toHaveBeenCalled();
      expect(currentApi.collectOrder).not.toHaveBeenCalled();
    });
    it("A773 Find a bill ignores a selected bill read after API replacement", async () => {
      let answer!: (value: unknown) => void;
      const getFindBill = vi.fn(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const { el } = await mountApp({ getFindBill });
      await toCounter(el);
      await openFindBillFromMore(el);
      await el.updateComplete;
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: billRow({ workingOrderId: "wo-debt" }),
      });
      await vi.waitFor(() => expect(getFindBill).toHaveBeenCalledOnce());
      el.api = stubApi();
      await el.updateComplete;
      answer(debtSelection());
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
    });
    it("A773 reopening a collection keeps its original amount and tender after a fresh changed read", async () => {
      const { el, lookup, collect, first, form: original } = await unansweredCard();
      expect(original.bill!.stillOwed).toBe("30.00");
      expect(original.bill!.invoiceNumber).toBe("A/12");
      await press(el, "[data-pay-back]");
      await expect.poll(() => sharedPay(el)).toBeNull();
      lookup.mockResolvedValue({
        ...debtSelection(collectionEdit(11)),
        stillOwed: "12.00",
        invoiceNumber: null,
      });
      vi.mocked(currentApi.getBillBalance).mockResolvedValue(
        balanceOf({
          workingOrderId: "wo-debt",
          status: "placed",
          total: "30.00",
          received: "18.00",
          outstanding: "12.00",
        }),
      );
      const reads = lookup.mock.calls.length;
      const form = await selectDebt(el);
      await expect.poll(() => lookup.mock.calls.length).toBeGreaterThan(reads);
      await flush(el);
      expect(form.bill!.stillOwed).toBe("12.00");
      expect(form.bill!.invoiceNumber).toBeNull();
      const locked = await openSharedFoundPay(form);
      expect(locked.confirmationLocked).toBe(true);
      expect(inDialog(el, "[data-pay-applied]")?.textContent).toContain(
        formatMoney("30.00", currentLocale()),
      );
      expect(inDialog(el, "[data-pay-tendered]")).toBeNull();
      collect.mockResolvedValue(receivedManual());
      await press(el, "[data-pay-confirm]");
      await expect.poll(() => collect.mock.calls.length).toBe(4);
      expect(collect.mock.calls[3]!.slice(0, 2)).toEqual(first);
    });
    it("A773 Find a bill retries its original unanswered request through a replacement API", async () => {
      const { el, first, lookup } = await unansweredCard();
      const retry = vi.fn().mockResolvedValue(receivedManual());
      el.api = stubApi({ ...collectionMethods(), getFindBill: lookup, takeBillPayment: retry });
      await flush(el);
      await press(el, "[data-pay-confirm]");
      await expect.poll(() => ticket(el)).not.toBeNull();
      expect(retry).toHaveBeenCalledOnce();
      expect(retry.mock.calls[0]!.slice(0, 2)).toEqual(first);
      expect(ticket(el)!.originalReceiptAvailable).toBe(false);
    });
    it("A773 Find a bill never replays an unanswered payment through a different selected bill", async () => {
      const collect = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const lookup = vi.fn().mockResolvedValue(debtSelection());
      const { el } = await mountApp({
        ...cashCollection("30.00"),
        getFindBill: lookup,
        takeBillPayment: collect,
      });
      await collectFindBillCashExact(await openCollection(el));
      await expect.poll(() => sharedPay(el)?.confirmationLocked, { timeout: 10000 }).toBe(true);
      expect(collect).toHaveBeenCalledTimes(3);
      await press(el, "[data-pay-back]");
      await expect.poll(() => sharedPay(el)).toBeNull();
      lookup.mockResolvedValue({
        ...debtSelection(),
        workingOrderId: "wo-other",
        edit: { ...collectionEdit(), billId: "wo-other" },
      });
      const form = await selectDebt(el, "wo-other");
      await expect.poll(() => form.bill?.workingOrderId).toBe("wo-other");
      const other = await openSharedFoundPay(form);
      expect(other.confirmationLocked).toBe(false);
      emit(other, "bill-pay-confirm");
      await flush(el);
      expect(collect).toHaveBeenCalledTimes(3);
      expect(ticket(el)).toBeNull();
    });
    it("Find a bill collects an existing debt and offers a duplicate receipt", async () => {
      const waiting = vi.fn().mockResolvedValue([]);
      const { el } = await mountApp({ ...cashCollection("30.00"), listCounterWaiting: waiting });
      await toCounter(el);
      await openFindBillFromMore(el);
      await el.updateComplete;
      const dialog = await selectDebt(el);
      expect(dialog).not.toBeNull();
      const reads = waiting.mock.calls.length;
      await collectFindBillCashExact(dialog);
      await flush(el);
      await expectCashCollection("30.00", "30.00", null);
      await expect.poll(() => ticket(el)?.originalReceiptAvailable).toBe(false);
      await expect.poll(() => waiting.mock.calls.length).toBeGreaterThan(reads);
    });

    it.each([true, false])(
      "Find a bill selects a fresh bill and collects through the dialog (already invoiced: %s)",
      async (invoiced) => {
        const lookup = vi.fn().mockResolvedValue(
          billRow({
            workingOrderId: "wo-debt",
            orderNumber: 12,
            label: "Birthday",
            partyName: "Familia Ruiz",
            tables: ["4"],
            invoiceNumber: invoiced ? "A/12" : null,
            openedAt: "2026-10-01T18:00:00.000Z",
            collectionStatus: "waiting_for_payment",
            stillOwed: "30.00",
          }),
        );
        const { el } = await mountApp({
          ...cashCollection("30.00"),
          getFindBill: lookup,
          zonePolicy: {},
          getTill: vi.fn().mockResolvedValue({ ...till }),
        });
        await toCounter(el);
        await openFindBillFromMore(el);
        await el.updateComplete;
        const dialog = await selectDebt(el);
        expect(lookup).toHaveBeenCalledWith("wo-debt", { signal: expect.any(AbortSignal) });
        await collectFindBillCashExact(dialog);
        await flush(el);
        await expectCashCollection("30.00", "30.00", null);
        await expect.poll(() => ticket(el)?.originalReceiptAvailable).toBe(!invoiced);
      },
    );

    it.each([
      ["the €90 tile", "90.00"],
      ["typing 9 and 0", "90"],
    ])("Find a bill's Cash sends %s for €80.52 owed as the cash handed over", async (how, sent) => {
      const { el } = await mountApp({
        ...cashCollection("80.52", "90.00", "9.48"),
        getFindBill: vi.fn().mockResolvedValue(
          billRow({
            workingOrderId: "wo-debt",
            invoiceNumber: "A/12",
            collectionStatus: "waiting_for_payment",
            total: "80.52",
            paid: "0.00",
            state: "unpaid",
            orderStatus: "placed",
            stillOwed: "80.52",
          }),
        ),
        zonePolicy: {},
        getTill: vi.fn().mockResolvedValue({ ...till }),
      });
      await toCounter(el);
      await openFindBillFromMore(el);
      await el.updateComplete;
      const dialog = await selectDebt(el);
      const pay = await openFoundCash(dialog);
      if (how === "the €90 tile") await chooseCash(pay, "90");
      else await pressCashKeys(pay, ["9", "0"]);
      await submitFoundCash(pay);
      await flush(el);
      await expectCashCollection("80.52", sent, null);
    });

    it("commits collection before a failed following refresh while retaining the exact tender", async () => {
      let answer!: (result: ReturnType<typeof receivedCash>) => void;
      const { el } = await mountApp({
        ...cashCollection("30.00", "40.00", "10.00"),
        getFindBill: vi.fn().mockResolvedValue(
          billRow({
            workingOrderId: "wo-debt",
            orderNumber: 12,
            label: null,
            partyName: null,
            tables: [],
            invoiceNumber: "A/12",
            openedAt: "2026-10-01T18:00:00.000Z",
            collectionStatus: "waiting_for_payment",
            stillOwed: "30.00",
          }),
        ),
        takeBillPayment: vi.fn(
          () =>
            new Promise<ReturnType<typeof receivedCash>>((resolve) => {
              answer = resolve;
            }),
        ),
      });
      await toCounter(el);
      await openFindBillFromMore(el);
      await el.updateComplete;
      const form = await selectDebt(el);
      await form.updateComplete;
      const pay = await openFoundCash(form);
      await typeCash(pay, "40.00");
      const unload = () => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(unload()).toBe(true);
      await submitFoundCash(pay);
      await el.updateComplete;
      await expectCashCollection("30.00", "40.00", null);
      const protectionAtRefresh: boolean[] = [];
      vi.mocked(currentApi.listCounterWaiting).mockImplementationOnce(async () => {
        protectionAtRefresh.push(unload());
        throw new Error("refresh refused");
      });
      answer(receivedCash("30.00", "40.00", "10.00"));
      await flush(el);
      await expect.poll(() => protectionAtRefresh).toEqual([false]);
      expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
      await expect.poll(() => ticket(el)?.originalReceiptAvailable).toBe(false);
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      expect(unload()).toBe(false);
      expect(currentApi.takeBillPayment).toHaveBeenCalledOnce();
    });

    async function findBillPayRefused(refusal: unknown) {
      const { el } = await mountApp({
        getFindBill: vi.fn().mockResolvedValue(
          billRow({
            workingOrderId: "wo-debt",
            collectionStatus: "waiting_for_payment",
            total: "3010.01",
            paid: "0.00",
            stillOwed: "3010.01",
          }),
        ),
        ...cashCollection("3010.01"),
        takeBillPayment: vi.fn().mockRejectedValue(refusal),
      });
      const dialog = await openCollection(el);
      await collectFindBillCashExact(dialog);
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBe(dialog);
      const pay = el.shadowRoot!.querySelector("till-bill-pay-dialog")!;
      return pay
        .shadowRoot!.querySelector("wt-form-actions")!
        .shadowRoot!.querySelector("[data-error]")
        ?.textContent?.replace(/\s/g, " ")
        .trim();
    }

    it("explains that a Find a bill collection still cannot issue a counter F1", async () => {
      expect(await findBillPayRefused({ code: "sale.full_invoice_unavailable", status: 409 })).toBe(
        spanishPaymentCannotIssueFullInvoice,
      );
    });

    it("tells the operator a Find a bill collection is over the simplified-invoice limit, naming the limit", async () => {
      expect(
        await findBillPayRefused({
          code: "sale.total_exceeds_simplified_limit",
          total: "3010.01",
          limit: "3010.00",
          status: 409,
        }),
      ).toBe(spanishOverSimplifiedInvoiceLimit);
    });

    it("tells the operator a Find a bill collection has no department", async () => {
      expect(await findBillPayRefused({ code: "sale.department_missing", status: 400 })).toBe(
        spanishNoDepartmentForSale,
      );
    });

    it("tells the operator a Find a bill collection's department needs a tax-agency description", async () => {
      expect(
        await findBillPayRefused({
          code: "department.operation_description_required",
          departmentId: "143d2fc1-2e8b-4a1f-8ca6-12cd8a1fd63c",
          status: 409,
        }),
      ).toBe(codeMessage("department.operation_description_required"));
    });

    it("keeps the generic sale error for a Find a bill over-limit refusal naming no limit", async () => {
      expect(
        await findBillPayRefused({ code: "sale.total_exceeds_simplified_limit", status: 409 }),
      ).toBe(t("sale.error"));
    });

    describe("a refused Find a bill Pay is not shown for a bill left behind", () => {
      const bill = (workingOrderId: string, orderNumber: number) => ({
        workingOrderId,
        orderNumber,
        label: null,
        partyName: null,
        tables: [],
        invoiceNumber: null,
        openedAt: "2026-10-01T18:00:00.000Z",
        departedAt: null,
        status: "waiting_for_payment",
        stillOwed: "3010.01",
      });

      async function refusedThenBack() {
        let id = "wo-debt";
        const { el } = await mountApp({
          getFindBill: vi.fn(async () => {
            const row = bill(id, id === "wo-debt" ? 12 : 13);
            return billRow({ ...row, collectionStatus: row.status as "waiting_for_payment" });
          }),
          ...cashCollection("3010.01"),
          takeBillPayment: vi.fn().mockRejectedValue({
            code: "sale.total_exceeds_simplified_limit",
            limit: "3010.00",
            status: 409,
          }),
        });
        await toCounter(el);
        emit(shell(el)!, "find-bill");
        await flush(el);
        let dialog = await selectDebt(el, id);
        const search = async (query: string) => {
          id = `wo-${query}`;
        };
        const selectFound = async () => {
          dialog = await selectDebt(el, id);
        };
        const shownError = async () => {
          await flush(el);
          if (!dialog.isConnected) return "";
          await dialog.updateComplete;
          const actions = dialog.shadowRoot!.querySelector("wt-form-actions")!;
          await actions.updateComplete;
          return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
        };
        await collectFindBillCashExact(dialog);
        await flush(el);
        const pay = el.shadowRoot!.querySelector("till-bill-pay-dialog")!;
        expect(refusalText(pay.refusal!)).toContain("3010,00");
        await backFromCash(pay);
        pay
          .shadowRoot!.querySelector("wt-top-bar")!
          .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
        await expect.poll(() => el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
        dialog.shadowRoot!.querySelector<HTMLElement>("[slot=cancel]")!.click();
        await expect.poll(() => el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
        return { search, selectFound, shownError };
      }

      it("shows no error once Back returns to the page", async () => {
        const { shownError } = await refusedThenBack();
        expect(await shownError()).toBe("");
      });

      it("shows no error on another bill selected from the page", async () => {
        const { search, selectFound, shownError } = await refusedThenBack();
        await search("13");
        await selectFound();
        expect(await shownError()).toBe("");
      });

      it("shows no error on the same bill selected again", async () => {
        const { selectFound, shownError } = await refusedThenBack();
        await selectFound();
        expect(await shownError()).toBe("");
      });
    });

    it("a failed collect keeps the counter (collect stage) and the basket, showing a non-fatal error", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        collectOrder: vi.fn().mockRejectedValue({ code: "working_order.not_placed" }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);

      expect(ticket(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
      expect(tenderPay(el).stage).toBe("collect"); // still awaiting collection
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("sale.error"));
      expect(appText(el)).not.toContain("working_order.not_placed");
    });

    it("collect-order: a PERMANENT fiscal refusal surfaces sale.refused, not the retry message", async () => {
      // Collect is where a placed order's tender is finally taken, including a manual terminal
      // charge the operator already put through, so it needs the same stop-and-refund message the
      // counter's own pay gets.
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        collectOrder: vi.fn().mockRejectedValue({ code: "fiscal.foreign_recipient_unsupported" }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("sale.refused"));
      expect(banner.textContent).not.toContain(t("sale.error"));
      expect(tenderPay(el).stage).toBe("collect"); // still awaiting collection
    });

    describe("collect-order: a full disk and a wrong clock", () => {
      async function collectRefused(refusal: object, tender: object) {
        const { el } = await mountApp({
          zonePolicy: { serviceMode: "ticket_then_pay" },
          getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
          collectOrder: vi.fn().mockRejectedValue(refusal),
        });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "2");
        await el.updateComplete;
        emit(c, "place-order");
        await flush(el);
        emit(counter(el)!, "collect-order", tender);
        await flush(el);
        return alertShown(el)!.textContent!;
      }

      it("a cash collect refused for a full disk says the sale was not recorded", async () => {
        const text = await collectRefused(
          { code: "storage.disk_full", status: 507 },
          { method: "cash", amount: "5" },
        );
        expect(text).toContain(t("sale.disk_full"));
        expect(text).not.toContain(t("sale.disk_full_manual_card"));
      });

      it("a collect on a terminal the box does not talk to, refused for a full disk, adds the card advice", async () => {
        const text = await collectRefused(
          { code: "storage.disk_full", status: 507 },
          { method: "card", amount: "5", externalRef: "OP-4417" },
        );
        expect(text).toContain(t("sale.disk_full_manual_card"));
      });

      it("a collect refused for a wrong clock shows the date the box's clock reads", async () => {
        expect(currentLocale()).toBe("es-ES");
        const text = await collectRefused(
          {
            code: "clock.unusable",
            clockAt: "2001-01-01T11:00:00.000Z",
            offsetMinutes: 60,
            status: 409,
          },
          { method: "cash", amount: "5" },
        );
        expect(text).toContain(t("sale.clock_unusable").replace("{date}", "1 ene 2001"));
      });
    });

    it("collect-order: says the operator may not take payments when refused the payment permission", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        collectOrder: vi.fn().mockRejectedValue({
          code: "authorization.not_permitted",
          status: 403,
          permission: "payment.take",
        }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("take_payment.not_permitted"));
      expect(banner.textContent).not.toContain(t("sale.error"));
      expect(tenderPay(el).stage).toBe("collect");
    });

    it("collect-order: says a card payment is in progress when refused order.payment_in_flight", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        collectOrder: vi.fn().mockRejectedValue({
          code: "order.payment_in_flight",
          status: 409,
          workingOrderId: "wo-1",
        }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("sale.payment_in_flight"));
      expect(banner.textContent).not.toContain(t("sale.error"));
      expect(tenderPay(el).stage).toBe("collect");
    });

    it("collect-order: an order over the simplified-invoice limit is refused in its own words, naming the limit", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        collectOrder: vi.fn().mockRejectedValue({
          code: "sale.total_exceeds_simplified_limit",
          total: "3150.00",
          limit: "3010.00",
          status: 409,
        }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toBe(
        t("sale.over_simplified_limit").replace("{amount}", () =>
          formatMoney("3010.00", currentLocale()),
        ),
      );
      expect(banner.textContent).toContain("3010,00");
      expect(ticket(el)).toBeNull();
      expect(tenderPay(el).stage).toBe("collect");
    });

    it("collect-order: a department without a tax-agency description is refused in its own words", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        collectOrder: vi.fn().mockRejectedValue({
          code: "department.operation_description_required",
          departmentId: "143d2fc1-2e8b-4a1f-8ca6-12cd8a1fd63c",
          status: 409,
        }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(
        codeMessage("department.operation_description_required"),
      );
      expect(banner.textContent).not.toContain(t("sale.error"));
      expect(tenderPay(el).stage).toBe("collect");
    });

    it("collect-order: a NETWORK failure (no answer) shows sale.unconfirmed, basket kept", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        collectOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);

      expect(ticket(el)).toBeNull();
      expect(counter(el)).not.toBeNull();
      expect(tenderPay(el).stage).toBe("collect"); // still awaiting collection, basket kept
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("sale.unconfirmed"));
    });

    it("collect single-flight: a second collect-order while the first is pending collects EXACTLY ONCE", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => void vi.useRealTimers());
      const collectOrder = vi.fn(() => new Promise<TillSaleResult>(() => {}));
      const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        collectOrder,
        getDeviceEquipment,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" }); // first — awaits
      await el.updateComplete;
      expect(counter(el)!.busy).toBe(true);
      const collectPath = location.pathname;
      const go = vi.spyOn(history, "go");
      onTestFinished(() => go.mockRestore());
      history.back();
      await expect.poll(() => go.mock.calls.at(-1)).toEqual([1]);
      await expect.poll(() => location.pathname).toBe(collectPath);
      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" }); // second — guarded
      await el.updateComplete;

      expect(collectOrder).toHaveBeenCalledOnce();
      getDeviceEquipment.mockResolvedValue(diskStopEquipment);
      await pollDiskNotice(el);
      expect(el.shadowRoot!.querySelector("wt-stop-screen")).toBeNull();
    });

    it("new-sale resets the collect stage back to order for the next basket", async () => {
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "place-order");
      await flush(el);
      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)).not.toBeNull();

      await userEvent.click(
        ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!,
      );
      await flush(el);

      expect(tenderPay(el).stage).toBe("order");
    });

    it("show-station: the counter nav switches to the station-display screen (basket-preserving)", async () => {
      const { el } = await mountApp({
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "station", available: true, stations: [], zones: null }],
        }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "1"); // a basket in progress
      await el.updateComplete;

      emit(c, "show-station");
      await flush(el);

      expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
      // On the shell the station display is a DRILL overlaying the counter tab, which stays mounted
      // (inert) underneath — the drill is what the operator sees.
      expect(counter(el)).not.toBeNull();
      expect(c.store.lines).toHaveLength(1);

      // Back returns to the counter with the basket intact.
      emit(el.shadowRoot!.querySelector("till-station-screen")!, "back-to-counter");
      await flush(el);
      expect(counter(el)).not.toBeNull();
      expect(counter(el)!.store.lines).toHaveLength(1);
    });

    it("show-expo: the counter nav switches to the expo/pass screen (basket-preserving)", async () => {
      const { el } = await mountApp();
      const c = await toCounter(el);
      c.store.addProduct(coffee, "1"); // a basket in progress
      await el.updateComplete;

      emit(c, "show-expo");
      await flush(el);

      expect(el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();
      // On the shell the expo/pass display is a DRILL overlaying the still-mounted counter tab.
      expect(counter(el)).not.toBeNull();
      expect(c.store.lines).toHaveLength(1);

      // Back returns to the counter with the basket intact.
      emit(el.shadowRoot!.querySelector("till-pass-screen")!, "back-to-counter");
      await flush(el);
      expect(counter(el)).not.toBeNull();
      expect(counter(el)!.store.lines).toHaveLength(1);
    });
  });
});

describe("a counter pay, place or hold refused for a reason the operator can act on", () => {
  // Each of these refusals names what to do (wait for the card, remove the sold-out item, change or
  // remove the one on a sold-out variant, remove the one sold only as an extra, or the extras on a dish
  // not sold in whole portions); the generic "try again" would send the operator round the same refusal.
  const actions = [
    ["confirm-payment", { method: "cash", amount: "5" }, "recordSale", undefined, "sale.error"],
    ["collect-card", {}, "pay", undefined, "sale.error"],
    ["place-order", undefined, "placeOrder", "ticket_then_pay", "place.error"],
  ] as const;

  for (const code of [
    "order.payment_in_flight",
    "product.unavailable",
    "product.variant_unavailable",
    "product.not_sold_separately",
    "extras.unsupported_product",
  ]) {
    // A refused reader card says a card payment is in progress instead; its own case follows.
    const shown = actions.filter(
      ([type]) => code !== "order.payment_in_flight" || type !== "collect-card",
    );
    it.each(shown)(
      `${code}: %s shows the code's own message, not the generic one`,
      async (type, detail, method, orderFlow, generic) => {
        const { el } = await mountApp({
          ...(orderFlow === undefined
            ? {}
            : {
                zonePolicy: { serviceMode: orderFlow },
                getTill: vi.fn().mockResolvedValue({ ...till, orderFlow }),
              }),
          [method]: vi.fn().mockRejectedValue({ code }),
        });
        const c = await toCounter(el);
        c.store.addProduct(coffee, "1");
        await el.updateComplete;

        emit(c, type, detail);
        await flush(el);

        const banner = alertShown(el)!;
        expect(banner.textContent).toContain(codeMessage(code));
        expect(banner.textContent).not.toContain(t(generic));
        expect(appText(el)).not.toContain(code);
        expect(c.store.lines).toHaveLength(1);
      },
    );

    it(`${code}: a Hold whose save is refused shows the code's own message, not held.park_error`, async () => {
      const updateWorkingOrder = vi.fn().mockRejectedValue({ code });
      const { el } = await mountApp({ updateWorkingOrder });
      const c = await toCounter(el);
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      c.store.addProduct(coffee, "1");
      await el.updateComplete;

      emit(c, "park-order", { label: "Table 4" });
      await flush(el);

      expect(updateWorkingOrder).toHaveBeenCalledOnce();
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(codeMessage(code));
      expect(banner.textContent).not.toContain(t("held.park_error"));
      expect(c.store.lines).toHaveLength(2);
    });
  }

  it("order.payment_in_flight: a refused reader card says a card payment is in progress", async () => {
    const { el } = await mountApp({
      pay: vi.fn().mockRejectedValue({ code: "order.payment_in_flight", status: 409 }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "collect-card", {});
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.payment_in_flight"));
    expect(banner.textContent).not.toContain(codeMessage("order.payment_in_flight"));
    expect(banner.textContent).not.toContain(t("sale.error"));
    expect(c.store.lines).toHaveLength(1);
  });

  it("clears the coded message when the next action starts", async () => {
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce({ code: "order.payment_in_flight" })
      .mockRejectedValueOnce({ code: "server.internal" });
    const { el } = await mountApp({ recordSale });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    const banner = alertShown(el)!;
    expect(banner.textContent).toContain(t("sale.error"));
    expect(banner.textContent).not.toContain(codeMessage("order.payment_in_flight"));
  });
});
