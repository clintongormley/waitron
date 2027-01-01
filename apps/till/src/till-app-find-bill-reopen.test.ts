import { openCollectionPay } from "../test/bill-pay-app.js";
import { cashField, openFoundCash, pressCashKeys } from "../test/cash-pay.js";
import { pressBack, pageEntry, settledAt } from "../test/window-back.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  banner,
  checkBill,
  emit,
  flush,
  held,
  lock,
  mountApp,
  seated,
  shell,
  tabBill,
  table7,
  tableOrder,
  till,
} from "../test/party-app-fixture.js";
import { openPage } from "../test/find-bill-fixtures.js";
import type { PartyBill } from "./api/floor-api.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApp } from "./till-app.js";
import {
  ID,
  back,
  billRowOf,
  bills,
  billsShown,
  box,
  boxApi,
  foot,
  inOwn,
  openBills,
  own,
  receipt,
  reopenedRow,
  resetBox,
  row,
} from "./till-app-reopen-own-screen.test-helpers.js";
import { chooseApprover, typeApproverPin } from "./widgets/approval-step.test-helpers.js";

const EARLIER_DAY = {
  code: "authorization.not_permitted",
  permission: "sale.rectify",
  status: 403,
};
const leftRow = (patch: Parameters<typeof reopenedRow>[0] = {}) => {
  const listed = reopenedRow({
    orderStatus: "placed",
    collectionStatus: "left_without_paying",
    invoiceNumber: "S/1203",
    saleId: "sale-1203",
    state: "unpaid",
    paid: "0.00",
    stillOwed: "60.00",
    ...patch,
  });
  delete listed.offTable;
  return { ...listed, onceLeftUnpaid: true as const };
};

beforeEach(() => {
  resetBox();
  box.reopened = false;
  box.listed = leftRow();
  box.bill = { outstanding: "60.00", hasPayments: false };
  box.balance = { received: "0.00", outstanding: "60.00", payments: [] };
});

const windowOf = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-dialog");
const tile = (el: TillApp) =>
  windowOf(el)?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
    "[data-reopen-bill]",
  ) ?? null;
const refusal = (el: TillApp) =>
  windowOf(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
    "wt-form-actions",
  )!.error;
const payOf = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-pay-dialog");
const pin = (el: TillApp) => el.shadowRoot!.querySelector("till-supervisor-override-dialog");

/** The box opens the bill again, on its own screen unless `box.atTable`. */
const reopens = async () => {
  box.reopened = true;
  return {
    ...row,
    ...box.bill,
    partyId: box.listed.partyId,
    ...(!box.atTable && { atTable: false }),
  };
};

/** The window Bills opens on the bill its guests left unpaid. */
async function openLeft(
  over: Record<string, unknown> = {},
  permissions?: string[],
  inBills?: (el: TillApp) => Promise<void>,
) {
  const getTill = vi.fn().mockResolvedValue({
    ...till,
    capabilities: [...till.capabilities, "take-orders", "take-cash"],
  });
  const api = boxApi({ getTill, reopenBill: vi.fn(reopens), splitAfterPrint: vi.fn(), ...over });
  const { el } = await mountApp(api);
  await openBills(el, permissions);
  await inBills?.(el);
  billRowOf(el)!.click();
  await expect.poll(() => windowOf(el)?.shadowRoot!.querySelector(".body")).toBeTruthy();
  return { el, api };
}

async function pressTile(el: TillApp) {
  tile(el)!.click();
  await flush(el, 8);
}

async function expectOwnScreen(el: TillApp, name: string) {
  await expect.poll(() => own(el) && inOwn(el, "[data-title-name]")?.textContent).toBe(name);
  expect(windowOf(el)).toBeNull();
  expect(banner(el)).toBeNull();
}

