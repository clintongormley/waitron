import { coffee, counter, defaultMenu, fixtureOffers } from "../test/till-app-fixture.js";
import { balanceOf } from "../test/bill-pay-app.js";
import { sheetRefusal } from "./widgets/test-helpers.js";
import { openTestTable, waitForTableExit } from "../test/open-test-table.js";
import { shownView } from "./screens/till-table-order-screen.test-helpers.js";
import { billChoiceText } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { sentCurrent } from "../test/sent-row-fixtures.js";
import { page, userEvent } from "vitest/browser";
import type { WtDialog } from "@waitron/ui";
import {
  cancelReason,
  actionButtons,
  expectActionsSideBySide,
  pageAt,
  panelBackButton,
  resetPage,
  usePhoneFont,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { formatMoney } from "@waitron/shared";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillApi } from "./api/client.js";
import type { FloorZone, TableState, PartyBill } from "./api/floor-api.js";
import type { TabLine } from "./api/kitchen-api.js";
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
  till,
  api,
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
  oneBill,
  onlyNewPartyBills,
  draftsOnceJoinedByAna,
  billsOnceJoinedByAna,
  cancelAnswer,
  cancelLine,
  GIVE_UP_MS,
  untilUnconfirmed,
  phone,
  floorThat,
} from "../test/party-app-fixture.js";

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

  it.each([undefined, "t4", null])("keeps booking source %s on zone retry", async (fromTableId) => {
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
    const fromTableIds = fromTableId ? [fromTableId, "t5"] : [];
    const getSeatBooking = vi.fn().mockImplementation(async (_id, _others, mode) =>
      mode === "choices"
        ? {
            choices: [
              {
                ...booking,
                id: "chosen",
                name: "Mia",
                paid: "10.00",
                phone: "5551234",
                tableIds: fromTableIds,
                tableLabel: fromTableId ? "Dining 4, Dining 5" : null,
              },
              booking,
            ],
          }
        : {
            booking: {
              ...booking,
              tableLabel: "4",
              tableLabels: ["Table 4", "Table 9"],
              tableIds: ["t4", "t9"],
            },
            warnings: [],
          },
    );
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
    expect(getSeatBooking).toHaveBeenCalledWith("t9", []);
    expect(
      screen
        .shadowRoot!.querySelector("till-seat-dialog")!
        .renderRoot.querySelector("wt-card .caption")?.textContent,
    ).toContain("Booked for 21:30 · Table\u00a04 and Table\u00a09");
    if (fromTableId === undefined) {
      await userEvent.click(page.getByRole("button", { name: "Garcia has arrived · seat 4" }));
    } else {
      await userEvent.click(page.getByRole("button", { name: "Another booking" }));
      const search = page.getByRole("searchbox");
      await expect.element(page.getByRole("button", { name: /Garcia.*21:30/ })).toBeVisible();
      await search.fill("5551234");
      await expect
        .element(page.getByRole("button", { name: /Garcia.*21:30/ }))
        .not.toBeInTheDocument();
      await userEvent.click(page.getByRole("button", { name: /Mia.*10.00/ }));
      expect(seatBooking).not.toHaveBeenCalled();
      const card = screen.shadowRoot!.querySelector("till-seat-dialog")!.renderRoot;
      expect(card.textContent?.includes("Dining 4, Dining 5 will be free.")).toBe(
        Boolean(fromTableId),
      );
      expect(card.querySelector("till-booking-payment-choice")).toBeNull();
      await userEvent.click(page.getByRole("button", { name: "Mia has arrived · seat 4" }));
    }
    const modal = () => el.shadowRoot!.querySelector("till-late-send-dialog");
    await expect
      .poll(() => modal()?.shadowRoot?.querySelector("wt-dialog")?.heading)
      .toBe("Terrace closed at 22:00");
    await userEvent.click(modal()!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!);
    await flush(el, 5);
    if (fromTableId !== undefined) {
      expect(seatBooking.mock.calls).toEqual([
        ["t9", "chosen", { fromTableIds }],
        ["t9", "chosen", { fromTableIds, closedZoneId: "z1" }],
      ]);
    } else
      expect(seatBooking.mock.calls).toEqual([
        ["t9", "booked-9", { fromTableIds: ["t4", "t9"] }],
        ["t9", "booked-9", { fromTableIds: ["t4", "t9"], closedZoneId: "z1" }],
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
    let answer!: (result: { booking: typeof booking; warnings: [] }) => void;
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
    answer({ booking, warnings: [] });
    await flush(el);
    expect(getSeatBooking).toHaveBeenCalledTimes(2);
    const reopened = screen.shadowRoot!.querySelector("till-seat-dialog")!;
    expect(reopened.renderRoot.querySelector("wt-card")).toBeNull();
    expect(reopened.renderRoot.textContent).toContain("The bookings could not be loaded.");
    const walkIn = reopened.renderRoot.querySelector<HTMLElement>('[data-count="3"]')!;
    expect(walkIn.checkVisibility()).toBe(true);
    await userEvent.click(walkIn);
    expect(reopened.renderRoot.querySelector("[data-seat-confirm]")?.hasAttribute("disabled")).toBe(
      false,
    );
    getSeatBooking.mockResolvedValueOnce({
      booking: { ...booking, tableLabel: "9" },
      warnings: [],
    });
    await userEvent.click(
      reopened.renderRoot.querySelector<HTMLElement>("[data-first-read-retry]")!,
    );
    await flush(el);
    expect(reopened.renderRoot.querySelector("wt-card")?.textContent).toContain("Garcia");
  });

  it("retries a failed list without losing a walk-in count and hides an empty list", async () => {
    const getSeatBooking = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ choices: [] });
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      getSeatBooking,
    });
    const screen = await toFloor(el);
    screen.shadowRoot!.querySelector<HTMLElement>('[data-table="t9"]')!.click();
    await flush(el);
    const root = screen.shadowRoot!.querySelector("till-seat-dialog")!.renderRoot;
    expect(root.textContent).toContain("The bookings could not be loaded.");
    await userEvent.click(root.querySelector<HTMLElement>('[data-count="3"]')!);
    await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await flush(el);
    expect(getSeatBooking).toHaveBeenLastCalledWith("t9", [], "choices");
    expect(root.textContent).not.toContain("The bookings could not be loaded.");
    expect(root.querySelector("[data-seat-confirm]")?.hasAttribute("disabled")).toBe(false);
    expect(root.querySelector("wt-menu-row")).toBeNull();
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
      { joinId: "j1", joinName: "Smith birthday" },
      "Smith birthday",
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

  it.each([
    ["tab.already_open", "Guests are still at Window."],
    ["table.needs_clearing", "Window needs clearing."],
    ["table.taken_off", "Window: That table is off today's plan."],
  ])("names the other table when booking seating fails with %s", async (code, message) => {
    const { el } = await mountApp({
      getTablesState: vi.fn().mockResolvedValue([table9, table({ id: "t8", label: "Window" })]),
      seatBooking: vi.fn().mockRejectedValue({ code, tableId: "t8" }),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", {
      tableId: "t9",
      seated: false,
      bookingId: "booked-9",
      guestCount: 4,
    });
    await flush(el);
    expect(banner(el)!.textContent).toBe(message);
    expect(tableOrder(el)).toBeNull();
  });

  it("reads the choices again after the booking's second table changes", async () => {
    const getSeatBooking = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ choices: [] });
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      getSeatBooking,
      seatBooking: vi.fn().mockRejectedValue({ code: "booking.invalid_transition" }),
    });
    const screen = await toFloor(el);
    emit(screen, "open-table", {
      tableId: "t9",
      seated: false,
      bookingId: "chosen",
      fromTableIds: ["t4", "t5"],
    });
    await flush(el);
    expect(
      floor(el)!.shadowRoot!.querySelector("till-seat-dialog")!.shadowRoot!.textContent,
    ).toContain(codeMessage("booking.invalid_transition"));
    expect(getSeatBooking).toHaveBeenLastCalledWith("t9", [], "choices");
    expect(floor(el)!.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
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
    const bar: FloorZone = { ...zone, id: "z2", name: "Bar", serviceMode: "prepay" };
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
      getBillBalance: async (workingOrderId: string) =>
        balanceOf({ workingOrderId, total: "0.00", outstanding: "0.00" }),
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
    expect(sheetRefusal(dialog.shadowRoot!.querySelector("wt-step-sheet")!)).toBe(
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

  it.each([
    ["wo-check", "Bill 2: This order already has a card payment in progress."],
    ["wo-unlisted", "Another bill: This order already has a card payment in progress."],
    ["wo-4", "This order already has a card payment in progress."],
  ])("names the bill a Change waits for when it is another one: %s", async (named, said) => {
    const { el } = await mountApp({
      updateOrderLine: vi.fn().mockRejectedValue({
        code: "order.payment_in_flight",
        status: 409,
        workingOrderId: named,
      }),
    });
    const order = await openPartyTable(el);

    emit(order, "change-line", cheese);

    await expect.poll(() => banner(el)?.textContent?.trim()).toBe(said);
  });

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
    expect(dialog.shadowRoot!.querySelector("wt-dialog")!.heading).toBe("Print the receipt");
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

    expect(banner(el)!.textContent).toContain(t("receipt.error"));
  });
});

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
      expect(api.getTabLines).toHaveBeenCalledTimes(lineReads);
      openTestTable(el);
      await flush(el);
      expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 1);
      expect(api.getPartyBills).toHaveBeenCalledTimes(billReads + 1);
      emit(orderCard(el)!, type, detail);
      await flush(el);

      expect(command).toHaveBeenCalledOnce();
      await expect(command.mock.results[0]!.value).rejects.toMatchObject({
        code: "party.out_of_date",
      });
      expect(api.getTabLines).toHaveBeenCalledTimes(lineReads + 2);
      expect(api.getPartyBills).toHaveBeenCalledTimes(billReads + 2);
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
      openTestTable(el, tableId);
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
      emit(shell(el), "screen-select", { screen: "order" });
      await flush(el);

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
      emit(shell(el), "screen-select", { screen: "order" });
      await flush(el);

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
      emit(shell(el), "screen-select", { screen: "order" });
      await flush(el);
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
  address: "Sun Street 2, Madrid",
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

