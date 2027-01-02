import { setLocale } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it } from "vitest";
import { clockChangeWeek, rotaWeek } from "../testing/rota-fixture.js";
import {
  EVERYONE,
  attentionTargets,
  chosenShow,
  compareRoleCards,
  dayCounts,
  hasSlots,
  isClosed,
  matchesFor,
  openSlots,
  paintTarget,
  peopleInOrder,
  rolesShown,
  rotaModel,
  slotMinutes,
  summary,
  weekCounts,
  weekShiftCount,
} from "./rota-model.js";
import type { RotaWeek } from "../staffing-types.js";

describe("the Rota's Show choice", () => {
  it("shows the first area when the address names none or an unknown one", () => {
    const read = rotaWeek();
    for (const asked of [undefined, "", "station:gone"])
      expect(chosenShow(read, asked)).toEqual({
        kind: "area",
        area: { kind: "station", id: "kitchen" },
        key: "station:kitchen",
        name: "Kitchen",
      });
  });
  it("shows the named area, or Everyone", () => {
    const read = rotaWeek();
    expect(chosenShow(read, "department:restaurant")).toEqual({
      kind: "area",
      area: { kind: "department", id: "restaurant" },
      key: "department:restaurant",
      name: "Restaurant",
    });
    expect(chosenShow(read, EVERYONE)).toEqual({ kind: "everyone" });
    expect(EVERYONE).toBe("everyone");
  });
  it("shows Everyone whatever the address says when there is no active area", () => {
    const read = rotaWeek();
    read.areas = [];
    for (const asked of [undefined, "everyone", "station:kitchen"])
      expect(chosenShow(read, asked)).toEqual({ kind: "everyone" });
  });
});

describe("the matches a Show choice covers", () => {
  const withRestaurant = () => {
    const read = rotaWeek();
    const restaurant = { kind: "department" as const, id: "restaurant" };
    for (const day of read.days)
      day.areas.push({ area: restaurant, match: { slots: [], over: [day.businessDay] } });
    return read;
  };
  it("gives one area's matches for an area, and every area's for Everyone", () => {
    const read = withRestaurant();
    const kitchen = chosenShow(read, "station:kitchen");
    expect(matchesFor(read, kitchen)).toEqual(read.days.map((d) => d.areas[0]!.match));
    expect(matchesFor(read, chosenShow(read, "department:restaurant"))).toEqual(
      read.days.map((d) => d.areas[1]!.match),
    );
    expect(matchesFor(read, { kind: "everyone" })).toEqual(
      read.days.flatMap((d) => d.areas.map((a) => a.match)),
    );
  });
  it("gives one day's matches when asked for a day", () => {
    const read = withRestaurant();
    const day = read.days[4]!;
    expect(matchesFor(read, chosenShow(read, "station:kitchen"), day.businessDay)).toEqual([
      day.areas[0]!.match,
    ]);
    expect(matchesFor(read, { kind: "everyone" }, day.businessDay)).toEqual(
      day.areas.map((a) => a.match),
    );
    expect(matchesFor(read, { kind: "everyone" }, "2026-01-01")).toEqual([]);
  });
});

