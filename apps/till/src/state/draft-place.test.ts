import { describe, expect, it } from "vitest";
import type { CurrentOrderRow, CurrentOrders, OrderGroup } from "../api/kitchen-api.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { placeInGap } from "../screens/draft-drag.js";
import {
  heldViews,
  lineCourseId,
  placeDraftLines,
  placeFor,
  samePlace,
  type Place,
  type PlaceContext,
} from "./draft-place.js";
import type { OrderLine } from "./working-order.js";
import { draftLayout, sendAllGroups } from "./draft-layout.js";
import { DraftStore } from "./draft-sync.js";
import { replaceInvalidDraftPlaces } from "./table-draft-placement.js";

const courses: TillCourse[] = [
  { id: "starters", name: "Starters", displayOrder: 1, fireNowZoneIds: ["dining"] },
  { id: "mains", name: "Mains", displayOrder: 2, fireNowZoneIds: [] },
  { id: "desserts", name: "Desserts", displayOrder: 3, fireNowZoneIds: [] },
];
const anyTimeDrinks: TillCourse = {
  id: "drinks",
  name: "Drinks",
  displayOrder: 0,
  fireAnyTime: true,
  fireNowZoneIds: ["dining"],
};

const context = (changes: Partial<PlaceContext> = {}): PlaceContext => ({
  courses,
  zoneId: "dining",
  held: [],
  sent: [],
  placed: [],
  ...changes,
});

