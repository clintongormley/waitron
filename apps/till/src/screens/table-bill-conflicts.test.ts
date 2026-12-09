import { describe, expect, it, vi } from "vitest";
import type { TillApi } from "../api/client.js";
import type { TableParty } from "../api/floor-api.js";
import { t } from "../i18n/t.js";
import type { BillComposition } from "../state/bill-windows.js";
import { billLabel } from "../state/bill-state.js";
import type { DraftSync } from "../state/draft-sync.js";
import type { CounterRelocation } from "../state/till-app-types.js";
import { TableBillConflicts, type TableBillConflictsHost } from "./table-bill-conflicts.js";

type FakeHost = { -readonly [K in keyof TableBillConflictsHost]: TableBillConflictsHost[K] } & {
  errorKey: string | undefined;
};

const api = {} as TillApi;
const edit = { billId: "b1", editorVersion: 2, draftId: "d1", draftRevision: 5 };
const takenOver = (conflict: Record<string, unknown> = edit) => ({
  code: "draft.taken_over",
  conflicts: [{ ...conflict, editorName: "Marta" }],
});

function setUp() {
  const host = {
    api,
    operatorSession: 1,
    orderParty: null,
    tables: [],
    loadLinesAndBills: vi.fn(async () => [
      true,
      { read: 1, partyId: "p1", bills: [], balance: true },
    ]),
    refreshBillDraft: vi.fn(async () => {}),
    refreshAfterWrite: vi.fn(async () => {}),
    checkTimeOffered: false,
    partyBills: [],
    tableMenus: [],
    billEditConflicts: null,
    errorKey: undefined,
    billChoiceMatches: vi.fn(() => true),
    finishCurrent: vi.fn(() => true),
    orderScreenShown: vi.fn(() => true),
  } as unknown as FakeHost;
  return { host, conflicts: new TableBillConflicts(host) };
}

function composition(sync?: Partial<DraftSync>): BillComposition {
  return {
    api,
    session: 1,
    visit: 1,
    sync: sync as DraftSync | undefined,
    sent: { session: 1, opens: 1 },
    partyId: "p1",
    billId: "b1",
    revisions: {} as BillComposition["revisions"],
    expectedEdits: [{ billId: "b1", editorVersion: 1, draftId: "d1", draftRevision: 4 }],
  };
}

describe("TableBillConflicts labels", () => {
  it("names a Counter move's conflicting bill by its draft's number when the target party left the floor plan", () => {
    const { host, conflicts } = setUp();
    const asked = {
      orderId: "c1",
      api,
      target: { id: "p9" },
      expectedEdits: [{ billId: "b1", editorVersion: 1, draftId: "d1", draftRevision: 4 }],
    } as unknown as CounterRelocation;

    expect(conflicts.offerCounterMoveConflicts(takenOver(), asked, undefined, () => true)).toBe(
      true,
    );

    expect(host.billEditConflicts?.rows[0]?.label).toBe(
      billLabel({ billNumber: null, billName: null }),
    );
    expect(host.billEditConflicts?.rows[0]?.ownerName).toBe("Marta");
  });

  it("names a conflicting bill by the number on the party's unsent draft", () => {
    const { host, conflicts } = setUp();
    host.orderParty = {
      id: "p1",
      tableIds: [],
      displayName: "",
      unsentDrafts: [{ billId: "b1", billNumber: 3 }],
    } as unknown as TableParty;

    conflicts.offerBillEditConflicts(takenOver(), composition());

    expect(host.billEditConflicts?.rows[0]?.label).toBe(
      billLabel({ billNumber: 3, billName: null }),
    );
  });
});

describe("TableBillConflicts offering", () => {
  it("offers nothing once the table screen has moved on", () => {
    const { host, conflicts } = setUp();
    host.orderScreenShown = () => false;

    expect(conflicts.offerBillEditConflicts(takenOver(), composition())).toBe(false);
    expect(host.billEditConflicts).toBeNull();
  });

  it("closing an older prompt leaves the newer one open", () => {
    const { host, conflicts } = setUp();
    conflicts.offerBillEditConflicts(takenOver(), composition());
    const older = host.billEditConflicts!;
    conflicts.offerBillEditConflicts(takenOver(), composition());
    const newer = host.billEditConflicts;

    older.close(false);

    expect(newer).not.toBe(older);
    expect(host.billEditConflicts).toBe(newer);
  });
});