describe("the week's attention counts and their summary", () => {
  const kitchen = (read: RotaWeek) => chosenShow(read, "station:kitchen");
  const everyone = { kind: "everyone" } as const;
  const allFilled = () => {
    const read = rotaWeek();
    for (const day of read.days)
      for (const a of day.areas) {
        a.match.over = [];
        for (const s of a.match.slots)
          s.status = { kind: "filled", shiftId: "filled", outsideRole: false };
      }
    return read;
  };
  const noSlots = () => {
    const read = rotaWeek();
    for (const day of read.days)
      for (const a of day.areas) {
        a.match.over = [];
        a.match.slots = [];
      }
    return read;
  };
  it("counts the shown area's unfilled, partly uncovered and over, and every area's for Everyone", () => {
    const read = rotaWeek();
    read.days[2]!.areas.push({
      area: { kind: "department", id: "restaurant" },
      match: {
        slots: [
          {
            slot: { ...read.days[4]!.areas[0]!.match.slots[0]!.slot, key: "restaurant-empty" },
            status: { kind: "unfilled" },
          },
        ],
        over: [],
      },
    });
    expect(weekCounts(read, kitchen(read))).toEqual({ unfilled: 1, partly: 1, over: 1 });
    expect(weekCounts(read, everyone)).toEqual({ unfilled: 2, partly: 1, over: 1 });
  });
  it("gives the counts while any is above zero", () => {
    const read = rotaWeek();
    expect(summary(read, kitchen(read))).toBe("counts");
    const overOnly = allFilled();
    overOnly.days[3]!.areas[0]!.match.over = ["over"];
    expect(summary(overOnly, kitchen(overOnly))).toBe("counts");
  });
  it("says all slots are filled when the scope has a slot and no count", () => {
    const read = allFilled();
    expect(weekCounts(read, kitchen(read))).toEqual({ unfilled: 0, partly: 0, over: 0 });
    expect(summary(read, kitchen(read))).toBe("all_filled");
    expect(summary(read, everyone)).toBe("all_filled");
  });
  it("says there are no shifts yet for Everyone with no slot and no shift", () => {
    const read = noSlots();
    read.shifts = [];
    expect(summary(read, everyone)).toBe("no_shifts");
    expect(summary(read, kitchen(read))).toBe("nothing_to_fill");
  });
  it("counts only shifts whose own day is in the week", () => {
    const read = noSlots();
    read.shifts = read.shifts.filter((s) => s.shiftId === "unlinked");
    expect(read.shifts).toHaveLength(1);
    expect(weekShiftCount(read)).toBe(0);
    expect(summary(read, everyone)).toBe("no_shifts");
    expect(weekShiftCount(rotaWeek())).toBe(4);
  });
  it("says there is nothing to fill with no slot in scope", () => {
    const read = noSlots();
    expect(summary(read, kitchen(read))).toBe("nothing_to_fill");
    expect(summary(read, everyone)).toBe("nothing_to_fill");
  });
});

describe("the rota's model of one read", () => {
  const kitchen = (read: RotaWeek) => chosenShow(read, "station:kitchen");
  const everyone = { kind: "everyone" } as const;
  it("holds what the helpers give for the read and the Show", () => {
    const read = rotaWeek();
    read.days[2]!.areas.push({
      area: { kind: "department", id: "restaurant" },
      match: {
        slots: [
          {
            slot: { ...read.days[4]!.areas[0]!.match.slots[0]!.slot, key: "restaurant-empty" },
            status: { kind: "unfilled" },
          },
        ],
        over: [],
      },
    });
    for (const show of [kitchen(read), everyone, chosenShow(read, "department:restaurant")]) {
      const model = rotaModel(read, show);
      expect(model.counts).toEqual(weekCounts(read, show));
      expect(model.summary).toBe(summary(read, show));
      expect(model.hasSlots).toBe(hasSlots(read, show));
      expect(model.shiftCount).toBe(weekShiftCount(read));
      expect(model.roles).toEqual(show.kind === "area" ? rolesShown(read, show) : []);
      expect([...model.days]).toEqual(
        read.days.map((d) => [
          d.businessDay,
          {
            counts: dayCounts(read, show, d.businessDay),
            closed: isClosed(read, show, d.businessDay),
          },
        ]),
      );
    }
    expect(rotaModel(read, kitchen(read)).counts).not.toEqual(rotaModel(read, everyone).counts);
    expect(rotaModel(read, everyone).days.get(read.days[2]!.businessDay)!.counts.unfilled).toBe(1);
  });
  it("is worked out once per read and Show, and again for a new read", () => {
    const read = rotaWeek();
    const model = rotaModel(read, kitchen(read));
    expect(rotaModel(read, kitchen(read))).toBe(model);
    expect(rotaModel(read, everyone)).not.toBe(model);
    expect(rotaModel(read, everyone)).toBe(rotaModel(read, { kind: "everyone" }));
    expect(rotaModel(rotaWeek(), kitchen(read))).not.toBe(model);
  });
});

