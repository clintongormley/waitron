import { afterEach, describe, expect, it } from "vitest";
import { render } from "lit";
import type { WtChoiceTile } from "@waitron/ui/src/components/wt-choice-tile.js";
import { pickableTables, tablePicker } from "./table-picker.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { FloorZone, TableParty, TableState, TableToday } from "../api/floor-api.js";

const tableRow = (id: string, label: string, over: Partial<TableState> = {}): TableState => ({
  id,
  label,
  zoneId: "z1",
  state: "free",
  condition: "free",
  hasOpenTab: false,
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party: null,
  shortName: over.label ?? label,
  ...over,
});

const party = (id: string, name: string | null, tableId: string): TableParty => ({
  kitchenNote: { scope: { partyId: id }, note: null, revision: 0, ownerRevision: 1 },
  id,
  revision: 1,
  guestCount: 2,
  state: "open",
  name,
  displayName: name ?? "Table 3",
  openingBillId: null,
  outstanding: "0.00",
  billCount: 1,
  tableIds: [tableId],
  unsentDrafts: [],
  reminder: null,
});

const zone = (id: string, over: Partial<FloorZone> = {}): FloorZone => ({
  closesAt: null,
  closed: false,
  id,
  name: id,
  active: true,
  hasPlan: true,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
  ...over,
});

let host: HTMLElement | undefined;
const startLocale = currentLocale();
afterEach(() => {
  host?.remove();
  setLocale(startLocale);
});

function draw(
  tables: TableState[],
  options: {
    zones?: FloorZone[];
    picked?: TableState[];
    newOrder?: { ownZoneId: string; query: string };
    empty?: string;
    counter?: { closed: boolean; pick: () => void };
  } = {},
): HTMLElement {
  host = document.createElement("div");
  document.body.append(host);
  render(
    tablePicker(tables, (table) => options.picked?.push(table), {
      empty: options.empty ?? "Nothing here.",
      zones: options.zones,
      newOrder: options.newOrder,
      counter: options.counter,
    }),
    host,
  );
  return host;
}

const tiles = (root: HTMLElement) =>
  [...root.querySelectorAll<WtChoiceTile>("[data-target]")].map((tile) => ({
    tag: tile.localName,
    id: tile.dataset.target,
    label: tile.label,
    hint: tile.hint,
    disabled: tile.disabled,
  }));

describe("tablePicker", () => {
  it("groups matching free tables by room and picks the exact table when names repeat", () => {
    const picked: TableState[] = [];
    const tables = [
      tableRow("front", "12"),
      tableRow("back", "12", { zoneId: "garden" }),
      tableRow("side", "3", { zoneId: "annex" }),
    ];
    const root = draw(tables, {
      zones: [
        zone("z1", { name: "Dining" }),
        zone("garden", { name: "Garden", closed: true }),
        zone("annex"),
      ],
      picked,
      newOrder: { ownZoneId: "garden", query: "12" },
    });
    expect([...root.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
      "Garden · Closed",
      "Dining",
    ]);
    expect(tiles(root).map((tile) => [tile.id, tile.hint])).toEqual([
      ["back", ""],
      ["front", ""],
    ]);
    root.querySelector<HTMLElement>("[data-target]")!.click();
    expect(picked).toEqual([tables[1]]);
  });

  it("draws every table as a tile with its condition as the hint", async () => {
    const root = draw([
      tableRow("t2", "Table 2"),
      tableRow("t3", "Table 3", { party: party("p3", null, "t3") }),
      tableRow("t4", "Table 4", { party: party("p4", "Ana", "t4") }),
    ]);

    expect(tiles(root)).toEqual([
      { tag: "wt-choice-tile", id: "t2", label: "Table 2", hint: "Free", disabled: false },
      { tag: "wt-choice-tile", id: "t3", label: "Table 3", hint: "Seated", disabled: false },
      { tag: "wt-choice-tile", id: "t4", label: "Table 4", hint: "Seated: Ana", disabled: false },
    ]);
  });

  it.each(["en-GB", "es-ES"])("in %s names each table by its own name alone", (locale) => {
    setLocale(locale);
    const root = draw([tableRow("t2", "2"), tableRow("t3", "12A")]);

    expect(tiles(root).map((tile) => tile.label)).toEqual(["2", "12A"]);
  });

  it("marks a table in a closed zone, and greys a blocked table showing only its state", () => {
    const picked: TableState[] = [];
    const root = draw(
      [
        tableRow("t8", "Terrace 1", { zoneId: "terrace" }),
        tableRow("t5", "Table 5", { condition: "needs_clearing" }),
      ],
      { zones: [zone("z1"), zone("terrace", { closed: true })], picked },
    );

    expect(tiles(root)).toEqual([
      expect.objectContaining({ id: "t8", hint: "Free · Closed", disabled: false }),
      expect.objectContaining({ id: "t5", hint: "Needs clearing", disabled: true }),
    ]);
    expect(root.querySelector("[data-target-reason]")).toBeNull();
    expect(root.textContent).not.toContain(codeMessage("table.needs_clearing"));
    root.querySelector<HTMLElement>('[data-target="t5"]')!.click();
    root.querySelector<HTMLElement>('[data-target="t8"]')!.click();
    expect(picked.map((table) => table.id)).toEqual(["t8"]);
  });

  it("with no tables, shows the caller's words as one centred empty-list sentence", () => {
    const root = draw([], { empty: "No tables to choose from." });

    expect(tiles(root)).toEqual([]);
    const empty = root.querySelectorAll(".empty-read-message");
    expect(empty).toHaveLength(1);
    expect(empty[0]!.textContent!.trim()).toBe("No tables to choose from.");
  });
});

