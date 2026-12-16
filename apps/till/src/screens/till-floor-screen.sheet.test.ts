import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { deferred } from "../../test/clock-app.js";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  expectSlidesAway,
  mountWidget,
  pageAt,
  resetPage,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { TillApi } from "../api/client.js";
import type { FloorZone, TableParty, TableState, TableToday } from "../api/floor-api.js";
import { nextFloorMoment } from "../state/floor-today.js";
import { countShown, countStepper } from "../widgets/count-row.test-helpers.js";

const zone: FloorZone = {
  id: "z1",
  name: "Comedor",
  displayOrder: 0,
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
};

function party(id: string, revision: number, tableIds: string[]): TableParty {
  return {
    kitchenNote: { scope: { partyId: id }, note: null, revision: 0, ownerRevision: revision },
    id,
    revision,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: tableIds.join(", "),
    openingBillId: null,
    outstanding: "0.00",
    billCount: 1,
    tableIds,
    unsentDrafts: [],
    reminder: null,
  };
}

function planned(
  id: string,
  x: number,
  over: Partial<TableToday> = {},
  seated: TableParty | null = null,
): TableState {
  return {
    id,
    label: id.slice(1),
    shortName: id.slice(1),
    zoneId: "z1",
    state: seated === null ? "free" : "open-tab",
    condition: seated === null ? "free" : "held",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: {
      placement: { x, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
      ...over,
    },
    signals: [],
    party: seated,
  };
}

function stubApi() {
  const done = () => Promise.resolve({ zoneId: "z1", revision: 0 });
  return {
    mergeToday: vi.fn<TillApi["mergeToday"]>(done),
    rotateToday: vi.fn<TillApi["rotateToday"]>(done),
    setSeatsToday: vi.fn<TillApi["setSeatsToday"]>(done),
    backToSavedToday: vi.fn<TillApi["backToSavedToday"]>(done),
    takeOffToday: vi.fn<TillApi["takeOffToday"]>(done),
    joinTables: vi.fn<TillApi["joinTables"]>(() =>
      Promise.resolve({} as Awaited<ReturnType<TillApi["joinTables"]>>),
    ),
  };
}

type Stub = ReturnType<typeof stubApi>;

async function mount(tables: TableState[], api: Stub, canChangeToday = true) {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone],
    tables,
    api: api as unknown as TillApi,
    canChangeToday,
  });
  return el;
}

function send(target: Element, type: string, detail?: unknown): void {
  target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const sheetOf = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-table-details-sheet"]>(
    "till-table-details-sheet",
  );

async function openSheet(el: TillFloorScreen, tableId: string) {
  send(el.shadowRoot!.querySelector("wt-floor-map")!, "wt-table-details", { tableId });
  await el.updateComplete;
  const sheet = sheetOf(el)!;
  await sheet.updateComplete;
  return sheet;
}

async function press(el: TillFloorScreen, tableId: string, action: string): Promise<void> {
  const sheet = await openSheet(el, tableId);
  sheet.shadowRoot!.querySelector<HTMLElement>(`[data-today-action="${action}"]`)!.click();
  await settle(el);
}

async function settle(el: TillFloorScreen): Promise<void> {
  for (let i = 0; i < 3; i++) await Promise.resolve();
  await el.updateComplete;
}

function countRefreshes(el: TillFloorScreen): { count: number } {
  const seen = { count: 0 };
  el.addEventListener("floor-refresh", () => seen.count++);
  return seen;
}

const refusal = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector("[data-floor-refusal]")?.textContent?.trim() ?? null;

const joinDialog = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-join-with-dialog"]>(
    "till-join-with-dialog",
  );

const targetIds = (el: TillFloorScreen) => joinDialog(el)!.targets.map((table) => table.id);

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

