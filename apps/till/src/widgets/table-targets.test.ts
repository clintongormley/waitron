import { render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { cdp } from "vitest/browser";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { partyScope, tableTarget } from "./table-targets.js";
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

describe("partyScope", () => {
  it("names a seated party with no name by the tables the floor lists for it", () => {
    const unnamed = { ...luis, name: null, displayName: "Table 7", tableIds: ["t7", "t-gone"] };

    expect(partyScope(unnamed, [{ ...tables[0]!, party: unnamed }, tables[2]!])).toBe("Table 7");
  });

  it("names a party exactly as typed when its name spells the tables' slot", () => {
    const typed = { ...luis, name: "Ana {tables} $&" };

    expect(partyScope(typed, [{ ...tables[0]!, party: typed }])).toBe("Ana {tables} $& (Table 7)");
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
    ["needs_moving", tableRow("t5", "Table 5", { today })],
  ] as const;
  const hosts: HTMLElement[] = [];
  afterEach(() => hosts.splice(0).forEach((host) => host.remove()));

  async function drawn(table: TableState) {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const picked: string[] = [];
    render(
      tableTarget(table, undefined, (each) => picked.push(each.id)),
      host,
    );
    const row = host.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
      `wt-choice-tile[data-target="${table.id}"]`,
    )!;
    await row.updateComplete;
    return { host, row, picked };
  }

  async function buttonNames(): Promise<(string | undefined)[]> {
    const session = cdp();
    const frames = (await session.send("Page.getFrameTree" as never)) as {
      frameTree: { childFrames: { frame: { id: string } }[] };
    };
    const tree = (await session.send(
      "Accessibility.getFullAXTree" as never,
      { frameId: frames.frameTree.childFrames[0]!.frame.id } as never,
    )) as { nodes: { role?: { value: string }; name?: { value: string } }[] };
    return tree.nodes
      .filter((node) => node.role?.value === "button")
      .map((node) => node.name?.value);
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

  it("names a blocked tile to a screen reader by its table, then its state, kept apart", async () => {
    await drawn(tableRow("t6", "Table 6", { condition: "needs_clearing" }));

    expect(await buttonNames()).toEqual([`Table 6 ${t("floor.needs_clearing")}`]);
  });
});