/** The box's side of D19 for a merge: refused `party.out_of_date` unless it carries the party's
 * current revision. */
const atRevision =
  (current: number) =>
  async (_into: string, _from: string, revisions: { expectedPartyRevision?: number }) => {
    if (revisions.expectedPartyRevision !== current)
      throw { code: "party.out_of_date", partyId: "v1", revision: current };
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

  it("an answer given after the party changed merges at the revision asked, and says what the box refused", async () => {
    const reads = floorThat(
      [table4, table7, table9],
      [seated({}, { revision: 4 }), table7, table9],
    );
    const request = held();
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([tabBill, acmeCheck]),
      getTablesState: reads.getTablesState,
      requestBill: request.call,
      mergeBills: vi.fn(atRevision(4)),
    });
    const order = await openPartyTable(el);
    // A bill request sent before the question is refused while it is open, so the order is read
    // again at the other device's revision.
    emit(order, "request-bill", { requested: true });
    await flush(el);
    emit(order, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    reads.other.acted = true;
    request.answer.refuse({ code: "party.out_of_date", partyId: "v1", revision: 4 });
    await flush(el);
    expect(tableOrder(el)!.party!.revision).toBe(4);
    expect(question(el)).not.toBeNull();

    await press(el, '[data-merge-keep="from"]');

    expect(question(el)).toBeNull();
    expect(vi.mocked(api.mergeBills).mock.calls).toEqual([
      ["wo-4", "wo-check", mergeEdits, { keep: "from", into: null, from: { taxId: "B11111111" } }],
    ]);
    await expect(vi.mocked(api.mergeBills).mock.results[0]!.value).rejects.toMatchObject({
      code: "party.out_of_date",
    });
    expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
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

  describe("into a bill with a whole-bill percentage", () => {
    const unanswered = {
      code: "bill.original_discounts_choice_required",
      status: 409,
      workingOrderId: "wo-check",
      intoWorkingOrderId: "wo-4",
      percentBp: 1000,
    };
    const asked = (el: TillApp) =>
      el.shadowRoot!.querySelector<WtDialog & HTMLElement>("[data-original-discounts]");
    const pressAnswer = async (el: TillApp, selector: string) => {
      asked(el)!.querySelector<HTMLElement>(selector)!.click();
      await flush(el);
    };
    const refusedOnce = () =>
      vi.fn().mockRejectedValueOnce(unanswered).mockResolvedValue(undefined);

    it("asks Keep or Discard and merges again with Discard", async () => {
      const el = await mergeCheckInto([tabBill, checkBill], { mergeBills: refusedOnce() });

      expect(asked(el)!.textContent).toContain(
        "One or more items from Bill 2 are discounted, but Bill 1 has 10% off the whole bill already.",
      );
      expect(
        [...asked(el)!.querySelectorAll<HTMLElement>("wt-button")].map((b) =>
          b.textContent!.trim(),
        ),
      ).toEqual(["Do not merge", "Keep", "Discard"]);
      await pressAnswer(el, '[data-original-discounts-answer="discard"]');

      expect(asked(el)).toBeNull();
      expect(vi.mocked(api.mergeBills).mock.calls).toEqual([
        ["wo-4", "wo-check", mergeEdits],
        ["wo-4", "wo-check", mergeEdits, undefined, "discard"],
      ]);
    });

    it("Do not merge closes the question and merges nothing more", async () => {
      const el = await mergeCheckInto([tabBill, checkBill], { mergeBills: refusedOnce() });

      await pressAnswer(el, "[data-merge-cancel]");

      expect(asked(el)).toBeNull();
      expect(api.mergeBills).toHaveBeenCalledOnce();
    });

    it("sends both answers when a merge needs the invoice answer and Keep", async () => {
      const el = await mergeCheckInto([tabBill, acmeCheck], { mergeBills: refusedOnce() });
      const choice = { keep: "from", into: null, from: { taxId: "B11111111" } };

      await press(el, '[data-merge-keep="from"]');
      await pressAnswer(el, '[data-original-discounts-answer="keep"]');

      expect(vi.mocked(api.mergeBills).mock.calls).toEqual([
        ["wo-4", "wo-check", mergeEdits, choice],
        ["wo-4", "wo-check", mergeEdits, choice, "keep"],
      ]);
    });

    it("an answer given after the party changed merges at the revision asked, and says what the box refused", async () => {
      const reads = floorThat(
        [table4, table7, table9],
        [seated({}, { revision: 4 }), table7, table9],
      );
      const request = held();
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([tabBill, checkBill]),
        getTablesState: reads.getTablesState,
        requestBill: request.call,
        mergeBills: vi.fn().mockRejectedValueOnce(unanswered).mockImplementation(atRevision(4)),
      });
      const order = await openPartyTable(el);
      // A bill request sent before the question is refused while it is open, so the order is read
      // again at the other device's revision.
      emit(order, "request-bill", { requested: true });
      await flush(el);
      emit(order, "merge-bills", { fromBillId: "wo-check" });
      await flush(el);
      expect(asked(el)).not.toBeNull();
      reads.other.acted = true;
      request.answer.refuse({ code: "party.out_of_date", partyId: "v1", revision: 4 });
      await flush(el);
      expect(tableOrder(el)!.party!.revision).toBe(4);
      expect(asked(el)).not.toBeNull();

      await pressAnswer(el, '[data-original-discounts-answer="discard"]');

      expect(asked(el)).toBeNull();
      expect(vi.mocked(api.mergeBills).mock.calls).toEqual([
        ["wo-4", "wo-check", mergeEdits],
        ["wo-4", "wo-check", mergeEdits, undefined, "discard"],
      ]);
      await expect(vi.mocked(api.mergeBills).mock.results[1]!.value).rejects.toMatchObject({
        code: "party.out_of_date",
      });
      expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    });

    it("a Keep or Discard answer sent after the bill was set for a full invoice does not ask the full-invoice question", async () => {
      let bills: PartyBill[] = [tabBill, checkBill];
      const el = await mergeCheckInto([], {
        getPartyBills: vi.fn(async () => bills),
        mergeBills: vi
          .fn()
          .mockImplementationOnce(async () => {
            bills = [tabBill, acmeCheck];
            throw unanswered;
          })
          .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 4 }),
      });

      await pressAnswer(el, '[data-original-discounts-answer="discard"]');

      expect(question(el)).toBeNull();
      expect(vi.mocked(api.mergeBills).mock.calls).toEqual([
        ["wo-4", "wo-check", mergeEdits],
        ["wo-4", "wo-check", mergeEdits, undefined, "discard"],
      ]);
      expect(banner(el)!.textContent).toContain(t("party.changed").replace("{table}", "4"));
    });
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

