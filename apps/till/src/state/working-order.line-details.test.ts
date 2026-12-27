import { expect, it } from "vitest";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { placeFor } from "./draft-place.js";
import { DraftStore } from "./draft-sync.js";
import { WorkingOrderStore } from "./working-order.js";
import { productUnit } from "../widgets/product-name.js";

const dish: TillProduct = {
  id: "soup",
  name: "Staff soup",
  customerName: { en: "Customer soup" },
  kitchenName: "Kitchen soup",
  unitPrice: "5.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
};
const change = { quantity: "3", note: "New note", selection: {} };
function saved() {
  const store = new WorkingOrderStore();
  store.loadFrom("saved", [{ product: dish, quantity: "2", note: "Original note" }]);
  return store;
}
it.each(["sending", "reload"] as const)(
  "A738 combined line edits wait for %s and work after release",
  (kind) => {
    const store = saved();
    const line = store.lines[0]!;
    const before = structuredClone(store.lines);
    const release =
      kind === "sending"
        ? (() => {
            store.sending = true;
            return () => {
              store.sending = false;
            };
          })()
        : store.lockEdits();
    const observations: unknown[] = [];
    store.on("changed", () => observations.push(structuredClone(store.lines)));
    expect(store.setLineDetails(0, change)).toBe(false);
    expect(store.lines).toEqual(before);
    expect(store.lines[0]).toBe(line);
    expect(store.dirty).toBe(false);
    expect(observations).toEqual([]);
    release();
    observations.length = 0;
    expect(store.setLineDetails(0, change)).toBe(true);
    expect(store.lines[0]).toBe(line);
    expect(store.lines[0]!.quantity).toBe("3");
    expect(store.lines[0]!.note).toBe("New note");
    expect(store.dirty).toBe(true);
    expect(observations).toEqual([structuredClone(store.lines)]);
  },
);
it("A738 a stale line index refuses the complete edit without touching another line", () => {
  const store = saved();
  const before = structuredClone(store.lines);
  const changes: unknown[] = [];
  store.on("changed", () => changes.push(store.lines));
  expect(store.setLineDetails(99, change)).toBe(false);
  expect(store.lines).toEqual(before);
  expect(store.dirty).toBe(false);
  expect(changes).toEqual([]);
});
it("A738 an expired offer refuses an increase without saving its note but permits a same-quantity note", () => {
  const store = saved();
  const before = structuredClone(store.lines);
  const refusals: unknown[] = [];
  const changes: unknown[] = [];
  store.canSelectProduct = () => false;
  store.on("refused", (value) => refusals.push(value));
  store.on("changed", () => changes.push(structuredClone(store.lines)));
  expect(store.setLineDetails(0, change)).toBe(false);
  expect(refusals).toEqual([{ code: "menu_period.not_running" }]);
  expect(store.lines).toEqual(before);
  expect(store.dirty).toBe(false);
  expect(changes).toEqual([]);
  expect(store.setLineDetails(0, { ...change, quantity: "2" })).toBe(true);
  expect(store.lines[0]!.quantity).toBe("2");
  expect(store.lines[0]!.note).toBe("New note");
  expect(refusals).toHaveLength(1);
  expect(changes).toEqual([structuredClone(store.lines)]);
});
it("a sold-out line refuses more portions even through details, but accepts fewer", () => {
  const store = saved();
  store.setBlocked(["unavailable"]);
  store.setLineQuantity(0, "4");
  expect.soft(store.lines[0]!.quantity).toBe("2");
  expect(store.setLineDetails(0, change)).toBe(false);
  expect(store.setLineDetails(0, { ...change, quantity: "1" })).toBe(true);
  expect(store.lines[0]!.quantity).toBe("1");
});

