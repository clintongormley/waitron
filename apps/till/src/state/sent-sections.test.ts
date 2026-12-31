import { describe, expect, it } from "vitest";
import type {
  CurrentOrderGroup,
  CurrentOrderRow,
  CurrentOrders,
  TabLine,
} from "../api/kitchen-api.js";
import { sentRowPortionKey } from "./portion-groups.js";
import { type SentRow, sentSections } from "./sent-sections.js";
import { withRowRequestedAt } from "../../test/kitchen-stamps.js";
import { takenWine } from "../../test/taken-off-fixtures.js";

const at = (minute: number) => `2026-10-17T12:${String(minute).padStart(2, "0")}:00.000Z`;
function row(id: string, over: Partial<CurrentOrderRow> = {}): CurrentOrderRow {
  return withRowRequestedAt({
    lineId: id,
    workingOrderId: "bill-1",
    billStatus: "open",
    lineNo: 1,
    courseId: null,
    name: id,
    quantity: "1.000",
    netAmount: "3.00",
    unitPrecision: 0,
    servedQuantity: "0.000",
    servedAt: null,
    released: true,
    readyAt: null,
    firedAt: at(0),
    kitchen: null,
    note: null,
    extras: [],
    ...over,
  });
}
function group(
  id: string,
  state: "held" | "fired",
  rows: CurrentOrderRow[],
  position = 1,
  firedAt: string | null = state === "held" ? null : at(0),
): CurrentOrderGroup {
  return {
    id,
    position,
    displayNumber: position + 10,
    numberPartyId: "party-1",
    state,
    firedAt,
    remindAt: null,
    sentAt: at(0),
    sentBy: "Ana",
    rows,
  };
}
function current(
  groups: CurrentOrderGroup[] = [],
  ungrouped: CurrentOrderRow[] = [],
): CurrentOrders {
  return {
    revision: 4,
    hasGroups: groups.length > 0,
    nextDisplayNumber: 12,
    retainedCourses: [
      { id: "mains", name: "Mains", displayOrder: 2, fireNowZoneIds: [] },
      { id: "starters", name: "Starters", displayOrder: 1, fireNowZoneIds: [] },
    ],
    groups,
    ungrouped,
    reminder: null,
  };
}
function line(id: string, lineNo: number, over: Partial<TabLine> = {}): TabLine {
  return {
    customerName: "Customer name",
    id,
    lineNo,
    stationId: "grill",
    changesAfterSending: null,
    movable: true,
    name: "Burger",
    productId: "burger",
    parentProductId: null,
    parentLineNo: null,
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "3.00",
    servedAt: null,
    courseId: "mains",
    sentAt: at(0),
    firedAt: at(0),
    state: "queued",
    groupId: "g1",
    note: null,
    listId: null,
    menuItemId: "offer-burger",
    portion: true,
    ...over,
  };
}
const ids = (rows: readonly SentRow[]) => rows.map((each) => each.slices.map((s) => s.row.lineId));