describe("TableBillConflicts moving dishes again", () => {
  it("reads nothing once the table screen has moved on", () => {
    const { host, conflicts } = setUp();
    host.finishCurrent = () => false;
    const review = vi.fn();

    conflicts.resumeMove(composition(), review);

    expect(host.loadLinesAndBills).not.toHaveBeenCalled();
    expect(review).not.toHaveBeenCalled();
  });

  it("does not reopen the move when the screen moved on while the bill was read", async () => {
    const { host, conflicts } = setUp();
    const review = vi.fn();
    host.loadLinesAndBills = vi.fn(async () => {
      host.orderScreenShown = () => false;
      return [true, { read: 1, partyId: "p1", bills: [], balance: Promise.resolve(true) }];
    }) as unknown as FakeHost["loadLinesAndBills"];

    conflicts.resumeMove(composition(), review);

    await vi.waitFor(() => expect(host.loadLinesAndBills).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(review).not.toHaveBeenCalled();
    expect(host.errorKey).toBeUndefined();
  });

  it("says the bill could not be read again instead of reopening the move", async () => {
    const { host, conflicts } = setUp();
    const review = vi.fn();
    host.loadLinesAndBills = vi.fn(async () => [
      false,
      { read: -1, partyId: "p1", bills: null, balance: Promise.resolve(false) },
    ]) as unknown as FakeHost["loadLinesAndBills"];

    conflicts.resumeMove(composition(), review);

    await vi.waitFor(() => expect(host.errorKey).toBe("table.reread_failed"));
    expect(review).not.toHaveBeenCalled();
  });
});

describe("TableBillConflicts taking a bill over", () => {
  async function takeOver(
    host: FakeHost,
    conflicts: TableBillConflicts,
    asked: BillComposition,
    conflict: Record<string, unknown> = edit,
  ) {
    conflicts.offerBillEditConflicts(takenOver(conflict), asked);
    const prompt = host.billEditConflicts!;
    return prompt.takeOver(prompt.rows[0]!);
  }

  it("says the bill changed when the other till's edit has no draft to take", async () => {
    const { host, conflicts } = setUp();
    const sync = { takeOver: vi.fn() };
    const answer = await takeOver(host, conflicts, composition(sync), {
      ...edit,
      draftId: null,
      draftRevision: null,
    });
    expect(answer).toBe(t("table.take_over_changed"));
    expect(sync.takeOver).not.toHaveBeenCalled();
  });

  it("says the bill changed when this till holds no draft for the bill", async () => {
    const { host, conflicts } = setUp();
    expect(await takeOver(host, conflicts, composition())).toBe(t("table.take_over_changed"));
  });

  it("reads the bill's draft again, and takes nothing, when this till is on another bill's draft", async () => {
    const { host, conflicts } = setUp();
    host.billChoiceMatches = vi.fn(() => false);
    const sync = { takeOver: vi.fn() };

    const answer = await takeOver(host, conflicts, composition(sync));

    expect(host.refreshBillDraft).toHaveBeenCalledTimes(1);
    expect(answer).toBe(t("table.take_over_changed"));
    expect(sync.takeOver).not.toHaveBeenCalled();
  });

  it("takes over the draft of the bill on screen and closes nothing else", async () => {
    const { host, conflicts } = setUp();
    const sync = { billId: "b1", takeOver: vi.fn(async () => "taken" as const) };

    const answer = await takeOver(host, conflicts, composition(sync));

    expect(answer).toBeNull();
    expect(sync.takeOver).toHaveBeenCalledWith("d1", 5, edit);
  });

  it("says the request failed when the take-over got no answer", async () => {
    const { host, conflicts } = setUp();
    const sync = { billId: "b1", takeOver: vi.fn(async () => "failed" as const) };
    expect(await takeOver(host, conflicts, composition(sync))).toBe(t("table.error"));
  });

  it("says the draft is gone when the box refuses a take-over of another bill's draft", async () => {
    const { host, conflicts } = setUp();
    const sync = {
      billId: "b7",
      takeOverOn: vi.fn(async () => ({ refused: "draft.not_found" })),
    };

    const answer = await takeOver(host, conflicts, composition(sync));

    expect(sync.takeOverOn).toHaveBeenCalledWith("b1", "d1", 5);
    expect(answer).toBe(t("table.take_over_gone"));
  });
});