describe("what a count button steps to", () => {
  const kitchen = (read: RotaWeek) => chosenShow(read, "station:kitchen");
  const everyone = { kind: "everyone" } as const;
  const area = { kind: "station", id: "kitchen" };
  /** Unfilled slots on Tuesday (Head chef) and Friday: a Head chef slot at 12:00 and the fixture's
   *  Sous chef slot at 09:00, so on Friday the row order wins over the start time. */
  const twoRows = () => {
    const read = rotaWeek();
    const empty = read.days[4]!.areas[0]!.match.slots[0]!;
    read.days[1]!.areas[0]!.match.slots.push({
      slot: {
        ...empty.slot,
        key: "tue-head",
        businessDay: read.days[1]!.businessDay,
        staffRoleId: "head",
      },
      status: { kind: "unfilled" },
    });
    read.days[4]!.areas[0]!.match.slots.unshift({
      slot: { ...empty.slot, key: "fri-head", staffRoleId: "head", startsAt: "12:00", start: 360 },
      status: { kind: "unfilled" },
    });
    return read;
  };
  it("gives an area's unfilled slots by day, then row, then start time", () => {
    const read = twoRows();
    const [tue, fri] = [read.days[1]!.businessDay, read.days[4]!.businessDay];
    expect(attentionTargets(read, kitchen(read), "unfilled")).toEqual([
      { businessDay: tue, area, slotKey: "tue-head" },
      { businessDay: fri, area, slotKey: "fri-head" },
      { businessDay: fri, area, slotKey: "empty" },
    ]);
  });
  it("orders one row's slots by start time", () => {
    const read = rotaWeek();
    const empty = read.days[4]!.areas[0]!.match.slots[0]!;
    read.days[4]!.areas[0]!.match.slots.unshift({
      slot: { ...empty.slot, key: "late", startsAt: "12:00", start: 360 },
      status: { kind: "unfilled" },
    });
    expect(attentionTargets(read, kitchen(read), "unfilled").map((t) => t.slotKey)).toEqual([
      "empty",
      "late",
    ]);
  });
  it("puts a slot whose staff role is not listed after the listed rows", () => {
    const read = rotaWeek();
    const empty = read.days[4]!.areas[0]!.match.slots[0]!;
    read.days[4]!.areas[0]!.match.slots.unshift({
      slot: { ...empty.slot, key: "unlisted", staffRoleId: "gone", start: 0 },
      status: { kind: "unfilled" },
    });
    expect(attentionTargets(read, kitchen(read), "unfilled").map((t) => t.slotKey)).toEqual([
      "empty",
      "unlisted",
    ]);
  });
  it("gives a partly uncovered slot with its shift, and an over shift's card", () => {
    const read = rotaWeek();
    expect(attentionTargets(read, kitchen(read), "partly")).toEqual([
      { businessDay: read.days[1]!.businessDay, area, slotKey: "part", shiftId: "part" },
    ]);
    expect(attentionTargets(read, kitchen(read), "over")).toEqual([
      { businessDay: read.days[3]!.businessDay, area, shiftId: "over" },
    ]);
    expect(attentionTargets(read, chosenShow(read, "department:restaurant"), "over")).toEqual([]);
  });
  it("in Everyone, unfilled gives one day header per day with unfilled slots, and cards otherwise", () => {
    const read = twoRows();
    expect(attentionTargets(read, everyone, "unfilled")).toEqual([
      { businessDay: read.days[1]!.businessDay, header: true },
      { businessDay: read.days[4]!.businessDay, header: true },
    ]);
    expect(attentionTargets(read, everyone, "partly")).toEqual([
      { businessDay: read.days[1]!.businessDay, area, slotKey: "part", shiftId: "part" },
    ]);
    expect(attentionTargets(read, everyone, "over")).toEqual([
      { businessDay: read.days[3]!.businessDay, area, shiftId: "over" },
    ]);
  });
  it("in Everyone, orders one day's cards by the rows as drawn, in staff-role order", () => {
    const read = rotaWeek();
    const over = read.shifts.find((s) => s.shiftId === "over")!;
    read.shifts.push({ ...over, shiftId: "joan-over", personId: "joan" });
    read.days[3]!.areas[0]!.match.over.push("joan-over");
    expect(read.people.map((p) => p.personId).indexOf("laia")).toBeLessThan(
      read.people.map((p) => p.personId).indexOf("joan"),
    );
    expect(attentionTargets(read, everyone, "over").map((t) => t.shiftId)).toEqual([
      "joan-over",
      "over",
    ]);
  });
  it("counts one day's attention in scope", () => {
    const read = twoRows();
    expect(dayCounts(read, kitchen(read), read.days[1]!.businessDay)).toEqual({
      unfilled: 1,
      partly: 1,
      over: 0,
    });
    expect(dayCounts(read, kitchen(read), read.days[4]!.businessDay)).toEqual({
      unfilled: 2,
      partly: 0,
      over: 0,
    });
    expect(dayCounts(read, everyone, read.days[3]!.businessDay)).toEqual({
      unfilled: 0,
      partly: 0,
      over: 1,
    });
    expect(
      dayCounts(read, chosenShow(read, "department:restaurant"), read.days[4]!.businessDay),
    ).toEqual({ unfilled: 0, partly: 0, over: 0 });
  });
  it("calls a day closed only with no hours and no slot in scope", () => {
    const read = rotaWeek();
    const monday = read.days[0]!.businessDay;
    expect(read.days[0]!.hasHours).toBe(false);
    expect(isClosed(read, kitchen(read), monday)).toBe(true);
    expect(isClosed(read, everyone, monday)).toBe(true);
    expect(isClosed(read, everyone, "2026-01-01")).toBe(false);
    read.days[0]!.areas[0]!.match.slots = read.days[4]!.areas[0]!.match.slots;
    expect(isClosed(read, kitchen(read), monday)).toBe(false);
    expect(isClosed(read, everyone, monday)).toBe(false);
    expect(isClosed(read, chosenShow(read, "department:restaurant"), monday)).toBe(true);
    const open = rotaWeek();
    open.days[6]!.areas[0]!.match.slots = [];
    expect(open.days[6]!.hasHours).toBe(true);
    expect(isClosed(open, kitchen(open), open.days[6]!.businessDay)).toBe(false);
  });
});

