import { afterEach, describe, expect, it, vi } from "vitest";
import { actionSheetPart, endSlideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { clockTime, setLocale } from "../i18n/t.js";
import { cdp, page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  expectSlidesAway,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
} from "../widgets/test-helpers.js";
import { dialogOpenUnder } from "../widgets/track-dialog.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { TillTableDetailsSheet } from "../widgets/table-details-sheet.js";
import type { FloorZone, TableParty, TableState, TableToday } from "../api/floor-api.js";

function zone(): FloorZone {
  return {
    id: "z1",
    name: "Terrace",
    active: true,
    closesAt: null,
    closed: false,
    hasPlan: false,
    layoutSetName: null,
    layoutDue: null,
    serviceMode: "table_tab",
  };
}

function today(over: Partial<TableToday> = {}): TableToday {
  return {
    placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "p1" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 1,
    },
    id: "p1",
    revision: 1,
    guestCount: null,
    state: "open",
    name: null,
    displayName: "Terrace 4",
    openingBillId: null,
    outstanding: "10.00",
    billCount: 1,
    tableIds: ["t4"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function table(id: string, over: Partial<TableState> = {}): TableState {
  return {
    id,
    label: `Terrace ${id.slice(1)}`,
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: today(),
    signals: [],
    party: null,
    shortName: over.label ?? `Terrace ${id.slice(1)}`,
    ...over,
  };
}

const seated = { state: "open-tab" as const, condition: "held" as const, hasOpenTab: true };

const mount = (tables: TableState[]) =>
  mountWidget<TillFloorScreen>("till-floor-screen", { zones: [zone()], tables }).then(
    ({ el }) => el,
  );

const sheetOf = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector<TillTableDetailsSheet>("till-table-details-sheet:not([inert])");

async function askDetails(el: TillFloorScreen, tableId: string): Promise<TillTableDetailsSheet> {
  el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
    new CustomEvent("wt-table-details", { detail: { tableId }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  const sheet = sheetOf(el)!;
  await sheet.updateComplete;
  return sheet;
}

const sheetText = (sheet: TillTableDetailsSheet, selector: string) =>
  sheet.shadowRoot!.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim();

afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});

describe("till-floor-screen's details sheet", () => {
  const joined = today({ joinId: "j1", joinSeats: 6 });
  const pair = (job: Partial<TableState>) =>
    mount([table("t4", { today: joined }), table("t5", { today: joined, ...job })]);

  it("answers a call from the other joined table before seating", async () => {
    const call = { kind: "calling" as const, dueAt: new Date().toISOString() };
    const el = await pair({ signals: [call] });
    el.canAnswerWarnings = true;
    const reply = vi.fn();
    el.addEventListener("table-warning-answer", reply);
    await askDetails(el, "t4");
    await page.getByRole("button", { name: /On my way/ }).click({ timeout: 2000 });
    const answer = reply.mock.calls[0]![0].detail;
    expect(answer).toEqual({ ...call, answer: "acknowledge", tableId: "t5" });
  });

  it.each(["t4", "t3"])("moves only the chosen delivery from t4 through %s", async (opened) => {
    const layout = opened === "t4" ? today() : today({ joinId: "pair", joinSeats: 6 });
    const orders = [
      { id: "order-12", orderNumber: 12, dish: { name: "Soup", count: 1 }, paid: false },
      { id: "order-15", orderNumber: 15, dish: { name: "Salad", count: 2 }, paid: true },
    ];
    const source = table("t4", {
      state: "delivery-pending",
      today: layout,
      pendingDeliveries: 2,
      movableDeliveries: orders,
    });
    const target = table("t5");
    const el = await mount([
      ...(opened === "t4" ? [] : [table("t3", { today: layout })]),
      source,
      target,
      table("t6", { zoneId: "z2" }),
      table("t7", { today: today({ takenOff: true, placement: null }) }),
      table("t8"),
    ]);
    const moveDelivery = vi.fn().mockResolvedValue(undefined);
    const start = page.getByRole("button", { name: "Move delivery", exact: true });
    await askDetails(el, opened);
    await expect.element(start, { timeout: 2000 }).not.toBeInTheDocument();
    Object.assign(el, { canChangeToday: true, api: { moveDelivery } });
    const refresh = vi.fn(() => {
      el.tables = [
        { ...source, pendingDeliveries: 1, movableDeliveries: [orders[0]!] },
        { ...target, pendingDeliveries: 1, movableDeliveries: [orders[1]!] },
      ];
    });
    el.addEventListener("floor-refresh", refresh);
    const menu = await askDetails(el, opened);

    await expect.element(start, { timeout: 2000 }).toBeVisible();
    expect(
      menu.shadowRoot!.querySelector("[data-move-delivery] wt-menu-row")?.hasAttribute("chevron"),
    ).toBe(true);
    await start.click({ timeout: 2000 });
    const [first, second] = el.shadowRoot!.querySelectorAll("wt-step-sheet wt-choice-tile");
    expect
      .soft(second!.getBoundingClientRect().top - first!.getBoundingClientRect().bottom)
      .toBeGreaterThanOrEqual(4);
    await page
      .getByRole("button", { name: "Order #15 Salad · 2 items · Paid", exact: true })
      .click({ timeout: 2000 });
    const picker = page.getByRole("dialog", { name: "Choose a table" });
    await expect.element(picker, { timeout: 2000 }).toBeVisible();
    await expect
      .element(page.getByText("Order #15", { exact: true }), { timeout: 2000 })
      .toBeVisible();
    expect(page.getByRole("button", { name: "Terrace 6 Free", exact: true }).all()).toHaveLength(0);
    expect(page.getByRole("button", { name: "Terrace 7 Free", exact: true }).all()).toHaveLength(0);
    const [firstTable, secondTable] = el.shadowRoot!.querySelectorAll(
      "wt-step-sheet wt-choice-tile",
    );
    expect(
      secondTable!.getBoundingClientRect().top - firstTable!.getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(4);
    await page
      .getByRole("button", { name: "Terrace 5 Free", exact: true })
      .click({ timeout: 2000 });
    expect(moveDelivery).not.toHaveBeenCalled();
    const confirm = page.getByRole("dialog", { name: "Move to another table" });
    await expect.element(confirm, { timeout: 2000 }).toBeVisible();
    await expect
      .element(page.getByText("Order #15 · From Terrace 4 to Terrace 5"), { timeout: 2000 })
      .toBeVisible();
    await page.getByRole("button", { name: "Move delivery", exact: true }).click({ timeout: 2000 });

    expect(moveDelivery).toHaveBeenCalledExactlyOnceWith("t4", "order-15", "t5");
    expect(refresh).toHaveBeenCalledOnce();
    await expect.element(confirm, { timeout: 2000 }).not.toBeInTheDocument();
    await askDetails(el, "t5");
    await expect.element(start, { timeout: 2000 }).toBeVisible();
  });

  it("steps back through a delivery move, shows the box's refusal, and closes on Escape", async () => {
    const order = { id: "order-20", orderNumber: 20, dish: null, paid: false };
    const el = await mount([
      table("t4", { state: "delivery-pending", pendingDeliveries: 1, movableDeliveries: [order] }),
      table("t5"),
    ]);
    const moveDelivery = vi.fn().mockRejectedValue({ code: "table.needs_clearing" });
    Object.assign(el, { canChangeToday: true, api: { moveDelivery } });
    await askDetails(el, "t4");
    await page.getByRole("button", { name: "Move delivery", exact: true }).click({ timeout: 2000 });
    const orderTile = page.getByRole("button", { name: "Order #20 Unpaid", exact: true });
    await orderTile.click({ timeout: 2000 });
    const tables = page.getByRole("dialog", { name: "Choose a table" });
    await expect.element(tables, { timeout: 2000 }).toBeVisible();

    await page
      .getByRole("button", { name: "Choose an order", exact: true })
      .click({ timeout: 2000 });
    await expect.element(tables, { timeout: 2000 }).not.toBeInTheDocument();
    await orderTile.click({ timeout: 2000 });
    await page
      .getByRole("button", { name: "Terrace 5 Free", exact: true })
      .click({ timeout: 2000 });
    const confirm = page.getByRole("dialog", { name: "Move to another table" });
    await page.getByRole("button", { name: "Move delivery", exact: true }).click({ timeout: 2000 });

    expect(moveDelivery).toHaveBeenCalledExactlyOnceWith("t4", "order-20", "t5");
    await expect
      .element(page.getByText("That table needs clearing", { exact: true }), { timeout: 2000 })
      .toBeVisible();
    await expect.element(confirm).toBeVisible();
    const line = page
      .getByText("That table needs clearing", { exact: true })
      .element()
      .closest(".form-message")!;
    expect(line.nextElementSibling?.localName).toBe("wt-button");
    await page
      .getByRole("button", { name: "Choose a table", exact: true })
      .click({ timeout: 2000 });
    await expect.element(tables, { timeout: 2000 }).toBeVisible();
    expect(page.getByText("That table needs clearing", { exact: true }).all()).toHaveLength(0);
    const moving = el.shadowRoot!.querySelector<HTMLElement>("[data-delivery-move]")!;
    await endSlideOf(moving);
    el.style.setProperty("--wt-duration-move", "9s");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(moving.inert || !moving.isConnected).toBe(true));
    await expectSlidesAway(moving);
    await expect.element(tables, { timeout: 2000 }).not.toBeInTheDocument();
  });

  it("names a numbered table by its number alone and an unnamed party's table as just Seated in a delivery move", async () => {
    const order = { id: "order-20", orderNumber: 20, dish: null, paid: false };
    const el = await mount([
      table("t4", {
        label: "4",
        state: "delivery-pending",
        pendingDeliveries: 1,
        movableDeliveries: [order],
      }),
      table("t5", { label: "5", ...seated, party: party({ tableIds: ["t5"], displayName: "5" }) }),
      table("t6", {
        label: "6",
        ...seated,
        party: party({ id: "p6", tableIds: ["t6"], name: "Luis", displayName: "Luis" }),
      }),
      table("t7", { label: "7A" }),
    ]);
    const moveDelivery = vi.fn().mockResolvedValue(undefined);
    Object.assign(el, { canChangeToday: true, api: { moveDelivery } });
    await askDetails(el, "t4");
    await page.getByRole("button", { name: "Move delivery", exact: true }).click({ timeout: 2000 });
    await page
      .getByRole("button", { name: "Order #20 Unpaid", exact: true })
      .click({ timeout: 2000 });
    await expect
      .element(page.getByRole("dialog", { name: "Choose a table" }), { timeout: 2000 })
      .toBeVisible();

    const tiles = [...el.shadowRoot!.querySelectorAll("wt-step-sheet wt-choice-tile")];
    expect(tiles.map((tile) => tile.getAttribute("data-target"))).toEqual(["t5", "t6", "t7"]);
    expect(
      tiles.map((tile) => [
        (tile as HTMLElement & { label: string }).label,
        (tile as HTMLElement & { hint: string }).hint,
      ]),
    ).toEqual([
      ["5", "Seated"],
      ["6", "Seated: Luis"],
      ["7A", "Free"],
    ]);
    await page.getByRole("button", { name: "5 Seated", exact: true }).click({ timeout: 2000 });
    await expect
      .element(page.getByText("Order #20 · From 4 to 5", { exact: true }), {
        timeout: 2000,
      })
      .toBeVisible();
  });

  it("gives a free table the booking of a table it is joined to in a delivery move", async () => {
    const el = await mount([
      table("t2", {
        label: "2",
        today: joined,
        nextReservation: { time: "21:00" },
        state: "delivery-pending",
        pendingDeliveries: 1,
        movableDeliveries: [{ id: "order-20", orderNumber: 20, dish: null, paid: false }],
      }),
      table("t3", { label: "3", today: joined }),
      table("t5", { label: "5" }),
    ]);
    Object.assign(el, { canChangeToday: true, api: { moveDelivery: vi.fn() } });
    await askDetails(el, "t2");
    await page.getByRole("button", { name: "Move delivery", exact: true }).click({ timeout: 2000 });
    await page
      .getByRole("button", { name: "Order #20 Unpaid", exact: true })
      .click({ timeout: 2000 });
    await expect
      .element(page.getByRole("dialog", { name: "Choose a table" }), { timeout: 2000 })
      .toBeVisible();

    const tiles = [
      ...el.shadowRoot!.querySelectorAll<HTMLElement & { label: string; hint: string }>(
        "wt-step-sheet wt-choice-tile",
      ),
    ];
    expect(tiles.map((tile) => [tile.label, tile.hint])).toEqual([
      ["3", "Booked for 21:00"],
      ["5", "Free"],
    ]);
  });

  it("shows the shared empty status when a delivery has no other table in its zone", async () => {
    const el = await mount([
      table("t4", {
        state: "delivery-pending",
        pendingDeliveries: 1,
        movableDeliveries: [{ id: "order-12", orderNumber: 12, dish: null, paid: false }],
      }),
    ]);
    el.canChangeToday = true;
    await askDetails(el, "t4");
    await page.getByRole("button", { name: "Move delivery", exact: true }).click();
    await page.getByRole("button", { name: "Order #12 Unpaid", exact: true }).click();
    await expect
      .element(
        page.getByRole("status").filter({ hasText: "There are no other tables in this zone." }),
        { timeout: 2000 },
      )
      .toBeVisible();
  });

  it.each([
    [1, "desde la 01:17"],
    [15, "desde las 15:17"],
  ] as const)("uses the Spanish article for local seating hour %i", async (hour, expected) => {
    setLocale("es");
    const session = cdp();
    await session.send("Emulation.setTimezoneOverride", { timezoneId: "Europe/Madrid" });
    try {
      const openedAt = new Date(2026, 9, 10, hour, 17).toISOString();
      const el = await mount([table("t4", { ...seated, party: party({ openedAt }) })]);
      const sheet = await askDetails(el, "t4");
      expect(sheetText(sheet, "[data-table-summary]")).toContain(expected);
    } finally {
      setLocale("en");
      await session.send("Emulation.setTimezoneOverride", { timezoneId: "" });
    }
  });

  it.each(["t4", "t5"])(
    "opens the joined order and shows clearing on %s after the seating time",
    async (dirty) => {
      const openedAt = "2026-10-10T18:24:00.000Z";
      const tableIds = ["t4", "t5"];
      const el = await mount(
        tableIds.map((id) =>
          table(id, {
            ...seated,
            today: joined,
            party: party({ openedAt, tableIds }),
            signals: id === dirty ? [{ kind: "needs_clearing", since: openedAt }] : [],
          }),
        ),
      );
      const opened = vi.fn();
      el.addEventListener("open-table", opened);
      el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
        new CustomEvent("wt-table-tap", {
          detail: { tableId: "t4" },
          bubbles: true,
          composed: true,
        }),
      );
      expect(opened.mock.calls[0]?.[0].detail).toMatchObject({ tableId: "t4", seated: true });
      const sheet = await askDetails(el, "t4");
      expect(sheetText(sheet, "[data-table-summary]")).toBe(
        `seated ${clockTime(new Date(openedAt))} · Needs clearing`,
      );
      await expect
        .element(page.getByRole("button", { name: "Open the order", exact: true }))
        .toBeVisible();
    },
  );

  it.for([390, 1180])("table and seating time at %i px", async (width, { onTestFinished }) => {
    onTestFinished(resetPage);
    await pageAt(width, 844);
    const openedAt = "2026-10-10T18:24:00.000Z";
    const el = await mount([
      table("t4", {
        ...seated,
        party: party({ name: "Ana", guestCount: 3, billCount: 2, openedAt }),
        signals: [{ kind: "bill_requested", requestedAt: openedAt }],
      }),
    ]);
    const opened = vi.fn();
    el.addEventListener("open-table", opened);
    const sheet = await askDetails(el, "t4");
    const actions = sheet.shadowRoot!.querySelector("wt-row-actions");
    expect(actions?.bottomSheet).toBe(true);
    const menu = page.getByRole("dialog", { name: "Terrace 4", exact: true });
    await expect.element(menu, { timeout: 2000 }).toBeVisible();
    await slidIn(actionSheetPart(actions!.shadowRoot));
    expect(sheetText(sheet, "[data-table-summary]")).toBe(
      `seated ${clockTime(new Date(openedAt))}`,
    );
    const open = page.getByRole("button", { name: "Open the order", exact: true });
    const primary = open.element();
    const style = getComputedStyle(primary);
    expect
      .soft([primary.getBoundingClientRect().height, style.fontSize, style.fontWeight])
      .toEqual([52, "16px", style.getPropertyValue("--wt-font-weight-bold").trim()]);
    expect(sheetText(sheet, "h2")).toBe("Terrace 4");
    expect(sheet.shadowRoot!.textContent!.match(/Terrace 4/g)).toHaveLength(1);
    const title = sheet.shadowRoot!.querySelector("h2")!.getBoundingClientRect();
    expect(title.left).toBeCloseTo(primary.getBoundingClientRect().left + 4);
    expect(title.right).toBeLessThanOrEqual(primary.getBoundingClientRect().right);
    expect(sheet.shadowRoot!.querySelector("[data-back-to-bill-menu]")).toBeNull();
    await open.click();
    expect(opened.mock.calls.map(([event]) => event.detail)).toEqual([
      { tableId: "t4", seated: true },
    ]);
    await el.updateComplete;
    expect(sheetOf(el)).toBeNull();
  });

  it.each([
    { state: "on the plan", takenOff: false, heading: "Birthday group" },
    { state: "off the plan", takenOff: true, heading: "2" },
  ])("names a table in the chosen room when it is $state", async ({ takenOff, heading }) => {
    const joined = today({ joinId: "terrace-join", joinName: "Birthday group" });
    const visit = party({ tableIds: ["t2", "t3"] });
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone(), { ...zone(), id: "z2", name: "Dining room" }],
      tables: [
        table("t1"),
        table("t2", {
          ...seated,
          zoneId: "z2",
          label: "2",
          today: { ...joined, takenOff },
          party: visit,
          signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T18:24:00.000Z" }],
        }),
        table("t3", { ...seated, zoneId: "z2", today: joined, party: visit }),
      ],
      selectedZoneId: "z2",
      useFloorFooter: true,
      tablesAnswered: true,
    });
    el.wideFloor = true;
    await el.updateComplete;
    const row = el.shadowRoot!.querySelector<HTMLElement>('[data-floor-table="t2"]')!;
    expect(row).not.toBeNull();
    row.focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await el.updateComplete;

    expect(sheetOf(el)?.heading).toBe(heading);
  });

  it("shows the saved party actions before layout actions, and Finish last", async () => {
    const el = await mount([
      table("t4", {
        ...seated,
        party: party({ name: "Ana", guestCount: 3 }),
        signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T18:24:00.000Z" }],
      }),
    ]);
    el.canChangeToday = true;
    const sheet = await askDetails(el, "t4");
    expect(
      [
        ...sheet.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>(
          "wt-menu-row, [data-finish-table]",
        ),
      ].map((row) =>
        row.localName === "wt-menu-row" ? [row.label, row.value] : row.textContent?.trim(),
      ),
    ).toEqual([
      ["Allergies", "Not reviewed"],
      ["Kitchen note", ""],
      ["Guests", 3],
      ["Name the party", "Ana"],
      ["Booking", ""],
      ["Bill requested", ""],
      ["Move to another table", ""],
      ["Join tables", ""],
      "Finish table",
    ]);
    await expect.element(page.getByRole("switch", { name: "Bill requested" })).toBeChecked();
    expect.soft(sheetText(sheet, '[data-chip="bill-requested"]')).toBeUndefined();
    const actions = [...sheet.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-row-choice]")];
    const first = actions[0]!.getBoundingClientRect();
    expect(first.width).toBeGreaterThan(300);
    expect.soft(getComputedStyle(actions[0]!.parentElement!).borderBlockStartWidth).toBe("0px");
    const layout = sheet
      .shadowRoot!.querySelector('[data-today-action="join-with"]')!
      .getBoundingClientRect();
    const open = sheet.shadowRoot!.querySelector(".table-menu-primary")!.getBoundingClientRect();
    expect(layout.left).toBeCloseTo(first.left);
    expect(layout.right).toBeCloseTo(first.right);
    expect(open.left - layout.left).toBeCloseTo(16);
    expect(layout.right - open.right).toBeCloseTo(16);
    expect(layout.top).toBeCloseTo(actions.at(-1)!.getBoundingClientRect().bottom);
    expect(actions[1]!.getBoundingClientRect().top).toBeGreaterThanOrEqual(first.bottom);
    const join = sheet.shadowRoot!.querySelector('[data-today-action="join-with"]')!;
    const icons = [...sheet.shadowRoot!.querySelectorAll('wt-menu-row wt-icon[slot="leading"]')];
    expect(icons.map((icon) => icon.getAttribute("name"))).toEqual([
      "allergies",
      "pencil",
      "menu-guests",
      "table-tag",
      "calendar",
      "menu-bill",
      "menu-open",
      "table-join",
    ]);
    for (const icon of icons)
      expect(icon.shadowRoot!.querySelector("path")?.getAttribute("d")).toBeTruthy();
    const finish = sheet.shadowRoot!.querySelector("[data-finish-table]")!;
    expect(finish.getAttribute("icon")).toBe("table-finish");
    expect(
      finish
        .shadowRoot!.querySelector("wt-icon")
        ?.shadowRoot?.querySelector("path")
        ?.getAttribute("d"),
    ).toBeTruthy();
    const chevron = join
      .querySelector("wt-menu-row")!
      .shadowRoot!.querySelector('[part="chevron"]')!;
    expect(join.getBoundingClientRect().width).toBe(first.width);
    expect(join.getBoundingClientRect().right - chevron.getBoundingClientRect().right).toBe(16);
    expect(getComputedStyle(join.querySelector("wt-menu-row")!).borderBlockEndWidth).toBe("0px");
    el.canChangeToday = false;
    await el.updateComplete;
    await sheet.updateComplete;
    expect(sheet.shadowRoot!.querySelector("[data-finish-table], wt-switch")).toBeNull();
    expect(sheetText(sheet, '[data-chip="bill-requested"]')).toBeUndefined();
    expect(page.getByRole("button", { name: "Open the order" }).query()).not.toBeNull();
  });

  it("seats from a free table menu and offers Back to saved place only on a moved table", async () => {
    const free = table("t4", { label: "4" });
    const el = await mount([free]);
    el.canChangeToday = true;
    const sheet = await askDetails(el, "t4");
    const seat = page.getByRole("button", { name: "Seat a party", exact: true });
    const back = page.getByRole("button", { name: "Back to saved place", exact: true });
    await expect.element(seat, { timeout: 2000 }).toBeVisible();
    expect(back.query()).toBeNull();
    expect(
      [...sheet.shadowRoot!.querySelectorAll("wt-menu-row")].map((row) => [row.label, row.value]),
    ).toEqual([
      ["Join tables", ""],
      ["Seats", 4],
      ["Name", "4"],
      ["Rotate", ""],
      ["Take off", ""],
    ]);
    el.tables = [{ ...free, today: today({ movedFromSaved: true }) }];
    await el.updateComplete;
    await sheet.updateComplete;
    await expect.element(back, { timeout: 2000 }).toBeVisible();
    await seat.click();
    await expect.element(page.getByRole("dialog", { name: "Seat at 4" })).toBeVisible();
  });

  it("keeps the Spanish summary's facts on one line on a phone", async () => {
    const phoneFont = await loadPhoneFont();
    try {
      await pageAt(390, 844);
      setLocale("es");
      const el = await mount([
        table("t4", {
          ...seated,
          label: "4",
          party: party({
            name: "Ana",
            guestCount: 3,
            billCount: 2,
            outstanding: "73.20",
            openedAt: "2026-10-10T18:24:00.000Z",
          }),
        }),
      ]);
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      const sheet = await askDetails(el, "t4");
      await expect
        .element(page.getByRole("dialog", { name: "4", exact: true }), { timeout: 2000 })
        .toBeVisible();
      const range = document.createRange();
      range.selectNodeContents(sheet.shadowRoot!.querySelector("[data-table-summary]")!);
      expect(range.getClientRects()).toHaveLength(1);
    } finally {
      document.fonts.delete(phoneFont);
      setLocale("en");
      await resetPage();
    }
  });

  it("leaves layout edits out of an occupied table's menu", async () => {
    const el = await mount([
      table("t4", {
        ...seated,
        party: party(),
        today: today({ movedFromSaved: true }),
      }),
    ]);
    el.canChangeToday = true;
    const sheet = await askDetails(el, "t4");
    expect(
      [...sheet.shadowRoot!.querySelectorAll<HTMLElement>("[data-today-action]")].map(
        (action) => action.dataset["todayAction"],
      ),
    ).toEqual(["join-with"]);
  });

  it("opens the sheet on the map's request, headed with its tables as a list", async () => {
    const el = await mount([
      table("t4", { today: today({ joinId: "j1", joinSeats: 6 }) }),
      table("t5", { today: today({ joinId: "j1", joinSeats: 6 }) }),
    ]);
    expect(sheetOf(el)).toBeNull();
    const sheet = await askDetails(el, "t4");
    expect(sheet.table?.id).toBe("t4");
    expect(sheet.heading).toBe("Terrace 4 + Terrace 5");
  });

  it("names a merge in number order with the same spaced plus on the sheet and map", async () => {
    const el = await mount([
      table("t10", { today: today({ joinId: "j1", joinSeats: 8 }) }),
      table("t4", { today: today({ joinId: "j1", joinSeats: 8 }) }),
    ]);
    const map = el.shadowRoot!.querySelector("wt-floor-map")!;
    await expect
      .poll(() => map.shadowRoot!.querySelector("[data-merge]")?.getAttribute("aria-label"))
      .toMatch(/^Terrace 4 \+ Terrace 10, /);

    const sheet = await askDetails(el, "t10");
    expect(sheet.heading).toBe("Terrace 4 + Terrace 10");
  });

  it("the open sheet shows Time to fire once in the warning strip when due", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse("2026-10-10T11:59:59Z"));
    const el = await mount([
      table("t4", {
        ...seated,
        party: party({ reminder: { groupId: "g1", dueAt: "2026-10-10T12:00:00Z" } }),
      }),
    ]);
    const sheet = await askDetails(el, "t4");
    expect(sheet.shadowRoot!.textContent).not.toContain("Time to fire");

    vi.advanceTimersByTime(1000);
    await el.updateComplete;
    await sheet.updateComplete;
    vi.useRealTimers();
    expect(sheetText(sheet, "[data-table-warning-band]")).toBe("Time to fire");
    expect(sheet.shadowRoot!.textContent!.match(/Time to fire/g)).toHaveLength(1);
  });

  it("shows a nonzero open balance on its card and omits a zero open balance", async () => {
    const el = await mount([
      table("t4", {
        ...seated,
        tabLineCount: 1,
        today: null,
        party: party({ outstanding: "0.00" }),
      }),
      table("t5", {
        ...seated,
        tabLineCount: 1,
        today: null,
        party: party({ id: "p2", outstanding: "10.00" }),
      }),
    ]);
    expect(el.shadowRoot!.querySelector('[data-table="t4"] .total')).toBeNull();
    expect(el.shadowRoot!.querySelector('[data-table="t5"] .total')?.textContent).toContain(
      "10.00",
    );
  });

  it("a re-read shows the ready count once in the warning strip", async () => {
    const el = await mount([table("t4", { ...seated, party: party() })]);
    const sheet = await askDetails(el, "t4");
    expect(sheet.shadowRoot!.textContent).not.toContain("2 ready");

    el.tables = [table("t4", { ...seated, party: party(), pendingToServe: 5, readyToServe: 2 })];
    await el.updateComplete;
    await sheet.updateComplete;
    expect(sheetText(sheet, "[data-table-warning-band]")).toBe("2 ready");
    expect(sheet.shadowRoot!.textContent!.match(/2 ready/g)).toHaveLength(1);
    expect(sheet.shadowRoot!.textContent).not.toContain("to serve");
  });

  it("opens the order at once from the sheet, which then slides away", async () => {
    const el = await mount([table("t4", { ...seated, party: party() })]);
    const opened = vi.fn();
    el.addEventListener("open-table", opened);
    const sheet = await askDetails(el, "t4");
    const open = page.getByRole("button", { name: "Open the order" });
    await expect.element(open).toBeVisible();
    expect(dialogOpenUnder(el)).toBe(true);
    await slidIn(actionSheetPart(sheet.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!));
    el.style.setProperty("--wt-duration-move", "9s");
    await userEvent.click(open);
    await el.updateComplete;
    expect(opened).toHaveBeenCalledOnce();
    expect(dialogOpenUnder(el)).toBe(false);
    await expectSlidesAway(sheet);
  });

  it("a re-read without the table closes the sheet", async () => {
    const el = await mount([table("t4", { ...seated, party: party() }), table("t5")]);
    await askDetails(el, "t4");

    el.tables = [table("t5")];
    await el.updateComplete;
    expect(sheetOf(el)).toBeNull();

    el.tables = [table("t4", { ...seated, party: party() }), table("t5")];
    await el.updateComplete;
    expect(sheetOf(el)).toBeNull();
  });

  it("a re-read that merges the open sheet's table renames the sheet", async () => {
    const el = await mount([table("t4"), table("t5")]);
    const sheet = await askDetails(el, "t4");
    expect(sheet.heading).toBe("Terrace 4");

    el.tables = [
      table("t4", { today: today({ joinId: "j1", joinSeats: 6 }) }),
      table("t5", { today: today({ joinId: "j1", joinSeats: 6 }) }),
    ];
    await el.updateComplete;
    await sheet.updateComplete;
    expect(sheet.heading).toBe("Terrace 4 + Terrace 5");
  });

  it("a merged table the map no longer draws keeps its own name on the open sheet", async () => {
    const el = await mount([
      table("t4", { today: today({ joinId: "j1", joinSeats: 6 }) }),
      table("t5", { today: today({ joinId: "j1", joinSeats: 6 }) }),
    ]);
    const sheet = await askDetails(el, "t4");
    expect(sheet.heading).toBe("Terrace 4 + Terrace 5");

    el.tables = [
      table("t4", { today: today({ joinId: "j1", joinSeats: 6, placement: null }) }),
      table("t5", { today: today({ joinId: "j1", joinSeats: 6 }) }),
    ];
    await el.updateComplete;
    await sheet.updateComplete;
    expect(sheet.heading).toBe("Terrace 4");
  });

  it("after a re-read removes the open sheet, the rest of the page takes a real click", async () => {
    const el = await mount([table("t4", { ...seated, party: party() }), table("t5")]);
    await askDetails(el, "t4");
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "Elsewhere";
    const clicked = vi.fn();
    elsewhere.addEventListener("click", clicked);
    document.body.append(elsewhere);
    try {
      el.tables = [table("t5")];
      await el.updateComplete;
      expect(sheetOf(el)).toBeNull();
      await userEvent.click(elsewhere);
      expect(clicked).toHaveBeenCalledTimes(1);
    } finally {
      elsewhere.remove();
    }
  });

  it("Escape closes the sheet, and the request goes no further", async () => {
    const el = await mount([table("t4", { ...seated, party: party() })]);
    const outside = vi.fn();
    document.addEventListener("details-close", outside);
    try {
      await askDetails(el, "t4");
      await expect.element(page.getByRole("dialog", { name: /Terrace 4/ })).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => sheetOf(el)).toBeNull();
      expect(outside).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("details-close", outside);
    }
  });

  it("leaves the tables where they are while the sheet is open and after it has slid away", async () => {
    await pageAt(390, 700);
    try {
      const el = await mount([table("t4", { ...seated, party: party() })]);
      el.style.blockSize = "700px";
      const map = el.shadowRoot!.querySelector("wt-floor-map")!;
      const drawnTable = () =>
        map.shadowRoot!.querySelector('[data-table-id="t4"]')!.getBoundingClientRect().toJSON();
      await expect.poll(() => map.shadowRoot!.querySelector('[data-table-id="t4"]')).toBeTruthy();
      const resting = drawnTable();
      const sheet = await askDetails(el, "t4");
      await slidIn(actionSheetPart(sheet.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!));
      expect(drawnTable(), "while the sheet is open").toEqual(resting);
      el.style.setProperty("--wt-duration-move", "9s");
      await userEvent.keyboard("{Escape}");
      await el.updateComplete;
      await expectSlidesAway(sheet);
      expect(drawnTable(), "once the sheet has gone").toEqual(resting);
    } finally {
      await resetPage();
    }
  });

  it.each(["tap", "details"])("clears the remaining joined table from a map %s", async (action) => {
    const el = await pair({ condition: "needs_clearing" });
    const heard: unknown[] = [];
    el.addEventListener("mark-cleared", (event) => heard.push((event as CustomEvent).detail));
    if (action === "tap") {
      el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
        new CustomEvent("wt-table-tap", {
          detail: { tableId: "t4" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;
    }
    const root = action === "tap" ? el.shadowRoot : (await askDetails(el, "t4")).shadowRoot;
    const summary = root!.querySelector("[data-table-summary]");
    if (action === "details") expect(summary?.textContent).toContain("Terrace 5 needs clearing");
    const clear = root!.querySelector<HTMLElement>("[data-mark-cleared]");
    expect(clear).not.toBeNull();
    clear!.click();
    expect(heard).toEqual([{ tableId: "t5" }]);
  });

  it("Mark cleared in the sheet reaches the app and closes the sheet", async () => {
    const el = await mount([table("t4", { condition: "needs_clearing" })]);
    const heard: unknown[] = [];
    const listener = (event: Event) => heard.push((event as CustomEvent).detail);
    document.addEventListener("mark-cleared", listener);
    try {
      const sheet = await askDetails(el, "t4");
      sheet.shadowRoot!.querySelector<HTMLElement>("[data-mark-cleared]")!.click();
      await el.updateComplete;
      expect(heard).toEqual([{ tableId: "t4" }]);
      expect(sheetOf(el)).toBeNull();
    } finally {
      document.removeEventListener("mark-cleared", listener);
    }
  });

  it("ignores a request naming a table the floor no longer has", async () => {
    const el = await mount([table("t4")]);
    el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
      new CustomEvent("wt-table-details", {
        detail: { tableId: "gone" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    expect(sheetOf(el)).toBeNull();
  });
});

for (const [locale, heading] of [
  ["en", "9"],
  ["es", "9"],
]) {
  it(`names a single table in ${locale}`, async () => {
    setLocale(locale!);
    try {
      const el = await mount([table("t9", { label: "9" })]);
      expect((await askDetails(el, "t9")).heading).toBe(heading);
    } finally {
      setLocale("en");
    }
  });
}
