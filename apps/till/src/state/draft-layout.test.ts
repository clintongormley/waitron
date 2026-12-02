import { describe, expect, it } from "vitest";
import type { CurrentOrderGroup } from "../api/kitchen-api.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { OrderLine } from "./working-order.js";
import {
  draftLayout,
  draftLinePrice,
  fireGroups,
  sendAllGroups,
  panelTotal,
} from "./draft-layout.js";

const courses: TillCourse[] = [
  { id: "starter", name: "Starters", displayOrder: 1, fireNowZoneIds: ["dining"] },
  { id: "main", name: "Mains", displayOrder: 2, fireNowZoneIds: [] },
  { id: "dessert", name: "Desserts", displayOrder: 3, fireNowZoneIds: [] },
];
const line = (
  name: string,
  place: OrderLine["place"],
  courseId?: string,
  over: Partial<OrderLine> = {},
): OrderLine => ({
  product: {
    id: name,
    name,
    unitPrice: "1.00",
    pricingUnit: "each",
    category: null,
    allergens: null,
  },
  quantity: "1",
  place,
  ...(courseId === undefined ? {} : { courseId }),
  ...over,
});
const group = (
  id: string,
  position: number,
  displayNumber: number,
  state: "held" | "fired" = "held",
): CurrentOrderGroup => ({
  id,
  position,
  displayNumber,
  numberPartyId: "party",
  state,
  firedAt: null,
  remindAt: null,
  sentAt: "2026-10-17T12:00:00.000Z",
  sentBy: null,
  rows: [],
});
const context = (lines: OrderLine[], groups: CurrentOrderGroup[] = []) => ({
  lines,
  courses,
  groups,
  locale: "en",
});