describe("Reopen bill in Bills, on a bill its guests left unpaid", () => {
  it("opens a finished table's bill on its own screen at one press, and Back shows Bills", async () => {
    box.listed = leftRow({ openedAt: new Date().toISOString() });
    const { el, api } = await openLeft();
    await pressTile(el);

    await expect.poll(() => own(el) && inOwn(el, "[data-title-reopened]")).toBeTruthy();
    expect(api.reopenBill!).toHaveBeenCalledExactlyOnceWith(
      ID,
      { expectedRevision: 7 },
      { signal: expect.any(AbortSignal) },
    );
    expect(api.splitAfterPrint!).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("till-cancel-credit-dialog")).toBeNull();
    expect(windowOf(el)).toBeNull();
    expect(tableOrder(el)).toBeNull();
    history.back();
    await expect.poll(() => billsShown(el)).toBe(true);
    expect(own(el)).toBeNull();
    expect(windowOf(el)).toBeNull();
  });

  it("shows Bills as it was left, its search and place in the list kept, on Back from the bill's own screen", async () => {
    const before = Array.from({ length: 40 }, (_, n) => leftRow({ workingOrderId: `other-${n}` }));
    let closed = false;
    const { el } = await openLeft(
      {
        // The box lists a finished table's bill by its table once it is no longer left unpaid.
        listTransactions: vi.fn(async () => {
          const list = openPage([...before, box.listed]);
          if (closed) list.rows.at(-1)!.transactionId = "bill:v1";
          return list;
        }),
        closeReopenedBill: vi.fn(async () => {
          closed = true;
          box.reopened = false;
          return { ...row, status: "settled", reopened: false };
        }),
      },
      undefined,
      async (el) => {
        el.parentElement!.style.blockSize = "100%";
        const search = bills(el)!.shadowRoot!.querySelector('wt-input[name="search"]')!;
        search.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "table 12" } }));
        await expect.poll(() => billRowOf(el)?.matches(":enabled")).toBe(true);
      },
    );
    await pressTile(el);
    await expect.poll(() => own(el) && inOwn(el, "[data-title-reopened]")).toBeTruthy();
    back(el);

    await expect.poll(() => billsShown(el) && billRowOf(el)?.dataset.transaction).toBe("bill:v1");
    await flush(el, 8);
    const shown = bills(el)!.shadowRoot!;
    expect(shown.querySelector<HTMLInputElement>('wt-input[name="search"]')!.value).toBe(
      "table 12",
    );
    const list = shown
      .querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector(".body")!
      .getBoundingClientRect();
    const place = billRowOf(el)!.getBoundingClientRect();
    expect(place.top).toBeGreaterThanOrEqual(list.top);
    expect(place.bottom).toBeLessThanOrEqual(list.bottom);
  });

  it("opens a Counter order on its own screen", async () => {
    box.listed = leftRow({ partyId: null, orderNumber: 41, tables: [] });
    const { el, api } = await openLeft();
    await pressTile(el);

    await expectOwnScreen(el, "Order 41 · 15 Oct 2026");
    expect(api.reopenBill!).toHaveBeenCalledOnce();
  });

  it("opens the same bill at a table that still holds it, whichever other bill is there", async () => {
    box.atTable = true;
    const bills: PartyBill[] = [tabBill, { ...checkBill, ...row, outstanding: "60.00" }];
    const { el, api } = await openLeft({
      getPartyBills: vi.fn(async () => bills),
      getTablesState: vi.fn(async () => [seated(), table7]),
    });
    await pressTile(el);

    await expect.poll(() => tableOrder(el)?.orderId).toBe(ID);
    expect(tableOrder(el)!.party!.id).toBe("v1");
    expect(own(el)).toBeNull();
    expect(windowOf(el)).toBeNull();
    expect(api.splitAfterPrint!).not.toHaveBeenCalled();
  });

  it("asks for a PIN on an earlier day, over the window, which Cancel leaves as it was", async () => {
    const { el, api } = await openLeft({
      listApprovers: vi.fn().mockResolvedValue([{ personId: "r1", displayName: "Rosa" }]),
    });
    api.reopenBill!.mockRejectedValueOnce(EARLIER_DAY).mockRejectedValueOnce(EARLIER_DAY);
    await pressTile(el);
    expect(pin(el)!.reason).toBe("Reopen bill");
    emit(pin(el)!, "override-cancel");
    await flush(el);
    expect(pin(el)).toBeNull();
    expect(refusal(el)).toBe("");

    await pressTile(el);
    await chooseApprover(pin(el)!, "r1");
    await typeApproverPin(pin(el)!, "2468");
    pin(el)!.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();

    await expectOwnScreen(el, "Table 12 · 15 Oct 2026");
    expect(pin(el)).toBeNull();
    expect(api.reopenBill!.mock.calls.map((call) => call[1])).toEqual([
      { expectedRevision: 7 },
      { expectedRevision: 7 },
      { expectedRevision: 7, approver: { personId: "r1", pin: "2468" } },
    ]);
  });

  describe("on a bill from a copy, which the box will not reopen until somebody says whether it was paid", () => {
    const TABLE_EDIT = { billId: ID, editorVersion: 2, draftId: null, draftRevision: null };
    /** The box's refusals: the reopening until answered, and its read of any closed order. */
    const copied = (answered: () => unknown = () => ({ revision: 8 })) => {
      let marked = true;
      return {
        reopenBill: vi.fn(async () => {
          if (marked) throw { code: "copied_bill.unanswered", status: 409, workingOrderId: ID };
          return reopens();
        }),
        retrieveWorkingOrder: vi
          .fn()
          .mockRejectedValue({ code: "working_order.not_found", status: 404, workingOrderId: ID }),
        answerCopiedBill: vi.fn(async () => {
          const answer = answered();
          marked = false;
          return answer;
        }),
      };
    };
    const question = (el: TillApp) => el.shadowRoot!.querySelector("till-copied-bill-dialog");
    const inQuestion = (el: TillApp, part: string) =>
      question(el)!.shadowRoot!.querySelector<HTMLElement>(part);
    async function ask(over = copied()) {
      const { el, api } = await openLeft(over);
      await pressTile(el);
      await expect.poll(() => question(el)).not.toBeNull();
      await question(el)!.updateComplete;
      return { el, api };
    }

    it.each([
      ["a table's bill", {}, "Has this table paid?", "No. 41 · Table 12 · €60.00", TABLE_EDIT],
      [
        "a Counter order",
        { partyId: null, tables: [] },
        "Has this order been paid?",
        "No. 41 · Counter · €60.00",
        null,
      ],
    ])(
      "asks about %s; Not paid leaves the window, whose Reopen bill then opens the bill",
      async (_, over, heading, info, expectedEdit) => {
        box.listed = leftRow({ orderNumber: 41, ...over });
        const { el, api } = await ask();
        expect(inQuestion(el, "[data-copied-heading]")!.textContent!.trim()).toBe(heading);
        expect(inQuestion(el, ".order-info")!.textContent).toBe(info);
        expect(refusal(el)).toBe("");

        inQuestion(el, "[data-copied-normal]")!.click();
        await expect.poll(() => question(el)).toBeNull();
        expect(api.answerCopiedBill!).toHaveBeenCalledExactlyOnceWith(ID, {
          expectedRevision: 7,
          expectedEdit,
          answer: "normal",
        });
        expect(tile(el)!.disabled).toBe(false);
        expect(own(el)).toBeNull();
        await pressTile(el);
        await expect.poll(() => own(el) && inOwn(el, "[data-title-reopened]")).toBeTruthy();
        expect(banner(el)).toBeNull();
      },
    );

    it("goes back to Bills, read again, once the bill was paid on the old box", async () => {
      const { el, api } = await openLeft(copied());
      const parent = await pageEntry(/\/payment\/pay$/);
      await pressTile(el);
      await expect.poll(() => question(el)).not.toBeNull();
      api.listTransactions!.mockClear();
      inQuestion(el, "[data-copied-paid]")!.click();
      await question(el)!.updateComplete;
      inQuestion(el, "[data-copied-unknown]")!.click();

      await expect.poll(() => windowOf(el)).toBeNull();
      expect(api.answerCopiedBill!.mock.calls[0]![1]).toMatchObject({ answer: "paid_on_old_box" });
      await expect.poll(() => api.listTransactions!.mock.calls.length).toBeGreaterThan(0);
      expect(billsShown(el)).toBe(true);
      expect(banner(el)).toBeNull();
      await settledAt(parent.index - 1, parent.pathname.split("/payment/")[0]!);
    });

    it("leaves the window as it was after Back", async () => {
      const { el, api } = await ask();
      inQuestion(el, "[data-copied-back]")!.click();
      await expect.poll(() => question(el)).toBeNull();
      expect(tile(el)!.disabled).toBe(false);
      expect(refusal(el)).toBe("");
      expect(banner(el)).toBeNull();
      expect(api.answerCopiedBill!).not.toHaveBeenCalled();
    });
  });

  it.each([
    ["order.payment_in_flight", "Not reopened. A card payment has no answer yet."],
    ["bill.refund_in_progress", `Not reopened. ${codeMessage("bill.refund_in_progress")}`],
  ])(
    "says why in the window when the box refuses with %s, until the next press",
    async (code, words) => {
      const { el, api } = await openLeft();
      api.reopenBill!.mockRejectedValueOnce({ code, status: 409 });
      await pressTile(el);
      expect(refusal(el)).toBe(words);
      expect(banner(el)).toBeNull();

      const { call } = held();
      api.reopenBill!.mockImplementationOnce(call as never);
      await pressTile(el);
      expect(refusal(el)).toBe("");
    },
  );

  it.each([
    ["somebody else reopened it first", { code: "bill.reopened", status: 409 }],
    ["the answer was lost", new TypeError("Failed to fetch")],
  ])("opens the bill when %s, and Back leaves it open", async (_, answer) => {
    const { el, api } = await openLeft({
      reopenBill: vi.fn(async () => {
        box.reopened = true;
        throw answer;
      }),
    });
    await pressTile(el);

    await expect.poll(() => own(el) && foot(el).length).toBeGreaterThan(0);
    back(el);
    await expect.poll(() => billsShown(el)).toBe(true);
    expect(api.closeReopenedBill!).not.toHaveBeenCalled();
  });

  it("claims the bill was not reopened only once the box has said so", async () => {
    const { el, api } = await openLeft({
      reopenBill: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await pressTile(el);
    expect(refusal(el)).toBe("Not reopened. The box did not answer.");
    api.getBillReopening!.mockRejectedValue(new TypeError("Failed to fetch"));
    await pressTile(el);
    expect(refusal(el)).toBe("The box did not answer.");
  });

  it("holds the window while the box answers, and leaves the till alone after a sign-out", async () => {
    const { call, answer } = held();
    const { el } = await openLeft({ reopenBill: call });
    tile(el)!.focus();
    await pressTile(el);
    expect([tile(el)!.disabled, tile(el)!.busy]).toEqual([false, true]);
    expect(tile(el)!.label).toBe("Reopen bill");
    expect(tile(el)!.querySelector("wt-spinner")).not.toBeNull();
    expect(windowOf(el)!.shadowRoot!.activeElement).toBe(tile(el));
    const pay =
      windowOf(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay]")!;
    expect([pay.disabled, pay.loading]).toEqual([true, false]);
    windowOf(el)!.reopen.press();
    await flush(el);
    expect(call).toHaveBeenCalledOnce();

    emit(shell(el), "logout");
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();
    answer.settle(await reopens());
    await flush(el, 8);
    expect(own(el)).toBeNull();
    expect(windowOf(el)).toBeNull();
  });

  it.each([
    [
      "the person signs out",
      async (el: TillApp) => {
        emit(shell(el), "logout");
        await expect.poll(() => lock(el)).not.toBeNull();
      },
    ],
    [
      "the window closes",
      async (el: TillApp) => {
        emit(windowOf(el)!, "find-bill-close", null);
        await expect.poll(() => windowOf(el)).toBeNull();
      },
    ],
  ])("sends nothing once %s while the bill is still being read", async (_, leave) => {
    const { call, answer } = held();
    const { el, api } = await openLeft({ getBillReopening: call });
    await pressTile(el);
    expect(call).toHaveBeenCalledOnce();

    await leave(el);
    answer.settle({ reopened: false, revision: 7, mayReopen: true });
    await flush(el, 8);
    expect(api.reopenBill!).not.toHaveBeenCalled();
    expect(own(el)).toBeNull();
  });
});

