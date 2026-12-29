import { discardUnsavedLeave } from "../test/bill-pay-app.js";
import { openTestTable, waitForTableExit } from "../test/open-test-table.js";
import { shownView } from "./screens/till-table-order-screen.test-helpers.js";
import { billChoiceText } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { mountWidget } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { ServerRouter } from "./api/server-router.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, differentPeopleText, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { PartyBill } from "./api/floor-api.js";
import {
  table,
  seated,
  table4,
  table7,
  table9,
  tabBill,
  checkBill,
  tabLine,
  till,
  api,
  stubApi,
  drafts,
  mountApp,
  flush,
  emit,
  lock,
  shell,
  tabGrid,
  floor,
  tableOrder,
  banner,
  toFloor,
  openPartyTable,
  held,
  setApi,
  NO_BILLS,
  oneBill,
  draftsOnceJoinedByAna,
  billsOnceJoinedByAna,
  phone,
  onTablet,
  embeddedOrderCard,
  floorThat,
} from "../test/party-app-fixture.js";

describe("till-app: table actions on the party", () => {
  it("moves the party to a free table, sending its revision and that it read the table free, and follows it there", async () => {
    const atNine = seated({ id: "t9", label: "9" }, { revision: 4, tableIds: ["t9"] });
    const reads = floorThat([table4, table7, table9], [table(), table7, atNine]);
    const { el } = await mountApp({ getTablesState: reads.getTablesState });
    const order = await openPartyTable(el);
    reads.other.acted = true;
    const readsBefore = vi.mocked(api.getTablesState).mock.calls.length;

    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);

    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 3,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
    expect(vi.mocked(api.getTablesState).mock.calls.length).toBeGreaterThan(readsBefore);
    expect(tableOrder(el)!.party).toEqual(atNine.party);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(banner(el)).toBeNull();
  });

  it("sends the other party's id and revision when the guests move to a seated table, follows them into it, and keeps the bill on screen", async () => {
    const combined = seated(
      { id: "t7", label: "7" },
      { id: "v7", revision: 10, openingBillId: "wo-7", tableIds: ["t7"] },
    );
    const reads = floorThat([table4, table7, table9], [table(), combined, table9]);
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      listDrafts: draftsOnceJoinedByAna(() => reads.other.acted),
      getPartyBills: billsOnceJoinedByAna(() => reads.other.acted, "v7"),
      moveGuests: vi.fn(async () => {
        reads.other.acted = true;
        return { partyId: "v7", billIds: ["wo-7", "wo-4", "wo-check"] };
      }),
    });
    const order = await openPartyTable(el);

    emit(order, "move-guests", { toTableId: "t7" });
    await flush(el);

    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t7", {
      expectedPartyRevision: 3,
      otherPartyId: "v7",
      expectedOtherPartyRevision: 9,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
    expect(tableOrder(el)!.party).toEqual(combined.party);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(api.getPartyBills).toHaveBeenLastCalledWith("v7");
    expect(banner(el)).toBeNull();
  });

  it("opens the lowest-numbered unpaid bill of the party the guests moved into, past its paid Bill 1, when its answer no longer lists the bill on screen", async () => {
    const combined = seated(
      { id: "t7", label: "7" },
      { id: "v7", revision: 10, openingBillId: null, tableIds: ["t7"] },
    );
    const reads = floorThat([table4, table7, table9], [table(), combined, table9]);
    const luisBill: PartyBill = { ...checkBill, workingOrderId: "wo-luis", partyId: "v7" };
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      getPartyBills: vi.fn(async (partyId: string) =>
        partyId === "v7"
          ? [
              {
                ...tabBill,
                workingOrderId: "wo-7",
                partyId: "v7",
                status: "settled",
                outstanding: "0.00",
              },
              luisBill,
            ]
          : [tabBill],
      ),
      moveGuests: vi.fn(async () => {
        reads.other.acted = true;
        return { partyId: "v7", billIds: ["wo-7", "wo-luis"] };
      }),
    });
    const order = await openPartyTable(el);

    emit(order, "move-guests", { toTableId: "t7" });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-luis");
    expect(tableOrder(el)!.party).toEqual(combined.party);
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-bill-gone]")).toBeNull();
  });

  it("says nothing about the bills after Move guests", async () => {
    let joined = false;
    const { el } = await mountApp({
      listDrafts: draftsOnceJoinedByAna(() => joined),
      moveGuests: vi.fn(async () => {
        joined = true;
        return { partyId: "v7", billIds: ["wo-7", "wo-4", "wo-check"] };
      }),
    });
    const order = await openPartyTable(el);

    emit(order, "move-guests", { toTableId: "t7" });
    await flush(el);

    expect(api.moveGuests).toHaveBeenCalledOnce();
    expect(banner(el)).toBeNull();
  });

  it("joins a free table with the party's revision, and a seated one with the other party's too", async () => {
    const { el } = await mountApp({
      joinTables: vi
        .fn()
        .mockResolvedValueOnce({ partyId: "v1", billIds: ["wo-4", "wo-check"] })
        .mockResolvedValue({ partyId: "v1", billIds: ["wo-4", "wo-7", "wo-check"] }),
    });
    const order = await openPartyTable(el);

    emit(order, "join-tables", { tableId: "t9" });
    await flush(el);
    emit(tableOrder(el)!, "join-tables", { tableId: "t7" });
    await flush(el);

    expect(api.joinTables).toHaveBeenNthCalledWith(1, "v1", "t9", {
      expectedPartyRevision: 3,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
    expect(api.joinTables).toHaveBeenNthCalledWith(2, "v1", "t7", {
      expectedPartyRevision: 3,
      otherPartyId: "v7",
      expectedOtherPartyRevision: 9,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
    expect(banner(el)).toBeNull();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("sends a move to one of the party's own tables without another party's read", async () => {
    const atTwo = seated({}, { tableIds: ["t4", "t5"] });
    const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7, table9]),
    });
    const order = await openPartyTable(el);

    emit(order, "move-guests", { toTableId: "t5" });
    await flush(el);

    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t5", {
      expectedPartyRevision: 3,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
  });

  it("splits a table off with the chosen bill, or none, and stays with the party at its other table", async () => {
    const atTwo = seated({}, { tableIds: ["t4", "t5"] });
    const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });
    const afterSplit = [
      seated({}, { revision: 4, tableIds: ["t4"] }),
      seated({ id: "t5", label: "5" }, { id: "v-split", revision: 0, tableIds: ["t5"] }),
      table7,
      table9,
    ];
    const reads = floorThat([atTwo, table5, table7, table9], afterSplit);
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      splitTable: vi.fn(async () => {
        reads.other.acted = true;
        return { partyId: "v-split", billIds: ["wo-check"] };
      }),
    });
    const order = await openPartyTable(el, "t5");

    const guests = { staying: null, leaving: null };
    emit(order, "split-table", {
      tableId: "t5",
      selection: oneBill("wo-check"),
      guestCounts: guests,
    });
    await flush(el);

    expect(api.splitTable).toHaveBeenCalledWith(
      "v1",
      "t5",
      oneBill("wo-check"),
      3,
      [{ billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null }],
      guests,
    );
    expect(tableOrder(el)!.party).toEqual(afterSplit[0]!.party);

    emit(tableOrder(el)!, "split-table", {
      tableId: "t4",
      selection: NO_BILLS,
      guestCounts: guests,
    });
    await flush(el);
    expect(api.splitTable).toHaveBeenLastCalledWith("v1", "t4", NO_BILLS, 4, [], guests);
  });

  it("passes the guests the waiter gave each side of a split to the split", async () => {
    const atTwo = seated({}, { tableIds: ["t4", "t5"] });
    const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });
    const afterSplit = [
      seated({}, { revision: 4, tableIds: ["t4"], guestCount: 3 }),
      seated(
        { id: "t5", label: "5" },
        { id: "v-split", revision: 0, tableIds: ["t5"], guestCount: 2 },
      ),
      table7,
      table9,
    ];
    const reads = floorThat([atTwo, table5, table7, table9], afterSplit);
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      splitTable: vi.fn(async () => {
        reads.other.acted = true;
        return { partyId: "v-split", billIds: ["wo-new"] };
      }),
    });
    const order = await openPartyTable(el, "t4");

    emit(order, "split-table", {
      tableId: "t5",
      selection: NO_BILLS,
      guestCounts: { staying: 3, leaving: 2 },
    });
    await flush(el);

    expect(api.splitTable).toHaveBeenCalledWith("v1", "t5", NO_BILLS, 3, [], {
      staying: 3,
      leaving: 2,
    });
    expect(tableOrder(el)!.party?.guestCount).toBe(3);
  });

  it("shows the staying party's remaining bill once the bill on screen has gone with the table split off", async () => {
    const atTwo = seated({}, { tableIds: ["t4", "t5"] });
    const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });
    const reads = floorThat(
      [atTwo, table5, table7, table9],
      [seated({}, { revision: 4, tableIds: ["t4"] }), table7, table9],
    );
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      getPartyBills: vi.fn(async () => (reads.other.acted ? [tabBill] : [tabBill, checkBill])),
      splitTable: vi.fn(async () => {
        reads.other.acted = true;
        return { partyId: "v-split", billIds: ["wo-check"] };
      }),
    });
    const order = await openPartyTable(el);
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");

    emit(tableOrder(el)!, "split-table", {
      tableId: "t5",
      selection: oneBill("wo-check"),
      guestCounts: { staying: null, leaving: null },
    });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-bill-gone]")).toBeNull();
  });

  it.each([
    ["table.needs_clearing", "move-guests", { toTableId: "t9" }, "moveGuests"],
    ["table.already_in_party", "join-tables", { tableId: "t9" }, "joinTables"],
    ["table.inactive", "move-guests", { toTableId: "t9" }, "moveGuests"],
    ["service_zone.mode_incompatible", "move-guests", { toTableId: "t9" }, "moveGuests"],
    ["service_zone.join_mismatch", "join-tables", { tableId: "t9" }, "joinTables"],
    ["party.not_open", "join-tables", { tableId: "t9" }, "joinTables"],
    [
      "table.not_shared",
      "split-table",
      { tableId: "t4", selection: NO_BILLS, guestCounts: { staying: null, leaving: null } },
      "splitTable",
    ],
    [
      "table.not_joined",
      "split-table",
      { tableId: "t9", selection: NO_BILLS, guestCounts: { staying: null, leaving: null } },
      "splitTable",
    ],
    [
      "group.held_leaves_party",
      "split-table",
      {
        tableId: "t4",
        selection: oneBill("wo-check"),
        guestCounts: { staying: null, leaving: null },
      },
      "splitTable",
    ],
    ["party.not_open", "name-party", { name: "Ana" }, "setPartyName"],
    ["party.not_open", "guests-party", { guestCount: 4 }, "setPartyGuestCount"],
  ] as const)("shows %s in its own words after %s", async (code, type, detail, method) => {
    const { el } = await mountApp({ [method]: vi.fn().mockRejectedValue({ code }) });
    const order = await openPartyTable(el);

    emit(order, type, detail);
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage(code));
  });

  it.each([
    ["merge-bills", { fromBillId: "wo-check" }, "mergeBills"],
    ["move-dishes", { lineIds: ["line-1"], toBillId: "wo-check" }, "moveDishes"],
  ] as const)(
    "says the two bills are served differently when %s is refused for their service modes",
    async (type, detail, method) => {
      const { el } = await mountApp({
        [method]: vi.fn().mockRejectedValue({ code: "service_zone.mode_incompatible" }),
      });
      const order = await openPartyTable(el);

      emit(order, type, detail);
      await flush(el);

      expect(banner(el)!.textContent).toContain(t("table.bills_served_differently"));
      expect(banner(el)!.textContent).not.toContain(codeMessage("service_zone.mode_incompatible"));
    },
  );

  it("returns focus to the party actions after a Floor name window is closed at phone width", async () => {
    const initialSize = [innerWidth, innerHeight] as const;
    await page.viewport(1180, 820);
    try {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: [...till.capabilities, "take-orders"],
        }),
      });
      emit(await toFloor(el), "open-table", {
        tableId: "t4",
        seated: true,
        floorAction: { kind: "name", partyId: "v1" },
      });
      await flush(el);
      const order = tableOrder(el)!;
      const menu = order.shadowRoot!.querySelector("[data-table-menu]")!;
      const opener = menu.shadowRoot!.querySelector("button[part=trigger]")!;
      const editor = () => order.shadowRoot!.querySelector("till-party-name-dialog");
      await expect.poll(editor).not.toBeNull();
      await page.viewport(390, 844);
      await expect.poll(() => order.wide).toBe(false);
      emit(editor()!, "party-name-cancel");
      await expect.poll(editor).toBeNull();
      expect(menu.shadowRoot!.activeElement).toBe(opener);
    } finally {
      await page.viewport(...initialSize);
    }
  });

  it("names the party at the revision it read, and the floor then shows the name", async () => {
    const named = seated({}, { revision: 4, name: "Ana", displayName: "Ana" });
    const reads = floorThat([table4, table7, table9], [named, table7, table9]);
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      setPartyName: vi.fn(async () => {
        reads.other.acted = true;
        return { revision: 4, name: "Ana" };
      }),
    });
    const order = await openPartyTable(el);

    emit(order, "name-party", { name: "Ana" });
    await flush(el);
    expect(api.setPartyName).toHaveBeenCalledWith("v1", "Ana", 3);
    expect(tableOrder(el)!.party).toEqual(named.party);

    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    const card = floor(el)!.shadowRoot!.querySelector('[data-table="t4"] [data-party-name]');
    expect(card!.textContent!.trim()).toBe("Ana");
  });

  it("clears the name with null", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, "name-party", { name: null });
    await flush(el);

    expect(api.setPartyName).toHaveBeenCalledWith("v1", null, 3);
  });

  it("hands a refusal of the name back to the screen, beside the field, without a banner", async () => {
    const { el } = await mountApp({
      setPartyName: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "name" }),
    });
    const order = await openPartyTable(el);

    emit(order, "name-party", { name: "Ana" });
    await flush(el);

    expect(tableOrder(el)!.nameRefusal).toEqual({
      name: "Ana",
      message: t("table.name_too_long"),
    });
    expect(banner(el)).toBeNull();
  });

  it("does not hand a refused name to the next table opened", async () => {
    const { el } = await mountApp({
      setPartyName: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "name" }),
    });
    const order = await openPartyTable(el);
    emit(order, "name-party", { name: "Ana" });
    await flush(el);

    emit(tableOrder(el)!, "back-to-floor");
    await discardUnsavedLeave(el);
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    expect(tableOrder(el)!.nameRefusal).toBeNull();
  });

  it("drops a refusal of the name that arrives after the waiter has opened another party's table", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      setPartyName: vi.fn(
        () =>
          new Promise<never>((_resolve, reject) => {
            refuse = reject;
          }),
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "name-party", { name: "Ana" });
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    refuse({ code: "management.request_invalid", field: "name" });
    await flush(el);

    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(tableOrder(el)!.nameRefusal).toBeNull();
    expect(tableOrder(el)!.shadowRoot!.querySelector("till-party-name-dialog")).toBeNull();
    expect(api.setPartyName).toHaveBeenCalledOnce();
    expect(banner(el)).toBeNull();
  });

  it("reloads and says what changed when another device changed the party before the name arrived", async () => {
    const reads = floorThat(
      [table4],
      [seated({}, { revision: 5, tableIds: ["t4", "t9"] }), table9],
    );
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      setPartyName: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "name-party", { name: "Ana" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(
      t("party.changed_tables").replace("{tables}", "4 and 9"),
    );
  });
});