describe("New order layout (A773)", () => {
  it("shows Fire now, new slots and joins in firing order, never the group's sent rows", () => {
    const groups = [group("later", 9, 3), group("early", 2, 7), group("middle", 5, 8)];
    const lines = [
      line("new later", { kind: "new", slot: 4 }),
      line("join later", { kind: "join", groupId: "later" }),
      line("fire", { kind: "fire" }),
      line("new first", { kind: "new", slot: 2, beforeGroupId: "middle" }),
      line("join first", { kind: "join", groupId: "early" }),
    ];
    const layout = draftLayout(context(lines, groups));
    expect(
      layout.map((part) => ({
        key: part.key,
        kind: part.kind,
        slot: part.slot,
        groupId: part.groupId,
        displayNumber: part.displayNumber,
        indexes: part.sections.flatMap((section) => section.indexes),
      })),
    ).toEqual([
      { key: "fire", kind: "fire", slot: null, groupId: null, displayNumber: null, indexes: [2] },
      {
        key: "join:early",
        kind: "join",
        slot: null,
        groupId: "early",
        displayNumber: 7,
        indexes: [4],
      },
      { key: "new:2", kind: "new", slot: 2, groupId: null, displayNumber: null, indexes: [3] },
      {
        key: "join:later",
        kind: "join",
        slot: null,
        groupId: "later",
        displayNumber: 3,
        indexes: [1],
      },
      { key: "new:4", kind: "new", slot: 4, groupId: null, displayNumber: null, indexes: [0] },
    ]);
    expect(groups[0]!.rows).toEqual([]);
  });

  it("lays out nothing for an empty order", () => {
    expect(draftLayout(context([]))).toEqual([]);
  });

  it("shows no-course first and courses by rank, with staff variant names sorted in the chosen locale", () => {
    const lines = [
      line("Z dessert", { kind: "new", slot: 1 }, "dessert"),
      line("Z drink", { kind: "new", slot: 1 }),
      line("Dish", { kind: "new", slot: 1 }, "main", {
        product: {
          ...line("Dish", undefined).product,
          variantName: "Z special",
          customerName: { en: "A customer" },
        },
      }),
      line("A main", { kind: "new", slot: 1 }, "main"),
      line("A drink", { kind: "new", slot: 1 }),
    ];
    const layout = draftLayout({ ...context(lines), courses: [...courses].reverse() });
    expect(
      layout[0]!.sections.map((section) => ({
        course: section.course?.id ?? null,
        indexes: section.indexes,
      })),
    ).toEqual([
      { course: null, indexes: [4, 1] },
      { course: "main", indexes: [3, 2] },
      { course: "dessert", indexes: [0] },
    ]);
  });

  it("uses matching retained course metadata", () => {
    const retired = { id: "old", name: "Retired course", displayOrder: 4, fireNowZoneIds: [] };
    const data = [
      line("Z", { kind: "fire" }, "old", { course: retired }),
      line("A", { kind: "fire" }, "old", { course: retired }),
    ];
    expect(draftLayout(context(data))[0]).toMatchObject({
      sections: [{ course: retired, indexes: [1, 0] }],
    });
    const mismatch = line("No course", { kind: "fire" }, "missing", { course: retired });
    expect(draftLayout(context([mismatch]))[0]).toMatchObject({
      sections: [{ course: null, indexes: [0] }],
    });
  });

  it("keeps live labels when saved metadata is stale and separates a retired course with a reused name", () => {
    const main = courses[1]!;
    const retired = { ...main, id: "retired", displayOrder: 4 };
    const lines = [
      line("Retired", { kind: "fire" }, retired.id, { course: retired }),
      line("Live", { kind: "fire" }, main.id, { course: { ...main, name: "Stale label" } }),
      line("Mismatched", { kind: "fire" }, "starter", { course: retired }),
    ];
    expect(draftLayout(context(lines))[0]!.sections).toEqual([
      { course: courses[0], indexes: [2] },
      { course: main, indexes: [1] },
      { course: retired, indexes: [0] },
    ]);
  });

  it("keeps unknown and absent courses in the no-course section before known courses", () => {
    const lines = [
      line("Steak", { kind: "fire" }, "main"),
      line("Beer", { kind: "fire" }),
      line("Croquetas", { kind: "fire" }, "starter"),
      line("Apple", { kind: "fire" }, "missing"),
    ];
    expect(
      draftLayout({ ...context(lines), courses: [...courses].reverse() })[0]!.sections,
    ).toEqual([
      { course: null, indexes: [3, 1] },
      { course: courses[0], indexes: [2] },
      { course: courses[1], indexes: [0] },
    ]);
    expect(draftLayout({ ...context(lines), courses: [] })[0]!.sections).toEqual([
      { course: null, indexes: [3, 1, 2, 0] },
    ]);
  });

  it("keeps fired and vanished join targets explicit and invalid until send recovery", () => {
    const lines = [
      line("fired", { kind: "join", groupId: "fired" }),
      line("vanished", { kind: "join", groupId: "gone" }),
    ];
    const layout = draftLayout(context(lines, [group("fired", 1, 5, "fired")]));
    expect(
      layout.map(({ kind, groupId, invalidTarget, displayNumber }) => ({
        kind,
        groupId,
        invalidTarget,
        displayNumber,
      })),
    ).toEqual([
      { kind: "join", groupId: "fired", invalidTarget: true, displayNumber: 5 },
      { kind: "join", groupId: "gone", invalidTarget: true, displayNumber: null },
    ]);
  });

  it("honours product course defaults and uses locale ordering instead of codepoint ordering", () => {
    const data = [
      line("ä", { kind: "fire" }, undefined, {
        product: { ...line("ä", undefined).product, courseId: "main" },
      }),
      line("z", { kind: "fire" }, "main"),
    ];
    expect(draftLayout({ ...context(data), locale: "de" })[0]!.sections[0]!.indexes).toEqual([
      0, 1,
    ]);
    expect(draftLayout({ ...context(data), locale: "sv" })[0]!.sections[0]!.indexes).toEqual([
      1, 0,
    ]);
    expect(draftLayout(context(data))[0]!.sections.map((section) => section.course?.id)).toEqual([
      "main",
    ]);
  });
});

