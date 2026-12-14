import { afterEach, describe, expect, it } from "vitest";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { draftLayout } from "./draft-layout.js";
import type { Place } from "./draft-place.js";
import {
  fireGroupNames,
  goneGroupsText,
  joinedGroupNames,
  type HeldGroupLabel,
} from "./fire-group-name.js";
import type { OrderLine } from "./working-order.js";

type Held = HeldGroupLabel & { displayNumber: number };

const courses: TillCourse[] = [
  { id: "starters", name: "Starters", displayOrder: 1, fireNowZoneIds: [] },
  { id: "mains", name: "Mains", displayOrder: 2, fireNowZoneIds: [] },
  { id: "desserts", name: "Desserts", displayOrder: 3, fireNowZoneIds: [] },
];

const line = (courseId: string | null, place: Place, quantity = "1"): OrderLine => {
  const product: TillProduct = {
    id: `p-${courseId}-${quantity}`,
    name: `Dish ${courseId}`,
    courseId,
    unitPrice: "2.00",
    pricingUnit: "each",
    category: null,
    allergens: null,
  };
  return { product, quantity, place };
};

function names(lines: OrderLine[], held: Held[] = [], tillCourses = courses) {
  const groups = draftLayout({
    lines,
    courses: tillCourses,
    groups: held.map((group, position) => ({
      id: group.id,
      state: "held" as const,
      position,
      displayNumber: group.displayNumber,
    })),
    locale: currentLocale(),
  });
  return fireGroupNames(groups, lines, joinedGroupNames(held, tillCourses));
}

const heldGroup = (id: string, displayNumber: number, ...courseIds: string[]): Held => ({
  id,
  displayNumber,
  courseIds,
});
const join = (groupId: string): Place => ({ kind: "join", groupId });

const fire: Place = { kind: "fire" };
const later = (slot: number): Place => ({ kind: "new", slot });

const before = currentLocale();
afterEach(() => {
  setLocale(before);
});

