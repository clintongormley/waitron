import { describe, expect, it, vi } from "vitest";
import type { TillApi } from "../api/client.js";
import type { TableParty } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillComposition } from "../state/bill-windows.js";
import { TableServiceActions } from "./table-service-actions.js";

const edit = { billId: "b1", editorVersion: 1, draftId: null, draftRevision: null };

function setUp(api: Record<string, unknown> = {}) {
  let current = true;
  const composition = { api: api as unknown as TillApi, partyId: "p1", billId: "b1" };
  const host = {
    api: api as unknown as TillApi,
    isConnected: true,
    operatorSession: 1,
    orderVisit: 1,
    orderParty: { id: "p1", revision: 7 } as TableParty | null,
    activeTabId: "b1" as string | undefined,
    tabLines: [{ id: "l1" }] as unknown as TabLine[],
    currentOrders: { groups: [] },
    partyKitchenNote: { flush: vi.fn(async () => true) },
    tableAllergy: {
      prepare: vi.fn(async () => ({})),
      write: vi.fn(
        async (_allergy: unknown, send: (c: unknown, s?: AbortSignal) => Promise<unknown>) =>
          send({}, undefined),
      ),
    },
    errorKey: undefined as unknown,
    groupCommandBusy: false,
    servedCommand: null,
    onPartyOutOfDate: vi.fn(async () => {}),
    retakePartyFromFloor: vi.fn(async () => true),
    loadTabLines: vi.fn(async () => true),
    lineOrExcessError: vi.fn(() => "table.error"),
    refuseWithGroupsUnread: vi.fn(async () => false),
    notePartyRevision: vi.fn(),
    billChoiceCurrent: vi.fn(() => current),
    billComposition: vi.fn((): BillComposition | null => composition as unknown as BillComposition),
    billCompositionCurrent: vi.fn(() => current),
    billChoiceEdit: vi.fn(() => edit),
    orderScreenShown: () => true,
    takeServedFromMealEnd: vi.fn(),
    partyRequest: vi.fn(
      async (
        _party: TableParty,
        _revision: number,
        request: (command: object) => Promise<{ revision: number }>,
      ) => (await request({ submissionId: "s1" })).revision,
    ),
  };
  const actions = new TableServiceActions(host as never);
  const moveOn = () => {
    current = false;
  };
  return { host, actions, moveOn };
}

const moveLine = (expectedEdits = [edit]) =>
  new CustomEvent("move-group-line", {
    detail: { lineId: "l1", quantity: "1", target: { groupId: "g2" }, expectedEdits },
  });

describe("TableServiceActions moving a held dish to another course group", () => {
  it("moves a dish the groups do not list yet on the bill on screen", async () => {
    const moveLinesToGroup = vi.fn(async () => ({ revision: 8 }));
    const { host, actions } = setUp({ moveLinesToGroup });

    await actions.onMoveGroupLine(moveLine());

    expect(moveLinesToGroup).toHaveBeenCalledWith(
      "p1",
      [{ lineId: "l1", quantity: "1" }],
      { groupId: "g2" },
      expect.objectContaining({ expectedPartyRevision: 7, expectedEdits: [edit] }),
    );
    expect(host.notePartyRevision).toHaveBeenCalledWith("p1", 8);
    expect(host.loadTabLines).toHaveBeenCalled();
    expect(host.groupCommandBusy).toBe(false);
  });

  it("sends nothing while another group command is out", async () => {
    const moveLinesToGroup = vi.fn();
    const { host, actions } = setUp({ moveLinesToGroup });
    host.groupCommandBusy = true;

    await actions.onMoveGroupLine(moveLine());

    expect(moveLinesToGroup).not.toHaveBeenCalled();
    expect(host.groupCommandBusy).toBe(true);
  });

  it("sends nothing when the table's kitchen note could not be saved first, and frees the screen", async () => {
    const moveLinesToGroup = vi.fn();
    const { host, actions } = setUp({ moveLinesToGroup });
    host.partyKitchenNote.flush = vi.fn(async () => false);

    await actions.onMoveGroupLine(moveLine());

    expect(moveLinesToGroup).not.toHaveBeenCalled();
    expect(host.groupCommandBusy).toBe(false);
  });

  it("sends nothing when the bill's composition is no longer known", async () => {
    const moveLinesToGroup = vi.fn();
    const { host, actions } = setUp({ moveLinesToGroup });
    host.billComposition = vi.fn(() => null);

    await actions.onMoveGroupLine(moveLine());

    expect(moveLinesToGroup).not.toHaveBeenCalled();
    expect(host.groupCommandBusy).toBe(false);
  });
});