describe("A803 name bill", () => {
  const editOf = (billId: string) => ({
    billId,
    editorVersion: 0,
    draftId: null,
    draftRevision: null,
  });
  const billNameShown = (el: TillApp, billId: string) => {
    const bill = tableOrder(el)!.shadowRoot!.querySelector(`[data-switch-bill="${billId}"]`);
    return bill ? billChoiceText(bill, "label") : undefined;
  };
  const billWindow = (el: TillApp) =>
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement & { value: string; bill: string }>(
      "till-bill-name-dialog",
    );

  it("names the bill with the party the screen shows, at the revision it read, and the bill's editor", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);

    expect(api.setBillName).toHaveBeenCalledWith("wo-4", "Clint", {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdit: editOf("wo-4"),
    });
  });

  it("clears the name with null", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, "name-bill", { billId: "wo-4", name: null });
    await flush(el);

    expect(vi.mocked(api.setBillName).mock.calls[0]![1]).toBeNull();
  });

  it("sends a paid bill a merged party left behind with the surviving party's id, not the bill's own", async () => {
    drafts.bills.add("wo-old");
    const leftBehind: PartyBill = {
      ...checkBill,
      workingOrderId: "wo-old",
      partyId: "v0",
      billNumber: 3,
      status: "settled",
      outstanding: "0.00",
    };
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([tabBill, checkBill, leftBehind]),
    });
    const order = await openPartyTable(el);

    emit(order, "name-bill", { billId: "wo-old", name: "Clint" });
    await flush(el);

    expect(api.setBillName).toHaveBeenCalledWith("wo-old", "Clint", {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdit: editOf("wo-old"),
    });
  });

  it("notes the party's new revision and reads the bills again, which then show the name", async () => {
    let named = false;
    const { el } = await mountApp({
      getPartyBills: vi.fn(async () =>
        named ? [{ ...tabBill, billName: "Clint" }, checkBill] : [tabBill, checkBill],
      ),
      setBillName: vi.fn(async () => {
        named = true;
        return { revision: 4, billNumber: 1, billName: "Clint" };
      }),
    });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;

    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);
    await flush(el);

    expect(api.getPartyBills).toHaveBeenCalledTimes(reads + 1);
    expect(billNameShown(el, "wo-4")).toBe("Bill 1 · Clint");
    expect(banner(el)).toBeNull();
    emit(tableOrder(el)!, "name-party", { name: "Ana" });
    await flush(el);
    expect(api.setPartyName).toHaveBeenCalledWith("v1", "Ana", 4);
  });

  it("hands a refusal of the name back to the screen for that bill, beside the field, without a banner", async () => {
    const { el } = await mountApp({
      setBillName: vi.fn().mockRejectedValue({ code: "management.request_invalid", field: "name" }),
    });
    const order = await openPartyTable(el);

    emit(order, "name-bill", { billId: "wo-4", name: "x".repeat(41) });
    await flush(el);

    expect(tableOrder(el)!.billNameRefusal).toEqual({
      billId: "wo-4",
      name: "x".repeat(41),
      message: t("table.name_too_long"),
    });
    expect(billWindow(el)!.value).toBe("x".repeat(41));
    expect(banner(el)).toBeNull();
  });

  it("drops a refusal of the name that arrives after the waiter has left the table", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      setBillName: vi.fn(
        () =>
          new Promise<never>((_resolve, reject) => {
            refuse = reject;
          }),
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    refuse({ code: "management.request_invalid", field: "name" });
    await flush(el);

    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(tableOrder(el)!.billNameRefusal).toBeNull();
    expect(billWindow(el)).toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("opens no window for a bill the waiter has since left when its late refusal arrives", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      setBillName: vi.fn(
        () =>
          new Promise<never>((_resolve, reject) => {
            refuse = reject;
          }),
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");

    refuse({ code: "management.request_invalid", field: "name" });
    await flush(el);

    expect(tableOrder(el)!.billNameRefusal).toBeNull();
    expect(billWindow(el)).toBeNull();
  });

  it("leaves another bill's window as it is when a late refusal arrives after the waiter opened it", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      setBillName: vi.fn(
        () =>
          new Promise<never>((_resolve, reject) => {
            refuse = reject;
          }),
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    const screen = tableOrder(el)!.shadowRoot!;
    screen.querySelector<HTMLElement>("[data-table-menu]")!.click();
    await flush(el);
    screen.querySelector<HTMLElement>('[data-action="name-bill"]')!.click();
    await flush(el);
    const opened = billWindow(el)!;
    expect(opened.bill).toBe("4 · Bill 2");

    refuse({ code: "management.request_invalid", field: "name" });
    await flush(el);

    expect(billWindow(el)).toBe(opened);
    expect(opened.value).toBe("");
    expect(opened.bill).toBe("4 · Bill 2");
  });

  it.each([
    ["party.not_open", codeMessage("party.not_open")],
    ["tab.not_open", t("table.bill_name_not_open")],
  ])("shows %s in its own words on the banner", async (code, message) => {
    const { el } = await mountApp({ setBillName: vi.fn().mockRejectedValue({ code }) });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;

    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(message);
    expect(tableOrder(el)!.billNameRefusal).toBeNull();
    if (code === "tab.not_open")
      expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  });

  it("reloads and says what changed when another device changed the party before the name arrived", async () => {
    const reads = floorThat(
      [table4],
      [seated({}, { revision: 5, tableIds: ["t4", "t9"] }), table9],
    );
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      setBillName: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(
      t("party.changed_tables").replace("{tables}", "4 and 9"),
    );
  });

  it.each([
    ["Bea", t("table.bill_name_taken_over").replace("{name}", "Bea")],
    [null, t("table.bill_name_taken_over_unnamed")],
  ])(
    "when someone else's unsent dishes hold the bill (%s), says so, offers Take over and reads the drafts again",
    async (ownerName, message) => {
      const { el } = await mountApp({
        setBillName: vi.fn().mockRejectedValue({ code: "draft.taken_over", ownerName }),
      });
      const order = await openPartyTable(el);
      const reads = vi.mocked(drafts.listDrafts).mock.calls.length;

      emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
      await flush(el, 6);

      expect(banner(el)!.textContent).toContain(message);
      expect(banner(el)!.textContent).not.toContain(codeMessage("draft.taken_over"));
      expect(vi.mocked(drafts.listDrafts).mock.calls.length).toBeGreaterThan(reads);
      expect(api.setBillName).toHaveBeenCalledOnce();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
      expect(tableOrder(el)!.billNameRefusal).toBeNull();
    },
  );

  /** Bea's unsent draft on wo-4, saved as Bea, so the drafts read back show her order. */
  function beaDraftOnTab(): void {
    const own = { personId: drafts.personId, personName: drafts.personName };
    drafts.personId = "p-bea";
    drafts.personName = "Bea";
    drafts.save("v1", {
      billId: "wo-4",
      draftId: null,
      revision: 0,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          menuItemId: "offer-flan",
          variantId: null,
          menuVersionId: "v1",
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
        },
      ],
    });
    Object.assign(drafts, own);
  }

  it.each([
    { width: 400, height: 800 },
    { width: 400, height: 420 },
    { width: 1280, height: 800 },
  ])(
    "at $width × $height px, after someone else's unsent dishes refuse the name, their order and its Take over button are on view",
    async ({ width, height }) => {
      const oldWidth = innerWidth;
      const oldHeight = innerHeight;
      await page.viewport(width, height);
      try {
        const { el } = await mountApp({
          setBillName: vi.fn().mockRejectedValue({ code: "draft.taken_over", ownerName: "Bea" }),
        });
        const order = await openPartyTable(el);
        await expect.poll(() => (order as unknown as { wide: boolean }).wide).toBe(width >= 800);
        beaDraftOnTab();

        emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
        await flush(el, 8);

        const takeOver = tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-take-over]");
        expect(takeOver).not.toBeNull();
        await expect.poll(() => takeOver!.checkVisibility()).toBe(true);
        await expect
          .poll(() => {
            const box = takeOver!.getBoundingClientRect();
            // A scroll can leave a fraction of a pixel past the edge.
            return box.top >= 0 && box.bottom <= innerHeight + 1;
          })
          .toBe(true);
      } finally {
        await page.viewport(oldWidth, oldHeight);
      }
    },
  );

  it("does not open Order when the screen is first drawn after such a refusal", async () => {
    const oldWidth = innerWidth;
    const oldHeight = innerHeight;
    await page.viewport(400, 800);
    try {
      const { el } = await mountApp({
        setBillName: vi.fn().mockRejectedValue({ code: "draft.taken_over", ownerName: "Bea" }),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      });
      const order = await openPartyTable(el);
      emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
      await flush(el, 8);
      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el, 6);

      expect(shownView(tableOrder(el)!)).toBe("menu");
    } finally {
      await page.viewport(oldWidth, oldHeight);
    }
  });

  it.each(["draft.taken_over", "draft.out_of_date", "tab.not_open"])(
    "says nothing of a late %s refusal once the waiter has opened another table",
    async (code) => {
      let refuse!: (reason: unknown) => void;
      const { el } = await mountApp({
        setBillName: vi.fn(
          () =>
            new Promise<never>((_resolve, reject) => {
              refuse = reject;
            }),
        ),
      });
      const order = await openPartyTable(el);
      emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
      await flush(el);
      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el);
      const billReads = vi.mocked(api.getPartyBills).mock.calls.length;

      refuse({ code, ownerName: "Bea" });
      await flush(el, 6);

      expect(tableOrder(el)!.party?.id).toBe("v7");
      expect(banner(el)).toBeNull();
      expect(vi.mocked(api.getPartyBills).mock.calls.length).toBe(billReads);
    },
  );

  it.each(["draft.taken_over", "draft.out_of_date"])(
    "says nothing of a late %s refusal against the bill the waiter has moved to",
    async (code) => {
      let refuse!: (reason: unknown) => void;
      const { el } = await mountApp({
        setBillName: vi.fn(
          () =>
            new Promise<never>((_resolve, reject) => {
              refuse = reject;
            }),
        ),
      });
      const order = await openPartyTable(el);
      emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
      await flush(el);
      emit(order, "take-payment", { workingOrderId: "wo-check" });
      await flush(el, 6);
      expect(tableOrder(el)!.orderId).toBe("wo-check");
      const billReads = vi.mocked(api.getPartyBills).mock.calls.length;
      const draftReads = vi.mocked(drafts.listDrafts).mock.calls.length;
      const reveals = tableOrder(el)!.revealOtherDrafts;

      refuse({ code, ownerName: "Bea" });
      await flush(el, 8);

      expect(tableOrder(el)!.orderId).toBe("wo-check");
      expect(banner(el)).toBeNull();
      expect(vi.mocked(api.getPartyBills).mock.calls.length).toBe(billReads);
      expect(vi.mocked(drafts.listDrafts).mock.calls.length).toBe(draftReads);
      expect(tableOrder(el)!.revealOtherDrafts).toBe(reveals);
    },
  );

  it("reads the party's bills again, saying nothing, when a late tab.not_open refusal names a bill the waiter has moved off", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      setBillName: vi.fn(
        () =>
          new Promise<never>((_resolve, reject) => {
            refuse = reject;
          }),
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el, 6);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    vi.mocked(api.getPartyBills).mockResolvedValue([checkBill]);
    const billReads = vi.mocked(api.getPartyBills).mock.calls.length;
    const draftReads = vi.mocked(drafts.listDrafts).mock.calls.length;
    const reveals = tableOrder(el)!.revealOtherDrafts;

    refuse({ code: "tab.not_open" });
    await flush(el, 8);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(banner(el)).toBeNull();
    expect(api.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
    expect(tableOrder(el)!.bills).toEqual([checkBill]);
    expect(vi.mocked(drafts.listDrafts).mock.calls.length).toBe(draftReads);
    expect(tableOrder(el)!.revealOtherDrafts).toBe(reveals);
  });

  it("does not hand a refused bill name to the next table opened", async () => {
    const { el } = await mountApp({
      setBillName: vi.fn().mockRejectedValue({ code: "management.request_invalid", field: "name" }),
    });
    const order = await openPartyTable(el);
    emit(order, "name-bill", { billId: "wo-4", name: "x".repeat(41) });
    await flush(el);
    expect(tableOrder(el)!.billNameRefusal).not.toBeNull();

    emit(tableOrder(el)!, "back-to-floor");
    await discardUnsavedLeave(el);
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    expect(tableOrder(el)!.billNameRefusal).toBeNull();
  });

  it("says the order changed and reads the drafts again when the bill's editor expectation is stale", async () => {
    const { el } = await mountApp({
      setBillName: vi.fn().mockRejectedValue({ code: "draft.out_of_date" }),
    });
    const order = await openPartyTable(el);
    const reads = vi.mocked(drafts.listDrafts).mock.calls.length;

    emit(order, "name-bill", { billId: "wo-4", name: "Clint" });
    await flush(el, 6);

    expect(banner(el)!.textContent).toContain(codeMessage("draft.out_of_date"));
    expect(vi.mocked(drafts.listDrafts).mock.calls.length).toBeGreaterThan(reads);
  });
});