describe("till-floor-screen: the details sheet's changes for today", () => {
  it("passes the sheet its actions", async () => {
    const el = await mount([planned("t1", 2)], stubApi());
    expect((await openSheet(el, "t1")).actions).toBe(true);
  });

  it("keeps the table details and the primary button inside the sheet's side margins", async () => {
    const el = await mount([planned("t1", 2)], stubApi());
    const sheet = await openSheet(el, "t1");
    const actions = sheet.shadowRoot!.querySelector("wt-row-actions")!;
    await actions.updateComplete;
    const step = actions.shadowRoot!.querySelector("wt-step-sheet")!;
    await step.updateComplete;
    const surface = step.shadowRoot!.querySelector('[part="sheet"]')!;
    const header = sheet.shadowRoot!.querySelector(".table-menu-header")!;
    const primary = sheet.shadowRoot!.querySelector(".table-menu-primary")!;
    await expect.poll(() => surface.getBoundingClientRect().width).toBeGreaterThan(0);
    const box = surface.getBoundingClientRect();
    for (const content of [header, primary]) {
      const bounds = content.getBoundingClientRect();
      expect(bounds.left - box.left).toBeGreaterThanOrEqual(15.9);
      expect(box.right - bounds.right).toBeGreaterThanOrEqual(15.9);
    }
  });

  it("offers no changes to a device whose profile takes no orders", async () => {
    const el = await mount([planned("t1", 2)], stubApi(), false);
    expect((await openSheet(el, "t1")).actions).toBe(false);
  });

  it("lets the map drag tables only when the profile takes orders", async () => {
    const mapOf = (el: TillFloorScreen) =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-floor-map"]>("wt-floor-map")!;
    expect(mapOf(await mount([planned("t1", 2)], stubApi(), false)).canDrag).toBe(false);
    cleanupWidgets();
    expect(mapOf(await mount([planned("t1", 2)], stubApi())).canDrag).toBe(true);
  });

  it("an action with no connection to the server sends nothing", async () => {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone],
      tables: [planned("t1", 2)],
      canChangeToday: true,
    });
    const refreshes = countRefreshes(el);
    await press(el, "t1", "take-off");
    expect(refreshes.count).toBe(0);
    expect(refusal(el)).toBeNull();
  });

  it("Join with… joins the chosen table as a drop on it would", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    const refreshes = countRefreshes(el);

    await press(el, "t1", "join-with");

    expect(sheetOf(el)).toBeNull();
    const dialog = joinDialog(el)!;
    expect(dialog.heading).toBe("Join 1 with");
    expect(dialog.table!.id).toBe("t1");
    expect(targetIds(el)).toEqual(["t2"]);

    send(dialog, "join-with-pick", { tableId: "t1", targetId: "t2" });
    send(dialog, "join-with-close");
    await settle(el);

    expect(joinDialog(el)).toBeNull();
    expect(api.mergeToday).not.toHaveBeenCalled();
    send(el.shadowRoot!.querySelector("till-today-seats-dialog")!, "today-seats-confirm", {
      seats: 6,
    });
    await settle(el);
    expect(api.mergeToday).toHaveBeenCalledExactlyOnceWith(
      "t1",
      {
        targetId: "t2",
        side: "left",
        seats: 6,
      },
      0,
    );
    expect(refreshes.count).toBe(1);
  });

  it("Join with… places the table on the side of the target it stands on", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 20), planned("t2", 2)], api);
    await press(el, "t1", "join-with");
    send(joinDialog(el)!, "join-with-pick", { tableId: "t1", targetId: "t2" });
    await settle(el);
    expect(api.mergeToday).not.toHaveBeenCalled();
    send(el.shadowRoot!.querySelector("till-today-seats-dialog")!, "today-seats-confirm", {
      seats: 6,
    });
    await settle(el);
    expect(api.mergeToday).toHaveBeenCalledExactlyOnceWith(
      "t1",
      {
        targetId: "t2",
        side: "right",
        seats: 6,
      },
      0,
    );
  });

  it("Join with… closes when its table loses its place", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    await press(el, "t1", "join-with");
    expect(joinDialog(el)).not.toBeNull();
    el.tables = [planned("t1", 2, { placement: null, takenOff: true }), planned("t2", 20)];
    await settle(el);
    expect(joinDialog(el)).toBeNull();
    el.tables = [planned("t1", 2), planned("t2", 20)];
    await settle(el);
    expect(joinDialog(el)).toBeNull();
    expect(api.mergeToday).not.toHaveBeenCalled();
  });

  it("Join with… lists the tables of the latest floor read", async () => {
    const el = await mount([planned("t1", 2), planned("t2", 20)], stubApi());
    await press(el, "t1", "join-with");
    el.tables = [planned("t1", 2), planned("t2", 20), planned("t3", 40)];
    await settle(el);
    expect(targetIds(el)).toEqual(["t2", "t3"]);
  });

  it("Join with… leaves out a table needing moving", async () => {
    const el = await mount(
      [
        planned("t1", 2, {}, party("P", 1, ["t1"])),
        planned("t2", 20, { needsMoving: true }),
        planned("t3", 40),
      ],
      stubApi(),
    );
    await press(el, "t1", "join-with");
    expect(targetIds(el)).toEqual(["t3"]);
  });

  it("Join with… names a merge once, as the list of its tables", async () => {
    const el = await mount(
      [
        planned("t1", 2),
        planned("t4", 20, { joinId: "J" }),
        planned("t5", 22, { joinId: "J" }),
        planned("t6", 40, { placement: null, takenOff: true }),
      ],
      stubApi(),
    );
    await press(el, "t1", "join-with");
    expect(joinDialog(el)!.targets.map((table) => [table.id, table.label])).toEqual([
      ["t4", "4 and 5"],
    ]);
  });

  it("Join with… lists a party at several tables once, named as the list of its tables", async () => {
    const P = party("P", 3, ["t22", "t21"]);
    const el = await mount(
      [
        planned("t1", 2),
        planned("t22", 30, { fixed: true }, P),
        planned("t21", 20, { fixed: true }, P),
        planned("t3", 40),
      ],
      stubApi(),
    );
    await press(el, "t1", "join-with");
    expect(joinDialog(el)!.targets.map((table) => [table.id, table.label])).toEqual([
      ["t3", "3"],
      ["t21", "21 and 22"],
    ]);
  });

  it("Join with… leaves out the table's own party's other tables", async () => {
    const P = party("P", 3, ["t1", "t2"]);
    const el = await mount(
      [planned("t1", 2, {}, P), planned("t2", 20, {}, P), planned("t3", 40)],
      stubApi(),
    );
    await press(el, "t1", "join-with");
    expect(targetIds(el)).toEqual(["t3"]);
  });

  it("Join with… lists ordinary tables under their own ids", async () => {
    const el = await mount(
      [
        planned("t1", 2),
        planned("tL", 20, {}),
        planned("t3", 30, {}),
        planned("tM", 40, {}),
        planned("t5", 60, {}),
      ],
      stubApi(),
    );
    await press(el, "t1", "join-with");
    expect(targetIds(el)).toEqual(["t3", "t5", "tL", "tM"]);
  });

  it("Join with… closed without a pick changes nothing", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    const refreshes = countRefreshes(el);
    await press(el, "t1", "join-with");
    send(joinDialog(el)!, "join-with-close");
    await settle(el);
    expect(joinDialog(el)).toBeNull();
    expect(api.mergeToday).not.toHaveBeenCalled();
    expect(refreshes.count).toBe(0);
  });

  it("Rotate, Back and Take off call their routes; Change seats asks first", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2, { seats: 6, movedFromSaved: true })], api);
    const refreshes = countRefreshes(el);

    await press(el, "t1", "rotate");
    expect(api.rotateToday).toHaveBeenCalledExactlyOnceWith("t1", 0);
    expect(sheetOf(el)).not.toBeNull();
    await press(el, "t1", "back");
    expect(api.backToSavedToday).toHaveBeenCalledExactlyOnceWith("t1", 0);
    await press(el, "t1", "take-off");
    expect(api.takeOffToday).toHaveBeenCalledExactlyOnceWith("t1", 0);
    expect(refreshes.count).toBe(3);

    await press(el, "t1", "seats");
    const dialog = el.shadowRoot!.querySelector("till-today-seats-dialog")!;
    expect(dialog.action).toBe("save");
    expect(dialog.seats).toBe(6);
    expect(dialog.heading).toBe("Seats for 1");
    expect(api.setSeatsToday).not.toHaveBeenCalled();

    send(dialog, "today-seats-confirm", { seats: 8 });
    await settle(el);
    expect(api.setSeatsToday).toHaveBeenCalledExactlyOnceWith("t1", 8, 0);
    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).toBeNull();
    expect(refreshes.count).toBe(4);
  });

  it("Change seats closes at once on Escape and slides away", async () => {
    const el = await mount([planned("t1", 2, { seats: 6 })], stubApi());
    el.style.setProperty("--wt-duration-move", "9s");
    await press(el, "t1", "seats");
    const dialog = el.shadowRoot!.querySelector("till-today-seats-dialog")!;
    await dialog.updateComplete;
    const sheet = dialog.shadowRoot!.querySelector("wt-step-sheet")!;
    await sheet.updateComplete;
    await sheet.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
    await endSlideOf(dialog);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(dialog.inert || !dialog.isConnected).toBe(true));
    await expectSlidesAway(dialog);
  });

  it("Change seats on a table with no seats opens empty", async () => {
    const el = await mount([planned("t1", 2, { seats: null })], stubApi());
    await press(el, "t1", "seats");
    const dialog = el.shadowRoot!.querySelector("till-today-seats-dialog")!;
    await dialog.updateComplete;
    expect(dialog.seats).toBe(0);
    const row = dialog.shadowRoot!.querySelector("wt-count-row[name=seats]")!;
    await countStepper(row).updateComplete;
    expect(countShown(row)).toBe("–");
  });

  it("Change seats cancelled sends nothing and re-reads nothing", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2, { seats: 6 })], api);
    const refreshes = countRefreshes(el);
    await press(el, "t1", "seats");
    send(el.shadowRoot!.querySelector("till-today-seats-dialog")!, "today-seats-cancel");
    await settle(el);
    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).toBeNull();
    expect(api.setSeatsToday).not.toHaveBeenCalled();
    expect(refreshes.count).toBe(0);
  });

  it.each(["a new api", "another operator", "another selected zone", "leaving the page"] as const)(
    "%s while Change seats is open retires it, and a late confirm sends nothing",
    async (change) => {
      const api = stubApi();
      const next = stubApi();
      const el = await mount([planned("t1", 2, { seats: 6 })], api);
      const parent = el.parentElement!;
      await press(el, "t1", "seats");
      const dialog = el.shadowRoot!.querySelector("till-today-seats-dialog")!;

      if (change === "a new api") el.api = next as unknown as TillApi;
      if (change === "another operator") el.operatorSession = 2;
      if (change === "another selected zone") el.selectedZoneId = "z2";
      if (change === "leaving the page") el.remove();
      await settle(el);
      send(dialog, "today-seats-confirm", { seats: 8 });
      await settle(el);
      if (change === "leaving the page") parent.append(el);
      await settle(el);

      expect(api.setSeatsToday).not.toHaveBeenCalled();
      expect(next.setSeatsToday).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).toBeNull();
    },
  );

  it("shows joined table numbers with spaces around the plus on the map", async () => {
    const joined = { joinId: "pair", joinSeats: 8 };
    const el = await mount([planned("t1", 2, joined), planned("t2", 4, joined)], stubApi());
    el.style.height = "560px";
    const map = el.shadowRoot!.querySelector("wt-floor-map")!;
    await expect
      .poll(() => map.shadowRoot!.querySelector('[part="name"]')?.textContent)
      .toBe("1 + 2");
  });

  it("takes off the dragged group once and names the booked table and time on refusal", async () => {
    const api = stubApi();
    api.takeOffToday.mockRejectedValueOnce({ code: "table.booked", tableId: "t2", time: "14:30" });
    const joined = { joinId: "pair", joinSeats: 8, zoneRevision: 7 };
    const el = await mount(
      [planned("t1", 2, joined), planned("t2", 4, joined), planned("t3", 20)],
      api,
    );
    el.style.height = "560px";
    const map = el.shadowRoot!.querySelector("wt-floor-map")!;
    await map.updateComplete;
    const mapBounds = map.getBoundingClientRect().toJSON();
    await commands.mouseDrag([
      ':nth-match(wt-floor-map [data-table-id="t1"] [part="shape"], 1)',
      'wt-floor-map [data-table-id="t3"] [part="shape"]',
      "wt-floor-map till-drag-bin",
    ]);
    await settle(el);

    expect(api.takeOffToday).toHaveBeenCalledExactlyOnceWith("t1", 7);
    expect(refusal(el)).toBe("2 has a booking at 14:30.");
    expect(map.getBoundingClientRect().toJSON()).toEqual(mapBounds);
    const banner = el.shadowRoot!.querySelector("[data-floor-refusal] > wt-banner")!;
    expect(banner.getAttribute("variant")).toBe("floating-dismissible");
    expect(banner.querySelector("wt-button")).toBeNull();
    expect(banner.getAttribute("role")).toBe("alert");
    const panel = banner.shadowRoot!.querySelector("[data-danger-title]");
    expect(panel).not.toBeNull();
    expect(banner.shadowRoot!.querySelector("[data-danger-icon]")).not.toBeNull();
  });

  it("moves the booking named by Take off and returns to Tables", async () => {
    const api = {
      ...stubApi(),
      getMoveBooking: vi.fn(async () => ({
        booking: { id: "booking-two", time: "18:30", name: "Garcia", partySize: 2 },
        authorizers: [],
        destinationBookings: [],
      })),
      moveBooking: vi.fn(async () => undefined),
    };
    api.takeOffToday.mockRejectedValueOnce({
      code: "table.booked",
      tableId: "t2",
      time: "18:30",
      moveBookingId: "booking-two",
    });
    const joined = { joinId: "pair", joinSeats: 8, zoneRevision: 7 };
    const el = await mount(
      [
        planned("t1", 2, joined),
        planned("t2", 4, joined),
        { ...planned("t3", 20), nextReservation: { time: "18:15" } },
      ],
      api,
    );
    const destination = page.getByRole("button", { name: "3 Booked for 18:15", exact: true });
    const root = el.shadowRoot!;
    await press(el, "t1", "take-off");
    const banner = root.querySelector("[data-floor-refusal] > wt-banner")!;
    const move = banner.querySelector<HTMLElement>("wt-button")!;
    // The box draws its words two frames after it comes.
    await expect.poll(() => move.checkVisibility()).toBe(true);
    move.focus();
    expect(move.textContent).toBe("Move the booking");
    await userEvent.keyboard("{Enter}");
    await expect.element(destination, { timeout: 2000 }).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "1 Free", exact: true }))
      .not.toBeInTheDocument();
    const moving = root.querySelector<HTMLElement>("[data-booking-move]")!;
    await endSlideOf(moving);
    el.style.setProperty("--wt-duration-move", "9s");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(moving.inert || !moving.isConnected).toBe(true));
    await expectSlidesAway(moving);
    el.style.removeProperty("--wt-duration-move");
    await expect.poll(() => banner.matches(":focus-within"), { timeout: 2000 }).toBe(true);
    await page
      .elementLocator(banner)
      .getByRole("button", { name: "Move the booking" })
      .click({ timeout: 2000 });
    await expect.element(destination, { timeout: 2000 }).toBeVisible();
    await destination.click();
    const confirm = page
      .elementLocator(root.querySelector("[data-booking-move]")!)
      .getByRole("button", { name: "Move the booking", exact: true });
    await expect.element(confirm, { timeout: 2000 }).toBeVisible();
    await confirm.click();
    await expect.poll(() => refusal(el)).toBeNull();
    expect(api.getMoveBooking).toHaveBeenLastCalledWith("t2", "18:30", "t3", "booking-two");
    expect(api.moveBooking).toHaveBeenCalledExactlyOnceWith(
      "t2",
      "booking-two",
      "18:30",
      "t3",
      undefined,
      true,
    );
    expect(api.takeOffToday).toHaveBeenCalledExactlyOnceWith("t1", 7);
    expect(root.activeElement).toBe(root.querySelector("section.screen"));
  });

  it("does not offer to move a booking from the previous operator's Take off", async () => {
    const api = stubApi();
    const pending = deferred<never>();
    api.takeOffToday.mockReturnValueOnce(pending.promise);
    const el = await mount([planned("t1", 2)], api);
    const refreshes = countRefreshes(el);
    await press(el, "t1", "take-off");
    el.operatorSession++;
    await el.updateComplete;
    pending.reject({
      code: "table.booked",
      tableId: "t1",
      time: "14:30",
      moveBookingId: "booking-one",
    });
    await expect.poll(() => refreshes.count).toBe(1);
    expect(el.shadowRoot!.querySelector("[data-floor-refusal] wt-button")).toBeNull();
  });

  it("keeps the Take off refusal text when staff switch to List before it arrives", async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1024, 768);
    const api = stubApi();
    const pending = deferred<never>();
    api.takeOffToday.mockReturnValueOnce(pending.promise);
    const el = await mount([planned("t1", 2)], api);
    const refreshes = countRefreshes(el);
    await press(el, "t1", "take-off");
    await page.getByRole("button", { name: "List", exact: true }).click({ timeout: 2000 });
    await expect
      .element(page.getByRole("button", { name: "Map", exact: true }), { timeout: 2000 })
      .toBeVisible();
    pending.reject({
      code: "table.booked",
      tableId: "t1",
      time: "14:30",
      moveBookingId: "booking-one",
    });
    await expect.poll(() => refreshes.count).toBe(1);
    expect(refusal(el)).toBe("1 has a booking at 14:30.");
    expect(el.shadowRoot!.querySelector("[data-floor-refusal] wt-button")).toBeNull();
  });

  it("a refused action is said on the floor", async () => {
    const api = stubApi();
    api.takeOffToday.mockRejectedValueOnce({ code: "tab.already_open", status: 409 });
    const el = await mount([planned("t1", 2)], api);
    const refreshes = countRefreshes(el);

    await press(el, "t1", "take-off");

    expect(refusal(el)).toBe(codeMessage("tab.already_open"));
    expect(el.shadowRoot!.querySelector("[data-floor-refusal] [role=alert]")?.textContent).toBe(
      codeMessage("tab.already_open"),
    );
    expect(refreshes.count).toBe(1);
  });

  it("shows a refusal on the wide Floor before any tables have a place", async () => {
    const el = await mount([{ ...planned("t1", 2), today: null }], stubApi(), false);
    el.wideFloor = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-floor-map]")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>('[data-tray-table="t1"]')!.click();
    await settle(el);
    expect(refusal(el)).toBe(codeMessage("device.forbidden_action"));
  });

  it.each([390, 1280])("floats a booked take-off refusal over the map at %i px", async (width) => {
    await pageAt(width, 900);
    try {
      const api = stubApi();
      api.takeOffToday.mockRejectedValueOnce({
        code: "table.booked",
        tableId: "t1",
        time: "14:30",
      });
      const el = await mount([planned("t1", 2)], api);
      el.wideFloor = width === 1280;
      el.useFloorFooter = true;
      await el.updateComplete;
      const root = el.shadowRoot!;
      const map = root.querySelector("[data-floor-map]")!;
      const before = map.getBoundingClientRect();
      await press(el, "t1", "take-off");

      const banner = root.querySelector("[data-floor-refusal]")!;
      const bounds = banner.getBoundingClientRect();
      expect(map.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
      const screen = root.querySelector(".screen")!.getBoundingClientRect();
      expect(
        [bounds.left - screen.left, screen.right - bounds.right, screen.bottom - bounds.bottom].map(
          Math.round,
        ),
      ).toEqual([12, 12, 8]);
      const bar = banner.querySelector("wt-banner")!.shadowRoot!.querySelector("[part=bar]")!;
      expect(parseFloat(getComputedStyle(bar).borderTopLeftRadius)).toBeGreaterThan(0);
      expect(parseFloat(getComputedStyle(bar).borderTopRightRadius)).toBeGreaterThan(0);
    } finally {
      await resetPage();
    }
  });
});

