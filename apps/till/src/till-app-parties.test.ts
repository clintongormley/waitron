import { discardUnsavedLeave } from "../test/bill-pay-app.js";
import { NFC_EQUIPMENT } from "../test/equipment-nfc.js";
import type { TillNoticeStrip } from "./widgets/notice-strip.js";
import { liveReadFixture } from "../test/live-connection.js";
import { openTestTable, waitForTableExit } from "../test/open-test-table.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import {
  openDraftLine,
  showView,
  shownView,
} from "./screens/till-table-order-screen.test-helpers.js";
import {
  billChoiceText,
  openPartyMenu,
  openTableMenu,
  switchToBill,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { withCurrentKitchenStamps } from "../test/kitchen-stamps.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import { page, userEvent } from "vitest/browser";
import type { WtCombobox, WtDialog, WtRowActions } from "@waitron/ui";
import { actionSheetPart, chooseOption, slidIn } from "@waitron/ui/src/test-helpers.js";
import {
  cancelReason,
  cancelThroughSheet,
  cleanupWidgets,
  actionButtons,
  expectActionsSideBySide,
  expectNoA11yViolations,
  mountWidget,
  pageAt,
  panelBackButton,
  pickerCancel,
  resetPage,
  usePhoneFont,
  type DraftServer,
} from "./widgets/test-helpers.js";
import { SUBMIT_RETRY_PAUSE_MS, TillApp } from "./till-app.js";
import { ServerRouter } from "./api/server-router.js";
import { formatMoney, grossOf } from "@waitron/shared";
import { currentLocale, differentPeopleText, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { es } from "./i18n/strings.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import type { TillUnpaidDepartureDialog } from "./widgets/unpaid-departure-dialog.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import { billLabel } from "./state/bill-state.js";
import { WorkingOrderStore } from "./state/working-order.js";
import { DRAFT_SAVE_DELAY_MS, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import type { TillApi } from "./api/client.js";
import type { FloorZone, TableState, PartyBill } from "./api/floor-api.js";
import type { CurrentOrders, OrderGroup, PrintProblem, TabLine } from "./api/kitchen-api.js";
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
  newPartyBill,
  tabLine,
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
  tabGrid,
  floor,
  tableOrder,
  banner,
  toFloor,
  openPartyTable,
  closingEdits,
  held,
  setApi,
} from "../test/party-app-fixture.js";
import {
  openSentDetails,
  openSentRow,
  sentServeButton,
  serveSentRow,
  undoServedCount,
} from "../test/open-sent-row.js";
import { chooseApprover } from "./widgets/approval-step.test-helpers.js";
import { countButton, countShown } from "./widgets/count-row.test-helpers.js";

const NO_BILLS = { wholeBillIds: [], loose: [] };
const oneBill = (billId: string) => ({ wholeBillIds: [billId], loose: [] });
/** A bills read in which only the newly seated party has a bill. */
const onlyNewPartyBills = () =>
  vi.fn(async (partyId: string) => (partyId === "v-new" ? [newPartyBill] : []));

/** The drafts read of {@link stubApi}, except that once `joined()` the party `into` (Luis's v7 by
 * default) also holds Ana's two bills, as it does after her guests move onto its table. */
function draftsOnceJoinedByAna(joined: () => boolean, into: "v7" | "v9" = "v7") {
  return vi.fn(async (partyId: string) => {
    const snapshot = await drafts.listDrafts(partyId);
    const base = partyId === "v7" ? "wo-7" : partyId === "v9" ? "wo-9" : null;
    const own =
      base === null ? null : partyId === into && joined() ? [base, "wo-4", "wo-check"] : [base];
    return own === null
      ? snapshot
      : { ...snapshot, billEdits: snapshot.billEdits.filter((edit) => own.includes(edit.billId)) };
  });
}

/** The bills read of {@link stubApi}, except that once `joined()` the party `into` also holds
 * Ana's two bills, numbered after its own, as the server lists them after her guests move there. */
function billsOnceJoinedByAna(joined: () => boolean, into: "v7" | "v9") {
  return vi.fn(async (partyId: string) => {
    if (partyId !== "v7" && partyId !== "v9") return [tabBill, checkBill];
    const own: PartyBill = {
      ...tabBill,
      partyId,
      workingOrderId: partyId === "v7" ? "wo-7" : "wo-9",
    };
    return partyId === into && joined()
      ? [own, { ...tabBill, partyId, billNumber: 2 }, { ...checkBill, partyId, billNumber: 3 }]
      : [own];
  });
}

type SubmitArgs = Parameters<DraftServer["apply"]>;
/** A draft submission the server takes, answering `value` about the groups it placed. */
const answering = (value: object) =>
  vi.fn(async (...args: SubmitArgs) => ({ ...drafts.apply(...args), ...value }));

/** The signed-in person's draft on the open table. */
const partyDraft = (order: TillTableOrderScreen) =>
  order.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!.store;

function idleActivity() {
  return {
    configure: vi.fn(),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

const signOutIdle = (activity: ReturnType<typeof idleActivity>) =>
  (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
const updateBar = (el: TillApp) => el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]");

const cancelAnswer = (party: { id: string; revision: number } | null) => ({
  revision: party?.revision ?? 1,
});

/** Cancels `lineId` of the open order through its dialog. */
const cancelLine = (el: TillApp, order: TillTableOrderScreen, lineId = order.lines[0]!.id) =>
  cancelThroughSheet(el, order, lineId, () => flush(el));

/** How long a cancel that gets no answer is given to be sent again until it gives up. The resends
 * wait real time, which a loaded machine stretches past a fixed sleep; the poll returns once the
 * message shows. */
const GIVE_UP_MS = 10_000;

/** Waits for the message a cancel that got no answer leaves once its resends give up. */
const untilUnconfirmed = (el: TillApp) =>
  expect
    .poll(() => banner(el)?.textContent ?? "", { timeout: GIVE_UP_MS })
    .toContain(t("adjust.unconfirmed"));
async function heldGroupsList(el: TillApp) {
  const order = tableOrder(el)!;
  await showView(order, "order", { ifShown: true });
  await flush(el);
  const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  const groups = [...order.groups].sort((a, b) => a.position - b.position);
  expect(
    [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-held-group]")].map(
      (group) => group.dataset.heldGroup,
    ),
  ).toEqual(groups.filter((group) => group.state === "held").map((group) => group.id));
  const dish = (row: Element) =>
    `${row.querySelector(".product-name")!.textContent!.trim()} ×${row.querySelector(".row-qty")!.textContent!.trim()}`;
  return groups.map((group) => {
    const held = panel.shadowRoot!.querySelector(`[data-held-group="${group.id}"]`);
    if (order.currentOrders !== null) expect(held !== null).toBe(group.state === "held");
    return {
      state: group.state,
      summary: group.summary,
      lines:
        held !== null
          ? [...held.querySelectorAll("[data-held-line], [data-companion]")].map(dish)
          : group.lineIds.map((id) => {
              const row = panel.shadowRoot!.querySelector(
                `[data-${group.state === "held" ? "held" : "fired"}-line="${id}"]`,
              );
              expect(row, `Sent dish ${id}`).not.toBeNull();
              return dish(row!);
            }),
    };
  });
}

describe("till-app: seating a party", () => {
  it("taps a free table, takes a guest count of 3 and opens the new party's tab", async () => {
    const seatedTable9 = seated(
      { id: "t9", label: "9", tabLineCount: 0, tabTotal: "0.00" },
      { id: "v-new", revision: 0, openingBillId: "wo-new", outstanding: "0.00", tableIds: ["t9"] },
    );
    const getTablesState = vi
      .fn()
      .mockResolvedValueOnce([table4, table7, table9])
      .mockResolvedValue([table4, table7, seatedTable9]);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, "take-orders"],
      }),
      getTablesState,
      getPartyBills: onlyNewPartyBills(),
    });
    const screen = await toFloor(el);

    screen.shadowRoot!.querySelector<HTMLElement>('[data-table="t9"]')!.click();
    await flush(el);
    const dialog = screen.shadowRoot!.querySelector("till-seat-dialog")!;
    await dialog.updateComplete;
    await userEvent.click(dialog.renderRoot.querySelector<HTMLElement>('[data-count="3"]')!);
    await userEvent.click(dialog.renderRoot.querySelector<HTMLElement>("[data-seat-confirm]")!);
    await flush(el, 5);

    expect(api.seatTable).toHaveBeenCalledWith("t9", 3);
    const order = tableOrder(el)!;
    expect(order.orderId).toBe("wo-new");
    expect(order.party).toEqual(seatedTable9.party);
    expect(api.getPartyBills).toHaveBeenCalledWith("v-new");
  });

  it("sends the party name once and opens the returned party with its menu visible", async () => {
    drafts.bills.add("wo-new");
    const previous = { width: innerWidth, height: innerHeight };
    await page.viewport(390, 844);
    try {
      const seatTable = vi.fn().mockResolvedValue({
        partyId: "v-new",
        tabId: "wo-new",
        revision: 0,
        orderNumber: 12,
        name: "Ana",
      });
      const { el } = await mountApp({
        seatTable,
        getPartyBills: onlyNewPartyBills(),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        getTablesState: vi
          .fn()
          .mockResolvedValueOnce([table4, table7, table9])
          .mockRejectedValue(new TypeError("Failed to fetch")),
      });
      const screen = await toFloor(el);

      emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: 3, name: "Ana" });
      await flush(el, 5);

      expect(seatTable.mock.calls).toEqual([["t9", 3, { name: "Ana" }]]);
      const order = tableOrder(el)!;
      expect(order.orderId).toBe("wo-new");
      expect(order.party).toMatchObject({ name: "Ana", displayName: "Ana" });
      await expect.poll(() => shownView(order)).toBe("menu");
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  });

  it("seats the booking after closed-zone confirmation and keeps its note off the order", async ({
    onTestFinished,
  }) => {
    const previous = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(previous.width, previous.height));
    await page.viewport(390, 844);
    drafts.bills.add("wo-new");
    const booking = {
      id: "booked-9",
      time: "21:30",
      name: "Garcia",
      partySize: 4,
      note: "Birthday cake",
    };
    const getSeatBooking = vi.fn().mockResolvedValue(booking);
    const seatBooking = vi
      .fn()
      .mockRejectedValueOnce({
        code: "service_zone.closed",
        status: 409,
        zoneId: "z1",
        closedZoneName: "Terrace",
        closesAt: "22:00",
      })
      .mockResolvedValue({
        partyId: "v-new",
        tabId: "wo-new",
        revision: 0,
        orderNumber: 12,
        name: "Garcia",
        guestCount: 4,
      });
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      getSeatBooking,
      seatBooking,
      getPartyBills: onlyNewPartyBills(),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      getTablesState: vi
        .fn()
        .mockResolvedValueOnce([table4, table7, table9])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const screen = await toFloor(el);
    expect(getSeatBooking).not.toHaveBeenCalled();
    screen.shadowRoot!.querySelector<HTMLElement>('[data-table="t9"]')!.click();
    await flush(el);
    expect(getSeatBooking).toHaveBeenCalledWith("t9");
    await userEvent.click(page.getByRole("button", { name: "Garcia has arrived · seat 4" }));
    const modal = () => el.shadowRoot!.querySelector("till-late-send-dialog");
    await expect
      .poll(() => modal()?.shadowRoot?.querySelector("wt-dialog")?.heading)
      .toBe("Terrace closed at 22:00");
    await userEvent.click(modal()!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!);
    await flush(el, 5);
    expect(seatBooking.mock.calls).toEqual([
      ["t9", "booked-9"],
      ["t9", "booked-9", { closedZoneId: "z1" }],
    ]);
    const order = tableOrder(el)!;
    expect(order.party).toMatchObject({
      name: "Garcia",
      guestCount: 4,
      kitchenNote: { note: null },
    });
    expect(JSON.stringify(order.party)).not.toContain("Birthday cake");
    await expect.poll(() => shownView(order)).toBe("menu");
  });

  it("discards a booking read that returns after the seating screen was closed", async () => {
    const booking = { id: "booked-9", time: "21:30", name: "Garcia", partySize: 4, note: null };
    let answer!: (result: typeof booking) => void;
    const getSeatBooking = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      )
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      getSeatBooking,
    });
    const screen = await toFloor(el);
    const open = () => screen.shadowRoot!.querySelector<HTMLElement>('[data-table="t9"]')!.click();
    open();
    await flush(el);
    expect(getSeatBooking).toHaveBeenCalledTimes(1);
    const dialog = screen.shadowRoot!.querySelector("till-seat-dialog")!;
    await dialog.updateComplete;
    const tile = dialog.renderRoot.querySelector<HTMLElement>('[data-count="6"]');
    expect(tile?.checkVisibility() ?? false).toBe(false);
    await expect
      .poll(() => dialog.renderRoot.querySelector("wt-placeholder")?.checkVisibility())
      .toBe(true);
    await userEvent.click(panelBackButton(dialog.renderRoot.querySelector("wt-top-bar")!));
    await expect.poll(() => screen.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
    open();
    await flush(el);
    answer(booking);
    await flush(el);
    expect(getSeatBooking).toHaveBeenCalledTimes(2);
    const reopened = screen.shadowRoot!.querySelector("till-seat-dialog")!;
    expect(reopened.renderRoot.querySelector("wt-card")).toBeNull();
    const walkIn = reopened.renderRoot.querySelector<HTMLElement>('[data-count="3"]')!;
    expect(walkIn.checkVisibility()).toBe(true);
    await userEvent.click(walkIn);
    expect(reopened.renderRoot.querySelector("[data-seat-confirm]")?.hasAttribute("disabled")).toBe(
      false,
    );
  });

  it("leaves a closed-zone table free on Escape and seats it only after confirmation", async () => {
    const closed = {
      code: "service_zone.closed",
      status: 409,
      zoneId: "z1",
      closedZoneName: "Terrace",
      closesAt: "22:00",
    };
    const seatTable = vi
      .fn()
      .mockRejectedValueOnce(closed)
      .mockRejectedValueOnce(closed)
      .mockResolvedValueOnce({ partyId: "v-new", tabId: "wo-new", revision: 1, orderNumber: 12 });
    const { el } = await mountApp({ seatTable, getPartyBills: onlyNewPartyBills() });
    const modal = () => el.shadowRoot!.querySelector("till-late-send-dialog");
    const seat = async (name?: string) => {
      emit(floor(el)!, "open-table", { tableId: "t9", seated: false, guestCount: 3, name });
      await vi.waitFor(() =>
        expect(modal()?.shadowRoot?.querySelector("wt-dialog")?.heading).toBe(
          "Terrace closed at 22:00",
        ),
      );
    };
    await toFloor(el);

    await seat();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(modal()).toBeNull());
    await flush(el);
    expect(seatTable.mock.calls).toEqual([["t9", 3]]);
    expect(tableOrder(el)).toBeNull();

    await seat("Ana");
    await userEvent.click(modal()!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!);

    await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-new"));
    expect(seatTable.mock.calls).toEqual([
      ["t9", 3],
      ["t9", 3, { name: "Ana" }],
      ["t9", 3, { name: "Ana", closedZoneId: "z1" }],
    ]);
  });

  it("acts on the party the seat answered with when the floor cannot be read after seating", async () => {
    drafts.bills.add("wo-new");
    const getTablesState = vi
      .fn()
      .mockResolvedValueOnce([table4, table7, table9])
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      getTablesState,
      getPartyBills: onlyNewPartyBills(),
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
    });
    const screen = await toFloor(el);

    emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    const order = tableOrder(el)!;
    expect(order.orderId).toBe("wo-new");
    expect(api.getPartyBills).toHaveBeenCalledWith("v-new");

    emit(order, "finish-table", {});
    await flush(el);
    const newBillEdit = {
      billId: "wo-new",
      editorVersion: 0,
      draftId: null,
      draftRevision: null,
    };
    expect(api.finishTable).toHaveBeenCalledWith("v-new", 0, [newBillEdit]);

    emit(tableOrder(el)!, "join-tables", { tableId: "t4" });
    await flush(el);
    expect(api.joinTables).toHaveBeenCalledWith("v-new", "t4", {
      expectedPartyRevision: 0,
      otherPartyId: null,
      expectedEdits: [newBillEdit],
    });
  });

  it("seats a party at two tables when the floor asks for both", async () => {
    const seatAtTables = vi
      .fn()
      .mockResolvedValue({ partyId: "v-new", tabId: "wo-new", revision: 1, orderNumber: 12 });
    const getTablesState = vi
      .fn()
      .mockResolvedValueOnce([table4, table9, table({ id: "t10", label: "10" })])
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      seatAtTables,
      getTablesState,
      getPartyBills: onlyNewPartyBills(),
    });
    const screen = await toFloor(el);

    emit(screen, "open-table", {
      tableId: "t9",
      seated: false,
      guestCount: 2,
      withTableIds: ["t10"],
    });
    await flush(el);

    expect(seatAtTables).toHaveBeenCalledWith("t9", 2, ["t10"]);
    expect(api.seatTable).not.toHaveBeenCalled();
    expect(tableOrder(el)!.party!.tableIds).toEqual(["t9", "t10"]);
  });

  it("holds every table of a merge it seats", async () => {
    const today = (joinId: string | null) => ({
      placement: { x: 0, y: 0, width: 8, height: 8, shape: "rect" as const, rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId,
      joinSeats: joinId === null ? null : 8,
      zoneRevision: 0,
    });
    const getTablesState = vi
      .fn()
      .mockResolvedValueOnce([
        table({ id: "t9", label: "9", today: today("j1") }),
        table({ id: "t10", label: "10", today: today(null) }),
        table({ id: "t11", label: "11", today: today("j1") }),
      ])
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ getTablesState, getPartyBills: onlyNewPartyBills() });
    const screen = await toFloor(el);

    emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    expect(api.seatTable).toHaveBeenCalledWith("t9", 2);
    expect(tableOrder(el)!.party!.tableIds).toEqual(["t9", "t11"]);
  });

  it.each([
    ["a table renamed for today by its name", { name: "Window" }, "Window"],
    [
      "a table in a group named for today by the group's name",
      { joinId: "j1", joinName: "García birthday" },
      "García birthday",
    ],
  ])("names %s until the floor is read again", async (_name, names, shown) => {
    const today = {
      placement: { x: 0, y: 0, width: 8, height: 8, shape: "rect" as const, rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
      ...names,
    };
    const getTablesState = vi
      .fn()
      .mockResolvedValueOnce([table({ id: "t9", label: "Counter 4", today })])
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ getTablesState, getPartyBills: onlyNewPartyBills() });
    const screen = await toFloor(el);

    emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);

    expect(tableOrder(el)!.party!.displayName).toBe(shown);
  });

  it("says the table needs clearing when seating it is refused for that, and re-reads the floor", async () => {
    const { el } = await mountApp({
      seatTable: vi.fn().mockRejectedValue({ code: "table.needs_clearing", tableId: "t9" }),
    });
    const screen = await toFloor(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;

    emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: null });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("table.needs_clearing"));
    expect(tableOrder(el)).toBeNull();
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
  });

  it("says the table needs moving when seating it is refused for that", async () => {
    const { el } = await mountApp({
      seatTable: vi.fn().mockRejectedValue({ code: "table.needs_moving", tableId: "t9" }),
    });
    const screen = await toFloor(el);

    emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: null });
    await flush(el);

    expect(banner(el)!.textContent).toBe("9 needs moving.");
    expect(tableOrder(el)).toBeNull();
  });

  it("retries the same guest move with the confirmed destination zone", async () => {
    const moveGuests = vi
      .fn()
      .mockRejectedValueOnce({
        code: "service_zone.closed",
        status: 409,
        zoneId: "z2",
        closedZoneName: "Terrace",
        closesAt: "22:00",
      })
      .mockResolvedValueOnce({ partyId: "v1", billIds: ["wo-4"] });
    const { el } = await mountApp({ moveGuests });
    const order = await openPartyTable(el);

    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);
    const modal = el.shadowRoot!.querySelector("till-late-send-dialog");
    expect(modal?.shadowRoot?.querySelector("wt-dialog")?.heading).toBe("Terrace closed at 22:00");
    expect(moveGuests).toHaveBeenCalledOnce();

    await userEvent.click(modal!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!);
    await vi.waitFor(() => expect(moveGuests).toHaveBeenCalledTimes(2));
    const [party, table, revisions] = moveGuests.mock.calls[0]!;
    expect(moveGuests.mock.calls[1]).toEqual([party, table, { ...revisions, closedZoneId: "z2" }]);
  });

  it("names the table that needs moving by today's name when moving guests to it is refused", async () => {
    const today = {
      placement: { x: 0, y: 0, width: 2, height: 2, shape: "round" as const, rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
      needsMoving: true,
      name: "Ventana",
    };
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([table4, table7, table({ id: "t9", label: "9", today })]),
      moveGuests: vi.fn().mockRejectedValue({ code: "table.needs_moving", tableId: "t9" }),
    });
    const order = await openPartyTable(el);

    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);

    expect(banner(el)!.textContent).toBe("Ventana needs moving.");
  });

  it("says the code's words when the table a needs-moving refusal names is not on the floor read", async () => {
    const { el } = await mountApp({
      moveBill: vi.fn().mockRejectedValue({ code: "table.needs_moving", tableId: "t99" }),
    });
    const order = await openPartyTable(el);

    emit(order, "move-bill", { to: { counter: true } });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("table.needs_moving"));
  });

  it("says why when another device seated the table first, and re-reads the floor", async () => {
    const { el } = await mountApp({
      seatTable: vi.fn().mockRejectedValue({ code: "tab.already_open" }),
    });
    const screen = await toFloor(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;

    emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: null });
    await flush(el);

    expect(api.seatTable).toHaveBeenCalledWith("t9", null);
    expect(banner(el)!.textContent).toContain(codeMessage("tab.already_open"));
    expect(tableOrder(el)).toBeNull();
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
  });
});

/** What the bill on screen's switcher row says it owes, and the table's still-to-pay in the foot. */
function figures(el: TillApp) {
  const screen = tableOrder(el)!.shadowRoot!;
  const bill = screen.querySelector('[data-switch-bill="wo-4"]');
  return {
    toPay: bill ? billChoiceText(bill, "value") : undefined,
    stillToPay: screen.querySelector("[data-party-outstanding]")?.textContent,
  };
}

/** {@link figures} as they read for these amounts. */
function figuresOf(total: string, stillToPay: string) {
  return {
    toPay: formatMoney(total, "en"),
    stillToPay: formatMoney(stillToPay, "en"),
  };
}