describe("the staff role rows an area draws", () => {
  const kitchen = (read: RotaWeek) =>
    chosenShow(read, "station:kitchen") as ReturnType<typeof chosenShow> & { kind: "area" };
  it("drops a staff role with no slot and no shift that week, and keeps one with only an over shift", () => {
    const read = rotaWeek();
    read.staffRoles.push({
      id: "pastry",
      name: "Pastry chef",
      colour: "blue",
      worksIn: null,
      holderIds: [],
    });
    for (const day of read.days)
      for (const a of day.areas)
        a.match.slots = a.match.slots.filter((s) => s.slot.staffRoleId !== "sous");
    read.shifts = read.shifts.filter((s) => s.shiftId !== "part");
    expect(rolesShown(read, kitchen(read)).map((r) => r.id)).toEqual(["head", "sous"]);
    read.shifts = read.shifts.filter((s) => s.shiftId !== "over");
    for (const day of read.days) for (const a of day.areas) a.match.over = [];
    expect(rolesShown(read, kitchen(read)).map((r) => r.id)).toEqual(["head"]);
  });
  it("counts a shift only in its own area and week", () => {
    const read = rotaWeek();
    for (const day of read.days) for (const a of day.areas) a.match = { slots: [], over: [] };
    read.shifts = read.shifts.filter((s) => s.shiftId !== "part");
    read.shifts = read.shifts.map((s) =>
      s.shiftId === "over" ? { ...s, area: { kind: "department", id: "restaurant" } } : s,
    );
    read.shifts.push({
      ...read.shifts[0]!,
      shiftId: "early",
      staffRoleId: "sous",
      businessDay: "2026-11-29",
    });
    expect(rolesShown(read, kitchen(read)).map((r) => r.id)).toEqual(["head"]);
    expect(
      rolesShown(read, chosenShow(read, "department:restaurant") as ReturnType<typeof kitchen>).map(
        (r) => r.id,
      ),
    ).toEqual(["sous"]);
  });
});