describe("TableServiceActions splitting a held line into single dishes", () => {
  it("splits a line the groups do not list yet on the bill on screen", async () => {
    const splitHeldLineIntoUnits = vi.fn(async () => ({ revision: 8 }));
    const { host, actions } = setUp({ splitHeldLineIntoUnits });

    await actions.onSplitGroupLine(new CustomEvent("split", { detail: { lineId: "l1" } }));

    expect(splitHeldLineIntoUnits).toHaveBeenCalledWith("p1", "l1", {
      submissionId: "s1",
      expectedEdit: edit,
    });
    expect(host.billChoiceEdit).toHaveBeenCalledWith("b1");
    expect(host.loadTabLines).toHaveBeenCalled();
  });

  it("sends nothing when the bill's composition is no longer known", async () => {
    const splitHeldLineIntoUnits = vi.fn();
    const { host, actions } = setUp({ splitHeldLineIntoUnits });
    host.billComposition = vi.fn(() => null);

    await actions.onSplitGroupLine(new CustomEvent("split", { detail: { lineId: "l1" } }));

    expect(splitHeldLineIntoUnits).not.toHaveBeenCalled();
  });
});

describe("TableServiceActions with the bill gone from under it", () => {
  it("sets no course when the bill's composition is no longer known", async () => {
    const setLineCourse = vi.fn();
    const { host, actions } = setUp({ setLineCourse });
    host.billComposition = vi.fn(() => null);

    await actions.onSetLineCourse(
      new CustomEvent("course", { detail: { lineNo: 1, courseId: "c2", expectedEdit: edit } }),
    );

    expect(setLineCourse).not.toHaveBeenCalled();
    expect(host.errorKey).toBeUndefined();
  });

  const sendLines = (actions: TableServiceActions) =>
    actions.onSendLines(new CustomEvent("send", { detail: { lineNos: [1], expectedEdit: edit } }));

  it("sends no dishes when the bill's composition is no longer known", async () => {
    const send = vi.fn();
    const { host, actions } = setUp({ sendLines: send });
    host.billComposition = vi.fn(() => null);

    await sendLines(actions);

    expect(send).not.toHaveBeenCalled();
    expect(host.tableAllergy.prepare).not.toHaveBeenCalled();
  });

  it("sends no dishes when the party closed while the kitchen note was saved", async () => {
    const send = vi.fn();
    const { host, actions } = setUp({ sendLines: send });
    host.partyKitchenNote.flush = vi.fn(async () => {
      host.orderParty = null;
      return true;
    });

    await sendLines(actions);

    expect(host.tableAllergy.prepare).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("says nothing of a send refused after the person left the bill", async () => {
    const later = { moveOn: () => {} };
    const send = vi.fn(async () => {
      later.moveOn();
      throw { code: "line.not_found" };
    });
    const set = setUp({ sendLines: send });
    later.moveOn = set.moveOn;

    await sendLines(set.actions);

    expect(send).toHaveBeenCalledWith("b1", [1], edit, {}, { signal: undefined });
    expect(set.host.errorKey).toBeUndefined();
    expect(set.host.loadTabLines).not.toHaveBeenCalled();
  });
});
