import { describe, expect, it, vi } from "vitest";
import type { TillApi } from "../api/client.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { BillComposition } from "../state/bill-windows.js";
import { TableBillActions, type TableBillActionsHost } from "./table-bill-actions.js";
import type { TableBillConflicts } from "./table-bill-conflicts.js";

type FakeHost = { -readonly [K in keyof TableBillActionsHost]: TableBillActionsHost[K] } & {
  errorKey: unknown;
};

const bill = (workingOrderId: string) =>
  ({ workingOrderId, status: "open", billNumber: 1, billName: null }) as unknown as PartyBill;

function setUp(closeBill: TillApi["closeBill"] = vi.fn(async () => ({}) as never)) {
  const api = { closeBill } as unknown as TillApi;
  const asked = { api, partyId: "p1", billId: "b1", revisions: {}, expectedEdits: [] };
  let current = true;
  const host = {
    api,
    operatorSession: 1,
    orderParty: { id: "p1" } as TableParty,
    orderVisit: 1,
    partyBillsRead: 1,
    isConnected: true,
    tableOpening: false,
    activeTabId: "b1",
    partyBills: [bill("b1"), bill("b2")],
    errorKey: undefined,
    onTableRefusal: vi.fn(),
    printOwedReceipt: vi.fn(),
    showTicket: vi.fn(),
    reloadOrder: vi.fn(),
    recoverSettlingEdit: vi.fn(async () => false),
    hasLeftOrder: () => false,
    copiedBills: { refused: () => false },
    ownBillsChange: vi.fn(async (run) => run({ take() {} } as never)),
    billComposition: vi.fn(() => asked as unknown as BillComposition),
    billCompositionUnchanged: vi.fn(() => true),
    billCompositionCurrent: vi.fn(() => current),
    loadLinesAndBills: vi.fn(async () => [true, { read: 1, partyId: "p1", bills: [] }]),
    loadPartyBills: vi.fn(async () => ({ read: 2, partyId: "p1", bills: [bill("b2")] })),
    chooseBill: vi.fn(),
    loadTabLines: vi.fn(async () => true),
    refreshFloor: vi.fn(async () => true),
  } as unknown as FakeHost;
  const conflicts = { offerBillEditConflicts: () => false } as unknown as TableBillConflicts;
  const actions = new TableBillActions(host, conflicts);
  const close = () =>
    actions.onCloseBill(new CustomEvent("close-bill", { detail: { workingOrderId: "b1" } }));
  const moveOn = () => {
    current = false;
  };
  return { host, api, actions, close, moveOn };
}

describe("TableBillActions closing a bill", () => {
  it("closes the bill and shows the bill left", async () => {
    const { host, api, close } = setUp();

    await close();

    expect(api.closeBill).toHaveBeenCalledWith("b1", { expectedEdits: [] });
    expect(host.chooseBill).toHaveBeenCalledWith("b2");
    expect(host.loadTabLines).toHaveBeenCalled();
  });

  it("sends nothing when the bill changed since Close bill was pressed", async () => {
    const { host, api, close } = setUp();
    host.billCompositionUnchanged = () => false;

    await close();

    expect(api.closeBill).not.toHaveBeenCalled();
  });

  it("says the bill holds payments and reads the bill again", async () => {
    const { host, close } = setUp(
      vi.fn(async () => {
        throw { code: "bill.payments_received" };
      }),
    );

    await close();

    expect(host.errorKey).toBe("table.close_bill_paid");
    expect(host.loadLinesAndBills).toHaveBeenCalledTimes(1);
  });

  it("says the bills are served differently when the box refuses the close for that", async () => {
    const { host, close } = setUp(
      vi.fn(async () => {
        throw { code: "service_zone.mode_incompatible" };
      }),
    );

    await close();

    expect(host.errorKey).toBe("table.bills_served_differently");
    expect(host.chooseBill).not.toHaveBeenCalled();
  });

  it("drops a refusal that comes back after the person left the bill", async () => {
    const later = { moveOn: () => {} };
    const set = setUp(
      vi.fn(async () => {
        later.moveOn();
        throw { code: "bill.payments_received" };
      }),
    );
    later.moveOn = set.moveOn;

    await set.close();

    expect(set.host.errorKey).toBeUndefined();
    expect(set.host.loadLinesAndBills).not.toHaveBeenCalled();
  });

  it("reads no bills when the close is answered after the person left the bill", async () => {
    const later = { moveOn: () => {} };
    const set = setUp(
      vi.fn(async () => {
        later.moveOn();
        return {} as never;
      }),
    );
    later.moveOn = set.moveOn;

    await set.close();

    expect(set.host.loadPartyBills).not.toHaveBeenCalled();
    expect(set.host.chooseBill).not.toHaveBeenCalled();
  });

  it("shows no other bill when the person left while the bills were read", async () => {
    const set = setUp();
    set.host.loadPartyBills = vi.fn(async () => {
      set.moveOn();
      return { read: 2, partyId: "p1", bills: [bill("b2")] };
    }) as FakeHost["loadPartyBills"];

    await set.close();

    expect(set.host.chooseBill).not.toHaveBeenCalled();
    expect(set.host.loadTabLines).not.toHaveBeenCalled();
    expect(set.host.activeTabId).toBe("b1");
  });
});