describe("the people Everyone draws, in order", () => {
  it("groups people by their first role by name, then their own name, with no-role people last", () => {
    const read = rotaWeek();
    read.staffRoles.find(({ id }) => id === "head")!.name = "Waiter";
    read.staffRoles.find(({ id }) => id === "sous")!.name = "Baker";
    expect(peopleInOrder(read).map((p) => p.personId)).toEqual([
      "joan",
      "laia",
      "marc",
      "ana",
      "ibra",
    ]);
  });

  it("breaks a tie on name by person id, and orders no-role people the same way", () => {
    const read = rotaWeek();
    const ana = read.people[0]!;
    const ibra = read.people[4]!;
    read.people = [
      { ...ibra, personId: "z-none", name: "Ana" },
      { ...ana, personId: "b-ana" },
      ibra,
      { ...ana, personId: "a-ana" },
    ];
    expect(peopleInOrder(read).map((p) => p.personId)).toEqual([
      "a-ana",
      "b-ana",
      "z-none",
      "ibra",
    ]);
  });
  it("gives the same order whatever order the read lists people in", () => {
    const read = rotaWeek();
    const ana = read.people[0]!;
    const people = [
      { ...ana, personId: "c-ana" },
      { ...ana, personId: "a-ana" },
      { ...ana, personId: "b-ana" },
    ];
    for (const listed of [people, [...people].reverse()]) {
      read.people = listed;
      expect(peopleInOrder(read).map((p) => p.personId)).toEqual(["a-ana", "b-ana", "c-ana"]);
    }
  });
  it("counts a staff role the week does not list as no staff role", () => {
    const read = rotaWeek();
    read.people = read.people
      .filter((p) => p.personId === "ibra" || p.personId === "laia")
      .map((p) => (p.personId === "laia" ? { ...p, name: "Zoe", staffRoleIds: ["retired"] } : p));
    expect(peopleInOrder(read).map((p) => p.personId)).toEqual(["ibra", "laia"]);
  });
  it("uses alphabetical role order when a person's role ids arrive in reverse order", () => {
    const read = rotaWeek();
    read.people = read.people.filter((p) => p.personId === "marc" || p.personId === "laia");
    expect(peopleInOrder(read).map((p) => p.personId)).toEqual(["marc", "laia"]);
    expect(read.people.find((p) => p.personId === "marc")!.staffRoleIds[0]).toBe("sous");
  });
});

describe("the week's names in the screen's language", () => {
  afterEach(() => setLocale("en"));
  const named = (names: string[]) => {
    const read = rotaWeek();
    read.people = names.map((name) => ({ ...read.people[0]!, personId: name, name }));
    return read;
  };
  const names = (read: RotaWeek) => peopleInOrder(read).map((p) => p.name);
  const withRoles = () => {
    const read = rotaWeek();
    read.staffRoles.find(({ id }) => id === "head")!.name = "\u00d1aki's team";
    read.staffRoles.find(({ id }) => id === "sous")!.name = "Nuria's team";
    return read;
  };
  const roleNames = (roles: { name: string }[]) => roles.map(({ name }) => name);

  it("lists Nuria before \u00d1aki in Spanish and after in English", () => {
    const read = named(["\u00d1aki", "Nuria"]);
    setLocale("es");
    expect(names(read)).toEqual(["Nuria", "\u00d1aki"]);
    setLocale("en");
    expect(names(read)).toEqual(["\u00d1aki", "Nuria"]);
  });
  it("lists Runner 6 before Runner 12", () => {
    expect(names(named(["Runner 12", "Runner 6"]))).toEqual(["Runner 6", "Runner 12"]);
  });
  it("puts the cards of one time in the same order, after any with nobody on them", () => {
    setLocale("es");
    const cards = ["\u00d1aki", "Runner 12", "", "Runner 6", "Nuria"].map((name) => ({
      start: 180,
      end: 660,
      name,
    }));
    expect(cards.sort(compareRoleCards).map(({ name }) => name)).toEqual([
      "Nuria",
      "\u00d1aki",
      "Runner 6",
      "Runner 12",
      "",
    ]);
  });
  it("groups people by role in Spanish order", () => {
    setLocale("es");
    const read = withRoles();
    read.people = read.people.filter(({ name }) => name === "Ana" || name === "Joan");
    expect(names(read)).toEqual(["Joan", "Ana"]);
  });
  it("puts the roles in the new order when the language changes over the same week", () => {
    const read = withRoles();
    const shown = () => roleNames(rotaModel(read, { kind: "everyone" }, "role").roles);
    expect(shown()).toEqual(["\u00d1aki's team", "Nuria's team"]);
    setLocale("es");
    expect(shown()).toEqual(["Nuria's team", "\u00d1aki's team"]);
  });
});

