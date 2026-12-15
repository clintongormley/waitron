import { balanceOf, cardPaymentOf, paymentOf } from "../test/bill-pay-app.js";
import { openRefundMethod } from "./widgets/give-back-dialog.test-helpers.js";
import type { FinishTableResolution } from "./api/finish-table-types.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import type { WtCombobox } from "@waitron/ui";
import {
  panelBackButton,
  cancelReason,
  expectNoA11yViolations,
  expectSlidesAway,
  pageAt,
  resetPage,
} from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCancelCreditDialog } from "./widgets/cancel-credit-dialog.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { completedFor, previewFor } from "./widgets/give-back-dialog.test-helpers.js";
import type { GiveBackRequest, GiveBackView, GiveBackWrite } from "./api/give-back-types.js";
import type { PartyBill, TableState } from "./api/floor-api.js";
import type { BillRefundView, BillBalance } from "./api/payments-api.js";
import type { CancelFiled } from "./api/orders-api.js";
import {
  seated,
  table4,
  table7,
  table9,
  tabBill,
  checkBill,
  saleResult,
  till,
  api,
  stubApi,
  drafts,
  mountApp,
  flush,
  emit,
  lock,
  shell,
  floor,
  toFloor,
  tableOrder,
  banner,
  openPartyTable,
  closingEdits,
  held,
} from "../test/party-app-fixture.js";
import { shownFootRefusal } from "./widgets/refusal-box.test-helpers.js";

describe("till-app: cancelling an invoiced bill", () => {
  const invoiced: PartyBill = {
    ...checkBill,
    status: "placed",
    receiptAvailable: true,
    receiptLanguage: "es",
    invoiceNumber: "A/12",
    correctives: [],
  };
  const cancelled: PartyBill = {
    ...invoiced,
    billNumber: null,
    status: "abandoned",
    outstanding: "0.00",
    correctives: ["R/3"],
  };
  const dialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillCancelCreditDialog>("till-cancel-credit-dialog");
  const approval = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog[data-cancel-credit-approval]",
    );
  const bottom = (el: TillApp) =>
    dialog(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
      .error;
  const doneText = (el: TillApp) =>
    dialog(el)!
      .shadowRoot!.querySelector("[data-cancel-credit-done]")
      ?.textContent?.replace(/\s+/g, " ")
      .trim() ?? null;
  const offered = (el: TillApp) =>
    tableOrder(el)!.shadowRoot!.querySelector("[data-cancel-credit]");

  /** The server's side of the party's bills: `cancelOrder` cancels the bill unless it rejects,
   * answering that it filed `filed`; the corrective's number is R/3. */
  function billServer(
    cancel: (id: string) => Promise<void> = async () => {},
    filed: CancelFiled = "corrective",
  ) {
    let bills: PartyBill[] = [tabBill, invoiced];
    let readsFail = false;
    return {
      getPartyBills: vi.fn(async () => {
        if (readsFail) throw new TypeError("Failed to fetch");
        return bills;
      }),
      cancelOrder: vi.fn(async (id: string) => {
        await cancel(id);
        bills = [tabBill, filed === "corrective" ? cancelled : { ...cancelled, correctives: [] }];
        return { filed };
      }),
      cancelBehindTheScenes: () => {
        bills = [tabBill, cancelled];
      },
      failReads: () => {
        readsFail = true;
      },
    };
  }

  /** The table is opened and the invoiced bill's Nothing was served is pressed. */
  async function openCancel(overrides: Record<string, unknown> = {}) {
    const mounted = await mountApp({
      listCancelCreditAuthorizers: vi
        .fn()
        .mockResolvedValue([{ personId: "sup-1", displayName: "Luis" }]),
      ...billServer(),
      ...overrides,
    });
    await openPartyTable(mounted.el);
    await pressCancelCredit(mounted.el);
    return mounted;
  }

  /** The invoiced bill is put on screen, and the ⋮'s Nothing was served is pressed. */
  async function pressCancelCredit(el: TillApp): Promise<void> {
    const order = tableOrder(el)!;
    if (order.orderId !== "wo-check") {
      await switchToBill(order, "wo-check");
      await flush(el);
    }
    order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-cancel-credit]")!.click();
    await flush(el);
  }

  async function typeReason(el: TillApp, reason: string): Promise<void> {
    const input = dialog(el)!
      .shadowRoot!.querySelector('wt-input[name="reason"]')!
      .shadowRoot!.querySelector("input")!;
    input.value = reason;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
  }

  async function confirmCancel(el: TillApp): Promise<void> {
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
    await flush(el, 6);
  }

  it("uses the full invoice's words, naming its customer, once the bill's receipt was made one", async () => {
    const swapped = { ...invoiced, latestCustomer: "Acme SL" };
    const { el } = await openCancel({
      getPartyBills: vi.fn().mockResolvedValue([tabBill, swapped]),
    });

    expect(dialog(el)!.customer).toBe("Acme SL");
    expect(dialog(el)!.shadowRoot!.textContent).toContain("Acme SL");
  });

  it("names the customer the full invoice was moved to, not the one the bill chose", async () => {
    const moved: PartyBill = {
      ...invoiced,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Harbour Foods SL",
        address: "2 Main Street, 28013 Madrid",
        countryCode: "ES",
      },
      latestCustomer: "Lighthouse Supplies SA",
    };
    const { el } = await openCancel({
      getPartyBills: vi.fn().mockResolvedValue([tabBill, moved]),
    });

    expect(dialog(el)!.customer).toBe("Lighthouse Supplies SA");
  });

  it("opens over the table naming the bill's invoice, and sends nothing yet", async () => {
    const { el } = await openCancel();

    expect(dialog(el)!.invoiceNumber).toBe("A/12");
    expect(api.cancelOrder).not.toHaveBeenCalled();
  });

  it("with the permission, sends the reason alone and names the corrective the bills now carry", async () => {
    const { el } = await openCancel();

    await typeReason(el, "  Charged to the wrong table ");
    await confirmCancel(el);

    expect(api.cancelOrder).toHaveBeenCalledOnce();
    expect(vi.mocked(api.cancelOrder).mock.calls[0]).toEqual([
      "wo-check",
      "Charged to the wrong table",
      undefined,
      { signal: expect.any(AbortSignal) },
    ]);
    expect(doneText(el)).toBe(t("cancel_credit.done").replace("{number}", "R/3"));
    expect(offered(el)).toBeNull();

    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-finished]")!.click();
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("without the permission, asks someone who may issue corrective receipts and invoices for their PIN and sends it with the same reason", async () => {
    let refuse = true;
    const server = billServer(async () => {
      if (refuse) {
        refuse = false;
        throw { code: "authorization.not_permitted", status: 403 };
      }
    });
    const { el } = await openCancel({ ...server, openDrawer: vi.fn() });

    await typeReason(el, "Wrong table");
    await confirmCancel(el);

    expect(api.listCancelCreditAuthorizers).toHaveBeenCalledOnce();
    expect(approval(el)!.authorizers).toEqual([{ personId: "sup-1", displayName: "Luis" }]);
    emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
    await flush(el, 6);

    expect(server.cancelOrder).toHaveBeenCalledTimes(2);
    expect(server.cancelOrder.mock.calls[1]).toEqual([
      "wo-check",
      "Wrong table",
      { personId: "sup-1", pin: "4321" },
      { signal: expect.any(AbortSignal) },
    ]);
    expect(approval(el)).toBeNull();
    expect(doneText(el)).toBe(t("cancel_credit.done").replace("{number}", "R/3"));
    expect(api.openDrawer).not.toHaveBeenCalled();
  });

  it("shows a wrong PIN in the PIN prompt, and sends nothing more", async () => {
    let sends = 0;
    const server = billServer(async () => {
      sends++;
      throw sends === 1
        ? { code: "authorization.not_permitted", status: 403 }
        : { code: "pin.invalid", status: 401 };
    });
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");
    await confirmCancel(el);

    emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "0000" });
    await flush(el, 6);

    expect(server.cancelOrder).toHaveBeenCalledTimes(2);
    expect(approval(el)!.error).toEqual({ code: "pin.invalid", personId: "sup-1" });
    expect(doneText(el)).toBeNull();
  });

  it.each([
    ["bill.payments_received", "cancel_credit.refused_payments"],
    ["order.payment_in_flight", "cancel_credit.refused_payment_in_flight"],
  ] as const)(
    "closes the PIN prompt and keeps the dialog open with %s's sentence when it follows the approver's PIN, and reads the bills again",
    async (code, key) => {
      let sends = 0;
      const server = billServer(async () => {
        sends++;
        throw sends === 1
          ? { code: "authorization.not_permitted", status: 403 }
          : { code, status: 409 };
      });
      const { el } = await openCancel(server);
      const billReads = server.getPartyBills.mock.calls.length;
      await typeReason(el, "Wrong table");
      await confirmCancel(el);

      emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
      await flush(el, 6);

      expect(server.cancelOrder).toHaveBeenCalledTimes(2);
      expect(approval(el)).toBeNull();
      expect(dialog(el)).not.toBeNull();
      expect(bottom(el)).toBe(t(key));
      expect(doneText(el)).toBeNull();
      expect(server.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
    },
  );

  it("Cancel on the PIN prompt closes it, leaves the dialog open and sends nothing more", async () => {
    const server = billServer(async () => {
      throw { code: "authorization.not_permitted", status: 403 };
    });
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");
    await confirmCancel(el);

    emit(approval(el)!, "override-cancel");
    await flush(el);

    expect(approval(el)).toBeNull();
    expect(dialog(el)).not.toBeNull();
    expect(server.cancelOrder).toHaveBeenCalledOnce();
  });

  it("says who can approve it could not be read, and opens no PIN prompt", async () => {
    const { el } = await openCancel({
      ...billServer(async () => {
        throw { code: "authorization.not_permitted", status: 403 };
      }),
      listCancelCreditAuthorizers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await typeReason(el, "Wrong table");

    await confirmCancel(el);

    expect(approval(el)).toBeNull();
    expect(bottom(el)).toBe(t("cancel_credit.approvers_failed"));
  });

  it("gives up reading who can approve it at the time limit, and says it could not be read", async () => {
    const { el } = await openCancel({
      ...billServer(async () => {
        throw { code: "authorization.not_permitted", status: 403 };
      }),
      listCancelCreditAuthorizers: vi.fn(
        (options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      ),
    });
    await typeReason(el, "Wrong table");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await confirmCancel(el);
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await flush(el, 6);
      expect(dialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await flush(el, 6);

      expect(dialog(el)!.busy).toBe(false);
      expect(approval(el)).toBeNull();
      expect(bottom(el)).toBe(t("cancel_credit.approvers_failed"));
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["bill.payments_received", "cancel_credit.refused_payments"],
    ["order.payment_in_flight", "cancel_credit.refused_payment_in_flight"],
    ["series.no_corrective_for_node", null],
    ["device.unauthorized", null],
    ["sale.correction_exceeds_total", null],
    ["sale.correction_not_whole", null],
    ["working_order.not_placed", null],
    ["fiscal.original_unanswered", null],
    ["fiscal.original_refused", null],
  ] as const)(
    "keeps the dialog open with %s's sentence, and reads the bills again",
    async (code, key) => {
      const server = billServer(async () => {
        throw { code, status: 409 };
      });
      const { el } = await openCancel(server);
      const billReads = server.getPartyBills.mock.calls.length;
      await typeReason(el, "Wrong table");

      await confirmCancel(el);

      expect(server.cancelOrder).toHaveBeenCalledOnce();
      expect(bottom(el)).toBe(key === null ? codeMessage(code) : t(key));
      expect(doneText(el)).toBeNull();
      expect(server.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
    },
  );

  it("when the cancel got no answer and the bills read again show it cancelled, says so without sending it again", async () => {
    const server = billServer();
    server.cancelOrder.mockImplementationOnce(async () => {
      server.cancelBehindTheScenes();
      throw new TypeError("Failed to fetch");
    });
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");

    await confirmCancel(el);

    expect(server.cancelOrder).toHaveBeenCalledOnce();
    expect(doneText(el)).toBe(t("cancel_credit.done").replace("{number}", "R/3"));
  });

  it("when the cancel got no answer and the bill still waits for payment, says it may have been made, without sending it again", async () => {
    const server = billServer();
    server.cancelOrder.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");

    await confirmCancel(el);

    expect(server.cancelOrder).toHaveBeenCalledOnce();
    expect(bottom(el)).toBe(t("cancel_credit.unconfirmed"));
    expect(doneText(el)).toBeNull();
  });

  it("a second press refused as no longer waiting, once the first cancel that got no answer has landed, names the corrective", async () => {
    const server = billServer();
    server.cancelOrder.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    server.cancelOrder.mockImplementationOnce(async () => {
      throw { code: "working_order.not_placed", status: 409 };
    });
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");
    await confirmCancel(el);
    expect(bottom(el)).toBe(t("cancel_credit.unconfirmed"));

    server.cancelBehindTheScenes();
    await confirmCancel(el);

    expect(server.cancelOrder).toHaveBeenCalledTimes(2);
    expect(doneText(el)).toBe(t("cancel_credit.done").replace("{number}", "R/3"));
  });

  it("a cancel refused as no longer waiting shows that refusal when the bills cannot be read again", async () => {
    const server = billServer(async () => {
      server.cancelBehindTheScenes();
      server.failReads();
      throw { code: "working_order.not_placed", status: 409 };
    });
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");

    await confirmCancel(el);

    expect(bottom(el)).toBe(codeMessage("working_order.not_placed"));
    expect(doneText(el)).toBeNull();
  });

  it.each([
    ["corrective", t("cancel_credit.done_unnumbered")],
    ["cancellation", "Receipt A/12 cancelled."],
  ] as const)(
    "when the bills cannot be read after a cancel filing a %s, says so and offers no cancel again",
    async (filed, said) => {
      const server = billServer(async () => server.failReads(), filed);
      const { el } = await openCancel(server);
      await typeReason(el, "Wrong table");

      await confirmCancel(el);

      expect(doneText(el)).toBe(said);
      expect(offered(el)).toBeNull();
    },
  );

  it.each([
    ["corrective", t("cancel_credit.done_unnumbered")],
    ["cancellation", "Receipt A/12 cancelled."],
  ] as const)(
    "shows a completed table cancel filing a %s while the bills read has not answered",
    async (filed, said) => {
      const server = billServer(undefined, filed);
      const { el } = await openCancel(server);
      server.getPartyBills.mockImplementationOnce(() => new Promise<PartyBill[]>(() => undefined));
      await typeReason(el, "Wrong table");

      await confirmCancel(el);

      expect(server.cancelOrder).toHaveBeenCalledOnce();
      expect(dialog(el)!.busy).toBe(false);
      expect(doneText(el)).toBe(said);
    },
  );

  it("shows a table cancel refusal while the follow-up bills read has not answered", async () => {
    const server = billServer(async () => {
      throw { code: "bill.payments_received", status: 409 };
    });
    const { el } = await openCancel(server);
    server.getPartyBills.mockImplementationOnce(() => new Promise<PartyBill[]>(() => undefined));
    await typeReason(el, "Wrong table");

    await confirmCancel(el);

    expect(server.cancelOrder).toHaveBeenCalledOnce();
    expect(dialog(el)!.busy).toBe(false);
    expect(bottom(el)).toBe(t("cancel_credit.refused_payments"));
  });

  it("keeps the retry's corrective number when the earlier bills read answers late", async () => {
    let sends = 0;
    const server = billServer(async () => {
      sends++;
      if (sends === 1) throw { code: "working_order.not_placed", status: 409 };
    });
    const { el } = await openCancel(server);
    let answerFirst: (bills: PartyBill[]) => void = () => undefined;
    server.getPartyBills.mockImplementationOnce(
      () => new Promise<PartyBill[]>((resolve) => (answerFirst = resolve)),
    );
    await typeReason(el, "Wrong table");

    await confirmCancel(el);
    expect(dialog(el)!.busy).toBe(false);
    expect(dialog(el)!.refusal).not.toBeNull();

    await confirmCancel(el);
    expect(server.cancelOrder).toHaveBeenCalledTimes(2);
    expect(doneText(el)).toBe(t("cancel_credit.done").replace("{number}", "R/3"));

    answerFirst([tabBill, { ...cancelled, correctives: [] }]);
    await flush(el, 5);

    expect(doneText(el)).toBe(t("cancel_credit.done").replace("{number}", "R/3"));
  });

  it("an earlier operator's cancel answering after a sign-out leaves the next operator's PIN prompt open", async () => {
    let sends = 0;
    let answerFirst: () => void = () => undefined;
    const server = billServer(async () => {
      sends++;
      if (sends === 1) await new Promise<void>((resolve) => (answerFirst = resolve));
      else throw { code: "authorization.not_permitted", status: 403 };
    });
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");
    await confirmCancel(el);
    emit(tableOrder(el)!, "logout");
    const warning = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => warning.open).toBe(true);
    await warning.updateComplete;
    warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => warning.open).toBe(false);
    await flush(el);
    expect(dialog(el)).toBeNull();
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
    await flush(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await pressCancelCredit(el);
    await typeReason(el, "Charged to the wrong table");
    await confirmCancel(el);
    expect(approval(el)).not.toBeNull();

    answerFirst();
    await flush(el, 6);

    expect(server.cancelOrder).toHaveBeenCalledTimes(2);
    expect(approval(el)).not.toBeNull();
    expect(dialog(el)!.done).toBeNull();
  });

  describe("a cancel that gets no answer at all", () => {
    afterEach(() => vi.useRealTimers());

    /** A cancel that never answers, and rejects as `fetch` does once its signal aborts, after
     * `meanwhile` runs. */
    function unanswered(meanwhile: () => void = () => undefined) {
      return vi.fn(
        (_id: string, _reason: string, _override?: unknown, options?: { signal?: AbortSignal }) =>
          new Promise<void>((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () => {
              meanwhile();
              reject(new DOMException("aborted", "AbortError"));
            }),
          ),
      );
    }

    it("is given up at the time limit, the bills are read again, and the operator may try again while the bill still waits", async () => {
      const server = billServer();
      const cancelOrder = unanswered();
      const { el } = await openCancel({ ...server, cancelOrder });
      await typeReason(el, "Wrong table");
      const billReads = server.getPartyBills.mock.calls.length;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await confirmCancel(el);
      expect(dialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(150_000);
      await flush(el, 6);

      expect(cancelOrder).toHaveBeenCalledOnce();
      expect(cancelOrder.mock.calls[0]![3]).toEqual({ signal: expect.any(AbortSignal) });
      expect(server.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
      expect(dialog(el)!.busy).toBe(false);
      expect(bottom(el)).toBe(t("cancel_credit.unconfirmed"));
      expect(
        dialog(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
          "[data-cancel-credit-confirm]",
        )!.disabled,
      ).toBe(false);
    });

    it("is given up at the time limit, and a bill the bills read again show cancelled is shown cancelled", async () => {
      const server = billServer();
      const cancelOrder = unanswered(() => server.cancelBehindTheScenes());
      const { el } = await openCancel({ ...server, cancelOrder });
      await typeReason(el, "Wrong table");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await confirmCancel(el);

      await vi.advanceTimersByTimeAsync(150_000);
      await flush(el, 6);

      expect(cancelOrder).toHaveBeenCalledOnce();
      expect(doneText(el)).toBe(t("cancel_credit.done").replace("{number}", "R/3"));
    });
  });

  it("an accepted table credit clears unload protection before its bill refresh starts", async () => {
    const { el } = await openCancel();
    await typeReason(el, "  Wrong table  ");
    let protectedAtRefresh: boolean | undefined;
    vi.mocked(api.getPartyBills).mockImplementation(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      protectedAtRefresh = event.defaultPrevented;
      return new Promise(() => {});
    });
    await confirmCancel(el);
    expect(protectedAtRefresh).toBe(false);
    expect(vi.mocked(api.cancelOrder).mock.calls).toEqual([
      ["wo-check", "Wrong table", undefined, { signal: expect.any(AbortSignal) }],
    ]);
    expect(doneText(el)).toBe(t("cancel_credit.done_unnumbered"));
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-finished]")!.click();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  });

  for (const action of ["Keep the bill", "Escape"]) {
    it(`table cancel-credit ${action} discards only the local reason and keeps both bills`, async () => {
      const { el } = await openCancel();
      await typeReason(el, "  Wrong table  ");
      if (action === "Escape") {
        dialog(el)!
          .shadowRoot!.querySelector("wt-input")!
          .shadowRoot!.querySelector("input")!
          .focus();
        await userEvent.keyboard("{Escape}");
      } else
        dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-close]")!.click();
      await flush(el);
      const q = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await q.updateComplete;
      expect(q.open).toBe(true);
      expect(api.cancelOrder).not.toHaveBeenCalled();
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await expect.poll(() => q.open).toBe(false);
      expect(dialog(el)!.shadowRoot!.querySelector("wt-input")!.value).toBe("  Wrong table  ");
      dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-close]")!.click();
      await flush(el);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(tableOrder(el)).not.toBeNull();
      expect(tableOrder(el)!.bills).toEqual([tabBill, invoiced]);
      expect(api.cancelOrder).not.toHaveBeenCalled();
      expect(api.listCancelCreditAuthorizers).not.toHaveBeenCalled();
    });
  }

  /** The server's side of the party's only bill: cancelling it opens an empty one in its place and
   * moves the party to revision 4 (`cancelPlacedOrder`). */
  function onlyBillServer() {
    let done = false;
    const cancel = () => {
      done = true;
    };
    return {
      getPartyBills: vi.fn(async () => (done ? [cancelled, tabBill] : [invoiced])),
      getTablesState: vi.fn(async () => [
        seated({}, { openingBillId: "wo-check", revision: done ? 4 : 3 }),
        table7,
        table9,
      ]),
      cancelOrder: vi.fn(async () => {
        cancel();
        return { filed: "corrective" as const };
      }),
      createPartyBill: vi.fn().mockResolvedValue({ billId: "wo-new", revision: 5 }),
    };
  }

  it("the next command after cancelling the party's only bill carries the revision the cancel moved the party to", async () => {
    const server = onlyBillServer();
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");
    await confirmCancel(el);
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-finished]")!.click();
    await flush(el);

    emit(tableOrder(el)!, "new-bill", {});
    await flush(el, 6);

    expect(server.createPartyBill.mock.calls).toEqual([["v1", 4]]);
  });

  it("a sign-out while the floor is read again after a cancel reads no bills after it", async () => {
    const server = onlyBillServer();
    const { el } = await openCancel(server);
    await typeReason(el, "Wrong table");
    const read = held();
    server.getTablesState.mockImplementation(read.call as () => Promise<TableState[]>);
    await confirmCancel(el);
    expect(read.call).toHaveBeenCalledOnce();
    const billReads = server.getPartyBills.mock.calls.length;
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();

    read.answer.settle([table4, table7, table9]);
    await flush(el, 6);

    expect(server.getPartyBills).toHaveBeenCalledTimes(billReads);
  });

  it("names the receipt cancelled when the server answers that it filed a cancellation", async () => {
    const server = billServer(undefined, "cancellation");
    const { el } = await openCancel(server);
    await typeReason(el, "Nobody came");

    await confirmCancel(el);

    expect(doneText(el)).toBe("Receipt A/12 cancelled.");
    expect(offered(el)).toBeNull();
  });

  it.each([
    ["sale.void", "listUnpaidDepartureAuthorizers", "listCancelCreditAuthorizers"],
    ["sale.rectify", "listCancelCreditAuthorizers", "listUnpaidDepartureAuthorizers"],
  ] as const)(
    "refused for %s, asks those who hold that permission for their PIN",
    async (permission, asked, notAsked) => {
      let refuse = true;
      const server = billServer(async () => {
        if (refuse) {
          refuse = false;
          throw { code: "authorization.not_permitted", status: 403, permission };
        }
      });
      const { el } = await openCancel({
        ...server,
        listUnpaidDepartureAuthorizers: vi
          .fn()
          .mockResolvedValue([{ personId: "void-1", displayName: "Ana" }]),
        listCancelCreditAuthorizers: vi
          .fn()
          .mockResolvedValue([{ personId: "rect-1", displayName: "Luis" }]),
      });
      await typeReason(el, "Nobody came");

      await confirmCancel(el);

      expect(api[asked]).toHaveBeenCalledOnce();
      expect(api[notAsked]).not.toHaveBeenCalled();
      expect(approval(el)!.authorizers).toEqual(
        permission === "sale.void"
          ? [{ personId: "void-1", displayName: "Ana" }]
          : [{ personId: "rect-1", displayName: "Luis" }],
      );
    },
  );

  it("lists the dishes served and keeps the confirm quiet until the window is opened again", async () => {
    const server = billServer(async () => {
      throw {
        code: "bill.served_dishes",
        status: 409,
        workingOrderId: "wo-check",
        dishes: [{ lineId: "l-1", dishName: "Steak", quantity: "2" }],
      };
    });
    const { el } = await openCancel(server);
    await typeReason(el, "Nobody came");

    await confirmCancel(el);

    const shown = dialog(el)!.shadowRoot!;
    expect(
      [...shown.querySelectorAll("[data-served-dish]")].map((li) => li.textContent!.trim()),
    ).toEqual(["2 × Steak"]);
    expect(shown.querySelector("[data-split-mark-served]")).toBeNull();
    const confirm = () =>
      dialog(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        "[data-cancel-credit-confirm]",
      )!;
    expect(confirm().disabled).toBe(true);
    await typeReason(el, "Nobody came at all");
    expect(confirm().disabled).toBe(true);

    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-close]")!.click();
    await flush(el);
    const ask = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await ask.updateComplete;
    expect(ask.open).toBe(true);
    ask.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => dialog(el)).toBeNull();
    await pressCancelCredit(el);
    await typeReason(el, "Nobody came");
    expect(dialog(el)!.shadowRoot!.querySelector("[data-served-dish]")).toBeNull();
    expect(confirm().disabled).toBe(false);
  });

  it("Cancel closes the dialog and sends nothing", async () => {
    const { el } = await openCancel();

    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-close]")!.click();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(api.cancelOrder).not.toHaveBeenCalled();
  });
});