describe("till-floor-screen: the sheet's actions and the room's revision", () => {
  it("Rotate, Back, Take off and Join with… send the read's revision", async () => {
    const calls: [string, (api: Stub) => unknown, unknown[]][] = [
      ["rotate", (api) => api.rotateToday, ["t1", 7]],
      ["back", (api) => api.backToSavedToday, ["t1", 7]],
      ["take-off", (api) => api.takeOffToday, ["t1", 7]],
    ];
    for (const [action, route, args] of calls) {
      const api = stubApi();
      const el = await mount([planned("t1", 2, { zoneRevision: 7, movedFromSaved: true })], api);
      await press(el, "t1", action);
      expect(route(api)).toHaveBeenCalledExactlyOnceWith(...args);
      cleanupWidgets();
    }

    const joining = stubApi();
    const el = await mount(
      [planned("t1", 2, { zoneRevision: 7 }), planned("t2", 20, { zoneRevision: 7 })],
      joining,
    );
    await press(el, "t1", "join-with");
    send(joinDialog(el)!, "join-with-pick", { tableId: "t1", targetId: "t2" });
    await settle(el);
    expect(joining.mergeToday).not.toHaveBeenCalled();
    send(el.shadowRoot!.querySelector("till-today-seats-dialog")!, "today-seats-confirm", {
      seats: 6,
    });
    await settle(el);
    expect(joining.mergeToday).toHaveBeenCalledExactlyOnceWith(
      "t1",
      { targetId: "t2", side: "left", seats: 6 },
      7,
    );
  });

  it("Change seats sends the revision read at the press that opened it", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2, { seats: 6, zoneRevision: 7 })], api);
    await press(el, "t1", "seats");

    el.tablesReadAt = nextFloorMoment();
    el.tables = [planned("t1", 2, { seats: 6, zoneRevision: 8 })];
    await el.updateComplete;
    send(el.shadowRoot!.querySelector("till-today-seats-dialog")!, "today-seats-confirm", {
      seats: 8,
    });
    await settle(el);

    expect(api.setSeatsToday).toHaveBeenCalledExactlyOnceWith("t1", 8, 7);
  });
});