describe("placeFor: new dishes", () => {
  const starters = { courseId: "starters", place: { kind: "fire" } } as const;

  it("uses the current table's department choices only for a new placement", () => {
    const choices = [courses[0]!, { ...courses[1]!, fireNowZoneIds: ["deli"] }];
    const placed = [starters];
    expect(placeFor("mains", context({ courses: choices, placed, zoneId: "deli" }))).toEqual({
      place: { kind: "fire" },
    });
    expect(placeFor("mains", context({ courses: choices, placed, zoneId: "restaurant" }))).toEqual({
      place: { kind: "new", slot: 1 },
    });
  });

  it("sends a switched-off product course first as Fire now, ahead of live held Mains", () => {
    const store = new DraftStore();
    store.placer = (courseId) => placeFor(courseId, context({ placed: [starters] }));
    const product: TillProduct = {
      id: "live",
      name: "Main",
      courseId: "mains",
      unitPrice: "2.00",
      pricingUnit: "each",
      category: null,
      allergens: null,
    };
    store.addProduct(product, "1");
    store.addProduct(
      { ...product, id: "inactive", name: "Switched-off course", courseId: "switched-off" },
      "2",
    );
    expect(sendAllGroups(store.lines, [], () => true)).toEqual([
      { release: "fire", indexes: [1] },
      { release: "hold", indexes: [0] },
    ]);
    expect(
      draftLayout({
        lines: store.lines,
        courses,
        groups: [],
        locale: "en",
      }).map((group) => ({
        kind: group.kind,
        indexes: group.sections.flatMap((section) => section.indexes),
      })),
    ).toEqual([
      { kind: "fire", indexes: [1] },
      { kind: "new", indexes: [0] },
    ]);
  });

  it.each([true, false])(
    "fires an unlisted course before considering matching held work (orders read: %s)",
    (read) => {
      expect(
        placeFor(
          "switched-off",
          context({
            sent: read ? [] : null,
            held: [{ id: "old-held", position: 1, courseIds: new Set(["switched-off"]) }],
            placed: [{ courseId: "switched-off", place: { kind: "new", slot: 2 } }],
          }),
        ),
      ).toEqual({ place: { kind: "fire" } });
    },
  );

  it.each([null, "starters"])("puts %s in Fire now", (id) => {
    expect(placeFor(id, context())).toEqual({ place: { kind: "fire" } });
  });

  it("fires a course that is Fire now in this zone even beside held courses", () => {
    const drinks = (fireNowZoneIds: string[]): PlaceContext["courses"] => [
      { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
      { id: "drinks", name: "Drinks", displayOrder: 2, fireNowZoneIds },
    ];
    const mainsPlaced = [{ courseId: "mains", place: { kind: "new", slot: 1 } } as const];

    expect(
      placeFor("drinks", context({ courses: drinks(["dining"]), placed: mainsPlaced })),
    ).toEqual({ place: { kind: "fire" } });
    expect(placeFor("drinks", context({ courses: drinks(["dining"]) }))).toEqual({
      place: { kind: "fire" },
    });
    expect(placeFor("drinks", context({ courses: drinks([]), placed: mainsPlaced }))).toEqual({
      place: { kind: "new", slot: 2 },
    });
  });

  it("fires Mains alone", () => {
    expect(placeFor("mains", context())).toEqual({ place: { kind: "fire" } });
  });

  it("keeps a manually held group when adding an earlier course makes Hold the default", () => {
    const product: TillProduct = {
      id: "mains",
      name: "Main",
      unitPrice: "2.00",
      pricingUnit: "each",
      category: null,
      allergens: null,
    };
    const main: OrderLine = {
      product,
      courseId: "mains",
      quantity: "1",
      place: { kind: "new", slot: 4 },
    };
    const starter: OrderLine = {
      product: { ...product, id: "starter" },
      courseId: "starters",
      quantity: "1",
    };
    placeDraftLines(context(), new Map([[main, "mains"]]), [main, starter]);
    expect([main.place, starter.place]).toEqual([{ kind: "new", slot: 4 }, { kind: "fire" }]);
  });

  it("holds Mains behind Drinks with the existing Fire now timing", () => {
    const drinks = { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: ["dining"] };
    expect(
      placeFor(
        "mains",
        context({
          courses: [drinks, ...courses],
          placed: [{ courseId: "drinks", place: { kind: "fire" } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1 } });
  });

  it.each(["drafted", "sent"])("fires Mains alongside %s any-time Drinks", (state) => {
    expect(
      placeFor(
        "mains",
        context({
          courses: [anyTimeDrinks, ...courses],
          placed:
            state === "drafted" ? [{ courseId: anyTimeDrinks.id, place: { kind: "fire" } }] : [],
          sent: state === "sent" ? [row("drink", anyTimeDrinks.id)] : [],
        }),
      ),
    ).toEqual({ place: { kind: "fire" } });
  });

  it("sends an any-time drink while the table's zone and earlier dishes are unknown", () => {
    expect(
      placeFor(
        anyTimeDrinks.id,
        context({ courses: [anyTimeDrinks, ...courses], zoneId: undefined, sent: null }),
      ),
    ).toEqual({ place: { kind: "fire" } });
  });

  it("keeps a hand-held Main held when it is carried with an any-time drink", () => {
    const product: TillProduct = {
      id: "mains",
      name: "Main",
      unitPrice: "2.00",
      pricingUnit: "each",
      category: null,
      allergens: null,
    };
    const lines: OrderLine[] = [
      {
        product: { ...product, id: "water", name: "Water" },
        courseId: anyTimeDrinks.id,
        quantity: "1",
        place: { kind: "fire" },
      },
      { product, courseId: "mains", quantity: "1", place: { kind: "new", slot: 1 } },
    ];

    placeDraftLines(context({ courses: [anyTimeDrinks, ...courses] }), new Map(), lines, lines);

    expect(lines.map(({ place }) => place)).toEqual([{ kind: "fire" }, { kind: "new", slot: 1 }]);
  });

  it("fires Mains beside an unknown course and a course of equal rank", () => {
    expect(
      placeFor(
        "mains",
        context({
          courses: [...courses, { ...courses[1]!, id: "main-special" }],
          placed: [
            { courseId: "retired", place: { kind: "fire" } },
            { courseId: "main-special", place: { kind: "fire" } },
          ],
        }),
      ),
    ).toEqual({ place: { kind: "fire" } });
  });

  it("puts Desserts after draft Mains", () => {
    expect(
      placeFor(
        "desserts",
        context({
          placed: [{ courseId: "mains", place: { kind: "new", slot: 1 } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 2 } });
  });

  it("adds another Main to draft Mains", () => {
    expect(
      placeFor(
        "mains",
        context({
          placed: [starters, { courseId: "mains", place: { kind: "new", slot: 2 } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 2 } });
  });

  it("adds a steak to Mains switched to sends now while earlier starters are unserved", () => {
    const mains = { kind: "new", slot: 1, releaseOverride: "fire" } as const;
    const placed = [{ courseId: "mains", place: mains }];
    const sent = [row("starter", "starters")];
    expect(placeFor("mains", context({ placed, sent }))).toEqual({ place: mains });
    const held = [{ id: "waiting-mains", position: 1, courseIds: new Set(["mains"]) }];
    expect(placeFor("mains", context({ placed, sent, held }))).toEqual({
      place: { kind: "join", groupId: "waiting-mains" },
    });
  });

  it("inserts Mains before draft Desserts and shifts that slot", () => {
    expect(
      placeFor(
        "mains",
        context({
          placed: [starters, { courseId: "desserts", place: { kind: "new", slot: 1 } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1 }, shift: { from: 1 } });
  });

  it("keeps new Mains held when they take the position of manually immediate Desserts", () => {
    expect(
      placeFor(
        "mains",
        context({
          held: [{ id: "held", position: 4, courseIds: new Set() }],
          placed: [
            starters,
            {
              courseId: "desserts",
              place: { kind: "new", slot: 1, beforeGroupId: "held", releaseOverride: "fire" },
            },
          ],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1, beforeGroupId: "held" }, shift: { from: 1 } });
  });

  it("inserts Mains before a manually held no-course slot", () => {
    expect(
      placeFor(
        "mains",
        context({
          placed: [starters, { courseId: null, place: { kind: "new", slot: 1 } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1 }, shift: { from: 1 } });
  });

  it("fires a course no longer listed instead of allocating a held slot", () => {
    expect(
      placeFor(
        "retained",
        context({
          placed: [{ courseId: "desserts", place: { kind: "new", slot: 3 } }],
        }),
      ),
    ).toEqual({ place: { kind: "fire" } });
  });

  it("uses course order rather than the input array order", () => {
    expect(
      placeFor(
        "mains",
        context({
          courses: [...courses].reverse(),
          placed: [starters, { courseId: "desserts", place: { kind: "new", slot: 4 } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 4 }, shift: { from: 4 } });
  });
});

// Rules 3 and 4 of docs/superpowers/specs/2026-12-01-course-timing-served-design.md.
describe("placeFor: sent dishes", () => {
  const held = [{ id: "g3", position: 3, courseIds: new Set(["mains"]) }];
  const unservedStarter = () => row("earlier", "starters");
  const unservedMain = () => row("earlier", "mains");

  it.each(["starters", "mains", "desserts"])(
    "puts %s in Fire now when no earlier dish is unserved",
    (id) => {
      expect(placeFor(id, context())).toEqual({ place: { kind: "fire" } });
    },
  );

  it.each([
    ["served", "1.250", undefined, "fire"],
    ["partly served", "1.249", undefined, "new"],
    ["cancelled remainder", "0.500", "0.750", "fire"],
    ["wholly cancelled", "0", "1.250", "fire"],
    ["unserved", "0", undefined, "new"],
  ] as const)(
    "places Desserts after a %s earlier dish",
    (_, servedQuantity, cancelledQuantity, kind) => {
      const sent = [
        { ...row("main", "mains"), quantity: "1.250", servedQuantity, cancelledQuantity },
      ];
      expect(placeFor("desserts", context({ sent })).place.kind).toBe(kind);
    },
  );

  it("holds Mains while a fired Fire now starter is unserved and sends once it is served", () => {
    const starter = { ...unservedStarter(), released: true };
    expect(placeFor("mains", context({ sent: [starter] })).place).toEqual({
      kind: "new",
      slot: 1,
    });
    expect(
      placeFor("mains", context({ sent: [{ ...starter, servedQuantity: "1" }] })).place,
    ).toEqual({ kind: "fire" });
  });

  it("anchors Mains before Desserts when it is the first sent group", () => {
    expect(
      placeFor(
        "mains",
        context({
          sent: [row("starter", "starters")],
          held: [{ id: "desserts", position: 1, courseIds: new Set(["desserts"]) }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1, beforeGroupId: "desserts" } });
  });

  it.each([
    ["desserts", "starters"],
    ["starters", "desserts"],
  ] as const)(
    "shows new Starters before Desserts around held Mains when adding %s then %s",
    (first, second) => {
      const drink = { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: ["service"] };
      const store = new DraftStore();
      store.placer = (courseId) =>
        placeFor(
          courseId,
          context({
            courses: [drink, ...courses],
            zoneId: "service",
            held,
            sent: [row("drink", drink.id)],
            placed: store.lines.map((line) => ({
              courseId: lineCourseId(line),
              place: line.place!,
            })),
          }),
        );
      for (const id of [first, second])
        store.addProduct(
          {
            id,
            name: id,
            courseId: id,
            unitPrice: "2.00",
            pricingUnit: "each",
            category: null,
            allergens: null,
          },
          "1",
        );
      const groups = [{ ...group("g3", 3), courseIds: ["mains"] }];
      expect(
        draftLayout({ lines: store.lines, courses, groups, locale: "en" }).flatMap((entry) =>
          entry.sections.map((section) => section.course?.id),
        ),
      ).toEqual(["starters", "desserts"]);
    },
  );

  it("keeps a waiter’s Fire now choice when they add another earlier dish", () => {
    const product: TillProduct = {
      id: "dish",
      name: "Dish",
      unitPrice: "2.00",
      pricingUnit: "each",
      category: null,
      allergens: null,
    };
    const main: OrderLine = { product, courseId: "mains", quantity: "1", place: { kind: "fire" } };
    const starter: OrderLine = { product, courseId: "starters", quantity: "1" };
    placeDraftLines(context({ sent: [unservedStarter()] }), new Map([[main, "mains"]]), [
      main,
      starter,
    ]);
    expect([main.place, starter.place]).toEqual([{ kind: "fire" }, { kind: "fire" }]);
  });

  it("keeps a new group dropped above a before-anchored course ahead of the same held group", () => {
    const product: TillProduct = {
      id: "dish",
      name: "Dish",
      unitPrice: "2.00",
      pricingUnit: "each",
      category: null,
      allergens: null,
    };
    const store = new DraftStore();
    store.loadFrom("draft", [
      { product, courseId: "starters", quantity: "1", place: { kind: "fire" } },
      {
        product,
        courseId: "mains",
        quantity: "1",
        place: { kind: "new", slot: 1, beforeGroupId: "g3" },
      },
    ]);
    const groups = [group("g3", 3)];
    const layout = draftLayout({ lines: store.lines, courses, groups, locale: "en" });
    placeInGap(store, layout, 1, [0]);
    expect(sendAllGroups(store.lines, groups, () => true)).toEqual([
      { release: "hold", indexes: [0], beforeGroupId: "g3" },
      { release: "hold", indexes: [1], beforeGroupId: "g3" },
    ]);
  });

  it("holds a course dropped in a new gap after a manually immediate draft course", () => {
    const product: TillProduct = {
      id: "dish",
      name: "Dish",
      unitPrice: "2.00",
      pricingUnit: "each",
      category: null,
      allergens: null,
    };
    const store = new DraftStore();
    store.loadFrom("draft", [
      { product, courseId: "starters", quantity: "1", place: { kind: "fire" } },
      {
        product,
        courseId: "mains",
        quantity: "1",
        place: { kind: "new", slot: 1, beforeGroupId: "g3", releaseOverride: "fire" },
      },
    ]);
    const groups = [group("g3", 3)];
    const layout = draftLayout({ lines: store.lines, courses, groups, locale: "en" });
    placeInGap(store, layout, layout.length, [0]);
    expect(sendAllGroups(store.lines, groups, () => true)).toEqual([
      { release: "fire", indexes: [1] },
      { release: "hold", indexes: [0], beforeGroupId: "g3" },
    ]);
  });

  it("joins the table's held Mains", () => {
    expect(placeFor("mains", context({ held, sent: [unservedStarter()] }))).toEqual({
      place: { kind: "join", groupId: "g3" },
    });
  });

  it("joins the held Mains after every earlier dish is served", () => {
    const sent = [{ ...unservedStarter(), servedQuantity: "1" }, unservedMain()];
    expect(placeFor("mains", context({ held, sent }))).toEqual({
      place: { kind: "join", groupId: "g3" },
    });
  });

  it.each([null, "starters"])("keeps %s in Fire now beside held Mains", (id) => {
    expect(placeFor(id, context({ held }))).toEqual({ place: { kind: "fire" } });
  });

  it("makes a new Desserts group after held Mains", () => {
    expect(placeFor("desserts", context({ held, sent: [unservedMain()] }))).toEqual({
      place: { kind: "new", slot: 1 },
    });
  });

  it("fires a late main when only Desserts remains held", () => {
    expect(
      placeFor(
        "mains",
        context({
          held: [{ id: "dessert-group", position: 4, courseIds: new Set(["desserts"]) }],
        }),
      ),
    ).toEqual({ place: { kind: "fire" } });
  });

  it("inserts Mains before held Desserts while late Starters are unserved", () => {
    expect(
      placeFor(
        "mains",
        context({
          sent: [unservedStarter()],
          held: [
            { id: "dessert-group", position: 4, courseIds: new Set(["desserts"]) },
            { id: "manually-late-starter", position: 8, courseIds: new Set(["starters"]) },
          ],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1, beforeGroupId: "dessert-group" } });
  });

  it("places Mains ahead of a mixed group containing Desserts while Starters are unserved", () => {
    expect(
      placeFor(
        "mains",
        context({
          sent: [unservedStarter()],
          held: [{ id: "mixed", position: 4, courseIds: new Set(["starters", "desserts"]) }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1, beforeGroupId: "mixed" } });
  });

  it("fires a retained course with no known rank when it has no existing destination", () => {
    expect(placeFor("retained", context({ held }))).toEqual({
      place: { kind: "fire" },
    });
  });

  it("holds Desserts behind unserved Mains even with an unranked group", () => {
    expect(
      placeFor(
        "desserts",
        context({
          sent: [unservedMain()],
          held: [...held, { id: "retained-group", position: 5, courseIds: new Set(["retained"]) }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1 } });
  });

  it("does not place a different course with the same rank after a held course", () => {
    expect(
      placeFor(
        "another-main",
        context({
          courses: [
            ...courses,
            { id: "another-main", name: "Another main", displayOrder: 2, fireNowZoneIds: [] },
          ],
          held,
        }),
      ),
    ).toEqual({ place: { kind: "fire" } });
  });

  it("fires an unlisted retained course instead of joining its old held group", () => {
    expect(
      placeFor(
        "retained",
        context({
          held: [{ id: "retained-group", position: 5, courseIds: new Set(["retained"]) }],
        }),
      ),
    ).toEqual({ place: { kind: "fire" } });
  });

  it("fires an unlisted retained course instead of joining its old draft slot", () => {
    expect(
      placeFor(
        "retained",
        context({
          held,
          placed: [{ courseId: "retained", place: { kind: "new", slot: 2, afterGroupId: "g3" } }],
        }),
      ),
    ).toEqual({ place: { kind: "fire" } });
  });

  it("joins draft Desserts and keeps its manually chosen anchor", () => {
    expect(
      placeFor(
        "desserts",
        context({
          held,
          placed: [{ courseId: "desserts", place: { kind: "new", slot: 2, afterGroupId: "g3" } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 2, afterGroupId: "g3" } });
  });

  it("uses an unsent course already joining a held group", () => {
    expect(
      placeFor(
        "desserts",
        context({
          held,
          sent: [unservedMain()],
          placed: [{ courseId: "desserts", place: { kind: "join", groupId: "g3" } }],
        }),
      ),
    ).toEqual({ place: { kind: "join", groupId: "g3" } });
  });

  it("joins the first matching held group by firing order", () => {
    expect(
      placeFor(
        "mains",
        context({
          sent: [unservedStarter()],
          held: [{ id: "g9", position: 9, courseIds: new Set(["mains"]) }, ...held],
        }),
      ),
    ).toEqual({ place: { kind: "join", groupId: "g3" } });
  });

  it("joins an earlier new group rather than a later sent group of the same course", () => {
    expect(
      placeFor(
        "desserts",
        context({
          held: [...held, { id: "g9", position: 9, courseIds: new Set(["desserts"]) }],
          placed: [{ courseId: "desserts", place: { kind: "new", slot: 1, afterGroupId: "g3" } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 1, afterGroupId: "g3" } });
  });

  it("uses the first matching draft slot despite line order", () => {
    expect(
      placeFor(
        "desserts",
        context({
          held,
          placed: [
            { courseId: "desserts", place: { kind: "new", slot: 8 } },
            { courseId: "desserts", place: { kind: "new", slot: 2 } },
          ],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 2 } });
  });

  it("keeps using a manually created draft group after all sent groups were fired", () => {
    expect(
      placeFor(
        "mains",
        context({
          placed: [{ courseId: "mains", place: { kind: "new", slot: 3 } }],
        }),
      ),
    ).toEqual({ place: { kind: "new", slot: 3 } });
  });
});

const row = (lineId: string, courseId: string | null): CurrentOrderRow => ({
  billStatus: "open",
  netAmount: "2.00",
  readyAt: null,
  requestedAt: null,
  firedAt: null,
  lineId,
  courseId,
  workingOrderId: "bill1",
  lineNo: 1,
  name: lineId,
  quantity: "1",
  unitPrecision: 0,
  servedQuantity: "0",
  servedAt: null,
  released: false,
  kitchen: null,
  note: null,
  extras: [],
});
const group = (id: string, position: number, state: "held" | "fired" = "held"): OrderGroup => ({
  courseIds: [],
  id,
  position,
  displayNumber: position,
  numberPartyId: "v1",
  state,
  firedAt: state === "held" ? null : "2026-10-16T20:00:00Z",
  remindAt: null,
  lineIds: [],
  summary: id,
});

describe("samePlace", () => {
  const later: Place = { kind: "new", slot: 1, afterGroupId: "g1" };
  it.each<[string, Place | undefined, Place | undefined, boolean]>([
    ["no place and Fire now", undefined, { kind: "fire" }, true],
    ["one new course", later, { ...later }, true],
    ["new courses in other slots", later, { ...later, slot: 2 }, false],
    ["new courses after other groups", later, { kind: "new", slot: 1 }, false],
    ["one held group", { kind: "join", groupId: "g1" }, { kind: "join", groupId: "g1" }, true],
    ["two held groups", { kind: "join", groupId: "g1" }, { kind: "join", groupId: "g2" }, false],
    ["Fire now and a new course", undefined, later, false],
    ["a new course and a held group", later, { kind: "join", groupId: "g1" }, false],
  ])("compares %s", (_, a, b, same) => {
    expect(samePlace(a, b)).toBe(same);
    expect(samePlace(b, a)).toBe(same);
  });
});

describe("heldViews", () => {
  it("keeps the retained course set when the group's dishes are hidden from Sent", () => {
    expect(
      heldViews(null, [{ ...group("g3", 3), courseIds: ["mains", "retained", "mains"] }]),
    ).toEqual([{ id: "g3", position: 3, courseIds: new Set(["mains", "retained"]) }]);
  });

  it("keeps held groups in firing order and collects recorded courses from every bill", () => {
    const current: CurrentOrders = {
      hasGroups: true,
      nextDisplayNumber: 4,
      retainedCourses: [],
      revision: 3,
      reminder: null,
      ungrouped: [row("ungrouped", "desserts")],
      groups: [
        {
          ...group("g3", 3),
          sentAt: "2026-10-16T20:00:00Z",
          sentBy: null,
          rows: [
            row("one", "mains"),
            { ...row("two", "retained"), workingOrderId: "bill2" },
            row("three", "mains"),
            row("drink", null),
          ],
        },
        {
          ...group("g2", 2),
          sentAt: "2026-10-16T20:00:00Z",
          sentBy: null,
          rows: [row("stale", "desserts")],
        },
      ],
    };
    expect(heldViews(current, [group("g3", 3), group("g2", 2, "fired"), group("g1", 1)])).toEqual([
      { id: "g1", position: 1, courseIds: new Set() },
      { id: "g3", position: 3, courseIds: new Set(["mains", "retained"]) },
    ]);
  });

  it("keeps held groups when their rows have not arrived", () => {
    expect(heldViews(null, [group("g3", 3)])).toEqual([
      { id: "g3", position: 3, courseIds: new Set() },
    ]);
  });
});

describe("recovering a missing draft destination", () => {
  it("keeps a manually held mixed course together when its anchor fires", () => {
    const product: TillProduct = {
      id: "dish",
      name: "Dish",
      unitPrice: "2.00",
      pricingUnit: "each",
      category: null,
      allergens: null,
    };
    const place = {
      kind: "new",
      slot: 2,
      afterGroupId: "previous",
      releaseOverride: "hold",
    } as const;
    const lines: OrderLine[] = [
      { product, courseId: "mains", quantity: "1", place },
      { product, courseId: "desserts", quantity: "1", place },
    ];
    const orders: CurrentOrders = {
      revision: 3,
      hasGroups: true,
      nextDisplayNumber: 3,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [],
    };
    const group = (id: string, position: number, state: "held" | "fired") => ({
      id,
      position,
      state,
      displayNumber: position,
      numberPartyId: "party",
      firedAt: null,
      remindAt: null,
      lineIds: [],
      courseIds: [],
      summary: "Earlier dish",
    });
    const { replacements } = replaceInvalidDraftPlaces(lines, courses, "dining", orders, [
      group("previous", 1, "fired"),
      group("next", 3, "held"),
    ]);
    expect([...replacements.values()].map((line) => line.place)).toEqual([
      { kind: "new", slot: 2, beforeGroupId: "next", releaseOverride: "hold" },
      { kind: "new", slot: 2, beforeGroupId: "next", releaseOverride: "hold" },
    ]);
  });

  it("keeps recovered Mains separate from a draft Desserts slot that must follow it", () => {
    const product: TillProduct = {
      id: "dish",
      name: "Dish",
      unitPrice: "2.00",
      pricingUnit: "each",
      category: null,
      allergens: null,
    };
    const lines: OrderLine[] = [
      { product, courseId: "mains", quantity: "1", place: { kind: "join", groupId: "gone" } },
      { product, courseId: "desserts", quantity: "1", place: { kind: "new", slot: 1 } },
    ];
    const orders: CurrentOrders = {
      revision: 3,
      hasGroups: true,
      nextDisplayNumber: 3,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [row("starter", "starters")],
    };
    const { replacements } = replaceInvalidDraftPlaces(lines, courses, "dining", orders, []);
    expect(lines.map((line, index) => replacements.get(index)?.place ?? line.place)).toEqual([
      { kind: "new", slot: 1 },
      { kind: "new", slot: 2 },
    ]);
  });
});