describe("till-app: the party's guest count", () => {
  const guestsShown = (el: TillApp) =>
    floor(el)!.shadowRoot!.querySelector('[data-table="t4"] .party')!.textContent!.trim();

  it("sets the count at the revision it read, and the floor then shows the new count", async () => {
    const counted = seated({}, { revision: 4, guestCount: 5 });
    const reads = floorThat([table4, table7, table9], [counted, table7, table9]);
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      setPartyGuestCount: vi.fn(async () => {
        reads.other.acted = true;
        return { revision: 4, guestCount: 5 };
      }),
    });
    const order = await openPartyTable(el);

    emit(order, "guests-party", { guestCount: 5 });
    await flush(el);
    expect(api.setPartyGuestCount).toHaveBeenCalledWith("v1", 5, 3);
    expect(tableOrder(el)!.party).toEqual(counted.party);

    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    expect(guestsShown(el)).toContain(`${t("floor.guests")}: 5`);
  });

  it("notes the revision the count answered, so the next action sends it", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, "guests-party", { guestCount: 4 });
    await flush(el);
    emit(tableOrder(el)!, "name-party", { name: "Ana" });
    await flush(el);

    expect(api.setPartyName).toHaveBeenCalledWith("v1", "Ana", 4);
  });

  it("clears the count with null", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, "guests-party", { guestCount: null });
    await flush(el);

    expect(api.setPartyGuestCount).toHaveBeenCalledWith("v1", null, 3);
  });

  it("hands a refusal of the count back to the screen, beside the field, without a banner", async () => {
    const { el } = await mountApp({
      setPartyGuestCount: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "guestCount" }),
    });
    const order = await openPartyTable(el);

    emit(order, "guests-party", { guestCount: 4 });
    await flush(el);

    expect(tableOrder(el)!.guestsRefusal).toEqual({
      value: "4",
      message: t("seat.guest_count_invalid"),
    });
    expect(banner(el)).toBeNull();
  });

  it("says another refusal on the banner, not beside the field", async () => {
    const { el } = await mountApp({
      setPartyGuestCount: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "name" }),
    });
    const order = await openPartyTable(el);

    emit(order, "guests-party", { guestCount: 4 });
    await flush(el);

    expect(tableOrder(el)!.guestsRefusal).toBeNull();
    expect(banner(el)).not.toBeNull();
  });

  it("does not hand a refused count to the next table opened", async () => {
    const { el } = await mountApp({
      setPartyGuestCount: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "guestCount" }),
    });
    const order = await openPartyTable(el);
    emit(order, "guests-party", { guestCount: 4 });
    await flush(el);

    emit(tableOrder(el)!, "back-to-floor");
    await discardUnsavedLeave(el);
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    expect(tableOrder(el)!.guestsRefusal).toBeNull();
  });

  it("drops a refusal of the count that arrives after the waiter has opened another party's table", async () => {
    let refuse!: (reason: unknown) => void;
    const { el } = await mountApp({
      setPartyGuestCount: vi.fn(
        () =>
          new Promise<never>((_resolve, reject) => {
            refuse = reject;
          }),
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "guests-party", { guestCount: 4 });
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    refuse({ code: "management.request_invalid", field: "guestCount" });
    await flush(el);

    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(tableOrder(el)!.guestsRefusal).toBeNull();
    expect(tableOrder(el)!.shadowRoot!.querySelector("till-party-guests-dialog")).toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("hands a refusal of the count to the order card on a handheld", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phone }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
      setPartyGuestCount: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "guestCount" }),
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    emit(shell(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const card = () =>
      tabGrid(el)!.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;

    emit(card(), "guests-party", { guestCount: 4 });
    await flush(el);

    expect(api.setPartyGuestCount).toHaveBeenCalledWith("v1", 4, 3);
    expect(card().guestsRefusal).toEqual({ value: "4", message: t("seat.guest_count_invalid") });
    expect(card().shadowRoot!.querySelector("till-party-guests-dialog")).not.toBeNull();
  });
});