describe("till-floor-screen: Join with… in a zone that seats no one", () => {
  async function mountIn(serviceMode: FloorZone["serviceMode"], tables: TableState[]) {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [{ ...zone, serviceMode }],
      tables,
      api: stubApi() as unknown as TillApi,
      canChangeToday: true,
    });
    return el;
  }

  const offersJoinWith = (sheet: HTMLElementTagNameMap["till-table-details-sheet"]) =>
    sheet.shadowRoot!.querySelector('[data-today-action="join-with"]') !== null;

  const fixedPair = () => [planned("t1", 2, { fixed: true }), planned("t2", 20, { fixed: true })];

  it("is not offered for one of two fixed free tables", async () => {
    const el = await mountIn("prepay", fixedPair());
    expect(offersJoinWith(await openSheet(el, "t1"))).toBe(false);
  });

  it("lists only the free tables a drop would merge with", async () => {
    const el = await mountIn("prepay", [
      planned("t1", 2, { fixed: true }),
      planned("t2", 10),
      planned("t3", 20, {}, party("P", 1, ["t3"])),
      planned("t4", 30),
    ]);
    await press(el, "t4", "join-with");
    expect(targetIds(el)).toEqual(["t2"]);
  });

  it("is offered as before in a zone with table service, and the pick opens Seat for both", async () => {
    const el = await mountIn("table_tab", fixedPair());
    expect(offersJoinWith(await openSheet(el, "t1"))).toBe(true);
    await press(el, "t1", "join-with");
    expect(targetIds(el)).toEqual(["t2"]);
    send(joinDialog(el)!, "join-with-pick", { tableId: "t1", targetId: "t2" });
    await settle(el);
    const dialog = el.shadowRoot!.querySelector("till-seat-dialog")!;
    expect(dialog).not.toBeNull();
    expect(dialog.tableLabel).toBe("1 and 2");
  });
});