describe("a day's open slots for a person", () => {
  it("puts the person's staff-role slots first, the rest in other, from every area, only unfilled ones, only that day", () => {
    const read = rotaWeek();
    const friday = read.days[4]!;
    const empty = friday.areas[0]!.match.slots[0]!;
    friday.areas[0]!.match.slots.push(
      {
        slot: { ...empty.slot, key: "head-open", staffRoleId: "head" },
        status: { kind: "unfilled" },
      },
      {
        slot: { ...empty.slot, key: "taken" },
        status: { kind: "filled", shiftId: "filled", outsideRole: false },
      },
    );
    const restaurant = read.areas[1]!.area;
    friday.areas.push({
      area: restaurant,
      match: {
        slots: [
          {
            slot: { ...empty.slot, key: "bar-open", area: restaurant },
            status: { kind: "unfilled" },
          },
        ],
        over: [],
      },
    });
    read.days[3]!.areas[0]!.match.slots.push({
      slot: { ...empty.slot, key: "thursday", businessDay: read.days[3]!.businessDay },
      status: { kind: "unfilled" },
    });
    const keys = (r: ReturnType<typeof openSlots>) => ({
      own: r.own.map((o) => [o.slot.key, o.areaName]),
      other: r.other.map((o) => [o.slot.key, o.areaName]),
    });
    expect(keys(openSlots(read, "laia", "2026-12-04"))).toEqual({
      own: [
        ["empty", "Kitchen"],
        ["bar-open", "Restaurant"],
      ],
      other: [["head-open", "Kitchen"]],
    });
    expect(keys(openSlots(read, "ana", "2026-12-04"))).toEqual({
      own: [["head-open", "Kitchen"]],
      other: [
        ["empty", "Kitchen"],
        ["bar-open", "Restaurant"],
      ],
    });
    expect(keys(openSlots(read, "ana", "2026-12-02"))).toEqual({ own: [], other: [] });
    expect(keys(openSlots(read, "gone", "2026-12-04")).own).toEqual([]);
    expect(keys(openSlots(read, "laia", "2027-01-01"))).toEqual({ own: [], other: [] });
  });
});

describe("whether a Show choice has slots this week", () => {
  it("is true when any day in scope has a slot, false for an area with none", () => {
    const read = rotaWeek();
    const kitchen = chosenShow(read, "station:kitchen");
    const restaurant = chosenShow(read, "department:restaurant");
    expect(hasSlots(read, kitchen)).toBe(true);
    expect(hasSlots(read, { kind: "everyone" })).toBe(true);
    expect(hasSlots(read, restaurant)).toBe(false);
    for (const day of read.days) for (const a of day.areas) a.match.slots = [];
    expect(hasSlots(read, kitchen)).toBe(false);
    expect(hasSlots(read, { kind: "everyone" })).toBe(false);
  });
});

describe("what the empty area's paint button opens", () => {
  const special = (n: number) => ({ id: `sd${n}`, name: `Special ${n}` });
  it("gives the season of the first day that is not a special day", () => {
    const read = rotaWeek();
    read.seasons.push({ id: "summer", name: "Summer" });
    read.days[0]!.specialDay = special(0);
    read.days[0]!.seasonId = "summer";
    read.days[1]!.seasonId = null;
    read.days[2]!.seasonId = "summer";
    expect(paintTarget(read)).toEqual({ painter: "season", id: "summer", name: "Summer" });
  });
  it("gives the first special day when every day is one", () => {
    const read = rotaWeek();
    read.days.forEach((d, n) => {
      d.specialDay = special(n);
    });
    expect(paintTarget(read)).toEqual({ painter: "special-day", id: "sd0", name: "Special 0" });
  });
  it("gives a given day's special day, or that day's season", () => {
    const read = rotaWeek();
    read.days[3]!.specialDay = special(3);
    expect(paintTarget(read, read.days[3]!.businessDay)).toEqual({
      painter: "special-day",
      id: "sd3",
      name: "Special 3",
    });
    expect(paintTarget(read, read.days[4]!.businessDay)).toEqual({
      painter: "season",
      id: "winter",
      name: "Winter",
    });
  });
  it("gives nothing with no season and no special day", () => {
    const read = rotaWeek();
    for (const d of read.days) d.seasonId = null;
    expect(paintTarget(read)).toBeNull();
  });
});

describe("how long a slot is", () => {
  it("is the elapsed time a shift filling it would last, across either clock change", () => {
    const plain = rotaWeek();
    expect(slotMinutes(plain, plain.days[4]!.areas[0]!.match.slots[0]!.slot)).toBe(480);
    const autumn = clockChangeWeek("autumn");
    expect(slotMinutes(autumn.week, autumn.slot)).toBe(540);
    const spring = clockChangeWeek("spring");
    expect(slotMinutes(spring.week, spring.slot)).toBe(420);
  });
  it("is the clock length when the clock never shows one of its times", () => {
    const { week, slot } = clockChangeWeek("spring");
    expect(slotMinutes(week, { ...slot, startsAt: "02:30", start: 1230 })).toBe(210);
  });
});