describe("till-app: a table action's answer once the waiter has opened another party", () => {
  const table9Seated = seated(
    { id: "t9", label: "9" },
    { id: "v9", revision: 1, openingBillId: "wo-9", tableIds: ["t9"] },
  );
  const bill7: PartyBill = { ...tabBill, workingOrderId: "wo-7", partyId: "v7" };

  it.each([
    {
      action: "Move guests to a seated table",
      method: "moveGuests",
      event: "move-guests",
      detail: { toTableId: "t9" },
      answer: { partyId: "v9", billIds: ["wo-9"] },
    },
    {
      action: "Join a seated table",
      method: "joinTables",
      event: "join-tables",
      detail: { tableId: "t9" },
      answer: { partyId: "v1", billIds: ["wo-4"] },
    },
    {
      action: "Move dishes to a new bill",
      method: "moveDishes",
      event: "move-dishes",
      detail: { lineIds: ["line-1"], toBillId: null },
      answer: { billId: "wo-check" },
    },
    {
      action: "Finish table",
      method: "finishTable",
      event: "finish-table",
      detail: {},
      answer: { state: "closed" },
    },
  ])("$action: an answer arriving late leaves the other party's screen as it is", async (c) => {
    const { call, answer } = held();
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9Seated]),
      getPartyBills: vi.fn((partyId: string) =>
        Promise.resolve(partyId === "v7" ? [bill7] : [tabBill, checkBill]),
      ),
      [c.method]: call,
    });
    const order = await openPartyTable(el);
    emit(order, c.event, c.detail);
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");

    answer.settle(c.answer);
    await flush(el);

    expect(call).toHaveBeenCalledOnce();
    expect(tableOrder(el)?.party?.id).toBe("v7");
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(tableOrder(el)!.bills).toEqual([bill7]);
    expect(banner(el)).toBeNull();
  });

  it("a refusal of Finish for a bill still unpaid, arriving late, offers no payment on the other party", async () => {
    const { call, answer } = held();
    const { el } = await mountApp({ finishTable: call });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    answer.refuse({ code: "party.bill_outstanding" });
    await flush(el);

    expect(call).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(tableOrder(el)!.finishRefused).toBe(false);
    expect(banner(el)).toBeNull();
  });

  it("a refusal of Finish for a bill still holding money, arriving late, says nothing on the other party", async () => {
    const { call, answer } = held();
    const { el } = await mountApp({ finishTable: call });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);

    answer.refuse({ code: "bill.payments_received", status: 409, workingOrderId: "wo-9" });
    await flush(el);

    expect(call).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(banner(el)).toBeNull();
  });

  it.each([
    {
      read: "the floor",
      answer: { partyId: "v9", billIds: ["wo-9"] },
      holds: (method: string, partyId?: string) => method === "getTablesState" && !partyId,
    },
    {
      read: "the bills it opens one of",
      answer: { partyId: "v9", billIds: ["wo-9"] },
      holds: (method: string, partyId?: string) => method === "getPartyBills" && partyId === "v9",
    },
    {
      read: "the bills read with the lines",
      answer: { partyId: "v9", billIds: ["wo-9", "wo-4", "wo-check"] },
      holds: (method: string, partyId?: string) => method === "getPartyBills" && partyId === "v9",
    },
  ])(
    "Move guests: $read, read after the answer and answering once the waiter has opened another party, changes nothing",
    async (c) => {
      let holding = false;
      let release: () => void = () => undefined;
      /** Once `holding`, the first read `c.holds` picks waits for `release`. */
      function answer<T>(method: string, value: () => T, partyId?: string): Promise<T> {
        if (!holding || !c.holds(method, partyId)) return Promise.resolve(value());
        holding = false;
        return new Promise<T>((resolve) => (release = () => resolve(value())));
      }
      let moved = false;
      const { el } = await mountApp({
        getTablesState: vi.fn(() =>
          answer("getTablesState", () =>
            moved ? [table7, table9Seated] : [table4, table7, table9Seated],
          ),
        ),
        getPartyBills: vi.fn((partyId: string) =>
          answer(
            "getPartyBills",
            () => (partyId === "v7" ? [bill7] : [tabBill, checkBill]),
            partyId,
          ),
        ),
        moveGuests: vi.fn(async () => {
          moved = true;
          holding = true;
          return c.answer;
        }),
      });
      const order = await openPartyTable(el);
      emit(order, "move-guests", { toTableId: "t9" });
      await flush(el);
      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el);
      expect(tableOrder(el)!.orderId).toBe("wo-7");

      release();
      await flush(el);

      expect(tableOrder(el)!.party?.id).toBe("v7");
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(banner(el)).toBeNull();
    },
  );

  it("Move guests answering after the waiter came back to the same party still follows the guests, keeping the bill on screen", async () => {
    const { call, answer } = held();
    let moved = false;
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table9Seated]),
      getPartyBills: billsOnceJoinedByAna(() => moved, "v9"),
      listDrafts: draftsOnceJoinedByAna(() => moved, "v9"),
      moveGuests: call,
    });
    const order = await openPartyTable(el);
    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    moved = true;
    answer.settle({ partyId: "v9", billIds: ["wo-9", "wo-4", "wo-check"] });
    await flush(el);

    expect(tableOrder(el)!.party?.id).toBe("v9");
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("Join a seated table: an answer arriving after the waiter opened that table leaves it as opened, saying nothing about the bills", async () => {
    const { call, answer } = held();
    const bill9: PartyBill = { ...tabBill, workingOrderId: "wo-9", partyId: "v9" };
    const joinedAtFour = seated({}, { revision: 4, tableIds: ["t4", "t9"] });
    const joinedAtNine = seated({ id: "t9", label: "9" }, { revision: 4, tableIds: ["t4", "t9"] });
    let joined = false;
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        joined ? [joinedAtFour, table7, joinedAtNine] : [table4, table7, table9Seated],
      ),
      getPartyBills: vi.fn((partyId: string) =>
        Promise.resolve(partyId === "v9" ? [bill9] : [tabBill, checkBill]),
      ),
      joinTables: call,
    });
    const order = await openPartyTable(el);
    emit(order, "join-tables", { tableId: "t9" });
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-9");

    joined = true;
    answer.settle({ partyId: "v1", billIds: ["wo-4"] });
    await flush(el);

    expect(call).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.party?.id).toBe("v9");
    expect(tableOrder(el)!.orderId).toBe("wo-9");
    expect(tableOrder(el)!.bills).toEqual([bill9]);
    expect(banner(el)).toBeNull();
  });

  it("Move guests into another party, with the floor unreadable after the answer, keeps the bill on screen and says nothing about the bills", async () => {
    let moved = false;
    const { el } = await mountApp({
      getTablesState: vi.fn(async () => {
        if (moved) throw new TypeError("Failed to fetch");
        return [table4, table7, table9];
      }),
      moveGuests: vi.fn(async () => {
        moved = true;
        return { partyId: "v7", billIds: ["wo-7", "wo-4", "wo-check"] };
      }),
    });
    const order = await openPartyTable(el);

    emit(order, "move-guests", { toTableId: "t7" });
    await flush(el);

    await expect(vi.mocked(api.getTablesState).mock.results.at(-1)!.value).rejects.toThrow();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(banner(el)).toBeNull();
  });

  it("Finish answering after the waiter logged out leaves the till locked", async () => {
    const { call, answer } = held();
    const { el } = await mountApp({ finishTable: call });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    emit(tableOrder(el)!, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    answer.settle({ state: "closed" });
    await flush(el);

    expect(call).toHaveBeenCalledOnce();
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads);
    expect(lock(el)).not.toBeNull();
  });

  it("Finish answering after the till moved to another server leaves the till locked", async () => {
    const { call, answer } = held();
    const data = new Map<string, string>();
    const router = new ServerRouter({
      origin: "https://box.deli.test",
      fetchImpl: vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }) as unknown as typeof fetch,
      storage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) },
    });
    setApi(stubApi({ finishTable: call }));
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    router.dispatchEvent(
      new CustomEvent("server-changed", {
        detail: { from: "https://box.deli.test", to: "https://cloud.deli.test" },
      }),
    );
    await flush(el);
    expect(lock(el)).not.toBeNull();
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    answer.settle({ state: "closed" });
    await flush(el);

    expect(call).toHaveBeenCalledOnce();
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads);
    expect(lock(el)).not.toBeNull();
  });

  const table9SeatedNew = seated(
    { id: "t9", label: "9" },
    { id: "v-new", revision: 0, openingBillId: "wo-new", tableIds: ["t9"], displayName: "9" },
  );

  async function signOutAndInAgain(el: TillApp): Promise<void> {
    emit(tableOrder(el)!, "logout");
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
  }

  it("Move guests answering while a free table is being seated leaves that table the one on screen", async () => {
    const moved = held();
    const seating = held();
    let seatedAtNine = false;
    const { el } = await mountApp({
      moveGuests: moved.call,
      seatTable: seating.call,
      getTablesState: vi.fn(async () => [table4, table7, seatedAtNine ? table9SeatedNew : table9]),
    });
    const order = await openPartyTable(el);
    emit(order, "move-guests", { toTableId: "t7" });
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    moved.answer.settle({ partyId: "v7", billIds: ["wo-7"] });
    await flush(el);
    seatedAtNine = true;
    seating.answer.settle({ partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 });
    await flush(el);

    expect(moved.call).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-new");
    await signOutAndInAgain(el);
    expect(tableOrder(el)?.orderId).toBe("wo-new");
  });

  it("Finish answering while a free table is being seated leaves that table the one on screen", async () => {
    const finished = held();
    const seating = held();
    let seatedAtNine = false;
    const { el } = await mountApp({
      finishTable: finished.call,
      seatTable: seating.call,
      getTablesState: vi.fn(async () => [table4, table7, seatedAtNine ? table9SeatedNew : table9]),
    });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    finished.answer.settle({ state: "closed" });
    await flush(el);
    seatedAtNine = true;
    seating.answer.settle({ partyId: "v-new", tabId: "wo-new", revision: 0, orderNumber: 12 });
    await flush(el);

    expect(finished.call).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("wo-new");
    await signOutAndInAgain(el);
    expect(tableOrder(el)?.orderId).toBe("wo-new");
  });

  it("Join answering after the waiter logged out reads nothing more", async () => {
    const { call, answer } = held();
    const { el } = await mountApp({ joinTables: call });
    const order = await openPartyTable(el);
    emit(order, "join-tables", { tableId: "t9" });
    await flush(el);
    emit(tableOrder(el)!, "logout");
    await flush(el);
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;

    answer.settle({ partyId: "v1", billIds: ["wo-4"] });
    await flush(el);

    expect(call).toHaveBeenCalledOnce();
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads);
    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads);
    expect(lock(el)).not.toBeNull();
  });

  it("Finish answering once a till is back on the floor reads the floor again", async () => {
    const { call, answer } = held();
    let finished = false;
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        finished ? [table(), table7, table9] : [table4, table7, table9],
      ),
      finishTable: call,
    });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);

    finished = true;
    answer.settle({ state: "closed" });
    await flush(el);

    expect(call).toHaveBeenCalledOnce();
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)!.tables).toEqual([table(), table7, table9]);
  });

  it("Split a table: the party's bills, read after the answer and answering once the waiter has opened another party, leave that party's bill on screen", async () => {
    const atTwo = seated({}, { tableIds: ["t4", "t5"] });
    const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });
    const remaining: PartyBill = { ...tabBill, workingOrderId: "remaining-a" };
    let split = false;
    let heldRead = false;
    let release: () => void = () => undefined;
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        split
          ? [seated({}, { revision: 4, openingBillId: null, tableIds: ["t4"] }), table7]
          : [atTwo, table5, table7],
      ),
      getPartyBills: vi.fn((partyId: string) => {
        if (partyId === "v7") return Promise.resolve([bill7]);
        if (!split) return Promise.resolve([tabBill, checkBill]);
        heldRead = true;
        return new Promise<PartyBill[]>((resolve) => (release = () => resolve([remaining])));
      }),
      splitTable: vi.fn(async () => {
        split = true;
        return { partyId: "v-split", billIds: ["wo-check"] };
      }),
    });
    const order = await openPartyTable(el);
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    emit(tableOrder(el)!, "split-table", {
      tableId: "t5",
      selection: oneBill("wo-check"),
      guestCounts: { staying: null, leaving: null },
    });
    await flush(el);
    expect(heldRead).toBe(true);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");

    release();
    await flush(el);

    expect(tableOrder(el)!.party?.id).toBe("v7");
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(tableOrder(el)!.bills).toEqual([bill7]);
  });
});

