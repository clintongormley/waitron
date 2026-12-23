import { expect, it } from "vitest";
import { draftPlacementContext, placeDraftLines, type Place } from "./draft-place.js";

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