describe("where Bills offers Reopen bill on a bill left unpaid", () => {
  const cancellable = { expectedPartyRevision: 7 };
  const ORDINARY = { collectionStatus: "waiting_for_payment", onceLeftUnpaid: undefined };
  const found = (over: object) => ({
    getFindBill: vi.fn(async () => ({
      ...box.listed,
      edit: {
        billId: ID,
        editorId: null,
        editorName: null,
        editorVersion: 2,
        draftId: null,
        draftRevision: null,
      },
      close: null,
      ...over,
    })),
  });
  const offered = (el: TillApp) =>
    [...windowOf(el)!.shadowRoot!.querySelectorAll(".actions wt-choice-tile")].map(
      (shown) => (shown as HTMLElementTagNameMap["wt-choice-tile"]).label,
    );

  it.each([
    ["a finished table's bill", {}, ["Reopen bill"]],
    ["a Counter order", { partyId: null, tables: [] }, ["Reopen bill"]],
    ["a bill the box lets staff cancel", { cancellable }, ["Cancel bill"]],
    [
      "a bill left unpaid, then reopened and closed still owing",
      { collectionStatus: "waiting_for_payment" },
      ["Reopen bill"],
    ],
    ["a table's printed bill, never left unpaid", ORDINARY, []],
    [
      "a Counter order with its receipt, never left unpaid",
      { ...ORDINARY, partyId: null, tables: [] },
      [],
    ],
  ])("on %s: %j gives %j", async (_, over, labels) => {
    const { el } = await openLeft(found(over));
    expect(offered(el)).toEqual(labels);
  });

  it.each([
    ["an advance taken off", { revision: 3, total: "52.00" }, ["Defer payment", "Reopen bill"]],
    ["a part payment, with no Defer payment offered", null, ["Reopen bill"]],
  ])("offers it on a bill holding %s", async (_, close, labels) => {
    const held = { state: "part-paid", total: "72.00", paid: "20.00", stillOwed: "52.00" };
    const { el } = await openLeft({
      ...found({
        ...held,
        close: close && { ...close, invoiceType: "F2", recipient: null, receiptLanguage: "en" },
      }),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, "take-orders", "take-cash", "close-deferred"],
      }),
    });
    expect(offered(el)).toEqual(labels);
    expect(windowOf(el)!.shadowRoot!.querySelector("[data-pay]")!.textContent).toContain("52.00");
  });

  it("offers it on a till that takes payments but no orders", async () => {
    const getTill = vi.fn().mockResolvedValue({ ...till, capabilities: ["take-cash"] });
    const { el } = await openLeft({ ...found({ cancellable }), getTill });
    expect(offered(el)).toEqual(["Reopen bill"]);
  });

  it("is not offered to somebody who may not take payments", async () => {
    const { el } = await openLeft({}, []);
    expect(offered(el)).toEqual([]);
    expect(receipt(el)).toBeNull();
  });
});