describe("till-app: opening a seated table", () => {
  it("opens the bill the floor names", async () => {
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([seated({}, { openingBillId: "wo-check" }), table9]),
    });

    const order = await openPartyTable(el);

    expect(order.orderId).toBe("wo-check");
  });

  it("opens the first unpaid bill when the floor names no bill and Bill 1 is paid", async () => {
    const paid: PartyBill = {
      ...tabBill,
      workingOrderId: "wo-paid",
      status: "settled",
      outstanding: "0.00",
    };
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([seated({}, { openingBillId: null }), table9]),
      getPartyBills: vi.fn().mockResolvedValue([paid, checkBill]),
    });

    const order = await openPartyTable(el);

    expect(order.orderId).toBe("wo-check");
    expect(api.getTabLines).toHaveBeenCalledWith("wo-check");
  });

  it("opens the bill the floor names, the highest-numbered, when every bill of the party is paid", async () => {
    const first: PartyBill = {
      ...tabBill,
      workingOrderId: "wo-1",
      status: "settled",
      outstanding: "0.00",
    };
    const last: PartyBill = {
      ...tabBill,
      workingOrderId: "wo-2",
      billNumber: 2,
      status: "settled",
      outstanding: "0.00",
    };
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([seated({}, { openingBillId: "wo-2" }), table9]),
      getPartyBills: vi.fn().mockResolvedValue([first, last]),
    });

    const order = await openPartyTable(el);

    expect(order.orderId).toBe("wo-2");
  });

  it("opens the lowest-numbered bill, with nothing said, when the floor names none and every bill is paid", async () => {
    const paidBill = (workingOrderId: string, billNumber: number): PartyBill => ({
      ...tabBill,
      workingOrderId,
      billNumber,
      status: "settled",
      outstanding: "0.00",
    });
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([seated({}, { openingBillId: null }), table9]),
      getPartyBills: vi.fn().mockResolvedValue([paidBill("wo-1", 1), paidBill("wo-2", 2)]),
    });

    const order = await openPartyTable(el);

    expect(order.orderId).toBe("wo-1");
    expect(order.shadowRoot!.querySelector("[data-bill-gone]")).toBeNull();
  });
});