describe("sentSections (till redesign PR 8a)", () => {
  it("places each fire group in firing order, the rows sent outside any group last", () => {
    const sections = sentSections(
      current(
        [group("g2", "fired", [row("b")], 2), group("g1", "fired", [row("a")], 1)],
        [row("c", { courseId: "mains", firedAt: at(9) }), row("d", { firedAt: at(4) })],
      ),
      "bill-1",
    );
    expect(sections.map((section) => section.group?.id ?? null)).toEqual(["g1", "g2", null]);
    expect(sections[2]).toMatchObject({
      companions: [],
      title: { courseIds: ["mains"], state: "fired", firedAt: at(4) },
    });
    expect(ids(sections[2]!.rows)).toEqual([["d"], ["c"]]);
  });

  it("leaves out groups and rows of other bills, and gives no ungrouped section without rows", () => {
    const sections = sentSections(
      current([group("g1", "fired", [row("a", { workingOrderId: "bill-2" })])], []),
      "bill-1",
    );
    expect(sections).toEqual([]);
  });

  it("puts ready rows first, then the rest by firing time, then served and cancelled rows", () => {
    const [section] = sentSections(
      current([
        group("g1", "fired", [
          row("served", { lineNo: 1, servedQuantity: "1.000", servedAt: at(8) }),
          row("late", { lineNo: 2, firedAt: at(6) }),
          row("ready", { lineNo: 3, readyAt: at(5) }),
          row("early", { lineNo: 4, firedAt: at(1) }),
          row("cancelled", { lineNo: 5, cancelledQuantity: "1.000" }),
        ]),
      ]),
      "bill-1",
    );
    expect(ids(section!.rows)).toEqual([["ready"], ["early"], ["late"], ["served"], ["cancelled"]]);
    expect(section!.rows.map((each) => each.state)).toEqual([
      "ready",
      "fired",
      "fired",
      "served",
      "cancelled_charged",
    ]);
  });

  it.each([null, at(8)])(
    "keeps the burger before water from the same round when the pass fire time is %s",
    (firedAt) => {
      const [section] = sentSections(
        current(
          [],
          [
            row("burger", { lineNo: 1, requestedAt: at(2), firedAt }),
            row("water", { lineNo: 2, firedAt: at(2) }),
          ],
        ),
        "bill-1",
      );
      expect(ids(section!.rows)).toEqual([["burger"], ["water"]]);
    },
  );

  it("breaks equal ready and firing times and waiting ties by bill line number", () => {
    const [section] = sentSections(
      current([
        group("g1", "fired", [
          row("z-done", { lineNo: 1, servedQuantity: "1.000", servedAt: at(9) }),
          row("y-done", { lineNo: 2, servedQuantity: "1.000", servedAt: at(9) }),
          row("b-same", { lineNo: 3, firedAt: at(2) }),
          row("a-same", { lineNo: 4, firedAt: at(2) }),
          row("ready-late", { lineNo: 5, readyAt: at(7) }),
          row("ready-early", { lineNo: 6, readyAt: at(3) }),
          row("ready-also", { lineNo: 7, readyAt: at(3) }),
          row("z-waiting", { lineNo: 8, requestedAt: at(2), firedAt: null }),
          row("a-waiting", { lineNo: 9, requestedAt: at(2), firedAt: null }),
        ]),
      ]),
      "bill-1",
    );
    expect(ids(section!.rows).flat()).toEqual([
      "ready-early",
      "ready-also",
      "ready-late",
      "b-same",
      "a-same",
      "z-waiting",
      "a-waiting",
      "z-done",
      "y-done",
    ]);
  });

  it("lists a held group's rows in line order, whatever their line ids", () => {
    const [section] = sentSections(
      current([
        group("held", "held", [
          row("z-first", { lineNo: 1, released: false, firedAt: null }),
          row("a-second", { lineNo: 2, released: false, firedAt: null }),
        ]),
      ]),
      "bill-1",
    );
    expect(ids(section!.rows).flat()).toEqual(["z-first", "a-second"]);
  });

  it("lists a held group's rows as the read lists them, even when line numbers disagree", () => {
    const [section] = sentSections(
      current([
        group("held", "held", [
          row("z-steak", { lineNo: 3, released: false, firedAt: null }),
          row("a-steak-part", { lineNo: 6, released: false, firedAt: null }),
          row("m-fish", { lineNo: 4, released: false, firedAt: null }),
        ]),
      ]),
      "bill-1",
    );
    expect(ids(section!.rows).flat()).toEqual(["z-steak", "a-steak-part", "m-fish"]);
  });

  it("orders a held group mixing held and released dishes the same way whatever order they come in", () => {
    const rows = [
      row("z-held", { lineNo: 1, released: false, firedAt: null }),
      row("m-fired", { lineNo: 2, firedAt: at(3) }),
      row("a-held", { lineNo: 3, released: false, firedAt: null }),
      row("q-unfired", { lineNo: 4, firedAt: null }),
      row("r-ready", { lineNo: 5, readyAt: at(5) }),
      row("s-served", { lineNo: 6, servedQuantity: "1.000", servedAt: at(6) }),
    ];
    const heldOrder = (list: CurrentOrderRow[]) =>
      list.filter((each) => !each.released).map((each) => each.lineId);
    const permutations = (list: CurrentOrderRow[]): CurrentOrderRow[][] =>
      list.length <= 1
        ? [list]
        : list.flatMap((first, index) =>
            permutations([...list.slice(0, index), ...list.slice(index + 1)]).map((rest) => [
              first,
              ...rest,
            ]),
          );
    for (const order of permutations(rows)) {
      const [section] = sentSections(current([group("held", "held", order)]), "bill-1");
      const [first, second] = heldOrder(order);
      expect(ids(section!.rows).flat()).toEqual([
        "r-ready",
        "m-fired",
        "q-unfired",
        first,
        second,
        "s-served",
      ]);
    }
  });

  it("orders groups at one position by id, and sorts a course it does not know first", () => {
    const sections = sentSections(
      current([
        group("gb", "fired", [row("b", { courseId: "mains" })], 1),
        group("ga", "fired", [row("a", { courseId: "mains" }), row("c", { courseId: "gone" })], 1),
      ]),
      "bill-1",
    );
    expect(sections.map((section) => section.group!.id)).toEqual(["ga", "gb"]);
    expect(sections[0]!.title.courseIds).toEqual(["gone", "mains"]);
  });

  it("gives the ungrouped section no firing time when none of its rows has one", () => {
    const [section] = sentSections(
      current([], [row("a", { firedAt: null, requestedAt: at(2) })]),
      "bill-1",
    );
    expect(section!.title).toEqual({ courseIds: [], state: "at_the_pass", firedAt: null });
  });

  it("keeps a held group with another bill's dish, which fires with it, as a held section", () => {
    const other = row("theirs", { workingOrderId: "bill-2", courseId: "mains", released: false });
    const sections = sentSections(
      current([
        group("held", "held", [row("mine", { courseId: "starters", released: false }), other]),
      ]),
      "bill-1",
    );
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({
      companions: [other],
      title: { courseIds: ["starters", "mains"], state: "held", firedAt: null },
    });
    expect(sections[0]!.rows.map((each) => each.state)).toEqual(["held"]);
  });

  it("keeps a held group held, with its companion, when this bill's only dish in it was released", () => {
    const other = row("theirs", { workingOrderId: "bill-2", released: false });
    const [section] = sentSections(
      current([group("held", "held", [row("mine", { courseId: "mains" }), other])]),
      "bill-1",
    );
    expect(section).toMatchObject({ companions: [other], title: { state: "held" } });
    expect(section!.rows.map((each) => [each.id, each.state])).toEqual([["false:mine", "fired"]]);
  });

  it("names another bill's dish a companion only while some of it waits for Fire", () => {
    const other = { workingOrderId: "bill-2", released: false };
    const [section] = sentSections(
      current([
        group("held", "held", [
          row("mine", { released: false }),
          row("released", { workingOrderId: "bill-2" }),
          row("served", { ...other, servedQuantity: "1.000", servedAt: at(1) }),
          row("gone", { ...other, cancelledQuantity: "1.000" }),
          row("waits", { ...other, quantity: "2.000", cancelledQuantity: "1.000" }),
        ]),
      ]),
      "bill-1",
    );
    expect(section!.companions.map((each) => each.lineId)).toEqual(["waits"]);
  });

  it("gives no held section when nothing is held", () => {
    const sections = sentSections(
      current([group("g1", "fired", [row("a")]), group("g2", "held", [row("b")], 2)]),
      "bill-1",
    );
    expect(sections.map((section) => section.title.state === "held")).toEqual([false, false]);
  });

  it("heads a section Fired from its group's firing time", () => {
    const [section] = sentSections(
      current([group("g1", "fired", [row("a", { courseId: "mains" })], 1, at(48))]),
      "bill-1",
    );
    expect(section!.title).toEqual({ courseIds: ["mains"], state: "fired", firedAt: at(48) });
  });

  it("heads a section At the pass when every row with something left waits there", () => {
    const waiting = { firedAt: null, requestedAt: at(2) };
    const [section] = sentSections(
      current([
        group("g1", "fired", [
          row("a", { lineNo: 1, ...waiting }),
          row("b", { lineNo: 2, ...waiting }),
          row("c", { lineNo: 3, servedQuantity: "1.000", servedAt: at(3) }),
        ]),
      ]),
      "bill-1",
    );
    expect(section!.title.state).toBe("at_the_pass");
    expect(section!.rows.map((each) => each.state)).toEqual([
      "at_the_pass",
      "at_the_pass",
      "served",
    ]);
  });

  it("heads a mixed section Fired, its waiting row saying At the pass", () => {
    const [section] = sentSections(
      current([
        group("g1", "fired", [
          row("a", { lineNo: 1, firedAt: null, requestedAt: at(2) }),
          row("b", { lineNo: 2 }),
        ]),
      ]),
      "bill-1",
    );
    expect(section!.title.state).toBe("fired");
    expect(
      Object.fromEntries(section!.rows.map((each) => [each.slices[0]!.row.lineId, each.state])),
    ).toEqual({ a: "at_the_pass", b: "fired" });
  });

  it("heads a wholly served section Fired", () => {
    const [section] = sentSections(
      current([group("g1", "fired", [row("a", { servedQuantity: "1.000", servedAt: at(3) })])]),
      "bill-1",
    );
    expect(section!.title.state).toBe("fired");
  });

  it.each([
    ["held", null, null],
    ["fired", "fired", at(0)],
  ] as const)(
    "gives a %s group whose only dish was taken off the state %s",
    (state, title, firedAt) => {
      const gone = { courseId: "mains", netAmount: "0.00", cancelledQuantity: "1.000" };
      const [section] = sentSections(
        current([group("g1", state, [row("paella", gone)])]),
        "bill-1",
        undefined,
        undefined,
        [{ ...takenWine, lineIds: ["paella"] }],
      );
      expect(section!.rows).toEqual([]);
      expect(section!.title).toEqual({ courseIds: ["mains"], state: title, firedAt });
    },
  );

  it.each([
    ["held, its dish cancelled with the charge kept", "held", {}, null, null],
    ["held, its set-menu dish cancelled", "held", { netAmount: "0.00" }, null, null],
    [
      "held, its cancelled dish made here and sent at once",
      "held",
      { sentAt: at(0) },
      "fired",
      null,
    ],
    ["fired, its dish cancelled with the charge kept", "fired", { sentAt: at(0) }, "fired", at(0)],
  ] as const)("heads a group %s, as fired only if it was", (_name, state, over, title, firedAt) => {
    const cancelled = row("paella", {
      courseId: "mains",
      cancelledQuantity: "1.000",
      released: false,
      firedAt: null,
      ...over,
    });
    const [section] = sentSections(
      current([group("g1", state, [cancelled])]),
      "bill-1",
      undefined,
      new Set(["paella"]),
    );
    expect(section!.rows.map((each) => each.state)).toEqual(["cancelled_charged"]);
    expect(section!.title).toEqual({ courseIds: ["mains"], state: title, firedAt });
  });

  it("keeps a held group fired beside its cancelled dish while another, made here, was sent", () => {
    const [section] = sentSections(
      current([
        group("g1", "held", [
          row("paella", { cancelledQuantity: "1.000", released: false, firedAt: null }),
          row("water", { lineNo: 2, sentAt: at(0) }),
        ]),
      ]),
      "bill-1",
    );
    expect(section!.rows.map((each) => each.state)).toEqual(["fired", "cancelled_charged"]);
    expect(section!.title.state).toBe("fired");
  });

  it("separates the served and unserved quantities of one line without losing a cent", () => {
    const [section] = sentSections(
      current([
        group("g1", "fired", [
          row("a", { quantity: "5.000", servedQuantity: "3.000", netAmount: "10.03" }),
        ]),
      ]),
      "bill-1",
    );
    expect(section!.rows).toMatchObject([
      { quantity: "2", served: "0", amount: "4.01", state: "fired" },
      { quantity: "3", served: "3", amount: "6.02", state: "served" },
    ]);
    expect(section!.rows[0]!.left.map((s) => [s.row.lineId, s.quantity])).toEqual([["a", "2"]]);
    expect(section!.rows[1]!.left).toEqual([]);
  });

  it("separates the served portion from identical lines and still groups the two left", () => {
    const served = { servedQuantity: "1.000", servedAt: at(7), readyAt: at(5) };
    const rows = [
      row("b2", { lineNo: 2, courseId: "mains", ...served }),
      row("b1", { lineNo: 1, courseId: "mains" }),
      row("b3", { lineNo: 3, courseId: "mains" }),
    ];
    const lines = [
      line("b1", 1),
      line("b2", 2, { servedAt: at(7), state: "ready", movable: false }),
      line("b3", 3),
    ];
    const [section] = sentSections(current([group("g1", "fired", rows)]), "bill-1", (slice) =>
      sentRowPortionKey(slice, lines),
    );
    expect(section!.rows).toMatchObject([
      { quantity: "2", served: "0", amount: "6.00", state: "fired" },
      { quantity: "1", served: "1", amount: "3.00", state: "served" },
    ]);
    expect(ids(section!.rows)).toEqual([["b1", "b3"], ["b2"]]);
    expect(section!.rows[0]!.left.map((s) => s.row.lineId)).toEqual(["b1", "b3"]);
  });

  it("keeps identical unserved portions apart by readiness, with served twins beside the first row", () => {
    const rows = [
      row("b1", { lineNo: 1, courseId: "mains" }),
      row("b2", { lineNo: 2, courseId: "mains", readyAt: at(5) }),
      row("b3", { lineNo: 3, courseId: "mains", servedQuantity: "1.000", servedAt: at(7) }),
      row("b4", { lineNo: 4, courseId: "mains", servedQuantity: "1.000", servedAt: at(8) }),
    ];
    const lines = [
      line("b1", 1),
      line("b2", 2, { state: "ready" }),
      line("b3", 3, { servedAt: at(7), movable: false }),
      line("b4", 4, { servedAt: at(8), movable: false }),
    ];
    const [section] = sentSections(current([group("g1", "fired", rows)]), "bill-1", (slice) =>
      sentRowPortionKey(slice, lines),
    );
    expect(ids(section!.rows)).toEqual([["b2"], ["b3", "b4"], ["b1"]]);
    expect(section!.rows.map((each) => [each.state, each.served, each.quantity])).toEqual([
      ["ready", "0", "1"],
      ["served", "2", "2"],
      ["fired", "0", "1"],
    ]);
  });

  it("joins identical served portions with no unserved twin into one served row", () => {
    const served = { courseId: "mains", servedQuantity: "1.000", servedAt: at(7) };
    const lines = [line("b1", 1, { servedAt: at(7) }), line("b2", 2, { servedAt: at(7) })];
    const [section] = sentSections(
      current([
        group("g1", "fired", [
          row("b1", { lineNo: 1, ...served }),
          row("b2", { lineNo: 2, ...served }),
        ]),
      ]),
      "bill-1",
      (slice) => sentRowPortionKey(slice, lines),
    );
    expect(section!.rows.map((each) => [each.state, each.served, each.quantity])).toEqual([
      ["served", "2", "2"],
    ]);
  });

  it("keeps a cancelled, charged part as its own row beside the rest of its line", () => {
    const [section] = sentSections(
      current([
        group("g1", "fired", [
          row("a", {
            quantity: "3.000",
            cancelledQuantity: "1.000",
            servedQuantity: "1.000",
            netAmount: "9.00",
          }),
        ]),
      ]),
      "bill-1",
    );
    expect(
      section!.rows.map((each) => [each.state, each.quantity, each.served, each.amount]),
    ).toEqual([
      ["fired", "1", "0", "3.00"],
      ["served", "1", "1", "3.00"],
      ["cancelled_charged", "1", "0", "3.00"],
    ]);
  });

  it("prices a row as the sum of its slices", () => {
    const lines = [line("b1", 1), line("b2", 2)];
    const [section] = sentSections(
      current(
        [],
        [
          row("b1", { lineNo: 1, courseId: "mains" }),
          row("b2", { lineNo: 2, courseId: "mains", netAmount: "3.00" }),
        ],
      ),
      "bill-1",
      (slice) => sentRowPortionKey(slice, lines),
    );
    expect(section!.rows.map((each) => each.amount)).toEqual(["6.00"]);
  });

  it("draws a held row's portions as held, and nothing served", () => {
    const [section] = sentSections(
      current([group("held", "held", [row("a", { quantity: "2.000", released: false })])]),
      "bill-1",
    );
    expect(section!.rows).toEqual([
      expect.objectContaining({ state: "held", quantity: "2", served: "0" }),
    ]);
  });
});