describe("TableBillActions opening Move dishes", () => {
  const opening = (ready: () => void) =>
    new CustomEvent("move-dishes-open", { detail: { ready }, cancelable: true });

  it("reads nothing with no bill on screen", async () => {
    const { host, actions } = setUp();
    host.activeTabId = undefined;
    const ready = vi.fn();

    await actions.onMoveDishesOpen(opening(ready));

    expect(host.loadPartyBills).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
  });

  it("does not open when the person opened another bill while the bills were read", async () => {
    const { host, actions } = setUp();
    host.loadPartyBills = vi.fn(async () => {
      host.activeTabId = "b2";
      return { read: 1, partyId: "p1", bills: [bill("b1")], balance: Promise.resolve(true) };
    }) as FakeHost["loadPartyBills"];
    const ready = vi.fn();

    await actions.onMoveDishesOpen(opening(ready));

    expect(host.loadPartyBills).toHaveBeenCalledTimes(1);
    expect(ready).not.toHaveBeenCalled();
    expect(host.errorKey).toBeUndefined();
  });

  it("reads the bills a second time when a later read overtook the first, and opens on it", async () => {
    const { host, actions } = setUp();
    host.partyBillsRead = 2;
    const reads = [1, 2];
    host.loadPartyBills = vi.fn(async () => ({
      read: reads.shift()!,
      partyId: "p1",
      bills: [bill("b1")],
      balance: Promise.resolve(true),
    })) as FakeHost["loadPartyBills"];
    const ready = vi.fn();

    await actions.onMoveDishesOpen(opening(ready));

    expect(host.loadPartyBills).toHaveBeenCalledTimes(2);
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it("does not open when the second read is overtaken too", async () => {
    const { host, actions } = setUp();
    host.partyBillsRead = 3;
    host.loadPartyBills = vi.fn(async () => ({
      read: 1,
      partyId: "p1",
      bills: [bill("b1")],
      balance: Promise.resolve(true),
    })) as FakeHost["loadPartyBills"];
    const ready = vi.fn();

    await actions.onMoveDishesOpen(opening(ready));

    expect(host.loadPartyBills).toHaveBeenCalledTimes(2);
    expect(ready).not.toHaveBeenCalled();
    expect(host.errorKey).toBeUndefined();
  });
});

describe("TableBillActions with nothing to act on", () => {
  it("sends no bill name when no party is open", async () => {
    const setBillName = vi.fn();
    const { host, actions } = setUp();
    (host.api as unknown as { setBillName: unknown }).setBillName = setBillName;
    host.orderParty = null;

    await actions.onNameBill(
      new CustomEvent("name-bill", { detail: { billId: "b1", name: "Ana" } }),
    );

    expect(setBillName).not.toHaveBeenCalled();
  });

  it("sends no bill name for a bill this till cannot say it last saw", async () => {
    const setBillName = vi.fn();
    const { host, actions } = setUp();
    (host.api as unknown as { setBillName: unknown }).setBillName = setBillName;
    host.billChoiceEdit = vi.fn(() => null);

    await actions.onNameBill(
      new CustomEvent("name-bill", { detail: { billId: "b1", name: "Ana" } }),
    );

    expect(host.billChoiceEdit).toHaveBeenCalledWith("b1");
    expect(setBillName).not.toHaveBeenCalled();
  });

  it("moves no bill when none is on screen", async () => {
    const { host, actions } = setUp();
    host.activeTabId = undefined;
    host.billCompositionUnchanged = vi.fn(() => true);

    await actions.onMoveBill(
      new CustomEvent("move-bill", { detail: { to: { tableId: "t2", seated: null } } }),
    );

    expect(host.billComposition).not.toHaveBeenCalled();
    expect(host.billCompositionUnchanged).not.toHaveBeenCalled();
  });
});

describe("TableBillActions moving a bill to the Counter", () => {
  function moving(moveBill = vi.fn(async () => ({ zoneRevisions: {} }))) {
    const set = setUp();
    (set.host.api as unknown as { moveBill: unknown }).moveBill = moveBill;
    Object.assign(set.host, {
      tables: [],
      counterServiceZoneId: "zc",
      askStoredDeadEnds: vi.fn(async () => true),
      refreshBillDraft: vi.fn(async () => {}),
      refreshAfterWrite: vi.fn(async () => {}),
      hasLeftOrder: vi.fn(() => false),
      rememberOrderParty: vi.fn(),
      leaveTable: vi.fn(),
      presentLateSend: vi.fn(),
    });
    const move = () =>
      set.actions.onMoveBill(new CustomEvent("move-bill", { detail: { to: { counter: true } } }));
    return { ...set, moveBill, move };
  }

  it("moves the bill and shows the bill left at the table", async () => {
    const { host, moveBill, move } = moving();

    await move();

    expect(moveBill).toHaveBeenCalledWith(
      "b1",
      { counter: { zoneId: "zc" } },
      { expectedEdits: [] },
    );
    expect(host.refreshAfterWrite).toHaveBeenCalledWith("held", "refresh.held_after_move");
    expect(host.chooseBill).toHaveBeenCalledWith("b2");
  });

  it("sends nothing when the bill changed while its unsendable dishes were checked", async () => {
    const { host, moveBill, move } = moving();
    host.billCompositionUnchanged = vi
      .fn()
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)
      .mockReturnValue(false);

    await move();

    expect(host.askStoredDeadEnds).toHaveBeenCalled();
    expect(moveBill).not.toHaveBeenCalled();
  });

  it("reads no floor when the person left the bill while its draft was read again", async () => {
    const { host, move, moveOn } = moving();
    host.refreshBillDraft = vi.fn(async () => moveOn());

    await move();

    expect(host.refreshFloor).not.toHaveBeenCalled();
    expect(host.chooseBill).not.toHaveBeenCalled();
  });

  it("reads no bills when the person left the bill while the floor was read", async () => {
    const { host, move } = moving();
    host.hasLeftOrder = vi.fn(() => true);

    await move();

    expect(host.refreshFloor).toHaveBeenCalled();
    expect(host.loadPartyBills).not.toHaveBeenCalled();
    expect(host.chooseBill).not.toHaveBeenCalled();
  });
});

describe("TableBillActions taking the party to an empty table", () => {
  /** The party on screen, whose draft read again after `write` answers finds it has left. */
  function relocating(write: "moveGuests" | "joinTables") {
    const answer = vi.fn(async () => ({ zoneRevisions: {}, billIds: ["b1"] }));
    const { host, api } = setUp();
    (api as unknown as Record<string, unknown>)[write] = answer;
    let left = false;
    Object.assign(host, {
      tables: [],
      floorCarried: new Map(),
      sentNow: () => ({ session: 1, opens: 1 }),
      hasLeftParty: () => left,
      presentLateSend: vi.fn(),
      refreshBillDraft: vi.fn(async () => {
        left = true;
      }),
      reloadTables: vi.fn(async () => {}),
      rememberOrderParty: vi.fn(),
    });
    host.billComposition = vi.fn(
      () =>
        ({
          api,
          session: 1,
          partyId: "p1",
          sent: { session: 1, opens: 1 },
          revisions: { expectedPartyRevision: 4 },
          expectedEdits: [],
        }) as unknown as BillComposition,
    );
    return { host, answer, actions: new TableBillActions(host, {} as TableBillConflicts) };
  }

  it("moves the guests but reads no tables once the person left the party", async () => {
    const { host, answer, actions } = relocating("moveGuests");

    await actions.onMoveGuests(new CustomEvent("move-guests", { detail: { toTableId: "t2" } }));

    expect(answer).toHaveBeenCalledWith("p1", "t2", {
      expectedPartyRevision: 4,
      otherPartyId: null,
      expectedEdits: [],
    });
    expect(host.reloadTables).not.toHaveBeenCalled();
    expect(host.activeTableId).toBeUndefined();
  });

  it("moves the guests but rewrites no address once the person left the party while its bills were read", async () => {
    const { host, actions } = relocating("moveGuests");
    let left = false;
    Object.assign(host, {
      hasLeftParty: () => left,
      refreshBillDraft: vi.fn(async () => {}),
      loadLinesAndBills: vi.fn(async () => {
        left = true;
      }),
      writeTableAddress: vi.fn(),
    });

    await actions.onMoveGuests(new CustomEvent("move-guests", { detail: { toTableId: "t2" } }));

    expect(host.loadLinesAndBills).toHaveBeenCalled();
    expect(host.writeTableAddress).not.toHaveBeenCalled();
  });

  it("joins the tables but reads no tables once the person left the party", async () => {
    const { host, answer, actions } = relocating("joinTables");

    await actions.onJoinTables(new CustomEvent("join-tables", { detail: { tableId: "t2" } }));

    expect(answer).toHaveBeenCalledWith("p1", "t2", {
      expectedPartyRevision: 4,
      otherPartyId: null,
      expectedEdits: [],
    });
    expect(host.reloadTables).not.toHaveBeenCalled();
    expect(host.rememberOrderParty).not.toHaveBeenCalled();
  });
});

describe("TableBillActions merging two bills", () => {
  const invoiced = {
    ...bill("b2"),
    invoiceType: "F1",
    recipient: { legalName: "Acme SL", taxId: "B12345678" },
  } as unknown as PartyBill;

  function merging(mergeBills: ReturnType<typeof vi.fn>) {
    const set = setUp();
    (set.host.api as unknown as { mergeBills: unknown }).mergeBills = mergeBills;
    Object.assign(set.host, {
      refreshBillDraft: vi.fn(async () => {}),
      reloadOrder: vi.fn(async () => {}),
    });
    const merge = () =>
      set.actions.onMergeBills(new CustomEvent("merge-bills", { detail: { fromBillId: "b2" } }));
    return { ...set, merge };
  }

  it("shows Paid when joining covers the bill", async () => {
    const invoice = { invoiceNumber: "A/1" };
    const { host, merge } = merging(vi.fn().mockResolvedValue({ invoice }));
    await merge();
    expect(host.showTicket).toHaveBeenCalledWith("b1", true, {
      surface: "table",
      cashChange: null,
    });
    expect(host.result).toEqual(invoice);
  });
  it("requests the owed receipt when the waiter left during a join", async () => {
    const { host, merge, moveOn } = merging(
      vi.fn(async () => {
        moveOn();
        return { invoice: { invoiceNumber: "A/1" } };
      }),
    );
    await merge();
    expect(host.printOwedReceipt).toHaveBeenCalledExactlyOnceWith("b1");
    expect(host.showTicket).not.toHaveBeenCalled();
  });
  it("checks the receiving bill when the join reply is lost", async () => {
    const { host, merge } = merging(vi.fn().mockRejectedValue(new TypeError("offline")));
    host.recoverSettlingEdit = vi.fn(async () => true);
    await merge();
    expect(host.recoverSettlingEdit).toHaveBeenCalledWith(
      "b1",
      expect.any(TypeError),
      "table",
      expect.any(Function),
    );
  });

  it("says nothing of an invoice choice the box asked for once the person left while the bills were read", async () => {
    const { host, merge, moveOn } = merging(
      vi.fn(async () => {
        throw { code: "bill.merge_invoice_choice_required" };
      }),
    );
    host.loadPartyBills = vi.fn(async () => {
      moveOn();
      return { read: 2, partyId: "p1", bills: [bill("b1"), invoiced] };
    }) as FakeHost["loadPartyBills"];

    await merge();

    expect(host.billQuestion).toBeUndefined();
    expect(host.errorKey).toBeUndefined();
    expect(host.refreshBillDraft).not.toHaveBeenCalled();
  });

  it("asks which invoice to keep, and sends nothing on an answer given after the person left the bill", async () => {
    const mergeBills = vi.fn();
    const { host, merge, moveOn } = merging(mergeBills);
    host.partyBills = [bill("b1"), invoiced];

    await merge();
    expect(host.billQuestion?.question.from.workingOrderId).toBe("b2");
    expect(mergeBills).not.toHaveBeenCalled();

    moveOn();
    const asked = host.billQuestion!;
    if (asked.kind === "original-discounts") throw new Error("expected the invoice question");
    await asked.answer("from");

    expect(host.ownBillsChange).not.toHaveBeenCalled();
    expect(mergeBills).not.toHaveBeenCalled();
  });
});

describe("TableBillActions moving dishes to another bill", () => {
  function movingDishes(moveDishes: ReturnType<typeof vi.fn>) {
    const set = setUp();
    (set.host.api as unknown as { moveDishes: unknown }).moveDishes = moveDishes;
    Object.assign(set.host, {
      tabLines: [],
      askDifferentPeople: vi.fn(async () => false),
      billDiscounts: { ask: () => undefined },
      refreshBillDraft: vi.fn(async () => {}),
      presentLateSend: vi.fn(),
    });
    const move = () =>
      set.actions.onMoveDishes(
        new CustomEvent("move-dishes", { detail: { lineIds: ["l1"], toBillId: "b2" } }),
      );
    return { ...set, move };
  }

  it.each(["move", "both"])("shows Paid for the settled bill on %s", async (action) => {
    const invoice = { invoiceNumber: "A/1" };
    const other = { invoiceNumber: "A/2" };
    const { host, move } = movingDishes(
      vi.fn().mockResolvedValue({
        billId: "b2",
        destinationInvoice: other,
        ...(action === "both" ? { invoice } : {}),
      }),
    );
    await move();
    expect(host.showTicket).toHaveBeenCalledWith(action === "move" ? "b2" : "b1", true, {
      surface: "table",
      returnTo: action === "move" ? "b1" : undefined,
      cashChange: null,
    });
    expect(host.result).toEqual(action === "move" ? other : invoice);
    if (action === "both") expect(host.printOwedReceipt).toHaveBeenCalledExactlyOnceWith("b2");
    else expect(host.printOwedReceipt).not.toHaveBeenCalled();
  });
  it("requests both originals when the waiter leaves during the move", async () => {
    const invoice = { invoiceNumber: "A/1" };
    const { host, move, moveOn } = movingDishes(
      vi.fn(async () => {
        moveOn();
        return { billId: "b2", invoice, destinationInvoice: { invoiceNumber: "A/2" } };
      }),
    );
    await move();
    expect(host.printOwedReceipt).toHaveBeenCalledWith("b1");
    expect(host.printOwedReceipt).toHaveBeenCalledWith("b2");
    expect(host.showTicket).not.toHaveBeenCalled();
  });
  it("requests any owed paper for the destination when the source was recovered", async () => {
    const { host, move } = movingDishes(vi.fn().mockRejectedValue(new TypeError("offline")));
    host.recoverSettlingEdit = vi.fn(async () => true);
    await move();
    expect(host.printOwedReceipt).toHaveBeenCalledExactlyOnceWith("b2");
  });
  it("checks the destination after the source when the move reply is lost", async () => {
    const { host, move } = movingDishes(vi.fn().mockRejectedValue(new TypeError("offline")));
    const checked: string[] = [];
    host.recoverSettlingEdit = async (id) => {
      checked.push(id);
      return id === "b2";
    };
    await move();
    expect(checked).toEqual(["b1", "b2"]);
  });

  it("sends nothing when the bill changed while the person was asked about different people", async () => {
    const moveDishes = vi.fn();
    const { host, move } = movingDishes(moveDishes);
    host.billCompositionUnchanged = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);

    await move();

    expect(host.askDifferentPeople).toHaveBeenCalled();
    expect(moveDishes).not.toHaveBeenCalled();
  });

  it("says nothing of an invoice choice the box asked for once the person left while the bill was read", async () => {
    const moveDishes = vi.fn(async () => {
      throw { code: "bill.merge_invoice_choice_required" };
    });
    const { host, move, moveOn } = movingDishes(moveDishes);
    host.loadLinesAndBills = vi.fn(async () => {
      moveOn();
      return [true, { read: 2, partyId: "p1", bills: [bill("b1"), bill("b2")] }];
    }) as unknown as FakeHost["loadLinesAndBills"];

    await move();

    expect(moveDishes).toHaveBeenCalledWith("b1", ["l1"], "b2", { expectedEdits: [] });
    expect(host.errorKey).toBeUndefined();
    expect(host.refreshBillDraft).not.toHaveBeenCalled();
  });
});
