import { deferred } from "../test/clock-app.js";
import { sentCurrent, sentDish, sentGroup } from "../test/sent-row-fixtures.js";
import { bill as setMenuBill } from "../test/set-menu-widgets.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import {
  balanceOf,
  cardPaymentOf,
  expectRefundRows,
  paymentOf,
  openDialog,
  takenOf,
  typeCash,
  takeBillPaymentFromDialog,
  cash as cashForTest,
} from "../test/bill-pay-app.js";
import type { FinishTableResolution } from "./api/finish-table-types.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { endSlideOf, slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";

import {
  cancelReason,
  expectNoA11yViolations,
  expectSlidesAway,
  pageAt,
  resetPage,
  usePhoneFont,
} from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import { fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCancelCreditDialog } from "./widgets/cancel-credit-dialog.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { billNumberLabel } from "./state/bill-state.js";
import type { PartyBill, TableState } from "./api/floor-api.js";
import type { BillRefundView, BillBalance, BillPaymentView } from "./api/payments-api.js";
import {
  seated,
  table4,
  table7,
  table9,
  tabBill,
  tabLine,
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
  floor,
  toFloor,
  tableOrder,
  banner,
  openPartyTable,
  closingEdits,
  held,
} from "../test/party-app-fixture.js";

describe("till-app: reopening a bill left unpaid", () => {
  const invoiced: PartyBill = {
    ...checkBill,
    status: "placed",
    receiptAvailable: true,
    invoiceNumber: "A/12",
    leftUnpaid: true,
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
      /** Cancelled on another till, and another bill opened at the table since. */
      cancelledElsewhereThenNewBill: (total = "18.00") => {
        bills = [tabBill, cancelled, { ...unrelated, total, outstanding: total }];
      },
      /** Cancelled on another till: the bill is cancelled and no new bill opens. */
      cancelledElsewhere: () => {
        bills = [tabBill, cancelled];
      },
      /** Cancelled on another till for the party's only bill in use: the server opens it a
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

  it("opens, splits, says the receipt is cancelled and opens the new bill", async () => {
    const server = billServer();
    const { el } = await openSplit(server);

    expect(dialog(el)!.invoiceNumber).toBe("A/12");
    expect(server.splitAfterPrint).not.toHaveBeenCalled();
    await confirmSplit(el);

    expect(server.splitAfterPrint.mock.calls).toEqual([
      ["wo-check", { signal: expect.any(AbortSignal) }],
    ]);
    expect(doneText(el)).toBe(SPLIT_DONE);
    await expect.poll(() => tableOrder(el)!.orderId).toBe("wo-split");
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
    const server = billServer(async () => {
      throw { code: "authorization.not_permitted", status: 403 };
    });
    const { el } = await openSplit(server);
    await confirmSplit(el);

    expect(bottom(el)).not.toBe("");
    expect(dialog(el)!.busy).toBe(false);
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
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
    ["order.payment_in_flight", "cancel_credit.refused_payment_in_flight"],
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
  usePressClock();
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
    finishDialog(el)?.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog",
    ) ?? null;
  const refundOf = (id: string, paymentId: string, appliedAmount: string): BillRefundView => ({
    id: `refund-${id}`,
    paymentId,
    submissionId: `refund-submission-${id}`,
    appliedAmount,
    tipAmount: "0.00",
    reason: "Overpaid",
    state: "completed",
    createdAt: "2026-09-30T20:02:00.000Z",
    completedAt: "2026-09-30T20:02:00.000Z",
  });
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
        getBillBalance: vi
          .fn()
          .mockResolvedValue(balanceOf({ status: "settled", outstanding: "0.00", total: "0.00" })),
        listRefundAuthorizers: vi
          .fn()
          .mockResolvedValue([{ personId: "m1", displayName: "Marta" }]),
        refundTransaction: vi.fn(),
        readGiveBack: vi.fn(),
        giveBack: vi.fn(),
        listApprovers: vi.fn().mockResolvedValue([{ personId: "m1", displayName: "Marta" }]),
        refundBillPayment: vi.fn(
          async (billId: string, paymentId: string, body: { appliedAmount: string }) => {
            const refund = refundOf(billId, paymentId, body.appliedAmount);
            return { balance: overpaidBy(billId, "0.00"), refund };
          },
        ),
        ...overrides,
      },
      { smallScreen },
    );
  }
  const giving = (el: TillApp) => el.shadowRoot!.querySelector("till-give-back-dialog");
  const refundWindow = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-bill-refund-dialog"]>(
      "till-bill-refund-dialog",
    );
  /** A bill Finish closed paid over by `overpaid`, held by one cash payment of €40.00. */
  const overpaidBy = (billId: string, overpaid: string) =>
    balanceOf({
      workingOrderId: billId,
      saleId: `sale-${billId}`,
      status: "settled",
      total: "28.00",
      received: (28 + Number(overpaid)).toFixed(2),
      outstanding: `-${overpaid}`,
      overpaid,
      payments: [paymentOf({ id: `pay-${billId}`, applied: "40.00", tendered: "40.00" })],
    });
  const amount = (el: TillApp) =>
    refundWindow(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
      'wt-price-input[name="amount"]',
    )!.value;
  const emptyBalance = (id: string, removed: boolean, excess = "5.50") =>
    balanceOf({
      workingOrderId: id,
      status: removed ? "open" : "settled",
      total: removed ? "0.00" : excess,
      received: excess,
      outstanding: removed ? "-" + excess : "0.00",
      overpaid: removed ? excess : "0.00",
      payments: [paymentOf({ id: "pay-" + id, applied: excess, tendered: excess })],
    });
  function emptiedBill(excess = "5.50") {
    let removed = false;
    const balance = () => emptyBalance("wo-4", removed, excess);
    return {
      remove() {
        removed = true;
        return { state: "open", changedBillIds: ["wo-4"] };
      },
      reads: {
        getPartyBills: async () => [
          { ...tabBill, ...balance(), hasPayments: true, reopened: removed },
          { ...checkBill, status: "settled", outstanding: "0.00", hasPayments: true },
        ],
        readCurrentOrders: async () =>
          sentCurrent(removed ? [] : [sentDish("line-1", { workingOrderId: "wo-4" })]),
        getBillBalance: vi.fn(async (id: string) =>
          id === "wo-4"
            ? balance()
            : balanceOf({ workingOrderId: id, status: "settled", outstanding: "0.00" }),
        ),
      },
    };
  }
  function emptyPair() {
    let removed = false;
    const balance = (id: string) => ({
      ...emptyBalance(id, removed, id === "wo-4" ? "5.50" : "3.00"),
      saleId: "sale-" + id,
    });
    return {
      remove() {
        removed = true;
        return { state: "open", changedBillIds: ["wo-4", "wo-check"] };
      },
      reads: {
        readCurrentOrders: async () => sentCurrent([]),
        getBillBalance: async (id: string) => balance(id),
        getPartyBills: async () =>
          [tabBill, checkBill].map((bill) => ({
            ...bill,
            ...balance(bill.workingOrderId),
            hasPayments: true,
            reopened: removed,
          })),
      },
    };
  }
  const balances = (overpaid: Record<string, string> = { "wo-4": "5.50", "wo-check": "5.50" }) =>
    vi.fn(async (billId: string) => overpaidBy(billId, overpaid[billId] ?? "0.00"));
  /** Gives back what the open refund window suggests, as staff confirm it. */
  async function giveBackOverpaid(el: TillApp) {
    await expect
      .poll(() => refundWindow(el)?.shadowRoot!.querySelector("[data-refund-continue]") ?? null)
      .not.toBeNull();
    refundWindow(el)!.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
    await flush(el, 8);
  }
  async function openFinish(el: TillApp, permissions?: string[]) {
    emit(await openPartyTable(el, "t4", permissions), "finish-table");
    await flush(el, 8);
    const dialog = finishDialog(el);
    if (dialog) await slidIn(slideOf(dialog).sheet);
    return dialog;
  }
  async function serveFromFinish(revision = 3, handsOver = true, released = true) {
    const bill = {
      released,
      workingOrderId: "wo-check",
      quantity: "2.000",
      servedQuantity: "1.000",
    };
    const orders = sentCurrent(
      [
        sentDish("line-2", bill),
        sentDish("other", bill),
        sentDish("unsent", { ...bill, released: false, firedAt: null }),
      ],
      [
        sentGroup(
          "group",
          [sentDish("line-3", bill), sentDish("held", { ...bill, released: false })],
          { state: "fired" },
        ),
      ],
    );
    const rows = ["line-2", "line-3", "held", "unsent"].map((id) => dish(id, "wo-check"));
    rows[0]!.context.components[0]!.id = null;
    rows[2]!.context.components[0]!.id = null;
    rows[3]!.context.components[0]!.id = null;
    const { el } = await mountFinish({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [
          ...till.capabilities,
          "take-cash",
          ...(handsOver ? ["hand-over-orders"] : []),
        ],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({ ...orders, revision }),
      getCancellation: vi.fn(async (_party: string, id: string) =>
        consent(rows.find((row) => row.lineId === id)!),
      ),
      finishTable: vi.fn().mockRejectedValue(refusal(rows)),
      markServed: vi.fn().mockResolvedValue({ revision: 4 }),
    });
    const dialog = await openFinish(el);
    return { el, dialog: dialog! };
  }

  it.each([
    [2, true, true],
    [3, false, true],
    [3, true, false],
  ] as const)(
    "hides Serve Bill 2 at revision %i, handover %s, released %s",
    async (revision, handsOver, released) => {
      const { dialog } = await serveFromFinish(revision, handsOver, released);
      expect(dialog.serveSent).toBeUndefined();
    },
  );

  it("distinguishes sent water without a ticket from a held dish", async () => {
    const { dialog } = await serveFromFinish();
    const text = (id: string) =>
      dialog.shadowRoot!.querySelector(`[data-dish="${id}"] [data-removal]`)!.textContent;
    expect(text("line-2")).toContain("Take it off the bill");
    expect(text("held")).toContain("Still on hold · take it off the bill");
    expect(text("unsent")).toContain("Not sent to the kitchen · take it off the bill");
  });

  it("keeps the serving spinner on Serve, leaving cancellation grey", async () => {
    const { el, dialog } = await serveFromFinish();
    const pending = held();
    vi.mocked(api.markServed).mockImplementationOnce(async () => {
      await pending.call();
      return { revision: 4 };
    });
    const root = dialog.shadowRoot!;
    const serve = root.querySelector<HTMLElement>("[data-mark-served]")!;
    dialog.reasonsLoading = true;
    await dialog.updateComplete;
    expect(serve).toHaveProperty("disabled", true);
    dialog.reasonsLoading = false;
    await dialog.updateComplete;
    serve.click();
    await flush(el, 8);
    try {
      expect(root.querySelector("[data-confirm]")).toMatchObject({
        loading: false,
        disabled: true,
        variant: "secondary",
      });
      expect(root.querySelector("[data-mark-served]")).toMatchObject({
        loading: true,
        disabled: true,
      });
    } finally {
      pending.answer.settle(undefined);
      await flush(el, 8);
    }
  });

  it.each([new TypeError(), { code: "party.out_of_date", partyId: "v1", revision: 4 }])(
    "rereads after a lost or stale Serve Bill 2 answer %o",
    async (error) => {
      const { el, dialog } = await serveFromFinish();
      vi.mocked(api.markServed).mockRejectedValueOnce(error);
      vi.mocked(api.readCurrentOrders).mockClear();
      await dialog.serveSent!();
      await flush(el, 8);
      expect(finishDialog(el)).toBeNull();
      expect(api.readCurrentOrders).toHaveBeenCalled();
    },
  );

  it("keeps the sheet open if Serve Bill 2 is refused", async () => {
    const { dialog } = await serveFromFinish();
    vi.mocked(api.markServed).mockRejectedValueOnce({ code: "group.line_held" });
    await dialog.serveSent!();
    await dialog.updateComplete;
    expect(dialog.refusal).toBe(codeMessage("group.line_held"));
    expect(dialog.busy).toBe(false);
  });

  it("can Serve Bill 2 from Bill 1 without cancelling, refunding or finishing again", async () => {
    const { el, dialog } = await serveFromFinish();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(dialog.serveSent).toBeTypeOf("function");
    await dialog.serveSent!();
    await flush(el, 8);
    expect(api.markServed).toHaveBeenCalledExactlyOnceWith(
      "v1",
      [
        { lineId: "line-2", quantity: "1" },
        { lineId: "line-3", quantity: "1" },
      ],
      { submissionId: expect.any(String), expectedPartyRevision: 3 },
    );
    expect(finishDialog(el)).toBeNull();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(api.finishTable).toHaveBeenCalledOnce();
    expect(api.refundBillPayment).not.toHaveBeenCalled();
    const undo = el.shadowRoot!.querySelector<HTMLElement>(
      "[data-served-toast] [data-undo-served]",
    );
    expect(undo).not.toBeNull();
    undo!.click();
    await flush(el, 8);
    expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
      "v1",
      [
        { lineId: "line-2", quantity: "1" },
        { lineId: "line-3", quantity: "1" },
      ],
      expect.any(Object),
    );
  });

  async function choose(el: TillApp, refund = false) {
    const dialog = finishDialog(el)!;
    expect(dialog).not.toBeNull();
    await dialog.updateComplete;
    await slidIn(slideOf(dialog).sheet);
    dialog.shadowRoot!.querySelector<HTMLButtonElement>("[data-row-choice]")!.click();
    await dialog.updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>('[data-reason="r-cancel"]')!.click();
    await dialog.updateComplete;
    const key = refund ? "cancel.started_no_charge" : "cancel.started_charge";
    for (const card of dialog.shadowRoot!.querySelectorAll<HTMLElement>(`[data-answer="${key}"]`)) {
      if (
        ![...card.closest("[data-dish]")!.querySelectorAll("wt-choice-tile")].some(
          (tile) => tile.selected,
        )
      )
        await userEvent.click(card);
    }
    pastEarlyPress();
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
      expect.objectContaining({ finish: true, signal: expect.any(AbortSignal) }),
    );
    expect(api.getRefundableTenders).not.toHaveBeenCalled();
    expect(api.finishTable).toHaveBeenCalledOnce();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("cancels the complete observed set and closes with every family editing observation", async () => {
    const value = consent();
    delete value.refundValue;
    const { el } = await mountFinish({ getCancellation: vi.fn().mockResolvedValue(value) });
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

  it("removes the charge even on a device that cannot give cash back", async () => {
    const { el } = await mountFinish({ getTill: vi.fn().mockResolvedValue(till) });
    const dialog = await openFinish(el);
    expect(dialog!.refunds).toEqual({ "line-1": "5.50" });
    expect(dialog!.shadowRoot!.querySelector("[data-removal]")).not.toBeNull();
    expect(dialog!.shadowRoot!.textContent).not.toContain(t("cancel_item.refund_at_till"));
    await choose(el, true);
    expect(vi.mocked(api.finishTable).mock.calls[1]![3]!.cancellations[0]).toHaveProperty(
      "removeCharge",
      true,
    );
    expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("retries a failed cancellation read rather than assuming no refund", async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(consent());
    const { el } = await mountFinish({
      getCancellation: read,
      finishTable: vi.fn().mockRejectedValue(refusal()),
    });
    await openFinish(el);
    expect(finishDialog(el)).toBeNull();
    expect(banner(el)).not.toBeNull();
    emit(tableOrder(el)!, "finish-table");
    await flush(el, 8);
    expect(finishDialog(el)).not.toBeNull();
    expect(finishDialog(el)!.refunds).toEqual({ "line-1": "5.50" });
  });

  it("retains a failed reason read and retries it in the dialog", async () => {
    const reasons = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue([]);
    const { el } = await mountFinish({ listAdjustmentReasons: reasons });
    const dialog = await openFinish(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.reasons).toBeNull();
    expect(dialog!.reasonsFailure).toBe("box-unreachable");
    void dialog!.retryReasons!();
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
    expect(opened.shadowRoot!.querySelector("wt-menu-row")!.value).toBe(
      marked ? notServed.name : "",
    );
  });

  it.each(["getCancellation", "listAdjustmentReasons"])(
    "drops late %s answers after API replacement",
    async (method) => {
      const pending = held();
      const { el } = await mountFinish({ [method]: pending.call });
      await openFinish(el);
      el.api = stubApi();
      await flush(el);
      pending.answer.settle(method === "getCancellation" ? consent() : []);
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

  it("opens ordinary Refund after Order removes the last paid dish without moving money", async () => {
    const bill = emptiedBill();
    const read = consent();
    Object.assign(read.context.components[0]!, {
      quantity: "1.000",
      kitchenQuantity: "1.000",
      servedQuantity: "0.000",
    });
    read.refundValue = { quantity: "1.000", gross: "5.50" };
    const { el } = await mountFinish({
      ...bill.reads,
      getCancellation: async () => read,
      cancelItem: async () => {
        bill.remove();
        return { revision: 4 };
      },
    });
    emit(await openPartyTable(el, "t4"), "cancel-item", { lineId: "line-1" });
    await flush(el);
    const sheet = el.shadowRoot!.querySelector("till-cancel-sheet")!;
    expect(refundWindow(el)).toBeNull();
    emit(sheet, "cancel-item-choice", {
      lineId: "line-1",
      quantity: "1",
      outcome: "remove_charge",
      consent: read,
    });
    await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-wo-4");
    expect(refundWindow(el)!.suggested).toBe("5.50");
    expect(api.refundBillPayment).not.toHaveBeenCalled();
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
  });

  it("opens today's refund window on the bill only after the last dish comes off", async () => {
    const pending = held();
    const bill = emptiedBill();
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockImplementation(() => pending.call());
    const { getBillBalance } = bill.reads;
    const { el } = await mountFinish({ finishTable: finish, ...bill.reads });
    await openFinish(el);
    await choose(el, true);
    expect(tableOrder(el)).not.toBeNull();
    const read = getBillBalance.mock.calls.length;
    expect(refundWindow(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-finish-refund]")).toBeNull();
    pending.answer.settle(bill.remove());
    await flush(el, 10);
    expect(tableOrder(el)?.orderId).toBe("wo-4");
    await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-wo-4");
    expect(refundWindow(el)!.suggested).toBe("5.50");
    expect(getBillBalance.mock.calls.slice(read).map(([id]) => id)).toEqual(["wo-4", "wo-4"]);
    expect(api.refundBillPayment).not.toHaveBeenCalled();
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
  });

  it("asks approval to correct the bill from the main action and keeps a wrong PIN retryable without storing it", async () => {
    const bill = emptiedBill();
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValueOnce({ code: "authorization.not_permitted", permission: "sale.rectify" })
      .mockRejectedValueOnce({ code: "pin.invalid" })
      .mockImplementation(bill.remove);
    const { el } = await mountFinish({ finishTable: finish, ...bill.reads });
    await openFinish(el);
    await choose(el, true);
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.rectify", {
      signal: expect.any(AbortSignal),
    });
    expect(approval(el)?.authorizers).toEqual([{ personId: "m1", displayName: "Marta" }]);
    expect(approval(el)?.step).toBe(true);
    expect(finishDialog(el)!.shadowRoot!.querySelector("wt-step-sheet")!.heading).toBe(
      "Approval needed",
    );
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    const first = finish.mock.calls[1]![3];
    expect(first.cancellations[0].removeCharge).toBe(true);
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
    await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-wo-4");
    for (const storage of [localStorage, sessionStorage])
      for (const key of Object.keys(storage)) expect(storage.getItem(key)).not.toContain("7777");
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("asks for Take payments approval to remove a charge and keeps the table open until approved", async () => {
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValue({ code: "authorization.not_permitted", permission: "payment.take" });
    const { el } = await mountFinish({ finishTable: finish });
    await openFinish(el);
    await choose(el, true);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("payment.take", {
      signal: expect.any(AbortSignal),
    });
    expect(approval(el)?.authorizers).toEqual([{ personId: "m1", displayName: "Marta" }]);
    expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("names the refused approver at Finish table", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    await openFinish(el);
    await choose(el, true);
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
    await flush(el, 8);
    expect(finishDialog(el)!.refusal).toBe(
      "This person does not have permission to grant approval.",
    );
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
    expect(dialog.shadowRoot!.querySelector("[data-removal]")).not.toBeNull();
    expect(dialog.shadowRoot!.querySelector("wt-menu-row")!.value).toBe(cancelReason.name);
  });

  it("retries an approver read failure from the retained main action", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValue({ code: "authorization.not_permitted" }),
      listApprovers: vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue([]),
    });
    await openFinish(el);
    await choose(el, true);
    expect(approval(el)).toBeNull();
    expect(finishDialog(el)!.busy).toBe(false);
    expect(finishDialog(el)!.refusal).toBe(codeMessage("server.internal"));
    pastEarlyPress();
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
      listApprovers: vi.fn(
        (_rights: unknown, options?: { signal?: AbortSignal }) =>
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
    dialog.shadowRoot!.querySelector<HTMLButtonElement>("[data-row-choice]")!.click();
    await dialog.updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>('[data-reason="r-cancel"]')!.click();
    await dialog.updateComplete;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.click();
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(api.listApprovers).toHaveBeenCalledOnce();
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
      listApprovers: people.call,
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
    expect(finishDialog(el)!.shadowRoot!.querySelector("wt-menu-row")!.value).toBe("");
    expect(finishDialog(el)!.shadowRoot!.querySelector("wt-choice-tile")!.selected).toBe(false);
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
      const value = consent();
      if (fault === "refund") delete value.refundValue;
      const { el } = await mountFinish({ getCancellation: vi.fn().mockResolvedValue(value) });
      await openFinish(el);
      const cancellation = {
        lineId: "line-1",
        quantity: "1.000",
        expectedBillRevision: 0,
        expectedContext: dish().context,
        reasonId: "r-cancel",
        ...(fault === "refund" ? { removeCharge: true } : {}),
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

  it("shows money already returned and removes only the other unstarted dish", async () => {
    const rows = [dish(), dish("line-2")];
    const finishTable = vi
      .fn()
      .mockRejectedValueOnce(refusal(rows))
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountFinish({
      finishTable,
      getCancellation: vi.fn(async (_p: string, id: string) => ({
        ...consent(rows.find((row) => row.lineId === id)!),
        ...(id === "line-1" && { alreadyRefunded: "5.00" }),
      })),
    });
    const dialog = await openFinish(el);
    const root = dialog!.shadowRoot!;
    expect(root.textContent).toContain("€5.00 already refunded");
    expect(root.querySelectorAll("[data-removal]")).toHaveLength(1);
    expect(root.querySelector('[data-dish="line-2"] [data-removal]')).not.toBeNull();
    await choose(el, true);
    const [first, second] = finishTable.mock.calls[1]![3].cancellations;
    expect(first.removeCharge).not.toBe(true);
    expect(second.removeCharge).toBe(true);
  });

  it("offers each of two dishes on one sale its whole amount", async () => {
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
    expect(dialog!.refunds).toEqual({ "line-1": "5.50", "line-2": "5.50" });
    expect(api.getRefundableTenders).not.toHaveBeenCalled();
  });

  it("counts all dishes on the button and shows the amount on the bill, whatever this device can give back", async () => {
    const gross: Record<string, string> = {
      "line-1": "19.00",
      "line-2": "18.90",
      "line-3": "5.00",
    };
    const rows = Object.keys(gross).map(unserved);
    for (const row of rows) row.context.stage = "started";
    const bill = emptiedBill("37.90");
    const finishTable = vi
      .fn()
      .mockRejectedValueOnce(refusal(rows))
      .mockImplementation(bill.remove);
    const { el } = await mountFinish({
      finishTable,
      ...bill.reads,
      getCancellation: vi.fn(async (_p: string, id: string) => ({
        ...consent(rows.find((row) => row.lineId === id)!),
        refundValue: { quantity: "1.000", gross: gross[id]! },
      })),
      getRefundableTenders: vi.fn().mockResolvedValue([{ ...cash, appliedRemaining: "29.90" }]),
    });
    const root = (await openFinish(el))!.shadowRoot!;
    const tile = (id: string, key: string) =>
      root.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        `[data-dish="${id}"] [data-answer="${key}"]`,
      );
    const press = async (id: string, key: string) => {
      await userEvent.click(tile(id, key)!);
      await flush(el);
      return root.querySelector("[data-confirm]")!.textContent!.trim();
    };
    expect(tile("line-1", "cancel.started_no_charge")!.hint).toBeFalsy();
    expect(tile("line-2", "cancel.started_no_charge")!.hint).toBeFalsy();
    expect(tile("line-3", "cancel.started_no_charge")!.hint).toBeFalsy();
    await press("line-3", "cancel.started_charge");
    await press("line-2", "cancel.started_no_charge");
    expect(await press("line-1", "cancel.started_charge")).toBe("Cancel 3 dishes");
    expect(root.querySelector("dd")?.textContent).toBe("€18.90");
    expect(await press("line-1", "cancel.started_no_charge")).toBe("Cancel 3 dishes");
    expect(root.querySelector("dd")?.textContent).toBe("€37.90");
    await choose(el, true);
    expect(
      finishTable.mock.calls[1]![3].cancellations.map(
        (row: { lineId: string; removeCharge?: true }) => [row.lineId, row.removeCharge],
      ),
    ).toEqual([
      ["line-1", true],
      ["line-2", true],
      ["line-3", undefined],
    ]);
    expect(tableOrder(el)?.orderId).toBe("wo-4");
    await expect.poll(() => refundWindow(el)?.suggested).toBe("37.90");
  });

  function unserved(lineId: string): Dish {
    const row = dish(lineId);
    row.context.components[0]!.quantity = "1.000";
    row.context.components[0]!.kitchenQuantity = "1.000";
    row.context.components[0]!.servedQuantity = "0.000";
    return row;
  }
  async function mountMenuFinish(
    rows: Dish[],
    overrides: Record<string, unknown> & {
      getPartyBills?: ReturnType<typeof emptiedBill>["reads"]["getPartyBills"];
    },
    grouped = rows,
  ) {
    return mountFinish({
      ...overrides,
      getPartyBills: async () => [
        {
          ...tabBill,
          status: "settled",
          outstanding: "0.00",
          hasPayments: true,
          ...(await overrides.getPartyBills?.())?.[0],
          setMenus: {
            ...setMenuBill,
            dishes: grouped.map((row) => ({ ...setMenuBill.dishes[0]!, lineId: row.lineId })),
          },
        },
      ],
      getCancellation: vi.fn(async (_p: string, id: string) => ({
        ...consent(rows.find((row) => row.lineId === id)),
        refundValue: { quantity: "1.000", gross: "0.00" },
      })),
      getBillBalance: overrides.getBillBalance ?? balances({ "wo-4": "19.00" }),
    });
  }

  it.each([true, false])(
    "shows and submits the box's Soup price with free Water served %s",
    async (served) => {
      const water = { ...unserved("water"), needsFinishPreview: true };
      const row = { ...unserved("soup"), needsFinishPreview: true };
      const bill = emptiedBill("6.00");
      const finishTable = vi
        .fn()
        .mockRejectedValueOnce(refusal(served ? [row] : [row, water]))
        .mockImplementation(bill.remove);
      const { el } = await mountFinish({
        finishTable,
        getCancellation: async (_party: string, id: string) =>
          id === "water"
            ? freeWater(water, [])
            : {
                ...consent(row),
                refundValue: { quantity: "1.000", gross: "5.33" },
              },
        previewFinish: async () => ({ overpaid: "6.00" }),
        ...bill.reads,
        readCurrentOrders: async () =>
          sentCurrent(
            served
              ? [
                  sentDish("water", {
                    workingOrderId: "wo-4",
                    netAmount: "0.00",
                    servedQuantity: "1.000",
                  }),
                ]
              : [],
          ),
      });
      const root = (await openFinish(el))!.shadowRoot!;
      expect(root.querySelector("dl")?.textContent).toContain("6.00");
      await choose(el);
      expect(finishTable.mock.calls[1]![3].expectedRefunds).toEqual([
        { billId: "wo-4", overpaid: "6.00" },
      ]);
      expect(tableOrder(el)?.orderId).toBe("wo-4");
      if (served) {
        expect(refundWindow(el)).toBeNull();
        expect(
          tableOrder(el)!.shadowRoot!.querySelector("[data-give-back]")?.textContent,
        ).toContain("6.00");
      } else expect(refundWindow(el)?.suggested).toBe("6.00");
    },
  );

  it("quotes the remaining Soup after the paid Daily breaks up", async () => {
    const rows = [{ ...unserved("soup"), needsFinishPreview: true }];
    const { el } = await mountMenuFinish(
      rows,
      {
        finishTable: vi.fn().mockRejectedValue(refusal(rows)),
        previewFinish: async () => ({ overpaid: "6.00" }),
      },
      [],
    );
    const root = (await openFinish(el))!.shadowRoot!;
    expect(root.querySelector("dl")?.textContent).toContain("6.00");
  });

  it.each([
    ["bill.overpaid", codeMessage("bill.below_advances", "en")],
    [
      "advance.exceeds_bill",
      "The booking's payment (€10.00) is more than this bill would come to (€6.00).",
    ],
    ["bill.dish_holds_goodwill", codeMessage("bill.dish_holds_goodwill", "en")],
  ])("shows %s and lets the charge stay", async (code, message) => {
    const rows = [unserved("sirloin")];
    const finishTable = vi
      .fn()
      .mockRejectedValueOnce(refusal(rows))
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountMenuFinish(rows, {
      finishTable,
      previewFinish: async (_party: string, { selected }: { selected: Dish[] }) => {
        if (!selected.length) return { overpaid: "0.00" };
        throw { code, advances: "10.00", mealTotal: "6.00" };
      },
    });
    const root = (await openFinish(el))!.shadowRoot!;
    expect.soft(root.querySelector("wt-form-actions")!.error).toBe(message);
    expect(root.querySelectorAll("wt-choice-tile")).toHaveLength(2);
    await userEvent.click(
      root.querySelector<HTMLElement>('[data-answer="cancel.paid_still_charge"]')!,
    );
    await flush(el);
    expect(root.querySelector("wt-form-actions")!.error).toBeFalsy();
    await choose(el);
    expect(finishTable.mock.calls[1]![3].cancellations[0]).toEqual(
      expect.objectContaining({ lineId: "sirloin", reasonId: "r-cancel" }),
    );
    expect(finishTable.mock.calls[1]![3].cancellations[0]).not.toHaveProperty("removeCharge");
  });

  it("says a booking's payment is more than an ordinary bill, and lets the charge stay", async () => {
    const finishTable = vi
      .fn()
      .mockRejectedValueOnce(refusal([dish()]))
      .mockRejectedValue({ code: "advance.exceeds_bill", advances: "10.00", mealTotal: "2.00" });
    const { el } = await mountFinish({ finishTable });
    const root = (await openFinish(el))!.shadowRoot!;
    await choose(el, true);
    await expect
      .poll(() => root.querySelector("wt-form-actions")!.error)
      .toBe("The booking's payment (€10.00) is more than this bill would come to (€2.00).");
    root.querySelector<HTMLElement>('[data-answer="cancel.paid_still_charge"]')!.click();
    await flush(el);
    expect(root.querySelector("wt-form-actions")!.error).toBeFalsy();
  });

  it("closes untouched held dishes without discarding changes", async () => {
    const rows = ["soup", "sirloin"].map(unserved);
    const { el } = await mountMenuFinish(rows, {
      finishTable: vi.fn().mockRejectedValue(refusal(rows)),
      previewFinish: async () => ({ overpaid: "11.10" }),
    });
    const root = (await openFinish(el))!.shadowRoot!;
    expect(root.querySelector("dl")?.textContent).toContain("11.10");
    await userEvent.click(
      root.querySelector("wt-step-sheet")!.shadowRoot!.querySelector("wt-icon-button")!,
    );
    await flush(el, 8);
    expect(finishDialog(el)).toBeNull();
  });

  it("refreshes the table when menu prices are for an old revision", async () => {
    const rows = ["soup", "sirloin"].map(unserved);
    let changed = false;
    const { el } = await mountMenuFinish(rows, {
      finishTable: vi.fn().mockRejectedValue(refusal(rows)),
      previewFinish: async () => {
        changed = true;
        throw { code: "party.out_of_date", partyId: "v1", revision: 4 };
      },
      getTablesState: async () =>
        changed ? [seated({}, { revision: 4 }), table7, table9] : [table4, table7, table9],
    });
    await openFinish(el);
    expect(finishDialog(el)).toBeNull();
    expect(tableOrder(el)?.party?.revision).toBe(4);
  });

  it.each([
    ["a free dish remains on Bill 1", true, "wo-check", false],
    ["both bills are empty and Bill 2 arrives first", false, "wo-4", false],
    ["the cancelled portion stays on Bill 1", false, "wo-4", true],
  ] as const)("opens Refund on the first empty bill if %s", async (_, free, expected, stored) => {
    let removed = false;
    const rows = [dish(), dish("line-2", "wo-check")];
    const balance = (id: string) => emptyBalance(id, removed);
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal(rows))
        .mockImplementation(async () => {
          removed = true;
          return { state: "open", changedBillIds: ["wo-4", "wo-check"] };
        }),
      getTabLines: async (id: string) => ({
        lines: free && id === "wo-4" ? [{ ...tabLine, id: "free", unitPriceGross: "0.00" }] : [],
        revision: 3,
      }),
      readCurrentOrders: async () =>
        sentCurrent(
          free
            ? [
                sentDish("free", {
                  workingOrderId: "wo-4",
                  netAmount: "0.00",
                  servedQuantity: "1.000",
                }),
              ]
            : stored && removed
              ? [sentDish("line-1", { workingOrderId: "wo-4", cancelledQuantity: "1.000" })]
              : [],
        ),
      getPartyBills: async () =>
        (removed && !free ? [checkBill, tabBill] : [tabBill, checkBill]).map((bill) => ({
          ...bill,
          ...balance(bill.workingOrderId),
          hasPayments: true,
          reopened: removed,
        })),
      getBillBalance: async (id: string) => balance(id),
    });
    await openFinish(el);
    await choose(el, true);
    expect(tableOrder(el)?.orderId).toBe(expected);
    expect(refundWindow(el)?.payment.id).toBe("pay-" + expected);
    expect(refundWindow(el)?.suggested).toBe("5.50");
    refundWindow(el)!.shadowRoot!.querySelector<HTMLElement>("[data-refund-close]")!.click();
    await expect.poll(() => refundWindow(el)).toBeNull();
    expect(tableOrder(el)?.orderId).toBe(expected);
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-give-back]")?.textContent).toContain(
      "5.50",
    );
    expect(api.refundBillPayment).not.toHaveBeenCalled();
    expect(api.finishTable).toHaveBeenCalledTimes(2);
  });

  it("returns to the changed bill when removing a dish leaves money to pay", async () => {
    const row = { ...dish("line-2", "wo-check"), needsFinishPreview: true };
    let removed = false;
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal([row]))
        .mockImplementation(async () => {
          removed = true;
          return { state: "open", changedBillIds: ["wo-check"] };
        }),
      previewFinish: async () => ({ overpaid: "-7.00" }),
      getPartyBills: async () => [
        { ...tabBill, status: "settled", outstanding: "0.00", hasPayments: true },
        {
          ...checkBill,
          status: removed ? "open" : "settled",
          outstanding: removed ? "7.00" : "0.00",
          hasPayments: true,
        },
      ],
    });
    await openFinish(el);
    expect(tableOrder(el)?.orderId).toBe("wo-4");
    await choose(el, true);
    expect(finishDialog(el)).toBeNull();
    expect(tableOrder(el)?.orderId).toBe("wo-check");
    const pay = tableOrder(el)!.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount");
    expect(pay?.textContent?.trim()).toBe("€7.00");
    expect(refundWindow(el)).toBeNull();
    expect(api.finishTable).toHaveBeenCalledTimes(2);
  });

  it("submits each quoted balance without offsetting another bill's debt", async () => {
    drafts.bills.add("wo-new");
    const rows = [
      { ...unserved("soup"), needsFinishPreview: true },
      { ...unserved("steak"), billId: "wo-check", needsFinishPreview: true },
      { ...unserved("water"), billId: "wo-new" },
    ];
    const finishTable = vi.fn().mockRejectedValue(refusal(rows));
    const { el } = await mountFinish({
      finishTable,
      listAdjustmentReasons: async () => [{ ...cancelReason, startsFinishTable: true }],
      getPartyBills: async () =>
        [tabBill, checkBill, { ...tabBill, workingOrderId: "wo-new" }].map((row, i) => ({
          ...row,
          billNumber: i + 1,
          billName: null,
          status: "settled",
          outstanding: "0.00",
          hasPayments: true,
        })),
      getCancellation: async (_p: string, id: string) => ({
        ...consent(rows.find((row) => row.lineId === id)),
        refundValue: { quantity: "1.000", gross: "8.00" },
      }),
      previewFinish: async (_p: string, { billId }: { billId: string }) => ({
        overpaid: billId === "wo-4" ? "3.50" : "-7.00",
      }),
    });
    const root = (await openFinish(el))!.shadowRoot!;
    expect([...root.querySelectorAll("dd")].map((node) => node.textContent)).toEqual([
      "€3.50",
      "€7.00",
      "€8.00",
    ]);
    expect(root.querySelector("wt-form-actions")!.error).toBe("");
    const action = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-confirm]")!;
    expect(action.textContent?.trim()).toBe("Cancel 3 dishes");
    expect(action.disabled).toBe(false);
    expect(root.querySelectorAll('[data-answer="cancel.paid_still_charge"]')).toHaveLength(1);
    pastEarlyPress();
    await userEvent.click(action);
    await flush(el, 8);
    expect(finishTable.mock.calls[1]![3].expectedRefunds).toEqual([
      { billId: "wo-4", overpaid: "3.50" },
      { billId: "wo-check", overpaid: "-7.00" },
    ]);
  });

  it("withholds both totals until both bills answer and retries them together", async () => {
    const rows = [
      { ...unserved("soup"), needsFinishPreview: true },
      { ...unserved("steak"), billId: "wo-check", needsFinishPreview: true },
    ];
    const second = deferred<{ overpaid: string }>();
    const previewFinish = vi
      .fn()
      .mockResolvedValueOnce({ overpaid: "3.50" })
      .mockReturnValueOnce(second.promise)
      .mockResolvedValueOnce({ overpaid: "3.50" })
      .mockResolvedValueOnce({ overpaid: "8.00" })
      .mockResolvedValue({ overpaid: "3.50" });
    const bill = emptiedBill("3.50");
    const finishTable = vi
      .fn()
      .mockRejectedValueOnce(refusal(rows))
      .mockImplementation(bill.remove);
    const { el } = await mountFinish({
      finishTable,
      ...bill.reads,
      previewFinish,
      getCancellation: async (_p: string, id: string) =>
        consent(rows.find((row) => row.lineId === id)),
    });
    const root = (await openFinish(el))!.shadowRoot!;
    expect(previewFinish).toHaveBeenCalledTimes(2);
    expect(root.querySelector("dl")).toBeNull();
    second.reject(new Error());
    await flush(el);
    expect(root.querySelector("dl")).toBeNull();
    expect(root.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    const off = () => [
      ...root.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
        '[data-answer="cancel.off_bill"]',
      ),
    ];
    expect(off().map((card) => card.disabled)).toEqual([true, true]);
    pastEarlyPress();
    await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await flush(el);
    expect(off().map((card) => card.disabled)).toEqual([false, false]);
    expect([...root.querySelectorAll("dd")].map((node) => node.textContent)).toEqual([
      "€3.50",
      "€8.00",
    ]);
    await userEvent.click(
      root.querySelector<HTMLElement>(
        '[data-dish="steak"] [data-answer="cancel.paid_still_charge"]',
      )!,
    );
    await flush(el);
    await choose(el);
    expect(finishTable.mock.calls[1]![3].expectedRefunds).toEqual([
      { billId: "wo-4", overpaid: "3.50" },
    ]);
  });

  it("quotes menu removals in bill order and ignores the earlier price after retry", async () => {
    const rows = ["soup", "sirloin"].map(unserved);
    for (const row of rows) row.context.stage = "started";
    const pending = held();
    const both = { overpaid: "19.00" };
    const previewFinish = vi
      .fn()
      .mockImplementationOnce(() => pending.call())
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue(both);
    const bill = emptiedBill("19.00");
    const finishTable = vi
      .fn()
      .mockRejectedValueOnce(refusal(rows))
      .mockImplementation(bill.remove);
    const { el } = await mountMenuFinish(rows, { finishTable, previewFinish, ...bill.reads });
    const root = (await openFinish(el))!.shadowRoot!;
    const remove = (id: string) =>
      root.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        `[data-dish="${id}"] [data-answer="cancel.started_no_charge"]`,
      )!;
    expect(previewFinish).not.toHaveBeenCalled();
    await userEvent.click(remove("sirloin"));
    await expect.poll(() => previewFinish.mock.calls.length).toBe(1);
    expect(root.querySelector("dl")).toBeNull();
    expect(root.querySelector("wt-button[data-confirm]")!.textContent).not.toContain("13.00");
    await userEvent.click(remove("soup"));
    await flush(el);
    expect(root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-confirm]")!.disabled).toBe(
      true,
    );
    expect(root.querySelector("[data-first-read-failed]")?.textContent).toContain(
      "The amounts could not be loaded.",
    );
    expect(
      root.querySelector("[data-first-read-failed]")!.getBoundingClientRect().bottom,
    ).toBeLessThan(root.querySelector("[data-confirm]")!.getBoundingClientRect().top);
    pastEarlyPress();
    await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await flush(el);
    pending.answer.settle({ overpaid: "13.00" });
    await flush(el);
    expect(remove("soup").selected).toBe(true);
    expect(remove("soup").hint).toBeFalsy();
    expect(remove("sirloin").hint).toBeFalsy();
    expect([...root.querySelectorAll("dd")].map((node) => node.textContent)).toEqual(["€19.00"]);
    expect(previewFinish.mock.calls.at(-1)![1].selected.map((row: Dish) => row.lineId)).toEqual([
      "soup",
      "sirloin",
    ]);
    await choose(el);
    expect(finishTable.mock.calls[1]![3].cancellations.map((row: Dish) => row.lineId)).toEqual([
      "soup",
      "sirloin",
    ]);
    expect(finishTable.mock.calls[1]![3].expectedRefunds).toEqual([
      { billId: "wo-4", overpaid: "19.00" },
    ]);
    expect(amount(el)).toBe("19.00");
  });

  const freeWater = (row: Dish, comesBackWith: string[]): Consent => ({
    ...consent(row),
    refundValue: { quantity: "1.000", gross: row.needsFinishPreview ? "1.67" : "0.00" },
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

  it("uses the box price when the paid dish has no share of its own", async () => {
    const rows = [unserved("line-1"), unserved("line-w"), unserved("line-2")].map((row) => ({
      ...row,
      needsFinishPreview: true,
    }));
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue(refusal(rows)),
      previewFinish: async () => ({
        overpaid: "1.67",
      }),
      getCancellation: vi.fn(async (_p: string, id: string) => {
        const row = rows.find((candidate) => candidate.lineId === id)!;
        if (id === "line-w") return freeWater(row, ["line-1"]);
        return { ...consent(row), refundValue: { quantity: "1.000", gross: "0.00" } };
      }),
    });
    const dialog = await openFinish(el);
    expect(dialog!.shadowRoot!.querySelector("dl")?.textContent).toContain("1.67");
    expect(dialog!.shadowRoot!.querySelector('[data-dish="line-w"]')!.textContent).not.toContain(
      "€",
    );
  });

  it.each([
    ["the free item is listed first", ["line-w", "line-1"]],
    ["the free item is listed last", ["line-1", "line-w"]],
  ])("offers the refund to the paid dish a free item comes back with: %s", async (_, order) => {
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
    const ticks = dialog!.shadowRoot!.querySelectorAll("[data-removal]");
    expect(
      [...ticks].map((tick) => tick.closest("[data-dish]")!.getAttribute("data-dish")),
    ).toEqual(["line-1"]);
    expect(dialog!.refunds).toEqual({ "line-1": "7.00" });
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
        "A dish given free on this bill can no longer come back with the paid dishes chosen here: the bill changed since this window opened. The window now shows it as it is.",
      );
    expect(getCancellation).toHaveBeenCalledTimes(4);
    expect(finishDialog(el)!.freeItems).toEqual({ "line-w": ["line-1"] });
    expect(finishDialog(el)!.shadowRoot!.querySelector("[data-removal]")).not.toBeNull();
  });

  it.each([
    [{ code: "authorization.not_permitted", permission: "payment.take" }, true],
    [{ code: "authorization.not_permitted", permission: "payment.take" }, false],
  ] as const)("keeps an unstarted dish charged after %o", async (error, fired) => {
    const row = dish();
    if (fired) row.context.components[0]!.firedAt = "2026-10-19T12:00:00Z";
    else row.context.components[0]!.id = null;
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal([row]))
      .mockRejectedValueOnce(error)
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountFinish({
      finishTable: finish,
      getCancellation: vi.fn().mockResolvedValue(consent(row)),
    });
    await openFinish(el);
    const card = (key: string) =>
      finishDialog(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-answer="${key}"]`);
    expect(card("cancel.paid_still_charge")).toBeNull();
    if (fired) await userEvent.click(card("table.sent_not_started")!);
    await choose(el, true);
    expect(finish.mock.calls[1]![3].cancellations[0]).toMatchObject({
      ...(fired ? { preparationStarted: false } : {}),
      removeCharge: true,
    });
    expect(approval(el)).not.toBeNull();
    emit(approval(el)!, "override-cancel");
    await flush(el);
    expect(card("cancel.paid_still_charge")).not.toBeNull();
    expect(card("cancel.paid_still_charge")!.textContent?.trim()).toBe("");
    expect(card("cancel.paid_still_charge")).toMatchObject({
      label: fired ? "Not started, still charge" : "Cancel, still charge",
      hint: "",
    });
    const root = finishDialog(el)!.shadowRoot!;
    expect(root.querySelector("wt-menu-row")!.value).toBe(cancelReason.name);
    expect(root.querySelector("wt-choice-tile")!.selected).toBe(true);
    await userEvent.click(card("cancel.paid_still_charge")!);
    await choose(el);
    expect(finish.mock.calls[2]![3].cancellations[0]).toEqual({
      lineId: row.lineId,
      quantity: row.quantity,
      expectedBillRevision: 0,
      expectedContext: row.context,
      ...(fired ? { preparationStarted: false } : {}),
      reasonId: "r-cancel",
    });
  });

  describe("the refund window after Finish gives back what the box says is overpaid", () => {
    function named(lineId: string, name: string, quantity: string, billId = "wo-4"): Dish {
      return { ...dish(lineId, billId), name, quantity };
    }
    const refundsSent = () =>
      vi
        .mocked(api.refundBillPayment)
        .mock.calls.map(([billId, paymentId, request]) => ({ billId, paymentId, request }));
    const command = () =>
      vi.mocked(api.finishTable).mock.calls.at(-1)![3] as {
        cancellations: { lineId: string; removeCharge?: boolean; reasonId?: string }[];
      };
    const handedOff = () =>
      command().cancellations.map((row) => [row.lineId, row.removeCharge === true]);
    async function closeWindow(el: TillApp) {
      const close = refundWindow(el)?.shadowRoot!.querySelector<HTMLElement>("[data-refund-close]");
      close?.click();
      await expect.poll(() => refundWindow(el)).toBeNull();
      await flush(el, 4);
    }
    async function openBill(el: TillApp, billId: string) {
      if (tableOrder(el)?.orderId !== billId) {
        emit(tableOrder(el)!, "switch-bill", { workingOrderId: billId });
        await flush(el, 8);
        tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
      }
      await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-" + billId);
    }

    it("sends only the removed dishes, with their reason, and gives back the box's overpaid amount without a PIN", async () => {
      const rows = [
        named("line-c", "Croquetas", "2.000"),
        named("line-1", "Flan", "1.000"),
        named("line-3", "Water", "1.000"),
      ];
      rows[2]!.context.stage = "started";
      const bill = emptiedBill("16.50");
      const { el } = await mountFinish({
        finishTable: vi.fn().mockRejectedValueOnce(refusal(rows)).mockImplementation(bill.remove),
        getCancellation: vi.fn(async (_p: string, id: string) =>
          consent(rows.find((row) => row.lineId === id)!),
        ),
        ...bill.reads,
      });
      await openFinish(el);
      await userEvent.click(
        finishDialog(el)!.shadowRoot!.querySelector<HTMLElement>(
          '[data-answer="cancel.started_charge"]',
        )!,
      );
      await choose(el, true);
      expect(handedOff()).toEqual([
        ["line-c", true],
        ["line-1", true],
        ["line-3", false],
      ]);
      expect(command().cancellations.map((row) => row.reasonId)).toEqual([
        "r-cancel",
        "r-cancel",
        "r-cancel",
      ]);
      await expect.poll(() => refundWindow(el)?.suggested).toBe("16.50");
      expect(tableOrder(el)?.orderId).toBe("wo-4");
      expect(amount(el)).toBe("16.50");
      await giveBackOverpaid(el);
      await expect.poll(() => refundsSent()).toHaveLength(1);
      expect(refundsSent()[0]).toMatchObject({
        billId: "wo-4",
        paymentId: "pay-wo-4",
        request: { appliedAmount: "16.50", tipAmount: "0.00", overpaid: true },
      });
      expect(refundsSent()[0]!.request).not.toHaveProperty("override");
      expect(api.giveBack).not.toHaveBeenCalled();
    });

    it("ignores a late open reply when the table is already free", async () => {
      const row = named("line-1", "Salad", "1.000");
      const reply = deferred<ReturnType<ReturnType<typeof emptiedBill>["remove"]>>();
      const { el } = await mountFinish({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal([row]))
          .mockReturnValue(reply.promise),
        getCancellation: vi.fn().mockResolvedValue(consent(row)),
        getBillBalance: balances({ "wo-4": "5.50" }),
      });
      await openFinish(el);
      await choose(el, true);
      expect(api.finishTable).toHaveBeenCalledTimes(2);
      vi.mocked(api.getTablesState).mockResolvedValue([
        { ...table4, party: null, state: "free", condition: "free", hasOpenTab: false },
      ]);
      window.dispatchEvent(new Event("focus"));
      await flush(el, 8);
      reply.resolve(emptiedBill().remove());
      await flush(el, 8);
      expect(refundWindow(el)).toBeNull();
      expect(api.refundBillPayment).not.toHaveBeenCalled();
    });

    it("sends a free item listed first with its paid dish, in Finish table's order, and opens at the box's amount", async () => {
      const rows = [named("line-w", "Water", "1.000"), named("line-1", "Salad", "1.000")];
      const bill = emptiedBill("8.67");
      const { el } = await mountFinish({
        finishTable: vi.fn().mockRejectedValueOnce(refusal(rows)).mockImplementation(bill.remove),
        getCancellation: vi.fn(async (_p: string, id: string) => {
          const row = rows.find((candidate) => candidate.lineId === id)!;
          return id === "line-w"
            ? freeWater(row, ["line-1"])
            : { ...consent(row), refundValue: { quantity: "1.000", gross: "8.67" } };
        }),
        ...bill.reads,
      });
      await openFinish(el);
      await choose(el, true);
      expect(handedOff()).toEqual([
        ["line-w", true],
        ["line-1", true],
      ]);
      await expect.poll(() => refundWindow(el)?.suggested).toBe("8.67");
      expect(amount(el)).toBe("8.67");
    });

    it("sends a free item's Refund with its paid dish when the money left covers only the dish", async () => {
      const rows = [unserved("line-1"), unserved("line-w")];
      const bill = emptiedBill("7.00");
      const { el } = await mountFinish({
        finishTable: vi.fn().mockRejectedValueOnce(refusal(rows)).mockImplementation(bill.remove),
        getCancellation: vi.fn(async (_p: string, id: string) => {
          const row = rows.find((candidate) => candidate.lineId === id)!;
          return id === "line-w"
            ? freeWater(row, ["line-1"])
            : { ...consent(row), refundValue: { quantity: "1.000", gross: "7.00" } };
        }),
        getRefundableTenders: vi.fn().mockResolvedValue([{ ...cash, appliedRemaining: "7.00" }]),
        ...bill.reads,
      });
      await openFinish(el);
      expect(finishDialog(el)!.refunds).toEqual({ "line-1": "7.00" });
      await choose(el, true);
      expect(handedOff()).toEqual([
        ["line-1", true],
        ["line-w", true],
      ]);
      await expect.poll(() => refundWindow(el)?.suggested).toBe("7.00");
      await giveBackOverpaid(el);
      await expect.poll(() => refundsSent()).toHaveLength(1);
      expect(refundsSent()[0]!.request).toMatchObject({ appliedAmount: "7.00" });
      expect(refundsSent()[0]!.request).not.toHaveProperty("override");
      expect(api.listApprovers).not.toHaveBeenCalled();
    });

    it("shows the dish's share of a comp on the whole bill, and opens the window at what the box says is overpaid", async () => {
      // The filed value of 3 portions after a 10% comp on the whole bill is €9.00, one already
      // cancelled: the next portion's share is share(2) − share(1) of €9.00 over 3.
      const row = dish();
      row.context.components[0]!.cancelledQuantity = "1.000";
      const read = { ...consent(row), refundValue: { quantity: "3.000", gross: "9.00" } };
      const bill = emptiedBill("3.00");
      const { el } = await mountFinish({
        finishTable: vi
          .fn()
          .mockRejectedValueOnce(refusal([row]))
          .mockImplementation(bill.remove),
        getCancellation: vi.fn().mockResolvedValue(read),
        ...bill.reads,
      });
      await openFinish(el);
      expect(finishDialog(el)!.refunds).toEqual({ "line-1": "3.00" });
      await choose(el, true);
      await expect.poll(() => refundWindow(el)?.suggested).toBe("3.00");
      expect(amount(el)).toBe("3.00");
    });

    describe("Finish's approval stays with Finish", () => {
      const twoSales = [dish(), dish("line-2", "wo-check")];
      function approvedFinish(more: Record<string, unknown> = {}) {
        const pair = emptyPair();
        return mountFinish({
          finishTable: vi
            .fn()
            .mockRejectedValueOnce(refusal(twoSales))
            .mockRejectedValueOnce({ code: "authorization.not_permitted" })
            .mockImplementation(pair.remove),
          ...pair.reads,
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

      it("gives each bill back its own overpaid amount without the approval's PIN", async () => {
        const { el } = await approvedFinish();
        await approve(el);
        await openBill(el, "wo-4");
        expect(amount(el)).toBe("5.50");
        expect(refundWindow(el)!.overpaid).toMatchObject({ excess: "5.50", excessOnly: true });
        await giveBackOverpaid(el);
        await expect.poll(() => refundsSent()).toHaveLength(1);
        await closeWindow(el);
        await openBill(el, "wo-check");
        expect(amount(el)).toBe("3.00");
        expect(refundWindow(el)!.overpaid).toMatchObject({ excess: "3.00", excessOnly: true });
        await giveBackOverpaid(el);
        await expect.poll(() => refundsSent()).toHaveLength(2);
        expect(refundsSent().map((sent) => [sent.billId, sent.request.appliedAmount])).toEqual([
          ["wo-4", "5.50"],
          ["wo-check", "3.00"],
        ]);
        for (const sent of refundsSent()) expect(sent.request).not.toHaveProperty("override");
        expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.rectify", {
          signal: expect.any(AbortSignal),
        });
        expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
        for (const storage of [localStorage, sessionStorage])
          for (const key of Object.keys(storage))
            expect(storage.getItem(key)).not.toContain("7777");
      });

      it("asks again, by the window's own rule, for a refund the payment needs approved", async () => {
        const needsApproval = (billId: string) => {
          const balance = overpaidBy(billId, "5.50");
          return {
            ...balance,
            payments: balance.payments.map((payment) => ({
              ...payment,
              refundNeeds: { inCash: "sale.refund" as const },
            })),
          };
        };
        const { el } = await approvedFinish({
          getBillBalance: vi.fn(async (billId: string) => needsApproval(billId)),
        });
        await approve(el);
        await openBill(el, "wo-4");
        await giveBackOverpaid(el);
        await expect.poll(() => vi.mocked(api.listApprovers).mock.calls.length).toBe(2);
        expect(vi.mocked(api.listApprovers).mock.calls.map(([right]) => right)).toEqual([
          "sale.rectify",
          "sale.refund",
        ]);
        expect(refundsSent()).toEqual([]);
      });
    });
  });

  describe("a dish worth more than the payments on the bill's own receipt", () => {
    type Pay = {
      id: string;
      cents: number;
      own?: true;
      card?: true;
      booking?: "whole" | "kept part";
    };
    const euros = (cents: number) => (cents / 100).toFixed(2);
    const account: Pay = { id: "account", cents: 2670, own: true };
    const rest: Pay = { id: "rest", cents: 220 };
    const byCard: Pay[] = [{ ...account, card: true }, rest];
    const oneBill = (pays = [account, rest], extra = 780) => [{ id: "wo-4", pays, extra }];
    async function finished(
      bills: { id: string; pays: Pay[]; extra: number }[],
      {
        after = "",
        more = 0,
        may = ["take-cash", "hand-keyed-card-payment"],
        rights,
        ...overrides
      }: {
        after?: string;
        more?: number;
        may?: string[];
        rights?: string[];
        [method: string]: unknown;
      } = {},
    ) {
      const box = { after, finished: false };
      const over = new Map(bills.map(({ id, extra }) => [id, extra]));
      const refunds: BillRefundView[] = [];
      const balance = (id: string) => {
        const { pays, extra } = bills.find((bill) => bill.id === id)!;
        const left = over.get(id)!;
        const paid = pays.reduce((sum, { cents }) => sum + cents, 0);
        const ordinaryFirst = [...pays].sort((a, b) => Number(!!a.own) - Number(!!b.own));
        const whole = ordinaryFirst.find(({ cents }) => cents >= left);
        let still = left;
        const way = { available: true, reason: null };
        const ways = (whole ? [whole] : ordinaryFirst).map(
          ({ id: paymentId, cents, card, booking }) => {
            const amount = euros(Math.min(still, cents));
            still -= Math.min(still, cents);
            return { ...way, card, booking, paymentId, amount, maximum: amount };
          },
        );
        const waits = box.after === "unfiled" || left !== 0;
        return balanceOf({
          workingOrderId: id,
          saleId: `sale-${id}`,
          status: box.finished && waits ? "open" : "settled",
          total: euros(box.finished ? paid - extra : paid),
          received: euros(box.finished ? paid - extra + left : paid),
          outstanding: euros(box.finished ? -left : 0),
          overpaid: euros(box.finished ? Math.max(left, 0) : 0),
          payments: pays.map(({ id: paymentId, cents, card, own, booking }) => ({
            ...(card
              ? cardPaymentOf({ entry: after === "failed" ? "reader" : "manual" })
              : paymentOf({ tendered: euros(cents) })),
            id: paymentId,
            applied: euros(cents),
            ...(own && { hasTicket: true }),
            ...(booking && {
              method: "booking_advance" as const,
              saleId: "acme-sale",
              left: euros(cents),
              tipLeft: "0.00",
              givenBack: "0.00",
              refundable: { applied: booking === "whole" ? euros(cents) : "0.00", tip: "0.00" },
            }),
            refunds: refunds.filter((refund) => refund.paymentId === paymentId),
          })),
          ...(box.finished &&
            left > 0 &&
            box.after !== "pending" && {
              refundDestinations: {
                overpaid: [
                  { ...way, method: "cash", shares: ways, maximum: euros(left) },
                  ...ways.flatMap((one) => (one.card ? { ...one, method: "card" as const } : [])),
                  ...ways.flatMap((one) =>
                    one.booking ? { ...one, method: "outside_waitron" as const } : [],
                  ),
                ],
                keptTip: [],
              },
            }),
        });
      };
      const settle = (id: string) => {
        box.after = "";
        over.set(id, 0);
        refunds.length = 0;
        return balance(id);
      };
      const rows = bills.map(({ id, pays }, index) => ({
        ...dish(`line-${index + 1}`, id),
        needsFinishPreview: over.get(id)! < 0 || pays.some((pay) => pay.booking === "kept part"),
      }));
      const { el } = await mountFinish({
        readCurrentOrders: async () =>
          sentCurrent(
            bills.map(({ id }) =>
              sentDish("other-" + id, { workingOrderId: id, servedQuantity: "1.000" }),
            ),
          ),
        getTill: async () => ({ ...till, capabilities: [...till.capabilities, ...may] }),
        getCancellation: vi.fn(async (_party: string, lineId: string) => {
          const row = rows.find((each) => each.lineId === lineId)!;
          const gross = euros(Math.abs(2 * over.get(row.billId)!));
          return { ...consent(row), refundValue: { quantity: "2.000", gross } };
        }),
        previewFinish: vi.fn().mockRejectedValue({
          code: "advance.exceeds_bill",
          advances: "10.00",
          mealTotal: "2.00",
        }),
        finishTable: vi.fn(async (...[, , , command]: unknown[]) => {
          if (!command && !box.finished) throw refusal(rows);
          box.finished = true;
          const open = bills.some(({ id }) => balance(id).status === "open");
          if (!command && open) throw { code: "party.bill_outstanding" };
          const changedBillIds = bills.map(({ id }) => id);
          if (more) over.set(bills[0]!.id, (bills[0]!.extra += more));
          return open ? { state: "open", changedBillIds } : { state: "closed" };
        }),
        getPartyBills: vi.fn(async (partyId: string) =>
          partyId === "v7"
            ? [{ ...tabBill, workingOrderId: "wo-7", partyId }]
            : bills.map(({ id }, index) => ({
                ...(id === "wo-4" ? tabBill : checkBill),
                billNumber: index + 1,
                ...balance(id),
                reopened: box.after === "unfiled" && box.finished,
                partyId,
                hasPayments: true,
                invoiceNumber: "A/45",
              })),
        ),
        getBillBalance: vi.fn(async (id: string) => balance(id)),
        refundBillPayment: vi.fn(
          async (id: string, paymentId: string, ask: { appliedAmount: string; outside?: true }) => {
            const state = (["pending", "failed"] as const).find((end) => end === box.after);
            const refund: BillRefundView = {
              ...refundOf(`${refunds.length}`, paymentId, ask.appliedAmount),
              ...(state && { state, completedAt: null }),
              ...(paymentId === "booking" && { method: ask.outside ? "outside_waitron" : "cash" }),
            };
            refunds.push(refund);
            if (!state) over.set(id, over.get(id)! - Math.round(Number(ask.appliedAmount) * 100));
            const receipt = box.after === "listed" && { receipt: { way: "listed" } };
            return { balance: balance(id), refund, ...receipt };
          },
        ),
        keepOverpaidAsTip: vi.fn(async (id: string) => settle(id)),
        ...overrides,
      });
      await openFinish(el, rights);
      return { el, settle };
    }
    const sheet = (el: TillApp) => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    const inSheet = (el: TillApp, selector: string) =>
      sheet(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>(selector) ?? null;
    const said = (el: TillApp) =>
      [...(sheet(el)?.querySelectorAll("wt-card p:first-child") ?? [])].map((p) =>
        p.textContent!.trim(),
      );
    async function press(el: TillApp, selector: string) {
      await expect.poll(() => inSheet(el, selector)?.disabled).toBe(false);
      pastEarlyPress();
      inSheet(el, selector)!.click();
    }
    const sent = () =>
      vi
        .mocked(api.refundBillPayment)
        .mock.calls.map(([id, pay, ask]) => [id, pay, ask.appliedAmount]);
    /** The message at the top, once it stays until staff close it. */
    const atTheTop = (el: TillApp) => {
      const notice =
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-nfc-notice]");
      return notice?.open && notice.duration === 0 ? notice.message : "";
    };

    async function expectClosed(el: TillApp, calls = 3) {
      await expect.poll(() => tableOrder(el)).toBeNull();
      expect(api.finishTable).toHaveBeenCalledTimes(calls);
      expect(refundWindow(el) ?? sheet(el)).toBeNull();
    }

    async function refundFromOrder(el: TillApp) {
      await choose(el, true);
      expect(refundWindow(el)).toBeNull();
      expect(sheet(el)).toBeNull();
      expect(api.refundBillPayment).not.toHaveBeenCalled();
      const order = tableOrder(el)!.shadowRoot!;
      order.querySelector<HTMLElement>("[data-overpaid] [data-give-back]")!.click();
    }

    it("opens Pay Bill 3 when Bill 2 also has a refund waiting", async () => {
      drafts.bills.add("wo-third");
      const { el, settle } = await finished(
        [
          { id: "wo-4", pays: [{ id: "first", cents: 1000 }], extra: -700 },
          { id: "wo-check", pays: [{ id: "second", cents: 600 }], extra: 300 },
          { id: "wo-third", pays: [{ id: "third", cents: 600 }], extra: -700 },
        ],
        {
          previewFinish: async () => ({ overpaid: "-7.00" }),
          previewBillPayment: vi.fn().mockResolvedValue(cashForTest("7.00", "0.00")),
          takeBillPayment: vi.fn(async () =>
            takenOf({ applied: "7.00", tendered: "7.00" }, settle("wo-4"), saleResult),
          ),
        },
      );
      await choose(el, true);
      await openDialog(el, "rest");
      await typeCash(el, "7");
      await takeBillPaymentFromDialog(el);
      await flush(el, 10);
      const doc = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
      const next = doc
        .shadowRoot!.querySelector("till-paid-screen")!
        .shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!;
      expect(next.textContent).toContain("3");
      next.click();
      expect(api.takeBillPayment).toHaveBeenCalledOnce();
      await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-third");
      await expect.poll(() => el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
    });

    it.each([true, false])("shows the next changed bill after refund, empty %s", async (empty) => {
      const first = { id: "wo-4", pays: [{ id: "p1", cents: empty ? 550 : 850 }], extra: 550 };
      const second = { id: "wo-check", pays: [{ id: "p2", cents: empty ? 300 : 600 }], extra: 300 };
      const { el } = await finished(
        [first, second],
        empty ? { readCurrentOrders: async () => sentCurrent([]) } : {},
      );
      if (empty) await choose(el, true);
      else await refundFromOrder(el);
      await expect.poll(() => refundWindow(el)?.suggested).toBe("5.50");
      await giveBackOverpaid(el);
      await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-check");
      if (empty) await expect.poll(() => refundWindow(el)?.suggested).toBe("3.00");
      else {
        expect(refundWindow(el)).toBeNull();
        await expect
          .poll(() => tableOrder(el)!.shadowRoot!.querySelector("[data-give-back]")?.textContent)
          .toContain("3.00");
      }
      expect(sent()).toEqual([["wo-4", "p1", "5.50"]]);
    });

    it("shows Refund above the foot of a long order after cancellation", async () => {
      const previous = [innerWidth, innerHeight] as const;
      await page.viewport(390, 844);
      try {
        const { el } = await finished(oneBill(), {
          readCurrentOrders: async () =>
            sentCurrent(
              Array.from({ length: 24 }, (_, i) =>
                sentDish("served-" + i, { workingOrderId: "wo-4", servedQuantity: "1.000" }),
              ),
            ),
        });
        await choose(el, true);
        const root = tableOrder(el)!.shadowRoot!;
        const refund = root.querySelector("[data-overpaid] [data-give-back]")!;
        expect(refund.textContent).toContain("7.80");
        await expect
          .poll(() => refund.getBoundingClientRect().bottom)
          .toBeLessThanOrEqual(innerHeight);
        const { left, top, width, height } = refund.getBoundingClientRect();
        expect(root.elementFromPoint(left + width / 2, top + height / 2)).toBe(refund);
      } finally {
        await page.viewport(...previous);
      }
    });

    it("leaves the remaining dishes on the order and gives back the excess only on request", async () => {
      const { el } = await finished(oneBill());
      expect(finishDialog(el)!.refunds).toEqual({ "line-1": "7.80" });
      await refundFromOrder(el);
      await expect.poll(() => refundWindow(el)?.suggested).toBe("7.80");
      expect(sheet(el)).toBeNull();
      await giveBackOverpaid(el);
      expect(tableOrder(el)?.orderId).toBe("wo-4");
      expect(api.finishTable).toHaveBeenCalledTimes(2);
      expect(sent()).toEqual([["wo-4", "account", "7.80"]]);
      await expectRefundRows(el, [["Refunded in cash", "−€7.80"]]);
    });

    describe("paid by the company's booking", () => {
      const booking: Pay = { id: "booking", cents: 1000, own: true, booking: "whole" };
      const answersOn = (el: TillApp) =>
        [...finishDialog(el)!.shadowRoot!.querySelectorAll("[data-answer]")].map((tile) =>
          tile.getAttribute("data-answer"),
        );

      it.each([
        ["cash", "in cash", ["take-cash"]],
        ["outside_waitron", "outside Waitron", []],
      ])("starts outside Waitron and gives 8.00 back by %s", async (way, said, may) => {
        const rights = ["payment.take", "sale.refund"];
        const { el } = await finished(oneBill([booking], 800), { rights, may });
        expect(finishDialog(el)!.refunds).toEqual({ "line-1": "8.00" });
        expect(answersOn(el)).not.toContain("cancel.paid_still_charge");
        await refundFromOrder(el);
        await expect.poll(() => refundWindow(el)?.suggested).toBe("8.00");
        const root = refundWindow(el)!.shadowRoot!;
        const ways = () => [...root.querySelectorAll<HTMLOptionElement>("[data-way]")];
        const opens = may.length > 0 ? [false, true] : [undefined];
        await expect.poll(() => ways().map(({ selected }) => selected)).toEqual(opens);
        root.querySelector<HTMLElement>(`[data-way="${way}"]`)!.click();
        await giveBackOverpaid(el);
        expect(api.finishTable).toHaveBeenCalledTimes(2);
        expect(sent()).toEqual([["wo-4", "booking", "8.00"]]);
        expect(vi.mocked(api.refundBillPayment).mock.calls[0]![2]).not.toHaveProperty(
          "cashInstead",
        );
        await expectRefundRows(el, [[`Refunded ${said}`, "−€8.00"]]);
      });

      it("blocks removal after Keep the difference and lets the charge stay", async () => {
        const { el } = await finished(oneBill([{ ...booking, booking: "kept part" }], 800));
        const root = finishDialog(el)!.shadowRoot!;
        expect(
          root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-confirm]")!.disabled,
        ).toBe(true);
        expect(root.querySelector("wt-form-actions")!.error).toContain("€10.00");
        expect(answersOn(el)).toContain("cancel.paid_still_charge");
      });

      it("allows removing a guest's dish on a device that takes no cash", async () => {
        const { el } = await finished(oneBill([{ ...account, cents: 1000 }], 800), { may: [] });
        expect(finishDialog(el)!.refunds).toEqual({ "line-1": "8.00" });
      });
    });

    it.each([
      ["opens the corrected receipt that went no way, while the order stays open", false],
      [
        "opens the corrected receipt that went no way before moving to the next changed bill",
        false,
        true,
      ],
      ["says at the top that the receipt went no way once another table is open", true],
    ])("%s", async (_, another, next = false) => {
      let read!: () => void;
      const getFiledTicket = () => new Promise((resolve) => (read = () => resolve(saleResult)));
      const bills = oneBill();
      if (next) bills.push({ id: "wo-check", pays: [{ id: "other", cents: 600 }], extra: 300 });
      const { el } = await finished(bills, { after: "listed", getFiledTicket });
      await refundFromOrder(el);
      await giveBackOverpaid(el);
      if (another) {
        emit(tableOrder(el)!, "finish-table");
        await expectClosed(el);
        emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
        await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-7");
        await expect.poll(() => vi.mocked(api.getPartyBills).mock.calls.at(-1)?.[0]).toBe("v7");
        await flush(el);
      }
      read();
      const said = () =>
        el
          .shadowRoot!.querySelector("till-settlement-document-dialog")
          ?.shadowRoot!.querySelector("[data-refund-outcome]:has(+ [data-undelivered])")
          ?.textContent!.trim();
      const did = "Refunded €7.80 in cash.";
      const shown = another ? [undefined, `${did} Receipt could not print`] : [did, ""];
      await expect.poll(() => [said(), atTheTop(el)]).toEqual(shown);
      if (next) {
        emit(el.shadowRoot!.querySelector("till-settlement-document-dialog")!, "settlement-close");
        await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-check");
      }
    });

    it("offers the whole dish on a device that may not give money back to the payment on account", async () => {
      const { el } = await finished(oneBill(byCard), { may: ["take-cash"] });
      expect(finishDialog(el)!.refunds).toEqual({ "line-1": "7.80" });
      await refundFromOrder(el);
      await expect.poll(() => refundWindow(el)?.suggested).toBe("7.80");
    });

    it.each<[string, string[], Record<string, string>]>([
      ["without", ["take-cash"], { "line-1": "7.80" }],
      ["with", ["take-cash", "hand-keyed-card-payment"], { "line-1": "7.80" }],
    ])(
      "%s the card right, offers the whole dish paid by card on account",
      async (_, may, offered) => {
        const { el } = await finished(oneBill([byCard[0]!, { ...rest, cents: 0 }]), { may });
        expect(finishDialog(el)!.refunds).toEqual(offered);
      },
    );

    it.each([
      ["its window is closed", 0, "7.80"],
      ["another till took 1.20 more off, opening no window", 120, "9.00"],
    ])("keeps the table open, with Refund and Keep, when %s", async (_, more, over) => {
      const { el } = await finished(oneBill(), { more });
      await choose(el, true);
      expect(refundWindow(el)).toBeNull();
      const order = tableOrder(el)!.shadowRoot!;
      if (!more) {
        order.querySelector<HTMLElement>("[data-give-back]")!.click();
        await expect.poll(() => refundWindow(el)?.suggested).toBe(over);
        refundWindow(el)!.shadowRoot!.querySelector<HTMLElement>("[data-refund-close]")!.click();
        await expect.poll(() => refundWindow(el)).toBeNull();
      }
      expect(order.querySelector("[data-give-back]")?.textContent).toContain(over);
      expect(order.querySelector("[data-keep-as-tip]")?.textContent?.trim()).toBe(
        `Keep €${over} as tip`,
      );
      expect(api.finishTable).toHaveBeenCalledTimes(2);
    });

    it("shows the cash refund and offers the corrected receipt when the box has yet to file", async () => {
      const { el } = await finished(oneBill(), {
        after: "unfiled",
        may: ["take-cash", "print-receipt"],
        getInvoiceDeliveryOptions: async () => ({
          printers: [],
          emailAvailable: true,
          correctionDue: { fullInvoice: false },
        }),
      });
      await refundFromOrder(el);
      await giveBackOverpaid(el);
      await expect.poll(() => refundWindow(el) ?? sheet(el)).toBeNull();
      await expectRefundRows(el, [["Refunded in cash", "−€7.80"]]);
      const actions = () =>
        [
          ...tableOrder(el)!.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
            "[data-order-foot-bar] [data-foot]",
          ),
        ]
          .filter((button) => !button.disabled)
          .map((button) => button.textContent!.trim());
      await expect.poll(actions).toEqual(["Print corrected receipt", "Email corrected receipt"]);
      expect(sent()).toEqual([["wo-4", "account", "7.80"]]);
      expect(api.finishTable).toHaveBeenCalledTimes(2);
    });

    async function finishAgain(el: TillApp) {
      await choose(el, true);
      expect(refundWindow(el) ?? sheet(el)).toBeNull();
      emit(tableOrder(el)!, "finish-table");
      await expect.poll(() => sheet(el)).not.toBeNull();
    }

    async function refundAtFinish(el: TillApp) {
      await finishAgain(el);
      await press(el, "[data-give-back]");
    }

    it("keeps the refund window open, saying so, when the card is declined", async () => {
      const { el } = await finished(oneBill(byCard), { after: "failed" });
      await refundAtFinish(el);
      await giveBackOverpaid(el);
      await expect.poll(sent).toEqual([["wo-4", "account", "7.80"]]);
      await expect
        .poll(() => refundWindow(el)?.shadowRoot!.querySelector("wt-form-actions")?.error)
        .toBe("The card refund of €7.80 did not go through, so nothing was refunded.");
      expect(sheet(el)).toBeNull();
      refundWindow(el)!.shadowRoot!.querySelector<HTMLElement>("[data-refund-close]")!.click();
      await expect.poll(() => said(el)).toEqual(["Bill 1 is overpaid by €7.80."]);
      expect(sheet(el)!.querySelector("[data-refund-outcome]")).toBeNull();
    });

    it("waits for a card refund with no answer, then finishes", async () => {
      const { el, settle } = await finished(oneBill(), { after: "pending" });
      await refundAtFinish(el);
      await giveBackOverpaid(el);
      await expect
        .poll(() => sheet(el)?.querySelector("[role=status]")?.textContent?.trim())
        .toBe(codeMessage("bill.refund_in_progress"));
      expect(inSheet(el, "[data-finish-settled]")!.disabled).toBe(true);
      settle("wo-4");
      await press(el, "[data-finish-retry]");
      await press(el, "[data-finish-settled]");
      await expectClosed(el, 4);
    });

    it("gives back to one of two cards, then offers to keep what the other holds", async () => {
      const cards = [account, rest].map((pay) => ({ ...pay, cents: 1445, card: true as const }));
      const { el } = await finished(oneBill(cards, 1890));
      expect(finishDialog(el)!.refunds).toEqual({ "line-1": "18.90" });
      await refundAtFinish(el);
      await expect.poll(() => refundWindow(el)).not.toBeNull();
      const root = refundWindow(el)!.shadowRoot!;
      await expect.poll(() => root.querySelector('[data-way="account"]')).not.toBeNull();
      root.querySelector<HTMLElement>('[data-way="account"]')!.click();
      await giveBackOverpaid(el);
      const done = () =>
        [...root.querySelectorAll("wt-button")].find(
          (button) => button.textContent!.trim() === "Refunded on the terminal",
        );
      await expect.poll(done).toBeTruthy();
      pastEarlyPress();
      done()!.click();
      await expect.poll(() => said(el)).toEqual(["Bill 1 is overpaid by €14.45."]);
      expect(sent()).toEqual([["wo-4", "account", "4.45"]]);
      const first = sheet(el)!.querySelector(".finish-overpaid-bills")!.firstElementChild!;
      expect(first.textContent).toBe("The refund of €4.45 on the card terminal is recorded.");
      await press(el, "[data-keep-as-tip]");
      await press(el, "[data-finish-settled]");
      await expectClosed(el, 4);
    });

    it("lists two bills to give back on, and closes the table after the second", async () => {
      const plain = { id: "wo-check", pays: [{ id: "all", cents: 2890 }], extra: 780 };
      const { el } = await finished([...oneBill(), plain]);
      await finishAgain(el);
      await expect.poll(() => said(el).length).toBe(2);
      expect(refundWindow(el)).toBeNull();
      for (const [id, paid] of Object.entries({ "wo-4": "account", "wo-check": "all" })) {
        await press(el, `[data-overpaid-bill="${id}"] [data-give-back]`);
        await giveBackOverpaid(el);
        await expect.poll(() => sent().at(-1)).toEqual([id, paid, "7.80"]);
      }
      await press(el, "[data-finish-settled]");
      await expectClosed(el, 4);
    });
  });

  describe("today's refund window on a bill Finish reopened", () => {
    it("opens it on the one bill the box names, at what it is now overpaid, and no receipt", async () => {
      const bill = emptiedBill();
      const { getBillBalance } = bill.reads;
      const { el } = await mountFinish({
        finishTable: vi.fn().mockRejectedValueOnce(refusal()).mockImplementation(bill.remove),
        ...bill.reads,
      });
      await openFinish(el);
      await choose(el, true);
      expect(tableOrder(el)?.orderId).toBe("wo-4");
      await expect.poll(() => refundWindow(el)).not.toBeNull();
      expect(getBillBalance).toHaveBeenCalledWith("wo-4");
      expect(refundWindow(el)!.payment.id).toBe("pay-wo-4");
      expect(amount(el)).toBe("5.50");
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
      expect(api.readGiveBack).not.toHaveBeenCalled();
      expect(giving(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-finish-refund]")).toBeNull();
    });

    it("names the bill Finish reopened, not the Counter's order", async () => {
      const bill = emptiedBill();
      const { el } = await mountFinish({
        finishTable: vi.fn().mockRejectedValueOnce(refusal()).mockImplementation(bill.remove),
        ...bill.reads,
      });
      await openFinish(el);
      await choose(el, true);
      await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-wo-4");
      expect(tableOrder(el)?.party).toMatchObject({ displayName: "4", state: "open" });
      expect(refundWindow(el)!.overpaid!.bill).toBe(
        fill(t("bill_refund.table_bill"), { bill: "Bill 1" }),
      );
    });

    async function finishedAt(finished: string, live: string) {
      const bill = emptiedBill(finished);
      const balance = overpaidBy("wo-4", live);
      const latest = (8 + Number(live)).toFixed(2);
      const earlier = "2026-09-30T19:00:00.000Z";
      const { el } = await mountFinish({
        ...bill.reads,
        finishTable: vi.fn().mockRejectedValueOnce(refusal()).mockImplementation(bill.remove),
        getBillBalance: vi.fn(async () => ({
          ...balance,
          status: "open",
          payments: [
            paymentOf({ id: "pay-wo-4", applied: latest, tendered: latest }),
            paymentOf({
              id: "pay-wo-4-b",
              submissionId: "sub-b",
              applied: "20.00",
              tendered: "20.00",
              createdAt: earlier,
              receivedAt: earlier,
            }),
          ],
        })),
      });
      await openFinish(el);
      await choose(el, true);
      await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-wo-4");
      return el;
    }

    for (const [finished, live, most] of [
      ["5.50", "8.00", "5.50"],
      ["5.50", "3.00", "3.00"],
    ] as const)
      it(`offers at most ${most} when the order showed ${finished} and the bill now says ${live}, on either payment`, async () => {
        const el = await finishedAt(finished, live);
        expect(tableOrder(el)?.orderId).toBe("wo-4");
        expect(amount(el)).toBe(most);
        expect(refundWindow(el)!.overpaid).toMatchObject({ excess: most, excessOnly: true });
        emit(
          refundWindow(el)!,
          "bill-refund-payment",
          refundWindow(el)!.overpaid!.payments.find((row) => row.id === "pay-wo-4-b"),
        );
        await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-wo-4-b");
        await refundWindow(el)!.updateComplete;
        expect(refundWindow(el)!.suggested).toBe(most);
        expect(amount(el)).toBe(most);
        expect(refundWindow(el)!.overpaid).toMatchObject({ excess: most });
        await giveBackOverpaid(el);
        await expect.poll(() => vi.mocked(api.refundBillPayment).mock.calls.length).toBe(1);
        const [billId, paymentId, sent] = vi.mocked(api.refundBillPayment).mock.calls[0]!;
        expect([billId, paymentId, sent.appliedAmount]).toEqual(["wo-4", "pay-wo-4-b", most]);
      });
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
    expect(dialog.shadowRoot!.querySelector<HTMLButtonElement>("[data-row-choice]")!.disabled).toBe(
      true,
    );
    pastEarlyPress();
    await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
    await flush(el, 8);
    expect(finish.mock.calls[4]![3]).toEqual(command);
    expect(tableOrder(el)).toBeNull();
  });

  it("asks the holders of sale.rectify when the box refuses a dish taken off for want of it", async () => {
    const listApprovers = vi.fn().mockResolvedValue([{ personId: "r1", displayName: "Rosa" }]);
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValueOnce({ code: "authorization.not_permitted", permission: "sale.rectify" })
        .mockResolvedValue({ state: "closed" }),
      listApprovers,
    });
    await openFinish(el);
    await choose(el, true);
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(listApprovers).toHaveBeenCalledWith("sale.rectify", {
      signal: expect.any(AbortSignal),
    });
    expect(api.listRefundAuthorizers).not.toHaveBeenCalled();
    expect(approval(el)!.authorizers).toEqual([{ personId: "r1", displayName: "Rosa" }]);
    emit(approval(el)!, "override-confirm", { personId: "r1", pin: "2468" });
    await flush(el, 10);
    expect(vi.mocked(api.finishTable).mock.calls[2]![3]).toMatchObject({
      approver: { personId: "r1", pin: "2468" },
    });
  });

  it("asks the holders of Approve discounts when the box refuses a started dish taken off for want of it", async () => {
    const listApprovers = vi.fn().mockResolvedValue([{ personId: "d1", displayName: "Dani" }]);
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValueOnce({ code: "adjustment.approval_required", approval: "served" })
        .mockResolvedValue({ state: "closed" }),
      listApprovers,
    });
    await openFinish(el);
    await choose(el, true);
    await expect.poll(() => approval(el)).not.toBeNull();
    expect(listApprovers).toHaveBeenCalledExactlyOnceWith("adjustment.approve", {
      signal: expect.any(AbortSignal),
    });
    expect(approval(el)!.authorizers).toEqual([{ personId: "d1", displayName: "Dani" }]);
    emit(approval(el)!, "override-confirm", { personId: "d1", pin: "1357" });
    await flush(el, 10);
    expect(vi.mocked(api.finishTable).mock.calls[2]![3]).toMatchObject({
      approver: { personId: "d1", pin: "1357" },
    });
  });

  it("asks for someone holding both rights when the approver chosen lacks the other one", async () => {
    const rosa = { personId: "r1", displayName: "Rosa" };
    const marta = { personId: "m1", displayName: "Marta" };
    const listApprovers = vi.fn(async (rights: string | readonly string[]) =>
      typeof rights === "string" ? [rosa, marta] : [marta],
    );
    const finish = vi
      .fn()
      .mockRejectedValueOnce(refusal())
      .mockRejectedValueOnce({ code: "authorization.not_permitted", permission: "sale.rectify" })
      .mockRejectedValueOnce({ code: "adjustment.approval_required", approval: "served" })
      .mockResolvedValue({ state: "closed" });
    const { el } = await mountFinish({ finishTable: finish, listApprovers });
    await openFinish(el);
    await choose(el, true);
    await expect.poll(() => approval(el)?.authorizers).toEqual([rosa, marta]);
    emit(approval(el)!, "override-confirm", { personId: "r1", pin: "2468" });
    await flush(el, 10);
    await expect.poll(() => approval(el)?.authorizers).toEqual([marta]);
    expect(listApprovers.mock.calls.map(([rights]) => rights)).toEqual([
      "sale.rectify",
      ["sale.rectify", "adjustment.approve"],
    ]);
    expect(approval(el)!.error).toBeNull();
    expect(finishDialog(el)!.refusal).toBe("");
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
    await flush(el, 10);
    expect(finish).toHaveBeenCalledTimes(4);
    expect(finish.mock.calls[3]![3]).toEqual({
      ...finish.mock.calls[1]![3],
      approver: { personId: "m1", pin: "7777" },
    });
    expect(tableOrder(el)).toBeNull();
  });

  it("asks the same approver again without retaining the PIN when an approved answer is lost", async () => {
    const bill = emptiedBill();
    let approved = 0;
    const finish = vi.fn(async (...args: unknown[]) => {
      if (args[3] === undefined) throw refusal();
      const command = args[3] as { approver?: { personId: string; pin: string } };
      if (command.approver === undefined) throw { code: "authorization.not_permitted" };
      if (++approved <= 3) throw new TypeError("Failed to fetch");
      return bill.remove();
    });
    const { el } = await mountFinish({ finishTable: finish, ...bill.reads });
    await openFinish(el);
    await choose(el, true);
    emit(approval(el)!, "override-confirm", { personId: "m1", pin: "7777" });
    await expect
      .poll(() => finishDialog(el)?.refusal, { timeout: 5000 })
      .toBe(t("adjust.unconfirmed"));
    expect(approval(el)).toBeNull();
    expect(refundWindow(el)).toBeNull();
    vi.mocked(api.listApprovers).mockResolvedValue([
      { personId: "m1", displayName: "Marta" },
      { personId: "m2", displayName: "Other" },
    ]);
    const sends = finish.mock.calls.length;
    pastEarlyPress();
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
    await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-wo-4");
    expect(tableOrder(el)?.orderId).toBe("wo-4");
    for (const storage of [localStorage, sessionStorage])
      for (const key of Object.keys(storage)) {
        expect(storage.getItem(key)).not.toContain("7777");
        expect(storage.getItem(key)).not.toContain("8888");
      }
  });

  it("keeps an unanswered Finish locked after a synthetic Cancel during a refused PIN check", async () => {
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
      pastEarlyPress();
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

  it("ignores a late bill balance after a new table is opened following Finish", async () => {
    const balance = held();
    let holding = false;
    const bill = emptiedBill();
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValueOnce(refusal()).mockImplementation(bill.remove),
      ...bill.reads,
      getBillBalance: vi.fn((billId: string) =>
        holding && billId === "wo-4" ? balance.call() : Promise.resolve(overpaidBy(billId, "0.00")),
      ),
    });
    await openFinish(el);
    holding = true;
    await choose(el, true);
    expect(balance.call).toHaveBeenCalledTimes(2);
    emit(tableOrder(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el, 8);
    balance.answer.settle(overpaidBy("wo-4", "5.50"));
    await flush(el, 10);
    expect(tableOrder(el)?.party?.id).toBe("v7");
    expect(refundWindow(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-finish-refund]")).toBeNull();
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
    dialog
      .shadowRoot!.querySelector("wt-step-sheet")!
      .shadowRoot!.querySelector<HTMLButtonElement>(".back")!
      .click();
    await flush(el);
    expect(dialog.shadowRoot!.querySelector("[data-removal]")).not.toBeNull();
    pastEarlyPress();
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
    const field = dialog.shadowRoot!.querySelector<HTMLButtonElement>("[data-row-choice]")!;
    expect(dialog.shadowRoot!.querySelector("[data-reason-error]")!.textContent).toBe(
      codeMessage("adjustment_reason.not_found"),
    );
    await vi.waitFor(() => expect(dialog.shadowRoot!.activeElement).toBe(field));
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    dialog.shadowRoot!.querySelector<HTMLButtonElement>("[data-row-choice]")!.click();
    await dialog.updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>('[data-reason="r-cancel"]')!.click();
    await flush(el);
    expect(dialog.shadowRoot!.querySelector("[data-reason-error]")).toBeNull();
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

  it("refunds a closed bill paid over its total from Finish, then finishes the table", async () => {
    const card = cardPaymentOf({ id: "card", applied: "16.00" });
    let balance = balanceOf({
      status: "settled",
      total: "14.00",
      received: "16.00",
      outstanding: "0.00",
      overpaid: "2.00",
      payments: [card],
    });
    const { el } = await mountFinish({
      getTill: vi.fn().mockResolvedValue({ ...till, tipsEnabled: true }),
      finishTable: vi
        .fn()
        .mockRejectedValueOnce({ code: "party.bill_outstanding" })
        .mockResolvedValue({ state: "closed" }),
      getPartyBills: vi.fn(async () => [
        {
          ...tabBill,
          status: "settled",
          total: "14.00",
          outstanding: "0.00",
          overpaid: balance.overpaid,
          hasPayments: true,
        },
      ]),
      getBillBalance: vi.fn(async () => balance),
      refundBillPayment: vi.fn(async () => {
        const refund: BillRefundView = {
          id: "refund-1",
          paymentId: "card",
          submissionId: "refund-submission",
          appliedAmount: "2.00",
          tipAmount: "0.00",
          reason: "Overpaid",
          state: "completed",
          createdAt: "2026-09-30T20:02:00.000Z",
          completedAt: "2026-09-30T20:02:00.000Z",
        };
        balance = {
          ...balance,
          received: "14.00",
          overpaid: "0.00",
          payments: [{ ...card, refunds: [refund] }],
        };
        return { balance, refund };
      }),
    });

    await openFinish(el);
    const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    const button = (selector: string) =>
      sheet()?.querySelector<HTMLElementTagNameMap["wt-button"]>(selector);
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    await expect.poll(() => button("[data-give-back]")?.disabled).toBe(false);
    expect(sheet()!.textContent).not.toContain(t("bill_refund.no_eligible_payment"));
    expect(button("[data-keep-as-tip]")?.textContent?.trim()).toBe("Keep €2.00 as tip");
    expect(sheet()!.querySelectorAll("wt-menu-row")).toHaveLength(0);
    button("[data-give-back]")!.click();
    await expect.poll(() => refund()?.payment.id).toBe("card");
    expect(refund()!.suggested).toBe("2.00");
    refund()!.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
    await expect.poll(() => button("[data-finish-settled]")?.disabled).toBe(false);
    expect(api.refundBillPayment).toHaveBeenCalledWith(
      "wo-4",
      "card",
      expect.objectContaining({ appliedAmount: "2.00" }),
      expect.anything(),
    );
    button("[data-finish-settled]")!.click();
    await expect.poll(() => vi.mocked(api.finishTable).mock.calls.length).toBe(2);
  });

  describe("Finish and the refund window show only the amount on a closed bill overpaid by €9.50", () => {
    const cash = (applied: string) => paymentOf({ id: "cash", applied, tendered: applied });
    const card = (applied: string) =>
      cardPaymentOf({ id: "card", applied, receivedAt: "2026-09-30T20:01:00.000Z" });
    async function overpaidFinish(payments: BillPaymentView[], locale: "en" | "es" = "en") {
      const received = payments.reduce((sum, { applied }) => sum + Number(applied), 0).toFixed(2);
      const total = (Number(received) - 9.5).toFixed(2);
      const balance = balanceOf({
        status: "settled",
        total,
        received,
        outstanding: "0.00",
        overpaid: "9.50",
        payments,
      });
      const { el } = await mountFinish({
        finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        getPartyBills: vi.fn(async () => [
          {
            ...tabBill,
            status: "settled",
            total,
            outstanding: "0.00",
            overpaid: "9.50",
            hasPayments: true,
          },
        ]),
        getBillBalance: vi.fn(async () => balance),
      });
      await openPartyTable(el);
      setLocale(locale);
      onTestFinished(() => setLocale("en"));
      await flush(el);
      emit(tableOrder(el)!, "finish-table");
      await flush(el, 8);
      const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
      const refund = () =>
        sheet()?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-give-back]");
      await expect.poll(() => refund()?.disabled).toBe(false);
      const finishLabel = refund()!.textContent!.trim();
      refund()!.click();
      const dialog = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
      await expect
        .poll(() => dialog()?.shadowRoot?.querySelector("[data-refund-continue]"))
        .toBeTruthy();
      await dialog()!.updateComplete;
      const windowLabel = dialog()!
        .shadowRoot!.querySelector("[data-refund-continue]")!
        .textContent!.trim();
      return [finishLabel, windowLabel];
    }

    it.each([
      { paid: "by card", payments: () => [card("30.00")] },
      { paid: "in cash", payments: () => [cash("30.00")] },
    ])("shows only the amount when paid $paid", async ({ payments }) => {
      expect(await overpaidFinish(payments())).toEqual(["Refund €9.50", "Refund €9.50"]);
    });

    it("names no way when the cash the refund takes first holds less than the €9.50", async () => {
      expect(await overpaidFinish([cash("5.00"), card("40.00")])).toEqual([
        "Refund €9.50",
        "Refund €5.00",
      ]);
    });

    it("shows just the amount when the cash the refund takes first holds exactly the €9.50", async () => {
      expect(await overpaidFinish([cash("9.50"), card("40.00")])).toEqual([
        "Refund €9.50",
        "Refund €9.50",
      ]);
    });

    it("shows the amount alone in Spanish", async () => {
      expect(await overpaidFinish([card("30.00")], "es")).toEqual([
        "Devolver 9,50\u00a0€",
        "Devolver 9,50\u00a0€",
      ]);
    });
  });

  it("keeps Finish shut, and lists no Paid, for a closed bill still owing beside one refunded", async () => {
    const card = cardPaymentOf({ id: "card", applied: "16.00" });
    let balance = balanceOf({
      status: "settled",
      total: "14.00",
      received: "16.00",
      outstanding: "0.00",
      overpaid: "2.00",
      payments: [card],
    });
    const owingBill = {
      ...checkBill,
      status: "settled" as const,
      outstanding: "3.00",
      hasPayments: true,
    };
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      getPartyBills: vi.fn(async () => [
        {
          ...tabBill,
          status: "settled",
          outstanding: "0.00",
          overpaid: balance.overpaid,
          hasPayments: true,
        },
        owingBill,
      ]),
      getBillBalance: vi.fn(async () => balance),
      refundBillPayment: vi.fn(async () => {
        const refund: BillRefundView = {
          id: "refund-1",
          paymentId: "card",
          submissionId: "refund-submission",
          appliedAmount: "2.00",
          tipAmount: "0.00",
          reason: "Overpaid",
          state: "completed",
          createdAt: "2026-09-30T20:02:00.000Z",
          completedAt: "2026-09-30T20:02:00.000Z",
        };
        balance = {
          ...balance,
          received: "14.00",
          overpaid: "0.00",
          payments: [{ ...card, refunds: [refund] }],
        };
        return { balance, refund };
      }),
    });

    await openFinish(el);
    const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    const button = (selector: string) =>
      sheet()?.querySelector<HTMLElementTagNameMap["wt-button"]>(selector);
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    const paidRows = () =>
      [...(sheet()?.querySelectorAll("wt-menu-row") ?? [])].map((row) => row.label);
    await expect.poll(() => button("[data-give-back]")?.disabled).toBe(false);
    expect(paidRows()).toEqual([]);
    button("[data-give-back]")!.click();
    await expect.poll(() => refund()?.payment.id).toBe("card");
    refund()!.shadowRoot!.querySelector<HTMLElement>("[data-refund-continue]")!.click();
    await expect.poll(() => button("[data-give-back]")).toBeNull();
    await expect.poll(() => sheet()?.querySelector("[data-overpaid-bill]")).toBeNull();
    await expect.poll(() => paidRows()).toHaveLength(1);
    expect(paidRows()[0]).toContain(billNumberLabel(tabBill));
    expect(button("[data-finish-settled]")!.disabled).toBe(true);
    expect(sheet()!.querySelector("wt-form-actions")!.error).toBe(
      codeMessage("party.bill_outstanding"),
    );
  });

  it("lists no deferred-payment bill under Paid beside a closed bill paid over", async () => {
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      getPartyBills: vi.fn(async () => [
        {
          ...tabBill,
          status: "settled",
          outstanding: "0.00",
          overpaid: "2.00",
          hasPayments: true,
        },
        {
          ...checkBill,
          status: "settled" as const,
          outstanding: "0.00",
          hasPayments: true,
          deferred: true as const,
        },
      ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          status: "settled",
          total: "14.00",
          received: "16.00",
          outstanding: "0.00",
          overpaid: "2.00",
          payments: [cardPaymentOf({ id: "card", applied: "16.00" })],
        }),
      ),
    });

    await openFinish(el);
    const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    await expect
      .poll(
        () =>
          sheet()?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-give-back]")?.disabled,
      )
      .toBe(false);
    expect([...sheet()!.querySelectorAll("wt-menu-row")].map((row) => row.label)).toEqual([]);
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
          return {
            ...bill,
            hasPayments: true,
            status,
            overpaid,
            outstanding,
            ...(status === "settled"
              ? { keptTip: bill.workingOrderId === "wo-check" ? "6.00" : "2.00" }
              : {}),
          };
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
    vi.mocked(api.keepOverpaidAsTip).mockRejectedValueOnce({ code: "bill.below_advances" });
    button(`${second} [data-keep-as-tip]`)!.click();
    await expect
      .poll(() => sheet()?.querySelector("wt-form-actions")?.error)
      .toBe("Part of the overpayment has its own receipt and cannot be kept as a tip.");
    await expect.poll(() => button(`${second} [data-keep-as-tip]`)?.disabled).toBe(false);
    const refusal = codeMessage("bill.overpaid_changed");
    vi.mocked(api.keepOverpaidAsTip).mockRejectedValueOnce({
      code: "bill.overpaid_changed",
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
    await expect.poll(() => sheet()?.querySelector("wt-menu-row")?.value).toBe("€6.00 kept as tip");
    expect(
      sheet()!.querySelector("wt-menu-row")!.shadowRoot!.querySelector('wt-icon[name="check"]'),
    ).not.toBeNull();
    const row = sheet()!.querySelector("wt-menu-row")!.shadowRoot!.querySelector(".row")!;
    expect(getComputedStyle(row).paddingInline).toBe("0px");
    expect(button("[data-finish-settled]")?.disabled).toBe(true);
    expect(api.keepOverpaidAsTip).toHaveBeenCalledWith(
      "wo-check",
      expect.any(String),
      { overpaid: "6.00" },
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
    expect(Array.from(sheet()!.querySelectorAll("wt-menu-row"), (item) => item.value)).toEqual([
      "€2.00 kept as tip",
      "€6.00 kept as tip",
    ]);
    expect(api.finishTable).toHaveBeenCalledOnce();
    button("[data-finish-settled]")!.click();
    await expect
      .poll(() => vi.mocked(api.finishTable).mock.calls.at(-1)?.slice(0, 2))
      .toEqual(["v1", 5]);
    expect(api.finishTable).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["bill.refund_in_progress", {}, 390, 844, 100],
    ["order.payment_in_flight", { reserved: "1.00" }, 390, 844, 100],
    ["bill.refund_in_progress", {}, 844, 390, 100],
    ["bill.refund_in_progress", {}, 620, 340, 130],
  ] as const)(
    "says %s once in Finish, as the red line under Try again, when Keep as tip finds it (%o, %i×%i, text at %i per cent)",
    async (code, held, width, height, scale) => {
      await pageAt(width, height, scale);
      onTestFinished(resetPage);
      // Whether the line wraps, and so whether the window's foot reaches Try again, follows the font.
      await usePhoneFont();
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

      // The step sheet hands its footer to its own window, which draws the footer's line.
      const shownLine = () =>
        sheet()!
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector<HTMLElement>(".footer > [data-error]");
      await expect.poll(shownLine).not.toBeNull();
      const line = shownLine()!;
      expect(line.getAttribute("role")).toBe("alert");
      expect(line.textContent!.trim()).toBe(codeMessage(code));
      await expect
        .poll(() => line.getBoundingClientRect().top - retry()!.getBoundingClientRect().bottom)
        .toBeGreaterThanOrEqual(0);
      // On a phone the window is still sliding up from below the screen.
      await expect
        .poll(() => {
          const box = retry()!.getBoundingClientRect();
          const pressed = (retry()!.getRootNode() as ShadowRoot).elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          );
          return retry()!.contains(pressed);
        })
        .toBe(true);

      retry()!.click();
      await expect
        .poll(() => sheet()!.querySelector("[role=status]")?.textContent)
        .toBe(codeMessage(code));
      expect(sheet()!.querySelector("wt-form-actions")!.error).toBe("");
    },
  );

  it("shows a previously kept amount when Finish opens", async () => {
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      getPartyBills: vi.fn().mockResolvedValue([
        { ...tabBill, outstanding: "-5.00", overpaid: "5.00", hasPayments: true },
        {
          ...checkBill,
          status: "settled",
          outstanding: "0.00",
          hasPayments: true,
          keptTip: "6.00",
        },
      ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          total: "14.00",
          received: "19.00",
          outstanding: "-5.00",
          overpaid: "5.00",
          payments: [paymentOf({ applied: "19.00" })],
        }),
      ),
    });
    await openFinish(el);
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector("[data-finish-overpaid]")?.querySelector("wt-menu-row")
            ?.value,
      )
      .toBe("€6.00 kept as tip");
  });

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

  it.each([
    { read: "the balance", listed: "open", balance: "settled" },
    { read: "the table's list", listed: "settled", balance: "open" },
  ] as const)(
    "offers Refund and Keep in Finish when only $read says the bill has closed",
    async ({ listed, balance }) => {
      const { el } = await mountFinish({
        finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        getPartyBills: vi.fn().mockResolvedValue([
          {
            ...tabBill,
            status: listed,
            outstanding: listed === "open" ? "-5.00" : "0.00",
            overpaid: "5.00",
            hasPayments: true,
          },
        ]),
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            status: balance,
            total: "14.00",
            received: "19.00",
            outstanding: balance === "open" ? "-5.00" : "0.00",
            overpaid: "5.00",
            payments: [cardPaymentOf({ id: "card", applied: "19.00" })],
          }),
        ),
      });
      await openFinish(el);
      const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
      await expect
        .poll(() => sheet()?.querySelector("[data-give-back]")?.textContent?.trim())
        .toBe("Refund €5.00");
      expect(sheet()!.querySelector("[data-keep-as-tip]")?.textContent?.trim()).toBe(
        "Keep €5.00 as tip",
      );
    },
  );

  it("offers Refund without Keep in Finish for someone who cannot take payments", async () => {
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          { ...tabBill, outstanding: "-5.00", overpaid: "5.00", hasPayments: true },
        ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          total: "14.00",
          received: "19.00",
          outstanding: "-5.00",
          overpaid: "5.00",
          payments: [cardPaymentOf({ id: "card", applied: "19.00" })],
        }),
      ),
    });
    emit(await toFloor(el, ["sale.refund"]), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    emit(tableOrder(el)!, "finish-table");
    const sheet = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    await expect.poll(() => sheet()?.querySelector("[data-give-back]")).toBeTruthy();
    expect(sheet()!.querySelector("[data-keep-as-tip]")).toBeNull();
  });

  it.each(["open", "settled"] as const)("keeps the mixed excess in Finish (%s)", async (status) => {
    const balance = balanceOf({
      status,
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
    await expect.poll(() => tip()?.textContent?.trim()).toBe("Keep €5.00 as tip");
    expect(sheet()!.querySelector("wt-card p")?.textContent?.trim()).toBe(
      "Bill 1 is overpaid by €5.00.",
    );
    expect(sheet()!.querySelector("[data-give-back]")?.textContent?.trim()).toBe("Refund €5.00");
    tip()!.click();
    await expect
      .poll(() => keepOverpaidAsTip.mock.calls[0]?.[2])
      .toEqual({
        overpaid: "5.00",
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
    "offers Refund and Keep for the full excess ($tipsEnabled, $method, $total)",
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
      expect(sheet()!.querySelector("[data-keep-as-tip]")?.textContent?.trim()).toBe(
        "Keep €2.00 as tip",
      );
      expect(sheet()!.querySelector("wt-form-actions")!.error).toBe("");
      expect(sheet()!.querySelector("wt-card p")?.textContent?.trim()).toBe(
        "Bill 1 is overpaid by €2.00.",
      );
      expect(sheet()!.querySelector("wt-card [role=status]")).toBeNull();
    },
  );

  it("offers Keep alone without a refund explanation on each Finish card", async () => {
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
    await expect.poll(() => sheet()?.querySelectorAll("wt-card [data-keep-as-tip]").length).toBe(2);
    for (const { workingOrderId } of bills) {
      const card = sheet()!
        .querySelector(`[data-overpaid-bill="${workingOrderId}"]`)!
        .closest("wt-card")!;
      expect(card.querySelector("[role=status]")).toBeNull();
      expect(card.querySelector("[data-give-back]")).toBeNull();
      expect(card.querySelector("[data-keep-as-tip]")?.textContent?.trim()).toBe(
        "Keep €2.00 as tip",
      );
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
    void finishDialog(el)!.retryReasons!();
    await flush(el, 6);
    expect(finishDialog(el)!.reasons).toBeNull();
    expect(finishDialog(el)!.reasonsLoading).toBe(false);
    expect(finishDialog(el)!.reasonsFailure).toBe("box-unreachable");
    void finishDialog(el)!.retryReasons!();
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
    void dialog.retryReasons!();
    void dialog.retryReasons!();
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
      expect(finishDialog(el)!.shadowRoot!.querySelector("[data-removal]")).toBeNull();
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

  it("offers the unused booking after the unserved dish decision", async () => {
    const { el } = await mountFinish({
      finishTable: vi
        .fn()
        .mockRejectedValueOnce(refusal())
        .mockRejectedValueOnce({ code: "bill.payments_received" }),
    });
    await openFinish(el);
    vi.mocked(api.getPartyBills).mockResolvedValue([
      { ...tabBill, status: "settled", outstanding: "0.00", hasPayments: true },
      {
        ...checkBill,
        status: "open",
        total: "0.00",
        outstanding: "0.00",
        hasPayments: true,
        holdsMoney: true,
      },
    ]);
    vi.mocked(api.getBillBalance).mockResolvedValue(
      balanceOf({
        workingOrderId: checkBill.workingOrderId,
        total: "0.00",
        received: "10.00",
        outstanding: "-10.00",
        payments: [
          paymentOf({
            method: "booking_advance",
            hasTicket: true,
            applied: "10.00",
            refundable: { applied: "10.00", tip: "0.00" },
          }),
        ],
      }),
    );
    await choose(el, true);
    expect(el.shadowRoot!.querySelector("[data-keep-as-tip]")?.textContent).toContain(
      "Keep €10.00 as tip",
    );
  });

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

  it("keeps Refund on the order when the automatic refund read fails", async () => {
    const bill = emptiedBill();
    const { el } = await mountFinish({
      finishTable: vi.fn().mockRejectedValueOnce(refusal()).mockImplementation(bill.remove),
      ...bill.reads,
    });
    await openFinish(el);
    bill.reads.getBillBalance
      .mockResolvedValueOnce(emptyBalance("wo-4", true))
      .mockRejectedValueOnce(new TypeError("offline"));
    await choose(el, true);
    expect(refundWindow(el)).toBeNull();
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
    await expect.poll(() => refundWindow(el)?.payment.id).toBe("pay-wo-4");
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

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
            const pair = emptyPair();
            const rows = [dish(), dish("line-2", "wo-check")];
            const finish = vi
              .fn()
              .mockRejectedValueOnce(refusal(rows))
              .mockRejectedValueOnce({ code: "authorization.not_permitted" })
              .mockImplementation(pair.remove);
            const { el, host } = await mountFinish({
              finishTable: finish,
              ...pair.reads,
            });
            host.setAttribute("data-theme", theme);
            document.body.style.background = getComputedStyle(host).backgroundColor;
            document.documentElement.style.background = getComputedStyle(host).backgroundColor;
            await openPartyTable(el);
            setLocale(locale);
            await flush(el);
            emit(tableOrder(el)!, "finish-table");
            await flush(el, 8);
            const dialog = finishDialog(el)!;
            expect(dialog.shadowRoot!.querySelector("wt-step-sheet")!.nameDetail).toBe(
              locale === "es" ? "2 platos sin servir" : "2 dishes not served",
            );
            expect(dialog.shadowRoot!.textContent).toContain(
              locale === "es" ? "1 plato sin servir en la cuenta 1" : "1 dish not served on Bill 1",
            );
            await expectNoA11yViolations(dialog);
            expect(innerWidth).toBe(width);
            await expect
              .poll(
                () =>
                  dialog.shadowRoot!.querySelector("[data-confirm]")!.getBoundingClientRect()
                    .bottom,
              )
              .toBeLessThanOrEqual(844);
            for (const selector of ["[data-confirm]", "[data-close]"]) {
              const button =
                dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;
              const bounds = (
                selector === "[data-close]"
                  ? dialog
                      .shadowRoot!.querySelector("wt-step-sheet")!
                      .shadowRoot!.querySelector("wt-icon-button")!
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
            expect(tableOrder(el)?.orderId).toBe("wo-4");
            expect(refundWindow(el)?.suggested).toBe("5.50");
            await slidIn(slideOf(refundWindow(el)!).sheet);
            await expectNoA11yViolations(refundWindow(el)!);
            const refund = refundWindow(el)!.shadowRoot!.querySelector("[data-refund-continue]")!;
            expect(refund.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
            await page.screenshot({
              path: `__screenshots__/a773-finish-app/refund-${locale}-${theme}-${width}.png`,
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
});

describe("till-app: a full invoice left unpaid, naming a customer", () => {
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
    leftUnpaid: true,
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
      splitAfterPrint: vi.fn(async () => {
        bills = [tabBill, credited, reopened];
        return { billId: "wo-split", correctiveNumber: "FR/4" };
      }),
    };
  }

  async function openBill(printed: PartyBill = fullInvoice) {
    const mounted = await mountApp(server(printed));
    await openPartyTable(mounted.el);
    const order = tableOrder(mounted.el)!;
    if (order.orderId !== "wo-check") await switchToBill(order, "wo-check");
    await flush(mounted.el);
    return mounted;
  }

  it("with no payment, the bill's menu offers Reopen bill", async () => {
    const { el } = await openBill();

    expect(menuItem(el, "[data-split-after-print]")).not.toBeNull();
  });

  it("holding a payment, the bill's menu offers Reopen bill", async () => {
    const { el } = await openBill({ ...fullInvoice, hasPayments: true });

    expect(menuItem(el, "[data-split-after-print]")).not.toBeNull();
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
