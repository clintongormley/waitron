import { sentCurrent, sentDish } from "../test/sent-row-fixtures.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { showView } from "./screens/till-table-order-screen.test-helpers.js";
import { openPartyMenu } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { type DraftServer } from "./widgets/test-helpers.js";
import { SUBMIT_RETRY_PAUSE_MS, TillApp } from "./till-app.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { WorkingOrderStore } from "./state/working-order.js";
import { DRAFT_SAVE_DELAY_MS, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import type { TableState, PartyBill } from "./api/floor-api.js";
import type { TillProduct } from "./api/menu-api.js";
import {
  zone,
  table,
  seated,
  table4,
  table7,
  table9,
  tabBill,
  checkBill,
  tabLine,
  saleResult,
  till,
  api,
  drafts,
  mountApp,
  flush,
  emit,
  lock,
  shell,
  floor,
  tableOrder,
  banner,
  toFloor,
  openPartyTable,
  closingEdits,
  held,
  oneBill,
  partyDraft,
  phone,
  floorThat,
} from "../test/party-app-fixture.js";

/** A promise the test answers when it chooses. */
function deferredTables(): {
  promise: Promise<TableState[]>;
  resolve: (value: TableState[]) => void;
} {
  let resolve!: (value: TableState[]) => void;
  const promise = new Promise<TableState[]>((done) => (resolve = done));
  return { promise, resolve };
}

describe("till-app: moving a bill", () => {
  const heldRows = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { heldOrders: unknown[] }>("till-counter-screen")
      ?.heldOrders ?? null;

  it("asks where to make a bill's dish before moving it to the counter", async () => {
    const askOrderDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      revision: 3,
      deadEnds: [
        {
          key: "line-1",
          name: "Coffee",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const setMakeAt = vi.fn().mockResolvedValue({ revision: 4 });
    const moveBill = vi.fn().mockResolvedValue({ partyId: null, billId: "wo-check" });
    const { el } = await mountApp({ askOrderDeadEnds, setMakeAt, moveBill });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
    await flush(el);
    expect(askOrderDeadEnds).toHaveBeenCalledWith("wo-check", zone.id);
    expect(moveBill).not.toHaveBeenCalled();
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(
        new CustomEvent("make-at", { detail: { key: "line-1", stationId: "kitchen" } }),
      );
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(setMakeAt).toHaveBeenCalledWith(
      "wo-check",
      3,
      { "line-1": "kitchen" },
      { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
    );
    expect(moveBill).toHaveBeenCalledOnce();
  });

  it.each(["open", "closed"])("retries when a station closes (%s zone)", async (state) => {
    const closed = state === "closed";
    const askOrderDeadEnds = vi
      .fn()
      .mockResolvedValueOnce({ sends: false, deadEnds: [], stations: [] })
      .mockResolvedValue({
        sends: true,
        revision: 3,
        deadEnds: [
          {
            key: "line-1",
            name: "Coffee",
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed",
          },
        ],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      });
    const setMakeAt = vi.fn().mockResolvedValue({ revision: 4 });
    const moveBill = vi.fn();
    if (closed)
      moveBill.mockRejectedValueOnce({
        code: "service_zone.closed",
        status: 409,
        zoneId: zone.id,
        closedZoneName: "Terrace",
        closesAt: "22:00",
      });
    moveBill
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ partyId: null, billId: "wo-check" });
    const { el } = await mountApp({ askOrderDeadEnds, setMakeAt, moveBill });
    const order = await openPartyTable(el);
    emit(order, "move-bill", { to: { counter: true } });
    await flush(el);
    if (closed) {
      const question = el.shadowRoot!.querySelector("till-late-send-dialog");
      expect(question?.shadowRoot?.querySelector("wt-dialog")?.heading).toBe(
        "Terrace closed at 22:00",
      );
      await userEvent.click(
        question!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!,
      );
      await flush(el);
    }
    expect(askOrderDeadEnds).toHaveBeenCalledTimes(2);
    expect(moveBill).toHaveBeenCalledTimes(closed ? 2 : 1);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(
        new CustomEvent("make-at", { detail: { key: "line-1", stationId: "kitchen" } }),
      );
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(setMakeAt).toHaveBeenCalledOnce();
    expect(moveBill).toHaveBeenCalledTimes(closed ? 3 : 2);
    if (closed) {
      const [first, confirmed, afterStation] = moveBill.mock.calls;
      expect(confirmed![2]).toEqual({ ...first![2], closedZoneId: zone.id });
      expect(afterStation).toEqual(confirmed);
      expect(el.shadowRoot!.querySelector("till-late-send-dialog")).toBeNull();
    }
  });

  it("moves the bill on screen to the counter, sending the counter's zone and the party revision", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);
    expect(order.counterZoneId).toBe(zone.id);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledWith(
      "wo-check",
      { counter: { zoneId: zone.id } },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        expectedEdits: [
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      },
    );
  });

  it("sends no counter zone when the counter's offers could not be read", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);

    emit(order, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledWith(
      "wo-4",
      { counter: { zoneId: null } },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
      },
    );
  });

  it("after a move to the counter shows the party's remaining bills, and the counter's held orders list the moved bill", async () => {
    const moved = {
      zoneId: null,
      items: [],
      id: "wo-check",
      orderNumber: 14,
      label: "4",
      counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
      total: "30.00",
      outstanding: "30.00",
      hasPayments: false,
      partyId: null,
      openedAt: "2026-08-05T10:00:00.000Z",
      signals: [],
    };
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const listWorkingOrders = vi.fn().mockResolvedValue([]);
    const { el } = await mountApp({ getPartyBills: bills, listWorkingOrders });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    bills.mockResolvedValue([tabBill]);
    listWorkingOrders.mockResolvedValue([moved]);

    emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(tableOrder(el)!.bills).toEqual([tabBill]);
    expect(api.getTabLines).toHaveBeenLastCalledWith("wo-4");
    expect(banner(el)).toBeNull();
    emit(shell(el), "screen-select", { screen: "counter" });
    await flush(el);
    expect(heldRows(el)).toEqual([moved]);
  });

  it("keeps the floor it had when the floor cannot be read after the move", async () => {
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const { el } = await mountApp({ getPartyBills: bills });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    bills.mockResolvedValue([tabBill]);
    vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

    emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(tableOrder(el)!.tables).toEqual([table4, table7, table9]);
  });

  it("keeps the party on screen, not the older copy on the kept floor, when the floor cannot be read after the move", async () => {
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const { el } = await mountApp({ getPartyBills: bills });
    const order = await openPartyTable(el);
    emit(order, "fire-group", { groupId: "g3" });
    await flush(el);
    expect(tableOrder(el)!.party?.revision).toBe(4);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    bills.mockResolvedValue([tabBill]);
    vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

    emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(tableOrder(el)!.tables).toEqual([table4, table7, table9]);
    expect(tableOrder(el)!.party).toEqual({ ...table4.party, revision: 4 });
  });

  it("says the move stands when the held orders cannot be read again after a move to the counter", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);
    vi.mocked(api.listWorkingOrders).mockRejectedValue(new TypeError("Failed to fetch"));

    emit(order, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(
      el
        .shadowRoot!.querySelector('[data-refresh-notice="held"] .refresh-message')!
        .textContent!.trim(),
    ).toBe(t("refresh.held_after_move"));
  });

  it("stays at the table with the fresh empty bill after moving its last bill", async () => {
    const bills = vi.fn().mockResolvedValue([tabBill]);
    const { el } = await mountApp({ getPartyBills: bills });
    const order = await openPartyTable(el);
    const replacement = {
      ...checkBill,
      workingOrderId: "wo-empty",
      total: "0.00",
      outstanding: "0.00",
    };
    bills.mockResolvedValue([replacement]);
    vi.mocked(api.getTabLines).mockResolvedValue({
      lines: [],
      revision: 0,
      receiptTradingName: null,
    });

    emit(order, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-empty");
    expect(tableOrder(el)!.bills).toEqual([replacement]);
    expect(tableOrder(el)!.lines).toEqual([]);
    expect(api.getTabLines).toHaveBeenLastCalledWith("wo-empty");
  });

  describe("moving a paid bill to the counter", () => {
    const paid = { ...tabBill, status: "settled" as const, outstanding: "0.00" };
    /** Bill 1 paid and moved, beside `others`; `after` is what the box answers once it has been
     * asked. With `lost`, the answer to the move itself never arrives. */
    async function movePaid(
      others: PartyBill[],
      after: () => Promise<PartyBill[]>,
      { lost = false, listsFail = false, floorAfter = [table4, table7, table9] } = {},
    ) {
      const bills = vi.fn().mockResolvedValue([paid, ...others]);
      const askOrderDeadEnds = vi.fn();
      const { other, getTablesState } = floorThat([table4, table7, table9], floorAfter);
      const { el } = await mountApp({
        getPartyBills: bills,
        askOrderDeadEnds,
        getTablesState,
        moveBill: vi.fn(async () => {
          bills.mockImplementation(after);
          other.acted = true;
          if (lost) throw new TypeError("Failed to fetch");
          return { partyId: null, billId: "wo-4" };
        }),
      });
      await openPartyTable(el);
      emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
      await flush(el);
      const reads = () =>
        [api.listWorkingOrders, api.listCounterWaiting].map(
          (read) => vi.mocked(read).mock.calls.length,
        );
      const before = reads();
      if (listsFail)
        for (const read of [api.listWorkingOrders, api.listCounterWaiting])
          vi.mocked(read).mockRejectedValue(new TypeError("Failed to fetch"));
      emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
      await flush(el, 6);

      expect(api.moveBill).toHaveBeenCalledExactlyOnceWith(
        "wo-4",
        { counter: { zoneId: null } },
        {
          expectedPartyRevision: 3,
          partyId: "v1",
          expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
        },
      );
      expect(askOrderDeadEnds).not.toHaveBeenCalled();
      expect(reads()).toEqual(before.map((count) => count + 1));
      return el;
    }

    it("leaves the table the box finished with its last bill, reading nothing more of its party", async () => {
      const ended = vi.fn().mockRejectedValue({ code: "party.not_open" });
      const el = await movePaid([{ ...checkBill, status: "abandoned" }], ended);

      expect(tableOrder(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
      expect(ended).not.toHaveBeenCalled();
      expect(banner(el)).toBeNull();
    });

    it("stays at the table on the bill left there", async () => {
      const el = await movePaid([checkBill], async () => [checkBill]);

      expect(banner(el)).toBeNull();

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(tableOrder(el)!.bills).toEqual([checkBill]);
    });

    it("leaves the table when the move's answer is lost and the last bill has gone", async () => {
      const abandoned: PartyBill = { ...checkBill, status: "abandoned" };
      const el = await movePaid([abandoned], async () => [abandoned], {
        lost: true,
        floorAfter: [table(), table7, table9],
      });

      expect(tableOrder(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull();
      expect(banner(el)).toBeNull();
    });

    it.each([
      ["left there", [checkBill]],
      ["another till has added since", []],
    ])(
      "goes to the bill %s when the move's answer is lost and the bill has gone",
      async (_, others) => {
        const el = await movePaid(others, async () => [checkBill], { lost: true });

        expect(tableOrder(el)!.orderId).toBe("wo-check");
        expect(tableOrder(el)!.bills).toEqual([checkBill]);
        expect(api.getTabLines).toHaveBeenLastCalledWith("wo-check");
        expect(banner(el)).toBeNull();
      },
    );

    it("stays on the bill when the move's answer is lost and the bill is still there", async () => {
      const el = await movePaid([checkBill], async () => [paid, checkBill], { lost: true });

      expect(tableOrder(el)!.orderId).toBe("wo-4");
      expect(tableOrder(el)!.bills).toEqual([paid, checkBill]);
      expect(banner(el)!.textContent).toContain(t("adjust.unconfirmed"));
    });

    it("does not say the bill was moved when the lists fail to refresh after a lost answer", async () => {
      const el = await movePaid([checkBill], async () => [paid, checkBill], {
        lost: true,
        listsFail: true,
      });

      const notice = el.shadowRoot!.querySelector('[data-refresh-notice="both"] .refresh-message');
      expect(notice!.textContent!.trim()).toBe(t("refresh.both"));
    });

    it("stays on the bill, saying it may have moved, when its answer is lost and the bills cannot be read", async () => {
      const el = await movePaid(
        [checkBill],
        () => Promise.reject(new TypeError("Failed to fetch")),
        { lost: true },
      );

      expect(tableOrder(el)!.orderId).toBe("wo-4");
      expect(tableOrder(el)!.bills).toEqual([paid, checkBill]);
      expect(banner(el)!.textContent).toContain(t("adjust.unconfirmed_unread"));
      expect(banner(el)!.textContent).not.toContain(t("adjust.unconfirmed"));
    });

    it.each([
      ["gone", []],
      ["still there", [paid]],
    ])(
      "leaves another table on screen when it was opened while a lost move's bills were read: bill %s",
      async (_, left) => {
        const bill7: PartyBill = { ...tabBill, workingOrderId: "wo-7", partyId: "v7" };
        let release: (bills: PartyBill[]) => void = () => undefined;
        const el = await movePaid(
          [],
          () => new Promise<PartyBill[]>((resolve) => (release = resolve)),
          { lost: true },
        );
        const answer = release;
        vi.mocked(api.getPartyBills).mockResolvedValue([bill7]);
        emit(tableOrder(el)!, "back-to-floor");
        await waitForTableExit(el);
        await flush(el);
        emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
        await flush(el);
        expect(tableOrder(el)!.orderId).toBe("wo-7");

        answer(left);
        await flush(el);

        expect(tableOrder(el)!.orderId).toBe("wo-7");
        expect(tableOrder(el)!.party!.id).toBe("v7");
        expect(tableOrder(el)!.bills).toEqual([bill7]);
        expect(banner(el)).toBeNull();
      },
    );
  });

  it("sends that it read a free table free, and stays with the party", async () => {
    const { el } = await mountApp({
      moveBill: vi.fn().mockResolvedValue({ partyId: "v9", billId: "wo-check" }),
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    vi.mocked(api.getPartyBills).mockResolvedValue([tabBill]);

    emit(tableOrder(el)!, "move-bill", { to: { tableId: "t9", seated: null } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledWith(
      "wo-check",
      { tableId: "t9" },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        otherPartyId: null,
        expectedEdits: [
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      },
    );
    expect(tableOrder(el)!.party).toEqual(table4.party);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("sends the party it read at a seated table with that party's revision, and says nothing about the bills", async () => {
    const { el } = await mountApp({
      moveBill: vi.fn().mockResolvedValue({ partyId: "v7", billId: "wo-check" }),
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    emit(tableOrder(el)!, "move-bill", {
      to: { tableId: "t7", seated: { id: "v7", revision: 9 } },
    });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledWith(
      "wo-check",
      { tableId: "t7" },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits: [
          { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      },
    );
    expect(banner(el)).toBeNull();
  });

  it("sends the party the waiter picked, though the floor read since seats another there", async () => {
    const pedro = seated(
      { id: "t7", label: "7" },
      { id: "v8", revision: 2, openingBillId: "wo-8", tableIds: ["t7"] },
    );
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, pedro, table9]),
    });
    const order = await openPartyTable(el);

    emit(order, "move-bill", {
      to: { tableId: "t7", seated: { id: "v7", revision: 9 } },
    });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledWith(
      "wo-4",
      { tableId: "t7" },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits: [
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      },
    );
  });

  it("leaves another table's bill on screen when the moved bill's party is read after the waiter opened it", async () => {
    const bill7: PartyBill = { ...tabBill, workingOrderId: "wo-7", partyId: "v7" };
    let release: (bills: PartyBill[]) => void = () => undefined;
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const { el } = await mountApp({ getPartyBills: bills });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    bills.mockImplementation((partyId: string) =>
      partyId === "v1"
        ? new Promise<PartyBill[]>((resolve) => (release = resolve))
        : Promise.resolve([bill7]),
    );

    emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    release([tabBill]);
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(tableOrder(el)!.party!.id).toBe("v7");
    expect(tableOrder(el)!.bills).toEqual([bill7]);
  });

  it("says nothing about the bills after Move this bill", async () => {
    const { el } = await mountApp({
      moveBill: vi.fn().mockResolvedValue({ partyId: "v7", billId: "wo-7" }),
    });
    const order = await openPartyTable(el);

    emit(order, "move-bill", { to: { tableId: "t7", seated: { id: "v7", revision: 9 } } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(banner(el)).toBeNull();
  });

  it.each([
    "bill.paid",
    "bill.reopened",
    "bill.overpaid",
    "allergy.unanswered",
    "party.not_open",
    "service_zone.not_allowed",
    "group.held_leaves_party",
    "table.needs_clearing",
    "table.already_in_party",
  ])("shows %s in its own words, and moves nothing on screen", async (code) => {
    const { el } = await mountApp({ moveBill: vi.fn().mockRejectedValue({ code }) });
    const order = await openPartyTable(el);

    emit(order, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage(code));
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("reloads and says what changed when another device changed the party first", async () => {
    const reads = floorThat(
      [table4, table7, table9],
      [seated({}, { revision: 5, billCount: 2 }), table7, table9],
    );
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      moveBill: vi
        .fn()
        .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 5 }),
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    expect(tableOrder(el)!.party!.revision).toBe(5);
  });

  const movedFloor = () => [seated({}, { revision: 4 }), table7, table9];
  /** Table 4's row, the table the order was opened from, in the order screen's tables. */
  const table4Row = (el: TillApp) => tableOrder(el)!.tables.find((row) => row.id === "t4")!;

  it("Move a bill's floor read is not replaced by an older poll that answers later", async () => {
    const poll = deferredTables();
    const getTablesState = vi.fn().mockResolvedValue([table4, table7, table9]);
    const { el } = await mountApp({ getTablesState });
    const order = await openPartyTable(el);
    getTablesState.mockReturnValueOnce(poll.promise).mockResolvedValue(movedFloor());

    emit(order, "floor-refresh");
    await flush(el);
    emit(order, "move-bill", { to: { tableId: "t9", seated: null } });
    await flush(el);
    expect(table4Row(el).party!.revision).toBe(4);
    poll.resolve([table4, table7, table9]);
    await flush(el);

    expect(table4Row(el).party!.revision).toBe(4);
  });

  // Passes on a rule that applies every answer too; it fails a rule that drops an answer once a
  // newer read has started.
  it("Move a bill's floor read is applied when a poll starts before it answers", async () => {
    const moveRead = deferredTables();
    const poll = deferredTables();
    const getTablesState = vi.fn().mockResolvedValue([table4, table7, table9]);
    const { el } = await mountApp({ getTablesState });
    const order = await openPartyTable(el);
    const readsBefore = getTablesState.mock.calls.length;
    getTablesState.mockReturnValueOnce(moveRead.promise).mockReturnValueOnce(poll.promise);

    emit(order, "move-bill", { to: { tableId: "t9", seated: null } });
    await expect.poll(() => getTablesState.mock.calls.length).toBe(readsBefore + 1);
    emit(tableOrder(el)!, "floor-refresh");
    await flush(el);
    expect(getTablesState).toHaveBeenCalledTimes(readsBefore + 2);
    moveRead.resolve(movedFloor());
    await flush(el);

    expect(table4Row(el).party!.revision).toBe(4);
    expect(tableOrder(el)!.party!.revision).toBe(4);
  });
});

describe("A803 bill gone: a bills read no longer holds the bill on screen", () => {
  const dish: TillProduct = {
    id: "flan",
    menuItemId: "flan",
    menuId: "cat-default",
    name: "Flan",
    pricingUnit: "each",
    unitPrice: "5.00",
    category: null,
    allergens: null,
  };
  const paid = (bill: PartyBill): PartyBill => ({
    ...bill,
    status: "settled",
    outstanding: "0.00",
  });
  const gone = (el: TillApp) =>
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-bill-gone]");

  /** Another till changed the party, so this till's next party command is refused and the party's
   * bills are read again. */
  async function rereadAfterAnotherTill(el: TillApp): Promise<void> {
    vi.mocked(api.setPartyName).mockRejectedValueOnce({
      code: "party.out_of_date",
      partyId: "v1",
      revision: 5,
    });
    emit(tableOrder(el)!, "name-party", { name: "Ana" });
    await flush(el);
    await flush(el);
  }

  /** The draft saves sent since `before`, as `[billId, menuItemIds]`. */
  const savesSince = (before: number) =>
    vi
      .mocked(drafts.saveDraft)
      .mock.calls.slice(before)
      .map(([, save]) => [save.billId, save.lines.map((line) => line.menuItemId)] as const);

  /** New order on a paid bill takes no dish: its draft is locked, as a save would be refused
   * `bill.paid`. */
  const newOrderRefusesPaid = (el: TillApp) => {
    const draft = partyDraft(tableOrder(el)!) as WorkingOrderStore & { billStatus: string };
    return { billStatus: draft.billStatus, locked: draft.editsLocked, lines: draft.lineCount };
  };

  /** Rings the dish on the screen now showing and waits out the draft's save delay. */
  async function ringAndWait(el: TillApp): Promise<void> {
    partyDraft(tableOrder(el)!).addProduct(dish, "1");
    await flush(el);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
  }

  it("saves the draft on Bill 1 when the Forgotten link opens Bill 2", async () => {
    const orders = sentCurrent([sentDish("tea", { workingOrderId: "wo-check" })]);
    orders.courseLateness = [
      {
        workingOrderId: "wo-check",
        groupId: null,
        courseId: null,
        band: "forgotten",
        waitingSince: new Date(Date.now() - 16 * 60_000).toISOString(),
      },
    ];
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([tabBill, checkBill]),
      readCurrentOrders: vi.fn().mockResolvedValue(orders),
    });
    const order = await openPartyTable(el);
    await showView(order, "order", { ifShown: true });
    const before = vi.mocked(drafts.saveDraft).mock.calls.length;
    partyDraft(order).addProduct(dish, "1");
    await flush(el);
    const link = order
      .shadowRoot!.querySelector("till-table-warning-band")!
      .shadowRoot!.querySelector("button")!;
    expect(link.textContent).toContain("Bill 2");
    await userEvent.click(link);
    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-check");
    await expect.poll(() => savesSince(before).at(-1)).toEqual(["wo-4", ["flan"]]);
    expect(partyDraft(tableOrder(el)!).lineCount).toBe(0);
  });

  async function onBillTwo(bills: ReturnType<typeof vi.fn>, more: Record<string, unknown> = {}) {
    const mounted = await mountApp({ getPartyBills: bills, ...more });
    const order = await openPartyTable(mounted.el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(mounted.el);
    expect(tableOrder(mounted.el)!.orderId).toBe("wo-check");
    expect(gone(mounted.el)).toBeNull();
    return mounted.el;
  }

  it("another till merged the bill on screen away: the screen shows Bill 1, says so, and the next draft names Bill 1", async () => {
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const el = await onBillTwo(bills);
    expect(location.pathname).toContain("/bill/wo-check");
    bills.mockResolvedValue([tabBill, { ...checkBill, status: "abandoned", outstanding: "0.00" }]);

    await rereadAfterAnotherTill(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(location.pathname).toContain("/bill/wo-4");
    expect(api.getTabLines).toHaveBeenLastCalledWith("wo-4");
    expect(gone(el)!.getAttribute("role")).toBe("status");
    expect(gone(el)!.textContent!.trim()).toBe(
      "Bill 2 is no longer at this table. Now showing Bill 1.",
    );
    const before = vi.mocked(drafts.saveDraft).mock.calls.length;
    await ringAndWait(el);
    expect(savesSince(before).at(-1)).toEqual(["wo-4", ["flan"]]);
  });

  it("follows a merge while keeping a refused party name on the same table", async () => {
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const el = await onBillTwo(bills, {
      setPartyName: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "name" }),
      setPartyGuestCount: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    const order = tableOrder(el)!;
    emit(order, "name-party", { name: "Ana" });
    await expect.poll(() => order.nameRefusal?.name).toBe("Ana");
    expect(location.pathname).toContain("/bill/wo-check");
    bills.mockResolvedValue([tabBill, { ...checkBill, status: "abandoned", outstanding: "0.00" }]);

    emit(order, "guests-party", { guestCount: 4 });

    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
    await expect.poll(() => location.pathname).toContain("/bill/wo-4");
    expect(tableOrder(el)?.nameRefusal?.name).toBe("Ana");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  });

  it("another till moved the bill on screen to another table: the screen shows the paid Bill 1, and New order refuses it as paid", async () => {
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const el = await onBillTwo(bills);
    bills.mockResolvedValue([paid(tabBill)]);

    await rereadAfterAnotherTill(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(api.getTabLines).toHaveBeenLastCalledWith("wo-4");
    expect(gone(el)!.textContent!.trim()).toBe(
      "Bill 2 is no longer at this table. Now showing Bill 1.",
    );
    const before = vi.mocked(drafts.saveDraft).mock.calls.length;
    await ringAndWait(el);
    expect(savesSince(before)).toEqual([]);
    expect(newOrderRefusesPaid(el)).toEqual({ billStatus: "settled", locked: true, lines: 0 });
  });

  it("lines typed on the vanished bill are not sent to the new bill, and are offered for review", async () => {
    let merged = false;
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const el = await onBillTwo(bills, {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        courses: [{ id: "desserts", name: "Desserts", displayOrder: 1, fireNowZoneIds: [] }],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
      saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
        if (merged && args[1].billId === "wo-check")
          throw { code: "tab.not_open", status: 409, tabId: "wo-check" };
        return drafts.saveDraft(...args);
      }),
    });
    const before = vi.mocked(api.saveDraft).mock.calls.length;
    const store = partyDraft(tableOrder(el)!);
    store.addProduct({ ...dish, courseId: "desserts" }, "1");
    expect(store.lines[0]!.place).toEqual({ kind: "fire" });
    merged = true;
    bills.mockResolvedValue([tabBill, { ...checkBill, status: "abandoned", outstanding: "0.00" }]);

    await rereadAfterAnotherTill(el);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    const toBillOne = vi
      .mocked(api.saveDraft)
      .mock.calls.slice(before)
      .filter(([, save]) => save.billId === "wo-4");
    expect(toBillOne.flatMap(([, save]) => save.lines)).toEqual([]);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual(["Flan"]);
    expect(tableOrder(el)!.retainedDraft?.lines[0]!.place).toEqual({ kind: "fire" });
  });

  it("keeps both bills' retained dishes together for review when the shown bill vanishes", async () => {
    let merged = false;
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const { el } = await mountApp({
      getPartyBills: bills,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        courses: [
          { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
          { id: "starters", name: "Starters", displayOrder: 1, fireNowZoneIds: [] },
          { id: "desserts", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
        ],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
      saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
        if (merged && args[1].billId === "wo-check")
          throw { code: "tab.not_open", status: 409, tabId: "wo-check" };
        return drafts.saveDraft(...args);
      }),
    });
    await openPartyTable(el);
    await ringAndWait(el);
    const saved = structuredClone(drafts.drafts);
    vi.mocked(api.saveDraft).mockRejectedValueOnce(new TypeError("offline"));
    partyDraft(tableOrder(el)!).addProduct(
      { ...dish, id: "cake", menuItemId: "cake", name: "Cake", courseId: "desserts" },
      "2",
    );
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el, 6);
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual([
      "Flan",
      "Cake",
    ]);

    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true, billId: "wo-check" });
    await flush(el, 6);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    const before = vi.mocked(api.saveDraft).mock.calls.length;
    const incoming = partyDraft(tableOrder(el)!);
    incoming.addProduct(
      { ...dish, id: "coffee", menuItemId: "coffee", name: "Coffee", courseId: "drinks" },
      "1",
    );
    incoming.addProduct(
      { ...dish, id: "tea", menuItemId: "tea", name: "Tea", courseId: "starters" },
      "3",
    );
    expect(incoming.lines.map((line) => line.place)).toEqual([
      { kind: "fire" },
      { kind: "new", slot: 1 },
    ]);
    merged = true;
    bills.mockResolvedValue([tabBill, { ...checkBill, status: "abandoned", outstanding: "0.00" }]);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el, 6);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(
      tableOrder(el)!.retainedDraft?.lines.map((line) => [
        line.product.name,
        line.quantity,
        line.place,
      ]),
    ).toEqual([
      ["Flan", "1", { kind: "fire" }],
      ["Cake", "2", { kind: "new", slot: 2 }],
      ["Coffee", "1", { kind: "fire" }],
      ["Tea", "3", { kind: "new", slot: 1 }],
    ]);
    expect(gone(el)!.textContent!.trim()).toBe(
      "Bill 2 is no longer at this table. Now showing Bill 1.",
    );
    expect(banner(el)?.textContent ?? "").not.toContain(t("table.error"));
    await rereadAfterAnotherTill(el);
    expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual([
      "Flan",
      "Cake",
      "Coffee",
      "Tea",
    ]);
    expect(
      vi
        .mocked(api.saveDraft)
        .mock.calls.slice(before)
        .filter(([, save]) => save.billId === "wo-4"),
    ).toEqual([]);
    expect(drafts.drafts).toEqual(saved);
    expect(api.submitDraft).not.toHaveBeenCalled();

    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(tableOrder(el)!.retainedDraft).toBeNull();
    expect(
      partyDraft(tableOrder(el)!).lines.map((line) => [line.product.name, line.quantity]),
    ).toEqual([
      ["Flan", "1"],
      ["Cake", "2"],
      ["Coffee", "1"],
      ["Tea", "3"],
    ]);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el, 6);
    expect(
      drafts.drafts.map((draft) => [
        draft.billId,
        draft.lines.map((line) => [line.menuItemId, line.quantity]),
      ]),
    ).toEqual([
      [
        "wo-4",
        [
          ["flan", "1"],
          ["cake", "2"],
          ["coffee", "1"],
          ["tea", "3"],
        ],
      ],
    ]);
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  describe("LOOK F1: nothing but the server tells this till the bill on screen was merged away", () => {
    const abandoned = { ...checkBill, status: "abandoned" as const, outstanding: "0.00" };

    /** Bill 2 on screen; once `merge()` runs, the bills read answers it abandoned and a draft save
     * naming it is refused as the real route refuses it (`PUT /api/parties/:id/drafts`: 409
     * `tab.not_open`). No other read or refusal changes. */
    async function onBillTwoMergedLater(
      refused = "tab.not_open",
      after: PartyBill[] = [tabBill, abandoned],
      more: Record<string, unknown> = {},
    ) {
      let merged = false;
      const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
      const el = await onBillTwo(bills, {
        ...more,
        saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
          if (merged && args[1].billId === "wo-check")
            throw refused === "tab.not_open"
              ? { code: refused, status: 409, tabId: "wo-check" }
              : { code: refused, status: 409, workingOrderId: "wo-check" };
          return drafts.saveDraft(...args);
        }),
      });
      const merge = () => {
        merged = true;
        bills.mockResolvedValue(after);
      };
      return { el, merge };
    }

    const candidatePanel = (el: TillApp) =>
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-draft-candidate]");

    function expectSwitchedKeepingFlan(el: TillApp, savesBefore: number): void {
      expect(tableOrder(el)!.orderId).toBe("wo-4");
      expect(gone(el)!.textContent!.trim()).toBe(
        "Bill 2 is no longer at this table. Now showing Bill 1.",
      );
      expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual([
        "Flan",
      ]);
      expect(candidatePanel(el)!.textContent).toContain(t("unsaved.message"));
      const toBillOne = vi
        .mocked(api.saveDraft)
        .mock.calls.slice(savesBefore)
        .filter(([, save]) => save.billId === "wo-4");
      expect(toBillOne.flatMap(([, save]) => save.lines)).toEqual([]);
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(banner(el)?.textContent ?? "").not.toContain(t("table.error"));
    }

    it.each([
      { change: "merged away", refused: "tab.not_open", after: [tabBill, abandoned] },
      { change: "moved to another table", refused: "bill.other_party", after: [tabBill] },
    ])(
      "a dish rung after the bill was $change: its save is refused $refused, so the till reads the bills, shows Bill 1, says so, and offers the dish for review",
      async ({ refused, after }) => {
        const { el, merge } = await onBillTwoMergedLater(refused, after);
        merge();
        const before = vi.mocked(api.saveDraft).mock.calls.length;

        partyDraft(tableOrder(el)!).addProduct(dish, "1");
        await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
        await flush(el, 6);

        expectSwitchedKeepingFlan(el, before);
        candidatePanel(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
        await flush(el, 6);
        expect(candidatePanel(el)).toBeNull();
        expect(partyDraft(tableOrder(el)!).lines.map((line) => line.product.name)).toEqual([
          "Flan",
        ]);
        partyDraft(tableOrder(el)!).addProduct(dish, "1");
        await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
        await flush(el);
        const last = vi.mocked(api.saveDraft).mock.calls.at(-1)![1];
        expect([last.billId, last.lines.map((line) => [line.menuItemId, line.quantity])]).toEqual([
          "wo-4",
          [["flan", "2"]],
        ]);
      },
    );

    it("a refused save whose bills read cannot be had keeps the dish on screen and says the save was refused", async () => {
      const { el, merge } = await onBillTwoMergedLater();
      merge();
      vi.mocked(api.getPartyBills).mockRejectedValue(new TypeError("Failed to fetch"));

      partyDraft(tableOrder(el)!).addProduct(dish, "1");
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
      await flush(el, 6);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(partyDraft(tableOrder(el)!).lines.map((line) => line.product.name)).toEqual(["Flan"]);
      expect(banner(el)!.textContent).toContain(codeMessage("tab.not_open"));
    });

    it("Send before the save went out: the refused save moves the screen to Bill 1 and keeps the dish for review, with nothing sent", async () => {
      const { el, merge } = await onBillTwoMergedLater();
      merge();
      const before = vi.mocked(api.saveDraft).mock.calls.length;
      const store = partyDraft(tableOrder(el)!);
      store.addProduct(dish, "1");
      await flush(el);

      emit(tableOrder(el)!, "submit-draft", {
        lines: [{ menuItemId: "flan", quantity: "1" }],
        groups: [{ release: "fire", lineIndexes: [0] }],
        store,
        sent: store.lines.slice(0, 1),
      });
      await flush(el, 6);

      expectSwitchedKeepingFlan(el, before);
    });

    it.each([
      { change: "merged away", refused: "tab.not_open", after: [tabBill, abandoned] },
      { change: "moved to another table", refused: "bill.other_party", after: [tabBill] },
    ])(
      "with nothing rung, the till's own 15-second re-read of the table finds the bill $change, shows Bill 1 and says so",
      async ({ refused, after }) => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          const { el, merge } = await onBillTwoMergedLater(refused, after);
          merge();

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)!.textContent!.trim()).toBe(
            "Bill 2 is no longer at this table. Now showing Bill 1.",
          );
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it("the 15-second re-read reads no bills while the page is hidden, and finds the bill gone once it is shown again", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const { el, merge } = await onBillTwoMergedLater();
        merge();
        const reads = vi.mocked(api.getPartyBills).mock.calls.length;
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });

        await vi.advanceTimersByTimeAsync(15_000);
        await flush(el, 6);

        expect(vi.mocked(api.getPartyBills).mock.calls.length).toBe(reads);
        expect(tableOrder(el)!.orderId).toBe("wo-check");
        expect(gone(el)).toBeNull();

        delete (document as { hidden?: boolean }).hidden;
        await vi.advanceTimersByTimeAsync(15_000);
        await flush(el, 6);

        expect(tableOrder(el)!.orderId).toBe("wo-4");
        expect(gone(el)).not.toBeNull();
      } finally {
        delete (document as { hidden?: boolean }).hidden;
        vi.useRealTimers();
      }
    });

    it("on a handheld, the 15-second re-read reads no bills while the floor tab is in front", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
        const { el } = await mountApp({
          getPartyBills: bills,
          getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phone }),
          getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
          smallScreen: true,
        });
        await flush(el);
        emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
        await flush(el);
        emit(shell(el), "open-table", { tableId: "t4", seated: true });
        await flush(el);
        emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
        await flush(el);
        expect(tableOrder(el)!.orderId).toBe("wo-check");
        emit(shell(el), "screen-select", { screen: "floor" });
        await flush(el);
        bills.mockResolvedValue([tabBill, abandoned]);
        const reads = bills.mock.calls.length;

        await vi.advanceTimersByTimeAsync(15_000);
        await flush(el, 6);

        expect(bills.mock.calls.length).toBe(reads);
      } finally {
        vi.useRealTimers();
      }
    });

    it("after sign-out the 15-second re-read reads no bills", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const { el, merge } = await onBillTwoMergedLater();
        merge();
        emit(tableOrder(el)!, "logout");
        await flush(el, 6);
        const reads = vi.mocked(api.getPartyBills).mock.calls.length;

        await vi.advanceTimersByTimeAsync(30_000);
        await flush(el, 6);

        expect(vi.mocked(api.getPartyBills).mock.calls.length).toBe(reads);
      } finally {
        vi.useRealTimers();
      }
    });

    describe("LOOK fix review: the re-read beside this till's own work", () => {
      /** The presented bill's amount on Pay, how many items the ⋮ offers for the bill, and the
       * switcher's bill rows. */
      const onScreen = (el: TillApp) => {
        const screen = tableOrder(el)!.shadowRoot!;
        return {
          total: screen.querySelector("[data-pay-sheet] .foot-amount")?.textContent?.trim(),
          billItems: screen.querySelectorAll("[data-table-menu-bill] > button").length,
          rows: screen.querySelectorAll("[data-bill-switcher] [data-switch-bill]").length,
        };
      };

      it("I1: a failed 15-second bills read changes nothing on a presented bill's screen and says nothing", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          const presented: PartyBill = {
            ...checkBill,
            status: "placed",
            total: "7.80",
            outstanding: "7.80",
          };
          const bills = vi.fn().mockResolvedValue([tabBill, presented]);
          const el = await onBillTwo(bills, {
            getTabLines: vi.fn(async (id: string) => {
              if (id === "wo-check") throw { code: "tab.not_open", status: 409, tabId: id };
              return { lines: [tabLine], revision: 0 };
            }),
          });
          const shown = onScreen(el);
          expect(shown.total).toContain("7.80");
          expect(shown.billItems).toBeGreaterThan(0);
          expect(shown.rows).toBe(2);
          const reads = bills.mock.calls.length;
          bills.mockRejectedValueOnce(new TypeError("Failed to fetch"));

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);

          expect(bills.mock.calls.length).toBe(reads + 1);
          expect(onScreen(el)).toEqual(shown);
          expect(banner(el)?.textContent?.trim() ?? "").toBe("");
        } finally {
          vi.useRealTimers();
        }
      });

      it("I1: after a failed 15-second read the switcher keeps its rows, and the next read still follows the bill merged away", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          const { el, merge } = await onBillTwoMergedLater();
          vi.mocked(api.getPartyBills).mockRejectedValueOnce(new TypeError("Failed to fetch"));

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);

          expect(onScreen(el).rows).toBe(2);
          expect(tableOrder(el)!.orderId).toBe("wo-check");
          expect(gone(el)).toBeNull();

          merge();
          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)!.textContent!.trim()).toBe(
            "Bill 2 is no longer at this table. Now showing Bill 1.",
          );
        } finally {
          vi.useRealTimers();
        }
      });

      it("I1: a refused save whose bills read fails keeps the switcher's rows", async () => {
        const { el, merge } = await onBillTwoMergedLater();
        merge();
        vi.mocked(api.getPartyBills).mockRejectedValue(new TypeError("Failed to fetch"));

        partyDraft(tableOrder(el)!).addProduct(dish, "1");
        await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
        await flush(el, 6);

        expect(tableOrder(el)!.orderId).toBe("wo-check");
        expect(onScreen(el).rows).toBe(2);
        expect(banner(el)!.textContent).toContain(codeMessage("tab.not_open"));
      });

      it("m1: the 15-second re-read answering inside this till's own Move this bill says nothing about the bill this till moved", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          let moved = false;
          let holdFloor = false;
          let releaseFloor: (() => void) | undefined;
          const tables = [table4, table7, table9];
          const getTablesState = vi.fn(() => {
            if (!holdFloor) return Promise.resolve(tables);
            holdFloor = false;
            return new Promise((resolve) => (releaseFloor = () => resolve(tables)));
          });
          const moveBill = vi.fn(async () => {
            moved = true;
            holdFloor = true;
            return { partyId: null, billId: "wo-check" };
          });
          const bills = vi.fn(async () => (moved ? [tabBill] : [tabBill, checkBill]));
          const el = await onBillTwo(bills, { moveBill, getTablesState });

          await vi.advanceTimersByTimeAsync(14_000);
          emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
          await flush(el, 6);
          expect(moveBill).toHaveBeenCalledOnce();
          expect(releaseFloor).toBeDefined();
          const draftReads = vi.mocked(api.listDrafts).mock.calls.length;
          await vi.advanceTimersByTimeAsync(1_500);
          await flush(el, 6);
          expect(vi.mocked(api.listDrafts).mock.calls.length).toBeGreaterThan(draftReads);
          releaseFloor!();
          await flush(el, 6);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)).toBeNull();
        } finally {
          vi.useRealTimers();
        }
      });

      it("m1: a 15-second re-read sent before this till's own Move this bill and answering after it says nothing about the bill this till moved", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          let moved = false;
          let holdFloor = false;
          let releaseFloor: (() => void) | undefined;
          const tables = [table4, table7, table9];
          const getTablesState = vi.fn(() => {
            if (!holdFloor) return Promise.resolve(tables);
            holdFloor = false;
            return new Promise((resolve) => (releaseFloor = () => resolve(tables)));
          });
          const moveBill = vi.fn(async () => {
            moved = true;
            holdFloor = true;
            return { partyId: null, billId: "wo-check" };
          });
          const read = heldBills(() => (moved ? [tabBill] : [tabBill, checkBill]));
          const el = await onBillTwo(read.bills, { moveBill, getTablesState });
          read.hold();

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);
          expect(read.held()).toBe(true);
          emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
          await flush(el, 6);
          expect(moveBill).toHaveBeenCalledOnce();
          expect(releaseFloor).toBeDefined();
          read.release([tabBill]);
          await flush(el, 6);
          releaseFloor!();
          await flush(el, 6);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)).toBeNull();
        } finally {
          vi.useRealTimers();
        }
      });

      it("m1: a 15-second re-read sent before this till's own Split table took the bill on screen answers after it and says nothing", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          const atTwo = seated({}, { tableIds: ["t4", "t5"] });
          const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });
          const afterSplit = [
            seated({}, { revision: 4, tableIds: ["t4"] }),
            seated({ id: "t5", label: "5" }, { id: "v-split", revision: 0, tableIds: ["t5"] }),
            table7,
            table9,
          ];
          let split = false;
          let holdFloor = false;
          let releaseFloor: (() => void) | undefined;
          const getTablesState = vi.fn(() => {
            const tables = split ? afterSplit : [atTwo, table5, table7, table9];
            if (!holdFloor) return Promise.resolve(tables);
            holdFloor = false;
            return new Promise((resolve) => (releaseFloor = () => resolve(tables)));
          });
          const splitTable = vi.fn(async () => {
            split = true;
            holdFloor = true;
            return { partyId: "v-split", billIds: ["wo-check"] };
          });
          const read = heldBills(() => (split ? [tabBill] : [tabBill, checkBill]));
          const { el } = await mountApp({ getPartyBills: read.bills, getTablesState, splitTable });
          await openPartyTable(el, "t5");
          emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
          await flush(el);
          expect(tableOrder(el)!.orderId).toBe("wo-check");
          read.hold();

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);
          expect(read.held()).toBe(true);
          emit(tableOrder(el)!, "split-table", {
            tableId: "t5",
            selection: oneBill("wo-check"),
            guestCounts: { staying: null, leaving: null },
          });
          await flush(el, 6);
          expect(splitTable).toHaveBeenCalledOnce();
          expect(releaseFloor).toBeDefined();
          read.release([tabBill]);
          await flush(el, 6);
          releaseFloor!();
          await flush(el, 6);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)).toBeNull();
        } finally {
          vi.useRealTimers();
        }
      });

      it("m1: a dish's save refused inside this till's own Move this bill reads no bills and says nothing", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          let moved = false;
          let holdFloor = false;
          let releaseFloor: (() => void) | undefined;
          const tables = [table4, table7, table9];
          const getTablesState = vi.fn(() => {
            if (!holdFloor) return Promise.resolve(tables);
            holdFloor = false;
            return new Promise((resolve) => (releaseFloor = () => resolve(tables)));
          });
          const moveBill = vi.fn(async () => {
            moved = true;
            holdFloor = true;
            return { partyId: null, billId: "wo-check" };
          });
          const bills = vi.fn(async () => (moved ? [tabBill] : [tabBill, checkBill]));
          const el = await onBillTwo(bills, {
            moveBill,
            getTablesState,
            saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
              if (moved && args[1].billId === "wo-check")
                throw { code: "bill.other_party", status: 409, workingOrderId: "wo-check" };
              return drafts.saveDraft(...args);
            }),
          });
          emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
          await flush(el, 6);
          expect(releaseFloor).toBeDefined();
          const saves = vi.mocked(api.saveDraft).mock.calls.length;
          const reads = bills.mock.calls.length;

          partyDraft(tableOrder(el)!).addProduct(dish, "1");
          await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
          await flush(el, 6);

          expect(vi.mocked(api.saveDraft).mock.calls.length).toBeGreaterThan(saves);
          expect(bills.mock.calls.length).toBe(reads);
          expect(banner(el)?.textContent?.trim() ?? "").toBe("");
          releaseFloor!();
          await flush(el, 6);
          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)).toBeNull();
        } finally {
          vi.useRealTimers();
        }
      });

      it("m2: Send whose save is still out when the 15-second re-read finds the bill merged away says nothing beside the moved screen", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          let holding = false;
          let refuse: ((error: unknown) => void) | undefined;
          const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
          const el = await onBillTwo(bills, {
            saveDraft: vi.fn(async (...args: Parameters<DraftServer["saveDraft"]>) => {
              if (holding && args[1].billId === "wo-check")
                return new Promise((_, reject) => (refuse = reject));
              return drafts.saveDraft(...args);
            }),
          });
          const before = vi.mocked(api.saveDraft).mock.calls.length;
          const store = partyDraft(tableOrder(el)!);
          holding = true;
          store.addProduct(dish, "1");
          await flush(el);
          emit(tableOrder(el)!, "submit-draft", {
            lines: [{ menuItemId: "flan", quantity: "1" }],
            groups: [{ release: "fire", lineIndexes: [0] }],
            store,
            sent: store.lines.slice(0, 1),
          });
          await flush(el, 6);
          expect(refuse).toBeDefined();
          bills.mockResolvedValue([tabBill, abandoned]);

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);
          refuse!({ code: "tab.not_open", status: 409, tabId: "wo-check" });
          await flush(el, 6);

          expectSwitchedKeepingFlan(el, before);
        } finally {
          vi.useRealTimers();
        }
      });

      it("m2: a bill switch whose save is refused because the bill was merged away says nothing beside the moved screen", async () => {
        const { el, merge } = await onBillTwoMergedLater();
        merge();
        // The bills read answers after the refused save, as over a network.
        vi.mocked(api.getPartyBills).mockImplementation(
          () => new Promise((resolve) => setTimeout(() => resolve([tabBill, abandoned]), 30)),
        );
        const before = vi.mocked(api.saveDraft).mock.calls.length;
        partyDraft(tableOrder(el)!).addProduct(dish, "1");
        await flush(el);

        emit(tableOrder(el)!, "switch-bill", { workingOrderId: "wo-4" });
        await flush(el, 6);
        await new Promise((resolve) => setTimeout(resolve, 80));
        await flush(el, 6);

        expectSwitchedKeepingFlan(el, before);
      });
    });

    describe("LOOK fix review 2: this till's own work never holds the re-read back for good", () => {
      const deadEnd = {
        sends: true,
        revision: 3,
        deadEnds: [
          {
            key: "line-1",
            name: "Coffee",
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed",
          },
        ],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      };
      const deadEndsDialog = (el: TillApp) =>
        el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog");
      const continueDeadEnds = async (el: TillApp) => {
        const dialog = deadEndsDialog(el)!;
        dialog
          .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
          .dispatchEvent(
            new CustomEvent("make-at", { detail: { key: "line-1", stationId: "kitchen" } }),
          );
        await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
        dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
        await flush(el, 6);
      };

      it("I1: two Move this bill questions, the one on screen cancelled: the next 15-second re-read still follows the bill another till merged away", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          const askOrderDeadEnds = vi.fn().mockResolvedValue(deadEnd);
          const moveBill = vi.fn();
          const { el, merge } = await onBillTwoMergedLater(undefined, undefined, {
            askOrderDeadEnds,
            moveBill,
          });
          emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
          emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
          await flush(el, 6);
          expect(askOrderDeadEnds).toHaveBeenCalledTimes(2);
          const dialog = deadEndsDialog(el)!;
          const cancelled = new Promise((done) =>
            dialog.addEventListener("dead-ends-cancel", done, { once: true }),
          );
          dialog.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!.click();
          await cancelled;
          await flush(el, 6);
          expect(deadEndsDialog(el)).toBeNull();
          merge();

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);

          expect(moveBill).not.toHaveBeenCalled();
          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)!.textContent!.trim()).toBe(
            "Bill 2 is no longer at this table. Now showing Bill 1.",
          );
        } finally {
          vi.useRealTimers();
        }
      });

      it("I1: while Move this bill's question is on screen the 15-second re-read still follows the bill another till merged away, and Continue then sends nothing", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          const askOrderDeadEnds = vi.fn().mockResolvedValue(deadEnd);
          const setMakeAt = vi.fn().mockResolvedValue({ revision: 4 });
          const moveBill = vi.fn();
          const { el, merge } = await onBillTwoMergedLater(undefined, undefined, {
            askOrderDeadEnds,
            setMakeAt,
            moveBill,
          });
          emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
          await flush(el, 6);
          expect(deadEndsDialog(el)).not.toBeNull();
          merge();

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)!.textContent!.trim()).toBe(
            "Bill 2 is no longer at this table. Now showing Bill 1.",
          );
          await continueDeadEnds(el);
          expect(setMakeAt).not.toHaveBeenCalled();
          expect(moveBill).not.toHaveBeenCalled();
        } finally {
          vi.useRealTimers();
        }
      });

      it("I1: a Move this bill that gets no answer holds the 15-second re-read back only as long as the till waits on a request", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          const moveBill = vi.fn(() => new Promise(() => undefined));
          const { el, merge } = await onBillTwoMergedLater(undefined, undefined, { moveBill });
          emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
          await flush(el, 6);
          expect(moveBill).toHaveBeenCalledOnce();
          merge();
          const reads = vi.mocked(api.getPartyBills).mock.calls.length;

          await vi.advanceTimersByTimeAsync(15_000);
          await flush(el, 6);
          expect(vi.mocked(api.getPartyBills).mock.calls.length).toBe(reads);
          expect(tableOrder(el)!.orderId).toBe("wo-check");

          await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
          await flush(el, 6);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)!.textContent!.trim()).toBe(
            "Bill 2 is no longer at this table. Now showing Bill 1.",
          );
        } finally {
          vi.useRealTimers();
        }
      });

      it("m1: a dish refused on a bill another till merged away while this till's own Move this bill is out follows as soon as the move ends", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          let failMove: ((error: unknown) => void) | undefined;
          const moveBill = vi.fn(() => new Promise((_, reject) => (failMove = reject)));
          const { el, merge } = await onBillTwoMergedLater(undefined, undefined, { moveBill });
          const before = vi.mocked(api.saveDraft).mock.calls.length;
          emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
          await flush(el, 6);
          expect(failMove).toBeDefined();
          merge();
          const reads = vi.mocked(api.getPartyBills).mock.calls.length;

          partyDraft(tableOrder(el)!).addProduct(dish, "1");
          await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
          await flush(el, 6);
          expect(vi.mocked(api.saveDraft).mock.calls.length).toBeGreaterThan(before);
          expect(vi.mocked(api.getPartyBills).mock.calls.length).toBe(reads);
          expect(tableOrder(el)!.orderId).toBe("wo-check");

          failMove!(new TypeError("Failed to fetch"));
          await flush(el, 6);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)!.textContent!.trim()).toBe(
            "Bill 2 is no longer at this table. Now showing Bill 1.",
          );
          expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual([
            "Flan",
          ]);
        } finally {
          vi.useRealTimers();
        }
      });
    });

    describe("LOOK fix review 3: a dish refused during this till's own Move this bill", () => {
      /** Move this bill out; another till merges Bill 2 away; Flan is rung and its save refused
       * `tab.not_open`; the move is then refused `party.out_of_date`, so the move's own refusal
       * handling reads the bills itself. */
      async function moveRefusedAfterMerge(after: PartyBill[]) {
        let refuseMove: ((error: unknown) => void) | undefined;
        const moveBill = vi.fn(() => new Promise((_, reject) => (refuseMove = reject)));
        const { el, merge } = await onBillTwoMergedLater(undefined, after, { moveBill });
        emit(tableOrder(el)!, "move-bill", { to: { counter: true } });
        await flush(el, 6);
        expect(refuseMove).toBeDefined();
        merge();

        partyDraft(tableOrder(el)!).addProduct(dish, "1");
        await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS + 50);
        await flush(el, 6);
        expect(tableOrder(el)!.orderId).toBe("wo-check");

        refuseMove!({ code: "party.out_of_date", status: 409 });
        await vi.advanceTimersByTimeAsync(1_000);
        await flush(el, 6);
        return el;
      }

      it("I1: with a bill left to show, the move's own read keeps the dish for review and says nothing", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          const el = await moveRefusedAfterMerge([tabBill, abandoned]);

          expect(tableOrder(el)!.orderId).toBe("wo-4");
          expect(gone(el)!.textContent!.trim()).toBe(
            "Bill 2 is no longer at this table. Now showing Bill 1.",
          );
          expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual([
            "Flan",
          ]);
          expect((banner(el)?.textContent ?? "").trim()).toBe("");
        } finally {
          vi.useRealTimers();
        }
      });
    });

    it("m1: a dish rung after the bill was moved to another table: once the till follows, no banner shows at all", async () => {
      const { el, merge } = await onBillTwoMergedLater("bill.other_party", [tabBill]);
      merge();

      partyDraft(tableOrder(el)!).addProduct(dish, "1");
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
      await flush(el, 6);

      expect(tableOrder(el)!.orderId).toBe("wo-4");
      expect(tableOrder(el)!.retainedDraft?.lines.map((line) => line.product.name)).toEqual([
        "Flan",
      ]);
      expect((banner(el)?.textContent ?? "").trim()).toBe("");
    });
  });

  it("a stale opening bill: the screen corrects to Bill 1 and says so, and no write names the stale bill", async () => {
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([seated({}, { openingBillId: "wo-stale" }), table7, table9]),
    });
    await openPartyTable(el);
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(api.getTabLines).toHaveBeenLastCalledWith("wo-4");
    expect(gone(el)!.textContent!.trim()).toBe(
      "That bill is no longer at this table. Now showing Bill 1.",
    );
    await ringAndWait(el);
    emit(tableOrder(el)!, "fire-group", { groupId: "g3" });
    await flush(el);
    const named = (calls: unknown[][]) => JSON.stringify(calls).includes("wo-stale");
    expect(named(vi.mocked(drafts.saveDraft).mock.calls)).toBe(false);
    expect(named(vi.mocked(api.submitDraft).mock.calls)).toBe(false);
    expect(named(vi.mocked(api.fireGroup).mock.calls)).toBe(false);
    expect(vi.mocked(drafts.saveDraft).mock.calls.at(-1)![1].billId).toBe("wo-4");
  });

  it("the bill on screen paid by another till stays on screen, shown paid, with no notice, and New order refuses it", async () => {
    const bills = vi.fn().mockResolvedValue([tabBill, checkBill]);
    const el = await onBillTwo(bills);
    bills.mockResolvedValue([tabBill, paid(checkBill)]);

    await rereadAfterAnotherTill(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(gone(el)).toBeNull();
    expect(tableOrder(el)!.bills.find((bill) => bill.workingOrderId === "wo-check")!.status).toBe(
      "settled",
    );
    const before = vi.mocked(drafts.saveDraft).mock.calls.length;
    await ringAndWait(el);
    expect(savesSince(before)).toEqual([]);
    expect(newOrderRefusesPaid(el)).toEqual({ billStatus: "settled", locked: true, lines: 0 });
  });

  it("the notice clears when the waiter chooses another bill, and when another table opens", async () => {
    const thirdBill: PartyBill = { ...checkBill, workingOrderId: "wo-third", billNumber: 3 };
    let current = [tabBill, checkBill, thirdBill];
    const bills = vi.fn(async (partyId: string) =>
      partyId === "v7" ? [{ ...tabBill, partyId, workingOrderId: "wo-7" }] : current,
    );
    const el = await onBillTwo(bills);
    current = [tabBill, { ...checkBill, status: "abandoned", outstanding: "0.00" }, thirdBill];
    await rereadAfterAnotherTill(el);
    expect(gone(el)!.textContent!.trim()).toBe(
      "Bill 2 is no longer at this table. Now showing Bill 1.",
    );

    emit(tableOrder(el)!, "switch-bill", { workingOrderId: "wo-third" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-third");
    expect(gone(el)).toBeNull();

    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    current = [tabBill, thirdBill];
    await rereadAfterAnotherTill(el);
    expect(gone(el)).not.toBeNull();
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-third" });
    await flush(el);
    expect(gone(el)).toBeNull();

    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await rereadAfterAnotherTill(el);
    expect(gone(el)).not.toBeNull();
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(gone(el)).toBeNull();
  });

  /** A bills fake whose next answer, once `hold()` is called, waits for `release`. */
  function heldBills(answer: () => PartyBill[]) {
    let held: ((value: PartyBill[]) => void) | undefined;
    let holdNext = false;
    const bills = vi.fn(() => {
      if (holdNext) {
        holdNext = false;
        return new Promise<PartyBill[]>((resolve) => (held = resolve));
      }
      return Promise.resolve(answer());
    });
    return {
      bills,
      hold: () => (holdNext = true),
      held: () => held !== undefined,
      release: (value: PartyBill[]) => {
        const resolve = held!;
        held = undefined;
        resolve(value);
      },
    };
  }

  it("a bills read sent before this till's own Move dishes to a new bill answered leaves the new bill on screen, with nothing said", async () => {
    const split = () => vi.mocked(api.moveDishes).mock.calls.length > 0;
    const read = heldBills(() => (split() ? [tabBill, checkBill] : [tabBill]));
    const floor = vi.fn(async () => {
      if (split() && read.held()) {
        read.release([tabBill]);
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      return [table4, table7, table9];
    });
    const { el } = await mountApp({ getPartyBills: read.bills, getTablesState: floor });
    const order = await openPartyTable(el);
    expect(order.orderId).toBe("wo-4");
    read.hold();
    emit(tableOrder(el)!, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);
    expect(read.held()).toBe(true);

    emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    await flush(el);
    await new Promise((resolve) => setTimeout(resolve, 80));
    await flush(el);

    expect(read.held()).toBe(false);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(gone(el)).toBeNull();
  });

  it("a bills read sent before the waiter switched to a listed bill still moves the screen off it once it has gone, and says so", async () => {
    const read = heldBills(() => [tabBill, checkBill]);
    const { el } = await mountApp({ getPartyBills: read.bills });
    const order = await openPartyTable(el);
    expect(order.orderId).toBe("wo-4");
    read.hold();
    emit(tableOrder(el)!, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);
    expect(read.held()).toBe(true);

    emit(tableOrder(el)!, "switch-bill", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    read.release([tabBill, { ...checkBill, status: "abandoned", outstanding: "0.00" }]);
    await flush(el);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(gone(el)!.textContent!.trim()).toBe(
      "Bill 2 is no longer at this table. Now showing Bill 1.",
    );
  });

  it("a bills read sent before + New bill answered leaves the new bill on screen, with nothing said", async () => {
    const newBill: PartyBill = {
      ...checkBill,
      workingOrderId: "wo-added",
      billNumber: 2,
      total: "0.00",
      outstanding: "0.00",
    };
    let created = false;
    const read = heldBills(() => (created ? [tabBill, newBill] : [tabBill]));
    const createPartyBill = vi.fn(async () => {
      created = true;
      return { billId: "wo-added", revision: 6 };
    });
    const { el } = await mountApp({ getPartyBills: read.bills, createPartyBill });
    const order = await openPartyTable(el);
    expect(order.orderId).toBe("wo-4");
    read.hold();
    emit(tableOrder(el)!, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);
    expect(read.held()).toBe(true);

    emit(tableOrder(el)!, "new-bill", {});
    await flush(el);
    await flush(el);
    expect(createPartyBill).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-added");
    read.release([tabBill]);
    await flush(el);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-added");
    expect(gone(el)).toBeNull();
  });
});

describe("A803 action results: Move this bill", () => {
  const numbered = (workingOrderId: string, billNumber: number, status: PartyBill["status"]) => ({
    ...tabBill,
    workingOrderId,
    billNumber,
    status,
    outstanding: status === "open" ? tabBill.outstanding : "0.00",
  });

  it("Move this bill to another table leaves the screen on the staying party's lowest-numbered owing bill, and the next draft names it", async () => {
    for (const id of ["wo-1", "wo-2"]) drafts.bills.add(id);
    const staying = [
      numbered("wo-1", 1, "settled"),
      numbered("wo-2", 2, "open"),
      numbered("wo-4", 3, "open"),
    ];
    const bills = vi.fn().mockResolvedValue([...staying, numbered("wo-check", 4, "open")]);
    const { el } = await mountApp({
      getPartyBills: bills,
      moveBill: vi.fn().mockResolvedValue({ partyId: "v9", billId: "wo-check" }),
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    bills.mockResolvedValue(staying);

    emit(tableOrder(el)!, "move-bill", { to: { tableId: "t9", seated: null } });
    await flush(el);

    expect(api.moveBill).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-2");
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-bill-gone]")).toBeNull();
    const before = vi.mocked(drafts.saveDraft).mock.calls.length;
    partyDraft(tableOrder(el)!).addProduct(
      {
        id: "flan",
        menuItemId: "flan",
        menuId: "cat-default",
        name: "Flan",
        pricingUnit: "each",
        unitPrice: "5.00",
        category: null,
        allergens: null,
      },
      "1",
    );
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 50));
    await flush(el);
    expect(vi.mocked(drafts.saveDraft).mock.calls.slice(before).at(-1)![1].billId).toBe("wo-2");
  });
});

describe("till-app: paying a bill by its state", () => {
  const placedCheck: PartyBill = { ...checkBill, status: "placed" };

  it("collects a presented bill moved into the party, and Finish then closes the table", async () => {
    const bills = vi.fn().mockResolvedValue([tabBill, placedCheck]);
    const { el } = await mountApp({
      getPartyBills: bills,
      finishTable: vi
        .fn()
        .mockRejectedValueOnce({ code: "party.bill_outstanding" })
        .mockResolvedValue({ state: "closed" }),
    });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    expect(tableOrder(el)!.finishRefused).toBe(true);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    bills.mockResolvedValue([
      { ...tabBill, status: "settled", outstanding: "0.00" },
      { ...placedCheck, status: "settled", outstanding: "0.00" },
    ]);

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "30.00" });
    await flush(el);

    expect(api.collectOrder).toHaveBeenCalledWith(
      "wo-check",
      { method: "cash", amount: "30.00" },
      undefined,
      { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      null,
    );
    expect(api.recordSale).not.toHaveBeenCalled();
    emit(el.shadowRoot!.querySelector("till-settlement-document-dialog")!, "settlement-close");
    await flush(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const reopened = tableOrder(el)!;
    expect(reopened.bills.map((bill) => bill.status)).toEqual(["settled", "settled"]);
    emit(reopened, "finish-table", {});
    await flush(el);
    expect(api.finishTable).toHaveBeenLastCalledWith("v1", 3, closingEdits);
    expect(tableOrder(el)).toBeNull();
  });

  it("collects a presented bill again under the same id after a collection that got no answer", async () => {
    const collectOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(saleResult);
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([tabBill, placedCheck]),
      collectOrder,
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "30.00" });
    await flush(el);
    expect(banner(el)!.textContent).toContain(t("sale.unconfirmed"));
    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "30.00" });
    await flush(el);

    expect(collectOrder.mock.calls).toEqual([
      [
        "wo-check",
        { method: "cash", amount: "30.00" },
        undefined,
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        null,
      ],
      [
        "wo-check",
        { method: "cash", amount: "30.00" },
        undefined,
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        null,
      ],
    ]);
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("on a till, names a presented bill's listed machine on Confirm payment and remembers it once answered", async () => {
    const key = `waitron.otherCardMachine.${till.nif}`;
    localStorage.removeItem(key);
    onTestFinished(() => localStorage.removeItem(key));
    const collectOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(saleResult);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        otherCardMachines: [{ id: "bank", name: "Bank counter", paysInto: "other" }],
      }),
      getPartyBills: vi.fn().mockResolvedValue([tabBill, placedCheck]),
      collectOrder,
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    emit(order, "pay-presented", { workingOrderId: "wo-check" });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-presented-pay-dialog")!, "presented-pay", {
      method: "manual",
      externalRef: "OP-7",
      otherCardMachineId: "bank",
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();

    const form = tableOrder(el)!.shadowRoot!.querySelector("till-tender-pay")!;
    await form.updateComplete;
    expect(form.shadowRoot!.querySelector("[data-outside-card-details]")?.textContent).toBe(
      "Bank counter",
    );
    form.shadowRoot!.querySelector<HTMLElement>("wt-button.confirm")!.click();
    await flush(el);

    const sent = {
      method: "card",
      amount: "30.00",
      owed: "30.00",
      externalRef: "OP-7",
      otherCardMachineId: "bank",
    };
    expect(collectOrder.mock.calls.map((call) => call[1])).toEqual([sent, sent]);
    expect(localStorage.getItem(key)).toBe("bank");
  });

  it("on a till, a presented bill's Confirm payment refused for its removed machine lets the payment go and reads setup again", async () => {
    const collectOrder = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce({
        code: "management.request_invalid",
        field: "otherCardMachineId",
        status: 400,
      });
    const getTill = vi.fn().mockResolvedValue({
      ...till,
      otherCardMachines: [{ id: "bank", name: "Bank counter", paysInto: "other" }],
    });
    const { el } = await mountApp({
      getTill,
      getPartyBills: vi.fn().mockResolvedValue([tabBill, placedCheck]),
      collectOrder,
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    emit(order, "pay-presented", { workingOrderId: "wo-check" });
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-presented-pay-dialog")!, "presented-pay", {
      method: "manual",
      otherCardMachineId: "bank",
    });
    await flush(el);
    const form = () => tableOrder(el)!.shadowRoot!.querySelector("till-tender-pay");
    expect(form()!.confirmation).toBeDefined();

    const reads = getTill.mock.calls.length;
    form()!.shadowRoot!.querySelector<HTMLElement>("wt-button.confirm")!.click();
    await flush(el);
    await expect.poll(() => getTill.mock.calls.length).toBe(reads + 1);
    expect(banner(el)!.textContent).toContain(t("other_card.removed"));
    expect(form()?.confirmation).toBeUndefined();
    expect(collectOrder).toHaveBeenCalledTimes(2);
  });

  it("says a card payment is in progress when a presented bill's Pay is refused order.payment_in_flight", async () => {
    const collectOrder = vi.fn().mockRejectedValue({
      code: "order.payment_in_flight",
      status: 409,
      workingOrderId: "wo-check",
    });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([tabBill, placedCheck]),
      collectOrder,
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "30.00" });
    await flush(el);

    expect(collectOrder).toHaveBeenCalledOnce();
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("sale.payment_in_flight"));
    expect(banner(el)!.textContent).not.toContain(t("sale.error"));
  });

  it("takes no single payment for a partly paid bill, and says part of the bill is already paid", async () => {
    const partly: PartyBill = { ...checkBill, outstanding: "10.00", hasPayments: true };
    const { el } = await mountApp({ getPartyBills: vi.fn().mockResolvedValue([tabBill, partly]) });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "10.00" });
    await flush(el);

    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("bill.pay_with_bill_payments"));
  });

  it("takes no single payment for a bill whose only payment is a card still at the reader", async () => {
    const pending: PartyBill = { ...checkBill, hasPayments: true };
    const { el } = await mountApp({ getPartyBills: vi.fn().mockResolvedValue([tabBill, pending]) });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "30.00" });
    await flush(el);

    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("bill.pay_with_bill_payments"));
  });

  it.each([
    ["offers the original receipt when collecting filed the bill's sale", false, true],
    ["offers no original receipt when the bill's sale was filed before", true, false],
  ])("%s", async (_case, filedBefore, offered) => {
    const { el } = await mountApp({
      zonePolicy: {},
      getTill: vi.fn().mockResolvedValue({ ...till }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([tabBill, { ...placedCheck, receiptAvailable: filedBefore }]),
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "30.00" });
    await flush(el);

    expect(api.collectOrder).toHaveBeenCalledOnce();
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { originalReceiptAvailable: boolean }>(
        "till-settlement-document-dialog",
      )!.originalReceiptAvailable,
    ).toBe(offered);
  });

  it("explains a bill emptied before its whole payment reaches the server", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({ code: "sale.empty_basket" }),
    });
    const order = await openPartyTable(el);
    emit(order, "pay-tab", { method: "cash", amount: "14.00" });
    await flush(el);
    expect(banner(el)?.textContent?.trim()).toBe("This order has no items.");
  });

  it("says the bill already holds a payment when the single payment is refused", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    });
    const order = await openPartyTable(el);

    emit(order, "pay-tab", { method: "cash", amount: "14.00" });
    await flush(el);

    expect(api.recordSale).toHaveBeenCalledWith(
      [],
      { method: "cash", amount: "14.00" },
      "wo-4",
      undefined,
      undefined,
      undefined,
      undefined,
      { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      "eat_in",
      null,
    );
    expect(banner(el)!.textContent).toContain(t("bill.pay_with_bill_payments"));
  });

  it.each([
    ["cash", { method: "cash", amount: "14.00" }, "sale.disk_full", "sale.disk_full_manual_card"],
    ["manual card", { method: "card", amount: "14.00" }, "sale.disk_full_manual_card", null],
  ] as const)(
    "a %s single payment refused for a full disk says so in that tender's words",
    async (_case, tender, shown, absent) => {
      const { el } = await mountApp({
        recordSale: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
      });
      const order = await openPartyTable(el);

      emit(order, "pay-tab", tender);
      await flush(el);

      expect(api.recordSale).toHaveBeenCalledOnce();
      expect(banner(el)!.textContent).toContain(t(shown));
      if (absent !== null) expect(banner(el)!.textContent).not.toContain(t(absent));
    },
  );

  it("a manual card single payment refused because this is no longer the main server adds the card advice", async () => {
    const { el } = await mountApp({
      recordSale: vi
        .fn()
        .mockRejectedValue({ code: "fiscal.chain_handed_over", status: 409, nodeId: "this-box" }),
    });
    const order = await openPartyTable(el);

    emit(order, "pay-tab", { method: "card", amount: "14.00" });
    await flush(el);

    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(banner(el)?.textContent?.trim()).toBe(t("sale.chain_handed_over_manual_card"));
  });
});

