import { render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { partyHeadingName, partyTitle, tableTarget } from "./table-targets.js";
import type { TableParty, TableState } from "../api/floor-api.js";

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

const luis: TableParty = {
  kitchenNote: { scope: { partyId: "v7" }, note: null, revision: 0, ownerRevision: 9 },
  id: "v7",
  revision: 9,
  guestCount: 2,
  state: "open",
  name: "Luis",
  displayName: "Luis",
  openingBillId: "wo-7",
  outstanding: "12.00",
  billCount: 1,
  tableIds: ["t7"],
  unsentDrafts: [],
  reminder: null,
};

const tables = [
  tableRow("t7", "Table 7", { state: "open-tab", condition: "held", party: luis }),
  tableRow("t6", "Table 6", { condition: "needs_clearing" }),
  tableRow("t9", "Table 9"),
];

describe("partyHeadingName", () => {
  const startLocale = currentLocale();
  afterEach(() => setLocale(startLocale));

  const heading = (labels: readonly string[], name: string | null = null): string => {
    const party = {
      ...luis,
      name,
      displayName: name ?? labels.join(", "),
      tableIds: labels.map((_, index) => `p${index}`),
    };
    return partyHeadingName(
      party,
      labels.map((label, index) =>
        tableRow(`p${index}`, label, { state: "open-tab", condition: "held", party }),
      ),
    );
  };

  it("names each table by its own name alone, and lists several in the till's language", () => {
    expect(heading(["3"])).toBe("3");
    expect(heading(["3", "4"])).toBe("3 and 4");
    expect(heading(["3", "4", "7"])).toBe("3, 4 and 7");
  });

  it("leaves names that are not digits alone as they stand", () => {
    expect(heading(["Table 4", "Table 5"])).toBe("Table 4 and Table 5");
    expect(heading(["12A"])).toBe("12A");
    expect(heading(["4+5"])).toBe("4+5");
  });

  it("lists a mixed party's tables by their own names alone", () => {
    expect(heading(["3", "12A"])).toBe("3 and 12A");
    expect(heading(["3", "B1"])).toBe("3 and B1");
    expect(heading(["3", "Table 5"])).toBe("3 and Table 5");
    expect(heading(["3", "Terrace 4"])).toBe("3 and Terrace 4");
  });

  it("lists a joined group with its own name for today once, as typed", () => {
    const party = { ...luis, name: null, displayName: "Smith", tableIds: ["j3", "j4", "t5"] };
    const joined = (id: string, label: string): TableState =>
      tableRow(id, label, {
        state: "open-tab",
        condition: "held",
        party,
        today: {
          placement: null,
          seats: null,
          fixed: false,
          takenOff: false,
          joinId: "g",
          joinSeats: null,
          zoneRevision: 0,
          joinName: "Smith birthday",
        },
      });
    const rows = [
      joined("j3", "3"),
      joined("j4", "4"),
      tableRow("t5", "5", { state: "open-tab", condition: "held", party }),
    ];
    expect(partyHeadingName(party, rows)).toBe("Smith birthday and 5");
  });

  it("reads one table named with a comma as one name, not as several tables", () => {
    expect(heading(["3, 4"])).toBe("3, 4");
  });

  it("names a seated party with no name by the tables the floor lists for it", () => {
    const unnamed = { ...luis, name: null, displayName: "Table 7", tableIds: ["t7", "t-gone"] };

    expect(partyHeadingName(unnamed, [{ ...tables[0]!, party: unnamed }, tables[2]!])).toBe(
      "Table 7",
    );
  });

  it("names a party exactly as typed when its name spells the tables' slot", () => {
    const typed = { ...luis, name: "Ana {tables} $&" };

    expect(partyHeadingName(typed, [{ ...tables[0]!, party: typed }])).toBe(
      "Ana {tables} $& (Table 7)",
    );
  });

  it("names a named party with its tables' own names", () => {
    expect(heading(["3"], "Ana")).toBe("Ana (3)");
    expect(heading(["3", "4"], "Ana")).toBe("Ana (3 and 4)");
    expect(heading(["12A"], "Ana")).toBe("Ana (12A)");
  });

  it("lists tables in the till's language, each by its own name alone", () => {
    setLocale("es");
    expect(heading(["3"])).toBe("3");
    expect(heading(["3", "4"])).toBe("3 y 4");
    expect(heading(["3", "B1"])).toBe("3 y B1");
    expect(heading(["3", "4"], "Ana")).toBe("Ana (3 y 4)");
  });
});

describe("partyTitle", () => {
  const startLocale = currentLocale();
  afterEach(() => setLocale(startLocale));

  const unnamed = { ...luis, name: null, displayName: "4, 5", tableIds: ["t4", "t5"] };
  const seatedAt = [
    tableRow("t4", "4", { state: "open-tab", condition: "held", party: unnamed }),
    tableRow("t5", "5", { state: "open-tab", condition: "held", party: unnamed }),
  ];

  it("names a party with no name by its tables as one list in the till's language", () => {
    expect(partyTitle(unnamed, seatedAt)).toBe("4 and 5");
    setLocale("es-ES");
    expect(partyTitle(unnamed, seatedAt)).toBe("4 y 5");
  });

  it("keeps a named party's own name, with no tables added", () => {
    const named = { ...unnamed, name: "Ana", displayName: "Ana" };
    expect(partyTitle(named, seatedAt)).toBe("Ana");
  });

  it("keeps the box's name for a party none of whose tables the floor lists", () => {
    expect(partyTitle(unnamed, [tables[2]!])).toBe("4, 5");
  });
});

describe("tableTarget", () => {
  const today = {
    placement: { x: 0, y: 0, width: 2, height: 2, shape: "round" as const, rotation: 0 },
    seats: 2,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    needsMoving: true,
  };
  const blocked = [
    ["needs_clearing", tableRow("t6", "Table 6", { condition: "needs_clearing" })],
    [
      "needs_clearing",
      tableRow("t7", "Table 7", {
        condition: "held",
        state: "open-tab",
        party: luis,
        signals: [{ kind: "needs_clearing", since: "2026-12-29T12:00:00Z" }],
      }),
    ],
    ["needs_moving", tableRow("t5", "Table 5", { today })],
  ] as const;
  const hosts: HTMLElement[] = [];
  afterEach(() => hosts.splice(0).forEach((host) => host.remove()));

  async function drawn(table: TableState, zoneClosed = false) {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const picked: string[] = [];
    render(
      tableTarget(table, undefined, (each) => picked.push(each.id), zoneClosed),
      host,
    );
    const row = host.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
      `wt-choice-tile[data-target="${table.id}"]`,
    )!;
    await row.updateComplete;
    return { host, row, picked };
  }

  it.each(blocked)(
    "draws a %s table as a disabled tile, with its state word and no line saying why",
    async (code, table) => {
      const { host, row, picked } = await drawn(table);

      expect(row.disabled).toBe(true);
      expect(row.shadowRoot!.querySelector("[part=hint]")!.textContent).toBe(t(`floor.${code}`));
      expect(host.querySelector("[data-target-reason]")).toBeNull();
      expect([...host.querySelectorAll("*")]).toEqual([row]);
      expect(host.textContent).not.toContain(codeMessage(`table.${code}`));
      row.click();
      expect(picked).toEqual([]);
    },
  );

  it("draws a free table as a tile that picks it", async () => {
    const { row, picked } = await drawn(tableRow("t9", "Table 9"));

    expect(row.disabled).toBe(false);
    expect(row.shadowRoot!.querySelector("[part=hint]")!.textContent).toBe(t("floor.free"));
    row.click();
    expect(picked).toEqual(["t9"]);
  });

  const nextReservation = { time: "21:00" };

  it.each([
    ["an open zone", false, "Booked for 21:00"],
    ["a closed zone", true, "Booked for 21:00 · Closed"],
  ])("says when a free table in %s is booked, and still picks it", async (_, closed, words) => {
    const { row, picked } = await drawn(tableRow("t9", "Table 9", { nextReservation }), closed);

    expect(row.disabled).toBe(false);
    expect(row.shadowRoot!.querySelector("[part=hint]")!.textContent).toBe(words);
    row.click();
    expect(picked).toEqual(["t9"]);
  });

  it.each([
    ["needs clearing", tables[1]!, "Needs clearing"],
    ["needs moving", tableRow("t5", "Table 5", { today }), "Needs moving"],
    ["is seated", tables[0]!, "Seated: Luis"],
  ])("keeps the state of a booked table that %s", async (_, table, words) => {
    const { row } = await drawn({ ...table, nextReservation });

    expect(row.shadowRoot!.querySelector("[part=hint]")!.textContent).toBe(words);
  });

  it("names a blocked tile to a screen reader by its table, then its state, kept apart", async () => {
    const { row } = await drawn(tableRow("t6", "Table 6", { condition: "needs_clearing" }));

    await expect
      .element(
        page.elementLocator(row).getByRole("button", {
          name: `Table 6 ${t("floor.needs_clearing")}`,
          exact: true,
        }),
      )
      .toBeInTheDocument();
  });
});
