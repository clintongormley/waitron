import { expect, it } from "vitest";
import {
  draftGroupKey,
  sendAllGroups,
  heldOrder,
  heldViews,
  lineCourseId,
  placeFor,
  placeRelease,
  samePlace,
  draftPlacementContext,
  placeDraftLines,
  type Place,
} from "./draft-place.js";

const courses = ["Starter", "Main", "Dessert"].map((name, displayOrder) => ({
  id: name,
  name,
  displayOrder,
  fireNowZoneIds: ["bar"],
}));
const line = (courseId: string, place?: Place) => ({ product: { courseId }, place });
const starter = { courseId: "Starter", quantity: "2", servedQuantity: "1" };

it("holds an earlier tap on Main behind Starter and puts Main ahead of Dessert", () => {
  const dishes = [line("Dessert"), line("Main"), line("Starter")];
  const context = draftPlacementContext([], courses, "room", null, [], true);
  placeDraftLines(context, new Map(), dishes);
  expect(dishes.map((dish) => dish.place)).toEqual([
    { kind: "new", slot: 2 },
    { kind: "new", slot: 1 },
    { kind: "fire" },
  ]);
  const bar = [line("Main"), line("Starter")];
  placeDraftLines({ ...context, zoneId: "bar" }, new Map(), bar);
  expect(bar.map((dish) => dish.place)).toEqual([{ kind: "fire" }, { kind: "fire" }]);
});

it("counts the whole party's outstanding portions including ungrouped dishes", () => {
  const check = (cancelledQuantity: string) => {
    const current = {
      retainedCourses: courses,
      ungrouped: [{ ...starter, cancelledQuantity }],
      groups: [],
    };
    const dishes = [line("Main")];
    placeDraftLines(draftPlacementContext([], [], "room", current, []), new Map(), dishes);
    return dishes[0]!.place;
  };
  expect(check("0.5")).toEqual({ kind: "new", slot: 1 });
  expect(check("1")).toEqual({ kind: "fire" });
});

it("joins held dishes by their current course and inserts a new course before dessert", () => {
  const current = {
    retainedCourses: [],
    ungrouped: [],
    groups: [
      { id: "first", rows: [starter] },
      { id: "last", rows: [{ ...starter, courseId: "Dessert" }] },
    ],
  };
  const context = draftPlacementContext([], courses, "room", current, [
    { id: "last", state: "held", position: 2, courseIds: [] },
    { id: "first", state: "fired", position: 1, courseIds: ["Starter"] },
  ]);
  const dishes = [line("Main"), line("Dessert")];
  placeDraftLines(context, new Map(), dishes);
  expect(dishes.map((dish) => dish.place)).toEqual([
    { kind: "new", slot: 1, beforeGroupId: "last" },
    { kind: "join", groupId: "last" },
  ]);
});

const fire = { kind: "fire" } as const;
const slot = (slot: number) => ({ kind: "new", slot }) as const;
const join = (groupId: string) => ({ kind: "join", groupId }) as const;
const context = draftPlacementContext([], courses, "room", null, [], true);

it("distinguishes groups, slot anchors and immediate dishes", () => {
  const places = [
    fire,
    join("a"),
    join("b"),
    slot(1),
    slot(2),
    { ...slot(1), beforeGroupId: "a" },
    { ...slot(1), afterGroupId: "a" },
  ];
  for (const [i, a] of places.entries()) {
    for (const [j, b] of places.entries()) expect(samePlace(a, { ...b })).toBe(i === j);
    expect(samePlace(a, undefined)).toBe(i === 0);
    expect(samePlace(undefined, a)).toBe(i === 0);
  }
  expect(places.map(draftGroupKey)).toEqual([
    "fire",
    "join:a",
    "join:b",
    "new:1",
    "new:2",
    "new:1",
    "new:1",
  ]);
  expect(places.map(placeRelease)).toEqual([
    "fire",
    "hold",
    "hold",
    "hold",
    "hold",
    "hold",
    "hold",
  ]);
  expect(placeRelease({ ...slot(1), releaseOverride: "fire" })).toBe("fire");
  expect(lineCourseId({ product: {} })).toBeNull();
  expect(lineCourseId({ ...line("Main"), courseId: "Starter" })).toBe("Starter");
});

it("orders anchors by position, keeping each slot on its chosen side", () => {
  const a = { id: "a", position: 1, state: "held", courseIds: ["Main"] } as const;
  const b = { ...a, id: "b", position: 2 };
  const held = heldViews(null, [b, a]);
  expect(held.map((group) => group.id)).toEqual(["a", "b"]);
  expect(held[0]!.courseIds).toEqual(new Set(["Main"]));
  const before = { ...slot(1), beforeGroupId: "a" };
  const after = { ...slot(2), afterGroupId: "b" };
  expect(heldOrder([slot(4), after, before, slot(3)], [b, a])).toEqual([
    before,
    join("a"),
    join("b"),
    after,
    slot(3),
    slot(4),
  ]);
});

it("holds while orders are unknown but never waits for an any-time drink", () => {
  const drinks = { ...courses[0]!, id: "Drink", fireAnyTime: true, displayOrder: 0 };
  const ctx = { ...context, courses: [drinks, ...courses], placed: [] };
  expect(placeFor("Main", { ...ctx, sent: null })).toEqual({ place: slot(1) });
  for (const id of ["Drink", "retired", null])
    expect(placeFor(id, { ...ctx, sent: null })).toEqual({ place: fire });
  for (const courseId of ["Drink", "retired", "Main", null])
    expect(placeFor("Main", { ...ctx, sent: [{ ...starter, courseId }] })).toEqual({ place: fire });
  expect(placeFor("Main", { ...ctx, sent: [starter] })).toEqual({ place: slot(1) });
});