describe("till-app: reopening a printed bill", () => {
  const invoiced: PartyBill = {
    ...checkBill,
    status: "placed",
    receiptAvailable: true,
    invoiceNumber: "A/12",
    correctives: [],
  };
  const cancelled: PartyBill = {
    ...invoiced,
    status: "abandoned",
    outstanding: "0.00",
    correctives: ["R/3"],
  };
  const reopened: PartyBill = {
    ...checkBill,
    workingOrderId: "wo-split",
    billNumber: 3,
    reopenedFrom: "wo-check",
  };
  /** A bill that opened at the table some other way than by reopening the printed one. */
  const unrelated: PartyBill = { ...checkBill, workingOrderId: "wo-new", billNumber: 3 };
  const unserved = [
    { lineId: "l-1", dishName: "Steak", quantity: "1", released: true },
    { lineId: "l-2", dishName: "Tarta", quantity: "1", released: false },
  ];
  const dialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillCancelCreditDialog>("till-cancel-credit-dialog");
  const bottom = (el: TillApp) =>
    dialog(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
      .error;
  const doneText = (el: TillApp) =>
    dialog(el)!
      .shadowRoot!.querySelector("[data-cancel-credit-done]")
      ?.textContent?.replace(/\s+/g, " ")
      .trim() ?? null;

  const SPLIT_DONE =
    "Receipt cancelled and the bill reopened. Move each guest's dishes to their own bill, then print each one.";
  const ALREADY_CANCELLED = "This bill's receipt was already cancelled on another device.";

  /** The server's side: `splitAfterPrint` cancels the bill and opens `wo-split`, unless it rejects. */
  function billServer(
    refuse: () => Promise<void> = async () => {},
    first: PartyBill[] = [tabBill, invoiced],
  ) {
    let bills: PartyBill[] = first;
    return {
      getPartyBills: vi.fn(async () => bills),
      splitAfterPrint: vi.fn(async () => {
        await refuse();
        bills = [tabBill, cancelled, reopened];
        return { billId: "wo-split", correctiveNumber: "R/3" };
      }),
      splitBehindTheScenes: () => {
        bills = [tabBill, cancelled, reopened];
      },
      /** A reopen that stopped dishes landed: its new bill holds less than the printed one. */
      stoppedBehindTheScenes: () => {
        bills = [tabBill, cancelled, { ...reopened, total: "18.00", outstanding: "18.00" }];
      },
      /** A reopen that stopped every charged dish landed: its new bill holds nothing to pay. */
      stoppedToNothingBehindTheScenes: () => {
        bills = [tabBill, cancelled, { ...reopened, total: "0.00", outstanding: "0.00" }];
      },
      /** Nothing was served on another till, and another bill opened at the table since. */
      cancelledElsewhereThenNewBill: (total = "18.00") => {
        bills = [tabBill, cancelled, { ...unrelated, total, outstanding: total }];
      },
      /** Nothing was served on another till: the bill is cancelled and no new bill opens. */
      cancelledElsewhere: () => {
        bills = [tabBill, cancelled];
      },
      /** Nothing was served on another till for the party's only bill in use: the server opens it a
       * fresh empty bill (`ensureFamilyBill`). */
      cancelledElsewhereLeavingEmptyBill: () => {
        bills = [cancelled, { ...unrelated, total: "0.00", outstanding: "0.00" }];
      },
    };
  }

  async function openSplit(overrides: Record<string, unknown> = {}, handsOver = true) {
    const mounted = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, ...(handsOver ? ["hand-over-orders"] : [])],
      }),
      listCancelCreditAuthorizers: vi
        .fn()
        .mockResolvedValue([{ personId: "sup-1", displayName: "Luis" }]),
      ...billServer(),
      ...overrides,
    });
    await openPartyTable(mounted.el);
    const order = tableOrder(mounted.el)!;
    if (order.orderId !== "wo-check") await switchToBill(order, "wo-check");
    await flush(mounted.el);
    order
      .shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-split-after-print]")!
      .click();
    await flush(mounted.el);
    return mounted;
  }

  async function confirmSplit(el: TillApp): Promise<void> {
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
    await flush(el, 8);
  }

  it("opens in split mode, splits, says the receipt is cancelled and opens the new bill", async () => {
    const server = billServer();
    const cancelOrder = vi.fn();
    const { el } = await openSplit({ ...server, cancelOrder });

    expect(dialog(el)!.mode).toBe("split");
    expect(dialog(el)!.invoiceNumber).toBe("A/12");
    expect(server.splitAfterPrint).not.toHaveBeenCalled();
    await confirmSplit(el);

    expect(server.splitAfterPrint.mock.calls).toEqual([
      ["wo-check", { signal: expect.any(AbortSignal) }],
    ]);
    expect(doneText(el)).toBe(SPLIT_DONE);
    await expect.poll(() => tableOrder(el)!.orderId).toBe("wo-split");
    expect(cancelOrder).not.toHaveBeenCalled();
  });

  /** The floor beside {@link billServer}'s bills: reopening moves the party to revision 4. */
  function floorOf(server: ReturnType<typeof billServer>) {
    return vi.fn(async () => [
      seated({}, { revision: server.splitAfterPrint.mock.calls.length === 0 ? 3 : 4 }),
      table7,
      table9,
    ]);
  }

  it("the next command after a reopen carries the revision the reopen moved the party to", async () => {
    const server = billServer();
    const moveDishes = vi.fn().mockResolvedValue({ billId: "wo-third" });
    drafts.bills.add("wo-split");
    const { el } = await openSplit({ ...server, getTablesState: floorOf(server), moveDishes });
    await confirmSplit(el);
    await expect.poll(() => tableOrder(el)!.orderId).toBe("wo-split");
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-finished]")!.click();
    await flush(el, 6);

    emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el, 6);

    expect(moveDishes.mock.calls).toEqual([
      [
        "wo-split",
        ["line-1"],
        null,
        expect.objectContaining({ partyId: "v1", expectedPartyRevision: 4 }),
      ],
    ]);
    expect(banner(el)).toBeNull();
  });

  it("a sign-out while the floor is read again after a reopen reads no bills after it", async () => {
    const server = billServer();
    const getTablesState = floorOf(server);
    const { el } = await openSplit({ ...server, getTablesState });
    const read = held();
    getTablesState.mockImplementation(read.call as () => Promise<TableState[]>);
    await confirmSplit(el);
    expect(tableOrder(el)!.orderId).toBe("wo-split");
    expect(read.call).toHaveBeenCalledTimes(2);
    const billReads = server.getPartyBills.mock.calls.length;
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();

    read.answer.settle([table4, table7, table9]);
    await flush(el, 6);

    expect(server.getPartyBills).toHaveBeenCalledTimes(billReads);
  });

  it("splits a part-paid bill, saying of it only what it says of any other", async () => {
    const partPaid: PartyBill = {
      ...invoiced,
      total: "30.00",
      outstanding: "20.00",
      hasPayments: true,
    };
    const server = billServer(async () => {}, [tabBill, partPaid]);
    const { el } = await openSplit(server);

    expect(
      dialog(el)!
        .shadowRoot!.querySelector("[data-cancel-credit-scope]")!
        .textContent!.replace(/\s+/g, " ")
        .trim(),
    ).toBe("This cancels the existing receipt and reopens the bill.");
    await confirmSplit(el);

    expect(server.splitAfterPrint.mock.calls).toEqual([
      ["wo-check", { signal: expect.any(AbortSignal) }],
    ]);
    expect(doneText(el)).toBe(SPLIT_DONE);
    await expect.poll(() => tableOrder(el)!.orderId).toBe("wo-split");
  });

  it("when the split got no answer and the bills read again show a new bill, says it split", async () => {
    const server = billServer();
    server.splitAfterPrint.mockImplementationOnce(async () => {
      server.splitBehindTheScenes();
      throw new TypeError("Failed to fetch");
    });
    const { el } = await openSplit(server);

    await confirmSplit(el);

    expect(server.splitAfterPrint).toHaveBeenCalledOnce();
    expect(doneText(el)).toBe(SPLIT_DONE);
  });

  it("a second press refused as no longer waiting, once the first split that got no answer has landed, says it split", async () => {
    const server = billServer();
    server.splitAfterPrint.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    server.splitAfterPrint.mockImplementationOnce(async () => {
      throw { code: "working_order.not_placed", status: 409 };
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);
    expect(bottom(el)).toBe(t("split.unconfirmed"));

    server.splitBehindTheScenes();
    await confirmSplit(el);

    expect(server.splitAfterPrint).toHaveBeenCalledTimes(2);
    expect(doneText(el)).toBe(SPLIT_DONE);
  });

  it("a split refused as no longer waiting, because the bill was cancelled and credited elsewhere, does not say it split", async () => {
    const server = billServer();
    server.splitAfterPrint.mockImplementationOnce(async () => {
      server.cancelledElsewhere();
      throw { code: "working_order.not_placed", status: 409 };
    });
    const { el } = await openSplit(server);

    await confirmSplit(el);

    expect(doneText(el)).not.toContain("Move each guest");
    expect(doneText(el)).toBe(ALREADY_CANCELLED);
    expect(tableOrder(el)!.orderId).not.toBe("wo-split");
  });

  it("a split refused as no longer waiting, because the party's only bill was cancelled and credited elsewhere and an empty bill opened in its place, does not say it split", async () => {
    const server = billServer(async () => {}, [invoiced]);
    server.splitAfterPrint.mockImplementationOnce(async () => {
      server.cancelledElsewhereLeavingEmptyBill();
      throw { code: "working_order.not_placed", status: 409 };
    });
    const { el } = await openSplit(server);

    await confirmSplit(el);

    expect(doneText(el)).toBe(ALREADY_CANCELLED);
  });

  it("a split refused as not permitted opens no PIN prompt", async () => {
    const listCancelCreditAuthorizers = vi.fn().mockResolvedValue([]);
    const server = billServer(async () => {
      throw { code: "authorization.not_permitted", status: 403 };
    });
    const { el } = await openSplit({ ...server, listCancelCreditAuthorizers });
    await confirmSplit(el);

    expect(bottom(el)).not.toBe("");
    expect(dialog(el)!.busy).toBe(false);
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(listCancelCreditAuthorizers).not.toHaveBeenCalled();
    expect(server.splitAfterPrint).toHaveBeenCalledOnce();
  });

  it("lists the dishes not marked served, and Mark served serves them and splits again", async () => {
    let refused = false;
    const server = billServer(async () => {
      if (!refused) {
        refused = true;
        throw {
          code: "bill.unserved_dishes",
          status: 409,
          workingOrderId: "wo-check",
          dishes: unserved,
        };
      }
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);

    expect(dialog(el)!.refusal?.dishes).toEqual(unserved);
    expect(dialog(el)!.canMarkServed).toBe(true);
    emit(dialog(el)!, "split-mark-served", { items: [{ lineId: "l-1", quantity: "1" }] });
    await flush(el, 8);

    expect(api.markServed).toHaveBeenCalledWith("v1", [{ lineId: "l-1", quantity: "1" }], {
      submissionId: expect.any(String),
      expectedPartyRevision: expect.any(Number),
    });
    expect(server.splitAfterPrint).toHaveBeenCalledTimes(2);
    expect(doneText(el)).toBe(SPLIT_DONE);
  });

  it("on a device that does not hand orders over, offers no Mark served and says where to mark them", async () => {
    const server = billServer(async () => {
      throw {
        code: "bill.unserved_dishes",
        status: 409,
        workingOrderId: "wo-check",
        dishes: unserved,
      };
    });
    const { el } = await openSplit(server, false);
    await confirmSplit(el);

    expect(dialog(el)!.refusal?.dishes).toEqual(unserved);
    expect(dialog(el)!.canMarkServed).toBe(false);
    const box = dialog(el)!.shadowRoot!.querySelector("[data-split-unserved]")!;
    expect(box.textContent).toContain(t("split.unserved_no_mark"));
    expect(box.querySelector("[data-split-mark-served]")).toBeNull();
  });

  it("says Mark served's refusal and splits nothing more", async () => {
    const server = billServer(async () => {
      throw {
        code: "bill.unserved_dishes",
        status: 409,
        workingOrderId: "wo-check",
        dishes: unserved,
      };
    });
    const { el } = await openSplit({
      ...server,
      markServed: vi.fn().mockRejectedValue({ code: "group.line_held", status: 409 }),
    });
    await confirmSplit(el);

    emit(dialog(el)!, "split-mark-served", { items: [{ lineId: "l-1", quantity: "1" }] });
    await flush(el, 8);

    expect(server.splitAfterPrint).toHaveBeenCalledOnce();
    expect(bottom(el)).toBe(codeMessage("group.line_held"));
  });

  /** The first reopen refused for `unserved`, saying whether they can be stopped; later ones
   * answer as `then` does. */
  function unservedServer(canStop: boolean, then: () => Promise<void> = async () => {}) {
    let refused = false;
    return billServer(async () => {
      if (refused) return then();
      refused = true;
      throw {
        code: "bill.unserved_dishes",
        status: 409,
        workingOrderId: "wo-check",
        dishes: unserved,
        canStop,
      };
    });
  }
  const stopButton = (el: TillApp) =>
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-split-stop-unserved]");

  it("Stop these dishes and reopen sends the reopen once more with the dishes stopped, and reopens", async () => {
    const server = unservedServer(true);
    const { el } = await openSplit(server);
    await confirmSplit(el);

    expect(dialog(el)!.refusal).toMatchObject({ dishes: unserved, canStop: true });
    expect(dialog(el)!.shadowRoot!.querySelector("[data-split-mark-served]")).not.toBeNull();
    stopButton(el)!.click();
    await flush(el, 8);

    expect(server.splitAfterPrint.mock.calls).toEqual([
      ["wo-check", { signal: expect.any(AbortSignal) }],
      ["wo-check", { signal: expect.any(AbortSignal), stopUnserved: true }],
    ]);
    expect(api.markServed).not.toHaveBeenCalled();
    expect(doneText(el)).toBe(SPLIT_DONE);
    await expect.poll(() => tableOrder(el)!.orderId).toBe("wo-split");
  });

  it("Stop these dishes and reopen refused below a payment with its own receipt keeps the dishes and their buttons, saying why", async () => {
    const server = unservedServer(true, async () => {
      throw {
        code: "bill.below_advances",
        status: 409,
        workingOrderId: "wo-check",
        advances: "10.00",
        excess: "4.00",
      };
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);
    stopButton(el)!.click();
    await flush(el, 8);

    expect(server.splitAfterPrint).toHaveBeenCalledTimes(2);
    const box = dialog(el)!.shadowRoot!.querySelector("[data-split-unserved]");
    expect(box).not.toBeNull();
    expect([...box!.querySelectorAll("[data-unserved-dish]")]).toHaveLength(unserved.length);
    const markServed = box!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-split-mark-served]",
    );
    expect(markServed!.disabled).toBe(false);
    expect((stopButton(el) as HTMLElement & { disabled: boolean }).disabled).toBe(false);
    expect(bottom(el)).toBe(codeMessage("bill.below_advances"));
    expect(bottom(el)).not.toBe(codeMessage("some.unmapped_code"));
  });

  it("Stop these dishes and reopen refused because an amount off would be cut down keeps the dishes and their buttons, naming the discount", async () => {
    const server = unservedServer(true, async () => {
      throw {
        code: "adjustment.no_longer_applies",
        status: 409,
        workingOrderId: "wo-split",
        discounts: [
          {
            discountId: "d-1",
            why: "cut_down",
            on: { kind: "dish", targetName: "Steak" },
            action: "discount_amount",
            percentBp: null,
            amount: "5.00",
          },
        ],
      };
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);
    stopButton(el)!.click();
    await flush(el, 8);

    expect(server.splitAfterPrint).toHaveBeenCalledTimes(2);
    const box = dialog(el)!.shadowRoot!.querySelector("[data-split-unserved]");
    expect(box).not.toBeNull();
    expect([...box!.querySelectorAll("[data-unserved-dish]")]).toHaveLength(unserved.length);
    const markServed = box!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-split-mark-served]",
    );
    expect(markServed!.disabled).toBe(false);
    expect((stopButton(el) as HTMLElement & { disabled: boolean }).disabled).toBe(false);
    expect(bottom(el)).toBe("The €5.00 off the Steak is more than the dish costs.");
  });

  it("when Stop these dishes and reopen got no answer and a smaller new bill appeared, says it reopened", async () => {
    const server = unservedServer(true, async () => {
      server.stoppedBehindTheScenes();
      throw new TypeError("Failed to fetch");
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);
    stopButton(el)!.click();
    await flush(el, 8);

    expect(server.splitAfterPrint).toHaveBeenCalledTimes(2);
    expect(doneText(el)).toBe(SPLIT_DONE);
  });

  it("a Stop these dishes and reopen that got no answer does not take an empty new bill for its own", async () => {
    const server = unservedServer(true, async () => {
      server.cancelledElsewhereLeavingEmptyBill();
      throw new TypeError("Failed to fetch");
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);
    stopButton(el)!.click();
    await flush(el, 8);

    expect(doneText(el)).toBe(ALREADY_CANCELLED);
  });

  it("a reopen without the stop that got no answer does not take an unrelated new bill at the printed total for its own", async () => {
    const server = billServer();
    server.splitAfterPrint.mockImplementationOnce(async () => {
      server.cancelledElsewhereThenNewBill(checkBill.total);
      throw new TypeError("Failed to fetch");
    });
    const { el } = await openSplit(server);

    await confirmSplit(el);

    expect(doneText(el)).toBe(ALREADY_CANCELLED);
  });

  it("a Stop these dishes and reopen that got no answer does not take an unrelated new bill for its own", async () => {
    const server = unservedServer(true, async () => {
      server.cancelledElsewhereThenNewBill();
      throw new TypeError("Failed to fetch");
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);
    stopButton(el)!.click();
    await flush(el, 8);

    expect(doneText(el)).toBe(ALREADY_CANCELLED);
  });

  it("when Stop these dishes and reopen got no answer and its new bill holds nothing to pay, says it reopened", async () => {
    const server = unservedServer(true, async () => {
      server.stoppedToNothingBehindTheScenes();
      throw new TypeError("Failed to fetch");
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);
    stopButton(el)!.click();
    await flush(el, 8);

    expect(doneText(el)).toBe(SPLIT_DONE);
  });

  it("a refusal of Stop these dishes and reopen is said as a reopen's is", async () => {
    const server = unservedServer(true, async () => {
      throw { code: "bill.left_unpaid", status: 409, workingOrderId: "wo-check" };
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);
    stopButton(el)!.click();
    await flush(el, 8);

    expect(server.splitAfterPrint).toHaveBeenCalledTimes(2);
    expect(bottom(el)).toBe(t("split.refused_left_unpaid"));
    expect(doneText(el)).toBeNull();
    expect(tableOrder(el)!.orderId).toBe("wo-check");
  });

  it("when nothing was served, offers no Stop these dishes and reopen", async () => {
    const server = unservedServer(false);
    const { el } = await openSplit(server);
    await confirmSplit(el);

    expect(dialog(el)!.refusal).toMatchObject({ dishes: unserved, canStop: false });
    expect(dialog(el)!.shadowRoot!.querySelector("[data-split-unserved]")).not.toBeNull();
    expect(stopButton(el)).toBeNull();
  });

  it.each([
    ["bill.left_unpaid", "split.refused_left_unpaid"],
    ["bill.not_at_table", "split.refused_not_at_table"],
    ["bill.not_issued", "split.refused_not_issued"],
  ] as const)("keeps the dialog open with %s's sentence", async (code, key) => {
    const server = billServer(async () => {
      throw { code, status: 409, workingOrderId: "wo-check" };
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);

    expect(bottom(el)).toBe(t(key));
    expect(doneText(el)).toBeNull();
    expect(tableOrder(el)!.orderId).toBe("wo-check");
  });
});

describe("till-app: Finish table confirms paid unserved dishes", () => {
  type Dish = import("./api/finish-table-types.js").UnservedDish;
  type Consent = import("./api/line-cancel-types.js").CancellationRead;
  type FinishDialog = HTMLElementTagNameMap["till-finish-table-dialog"];
  const cash = {
    tenderId: "cash-1",
    method: "cash",
    manual: false,
    last4: null,
    appliedRemaining: "30.00",
    tipRemaining: "2.00",
    pendingRefundId: null,
  };
  function dish(lineId = "line-1", billId = "wo-4"): Dish {
    return {
      billId,
      billRevision: 0,
      lineId,
      name: lineId === "line-1" ? "Flan" : "Water",
      quantity: "1.000",
      context: {
        billStatus: "settled",
        stage: "not_started",
        components: [
          {
            id: `ticket-${lineId}`,
            lineId,
            state: "queued",
            firedAt: null,
            requestedAt: null,
            stationId: "station-1",
            quantity: "2.000",
            kitchenQuantity: "2.000",
            servedQuantity: "1.000",
            cancelledQuantity: "0.000",
          },
        ],
      },
    };
  }
  function consent(row = dish()): Consent {
    return {
      billId: row.billId,
      billRevision: row.billRevision,
      revision: 3,
      context: structuredClone(row.context),
      saleId: `sale-${row.billId}`,
      refundValue: { quantity: "2.000", gross: "11.00" },
    };
  }
  const refusal = (rows = [dish()]) => ({
    code: "party.unserved_dishes",
    partyId: "v1",
    dishes: rows,
  });
  const finishDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<FinishDialog>("till-finish-table-dialog");
  const approval = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>("[data-finish-approval]");
  async function mountFinish(overrides: Record<string, unknown> = {}, smallScreen = false) {
    return mountApp(
      {
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal())
          .mockResolvedValue({ state: "closed" }),
        getPartyBills: vi.fn(async (partyId: string) =>
          partyId === "v7"
            ? [{ ...tabBill, partyId, workingOrderId: "wo-7" }]
            : [tabBill, checkBill].map((row) => ({
                ...row,
                status: "settled",
                outstanding: "0.00",
                hasPayments: true,
              })),
        ),
        getCancellation: vi.fn(async (_party: string, lineId: string) =>
          consent(dish(lineId, lineId === "line-1" ? "wo-4" : "wo-check")),
        ),
        getRefundableTenders: vi.fn().mockResolvedValue([cash]),
        getTransactionReceipt: vi.fn().mockResolvedValue(saleResult),
        listRefundAuthorizers: vi
          .fn()
          .mockResolvedValue([{ personId: "m1", displayName: "Marta" }]),
        refundTransaction: vi.fn(),
        readGiveBack: vi.fn(async (saleId: string) =>
          finishView([[`dish-${saleId}`, "5.50", [saleId === "sale-wo-4" ? "adj-1" : "adj-2"]]]),
        ),
        previewGiveBack: vi.fn(async (_saleId: string, request: GiveBackRequest) =>
          previewFor(request),
        ),
        giveBack: vi.fn(async (_saleId: string, body: GiveBackWrite) => completedFor(body)),
        listApprovers: vi.fn().mockResolvedValue([{ personId: "m1", displayName: "Marta" }]),
        ...overrides,
      },
      { smallScreen },
    );
  }
  /** A receipt as Give money back reads it: each `[line, owed]` a dish cancelled at Finish table. */
  function finishView(owed: [string, string, string[]][]): GiveBackView {
    return {
      lines: owed.map(([id, money, cancelIds]) => ({
        id,
        descriptions: { en: id },
        quantity: "1.000",
        gross: money,
        left: money,
        cancelled: { quantity: "1.000", owed: money, back: "0.00", waiting: "0.00" },
        cancelIds,
        partOf: null,
        givenFree: false,
        available: true,
        reason: null,
      })),
      ways: [
        {
          way: "cash",
          last4: null,
          manual: false,
          moneyLeft: "30.00",
          extraLeft: "0.00",
          pending: false,
          allowedHere: true,
          reason: null,
        },
      ],
      underWay: null,
      choices: {
        dishes: { available: true, reason: null },
        goodwill: { available: true, reason: null },
        extra: { available: true, reason: null },
      },
    };
  }
  const giving = (el: TillApp) => el.shadowRoot!.querySelector("till-give-back-dialog");
  async function openFinish(el: TillApp) {
    emit(await openPartyTable(el), "finish-table");
    await flush(el, 8);
    return finishDialog(el);
  }
  async function choose(el: TillApp, refund = false) {
    const dialog = finishDialog(el)!;
    expect(dialog).not.toBeNull();
    await dialog.updateComplete;
    emit(dialog.shadowRoot!.querySelector('wt-combobox[name="reason"]')!, "wt-change", {
      value: "r-cancel",
    });
    await dialog.updateComplete;
    if (!refund)
      for (const input of dialog.shadowRoot!.querySelectorAll<HTMLInputElement>(
        'input[name="refund"]',
      )) {
        if (input.checked) await userEvent.click(input);
      }
    await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
    await flush(el, 8);
  }

  it("opens the unserved-dish resolution when Finish table is picked from Floor", async () => {
    await pageAt(390, 844);
    try {
      const formFactor = "pos";
      const { el } = await mountFinish(
        {
          getTill: vi
            .fn()
            .mockResolvedValue({ ...till, formFactor, capabilities: ["take-orders"] }),
          getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "phone", formFactor }),
          getTablesState: vi.fn().mockResolvedValue([
            seated({
              signals: [{ kind: "bill_requested", requestedAt: "2026-11-01T12:00:00Z" }],
            }),
          ]),
        },
        true,
      );
      const screen = await toFloor(el);
      const row = () => screen.shadowRoot!.querySelector(".floor-job-open");
      await vi.waitFor(() => expect(row()).not.toBeNull());
      row()!.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }),
      );
      await page.getByRole("button", { name: "Finish table", exact: true }).click();
      await vi.waitFor(() => expect(finishDialog(el)?.dishes).toEqual([dish()]));
      expect(api.finishTable).toHaveBeenCalledOnce();
    } finally {
      await resetPage();
    }
  });

  it("sends Finish table once when the same table is reopened before the answer", async () => {
    const pending = held();
    const finishTable = vi
      .fn()
      .mockImplementationOnce(() => pending.call())
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountFinish({ finishTable });
    try {
      const order = await openPartyTable(el);
      emit(order, "finish-table");
      await vi.waitFor(() => expect(finishTable).toHaveBeenCalledOnce());
      emit(order, "open-table", { tableId: "t7", seated: true });
      await vi.waitFor(() => expect(tableOrder(el)?.party?.id).toBe("v7"));
      emit(tableOrder(el)!, "open-table", { tableId: "t4", seated: true });
      await vi.waitFor(() => expect(tableOrder(el)?.party?.id).toBe("v1"));
      emit(tableOrder(el)!, "finish-table");
      await flush(el, 8);
      expect(finishTable).toHaveBeenCalledOnce();
    } finally {
      pending.answer.settle({ state: "closed" });
      await flush(el);
    }
  });

  it("opens the paid-food dialog with the authoritative filed remainder and no guessed reason", async () => {
    const { el } = await mountFinish();
    const dialog = await openFinish(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.dishes).toEqual([dish()]);
    expect(dialog!.refunds).toEqual({ "line-1": "5.50" });
    expect(dialog!.defaultReasonId).toBe("");
    expect(dialog!.reasons?.map((row) => row.id)).toEqual(["r-cancel"]);
    expect(api.getCancellation).toHaveBeenCalledWith(
      "v1",
      "line-1",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(api.getRefundableTenders).toHaveBeenCalledWith(
      "sale-wo-4",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(api.finishTable).toHaveBeenCalledOnce();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("cancels the complete observed set and closes with every family editing observation", async () => {
    const { el } = await mountFinish();
    await openFinish(el);
    await choose(el);
    expect(api.finishTable).toHaveBeenCalledTimes(2);
    const call = vi.mocked(api.finishTable).mock.calls[1]!;
    expect(call.slice(0, 3)).toEqual(["v1", 3, closingEdits]);
    expect(call[3]).toEqual({
      submissionId: expect.any(String),
      cancellations: [
        {
          lineId: "line-1",
          quantity: "1.000",
          expectedBillRevision: 0,
          expectedContext: dish().context,
          reasonId: "r-cancel",
        },
      ],
    });
    expect(call[4]).toEqual({ signal: expect.any(AbortSignal) });
    expect(finishDialog(el)).toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it.each(["none", "pending", "tip-only"])(
    "shows no Refund tick for %s principal on this device",
    async (kind) => {
      const { el } = await mountFinish(
        kind === "none"
          ? {
              getTill: vi.fn().mockResolvedValue(till),
            }
          : {
              getRefundableTenders: vi.fn().mockResolvedValue([
                {
                  ...cash,
                  ...(kind === "pending"
                    ? { pendingRefundId: "pending" }
                    : { appliedRemaining: "0.00" }),
                },
              ]),
            },
      );
      const dialog = await openFinish(el);
      expect(dialog).not.toBeNull();
      expect(dialog!.refunds).toEqual({});
      expect(dialog!.shadowRoot!.querySelector('input[name="refund"]')).toBeNull();
      expect(dialog!.refundAtTill).toBe(kind === "none");
      await choose(el);
      expect(
        (vi.mocked(api.finishTable).mock.calls[1]![3] as FinishTableResolution).cancellations[0],
      ).not.toHaveProperty("refundHandoff");
      expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
    },
  );

  it.each(["getCancellation", "getRefundableTenders"])(
    "retries a failed %s rather than assuming no refund",
    async (method) => {
      const read = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(method === "getCancellation" ? consent() : [cash]);
      const { el } = await mountFinish({
        [method]: read,
        finishTable: vi.fn().mockRejectedValue(refusal()),
      });
      await openFinish(el);
      expect(finishDialog(el)).toBeNull();
      expect(banner(el)).not.toBeNull();
      emit(tableOrder(el)!, "finish-table");
      await flush(el, 8);
      expect(finishDialog(el)).not.toBeNull();
      expect(finishDialog(el)!.refunds).toEqual({ "line-1": "5.50" });
    },
  );

  it("retains a failed reason read and retries it in the dialog", async () => {
    const reasons = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue([]);
    const { el } = await mountFinish({ listAdjustmentReasons: reasons });
    const dialog = await openFinish(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.reasons).toBeNull();
    expect(dialog!.refusal).toBe(t("adjust.reasons_error"));
    emit(dialog!, "finish-table-reasons");
    await flush(el);
    expect(finishDialog(el)!.reasons).toEqual([]);
    expect(finishDialog(el)!.refusal).toBe("");
  });

  it.each([
    ["starts Finish table's reason on Not served", true],
    ["starts it empty when no reason is marked", false],
  ])("%s", async (_name, marked) => {
    const notServed = {
      ...cancelReason,
      id: "r-not-served",
      name: "Never reached the table",
      startsFinishTable: marked,
    };
    const pending = held();
    const { el } = await mountFinish({ listAdjustmentReasons: pending.call });
    const dialog = await openFinish(el);
    expect(dialog!.reasons).toBeNull();
    pending.answer.settle([{ ...cancelReason, startsFinishTable: false }, notServed]);
    await flush(el, 6);
    const opened = finishDialog(el)!;
    await opened.updateComplete;
    const expected = marked ? "r-not-served" : "";
    expect(opened.defaultReasonId).toBe(expected);
    expect(opened.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="reason"]')!.value).toBe(
      expected,
    );
  });

  it.each(["getCancellation", "getRefundableTenders", "listAdjustmentReasons"])(
    "drops late %s answers after API replacement",
    async (method) => {
      const pending = held();
      const { el } = await mountFinish({ [method]: pending.call });
      await openFinish(el);
      el.api = stubApi();
      await flush(el);
      pending.answer.settle(
        method === "getCancellation" ? consent() : method === "getRefundableTenders" ? [cash] : [],
      );
      await flush(el, 6);
      expect(finishDialog(el)).toBeNull();
      expect(approval(el)).toBeNull();
      expect(banner(el)).toBeNull();
    },
  );

  it("keeps the finish action single while the first dish is being read", async () => {
    const pending = held();
    const { el } = await mountFinish({ getCancellation: pending.call });
    await openFinish(el);
    emit(tableOrder(el)!, "finish-table");
    await flush(el);
    expect(api.finishTable).toHaveBeenCalledOnce();
    pending.answer.settle(consent());
    await flush(el, 6);
    expect(finishDialog(el)).not.toBeNull();
  });

  it("opens the independent public refund only after the table closes", async () => {
    const pending = held();
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockImplementation(() => pending.call());
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    await choose(el, true);
    expect(tableOrder(el)).not.toBeNull();
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    pending.answer.settle({ state: "closed" });
    await flush(el, 10);
    expect(tableOrder(el)).toBeNull();
    expect(api.getTransactionReceipt).toHaveBeenCalledWith(
      "sale-wo-4",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(giving(el)).not.toBeNull();
    expect(giving(el)!.saleId).toBe("sale-wo-4");
    expect(giving(el)!.fill).toEqual({ cancellationIds: [], reasonId: "r-cancel" });
    expect(vi.mocked(api.giveBack)).not.toHaveBeenCalled();
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it("asks refund approval from the main action and keeps a wrong PIN retryable without storing it", async () => {
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockRejectedValueOnce({ code: "pin.invalid" })
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    await choose(el, true);
    expect(approval(el)?.authorizers).toEqual([{ personId: "m1", displayName: "Marta" }]);
    expect(approval(el)?.shadowRoot!.querySelector("wt-dialog")!.heading).toBe("Approval needed");
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    const first = finish.mock.calls[1]![3];
    expect(first.cancellations[0].refundHandoff).toBe(true);
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "1111" });
    await flush(el, 8);
    expect(approval(el)?.error).toEqual({ code: "pin.invalid", personId: "m1" });
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
    await flush(el, 10);
    expect(finish.mock.calls[3]![3]).toEqual({
      ...first,
      approver: { personId: "m1", pin: "7777" },
    });
    expect(giving(el)).not.toBeNull();
    for (const storage of [localStorage, sessionStorage])
      for (const key of Object.keys(storage)) expect(storage.getItem(key)).not.toContain("7777");
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it("keeps the chosen fields when approval is cancelled", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    await openFinish(el);
    await choose(el, true);
    expect(approval(el)).not.toBeNull();
    emit(approval(el)!, "override-cancel");
    await flush(el);
    expect(approval(el)).toBeNull();
    const dialog = finishDialog(el)!;
    expect(dialog.busy).toBe(false);
    expect(
      dialog.shadowRoot!.querySelector<HTMLInputElement>('input[name="refund"]')!.checked,
    ).toBe(true);
    expect(dialog.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="reason"]')!.value).toBe(
      "r-cancel",
    );
  });

  it("retries an approver read failure from the retained main action", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValue({ code: "authorization.not_permitted" }),
      listRefundAuthorizers: vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue([]),
    });
    await openFinish(el);
    await choose(el, true);
    expect(approval(el)).toBeNull();
    expect(finishDialog(el)!.busy).toBe(false);
    expect(finishDialog(el)!.refusal).toBe(codeMessage("server.internal"));
    await userEvent.click(
      finishDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!,
    );
    await flush(el, 8);
    expect(approval(el)?.authorizers).toEqual([]);
  });

  it("gives up reading who can approve finishing the table at the time limit, and says so", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValue({ code: "authorization.not_permitted" }),
      listRefundAuthorizers: vi.fn(
        (options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      ),
    });
    await openFinish(el);
    const dialog = finishDialog(el)!;
    await dialog.updateComplete;
    emit(dialog.shadowRoot!.querySelector('wt-combobox[name="reason"]')!, "wt-change", {
      value: "r-cancel",
    });
    await dialog.updateComplete;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(api.listRefundAuthorizers).toHaveBeenCalledOnce();
      expect(finishDialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;

      expect(finishDialog(el)!.busy).toBe(false);
      expect(approval(el)).toBeNull();
      expect(finishDialog(el)!.refusal).toBe(codeMessage("server.internal"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a late approver read after closing the paid-food dialog", async () => {
    const people = held();
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValue({ code: "authorization.not_permitted" }),
      listRefundAuthorizers: people.call,
    });
    await openFinish(el);
    await choose(el, true);
    emit(finishDialog(el)!, "finish-table-close");
    await flush(el);
    people.answer.settle([{ personId: "old", displayName: "Old" }]);
    await flush(el, 8);
    expect(finishDialog(el)).toBeNull();
    expect(approval(el)).toBeNull();
  });

  it("re-prompts a raced kitchen set without confirming its new facts automatically", async () => {
    const changed = {
      ...dish(),
      quantity: "0.500",
      context: { ...dish().context, stage: "started" as const },
    };
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValueOnce(refusal([changed]))
      .mockResolvedValue({ state: "closed" });
    const read = vi.fn().mockResolvedValueOnce(consent()).mockResolvedValue(consent(changed));
    const { el } = await mountFinish({ finishTable: finish, getCancellation: read });
    await openFinish(el);
    await choose(el);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(tableOrder(el)).not.toBeNull();
    expect(finishDialog(el)!.dishes).toEqual([changed]);
    expect(
      finishDialog(el)!.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="reason"]')!.value,
    ).toBe("");
    expect(
      finishDialog(el)!.shadowRoot!.querySelector<HTMLInputElement>('input[name="refund"]')!
        .checked,
    ).toBe(false);
    await choose(el);
    expect(finish.mock.calls[2]![3].cancellations[0].quantity).toBe("0.500");
    expect(finish.mock.calls[2]![3].submissionId).not.toBe(finish.mock.calls[1]![3].submissionId);
    expect(tableOrder(el)).toBeNull();
  });

  it.each(["bill", "party", "kitchen"])(
    "refuses an opening %s observation that changed during its reads",
    async (kind) => {
      const value = consent();
      if (kind === "bill") value.billRevision++;
      if (kind === "party") value.revision++;
      if (kind === "kitchen") value.context.stage = "started";
      const { el } = await mountFinish({ getCancellation: vi.fn().mockResolvedValue(value) });
      await openFinish(el);
      expect(finishDialog(el)).toBeNull();
      expect(api.finishTable).toHaveBeenCalledOnce();
      expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
    },
  );

  it.each(["requestedAt", "stationId"])(
    "refuses an opening observation whose kitchen %s changed during its reads",
    async (field) => {
      const value = consent();
      const component = value.context.components[0]!;
      if (field === "requestedAt") component.requestedAt = "2026-09-27T10:00:00.000Z";
      else component.stationId = "station-2";
      const { el } = await mountFinish({ getCancellation: vi.fn().mockResolvedValue(value) });
      await openFinish(el);
      expect(finishDialog(el)).toBeNull();
      expect(api.finishTable).toHaveBeenCalledOnce();
      expect(banner(el)?.textContent).toContain(codeMessage("tab.cancel_context_changed"));
    },
  );

  it("keeps a changed editing observation from reaching the Finish command", async () => {
    let changed = false;
    const listDrafts = vi.fn(async () => {
      const snapshot = await drafts.listDrafts("v1");
      if (changed) snapshot.billEdits.find((row) => row.billId === "wo-check")!.editorVersion++;
      return snapshot;
    });
    const { el } = await mountFinish({ listDrafts });
    await openFinish(el);
    changed = true;
    const count = listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(count);
    await flush(el, 6);
    await choose(el);
    expect(api.finishTable).toHaveBeenCalledOnce();
    expect(finishDialog(el)!.busy).toBe(false);
    expect(finishDialog(el)!.refusal).toBe(codeMessage("draft.out_of_date"));
  });

  it.each(["missing", "extra", "refund"])(
    "rejects a synthetic %s cancellation choice",
    async (fault) => {
      const { el } = await mountFinish(
        fault === "refund" ? { getTill: vi.fn().mockResolvedValue(till) } : {},
      );
      await openFinish(el);
      const cancellation = {
        lineId: "line-1",
        quantity: "1.000",
        expectedBillRevision: 0,
        expectedContext: dish().context,
        reasonId: "r-cancel",
        ...(fault === "refund" ? { refundHandoff: true } : {}),
      };
      emit(finishDialog(el)!, "finish-table-choice", {
        cancellations:
          fault === "missing"
            ? []
            : fault === "extra"
              ? [cancellation, { ...cancellation, lineId: "other" }]
              : [cancellation],
      });
      await flush(el, 6);
      expect(api.finishTable).toHaveBeenCalledOnce();
    },
  );

  it("deduplicates receipt reads and allocates remaining principal across two dishes on one sale", async () => {
    const rows = [dish(), dish("line-2")];
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue(refusal(rows)),
      getCancellation: vi.fn(async (_p: string, id: string) =>
        consent(rows.find((row) => row.lineId === id)!),
      ),
      getRefundableTenders: vi.fn().mockResolvedValue([{ ...cash, appliedRemaining: "8.00" }]),
    });
    const dialog = await openFinish(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.refunds).toEqual({ "line-1": "5.50", "line-2": "2.50" });
    expect(api.getRefundableTenders).toHaveBeenCalledOnce();
  });

  function unserved(lineId: string): Dish {
    const row = dish(lineId);
    row.context.components[0]!.quantity = "1.000";
    row.context.components[0]!.kitchenQuantity = "1.000";
    row.context.components[0]!.servedQuantity = "0.000";
    return row;
  }
  const freeWater = (row: Dish, comesBackWith: string[]): Consent => ({
    ...consent(row),
    refundValue: { quantity: "1.000", gross: "1.67" },
    givenFree: true,
    comesBackWith,
  });

  it.each([
    ["every paid dish it names is listed", ["line-1", "line-2"], ["line-1", "line-2"]],
    ["it names a paid dish missing from the list", ["line-1", "line-set"], []],
    ["it names none", [], []],
  ])(
    "has a free item follow exactly the paid dishes its read names: %s",
    async (_, comesBackWith, follows) => {
      const rows = [unserved("line-1"), unserved("line-2"), unserved("line-w")];
      const { el } = await mountFinish({
        finishTable: vi.fn().mockRejectedValue(refusal(rows)),
        getCancellation: vi.fn(async (_p: string, id: string) => {
          const row = rows.find((candidate) => candidate.lineId === id)!;
          return id === "line-w" ? freeWater(row, comesBackWith) : consent(row);
        }),
      });
      const dialog = await openFinish(el);
      expect(dialog!.freeItems).toEqual({ "line-w": follows });
    },
  );

  it("gives a paid dish worth €0.00 on its own a €0.00 refund when its free item gives money back", async () => {
    const rows = [unserved("line-1"), unserved("line-w"), unserved("line-2")];
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue(refusal(rows)),
      getCancellation: vi.fn(async (_p: string, id: string) => {
        const row = rows.find((candidate) => candidate.lineId === id)!;
        if (id === "line-w") return freeWater(row, ["line-1"]);
        return { ...consent(row), refundValue: { quantity: "1.000", gross: "0.00" } };
      }),
    });
    const dialog = await openFinish(el);
    expect(dialog!.refunds).toEqual({ "line-1": "0.00", "line-w": "1.67" });
  });

  it.each([
    ["the free item is listed first", ["line-w", "line-1"]],
    ["the free item is listed last", ["line-1", "line-w"]],
  ])("gives the money left to the paid dish a free item comes back with: %s", async (_, order) => {
    const rows = order.map((lineId) => unserved(lineId));
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue(refusal(rows)),
      getCancellation: vi.fn(async (_p: string, id: string) => {
        const row = rows.find((candidate) => candidate.lineId === id)!;
        return id === "line-w"
          ? freeWater(row, ["line-1"])
          : { ...consent(row), refundValue: { quantity: "1.000", gross: "7.00" } };
      }),
      getRefundableTenders: vi.fn().mockResolvedValue([{ ...cash, appliedRemaining: "1.00" }]),
    });
    const dialog = await openFinish(el);
    const ticks = dialog!.shadowRoot!.querySelectorAll<HTMLInputElement>('input[name="refund"]');
    expect(
      [...ticks].map((tick) => tick.closest("[data-dish]")!.getAttribute("data-dish")),
    ).toEqual(["line-1"]);
    expect(dialog!.refunds).toEqual({ "line-1": "1.00" });
  });

  it("re-reads the dishes and says in Finish's own words why a free item's refund was refused", async () => {
    const rows = [unserved("line-1"), unserved("line-w")];
    const getCancellation = vi.fn(async (_p: string, id: string) => {
      const row = rows.find((candidate) => candidate.lineId === id)!;
      return id === "line-w" ? freeWater(row, ["line-1"]) : consent(row);
    });
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal(rows))
        .mockRejectedValueOnce({ code: "tab.free_item_with_dish", reason: "free_item" }),
      getCancellation,
    });
    await openFinish(el);
    expect(getCancellation).toHaveBeenCalledTimes(2);
    await choose(el, true);
    await expect
      .poll(() => finishDialog(el)?.refusal)
      .toBe(
        "A dish given free on this bill can no longer come back with the paid dishes ticked here: the bill changed since this window opened. The window now shows it as it is.",
      );
    expect(getCancellation).toHaveBeenCalledTimes(4);
    expect(finishDialog(el)!.freeItems).toEqual({ "line-w": ["line-1"] });
  });

  describe("each receipt's Give money back opens filled in", () => {
    // A press left awaiting its answer is saved for its sale, and would reopen in the next case.
    afterEach(() => {
      for (const key of Object.keys(localStorage))
        if (key.startsWith("waitron.tender-refund:")) localStorage.removeItem(key);
    });
    const inForm = <T extends Element = HTMLElement>(el: TillApp, selector: string) =>
      giving(el)!.shadowRoot!.querySelector<T>(selector);
    const prompt = (el: TillApp) =>
      inForm<TillSupervisorOverrideDialog>(el, "till-supervisor-override-dialog");
    function named(lineId: string, name: string, quantity: string, billId = "wo-4"): Dish {
      return { ...dish(lineId, billId), name, quantity };
    }
    const sent = () => vi.mocked(api.giveBack).mock.calls.map((call) => call[1] as GiveBackWrite);
    const sentTo = () => vi.mocked(api.giveBack).mock.calls.map((call) => call[0]);
    /** The box's rule (D9): the cancel's approval covers only what the filled window sends with
     * its cancel's ids, up to the €5.50 owed and no extra. */
    const coverModel = () =>
      vi.fn(async (_saleId: string, request: GiveBackRequest) => ({
        ...previewFor(request),
        needs:
          request.fromCancel !== undefined &&
          Number(request.amount) <= 5.5 &&
          request.extra === "0.00"
            ? []
            : ["sale.refund"],
      }));
    async function untick(el: TillApp, index: number) {
      const dialog = finishDialog(el)!;
      await dialog.updateComplete;
      await userEvent.click(
        dialog.shadowRoot!.querySelectorAll<HTMLInputElement>('input[name="refund"]')[index]!,
      );
      await dialog.updateComplete;
    }
    async function opened(el: TillApp) {
      await expect
        .poll(() => giving(el)?.shadowRoot!.querySelector("wt-price-input[name=amount]") ?? null)
        .not.toBeNull();
      await giving(el)!.updateComplete;
      return giving(el)!;
    }
    const amountOf = (el: TillApp) =>
      inForm<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input[name=amount]")!.value;
    const ticked = (el: TillApp) =>
      [
        ...giving(el)!.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-dish-pick-row"]>(
          "wt-dish-pick-row[data-line]",
        ),
      ]
        .filter((row) => row.checked)
        .map((row) => row.getAttribute("data-line"));
    async function giveBack(el: TillApp, amount?: string) {
      await opened(el);
      if (amount !== undefined) {
        const field = inForm<HTMLElementTagNameMap["wt-price-input"]>(
          el,
          "wt-price-input[name=amount]",
        )!;
        await field.updateComplete;
        await userEvent.fill(
          page.elementLocator(field.shadowRoot!.querySelector("input")!),
          amount,
        );
        await giving(el)!.updateComplete;
      }
      await openRefundMethod(giving(el)!);
      await expect
        .poll(() => inForm<HTMLElementTagNameMap["wt-button"]>(el, "[data-submit]")?.variant)
        .toBe("primary");
      await userEvent.click(page.elementLocator(inForm(el, "[data-submit]")!));
      await flush(el, 8);
    }
    async function openReceipt(el: TillApp, saleId: string) {
      await expect
        .poll(() => el.shadowRoot!.querySelector(`[data-finish-refund="${saleId}"]`))
        .not.toBeNull();
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLElement>(`[data-finish-refund="${saleId}"]`)!,
      );
      await flush(el, 10);
    }
    async function backToList(el: TillApp) {
      await expect.poll(() => inForm(el, "[data-outcome]")).not.toBeNull();
      emit(giving(el)!, "give-back-close");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-ticket-view")!, "back-to-find-bill");
      await flush(el, 8);
    }

    it("opens each sale's window on A dish with its ticked dishes, their owed amount and the cancel's reason, sending their cancels' ids", async () => {
      const rows = [
        named("line-c", "Croquetas", "2.000"),
        named("line-1", "Flan", "1.000"),
        named("line-3", "Water", "1.000"),
      ];
      const { el } = await mountFinish({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal(rows))
          .mockResolvedValue({
            state: "closed",
            refundLinks: [
              { lineId: "line-1", adjustmentId: "adj-1" },
              { lineId: "line-c", adjustmentId: "adj-c" },
            ],
          }),
        getCancellation: vi.fn(async (_p: string, id: string) =>
          consent(rows.find((row) => row.lineId === id)!),
        ),
        readGiveBack: vi.fn().mockResolvedValue(
          finishView([
            ["croquetas", "11.00", ["adj-c"]],
            ["flan", "5.50", ["adj-1"]],
          ]),
        ),
      });
      await openFinish(el);
      await untick(el, 2);
      await choose(el, true);
      await opened(el);
      expect(ticked(el)).toEqual(["croquetas", "flan"]);
      expect(amountOf(el)).toBe("16.50");
      expect(
        inForm<HTMLElementTagNameMap["wt-combobox"]>(el, "wt-combobox[name=reason]")!.value,
      ).toBe("r-cancel");
      await giveBack(el);
      await expect.poll(() => sent()).toHaveLength(1);
      expect(sent()[0]!.request).toMatchObject({
        purpose: "dishes",
        amount: "16.50",
        extra: "0.00",
        fromCancel: ["adj-c", "adj-1"],
      });
      expect(sent()[0]).not.toHaveProperty("override");
    });

    it("sends a free item listed first with its paid dish's cancel, in Finish table's order", async () => {
      const rows = [named("line-w", "Water", "1.000"), named("line-1", "Salad", "1.000")];
      const { el } = await mountFinish({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal(rows))
          .mockResolvedValue({
            state: "closed",
            refundLinks: [
              { lineId: "line-w", adjustmentId: "adj-w" },
              { lineId: "line-1", adjustmentId: "adj-1" },
            ],
          }),
        getCancellation: vi.fn(async (_p: string, id: string) => {
          const row = rows.find((candidate) => candidate.lineId === id)!;
          return id === "line-w"
            ? freeWater(row, ["line-1"])
            : { ...consent(row), refundValue: { quantity: "1.000", gross: "7.00" } };
        }),
        readGiveBack: vi
          .fn()
          .mockResolvedValue(finishView([["salad", "8.67", ["adj-w", "adj-1"]]])),
      });
      await openFinish(el);
      await choose(el, true);
      await opened(el);
      expect(amountOf(el)).toBe("8.67");
      expect(giving(el)!.fill).toEqual({
        cancellationIds: ["adj-w", "adj-1"],
        reasonId: "r-cancel",
      });
    });

    it("sends a free item's Refund with its paid dish when the money left covers only the dish", async () => {
      const rows = [unserved("line-1"), unserved("line-w")];
      const { el } = await mountFinish({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal(rows))
          .mockResolvedValue({
            state: "closed",
            refundLinks: [
              { lineId: "line-1", adjustmentId: "adj-1" },
              { lineId: "line-w", adjustmentId: "adj-w" },
            ],
          }),
        getCancellation: vi.fn(async (_p: string, id: string) => {
          const row = rows.find((candidate) => candidate.lineId === id)!;
          return id === "line-w"
            ? freeWater(row, ["line-1"])
            : { ...consent(row), refundValue: { quantity: "1.000", gross: "7.00" } };
        }),
        getRefundableTenders: vi.fn().mockResolvedValue([{ ...cash, appliedRemaining: "7.00" }]),
        // The box still records the free water's cancel as owed once the money left is used up.
        readGiveBack: vi.fn().mockResolvedValue(
          finishView([
            ["dish", "7.00", ["adj-1"]],
            ["water", "1.67", ["adj-w"]],
          ]),
        ),
      });
      await openFinish(el);
      expect(finishDialog(el)!.refunds).toEqual({ "line-1": "7.00" });
      await choose(el, true);
      const call = vi.mocked(api.finishTable).mock.calls[1]![3] as {
        cancellations: { lineId: string; refundHandoff?: boolean }[];
      };
      expect(call.cancellations.map((row) => [row.lineId, row.refundHandoff])).toEqual([
        ["line-1", true],
        ["line-w", true],
      ]);
      await opened(el);
      expect(giving(el)!.fill!.cancellationIds).toEqual(["adj-1"]);
      expect(ticked(el)).toEqual(["dish"]);
      expect(amountOf(el)).toBe("7.00");
      expect(
        inForm<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input[name=amount]")!.error,
      ).toBe("");
      await giveBack(el);
      await expect.poll(() => sent()).toHaveLength(1);
      expect(sent()[0]!.request).toMatchObject({
        lineIds: ["dish"],
        amount: "7.00",
        fromCancel: ["adj-1"],
      });
      expect(sent()[0]).not.toHaveProperty("override");
      expect(api.listApprovers).not.toHaveBeenCalled();
    });

    it("fills in the dish's share of a comp on the whole bill as the box says it is owed", async () => {
      // The filed value of 3 portions after a 10% comp on the whole bill is €9.00, one already
      // cancelled: the next portion's share is share(2) − share(1) of €9.00 over 3.
      const row = dish();
      row.context.components[0]!.cancelledQuantity = "1.000";
      const read = { ...consent(row), refundValue: { quantity: "3.000", gross: "9.00" } };
      const { el } = await mountFinish({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal([row]))
          .mockResolvedValue({
            state: "closed",
            refundLinks: [{ lineId: "line-1", adjustmentId: "adj-1" }],
          }),
        getCancellation: vi.fn().mockResolvedValue(read),
        readGiveBack: vi.fn().mockResolvedValue(finishView([["flan", "3.00", ["adj-1"]]])),
      });
      await openFinish(el);
      expect(finishDialog(el)!.refunds).toEqual({ "line-1": "3.00" });
      await choose(el, true);
      await opened(el);
      expect(amountOf(el)).toBe("3.00");
      expect(ticked(el)).toEqual(["flan"]);
      expect(giving(el)!.fill!.cancellationIds).toEqual(["adj-1"]);
    });

    describe("server-held approval after Finish table", () => {
      const twoSales = [dish(), dish("line-2", "wo-check")];
      function approvedFinish(more: Record<string, unknown> = {}) {
        return mountFinish({
          finishTable: vi
            .fn()
            .mockRejectedValueOnce(refusal(twoSales))
            .mockRejectedValueOnce({ code: "authorization.not_permitted" })
            .mockResolvedValue({
              state: "closed",
              refundLinks: [
                { lineId: "line-1", adjustmentId: "adj-1" },
                { lineId: "line-2", adjustmentId: "adj-2" },
              ],
            }),
          previewGiveBack: coverModel(),
          ...more,
        });
      }
      async function approve(el: TillApp) {
        await openFinish(el);
        await choose(el, true);
        expect(approval(el)).not.toBeNull();
        emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
        await flush(el, 10);
      }

      it("sends each sale's own cancellation IDs without its approval PIN", async () => {
        const { el } = await approvedFinish();
        await approve(el);
        await openReceipt(el, "sale-wo-4");
        await opened(el);
        expect(amountOf(el)).toBe("5.50");
        await giveBack(el);
        await backToList(el);
        await openReceipt(el, "sale-wo-check");
        await opened(el);
        expect(amountOf(el)).toBe("5.50");
        await giveBack(el);
        await expect.poll(() => sent()).toHaveLength(2);
        expect(sentTo()).toEqual(["sale-wo-4", "sale-wo-check"]);
        expect(sent().map((body) => [body.request.amount, body.request.fromCancel])).toEqual([
          ["5.50", ["adj-1"]],
          ["5.50", ["adj-2"]],
        ]);
        for (const body of sent()) expect(body).not.toHaveProperty("override");
        expect(prompt(el)).toBeNull();
        expect(api.listApprovers).not.toHaveBeenCalled();
        expect(api.listRefundAuthorizers).toHaveBeenCalledOnce();
        for (const storage of [localStorage, sessionStorage])
          for (const key of Object.keys(storage))
            expect(storage.getItem(key)).not.toContain("7777");
      });

      it("asks again for a second give-back of the same sale opened from its receipt", async () => {
        const { el } = await approvedFinish();
        await approve(el);
        await openReceipt(el, "sale-wo-4");
        await giveBack(el, "3.00");
        await expect.poll(() => sent()).toHaveLength(1);
        expect(sent()[0]!.request).toMatchObject({ amount: "3.00", fromCancel: ["adj-1"] });
        expect(sent()[0]).not.toHaveProperty("override");
        await expect.poll(() => inForm(el, "[data-outcome]")).not.toBeNull();
        emit(giving(el)!, "give-back-close");
        await flush(el);
        await userEvent.click(
          el
            .shadowRoot!.querySelector("till-ticket-view")!
            .shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!,
        );
        await flush(el);
        await expect.poll(() => inForm(el, "[data-choice=dishes]")).not.toBeNull();
        expect(giving(el)!.fill).toBeNull();
        inForm(el, "[data-choice=dishes]")!.click();
        await giving(el)!.updateComplete;
        inForm<HTMLElementTagNameMap["wt-dish-pick-row"]>(
          el,
          'wt-dish-pick-row[data-line="dish-sale-wo-4"]',
        )!
          .shadowRoot!.querySelector("input")!
          .click();
        await giving(el)!.updateComplete;
        emit(inForm(el, "wt-combobox[name=reason]")!, "wt-change", { value: "r-cancel" });
        await openRefundMethod(giving(el)!);
        await userEvent.click(page.elementLocator(inForm(el, "[data-submit]")!));
        await flush(el, 8);
        await expect.poll(() => prompt(el)).not.toBeNull();
        expect(sent()).toHaveLength(1);
        expect(vi.mocked(api.previewGiveBack).mock.lastCall![1]).not.toHaveProperty("fromCancel");
      });

      it("asks above the total and gives the other sale back without a PIN", async () => {
        const { el } = await approvedFinish();
        await approve(el);
        await openReceipt(el, "sale-wo-4");
        await giveBack(el, "5.51");
        await expect.poll(() => prompt(el)).not.toBeNull();
        expect(api.listApprovers).toHaveBeenCalledWith(["sale.refund"], {
          signal: expect.any(AbortSignal),
        });
        emit(prompt(el)!, "override-confirm", { personId: "m1", pin: "1234" });
        await flush(el, 8);
        await expect.poll(() => sent()).toHaveLength(1);
        expect(sent()[0]).toMatchObject({
          request: { amount: "5.51", fromCancel: ["adj-1"] },
          override: { personId: "m1", pin: "1234" },
        });
        await backToList(el);
        await openReceipt(el, "sale-wo-check");
        await giveBack(el);
        await expect.poll(() => sent()).toHaveLength(2);
        expect(sent()[1]!.request).toMatchObject({ amount: "5.50", fromCancel: ["adj-2"] });
        expect(sent()[1]).not.toHaveProperty("override");
      });
    });
  });

  it("offers every selected paid bill after closing instead of losing the second receipt", async () => {
    const rows = [dish(), dish("line-2", "wo-check")];
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal(rows))
        .mockResolvedValue({ state: "closed" }),
    });
    await openFinish(el);
    await choose(el, true);
    expect(tableOrder(el)).toBeNull();
    const choices = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-finish-refund]")];
    expect(choices.map((row) => row.getAttribute("data-finish-refund"))).toEqual([
      "sale-wo-4",
      "sale-wo-check",
    ]);
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    await userEvent.click(choices[1]!);
    await flush(el, 10);
    expect(api.getTransactionReceipt).toHaveBeenCalledWith(
      "sale-wo-check",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(giving(el)).not.toBeNull();
    emit(giving(el)!, "give-back-close");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-ticket-view")!, "back-to-find-bill");
    await flush(el, 8);
    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-finish-refund]")].map((row) =>
        row.getAttribute("data-finish-refund"),
      ),
    ).toEqual(["sale-wo-4"]);
  });

  it("reuses the exact command identity when an unanswered write is resent", async () => {
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    await choose(el);
    await expect.poll(() => finish.mock.calls.length).toBe(3);
    expect(finish.mock.calls[2]!.slice(0, 4)).toEqual(finish.mock.calls[1]!.slice(0, 4));
    await flush(el, 8);
    expect(tableOrder(el)).toBeNull();
  });

  it("locks an unanswered choice and retries the same body after all automatic resends fail", async () => {
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    await choose(el);
    await expect
      .poll(() => finishDialog(el)?.refusal, { timeout: 5000 })
      .toBe(t("adjust.unconfirmed"));
    const command = finish.mock.calls[1]![3];
    const dialog = finishDialog(el)!;
    expect(
      dialog.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="reason"]')!.disabled,
    ).toBe(true);
    await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
    await flush(el, 8);
    expect(finish.mock.calls[4]![3]).toEqual(command);
    expect(tableOrder(el)).toBeNull();
  });

  it("asks the same approver again without retaining the PIN when an approved answer is lost", async () => {
    let approved = 0;
    const finish = vi.fn(async (...args: unknown[]) => {
      if (args[3] === undefined) throw refusal();
      const command = args[3] as { approver?: { personId: string; pin: string } };
      if (command.approver === undefined) throw { code: "authorization.not_permitted" };
      if (++approved <= 3) throw new TypeError("Failed to fetch");
      return { state: "closed" };
    });
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    await choose(el, true);
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
    await expect
      .poll(() => finishDialog(el)?.refusal, { timeout: 5000 })
      .toBe(t("adjust.unconfirmed"));
    expect(approval(el)).toBeNull();
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    vi.mocked(api.listRefundAuthorizers).mockResolvedValue([
      { personId: "m1", displayName: "Marta" },
      { personId: "m2", displayName: "Other" },
    ]);
    const sends = finish.mock.calls.length;
    await userEvent.click(
      finishDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!,
    );
    await flush(el, 8);
    expect(finish).toHaveBeenCalledTimes(sends);
    expect(approval(el)?.authorizers).toEqual([{ personId: "m1", displayName: "Marta" }]);
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "8888" });
    await flush(el, 10);
    expect((finish.mock.calls.at(-1)![3] as { submissionId: string }).submissionId).toBe(
      (finish.mock.calls[2]![3] as { submissionId: string }).submissionId,
    );
    expect(giving(el)).not.toBeNull();
    for (const storage of [localStorage, sessionStorage])
      for (const key of Object.keys(storage)) {
        expect(storage.getItem(key)).not.toContain("7777");
        expect(storage.getItem(key)).not.toContain("8888");
      }
  });

  it("keeps an unanswered Finish locked when its next PIN, its window closed meanwhile, is refused", async () => {
    const second = held();
    let approved = 0;
    const finish = vi.fn(async (...args: unknown[]) => {
      if (args[3] === undefined) throw refusal();
      const command = args[3] as { approver?: { personId: string; pin: string } };
      if (command.approver === undefined) throw { code: "authorization.not_permitted" };
      if (++approved <= 3) throw new TypeError("Failed to fetch");
      return approved === 4 ? second.call() : { state: "closed" };
    });
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    await choose(el, true);
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
    await expect
      .poll(() => finishDialog(el)?.refusal, { timeout: 5000 })
      .toBe(t("adjust.unconfirmed"));
    const confirm = async () => {
      await userEvent.click(
        finishDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!,
      );
      await flush(el, 8);
    };
    await confirm();
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "1111" });
    await flush(el);
    emit(approval(el)!, "override-cancel");
    await flush(el);
    expect(approval(el)).toBeNull();
    second.answer.refuse({ code: "pin.invalid" });
    await flush(el, 8);
    expect(finishDialog(el)).toMatchObject({
      busy: false,
      confirmationLocked: true,
      refusal: t("override.pin_invalid"),
    });

    await confirm();
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
    await flush(el, 10);
    const sent = finish.mock.calls.slice(1).map((call) => call[3] as { submissionId: string });
    expect(new Set(sent.map((command) => command.submissionId)).size).toBe(1);
    expect(approved).toBe(5);
    expect(tableOrder(el)).toBeNull();
  });

  it("ignores a late receipt after a new table is opened following Finish", async () => {
    const receipt = held();
    const { el } = await mountFinish({ getTransactionReceipt: receipt.call });
    await openFinish(el);
    await choose(el, true);
    expect(receipt.call).toHaveBeenCalledOnce();
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el, 8);
    receipt.answer.settle(saleResult);
    await flush(el, 10);
    expect(tableOrder(el)?.party?.id).toBe("v7");
    expect(giving(el)).toBeNull();
  });

  it("reveals a newly required note beside the field and retains the paid choices for retry", async () => {
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValueOnce({ code: "adjustment.note_required" })
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    await choose(el);
    const dialog = finishDialog(el)!;
    const note =
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="note"]');
    expect(note).not.toBeNull();
    expect(note!.required).toBe(true);
    expect(note!.error).toBe(codeMessage("adjustment.note_required"));
    await vi.waitFor(() => expect(dialog.shadowRoot!.activeElement).toBe(note));
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    emit(note!, "wt-change", { value: "Guests left" });
    await flush(el);
    expect(note!.error).toBe("");
    await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
    await flush(el, 8);
    expect(finish.mock.calls[2]![3].cancellations[0]).toMatchObject({
      reasonId: "r-cancel",
      note: "Guests left",
    });
    expect(tableOrder(el)).toBeNull();
  });

  it("says a draft refusal in the Finish window and reads the table's drafts again", async () => {
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValueOnce({ code: "draft.taken_over" });
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    const reads = drafts.listDrafts.mock.calls.length;
    await choose(el);

    const dialog = finishDialog(el)!;
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      codeMessage("draft.taken_over"),
    );
    await vi.waitFor(() => expect(drafts.listDrafts.mock.calls.length).toBeGreaterThan(reads));
    expect(finish).toHaveBeenCalledTimes(2);
  });

  it("places a refused reason under its field and clears it when another reason is selected", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValueOnce({ code: "adjustment_reason.not_found" })
        .mockResolvedValue({ state: "closed" }),
    });
    await openFinish(el);
    await choose(el);
    const dialog = finishDialog(el)!;
    const field = dialog.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="reason"]')!;
    expect(field.error).toBe(codeMessage("adjustment_reason.not_found"));
    await vi.waitFor(() => expect(dialog.shadowRoot!.activeElement).toBe(field));
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    emit(field, "wt-change", { value: "r-cancel" });
    await flush(el);
    expect(field.error).toBe("");
  });

  it("rereads a changed party after confirmation and requires a fresh Finish action", async () => {
    let changed = false;
    const finish = vi.fn(async (...args: unknown[]) => {
      if (args[3] === undefined) throw refusal();
      changed = true;
      throw { code: "party.out_of_date", partyId: "v1", revision: 4 };
    });
    const { el } = await mountFinish({
      finishTable: finish,
      getTablesState: vi.fn(async () =>
        changed ? [seated({}, { revision: 4 }), table7, table9] : [table4, table7, table9],
      ),
    });
    await openFinish(el);
    await choose(el);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(finishDialog(el)).toBeNull();
    expect(tableOrder(el)?.party?.revision).toBe(4);
    expect(banner(el)).not.toBeNull();
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("can close Finish while the floor reread is still waiting", async () => {
    const floorRead = held();
    let waitForFloor = false;
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      getTablesState: vi.fn(async () =>
        waitForFloor ? floorRead.call() : [table4, table7, table9],
      ),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          { ...tabBill, outstanding: "0.00", overpaid: "2.00", hasPayments: true },
        ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          total: "14.00",
          received: "16.00",
          outstanding: "0.00",
          overpaid: "2.00",
          payments: [paymentOf({ applied: "16.00", tendered: "16.00" })],
        }),
      ),
    });
    try {
      await openFinish(el);
      const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
      const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
      await expect
        .poll(
          () =>
            sheet()?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-give-back]")
              ?.disabled,
        )
        .toBe(false);
      sheet()!.querySelector<HTMLElement>("[data-give-back]")!.click();
      await expect.poll(refund).not.toBeNull();
      waitForFloor = true;
      refund()!.shadowRoot!.querySelector<HTMLElement>("[data-refund-close]")!.click();
      const back = () =>
        sheet()?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-finish-back]");
      await expect.poll(() => back()?.disabled).toBe(false);
      back()!.click();
      await expect.poll(sheet).toBeNull();
      expect(api.finishTable).toHaveBeenCalledOnce();
    } finally {
      floorRead.answer.settle([table4, table7, table9]);
    }
  });

  it("settles both overpaid bills in Finish using the box’s amounts and party revision", async () => {
    const newest = paymentOf({
      id: "newer",
      method: "card",
      entry: "reader",
      applied: "4.00",
      tendered: null,
      change: null,
      receivedAt: "2026-09-30T20:01:00.000Z",
    });
    let revision = 3;
    let floorUnavailable = false;
    const balances: Record<string, BillBalance> = {
      "wo-4": balanceOf({
        total: "14.00",
        received: "16.00",
        outstanding: "0.00",
        overpaid: "2.00",
        payments: [paymentOf({ method: "card", applied: "16.00", tendered: null, change: null })],
      }),
      "wo-check": balanceOf({
        workingOrderId: "wo-check",
        total: "30.00",
        received: "40.00",
        reserved: "1.00",
        outstanding: "0.00",
        overpaid: "10.00",
        payments: [
          paymentOf({
            id: "older",
            method: "card",
            entry: "reader",
            applied: "36.00",
            tendered: null,
            change: null,
          }),
          newest,
        ],
      }),
    };
    const pending: BillRefundView = {
      id: "refund-newer",
      paymentId: "newer",
      submissionId: "refund-submission",
      appliedAmount: "4.00",
      tipAmount: "0.00",
      reason: "Overpaid",
      state: "pending",
      createdAt: "2026-09-30T20:02:00.000Z",
      completedAt: null,
    };
    const { el } = await mountFinish({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        tipsEnabled: true,
        capabilities: [...till.capabilities, "take-cash"],
      }),
      finishTable: vi
        .fn()
        .mockRejectedValueOnce({ code: "party.bill_outstanding" })
        .mockResolvedValue({ state: "closed" }),
      getTablesState: vi.fn(async () => {
        if (floorUnavailable) throw new TypeError("Failed to fetch");
        return [seated({}, { revision, outstanding: "0.00" }), table7, table9];
      }),
      getPartyBills: vi.fn(async () =>
        [tabBill, checkBill].map((bill) => {
          const { status, overpaid, outstanding } = balances[bill.workingOrderId]!;
          return { ...bill, hasPayments: true, status, overpaid, outstanding };
        }),
      ),
      getBillBalance: vi.fn(async (id: string) => balances[id]),
      refundBillPayment: vi.fn(async () => {
        const balance = balances["wo-check"]!;
        balances["wo-check"] = {
          ...balance,
          payments: [balance.payments[0]!, { ...newest, refunds: [pending] }],
        };
        return { balance: balances["wo-check"], refund: pending };
      }),
      keepOverpaidAsTip: vi.fn(async (id: string) => {
        const balance = balances[id]!;
        revision++;
        balances[id] = { ...balance, status: "settled", overpaid: "0.00", received: balance.total };
        return balances[id];
      }),
    });

    await openFinish(el);
    const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    const button = (selector: string) =>
      sheet()?.querySelector<HTMLElementTagNameMap["wt-button"]>(selector);
    const second = '[data-overpaid-bill="wo-check"]';
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    await expect.poll(() => button("[data-finish-retry]")?.disabled).toBe(false);
    expect(button(`${second} [data-give-back]`)?.disabled).toBe(true);
    expect(button(`${second} [data-keep-as-tip]`)?.disabled).toBe(true);
    expect(sheet()!.textContent).toContain(codeMessage("order.payment_in_flight"));
    balances["wo-check"] = { ...balances["wo-check"]!, reserved: "0.00" };
    button("[data-finish-retry]")!.click();
    await expect.poll(() => button(`${second} [data-give-back]`)?.disabled).toBe(false);
    expect(button("[data-finish-settled]")?.disabled).toBe(true);
    button(`${second} [data-give-back]`)!.click();
    await expect.poll(() => refund()?.payment.id).toBe("newer");
    expect(refund()!.suggested).toBe("4.00");
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
    refund()!.shadowRoot!.querySelector<HTMLElement>("[data-refund-close]")!.click();
    await expect.poll(() => button(`${second} [data-give-back]`)?.disabled).toBe(false);
    expect(sheet()!.querySelectorAll("[data-overpaid-bill]")).toHaveLength(2);

    button(`${second} [data-give-back]`)!.click();
    await expect.poll(() => refund()?.payment.id).toBe("newer");
    refund()!.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
    await expect.poll(() => button("[data-finish-retry]")?.disabled).toBe(false);
    expect(api.refundBillPayment).toHaveBeenCalledWith(
      "wo-check",
      "newer",
      expect.objectContaining({ appliedAmount: "4.00" }),
      expect.anything(),
    );
    expect(button("[data-finish-settled]")?.disabled).toBe(true);
    expect(button(`${second} [data-give-back]`)?.disabled).toBe(true);
    expect(button(`${second} [data-keep-as-tip]`)?.disabled).toBe(true);
    expect(sheet()!.textContent).toContain(codeMessage("bill.refund_in_progress"));

    balances["wo-check"] = {
      ...balances["wo-check"]!,
      received: "36.00",
      overpaid: "6.00",
      payments: [
        balances["wo-check"]!.payments[0]!,
        {
          ...newest,
          refunds: [
            {
              ...pending,
              state: "completed",
              completedAt: "2026-09-30T20:03:00.000Z",
            },
          ],
        },
      ],
    };
    button("[data-finish-retry]")!.click();
    await expect
      .poll(() => button(`${second} [data-keep-as-tip]`)?.textContent?.trim())
      .toBe("Keep €6.00 as tip");
    const refusal = codeMessage("bill.tip_not_allowed_on_excess");
    vi.mocked(api.keepOverpaidAsTip).mockRejectedValueOnce({
      code: "bill.tip_not_allowed_on_excess",
    });
    button(`${second} [data-keep-as-tip]`)!.click();
    await expect.poll(() => sheet()?.querySelector("wt-form-actions")?.error).toBe(refusal);
    expect(banner(el)?.textContent ?? "").not.toContain(refusal);
    await expect.poll(() => button(`${second} [data-keep-as-tip]`)?.disabled).toBe(false);
    const tip = vi.mocked(api.keepOverpaidAsTip).getMockImplementation()!;
    const submittingTip = held();
    vi.mocked(api.keepOverpaidAsTip).mockImplementationOnce(async (...args) => {
      await submittingTip.call();
      return tip(...args);
    });
    button(`${second} [data-keep-as-tip]`)!.click();
    await expect.poll(() => button("[data-finish-back]")?.disabled).toBe(true);
    sheet()!.dispatchEvent(new CustomEvent("wt-step-sheet-dismiss"));
    await el.updateComplete;
    expect(sheet()).not.toBeNull();
    submittingTip.answer.settle(undefined);
    await expect.poll(() => sheet()?.querySelector("wt-menu-row")?.label).toBe("Bill 2 · €30.00");
    const row = sheet()!.querySelector("wt-menu-row")!.shadowRoot!.querySelector(".row")!;
    expect(getComputedStyle(row).paddingInline).toBe("0px");
    expect(button("[data-finish-settled]")?.disabled).toBe(true);
    expect(api.keepOverpaidAsTip).toHaveBeenCalledWith(
      "wo-check",
      expect.any(String),
      { overpaid: "6.00", tip: "6.00" },
      expect.anything(),
    );

    floorUnavailable = true;
    button('[data-overpaid-bill="wo-4"] [data-keep-as-tip]')!.click();
    await expect.poll(() => button("[data-finish-retry]")?.disabled).toBe(false);
    expect(sheet()!.querySelectorAll("[data-overpaid-bill]")).toHaveLength(0);
    expect(button("[data-finish-settled]")?.disabled).toBe(true);
    floorUnavailable = false;
    button("[data-finish-retry]")!.click();
    await expect.poll(() => button("[data-finish-settled]")?.disabled).toBe(false);
    expect(api.finishTable).toHaveBeenCalledOnce();
    button("[data-finish-settled]")!.click();
    await expect
      .poll(() => vi.mocked(api.finishTable).mock.calls.at(-1)?.slice(0, 2))
      .toEqual(["v1", 5]);
    expect(api.finishTable).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["bill.refund_in_progress", {}, 390, 844],
    ["order.payment_in_flight", { reserved: "1.00" }, 390, 844],
    ["bill.refund_in_progress", {}, 844, 390],
  ] as const)(
    "says %s once in Finish, in a box clear of Try again, when Keep as tip finds it (%o, %i×%i)",
    async (code, held, width, height) => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const card = cardPaymentOf({ id: "card", applied: "19.00" });
      const free = balanceOf({
        total: "14.00",
        received: "19.00",
        outstanding: "-5.00",
        overpaid: "5.00",
        payments: [card],
      });
      const refund: BillRefundView = {
        id: "refund-1",
        paymentId: "card",
        submissionId: "submission-1",
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Overpaid",
        state: "pending",
        createdAt: "2026-09-30T20:02:00.000Z",
        completedAt: null,
      };
      const waiting: BillBalance =
        "reserved" in held
          ? { ...free, ...held }
          : { ...free, payments: [{ ...card, refunds: [refund] }] };
      let balance = free;
      const { el } = await mountFinish({
        getTill: vi.fn().mockResolvedValue({ ...till, tipsEnabled: true }),
        finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            { ...tabBill, outstanding: "-5.00", overpaid: "5.00", hasPayments: true },
          ]),
        getBillBalance: vi.fn(async () => balance),
        keepOverpaidAsTip: vi.fn(async () => {
          balance = waiting;
          throw { code, status: 409 };
        }),
      });
      await openFinish(el);
      const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
      const tip = () =>
        sheet()?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-keep-as-tip]");
      await expect.poll(() => tip()?.disabled).toBe(false);
      tip()!.click();
      await expect
        .poll(() => sheet()?.querySelector("wt-form-actions")?.error)
        .toBe(codeMessage(code));
      const retry = () => sheet()!.querySelector<HTMLElement>("[data-finish-retry]");
      await expect.poll(retry).not.toBeNull();
      expect(sheet()!.textContent).not.toContain(codeMessage(code));

      const box = await shownFootRefusal(sheet()!);
      expect(box.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        retry()!.getBoundingClientRect().bottom + 15.5,
      );

      retry()!.click();
      await expect
        .poll(() => sheet()!.querySelector("[role=status]")?.textContent)
        .toBe(codeMessage(code));
      expect(sheet()!.querySelector("wt-form-actions")!.error).toBe("");
    },
  );

  it("closes Finish's overpaid question at once on Escape, and it slides away", async () => {
    const balance = balanceOf({
      total: "14.00",
      received: "19.00",
      outstanding: "-5.00",
      overpaid: "5.00",
      payments: [paymentOf({ id: "cash", applied: "19.00", tendered: "19.00" })],
    });
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      getPartyBills: vi.fn().mockResolvedValue([
        {
          ...tabBill,
          outstanding: balance.outstanding,
          overpaid: balance.overpaid,
          hasPayments: true,
        },
      ]),
      getBillBalance: vi.fn().mockResolvedValue(balance),
    });
    el.style.setProperty("--wt-duration-move", "9s");
    await openFinish(el);
    const sheet = () => el.shadowRoot!.querySelector<HTMLElement>("[data-finish-overpaid]");
    await expect.poll(() => sheet()?.querySelector("[data-give-back]")).toBeTruthy();
    const shown = sheet()!;
    await endSlideOf(shown);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(shown.inert || !shown.isConnected).toBe(true));
    await expectSlidesAway(shown);
    expect(sheet()).toBeNull();
  });

  it("offers only the card portion as a tip in Finish while offering the whole excess for refund", async () => {
    const balance = balanceOf({
      total: "14.00",
      received: "19.00",
      outstanding: "-5.00",
      overpaid: "5.00",
      payments: [
        paymentOf({ id: "cash", applied: "16.00", tendered: "16.00" }),
        cardPaymentOf({ id: "card", applied: "3.00" }),
      ],
    });
    const keepOverpaidAsTip = vi.fn().mockResolvedValue(balance);
    const { el } = await mountFinish({
      getTill: vi.fn().mockResolvedValue({ ...till, tipsEnabled: true }),
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      getPartyBills: vi.fn().mockResolvedValue([
        {
          ...tabBill,
          outstanding: balance.outstanding,
          overpaid: balance.overpaid,
          hasPayments: true,
        },
      ]),
      getBillBalance: vi.fn().mockResolvedValue(balance),
      keepOverpaidAsTip,
    });
    await openFinish(el);
    const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    const tip = () => sheet()?.querySelector<HTMLElement>("[data-keep-as-tip]");
    await expect.poll(() => tip()?.textContent?.trim()).toBe("Keep €3.00 as tip");
    expect(sheet()!.querySelector("wt-card p")?.textContent?.trim()).toBe(
      "Bill 1 is overpaid by €5.00.",
    );
    expect(sheet()!.querySelector("[data-give-back]")?.textContent?.trim()).toBe("Refund €5.00");
    tip()!.click();
    await expect
      .poll(() => keepOverpaidAsTip.mock.calls[0]?.[2])
      .toEqual({
        overpaid: "5.00",
        tip: "3.00",
      });
  });

  it.each([
    { tipsEnabled: false, total: "14.00", received: "16.00", method: "card" },
    {
      tipsEnabled: true,
      total: "14.00",
      received: "16.00",
      method: "cash",
    },
    {
      tipsEnabled: true,
      total: "0.00",
      received: "2.00",
      method: "card",
    },
  ] as const)(
    "offers Refund without a tip on an ineligible bill ($tipsEnabled, $method, $total)",
    async ({ tipsEnabled, total, received, method }) => {
      const { el } = await mountFinish({
        getTill: vi.fn().mockResolvedValue({ ...till, tipsEnabled }),
        finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            { ...tabBill, total, outstanding: "0.00", overpaid: "2.00", hasPayments: true },
          ]),
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            total,
            received,
            outstanding: "0.00",
            overpaid: "2.00",
            payments: [
              paymentOf({
                method,
                applied: received,
                tendered: method === "cash" ? received : null,
              }),
            ],
          }),
        ),
      });
      await openFinish(el);
      const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
      await expect.poll(() => sheet()?.querySelector("[data-give-back]")).toBeTruthy();
      expect(sheet()!.querySelector("[data-keep-as-tip]")).toBeNull();
      expect(sheet()!.querySelector("wt-form-actions")!.error).toBe("");
      expect(sheet()!.querySelector("wt-card p")?.textContent?.trim()).toBe(
        "Bill 1 is overpaid by €2.00.",
      );
      expect(sheet()!.querySelector("wt-card [role=status]")).toBeNull();
    },
  );

  it("puts the reason inside each Finish card when no payment can be refunded", async () => {
    const bills = [tabBill, checkBill].map((bill) => ({
      ...bill,
      hasPayments: true,
      outstanding: "-2.00",
      overpaid: "2.00",
    }));
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      getPartyBills: vi.fn().mockResolvedValue(bills),
      getBillBalance: vi.fn(async (id: string) => {
        const bill = bills.find(({ workingOrderId }) => workingOrderId === id)!;
        return balanceOf({
          workingOrderId: id,
          total: bill.total,
          received: id === tabBill.workingOrderId ? "16.00" : "32.00",
          outstanding: bill.outstanding,
          overpaid: bill.overpaid,
          payments: [
            paymentOf({
              applied: id === tabBill.workingOrderId ? "16.00" : "32.00",
              hasTicket: true,
              saleId: `advance-${id}`,
            }),
          ],
        });
      }),
    });
    await openFinish(el);
    const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    await expect.poll(() => sheet()?.querySelectorAll("wt-card [role=status]").length).toBe(2);
    for (const { workingOrderId } of bills) {
      const card = sheet()!
        .querySelector(`[data-overpaid-bill="${workingOrderId}"]`)!
        .closest("wt-card")!;
      expect(card.querySelector("[role=status]")!.textContent?.trim()).toBe(
        "The extra was paid as an advance.",
      );
      expect(card.querySelector(".bill-money-actions")).toBeNull();
    }
    expect(sheet()!.querySelector("wt-form-actions")!.error).toBe("");
    expect(
      sheet()!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-finish-settled]")!.disabled,
    ).toBe(true);
  });

  it.each([false, true])(
    "opens the ordinary refund from Finish after the receipt was issued (day closed: %s)",
    async (dayClosed) => {
      const balance = balanceOf({
        status: "placed",
        ...(dayClosed && { dayClosed: true }),
        saleId: "issued-sale",
        total: "14.00",
        received: "16.00",
        outstanding: "-2.00",
        overpaid: "2.00",
        payments: [
          paymentOf({
            method: "card",
            entry: "manual",
            applied: "16.00",
            tendered: null,
            change: null,
          }),
        ],
      });
      const { el } = await mountFinish({
        getTill: vi.fn().mockResolvedValue({ ...till, tipsEnabled: true }),
        finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        getPartyBills: vi.fn().mockResolvedValue([
          {
            ...tabBill,
            status: balance.status,
            hasPayments: true,
            invoiceNumber: "A/45",
            receiptAvailable: true,
            outstanding: balance.outstanding,
            overpaid: balance.overpaid,
          },
        ]),
        getBillBalance: vi.fn().mockResolvedValue(balance),
      });
      await openFinish(el);
      const button = () =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-finish-overpaid] [data-give-back]",
        );
      await expect.poll(() => button()?.disabled).toBe(false);
      expect(
        button()!
          .closest("wt-card")
          ?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-keep-as-tip]")?.disabled,
      ).toBe(false);
      button()!.click();
      const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
      await expect.poll(() => refund()?.suggested).toBe("2.00");
      expect(refund()!.payment.id).toBe("pay-1");
      expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
    },
  );

  it("returns to Take payment when a family bill becomes outstanding before confirmation", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValueOnce({ code: "party.bill_outstanding" }),
    });
    await openFinish(el);
    const floorRead = vi.mocked(api.getTablesState);
    const before = floorRead.mock.calls.length;
    await choose(el);
    expect(floorRead.mock.calls.length).toBeGreaterThan(before);
    expect(finishDialog(el)).toBeNull();
    expect(tableOrder(el)?.finishRefused).toBe(true);
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
  });

  it("keeps a failed reason retry open and allows a later successful read", async () => {
    const reasons = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue([]);
    const { el } = await mountFinish({ listAdjustmentReasons: reasons });
    await openFinish(el);
    emit(finishDialog(el)!, "finish-table-reasons");
    await flush(el, 6);
    expect(finishDialog(el)!.reasons).toBeNull();
    expect(finishDialog(el)!.reasonsLoading).toBe(false);
    expect(finishDialog(el)!.refusal).toBe(t("adjust.reasons_error"));
    emit(finishDialog(el)!, "finish-table-reasons");
    await flush(el, 6);
    expect(finishDialog(el)!.reasons).toEqual([]);
    expect(finishDialog(el)!.refusal).toBe("");
    expect(api.finishTable).toHaveBeenCalledOnce();
  });

  it("keeps only one reason retry in flight and ignores its answer after closing", async () => {
    const pending = held();
    const reasons = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockImplementation(() => pending.call());
    const { el } = await mountFinish({ listAdjustmentReasons: reasons });
    await openFinish(el);
    const dialog = finishDialog(el)!;
    emit(dialog, "finish-table-reasons");
    emit(dialog, "finish-table-reasons");
    await flush(el);
    expect(reasons).toHaveBeenCalledTimes(2);
    expect(finishDialog(el)!.reasonsLoading).toBe(true);
    emit(dialog, "finish-table-close");
    pending.answer.settle([]);
    await flush(el, 8);
    expect(finishDialog(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
    expect(api.finishTable).toHaveBeenCalledOnce();
  });

  it.each(["sale", "value", "quantity"] as const)(
    "offers cancellation without a guessed refund when the filed %s is missing or empty",
    async (missing) => {
      const value = consent();
      if (missing === "sale") delete value.saleId;
      if (missing === "value") delete value.refundValue;
      if (missing === "quantity") value.refundValue!.quantity = "0.000";
      const { el } = await mountFinish({ getCancellation: vi.fn().mockResolvedValue(value) });
      await openFinish(el);
      expect(finishDialog(el)!.refunds).toEqual({});
      expect(finishDialog(el)!.shadowRoot!.querySelector('input[name="refund"]')).toBeNull();
      if (missing !== "quantity") expect(api.getRefundableTenders).not.toHaveBeenCalled();
      await choose(el);
      expect(
        (vi.mocked(api.finishTable).mock.calls[1]![3] as FinishTableResolution).cancellations,
      ).toEqual([
        {
          lineId: "line-1",
          quantity: "1.000",
          expectedBillRevision: 0,
          expectedContext: dish().context,
          reasonId: "r-cancel",
        },
      ]);
      expect(tableOrder(el)).toBeNull();
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    },
  );

  it("rereads a family payment refusal without closing or opening a refund", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValueOnce({ code: "bill.payments_received" }),
    });
    await openFinish(el);
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;
    await choose(el, true);
    expect(finishDialog(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
    expect(banner(el)?.textContent).toContain(t("table.finish_bill_holds_money"));
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
  });

  it.each(["success", "refusal"] as const)(
    "ignores a late Finish confirmation %s after another table opens",
    async (outcome) => {
      const pending = held();
      const { el } = await mountFinish({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal())
          .mockImplementation(() => pending.call()),
      });
      await openFinish(el);
      await choose(el, true);
      emit(tableOrder(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el, 8);
      expect(tableOrder(el)?.party?.id).toBe("v7");
      if (outcome === "success") pending.answer.settle({ state: "closed" });
      else pending.answer.refuse({ code: "party.bill_outstanding" });
      await flush(el, 8);
      expect(tableOrder(el)?.party?.id).toBe("v7");
      expect(finishDialog(el)).toBeNull();
      expect(banner(el)).toBeNull();
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    },
  );

  it("retains a failed receipt choice after closing and opens it on an explicit retry", async () => {
    const receipt = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(saleResult);
    const { el } = await mountFinish({ getTransactionReceipt: receipt });
    await openFinish(el);
    await choose(el, true);
    expect(tableOrder(el)).toBeNull();
    expect(giving(el)).toBeNull();
    const choice = el.shadowRoot!.querySelector<HTMLElement>('[data-finish-refund="sale-wo-4"]')!;
    expect(choice).not.toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("find_bill.invoice_load_failed"));
    await userEvent.click(choice);
    await flush(el, 10);
    expect(receipt).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-finish-refund]")).toBeNull();
    expect(giving(el)).not.toBeNull();
    expect(api.refundTransaction).not.toHaveBeenCalled();
  });

  it.each(["back", "close"] as const)(
    "dismisses the remaining receipt choices with %s without initiating a refund",
    async (action) => {
      const { el } = await mountFinish({ getTransactionReceipt: vi.fn().mockRejectedValue({}) });
      await openFinish(el);
      await choose(el, true);
      const choice = el.shadowRoot!.querySelector<HTMLElement>("[data-finish-refund]")!;
      const dialog = choice.closest("wt-dialog")!;
      expect(dialog).not.toBeNull();
      if (action === "close") emit(dialog, "wt-close");
      else await userEvent.click(dialog.querySelector<HTMLElement>('[slot="cancel"]')!);
      await flush(el, 6);
      expect(el.shadowRoot!.querySelector("[data-finish-refund]")).toBeNull();
      expect(tableOrder(el)).toBeNull();
      expect(api.getTransactionReceipt).toHaveBeenCalledOnce();
      expect(api.refundTransaction).not.toHaveBeenCalled();
    },
  );

  for (const locale of ["en", "es"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280]) {
        it(`paid Finish is accessible in ${locale}/${theme}/${width}`, async () => {
          const previousWidth = innerWidth,
            previousHeight = innerHeight;
          const bodyBackground = document.body.style.background;
          const documentBackground = document.documentElement.style.background;
          await page.viewport(width, 844);
          try {
            const rows = [dish(), dish("line-2", "wo-check")];
            const finish = vi
              .fn()
              .mockRejectedValueOnce(refusal(rows))
              .mockRejectedValueOnce({ code: "authorization.not_permitted" })
              .mockResolvedValue({ state: "closed" });
            const { el, host } = await mountFinish({ finishTable: finish });
            host.setAttribute("data-theme", theme);
            document.body.style.background = getComputedStyle(host).backgroundColor;
            document.documentElement.style.background = getComputedStyle(host).backgroundColor;
            await openPartyTable(el);
            setLocale(locale);
            await flush(el);
            emit(tableOrder(el)!, "finish-table");
            await flush(el, 8);
            const dialog = finishDialog(el)!;
            expect(dialog.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe(
              locale === "es" ? "2 platos sin servir" : "2 dishes not served",
            );
            await expectNoA11yViolations(dialog);
            expect(innerWidth).toBe(width);
            for (const selector of ["[data-confirm]", "[data-close]"]) {
              const button =
                dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;
              const bounds = (
                selector === "[data-close]"
                  ? panelBackButton(button)
                  : button.shadowRoot!.querySelector("button")!
              ).getBoundingClientRect();
              expect(bounds.left).toBeGreaterThanOrEqual(0);
              expect(bounds.right).toBeLessThanOrEqual(width);
              expect(bounds.top).toBeGreaterThanOrEqual(0);
              expect(bounds.bottom).toBeLessThanOrEqual(844);
            }
            await page.screenshot({
              path: `__screenshots__/a773-finish-app/dishes-${locale}-${theme}-${width}.png`,
            });
            await choose(el, true);
            expect(approval(el)).not.toBeNull();
            await expectNoA11yViolations(approval(el)!);
            await page.screenshot({
              path: `__screenshots__/a773-finish-app/approval-${locale}-${theme}-${width}.png`,
            });
            emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
            await flush(el, 10);
            expect([...el.shadowRoot!.querySelectorAll("[data-finish-refund]")]).toHaveLength(2);
            const chooser = el
              .shadowRoot!.querySelector("[data-finish-refund]")!
              .closest("wt-dialog")!;
            await expectNoA11yViolations(chooser);
            for (const button of chooser.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
              "wt-button",
            )) {
              const bounds = button.shadowRoot!.querySelector("button")!.getBoundingClientRect();
              expect(bounds.left).toBeGreaterThanOrEqual(0);
              expect(bounds.right).toBeLessThanOrEqual(width);
            }
            await page.screenshot({
              path: `__screenshots__/a773-finish-app/receipts-${locale}-${theme}-${width}.png`,
            });
          } finally {
            setLocale("en");
            document.body.style.background = bodyBackground;
            document.documentElement.style.background = documentBackground;
            await page.viewport(previousWidth, previousHeight);
          }
        });
      }

  it("returns a changed editing refusal from the PIN prompt without sending stale authority", async () => {
    let changed = false;
    const listDrafts = vi.fn(async () => {
      const snapshot = await drafts.listDrafts("v1");
      if (changed) snapshot.billEdits.find((row) => row.billId === "wo-check")!.editorVersion++;
      return snapshot;
    });
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValue({ code: "authorization.not_permitted" });
    const { el } = await mountFinish({ finishTable: finish, listDrafts });
    await openFinish(el);
    await choose(el, true);
    expect(approval(el)).not.toBeNull();
    changed = true;
    const count = listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(count);
    await flush(el, 6);
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
    await flush(el, 6);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(approval(el)).toBeNull();
    expect(finishDialog(el)!.busy).toBe(false);
    expect(finishDialog(el)!.refusal).toBe(codeMessage("draft.out_of_date"));
  });

  describe("collect at the counter", () => {
    const rows = [
      { ...dish("line-3", "wo-check"), billRevision: 5 },
      { ...dish("line-1", "wo-4"), billRevision: 2 },
      { ...dish("line-2", "wo-4"), billRevision: 2 },
    ];
    const toast = (el: TillApp) =>
      el.shadowRoot!.querySelector<HTMLElement & { open: boolean; message: string }>(
        "wt-toast[data-submitted-toast]",
      );
    async function mountCollect(overrides: Record<string, unknown> = {}) {
      return mountFinish({
        finishTable: vi.fn().mockRejectedValueOnce(refusal(rows)).mockResolvedValue({
          state: "closed",
        }),
        getCancellation: vi.fn(async (_p: string, id: string) =>
          consent(rows.find((row) => row.lineId === id)!),
        ),
        ...overrides,
      });
    }
    async function collect(el: TillApp) {
      const dialog = finishDialog(el)!;
      expect(dialog).not.toBeNull();
      await dialog.updateComplete;
      await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-collect]")!);
      await flush(el, 10);
    }

    it("sends the counter collection with each bill once and the revision it read, and leaves the table", async () => {
      const { el } = await mountCollect();
      await openFinish(el);
      const reads = vi.mocked(api.getTablesState).mock.calls.length;
      await collect(el);
      expect(api.finishTable).toHaveBeenCalledTimes(2);
      const call = vi.mocked(api.finishTable).mock.calls[1]!;
      expect(call.slice(0, 3)).toEqual(["v1", 3, closingEdits]);
      expect(call[3]).toEqual({
        submissionId: expect.any(String),
        collect: {
          bills: [
            { billId: "wo-4", expectedBillRevision: 2 },
            { billId: "wo-check", expectedBillRevision: 5 },
          ],
        },
      });
      expect(call[3]).not.toHaveProperty("cancellations");
      expect(finishDialog(el)).toBeNull();
      expect(tableOrder(el)).toBeNull();
      expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
    });

    it("says the order moved to the counter", async () => {
      const { el } = await mountCollect();
      await openFinish(el);
      await collect(el);
      expect(toast(el)!.open).toBe(true);
      expect(toast(el)!.message).toBe(t("station.notice.moved_to_counter"));
    });

    it("re-reads the waiting orders", async () => {
      const { el } = await mountCollect();
      await openFinish(el);
      const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
      await collect(el);
      expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads + 1);
      expect(vi.mocked(api.finishTable).mock.invocationCallOrder.at(-1)!).toBeLessThan(
        vi.mocked(api.listCounterWaiting).mock.invocationCallOrder.at(-1)!,
      );
    });

    it("re-reads the waiting orders and says the move stands when they cannot be read", async () => {
      const { el } = await mountCollect();
      await openFinish(el);
      vi.mocked(api.listCounterWaiting).mockRejectedValue(new TypeError("Failed to fetch"));
      await collect(el);
      expect(
        el
          .shadowRoot!.querySelector('[data-refresh-notice="waiting"] .refresh-message')!
          .textContent!.trim(),
      ).toBe(t("refresh.waiting_after_move"));
    });

    it("says nothing and reads no waiting orders when the answer comes after a sign-out", async () => {
      const pending = held();
      const { el } = await mountCollect({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal(rows))
          .mockImplementation(() => pending.call()),
      });
      await openFinish(el);
      await collect(el);
      expect(api.finishTable).toHaveBeenCalledTimes(2);
      emit(tableOrder(el)!, "logout");
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
      await flush(el, 8);
      const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;

      pending.answer.settle({ state: "closed" });
      await flush(el, 10);

      expect(toast(el)?.open ?? false).toBe(false);
      expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
    });

    const lost = () => [1, 2, 3].map(() => new TypeError("Failed to fetch"));
    function lostThenClosed() {
      const finish = vi.fn().mockRejectedValueOnce(refusal(rows));
      for (const error of lost()) finish.mockRejectedValueOnce(error);
      return finish.mockResolvedValue({ state: "closed" });
    }
    const choice = () => ({
      cancellations: rows.map((row) => ({
        lineId: row.lineId,
        quantity: row.quantity,
        expectedBillRevision: row.billRevision,
        expectedContext: structuredClone(row.context),
        reasonId: "r-cancel",
      })),
    });

    it("re-reads the dishes when the set changed", async () => {
      const changed = { ...dish("line-4", "wo-check"), billRevision: 6 };
      const finish = vi
        .fn()
        .mockRejectedValueOnce(refusal(rows))
        .mockRejectedValueOnce(refusal([changed]))
        .mockResolvedValue({ state: "closed" });
      const { el } = await mountCollect({
        finishTable: finish,
        getCancellation: vi.fn(async (_p: string, id: string) =>
          consent([...rows, changed].find((row) => row.lineId === id)!),
        ),
      });
      await openFinish(el);
      await collect(el);
      expect(finish).toHaveBeenCalledTimes(2);
      expect(tableOrder(el)).not.toBeNull();
      expect(finishDialog(el)!.dishes).toEqual([changed]);
      expect(finishDialog(el)!.collectPending).toBe(false);
      expect(toast(el)?.open ?? false).toBe(false);
      await collect(el);
      expect(finish).toHaveBeenCalledTimes(3);
      expect(finish.mock.calls[2]![3]).toEqual({
        submissionId: expect.any(String),
        collect: { bills: [{ billId: "wo-check", expectedBillRevision: 6 }] },
      });
      expect(finish.mock.calls[2]![3].submissionId).not.toBe(finish.mock.calls[1]![3].submissionId);
      expect(tableOrder(el)).toBeNull();
    });

    it("shows a refusal in the dialog", async () => {
      const { el } = await mountCollect({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal(rows))
          .mockRejectedValue({ code: "allergy.unanswered" }),
      });
      await openFinish(el);
      await collect(el);
      expect(api.finishTable).toHaveBeenCalledTimes(2);
      expect(codeMessage("allergy.unanswered")).not.toBe(codeMessage("server.internal"));
      expect(finishDialog(el)!.refusal).toBe(codeMessage("allergy.unanswered"));
      expect(finishDialog(el)!.busy).toBe(false);
      expect(finishDialog(el)!.collectPending).toBe(false);
      expect(finishDialog(el)!.confirmationLocked).toBe(false);
      expect(tableOrder(el)).not.toBeNull();
    });

    it("resends the same collection after a lost answer, and only the collection", async () => {
      const finish = lostThenClosed();
      const { el } = await mountCollect({ finishTable: finish });
      await openFinish(el);
      await collect(el);
      await expect
        .poll(() => finishDialog(el)?.refusal, { timeout: 5000 })
        .toBe(t("adjust.unconfirmed"));
      expect(finish).toHaveBeenCalledTimes(4);
      const dialog = finishDialog(el)!;
      expect(dialog.collectPending).toBe(true);
      expect(dialog.confirmationLocked).toBe(true);
      emit(dialog, "finish-table-choice", choice());
      await flush(el, 8);
      expect(finish).toHaveBeenCalledTimes(4);
      await dialog.updateComplete;
      await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-collect]")!);
      await flush(el, 10);
      expect(finish).toHaveBeenCalledTimes(5);
      expect(finish.mock.calls[4]![3]).toEqual(finish.mock.calls[1]![3]);
      expect(finish.mock.calls[4]![3]).toHaveProperty("collect");
      expect(tableOrder(el)).toBeNull();
    });

    it("a cancel left unconfirmed cannot be turned into a collection", async () => {
      const finish = lostThenClosed();
      const { el } = await mountCollect({ finishTable: finish });
      await openFinish(el);
      await choose(el);
      await expect
        .poll(() => finishDialog(el)?.refusal, { timeout: 5000 })
        .toBe(t("adjust.unconfirmed"));
      expect(finish).toHaveBeenCalledTimes(4);
      const dialog = finishDialog(el)!;
      expect(dialog.collectPending).toBe(false);
      expect(dialog.confirmationLocked).toBe(true);
      emit(dialog, "finish-table-collect", {});
      await flush(el, 8);
      expect(finish).toHaveBeenCalledTimes(4);
      await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
      await flush(el, 10);
      expect(finish).toHaveBeenCalledTimes(5);
      expect(finish.mock.calls[4]![3]).toEqual(finish.mock.calls[1]![3]);
      expect(finish.mock.calls[4]![3]).toHaveProperty("cancellations");
      expect(tableOrder(el)).toBeNull();
    });

    it("opens no refund and asks no PIN", async () => {
      const { el } = await mountCollect();
      const dialog = await openFinish(el);
      await dialog!.updateComplete;
      const ticks = [
        ...dialog!.shadowRoot!.querySelectorAll<HTMLInputElement>('input[name="refund"]'),
      ];
      expect(ticks.some((input) => input.checked)).toBe(true);
      await collect(el);
      expect(api.finishTable).toHaveBeenCalledTimes(2);
      expect(tableOrder(el)).toBeNull();
      expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
      expect(approval(el)).toBeNull();
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
      expect(giving(el)).toBeNull();
    });
  });
});