describe("till-app: a table needing clearing", () => {
  it("marks that one table cleared and re-reads the floor", async () => {
    const { el } = await mountApp();
    const screen = await toFloor(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;

    emit(screen, "mark-cleared", { tableId: "t4" });
    await flush(el);

    expect(api.markTableCleared).toHaveBeenCalledExactlyOnceWith("t4");
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
  });
});

describe("till-app: every table move sends the party revision it last read", () => {
  it.each([
    [
      "move-guests",
      { toTableId: "t9" },
      "moveGuests",
      [
        "v1",
        "t9",
        {
          expectedPartyRevision: 3,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        },
      ],
    ],
    [
      "join-tables",
      { tableId: "t9" },
      "joinTables",
      [
        "v1",
        "t9",
        {
          expectedPartyRevision: 3,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        },
      ],
    ],
  ] as const)("%s", async (type, detail, method, args) => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, type, detail);
    await flush(el);

    expect(
      (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method],
    ).toHaveBeenCalledWith(...args);
  });

  it.each([
    [
      "merge-bills",
      { fromBillId: "wo-check" },
      "mergeBills",
      [
        "wo-4",
        "wo-check",
        {
          expectedPartyRevision: 3,
          partyId: "v1",
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        },
      ],
    ],
    [
      "move-dishes",
      { lineIds: ["line-1"], toBillId: "wo-check" },
      "moveDishes",
      [
        "wo-4",
        ["line-1"],
        "wo-check",
        {
          expectedPartyRevision: 3,
          partyId: "v1",
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        },
      ],
    ],
    [
      "move-dishes",
      { lineIds: ["line-1"], toBillId: null },
      "moveDishes",
      [
        "wo-4",
        ["line-1"],
        null,
        {
          expectedPartyRevision: 3,
          partyId: "v1",
          expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
        },
      ],
    ],
  ] as const)("%s %j sends the party revision it last read", async (type, detail, method, args) => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, type, detail);
    await flush(el);

    expect(
      (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method],
    ).toHaveBeenCalledWith(...args);
  });

  it("sends no move of dishes that carries no dishes", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, "move-dishes", { lineIds: [], toBillId: "wo-check" });
    await flush(el);

    expect(api.moveDishes).not.toHaveBeenCalled();
    expect(banner(el)).toBeNull();
  });

  it("asks before moving dishes off a bill over €3,000 to a new bill and cancel sends no move", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...tabBill, total: "3500.00", outstanding: "3500.00" }, checkBill]),
    });
    const order = await openPartyTable(el);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-confirm-different-people]");
    expect(dialog?.textContent).toContain(differentPeopleText("3000.00"));
    expect(api.moveDishes).not.toHaveBeenCalled();

    dialog!.querySelector<HTMLElement>("[data-cancel]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
    expect(api.moveDishes).not.toHaveBeenCalled();
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("moves dishes off a large bill to a new bill after staff confirm different people", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...tabBill, total: "3500.00", outstanding: "3500.00" }, checkBill]),
    });
    const order = await openPartyTable(el);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    expect(api.moveDishes).not.toHaveBeenCalled();

    el.shadowRoot!.querySelector<HTMLElement>(
      "[data-confirm-different-people] [data-confirm]",
    )!.click();
    await flush(el);

    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], null, {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
    });
    expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
  });

  it("moves dishes off a bill at €3,000 to a new bill without asking for different people", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...tabBill, total: "3000.00", outstanding: "3000.00" }, checkBill]),
    });
    const order = await openPartyTable(el);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], null, {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
    });
  });

  it("asks before moving dishes off a bill over the server's limit to a new bill, naming it", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, simplifiedInvoiceLimit: "3.00" }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...tabBill, total: "3.01", outstanding: "3.01" }, checkBill]),
    });
    const order = await openPartyTable(el);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-confirm-different-people]");
    expect(dialog?.textContent).toContain(formatMoney("3.00", currentLocale()));
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it("moves dishes off a bill of any size to a new bill without asking for a server that sends no limit", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, simplifiedInvoiceLimit: null }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...tabBill, total: "3500.00", outstanding: "3500.00" }, checkBill]),
    });
    const order = await openPartyTable(el);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], null, {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
    });
  });

  it("does not move dishes to a new bill when the bill total could not be read", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockRejectedValue(new Error("offline")),
    });
    const order = await openPartyTable(el);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    expect(api.moveDishes).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(t("table.reread_failed"));
  });

  it("sends a large bill's dishes to another bill only after staff confirm different people", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...tabBill, total: "3500.00", outstanding: "3500.00" }, checkBill]),
    });
    const order = await openPartyTable(el);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "wo-check" });
    await flush(el);

    const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-confirm-different-people]");
    expect(dialog).not.toBeNull();
    expect(api.moveDishes).not.toHaveBeenCalled();

    dialog!.querySelector<HTMLElement>("[data-confirm]")!.click();
    await flush(el);
    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], "wo-check", {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
    expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
  });

  it("leaves an unpaid split-off bill listed when the waiter leaves it and comes back, and merges nothing (decision 8)", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn(async (partyId: string) =>
        partyId === "v7" || partyId === "v9"
          ? [{ ...tabBill, partyId, workingOrderId: partyId === "v7" ? "wo-7" : "wo-9" }]
          : [tabBill, checkBill],
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");

    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const reopened = tableOrder(el)!;
    await flush(el);

    const listed = [
      ...reopened.shadowRoot!.querySelectorAll<HTMLElement>(
        "[data-bill-switcher] [data-switch-bill]",
      ),
    ].map((row) => row.dataset.switchBill);
    expect(listed).toContain(checkBill.workingOrderId);
    expect(api.mergeBills).not.toHaveBeenCalled();
    // Only the move that made the bill: nothing is moved back.
    expect(api.moveDishes).toHaveBeenCalledOnce();
  });

  it("moves a party whose tab has been paid, from the paid tab", async () => {
    drafts.bills.add("wo-paid");
    const paid = seated(
      { hasOpenTab: false, tabLineCount: undefined, tabTotal: undefined },
      { outstanding: "0.00", openingBillId: null },
    );
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([paid, table9]),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          { ...tabBill, workingOrderId: "wo-paid", status: "settled", outstanding: "0.00" },
        ]),
    });
    const order = await openPartyTable(el);
    expect(api.seatTable).not.toHaveBeenCalled();
    expect(order.orderId).toBe("wo-paid");

    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);

    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 3,
      otherPartyId: null,
      expectedEdits: [{ billId: "wo-paid", editorVersion: 0, draftId: null, draftRevision: null }],
    });
    expect(banner(el)).toBeNull();
  });
});