const starter: TillCourse = {
  id: "starter",
  name: "Starter",
  displayOrder: 0,
  fireNowZoneIds: [],
};
const drinks: TillCourse = { id: "drinks", name: "Drinks", displayOrder: -1, fireNowZoneIds: [] };
const mains: TillCourse = { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] };
function courseDraft() {
  const store = new DraftStore();
  store.loadFrom("draft", [
    {
      product: dish,
      quantity: "2",
      note: "Original note",
      courseId: mains.id,
      course: mains,
      place: { kind: "fire" },
    },
    {
      product: { ...dish, id: "other", name: "Other staff dish" },
      quantity: "1",
      courseId: mains.id,
      course: mains,
      place: { kind: "new", slot: 1 },
    },
  ]);
  store.placer = (courseId, exceptIndex) =>
    placeFor(courseId, {
      courses: [drinks, starter, mains],
      held: [],
      sent: [],
      placed: [
        { courseId: drinks.id, place: { kind: "fire" } },
        ...store.lines.flatMap((line, index) =>
          index === exceptIndex ? [] : [{ courseId: line.courseId ?? null, place: line.place! }],
        ),
      ],
    });
  return store;
}
it("keeps manual placement when fixing or inheriting the same course", () => {
  const store = courseDraft();
  const line = store.lines[0]!;
  line.product = { ...line.product, courseId: mains.id };
  delete line.courseId;
  delete line.course;

  for (const course of [
    { id: mains.id, value: mains },
    { id: undefined, value: undefined },
  ]) {
    expect(store.setLineDetails(0, { ...change, quantity: "2", course })).toBe(true);
    expect(line.courseId).toBe(course.id);
    expect(line.place).toEqual({ kind: "fire" });
    expect(store.lines[1]!.place).toEqual({ kind: "new", slot: 1 });
  }
});

it("re-places a dish when a new variant and fixed course replace its inherited course", () => {
  const store = courseDraft();
  const line = store.lines[0]!;
  line.product = { ...dish, variantId: "small", courseId: starter.id };
  delete line.courseId;
  delete line.course;

  expect(
    store.setLineDetails(0, {
      ...change,
      quantity: "2",
      product: { ...dish, variantId: "large", courseId: mains.id },
      course: { id: mains.id, value: mains },
    }),
  ).toBe(true);
  expect(line.place).toEqual({ kind: "new", slot: 1 });
});

it("A738 a combined course change inserts an earlier group and shifts its neighbour once", () => {
  const store = courseDraft();
  const line = store.lines[0]!;
  const observations: unknown[] = [];
  store.on("changed", () =>
    observations.push(store.lines.map((row) => ({ id: row.product.id, place: row.place }))),
  );
  expect(
    store.setLineDetails(0, {
      ...change,
      quantity: "2",
      course: { id: starter.id, value: starter },
    }),
  ).toBe(true);
  expect(store.lines[0]).toBe(line);
  expect(line.note).toBe("New note");
  expect(line.course).toEqual(starter);
  expect(line.courseId).toBe("starter");
  expect(observations).toEqual([
    [
      { id: "soup", place: { kind: "new", slot: 1 } },
      { id: "other", place: { kind: "new", slot: 2 } },
    ],
  ]);
});

it("checks an amount against the new size's unit, not the line's", () => {
  const kilo: TillProduct = { ...dish, pricingUnit: "weight", variantId: "kilo" };
  const gram: TillProduct = {
    ...kilo,
    variantId: "gram",
    unit: { ...productUnit(kilo), id: "g", hardwareUnit: "g", precision: 0 },
  };
  const store = new WorkingOrderStore();
  store.loadFrom("saved", [
    { product: gram, quantity: "500" },
    { product: kilo, quantity: "0.500" },
  ]);
  const size = { quantity: "0.2", note: "", selection: {} };
  expect(store.setLineDetails(0, { ...size, product: kilo })).toBe(true);
  expect(store.lines[0]).toMatchObject({ quantity: "0.2", product: { variantId: "kilo" } });
  const before = structuredClone(store.lines[1]);
  expect(() => store.setLineDetails(1, { ...size, product: gram })).toThrow(
    expect.objectContaining({ code: "quantity.invalid" }),
  );
  expect(store.lines[1]).toEqual(before);
});