it.each(["Bills", "Seat"])("opens the assigned bill from %s", async (source) => {
  const el = await chooseBookingBill(source, false);
  await expect.poll(() => tableOrder(el)?.orderId, { timeout: 2000 }).toBe("wo-check");
  const actions = page.getByRole("button", { name: "Bill actions" });
  await actions.click({ timeout: 2000 });
  await expect.element(actions, { timeout: 2000 }).toHaveAttribute("aria-expanded", "true");
});

it.each(["Bills", "Seat"])("refreshes changed booking payments from %s", async (source) => {
  await chooseBookingBill(source, true);
  await expect
    .element(page.getByText(/This booking's payments changed/), { timeout: 2000 })
    .toBeVisible();
  expect(page.getByRole("button", { name: "Put €40.00 on a bill" }).elements()).toHaveLength(0);
  expect(page.getByText(/€40.00/).elements()).toHaveLength(0);
});

it.each(["Bills", "Seat"])(
  "asks which bill to use for a grouped search result from %s",
  async (source) => {
    const el = await chooseBookingBill(source, false, "group");
    await expect.poll(() => tableOrder(el)?.orderId, { timeout: 2000 }).toBe("wo-check");
  },
);

it.each(["Bills", "Seat"])(
  "opens the saved Counter balance after assignment from %s",
  async (source) => {
    await checkCounterBalance(source, "counter");
  },
);

it.each(["Bills", "Seat"])("shows and opens a ready Counter order from %s", async (source) => {
  await checkCounterBalance(source, "ready");
});

it("opens the chosen Counter order from Bills when another saved order is open", async () => {
  await checkCounterBalance("Bills", "counter", true);
});

async function checkCounterBalance(source: string, search: "counter" | "ready", otherOpen = false) {
  const el = await chooseBookingBill(source, false, search, otherOpen);
  await expect.poll(() => counter(el)?.store.id, { timeout: 2000 }).toBe("bill-1");
  await expect.element(page.getByText("Still to pay"), { timeout: 2000 }).toBeVisible();
  const pay = page.getByRole("button", { name: /Pay.*€20.00/ });
  await expect.element(pay, { timeout: 2000 }).toBeVisible();
  await expect.element(pay).toBeEnabled();
}

async function chooseBookingBill(
  source: string,
  changed: boolean,
  search?: "group" | "counter" | "ready",
  otherOpen = false,
) {
  let used = false;
  const { foundBooking, waitingDeposit, billOptions, listPage, resolvedDates, openPage, billRow } =
    await import("../test/find-bill-fixtures.js");
  const booking = foundBooking({ payments: [waitingDeposit()] });
  const ready = search === "ready";
  const saved = search === "counter" || ready;
  const result = saved
    ? billRow({
        tables: [],
        zoneId: "zone-counter",
        label: "Group lunch",
        orderStatus: ready ? "placed" : "open",
        state: ready ? "unpaid" : "held",
        revision: 3,
        total: "60.00",
        paid: "0.00",
        stillOwed: "60.00",
      })
    : billRow({ partyId: "v1", label: "Group lunch" });
  const { el } = await mountApp({
    ...(saved && {
      listZoneOffers: async () =>
        fixtureOffers(
          { menus: [defaultMenu], products: [{ ...coffee, unitPrice: "30.00" }] },
          { zoneId: "zone-counter" },
        ),
      ...(ready && {
        getTabLines: async () => ({
          revision: 3,
          lines: [
            {
              ...tabLine,
              quantity: "2.000",
              productId: coffee.id,
              menuItemId: coffee.menuItemId,
              sentAt: result.openedAt,
            },
          ],
        }),
      }),
      [ready ? "retrievePlacedOrder" : "retrieveWorkingOrder"]: async (id: string) => ({
        ...(ready && { canAddRound: true, serviceMode: "ticket_then_pay" }),
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
        id,
        zoneId: result.zoneId,
        label: id === "other" ? "Other order" : result.label,
        total: result.total,
        orderNumber: id === "other" ? 99 : result.orderNumber,
        revision: 3,
        discounts: [],
        lines: [
          {
            workingOrderLineId: tabLine.id,
            menuItemId: coffee.menuItemId,
            productId: coffee.id,
            quantity: "2.000",
          },
        ],
      }),
      [ready ? "listCounterWaiting" : "listWorkingOrders"]: async () => [
        {
          ...(ready
            ? {
                status: "placed",
                serviceMode: "ticket_then_pay",
                readyAt: new Date(Date.now() - 120000).toISOString(),
                settledAt: null,
                collectedAt: null,
                canHandOver: false,
                movableDishes: [],
              }
            : { partyId: null }),
          counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 2 },
          id: result.workingOrderId,
          orderNumber: result.orderNumber,
          zoneId: result.zoneId,
          label: result.label,
          items: [],
          signals: [],
          total: result.total,
          hasPayments: used,
          outstanding: used ? "20.00" : "60.00",
          openedAt: result.openedAt,
        },
      ],
      getBillBalance: async (workingOrderId: string) =>
        balanceOf({
          workingOrderId,
          total: "60.00",
          received: used ? "40.00" : "0.00",
          outstanding: used ? "20.00" : "60.00",
        }),
    }),
    getTill: async () => ({ ...till, capabilities: ["take-orders", "print-receipt"] }),
    findBillOptions: async () => billOptions,
    listInvoiceCorrections: async () => ({ corrections: [], waitingRefunds: [] }),
    listTransactions: async () => ({
      ...(search ? openPage([result]) : listPage([], 0)),
      dates: resolvedDates,
      upcoming: [booking],
    }),
    getBooking: async () => ({
      booking: used ? { ...booking, payments: [] } : booking,
      authorizers: [],
    }),
    getSeatBooking: async () => ({
      booking: {
        id: booking.id,
        name: booking.contactName,
        partySize: 4,
        time: "21:00",
        note: null,
        paid: used ? undefined : "40.00",
      },
      warnings: [],
    }),
    readCurrentOrders: async () => sentCurrent(),
    assignBookingPayments: async (
      _booking: unknown,
      { workingOrderId }: Pick<PartyBill, "workingOrderId">,
    ) => {
      if (changed) {
        used = true;
        throw { code: "booking.payments_changed" };
      }
      if (saved) used = workingOrderId === result.workingOrderId;
      return { workingOrderId };
    },
  });
  const screen = await toFloor(el);
  if (otherOpen) {
    emit(screen, "open-parked", { id: "other", zoneId: result.zoneId });
    await expect.poll(() => counter(el)?.store.id).toBe("other");
    await expect.poll(() => counter(el)?.store.lineCount).toBeGreaterThan(0);
  }
  if (source === "Seat")
    screen.shadowRoot!.querySelector<HTMLElement>('[data-table="t9"]')!.click();
  else {
    emit(shell(el)!, "find-bill");
    await page.getByRole("button", { name: /Marta Ruiz/ }).click({ timeout: 2000 });
  }
  await page.getByRole("button", { name: "Put €40.00 on a bill" }).click({ timeout: 2000 });
  if (search) {
    await page.getByRole("button", { name: "Find a bill", exact: true }).click({ timeout: 2000 });
    await expect.element(page.getByText("€40.00 · Marta Ruiz"), { timeout: 2000 }).toBeVisible();
    if (ready)
      await expect
        .element(page.getByRole("button", { name: /Group lunch.*Ready to hand over/ }).last(), {
          timeout: 2000,
        })
        .toBeVisible();
    await page
      .getByRole("button", { name: /Group lunch/ })
      .last()
      .click({ timeout: 2000 });
  } else {
    await page.getByRole("button", { name: "A table" }).click({ timeout: 2000 });
    await page.getByRole("button", { name: "4 Seated", exact: true }).click({ timeout: 2000 });
  }
  if (!saved) await page.getByText("Bill 2").click({ timeout: 2000 });
  return el;
}