describe("till-app: the bill request", () => {
  const requestedAt = "2026-09-30T20:00:00.000Z";
  /** Table 4 as the floor reads it once the party has asked for the bill. */
  const asked = (revision: number) => ({
    ...seated({}, { revision }),
    signals: [{ kind: "bill_requested" as const, requestedAt }],
  });
  /** The table menu’s switch follows the saved request. */
  const requestedOnScreen = async (el: TillApp) => {
    await flush(el);
    return tableOrder(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "[data-bill-request]",
    )!.checked;
  };

  it("records the request under a submission id of its own, at the revision the party was shown at", async () => {
    const requestBill = vi.fn().mockResolvedValue({ revision: 4, billRequestedAt: requestedAt });
    const { el } = await mountApp({
      requestBill,
      getTablesState: vi.fn(async () =>
        requestBill.mock.calls.length > 0 ? [asked(4), table7, table9] : [table4, table7, table9],
      ),
    });
    const order = await openPartyTable(el);

    emit(order, "request-bill", { requested: true });
    await flush(el);

    expect(requestBill).toHaveBeenCalledOnce();
    expect(requestBill).toHaveBeenCalledWith(
      "v1",
      {
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        requested: true,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(tableOrder(el)!.party!.revision).toBe(4);
    expect(await requestedOnScreen(el)).toBe(true);
    expect(banner(el)).toBeNull();
  });

  it("cancels the request, and the screen offers it again", async () => {
    const requestBill = vi.fn().mockResolvedValue({ revision: 5, billRequestedAt: null });
    const { el } = await mountApp({
      requestBill,
      getTablesState: vi.fn(async () =>
        requestBill.mock.calls.length > 0
          ? [seated({}, { revision: 5 }), table7, table9]
          : [asked(4), table7, table9],
      ),
    });
    const order = await openPartyTable(el);
    expect(await requestedOnScreen(el)).toBe(true);

    emit(order, "request-bill", { requested: false });
    await flush(el);

    expect(requestBill).toHaveBeenCalledWith(
      "v1",
      {
        submissionId: expect.any(String),
        expectedPartyRevision: 4,
        requested: false,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(await requestedOnScreen(el)).toBe(false);
    await openPartyMenu(tableOrder(el)!);
    expect(
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
        "[data-bill-request]",
      )!.checked,
    ).toBe(false);
  });

  it("sends a request that got no answer again under the same submission id, and a new press under a new one", async () => {
    const requestBill = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ revision: 4, billRequestedAt: requestedAt });
    const { el } = await mountApp({ requestBill });
    const order = await openPartyTable(el);

    emit(order, "request-bill", { requested: true });
    await expect.poll(() => tableOrder(el)!.party!.revision, { timeout: 10_000 }).toBe(4);
    await flush(el);
    emit(tableOrder(el)!, "request-bill", { requested: true });
    await flush(el);

    const [first, retry, next] = requestBill.mock.calls.map(([, command]) => command);
    expect(requestBill).toHaveBeenCalledTimes(3);
    expect(retry).toEqual(first);
    expect(next.submissionId).not.toBe(first.submissionId);
  });

  it("reads the floor again and says so when no answer comes at all", async () => {
    const requestBill = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ requestBill });
    const order = await openPartyTable(el);
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    emit(order, "request-bill", { requested: true });
    await expect
      .poll(() => banner(el)?.textContent ?? "", { timeout: 10_000 })
      .toContain(t("table.error"));
    await flush(el);

    expect(requestBill).toHaveBeenCalledTimes(3);
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("drops a second press while the first is out, and a press with no party's order open", async () => {
    let answer!: (value: { revision: number; billRequestedAt: string }) => void;
    const requestBill = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { el } = await mountApp({ requestBill });
    const screen = await toFloor(el);
    emit(screen, "request-bill", { requested: true });
    await flush(el);
    expect(requestBill).not.toHaveBeenCalled();
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const order = tableOrder(el)!;

    emit(order, "request-bill", { requested: true });
    await flush(el);
    emit(order, "request-bill", { requested: true });
    await flush(el);
    answer({ revision: 4, billRequestedAt: requestedAt });
    await flush(el);

    expect(requestBill).toHaveBeenCalledOnce();
  });

  it("shows a refusal in its code's own words", async () => {
    const { el } = await mountApp({
      requestBill: vi.fn().mockRejectedValue({ code: "party.not_open" }),
    });
    const order = await openPartyTable(el);

    emit(order, "request-bill", { requested: true });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
  });

  it("reloads and says the bill was asked for elsewhere, and sends nothing more until the person acts again", async () => {
    const requestBill = vi
      .fn()
      .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 5 });
    const reads = floorThat([table4, table7, table9], [asked(5), table7, table9]);
    const { el } = await mountApp({ requestBill, getTablesState: reads.getTablesState });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "request-bill", { requested: true });
    await flush(el);

    expect(requestBill).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    expect(banner(el)!.textContent).toContain(t("party.changed_bill_requested"));
    expect(tableOrder(el)!.party!.revision).toBe(5);
    expect(await requestedOnScreen(el)).toBe(true);

    requestBill.mockResolvedValue({ revision: 6, billRequestedAt: null });
    emit(tableOrder(el)!, "request-bill", { requested: false });
    await flush(el);

    expect(requestBill).toHaveBeenLastCalledWith(
      "v1",
      {
        submissionId: expect.any(String),
        expectedPartyRevision: 5,
        requested: false,
      },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("says the request was cancelled elsewhere when that is what changed", async () => {
    const reads = floorThat(
      [asked(4), table7, table9],
      [seated({}, { revision: 5 }), table7, table9],
    );
    const { el } = await mountApp({
      requestBill: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
      getTablesState: reads.getTablesState,
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "request-bill", { requested: false });
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("party.changed_bill_request_cancelled"));
  });

  describe("once the waiter has signed out or opened another party", () => {
    afterEach(() => vi.useRealTimers());

    async function signOutAndIn(el: TillApp): Promise<void> {
      emit(tableOrder(el)!, "logout");
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
      await flush(el);
    }

    it("sends nothing more after a sign-out during the pause before a resend, and shows the next person nothing", async () => {
      const requestBill = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ requestBill });
      const order = await openPartyTable(el);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      emit(order, "request-bill", { requested: true });
      await flush(el);
      expect(requestBill).toHaveBeenCalledOnce();

      await signOutAndIn(el);
      await vi.advanceTimersByTimeAsync(2 * SUBMIT_RETRY_PAUSE_MS);
      await flush(el);

      expect(requestBill).toHaveBeenCalledOnce();
      expect(banner(el)).toBeNull();
    });

    it.each([
      { outcome: "recorded", answer: { settle: { revision: 4, billRequestedAt: requestedAt } } },
      { outcome: "refused", answer: { refuse: { code: "party.not_open" } } },
      {
        outcome: "changed elsewhere",
        answer: { refuse: { code: "party.out_of_date", partyId: "v1" } },
      },
    ])(
      "an answer ($outcome) arriving after the waiter signed out reads nothing and says nothing to the next person",
      async ({ answer: late }) => {
        const { call, answer } = held();
        const { el } = await mountApp({ requestBill: call });
        const order = await openPartyTable(el);
        emit(order, "request-bill", { requested: true });
        await flush(el);
        await signOutAndIn(el);
        const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

        if ("settle" in late) answer.settle(late.settle);
        else answer.refuse(late.refuse);
        await flush(el);

        expect(call).toHaveBeenCalledOnce();
        expect(api.getTablesState).toHaveBeenCalledTimes(floorReads);
        expect(banner(el)).toBeNull();
      },
    );

    it.each([
      { outcome: "recorded", answer: { settle: { revision: 4, billRequestedAt: requestedAt } } },
      { outcome: "refused", answer: { refuse: { code: "party.not_open" } } },
      {
        outcome: "changed elsewhere",
        answer: { refuse: { code: "party.out_of_date", partyId: "v1" } },
      },
    ])(
      "an answer ($outcome) arriving after the waiter opened another party leaves that party's screen as it is",
      async ({ answer: late }) => {
        const { call, answer } = held();
        const { el } = await mountApp({ requestBill: call });
        const order = await openPartyTable(el);
        emit(order, "request-bill", { requested: true });
        await flush(el);
        emit(tableOrder(el)!, "back-to-floor");
        await waitForTableExit(el);
        await flush(el);
        emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
        await flush(el);
        expect(tableOrder(el)!.orderId).toBe("wo-7");
        const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

        if ("settle" in late) answer.settle(late.settle);
        else answer.refuse(late.refuse);
        await flush(el);

        expect(tableOrder(el)?.party?.id).toBe("v7");
        expect(tableOrder(el)!.orderId).toBe("wo-7");
        expect(api.getTablesState).toHaveBeenCalledTimes(floorReads);
        expect(banner(el)).toBeNull();
      },
    );

    it("gives up a request that gets no answer at all at the time limit, and the next press is sent", async () => {
      const requestBill = vi.fn(
        (_partyId: string, _command: unknown, options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      const { el } = await mountApp({ requestBill });
      const order = await openPartyTable(el);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      emit(order, "request-bill", { requested: true });
      await flush(el);

      await vi.advanceTimersByTimeAsync(150_000);
      await flush(el);

      expect(requestBill).toHaveBeenCalledOnce();
      expect(banner(el)!.textContent).toContain(t("table.error"));
      emit(tableOrder(el)!, "request-bill", { requested: true });
      await flush(el);
      expect(requestBill).toHaveBeenCalledTimes(2);
    });

    /** The floor answers at once, except the first read after `hold`, which waits for `release`. */
    function floorHeldOnce() {
      let holdNext = false;
      let release: () => void = () => undefined;
      const getTablesState = vi.fn(async () => {
        if (holdNext) {
          holdNext = false;
          await new Promise<void>((resolve) => (release = resolve));
        }
        return [table4, table7, table9];
      });
      return { getTablesState, hold: () => (holdNext = true), release: () => release() };
    }

    it("says nothing on the other party's screen when the waiter opened it while the floor was read again after no answer", async () => {
      const floorRead = floorHeldOnce();
      const requestBill = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ requestBill, getTablesState: floorRead.getTablesState });
      const order = await openPartyTable(el);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      floorRead.hold();
      emit(order, "request-bill", { requested: true });
      await vi.advanceTimersByTimeAsync(2 * SUBMIT_RETRY_PAUSE_MS);
      await flush(el);
      expect(requestBill).toHaveBeenCalledTimes(3);
      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el);
      expect(tableOrder(el)!.orderId).toBe("wo-7");

      floorRead.release();
      await flush(el);

      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(banner(el)).toBeNull();
    });

    it("says nothing to the next person when the reads after a change elsewhere answer after sign-out", async () => {
      const floorRead = floorHeldOnce();
      const { el } = await mountApp({
        requestBill: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
        getTablesState: floorRead.getTablesState,
      });
      const order = await openPartyTable(el);
      floorRead.hold();
      emit(order, "request-bill", { requested: true });
      await flush(el);
      await signOutAndIn(el);

      floorRead.release();
      await flush(el);

      expect(banner(el)).toBeNull();
    });
  });
});