describe("tablePicker's counter row", () => {
  it("draws The counter first, above the tables, and tapping it picks the counter", () => {
    let counterPicks = 0;
    const picked: TableState[] = [];
    const root = draw([tableRow("t2", "Table 2")], {
      picked,
      counter: { closed: false, pick: () => counterPicks++ },
    });

    expect(tiles(root).map(({ id, label, hint }) => ({ id, label, hint }))).toEqual([
      { id: "counter", label: "The counter", hint: "" },
      { id: "t2", label: "Table 2", hint: "Free" },
    ]);
    root.querySelector<HTMLElement>('[data-target="counter"]')!.click();
    expect(counterPicks).toBe(1);
    expect(picked).toEqual([]);
  });

  it("marks a closed counter Closed, and keeps it above the empty-list sentence when there is no table", () => {
    const root = draw([], {
      empty: "No tables to choose from.",
      counter: { closed: true, pick: () => {} },
    });

    expect(tiles(root)).toEqual([expect.objectContaining({ id: "counter", hint: "Closed" })]);
    const empty = root.querySelectorAll(".empty-read-message");
    expect(empty).toHaveLength(1);
    expect(empty[0]!.textContent!.trim()).toBe("No tables to choose from.");
    expect(
      root.querySelector('[data-target="counter"]')!.compareDocumentPosition(empty[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("pickableTables", () => {
  it("finds only free tables for New order, own room first, preserving venue and number order", () => {
    const tables = [
      tableRow("one", "Deck 1"),
      tableRow("two", "Deck 2", { zoneId: "garden" }),
      tableRow("ten", "Deck 10", { zoneId: "garden" }),
      tableRow("busy", "Deck 3", { party: party("p", null, "busy") }),
      tableRow("held", "Deck 4", { condition: "held" }),
      tableRow("dirty", "Deck 5", { condition: "needs_clearing" }),
      tableRow("other", "Window"),
      tableRow("six", "Deck 6", { zoneId: "annex" }),
    ];
    const zones = [zone("z1"), zone("annex"), zone("garden")];
    const found = pickableTables(tables, zones, { ownZoneId: "garden", query: "deck" });
    expect(found.map((table) => table.id)).toEqual(["two", "ten", "one", "six"]);
    expect(pickableTables(tables, zones, { ownZoneId: "bar", query: "" })[0]?.id).toBe("one");
  });

  it("leaves out a free table in a zone that seats no guests", () => {
    const bar = zone("bar", { serviceMode: "prepay" });
    const picked = pickableTables(
      [
        tableRow("t10", "Table 10"),
        tableRow("b1", "Bar 1", { zoneId: "bar" }),
        tableRow("b2", "Bar 2", { zoneId: "bar", party: party("p", "Luis", "b2") }),
        tableRow("t2", "Table 2"),
      ],
      [zone("z1"), bar],
    );

    expect(picked.map((table) => table.id)).toEqual(["t2", "t10", "b2"]);
  });

  it("lists the rooms in the floor's order, each room's tables in number order, a roomless table last", () => {
    const picked = pickableTables(
      [
        tableRow("b1", "Bar 1", { zoneId: "bar" }),
        tableRow("x1", "Annex 1", { zoneId: "gone" }),
        tableRow("d10", "Dining 10", { zoneId: "dining" }),
        tableRow("t1", "Terrace 1", { zoneId: "terrace" }),
        tableRow("d2", "Dining 2", { zoneId: "dining" }),
        tableRow("b2", "Bar 2", { zoneId: "bar" }),
      ],
      [zone("dining"), zone("terrace"), zone("bar")],
    );

    expect(picked.map((table) => table.id)).toEqual(["d2", "d10", "t1", "b1", "b2", "x1"]);
  });

  it("gives a free table the booking of a table it is joined to, and leaves other tables as they are", () => {
    const today: TableToday = {
      placement: null,
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: "j1",
      joinSeats: 6,
      zoneRevision: 0,
    };
    const apart = tableRow("t5", "5", { today: { ...today, joinId: null, joinSeats: null } });
    const picked = pickableTables(
      [
        tableRow("t2", "2", { today, nextReservation: { time: "21:00" } }),
        tableRow("t3", "3", { today }),
        apart,
      ],
      [zone("z1")],
    );

    expect(tiles(draw(picked)).map(({ label, hint }) => [label, hint])).toEqual([
      ["2", "Booked for 21:00"],
      ["3", "Booked for 21:00"],
      ["5", "Free"],
    ]);
    expect(picked[2]).toBe(apart);
  });
});