it("joins a held main before a manually immediate one and keeps the release when joining", () => {
  const immediate = { ...slot(1), releaseOverride: "fire" as const };
  const placed = [{ courseId: "Main", place: immediate }];
  expect(placeFor("Main", { ...context, placed })).toEqual({ place: immediate });
  expect(
    placeFor("Main", { ...context, placed: [...placed, { courseId: "Main", place: slot(2) }] }),
  ).toEqual({ place: slot(2) });
  expect(placeFor("Starter", { ...context, sent: null, placed })).toEqual({
    place: slot(1),
    shift: { from: 1 },
  });
});

it("inserts before held dessert without overtaking the next draft slot", () => {
  const held = [{ id: "last", position: 1, courseIds: new Set(["Dessert"]) }];
  const placed = [{ courseId: null, place: slot(3) }];
  expect(placeFor("Main", { ...context, sent: null, held, placed })).toEqual({
    place: { ...slot(3), beforeGroupId: "last" },
    shift: { from: 3 },
  });
  expect(
    placeFor("Main", {
      ...context,
      sent: null,
      held: [{ ...held[0]!, courseIds: new Set(["gone"]) }],
      placed: [],
    }),
  ).toEqual({ place: slot(1) });
});

it("rechecks an existing main for a new starter unless it was deliberately released", () => {
  for (const sent of [[], [starter]]) {
    const main = line("Main", fire);
    const before = new Map([[main, "Main"]]);
    placeDraftLines({ ...context, sent }, before, [main, line("Starter")]);
    expect(main.place).toEqual(sent.length ? fire : slot(1));
  }
  const main = line("Main", slot(4));
  placeDraftLines(context, new Map([[main, "Main"]]), [main, line("Starter")]);
  expect(main.place).toEqual(slot(4));
});

it("carries a manual hold but keeps an explicitly immediate later dish", () => {
  const dishes = [line("Starter", slot(7)), line("Main", fire), line("Dessert", join("old"))];
  placeDraftLines(context, new Map(), dishes, dishes);
  expect(dishes.map((d) => d.place)).toEqual([slot(1), fire, slot(2)]);
});

it("keeps a removed course, prefers live settings and distinguishes unknown from empty", () => {
  const [first, main, last] = courses;
  const lines = [{}, { course: first! }, { course: { ...main!, displayOrder: 9 } }];
  expect(draftPlacementContext(lines, courses, undefined, null, []).sent).toBeNull();
  const current = {
    retainedCourses: [main!, { ...last!, displayOrder: 9 }],
    ungrouped: [],
    groups: [{ id: "b", rows: [starter, { ...starter, courseId: null }] }],
  };
  const ctx = draftPlacementContext(lines, [last!], undefined, current, [
    { id: "a", position: 1, state: "fired", courseIds: [] },
    { id: "b", position: 2, state: "held", courseIds: ["Main"] },
    { id: "c", position: 3, state: "held", courseIds: [] },
  ]);
  expect(ctx.courses).toEqual(courses);
  expect(ctx.held).toEqual([
    { id: "b", position: 2, courseIds: new Set(["Starter", "Main"]) },
    { id: "c", position: 3, courseIds: new Set() },
  ]);
  expect(placeFor("Main", { ...ctx, placed: [] })).toEqual({ place: join("b") });
});

it("keeps an immediate Main when another Starter joins one already in the draft", () => {
  const first = line("Starter", fire);
  const main = line("Main", fire);
  placeDraftLines(
    context,
    new Map([
      [first, "Starter"],
      [main, "Main"],
    ]),
    [first, main, line("Starter")],
  );
  expect(main.place).toEqual(fire);
  const lone = line("Main");
  placeDraftLines(context, new Map([[lone, "Main"]]), [lone]);
  expect(lone.place).toBeUndefined();
});

it("moves only the later slots when a new Main comes after a held Starter", () => {
  const first = line("Starter", slot(1));
  const last = line("Dessert", slot(2));
  const dishes = [first, last, line("Main")];
  placeDraftLines(
    context,
    new Map([
      [first, "Starter"],
      [last, "Dessert"],
    ]),
    dishes,
  );
  expect(dishes.map((d) => d.place)).toEqual([slot(1), slot(3), slot(2)]);
});

it("sends a phone round in service order with held dishes on either side of an existing group", () => {
  const dishes = [
    line("Dessert", { kind: "new", slot: 2, afterGroupId: "g" }),
    line("Main", { kind: "join", groupId: "g" }),
    line("Starter", { kind: "new", slot: 1, beforeGroupId: "g" }),
    line("Drinks"),
    line("Unavailable", { kind: "join", groupId: "gone" }),
  ];
  expect(sendAllGroups(dishes, [{ id: "g", state: "held", position: 1 }], (i) => i !== 4)).toEqual([
    { release: "fire", indexes: [3] },
    { release: "hold", indexes: [2], beforeGroupId: "g" },
    { release: "hold", indexes: [1], joinGroupId: "g" },
    { release: "hold", indexes: [0], afterGroupId: "g" },
  ]);
});