describe("till-app: the party's bills and Finish table", () => {
  it("gives the table screen the party and every bill it has", async () => {
    const { el } = await mountApp();

    const order = await openPartyTable(el);

    expect(api.getPartyBills).toHaveBeenCalledWith("v1");
    expect(order.party).toEqual(table4.party);
    expect(order.bills).toEqual([tabBill, checkBill]);
  });

  it("gives the table screen the floor's zones, which decide the free tables its lists offer", async () => {
    const bar: FloorZone = { ...zone, id: "z2", name: "Barra", serviceMode: "prepay" };
    const { el } = await mountApp({ listZones: vi.fn().mockResolvedValue([zone, bar]) });

    const order = await openPartyTable(el);

    expect(order.zones).toEqual([zone, bar]);
  });

  it("finishes the table at the revision it read and goes back to the floor", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;

    emit(order, "finish-table", {});
    await flush(el);

    expect(api.finishTable).toHaveBeenCalledWith("v1", 3, closingEdits);
    expect(tableOrder(el)).toBeNull();
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
  });

  it("shows the refusal when a bill is unpaid, and Take payment opens that bill to charge", async () => {
    const { el } = await mountApp({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
    });
    const order = await openPartyTable(el);

    emit(order, "finish-table", {});
    await flush(el);
    expect(tableOrder(el)!.finishRefused).toBe(true);

    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(tableOrder(el)!.finishRefused).toBe(false);
    expect(api.getTabLines).toHaveBeenLastCalledWith("wo-check");

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "30.00" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledWith(
      [],
      { method: "cash", amount: "30.00" },
      "wo-check",
      undefined,
      undefined,
      undefined,
      undefined,
      { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      "eat_in",
      null,
    );
  });

  it("says a bill owing nothing still holds money when Finish is refused for it, in its own words", async () => {
    const { el } = await mountApp({
      finishTable: vi.fn().mockRejectedValue({
        code: "bill.payments_received",
        status: 409,
        workingOrderId: "wo-check",
      }),
    });
    const order = await openPartyTable(el);
    const holding = { ...checkBill, total: "0.00", outstanding: "0.00", hasPayments: true };
    vi.mocked(api.getPartyBills).mockResolvedValue([tabBill, holding]);
    const billReads = vi.mocked(api.getPartyBills).mock.calls.length;

    emit(order, "finish-table", {});
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toContain("A bill on this table owes nothing but still holds money.");
    expect(text).not.toContain(codeMessage("bill.payments_received"));
    expect(tableOrder(el)!.finishRefused).toBe(false);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(api.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
    expect(tableOrder(el)!.bills).toEqual([tabBill, holding]);
  });

  it("shows the bill's new figures right after a dish is cancelled", async () => {
    const server = { voided: false };
    const cancelled = { ...tabBill, total: "9.00", outstanding: "9.00" };
    const { el } = await mountApp({
      cancelItem: vi.fn(async () => {
        server.voided = true;
        return cancelAnswer({ id: "v1", revision: 4 });
      }),
      getPartyBills: vi.fn(async () =>
        server.voided ? [cancelled, checkBill] : [tabBill, checkBill],
      ),
      getTablesState: vi.fn(async () =>
        server.voided
          ? [seated({ tabTotal: "9.00" }, { revision: 4, outstanding: "39.00" }), table7, table9]
          : [table4, table7, table9],
      ),
    });
    const order = await openPartyTable(el);
    await flush(el);
    expect(figures(el)).toEqual(figuresOf("14.00", "44.00"));

    await cancelLine(el, order);

    expect(figures(el)).toEqual(figuresOf("9.00", "39.00"));
  });

  it(
    "shows the new figures after a cancel that got no answer but reached the server",
    { timeout: 2 * GIVE_UP_MS },
    async () => {
      const server = { voided: false };
      const cancelled = { ...tabBill, total: "9.00", outstanding: "9.00" };
      const { el } = await mountApp({
        cancelItem: vi.fn(async () => {
          server.voided = true;
          throw new TypeError("Failed to fetch");
        }),
        getPartyBills: vi.fn(async () =>
          server.voided ? [cancelled, checkBill] : [tabBill, checkBill],
        ),
        getTablesState: vi.fn(async () =>
          server.voided
            ? [seated({ tabTotal: "9.00" }, { revision: 4, outstanding: "39.00" }), table7, table9]
            : [table4, table7, table9],
        ),
      });
      const order = await openPartyTable(el);
      await flush(el);

      await cancelLine(el, order);
      await untilUnconfirmed(el);
      await flush(el);

      expect(figures(el)).toEqual(figuresOf("9.00", "39.00"));
    },
  );

  it("a refused cancel stays in its dialog, saying why, and reads nothing again", async () => {
    const { el } = await mountApp({
      cancelItem: vi.fn().mockRejectedValue({ code: "adjustment.quantity_invalid" }),
    });
    const order = await openPartyTable(el);
    emit(order, "cancel-item", { lineId: order.lines[0]!.id });
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("till-cancel-sheet")!;
    expect(dialog).not.toBeNull();
    const billReads = vi.mocked(api.getPartyBills).mock.calls.length;
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;

    emit(dialog, "cancel-item-choice", {
      lineId: order.lines[0]!.id,
      quantity: "1",
      outcome: "remove_charge",
      consent: dialog.consent,
      reasonId: cancelReason.id,
    });
    await flush(el);
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.querySelector("wt-step-sheet")!.message).toBe(
      codeMessage("adjustment.quantity_invalid"),
    );
    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads);
    expect(api.getPartyBills).toHaveBeenCalledTimes(billReads);
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads);
  });

  it("says so when the floor cannot be read after a cancel, and still to pay follows the new bills", async () => {
    const server = { voided: false };
    const cancelled = { ...tabBill, total: "9.00", outstanding: "9.00" };
    const { el } = await mountApp({
      cancelItem: vi.fn(async () => {
        server.voided = true;
        return cancelAnswer({ id: "v1", revision: 4 });
      }),
      getPartyBills: vi.fn(async () =>
        server.voided ? [cancelled, checkBill] : [tabBill, checkBill],
      ),
      getTablesState: vi.fn(async () => {
        if (server.voided) throw new TypeError("Failed to fetch");
        return [table4, table7, table9];
      }),
    });
    const order = await openPartyTable(el);
    await flush(el);

    await cancelLine(el, order);

    expect(figures(el)).toEqual(figuresOf("9.00", "39.00"));
    expect(banner(el)!.textContent).toContain(t("table.reread_failed"));
  });

  it("says so when the bills cannot be read after a cancel", async () => {
    const server = { voided: false };
    const { el } = await mountApp({
      cancelItem: vi.fn(async () => {
        server.voided = true;
        return cancelAnswer({ id: "v1", revision: 4 });
      }),
      getPartyBills: vi.fn(async () => {
        if (server.voided) throw new TypeError("Failed to fetch");
        return [tabBill, checkBill];
      }),
    });
    const order = await openPartyTable(el);

    await cancelLine(el, order);

    expect(banner(el)!.textContent).toContain(t("table.reread_failed"));
  });

  /** A Change adding a priced extra (cheese at 1.50) to the tab's dish, as the server answers it. */
  const cheese = {
    lineNo: 1,
    lineName: "Hamburguesa",
    patch: { extras: [{ listId: "toppings", picks: [{ productId: "cheese", quantity: 1 }] }] },
    revision: 0,
  };

  /** The server's bills and floor for {@link cheese}: 14.00 on the tab, 44.00 to pay, until the
   * change lands, then 15.50 and 45.50. */
  function cheeseServer(updateOrderLine: () => Promise<unknown>) {
    const server = { changed: false };
    const withCheese = { ...tabBill, total: "15.50", outstanding: "15.50" };
    return {
      updateOrderLine: vi.fn(async () => {
        server.changed = true;
        return updateOrderLine();
      }),
      getPartyBills: vi.fn(async (partyId: string) =>
        partyId === "v7"
          ? [{ ...tabBill, partyId, workingOrderId: "wo-7" }]
          : server.changed
            ? [withCheese, checkBill]
            : [tabBill, checkBill],
      ),
      getTablesState: vi.fn(async () =>
        server.changed
          ? [seated({ tabTotal: "15.50" }, { revision: 4, outstanding: "45.50" }), table7, table9]
          : [table4, table7, table9],
      ),
    };
  }

  it("shows the bill's new figures right after a Change adds a priced extra", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
    );
    const order = await openPartyTable(el);
    await flush(el);
    expect(figures(el)).toEqual(figuresOf("14.00", "44.00"));

    emit(order, "change-line", cheese);
    await flush(el);

    expect(figures(el)).toEqual(figuresOf("15.50", "45.50"));
  });

  it("shows the new figures after a Change that got no answer but reached the server", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const order = await openPartyTable(el);
    await flush(el);

    emit(order, "change-line", cheese);
    await flush(el);

    expect(figures(el)).toEqual(figuresOf("15.50", "45.50"));
  });

  it("says so when the floor cannot be read after a Change, and still to pay follows the new bills", async () => {
    const server = cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } }));
    let changed = false;
    const { el } = await mountApp({
      ...server,
      updateOrderLine: vi.fn(async () => {
        changed = true;
        return server.updateOrderLine();
      }),
      getTablesState: vi.fn(async () => {
        if (changed) throw new TypeError("Failed to fetch");
        return [table4, table7, table9];
      }),
    });
    const order = await openPartyTable(el);
    await flush(el);

    emit(order, "change-line", cheese);
    await flush(el);

    expect(figures(el)).toEqual(figuresOf("15.50", "45.50"));
    expect(banner(el)!.textContent).toContain(t("table.reread_failed"));
  });

  it("a Change that got no answer, with the floor unread, keeps saying it got no answer", async () => {
    const { el } = await mountApp({
      updateOrderLine: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      getTablesState: vi
        .fn()
        .mockResolvedValueOnce([table4, table7, table9])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);

    emit(order, "change-line", cheese);
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("table.error"));
    expect(banner(el)!.textContent).not.toContain(t("table.reread_failed"));
  });

  it.each(["en", "es"] as const)(
    "a refused merge names the picked bill that received a payment (%s)",
    async (locale) => {
      setLocale(locale);
      try {
        const { el } = await mountApp({
          mergeBills: vi
            .fn()
            .mockRejectedValue({ code: "bill.payments_received", workingOrderId: "wo-check" }),
        });
        const order = await openPartyTable(el);

        emit(order, "merge-bills", { fromBillId: "wo-check" });
        await flush(el);

        expect(tableOrder(el)!.orderId).toBe("wo-4");
        expect(banner(el)!.textContent).toContain(t("floor.unsent_bill").replace("{n}", "2"));
        expect(banner(el)!.textContent).toContain(codeMessage("bill.payments_received"));
      } finally {
        setLocale("en");
      }
    },
  );

  it("a refused Change reads the order's lines again and nothing else", async () => {
    const { el } = await mountApp({
      updateOrderLine: vi.fn().mockRejectedValue({ code: "tab.line_not_found" }),
    });
    const order = await openPartyTable(el);
    const billReads = vi.mocked(api.getPartyBills).mock.calls.length;
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;

    emit(order, "change-line", cheese);
    await flush(el);

    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
    expect(api.getPartyBills).toHaveBeenCalledTimes(billReads);
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads);
  });

  it("a Change's bills answering after another table opened leave that table's bills alone and say nothing", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
    );
    const order = await openPartyTable(el);
    let answer!: (bills: PartyBill[]) => void;
    vi.mocked(api.getPartyBills).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    emit(order, "change-line", cheese);
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    const other = [
      { ...tabBill, workingOrderId: "wo-7", partyId: "v7", total: "70.00", outstanding: "70.00" },
    ];
    vi.mocked(api.getPartyBills).mockResolvedValue(other);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    expect(tableOrder(el)!.bills).toEqual(other);
    expect(banner(el)).toBeNull();

    answer([{ ...tabBill, total: "15.50", outstanding: "15.50" }, checkBill]);
    await flush(el);

    expect(tableOrder(el)!.bills).toEqual(other);
    expect(banner(el)).toBeNull();
  });

  it("a slow line read after an earlier Change does not put back the older still to pay", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
    );
    const order = await openPartyTable(el);
    await flush(el);
    vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));
    let answerLines!: (lines: Awaited<ReturnType<TillApi["getTabLines"]>>) => void;
    vi.mocked(api.getTabLines).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerLines = resolve;
        }),
    );
    emit(order, "change-line", cheese);
    await flush(el);
    expect(tableOrder(el)!.bills[0]!.outstanding).toBe("15.50");
    vi.mocked(api.getPartyBills).mockResolvedValue([
      { ...tabBill, total: "18.50", outstanding: "18.50" },
      checkBill,
    ]);
    emit(tableOrder(el)!, "change-line", { ...cheese, revision: 1 });
    await flush(el);
    expect(figures(el)).toEqual(figuresOf("18.50", "48.50"));

    answerLines({ lines: [tabLine], revision: 1, receiptTradingName: null });
    await flush(el);

    expect(figures(el)).toEqual(figuresOf("18.50", "48.50"));
  });

  it("a Change's floor read failing after another table opened reads nothing more and says nothing", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
    );
    const order = await openPartyTable(el);
    let rejectFloor!: (error: unknown) => void;
    vi.mocked(api.getTablesState).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFloor = reject;
        }),
    );
    emit(order, "change-line", cheese);
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;

    rejectFloor(new TypeError("Failed to fetch"));
    await flush(el);

    expect(banner(el)).toBeNull();
    expect(api.getPartyBills).toHaveBeenCalledTimes(reads);
  });

  it("a Change's floor read failing once the waiter is back on the floor says nothing", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
    );
    const order = await openPartyTable(el);
    let rejectFloor!: (error: unknown) => void;
    vi.mocked(api.getTablesState).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFloor = reject;
        }),
    );
    emit(order, "change-line", cheese);
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    expect(floor(el)).not.toBeNull();

    rejectFloor(new TypeError("Failed to fetch"));
    await flush(el);

    expect(banner(el)).toBeNull();
  });

  it("an earlier Change's floor read failing after a later Change's re-read has finished changes nothing", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
    );
    const order = await openPartyTable(el);
    await flush(el);
    let rejectFloor!: (error: unknown) => void;
    vi.mocked(api.getTablesState).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFloor = reject;
        }),
    );
    emit(order, "change-line", cheese);
    await flush(el);
    emit(tableOrder(el)!, "change-line", { ...cheese, revision: 1 });
    await flush(el);
    expect(figures(el)).toEqual(figuresOf("15.50", "45.50"));
    expect(banner(el)).toBeNull();
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;

    rejectFloor(new TypeError("Failed to fetch"));
    await flush(el);

    expect(figures(el)).toEqual(figuresOf("15.50", "45.50"));
    expect(banner(el)).toBeNull();
    expect(api.getPartyBills).toHaveBeenCalledTimes(reads);
  });

  it("an earlier Change's bills answering while a later Change's re-read is under way say nothing", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
    );
    const order = await openPartyTable(el);
    await flush(el);
    vi.mocked(api.getTablesState).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    let answerBills!: (bills: PartyBill[]) => void;
    vi.mocked(api.getPartyBills).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerBills = resolve;
        }),
    );
    emit(order, "change-line", cheese);
    await flush(el);
    let answerFloor!: (tables: TableState[]) => void;
    vi.mocked(api.getTablesState).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerFloor = resolve;
        }),
    );
    emit(tableOrder(el)!, "change-line", { ...cheese, revision: 1 });
    await flush(el);

    answerBills([{ ...tabBill, total: "15.50", outstanding: "15.50" }, checkBill]);
    await flush(el);

    expect(banner(el)).toBeNull();
    answerFloor([
      seated({ tabTotal: "15.50" }, { revision: 4, outstanding: "45.50" }),
      table7,
      table9,
    ]);
    await flush(el);
    expect(figures(el)).toEqual(figuresOf("15.50", "45.50"));
    expect(banner(el)).toBeNull();
  });

  it("a Change's bills answering after a table move read the order again keep the move's still to pay", async () => {
    const { el } = await mountApp(
      cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
    );
    const order = await openPartyTable(el);
    await flush(el);
    vi.mocked(api.getTablesState).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    let answerBills!: (bills: PartyBill[]) => void;
    vi.mocked(api.getPartyBills).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerBills = resolve;
        }),
    );
    emit(order, "change-line", cheese);
    await flush(el);
    vi.mocked(api.getTablesState).mockResolvedValueOnce([
      table(),
      table7,
      seated(
        { id: "t9", label: "9", tabTotal: "18.50" },
        { revision: 5, outstanding: "48.50", tableIds: ["t9"] },
      ),
    ]);
    vi.mocked(api.getPartyBills).mockResolvedValue([
      { ...tabBill, total: "18.50", outstanding: "18.50" },
      checkBill,
    ]);
    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(figures(el)).toEqual(figuresOf("18.50", "48.50"));

    answerBills([{ ...tabBill, total: "15.50", outstanding: "15.50" }, checkBill]);
    await flush(el);

    expect(figures(el)).toEqual(figuresOf("18.50", "48.50"));
    expect(banner(el)!.textContent).toContain(t("table.reread_failed"));
  });

  it("says so when the floor cannot be read after a Change and a refused Finish reads the bills first", async () => {
    const { el } = await mountApp({
      ...cheeseServer(async () => ({ revision: 1, party: { id: "v1", revision: 4 } })),
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
    });
    const order = await openPartyTable(el);
    vi.mocked(api.getTablesState).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    let answerBills!: (bills: PartyBill[]) => void;
    vi.mocked(api.getPartyBills).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerBills = resolve;
        }),
    );
    emit(order, "change-line", cheese);
    await flush(el);
    emit(tableOrder(el)!, "finish-table", {});
    await flush(el);
    expect(tableOrder(el)!.finishRefused).toBe(true);

    answerBills([{ ...tabBill, total: "15.50", outstanding: "15.50" }, checkBill]);
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("table.reread_failed"));
  });

  it("a cancel answering once the waiter is back on the floor, with the floor unread, says nothing", async () => {
    let answerVoid!: (answer: ReturnType<typeof cancelAnswer>) => void;
    const { el } = await mountApp({
      cancelItem: vi.fn(
        () =>
          new Promise((resolve) => {
            answerVoid = resolve;
          }),
      ),
    });
    const order = await openPartyTable(el);
    await cancelLine(el, order);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    expect(floor(el)).not.toBeNull();
    vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

    answerVoid(cancelAnswer({ id: "v1", revision: 4 }));
    await flush(el);

    expect(banner(el)).toBeNull();
  });

  it("prints a copy of a paid bill's receipt", async () => {
    const { el } = await mountApp();
    const order = await openPartyTable(el);

    emit(order, "reprint-bill", { workingOrderId: "wo-old" });
    await flush(el);

    expect(api.reprint).toHaveBeenCalledWith("wo-old");
  });

  it("asks which language a paid bill's receipt copy prints in, starting on the one it was filed in", async () => {
    const paid: PartyBill = {
      ...tabBill,
      workingOrderId: "wo-old",
      status: "settled",
      outstanding: "0.00",
      receiptAvailable: true,
      receiptLanguage: "ca-ES",
    };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        invoiceLocale: "eu-ES",
        receiptLanguages: ["es-ES", "ca-ES", "gl-ES", "eu-ES"],
      }),
      getPartyBills: vi.fn().mockResolvedValue([paid, checkBill]),
    });
    const order = await openPartyTable(el);

    emit(order, "reprint-bill", { workingOrderId: "wo-old" });
    await flush(el);

    expect(api.reprint).not.toHaveBeenCalled();
    const dialog = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
    const radio = (language: string) =>
      dialog.shadowRoot!.querySelector<HTMLInputElement>(`input[value="${language}"]`)!;
    expect(radio("ca-ES").checked).toBe(true);
    radio("es-ES").click();
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-reprint-confirm]")!.click();
    await flush(el);

    expect(vi.mocked(api.reprint).mock.calls).toEqual([["wo-old", "es-ES"]]);
    expect(el.shadowRoot!.querySelector("till-reprint-language-dialog")).toBeNull();
  });

  it("starts a paid bill's receipt copy on the venue's language when the bill names none", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        invoiceLocale: "eu-ES",
        receiptLanguages: ["es-ES", "ca-ES", "gl-ES", "eu-ES"],
      }),
    });
    const order = await openPartyTable(el);

    emit(order, "reprint-bill", { workingOrderId: "wo-old" });
    await flush(el);

    const dialog = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
    expect(
      dialog.shadowRoot!.querySelector<HTMLInputElement>('input[value="eu-ES"]')!.checked,
    ).toBe(true);
  });

  it("offers a paid bill's own language for its copy, and starts on it, when it is not offered", async () => {
    const paid: PartyBill = {
      ...tabBill,
      workingOrderId: "wo-old",
      status: "settled",
      outstanding: "0.00",
      receiptAvailable: true,
      receiptLanguage: "en-GB",
    };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        invoiceLocale: "eu-ES",
        receiptLanguages: ["es-ES", "ca-ES", "gl-ES", "eu-ES"],
      }),
      getPartyBills: vi.fn().mockResolvedValue([paid, checkBill]),
    });
    const order = await openPartyTable(el);

    emit(order, "reprint-bill", { workingOrderId: "wo-old" });
    await flush(el);

    const dialog = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
    expect(
      [...dialog.shadowRoot!.querySelectorAll<HTMLInputElement>('input[name="language"]')].map(
        (input) => input.value,
      ),
    ).toEqual(["es-ES", "ca-ES", "gl-ES", "eu-ES", "en-GB"]);
    expect(
      dialog.shadowRoot!.querySelector<HTMLInputElement>('input[value="en-GB"]')!.checked,
    ).toBe(true);
  });

  it("prints a paid bill's receipt copy at once when there is one receipt language", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES"] }),
    });
    const order = await openPartyTable(el);

    emit(order, "reprint-bill", { workingOrderId: "wo-old" });
    await flush(el);

    expect(el.shadowRoot!.querySelector("till-reprint-language-dialog")).toBeNull();
    expect(vi.mocked(api.reprint).mock.calls).toEqual([["wo-old"]]);
  });

  it("says so when the receipt copy could not be printed", async () => {
    const { el } = await mountApp({
      reprint: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const order = await openPartyTable(el);

    emit(order, "reprint-bill", { workingOrderId: "wo-old" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("reprint.error"));
  });
});

const phone = "pos" as const;

describe("till-app: the party on a handheld", () => {
  const orderCard = (el: TillApp) =>
    tabGrid(el)?.shadowRoot?.querySelector<TillTableOrderScreen>("till-table-order-screen") ?? null;

  it("shows the party's bills on the order tab, and returns to the floor tab once finished", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phone }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    emit(shell(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);

    const card = orderCard(el)!;
    expect(card.party).toEqual(table4.party);
    expect(card.bills).toEqual([tabBill, checkBill]);

    emit(card, "finish-table", {});
    await flush(el);

    expect(api.finishTable).toHaveBeenCalledWith("v1", 3, closingEdits);
    expect((shell(el) as HTMLElement & { activeScreen?: string }).activeScreen).toBe("floor");
  });

  /** The server's side of D19: a command carrying any revision but the party's current one is
   * refused. */
  function currentRevisionOnly<R>(current: number, answer: R) {
    return vi.fn(async (...args: unknown[]) => {
      const sent = (args.at(-1) as { expectedPartyRevision?: number }).expectedPartyRevision;
      if (sent !== current) throw { code: "party.out_of_date", partyId: "v1", revision: current };
      return answer;
    });
  }

  it.each([
    ["move-dishes", { lineIds: ["line-1"], toBillId: null }, "moveDishes", { billId: "wo-check" }],
    ["join-tables", { tableId: "t9" }, "joinTables", { partyId: "v1", billIds: ["wo-4"] }],
  ] as const)(
    "refuses %s sent from an order read before a glance at the floor saw another device's change",
    async (type, detail, method, answer) => {
      const splitElsewhere = seated({}, { revision: 6, billCount: 2 });
      const reads = floorThat([table4, table9], [splitElsewhere, table9]);
      const command = currentRevisionOnly(6, answer);
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phone }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState: reads.getTablesState,
        [method]: command,
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(shell(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
      const billReads = vi.mocked(api.getPartyBills).mock.calls.length;

      reads.other.acted = true;
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(shell(el), "open-bar-table", { tableId: "t4", held: true });
      await flush(el);
      expect(api.getTabLines).toHaveBeenCalledTimes(lineReads);
      emit(orderCard(el)!, type, detail);
      await flush(el);

      expect(command).toHaveBeenCalledOnce();
      await expect(command.mock.results[0]!.value).rejects.toMatchObject({
        code: "party.out_of_date",
      });
      expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect(api.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
      expect(orderCard(el)!.party).toEqual(splitElsewhere.party);
      const text = banner(el)!.textContent!;
      expect(text).toContain(t("party.changed").replace("{table}", "4"));
      expect(text).toContain(
        t("party.changed_bills").replace("{amount}", formatMoney("44.00", "en")),
      );
    },
  );

  describe("a table action's answer once the waiter has gone to the floor tab", () => {
    const onPhone = () => ({
      smallScreen: true,
      getTill: vi.fn().mockResolvedValue(till),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
    });
    async function toFloorTab(el: TillApp): Promise<void> {
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
    }
    async function backToOrder(el: TillApp, tableId = "t4"): Promise<void> {
      emit(shell(el), "open-bar-table", { tableId, held: true });
      await flush(el);
    }
    async function openOnPhone(el: TillApp, tableId = "t4"): Promise<TillTableOrderScreen> {
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(shell(el), "open-table", { tableId, seated: true });
      await flush(el);
      return orderCard(el)!;
    }

    it("Finish clears the finished party from the order tab", async () => {
      const { call, answer } = held();
      const { el } = await mountApp({ ...onPhone(), finishTable: call });
      emit(await openOnPhone(el), "finish-table", {});
      await flush(el);
      await toFloorTab(el);

      answer.settle({ state: "closed" });
      await flush(el);
      await backToOrder(el);

      expect(call).toHaveBeenCalledWith("v1", 3, closingEdits);
      expect(orderCard(el)!.party).toBeNull();
      expect(orderCard(el)!.orderId).toBeUndefined();
    });

    it("Finish, with an open of another table under way that then fails, clears the finished party from the order tab", async () => {
      const { call, answer } = held();
      const offersRead = held();
      const { el } = await mountApp({
        ...onPhone(),
        finishTable: call,
        getTablesState: vi.fn().mockResolvedValue([table4, { ...table7, zoneId: "z2" }, table9]),
      });
      emit(await openOnPhone(el), "finish-table", {});
      await flush(el);
      await toFloorTab(el);
      vi.mocked(api.listZoneOffers).mockImplementation(offersRead.call as never);
      emit(shell(el), "open-table", { tableId: "t7", seated: true });
      await flush(el);

      answer.settle({ state: "closed" });
      await flush(el);
      offersRead.answer.refuse(new TypeError("Failed to fetch"));
      await flush(el);
      await backToOrder(el);

      expect(offersRead.call).toHaveBeenCalledOnce();
      expect(orderCard(el)!.party).toBeNull();
      expect(orderCard(el)!.orderId).toBeUndefined();
    });

    it("Finish answering after the waiter opens Station keeps Station open and clears the finished party", async () => {
      const { call, answer } = held();
      const { el } = await mountApp({
        ...onPhone(),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "d1",
          name: "Device",
          formFactor: "pos",
          kitchenScreens: [{ kind: "station", available: true, stations: [], zones: null }],
        }),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: "pos",
          capabilities: ["print-receipt", "show-station"],
        }),
        finishTable: call,
        smallScreen: true,
      });
      emit(await openOnPhone(el), "finish-table", {});
      await flush(el);
      await toFloorTab(el);
      emit(shell(el), "show-station");
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();

      answer.settle({ state: "closed" });
      await flush(el);

      expect(call).toHaveBeenCalledOnce();
      expect(el.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
      await backToOrder(el);
      expect(orderCard(el)!.party).toBeNull();
      expect(orderCard(el)!.orderId).toBeUndefined();
    });

    it("Move guests: back on the order tab, the screen has followed the guests into the other party, keeping the bill it showed, and the floor tab said nothing about the bills", async () => {
      const { call, answer } = held();
      const table9Seated = seated(
        { id: "t9", label: "9" },
        { id: "v9", revision: 1, openingBillId: "wo-9", tableIds: ["t9"] },
      );
      let moved = false;
      const { el } = await mountApp({
        ...onPhone(),
        getTablesState: vi.fn(async () =>
          moved ? [table(), table7, table9Seated] : [table4, table7, table9Seated],
        ),
        getPartyBills: billsOnceJoinedByAna(() => moved, "v9"),
        listDrafts: draftsOnceJoinedByAna(() => moved, "v9"),
        moveGuests: call,
      });
      emit(await openOnPhone(el), "move-guests", { toTableId: "t9" });
      await flush(el);
      await toFloorTab(el);

      moved = true;
      answer.settle({ partyId: "v9", billIds: ["wo-9", "wo-4", "wo-check"] });
      await flush(el);
      expect(banner(el)).toBeNull();
      await backToOrder(el, "t9");

      expect(call).toHaveBeenCalledOnce();
      expect(orderCard(el)!.party?.id).toBe("v9");
      expect(orderCard(el)!.orderId).toBe("wo-4");
      expect(banner(el)).toBeNull();
    });

    it("Join a seated table: the floor tab is read again and shows the tables joined, with nothing said about the bills there", async () => {
      const { call, answer } = held();
      const table9Seated = seated(
        { id: "t9", label: "9" },
        { id: "v9", revision: 1, openingBillId: "wo-9", tableIds: ["t9"] },
      );
      const joinedAtFour = seated({}, { revision: 4, tableIds: ["t4", "t9"] });
      const joinedAtNine = seated(
        { id: "t9", label: "9" },
        { revision: 4, tableIds: ["t4", "t9"] },
      );
      let joined = false;
      const { el } = await mountApp({
        ...onPhone(),
        getTablesState: vi.fn(async () =>
          joined ? [joinedAtFour, table7, joinedAtNine] : [table4, table7, table9Seated],
        ),
        joinTables: call,
      });
      emit(await openOnPhone(el), "join-tables", { tableId: "t9" });
      await flush(el);
      await toFloorTab(el);
      const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

      joined = true;
      answer.settle({ partyId: "v1", billIds: ["wo-4"] });
      await flush(el);

      expect(call).toHaveBeenCalledOnce();
      expect(vi.mocked(api.getTablesState).mock.calls.length).toBeGreaterThan(floorReads);
      expect(floor(el)!.tables).toEqual([joinedAtFour, table7, joinedAtNine]);
      expect(banner(el)).toBeNull();
    });

    it("Move dishes to a new bill: back on the order tab, the new bill is on screen", async () => {
      const { call, answer } = held();
      const { el } = await mountApp({ ...onPhone(), moveDishes: call });
      emit(await openOnPhone(el), "move-dishes", { lineIds: ["line-1"], toBillId: null });
      await flush(el);
      await toFloorTab(el);

      answer.settle({ billId: "wo-check" });
      await flush(el);
      await backToOrder(el);

      expect(call).toHaveBeenCalledOnce();
      expect(orderCard(el)!.orderId).toBe("wo-check");
    });

    it("Split a table taking the bill on screen: back on the order tab, a bill of this party is on screen, not the one that left", async () => {
      const atTwo = seated({}, { tableIds: ["t4", "t5"] });
      const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });
      const remaining: PartyBill = { ...tabBill, workingOrderId: "remaining-a" };
      let split = false;
      let heldRead = false;
      let release: () => void = () => undefined;
      const { el } = await mountApp({
        ...onPhone(),
        getTablesState: vi.fn(async () =>
          split
            ? [seated({}, { revision: 4, openingBillId: null, tableIds: ["t4"] }), table7]
            : [atTwo, table5, table7],
        ),
        getPartyBills: vi.fn(() => {
          if (!split) return Promise.resolve([tabBill, checkBill]);
          heldRead = true;
          return new Promise<PartyBill[]>((resolve) => (release = () => resolve([remaining])));
        }),
        splitTable: vi.fn(async () => {
          split = true;
          return { partyId: "v-split", billIds: ["wo-check"] };
        }),
      });
      emit(await openOnPhone(el), "move-dishes", { lineIds: ["line-1"], toBillId: null });
      await flush(el);
      expect(orderCard(el)!.orderId).toBe("wo-check");
      emit(orderCard(el)!, "split-table", {
        tableId: "t5",
        selection: oneBill("wo-check"),
        guestCounts: { staying: null, leaving: null },
      });
      await flush(el);
      expect(heldRead).toBe(true);
      await toFloorTab(el);

      release();
      await flush(el);
      await backToOrder(el);

      expect(api.splitTable).toHaveBeenCalledOnce();
      expect(orderCard(el)!.orderId).toBe("remaining-a");
    });
  });

  it.each([
    {
      window: "Name",
      method: "setPartyName",
      field: "name",
      event: "name-party",
      detail: { name: "Ana" },
      dialog: "till-party-name-dialog",
      cancel: "party-name-cancel",
    },
    {
      window: "Guests",
      method: "setPartyGuestCount",
      field: "guestCount",
      event: "guests-party",
      detail: { guestCount: 4 },
      dialog: "till-party-guests-dialog",
      cancel: "party-guests-cancel",
    },
    {
      window: "Name this bill",
      method: "setBillName",
      field: "name",
      event: "name-bill",
      detail: { billId: "wo-4", name: "Ana" },
      dialog: "till-bill-name-dialog",
      cancel: "bill-name-cancel",
    },
  ])(
    "does not reopen the $window window a refusal opened when a handheld comes back to its order card",
    async ({ method, field, event, detail, dialog, cancel }) => {
      const atTwo = seated({}, { tableIds: ["t4", "t5"] });
      const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });
      const { el } = await mountApp({
        getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7, table9]),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phone }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        [method]: vi.fn().mockRejectedValue({ code: "management.request_invalid", field }),
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
      emit(shell(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const card = () => orderCard(el);
      emit(card()!, event, detail);
      await flush(el);
      expect(card()!.shadowRoot!.querySelector(dialog)).not.toBeNull();
      card()!
        .shadowRoot!.querySelector(dialog)!
        .dispatchEvent(new CustomEvent(cancel, { bubbles: true, composed: true }));
      await flush(el);
      expect(card()!.shadowRoot!.querySelector(dialog)).toBeNull();

      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      expect(card()).toBeNull();
      openTestTable(el);
      await flush(el);

      expect(card()).not.toBeNull();
      expect(card()!.shadowRoot!.querySelector(dialog)).toBeNull();
    },
  );
});

/** The party's bills read left unanswered until the test settles it. */
interface LateBills {
  resolve: (bills: PartyBill[]) => void;
  reject: (error: unknown) => void;
}

describe("till-app: reads and refusals around the party", () => {
  it("shows no bills rather than stale ones when the party's bills cannot be read", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });

    const order = await openPartyTable(el);

    expect(order.bills).toEqual([]);
  });

  it.each([
    ["answers", (late: LateBills) => late.resolve([tabBill, checkBill])],
    ["fails", (late: LateBills) => late.reject(new TypeError("Failed to fetch"))],
  ] as const)(
    "keeps the next table's bills when the last table's bills read %s after them",
    async (_outcome, settle) => {
      const bill7: PartyBill = { ...tabBill, workingOrderId: "wo-7", partyId: "v7" };
      const late = {} as LateBills;
      let v1Reads = 0;
      const { el } = await mountApp({
        getPartyBills: vi.fn((partyId: string) => {
          if (partyId !== "v1") return Promise.resolve([bill7]);
          v1Reads++;
          if (v1Reads === 1) return Promise.resolve([tabBill, checkBill]);
          return new Promise<PartyBill[]>((resolve, reject) =>
            Object.assign(late, { resolve, reject }),
          );
        }),
      });
      const first = await openPartyTable(el);
      // The join reads the party's bills again, and that read is still unanswered when the waiter
      // goes to the next table.
      emit(first, "join-tables", { tableId: "t9" });
      await flush(el);
      expect(v1Reads).toBe(2);
      emit(tableOrder(el)!, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await flush(el);
      expect(tableOrder(el)!.bills).toEqual([bill7]);

      settle(late);
      await flush(el);

      expect(tableOrder(el)!.bills).toEqual([bill7]);
    },
  );

  it("offers no Finish command for a tab that belongs to no party", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([{ ...table4, party: null }]),
    });
    const order = await openPartyTable(el);

    emit(order, "finish-table", {});
    await flush(el);

    expect(api.getPartyBills).not.toHaveBeenCalled();
    expect(api.finishTable).not.toHaveBeenCalled();
  });

  it("says why Mark cleared was refused and re-reads the floor", async () => {
    const { el } = await mountApp({
      markTableCleared: vi.fn().mockRejectedValue({ code: "table.not_found", tableId: "t4" }),
    });
    const screen = await toFloor(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;

    emit(screen, "mark-cleared", { tableId: "t4" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("table.not_found"));
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
  });

  it("describes the open table's party when a stale refusal does not name one", async () => {
    const reads = floorThat(
      [table4],
      [seated({}, { revision: 5, tableIds: ["t4", "t9"] }), table9],
    );
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      moveGuests: vi.fn().mockRejectedValue({ code: "party.out_of_date" }),
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    expect(banner(el)!.textContent).toContain(
      t("party.changed_tables").replace("{tables}", "4 and 9"),
    );
  });

  it("names the party's tables by their names for today when a stale refusal describes it", async () => {
    const named = (name: string): TableState["today"] => ({
      placement: { x: 0, y: 0, width: 2, height: 2, shape: "rect", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 1,
      name,
    });
    const reads = floorThat(
      [seated({ today: named("Window") }), { ...table9, today: named("Arch") }],
      [
        seated({ today: named("Window") }, { revision: 5, tableIds: ["t4", "t9"] }),
        { ...table9, today: named("Arch") },
      ],
    );
    const { el } = await mountApp({
      getTablesState: reads.getTablesState,
      moveGuests: vi.fn().mockRejectedValue({ code: "party.out_of_date" }),
    });
    const order = await openPartyTable(el);
    reads.other.acted = true;

    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(
      "Another device changed Window, so it has been reloaded.",
    );
    expect(banner(el)!.textContent).toContain("The party is now at Window and Arch.");
  });

  it("says the table changed, in general words, when a stale refusal names a party the floor did not show", async () => {
    const { el } = await mountApp({
      moveGuests: vi
        .fn()
        .mockRejectedValue({ code: "party.out_of_date", partyId: "v-seated-since", revision: 0 }),
    });
    const order = await openPartyTable(el);

    emit(order, "move-guests", { toTableId: "t9" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("party.out_of_date"));
  });
});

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
          name: "Café",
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
            name: "Café",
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
      expect(banner(el)!.textContent).toContain(t("table.error"));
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
        expect(banner(el)!.textContent).toContain(t("table.error"));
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
            name: "Café",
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

const onTablet = () => ({
  smallScreen: true,
  getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
  getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "tb1", formFactor: "pos" }),
});
const embeddedOrderCard = (el: TillApp) =>
  tabGrid(el)?.shadowRoot?.querySelector<TillTableOrderScreen>("till-table-order-screen") ?? null;

/** The floor reads `before` until the test says the other device has acted, then `after`. */
function floorThat(before: TableState[], after: TableState[]) {
  const other = { acted: false };
  return { other, getTablesState: vi.fn(async () => (other.acted ? after : before)) };
}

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