describe("till-app: another device changed the table first", () => {
  const moved = seated(
    {},
    { revision: 5, tableIds: ["t4", "t5"], billCount: 2, outstanding: "50.00" },
  );
  const table5 = seated({ id: "t5", label: "5" }, { revision: 5, tableIds: ["t4", "t5"] });

  it("reloads, says what changed, and sends the new revision only when the person acts again", async () => {
    const moveGuests = vi
      .fn()
      .mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1", revision: 5 })
      .mockResolvedValue({ partyId: "v1", billIds: ["wo-4"] });
    const { other, getTablesState } = floorThat([table4, table9], [moved, table5, table9]);
    const { el } = await mountApp({ moveGuests, getTablesState });
    const order = await openPartyTable(el);
    other.acted = true;
    const billReads = vi.mocked(api.getPartyBills).mock.calls.length;
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;

    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);

    expect(moveGuests).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.party).toEqual(moved.party);
    expect(api.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
    const text = banner(el)!.textContent!;
    expect(text).toContain(t("party.changed").replace("{table}", "4"));
    expect(text).toContain(t("party.changed_tables").replace("{tables}", "4 and 5"));
    expect(text).not.toContain("Check it and try again.");

    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(moveGuests).toHaveBeenLastCalledWith("v1", "t9", {
      expectedPartyRevision: 5,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
  });

  it("names the bills and what is left to pay when those are what changed", async () => {
    const split = seated({}, { revision: 5, billCount: 2, outstanding: "44.00" });
    const reads = floorThat([table4], [split]);
    const { el } = await mountApp({
      moveDishes: vi
        .fn()
        .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 5 }),
      getTablesState: reads.getTablesState,
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);

    expect(banner(el)!.textContent).toContain(
      t("party.changed_bills").replace("{amount}", formatMoney("44.00", "en")),
    );
  });

  it("says the party has left the table when it is no longer there", async () => {
    const reads = floorThat([table4], [table()]);
    const { el } = await mountApp({
      finishTable: vi
        .fn()
        .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 5 }),
      getTablesState: reads.getTablesState,
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "finish-table", {});
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("party.changed_gone"));
  });

  it("says something else changed when its tables and bills read the same", async () => {
    const reads = floorThat([table4], [seated({}, { revision: 5 })]);
    const { el } = await mountApp({
      joinTables: vi
        .fn()
        .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 5 }),
      getTablesState: reads.getTablesState,
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "join-tables", { tableId: "t9" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("party.changed_other"));
  });

  it("names the other table when it is the other party that changed", async () => {
    const reads = floorThat(
      [table4, table7],
      [
        table4,
        seated(
          { id: "t7", label: "7" },
          { id: "v7", revision: 10, openingBillId: "wo-7", tableIds: ["t7"] },
        ),
      ],
    );
    const { el } = await mountApp({
      moveDishes: vi
        .fn()
        .mockRejectedValue({ code: "party.out_of_date", partyId: "v7", revision: 10 }),
      getTablesState: reads.getTablesState,
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "wo-check" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "7"));
  });

  it.each([
    ["table.needs_clearing", "move-guests", { toTableId: "t9" }, "moveGuests"],
    ["table.needs_clearing", "join-tables", { tableId: "t9" }, "joinTables"],
    ["party.not_open", "move-dishes", { lineIds: ["line-1"], toBillId: null }, "moveDishes"],
  ] as const)("shows %s in its own words after %s", async (code, type, detail, method) => {
    const { el } = await mountApp({ [method]: vi.fn().mockRejectedValue({ code }) });
    const order = await openPartyTable(el);

    emit(order, type, detail);
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage(code));
  });
});