describe("till-app: a printed full invoice naming a customer", () => {
  const recipient = {
    taxId: "B12345678",
    legalName: "Acme SL",
    address: "Calle 1",
    countryCode: "ES",
  };
  const fullInvoice: PartyBill = {
    ...checkBill,
    status: "placed",
    receiptAvailable: true,
    invoiceType: "F1",
    recipient,
    invoiceNumber: "F/7",
    correctives: [],
  };
  const credited: PartyBill = {
    ...fullInvoice,
    billNumber: null,
    status: "abandoned",
    outstanding: "0.00",
    correctives: ["FR/4"],
  };
  const reopened: PartyBill = {
    ...checkBill,
    workingOrderId: "wo-split",
    billNumber: 3,
    invoiceType: "F1",
    recipient,
    reopenedFrom: "wo-check",
  };
  const dialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillCancelCreditDialog>("till-cancel-credit-dialog");
  const said = (el: TillApp, selector: string) =>
    dialog(el)!.shadowRoot!.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ??
    null;
  const menuItem = (el: TillApp, selector: string) =>
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-table-menu] ${selector}`);

  function server(printed: PartyBill = fullInvoice) {
    let bills: PartyBill[] = [tabBill, printed];
    return {
      getPartyBills: vi.fn(async () => bills),
      cancelOrder: vi.fn(async () => {
        bills = [tabBill, credited];
        return { filed: "corrective" as const };
      }),
      splitAfterPrint: vi.fn(async () => {
        bills = [tabBill, credited, reopened];
        return { billId: "wo-split", correctiveNumber: "FR/4" };
      }),
    };
  }

  async function openBill(printed: PartyBill = fullInvoice) {
    const mounted = await mountApp({
      listCancelCreditAuthorizers: vi
        .fn()
        .mockResolvedValue([{ personId: "sup-1", displayName: "Luis" }]),
      ...server(printed),
    });
    await openPartyTable(mounted.el);
    const order = tableOrder(mounted.el)!;
    if (order.orderId !== "wo-check") await switchToBill(order, "wo-check");
    await flush(mounted.el);
    return mounted;
  }

  it("with no payment, the bill's menu offers Nothing was served and Reopen bill", async () => {
    const { el } = await openBill();

    expect(menuItem(el, "[data-cancel-credit]")).not.toBeNull();
    expect(menuItem(el, "[data-split-after-print]")).not.toBeNull();
  });

  it("holding a payment, the bill's menu offers Reopen bill and no Nothing was served", async () => {
    const { el } = await openBill({ ...fullInvoice, hasPayments: true });

    expect(menuItem(el, "[data-cancel-credit]")).toBeNull();
    expect(menuItem(el, "[data-split-after-print]")).not.toBeNull();
  });

  it("Nothing was served names the customer, and when done the corrective invoice's number", async () => {
    const { el } = await openBill();
    menuItem(el, "[data-cancel-credit]")!.click();
    await flush(el);

    expect(said(el, "[data-cancel-credit-scope]")).toBe(
      "Only when nothing was served. This cancels the invoice and sends Acme SL an invoice confirming the cancellation.",
    );
    expect(said(el, "[data-cancel-credit-next]")).toBe(t("cancel_credit.approval_full"));
    const input = dialog(el)!
      .shadowRoot!.querySelector('wt-input[name="reason"]')!
      .shadowRoot!.querySelector("input")!;
    input.value = "Wrong customer";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
    await flush(el, 6);

    await expect
      .poll(() => said(el, "[data-cancel-credit-done]"))
      .toBe("The bill is cancelled. Cancellation invoice FR/4 for Acme SL issued.");
  });

  it("Reopen bill names the customer, and when done the corrective invoice's number it was answered", async () => {
    const { el } = await openBill();
    menuItem(el, "[data-split-after-print]")!.click();
    await flush(el);

    expect(said(el, "[data-cancel-credit-scope]")).toBe(
      "This cancels the invoice to Acme SL and reopens the bill. The reopened bill, and each new bill you move its dishes to, starts as a full invoice to Acme SL.",
    );
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
    await flush(el, 8);

    expect(said(el, "[data-cancel-credit-done]")).toBe(
      "The invoice to Acme SL is cancelled and the bill reopened. Cancellation invoice FR/4.",
    );
  });

  it("Reopen bill on a moved invoice names the customer it was moved to", async () => {
    const { el } = await openBill({ ...fullInvoice, latestCustomer: "Lighthouse Supplies SA" });
    menuItem(el, "[data-split-after-print]")!.click();
    await flush(el);

    expect(said(el, "[data-cancel-credit-scope]")).toBe(
      "This cancels the invoice to Lighthouse Supplies SA and reopens the bill. The reopened bill, and each new bill you move its dishes to, starts as a full invoice to Lighthouse Supplies SA.",
    );
  });
});