describe("till-app: the order's groups", () => {
  const coffee: TillProduct = {
    id: "cafe",
    menuItemId: "menu-item-cafe",
    menuId: "cat-default",
    name: "Café",
    pricingUnit: "each",
    unitPrice: "1.50",
    category: null,
    allergens: null,
  };

  function groupOf(id: string, position: number, state: OrderGroup["state"]): OrderGroup {
    return {
      courseIds: [],
      id,
      position,
      displayNumber: position,
      numberPartyId: "v1",
      state,
      firedAt: state === "fired" ? "2026-09-27T10:00:00.000Z" : null,
      remindAt: null,
      lineIds: [],
      summary: "",
    };
  }

  /** The server's side of D19 for a fire: refused unless it carries the party's current revision,
   * which each fire moves on by one. */
  function chainedFire(start: number) {
    let current = start;
    return vi.fn(
      async (_partyId: string, _groupId: string, command: { expectedPartyRevision: number }) => {
        if (command.expectedPartyRevision !== current)
          throw { code: "party.out_of_date", partyId: "v1" };
        current += 1;
        return { revision: current };
      },
    );
  }

  const roundLines = [
    { menuItemId: "flan", quantity: "1" },
    { menuItemId: "pan", quantity: "2", courseId: "entrantes" },
  ];
  const roundDish = (menuItemId: string): TillProduct => ({
    id: menuItemId,
    menuItemId,
    menuId: "cat-default",
    name: menuItemId,
    pricingUnit: "each",
    unitPrice: "5.00",
    category: null,
    allergens: null,
  });

  /** Rings {@link roundLines} into the party's draft, as taps and a course pick would. */
  async function ringRound(el: TillApp, order: TillTableOrderScreen): Promise<void> {
    const draft = partyDraft(order);
    draft.addProduct(roundDish("flan"), "1");
    draft.addProduct(roundDish("pan"), "2");
    draft.setLineCourse(draft.lineCount - 1, "entrantes");
    await flush(el);
  }

  function roundDetail(
    order: TillTableOrderScreen,
    groups: { release: "fire" | "hold"; lineIndexes: number[] }[],
    count = roundLines.length,
  ) {
    const draft = partyDraft(order);
    return {
      lines: roundLines.slice(0, count),
      groups,
      store: draft,
      sent: draft.lines.slice(0, count),
    };
  }

  it("reads the party's groups with the order's lines and gives them to the screen", async () => {
    const groups = [groupOf("g1", 1, "held")];
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups, printProblems: [] }),
    });
    const order = await openPartyTable(el);
    expect(api.listGroups).toHaveBeenCalledWith("v1");
    expect(order.groups).toEqual(groups);
  });

  it("gives the party's groups to an order shown as a card too", async () => {
    const groups = [groupOf("g1", 1, "held")];
    const { el } = await mountApp({
      ...onTablet(),
      listGroups: vi.fn().mockResolvedValue({ revision: 3, groups, printProblems: [] }),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(embeddedOrderCard(el)!.groups).toEqual(groups);
  });

  it("sends a round to the party as its groups in one submission, with the revision the screen showed", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;

    await ringRound(el, order);
    emit(
      order,
      "submit-draft",
      roundDetail(order, [
        { release: "fire", lineIndexes: [1] },
        { release: "hold", lineIndexes: [0] },
      ]),
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).toHaveBeenCalledWith(
      "v1",
      "draft-1",
      {
        dining: "eat_in",
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        draftRevision: 1,
        expectedEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
        groups: [
          { release: "fire", lineIds: [expect.any(String)] },
          { release: "hold", lineIds: [expect.any(String)] },
        ],
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(drafts.sentGroups(vi.mocked(api.submitDraft).mock.calls[0]![2])).toEqual([
      { release: "fire", lines: [roundLines[1]] },
      { release: "hold", lines: [roundLines[0]] },
    ]);
    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
  });

  it("sends a round with the bill's own way, whatever the table's department says (A1522)", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
      getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, dining: "takeaway" }, checkBill]),
      zonePolicy: { dining: { policy: "eat_in", startsAs: "eat_in" } },
    });
    const order = await openPartyTable(el);

    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0] }]));
    await flush(el);

    expect(vi.mocked(api.submitDraft).mock.calls[0]![2].dining).toBe("takeaway");
  });

  it("sends each round under a submission id of its own", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    const groups = [{ release: "fire" as const, lineIndexes: [0, 1] }];
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, groups));
    await flush(el);
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, groups));
    await flush(el);
    const [first, second] = vi
      .mocked(api.submitDraft)
      .mock.calls.map((call) => call[2].submissionId);
    expect(first).not.toBe(second);
  });

  it("says so when the floor cannot be read after a Change and a sent round reads the bills first", async () => {
    const { el } = await mountApp({
      updateOrderLine: vi.fn().mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
      submitDraft: answering({ tabId: "wo-4", revision: 5, groups: [] }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    vi.mocked(api.getTablesState).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    let answerBills!: (bills: PartyBill[]) => void;
    vi.mocked(api.getPartyBills).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerBills = resolve;
        }),
    );
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Hamburguesa",
      patch: { extras: [{ listId: "toppings", picks: [{ productId: "cheese", quantity: 1 }] }] },
      revision: 0,
    });
    await flush(el);
    emit(tableOrder(el)!, "submit-draft", {
      ...roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0] }], 1),
      draft: { laterAddition: false },
    });
    await flush(el);
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)).not.toBeNull();

    answerBills([tabBill, checkBill]);
    await flush(el);

    expect(banner(el)!.textContent).toContain(t("table.reread_failed"));
  });

  it("refuses this bill's round after a refresh shows it presented, without sending to another open bill", async () => {
    let finish!: (value: unknown) => void;
    const { el } = await mountApp({
      updateOrderLine: vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
      submitDraft: answering({ tabId: "wo-4", revision: 6, groups: [] }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Vino",
      patch: { note: "note" },
      revision: 0,
    });
    await flush(el);
    vi.mocked(api.getTablesState).mockResolvedValue([seated({}, { revision: 5 }), table7, table9]);
    vi.mocked(api.getPartyBills).mockResolvedValue([{ ...tabBill, status: "placed" }, checkBill]);
    finish({ revision: 1, party: { id: "v1", revision: 4 } });
    await flush(el);
    expect(order.bills[0]!.status).toBe("placed");
    order.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!.click();
    await flush(el);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(order.orderId).toBe("wo-4");
    expect(partyDraft(order).lines.map((line) => [line.product.id, line.quantity])).toEqual([
      ["flan", "1"],
      ["pan", "2"],
    ]);
    expect(order.bills[1]!.workingOrderId).toBe("wo-check");
    expect(order.bills[1]!.status).toBe("open");
  });

  it("sends the revision the submission answered with on the party's next command", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]));
    await flush(el);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 4,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
  });

  it("follows the round onto the party's next tab after its tab was paid", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-next", revision: 5, groups: [] }),
      getPartyBills: vi.fn(async () =>
        vi.mocked(api.submitDraft).mock.calls.length === 0
          ? [tabBill, checkBill]
          : [
              { ...tabBill, status: "settled", outstanding: "0.00" },
              checkBill,
              {
                ...tabBill,
                workingOrderId: "wo-next",
                billNumber: 3,
                total: "0.00",
                outstanding: "0.00",
              },
            ],
      ),
    });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;

    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0] }], 1));
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-next");
    expect(api.getTabLines).toHaveBeenLastCalledWith("wo-next");
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
  });

  it("reloads the table and says so when another device changed the party first, keeping the round", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    const order = await openPartyTable(el);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
    const round = partyDraft(order);
    round.addProduct(coffee, "1");

    emit(order, "submit-draft", {
      lines: [{ menuItemId: "menu-item-cafe", quantity: "1" }],
      groups: [{ release: "fire", lineIndexes: [0] }],
      store: round,
      sent: round.lines,
    });
    await flush(el);

    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    expect(round.lineCount).toBe(1);
  });

  it("sends nothing, and says so, for an order with no party to put the round on", async () => {
    // As above: an order has no party only once its party has left the table.
    const reads = floorThat(
      [table4, table9],
      [table({ state: "open-tab", hasOpenTab: true }), table9],
    );
    const { el } = await mountApp({ getTablesState: reads.getTablesState });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    const detail = roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]);
    reads.other.acted = true;
    emit(order, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.party).toBeNull();
    emit(tableOrder(el)!, "submit-draft", detail);
    await flush(el);
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
  });

  it("takes the party's revision from the floor read after a round that got no answer", async () => {
    let landed = false;
    const { el } = await mountApp({
      getTablesState: vi.fn(async () => [
        landed ? seated({}, { revision: 4 }) : table4,
        table7,
        table9,
      ]),
      submitDraft: vi.fn(async () => {
        landed = true;
        throw new TypeError("offline");
      }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]));
    // The retries wait real time, which a loaded machine stretches past a fixed sleep; the poll
    // returns once the message shows.
    await expect
      .poll(() => banner(el)?.textContent ?? "", { timeout: 10_000 })
      .toContain(t("table.round_unconfirmed"));
    await flush(el);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 4,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
  });

  it("keeps another party's revision when a round's answer arrives after the screen opened its table", async () => {
    let answer: (value: { tabId: string; revision: number; groups: [] }) => void = () => {};
    const { el } = await mountApp({
      submitDraft: vi.fn(
        (...args: SubmitArgs) =>
          new Promise((resolve) => {
            answer = (value) => resolve({ ...drafts.apply(...args), ...value });
          }),
      ),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);
    emit(order, "submit-draft", roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]));
    await flush(el);
    emit(tableOrder(el)!, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-7");

    answer({ tabId: "wo-4", revision: 12, groups: [] });
    await flush(el);
    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v7", "t9", {
      expectedPartyRevision: 9,
      otherPartyId: null,
      expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
    });
  });

  it("sends the party's draft from a bill split off Bill 1, naming no bill unless one is chosen", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    const onCheck = tableOrder(el)!;
    await ringRound(el, onCheck);

    emit(onCheck, "submit-draft", roundDetail(onCheck, [{ release: "fire", lineIndexes: [0, 1] }]));
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(vi.mocked(api.submitDraft).mock.calls[0]![2]).not.toHaveProperty("billId");
    expect(banner(el)).toBeNull();
  });

  it("sends an order to the bill the waiter chose", async () => {
    const { el } = await mountApp({
      submitDraft: answering({ tabId: "wo-check", revision: 4, groups: [] }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);

    emit(order, "submit-draft", {
      ...roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]),
      billId: "wo-check",
    });
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledWith(
      "v1",
      expect.any(String),
      expect.objectContaining({ billId: "wo-check" }),
      { signal: expect.any(AbortSignal) },
    );
  });

  it("shows the chosen bill when a send to it got no answer", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);

    emit(order, "submit-draft", {
      ...roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]),
      billId: "wo-check",
    });
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(
      () => expect(banner(el)?.textContent).toContain(t("table.round_unconfirmed")),
      {
        timeout: 4000,
        interval: 50,
      },
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(banner(el)!.textContent).toContain(t("table.round_unconfirmed"));
    expect(tableOrder(el)!.orderId).toBe("wo-check");
  });

  it("keeps the party and the bill sent from on screen, not the older copy on the kept floor, when a send from another bill got no answer and the floor cannot be read", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);
    emit(order, "fire-group", { groupId: "g3" });
    await flush(el);
    expect(tableOrder(el)!.party?.revision).toBe(4);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));
    await ringRound(el, tableOrder(el)!);

    emit(
      tableOrder(el)!,
      "submit-draft",
      roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
    );
    // Two pauses between the three tries run on real time; wait for the message they end in.
    await vi.waitFor(
      () => expect(banner(el)?.textContent).toContain(t("table.round_unconfirmed")),
      {
        timeout: 4000,
        interval: 50,
      },
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect(tableOrder(el)!.party).toEqual({ ...table4.party, revision: 4 });
    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 4,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 1, draftId: "draft-1", draftRevision: 1 },
      ],
    });
  });

  it("takes the party from the floor read after a send from another bill landed on Bill 1, when the floor has it at a later revision", async () => {
    let landed = false;
    const later = seated({}, { revision: 6, name: "Ana" });
    const { el } = await mountApp({
      getTablesState: vi.fn(async () => [landed ? later : table4, table7, table9]),
      submitDraft: vi.fn(async (...args: SubmitArgs) => {
        landed = true;
        return { ...drafts.apply(...args), tabId: "wo-4", revision: 4, groups: [] };
      }),
    });
    const order = await openPartyTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await ringRound(el, tableOrder(el)!);

    emit(
      tableOrder(el)!,
      "submit-draft",
      roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
    );
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(tableOrder(el)!.party).toEqual(later.party);
  });

  it("shows a refusal of the chosen bill in its own words", async () => {
    const { el } = await mountApp({
      submitDraft: vi
        .fn()
        .mockRejectedValue({ code: "bill.presented", workingOrderId: "wo-check" }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);

    emit(order, "submit-draft", {
      ...roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]),
      billId: "wo-check",
    });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("bill.presented"));
  });

  it("shows a chosen bill merged away meanwhile in its own words", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "tab.not_open", tabId: "wo-check" }),
    });
    const order = await openPartyTable(el);
    await ringRound(el, order);

    emit(order, "submit-draft", {
      ...roundDetail(order, [{ release: "fire", lineIndexes: [0, 1] }]),
      billId: "wo-check",
    });
    await flush(el);

    const text = banner(el)!.textContent!;
    expect(text).toContain(codeMessage("tab.not_open"));
    expect(text).not.toContain(t("table.error"));
  });

  it("sends a round from a party just seated when the floor could not be read after seating", async () => {
    drafts.bills.add("wo-new");
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValueOnce([table4, table7, table9])
        .mockRejectedValue(new TypeError("Failed to fetch")),
      getPartyBills: onlyNewPartyBills(),
      submitDraft: answering({ tabId: "wo-new", revision: 1, groups: [] }),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t9", seated: false, guestCount: 2 });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-new");

    await ringRound(el, tableOrder(el)!);
    emit(
      tableOrder(el)!,
      "submit-draft",
      roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
    );
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledWith(
      "v-new",
      expect.any(String),
      expect.objectContaining({ expectedPartyRevision: 0 }),
      expect.anything(),
    );
    expect(banner(el)).toBeNull();
  });

  it("keeps the higher revision when two answers about the party arrive out of order", async () => {
    const answers: ((value: object) => void)[] = [];
    const later = () =>
      new Promise((resolve) => {
        answers.push(resolve);
      });
    const { el } = await mountApp({ cancelItem: vi.fn(later), updateOrderLine: vi.fn(later) });
    const order = await openPartyTable(el);
    await cancelLine(el, order);
    emit(order, "change-line", {
      lineNo: 2,
      lineName: "Vino",
      patch: { note: "sin hielo" },
      revision: 0,
    });
    await flush(el);
    expect(answers).toHaveLength(2);

    answers[1]!({ revision: 1, party: { id: "v1", revision: 5 } });
    await flush(el);
    answers[0]!(cancelAnswer({ id: "v1", revision: 4 }));
    await flush(el);

    emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
    await flush(el);
    expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
      expectedPartyRevision: 5,
      otherPartyId: null,
      expectedEdits: [
        { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
      ],
    });
  });

  describe("editing held groups", () => {
    const at = "2026-09-27T10:00:00.000Z";
    function dish(
      id: string,
      lineNo: number,
      name: string,
      quantity: string,
      groupId: string,
      fired = false,
    ): TabLine {
      return {
        ...tabLine,
        id,
        lineNo,
        name,
        productId: id,
        quantity,
        unitPrecision: 0,
        groupId,
        state: "queued",
        sentAt: fired ? at : null,
        firedAt: fired ? at : null,
      };
    }

    /** The server's side of the held groups: every command is refused unless it carries the party's
     * current revision, which it moves on by one; a group that has fired refuses `group.not_held`, and
     * a group whose last line moved out is removed. Beer has fired; Croquetas, Steak ×`steaks` with
     * Fish, and Flan are held groups 2, 3 and 4. */
    function editServer(steaks = "2.000") {
      let revision = 3;
      let lineNos = 5;
      const lines = [
        dish("line-beer", 1, "Beer", "1.000", "g1", true),
        dish("line-croq", 2, "Croquetas", "1.000", "g2"),
        dish("line-steak", 3, "Steak", steaks, "g3"),
        dish("line-fish", 4, "Fish", "1.000", "g3"),
        dish("line-flan", 5, "Flan", "1.000", "g4"),
      ];
      const groups: Pick<
        OrderGroup,
        "id" | "position" | "displayNumber" | "numberPartyId" | "state"
      >[] = [
        { id: "g1", position: 1, displayNumber: 1, numberPartyId: "v1", state: "fired" },
        { id: "g2", position: 2, displayNumber: 2, numberPartyId: "v1", state: "held" },
        { id: "g3", position: 3, displayNumber: 3, numberPartyId: "v1", state: "held" },
        { id: "g4", position: 4, displayNumber: 4, numberPartyId: "v1", state: "held" },
      ];
      const listed = (): OrderGroup[] =>
        groups
          .filter((group) => lines.some((line) => line.groupId === group.id))
          .sort((a, b) => a.position - b.position)
          .map((group) => {
            const own = lines.filter((line) => line.groupId === group.id);
            return {
              ...group,
              firedAt: group.state === "fired" ? at : null,
              remindAt: null,
              lineIds: own.map((line) => line.id),
              courseIds: [],
              summary: own.map((line) => `${Number(line.quantity)} × ${line.name}`).join(", "),
            };
          });
      const check = (command: { expectedPartyRevision: number }) => {
        if (command.expectedPartyRevision !== revision)
          throw { code: "party.out_of_date", partyId: "v1" };
      };
      const held = (id: string) => {
        const group = groups.find((each) => each.id === id)!;
        if (group.state !== "held") throw { code: "group.not_held" };
        return group;
      };
      return {
        lines,
        groups,
        getTablesState: vi.fn(async () => [seated({}, { revision }), table7, table9]),
        getTabLines: vi.fn(async () => ({
          lines: lines.map((line) => ({ ...line })),
          revision: 0,
        })),
        listGroups: vi.fn(async () => ({ revision, groups: listed(), printProblems: [] })),
        readCurrentOrders: vi.fn(async (): Promise<CurrentOrders> => ({
          revision,
          hasGroups: listed().length > 0,
          nextDisplayNumber: Math.max(0, ...groups.map((group) => group.displayNumber)) + 1,
          retainedCourses: [],
          reminder: null,
          ungrouped: [],
          groups: listed().map((group) => ({
            ...group,
            sentAt: at,
            sentBy: "Ana",
            rows: lines
              .filter((line) => line.groupId === group.id)
              .map((line) => ({
                billStatus: "open",
                netAmount: grossOf(line.unitPriceGross, line.quantity),
                readyAt: null,
                requestedAt: group.state === "fired" ? line.firedAt : null,
                firedAt: line.firedAt,
                lineId: line.id,
                workingOrderId: "wo-4",
                lineNo: line.lineNo,
                courseId: line.courseId,
                name: line.name!,
                quantity: line.quantity,
                unitPrecision: line.unitPrecision!,
                servedQuantity: "0.000",
                servedAt: line.servedAt,
                released: group.state === "fired",
                kitchen:
                  line.state === null
                    ? null
                    : withCurrentKitchenStamps({
                        stationId: line.stationId,
                        movable: line.movable,
                        state: line.state,
                        firedAt: line.firedAt,
                      }),
                note: line.note,
                extras: [],
              })),
          })),
        })),
        fireGroup: vi.fn(
          async (_partyId: string, groupId: string, command: { expectedPartyRevision: number }) => {
            check(command);
            held(groupId).state = "fired";
            return { revision: ++revision };
          },
        ),
        reorderGroups: vi.fn(
          async (_partyId: string, ids: string[], command: { expectedPartyRevision: number }) => {
            check(command);
            const positions = ids.map((id) => held(id).position).sort((a, b) => a - b);
            ids.forEach((id, index) => (held(id).position = positions[index]!));
            return { revision: ++revision };
          },
        ),
        splitHeldLineIntoUnits: vi.fn(
          async (
            _partyId: string,
            lineId: string,
            command: { submissionId: string; expectedPartyRevision: number },
          ) => {
            check(command);
            const line = lines.find((each) => each.id === lineId)!;
            held(line.groupId!);
            const count = Number(line.quantity);
            line.quantity = "1.000";
            for (let unit = 1; unit < count; unit += 1) {
              lines.splice(lines.indexOf(line) + 1, 0, {
                ...line,
                id: `line-${++lineNos}`,
                lineNo: lineNos,
              });
            }
            return { revision: ++revision };
          },
        ),
        moveLinesToGroup: vi.fn(
          async (
            _partyId: string,
            moves: { lineId: string; quantity: string }[],
            target: { groupId: string } | "new",
            command: { submissionId: string; expectedPartyRevision: number },
          ) => {
            check(command);
            let targetId: string;
            if (target === "new") {
              targetId = `g${groups.length + 1}`;
              groups.push({
                id: targetId,
                position: groups.length + 1,
                displayNumber: groups.length + 1,
                numberPartyId: "v1",
                state: "held",
              });
            } else targetId = held(target.groupId).id;
            for (const { lineId, quantity } of moves) {
              const line = lines.find((each) => each.id === lineId)!;
              held(line.groupId!);
              if (Number(quantity) === Number(line.quantity)) {
                line.groupId = targetId;
                continue;
              }
              line.quantity = (Number(line.quantity) - Number(quantity)).toFixed(3);
              const part = {
                ...line,
                id: `line-${++lineNos}`,
                lineNo: lineNos,
                quantity: Number(quantity).toFixed(3),
                groupId: targetId,
              };
              lines.splice(lines.indexOf(line) + 1, 0, part);
            }
            return { revision: ++revision };
          },
        ),
      };
    }

    async function openGroups(el: TillApp): Promise<TillTableOrderScreen> {
      return openPartyTable(el);
    }

    async function press(el: TillApp, selector: string): Promise<void> {
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
      await flush(el);
    }

    async function openSent(el: TillApp) {
      const order = tableOrder(el)!;
      await showView(order, "order", { ifShown: true });
      await flush(el);
      const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await panel.updateComplete;
      return panel;
    }

    async function fireFromSent(el: TillApp, id: string) {
      const panel = await openSent(el);
      await userEvent.click(
        panel.shadowRoot!.querySelector<HTMLElement>(`[data-group-fire="${id}"]`)!,
      );
      await flush(el);
    }

    async function groupMenu(el: TillApp, id: string) {
      const panel = await openSent(el);
      const more = panel.shadowRoot!.querySelector<WtRowActions>(`[data-group-more="${id}"]`)!;
      await more.updateComplete;
      await userEvent.click(more.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
      return more;
    }

    async function reorderFromSent(el: TillApp, id: string, direction: "earlier" | "later") {
      const more = await groupMenu(el, id);
      await userEvent.click(more.querySelector<HTMLElement>(`[data-group-${direction}]`)!);
      await flush(el);
    }

    async function requestHeldMove(
      el: TillApp,
      lineId: string,
      quantity: string,
      target: { groupId: string } | "new",
    ) {
      const screen = tableOrder(el)!;
      emit(screen, "move-group-line", {
        lineId,
        quantity,
        target,
        expectedEdits: screen.billEdit === null ? null : [{ ...screen.billEdit }],
      });
      await flush(el);
    }
    function requestHeldSplit(el: TillApp, quantity: string) {
      emit(tableOrder(el)!, "split-group-line", {
        lineId: "line-steak",
        groupId: "g3",
        quantity,
      });
    }

    const command = (revision: number) => ({
      submissionId: expect.any(String),
      expectedPartyRevision: revision,
    });

    it("fires a held group once the waiter confirms, then reads the order again and carries its revision on", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);
      const lineReads = server.getTabLines.mock.calls.length;
      const groupReads = server.listGroups.mock.calls.length;

      await fireFromSent(el, "g3");
      expect(server.fireGroup).not.toHaveBeenCalled();
      await press(el, "[data-fire-confirm]");

      expect(server.fireGroup.mock.calls).toEqual([
        ["v1", "g3", command(3), { signal: expect.any(AbortSignal) }],
      ]);
      expect(server.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect(server.listGroups).toHaveBeenCalledTimes(groupReads + 1);
      expect((await heldGroupsList(el)).map((group) => group.state)).toEqual([
        "fired",
        "held",
        "fired",
        "held",
      ]);
      expect(banner(el)).toBeNull();

      emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
      await flush(el);
      expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
        expectedPartyRevision: 4,
        otherPartyId: null,
        expectedEdits: [
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      });
    });

    it("moves a held group down by sending the whole held order, then shows the order the server kept", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);

      await reorderFromSent(el, "g2", "later");

      expect(server.reorderGroups.mock.calls).toEqual([["v1", ["g3", "g2", "g4"], command(3)]]);
      expect((await heldGroupsList(el)).map((group) => group.summary)).toEqual([
        "1 × Beer",
        "2 × Steak, 1 × Fish",
        "1 × Croquetas",
        "1 × Flan",
      ]);
    });

    it("the retained move command moves a whole line to another held group", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);

      await requestHeldMove(el, "line-flan", "1.000", { groupId: "g2" });

      expect(server.moveLinesToGroup.mock.calls).toEqual([
        [
          "v1",
          [{ lineId: "line-flan", quantity: "1.000" }],
          { groupId: "g2" },
          {
            ...command(3),
            expectedEdits: [
              { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            ],
          },
        ],
      ]);
      expect((await heldGroupsList(el)).map((group) => group.lines)).toEqual([
        ["Beer ×1"],
        ["Croquetas ×1", "Flan ×1"],
        ["Steak ×2", "Fish ×1"],
      ]);
    });

    it("the retained move command moves a whole line into a new held group at the end", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);

      await requestHeldMove(el, "line-fish", "1.000", "new");

      expect(server.moveLinesToGroup.mock.calls).toEqual([
        [
          "v1",
          [{ lineId: "line-fish", quantity: "1.000" }],
          "new",
          {
            ...command(3),
            expectedEdits: [
              { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            ],
          },
        ],
      ]);
      expect((await heldGroupsList(el)).map((group) => group.lines)).toEqual([
        ["Beer ×1"],
        ["Croquetas ×1"],
        ["Steak ×2"],
        ["Flan ×1"],
        ["Fish ×1"],
      ]);
    });

    it.each([2, 3, 4])(
      "the retained split command splits Steak ×%s once and keeps the resulting rows separate",
      async (quantity) => {
        const server = editServer(`${quantity}.000`);
        const { el } = await mountApp(server);
        await openGroups(el);
        requestHeldSplit(el, `${quantity}.000`);
        await flush(el);
        expect(server.splitHeldLineIntoUnits.mock.calls).toEqual([
          [
            "v1",
            "line-steak",
            {
              ...command(3),
              expectedEdit: {
                billId: "wo-4",
                editorVersion: 0,
                draftId: null,
                draftRevision: null,
              },
            },
          ],
        ]);
        expect(server.moveLinesToGroup).not.toHaveBeenCalled();
        expect((await heldGroupsList(el))[2]!.lines).toEqual([
          ...Array<string>(quantity).fill("Steak ×1"),
          "Fish ×1",
        ]);
        expect(tableOrder(el)!.shadowRoot!.querySelector("[data-split-group-line]")).toBeNull();
        expect(banner(el)).toBeNull();
        await reorderFromSent(el, "g3", "earlier");
        expect((await heldGroupsList(el))[1]!.lines).toEqual([
          ...Array<string>(quantity).fill("Steak ×1"),
          "Fish ×1",
        ]);
        emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
        await flush(el);
        expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
          expectedPartyRevision: 5,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      },
    );

    it("a refused split keeps the whole line, reads the order again, says so and sends no more", async () => {
      const server = editServer("4.000");
      const split = server.splitHeldLineIntoUnits;
      split.mockRejectedValueOnce({ code: "group.not_held" });
      const { el } = await mountApp(server);
      await openGroups(el);
      const lineReads = server.getTabLines.mock.calls.length;
      requestHeldSplit(el, "4.000");
      await flush(el);
      expect(split.mock.calls).toEqual([
        [
          "v1",
          "line-steak",
          {
            ...command(3),
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          },
        ],
      ]);
      expect(server.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect((await heldGroupsList(el))[2]!.lines).toEqual(["Steak ×4", "Fish ×1"]);
      expect(banner(el)!.textContent).toContain(codeMessage("group.not_held"));
    });

    it("a group another device already fired: reads the order and its groups again, then says so", async () => {
      const server = editServer();
      server.fireGroup.mockRejectedValueOnce({ code: "group.not_held" });
      const { el } = await mountApp(server);
      await openGroups(el);
      const lineReads = server.getTabLines.mock.calls.length;
      const groupReads = server.listGroups.mock.calls.length;

      await fireFromSent(el, "g3");
      await press(el, "[data-fire-confirm]");

      expect(server.fireGroup).toHaveBeenCalledOnce();
      expect(server.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect(server.listGroups).toHaveBeenCalledTimes(groupReads + 1);
      expect(banner(el)!.textContent).toContain(codeMessage("group.not_held"));
      expect(codeMessage("group.not_held")).not.toMatch(/reload the table and try again/i);
    });

    it("takes the party's revision from the floor read after a fire that got no answer", async () => {
      let landed = false;
      const { el } = await mountApp({
        ...editServer(),
        getTablesState: vi.fn(async () => [
          landed ? seated({}, { revision: 4 }) : table4,
          table7,
          table9,
        ]),
        fireGroup: vi.fn(async () => {
          landed = true;
          throw new TypeError("offline");
        }),
      });
      const order = await openPartyTable(el);

      emit(order, "fire-group", { groupId: "g3" });
      await flush(el);
      await vi.waitFor(() => expect(banner(el)?.textContent).toContain(t("table.error")), {
        timeout: 5000,
      });
      emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
      await flush(el);

      expect(api.fireGroup).toHaveBeenCalledTimes(3);
      expect(vi.mocked(api.fireGroup).mock.calls[1]).toEqual(
        vi.mocked(api.fireGroup).mock.calls[0],
      );
      expect(vi.mocked(api.fireGroup).mock.calls[2]).toEqual(
        vi.mocked(api.fireGroup).mock.calls[0],
      );
      expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
        expectedPartyRevision: 4,
        otherPartyId: null,
        expectedEdits: [
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      });
    });

    it("a split whose reply is lost reads the whole result and carries the server's revision", async () => {
      const server = editServer("4.000");
      const split = server.splitHeldLineIntoUnits;
      const landed = split.getMockImplementation()!;
      split.mockImplementationOnce(async (...args) => {
        await landed(...args);
        throw new TypeError("offline");
      });
      const { el } = await mountApp(server);
      await openGroups(el);
      const floorReads = server.getTablesState.mock.calls.length;
      requestHeldSplit(el, "4.000");
      await flush(el);
      expect(split.mock.calls).toEqual([
        [
          "v1",
          "line-steak",
          {
            ...command(3),
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          },
        ],
      ]);
      expect(server.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
      expect(banner(el)!.textContent).toContain(t("table.error"));
      expect((await heldGroupsList(el))[2]!.lines).toEqual([
        "Steak ×1",
        "Steak ×1",
        "Steak ×1",
        "Steak ×1",
        "Fish ×1",
      ]);
      emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
      await flush(el);
      expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
        expectedPartyRevision: 4,
        otherPartyId: null,
        expectedEdits: [
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      });
    });

    it("a stale split leaves the whole line, reloads the table, says so and never sends again", async () => {
      const server = editServer("4.000");
      const split = server.splitHeldLineIntoUnits;
      split.mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1" });
      const { el } = await mountApp(server);
      await openGroups(el);
      const floorReads = server.getTablesState.mock.calls.length;
      const lineReads = server.getTabLines.mock.calls.length;
      requestHeldSplit(el, "4.000");
      await flush(el);
      expect(split.mock.calls).toEqual([
        [
          "v1",
          "line-steak",
          {
            ...command(3),
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          },
        ],
      ]);
      expect(server.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
      expect(server.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
      expect((await heldGroupsList(el))[2]!.lines).toEqual(["Steak ×4", "Fish ×1"]);
    });

    it("two presses of Move earlier in one turn move the group once, and show no message", async () => {
      const server = editServer();
      const { el } = await mountApp(server);
      await openGroups(el);
      const more = await groupMenu(el, "g4");
      const up = more.querySelector<HTMLElement>("[data-group-earlier]")!;

      up.click();
      up.click();
      await flush(el);

      expect(server.reorderGroups.mock.calls).toEqual([["v1", ["g2", "g4", "g3"], command(3)]]);
      expect(banner(el)).toBeNull();
      expect((await heldGroupsList(el)).map((group) => group.summary)).toEqual([
        "1 × Beer",
        "1 × Croquetas",
        "1 × Flan",
        "2 × Steak, 1 × Fish",
      ]);
    });

    it("keeps a late Reorder refusal off the next table's order", async () => {
      const { call: reorderGroups, answer } = held();
      const { el } = await mountApp({ ...editServer(), reorderGroups });
      const order = await openGroups(el);
      await reorderFromSent(el, "g4", "earlier");
      expect(reorderGroups).toHaveBeenCalledExactlyOnceWith("v1", ["g2", "g4", "g3"], command(3));

      emit(order, "back-to-floor");
      await waitForTableExit(el);
      openTestTable(el, "t7");
      await expect.poll(() => tableOrder(el)?.party?.id).toBe("v7");
      expect(tableOrder(el)!.groupCommandBusy).toBe(true);

      answer.refuse({ code: "group.not_held" });
      await expect.poll(() => tableOrder(el)?.groupCommandBusy).toBe(false);

      expect(tableOrder(el)!.party?.id).toBe("v7");
      expect(banner(el)?.textContent).toBeUndefined();
    });

    it.each(["switching bills", "reopening the table"])(
      "refreshes the party's reordered groups after %s",
      async (action) => {
        const server = editServer();
        const pending = held();
        const reorder = server.reorderGroups.getMockImplementation()!;
        server.reorderGroups.mockImplementationOnce(async (...args) => {
          await pending.call();
          return reorder(...args);
        });
        const { el } = await mountApp(server);
        const order = await openGroups(el);
        await reorderFromSent(el, "g4", "earlier");
        expect(pending.call).toHaveBeenCalledOnce();

        const billId = action === "switching bills" ? "wo-check" : "wo-4";
        if (action === "switching bills") {
          await switchToBill(order, billId);
        } else {
          emit(order, "back-to-floor");
          await waitForTableExit(el);
          openTestTable(el);
        }
        await expect.poll(() => tableOrder(el)?.orderId).toBe(billId);
        await expect
          .poll(() => tableOrder(el)?.groups.map((group) => group.id))
          .toEqual(["g1", "g2", "g3", "g4"]);
        pending.answer.settle(undefined);
        await expect.poll(() => tableOrder(el)?.groupCommandBusy).toBe(false);

        expect(tableOrder(el)!.orderId).toBe(billId);
        expect(tableOrder(el)!.groups.map((group) => group.id)).toEqual(["g1", "g2", "g4", "g3"]);
      },
    );

    it("shows a late Reorder refusal after reopening its own table", async () => {
      const { call: reorderGroups, answer } = held();
      const { el } = await mountApp({ ...editServer(), reorderGroups });
      const order = await openGroups(el);
      await reorderFromSent(el, "g4", "earlier");
      expect(reorderGroups).toHaveBeenCalledOnce();

      emit(order, "back-to-floor");
      await waitForTableExit(el);
      openTestTable(el);
      await expect.poll(() => tableOrder(el)?.party?.id).toBe("v1");
      expect(tableOrder(el)!.groupCommandBusy).toBe(true);

      answer.refuse({ code: "group.not_held" });
      await expect.poll(() => tableOrder(el)?.groupCommandBusy).toBe(false);

      expect(banner(el)?.textContent ?? "").toContain(codeMessage("group.not_held"));
    });

    it("two retained split commands in one turn split the line once, and show no message", async () => {
      const server = editServer("3.000");
      const { el } = await mountApp(server);
      await openGroups(el);
      requestHeldSplit(el, "3.000");
      requestHeldSplit(el, "3.000");
      await flush(el);

      expect(server.splitHeldLineIntoUnits.mock.calls).toEqual([
        [
          "v1",
          "line-steak",
          {
            ...command(3),
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          },
        ],
      ]);
      expect(banner(el)).toBeNull();
      expect((await heldGroupsList(el))[2]!.lines).toEqual([
        "Steak ×1",
        "Steak ×1",
        "Steak ×1",
        "Fish ×1",
      ]);
    });

    const handheldOrder = (el: TillApp) =>
      tabGrid(el)?.shadowRoot?.querySelector<TillTableOrderScreen>("till-table-order-screen") ??
      null;

    it.each([
      [
        "the till's table screen",
        {},
        async (el: TillApp) => (await openGroups(el), tableOrder(el)!),
      ],
      [
        "a handheld's order card",
        {
          smallScreen: true,
          getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phone }),
          getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        },
        async (el: TillApp) => {
          await flush(el);
          emit(lock(el), "logged-in", {
            personId: "p1",
            displayName: "Ana",
            permissions: [],
          });
          await flush(el);
          emit(shell(el), "open-table", { tableId: "t4", seated: true });
          await flush(el);
          return handheldOrder(el)!;
        },
      ],
    ] as const)(
      "%s disables the group controls while a group command waits for its answer",
      async (_mount, over, open) => {
        const server = editServer();
        let answer!: () => void;
        const reorder = server.reorderGroups.getMockImplementation()!;
        server.reorderGroups.mockImplementationOnce(async (...args) => {
          await new Promise<void>((resolve) => (answer = resolve));
          return reorder(...args);
        });
        const { el } = await mountApp({ ...server, ...over });
        const order = await open(el);
        await openSentRow(
          order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!,
          "line-flan",
        );
        await groupMenu(el, "g4");
        const disabled = () => {
          const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
          return [
            panel.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
              '[data-group-more="g4"] [data-group-earlier]',
            )!.disabled,
            panel.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
              '[data-group-fire="g4"]',
            )!.disabled,
            panel.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
              'li:has([data-sent-row="line-flan"]) [data-sent-more]',
            )!.disabled,
          ];
        };
        expect(disabled()).toEqual([false, false, false]);

        const more = await groupMenu(el, "g2");
        await userEvent.click(more.querySelector<HTMLElement>("[data-group-later]")!);
        await flush(el);
        expect(disabled()).toEqual([true, true, true]);

        answer();
        await flush(el);
        expect(server.reorderGroups).toHaveBeenCalledOnce();
        expect(disabled()).toEqual([false, false, false]);
      },
    );

    const commands = [
      ["fire-group", { groupId: "g3" }, "fireGroup"],
      ["reorder-groups", { heldGroupIds: ["g3", "g2", "g4"] }, "reorderGroups"],
      [
        "move-group-line",
        {
          lineId: "line-flan",
          quantity: "1.000",
          target: { groupId: "g2" },
          expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
        },
        "moveLinesToGroup",
      ],
      [
        "split-group-line",
        { lineId: "line-steak", groupId: "g3", quantity: "2.000" },
        "splitHeldLineIntoUnits",
      ],
    ] as const;

    it.each(commands)(
      "%s refused because another device changed the party reloads the table, says so and never sends again",
      async (type, detail, method) => {
        const refused = vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" });
        const { el } = await mountApp({ ...editServer(), [method]: refused });
        const order = await openPartyTable(el);
        const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
        const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

        emit(order, type, detail);
        await flush(el);

        expect(refused).toHaveBeenCalledOnce();
        expect(refused.mock.calls[0]!.at(type === "fire-group" ? -2 : -1)).toEqual(
          type === "split-group-line"
            ? {
                ...command(3),
                expectedEdit: {
                  billId: "wo-4",
                  editorVersion: 0,
                  draftId: null,
                  draftRevision: null,
                },
              }
            : type === "move-group-line"
              ? {
                  ...command(3),
                  expectedEdits: [
                    { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
                  ],
                }
              : command(3),
        );
        expect(api.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
        expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
        expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
      },
    );

    it.each(commands)(
      "%s sends nothing, says so and reads the groups again while they could not be read",
      async (type, detail, method) => {
        const listGroups = vi.fn().mockRejectedValue(new TypeError("offline"));
        const { el } = await mountApp({ ...editServer(), listGroups });
        const order = await openPartyTable(el);
        const groupReads = listGroups.mock.calls.length;

        emit(order, type, detail);
        await flush(el);

        expect(
          (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method],
        ).not.toHaveBeenCalled();
        expect(banner(el)!.textContent).toContain(t("table.error"));
        expect(listGroups).toHaveBeenCalledTimes(groupReads + 1);
      },
    );

    it.each(commands)(
      "%s sends nothing, and says so, for an order with no party",
      async (type, detail, method) => {
        const { el } = await mountApp({
          ...editServer(),
          getTablesState: vi.fn().mockResolvedValue([seated({ party: null }), table7, table9]),
        });
        const order = await openPartyTable(el);

        emit(order, type, detail);
        await flush(el);

        expect(
          (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method],
        ).not.toHaveBeenCalled();
        expect(banner(el)!.textContent).toContain(t("table.error"));
      },
    );

    it("reads the groups again after refusing a fire, so pressing Fire again fires the group", async () => {
      const server = editServer();
      const listGroups = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockImplementation(server.listGroups);
      const { el } = await mountApp({ ...server, listGroups });
      const order = await openPartyTable(el);
      emit(order, "fire-group", { groupId: "g3" });
      await flush(el);
      expect(server.fireGroup).not.toHaveBeenCalled();

      emit(tableOrder(el)!, "fire-group", { groupId: "g3" });
      await flush(el);

      expect(server.fireGroup.mock.calls).toEqual([
        ["v1", "g3", command(3), { signal: expect.any(AbortSignal) }],
      ]);
      expect(banner(el)).toBeNull();
    });

    it("a draft refused joining a held group another device fired reads the groups again, then says so", async () => {
      const { el } = await mountApp({
        ...editServer(),
        submitDraft: vi.fn().mockRejectedValue({ code: "group.not_held" }),
      });
      const order = await openPartyTable(el);
      const groupReads = vi.mocked(api.listGroups).mock.calls.length;
      const round = partyDraft(order);
      round.addProduct(coffee, "1");

      emit(order, "submit-draft", {
        lines: [{ menuItemId: "menu-item-cafe", quantity: "1" }],
        groups: [{ release: "hold", lineIndexes: [0] }],
        joinGroupId: "g2",
        store: round,
        sent: round.lines,
      });
      await flush(el);

      expect(api.submitDraft).toHaveBeenCalledOnce();
      expect(api.listGroups).toHaveBeenCalledTimes(groupReads + 1);
      expect(banner(el)!.textContent).toContain(codeMessage("group.not_held"));
      expect(round.lineCount).toBe(1);
    });

    const withGroups = (over: Record<string, unknown> = {}) => ({
      ...editServer(),
      fireGroup: chainedFire(3),
      sendLines: vi.fn().mockResolvedValue(undefined),
      ...over,
    });

    describe("after a void or a change, which move the party on", () => {
      /** The server's side of D19 for a submission: refused unless it carries `current`. */
      const submitAt = (current: number) =>
        vi.fn(async (...args: SubmitArgs) => {
          if (args[2].expectedPartyRevision !== current)
            throw { code: "party.out_of_date", partyId: "v1" };
          return { ...drafts.apply(...args), tabId: "wo-4", revision: current + 1, groups: [] };
        });

      it("a round sent after a void carries the revision the void answered", async () => {
        const { el } = await mountApp(
          withGroups({
            cancelItem: vi.fn().mockResolvedValue(cancelAnswer({ id: "v1", revision: 4 })),
            submitDraft: submitAt(4),
          }),
        );
        const order = await openPartyTable(el);

        await cancelLine(el, order);
        await ringRound(el, tableOrder(el)!);
        emit(
          tableOrder(el)!,
          "submit-draft",
          roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
        );
        await flush(el);

        expect(api.cancelItem).toHaveBeenCalledWith(
          "v1",
          "line-beer",
          expect.objectContaining({ outcome: "remove_charge" }),
          expect.anything(),
        );
        expect(vi.mocked(api.submitDraft).mock.calls[0]![2].expectedPartyRevision).toBe(4);
        expect(banner(el)).toBeNull();
      });

      it("a Fire after a saved change carries the revision the change answered", async () => {
        const { el } = await mountApp(
          withGroups({
            updateOrderLine: vi
              .fn()
              .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
            fireGroup: chainedFire(4),
          }),
        );
        const order = await openPartyTable(el);

        emit(order, "change-line", {
          lineNo: 3,
          lineName: "Vino",
          patch: { note: "sin hielo" },
          revision: 0,
        });
        await flush(el);
        emit(tableOrder(el)!, "fire-group", { groupId: "g3" });
        await flush(el);

        expect(vi.mocked(api.fireGroup).mock.calls).toEqual([
          [
            "v1",
            "g3",
            { submissionId: expect.any(String), expectedPartyRevision: 4 },
            { signal: expect.any(AbortSignal) },
          ],
        ]);
        expect(banner(el)).toBeNull();
      });

      /** The floor reads the party at revision 3 until `landed`, and at 4 after. */
      function floorMovedBy(request: string) {
        let landed = false;
        return {
          getTablesState: vi.fn(async () => [
            landed ? seated({}, { revision: 4 }) : table4,
            table7,
            table9,
          ]),
          [request]: vi.fn(async () => {
            landed = true;
            throw new TypeError("offline");
          }),
        };
      }

      it(
        "a round sent after a void that got no answer carries the floor's revision",
        { timeout: 2 * GIVE_UP_MS },
        async () => {
          const { el } = await mountApp(
            withGroups({ ...floorMovedBy("cancelItem"), submitDraft: submitAt(4) }),
          );
          const order = await openPartyTable(el);

          await cancelLine(el, order);
          await untilUnconfirmed(el);
          await flush(el);
          await ringRound(el, tableOrder(el)!);
          emit(
            tableOrder(el)!,
            "submit-draft",
            roundDetail(tableOrder(el)!, [{ release: "fire", lineIndexes: [0, 1] }]),
          );
          await flush(el);

          expect(vi.mocked(api.submitDraft).mock.calls[0]![2].expectedPartyRevision).toBe(4);
          expect(banner(el)).toBeNull();
        },
      );

      it("a move after a line change that got no answer carries the floor's revision", async () => {
        const { el } = await mountApp(withGroups(floorMovedBy("updateOrderLine")));
        const order = await openPartyTable(el);

        emit(order, "change-line", {
          lineNo: 3,
          lineName: "Vino",
          patch: { note: "sin hielo" },
          revision: 0,
        });
        await flush(el);
        emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
        await flush(el);

        expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
          expectedPartyRevision: 4,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      });

      /** The floor lists the party at revision 3, and cannot be read once `request` has been
       * answered once: its second call gets no answer and takes the floor offline with it. */
      function offlineAfterOneAnswer(
        request: string,
        answer: object,
        take: (...args: SubmitArgs) => object = () => ({}),
      ) {
        let offline = false;
        return {
          getTablesState: vi.fn(async () => {
            if (offline) throw new TypeError("offline");
            return [table4, table7, table9];
          }),
          [request]: vi
            .fn()
            .mockImplementationOnce(async (...args: SubmitArgs) => ({
              ...take(...args),
              ...answer,
            }))
            .mockImplementation(async () => {
              offline = true;
              throw new TypeError("offline");
            }),
        };
      }

      it(
        "a void that got no answer, with the floor unread, keeps the revision an earlier void answered",
        { timeout: 2 * GIVE_UP_MS },
        async () => {
          const { el } = await mountApp(
            withGroups(
              offlineAfterOneAnswer("cancelItem", cancelAnswer({ id: "v1", revision: 4 })),
            ),
          );
          const order = await openPartyTable(el);

          await cancelLine(el, order);
          await cancelLine(el, tableOrder(el)!, tableOrder(el)!.lines[1]!.id);
          await untilUnconfirmed(el);
          await flush(el);
          emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
          await flush(el);

          // A resend after no answer keeps its cancel's submission id, so two ids are two cancels.
          const cancels = vi
            .mocked(api.cancelItem)
            .mock.calls.map(([, , command]) => command.submissionId);
          expect(new Set(cancels).size).toBe(2);
          expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
            expectedPartyRevision: 4,
            otherPartyId: null,
            expectedEdits: [
              { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
              { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
            ],
          });
        },
      );

      it("a round that got no answer, with the floor unread, keeps the revision an earlier round answered", async () => {
        const { el } = await mountApp(
          withGroups(
            offlineAfterOneAnswer(
              "submitDraft",
              { tabId: "wo-4", revision: 4, groups: [] },
              drafts.apply,
            ),
          ),
        );
        const order = await openPartyTable(el);
        const groups = [{ release: "fire" as const, lineIndexes: [0, 1] }];

        await ringRound(el, order);
        emit(order, "submit-draft", roundDetail(order, groups));
        await flush(el);
        await ringRound(el, tableOrder(el)!);
        emit(tableOrder(el)!, "submit-draft", roundDetail(tableOrder(el)!, groups));
        await flush(el);
        emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
        await flush(el);

        // A retry after no answer keeps its round's submission id, so two ids are two rounds.
        const rounds = vi.mocked(api.submitDraft).mock.calls.map((call) => call[2].submissionId);
        expect(new Set(rounds).size).toBe(2);
        expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
          expectedPartyRevision: 4,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 3, draftId: "draft-4", draftRevision: 1 },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      });

      it.each([
        ["no party", null],
        ["another party", { id: "v7", revision: 10 }],
      ])("a Change answering %s leaves the revision the screen showed", async (_name, answered) => {
        const { el } = await mountApp(
          withGroups({
            updateOrderLine: vi.fn().mockResolvedValue({ revision: 1, party: answered }),
          }),
        );
        const order = await openPartyTable(el);

        emit(order, "change-line", {
          lineNo: 1,
          lineName: "Beer",
          patch: { note: "No ice", portionLineNos: [] },
          revision: order.revision,
        });
        await flush(el);
        emit(tableOrder(el)!, "move-guests", { toTableId: "t9" });
        await flush(el);

        expect(api.moveGuests).toHaveBeenCalledWith("v1", "t9", {
          expectedPartyRevision: 3,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        });
      });
    });
  });
});