describe("till-app: leaving a finished party", () => {
  it("keeps the finished party's lines and bills off the screen when their read answers late", async () => {
    let answerLines!: (tab: unknown) => void;
    let answerBills!: (bills: PartyBill[]) => void;
    const { el } = await mountApp(onTablet());
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    vi.mocked(api.getTabLines).mockImplementationOnce(
      () => new Promise((resolve) => (answerLines = resolve as (tab: unknown) => void)),
    );
    vi.mocked(api.getPartyBills).mockImplementationOnce(
      () => new Promise((resolve) => (answerBills = resolve)),
    );
    emit(embeddedOrderCard(el)!, "join-tables", { tableId: "t9" });
    await flush(el);

    emit(embeddedOrderCard(el)!, "finish-table", {});
    await flush(el);
    answerLines({ lines: [tabLine], revision: 0 });
    answerBills([tabBill, checkBill]);
    await flush(el);

    vi.mocked(api.getTablesState).mockResolvedValue([{ ...table4, party: null }]);
    openTestTable(el, "t-free");
    await flush(el);
    expect(api.finishTable).toHaveBeenCalledOnce();
    expect(embeddedOrderCard(el)!.lines).toEqual([]);
    expect(embeddedOrderCard(el)!.bills).toEqual([]);
  });
});