describe("New order submissions (A773)", () => {
  const groups = [group("g", 1, 9)];
  const lines = [
    line("fire", { kind: "fire" }),
    line("held", { kind: "new", slot: 2, afterGroupId: "g" }),
    line("join", { kind: "join", groupId: "g" }),
    line("held 2", { kind: "new", slot: 2, afterGroupId: "g" }),
    line("sold out", { kind: "fire" }),
  ];
  const sendable = (index: number) => index !== 4;
  it("sends only permitted indexes in the arrangement and preserves held anchors", () => {
    expect(sendAllGroups(lines, groups, sendable)).toEqual([
      { release: "fire", indexes: [0] },
      { release: "hold", indexes: [2], joinGroupId: "g" },
      { release: "hold", indexes: [1, 3], afterGroupId: "g" },
    ]);
  });
  it("combines the sends-now courses and leaves the held courses in order", () => {
    const data = [
      line("Drinks", { kind: "fire" }),
      line("Soup", { kind: "new", slot: 1 }),
      line("Baked cod", { kind: "new", slot: 2, afterGroupId: "g", releaseOverride: "fire" }),
      line("Mains", { kind: "new", slot: 3, releaseOverride: "hold" }),
      line("Bread", { kind: "new", slot: 4, releaseOverride: "fire" }),
      line("Sold out", { kind: "new", slot: 4, releaseOverride: "fire" }),
    ];
    expect(draftLayout(context(data, groups)).map((group) => group.key)).toEqual([
      "fire",
      "new:2",
      "new:1",
      "new:3",
      "new:4",
    ]);
    expect(sendAllGroups(data, groups, (index) => index !== 5)).toEqual([
      { release: "fire", indexes: [0, 2, 4] },
      { release: "hold", indexes: [1] },
      { release: "hold", indexes: [3] },
    ]);
  });
  it("fires only selected permitted lines as one batch, leaving every other place untouched", () => {
    const before = structuredClone(lines);
    expect(fireGroups(lines, new Set([0, 2, 4, 99]), sendable)).toEqual([
      { release: "fire", indexes: [0, 2] },
    ]);
    expect(fireGroups(lines, new Set(), sendable)).toEqual([]);
    expect(lines).toEqual(before);
  });
  it("sends nothing for an empty outbox or a selection containing only blocked or nonexistent rows", () => {
    expect(sendAllGroups([], groups, () => true)).toEqual([]);
    expect(fireGroups([], new Set([0]), () => true)).toEqual([]);
    expect(fireGroups(lines, new Set([4, 99]), sendable)).toEqual([]);
    expect(fireGroups(lines, new Set([1]), sendable)).toEqual([{ release: "fire", indexes: [1] }]);
    expect(sendAllGroups(lines, groups, () => false)).toEqual([]);
  });

  it("keeps stale join and anchor IDs for server refusal rather than silently sending somewhere else", () => {
    const data = [
      line("stale join", { kind: "join", groupId: "gone" }),
      line("stale anchor", { kind: "new", slot: 1, afterGroupId: "gone" }),
    ];
    expect(sendAllGroups(data, [], () => true)).toEqual([
      { release: "hold", indexes: [1], afterGroupId: "gone" },
      { release: "hold", indexes: [0], joinGroupId: "gone" },
    ]);
    expect(sendAllGroups(data, [], () => false)).toEqual([]);
  });
});

describe("table panel amount (A773)", () => {
  it("adds only this owner's fresh dishes to the stored bill total, including fresh extras", () => {
    const fresh = line("fresh", { kind: "fire" }, undefined, {
      quantity: "2",
      extras: [{ listId: "extras", productId: "sauce", name: "Sauce", quantity: 1, price: "0.25" }],
    });
    expect(panelTotal("20.00", [fresh])).toBe("22.50");
    expect(panelTotal("20.00", [])).toBe("20.00");
  });
});

describe("set-menu amounts in the order panel", () => {
  it("does not charge an unplaced draft dish at the folder's advertised surcharge", () => {
    const hake = line("hake", undefined, undefined, { setMenuId: "daily" });
    expect(panelTotal("28.00", [hake])).toBe("28.00");
  });

  it("charges the landing place's surcharge and keeps the dish's paid extras", () => {
    const sirloin = line("sirloin", undefined, undefined, {
      setMenuId: "daily",
      extras: [{ listId: "extras", productId: "sauce", name: "Sauce", quantity: 1, price: "0.25" }],
    });
    expect(panelTotal("28.00", [sirloin], () => "5.00")).toBe("33.25");
    expect(panelTotal("28.00", [sirloin], () => "0.00")).toBe("28.25");
  });
});

describe("one draft line's price, as the panel total adds it", () => {
  const sauce = { listId: "extras", productId: "sauce", name: "Sauce", quantity: 2, price: "0.25" };

  it("adds paid extras to the selected variant's price or its saved set-menu supplement", () => {
    const sirloin = line("sirloin", undefined, undefined, { setMenuId: "daily", extras: [sauce] });
    const large = {
      ...sirloin,
      product: {
        ...sirloin.product,
        variantId: "large",
        productPrices: { [sirloin.product.id]: "18.00", large: "24.00" },
      },
    };
    expect(draftLinePrice(large, () => "5.00").toString()).toBe("5.50");
    expect(draftLinePrice(large).toString()).toBe("24.50");
  });

  it("prices a weighed dish by its quantity", () => {
    const fish = line("fish", undefined, undefined, {
      quantity: "0.250",
      product: { ...line("fish", undefined).product, unitPrice: "30.00", pricingUnit: "weight" },
    });
    expect(draftLinePrice(fish, () => "9.00").toString()).toBe("7.50");
  });

  it("adds an extra per dish, and an extra the menu no longer offers", () => {
    const burger = line("burger", undefined, undefined, {
      quantity: "3",
      extras: [sauce],
      notOfferedExtras: [{ ...sauce, productId: "gone", price: "1.00", quantity: 1 }],
    });
    expect(draftLinePrice(burger).toString()).toBe("7.50");
  });
});