describe("till-app: submitting the draft", () => {
  const serviceCourses = [
    { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
    { id: "cold", name: "Cold starters", displayOrder: 1, fireNowZoneIds: [] },
    { id: "warm", name: "Warm starters", displayOrder: 2, fireNowZoneIds: [] },
    { id: "mains", name: "Mains", displayOrder: 3, fireNowZoneIds: [] },
    { id: "desserts", name: "Desserts", displayOrder: 4, fireNowZoneIds: [] },
  ];
  const dish = (id: string, name: string, courseId: string): TillProduct => ({
    id,
    menuItemId: `offer-${id}`,
    menuId: "cat-default",
    name,
    pricingUnit: "each",
    unitPrice: "5.00",
    category: null,
    allergens: null,
    courseId,
  });
  const beer = dish("beer", "Beer", "drinks");
  const salad = dish("salad", "Salad", "cold");
  const croquettes = dish("croquetas", "Croquetas", "warm");
  const steak = dish("steak", "Steak", "mains");
  const flan = dish("flan", "Flan", "desserts");

  /** The server's side of groups: each submission appends its groups at the end of the party's
   * sequence, or adds its lines to the held group it joins; each is refused unless it carries the
   * party's current revision, which it moves on by one. */
  function groupsServer(start = 3) {
    let revision = start;
    let lineIds = 0;
    const groups: OrderGroup[] = [];
    return {
      groups,
      /** The floor lists the party at the revision the server holds. */
      getTablesState: vi.fn(async () => [seated({}, { revision }), table7, table9]),
      listGroups: vi.fn(async () => ({
        revision,
        groups: groups.map((group) => ({ ...group })),
        printProblems: [],
      })),
      submitDraft: vi.fn(async (partyId: string, draftId: string, submission: SubmitArgs[2]) => {
        if (submission.expectedPartyRevision !== revision)
          throw { code: "party.out_of_date", partyId: "v1" };
        const taken = drafts.apply(partyId, draftId, submission);
        for (const [index, group] of drafts.sentGroups(submission).entries()) {
          const ids = group.lines.map(() => `line-${++lineIds}`);
          const joined = groups.find(
            (held) => held.id === (submission.groups[index]!.joinGroupId ?? submission.joinGroupId),
          );
          if (joined !== undefined) {
            joined.lineIds.push(...ids);
            continue;
          }
          groups.push({
            courseIds: [],
            id: `g${groups.length + 1}`,
            position: groups.length + 1,
            displayNumber: groups.length + 1,
            numberPartyId: "v1",
            state: group.release === "fire" ? "fired" : "held",
            firedAt: group.release === "fire" ? "2026-09-27T10:00:00.000Z" : null,
            remindAt: null,
            lineIds: ids,
            summary: group.lines.map((line) => `1 × ${line.menuItemId}`).join(", "),
          });
        }
        revision += 1;
        return { ...taken, tabId: "wo-4", revision, groups: [] };
      }),
    };
  }

  const withCourses = () => ({
    getTill: vi.fn().mockResolvedValue({ ...till, courses: serviceCourses }),
  });
  const firstOrderHistory = () => ({
    readCurrentOrders: vi
      .fn()
      .mockRejectedValue({ code: "server.internal" })
      .mockResolvedValueOnce({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
  });

  const draftOf = (order: TillTableOrderScreen) =>
    order.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!.store;

  async function ring(el: TillApp, order: TillTableOrderScreen, ...products: TillProduct[]) {
    for (const product of products) draftOf(order).addProduct(product, "1");
    await flush(el);
  }

  async function toggle(el: TillApp, order: TillTableOrderScreen, name: string): Promise<void> {
    await showView(order, "order", { ifShown: true, scripted: true });
    [...order.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")]
      .find((button) => button.getAttribute("aria-label")!.includes(name))!
      .click();
    await flush(el);
  }

  async function act(
    el: TillApp,
    order: TillTableOrderScreen,
    kind: "send-all" | "fire-selected",
  ): Promise<void> {
    order.shadowRoot!.querySelector<HTMLElement>(`[data-draft-action="${kind}"]`)!.click();
    await flush(el);
  }

  async function fireAll(el: TillApp, order: TillTableOrderScreen): Promise<void> {
    await showView(order, "order", { ifShown: true, scripted: true });
    for (const tick of order.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")) {
      if (tick.getAttribute("aria-checked") !== "true") tick.click();
    }
    await flush(el);
    await act(el, order, "fire-selected");
  }

  const toast = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
      "wt-toast[data-submitted-toast]",
    );

  it("files the spec's five groups from one draft, then returns to the floor without a notice", async () => {
    const server = groupsServer();
    const { el } = await mountApp({ ...withCourses(), ...server, ...firstOrderHistory() });
    const order = await openPartyTable(el);
    await showView(order, "menu");
    await flush(el);
    await ring(el, order, beer, salad, croquettes, steak, flan);

    await toggle(el, order, "Beer");
    await act(el, order, "fire-selected");
    await toggle(el, tableOrder(el)!, "Salad");
    await act(el, tableOrder(el)!, "fire-selected");
    expect(tableOrder(el)).not.toBeNull();
    expect(toast(el)?.open ?? false).toBe(false);
    await act(el, tableOrder(el)!, "send-all");

    expect(
      server.groups.map((group) => ({
        position: group.position,
        state: group.state,
        summary: group.summary,
      })),
    ).toEqual([
      { position: 1, state: "fired", summary: "1 × offer-beer" },
      { position: 2, state: "fired", summary: "1 × offer-salad" },
      { position: 3, state: "held", summary: "1 × offer-croquetas" },
      { position: 4, state: "held", summary: "1 × offer-steak" },
      { position: 5, state: "held", summary: "1 × offer-flan" },
    ]);
    expect(api.submitDraft).toHaveBeenCalledTimes(3);
    expect(tableOrder(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(toast(el)?.open ?? false).toBe(false);

    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(
      tableOrder(el)!.groups.map(({ displayNumber, state }) => ({
        position: `Group ${displayNumber}`,
        state,
      })),
    ).toEqual([
      { position: "Group 1", state: "fired" },
      { position: "Group 2", state: "fired" },
      { position: "Group 3", state: "held" },
      { position: "Group 4", state: "held" },
      { position: "Group 5", state: "held" },
    ]);
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-sent-unread]")!.textContent).toContain(
      t("table.current_orders_unread"),
    );
  });

  it("shows the notice over the floor without moving it, so a tap as it closes lands where it was aimed", async () => {
    const { el } = await mountApp();
    await openPartyTable(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    const notice = el as unknown as { submittedNotice: string | null };
    notice.submittedNotice = t("station.notice.moved_to_counter");
    await flush(el);
    expect(toast(el)!.open).toBe(true);
    const withNotice = floor(el)!.getBoundingClientRect().top;

    toast(el)!.shadowRoot!.querySelector<HTMLElement>("button.close")!.click();
    await flush(el);
    expect(toast(el)!.open).toBe(false);
    expect(floor(el)!.getBoundingClientRect().top).toBe(withNotice);
  });

  it("stays on the table after a partial submission, keeping the unchecked lines in the draft", async () => {
    const server = groupsServer();
    const { el } = await mountApp({ ...withCourses(), ...server });
    const order = await openPartyTable(el);
    await ring(el, order, beer, steak);
    const draft = draftOf(order);

    await toggle(el, order, "Beer");
    await act(el, order, "fire-selected");

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(tableOrder(el)).toBe(order);
    expect(draft.lines.map((line) => line.product.id)).toEqual(["steak"]);
    expect(toast(el)?.open ?? false).toBe(false);
  });

  describe("a partial submission after the bill the floor names changes", () => {
    const onRecordedBill = (over: Record<string, unknown> = {}) => ({
      ...withCourses(),
      submitDraft: answering({ tabId: "wo-4", revision: 4, groups: [] }),
      ...over,
    });
    const partyOnNextBill = () =>
      vi
        .mocked(api.getTablesState)
        .mockResolvedValue([seated({}, { revision: 4, openingBillId: "wo-next" }), table7, table9]);
    const courseOf = async (order: TillTableOrderScreen, index: number) => {
      const form = await openDraftLine(order, index);
      const value = form.shadowRoot!.querySelector<WtCombobox>('[name="course"]')!.value;
      pickerCancel(form).click();
      await order.updateComplete;
      return value;
    };

    const firedGroup = (id: string, summary: string): OrderGroup => ({
      courseIds: [],
      id,
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "fired",
      firedAt: "2026-09-27T10:00:00Z",
      remindAt: null,
      lineIds: [],
      summary,
    });

    it("keeps the rest of a first order a first order, with its course choice and its count, on its recorded bill, though the party now has a group", async () => {
      const { el } = await mountApp(
        onRecordedBill({
          ...firstOrderHistory(),
          submitDraft: vi.fn(async (...args: SubmitArgs) => {
            vi.mocked(api.listGroups).mockResolvedValue({
              revision: 4,
              groups: [firedGroup("g1", "1 × Beer")],
              printProblems: [],
              nextPrintCheckInMs: null,
            });
            return { ...drafts.apply(...args), tabId: "wo-4", revision: 4, groups: [] };
          }),
        }),
      );
      const order = await openPartyTable(el);
      await ring(el, order, beer, steak);
      const form = await openDraftLine(order, 1);
      const steakCourse = form.shadowRoot!.querySelector<WtCombobox>('[name="course"]')!;
      await chooseOption(steakCourse, "desserts");
      await form.updateComplete;
      form.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      await flush(el);
      partyOnNextBill();

      await toggle(el, order, "Beer");
      await act(el, order, "fire-selected");

      const next = tableOrder(el)!;
      expect(next.orderId).toBe("wo-4");
      expect(draftOf(next).lines.map((line) => line.product.id)).toEqual(["steak"]);
      expect(await courseOf(next, 0)).toBe("desserts");
      expect(next.shadowRoot!.querySelector('[data-draft-action="send-all"]')).not.toBeNull();
      expect(next.shadowRoot!.querySelector("[data-destination-choice]")).toBeNull();

      await act(el, tableOrder(el)!, "send-all");
      expect(drafts.sentGroups(vi.mocked(api.submitDraft).mock.calls[1]![2])).toEqual([
        {
          release: "hold",
          lines: [{ menuItemId: "offer-steak", quantity: "1", courseId: "desserts" }],
        },
      ]);
      expect(toast(el)?.open ?? false).toBe(false);
    });

    it("keeps a later addition's remaining Main held on its recorded bill when Current orders is unread", async () => {
      const prior = firedGroup("g-prior", "1 × Coffee");
      const { el } = await mountApp(
        onRecordedBill({
          listGroups: vi
            .fn()
            .mockResolvedValue({ revision: 3, groups: [prior], printProblems: [] }),
          readCurrentOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
        }),
      );
      const order = await openPartyTable(el);
      await ring(el, order, beer, steak);
      const heldPlace = { kind: "new", slot: 2 };
      expect(draftOf(order).lines[1]!.place).toEqual(heldPlace);
      partyOnNextBill();

      await toggle(el, order, "Beer");
      await act(el, order, "fire-selected");

      const next = tableOrder(el)!;
      expect(next.orderId).toBe("wo-4");
      expect(draftOf(next).lines.map((line) => line.product.id)).toEqual(["steak"]);
      expect(next.shadowRoot!.querySelector("[data-destination-choice]")).toBeNull();
      expect(draftOf(next).lines[0]!.place).toEqual(heldPlace);
    });

    it("keeps a later addition's chosen destination and held group for its rest", async () => {
      const held = (id: string, position: number): OrderGroup => ({
        ...firedGroup(id, `1 × ${id}`),
        position,
        displayNumber: position,
        numberPartyId: "v1",
        state: "held",
        firedAt: null,
      });
      const { el } = await mountApp(
        onRecordedBill({
          listGroups: vi.fn().mockResolvedValue({
            revision: 3,
            groups: [held("g-a", 1), held("g-b", 2)],
            printProblems: [],
          }),
        }),
      );
      const order = await openPartyTable(el);
      await ring(el, order, beer, steak);
      draftOf(order).setLinePlaces([0, 1], { kind: "join", groupId: "g-b" });
      await flush(el);
      partyOnNextBill();

      await toggle(el, order, "Beer");
      await act(el, order, "fire-selected");

      const next = tableOrder(el)!;
      expect(next.orderId).toBe("wo-4");
      expect(drafts.sentGroups(vi.mocked(api.submitDraft).mock.calls[0]![2])).toEqual([
        { release: "fire", lines: [{ menuItemId: "offer-beer", quantity: "1" }] },
      ]);
      expect(draftOf(next).lines.map((line) => [line.product.id, line.place])).toEqual([
        ["steak", { kind: "join", groupId: "g-b" }],
      ]);
    });
  });

  it("sends a fresh draft quietly after the last one was emptied by hand", async () => {
    const server = groupsServer();
    const { el } = await mountApp({ ...withCourses(), ...server });
    const order = await openPartyTable(el);
    await ring(el, order, beer, steak);
    await toggle(el, order, "Beer");
    await act(el, order, "fire-selected");
    draftOf(order).removeLines(draftOf(order).lines);
    await flush(el);

    await ring(el, order, flan);
    await act(el, order, "send-all");

    expect(server.groups).toHaveLength(2);
    expect(toast(el)?.open ?? false).toBe(false);
  });

  it("does not count a draft added to a held group as a new group", async () => {
    const server = groupsServer();
    const { el } = await mountApp({ ...withCourses(), ...server, ...firstOrderHistory() });
    let order = await openPartyTable(el);
    await ring(el, order, steak);
    await act(el, order, "send-all");
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    order = tableOrder(el)!;
    await ring(el, order, flan);
    draftOf(order).setLinePlaces([0], { kind: "join", groupId: "g1" });
    await flush(el);
    await act(el, order, "send-all");

    expect(vi.mocked(api.submitDraft).mock.calls[1]![2]).toEqual({
      dining: "eat_in",
      submissionId: expect.any(String),
      expectedPartyRevision: 4,
      draftRevision: expect.any(Number),
      expectedEdit: { billId: "wo-4", editorVersion: 3, draftId: "draft-3", draftRevision: 1 },
      groups: [{ release: "hold", lineIds: [expect.any(String)], joinGroupId: "g1" }],
    });
    expect(drafts.sentGroups(vi.mocked(api.submitDraft).mock.calls[1]![2])).toEqual([
      { release: "hold", lines: [{ menuItemId: "offer-flan", quantity: "1" }] },
    ]);
    expect(server.groups).toHaveLength(1);
    expect(toast(el)?.open ?? false).toBe(false);
  });

  it("keeps a handheld on its table after a complete submission", async () => {
    const server = groupsServer();
    const { el } = await mountApp({
      ...server,
      getTill: vi.fn().mockResolvedValue({ ...till, courses: serviceCourses, formFactor: phone }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(shell(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const card =
      tabGrid(el)!.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!;
    await ring(el, card, beer);
    await fireAll(el, card);

    expect((shell(el) as HTMLElement & { activeScreen?: string }).activeScreen).toBe("order");
    expect(toast(el)?.open ?? false).toBe(false);
    expect(
      tabGrid(el)!.shadowRoot!.querySelector<TillTableOrderScreen>("till-table-order-screen")!
        .orderId,
    ).toBe("wo-4");
  });

  it("reloads and says so when another device changed the party first, and never sends again", async () => {
    const { el } = await mountApp({
      ...withCourses(),
      submitDraft: vi.fn().mockRejectedValue({ code: "party.out_of_date", partyId: "v1" }),
    });
    const order = await openPartyTable(el);
    await ring(el, order, beer);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    await fireAll(el, order);
    await flush(el);

    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    expect(draftOf(order).lineCount).toBe(1);
    expect(tableOrder(el)).toBe(order);
    expect(toast(el)?.open ?? false).toBe(false);
  });

  it("refuses to add to a held group while the groups could not be read, and reads them again", async () => {
    const listGroups = vi.fn().mockRejectedValue(new TypeError("offline"));
    const { el } = await mountApp({ ...withCourses(), listGroups });
    const order = await openPartyTable(el);
    const reads = listGroups.mock.calls.length;
    const round = new WorkingOrderStore();
    round.addProduct(flan, "1");

    emit(order, "submit-draft", {
      lines: [{ menuItemId: "offer-flan", quantity: "1" }],
      groups: [{ release: "hold", lineIndexes: [0] }],
      joinGroupId: "g1",
      store: round,
      sent: round.lines,
    });
    await flush(el);

    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(banner(el)!.textContent).toContain(t("table.error"));
    expect(listGroups).toHaveBeenCalledTimes(reads + 1);
    expect(round.lineCount).toBe(1);
  });

  it("still submits a first-order draft while the groups could not be read", async () => {
    const { el } = await mountApp({
      ...withCourses(),
      listGroups: vi.fn().mockRejectedValue(new TypeError("offline")),
    });
    const order = await openPartyTable(el);
    await ring(el, order, beer);
    await fireAll(el, order);
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(banner(el)).toBeNull();
  });
});

describe("till-app: a party's kitchen tickets that have not printed", () => {
  const problems: PrintProblem[] = [
    {
      workingOrderId: "wo-4",
      stationId: "st-1",
      stationName: "Cocina",
      printerIds: ["p-kitchen"],
      lineIds: [],
      since: "2026-09-27T10:00:00Z",
    },
    {
      workingOrderId: "wo-4",
      stationId: "st-2",
      stationName: "Barra",
      printerIds: ["p-bar"],
      lineIds: [],
      since: "2026-09-27T10:01:00Z",
    },
    {
      workingOrderId: "wo-check",
      stationId: "st-1",
      stationName: "Cocina",
      printerIds: ["p-kitchen"],
      lineIds: [],
      since: "2026-09-27T10:02:00Z",
    },
  ];
  const groupsWith = (printProblems: PrintProblem[]) => ({
    revision: 3,
    groups: [],
    printProblems,
    nextPrintCheckInMs: null,
  });

  it("an open table checks for an overdue ticket on time and recovers from a missed read with live updates connected", async () => {
    const stream = liveReadFixture();
    const listGroups = vi.fn().mockResolvedValue({ ...groupsWith([]), nextPrintCheckInMs: 120 });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { el } = await mountApp({ listGroups, readLiveEvents: stream.read });
      await flush(el);
      stream.event("ready");
      const order = await openPartyTable(el);
      const reads = listGroups.mock.calls.length;
      listGroups.mockRejectedValueOnce(new TypeError("Temporary network failure"));
      listGroups.mockResolvedValue(groupsWith(problems));
      await vi.advanceTimersByTimeAsync(119);
      expect(listGroups).toHaveBeenCalledTimes(reads);
      await vi.advanceTimersByTimeAsync(1);
      await flush(el);
      expect(listGroups).toHaveBeenCalledTimes(reads + 1);
      expect(order.printProblems).toEqual([]);
      await vi.advanceTimersByTimeAsync(15_000);
      await flush(el);
      expect(listGroups).toHaveBeenCalledTimes(reads + 2);
      expect(order.printProblems).toEqual(problems);
      listGroups.mockResolvedValue({ ...groupsWith([]), nextPrintCheckInMs: null });
      stream.event("change", JSON.stringify([{ type: "print_jobs" }]));
      await flush(el);
      expect(order.printProblems).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the order and menu sheet hide only the matching printer notice", async () => {
    const printerNotice = (printerId: string) => ({
      owner: "box",
      key: `printer.ticket_failed:${printerId}`,
      code: "printer.ticket_failed",
      severity: "warning",
      params: { printer: "Kitchen", printerId },
    });
    const notices = [printerNotice("p-kitchen"), printerNotice("p-other")];
    const { el } = await mountApp({
      getDeviceEquipment: vi.fn().mockResolvedValue({ ...NFC_EQUIPMENT, notices }),
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems.slice(0, 1))),
    });
    const order = await openPartyTable(el);
    const visible = () =>
      el.shadowRoot!.querySelector<TillNoticeStrip>("till-notice-strip")!.notices;
    expect(visible()).toEqual([notices[1]]);
    await showView(order, "menu", { ifShown: true });
    expect(visible()).toEqual([notices[1]]);
    emit(order, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    expect(visible()).toEqual(notices);
  });

  it("takes them from the groups read and makes no separate printing-problems request", async () => {
    const listPrintProblems = vi.fn();
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
      listPrintProblems,
    });
    const order = await openPartyTable(el);
    expect(api.listGroups).toHaveBeenCalledWith("v1");
    expect(listPrintProblems).not.toHaveBeenCalled();
    expect(order.printProblems).toEqual(problems);
  });

  it("gives them to an order shown as a card too", async () => {
    const { el } = await mountApp({
      ...onTablet(),
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(embeddedOrderCard(el)!.printProblems).toEqual(problems);
  });

  it("a failed read shows none, and the order still opens", async () => {
    const { el } = await mountApp({
      listPrintProblems: vi.fn().mockResolvedValue({ problems }),
      listGroups: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);
    expect(order.printProblems).toEqual([]);
    expect(order.orderId).toBe("wo-4");
  });

  it("Reprint reprints each bill through the kitchen reprint, then reads again, and the notice clears once none is left", async () => {
    const { el } = await mountApp({
      listGroups: vi
        .fn()
        .mockResolvedValueOnce(groupsWith(problems))
        .mockResolvedValue(groupsWith([])),
      reprintOrder: vi.fn().mockResolvedValue(undefined),
    });
    const order = await openPartyTable(el);
    expect(order.printProblems).toEqual(problems);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4", "wo-check"] });
    await flush(el);
    expect(vi.mocked(api.reprintOrder).mock.calls).toEqual([["wo-4"], ["wo-check"]]);
    expect(api.listGroups).toHaveBeenCalledTimes(2);
    expect(order.printProblems).toEqual([]);
    expect(banner(el)).toBeNull();
  });

  it("a refused Reprint says why and reads again", async () => {
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
      reprintOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
    });
    const order = await openPartyTable(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4", "wo-check"] });
    await flush(el);
    expect(api.reprintOrder).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toContain(codeMessage("working_order.not_found"));
    expect(api.listGroups).toHaveBeenCalledTimes(2);
  });

  const reprintButton = (order: TillTableOrderScreen) =>
    order.shadowRoot!.querySelector("[data-print-problem-reprint]");

  it("a second press while a Reprint runs sends nothing", async () => {
    let finish!: () => void;
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
      reprintOrder: vi.fn(
        () => new Promise<void>((resolve) => (finish = () => resolve(undefined))),
      ),
    });
    const order = await openPartyTable(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await flush(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await flush(el);
    finish();
    await flush(el);
    expect(vi.mocked(api.reprintOrder).mock.calls).toEqual([["wo-4"]]);
  });

  it("shows the queued reprint after a press and after reopening the table", async () => {
    const resent = problems.map((problem) => ({ ...problem, reprinting: true as const }));
    const listGroups = vi
      .fn()
      .mockResolvedValueOnce(groupsWith(problems))
      .mockResolvedValue(groupsWith(resent));
    const { el } = await mountApp({
      listGroups,
      reprintOrder: vi.fn().mockResolvedValue(undefined),
    });
    const order = await openPartyTable(el);
    expect(reprintButton(order)).not.toBeNull();
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4", "wo-check"] });
    await flush(el);
    expect(order.printProblems).toEqual(resent);
    expect(reprintButton(order)).toBeNull();
    emit(order, "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el);
    expect(reprintButton(tableOrder(el)!)).toBeNull();
    expect(tableOrder(el)!.printProblems).toEqual(resent);
  });

  it("a Reprint refused part way leaves the refused bill actionable", async () => {
    const partial = problems.map((problem) =>
      problem.workingOrderId === "wo-4" ? { ...problem, reprinting: true as const } : problem,
    );
    const { el } = await mountApp({
      listGroups: vi
        .fn()
        .mockResolvedValueOnce(groupsWith(problems))
        .mockResolvedValue(groupsWith(partial)),
      reprintOrder: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue({ code: "working_order.not_found" }),
    });
    const order = await openPartyTable(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4", "wo-check"] });
    await flush(el);
    expect(order.printProblems).toEqual(partial);
    expect(reprintButton(order)).not.toBeNull();
  });

  it("a Reprint that fails with no code says so in general words", async () => {
    const { el } = await mountApp({
      listGroups: vi.fn().mockResolvedValue(groupsWith(problems)),
      reprintOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openPartyTable(el);
    emit(order, "reprint-kitchen-tickets", { workingOrderIds: ["wo-4"] });
    await flush(el);
    expect(banner(el)!.textContent).toContain(codeMessage("server.internal"));
  });
});

describe("till-app: Current orders", () => {
  const noCurrentOrders = () => ({
    readCurrentOrders: vi.fn().mockResolvedValue({
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      revision: 3,
      reminder: null,
      groups: [],
      ungrouped: [],
    }),
  });
  const orders: CurrentOrders = {
    hasGroups: true,
    nextDisplayNumber: 2,
    retainedCourses: [],
    revision: 3,
    reminder: { groupId: "g2", dueAt: "2026-09-28T20:15:00.000Z" },
    groups: [
      {
        id: "g1",
        position: 1,
        displayNumber: 1,
        numberPartyId: "v1",
        state: "fired",
        firedAt: "2026-09-28T19:50:00.000Z",
        remindAt: null,
        sentAt: "2026-09-28T19:50:00.000Z",
        sentBy: "Luis",
        rows: [
          {
            billStatus: "open",
            netAmount: "30.00",
            readyAt: null,
            requestedAt: "2026-09-28T19:50:00.000Z",
            firedAt: "2026-09-28T19:50:00.000Z",
            lineId: "line-1",
            workingOrderId: "wo-4",
            lineNo: 1,
            courseId: null,
            name: "Vino",
            quantity: "1.000",
            unitPrecision: 0,
            servedQuantity: "0.000",
            servedAt: null,
            released: true,
            kitchen: null,
            note: null,
            extras: [],
          },
        ],
      },
    ],
    ungrouped: [],
  };

  it("reads the party's Current orders with its order and hands them to the screen", async () => {
    const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(orders) });
    const order = await openPartyTable(el);

    expect(api.readCurrentOrders).toHaveBeenCalledWith("v1");
    expect(order.currentOrders).toEqual(orders);
  });

  it.each([
    ["wo-4", 0],
    ["wo-check", 8],
  ] as const)(
    "splits a held party dish using its own bill %s observation",
    async (billId, editorVersion) => {
      const current = structuredClone(orders);
      current.groups[0]!.state = "held";
      current.groups[0]!.rows[0]!.workingOrderId = billId;
      const split = vi.fn().mockResolvedValue({ revision: 4 });
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(current),
        splitHeldLineIntoUnits: split,
        listDrafts: vi.fn(async (partyId: string) => {
          const snapshot = await drafts.listDrafts(partyId);
          snapshot.billEdits.find((edit) => edit.billId === "wo-check")!.editorVersion = 8;
          return snapshot;
        }),
      });
      const order = await openPartyTable(el);
      emit(order, "split-group-line", { lineId: "line-1" });
      await flush(el);
      expect(split).toHaveBeenCalledExactlyOnceWith("v1", "line-1", {
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        expectedEdit: { billId, editorVersion, draftId: null, draftRevision: null },
      });
      expect(order.orderId).toBe("wo-4");
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  describe("a held dish's split refused for its person", () => {
    /** A held dish on the bill on screen, whose split stays out until `refuse` is called. */
    async function splitOut() {
      const current = structuredClone(orders);
      current.groups[0]!.state = "held";
      current.groups[0]!.rows[0]!.workingOrderId = "wo-4";
      let refuse!: () => void;
      const split = vi.fn(
        () =>
          new Promise<never>((_resolve, reject) => {
            refuse = () => reject({ code: "session.person_not_signed_in", status: 409 });
          }),
      );
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(current),
        splitHeldLineIntoUnits: split,
      });
      emit(await openPartyTable(el), "split-group-line", { lineId: "line-1" });
      await flush(el);
      expect(split).toHaveBeenCalledOnce();
      return { el, refuse: () => refuse() };
    }

    it("locks the screen with no message, ending no server session and sending no read", async () => {
      const { el, refuse } = await splitOut();
      const reads = vi.mocked(api.listDrafts).mock.calls.length;

      refuse();
      await flush(el, 6);

      expect(lock(el)).not.toBeNull();
      expect(shell(el)).toBeNull();
      expect(banner(el)).toBeNull();
      expect(api.logout).not.toHaveBeenCalled();
      expect(vi.mocked(api.listDrafts).mock.calls.length).toBe(reads);
    });

    it("leaves the same person signed in when the refusal lands after a sign-out", async () => {
      const { el, refuse } = await splitOut();
      emit(shell(el), "logout");
      await flush(el, 6);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el, 6);

      refuse();
      await flush(el, 6);

      expect(lock(el)).toBeNull();
      expect(shell(el)).not.toBeNull();
      expect(banner(el)).toBeNull();
    });

    it.each([
      ["the next person", "p2", "Luis"],
      ["the same person", "p1", "Ana"],
    ])(
      "leaves %s signed in when the refusal lands after a restart with no sign-out",
      async (_who, id, name) => {
        const { el, refuse } = await splitOut();
        emit(shell(el), "device-unauthorized");
        await flush(el, 6);
        emit(lock(el), "logged-in", { personId: id, displayName: name, permissions: [] });
        await flush(el, 6);

        refuse();
        await flush(el, 6);

        expect(lock(el)).toBeNull();
        expect(shell(el)).not.toBeNull();
        expect(banner(el)).toBeNull();
      },
    );
  });

  it.each(["editor version", "draft identity", "draft revision", "API replacement"])(
    "does not renew a held split's observation after %s while its kitchen note saves",
    async (changed) => {
      const current = structuredClone(orders);
      current.groups[0]!.state = "held";
      if (changed === "draft identity" || changed === "draft revision")
        drafts.save("v1", {
          billId: "wo-4",
          draftId: null,
          revision: 0,
          lines: [
            {
              menuItemId: "retired-offer",
              quantity: "1",
              variantId: null,
              menuVersionId: null,
              courseId: null,
              makeAt: null,
              slot: 0,
              joinGroupId: null,
              afterGroupId: null,
              note: null,
              options: [],
              extras: [],
              noMerge: false,
            },
          ],
        });
      let changeObservation = false;
      const listDrafts = vi.fn(async (partyId: string) => {
        const snapshot = await drafts.listDrafts(partyId);
        if (changeObservation) {
          const edit = snapshot.billEdits.find((row) => row.billId === "wo-4")!;
          if (changed === "editor version") edit.editorVersion = 2;
          if (changed === "draft identity") {
            snapshot.drafts[0]!.id = "new-draft";
            edit.draftId = "new-draft";
            edit.editorVersion += 1;
          }
          if (changed === "draft revision") {
            snapshot.drafts[0]!.revision = 5;
            edit.draftRevision = 5;
          }
        }
        return snapshot;
      });
      let finish!: () => void;
      const split = vi.fn().mockResolvedValue({ revision: 5 });
      const setKitchenNote = vi.fn(
        () =>
          new Promise((resolve) => {
            finish = () =>
              resolve({
                scope: { partyId: "v1" },
                revision: 1,
                ownerRevision: 4,
                note: "Together",
              });
          }),
      );
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(current),
        splitHeldLineIntoUnits: split,
        listDrafts,
        setKitchenNote,
      });
      const order = await openPartyTable(el);
      const editor = order.shadowRoot!.querySelector("till-order-kitchen-note")!;
      emit(editor, "save-kitchen-note", {
        scopeKey: "party:v1",
        revision: 0,
        visit: editor.visit,
        note: "Together",
      });
      await flush(el);
      expect(setKitchenNote).toHaveBeenCalledOnce();
      emit(order, "split-group-line", { lineId: "line-1" });
      await flush(el);
      expect(split).not.toHaveBeenCalled();
      try {
        if (changed === "API replacement") el.api = stubApi({ ...api });
        else {
          changeObservation = true;
          const reads = listDrafts.mock.calls.length;
          window.dispatchEvent(new Event("focus"));
          await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
        }
        await flush(el, 6);
        if (changed === "editor version") expect(order.billEdit?.editorVersion).toBe(2);
        if (changed === "draft identity") expect(order.billEdit?.draftId).toBe("new-draft");
        if (changed === "draft revision") expect(order.billEdit?.draftRevision).toBe(5);
      } finally {
        finish();
      }
      await flush(el, 6);
      expect(split).not.toHaveBeenCalled();
      expect(order.groupCommandBusy).toBe(false);
      expect(order.orderId).toBe("wo-4");
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it("keeps the held split's original bill observation when only another bill changes", async () => {
    const current = structuredClone(orders);
    current.groups[0]!.state = "held";
    let changed = false;
    let finish!: () => void;
    const listDrafts = vi.fn(async (partyId: string) => {
      const snapshot = await drafts.listDrafts(partyId);
      if (changed) snapshot.billEdits.find((row) => row.billId === "wo-check")!.editorVersion = 8;
      return snapshot;
    });
    const split = vi.fn().mockResolvedValue({ revision: 5 });
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(current),
      splitHeldLineIntoUnits: split,
      listDrafts,
      setKitchenNote: vi.fn(
        () =>
          new Promise((resolve) => {
            finish = () =>
              resolve({
                scope: { partyId: "v1" },
                revision: 1,
                ownerRevision: 4,
                note: "Together",
              });
          }),
      ),
    });
    const order = await openPartyTable(el);
    const editor = order.shadowRoot!.querySelector("till-order-kitchen-note")!;
    emit(editor, "save-kitchen-note", {
      scopeKey: "party:v1",
      revision: 0,
      visit: editor.visit,
      note: "Together",
    });
    await flush(el);
    emit(order, "split-group-line", { lineId: "line-1" });
    await flush(el);
    expect(split).not.toHaveBeenCalled();
    try {
      changed = true;
      const reads = listDrafts.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
      await flush(el, 6);
    } finally {
      finish();
    }
    await flush(el, 6);
    expect(split).toHaveBeenCalledExactlyOnceWith("v1", "line-1", {
      submissionId: expect.any(String),
      expectedPartyRevision: 4,
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
    });
    expect(order.groupCommandBusy).toBe(false);
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("keeps another bill's newer observation when a refresh reports a lower version", async () => {
    const current = structuredClone(orders);
    current.groups[0]!.rows[0]!.workingOrderId = "wo-check";
    let reads = 0;
    const listDrafts = vi.fn(async (partyId: string) => {
      const snapshot = await drafts.listDrafts(partyId);
      snapshot.billEdits.find((edit) => edit.billId === "wo-check")!.editorVersion =
        ++reads === 1 ? 8 : 2;
      return snapshot;
    });
    const split = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(current),
      splitHeldLineIntoUnits: split,
      listDrafts,
    });
    const order = await openPartyTable(el);
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    expect(listDrafts).toHaveBeenCalledTimes(2);
    emit(order, "split-group-line", { lineId: "line-1" });
    await flush(el);
    expect(split).toHaveBeenCalledExactlyOnceWith("v1", "line-1", {
      submissionId: expect.any(String),
      expectedPartyRevision: 3,
      expectedEdit: { billId: "wo-check", editorVersion: 8, draftId: null, draftRevision: null },
    });
  });

  it("sends no split without an observation for the dish's bill", async () => {
    const current = structuredClone(orders);
    current.groups[0]!.rows[0]!.workingOrderId = "wo-missing";
    const split = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(current),
      splitHeldLineIntoUnits: split,
    });
    const order = await openPartyTable(el);
    emit(order, "split-group-line", { lineId: "line-1" });
    await flush(el);
    expect(split).not.toHaveBeenCalled();
    expect(order.orderId).toBe("wo-4");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("opens the order with no Current orders when their read fails", async () => {
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const order = await openPartyTable(el);

    expect(order.currentOrders).toBeNull();
    expect(order.lines).toEqual([tabLine]);
    expect(banner(el)).toBeNull();
  });

  it("hands them to the embedded order card too", async () => {
    const { el } = await mountApp({
      ...onTablet(),
      readCurrentOrders: vi.fn().mockResolvedValue(orders),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(embeddedOrderCard(el)!.currentOrders).toEqual(orders);
  });

  it("tells the embedded order card when Current orders could not be read", async () => {
    const { el } = await mountApp({
      ...onTablet(),
      readCurrentOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", { tableId: "t4", seated: true });
    await flush(el);

    expect(embeddedOrderCard(el)!.currentOrdersUnread).toBe(true);
  });

  it.each([
    [
      "serve-lines",
      { items: [{ lineId: "line-1", quantity: "1" }] },
      "markServed",
      [[{ lineId: "line-1", quantity: "1" }]],
    ],
    [
      "unserve-lines",
      { items: [{ lineId: "line-1", quantity: "1" }] },
      "unmarkServed",
      [[{ lineId: "line-1", quantity: "1" }]],
    ],
    ["serve-group", { groupId: "g1" }, "markGroupServed", ["g1"]],
    ["snooze-group", { groupId: "g2", minutes: 5 }, "snoozeGroup", ["g2", 5]],
    ["unsnooze-group", { groupId: "g2" }, "unsnoozeGroup", ["g2"]],
  ] as const)(
    "%s goes to the party under a fresh submission id at the revision shown, then reads Current orders again",
    async (type, detail, method, args) => {
      const { el } = await mountApp(noCurrentOrders());
      const order = await openPartyTable(el);
      const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;

      emit(order, type, detail);
      await flush(el);
      emit(order, type, detail);
      await flush(el);

      const sent = (api as unknown as Record<string, ReturnType<typeof vi.fn>>)[method]!;
      const command = { submissionId: expect.any(String), expectedPartyRevision: 3 };
      expect(sent.mock.calls[0]).toEqual(["v1", ...args, command]);
      // The second press carries the revision the first one answered, under an id of its own.
      expect(sent.mock.calls[1]).toEqual(["v1", ...args, { ...command, expectedPartyRevision: 4 }]);
      expect(sent.mock.calls[1]![args.length + 1].submissionId).not.toBe(
        sent.mock.calls[0]![args.length + 1].submissionId,
      );
      expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 2);
      expect(banner(el)).toBeNull();
    },
  );

  it("reloads Current orders and says what changed when another device changed the party first, never sending the press again", async () => {
    const markServed = vi
      .fn()
      .mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1", revision: 5 })
      .mockResolvedValue({ revision: 6 });
    const { other, getTablesState } = floorThat(
      [table4, table9],
      [seated({}, { revision: 5 }), table9],
    );
    const { el } = await mountApp({ ...noCurrentOrders(), markServed, getTablesState });
    const order = await openPartyTable(el);
    other.acted = true;
    const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;
    const items = [{ lineId: "line-1", quantity: "1" }];

    emit(order, "serve-lines", { items });
    await flush(el);

    expect(markServed).toHaveBeenCalledOnce();
    expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 1);
    const text = banner(el)!.textContent!;
    expect(text).toContain(t("party.changed").replace("{table}", "4"));
    expect(text).toContain(t("party.changed_other"));
    expect(text).not.toContain("Check it and try again.");

    emit(tableOrder(el)!, "serve-lines", { items });
    await flush(el);
    expect(markServed).toHaveBeenLastCalledWith("v1", items, {
      submissionId: expect.any(String),
      expectedPartyRevision: 5,
    });
  });

  it("tells the screen when Current orders could not be read, and when they could", async () => {
    const readCurrentOrders = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(orders);
    const { el } = await mountApp({ readCurrentOrders });
    const order = await openPartyTable(el);
    expect(order.currentOrdersUnread).toBe(true);

    emit(order, "serve-lines", { items: [{ lineId: "line-1", quantity: "1" }] });
    await flush(el);

    expect(tableOrder(el)!.currentOrdersUnread).toBe(false);
    expect(tableOrder(el)!.currentOrders).toEqual(orders);
  });

  it("offers Undo only after serving succeeds and reverses the exact confirmed quantities", async () => {
    let accept!: (answer: { revision: number }) => void;
    const markServed = vi.fn(
      () =>
        new Promise<{ revision: number }>((resolve) => {
          accept = resolve;
        }),
    );
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(orders),
      markServed,
    });
    const order = await openPartyTable(el);
    const items = [{ lineId: "line-1", quantity: "0.5" }];
    const notice = () => el.shadowRoot!.querySelector<WtToast>("[data-served-toast]");

    emit(order, "serve-lines", { items });
    await flush(el);
    expect(markServed).toHaveBeenCalledOnce();
    expect(notice()?.open ?? false).toBe(false);
    // The caller's array is not the command receipt.
    items[0]!.quantity = "9";
    accept({ revision: 4 });
    await flush(el);

    expect(notice()?.open).toBe(true);
    expect(notice()?.message).toContain("Vino");
    notice()!.querySelector<HTMLElement>("[data-undo-served]")!.click();
    await flush(el);
    expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
      "v1",
      [{ lineId: "line-1", quantity: "0.5" }],
      { submissionId: expect.any(String), expectedPartyRevision: 4 },
    );
    expect(notice()?.open ?? false).toBe(false);
  });

  it("names each served dish once, in the order first served", async () => {
    const state = structuredClone(orders);
    const line = state.groups[0]!.rows[0]!;
    state.groups[0]!.rows = [
      { ...line, lineId: "line-1", name: "Bravas" },
      { ...line, lineId: "line-2", lineNo: 2, name: "Croquettes" },
      { ...line, lineId: "line-3", lineNo: 3, name: "Croquettes" },
    ];
    const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(state) });
    const notice = () => el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;

    emit(await openPartyTable(el), "serve-lines", {
      items: [
        { lineId: "line-2", quantity: "1" },
        { lineId: "line-3", quantity: "1" },
      ],
    });
    await flush(el);
    expect(notice().message).toBe("Croquettes · Served");

    emit(tableOrder(el)!, "serve-lines", {
      items: [
        { lineId: "line-1", quantity: "1" },
        { lineId: "line-2", quantity: "1" },
        { lineId: "line-3", quantity: "1" },
      ],
    });
    await flush(el);
    expect(notice().message).toBe("Bravas · Croquettes · Served");
  });

  describe("native sent rows integration", () => {
    for (const presentation of ["wide", "narrow"] as const) {
      it.each(["row", "all", "fire"] as const)(
        `native ${presentation} POS repeated Sent %s presses wait for the accepted reply`,
        async (action) => {
          const state = structuredClone(orders);
          state.reminder = null;
          state.groups[0]!.rows[0]!.quantity = "2.000";
          state.groups[0]!.rows[0]!.servedQuantity = "1.000";
          state.groups.push({
            ...state.groups[0]!,
            id: "g2",
            position: 2,
            displayNumber: 2,
            state: action === "fire" ? "held" : "fired",
            firedAt: action === "fire" ? null : state.groups[0]!.firedAt,
            rows: [
              {
                ...state.groups[0]!.rows[0]!,
                lineId: "line-2",
                lineNo: 2,
                name: "Steak",
                quantity: action === "fire" ? "2.000" : "3.000",
                servedQuantity: action === "fire" ? "0.000" : "1.000",
                firedAt: action === "fire" ? null : state.groups[0]!.firedAt,
                released: action !== "fire",
              },
            ],
          });
          let accept!: () => void;
          const pending = new Promise<{ revision: number }>((resolve) => {
            accept = () => {
              state.revision = 4;
              if (action === "fire") {
                state.groups[1]!.state = "fired";
                state.groups[1]!.rows[0]!.released = true;
              } else {
                state.groups[0]!.rows[0]!.servedQuantity = "2.000";
              }
              resolve({ revision: 4 });
            };
          });
          const send = vi.fn(() => pending);
          const { el } = await mountApp({
            getTill: vi.fn().mockResolvedValue(till),
            readCurrentOrders: vi.fn(async () => structuredClone(state)),
            listGroups: vi.fn(async () => ({
              revision: state.revision,
              groups: state.groups.map((group) => ({
                ...group,
                courseIds: [],
                lineIds: group.rows.map((row) => row.lineId),
                summary: group.rows[0]!.name,
              })),
              printProblems: [],
            })),
            [action === "fire" ? "fireGroup" : "markServed"]: send,
            smallScreen: presentation === "narrow",
          });
          const order = await openPartyTable(el);
          const panel = await visiblePanel(order);
          const before = structuredClone(order.currentOrders);
          const control = (selector: string) =>
            panel.shadowRoot!.querySelector<HTMLElement>(selector)!;
          const native = (element: HTMLElement) =>
            element instanceof HTMLButtonElement
              ? element
              : element.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
          // Line 1 has one portion left, so its open row offers Serve 1 alone.
          await openSentRow(panel, "line-1");
          const lineOneServe =
            '[data-sent-row="line-1"] + [data-sent-open] [data-sent-serve="one"]';
          expect(
            panel.shadowRoot!.querySelectorAll(
              'li:has([data-sent-row="line-1"]) [data-sent-serve]',
            ),
          ).toHaveLength(1);
          try {
            let target: HTMLButtonElement;
            if (action === "fire") {
              await userEvent.click(control('[data-group-fire="g2"]'));
              await flush(el);
              expect(send).not.toHaveBeenCalled();
              target = native(order.shadowRoot!.querySelector<HTMLElement>("[data-fire-confirm]")!);
            } else {
              target = native(
                control(
                  action === "row" ? lineOneServe : '[data-sent-section="g1"] [data-serve-all]',
                ),
              );
            }
            if (action === "fire") {
              // The confirm's first press closes its dialog, so a double click's second press
              // lands on whatever the layout puts under it: the press repeated is Fire's own.
              await userEvent.click(target);
              await flush(el);
              await userEvent.click(native(control('[data-group-fire="g2"]')), { force: true });
              await flush(el);
              expect(order.shadowRoot!.querySelector<WtDialog>("[data-fire-dialog]")!.open).toBe(
                false,
              );
            } else await userEvent.dblClick(target);
            await flush(el);
            expect(send).toHaveBeenCalledExactlyOnceWith(
              "v1",
              action === "fire" ? "g2" : [{ lineId: "line-1", quantity: "1" }],
              { submissionId: expect.any(String), expectedPartyRevision: 3 },
              ...(action === "fire" ? [{ signal: expect.any(AbortSignal) }] : []),
            );
            expect(order.currentOrders).toEqual(before);
            expect(
              el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")?.open ?? false,
            ).toBe(false);
            for (const button of panel.shadowRoot!.querySelectorAll<HTMLElement>(
              "[data-sent-serve],[data-sent-more],[data-sent-details],[data-serve-all],[data-group-fire]",
            )) {
              expect(native(button).disabled).toBe(true);
            }
            await userEvent.click(native(control(lineOneServe)), { force: true });
            await flush(el);
            expect(send).toHaveBeenCalledOnce();
            expect(api.fireGroup).toHaveBeenCalledTimes(action === "fire" ? 1 : 0);
            expect(api.markServed).toHaveBeenCalledTimes(action === "fire" ? 0 : 1);

            accept();
            await flush(el, 6);
            expect(order.currentOrders!.revision).toBe(4);
            expect(order.currentOrders!.groups).toEqual(state.groups);
            if (action === "all") {
              const toast = el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;
              expect(toast.open).toBe(true);
              await userEvent.click(toast.querySelector<HTMLElement>("[data-undo-served]")!);
              await flush(el);
              expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
                "v1",
                [{ lineId: "line-1", quantity: "1" }],
                { submissionId: expect.any(String), expectedPartyRevision: 4 },
              );
            }
            const mark = vi.mocked(api.markServed);
            mark.mockResolvedValue({ revision: 5 });
            // Line 2 has two portions left: Serve 2 sends both.
            if (action === "all")
              await userEvent.click(native(control('[data-sent-section="g2"] [data-serve-all]')));
            else await serveSentRow(panel, "line-2", "rest");
            await flush(el);
            expect(mark).toHaveBeenCalledTimes(action === "fire" ? 1 : 2);
            expect(mark).toHaveBeenLastCalledWith("v1", [{ lineId: "line-2", quantity: "2" }], {
              submissionId: expect.any(String),
              expectedPartyRevision: 4,
            });
            expect(banner(el)).toBeNull();
            expect(drafts.saveDraft).not.toHaveBeenCalled();
            expect(drafts.takeOverDraft).not.toHaveBeenCalled();
          } finally {
            accept();
            await flush(el);
          }
        },
      );
    }

    describe.each(["light", "dark"] as const)("native Undo served in %s", (theme) => {
      it.each([
        ["en", 390],
        ["es", 390],
        ["en", 1280],
        ["es", 1280],
      ] as const)(
        "the how-many window's buttons are touch-sized and on screen in %s at %i",
        async (locale, width) => {
          const oldWidth = innerWidth,
            oldHeight = innerHeight;
          await page.viewport(width, 900);
          const state = structuredClone(orders);
          state.reminder = null;
          const row = state.groups[0]!.rows[0]!;
          row.quantity = "4.000";
          row.servedQuantity = "3.000";
          const unmarkServed = vi.fn(async () => {
            row.servedQuantity = "1.000";
            state.revision = 4;
            return { revision: 4 };
          });
          try {
            const { el, host } = await mountApp({
              getTill: vi.fn().mockResolvedValue({
                ...till,
                formFactor: width === 390 ? "phone-portrait" : "till",
              }),
              readCurrentOrders: vi.fn(async () => structuredClone(state)),
              unmarkServed,
            });
            host.setAttribute("data-theme", theme);
            await toFloor(el);
            setLocale(locale);
            await flush(el);
            emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
            await flush(el);
            const order = tableOrder(el)!;
            await expect.poll(() => shownView(order) === "order").toBe(width === 390);
            const panel = await visiblePanel(order);
            await openSentDetails(panel, "line-1");
            await flush(el);
            await userEvent.click(
              panel.shadowRoot!.querySelector<HTMLElement>("[data-sent-line-unserve]")!,
            );
            await flush(el);
            const dialog = order.shadowRoot!.querySelector<HTMLElement>("[data-serve-dialog]")!;
            const count = () => countShown(undoServedCount(order));
            const control = (name: string) => {
              if (name === "inc" || name === "dec") {
                return countButton(undoServedCount(order), name === "inc" ? 1 : -1);
              }
              return dialog
                .querySelector<HTMLElement>(`[data-serve-${name}]`)!
                .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
            };
            expect(innerWidth).toBe(width);
            expect(dialog.hasAttribute("open")).toBe(true);
            expect(count()).toBe("3");
            expect(control("inc").disabled).toBe(true);
            for (const name of ["inc", "dec", "dismiss", "confirm"]) {
              const button = control(name);
              const rect = button.getBoundingClientRect();
              expect(button.checkVisibility()).toBe(true);
              expect(rect.width).toBeGreaterThanOrEqual(44);
              expect(rect.height).toBeGreaterThanOrEqual(44);
              expect(rect.left).toBeGreaterThanOrEqual(0);
              expect(rect.right).toBeLessThanOrEqual(width);
            }
            await userEvent.click(control("dec"));
            await flush(el);
            expect(count()).toBe("2");
            expect(control("inc").disabled).toBe(false);
            await expect
              .element(control("confirm"))
              .toHaveAccessibleName(locale === "es" ? "Deshacer 2" : "Undo 2");
            await expectNoA11yViolations(dialog);
            // One press: the dialog closes on it, so a second would land on whatever lies beneath.
            await userEvent.click(control("confirm"));
            await expect.poll(() => unmarkServed.mock.calls.length).toBe(1);
            expect(unmarkServed).toHaveBeenCalledExactlyOnceWith(
              "v1",
              [{ lineId: "line-1", quantity: "2" }],
              { submissionId: expect.any(String), expectedPartyRevision: 3 },
            );
          } finally {
            cleanupWidgets();
            setLocale("en");
            await page.viewport(oldWidth, oldHeight);
          }
        },
      );
    });

    describe("serving from the opened row", () => {
      /** Table 4 with a fired dish of three, none served, whose list follows each serve. */
      async function openThree(locale: "en" | "es") {
        const state = structuredClone(orders);
        state.reminder = null;
        const row = state.groups[0]!.rows[0]!;
        row.quantity = "3.000";
        const served = () => Number(row.servedQuantity);
        const markServed = vi.fn(async (_party: string, items: { quantity: string }[]) => {
          row.servedQuantity = (served() + Number(items[0]!.quantity)).toFixed(3);
          state.revision += 1;
          return { revision: state.revision };
        });
        const unmarkServed = vi.fn(async (_party: string, items: { quantity: string }[]) => {
          row.servedQuantity = (served() - Number(items[0]!.quantity)).toFixed(3);
          state.revision += 1;
          return { revision: state.revision };
        });
        const { el } = await mountApp({
          readCurrentOrders: vi.fn(async () => structuredClone(state)),
          markServed,
          unmarkServed,
        });
        await toFloor(el);
        setLocale(locale);
        await flush(el);
        emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
        await flush(el);
        const panel = await visiblePanel(tableOrder(el)!);
        const box = await openSentRow(panel, "line-1");
        const split = () => {
          const root = panel.shadowRoot!;
          return ["fired", "served"].map(
            (state) =>
              root.querySelector(`[data-${state}-line="line-1"] .row-qty`)?.textContent?.trim() ??
              null,
          );
        };
        const serveOne = () => box.querySelector<HTMLButtonElement>('[data-sent-serve="one"]')!;
        return { el, panel, box, split, serveOne, markServed, unmarkServed };
      }

      afterEach(() => setLocale("en"));

      it("serves two of three by Serve 1 twice, one request a press, and Undo takes back the last", async () => {
        const { el, box, split, serveOne, markServed, unmarkServed } = await openThree("en");
        expect(split()).toEqual(["3", null]);
        const serves = [...box.querySelectorAll<HTMLButtonElement>("[data-sent-serve]")];
        expect(serves.map((button) => button.textContent!.trim())).toEqual(["Serve 1", "Serve 3"]);
        for (const button of serves) {
          expect(button.checkVisibility()).toBe(true);
          expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
          expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
        }

        await userEvent.click(serveOne());
        await flush(el, 6);
        expect(markServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
        );
        await expect.poll(split).toEqual(["2", "1"]);

        await userEvent.click(serveOne());
        await flush(el, 6);
        expect(markServed).toHaveBeenCalledTimes(2);
        expect(markServed).toHaveBeenLastCalledWith("v1", [{ lineId: "line-1", quantity: "1" }], {
          submissionId: expect.any(String),
          expectedPartyRevision: 4,
        });
        await expect.poll(split).toEqual(["1", "2"]);
        expect(
          [...box.querySelectorAll("[data-sent-serve]")].map((b) => b.textContent!.trim()),
        ).toEqual(["Serve 1"]);

        const toast = el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;
        expect(toast.open).toBe(true);
        await userEvent.click(toast.querySelector<HTMLElement>("[data-undo-served]")!);
        await flush(el, 6);
        expect(unmarkServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 5 },
        );
        await expect.poll(split).toEqual(["2", "1"]);
        expect(markServed).toHaveBeenCalledTimes(2);
        expect(toast.open).toBe(false);
      });

      it("identifies the separate served portion in Spanish", async () => {
        const { el, panel, split, serveOne } = await openThree("es");
        expect(split()).toEqual(["3", null]);
        expect(serveOne().textContent!.trim()).toBe(es["table.row_serve_n"].replace("{n}", "1"));
        await userEvent.click(serveOne());
        await flush(el, 6);
        await expect.poll(split).toEqual(["2", "1"]);
        const served = panel.shadowRoot!.querySelector(
          '[data-served-line="line-1"] [data-sent-row]',
        );
        expect(served).toHaveAccessibleName(expect.stringContaining(es["table.row_served"]));
      });

      it("serves one of three by opening the row, which unfolds it, and opening one dish", async () => {
        const { el, panel, markServed } = await openThree("en");
        const root = panel.shadowRoot!;
        const row = root.querySelector<HTMLElement>(
          'li:not([data-sent-portion]) [data-sent-row="line-1"]',
        )!;
        expect(row.getAttribute("aria-expanded")).toBe("true");
        const portions = () => [...root.querySelectorAll<HTMLElement>("li[data-sent-portion]")];
        expect(portions()).toHaveLength(3);
        await userEvent.click(portions()[1]!.querySelector<HTMLElement>("[data-sent-row]")!);
        await panel.updateComplete;
        const open = root.querySelector<HTMLElement>("li[data-open]")!;
        expect(open.hasAttribute("data-sent-portion")).toBe(true);
        // Nothing of it served yet, so the dish's second line draws no count, as its closed row.
        expect(open.querySelector(".row-more")).toBeNull();
        expect(
          [...open.querySelectorAll("[data-sent-serve]")].map((each) => each.textContent!.trim()),
        ).toEqual(["Serve 1"]);
        expect(open.querySelector("[data-sent-more]")).not.toBeNull();
        await userEvent.click(open.querySelector<HTMLElement>('[data-sent-serve="one"]')!);
        await flush(el, 6);
        expect(markServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
        );
        await expect.poll(() => portions().length).toBe(2);
        expect(
          root
            .querySelector('[data-served-line="line-1"]:not([data-sent-portion]) .row-qty')
            ?.textContent?.trim(),
        ).toBe("1");
        expect(row.getAttribute("aria-expanded")).toBe("true");
      });

      /** Table 4's dish of three sent as three one-portion lines, the first served. Serving a line
       * makes it no longer movable, in its kitchen record as on its bill line, and the bill's lines
       * are read back at once but the current orders `late` ms later, as the app can draw them, so
       * for that time the served line would stand apart from the rest. */
      async function threeLines(late = 50) {
        const state = structuredClone(orders);
        state.reminder = null;
        const first = state.groups[0]!.rows[0]!;
        const lineIds = ["line-1", "line-2", "line-3"];
        state.groups[0]!.rows = lineIds.map((lineId, index) => ({
          ...first,
          lineId,
          lineNo: index + 1,
          servedQuantity: index === 0 ? "1.000" : "0.000",
          servedAt: index === 0 ? "2026-09-28T19:55:00.000Z" : null,
          kitchen: {
            state: "queued",
            phase: "waiting",
            requestedAt: first.requestedAt,
            firedAt: first.firedAt,
            stationId: null,
            movable: index !== 0,
          },
        }));
        const lines: TabLine[] = state.groups[0]!.rows.map((row) => ({
          ...tabLine,
          id: row.lineId,
          lineNo: row.lineNo,
          portion: true,
          priceQuantity: "1.000",
          unitPrecision: 0,
          sentAt: row.firedAt,
          firedAt: row.firedAt,
          state: row.kitchen!.state,
          servedAt: row.servedAt,
          movable: row.kitchen!.movable,
        }));
        let ordersLate = false;
        const markServed = vi.fn(async (_party: string, items: { lineId: string }[]) => {
          for (const { lineId } of items) {
            const row = state.groups[0]!.rows.find((each) => each.lineId === lineId)!;
            row.servedQuantity = "1.000";
            row.servedAt = "2026-09-28T20:00:00.000Z";
            row.kitchen!.movable = false;
            Object.assign(
              lines.find((line) => line.id === lineId)!,
              {
                servedAt: row.servedAt,
                movable: false,
              },
            );
          }
          state.revision += 1;
          ordersLate = true;
          return { revision: state.revision };
        });
        let billReply: Promise<void> | undefined;
        /** Another till's Undo of the first line's serve, whose bill's lines this till reads only
         * once `reply` settles. */
        const undoFirstOnPeer = (reply: Promise<void>) => {
          billReply = reply;
          const row = state.groups[0]!.rows[0]!;
          Object.assign(row, { servedAt: null, servedQuantity: "0.000" });
          row.kitchen!.movable = true;
          Object.assign(lines[0]!, { servedAt: null, movable: true });
          state.revision += 1;
        };
        const { el } = await mountApp({
          getTabLines: vi.fn(async () => {
            await billReply;
            return { lines: structuredClone(lines), revision: 0 };
          }),
          readCurrentOrders: vi.fn(async () => {
            const read = structuredClone(state);
            if (ordersLate) await new Promise((resolve) => setTimeout(resolve, late));
            return read;
          }),
          markServed,
        });
        const order = await openPartyTable(el);
        const panel = await visiblePanel(order);
        return { el, order, panel, markServed, undoFirstOnPeer };
      }

      it("keeps an opened served portion open through another till's Undo when the current orders are read before the bill's lines", async () => {
        const { el, order, panel, undoFirstOnPeer } = await threeLines();
        const root = panel.shadowRoot!;
        await userEvent.click(root.querySelector<HTMLElement>('[data-sent-unfold="line-2"]')!);
        await panel.updateComplete;
        const served = await openSentRow(panel, "line-1", "served");
        const open = () =>
          root.querySelector("li[data-open] [data-sent-row]")?.getAttribute("data-sent-row") ??
          null;
        expect(open()).toBe("line-1");
        expect(served.querySelector("[data-sent-row]")).toHaveAccessibleName(
          expect.stringContaining("Served"),
        );
        let answerBill = () => {};
        undoFirstOnPeer(new Promise<void>((resolve) => (answerBill = resolve)));
        const between: (string | null)[] = [];
        try {
          window.dispatchEvent(new Event("focus"));
          await expect.poll(() => order.currentOrders?.revision).toBe(4);
          await flush(el);
          await panel.updateComplete;
          expect(panel.lines.find((line) => line.id === "line-1")?.servedAt).not.toBeNull();
          between.push(open());
        } finally {
          answerBill();
        }
        await expect
          .poll(() => panel.lines.find((line) => line.id === "line-1")?.servedAt)
          .toBeNull();
        await panel.updateComplete;
        expect({
          between,
          agreed: open(),
          portions: root.querySelectorAll("li[data-sent-portion]").length,
        }).toEqual({ between: ["line-1"], agreed: "line-1", portions: 3 });
      });

      it("keeps a row of three one-portion lines open after Serve 1 when the bill's lines are read before its current orders", async () => {
        const { el, order, panel, markServed } = await threeLines();
        const box = await openSentRow(panel, "line-2");
        const openRows = () =>
          [...panel.shadowRoot!.querySelectorAll<HTMLElement>("li[data-open]")].map((li) => [
            li.querySelector("[data-sent-row]")!.getAttribute("data-sent-row"),
            li.querySelector(".row-qty")?.textContent!.trim(),
            [...li.querySelectorAll("[data-sent-serve]")].map((b) => b.textContent!.trim()),
          ]);
        expect(openRows()).toEqual([["line-2", "2", ["Serve 1", "Serve 2"]]]);

        await userEvent.click(box.querySelector<HTMLButtonElement>('[data-sent-serve="one"]')!);
        await expect.poll(() => order.currentOrders?.revision).toBe(4);
        await flush(el);
        await panel.updateComplete;
        expect(markServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-2", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
        );
        expect(openRows()).toEqual([["line-3", "1", ["Serve 1"]]]);
      });

      it("paints an unfolded dish's box in every frame between Serve 1 and its current orders", async () => {
        // Long enough for the test browser, whose frames come 13 to 120 ms apart, to draw several.
        const { el, order, panel } = await threeLines(500);
        const root = panel.shadowRoot!;
        await userEvent.click(root.querySelector<HTMLElement>('[data-sent-unfold="line-2"]')!);
        await panel.updateComplete;
        const serving = () =>
          root
            .querySelector<HTMLElement>('[data-sent-portion] [data-sent-row="line-3"]')
            ?.closest("li");
        await userEvent.click(serving()!.querySelector<HTMLElement>("[data-sent-row]")!);
        await panel.updateComplete;
        await userEvent.click(
          root.querySelector<HTMLElement>('li[data-open] [data-sent-serve="one"]')!,
        );
        // What is drawn at an animation frame is what that frame paints: sample each frame until
        // the current orders arrive, and keep those drawn from the new lines and the old orders.
        const between: [boolean, boolean | undefined][] = [];
        for (let frame = 0; frame < 600 && order.currentOrders?.revision === 3; frame += 1) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const served = panel.lines.find((line) => line.id === "line-3")?.servedAt ?? null;
          if (served !== null && order.currentOrders?.revision === 3)
            between.push([
              serving()?.hasAttribute("data-open") === true,
              serving()?.querySelector<HTMLButtonElement>('[data-sent-serve="one"]')?.disabled,
            ]);
        }
        expect(between.length).toBeGreaterThan(0);
        // Drawn, its Serve 1 disabled while the list is busy with the serve.
        expect(between).toEqual(between.map(() => [true, true]));
        await expect.poll(() => order.currentOrders?.revision).toBe(4);
        await flush(el);
        await panel.updateComplete;
        const open = root.querySelector('li[data-open][data-served-line="line-3"]');
        expect(open).not.toBeNull();
        expect(open!.querySelector("[data-sent-row]")).toHaveAccessibleName(
          expect.stringContaining("Served"),
        );
      });
    });

    async function visiblePanel(order: TillTableOrderScreen): Promise<TillSentOrders> {
      await order.updateComplete;
      await showView(order, "order", { ifShown: true });
      const panel = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await panel.updateComplete;
      return panel;
    }
    it.each(["till", "phone-portrait"] as const)(
      "a native %s held-heading reorder sends every bill's groups once and refreshes their positions",
      async (formFactor) => {
        let moved = false;
        const held = (id: string, position: number, displayNumber: number, billId: string) => ({
          ...orders.groups[0]!,
          id,
          position,
          displayNumber,
          state: "held" as const,
          firedAt: null,
          rows: orders.groups[0]!.rows.map((row) => ({
            ...row,
            lineId: `${id}-food`,
            workingOrderId: billId,
            released: false,
            requestedAt: null,
            firedAt: null,
          })),
        });
        const read = (): CurrentOrders => ({
          ...orders,
          revision: moved ? 4 : 3,
          reminder: null,
          nextDisplayNumber: 32,
          groups: [
            held("g2", moved ? 3 : 2, 12, "wo-4"),
            held("g3", moved ? 2 : 3, 31, "wo-check"),
            held("g4", 4, 4, "wo-4"),
          ],
        });
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue(till),
          readCurrentOrders: vi.fn(async () => read()),
          listGroups: vi.fn(async () => ({
            revision: read().revision,
            groups: read().groups.map((group) => ({
              ...group,
              courseIds: [],
              lineIds: group.rows.map((row) => row.lineId),
              summary: group.rows[0]!.name,
            })),
            printProblems: [],
          })),
          reorderGroups: vi.fn(async () => {
            moved = true;
            return { revision: 4 };
          }),
          smallScreen: formFactor === "phone-portrait",
        });
        const order = await openPartyTable(el);
        const panel = await visiblePanel(order);
        const more = panel.shadowRoot!.querySelector<
          HTMLElement & { updateComplete: Promise<unknown> }
        >('[data-group-more="g2"]')!;
        await more.updateComplete;
        await userEvent.click(more.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
        await userEvent.click(more.querySelector<HTMLElement>("[data-group-later]")!);
        await flush(el);
        expect(api.reorderGroups).toHaveBeenCalledExactlyOnceWith("v1", ["g3", "g2", "g4"], {
          submissionId: expect.any(String),
          expectedPartyRevision: 3,
        });
        expect(tableOrder(el)!.currentOrders!.revision).toBe(4);
        expect(
          tableOrder(el)!.groups.map((group) => [group.id, group.position, group.displayNumber]),
        ).toEqual([
          ["g2", 3, 12],
          ["g3", 2, 31],
          ["g4", 4, 4],
        ]);
        expect(banner(el)).toBeNull();
      },
    );
    it.each(["till", "phone-portrait"] as const)(
      "a native %s opened row's Serve 1 serves once and Undo sends that accepted quantity",
      async (formFactor) => {
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue(till),
          readCurrentOrders: vi.fn().mockResolvedValue(orders),
          smallScreen: formFactor === "phone-portrait",
        });
        const order = await openPartyTable(el);
        const panel = await visiblePanel(order);
        const target = await sentServeButton(panel, "line-1", "one");
        expect(target.checkVisibility()).toBe(true);
        await userEvent.click(target);
        await flush(el);
        expect(api.markServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 3 },
        );
        const toast = el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;
        expect(toast.open).toBe(true);
        await userEvent.click(toast.querySelector<HTMLElement>("[data-undo-served]")!);
        await flush(el);
        expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "1" }],
          { submissionId: expect.any(String), expectedPartyRevision: 4 },
        );
        expect(toast.open).toBe(false);
      },
    );
    it("a held-group native Fire reaches the API only after its table confirmation", async () => {
      const held = {
        ...orders.groups[0]!,
        id: "g2",
        state: "held" as const,
        firedAt: null,
        rows: orders.groups[0]!.rows.map((row) => ({
          ...row,
          released: false,
          requestedAt: null,
          firedAt: null,
        })),
      };
      const group: OrderGroup = { ...held, courseIds: [], lineIds: ["line-1"], summary: "Vino ×1" };
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue({ ...orders, reminder: null, groups: [held] }),
        listGroups: vi.fn().mockResolvedValue({ revision: 3, groups: [group], printProblems: [] }),
      });
      const order = await openPartyTable(el);
      const panel = await visiblePanel(order);
      await userEvent.click(
        panel.shadowRoot!.querySelector<HTMLElement>('[data-group-fire="g2"]')!,
      );
      await flush(el);
      expect(api.fireGroup).not.toHaveBeenCalled();
      const dialog = order.shadowRoot!.querySelector<HTMLElement>("[data-fire-dialog]")!;
      expect(dialog.hasAttribute("open")).toBe(true);
      expect(dialog.textContent).toContain("Vino ×1");
      await userEvent.click(dialog.querySelector<HTMLElement>("[data-fire-confirm]")!);
      await flush(el);
      expect(api.fireGroup).toHaveBeenCalledExactlyOnceWith(
        "v1",
        "g2",
        {
          submissionId: expect.any(String),
          expectedPartyRevision: 3,
        },
        { signal: expect.any(AbortSignal) },
      );
    });
    it("shows ready food on its row, and again on re-entering the same bill", async () => {
      const ready = {
        ...orders,
        reminder: null,
        groups: orders.groups.map((group) => ({
          ...group,
          rows: group.rows.map((row) => ({ ...row, readyAt: "2026-09-28T20:14:00Z" })),
        })),
      };
      const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(ready) });
      const first = await openPartyTable(el);
      const panel = await visiblePanel(first);
      const readyOn = (sent: TillSentOrders) =>
        sent.shadowRoot!.querySelector<HTMLElement>('[data-fired-line="line-1"] .row-ready');
      expect(readyOn(panel)!.checkVisibility()).toBe(true);
      expect(readyOn(panel)!.textContent!.trim()).toMatch(/^Ready /);
      expect(panel.shadowRoot!.querySelectorAll('[aria-expanded="false"]').length).toBeGreaterThan(
        0,
      );
      expect(panel.shadowRoot!.querySelector('[aria-expanded="true"], [data-open]')).toBeNull();
      emit(first, "back-to-floor");
      await waitForTableExit(el);
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const reopened = tableOrder(el)!;
      await reopened.updateComplete;
      const next = reopened.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await next.updateComplete;
      expect(readyOn(next)!.checkVisibility()).toBe(true);
      expect(readyOn(next)!.textContent!.trim()).toMatch(/^Ready /);
      expect(next.shadowRoot!.querySelectorAll('[aria-expanded="false"]').length).toBeGreaterThan(
        0,
      );
      expect(next.shadowRoot!.querySelector('[aria-expanded="true"], [data-open]')).toBeNull();
      expect(api.markServed).not.toHaveBeenCalled();
    });
  });

  describe("serve Undo", () => {
    const notice = (el: TillApp) => el.shadowRoot!.querySelector<WtToast>("[data-served-toast]")!;
    const undo = (el: TillApp) => notice(el).querySelector<HTMLElement>("[data-undo-served]")!;
    const items = [{ lineId: "line-1", quantity: "1" }];
    async function served(over: Record<string, unknown> = {}) {
      const { el, host } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(orders),
        ...over,
      });
      const order = await openPartyTable(el);
      emit(order, "serve-lines", { items });
      await flush(el);
      expect(notice(el).open).toBe(true);
      return { el, order, host };
    }

    it("never offers success feedback for a refused serve", async () => {
      const { el } = await mountApp({
        readCurrentOrders: vi.fn().mockResolvedValue(orders),
        markServed: vi
          .fn()
          .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 4 }),
      });
      const order = await openPartyTable(el);
      emit(order, "serve-lines", { items });
      await flush(el);
      expect(api.markServed).toHaveBeenCalledOnce();
      expect(notice(el).open).toBe(false);
      expect(banner(el)?.textContent).toContain(t("party.changed").replace("{table}", "4"));
      expect(api.unmarkServed).not.toHaveBeenCalled();
    });

    it("preserves the accepted receipt when its refresh fails", async () => {
      const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(orders) });
      const order = await openPartyTable(el);
      vi.mocked(api.readCurrentOrders).mockRejectedValue(new TypeError("offline"));
      emit(order, "serve-lines", { items });
      await flush(el);
      expect(api.markServed).toHaveBeenCalledOnce();
      expect(tableOrder(el)!.currentOrdersUnread).toBe(true);
      expect(notice(el).open).toBe(true);
      undo(el).click();
      await flush(el);
      expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith("v1", items, {
        submissionId: expect.any(String),
        expectedPartyRevision: 4,
      });
    });

    it("undoes a multi-line command once and cannot reuse its retained button", async () => {
      const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(orders) });
      const order = await openPartyTable(el);
      const all = [
        { lineId: "line-1", quantity: "0.5" },
        { lineId: "line-9", quantity: "2" },
      ];
      emit(order, "serve-lines", { items: all });
      await flush(el);
      expect(notice(el).open).toBe(true);
      const button = undo(el);
      button.click();
      button.click();
      await flush(el);
      button.click();
      await flush(el);
      expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith("v1", all, {
        submissionId: expect.any(String),
        expectedPartyRevision: 4,
      });
      expect(notice(el).open).toBe(false);
    });

    it("retains a refused Undo for retry while the receipt is still current", async () => {
      const unmarkServed = vi
        .fn()
        .mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1", revision: 5 })
        .mockResolvedValue({ revision: 6 });
      const { el } = await served({ unmarkServed });
      undo(el).click();
      await flush(el);
      expect(unmarkServed).toHaveBeenCalledOnce();
      expect(notice(el).open).toBe(true);
      expect(banner(el)?.textContent).toContain(t("party.changed").replace("{table}", "4"));
      undo(el).click();
      await flush(el);
      expect(unmarkServed).toHaveBeenCalledTimes(2);
      expect(notice(el).open).toBe(false);
    });

    it("expires after five seconds, including a stale button held beyond the deadline", async () => {
      vi.useFakeTimers();
      try {
        const { el } = await served();
        const button = undo(el);
        await vi.advanceTimersByTimeAsync(4_999);
        await el.updateComplete;
        expect(notice(el).open).toBe(true);
        await vi.advanceTimersByTimeAsync(1);
        await el.updateComplete;
        expect(notice(el).open).toBe(false);
        button.click();
        await flush(el);
        expect(api.unmarkServed).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("a later accepted serve replaces both the command and the deadline", async () => {
      vi.useFakeTimers();
      try {
        const { el, order } = await served();
        const old = undo(el);
        await vi.advanceTimersByTimeAsync(3_000);
        emit(order, "serve-lines", { items: [{ lineId: "line-1", quantity: "0.25" }] });
        await flush(el);
        old.click();
        await flush(el);
        expect(api.unmarkServed).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(2_000);
        await el.updateComplete;
        expect(notice(el).open).toBe(true);
        undo(el).click();
        await flush(el);
        expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith(
          "v1",
          [{ lineId: "line-1", quantity: "0.25" }],
          {
            submissionId: expect.any(String),
            expectedPartyRevision: 4,
          },
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it.each(["floor", "bill", "api", "detach"] as const)(
      "cannot undo after leaving through %s",
      async (where) => {
        const { el, order } = await served();
        const button = undo(el);
        const original = api;
        if (where === "floor") {
          emit(order, "back-to-floor");
          await waitForTableExit(el);
        } else if (where === "bill") emit(order, "take-payment", { workingOrderId: "wo-check" });
        else if (where === "api") el.api = stubApi();
        else el.remove();
        await flush(el);
        button.click();
        await flush(el);
        expect(original.unmarkServed).not.toHaveBeenCalled();
        expect(notice(el)?.open ?? false).toBe(false);
      },
    );

    it.each(["floor", "bill", "api", "logout", "detach"] as const)(
      "does not publish a late successful serve after %s",
      async (where) => {
        let accept!: (answer: { revision: number }) => void;
        const markServed = vi.fn(
          () =>
            new Promise<{ revision: number }>((resolve) => {
              accept = resolve;
            }),
        );
        const { el } = await mountApp({
          readCurrentOrders: vi.fn().mockResolvedValue(orders),
          markServed,
        });
        const order = await openPartyTable(el);
        emit(order, "serve-lines", { items });
        await flush(el);
        expect(markServed).toHaveBeenCalledOnce();
        if (where === "floor") {
          emit(order, "back-to-floor");
          await waitForTableExit(el);
        } else if (where === "bill") emit(order, "take-payment", { workingOrderId: "wo-check" });
        else if (where === "api") el.api = stubApi();
        else if (where === "logout") emit(order, "logout");
        else el.remove();
        await flush(el);
        accept({ revision: 44 });
        await flush(el);
        expect(notice(el)?.open ?? false).toBe(false);
        expect(order.party?.revision).not.toBe(44);
      },
    );

    it("cannot undo through an API replaced during its pre-command wait", async () => {
      const { el } = await served();
      const original = api;
      undo(el).click();
      const replacement = stubApi();
      el.api = replacement;
      await flush(el);
      expect(original.unmarkServed).not.toHaveBeenCalled();
      expect(replacement.unmarkServed).not.toHaveBeenCalled();
      expect(notice(el).open).toBe(false);
    });

    it("offers Undo as the only action after serving", async () => {
      const { el } = await served();
      expect(notice(el).shadowRoot!.querySelector("button")).toBeNull();
      await expect.element(undo(el)).toHaveAccessibleName("Undo");
    });

    describe.each(["light", "dark"] as const)("accessibility in %s", (theme) => {
      it.each([
        ["en", 390],
        ["es", 390],
        ["en", 1280],
        ["es", 1280],
      ] as const)("uses readable controls and a native Undo in %s at %s", async (locale, width) => {
        const oldWidth = innerWidth,
          oldHeight = innerHeight;
        await page.viewport(width, 844);
        try {
          const { el, host } = await served();
          host.setAttribute("data-theme", theme);
          document.body.style.background = getComputedStyle(host).backgroundColor;
          document.documentElement.style.background = getComputedStyle(host).backgroundColor;
          setLocale(locale);
          await flush(el);
          const toast = notice(el);
          await toast.updateComplete;
          const native = toast.querySelector<HTMLButtonElement>("button[data-undo-served]")!;
          const bar = toast.shadowRoot!.querySelector<HTMLElement>('[part="toast"]')!;
          expect(innerWidth).toBe(width);
          expect(getComputedStyle(bar).backgroundColor).toBe("rgb(35, 31, 32)");
          expect(getComputedStyle(native).color).toBe("rgb(127, 211, 234)");
          await expect.element(native).toHaveAccessibleName(locale === "es" ? "Deshacer" : "Undo");
          expect(toast.message).toBe(locale === "es" ? "Vino · Servido" : "Vino · Served");
          const rect = toast.getBoundingClientRect();
          expect(rect.left).toBeGreaterThanOrEqual(0);
          expect(rect.right).toBeLessThanOrEqual(width);
          expect(native.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
          expect(native.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
          await expectNoA11yViolations(toast);
          await userEvent.click(native);
          await flush(el);
          expect(api.unmarkServed).toHaveBeenCalledExactlyOnceWith("v1", items, {
            submissionId: expect.any(String),
            expectedPartyRevision: 4,
          });
          expect(notice(el).open).toBe(false);
        } finally {
          setLocale("en");
          await page.viewport(oldWidth, oldHeight);
        }
      });
    });

    it("does not serve through an API replaced during the pre-command wait", async () => {
      const { el } = await mountApp({ readCurrentOrders: vi.fn().mockResolvedValue(orders) });
      const order = await openPartyTable(el);
      const original = api;
      emit(order, "serve-lines", { items });
      const replacement = stubApi();
      el.api = replacement;
      await flush(el);
      expect(original.markServed).not.toHaveBeenCalled();
      expect(replacement.markServed).not.toHaveBeenCalled();
      expect(notice(el).open).toBe(false);
    });
  });

  it("the retained held-line command uses the source bill after switching to it", async () => {
    const heldOnCheck: CurrentOrders = {
      hasGroups: true,
      nextDisplayNumber: 2,
      retainedCourses: [],
      revision: 3,
      reminder: null,
      groups: [
        {
          id: "g1",
          position: 1,
          displayNumber: 1,
          numberPartyId: "v1",
          state: "held",
          firedAt: null,
          remindAt: null,
          sentAt: "2026-09-28T20:02:00.000Z",
          sentBy: "Ana",
          rows: [
            {
              billStatus: "open",
              netAmount: "12.00",
              readyAt: null,
              requestedAt: null,
              firedAt: null,
              lineId: "line-9",
              workingOrderId: "wo-check",
              lineNo: 1,
              courseId: null,
              name: "Pulpo",
              quantity: "1.000",
              unitPrecision: 0,
              servedQuantity: "0.000",
              servedAt: null,
              released: false,
              kitchen: null,
              note: null,
              extras: [],
            },
          ],
        },
      ],
      ungrouped: [],
    };
    const moveLinesToGroup = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      readCurrentOrders: vi.fn().mockResolvedValue(heldOnCheck),
      listGroups: vi.fn().mockResolvedValue({
        revision: 3,
        groups: [
          {
            courseIds: [],
            id: "g1",
            position: 1,
            displayNumber: 1,
            numberPartyId: "v1",
            state: "held",
            firedAt: null,
            remindAt: null,
            lineIds: ["line-9"],
            summary: "1 × Pulpo",
          },
        ],
        printProblems: [],
      }),
      moveLinesToGroup,
    });
    let order = await openPartyTable(el);

    expect(order.shadowRoot!.querySelector('[data-move-line="line-9"]')).toBeNull();
    await switchToBill(order, "wo-check");
    await flush(el);
    order = tableOrder(el)!;
    expect(order.orderId).toBe("wo-check");
    const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;
    expect(order.shadowRoot!.querySelector('[data-move-line="line-9"]')).toBeNull();
    emit(order, "move-group-line", {
      lineId: "line-9",
      quantity: "1.000",
      target: "new",
      expectedEdits: [{ ...order.billEdit! }],
    });
    await flush(el);

    expect(moveLinesToGroup).toHaveBeenCalledExactlyOnceWith(
      "v1",
      [{ lineId: "line-9", quantity: "1.000" }],
      "new",
      {
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
        expectedEdits: [
          { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      },
    );
    expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 1);
    expect(banner(el)).toBeNull();
  });

  it("says a refused serve in its own words and reads Current orders again", async () => {
    const { el } = await mountApp({
      ...noCurrentOrders(),
      markGroupServed: vi.fn().mockRejectedValue({ code: "group.line_held" }),
    });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;

    emit(order, "serve-group", { groupId: "g1" });
    await flush(el);

    expect(banner(el)!.textContent).toContain(codeMessage("group.line_held"));
    expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 1);
  });

  it("says a snooze refused for a group that is not the one waiting in its own words, and reads Current orders again", async () => {
    const { el } = await mountApp({
      ...noCurrentOrders(),
      snoozeGroup: vi.fn().mockRejectedValue({ code: "group.not_waiting" }),
    });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.readCurrentOrders).mock.calls.length;

    emit(order, "snooze-group", { groupId: "g2", minutes: 5 });
    await flush(el);

    expect(banner(el)!.textContent).toContain("Only the next group to fire can be snoozed.");
    expect(api.readCurrentOrders).toHaveBeenCalledTimes(reads + 1);
  });
});

describe("till-app: recording an unpaid departure", () => {
  const recorded = {
    state: "closed",
    departures: [
      { id: "ud-1", workingOrderId: "wo-4", saleId: "s-4", invoiceNumber: "F-4", amount: "14.00" },
    ],
  };
  const dialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillUnpaidDepartureDialog>("till-unpaid-departure-dialog");
  const approval = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog[data-departure-approval]",
    );

  function mountDeparture(overrides: Record<string, unknown> = {}, props: Partial<TillApp> = {}) {
    return mountApp(
      {
        finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        recordUnpaidDeparture: vi.fn().mockResolvedValue(recorded),
        listUnpaidDepartureAuthorizers: vi
          .fn()
          .mockResolvedValue([{ personId: "sup-1", displayName: "Luis" }]),
        ...overrides,
      },
      props,
    );
  }

  async function openDeparture(
    overrides: Record<string, unknown> = {},
    props: Partial<TillApp> = {},
  ) {
    const mounted = await mountDeparture(overrides, props);
    const order = await openPartyTable(mounted.el);
    emit(order, "finish-table", {});
    await flush(mounted.el);
    emit(tableOrder(mounted.el)!, "record-unpaid-departure", { workingOrderId: "wo-4" });
    await flush(mounted.el);
    return mounted;
  }

  async function typeReason(el: TillApp, reason: string): Promise<void> {
    const input = dialog(el)!
      .shadowRoot!.querySelector('wt-input[name="reason"]')!
      .shadowRoot!.querySelector("input")!;
    input.value = reason;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
  }

  async function confirmDeparture(el: TillApp): Promise<void> {
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-departure-confirm]")!.click();
    await flush(el, 5);
  }

  it("shows the box-update bar instead of reloading while the departure still waits for the server after an idle sign-out", async () => {
    const activity = idleActivity();
    const reload = vi.fn();
    const recordUnpaidDeparture = vi.fn(() => new Promise(() => {}));
    const { el } = await openDeparture(
      { recordUnpaidDeparture },
      { reload, sessionActivity: activity as never },
    );
    await typeReason(el, "Ran off");
    await confirmDeparture(el);
    expect(recordUnpaidDeparture).toHaveBeenCalledOnce();

    signOutIdle(activity);
    await flush(el, 6);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });

  it("records the selected bill and refreshes a table that stays open", async () => {
    const { el } = await openDeparture({
      recordUnpaidDeparture: vi
        .fn()
        .mockResolvedValue({ state: "open", departures: [recorded.departures[0]] }),
    });
    await typeReason(el, "Guest left");
    await confirmDeparture(el);
    expect(api.recordUnpaidDeparture).toHaveBeenCalledWith(
      "v1",
      expect.objectContaining({ billId: "wo-4" }),
      expect.anything(),
    );
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("keeps unpaid departure in the order column with Back and fills a phone after resizing", async () => {
    const oldWidth = innerWidth;
    const oldHeight = innerHeight;
    await page.viewport(1180, 820);
    try {
      const { el } = await mountDeparture();
      const order = await openPartyTable(el);
      const menu = order.shadowRoot!.querySelector("[data-table-menu]")!;
      const opener = menu.shadowRoot!.querySelector("button")!;
      await userEvent.click(opener);
      await slidIn(actionSheetPart(menu.shadowRoot!));
      await userEvent.click(menu.querySelector('[data-action="left-unpaid"]')!);
      await flush(el);
      const editor = dialog(el)!;
      const panel = editor.shadowRoot!.querySelector("wt-dialog")!;
      await panel.updateComplete;
      const native = panel.shadowRoot!.querySelector("dialog")!;
      const bounds = () => {
        const { left, top, right, bottom } = native.getBoundingClientRect();
        return [left, top, right, bottom].map(Math.round);
      };
      const orderLeft = Math.round(
        order.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect().left,
      );
      expect(orderLeft).toBeGreaterThan(0);
      await expect.poll(bounds).toEqual([orderLeft, 0, 1180, 820]);

      await page.viewport(390, 844);
      await expect.poll(bounds).toEqual([0, 0, 390, 844]);
      const amounts = editor.shadowRoot!.querySelector("[data-departure-bill]")!.closest("dl")!;
      const { left, right } = amounts.getBoundingClientRect();
      expect([left, right].map(Math.round)).toEqual([0, 390]);
      const back = panelBackButton(editor.shadowRoot!.querySelector("wt-top-bar")!);
      await expect.element(back).toHaveAccessibleName("Back");
      const closed = new Promise<void>((resolve) =>
        editor.addEventListener("unpaid-departure-close", () => resolve(), { once: true }),
      );
      await userEvent.click(back);
      await closed;
      await el.updateComplete;
      expect(dialog(el)).toBeNull();
      expect(menu.shadowRoot!.activeElement).toBe(opener);
      expect(api.recordUnpaidDeparture).not.toHaveBeenCalled();
    } finally {
      await page.viewport(oldWidth, oldHeight);
    }
  });

  it("opens over the table and shows each bill left unpaid, named as the table screen names it", async () => {
    const { el } = await openDeparture();

    expect(dialog(el)!.bill).toEqual({
      workingOrderId: "wo-4",
      name: "4 · Bill 1",
      outstanding: "14.00",
    });
    expect(api.recordUnpaidDeparture).not.toHaveBeenCalled();
  });

  /** A presented bill of 18.00 whose invoice owes `amountDue` once its correctives are counted. */
  const creditedBill = (workingOrderId: string, amountDue: string): PartyBill => ({
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId,
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v1",
    label: null,
    billNumber: 1,
    billName: null,
    status: "placed",
    total: "18.00",
    outstanding: "18.00",
    hasPayments: false,
    receiptAvailable: true,
    receiptLanguage: "es-ES",
    invoiceNumber: `A/${workingOrderId}`,
    correctives: [`R/${workingOrderId}`],
    amountDue,
    stillOwed: amountDue,
  });
  const confirmText = (el: TillApp) =>
    dialog(el)!
      .shadowRoot!.querySelector("[data-departure-confirm]")!
      .textContent!.replace(/\s+/g, " ")
      .trim();

  it("leaves out a presented bill whose correctives cancel its invoice, and its amount from the total", async () => {
    drafts.bills.add("wo-credited");
    const { el } = await openDeparture({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([tabBill, { ...creditedBill("wo-credited", "0.00"), billNumber: 2 }]),
    });

    expect(dialog(el)!.bill).toEqual({
      workingOrderId: "wo-4",
      name: "4 · Bill 1",
      outstanding: "14.00",
    });
    expect(confirmText(el)).toBe(
      t("departure.confirm").replace("{amount}", formatMoney("14.00", "en")),
    );
  });

  it("shows a partly credited presented bill at what its invoice still owes", async () => {
    drafts.bills.add("wo-part");
    const { el } = await openDeparture({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...creditedBill("wo-4", "15.58"), billNumber: 1 }, checkBill]),
    });

    expect(dialog(el)!.bill).toEqual({
      workingOrderId: "wo-4",
      name: "4 · Bill 1",
      outstanding: "15.58",
    });
    expect(confirmText(el)).toBe(
      t("departure.confirm").replace("{amount}", formatMoney("15.58", "en")),
    );
  });

  it("shows a credited presented bill holding a part payment at what it still owes", async () => {
    const { el } = await openDeparture({
      getPartyBills: vi.fn().mockResolvedValue([
        {
          ...creditedBill("wo-4", "18.00"),
          total: "23.00",
          outstanding: "18.00",
          stillOwed: "13.00",
          hasPayments: true,
          holdsMoney: true,
        },
        checkBill,
      ]),
    });

    expect(dialog(el)!.bill).toEqual({
      workingOrderId: "wo-4",
      name: "4 · Bill 1",
      outstanding: "13.00",
    });
    expect(confirmText(el)).toBe(
      t("departure.confirm").replace("{amount}", formatMoney("13.00", "en")),
    );
  });

  it("refuses an empty reason without sending anything", async () => {
    const { el } = await openDeparture();

    await confirmDeparture(el);

    expect(api.recordUnpaidDeparture).not.toHaveBeenCalled();
    expect(dialog(el)).not.toBeNull();
  });

  it("with the permission, sends the reason and the revision it read, and the table finishes as Finish leaves it", async () => {
    const { el } = await openDeparture();
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    await typeReason(el, "  Ran off ");
    await confirmDeparture(el);

    expect(api.recordUnpaidDeparture).toHaveBeenCalledOnce();
    expect(vi.mocked(api.recordUnpaidDeparture).mock.calls[0]!.slice(0, 2)).toEqual([
      "v1",
      {
        billId: "wo-4",
        expectedPartyRevision: 3,
        expectedEdits: closingEdits,
        reason: "Ran off",
        shownInvoice: null,
      },
    ]);
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(api.getTablesState).toHaveBeenCalledTimes(floorReads + 1);
  });

  it("without the permission, asks a supervisor or manager for their PIN and sends it with the same reason", async () => {
    const recordUnpaidDeparture = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
      .mockResolvedValue(recorded);
    const { el } = await openDeparture({ recordUnpaidDeparture, openDrawer: vi.fn() });

    await typeReason(el, "Ran off");
    await confirmDeparture(el);

    expect(api.listUnpaidDepartureAuthorizers).toHaveBeenCalledOnce();
    expect(approval(el)!.authorizers).toEqual([{ personId: "sup-1", displayName: "Luis" }]);
    emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
    await flush(el, 5);

    expect(recordUnpaidDeparture).toHaveBeenCalledTimes(2);
    expect(recordUnpaidDeparture.mock.calls[1]!.slice(0, 2)).toEqual([
      "v1",
      {
        billId: "wo-4",
        expectedPartyRevision: 3,
        expectedEdits: closingEdits,
        reason: "Ran off",
        override: { personId: "sup-1", pin: "4321" },
        shownInvoice: null,
      },
    ]);
    expect(approval(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(api.openDrawer).not.toHaveBeenCalled();
  });

  it("shows a wrong PIN in the PIN prompt, and sends nothing more", async () => {
    const recordUnpaidDeparture = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
      .mockRejectedValueOnce({ code: "pin.invalid", status: 401 });
    const { el } = await openDeparture({ recordUnpaidDeparture });
    await typeReason(el, "Ran off");
    await confirmDeparture(el);

    emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "0000" });
    await flush(el, 5);

    expect(recordUnpaidDeparture).toHaveBeenCalledTimes(2);
    expect(approval(el)!.error).toEqual({ code: "pin.invalid", personId: "sup-1" });
    expect(dialog(el)).not.toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it.each(["unpaid_departure.unfired_dishes"])(
    "keeps the dialog open with %s's own sentence, and reads the bills again",
    async (code) => {
      const { el } = await openDeparture({
        recordUnpaidDeparture: vi
          .fn()
          .mockRejectedValue({ code, status: 409, workingOrderId: "wo-check" }),
      });
      const billReads = vi.mocked(api.getPartyBills).mock.calls.length;
      await typeReason(el, "Ran off");
      await confirmDeparture(el);

      expect(dialog(el)!.refusal).toEqual({ code });
      const bottom = dialog(el)!.shadowRoot!.querySelector("[data-error]");
      expect(bottom?.textContent).toBe(codeMessage(code));
      expect(api.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
      expect(tableOrder(el)).not.toBeNull();
    },
  );

  it("says a bill still holds money, not that it cannot be merged, when refused bill.payments_received", async () => {
    const { el } = await openDeparture({
      recordUnpaidDeparture: vi.fn().mockRejectedValue({
        code: "bill.payments_received",
        status: 409,
        workingOrderId: "wo-check",
      }),
    });
    await typeReason(el, "Ran off");
    await confirmDeparture(el);

    const bottom = dialog(el)!.shadowRoot!.querySelector("[data-error]");
    expect(bottom?.textContent).toBe(t("table.finish_bill_holds_money"));
    expect(bottom?.textContent).not.toContain("merged");
    expect(tableOrder(el)).not.toBeNull();
  });

  it("keeps the dialog open saying a card payment is in progress when refused order.payment_in_flight", async () => {
    const { el } = await openDeparture({
      recordUnpaidDeparture: vi.fn().mockRejectedValue({
        code: "order.payment_in_flight",
        status: 409,
        workingOrderId: "wo-check",
      }),
    });
    await typeReason(el, "Ran off");
    await confirmDeparture(el);

    const bottom = dialog(el)!.shadowRoot!.querySelector("[data-error]");
    expect(bottom?.textContent).toBe(t("sale.payment_in_flight"));
    expect(bottom?.textContent).not.toBe(codeMessage("order.payment_in_flight"));
    expect(tableOrder(el)).not.toBeNull();
  });

  it("keeps the dialog open saying the server is out of disk space when refused storage.disk_full", async () => {
    const { el } = await openDeparture({
      recordUnpaidDeparture: vi.fn().mockRejectedValue({
        code: "storage.disk_full",
        status: 507,
      }),
    });
    await typeReason(el, "Ran off");
    await confirmDeparture(el);

    const bottom = dialog(el)!.shadowRoot!.querySelector("[data-error]");
    expect(bottom?.textContent).toBe(codeMessage("storage.disk_full"));
    expect(tableOrder(el)).not.toBeNull();
  });

  it.each([
    ["en-GB", "clock.unconfirmed"],
    ["es-ES", "clock.unconfirmed"],
  ])(
    "keeps the dialog open saying the departure can't be recorded under a clock stop (%s, %s)",
    async (locale, code) => {
      const { el } = await openDeparture({
        recordUnpaidDeparture: vi.fn().mockRejectedValue({ code, status: 409 }),
      });
      setLocale(locale);
      await typeReason(el, "Ran off");
      await confirmDeparture(el);

      const bottom = dialog(el)!.shadowRoot!.querySelector("[data-error]");
      expect(bottom?.textContent).toBe(codeMessage(code, locale));
      expect(bottom?.textContent).not.toBe(codeMessage("server.internal", locale));
      expect(tableOrder(el)).not.toBeNull();
    },
  );

  it("sends a fresh request on each press, with what the dialog holds then", async () => {
    const recordUnpaidDeparture = vi
      .fn()
      .mockRejectedValueOnce({ code: "unpaid_departure.unfired_dishes", status: 409 })
      .mockResolvedValue(recorded);
    const { el } = await openDeparture({ recordUnpaidDeparture });
    await typeReason(el, "Ran off");
    await confirmDeparture(el);

    await typeReason(el, "Ran off after the dessert was cancelled");
    await confirmDeparture(el);

    expect(recordUnpaidDeparture).toHaveBeenCalledTimes(2);
    expect(recordUnpaidDeparture.mock.calls[1]![1]).toEqual({
      billId: "wo-4",
      expectedPartyRevision: 3,
      expectedEdits: closingEdits,
      reason: "Ran off after the dessert was cancelled",
      shownInvoice: null,
    });
    expect(tableOrder(el)).toBeNull();
  });

  it("sends the same request again when one gets no answer, and the table finishes", async () => {
    const recordUnpaidDeparture = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(recorded);
    const { el } = await openDeparture({ recordUnpaidDeparture });
    await typeReason(el, "Ran off");

    await confirmDeparture(el);
    await expect.poll(() => tableOrder(el), { timeout: GIVE_UP_MS }).toBeNull();

    expect(recordUnpaidDeparture).toHaveBeenCalledTimes(2);
    expect(recordUnpaidDeparture.mock.calls[1]![1]).toEqual(
      recordUnpaidDeparture.mock.calls[0]![1],
    );
  });

  it("when another device changed the table first, closes, reloads, says what changed, and sends the new revision only when pressed again", async () => {
    const moved = seated({}, { revision: 5, outstanding: "50.00" });
    const reads = floorThat([table4, table7, table9], [moved, table7, table9]);
    const recordUnpaidDeparture = vi
      .fn()
      .mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1", revision: 5 })
      .mockResolvedValue(recorded);
    const { el } = await openDeparture({
      recordUnpaidDeparture,
      getTablesState: reads.getTablesState,
    });
    reads.other.acted = true;
    await typeReason(el, "Ran off");

    await confirmDeparture(el);

    expect(recordUnpaidDeparture).toHaveBeenCalledOnce();
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)!.party).toEqual(moved.party);
    const text = banner(el)!.textContent!;
    expect(text).toContain(t("party.changed").replace("{table}", "4"));
    expect(text).not.toContain("Check it and try again.");

    emit(tableOrder(el)!, "record-unpaid-departure", { workingOrderId: "wo-4" });
    await flush(el);
    await typeReason(el, "Ran off");
    await confirmDeparture(el);
    expect(recordUnpaidDeparture).toHaveBeenLastCalledWith(
      "v1",
      {
        billId: "wo-4",
        expectedPartyRevision: 5,
        expectedEdits: closingEdits,
        reason: "Ran off",
        shownInvoice: null,
      },
      expect.anything(),
    );
  });

  it("keeps uncertainty when a closed table does not confirm the selected departure", async () => {
    const recordUnpaidDeparture = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce({ code: "party.not_open", status: 409 });
    const { el } = await openDeparture({ recordUnpaidDeparture });
    await typeReason(el, "Ran off");
    await confirmDeparture(el);
    await expect.poll(() => dialog(el)?.busy, { timeout: GIVE_UP_MS }).toBe(false);
    expect(recordUnpaidDeparture).toHaveBeenCalledTimes(2);
    expect(tableOrder(el)).not.toBeNull();
    expect(dialog(el)!.refusal?.code).toBe("network");
  });

  it.each(["party.out_of_date", "party.not_open"])(
    "confirms a lost reply from the selected bill’s saved departure after %s",
    async (code) => {
      let recorded = false;
      const recordUnpaidDeparture = vi
        .fn()
        .mockImplementationOnce(async () => {
          recorded = true;
          throw new TypeError("Failed to fetch");
        })
        .mockRejectedValueOnce({ code, status: 409 });
      const { el } = await openDeparture({
        recordUnpaidDeparture,
        getPartyBills: vi.fn(async () => [{ ...tabBill, leftUnpaid: recorded }, checkBill]),
      });
      await typeReason(el, "Ran off");
      await confirmDeparture(el);
      await expect.poll(() => dialog(el), { timeout: GIVE_UP_MS }).toBeNull();
      expect(recordUnpaidDeparture).toHaveBeenCalledTimes(2);
      expect(tableOrder(el)).not.toBeNull();
      expect(tableOrder(el)!.bills.find((bill) => bill.workingOrderId === "wo-4")!.leftUnpaid).toBe(
        true,
      );
    },
  );

  it("when the first send finds the table closed, says the table changed, as Finish does", async () => {
    const { el } = await openDeparture({
      recordUnpaidDeparture: vi.fn().mockRejectedValue({ code: "party.not_open", status: 409 }),
    });
    await typeReason(el, "Ran off");

    await confirmDeparture(el);

    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
    expect(banner(el)!.textContent).toContain(codeMessage("party.not_open"));
  });

  it("puts the server's refusal of the reason beside the reason", async () => {
    const { el } = await openDeparture({
      recordUnpaidDeparture: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", status: 400, field: "reason" }),
    });
    await typeReason(el, "Ran off");

    await confirmDeparture(el);

    const field = dialog(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      'wt-input[name="reason"]',
    )!;
    expect(field.error).toBe(codeMessage("management.request_invalid"));
  });

  it("says who can approve it could not be read, and opens no PIN prompt", async () => {
    const { el } = await openDeparture({
      recordUnpaidDeparture: vi
        .fn()
        .mockRejectedValue({ code: "authorization.not_permitted", status: 403 }),
      listUnpaidDepartureAuthorizers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await typeReason(el, "Ran off");

    await confirmDeparture(el);

    expect(approval(el)).toBeNull();
    const bottom = dialog(el)!.shadowRoot!.querySelector("[data-error]");
    expect(bottom?.textContent).toBe(t("departure.approvers_failed"));
  });

  it("gives up reading who can approve it at the time limit, and says it could not be read", async () => {
    const { el } = await openDeparture({
      recordUnpaidDeparture: vi
        .fn()
        .mockRejectedValue({ code: "authorization.not_permitted", status: 403 }),
      listUnpaidDepartureAuthorizers: vi.fn(
        (options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      ),
    });
    await typeReason(el, "Ran off");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await confirmDeparture(el);
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await flush(el, 6);
      expect(dialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await flush(el, 6);

      expect(dialog(el)!.busy).toBe(false);
      expect(approval(el)).toBeNull();
      expect(dialog(el)!.shadowRoot!.querySelector("[data-error]")?.textContent).toBe(
        t("departure.approvers_failed"),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("says a departure whose resends all got no answer may have been recorded", async () => {
    const recordUnpaidDeparture = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await openDeparture({ recordUnpaidDeparture });
    await typeReason(el, "Ran off");

    await confirmDeparture(el);
    const bottom = () => dialog(el)!.shadowRoot!.querySelector("[data-error]")?.textContent;
    await expect.poll(bottom, { timeout: GIVE_UP_MS }).toBe(t("departure.unconfirmed"));

    expect(recordUnpaidDeparture).toHaveBeenCalledTimes(3);
    expect(tableOrder(el)).not.toBeNull();
  });

  it("A803 bill names: the dialog lists bills by the number each holds, with the name staff gave one", async () => {
    const { el } = await openDeparture({
      getPartyBills: vi.fn().mockResolvedValue([checkBill, { ...tabBill, billName: "Clint" }]),
    });

    expect(dialog(el)!.bill).toEqual({
      workingOrderId: "wo-4",
      name: "4 · Bill 1 · Clint",
      outstanding: "14.00",
    });
  });

  it("does not open unpaid departure for the selected fully credited bill", async () => {
    const { el } = await openDeparture({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          { ...tabBill, status: "placed", amountDue: "0.00", stillOwed: "0.00" },
          checkBill,
        ]),
    });
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("leaves out of the dialog a bill with nothing left to pay", async () => {
    drafts.bills.add("wo-empty");
    const empty: PartyBill = {
      ...checkBill,
      workingOrderId: "wo-empty",
      billNumber: 2,
      total: "0.00",
      outstanding: "0.00",
    };
    const { el } = await openDeparture({
      getPartyBills: vi.fn().mockResolvedValue([tabBill, empty, { ...checkBill, billNumber: 3 }]),
    });

    expect(dialog(el)!.bill).toEqual({
      workingOrderId: "wo-4",
      name: "4 · Bill 1",
      outstanding: "14.00",
    });
  });

  for (const action of ["Escape"]) {
    it(`unpaid departure ${action} retains the reason and bills until local Discard`, async () => {
      const { el } = await openDeparture();
      const order = tableOrder(el)!;
      const bills = structuredClone(order.bills);
      const form = dialog(el)!;
      await typeReason(el, "  Left during clearing  ");
      const input = form.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
      input.focus();
      await userEvent.keyboard("{Escape}");
      await flush(el);
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      expect(question.open).toBe(true);
      expect(dialog(el)).toBe(form);
      expect(api.recordUnpaidDeparture).not.toHaveBeenCalled();
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await flush(el);
      expect(question.open).toBe(false);
      expect(input.value).toBe("  Left during clearing  ");
      expect(tableOrder(el)!.bills).toEqual(bills);
      await userEvent.keyboard("{Escape}");
      await flush(el);
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(tableOrder(el)).toBe(order);
      expect(tableOrder(el)!.bills).toEqual(bills);
      expect(api.recordUnpaidDeparture).not.toHaveBeenCalled();
    });
  }

  it("discarding departure approval keeps the reason; recording afterwards closes without a warning", async () => {
    const recordUnpaidDeparture = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
      .mockResolvedValue(recorded);
    const { el } = await openDeparture({ recordUnpaidDeparture, openDrawer: vi.fn() });
    await typeReason(el, "Ran off");
    await confirmDeparture(el);
    const parent = dialog(el)!;
    const child = approval(el)!;
    await chooseApprover(child, child.authorizers[0]!.personId);
    const pad = child.shadowRoot!.querySelector("till-numeric-pad")!;
    pad.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "0042" }, bubbles: true, composed: true }),
    );
    await child.updateComplete;
    await userEvent.keyboard("{Escape}");
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    expect(question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await flush(el);
    await expect.poll(() => approval(el)).toBeNull();
    expect(dialog(el)).toBe(parent);
    expect(parent.shadowRoot!.querySelector("wt-input")!.value).toBe("Ran off");
    expect(recordUnpaidDeparture).toHaveBeenCalledTimes(1);
    await confirmDeparture(el);
    expect(recordUnpaidDeparture.mock.calls[1]!.slice(0, 2)).toEqual([
      "v1",
      {
        billId: "wo-4",
        expectedPartyRevision: 3,
        expectedEdits: closingEdits,
        reason: "Ran off",
        shownInvoice: null,
      },
    ]);
    expect(question.open).toBe(false);
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(api.openDrawer).not.toHaveBeenCalled();
  });

  it("Cancel closes the dialog and sends nothing", async () => {
    const { el } = await openDeparture();

    await userEvent.click(panelBackButton(dialog(el)!.shadowRoot!.querySelector("wt-top-bar")!));
    await expect.poll(() => dialog(el)).toBeNull();
    expect(api.recordUnpaidDeparture).not.toHaveBeenCalled();
    expect(tableOrder(el)!.finishRefused).toBe(true);
  });
});

describe("till-app: a box update while a bill request still waits for the server", () => {
  it("shows the bar instead of reloading after an idle sign-out", async () => {
    const activity = idleActivity();
    const reload = vi.fn();
    const requestBill = vi.fn(() => new Promise(() => {}));
    const { el } = await mountApp({ requestBill }, { reload, sessionActivity: activity as never });
    emit(await openPartyTable(el), "request-bill", { requested: true });
    await flush(el);
    expect(requestBill).toHaveBeenCalledOnce();

    signOutIdle(activity);
    await flush(el, 6);
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });
});

describe("one held dish Fire now app command", () => {
  it("fires only the named dish and refreshes the party revision", async () => {
    const fireHeldLine = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({ fireHeldLine });
    const order = await openPartyTable(el);
    emit(order, "fire-held-line", { lineId: "line-steak" });
    await flush(el);
    expect(fireHeldLine).toHaveBeenCalledExactlyOnceWith(
      "v1",
      "line-steak",
      {
        submissionId: expect.any(String),
        expectedPartyRevision: 3,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(tableOrder(el)!.party?.revision).toBe(4);
    expect(banner(el)).toBeNull();
  });

  it("refreshes a raced party but never fires a second time", async () => {
    const fireHeldLine = vi.fn().mockRejectedValue({ code: "party.out_of_date" });
    const { el } = await mountApp({ fireHeldLine });
    const order = await openPartyTable(el);
    const reads = vi.mocked(api.getTablesState).mock.calls.length;
    emit(order, "fire-held-line", { lineId: "line-steak" });
    await flush(el);
    expect(fireHeldLine).toHaveBeenCalledOnce();
    expect(api.getTablesState).toHaveBeenCalledTimes(reads + 1);
    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
  });

  it("says a dish cancelled in full has nothing to send", async () => {
    const fireHeldLine = vi.fn().mockRejectedValue({ code: "group.line_cancelled" });
    const { el } = await mountApp({ fireHeldLine });
    const order = await openPartyTable(el);
    emit(order, "fire-held-line", { lineId: "line-steak" });
    await flush(el);
    expect(fireHeldLine).toHaveBeenCalledOnce();
    expect(banner(el)!.textContent).toContain(codeMessage("group.line_cancelled"));
  });
});

describe("till-app: bill composition editing observations", () => {
  const edits = [
    { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
    { billId: "wo-check", editorVersion: 3, draftId: null, draftRevision: null },
  ];
  const commands = [
    {
      name: "mergeBills",
      event: "merge-bills",
      detail: { fromBillId: "wo-check" },
      method: "mergeBills",
      newBill: false,
    },
    {
      name: "moveDishes to Bill 2",
      event: "move-dishes",
      detail: { lineIds: ["line-1"], toBillId: "wo-check" },
      method: "moveDishes",
      newBill: false,
    },
    {
      name: "moveDishes to a new bill",
      event: "move-dishes",
      detail: { lineIds: ["line-1"], toBillId: null },
      method: "moveDishes",
      newBill: true,
    },
  ] as const;

  function observations(missing?: string) {
    return vi.fn(async () => ({
      drafts: [],
      billEdits: [...edits, { ...edits[0]!, billId: "unrelated", editorVersion: 99 }]
        .filter((edit) => edit.billId !== missing)
        .reverse()
        .map((edit) => ({ ...edit, editorId: null, editorName: null })),
    }));
  }

  it.each(commands)("$name sends only the affected bill observations", async (command) => {
    const { el } = await mountApp({ listDrafts: observations() });
    const order = await openPartyTable(el);
    emit(order, command.event, command.detail);
    await flush(el);
    const call = vi.mocked(api[command.method]).mock.calls[0]!;
    expect(call.at(-1)).toEqual({
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: command.newBill ? [edits[0]] : edits,
    });
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  for (const outcome of ["success", "refusal"] as const) {
    it.each(commands)("$name refreshes editing metadata after " + outcome, async (command) => {
      const listDrafts = observations();
      const sending = vi.fn(async () => {
        if (outcome === "refusal") throw { code: "bill.presented" };
        return { billId: "wo-check" };
      });
      const { el } = await mountApp({ listDrafts, [command.method]: sending });
      const order = await openPartyTable(el);
      const reads = listDrafts.mock.calls.length;
      emit(order, command.event, command.detail);
      await flush(el, 5);
      expect(sending).toHaveBeenCalledOnce();
      expect(listDrafts.mock.calls.length).toBeGreaterThan(reads);
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    });
  }

  it.each(commands)("$name refuses a missing affected observation", async (command) => {
    const missing = command.newBill ? "wo-4" : "wo-check";
    const { el } = await mountApp({ listDrafts: observations(missing) });
    const order = await openPartyTable(el);
    emit(order, command.event, command.detail);
    await flush(el);
    expect(api[command.method]).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it.each(commands.filter((command) => command.method !== "mergeBills"))(
    "$name over the different-people limit refuses a missing affected observation before asking",
    async (command) => {
      const { el } = await mountApp({
        listDrafts: observations(command.newBill ? "wo-4" : "wo-check"),
        getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, total: "3500.00" }, checkBill]),
      });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
      expect(api[command.method]).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  it.each(commands.filter((command) => command.method !== "mergeBills"))(
    "$name keeps the shown observation while the different-people confirmation is open",
    async (command) => {
      let newer = false;
      const read = observations();
      const listDrafts = vi.fn(async () => {
        const answer = await read();
        if (newer) answer.billEdits.find((edit) => edit.billId === "wo-4")!.editorVersion = 8;
        return answer;
      });
      const { el } = await mountApp({
        listDrafts,
        getPartyBills: vi.fn().mockResolvedValue([{ ...tabBill, total: "3500.00" }, checkBill]),
      });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).not.toBeNull();
      newer = true;
      const reads = listDrafts.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
      await flush(el);
      await userEvent.click(
        el.shadowRoot!.querySelector<HTMLElement>(
          "[data-confirm-different-people] [data-confirm]",
        )!,
      );
      await flush(el);
      expect(api[command.method]).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  for (const outcome of ["success", "refusal"] as const) {
    it.each(commands)("$name ignores a replaced API's late " + outcome, async (command) => {
      let resolve!: (value: { billId: string }) => void;
      let reject!: (reason: unknown) => void;
      const pending = new Promise<{ billId: string }>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      const sending = vi.fn(() => pending);
      const { el } = await mountApp({ listDrafts: observations(), [command.method]: sending });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await expect.poll(() => sending.mock.calls.length).toBe(1);
      const replacement = stubApi();
      el.api = replacement;
      await flush(el);
      const error = banner(el)?.textContent ?? null;
      const active = tableOrder(el)?.orderId ?? null;
      const tables = vi.mocked(replacement.getTablesState).mock.calls.length;
      const bills = vi.mocked(replacement.getPartyBills).mock.calls.length;
      if (outcome === "success") resolve({ billId: "wo-check" });
      else reject({ code: "bill.presented" });
      await pending.catch(() => undefined);
      await flush(el, 5);
      expect(banner(el)?.textContent ?? null).toEqual(error);
      expect(tableOrder(el)?.orderId ?? null).toBe(active);
      expect(replacement.getTablesState).toHaveBeenCalledTimes(tables);
      expect(replacement.getPartyBills).toHaveBeenCalledTimes(bills);
    });
  }
});

describe("till-app: split-table editing observations", () => {
  const edit = { billId: "wo-check", editorVersion: 5, draftId: null, draftRevision: null };
  const guests = { staying: 2, leaving: 1 };
  const atTwo = seated({}, { tableIds: ["t4", "t5"] });
  const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });

  function observations(missing = false) {
    return vi.fn(async () => ({
      drafts: [],
      billEdits: [
        { billId: "wo-4", editorVersion: 8, draftId: null, draftRevision: null },
        ...(missing ? [] : [edit]),
      ].map((value) => ({ ...value, editorId: null, editorName: null })),
    }));
  }

  it.each(["wo-check", null])("sends exactly the moved bill observation for %s", async (billId) => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
      listDrafts: observations(),
    });
    emit(await openPartyTable(el), "split-table", {
      tableId: "t5",
      selection: billId === null ? NO_BILLS : oneBill(billId),
      guestCounts: guests,
    });
    await flush(el);
    expect(api.splitTable).toHaveBeenCalledExactlyOnceWith(
      "v1",
      "t5",
      billId === null ? NO_BILLS : oneBill(billId),
      3,
      billId === null ? [] : [edit],
      guests,
    );
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("refuses to move a bill whose editing observation is missing", async () => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
      listDrafts: observations(true),
    });
    emit(await openPartyTable(el), "split-table", {
      tableId: "t5",
      selection: oneBill("wo-check"),
      guestCounts: guests,
    });
    await flush(el);
    expect(api.splitTable).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it.each(["success", "refusal"])("refreshes bill editing metadata after %s", async (outcome) => {
    const listDrafts = observations();
    const splitTable = vi.fn(async () => {
      if (outcome === "refusal") throw { code: "draft.out_of_date", billId: "wo-check" };
      return { partyId: "v-split", billIds: ["wo-check"] };
    });
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
      listDrafts,
      splitTable,
    });
    const order = await openPartyTable(el);
    const reads = listDrafts.mock.calls.length;
    emit(order, "split-table", {
      tableId: "t5",
      selection: oneBill("wo-check"),
      guestCounts: guests,
    });
    await flush(el, 5);
    expect(splitTable).toHaveBeenCalledOnce();
    expect(listDrafts.mock.calls.length).toBeGreaterThan(reads);
    if (outcome === "refusal") {
      expect(banner(el)).toBeNull();
      expect(
        tableOrder(el)!.shadowRoot!.querySelector("[data-split-refusal]")!.textContent,
      ).toContain(t("table.split_changed").replace("{bill}", billLabel(checkBill)));
    }
  });

  for (const change of ["API", "bill", "party"] as const) {
    it.each(change === "bill" ? ["success"] : ["success", "refusal", "guest refusal"])(
      "ignores a late %s after changing " + change,
      async (outcome) => {
        const pending = held();
        const { el } = await mountApp({
          getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
          listDrafts: observations(),
          splitTable: pending.call,
        });
        emit(await openPartyTable(el), "split-table", {
          tableId: "t5",
          selection: oneBill("wo-check"),
          guestCounts: guests,
        });
        await expect.poll(() => pending.call.mock.calls.length).toBe(1);
        let current = api;
        if (change === "API") {
          current = stubApi();
          el.api = current;
        } else if (change === "bill") {
          emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
        } else {
          emit(tableOrder(el)!, "back-to-floor");
          await waitForTableExit(el);
          await flush(el);
          emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
        }
        await flush(el);
        const before = {
          bill: tableOrder(el)?.orderId,
          party: tableOrder(el)?.party?.id,
          error: banner(el)?.textContent ?? null,
          splitRefusal: tableOrder(el)?.splitRefusal,
          tables: vi.mocked(current.getTablesState).mock.calls.length,
          bills: vi.mocked(current.getPartyBills).mock.calls.length,
        };
        if (outcome === "success")
          pending.answer.settle({ partyId: "v-split", billIds: ["wo-check"] });
        else
          pending.answer.refuse(
            outcome === "guest refusal"
              ? { code: "management.request_invalid", field: "guestCounts.leaving" }
              : { code: "draft.out_of_date" },
          );
        await flush(el, 5);
        expect({
          bill: tableOrder(el)?.orderId,
          party: tableOrder(el)?.party?.id,
          error: banner(el)?.textContent ?? null,
          splitRefusal: tableOrder(el)?.splitRefusal,
          tables: vi.mocked(current.getTablesState).mock.calls.length,
          bills: vi.mocked(current.getPartyBills).mock.calls.length,
        }).toEqual(before);
      },
    );
  }

  it.each([
    {
      outcome: "refusal",
      refused: { code: "draft.out_of_date" },
      error: codeMessage("draft.out_of_date"),
      splitRefusal: null,
    },
    {
      outcome: "guest refusal",
      refused: { code: "management.request_invalid", field: "guestCounts.leaving" },
      error: null,
      splitRefusal: {
        tableId: "t5",
        selection: oneBill("wo-check"),
        staying: "2",
        leaving: "1",
        field: "leaving",
        message: t("seat.guest_count_invalid"),
      },
    },
  ])(
    "still says a late $outcome after changing bill, and a second press sends one request",
    async ({ refused, error, splitRefusal }) => {
      const pending = held();
      const { el } = await mountApp({
        getTablesState: vi.fn().mockResolvedValue([atTwo, table5, table7]),
        listDrafts: observations(),
        splitTable: pending.call,
      });
      const press = () =>
        emit(tableOrder(el)!, "split-table", {
          tableId: "t5",
          selection: oneBill("wo-check"),
          guestCounts: guests,
        });
      await openPartyTable(el);
      press();
      await expect.poll(() => pending.call.mock.calls.length).toBe(1);
      emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
      await flush(el);
      const seen = () => ({
        bill: tableOrder(el)?.orderId,
        party: tableOrder(el)?.party?.id,
        error: banner(el)?.textContent ?? null,
        splitRefusal: tableOrder(el)?.splitRefusal,
        tables: vi.mocked(api.getTablesState).mock.calls.length,
        bills: vi.mocked(api.getPartyBills).mock.calls.length,
      });
      const before = seen();

      pending.answer.refuse(refused);
      await flush(el, 5);

      expect(seen()).toEqual({ ...before, error, splitRefusal });

      press();
      await expect.poll(() => pending.call.mock.calls.length).toBe(2);
      await flush(el, 5);
      expect(pending.call).toHaveBeenCalledTimes(2);
      expect(pending.call).toHaveBeenLastCalledWith(
        "v1",
        "t5",
        oneBill("wo-check"),
        3,
        [edit],
        guests,
      );
    },
  );
});

describe("till-app: Split a table's list of tables", () => {
  const atTwo = seated({}, { tableIds: ["t4", "t5"] });
  const table5 = seated({ id: "t5", label: "5" }, { tableIds: ["t4", "t5"] });

  it("the list of tables closes, and the order keeps drawing, when a read finds the party has gone", async () => {
    const floor = { left: false };
    let answerMerge = () => {};
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        floor.left
          ? [table({ state: "open-tab", hasOpenTab: true }), table({ id: "t5", label: "5" })]
          : [atTwo, table5],
      ),
      mergeBills: vi.fn(() => new Promise<void>((resolve) => (answerMerge = resolve))),
    });
    const order = await openPartyTable(el);
    emit(order, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    await openPartyMenu(order);
    await userEvent.click(
      order.shadowRoot!.querySelector<HTMLElement>('[data-action="split-table"]')!,
    );
    await flush(el);
    expect(order.shadowRoot!.querySelector("[data-split-table]")).not.toBeNull();

    floor.left = true;
    answerMerge();
    await flush(el, 5);

    expect(order.party).toBeNull();
    await order.updateComplete;
    expect(order.shadowRoot!.querySelector("[data-split-table]")).toBeNull();
    order.requestUpdate();
    await order.updateComplete;
  });

  it("the list of tables closes, sending nothing, when a read leaves the party on one table", async () => {
    const floor = { left: false };
    let answerMerge = () => {};
    const { el } = await mountApp({
      getTablesState: vi.fn(async () =>
        floor.left
          ? [seated({}, { tableIds: ["t4"] }), table({ id: "t5", label: "5" })]
          : [atTwo, table5],
      ),
      mergeBills: vi.fn(() => new Promise<void>((resolve) => (answerMerge = resolve))),
    });
    const order = await openPartyTable(el);
    emit(order, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    await openPartyMenu(order);
    await userEvent.click(
      order.shadowRoot!.querySelector<HTMLElement>('[data-action="split-table"]')!,
    );
    await flush(el);
    expect(order.shadowRoot!.querySelector("[data-split-table]")).not.toBeNull();

    floor.left = true;
    answerMerge();
    await flush(el, 5);

    expect(order.party?.tableIds).toEqual(["t4"]);
    await order.updateComplete;
    expect(order.shadowRoot!.querySelector("[data-split-table]")).toBeNull();
    expect(api.splitTable).not.toHaveBeenCalled();
  });
});

describe("till-app: table relocation editing observations", () => {
  const sourceEdits = [
    { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
    { billId: "wo-check", editorVersion: 3, draftId: null, draftRevision: null },
  ];
  const destinationEdits = [
    { billId: "wo-7", editorVersion: 5, draftId: null, draftRevision: null },
    { billId: "wo-empty", editorVersion: 2, draftId: null, draftRevision: null },
  ];
  const commands = [
    { event: "move-guests", method: "moveGuests", detail: { toTableId: "t7" } },
    { event: "join-tables", method: "joinTables", detail: { tableId: "t7" } },
    {
      event: "move-bill",
      method: "moveBill",
      detail: { to: { tableId: "t7", seated: { id: "v7", revision: 9 } } },
    },
  ] as const;

  function observations(missing?: string) {
    return vi.fn(async (partyId: string) => ({
      drafts: [],
      billEdits: (partyId === "v7"
        ? destinationEdits
        : [
            ...sourceEdits,
            { billId: "unrelated", editorVersion: 99, draftId: null, draftRevision: null },
          ]
      )
        .filter((edit) => edit.billId !== missing)
        .reverse()
        .map((edit) => ({ ...edit, editorId: null, editorName: null })),
    }));
  }

  it.each(commands)(
    "$method includes the complete affected set, including empty destinations",
    async (command) => {
      const listDrafts = observations();
      const { el } = await mountApp({ listDrafts });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await flush(el, 6);
      expect(api[command.method]).toHaveBeenCalledOnce();
      expect(vi.mocked(api[command.method]).mock.calls[0]!.at(-1)).toEqual({
        expectedPartyRevision: 3,
        ...(command.method === "moveBill" ? { partyId: "v1" } : {}),
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits:
          command.method === "moveBill"
            ? [sourceEdits[0], ...destinationEdits]
            : [sourceEdits[0], destinationEdits[0], sourceEdits[1], destinationEdits[1]],
      });
      expect(listDrafts).toHaveBeenCalledWith("v7");
      expect(drafts.saveDraft).not.toHaveBeenCalled();
      expect(drafts.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it("keeps a failed Join destination read beside the choices", async () => {
    const read = observations();
    const { el } = await mountApp({
      listDrafts: async (partyId: string) => {
        if (partyId === "v7") throw new Error("Destination unavailable");
        return read(partyId);
      },
    });
    const order = await openPartyTable(el);
    const root = order.shadowRoot!;
    await openPartyMenu(order);
    await userEvent.click(root.querySelector<HTMLElement>('[data-action="join"]')!);
    await userEvent.click(root.querySelector<HTMLElement>('[data-target="t7"]')!);

    await expect
      .poll(() => root.querySelector("[data-action-panel] [role=alert]")?.textContent?.trim())
      .toBe(t("table.reread_failed"));
    expect(banner(el)).toBeNull();
    expect(api.joinTables).not.toHaveBeenCalled();
  });

  const destinationConflict = {
    billId: "wo-7",
    editorId: "luis",
    editorName: "Luis",
    editorVersion: 6,
    draftId: "draft-luis",
    draftRevision: 4,
  };
  const destinationRefusal = {
    code: "draft.taken_over",
    status: 409,
    billId: destinationConflict.billId,
    draftId: destinationConflict.draftId,
    ownerId: destinationConflict.editorId,
    ownerName: destinationConflict.editorName,
    edit: destinationConflict,
    conflicts: [destinationConflict],
  };

  it.each(commands)("$method offers the other party's draft from its refusal", async (command) => {
    const { billId } = destinationConflict;
    const send = vi.fn().mockRejectedValue(destinationRefusal);
    const takeOverDraft = vi.fn().mockRejectedValue({ code: "draft.not_found", status: 404 });
    const { el } = await mountApp({
      listDrafts: observations(),
      [command.method]: send,
      takeOverDraft,
    });
    emit(await openPartyTable(el), command.event, command.detail);
    const dialog = () => el.shadowRoot!.querySelector("till-bill-edit-conflicts-dialog");
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    const root = dialog()!.shadowRoot!;
    await userEvent.click(root.querySelector<HTMLElement>('[data-split-take-over="wo-7"]')!);
    await userEvent.click(root.querySelector<HTMLElement>("[data-confirm-take-over]")!);
    expect(takeOverDraft).toHaveBeenCalledExactlyOnceWith(
      "v7",
      "draft-luis",
      {
        revision: 4,
        expectedEdit: { billId, editorVersion: 6, draftId: "draft-luis", draftRevision: 4 },
        submissionId: expect.any(String),
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(t("table.take_over_changed"));
  });

  it.each(["switches bills", "signs out"] as const)(
    "retires the conflict dialog if the waiter %s while take-over answers",
    async (action) => {
      const joinTables = vi.fn().mockRejectedValue(destinationRefusal);
      let refuse!: (error: unknown) => void;
      const takeOverDraft = vi.fn(
        () =>
          new Promise((_, reject) => {
            refuse = reject;
          }),
      );
      const { el } = await mountApp({ listDrafts: observations(), joinTables, takeOverDraft });
      emit(await openPartyTable(el), "join-tables", { tableId: "t7" });
      const dialog = () => el.shadowRoot!.querySelector("till-bill-edit-conflicts-dialog");
      await vi.waitFor(() => expect(dialog()).not.toBeNull());
      const root = dialog()!.shadowRoot!;
      await userEvent.click(root.querySelector<HTMLElement>('[data-split-take-over="wo-7"]')!);
      await userEvent.click(root.querySelector<HTMLElement>("[data-confirm-take-over]")!);
      expect(takeOverDraft).toHaveBeenCalledOnce();

      if (action === "switches bills")
        emit(tableOrder(el)!, "switch-bill", { workingOrderId: "wo-check" });
      else emit(tableOrder(el)!, "logout");
      await vi.waitFor(() => expect(dialog()).toBeNull());
      refuse({ code: "draft.not_found", status: 404 });
      await flush(el, 6);

      if (action === "switches bills")
        emit(tableOrder(el)!, "switch-bill", { workingOrderId: "wo-4" });
      else {
        emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
        await flush(el, 6);
        emit(shell(el), "screen-select", { screen: "floor" });
        await flush(el);
        emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      }
      await flush(el, 6);
      expect(tableOrder(el)?.orderId).toBe("wo-4");
      expect(dialog()).toBeNull();
      expect(joinTables).toHaveBeenCalledOnce();
    },
  );

  it("offers the draft on the bill being merged", async () => {
    const conflict = {
      billId: "wo-check",
      editorId: "luis",
      editorName: "Luis",
      editorVersion: 4,
      draftId: "draft-luis",
      draftRevision: 3,
    };
    const mergeBills = vi.fn().mockRejectedValue({
      code: "draft.taken_over",
      status: 409,
      billId: conflict.billId,
      draftId: conflict.draftId,
      ownerId: conflict.editorId,
      ownerName: conflict.editorName,
      edit: conflict,
      conflicts: [conflict],
    });
    const { el } = await mountApp({ mergeBills, listDrafts: observations() });
    emit(await openPartyTable(el), "merge-bills", { fromBillId: "wo-check" });
    await vi.waitFor(() =>
      expect(
        el
          .shadowRoot!.querySelector("till-bill-edit-conflicts-dialog")
          ?.shadowRoot?.querySelector('[data-split-take-over="wo-check"]'),
      ).toBeTruthy(),
    );
  });

  it.each(commands)("$method refuses missing source metadata", async (command) => {
    const { el } = await mountApp({ listDrafts: observations("wo-4") });
    const order = await openPartyTable(el);
    emit(order, command.event, command.detail);
    await flush(el, 6);
    expect(api[command.method]).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it.each(commands)(
    "$method refuses an unreadable destination without sending",
    async (command) => {
      const read = observations();
      const { el } = await mountApp({
        listDrafts: vi.fn(async (partyId: string) => {
          if (partyId === "v7") throw new Error("offline");
          return read(partyId);
        }),
      });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await flush(el, 6);
      expect(api[command.method]).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(t("table.reread_failed"));
    },
  );

  it.each(["on the table", "in the picker"] as const)(
    "refuses a move %s when both table reads name the same bill",
    async (surface) => {
      const read = observations();
      const { el } = await mountApp({
        listDrafts: vi.fn(async (partyId: string) => {
          const result = await read(partyId);
          if (partyId !== "v7") return result;
          return {
            ...result,
            billEdits: [
              ...result.billEdits,
              { ...sourceEdits[0]!, editorId: null, editorName: null },
            ],
          };
        }),
      });
      const order = await openPartyTable(el);
      if (surface === "in the picker") {
        await relocationPrompt(el, "move-bill");
        await expect
          .poll(
            () =>
              order.shadowRoot!.querySelector('[data-action-panel] [role="alert"]')?.textContent ??
              "",
          )
          .toContain(codeMessage("draft.out_of_date"));
      } else {
        emit(order, "move-bill", { to: { tableId: "t7", seated: { id: "v7", revision: 9 } } });
        await expect
          .poll(() => banner(el)?.textContent ?? "")
          .toContain(codeMessage("draft.out_of_date"));
      }
      expect(api.moveBill).not.toHaveBeenCalled();
    },
  );

  it("Move bill to the counter sends only that bill's observation", async () => {
    const { el } = await mountApp({ listDrafts: observations() });
    const order = await openPartyTable(el);
    emit(order, "move-bill", { to: { counter: true } });
    await flush(el, 6);
    expect(api.moveBill).toHaveBeenCalledWith(
      "wo-4",
      { counter: { zoneId: "z1" } },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        expectedEdits: [sourceEdits[0]],
      },
    );
  });

  for (const outcome of ["success", "refusal"] as const) {
    it.each(commands)("$method ignores a replaced API's late " + outcome, async (command) => {
      let resolve!: (value: object) => void;
      let reject!: (reason: unknown) => void;
      const pending = new Promise<object>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      const sending = vi.fn(() => pending);
      const { el } = await mountApp({ listDrafts: observations(), [command.method]: sending });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await expect.poll(() => sending.mock.calls.length).toBe(1);
      const original = api;
      const replacement = stubApi({ listDrafts: observations() });
      el.api = replacement;
      await flush(el, 6);
      const floorReads = vi.mocked(replacement.getTablesState).mock.calls.length;
      const billReads = vi.mocked(replacement.getPartyBills).mock.calls.length;
      if (outcome === "success")
        resolve({ partyId: "v7", billId: "wo-7", billIds: ["wo-7", "wo-4"] });
      else reject({ code: "draft.taken_over" });
      await pending.catch(() => undefined);
      await flush(el, 6);
      expect(original[command.method]).toHaveBeenCalledOnce();
      expect(replacement.getTablesState).toHaveBeenCalledTimes(floorReads);
      expect(replacement.getPartyBills).toHaveBeenCalledTimes(billReads);
      expect(tableOrder(el)?.orderId).toBe("wo-4");
      expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("draft.taken_over"));
    });
  }
  /** Picks Table 7 for `verb` through the screen, which asks no bill question. */
  async function relocationPrompt(el: TillApp, verb: string): Promise<void> {
    const order = tableOrder(el)!;
    if (verb === "move-bill") await openTableMenu(order);
    else await openPartyMenu(order);
    for (const selector of [`[data-action="${verb}"]`, '[data-target="t7"]']) {
      await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>(selector)!);
      await flush(el);
    }
    expect(
      [...order.shadowRoot!.querySelectorAll("*")].filter((node) =>
        /^till-.+-dialog$/.test(node.localName),
      ),
    ).toEqual([]);
  }

  it("Move this bill shows a destination read failure in the picker", async () => {
    const read = observations();
    const { el } = await mountApp({
      listDrafts: vi.fn(async (partyId: string) => {
        if (partyId === "v7") throw new Error("offline");
        return read(partyId);
      }),
    });
    const order = await openPartyTable(el);
    await relocationPrompt(el, "move-bill");
    await flush(el, 6);
    const panel = order.shadowRoot!.querySelector("[data-action-panel]")!;
    await expect
      .element(page.elementLocator(panel).getByRole("alert"))
      .toHaveTextContent("Could not read the destination's bills.");
    const message = panel.querySelector('[role="alert"]')!;
    const frame = message.closest("wt-full-screen-panel")!;
    expect(frame.getBoundingClientRect().bottom - message.getBoundingClientRect().bottom).toBe(16);
    expect(api.moveBill).not.toHaveBeenCalled();
  });

  const verbs = [
    { verb: "move", method: "moveGuests" },
    { verb: "join", method: "joinTables" },
    { verb: "move-bill", method: "moveBill" },
  ] as const;

  it.each(verbs)(
    "$method keeps its source observation while the destination is read",
    async ({ verb, method }) => {
      let changed = false;
      let destinationRead: (() => void) | undefined;
      const read = observations();
      const listDrafts = vi.fn(async (partyId: string) => {
        if (partyId === "v7" && destinationRead === undefined)
          await new Promise<void>((resolve) => (destinationRead = resolve));
        const snapshot = await read(partyId);
        if (changed && partyId === "v1")
          snapshot.billEdits.find((edit) => edit.billId === "wo-4")!.editorVersion = 8;
        return snapshot;
      });
      const { el } = await mountApp({ listDrafts });
      await openPartyTable(el);
      await relocationPrompt(el, verb);
      expect(destinationRead).toBeDefined();
      changed = true;
      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      destinationRead!();
      await flush(el, 6);
      expect(api[method]).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  it.each(verbs)(
    "$method sends the destination observation read when the table was picked",
    async ({ verb, method }) => {
      const listDrafts = observations();
      let readsAtSend = -1;
      const sending = vi.fn(async () => {
        readsAtSend = listDrafts.mock.calls.filter(([id]) => id === "v7").length;
        return { partyId: "v1", billId: "wo-7", billIds: ["wo-4", "wo-7"] };
      });
      const { el } = await mountApp({ listDrafts, [method]: sending });
      await openPartyTable(el);
      const before = listDrafts.mock.calls.filter(([id]) => id === "v7").length;
      await relocationPrompt(el, verb);
      expect(listDrafts).toHaveBeenCalledWith("v7");
      await flush(el, 6);
      expect(api[method]).toHaveBeenCalledOnce();
      expect(readsAtSend).toBe(before + 1);
      expect(vi.mocked(api[method]).mock.calls[0]!.at(-1)).toMatchObject({
        expectedEdits:
          method === "moveBill"
            ? [sourceEdits[0], ...destinationEdits]
            : [sourceEdits[0], destinationEdits[0], sourceEdits[1], destinationEdits[1]],
      });
    },
  );
  for (const code of ["draft.taken_over", "draft.out_of_date"] as const) {
    it.each(commands)(
      "$method preserves the " + code + " refusal and refreshes editing metadata",
      async (command) => {
        const listDrafts = observations();
        const sending = vi.fn().mockRejectedValue({ code });
        const { el } = await mountApp({ listDrafts, [command.method]: sending });
        const order = await openPartyTable(el);
        const reads = listDrafts.mock.calls.filter(([id]) => id === "v1").length;
        emit(order, command.event, command.detail);
        await flush(el, 6);
        expect(sending).toHaveBeenCalledOnce();
        expect(banner(el)?.textContent).toContain(codeMessage(code));
        expect(listDrafts.mock.calls.filter(([id]) => id === "v1").length).toBeGreaterThan(reads);
        expect(drafts.saveDraft).not.toHaveBeenCalled();
        expect(drafts.takeOverDraft).not.toHaveBeenCalled();
      },
    );
  }

  it.each(commands)(
    "$method cannot send after switching bill while reading the destination",
    async (command) => {
      const read = observations();
      let resolve!: () => void;
      const pending = new Promise<void>((done) => {
        resolve = done;
      });
      let started = false;
      const listDrafts = vi.fn(async (partyId: string) => {
        if (partyId === "v7") {
          started = true;
          await pending;
        }
        return read(partyId);
      });
      const { el } = await mountApp({ listDrafts });
      const order = await openPartyTable(el);
      emit(order, command.event, command.detail);
      await expect.poll(() => started).toBe(true);
      emit(order, "take-payment", { workingOrderId: "wo-check" });
      await flush(el, 6);
      expect(tableOrder(el)!.orderId).toBe("wo-check");
      resolve();
      await pending;
      await flush(el, 6);
      expect(api[command.method]).not.toHaveBeenCalled();
      expect(tableOrder(el)!.orderId).toBe("wo-check");
    },
  );

  for (const refused of [null, undefined]) {
    it.each(commands)(
      "$method preserves a generic relocation refusal for " + String(refused),
      async (command) => {
        const { el } = await mountApp({
          listDrafts: observations(),
          [command.method]: vi.fn().mockRejectedValue(refused),
        });
        const order = await openPartyTable(el);
        emit(order, command.event, command.detail);
        await flush(el, 6);
        expect(api[command.method]).toHaveBeenCalledOnce();
        expect(banner(el)?.textContent).toContain(t("table.error"));
      },
    );
  }
});

describe("till-app: closing editing observations", () => {
  const edits: import("./api/order-types.js").BillEditExpected[] = [
    { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
    { billId: "wo-check", editorVersion: 3, draftId: null, draftRevision: null },
  ];
  function observations(missing?: string) {
    return vi.fn(async () => ({
      drafts: [],
      billEdits: [...edits, { ...edits[0]!, billId: "unrelated", editorVersion: 99 }]
        .filter((edit) => edit.billId !== missing)
        .reverse()
        .map((edit) => ({ ...edit, editorId: null, editorName: null })),
    }));
  }
  async function mountClosing(overrides: Record<string, unknown> = {}) {
    return mountApp({
      recordUnpaidDeparture: vi.fn().mockResolvedValue({ state: "closed", departures: [] }),
      ...overrides,
    });
  }
  async function openDeparture(el: TillApp) {
    emit(tableOrder(el)!, "record-unpaid-departure", { workingOrderId: "wo-4" });
    await flush(el);
    return el.shadowRoot!.querySelector<TillUnpaidDepartureDialog>("till-unpaid-departure-dialog");
  }
  async function confirmDeparture(el: TillApp) {
    const dialog = el.shadowRoot!.querySelector<TillUnpaidDepartureDialog>(
      "till-unpaid-departure-dialog",
    )!;
    emit(dialog, "unpaid-departure-continue", { reason: "Guests left" });
    await flush(el, 5);
  }

  it("Finish sends every family bill observation in bill-ID order, including settled bills", async () => {
    const { el } = await mountClosing({
      listDrafts: observations(),
      getPartyBills: vi.fn().mockResolvedValue([
        { ...checkBill, billNumber: 1 },
        { ...tabBill, billNumber: 2, status: "settled" },
      ]),
    });
    const order = await openPartyTable(el);
    emit(order, "finish-table", {});
    await flush(el);
    expect(api.finishTable).toHaveBeenCalledExactlyOnceWith("v1", 3, edits);
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it("unpaid departure sends the shown family's observations without saving or taking over", async () => {
    const { el } = await mountClosing({
      listDrafts: observations(),
      recordUnpaidDeparture: vi.fn().mockResolvedValue({ state: "closed", departures: [] }),
    });
    await openPartyTable(el);
    expect(await openDeparture(el)).not.toBeNull();
    await confirmDeparture(el);
    expect(api.recordUnpaidDeparture).toHaveBeenCalledWith(
      "v1",
      {
        expectedPartyRevision: 3,
        billId: "wo-4",
        expectedEdits: edits,
        reason: "Guests left",
        shownInvoice: null,
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.takeOverDraft).not.toHaveBeenCalled();
  });

  it.each(["finish-table", "record-unpaid-departure"])(
    "%s refuses missing metadata for another bill",
    async (event) => {
      const { el } = await mountClosing({ listDrafts: observations("wo-check") });
      const order = await openPartyTable(el);
      emit(order, event, event === "record-unpaid-departure" ? { workingOrderId: "wo-4" } : {});
      await flush(el);
      expect(api.finishTable).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-unpaid-departure-dialog")).toBeNull();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  it.each(["editorVersion", "draftRevision"] as const)(
    "unpaid departure retains its opening %s after a focus refresh",
    async (field) => {
      let changed = false;
      const read = observations();
      const listDrafts = vi.fn(async () => {
        const snapshot = await read();
        if (changed) snapshot.billEdits.find((edit) => edit.billId === "wo-4")![field] = 9;
        return snapshot;
      });
      const { el } = await mountClosing({ listDrafts });
      await openPartyTable(el);
      await openDeparture(el);
      changed = true;
      const reads = listDrafts.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
      await flush(el);
      await confirmDeparture(el);
      expect(api.recordUnpaidDeparture).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    },
  );

  it("does not hold the selected departure back when another bill’s editor changes", async () => {
    let changed = false;
    const read = observations();
    const listDrafts = vi.fn(async () => {
      const snapshot = await read();
      if (changed) snapshot.billEdits.find((edit) => edit.billId === "wo-check")!.editorVersion = 9;
      return snapshot;
    });
    const { el } = await mountClosing({
      listDrafts,
      recordUnpaidDeparture: vi.fn().mockResolvedValue({ state: "open", departures: [] }),
    });
    await openPartyTable(el);
    await openDeparture(el);
    changed = true;
    const reads = listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listDrafts.mock.calls.length).toBeGreaterThan(reads);
    await flush(el);
    await confirmDeparture(el);
    expect(api.recordUnpaidDeparture).toHaveBeenCalledWith(
      "v1",
      expect.objectContaining({ billId: "wo-4", expectedEdits: edits }),
      expect.anything(),
    );
    expect(tableOrder(el)).not.toBeNull();
  });

  it("unpaid departure retains its opening party revision after a guest-count update", async () => {
    let changed = false;
    const { el } = await mountClosing({
      listDrafts: observations(),
      getTablesState: vi.fn(async () => [
        changed ? seated({}, { revision: 4 }) : table4,
        table7,
        table9,
      ]),
      recordUnpaidDeparture: vi.fn().mockResolvedValue({ state: "closed", departures: [] }),
    });
    await openPartyTable(el);
    await openDeparture(el);
    changed = true;
    emit(tableOrder(el)!, "guests-party", { guestCount: 4 });
    await flush(el);
    expect(tableOrder(el)!.party!.revision).toBe(4);
    await confirmDeparture(el);
    expect(api.recordUnpaidDeparture).toHaveBeenCalledWith(
      "v1",
      {
        expectedPartyRevision: 3,
        billId: "wo-4",
        expectedEdits: edits,
        reason: "Guests left",
        shownInvoice: null,
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it.each(["success", "refusal"] as const)(
    "Finish ignores a late %s after API replacement",
    async (outcome) => {
      const pending = held();
      const { el } = await mountClosing({ listDrafts: observations(), finishTable: pending.call });
      emit(await openPartyTable(el), "finish-table", {});
      await flush(el);
      const replacement = stubApi({ listDrafts: observations(), recordUnpaidDeparture: vi.fn() });
      el.api = replacement;
      await flush(el);
      const reads = vi.mocked(replacement.getTablesState).mock.calls.length;
      if (outcome === "success") pending.answer.settle({ state: "closed" });
      else pending.answer.refuse({ code: "draft.taken_over" });
      await flush(el);
      expect(tableOrder(el)?.party?.id).toBe("v1");
      expect(replacement.getTablesState).toHaveBeenCalledTimes(reads);
      expect(banner(el)).toBeNull();
    },
  );

  it("unpaid departure refuses a confirmation after API replacement", async () => {
    const { el } = await mountClosing({ listDrafts: observations() });
    await openPartyTable(el);
    await openDeparture(el);
    const replacement = stubApi({ listDrafts: observations(), recordUnpaidDeparture: vi.fn() });
    el.api = replacement;
    await flush(el);
    await confirmDeparture(el);
    expect(api.recordUnpaidDeparture).not.toHaveBeenCalled();
    expect(replacement.recordUnpaidDeparture).not.toHaveBeenCalled();
  });

  it.each(["success", "refusal"] as const)(
    "unpaid departure ignores a late %s after API replacement",
    async (outcome) => {
      const pending = held();
      const { el } = await mountClosing({
        listDrafts: observations(),
        recordUnpaidDeparture: pending.call,
      });
      await openPartyTable(el);
      await openDeparture(el);
      await confirmDeparture(el);
      expect(pending.call).toHaveBeenCalledOnce();
      const replacement = stubApi({ listDrafts: observations(), recordUnpaidDeparture: vi.fn() });
      el.api = replacement;
      await flush(el);
      const reads = vi.mocked(replacement.getTablesState).mock.calls.length;
      if (outcome === "success") pending.answer.settle({ state: "closed", departures: [] });
      else pending.answer.refuse({ code: "draft.taken_over" });
      await flush(el);
      expect(tableOrder(el)?.party?.id).toBe("v1");
      expect(replacement.getTablesState).toHaveBeenCalledTimes(reads);
      expect(banner(el)).toBeNull();
      const dialog = el.shadowRoot!.querySelector<TillUnpaidDepartureDialog>(
        "till-unpaid-departure-dialog",
      )!;
      expect(dialog.busy).toBe(true);
      expect(dialog.refusal).toBeNull();
    },
  );
  it.each(["success", "refusal"] as const)(
    "unpaid departure ignores a late approver-read %s after API replacement",
    async (outcome) => {
      const authorizers = held();
      const { el } = await mountClosing({
        listDrafts: observations(),
        recordUnpaidDeparture: vi
          .fn()
          .mockRejectedValue({ code: "authorization.not_permitted", status: 403 }),
        listUnpaidDepartureAuthorizers: authorizers.call,
      });
      await openPartyTable(el);
      await openDeparture(el);
      await confirmDeparture(el);
      expect(authorizers.call).toHaveBeenCalledOnce();
      el.api = stubApi({ listDrafts: observations(), recordUnpaidDeparture: vi.fn() });
      await flush(el);
      if (outcome === "success")
        authorizers.answer.settle([{ personId: "sup-1", displayName: "Luis" }]);
      else authorizers.answer.refuse(new Error("Read failed"));
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-departure-approval]")).toBeNull();
      const dialog = el.shadowRoot!.querySelector<TillUnpaidDepartureDialog>(
        "till-unpaid-departure-dialog",
      )!;
      expect(dialog.busy).toBe(true);
      expect(dialog.refusal).toBeNull();
    },
  );
  for (const code of ["draft.out_of_date", "draft.taken_over"] as const) {
    it.each(["finish", "departure"] as const)(
      "%s retains the " + code + " refusal while refreshing bill metadata",
      async (command) => {
        const listDrafts = observations();
        const sending = vi.fn().mockRejectedValue({ code, status: 409 });
        const { el } = await mountClosing({
          listDrafts,
          [command === "finish" ? "finishTable" : "recordUnpaidDeparture"]: sending,
        });
        const order = await openPartyTable(el);
        if (command === "departure") await openDeparture(el);
        const reads = listDrafts.mock.calls.length;
        if (command === "finish") emit(order, "finish-table", {});
        else await confirmDeparture(el);
        await flush(el, 5);
        expect(sending).toHaveBeenCalledOnce();
        expect(listDrafts.mock.calls.length).toBeGreaterThan(reads);
        if (command === "finish") expect(banner(el)?.textContent).toContain(codeMessage(code));
        else {
          const dialog = el.shadowRoot!.querySelector<TillUnpaidDepartureDialog>(
            "till-unpaid-departure-dialog",
          )!;
          expect(dialog.refusal?.code).toBe(code);
          expect(dialog.shadowRoot!.querySelector("[data-error]")?.textContent).toBe(
            codeMessage(code),
          );
        }
        expect(drafts.saveDraft).not.toHaveBeenCalled();
        expect(drafts.takeOverDraft).not.toHaveBeenCalled();
      },
    );
  }
});

it.each(["en-GB", "es-ES"] as const)(
  "keeps the request-device recovery instruction when marking cleared in %s",
  async (locale) => {
    const { el } = await mountApp({
      markTableCleared: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    });
    const screen = await toFloor(el);
    setLocale(locale);
    try {
      emit(screen, "mark-cleared", { tableId: "t4" });
      await flush(el);
      expect(banner(el)!.textContent).toContain(codeMessage("device.unauthorized", locale));
    } finally {
      setLocale("en");
    }
  },
);

const acme = {
  taxId: "B11111111",
  legalName: "Acme Travel SL",
  address: "Carrer Major 1, Valencia",
  countryCode: "ES",
};
const barSol = {
  taxId: "B22222222",
  legalName: "Bar Sol SL",
  address: "Calle Sol 2, Madrid",
  countryCode: "ES",
};
const question = (el: TillApp) =>
  el.shadowRoot!.querySelector<WtDialog & HTMLElement>("[data-merge-invoice]");
type Drawn = Awaited<ReturnType<typeof actionButtons>>[number];
const buttons = (el: TillApp) =>
  [...question(el)!.querySelectorAll<HTMLElement>("wt-button")].map((b) => b.textContent!.trim());
const press = async (el: TillApp, selector: string) => {
  question(el)!.querySelector<HTMLElement>(selector)!.click();
  await flush(el);
};

describe("till-app: merging a bill set for a full invoice", () => {
  const acmeCheck: PartyBill = { ...checkBill, invoiceType: "F1", recipient: acme };
  const barSolTab: PartyBill = { ...tabBill, invoiceType: "F1", recipient: barSol };
  const mergeEdits = {
    expectedPartyRevision: 3,
    partyId: "v1",
    expectedEdits: closingEdits,
  };

  async function mergeCheckInto(
    bills: PartyBill[],
    overrides: Record<string, unknown> = {},
    language?: "es",
  ) {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue(bills),
      ...overrides,
    });
    const order = await openPartyTable(el);
    if (language !== undefined) setLocale(language);
    emit(order, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    return el;
  }

  it("asks before merging a full-invoice bill into a simplified one, in English", async () => {
    const el = await mergeCheckInto([tabBill, acmeCheck]);

    expect(question(el)!.heading).toBe("Bill 2 has a full invoice");
    expect(question(el)!.textContent).toContain(
      "Bill 2 is set for a full invoice to Acme Travel SL · B11111111. Merging puts every dish on Bill 1, invoiced to Acme Travel SL · B11111111.",
    );
    expect(buttons(el)).toEqual(["Do not merge", "Merge and invoice Acme Travel SL · B11111111"]);
    expect(api.mergeBills).not.toHaveBeenCalled();
  });

  it("asks before merging a full-invoice bill into a simplified one, in Spanish", async () => {
    try {
      const el = await mergeCheckInto([tabBill, acmeCheck], {}, "es");

      expect(question(el)!.heading).toBe("La cuenta 2 tiene factura completa");
      expect(question(el)!.textContent).toContain(
        "La cuenta 2 está a nombre de Acme Travel SL · B11111111 para factura completa. Al juntarlas, todos los platos pasan a la cuenta 1, facturada a Acme Travel SL · B11111111.",
      );
      expect(buttons(el)).toEqual(["No juntar", "Juntar y facturar a Acme Travel SL · B11111111"]);
    } finally {
      setLocale("en");
    }
  });

  it("Do not merge closes the question and sends nothing", async () => {
    const el = await mergeCheckInto([tabBill, acmeCheck]);

    await press(el, "[data-merge-cancel]");

    expect(question(el)).toBeNull();
    expect(api.mergeBills).not.toHaveBeenCalled();
  });

  it("Merge and invoice sends the merged-away bill's customer to keep, and the receiving bill as simplified", async () => {
    const el = await mergeCheckInto([tabBill, acmeCheck]);

    await press(el, '[data-merge-keep="from"]');

    expect(question(el)).toBeNull();
    expect(api.mergeBills).toHaveBeenCalledWith("wo-4", "wo-check", mergeEdits, {
      keep: "from",
      into: null,
      from: { taxId: "B11111111" },
    });
  });

  it("asks which customer to keep when each bill has a different full invoice, in English", async () => {
    const el = await mergeCheckInto([barSolTab, acmeCheck]);

    expect(question(el)!.heading).toBe("Each bill has a full invoice");
    expect(question(el)!.textContent).toContain(
      "Bill 1 is invoiced to Bar Sol SL · B22222222 and Bill 2 to Acme Travel SL · B11111111. The merged bill can have only one.",
    );
    expect(buttons(el)).toEqual([
      "Do not merge",
      "Invoice Bar Sol SL · B22222222",
      "Invoice Acme Travel SL · B11111111",
    ]);
    expect(api.mergeBills).not.toHaveBeenCalled();
  });

  it("asks which customer to keep when each bill has a different full invoice, in Spanish", async () => {
    try {
      const el = await mergeCheckInto([barSolTab, acmeCheck], {}, "es");

      expect(question(el)!.heading).toBe("Cada cuenta tiene factura completa");
      expect(question(el)!.textContent).toContain(
        "La cuenta 1 se factura a Bar Sol SL · B22222222 y la cuenta 2 a Acme Travel SL · B11111111. La cuenta juntada solo puede tener una.",
      );
      expect(buttons(el)).toEqual([
        "No juntar",
        "Facturar a Bar Sol SL · B22222222",
        "Facturar a Acme Travel SL · B11111111",
      ]);
    } finally {
      setLocale("en");
    }
  });

  const threeChoices = [
    "No juntar",
    "Facturar a Bar Sol SL · B22222222",
    "Facturar a Acme Travel SL · B11111111",
  ];

  async function threeChoiceRow(width: number, bills = [barSolTab, acmeCheck], height = 844) {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    const el = await mergeCheckInto(bills, {}, "es");
    await pageAt(width, height);
    const row = question(el)!.querySelector("wt-form-actions")!;
    expect(row).not.toBeNull();
    for (const button of row.querySelectorAll("wt-button")) {
      expect(getComputedStyle(button.shadowRoot!.querySelector("button")!).fontSize).toBe("16px");
    }
    return row;
  }

  // At 390 px a customer's name and tax number can take two lines even with the whole row.
  it("at 390 px the three invoice choices each take a full-width row, No juntar first, at least 52 px tall with 16 px labels, in Spanish", async () => {
    const row = await threeChoiceRow(390);
    await vi.waitFor(async () => {
      const drawn = await actionButtons(row);
      expect(drawn.map(({ label }) => label)).toEqual(threeChoices);
      expect(drawn[0]!.height).toBe(52);
      for (const [index, { label, height, top, left, right }] of drawn.entries()) {
        expect(height, label).toBeGreaterThanOrEqual(52);
        expect(left, label).toBeCloseTo(0, 0);
        expect(right, label).toBeCloseTo(0, 0);
        if (index > 0) expect(top, label).toBeGreaterThanOrEqual(drawn[index - 1]!.top + 52);
      }
    }, 5_000);
  });

  it("at 1024 px three invoice choices that fit share one row, No juntar at the left and both customers at the right, in Spanish", async () => {
    const row = await threeChoiceRow(1024, [
      { ...barSolTab, recipient: { ...barSol, legalName: "Sol SL" } },
      { ...acmeCheck, recipient: { ...acme, legalName: "Acme SL" } },
    ]);
    await vi.waitFor(
      () =>
        expectActionsSideBySide(row, [
          "No juntar",
          "Facturar a Sol SL · B22222222",
          "Facturar a Acme SL · B11111111",
        ]),
      5_000,
    );
  });

  // A phone held sideways keeps the row: a stack would cover the question above it.
  it.each([
    [700, 844],
    [1024, 844],
    [568, 320],
  ])(
    "at %i × %i px the customer that does not fit sits alone under the row, its right edge level, No juntar still at the left, in Spanish",
    async (width, height) => {
      const row = await threeChoiceRow(width, undefined, height);
      await vi.waitFor(async () => {
        const drawn = await actionButtons(row);
        expect(drawn.map(({ label, lines, height }) => ({ label, lines, height }))).toEqual(
          threeChoices.map((label) => ({ label, lines: 1, height: 52 })),
        );
        const [keepNone, into, from] = drawn as [Drawn, Drawn, Drawn];
        expect(keepNone.left).toBeCloseTo(0, 0);
        expect(into.top).toBeCloseTo(keepNone.top, 0);
        expect(into.left).toBeGreaterThan(keepNone.left + keepNone.width);
        expect(into.right).toBeCloseTo(0, 0);
        expect(from.top).toBeGreaterThanOrEqual(into.top + into.height);
        expect(from.right).toBeCloseTo(0, 0);
        expect(from.left).toBeGreaterThan(0);
      }, 5_000);
    },
  );

  it("tells apart two customers with the same legal name by their tax numbers", async () => {
    const acmeMadrid: PartyBill = {
      ...tabBill,
      invoiceType: "F1",
      recipient: { ...barSol, legalName: acme.legalName },
    };
    const el = await mergeCheckInto([acmeMadrid, acmeCheck]);
    const keepText = (side: string) =>
      question(el)!.querySelector<HTMLElement>(`[data-merge-keep="${side}"]`)!.textContent!.trim();

    expect(question(el)!.textContent).toContain(
      "Bill 1 is invoiced to Acme Travel SL · B22222222 and Bill 2 to Acme Travel SL · B11111111.",
    );
    expect(keepText("into")).toBe("Invoice Acme Travel SL · B22222222");
    expect(keepText("from")).toBe("Invoice Acme Travel SL · B11111111");

    await press(el, '[data-merge-keep="into"]');
    expect(api.mergeBills).toHaveBeenLastCalledWith("wo-4", "wo-check", mergeEdits, {
      keep: "into",
      into: { taxId: "B22222222" },
      from: { taxId: "B11111111" },
    });
    emit(tableOrder(el)!, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    await press(el, '[data-merge-keep="from"]');
    expect(api.mergeBills).toHaveBeenLastCalledWith("wo-4", "wo-check", mergeEdits, {
      keep: "from",
      into: { taxId: "B22222222" },
      from: { taxId: "B11111111" },
    });
  });

  it("tells apart two customers with the same legal name and tax number by identifier type and country", async () => {
    try {
      const otherDocument = {
        ...acme,
        identifierType: "other-document" as const,
        identifierCountryCode: "FR",
      };
      const acmeSpain: PartyBill = { ...tabBill, invoiceType: "F1", recipient: acme };
      const el = await mergeCheckInto([acmeSpain, { ...acmeCheck, recipient: otherDocument }]);
      const keepText = (side: string) =>
        question(el)!
          .querySelector<HTMLElement>(`[data-merge-keep="${side}"]`)!
          .textContent!.trim();

      expect(question(el)!.textContent).toContain(
        "Bill 1 is invoiced to Acme Travel SL · B11111111 · Spanish tax ID and Bill 2 to Acme Travel SL · B11111111 · Other document · France.",
      );
      expect(keepText("into")).toBe("Invoice Acme Travel SL · B11111111 · Spanish tax ID");
      expect(keepText("from")).toBe("Invoice Acme Travel SL · B11111111 · Other document · France");

      setLocale("es");
      await flush(el);
      expect(keepText("into")).toBe("Facturar a Acme Travel SL · B11111111 · NIF español");
      expect(keepText("from")).toBe(
        "Facturar a Acme Travel SL · B11111111 · Otro documento · Francia",
      );

      await press(el, '[data-merge-keep="from"]');
      expect(api.mergeBills).toHaveBeenLastCalledWith("wo-4", "wo-check", mergeEdits, {
        keep: "from",
        into: { taxId: "B11111111" },
        from: { taxId: "B11111111", identifierType: "other-document", identifierCountryCode: "FR" },
      });
    } finally {
      setLocale("en");
    }
  });

  it("each customer's button sends its choice, naming both customers as the till read them", async () => {
    const passport = { ...acme, identifierType: "passport" as const, identifierCountryCode: "FR" };
    const el = await mergeCheckInto([barSolTab, { ...acmeCheck, recipient: passport }]);
    await press(el, '[data-merge-keep="into"]');
    expect(api.mergeBills).toHaveBeenLastCalledWith("wo-4", "wo-check", mergeEdits, {
      keep: "into",
      into: { taxId: "B22222222" },
      from: { taxId: "B11111111", identifierType: "passport", identifierCountryCode: "FR" },
    });

    emit(tableOrder(el)!, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    await press(el, '[data-merge-keep="from"]');
    expect(api.mergeBills).toHaveBeenLastCalledWith("wo-4", "wo-check", mergeEdits, {
      keep: "from",
      into: { taxId: "B22222222" },
      from: { taxId: "B11111111", identifierType: "passport", identifierCountryCode: "FR" },
    });
  });

  it.each([
    ["both bills are simplified", [tabBill, checkBill]],
    ["the bill merged away is simplified", [barSolTab, checkBill]],
    [
      "both bills name the same customer",
      [{ ...tabBill, invoiceType: "F1", recipient: acme }, acmeCheck],
    ],
  ] as const)("asks nothing and sends no invoice choice when %s", async (_, bills) => {
    const el = await mergeCheckInto([...bills]);

    expect(question(el)).toBeNull();
    expect(api.mergeBills).toHaveBeenCalledOnce();
    expect(vi.mocked(api.mergeBills).mock.calls[0]).toEqual(["wo-4", "wo-check", mergeEdits]);
  });

  it("a refusal for a changed invoice reads the bills again and asks the question they now raise", async () => {
    let bills: PartyBill[] = [tabBill, acmeCheck];
    const el = await mergeCheckInto([], {
      getPartyBills: vi.fn(async () => bills),
      mergeBills: vi.fn(async () => {
        bills = [barSolTab, acmeCheck];
        throw { code: "bill.merge_invoice_choice_required" };
      }),
    });
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;

    await press(el, '[data-merge-keep="from"]');

    expect(api.getPartyBills).toHaveBeenCalledTimes(reads + 1);
    expect(question(el)!.heading).toBe("Each bill has a full invoice");
    expect(banner(el)).toBeNull();
  });

  it("a refusal for a changed invoice whose bills now raise no question says the details changed", async () => {
    let bills: PartyBill[] = [tabBill, acmeCheck];
    const el = await mergeCheckInto([], {
      getPartyBills: vi.fn(async () => bills),
      mergeBills: vi.fn(async () => {
        bills = [tabBill, checkBill];
        throw { code: "bill.merge_invoice_choice_required" };
      }),
    });

    await press(el, '[data-merge-keep="from"]');

    expect(question(el)).toBeNull();
    expect(banner(el)!.textContent).toContain("The bills' invoice details have changed.");
    expect(api.mergeBills).toHaveBeenCalledOnce();
  });
});

describe("till-app: moving every dish off a bill set for a full invoice", () => {
  const acmeTab: PartyBill = { ...tabBill, invoiceType: "F1", recipient: acme };
  const barSolCheck: PartyBill = { ...checkBill, invoiceType: "F1", recipient: barSol };
  const moveEdits = {
    expectedPartyRevision: 3,
    partyId: "v1",
    expectedEdits: [
      { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      { billId: "wo-check", editorVersion: 0, draftId: null, draftRevision: null },
    ],
  };
  const newBillEdits = {
    expectedPartyRevision: 3,
    partyId: "v1",
    expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
  };

  async function moveEveryDish(
    bills: PartyBill[],
    toBillId: string | null,
    overrides: Record<string, unknown> = {},
    language?: "es",
  ) {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue(bills),
      ...overrides,
    });
    const order = await openPartyTable(el);
    if (language !== undefined) setLocale(language);
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId });
    await flush(el);
    return el;
  }

  it("asks before moving every dish onto a simplified bill, in English", async () => {
    const el = await moveEveryDish([acmeTab, checkBill], "wo-check");

    expect(question(el)!.heading).toBe("Bill 1 has a full invoice");
    expect(question(el)!.textContent).toContain(
      "Bill 1 is set for a full invoice to Acme Travel SL · B11111111. Moving every dish puts them on Bill 2, invoiced to Acme Travel SL · B11111111.",
    );
    expect(buttons(el)).toEqual(["Do not move", "Move and invoice Acme Travel SL · B11111111"]);
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it("asks before moving every dish onto a simplified bill, in Spanish", async () => {
    try {
      const el = await moveEveryDish([acmeTab, checkBill], "wo-check", {}, "es");

      expect(question(el)!.heading).toBe("La cuenta 1 tiene factura completa");
      expect(question(el)!.textContent).toContain(
        "La cuenta 1 está a nombre de Acme Travel SL · B11111111 para factura completa. Si mueves todos los platos, pasan a la cuenta 2, facturada a Acme Travel SL · B11111111.",
      );
      expect(buttons(el)).toEqual(["No mover", "Mover y facturar a Acme Travel SL · B11111111"]);
    } finally {
      setLocale("en");
    }
  });

  it("asks before moving every dish to a new bill, in English and Spanish", async () => {
    const el = await moveEveryDish([acmeTab, checkBill], null);

    expect(question(el)!.heading).toBe("Bill 1 has a full invoice");
    expect(question(el)!.textContent).toContain(
      "Bill 1 is set for a full invoice to Acme Travel SL · B11111111. Moving every dish puts them on a new bill, invoiced to Acme Travel SL · B11111111.",
    );
    expect(buttons(el)).toEqual(["Do not move", "Move and invoice Acme Travel SL · B11111111"]);

    try {
      setLocale("es");
      await flush(el);
      expect(question(el)!.textContent).toContain(
        "La cuenta 1 está a nombre de Acme Travel SL · B11111111 para factura completa. Si mueves todos los platos, pasan a una cuenta nueva, facturada a Acme Travel SL · B11111111.",
      );
      expect(buttons(el)).toEqual(["No mover", "Mover y facturar a Acme Travel SL · B11111111"]);
    } finally {
      setLocale("en");
    }
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it("asks which customer to keep when both bills have a different full invoice, in English and Spanish", async () => {
    const el = await moveEveryDish([acmeTab, barSolCheck], "wo-check");

    expect(question(el)!.heading).toBe("Each bill has a full invoice");
    expect(question(el)!.textContent).toContain(
      "Bill 2 is invoiced to Bar Sol SL · B22222222 and Bill 1 to Acme Travel SL · B11111111. The dishes can be invoiced to only one.",
    );
    expect(buttons(el)).toEqual([
      "Do not move",
      "Invoice Bar Sol SL · B22222222",
      "Invoice Acme Travel SL · B11111111",
    ]);

    try {
      setLocale("es");
      await flush(el);
      expect(question(el)!.textContent).toContain(
        "La cuenta 2 se factura a Bar Sol SL · B22222222 y la cuenta 1 a Acme Travel SL · B11111111. Los platos solo se pueden facturar a uno de los dos.",
      );
      expect(buttons(el)).toEqual([
        "No mover",
        "Facturar a Bar Sol SL · B22222222",
        "Facturar a Acme Travel SL · B11111111",
      ]);
    } finally {
      setLocale("en");
    }
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it("Do not move closes the question and sends nothing", async () => {
    const el = await moveEveryDish([acmeTab, checkBill], "wo-check");

    await press(el, "[data-merge-cancel]");

    expect(question(el)).toBeNull();
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it("Move and invoice sends the moved-from bill's customer to keep, and the receiving bill as simplified", async () => {
    const el = await moveEveryDish([acmeTab, checkBill], "wo-check");

    await press(el, '[data-merge-keep="from"]');

    expect(question(el)).toBeNull();
    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], "wo-check", moveEdits, {
      keep: "from",
      into: null,
      from: { taxId: "B11111111" },
    });
  });

  it("moving to a new bill sends the moved-from bill's customer and no receiving bill, without asking for different people", async () => {
    const big = { ...acmeTab, total: "3500.00", outstanding: "3500.00" };
    const el = await moveEveryDish([big, checkBill], null);

    await press(el, '[data-merge-keep="from"]');

    expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], null, newBillEdits, {
      keep: "from",
      into: null,
      from: { taxId: "B11111111" },
    });
  });

  it("each customer's button sends its choice, naming both customers as the till read them", async () => {
    const el = await moveEveryDish([acmeTab, barSolCheck], "wo-check");
    await press(el, '[data-merge-keep="into"]');
    expect(api.moveDishes).toHaveBeenLastCalledWith("wo-4", ["line-1"], "wo-check", moveEdits, {
      keep: "into",
      into: { taxId: "B22222222" },
      from: { taxId: "B11111111" },
    });

    emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId: "wo-check" });
    await flush(el);
    await press(el, '[data-merge-keep="from"]');
    expect(api.moveDishes).toHaveBeenLastCalledWith("wo-4", ["line-1"], "wo-check", moveEdits, {
      keep: "from",
      into: { taxId: "B22222222" },
      from: { taxId: "B11111111" },
    });
  });

  it("asks when every dish moves even though one of them carries an extra that is not picked", async () => {
    const extra: TabLine = { ...tabLine, id: "line-2", lineNo: 2, parentLineNo: 1 };
    const el = await moveEveryDish([acmeTab, checkBill], "wo-check", {
      getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine, extra], revision: 0 }),
    });

    expect(question(el)!.heading).toBe("Bill 1 has a full invoice");
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it("asks nothing and sends no invoice choice when a dish stays on the full-invoice bill", async () => {
    const other: TabLine = { ...tabLine, id: "line-2", lineNo: 2 };
    const el = await moveEveryDish([acmeTab, checkBill], "wo-check", {
      getTabLines: vi.fn().mockResolvedValue({ lines: [tabLine, other], revision: 0 }),
    });

    expect(question(el)).toBeNull();
    expect(api.moveDishes).toHaveBeenCalledOnce();
    expect(vi.mocked(api.moveDishes).mock.calls[0]).toEqual([
      "wo-4",
      ["line-1"],
      "wo-check",
      moveEdits,
    ]);
  });

  it("asks nothing and sends no invoice choice when the receiving bill names the same customer", async () => {
    const el = await moveEveryDish(
      [acmeTab, { ...checkBill, invoiceType: "F1", recipient: acme }],
      "wo-check",
    );

    expect(question(el)).toBeNull();
    expect(vi.mocked(api.moveDishes).mock.calls).toEqual([
      ["wo-4", ["line-1"], "wo-check", moveEdits],
    ]);
  });

  it("a refusal for a changed invoice reads the bills again and asks the question they now raise", async () => {
    let bills: PartyBill[] = [acmeTab, checkBill];
    const el = await moveEveryDish([], "wo-check", {
      getPartyBills: vi.fn(async () => bills),
      moveDishes: vi.fn(async () => {
        bills = [acmeTab, barSolCheck];
        throw { code: "bill.merge_invoice_choice_required" };
      }),
    });
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;

    await press(el, '[data-merge-keep="from"]');

    expect(api.getPartyBills).toHaveBeenCalledTimes(reads + 1);
    expect(question(el)!.heading).toBe("Each bill has a full invoice");
    expect(question(el)!.textContent).toContain("The dishes can be invoiced to only one.");
    expect(banner(el)).toBeNull();
  });

  it("a refusal for a changed invoice whose bills now raise no question says the details changed", async () => {
    let bills: PartyBill[] = [acmeTab, checkBill];
    const el = await moveEveryDish([], "wo-check", {
      getPartyBills: vi.fn(async () => bills),
      moveDishes: vi.fn(async () => {
        bills = [tabBill, checkBill];
        throw { code: "bill.merge_invoice_choice_required" };
      }),
    });

    await press(el, '[data-merge-keep="from"]');

    expect(question(el)).toBeNull();
    expect(banner(el)!.textContent).toContain("The bills' invoice details have changed.");
    expect(api.moveDishes).toHaveBeenCalledOnce();
  });

  it("a refusal for a changed invoice after another dish joined the bill asks nothing and says the details changed", async () => {
    let lines: TabLine[] = [tabLine];
    const el = await moveEveryDish([acmeTab, checkBill], "wo-check", {
      getTabLines: vi.fn(async () => ({ lines, revision: 0 })),
      moveDishes: vi.fn(async () => {
        lines = [tabLine, { ...tabLine, id: "line-2", lineNo: 2 }];
        throw { code: "bill.merge_invoice_choice_required" };
      }),
    });

    await press(el, '[data-merge-keep="from"]');

    expect(question(el)).toBeNull();
    expect(banner(el)!.textContent).toContain("The bills' invoice details have changed.");
    expect(api.moveDishes).toHaveBeenCalledOnce();
  });
});

describe("the way each table bill sells (A1522)", () => {
  it("hands the table screen the shown bill's own way and switch, following a switch of bill", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          tabBill,
          { ...checkBill, dining: "takeaway", diningChoice: "locked" } satisfies PartyBill,
        ]),
    });
    const order = await openPartyTable(el);
    expect(order.orderId).toBe("wo-4");
    expect([order.dining, order.diningChoice]).toEqual(["eat_in", "none"]);

    emit(order, "switch-bill", { workingOrderId: "wo-check" });
    await flush(el);

    expect(tableOrder(el)!.orderId).toBe("wo-check");
    expect([tableOrder(el)!.dining, tableOrder(el)!.diningChoice]).toEqual(["takeaway", "locked"]);
  });
  it("shows nothing on a saved bill the party's bills read did not list", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockRejectedValue(new Error("offline")),
    });
    const order = await openPartyTable(el);
    expect(order.orderId).toBe("wo-4");
    expect(order.diningChoice).toBe("unread");
    expect(order.shadowRoot!.querySelector("wt-segmented-control[name='dining']")).toBeNull();
    expect(order.shadowRoot!.querySelector("[data-dining-label]")).toBeNull();
  });
});