describe("Back from Pay on a bill left unpaid in Bills", () => {
  it("Back from cash typed on Find a bill's Pay returns to Pay's choices without asking; the next Back closes Pay and keeps the bill's window, and the third shows Find a bill", async () => {
    const { el } = await openLeft();
    const parent = await pageEntry(/\/payment\/pay$/);
    const pay = await openFoundCash(el.shadowRoot!.querySelector("till-find-bill-dialog")!);
    await settledAt(parent.index + 1, parent.pathname + "/window/1");
    await pressCashKeys(pay, ["4"]);
    expect(cashField(pay)!.value).not.toBe("");
    await pressBack(el);
    await expect.poll(() => cashField(pay)).toBeNull();
    await settledAt(parent.index + 1, parent.pathname + "/window/1");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(payOf(el)?.shadowRoot!.querySelector("[data-quiet-pay-cash]")).toBeTruthy();
    await pressBack(el);
    await settledAt(parent.index, parent.pathname);
    await expect.poll(() => payOf(el)).toBeNull();
    expect(tile(el)).toBeTruthy();
    await pressBack(el);
    await settledAt(parent.index - 1, parent.pathname.split("/payment/")[0]!);
    expect(windowOf(el)).toBeFalsy();
  });

  it("Back closes Find a bill's Pay and keeps the bill's window, and the next Back shows Find a bill", async () => {
    const { el } = await openLeft();
    const parent = await pageEntry(/\/payment\/pay$/);
    await openCollectionPay(el);
    await settledAt(parent.index + 1, parent.pathname + "/window/1");
    await pressBack(el);
    await settledAt(parent.index, parent.pathname);
    await expect.poll(() => payOf(el)).toBeNull();
    expect(tile(el)).toBeTruthy();
    await pressBack(el);
    await settledAt(parent.index - 1, parent.pathname.split("/payment/")[0]!);
    expect(windowOf(el)).toBeFalsy();
  });
});
