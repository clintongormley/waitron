import { it, expect } from "vitest";
import {
  arrangeRoom,
  type RoomTable,
  type RoomQuestion,
  type RoomBooking,
} from "./arrange-room.js";
function table(order: number, seats = 4): RoomTable {
  return {
    id: String(order),
    order,
    seats,
    lostPerSide: seats > 2 ? 1 : 0,
    zoneId: "hall",
    moveable: true,
    beside: { across: [], down: [] },
  };
}
const big = table(1, 8),
  small = table(2, 2);
function booking(id: string, party: number, ...held: string[]): RoomBooking {
  return { id, party, held, mayMove: true, layout: "day", from: 10, until: 20, zoneIds: null };
}
function ask(tables: RoomTable[], bookings: RoomBooking[], options: Partial<RoomQuestion> = {}) {
  return arrangeRoom({
    layouts: new Map([["day", { tables, units: [] }]]),
    bookings,
    busy: [],
    wanted: "new",
    steps: 100000,
    ...options,
  });
}
const five = booking("five", 5, "1"),
  eight = booking("new", 8),
  two = booking("new", 2);
const room = [big, table(2), table(3)];
it("moves five to two fours so eight can have the eight", () => {
  const answer = ask(room, [five, eight]);
  expect(answer).toEqual({
    complete: true,
    found: true,
    changes: new Map([
      ["five", ["2", "3"]],
      ["new", ["1"]],
    ]),
  });
  expect(ask(room, [eight, five])).toEqual(answer);
});
it("keeps a person's choice even when it costs the new party its place", () => {
  expect(ask(room, [{ ...five, mayMove: false }, eight])).toEqual({
    complete: true,
    found: false,
    changes: new Map(),
  });
});
it("leaves a clash and a party of twelve without tables alone", () => {
  const bookings = [five, booking("other", 3, "1"), booking("large", 12), two];
  expect(ask([big, small], bookings).changes).toEqual(new Map([["new", ["2"]]]));
});
it("leaves a couple at their two even when it comes later on the plan", () => {
  expect(ask([table(1, 2), small], [booking("old", 2, "2"), two]).changes).toEqual(
    new Map([["new", ["1"]]]),
  );
});
const couple = booking("old", 2, "1");
it("moves two off the eight when the two frees", () => {
  expect(ask([big, small], [couple], { wanted: null }).changes.get("old")).toEqual(["2"]);
});
it("gives a freed table first to the earliest waiting party even inside two hours", () => {
  const early = { ...booking("early", 2), mayMove: false, from: 9 };
  expect(ask([big, small], [two, couple, early], { wanted: null }).changes).toEqual(
    new Map([["early", ["2"]]]),
  );
});
it("uses the real tables across layouts and never splits or extends a unit", () => {
  const layouts = new Map([
    ["day", { tables: [big], units: [] }],
    [
      "night",
      {
        tables: [small, table(3), table(4)],
        units: [{ zoneId: "hall", order: 1, seats: 8, tableIds: ["1", "3"] }],
      },
    ],
  ]);
  const night = { ...eight, layout: "night" };
  expect(ask([], [couple, night], { layouts }).found).toBe(false);
  expect(
    ask([], [couple, { ...night, from: 20, until: 30 }], { layouts }).changes.get("new"),
  ).toEqual(["1", "3"]);
  expect(ask([], [{ ...night, party: 9 }], { layouts }).found).toBe(false);
});
it("moves a booking for a walk-in if it can and otherwise keeps the clash", () => {
  const options = { wanted: null, busy: [{ tableIds: ["1"], from: 8, until: 12 }] };
  expect(ask([big, small], [couple], options).changes.get("old")).toEqual(["2"]);
  expect(ask([big], [couple], options).changes.size).toBe(0);
});
it("keeps a booking when a type shrinks but checks the party on edits", () => {
  const four = booking("new", 4, "1");
  expect(ask([table(1, 2), bigForSix], [four], { wanted: null }).changes.size).toBe(0);
  expect(ask([table(1), bigForSix], [{ ...four, party: 6 }]).changes.get("new")).toEqual(["3"]);
  expect(ask([table(1)], [{ ...four, party: 6 }]).found).toBe(false);
});
const bigForSix = table(3, 6);
it("moves an automatic booking off a table kept only for staff on a coming day", () => {
  const removed = { tableIds: ["4"], zoneId: "hall", seats: 0, order: 0 };
  const visit = booking("visit", 2, "4");
  const options = {
    wanted: null,
    layouts: new Map([["day", { tables: [table(5)], units: [removed] }]]),
  };
  expect(ask([], [visit], options).changes.get("visit")).toEqual(["5"]);
  expect(ask([], [{ ...visit, mayMove: false }], options).changes.size).toBe(0);
});
it("releases a missing table and excludes a closed zone", () => {
  const garden = { ...small, zoneId: "garden" };
  expect(ask([garden], [couple], { wanted: null }).changes.get("old")).toEqual(["2"]);
  expect(
    ask([big, garden], [{ ...couple, zoneIds: ["garden"] }], { wanted: null }).changes.get("old"),
  ).toEqual(["2"]);
  expect(ask([garden], [{ ...two, zoneIds: [] }]).found).toBe(false);
});
it("improves separate groups but leaves unrelated bookings alone on a new request", () => {
  const later = { ...booking("later", 2, "1"), from: 20, until: 30 };
  expect(ask([big, small], [later, two]).changes).toEqual(new Map([["new", ["2"]]]));
  expect(ask([big, small], [later, couple], { wanted: null }).changes.size).toBe(2);
});
it.each([2, 20, 999])("bounds a large room with one step for %i guests", (party) => {
  const tables = Array.from({ length: 60 }, (_, i) => table(i, party === 999 ? 20 : 4));
  const bookings = Array.from({ length: 149 }, (_, i) => ({
    ...booking("b" + i, 2, String(i % 50)),
    from: Math.floor(i / 50) * 10,
    until: Math.floor(i / 50) * 10 + 10,
  }));
  const answer = ask(tables, [...bookings, booking("new", party)], { steps: 1 });
  expect(answer.found).toBe(party !== 999);
  if (party === 20)
    expect(answer.changes.get("new")).toEqual([
      "50",
      "51",
      "52",
      "53",
      "54",
      "55",
      "56",
      "57",
      "58",
    ]);
  if (party === 2) expect(answer.changes.get("new")).toEqual(["50"]);
  expect(answer.complete).toBe(false);
});
it("rules out 999 by capacity alone in a room of sixty fours", () => {
  const tables = Array.from({ length: 60 }, (_, i) => table(i));
  expect(ask(tables, [booking("new", 999)], { steps: 1 })).toEqual({
    changes: new Map(),
    found: false,
    complete: true,
  });
});
it("keeps a staff choice when the booking being edited may not move", () => {
  const fixed = { ...two, held: ["1"], mayMove: false };
  expect(ask([big, small], [fixed]).changes.size).toBe(0);
  expect(ask([big, small], [{ ...fixed, party: 9 }]).found).toBe(false);
});
it("keeps a chosen table in a closed zone but never assigns it again", () => {
  const fixed = { ...couple, zoneIds: [], mayMove: false };
  expect(ask([big, small], [fixed, two]).changes).toEqual(new Map([["new", ["2"]]]));
});
it("still considers a held join after its tables stop being moveable", () => {
  const tables = [table(1), table(2)].map((t) => ({ ...t, moveable: false }));
  const changed = booking("new", 6, "1", "2");
  expect(ask(tables, [changed])).toEqual({ found: true, changes: new Map(), complete: true });
});
it("keeps the first free join when the steps run out", () => {
  expect(ask([table(1), table(2), table(3)], [booking("new", 6)], { steps: 1 })).toEqual({
    changes: new Map([["new", ["1", "2"]]]),
    found: true,
    complete: false,
  });
});
it("does not mistake a new overlap after a time change for a clash between existing bookings", () => {
  const edited = booking("new", 8, "1");
  expect(ask(room, [five, edited]).changes).toEqual(new Map([["five", ["2", "3"]]]));
});
it("gives a walk-in's displaced booking the earliest choice of the free tables", () => {
  const busy = [{ from: 9, until: 20, tableIds: ["1", "2"] }];
  const second = { ...booking("next", 2, "2"), from: 11 };
  expect(ask([big, small, table(3)], [second, couple], { wanted: null, busy }).changes).toEqual(
    new Map([["old", ["3"]]]),
  );
});
it("reserves a person's table even inside a new unit and keeps the remaining part of a choice", () => {
  const layouts = new Map([
    [
      "day",
      { tables: [table(3)], units: [{ order: 1, seats: 6, tableIds: ["1", "2"], zoneId: "hall" }] },
    ],
  ]);
  const locked = { ...couple, mayMove: false };
  expect(ask([], [locked, booking("new", 6)], { layouts })).toEqual({
    found: false,
    complete: true,
    changes: new Map(),
  });
  expect(ask([], [locked], { wanted: null, layouts }).changes.size).toBe(0);
  expect(ask([big], [{ ...locked, held: ["1", "2"] }, two]).found).toBe(false);
});
it("keeps a missing staff table from opening an excluded area", () => {
  const missing = { ...couple, mayMove: false, zoneIds: ["hall"] };
  const garden = { ...small, zoneId: "garden" };
  for (const wanted of [null, "old"]) {
    expect(ask([garden], [missing], { wanted }).changes.get("old")).toEqual([]);
  }
});
it("does not clear a locked choice on a clash or when it is too small", () => {
  const locked = { ...two, mayMove: false, held: ["1"] };
  for (const bookings of [[locked, couple], [{ ...locked, party: 9 }]]) {
    expect(ask([big, small], bookings)).toEqual({
      changes: new Map(),
      found: false,
      complete: true,
    });
  }
});
it.each([2, 4])("reaches dinner after lunch couples on tables for %i", (seats) => {
  const tables = [big, ...Array.from({ length: 14 }, (_, i) => table(i + 2, seats))];
  const lunch = Array.from({ length: 8 }, (_, i) => booking("l" + i, 2, String(i + 2)));
  const dinner = { ...couple, from: 20, until: 30 };
  expect(
    ask(tables, [...lunch, dinner], { wanted: null, steps: 10000 }).changes.get("old"),
  ).toEqual(["2"]);
});
it("seats twenty in an empty room without enumerating every smaller size", () => {
  const tables = Array.from({ length: 60 }, (_, i) => table(i));
  expect(ask(tables, [booking("new", 20)], { steps: 10000 }).changes.get("new")).toHaveLength(9);
});
it.each([
  { lostPerSide: 0, moveable: true },
  { lostPerSide: 2, moveable: false },
])(
  "finds three large tables behind seventeen small ones that lose $lostPerSide a side, the first moveable: $moveable",
  ({ lostPerSide, moveable }) => {
    const small = Array.from({ length: 17 }, (_, i) => ({ ...table(i + 1, 2), lostPerSide }));
    const large = [{ ...table(18, 6), moveable }, table(19, 6), table(20, 6)];
    const answer = ask([...small, ...large], [booking("new", 14)], { steps: 100 });
    expect(answer.changes.get("new")).toEqual(["18", "19", "20"]);
  },
);
it("can move a displaced couple again to make room for a larger party", () => {
  const busy = [{ from: 9, until: 15, tableIds: ["1"] }];
  const six = table(2, 6),
    spare = table(3, 8);
  const newParty = { ...booking("new", 6), zoneIds: ["hall"] };
  const answer = ask([big, six, { ...spare, zoneId: "garden" }], [couple, newParty], { busy });
  expect(answer.changes).toEqual(
    new Map([
      ["new", ["2"]],
      ["old", ["3"]],
    ]),
  );
});
it("leaves two clashing couples together even when another table frees", () => {
  expect(
    ask([big, small], [couple, booking("second", 2, "1")], { wanted: null }).changes.size,
  ).toBe(0);
});
it.each([1, 2])("makes space at lunch with %i hall tables and eight garden bookings", (count) => {
  const garden = Array.from({ length: 9 }, (_, i) => ({ ...table(2 + i, 2), zoneId: "garden" }));
  const others = garden.slice(0, 8).map((t) => booking("garden" + t.id, 2, t.id));
  const request = { ...two, from: 11, zoneIds: ["hall"] };
  expect(
    ask(
      [table(1, 2), ...(count === 2 ? [table(11, 2)] : []), ...garden],
      [
        { ...couple, from: 9 },
        ...(count === 2 ? [{ ...booking("next", 2, "11"), from: 9 }] : []),
        ...others,
        request,
      ],
      { steps: 20000 },
    ).found,
  ).toBe(true);
});
it("finds the larger party's best place first on a short search", () => {
  const early = { ...couple, from: 8 };
  const answer = ask(
    [big, { ...table(2, 9), zoneId: "garden" }, table(3, 12)],
    [early, { ...eight, zoneIds: ["hall"] }],
    { steps: 4 },
  );
  expect(answer.found).toBe(true);
  expect(answer.changes).toEqual(
    new Map([
      ["old", ["2"]],
      ["new", ["1"]],
    ]),
  );
  expect(answer.complete).toBe(false);
});
it("keeps only the locked tables that remain in the layout", () => {
  const locked = { ...couple, mayMove: false, held: ["1", "2"] };
  expect(ask([big], [locked], { wanted: null }).changes.get("old")).toEqual(["1"]);
  expect(ask([table(3)], [locked], { wanted: null }).changes.get("old")).toEqual(["3"]);
});
it("keeps a locked choice inside two hours even if the party grows", () => {
  const locked = { ...booking("new", 6, "2"), mayMove: false };
  expect(ask([big, table(2)], [locked])).toEqual({
    changes: new Map(),
    found: false,
    complete: true,
  });
});

it("reaches dinner after a party at two joined tables at lunch", () => {
  const tables = [...Array.from({ length: 20 }, (_, i) => table(i + 1)), table(21, 2)];
  const lunch = booking("lunch", 6, "1", "2");
  const dinner = { ...couple, from: 20, until: 30 };
  expect(ask(tables, [lunch, dinner], { wanted: null, steps: 10000 }).changes.get("old")).toEqual([
    "21",
  ]);
});
it("keeps a locked party in place while improving the rest of the group", () => {
  const locked = { ...two, held: ["3"], mayMove: false };
  expect(ask([big, small, table(3)], [locked, couple]).changes).toEqual(new Map([["old", ["2"]]]));
});
it("does not claim the seats of a whole unit for a partial locked choice", () => {
  const layouts = new Map([
    ["day", { tables: [], units: [{ order: 1, seats: 6, tableIds: ["1", "2"], zoneId: "hall" }] }],
  ]);
  const locked = { ...two, held: ["1"], mayMove: false };
  expect(ask([], [locked], { layouts })).toEqual({
    changes: new Map(),
    found: false,
    complete: true,
  });
  expect(ask([], [{ ...locked, held: ["1", "2"] }], { layouts }).found).toBe(true);
});