describe("fireGroupNames", () => {
  it("names a one-course group by its course, with sends now for fire and held for a new course", () => {
    expect(names([line("starters", fire), line("mains", later(1))])).toEqual([
      { name: "Starters", mark: "now", markLabel: "sends now" },
      { name: "Mains", mark: "held", markLabel: "held · fire later" },
    ]);
  });

  it("names a mixed group by its biggest course, then the others in course order", () => {
    const lines = [line("desserts", fire), line("mains", fire, "2"), line("starters", fire)];
    expect(names(lines).map((group) => group.name)).toEqual(["Mains + Starters + Desserts"]);
  });

  it("gives a tie to the earlier course", () => {
    expect(names([line("mains", fire), line("starters", fire)])[0]!.name).toBe("Starters + Mains");
  });

  it.each([
    ["en-GB", "No course + Mains"],
    ["gl-ES", "Sen quenda de pratos + Mains"],
  ])("names dishes with no course in %s", (locale, label) => {
    setLocale(locale);
    expect(names([line(null, fire, "2"), line("mains", fire)])[0]!.name).toBe(label);
  });

  it("gives a tie between No course and a course to the course", () => {
    expect(names([line(null, fire), line("mains", fire)])[0]!.name).toBe("Mains + No course");
  });

  it("numbers headings that read the same by their place in firing order", () => {
    const lines = [line("mains", later(2)), line("mains", later(1)), line("starters", fire)];
    expect(names(lines).map((group) => group.name)).toEqual(["Starters", "Mains · 1", "Mains · 2"]);
  });

  it("skips a number whose heading another heading already reads", () => {
    const tillCourses = [...courses, { ...courses[1]!, id: "mains-one", name: "Mains · 1" }];
    const lines = [line("mains", later(1)), line("mains", later(2)), line("mains-one", later(3))];
    expect(names(lines, [], tillCourses).map((group) => group.name)).toEqual([
      "Mains · 2",
      "Mains · 3",
      "Mains · 1",
    ]);
  });

  it("names a joined group by its courses in course order, as its sent heading does", () => {
    const held = [heldGroup("g-7", 7, "desserts", "starters")];
    expect(names([line("mains", join("g-7"))], held)).toEqual([
      { name: "Mains · Joins Starters, Desserts", mark: "held", markLabel: "held · fire later" },
    ]);
  });

  it.each([
    { dishes: ["mains"], joined: ["mains"], name: "Mains" },
    { dishes: ["mains", "starters"], joined: ["mains", "starters"], name: "Starters + Mains" },
    { dishes: ["mains"], joined: ["mains", "desserts"], name: "Mains · Joins Mains, Desserts" },
    { dishes: ["mains", "starters"], joined: ["mains"], name: "Starters + Mains · Joins Mains" },
  ])("$dishes joining $joined reads $name", ({ dishes, joined, name }) => {
    const lines = dishes.map((course) => line(course, join("g-7")));
    expect(names(lines, [heldGroup("g-7", 7, ...joined)])[0]!.name).toBe(name);
  });

  it("numbers held groups of the same courses by their place in firing order", () => {
    const held = [heldGroup("a", 4, "mains"), heldGroup("b", 5), heldGroup("c", 6, "mains")];
    expect(names([line("starters", join("c"))], held)[0]!.name).toBe("Starters · Joins Mains · 2");
    expect(names([line("mains", join("c"))], held)[0]!.name).toBe("Mains · 2");
    expect([...joinedGroupNames(held, courses)].map(([id, { name }]) => [id, name])).toEqual([
      ["a", "Joins Mains · 1"],
      ["b", "Joins Group 5"],
      ["c", "Joins Mains · 2"],
    ]);
  });

  it.each([
    { held: [["mains"], ["mains"]], dishes: ["mains"], read: ["Mains · 3", "Mains · 4"] },
    { held: [["mains"]], dishes: ["mains"], read: ["Mains · 2", "Mains · 3"] },
    {
      held: [
        ["starters", "mains"],
        ["starters", "mains"],
      ],
      dishes: ["starters", "mains"],
      read: ["Starters + Mains · 3", "Starters + Mains · 4"],
    },
    {
      held: [["starters", "mains"]],
      dishes: ["starters", "mains"],
      read: ["Starters + Mains · 2", "Starters + Mains · 3"],
    },
  ])("two new groups of $dishes beside held $held read $read", ({ held, dishes, read }) => {
    const groups = held.map((courseIds, at) => heldGroup(`g-${at}`, at + 4, ...courseIds));
    const lines = [1, 2].flatMap((slot) => dishes.map((course) => line(course, later(slot))));
    expect(names(lines, groups).map(({ name }) => name)).toEqual(read);
  });

  it("numbers new groups after the held ones when a dish goes back to a held one", () => {
    const held = [heldGroup("a", 4, "mains"), heldGroup("b", 5, "mains")];
    const lines = [line("mains", join("b")), line("mains", later(1)), line("mains", later(2))];
    expect(names(lines, held).map(({ name }) => name)).toEqual([
      "Mains · 2",
      "Mains · 3",
      "Mains · 4",
    ]);
  });

  it.each([
    { held: ["mains"], dishes: ["mains"], read: ["Mains", "Mains · 2"] },
    {
      held: ["starters", "mains"],
      dishes: ["starters", "mains"],
      read: ["Starters + Mains", "Starters + Mains · 2"],
    },
  ])(
    "gives $dishes going back to the only held $held no number beside a new group alike",
    ({ held, dishes, read }) => {
      const lines = [join("a"), later(1)].flatMap((at) => dishes.map((course) => line(course, at)));
      expect(names(lines, [heldGroup("a", 4, ...held)]).map(({ name }) => name)).toEqual(read);
    },
  );

  it("leaves out a course it does not know, and keeps the number when it knows none", () => {
    const dish = [line("mains", join("g-7"))];
    expect(names(dish, [heldGroup("g-7", 7, "gone", "desserts")])[0]!.name).toBe(
      "Mains · Joins Desserts",
    );
    expect(names(dish, [heldGroup("g-7", 7, "gone")])[0]!.name).toBe("Mains · Joins Group 7");
  });

  it("keeps a join to a group no longer held on the number its place knows", () => {
    expect(names([line("mains", join("gone"))])[0]!.name).toBe("Mains · Joins Group ?");
  });

  it("keeps a joined group of no course on its number, with its table, held", () => {
    const held = [{ ...heldGroup("g-7", 7), numberPartyLabel: "Table 4" }];
    expect(names([line("mains", { kind: "join", groupId: "g-7" })], held)).toEqual([
      { name: "Mains · Joins Group 7 · Table 4", mark: "held", markLabel: "held · fire later" },
    ]);
  });

  it("reads in Spanish", () => {
    setLocale("es");
    const spanish = [
      { ...courses[0]!, name: "Entrantes" },
      { ...courses[1]!, name: "Principales" },
    ];
    const lines = [line("mains", fire, "2"), line("starters", fire), line(null, later(1))];
    expect(names(lines, [], spanish)).toEqual([
      { name: "Principales + Entrantes", mark: "now", markLabel: es["table.group_sends_now"] },
      { name: es["table.course_none"], mark: "held", markLabel: es["table.group_held_later"] },
    ]);
    expect(es["table.group_sends_now"]).toBe("sale ya");
    const joining = [line("mains", join("g-7"))];
    expect(names(joining, [heldGroup("g-7", 7, "starters")], spanish)[0]!.name).toBe(
      `Principales · ${es["table.draft_joins_courses"].replace("{courses}", "Entrantes")}`,
    );
    expect(names(joining, [heldGroup("g-7", 7, "mains")], spanish)[0]!.name).toBe("Principales");
  });
});

describe("goneGroupsText", () => {
  it.each([
    [
      "one group's courses in course order",
      [heldGroup("a", 4, "desserts", "starters")],
      "Starters, Desserts",
    ],
    [
      "each course once, for groups of the same courses",
      [heldGroup("a", 4, "starters", "mains"), heldGroup("b", 5, "starters", "mains")],
      "Starters, Mains",
    ],
    [
      "a course two groups share once, in course order across them",
      [heldGroup("a", 4, "mains", "desserts"), heldGroup("b", 5, "starters", "mains")],
      "Starters, Mains, Desserts",
    ],
    [
      "a number only for the group with no known course",
      [heldGroup("a", 4, "gone"), heldGroup("b", 5, "gone", "mains"), heldGroup("c", 6)],
      "Mains, Group 4, Group 6",
    ],
  ])("names %s", (_case, groups, text) => {
    expect(goneGroupsText(groups, courses)).toBe(text);
  });
});