describe("layout and area are independent", () => {
  for (const scope of [EVERYONE, "station:kitchen"]) {
    it(`steps to days by person and to individual places by role in ${scope}`, () => {
      const week = rotaWeek();
      const show = chosenShow(week, scope);
      const businessDay = week.days[4]!.businessDay;
      expect(attentionTargets(week, show, "unfilled", "person")).toEqual([
        { businessDay, header: true },
      ]);
      expect(attentionTargets(week, show, "unfilled", "role")).toEqual([
        { businessDay, slotKey: "empty", area: week.areas[0]!.area },
      ]);
      const person = rotaModel(week, show, "person");
      const role = rotaModel(week, show, "role");
      expect(person.roles).toEqual([]);
      expect(role.roles.map((r) => r.id)).toEqual(["head", "sous"]);
      expect(person.days.get(businessDay)?.counts.unfilled).toBe(1);
      expect(role.days.get(businessDay)?.counts.unfilled).toBe(1);
    });
  }
});

it.each(["partly", "over"] as const)(
  "steps through %s by role even when the people stand in the opposite order",
  (kind) => {
    const week = rotaWeek();
    const day = week.days[1]!;
    const match = day.areas[0]!.match;
    const [head, sous] = match.slots;
    week.shifts.find((s) => s.shiftId === "filled")!.personId = "joan";
    week.shifts.find((s) => s.shiftId === "part")!.personId = "ana";
    if (kind === "over") {
      match.slots = [];
      match.over = ["part", "filled"];
    } else {
      head!.status = {
        kind: "partly_uncovered",
        shiftId: "filled",
        outsideRole: false,
        uncovered: [{ start: 180, end: 240 }],
      };
      match.slots = [sous!, head!];
    }
    const ids = (layout: "person" | "role") =>
      attentionTargets(week, { kind: "everyone" }, kind, layout)
        .filter((t) => t.businessDay === day.businessDay)
        .map((t) => t.shiftId);
    expect(ids("person")).toEqual(["part", "filled"]);
    expect(ids("role")).toEqual(["filled", "part"]);
  },
);

it("keeps the whole week for someone working in the area and includes holders of a needed role", () => {
  const read = rotaWeek();
  const area = read.areas[1]!.area;
  const ana = read.people.find((p) => p.personId === "ana")!;
  const shift = read.shifts[0]!;
  read.shifts.push({ ...shift, shiftId: "bar", area });
  read.shifts.push({
    ...shift,
    shiftId: "previous",
    personId: "ibra",
    businessDay: "2026-11-29",
    area,
  });
  const match = read.days[4]!.areas[0]!.match;
  read.days[4]!.areas.push({
    area,
    match: {
      over: [],
      slots: [{ ...match.slots[0]!, slot: { ...match.slots[0]!.slot, area, staffRoleId: "sous" } }],
    },
  });
  read.shifts = read.shifts.filter((s) => s.personId !== "joan");
  const people = peopleInOrder(read, chosenShow(read, "department:restaurant"));
  expect(people.map((p) => p.personId)).toEqual(["ana", "marc", "joan", "laia"]);
  expect(people[0]!.plannedMinutes).toBe(2280);
  expect(ana.staffRoleIds).toEqual(["head"]);
});

it("keeps all roles after the first shift without erasing its one area", () => {
  const read = rotaWeek();
  for (const d of read.days) d.areas = [];
  read.shifts = read.shifts.slice(0, 1);
  const model = rotaModel(read, { kind: "everyone" }, "role");
  expect(model.roles.map((r) => r.id)).toEqual(["head", "sous"]);
  expect([...model.roleAreas.get("head")!.keys()]).toEqual(["station:kitchen"]);
  expect(model.roleAreas.get("sous")!.size).toBe(0);
});

it("includes people needed only on closed days in the chosen area", () => {
  const read = rotaWeek();
  read.days[0]!.areas.push({
    area: read.areas[1]!.area,
    match: { slots: [], over: [], closedRoleIds: ["head"] },
  });
  expect(
    peopleInOrder(read, chosenShow(read, "department:restaurant")).map((p) => p.personId),
  ).toEqual(["ana", "marc"]);
});
