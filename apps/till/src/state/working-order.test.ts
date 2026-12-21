import { describe, expect, it, vi } from "vitest";
import { WorkingOrderStore } from "./working-order.js";
import { draftLayout } from "./draft-layout.js";
import { DraftStore } from "./draft-sync.js";
import { lineGross, productAsVariant, toWireProductIdentity } from "./order-line.js";
import { toDraftLineInput } from "./draft-lines.js";
import { optionSnapshotOf } from "./held-options.js";
import type { LineSelection, OrderLine, SelectedExtra } from "./working-order.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";

const ROW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// A gross-1.50 espresso.
const coffee: TillProduct = {
  id: "cafe",
  name: "Coffee",
  customerName: { es: "Coffee for guests" },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

// A weight product priced per kg: 10.00/kg gross.
const ham: TillProduct = {
  id: "jamon",
  name: "Ham",
  customerName: { es: "Ham for guests" },
  pricingUnit: "weight",
  unitPrice: "10.00",
  category: "deli",
  allergens: null,
};

function moveSlot(store: WorkingOrderStore, from: number, to: number) {
  const groups = ["g1", "g3"].map((id, position) => ({
    id,
    position,
    state: "held" as const,
    displayNumber: position + 1,
  }));
  const layout = draftLayout({ lines: store.lines, courses: [], groups, locale: "en" });
  const destination = layout.findIndex((group) => group.slot === to);
  store.moveSlot(layout, `new:${from}`, destination + (from < to ? 1 : 0));
}

describe("WorkingOrderStore", () => {
  it.each<[(store: DraftStore) => void, string[]]>([
    [(store) => store.addMerging(coffee, "1"), ["mains", ""]],
    [
      (store) =>
        store.setLineDetails(0, {
          quantity: "1",
          note: "",
          selection: {},
          course: { id: "desserts", value: undefined },
        }),
      ["desserts"],
    ],
    [(store) => store.setLineCourse(0, "drinks"), ["drinks"]],
    [(store) => store.removeLine(0), []],
    [(store) => store.appendLines([{ product: coffee, quantity: "1" }]), ["mains", ""]],
  ])("rechecks placement once after edit %# and before showing it", (edit, courses) => {
    const store = new DraftStore();
    store.loadFrom("draft", [{ product: coffee, quantity: "1", courseId: "mains" }]);
    const calls: [string[], string[]][] = [];
    store.draftPlacement = (before, after) => {
      calls.push([
        [...before.values()].map((id) => id ?? ""),
        after.map((line) => line.courseId ?? ""),
      ]);
      for (const line of after) line.place = { kind: "fire" };
    };
    const shown: OrderLine["place"][][] = [];
    store.subscribe(() => shown.push(store.lines.map((line) => line.place)));
    edit(store);
    expect(calls).toEqual([[["mains"], courses]]);
    expect(shown).toEqual([courses.map(() => ({ kind: "fire" }))]);
    store.removeLines([...store.lines]);
    store.loadFrom("draft", [{ product: coffee, quantity: "1", place: { kind: "new", slot: 5 } }]);
    expect(calls).toHaveLength(1);
    expect(store.lines[0]!.place).toEqual({ kind: "new", slot: 5 });
  });

  it.each(["sending", "locked"] as const)(
    "does not fold a split family while %s holds the saved outbox",
    (gate) => {
      const store = new WorkingOrderStore();
      store.loadFrom("draft", [
        { product: { ...coffee, menuItemId: "offer-cafe" }, quantity: "2" },
      ]);
      store.splitLine(0);
      const before = [...store.lines];
      store.markPersisted();
      if (gate === "sending") store.sending = true;
      else store.lockEdits();
      let changes = 0;
      store.subscribe(() => changes++);
      store.foldSplitFamily(before[0]!);
      expect(store.lines).toHaveLength(2);
      expect(store.lines.every((line, index) => line === before[index])).toBe(true);
      expect(store.lines.map((line) => line.quantity)).toEqual(["1", "1"]);
      expect(store.total).toBe("3.00");
      expect(store.dirty).toBe(false);
      expect(changes).toBe(0);
    },
  );

  it("keeps a locked draft unchanged on Add portion and Undo", () => {
    const store = new WorkingOrderStore();
    const empty = store.snapshotForUndo();
    store.addProduct(coffee, "1");
    const release = store.lockEdits();
    store.addPortionOf(store.lines[0]!);
    expect(store.total).toBe("1.50");
    store.restoreLines(empty);
    expect(store.total).toBe("1.50");
    release();
    store.restoreLines(empty);
    expect(store.lines).toHaveLength(0);
  });

  it("adds a single portion beside its dish without reusing the saved draft ID", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [
      { product: coffee, quantity: "2", draftLineId: "saved", note: "Decaf" },
      { product: coffee, quantity: "1", note: "Regular" },
    ]);
    store.markPersisted();
    store.addPortionOf(store.lines[0]!);
    expect(
      store.lines.map(({ quantity, draftLineId, note }) => [quantity, draftLineId, note]),
    ).toEqual([
      ["2", "saved", "Decaf"],
      ["1", undefined, "Decaf"],
      ["1", undefined, "Regular"],
    ]);
    expect(store.dirty).toBe(true);
    expect(store.total).toBe("6.00");
  });

  it("folds matching saved portions and keeps a second matching pair available", () => {
    const store = new WorkingOrderStore();
    const product = { ...coffee, menuItemId: "offer-cafe" };
    const ids = ["cup-one", "cup-two", "cup-three", "cup-four"];
    store.loadFrom("parked", [
      { product, quantity: "4", workingOrderLineId: ids[0], portionLineIds: ids },
    ]);
    store.splitLine(0);
    const [first, second, , fourth] = store.lines;
    second!.optionSnapshots = fourth!.optionSnapshots = [
      {
        listName: { en: "Milk" },
        listCustomerName: null,
        listKitchenName: null,
        labelName: { en: "Oat milk" },
        labelCustomerName: null,
        labelKitchenName: null,
      },
    ];
    store.foldSplitFamily(first!);
    expect(
      store.lines.map(({ workingOrderLineId, portionLineIds }) => [
        workingOrderLineId,
        portionLineIds,
      ]),
    ).toEqual([
      [ids[0], [ids[0], ids[2]]],
      [ids[1], undefined],
      [ids[3], undefined],
    ]);
    expect(store.portionsOf(second!)).toEqual([second, fourth]);
    expect(store.splitFamily(second!)).toEqual([second, fourth]);
    expect(store.splitFamily(first!)).toBeUndefined();
    expect(store.total).toBe("6.00");
  });

  it("keeps an edited quantity on its saved portion when the other two fold", () => {
    const store = new WorkingOrderStore();
    const product = { ...coffee, menuItemId: "offer-cafe" };
    store.loadFrom("parked", [
      {
        product,
        quantity: "3",
        workingOrderLineId: "cup-one",
        portionLineIds: ["cup-one", "cup-two", "cup-three"],
      },
    ]);
    store.splitLine(0);
    const [first, second] = store.lines;
    store.setLineQuantity(1, "2");
    store.foldSplitFamily(second!);
    expect(store.lines).toHaveLength(3);
    store.foldSplitFamily(first!);
    expect(store.lines).toEqual([
      expect.objectContaining({
        workingOrderLineId: "cup-one",
        quantity: "2",
        portionLineIds: ["cup-one", "cup-three"],
      }),
      expect.objectContaining({ workingOrderLineId: "cup-two", quantity: "2", noMerge: true }),
    ]);
    expect(store.portionsOf(second!)).toBeUndefined();
    expect(store.total).toBe("6.00");
  });

  it("does not fold an ordinary row with no split family", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [{ product: coffee, quantity: "2" }]);
    const line = store.lines[0]!;
    let changes = 0;
    store.subscribe(() => changes++);
    store.foldSplitFamily(line);
    expect(store.lines[0]).toBe(line);
    expect(store.lines).toHaveLength(1);
    expect(line.quantity).toBe("2");
    expect(store.dirty).toBe(false);
    expect(changes).toBe(0);
  });

  it.each(["placement", "slot", "station", "adoption"] as const)(
    "keeps remaining dishes unchanged when a %s target has disappeared",
    (action) => {
      const store = new WorkingOrderStore();
      store.loadFrom("draft", [
        { product: coffee, quantity: "2", place: { kind: "new", slot: 1 } },
      ]);
      const line = store.lines[0]!;
      let changes = 0;
      store.subscribe(() => changes++);
      if (action === "placement") store.setLinePlaces([3], { kind: "new", slot: 2 }, { from: 1 });
      if (action === "slot") moveSlot(store, 3, 1);
      if (action === "station") store.setLineMakeAt(3, "bar");
      if (action === "adoption") store.adoptLines(new Map([[3, { ...line, quantity: "9" }]]));
      expect(store.lines).toHaveLength(1);
      expect(store.lines[0]).toBe(line);
      expect(line.quantity).toBe("2");
      expect(line.place).toEqual({ kind: "new", slot: 1 });
      expect(line.makeAt).toBeUndefined();
      if (action !== "adoption") {
        expect(store.dirty).toBe(false);
        expect(changes).toBe(0);
      }
    },
  );

  it("appends already-chosen lines as one unsaved edit, merging none of them", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [{ product: coffee, quantity: "1" }]);
    expect(store.dirty).toBe(false);
    let changes = 0;
    store.subscribe(() => changes++);
    const total = store.total;
    store.appendLines([
      { product: coffee, quantity: "2", note: "decaf", courseId: "mains", noMerge: true },
      { product: coffee, quantity: "1" },
    ]);
    expect(
      store.lines.map(({ quantity, note, courseId, noMerge }) => ({
        quantity,
        note,
        courseId,
        noMerge,
      })),
    ).toEqual([
      { quantity: "1", note: undefined, courseId: undefined, noMerge: undefined },
      { quantity: "2", note: "decaf", courseId: "mains", noMerge: true },
      { quantity: "1", note: undefined, courseId: undefined, noMerge: undefined },
    ]);
    expect(store.dirty).toBe(true);
    expect(store.id).toBe("draft");
    expect(store.total).not.toEqual(total);
    expect(changes).toBe(1);
  });

  it.each(["sending", "reload"] as const)(
    "does not append chosen lines while %s holds edits",
    (gate) => {
      const store = new WorkingOrderStore();
      if (gate === "sending") store.sending = true;
      else store.lockEdits();
      let changes = 0;
      store.subscribe(() => changes++);
      store.appendLines([{ product: coffee, quantity: "1" }]);
      expect(store.lines).toEqual([]);
      expect(store.dirty).toBe(false);
      expect(changes).toBe(0);
    },
  );

  it("appending no lines is no edit", () => {
    const store = new WorkingOrderStore();
    let changes = 0;
    store.subscribe(() => changes++);
    store.appendLines([]);
    expect(store.dirty).toBe(false);
    expect(changes).toBe(0);
  });

  it("appends already-chosen lines as one unsaved edit without merging their places or metadata", () => {
    const store = new WorkingOrderStore();
    let changes = 0;
    store.subscribe(() => changes++);
    const lines: OrderLine[] = [
      {
        product: coffee,
        quantity: "2",
        note: "decaf",
        courseId: "mains",
        noMerge: true,
        place: { kind: "new", slot: 2 },
      },
      { product: coffee, quantity: "1", place: { kind: "fire" } },
    ];
    store.appendLines(lines);
    expect(
      store.lines.map(({ product, quantity, note, courseId, noMerge, place }) => ({
        productId: product.id,
        quantity,
        note,
        courseId,
        noMerge,
        place,
      })),
    ).toEqual([
      {
        productId: "cafe",
        quantity: "2",
        note: "decaf",
        courseId: "mains",
        noMerge: true,
        place: { kind: "new", slot: 2 },
      },
      {
        productId: "cafe",
        quantity: "1",
        note: undefined,
        courseId: undefined,
        noMerge: undefined,
        place: { kind: "fire" },
      },
    ]);
    expect(store.dirty).toBe(true);
    expect(changes).toBe(1);
  });

  it.each(["sending", "reload"] as const)(
    "does not append chosen lines while %s holds edits",
    (gate) => {
      const store = new WorkingOrderStore();
      if (gate === "sending") store.sending = true;
      else store.lockEdits();
      let changes = 0;
      store.subscribe(() => changes++);
      store.appendLines([{ product: coffee, quantity: "1" }]);
      expect(store.lines).toEqual([]);
      expect(store.dirty).toBe(false);
      expect(changes).toBe(0);
    },
  );

  it("moves selected lines together, shifts later slots and emits one change", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [
      { product: coffee, quantity: "1", place: { kind: "fire" } },
      { product: coffee, quantity: "1", place: { kind: "new", slot: 2, afterGroupId: "g3" } },
      { product: coffee, quantity: "1", place: { kind: "new", slot: 4 } },
    ]);
    let changes = 0;
    store.subscribe(() => changes++);
    store.setLinePlaces([0, 2], { kind: "new", slot: 2, afterGroupId: "g1" }, { from: 2 });
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2, afterGroupId: "g1" },
      { kind: "new", slot: 3, afterGroupId: "g3" },
      { kind: "new", slot: 2, afterGroupId: "g1" },
    ]);
    expect(store.dirty).toBe(true);
    expect(changes).toBe(1);
  });

  it("inserts a slot after Fire now, or an existing slot, keeping group anchors", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [
      { product: coffee, quantity: "1", place: { kind: "new", slot: 1, afterGroupId: "g3" } },
      { product: coffee, quantity: "1", place: { kind: "new", slot: 2 } },
      { product: coffee, quantity: "1", place: { kind: "join", groupId: "g3" } },
    ]);
    let changes = 0;
    store.subscribe(() => changes++);
    expect(store.insertSlotAfter(null)).toBe(1);
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2, afterGroupId: "g3" },
      { kind: "new", slot: 3 },
      { kind: "join", groupId: "g3" },
    ]);
    expect(changes).toBe(1);
    expect(store.insertSlotAfter(2)).toBe(3);
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2, afterGroupId: "g3" },
      { kind: "new", slot: 4 },
      { kind: "join", groupId: "g3" },
    ]);
    expect(changes).toBe(2);
  });

  it.each([
    [1, 3, [3, 1, 2]],
    [3, 1, [2, 3, 1]],
  ])("moves slot %s to %s without merging or changing line order", (from, to, slots) => {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "draft",
      [1, 2, 3].map((slot) => ({
        product: coffee,
        quantity: "1",
        place: { kind: "new" as const, slot, afterGroupId: "g3" },
      })),
    );
    let changes = 0;
    store.subscribe(() => changes++);
    moveSlot(store, from as number, to as number);
    expect(store.lines.map((line) => line.place)).toEqual(
      (slots as number[]).map((slot) => ({
        kind: "new",
        slot,
        afterGroupId: "g3",
        ...(slot === to ? { releaseOverride: "hold" } : {}),
      })),
    );
    expect(store.lines.map((line) => line.quantity)).toEqual(["1", "1", "1"]);
    expect(changes).toBe(1);
  });

  it("keeps a split line's place and moves one split without moving its siblings", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [{ product: coffee, quantity: "3", place: { kind: "new", slot: 2 } }]);
    store.splitLine(0);
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2 },
      { kind: "new", slot: 2 },
      { kind: "new", slot: 2 },
    ]);
    store.setLinePlaces([1], { kind: "fire" });
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2 },
      { kind: "fire" },
      { kind: "new", slot: 2 },
    ]);
    expect(store.lines.map((line) => ({ quantity: line.quantity, noMerge: line.noMerge }))).toEqual(
      [
        { quantity: "1", noMerge: true },
        { quantity: "1", noMerge: true },
        { quantity: "1", noMerge: true },
      ],
    );
  });

  it.each([
    [
      1,
      2,
      [
        { kind: "new", slot: 2, afterGroupId: "g3", releaseOverride: "hold" },
        { kind: "new", slot: 1, afterGroupId: "g3" },
      ],
    ],
    [
      2,
      1,
      [
        { kind: "new", slot: 2, afterGroupId: "g1" },
        { kind: "new", slot: 1, afterGroupId: "g1", releaseOverride: "hold" },
      ],
    ],
  ])("moves slot %s to %s at the destination's held-group anchor", (from, to, places) => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [
      { product: coffee, quantity: "1", place: { kind: "new", slot: 1, afterGroupId: "g1" } },
      { product: coffee, quantity: "1", place: { kind: "new", slot: 2, afterGroupId: "g3" } },
    ]);
    moveSlot(store, from as number, to as number);
    expect(store.lines.map((line) => line.place)).toEqual(places);
  });

  it("keeps placement edits out while sending", () => {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "draft",
      [1, 2].map((slot) => ({ product: coffee, quantity: "1", place: { kind: "new", slot } })),
    );
    store.sending = true;
    let changes = 0;
    store.subscribe(() => changes++);
    store.setLinePlaces([0], { kind: "fire" });
    store.insertSlotAfter(null);
    moveSlot(store, 1, 2);
    expect(store.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
    expect(store.dirty).toBe(false);
    expect(changes).toBe(0);
  });

  it("can move an anchored slot to a group after all held groups", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [
      { product: coffee, quantity: "1", place: { kind: "new", slot: 1, afterGroupId: "g1" } },
      { product: coffee, quantity: "1", place: { kind: "new", slot: 2 } },
    ]);
    moveSlot(store, 1, 2);
    expect(store.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2, releaseOverride: "hold" },
      { kind: "new", slot: 1 },
    ]);
  });

  it("leaves a course in place when asked to move past a join whose course fired", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [
      { product: coffee, quantity: "1", place: { kind: "new", slot: 1 } },
      { product: coffee, quantity: "1", place: { kind: "join", groupId: "fired" } },
    ]);
    const groups = [{ id: "fired", state: "fired" as const, position: 1, displayNumber: 1 }];
    const layout = draftLayout({ lines: store.lines, courses: [], groups, locale: "en" });
    expect(store.moveSlot(layout, "new:1", 2)).toBeUndefined();
    expect(store.dirty).toBe(false);
    expect(store.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
  });

  it.each(["addProduct", "addMerging"] as const)(
    "period selection refuses %s after the picker opened",
    (method) => {
      const store = new WorkingOrderStore();
      let selectable = true;
      store.canSelectProduct = () => selectable;
      store[method](coffee, "1");
      selectable = false;
      const refusals: unknown[] = [];
      store.on("refused", (value) => refusals.push(value));
      store[method](coffee, "1");
      expect(store.lines).toEqual([{ product: coffee, quantity: "1" }]);
      expect(refusals).toEqual([{ code: "menu_period.not_running" }]);
    },
  );

  it("period selection refuses increases but keeps decreases, unchanged quantity and removal", () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    store.canSelectProduct = () => false;
    const refusals: unknown[] = [];
    store.on("refused", (value) => refusals.push(value));
    store.setLineQuantity(0, "3");
    expect(store.lines[0]?.quantity).toBe("2");
    expect(refusals).toEqual([{ code: "menu_period.not_running" }]);
    store.setLineQuantity(0, "2");
    store.setLineQuantity(0, "1");
    expect(store.lines[0]?.quantity).toBe("1");
    expect(refusals).toHaveLength(1);
    store.removeLine(0);
    expect(store.lines).toEqual([]);
  });

  it("adds an each line and prices it by its quantity", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "2");
    expect(s.total).toBe("3.00");
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "2" });
  });

  it("prices a weight line by its kg quantity", () => {
    const s = new WorkingOrderStore();
    s.addProduct(ham, "0.320"); // 10.00 × 0.320 = 3.20
    expect(s.total).toBe("3.20");
  });

  it("rejects an invalid unit quantity before changing basket state", () => {
    const s = new WorkingOrderStore();
    expect(() => s.addProduct(coffee, "0.5")).toThrowError(
      expect.objectContaining({ code: "quantity.invalid", params: { reason: "precision" } }),
    );
    expect(s.lines).toEqual([]);

    s.addProduct(coffee, "1");
    expect(() => s.setLineQuantity(0, "1.5")).toThrowError(
      expect.objectContaining({ code: "quantity.invalid", params: { reason: "precision" } }),
    );
    expect(s.lines[0]!.quantity).toBe("1");
    expect(s.total).toBe("1.50");
  });

  it("attaches a per-line note carried on the selection", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1", { note: "no mayo" });
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "1", note: "no mayo" });
  });

  it("omits the note key when the selection is absent or names nothing", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1");
    s.addProduct(coffee, "1", {});
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "1" });
    expect(s.lines[1]).toEqual({ product: coffee, quantity: "1" });
  });

  it("previews an empty basket as a zero total", () => {
    const s = new WorkingOrderStore();
    expect(s.total).toBe("0");
    expect(s.lines).toHaveLength(0);
  });

  it("totals a product without changing its source facts", () => {
    const product = {
      id: "dish",
      name: "Staff dish",
      customerName: { fr: "Other dish" },
      variantId: "variant",
      variantName: "Staff large",
      variantCustomerName: { es: "Requested large" },
      unitPrice: "12.10",
      category: null,
      allergens: null,
      unit: {
        id: "unit",
        staffName: "Staff portion",
        staffAbbreviation: "sp",
        name: { fr: "Other portion" },
        abbreviation: { fr: "op" },
        precision: 0,
        hardwareUnit: null,
      },
    };
    const before = structuredClone(product);
    const store = new WorkingOrderStore();
    store.addProduct(product, "2");
    expect(store.total).toBe("24.20");
    expect(product).toEqual(before);
  });

  describe("a hold on edits until the basket is loaded again", () => {
    it("outlasts a short lock's release, and refuses additions", () => {
      const store = new WorkingOrderStore();
      store.loadFrom("held-1", [{ product: coffee, quantity: "1" }]);
      store.holdEditsUntilLoad();
      const unlock = store.lockEdits();
      unlock();
      expect(store.editsLocked).toBe(true);
      expect(store.addProduct(coffee, "1")).toBeFalsy();
      expect(store.lines).toHaveLength(1);
    });

    it("ends when the basket is loaded again", () => {
      const store = new WorkingOrderStore();
      store.loadFrom("held-1", [{ product: coffee, quantity: "1" }]);
      store.holdEditsUntilLoad();
      store.loadFrom("held-1", [{ product: coffee, quantity: "1" }]);
      expect(store.editsLocked).toBe(false);
    });

    it("ends when the basket is cleared", () => {
      const store = new WorkingOrderStore();
      store.holdEditsUntilLoad();
      store.clear();
      expect(store.editsLocked).toBe(false);
    });

    it("says why it holds: the latest cause, and none once it ends", () => {
      const store = new WorkingOrderStore();
      expect(store.editsHeldFor).toBeNull();
      store.holdEditsUntilLoad("card_unanswered");
      expect(store.editsHeldFor).toBe("card_unanswered");
      store.holdEditsUntilLoad();
      expect(store.editsHeldFor).toBe("unread");
      store.holdEditsUntilLoad("card_unanswered");
      store.loadFrom("held-1", []);
      expect(store.editsHeldFor).toBeNull();
    });
  });

  it("notifies subscribers on add and on clear, then empties the lines", () => {
    const s = new WorkingOrderStore();
    let n = 0;
    s.subscribe(() => n++);
    s.addProduct(coffee, "1");
    s.clear();
    expect(n).toBe(2);
    expect(s.lines).toHaveLength(0);
  });

  it("removeLine drops one line by index and notifies", () => {
    const s = new WorkingOrderStore();
    let n = 0;
    s.subscribe(() => n++);
    s.addProduct(coffee, "1");
    s.addProduct(ham, "0.100");
    s.removeLine(0);
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]?.product).toBe(ham);
    expect(n).toBe(3); // two adds + one remove
  });

  it("setLineQuantity updates the line's quantity, re-prices the total, marks dirty and notifies", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }]); // clean baseline, total 1.50
    expect(s.total).toBe("1.50");
    expect(s.dirty).toBe(false);
    let n = 0;
    s.subscribe(() => n++);
    s.setLineQuantity(0, "3");
    expect(s.lines[0]?.quantity).toBe("3");
    expect(s.total).toBe("4.50"); // 1.50 × 3
    expect(s.dirty).toBe(true); // a quantity change is a line edit
    expect(n).toBe(1);
  });

  it("charges the box's total for a saved order until a line changes", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "2" }], undefined, 4);
    s.holdBoxTotal("2.70");
    expect(s.total).toBe("2.70");
    s.setLineQuantity(0, "3");
    expect(s.total).toBe("4.50"); // 1.50 × 3
  });

  it("expects the box to total an edited saved order at its total moved by the lines' change", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "2" }], undefined, 4);
    s.holdBoxTotal("2.70");
    expect(s.expectedTotal).toBe("2.70");
    s.setLineQuantity(0, "3");
    expect(s.expectedTotal).toBe("4.20"); // 2.70 + 1.50
    s.markSaved(5);
    expect(s.expectedTotal, "the box's figure is out of date once the edit is saved").toBe("4.50");
  });

  it("charges the lines' sum once a save moves the revision past the box's read", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "2" }], undefined, 4);
    s.holdBoxTotal("2.70");
    s.markSaved(5);
    expect(s.total).toBe("3.00");
  });

  it("keeps the box's total through a save that leaves the order's price alone", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "2" }], undefined, 4);
    s.holdBoxTotal("2.70");
    s.markChoiceSaved(5);
    expect(s.revision).toBe(5);
    expect(s.total).toBe("2.70");
    s.markSaved(6);
    expect(s.total).toBe("3.00");
    s.markChoiceSaved(7);
    expect(s.total, "a figure already out of date stays out of date").toBe("3.00");
  });

  it("forgets the box's total when another copy is loaded or the basket is cleared", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "2" }], undefined, 4);
    s.holdBoxTotal("2.70");
    s.loadFrom("held-1", [{ product: coffee, quantity: "2" }], undefined, 4);
    expect(s.total).toBe("3.00");
    s.holdBoxTotal("2.70");
    s.adoptSaved([{ product: coffee, quantity: "2" }], 4);
    expect(s.total).toBe("3.00");
    s.holdBoxTotal("2.70");
    s.clear();
    s.addProduct(coffee, "2");
    expect(s.total).toBe("3.00");
  });

  it("setLineQuantity is a true no-op for an out-of-range index — no mutation, no notification", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }]); // clean baseline
    let n = 0;
    s.subscribe(() => n++);
    s.setLineQuantity(-1, "5");
    s.setLineQuantity(3, "5"); // past the end
    expect(s.lines[0]?.quantity).toBe("1");
    expect(s.dirty).toBe(false);
    expect(n).toBe(0);
  });

  it("removeLine is a true no-op for an out-of-range index — no mutation, no notification", () => {
    const s = new WorkingOrderStore();
    let n = 0;
    s.subscribe(() => n++);
    s.addProduct(coffee, "1");
    s.addProduct(ham, "0.100");
    const notificationsAfterAdds = n;

    s.removeLine(-1); // splice(-1, 1) would otherwise drop the LAST line
    s.removeLine(5); // past the end

    expect(s.lines).toHaveLength(2);
    expect(s.lines[0]?.product).toBe(coffee);
    expect(s.lines[1]?.product).toBe(ham);
    expect(n).toBe(notificationsAfterAdds);
  });

  it("setLineExtras attaches a note to a fast-added line, marks dirty and notifies", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }]); // clean baseline
    expect(s.dirty).toBe(false);
    let n = 0;
    s.subscribe(() => n++);
    s.setLineExtras(0, { note: "no onion" });
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "1", note: "no onion" });
    expect(s.dirty).toBe(true);
    expect(n).toBe(1);
  });

  it("setLineExtras touches only the keys the caller names, leaving an unnamed note alone", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1", { note: "keep me" });
    // The update is keyed on the PRESENCE of `note`: an absent key means "unchanged".
    s.setLineExtras(0, {});
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "1", note: "keep me" });
  });

  it("setLineExtras trims a whitespace-only note away (omission discipline)", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1", { note: "old note" });
    s.setLineExtras(0, { note: "   " });
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "1" });
  });

  it("setLineExtras is a true no-op for an out-of-range index — no mutation, no notification", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }]); // clean baseline
    let n = 0;
    s.subscribe(() => n++);
    s.setLineExtras(-1, { note: "x" });
    s.setLineExtras(3, { note: "x" }); // past the end
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "1" });
    expect(s.dirty).toBe(false);
    expect(n).toBe(0);
  });

  it("setLineExtras with the note key present but undefined clears the stored note", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1", { note: "no sugar" });
    s.setLineExtras(0, { note: undefined });
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "1" });
  });

  it("setLineDetails is a true no-op for an out-of-range index — no mutation, no notification", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }]);
    let n = 0;
    s.subscribe(() => n++);
    const selection = { options: [{ listId: "l", labelId: "x" }] };
    expect(s.setLineDetails(-1, { quantity: "1", note: "", selection })).toBe(false);
    expect(s.setLineDetails(3, { quantity: "1", note: "", selection })).toBe(false);
    expect(s.lines[0]).toEqual({ product: coffee, quantity: "1" });
    expect(s.dirty).toBe(false);
    expect(n).toBe(0);
  });

  describe("a reopened line's changed variant", () => {
    const sized: TillProduct = {
      ...coffee,
      menuItemId: "mi-cafe",
      variants: [
        {
          ...sellingValuesOf(coffee),
          id: "v-small",
          name: "Small",
          unitPrice: "1.50",
          available: true,
        },
        {
          ...sellingValuesOf(coffee),
          id: "v-large",
          name: "Large",
          unitPrice: "2.50",
          available: true,
        },
      ],
    };
    const small = productAsVariant(sized, sized.variants![0]!);
    const large = productAsVariant(sized, sized.variants![1]!);

    const swaps = (quantity: string) =>
      [
        [
          "setLineDetails",
          (s: WorkingOrderStore) =>
            s.setLineDetails(0, { quantity, note: "", selection: {}, product: large }),
        ],
      ] as const;

    function watched(quantity: string): {
      s: WorkingOrderStore;
      refusals: unknown[];
      changes: unknown[];
    } {
      const s = new WorkingOrderStore();
      s.loadFrom("held-1", [{ product: small, quantity }]);
      const refusals: unknown[] = [];
      const changes: unknown[] = [];
      s.on("refused", (value) => refusals.push(value));
      s.on("changed", () => changes.push(true));
      return { s, refusals, changes };
    }

    it.each(swaps("2"))("%s carries it into the line and what is sent", (_, change) => {
      const { s } = watched("2");
      expect(change(s)).toBe(true);
      expect(s.lines[0]!.product).toEqual(large);
      expect(s.total).toBe("5.00");
      expect(s.dirty).toBe(true);
      expect(toDraftLineInput(s.lines[0]!).variantId).toBe("v-large");
      expect(toWireProductIdentity(s.lines[0]!.product).variantId).toBe("v-large");
    });

    it.each(swaps("1"))(
      "%s refuses it while the line's menu cannot be ordered from, changing nothing",
      (_, change) => {
        const { s, refusals, changes } = watched("1");
        s.canSelectProduct = () => false;
        expect(change(s)).toBe(false);
        expect(refusals).toEqual([{ code: "menu_period.not_running" }]);
        expect(s.lines[0]!.product).toEqual(small);
        expect(s.dirty).toBe(false);
        expect(changes).toEqual([]);
      },
    );

    it("keeps taking a note on a line whose menu cannot be ordered from, its variant unchanged", () => {
      const { s, refusals } = watched("1");
      s.canSelectProduct = () => false;
      expect(
        s.setLineDetails(0, { quantity: "1", note: "Hot", selection: {}, product: small }),
      ).toBe(true);
      expect(s.lines[0]).toEqual({ product: small, quantity: "1", note: "Hot" });
      expect(refusals).toEqual([]);
    });

    it("keeps taking answers on a line whose menu cannot be ordered from, its variant unchanged", () => {
      const { s, refusals } = watched("1");
      s.canSelectProduct = () => false;
      const options = [{ listId: "l", labelId: "x" }];
      expect(s.setLineDetails(0, { quantity: "1", note: "", selection: { options } })).toBe(true);
      expect(s.lines[0]!.product).toEqual(small);
      expect(s.lines[0]!.options).toEqual(options);
      expect(refusals).toEqual([]);
    });
  });

  it("stops notifying once the subscription is disposed", () => {
    const s = new WorkingOrderStore();
    let n = 0;
    const unsubscribe = s.subscribe(() => n++);
    s.addProduct(coffee, "1");
    unsubscribe();
    s.addProduct(coffee, "1");
    expect(n).toBe(1);
  });

  it("supports independent subscribers on the changed channel", () => {
    const s = new WorkingOrderStore();
    let a = 0;
    let b = 0;
    s.subscribe(() => a++);
    s.subscribe(() => b++);
    s.addProduct(coffee, "1");
    expect(a).toBe(1);
    expect(b).toBe(1);
  });

  it("broadcasts a product-selected event through the same channel API", () => {
    const s = new WorkingOrderStore();
    const seen: TillProduct[] = [];
    s.on("product-selected", (p) => seen.push(p as TillProduct));
    s.emit("product-selected", coffee);
    expect(seen).toEqual([coffee]);
    // Selecting a product is a broadcast, not a mutation: it must not touch the basket.
    expect(s.lines).toHaveLength(0);
  });

  it("emitting an event with no listeners is a no-op", () => {
    const s = new WorkingOrderStore();
    expect(() => s.emit("product-selected", coffee)).not.toThrow();
  });

  it("is a plain store with no session coupling — instances are independent", () => {
    const a = new WorkingOrderStore();
    const b = new WorkingOrderStore();
    a.addProduct(coffee, "1");
    expect(a.lines).toHaveLength(1);
    expect(b.lines).toHaveLength(0);
  });

  it("mints a uuid id for a fresh store, unique per instance", () => {
    const a = new WorkingOrderStore();
    const b = new WorkingOrderStore();
    expect(a.id).toMatch(ROW_ID);
    expect(b.id).toMatch(ROW_ID);
    expect(a.id).not.toBe(b.id); // a new basket is a new working order
  });

  it("clear() mints a fresh id and empties the lines", () => {
    const s = new WorkingOrderStore();
    const before = s.id;
    s.addProduct(coffee, "1");
    s.clear();
    expect(s.id).not.toBe(before); // a cleared basket is a new working order
    expect(s.id).toMatch(ROW_ID);
    expect(s.lines).toHaveLength(0);
  });

  it("loadFrom replaces the basket — id, lines, total and label", () => {
    const s = new WorkingOrderStore();
    s.addProduct(ham, "0.100"); // a pre-existing line that loadFrom must drop
    // Read total BEFORE loadFrom so the cache is populated; otherwise the re-price assertion below
    // could not see a missing invalidation.
    expect(s.total).toBe("1.00");
    const lines: OrderLine[] = [
      { product: coffee, quantity: "2" }, // 1.50 × 2 = 3.00
      { product: ham, quantity: "0.320" }, // 10.00 × 0.320 = 3.20
    ];
    s.loadFrom("held-123", lines, "Table 4");
    expect(s.id).toBe("held-123");
    expect(s.label).toBe("Table 4");
    expect(s.lines).toEqual(lines);
    expect(s.total).toBe("6.20");
  });

  it("keeps the loaded id when a product is added after loadFrom — only clear() re-mints", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-abc", [{ product: coffee, quantity: "1" }]);
    s.addProduct(ham, "0.100");
    expect(s.id).toBe("held-abc");
    expect(s.lines).toHaveLength(2);
  });

  it("loadFrom notifies subscribers once", () => {
    const s = new WorkingOrderStore();
    let n = 0;
    s.subscribe(() => n++);
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }], "Bar");
    expect(n).toBe(1);
  });

  it("loadFrom without a label clears any prior label", () => {
    const s = new WorkingOrderStore();
    s.label = "old";
    s.loadFrom("held-2", [{ product: coffee, quantity: "1" }]);
    expect(s.label).toBeUndefined();
  });

  it("set label updates the label and notifies subscribers so a header can re-render", () => {
    const s = new WorkingOrderStore();
    let n = 0;
    s.subscribe(() => n++);
    expect(s.label).toBeUndefined();
    s.label = "Table 7";
    expect(s.label).toBe("Table 7");
    expect(n).toBe(1);
  });

  it("a fresh store is not persisted", () => {
    const s = new WorkingOrderStore();
    expect(s.persisted).toBe(false);
  });

  it("markPersisted flips persisted to true, without notifying (not a rendering concern)", () => {
    const s = new WorkingOrderStore();
    let n = 0;
    s.subscribe(() => n++);
    s.markPersisted();
    expect(s.persisted).toBe(true);
    expect(n).toBe(0);
  });

  it("loadFrom marks the store persisted — a retrieved order already exists server-side", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }]);
    expect(s.persisted).toBe(true);
  });

  it("clear() resets persisted to false — a fresh basket is not yet parked", () => {
    const s = new WorkingOrderStore();
    s.markPersisted();
    s.clear();
    expect(s.persisted).toBe(false);
  });

  it("a fresh store is not dirty", () => {
    const s = new WorkingOrderStore();
    expect(s.dirty).toBe(false);
  });

  it("addProduct and removeLine mark the basket dirty", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1");
    expect(s.dirty).toBe(true);
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }]); // reset to a clean retrieved state
    expect(s.dirty).toBe(false);
    s.removeLine(0);
    expect(s.dirty).toBe(true);
  });

  it("loadFrom starts a retrieved basket CLEAN, even over a prior edit", () => {
    const s = new WorkingOrderStore();
    s.addProduct(ham, "0.100"); // a prior edit → dirty
    expect(s.dirty).toBe(true);
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }], "Table 4");
    expect(s.dirty).toBe(false);
  });

  it("a label change is NOT a line edit — it does not mark the basket dirty", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("held-1", [{ product: coffee, quantity: "1" }]);
    s.label = "Table 9";
    expect(s.dirty).toBe(false);
  });

  it("markPersisted and clear reset dirty to false", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1");
    s.markPersisted(); // a just-parked basket matches the server → clean
    expect(s.dirty).toBe(false);
    s.addProduct(coffee, "1");
    s.clear(); // a fresh empty basket is clean
    expect(s.dirty).toBe(false);
  });

  describe("a basket refreshed against a new menu version", () => {
    it("endEditsHold ends a hold without loading, notifying only when it held", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "1");
      const changed = vi.fn();
      s.subscribe(changed);
      s.endEditsHold();
      expect(changed).not.toHaveBeenCalled();
      s.holdEditsUntilLoad("card_unanswered");
      changed.mockClear();
      s.endEditsHold();
      expect(s.editsHeld).toBe(false);
      expect(s.editsLocked).toBe(false);
      expect(changed).toHaveBeenCalledOnce();
      expect(s.lines).toHaveLength(1);
    });

    it("adoptLines replaces the named lines, re-prices the total, marks dirty and notifies", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "2");
      s.addProduct(ham, "0.500");
      s.markPersisted();
      let notified = 0;
      s.subscribe(() => notified++);
      s.adoptLines(new Map([[0, { product: { ...coffee, unitPrice: "1.20" }, quantity: "2" }]]));
      expect(s.lines[0]!.product.unitPrice).toBe("1.20");
      expect(s.lines[1]!.product).toBe(ham);
      expect(s.total).toBe("7.40");
      expect(s.dirty).toBe(true);
      expect(notified).toBe(1);
    });

    it("adoptLines keeps each line's identity, so what is keyed on a line survives", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "1");
      const [line] = s.lines;
      s.adoptLines(new Map([[0, { product: { ...coffee, unitPrice: "1.20" }, quantity: "1" }]]));
      expect(s.lines[0]).toBe(line);
      expect(line!.product.unitPrice).toBe("1.20");
    });

    it("removeLines takes out exactly the named lines, whatever was added since", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "1");
      s.addProduct(ham, "0.500");
      const sent = s.lines.slice(0, 1);
      s.addProduct(coffee, "2");
      let notified = 0;
      s.subscribe(() => notified++);
      s.removeLines(sent);
      expect(s.lines.map((line) => [line.product.id, line.quantity])).toEqual([
        ["jamon", "0.500"],
        ["cafe", "2"],
      ]);
      expect(notified).toBe(1);
    });

    it("refuses every staff edit while it is being sent, and takes them again once it is not", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "1", { note: "no sugar" });
      let notified = 0;
      s.subscribe(() => notified++);
      s.sending = true;
      expect(notified).toBe(1);
      s.addProduct(ham, "0.500");
      s.setLineQuantity(0, "2");
      s.setLineExtras(0, { note: "with ice" });
      expect(
        s.setLineDetails(0, {
          quantity: "1",
          note: "no sugar",
          selection: { options: [{ listId: "l", labelId: "x" }] },
        }),
      ).toBe(false);
      s.removeLine(0);
      expect(s.lines).toEqual([{ product: coffee, quantity: "1", note: "no sugar" }]);
      s.sending = false;
      s.setLineQuantity(0, "2");
      expect(s.lines[0]!.quantity).toBe("2");
    });

    it("setBlocked marks and clears lines, notifying only when a mark changed, never marking dirty", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "1");
      s.addProduct(ham, "0.500");
      s.markPersisted();
      let notified = 0;
      s.subscribe(() => notified++);
      s.setBlocked([undefined, "unavailable"]);
      expect(s.lines.map((line) => line.blocked)).toEqual([undefined, "unavailable"]);
      expect(notified).toBe(1);
      s.setBlocked([undefined, "unavailable"]);
      expect(notified).toBe(1);
      s.setBlocked([undefined, undefined]);
      expect(s.lines[1]).not.toHaveProperty("blocked");
      expect(notified).toBe(2);
      expect(s.dirty).toBe(false);
    });

    it("setBlocked without notify marks the line and tells no listener", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "1");
      let notified = 0;
      s.subscribe(() => notified++);
      s.setBlocked(["unavailable"], false);
      expect(s.lines[0]!.blocked).toBe("unavailable");
      expect(notified).toBe(0);
    });
  });

  describe("extras picked on a basket line", () => {
    // A +0.50 gross pick.
    const oatMilk: SelectedExtra = {
      listId: "list-milk",
      productId: "p-oat",
      name: "Oat milk",
      price: "0.50",
      quantity: 1,
    };

    it("addProduct stores the picks on the line and totals them into the running line price", () => {
      const s = new WorkingOrderStore();
      const smallCoffee: TillProduct = { ...coffee, id: "cortado", unitPrice: "2.50" };
      s.addProduct(smallCoffee, "1", { extras: [oatMilk] });
      expect(s.lines).toHaveLength(1);
      expect(s.lines[0]?.extras).toEqual([oatMilk]);
      // dish 2.50 + pick 0.50 → 3.00.
      expect(lineGross(s.lines[0]!)).toBe("3.00");
      expect(s.dirty).toBe(true); // an add is a line edit
    });

    it("multiplies the dish gross and every pick by the line quantity", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "2", { extras: [oatMilk] }); // (1.50 + 0.50) × 2 = 4.00
      expect(lineGross(s.lines[0]!)).toBe("4.00");
    });

    it("the grand total includes the picks — a +0.50 pick lifts it by 0.50", () => {
      const withOption = new WorkingOrderStore();
      withOption.addProduct(coffee, "1", { extras: [oatMilk] }); // dish 1.50 + pick 0.50
      const without = new WorkingOrderStore();
      without.addProduct(coffee, "1"); // dish 1.50 only
      expect(without.total).toBe("1.50");
      expect(withOption.total).toBe("2.00");
    });

    it("the extras-aware total multiplies each pick by the line quantity", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "2", { extras: [oatMilk] }); // (1.50 + 0.50) × 2 = 4.00
      expect(s.total).toBe("4.00");
    });

    it("with no picks the line is unchanged — no extras key, price identical to before", () => {
      const s = new WorkingOrderStore();
      s.addProduct(coffee, "2");
      // The strict toEqual pins that a no-pick add carries NO extras key.
      expect(s.lines[0]).toEqual({ product: coffee, quantity: "2" });
      expect(s.lines[0]?.extras).toBeUndefined();
      expect(lineGross(s.lines[0]!)).toBe("3.00"); // 1.50 × 2
    });
  });

  describe("retrieved picks no list offers any more", () => {
    const milk = {
      productId: "p-milk",
      listId: "list-milk",
      name: "Milk",
      price: "0.75",
      quantity: 2,
    };
    function loaded(): WorkingOrderStore {
      const s = new WorkingOrderStore();
      s.loadFrom("held-1", [
        { product: coffee, quantity: "2", notOfferedExtras: [milk] },
        { product: coffee, quantity: "1" },
      ]);
      return s;
    }

    it("counts them in the total while the basket is unedited", () => {
      // 2 × 1.50, plus 2 × 2 × 0.75, plus 1.50.
      expect(loaded().total).toBe("7.50");
    });

    it.each([
      ["addProduct", (s: WorkingOrderStore) => s.addProduct(coffee, "1")],
      ["setLineQuantity", (s: WorkingOrderStore) => s.setLineQuantity(1, "2")],
      [
        "setLineDetails",
        (s: WorkingOrderStore) => s.setLineDetails(1, { quantity: "1", note: "", selection: {} }),
      ],
      ["setLineExtras", (s: WorkingOrderStore) => s.setLineExtras(1, { note: "no sugar" })],
      ["removeLine", (s: WorkingOrderStore) => s.removeLine(1)],
    ])("%s on another line keeps them, and the total with them", (_, edit) => {
      const s = loaded();
      expect(s.total).toBe("7.50");
      edit(s);
      expect(s.lines[0]!.notOfferedExtras).toEqual([milk]);
      expect(lineGross(s.lines[0]!)).toBe("6.00");
    });

    it.each([
      [
        "setLineDetails",
        (s: WorkingOrderStore, selection: LineSelection) =>
          s.setLineDetails(0, { quantity: "2", note: "", selection }),
      ],
    ])(
      "%s drops unavailable extras except for the first missing choice on a withdrawn dish",
      (_, edit) => {
        const s = loaded();
        edit(s, {});
        expect(s.lines[0]).not.toHaveProperty("notOfferedExtras");
        expect(lineGross(s.lines[0]!)).toBe("3.00");

        const warm = {
          id: "warm",
          name: "Warm",
          customerName: null,
          kitchenName: null,
          available: true,
        };
        const list = {
          kind: "options" as const,
          id: "list-temperature",
          name: "Temperature",
          customerName: null,
          kitchenName: null,
          defaultLabelId: null,
          labels: [warm],
        };
        s.loadFrom("held-1", [
          {
            workingOrderLineId: "dish",
            product: { ...coffee, offeredModifiers: [list] },
            quantity: "2",
            notOffered: true,
            notOfferedExtras: [milk],
          },
        ]);
        const selection = {
          options: [{ listId: list.id, labelId: warm.id }],
          optionSnapshots: [optionSnapshotOf(list, warm)],
        };
        expect(edit(s, selection)).toBe(true);
        expect(s.lines[0]!.notOfferedExtras).toEqual([milk]);
        expect(s.total).toBe("6.00");
        expect(edit(s, selection)).toBe(true);
        expect(s.lines[0]).not.toHaveProperty("notOfferedExtras");
        expect(s.total).toBe("3.00");
      },
    );

    it("refuses raising the count of the line that holds them, and keeps a lowering", () => {
      const s = loaded();
      const refusals: unknown[] = [];
      s.on("refused", (value) => refusals.push(value));
      s.setLineQuantity(0, "3");
      expect(refusals).toEqual([{ code: "extras.invalid" }]);
      expect(s.lines[0]!.quantity).toBe("2");
      expect(s.total).toBe("7.50");
      expect(s.dirty).toBe(false);

      s.setLineQuantity(0, "1");
      expect(refusals).toHaveLength(1);
      expect(s.lines[0]!.notOfferedExtras).toEqual([milk]);
      // 1.50 plus 2 × 0.75, and the other line's 1.50.
      expect(s.total).toBe("4.50");

      s.setLineQuantity(1, "2");
      expect(refusals).toHaveLength(1);
      expect(s.lines[1]!.quantity).toBe("2");
      expect(s.total).toBe("6.00");
    });

    it("raises a line whose only picks name no list or product, which the raise drops", () => {
      const s = new WorkingOrderStore();
      s.loadFrom("held-1", [
        {
          product: coffee,
          quantity: "2",
          notOfferedExtras: [
            { ...milk, listId: null },
            { ...milk, productId: null },
          ],
        },
      ]);
      const refusals: unknown[] = [];
      s.on("refused", (value) => refusals.push(value));
      s.setLineQuantity(0, "3");
      expect(refusals).toEqual([]);
      expect(s.lines[0]!.quantity).toBe("3");
      expect(s.lines[0]).not.toHaveProperty("notOfferedExtras");
      expect(s.total).toBe("4.50");
    });

    it("takes a raise through the line's own window, which takes them off", () => {
      const s = loaded();
      const refusals: unknown[] = [];
      s.on("refused", (value) => refusals.push(value));
      expect(s.setLineDetails(0, { quantity: "3", note: "", selection: {} })).toBe(true);
      expect(refusals).toEqual([]);
      expect(s.lines[0]!.quantity).toBe("3");
      expect(s.lines[0]).not.toHaveProperty("notOfferedExtras");
      expect(s.total).toBe("6.00");
    });

    it("never merges a tap into the line that holds them, even one naming the same pick", () => {
      const cafe = { ...coffee, menuItemId: "offer-cafe" };
      const s = new WorkingOrderStore();
      s.loadFrom("held-1", [{ product: cafe, quantity: "2", notOfferedExtras: [milk] }]);
      const refusals: unknown[] = [];
      s.on("refused", (value) => refusals.push(value));
      s.addMerging(cafe, "1");
      s.addMerging(cafe, "1", { extras: [milk] });
      expect(refusals).toEqual([]);
      expect(s.lines.map((line) => line.quantity)).toEqual(["2", "1", "1"]);
      expect(s.lines[0]!.notOfferedExtras).toEqual([milk]);
    });

    it("an edit of another line drops a pick naming no list or product, which cannot be sent", () => {
      const s = new WorkingOrderStore();
      s.loadFrom("held-1", [
        {
          product: coffee,
          quantity: "2",
          notOfferedExtras: [milk, { ...milk, listId: null }, { ...milk, productId: null }],
        },
        { product: coffee, quantity: "1" },
      ]);
      s.removeLine(1);
      expect(s.lines[0]!.notOfferedExtras).toEqual([milk]);
      s.loadFrom("held-1", [
        { product: coffee, quantity: "2", notOfferedExtras: [{ ...milk, listId: null }] },
        { product: coffee, quantity: "1" },
      ]);
      s.removeLine(1);
      expect(s.lines[0]).not.toHaveProperty("notOfferedExtras");
    });

    it("a label change keeps them, because it is not an edit", () => {
      const s = loaded();
      s.label = "Table 9";
      expect(s.lines[0]!.notOfferedExtras).toEqual([milk]);
      expect(s.total).toBe("7.50");
    });
  });
});

describe("WorkingOrderStore.addMerging (D10)", () => {
  const product = (menuItemId: string, over: Partial<TillProduct> = {}): TillProduct => ({
    ...coffee,
    id: `p-${menuItemId}`,
    name: menuItemId,
    menuItemId,
    menuVersionId: "version-7",
    ...over,
  });
  const beer = product("beer");
  const burger = product("burger");
  const fish = product("fish", { pricingUnit: "weight", unitPrice: "30.00" });
  const answers = (...labelIds: string[]) => ({
    options: labelIds.map((labelId) => ({ listId: labelId.split(":")[0]!, labelId })),
  });
  const cheeseFrom = (listId: string): { extras: SelectedExtra[] } => ({
    extras: [{ listId, productId: "p-cheese", name: "Cheese", price: "1.00", quantity: 1 }],
  });
  const rows = (s: WorkingOrderStore) =>
    s.lines.map((line) => `${line.product.name} ×${line.quantity}`);

  it("gives one line Beer ×3 from three Beer adds", () => {
    const s = new WorkingOrderStore();
    for (let tap = 0; tap < 3; tap += 1) s.addMerging(beer, "1");
    expect(rows(s)).toEqual(["beer ×3"]);
  });

  it("adds into the first matching line, which keeps its place and stays the same line", () => {
    const s = new WorkingOrderStore();
    s.addMerging(beer, "1");
    s.addMerging(burger, "1");
    const first = s.lines[0];
    s.addMerging(beer, "2");
    expect(rows(s)).toEqual(["beer ×3", "burger ×1"]);
    expect(s.lines[0]).toBe(first);
    expect(s.total).toBe("6.00");
    expect(s.dirty).toBe(true);
  });

  it("merges options answered in either order", () => {
    const s = new WorkingOrderStore();
    s.addMerging(burger, "1", answers("onions:none", "doneness:rare"));
    s.addMerging(burger, "1", answers("doneness:rare", "onions:none"));
    expect(rows(s)).toEqual(["burger ×2"]);
  });

  it("keeps a rare Burger and a well-done one apart", () => {
    const s = new WorkingOrderStore();
    s.addMerging(burger, "1", answers("doneness:rare"));
    s.addMerging(burger, "1", answers("doneness:well-done"));
    expect(rows(s)).toEqual(["burger ×1", "burger ×1"]);
  });

  it("keeps lines with different notes apart", () => {
    const s = new WorkingOrderStore();
    s.addMerging(burger, "1", { note: "no salt" });
    s.addMerging(burger, "1", { note: "extra sauce" });
    s.addMerging(burger, "1", { note: "no salt" });
    expect(rows(s)).toEqual(["burger ×2", "burger ×1"]);
  });

  it('keeps the same extra from "Toppings" and from "Premium toppings" apart', () => {
    const s = new WorkingOrderStore();
    s.addMerging(burger, "1", cheeseFrom("toppings"));
    s.addMerging(burger, "1", cheeseFrom("premium-toppings"));
    expect(rows(s)).toEqual(["burger ×1", "burger ×1"]);
  });

  it("never adds into a no-merge line", () => {
    const s = new WorkingOrderStore();
    s.loadFrom("draft", [{ product: burger, quantity: "1", noMerge: true }]);
    s.addMerging(burger, "1");
    expect(rows(s)).toEqual(["burger ×1", "burger ×1"]);
  });

  it.each([
    ["not offered", { notOffered: true as const }],
    ["blocked", { blocked: "unavailable" as const }],
  ])("never adds into a line marked %s", (_mark, mark) => {
    const s = new WorkingOrderStore();
    s.loadFrom("draft", [{ product: burger, quantity: "1", ...mark }]);
    s.addMerging(burger, "1");
    expect(rows(s)).toEqual(["burger ×1", "burger ×1"]);
  });

  it("never merges a fractional quantity", () => {
    const s = new WorkingOrderStore();
    s.addMerging(fish, "0.5");
    s.addMerging(fish, "0.5");
    s.addMerging(fish, "1");
    expect(rows(s)).toEqual(["fish ×0.5", "fish ×0.5", "fish ×1"]);
  });

  it("A803: never merges a weighed quantity, even a whole number", () => {
    const s = new WorkingOrderStore();
    s.addMerging(fish, "1");
    s.addMerging(fish, "2.000");
    expect(rows(s)).toEqual(["fish ×1", "fish ×2.000"]);
  });

  it("A803: adding 200 ml twice keeps two lines", () => {
    const wine = product("wine", {
      unit: {
        id: "unit-ml",
        staffName: "Millilitre",
        staffAbbreviation: "ml",
        name: { en: "millilitre" },
        abbreviation: { en: "ml" },
        precision: 0,
        hardwareUnit: null,
        measure: true,
      },
    });
    const s = new WorkingOrderStore();
    s.addMerging(wine, "200");
    s.addMerging(wine, "200");
    expect(rows(s)).toEqual(["wine ×200", "wine ×200"]);
    expect(toDraftLineInput(s.lines[0]!)).not.toHaveProperty("measured");
  });

  it("appends a product that names no menu item, as addProduct does", () => {
    const s = new WorkingOrderStore();
    s.addMerging(coffee, "1");
    s.addMerging(coffee, "1");
    expect(s.lines).toEqual([
      { product: coffee, quantity: "1" },
      { product: coffee, quantity: "1" },
    ]);
  });

  it("adds nothing into a kept line that names no menu item", () => {
    const s = new WorkingOrderStore();
    s.addMerging(coffee, "1");
    s.addMerging(beer, "1");
    expect(rows(s)).toEqual(["Coffee ×1", "beer ×1"]);
  });

  it("refuses a quantity the unit cannot take, and changes nothing while the basket is sending", () => {
    const s = new WorkingOrderStore();
    s.addMerging(beer, "1");
    expect(() => s.addMerging(beer, "0.5")).toThrowError(
      expect.objectContaining({ code: "quantity.invalid" }),
    );
    s.sending = true;
    s.addMerging(beer, "1");
    expect(rows(s)).toEqual(["beer ×1"]);
  });

  it("notifies once per add", () => {
    const s = new WorkingOrderStore();
    let calls = 0;
    s.subscribe(() => (calls += 1));
    s.addMerging(beer, "1");
    s.addMerging(beer, "1");
    expect(calls).toBe(2);
  });
});

describe("WorkingOrderStore.setLineCourse", () => {
  it("sets and clears a line's course override, marking the line changed", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1");
    s.markPersisted();
    let notified = 0;
    s.subscribe(() => (notified += 1));

    s.setLineCourse(0, "mains");
    expect(s.lines[0]!.courseId).toBe("mains");
    expect(s.dirty).toBe(true);

    s.setLineCourse(0, undefined);
    expect("courseId" in s.lines[0]!).toBe(false);
    expect(notified).toBe(2);
  });

  it("keeps the picked course's name on the line, and drops it with the pick", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1");
    const mains = { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] };
    s.setLineCourse(0, "mains", mains);
    expect(s.lines[0]!.course).toEqual(mains);
    s.setLineCourse(0, "desserts");
    expect(s.lines[0]!.courseId).toBe("desserts");
    expect("course" in s.lines[0]!).toBe(false);
  });

  it("takes no change while the order is being sent, or for a line that is not there", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1");
    s.markPersisted();
    let notified = 0;
    s.subscribe(() => (notified += 1));
    s.setLineCourse(3, "mains");
    expect(notified).toBe(0);
    s.sending = true;
    notified = 0;
    s.setLineCourse(0, "mains");
    expect(s.lines[0]!.courseId).toBeUndefined();
    expect(s.dirty).toBe(false);
    expect(notified).toBe(0);
  });
});

describe("WorkingOrderStore.restoreLines", () => {
  const burger: TillProduct = {
    ...coffee,
    id: "burger",
    name: "Burger",
    menuItemId: "offer-burger",
  };

  it("puts back the same removed lines, the other lines' places and the fold", () => {
    const store = new DraftStore();
    store.loadFrom("draft", [
      {
        product: coffee,
        quantity: "1",
        draftLineId: "line-cafe",
        note: "no sugar",
        options: [{ listId: "milk", labelId: "oat" }],
        courseId: "drinks",
      },
      { product: burger, quantity: "3", courseId: "mains", place: { kind: "new", slot: 1 } },
    ]);
    store.splitLine(1);
    const before = [...store.lines];
    const cafe = before[0]!;
    const snapshot = store.snapshotForUndo();
    store.removeLine(2);
    store.removeLine(0);
    store.lines[0]!.place = { kind: "fire" };
    store.markPersisted();

    store.restoreLines(snapshot);

    expect(store.lines).toEqual(before);
    expect(store.lines.every((line, index) => line === before[index])).toBe(true);
    expect(cafe).toMatchObject({
      draftLineId: "line-cafe",
      note: "no sugar",
      options: [{ listId: "milk", labelId: "oat" }],
      courseId: "drinks",
    });
    expect(store.lines.slice(1).map((line) => line.place)).toEqual([
      { kind: "new", slot: 1 },
      { kind: "new", slot: 1 },
      { kind: "new", slot: 1 },
    ]);
    expect(store.splitFamily(before[1]!)).toEqual(before.slice(1));
    expect(store.dirty).toBe(true);
  });

  it("on a first order, putting back the starter holds the mains again", () => {
    const store = new DraftStore();
    store.loadFrom("draft", [
      { product: coffee, quantity: "1", courseId: "starters", place: { kind: "fire" } },
      { product: burger, quantity: "1", courseId: "mains", place: { kind: "new", slot: 1 } },
    ]);
    store.draftPlacement = (_before, after) => {
      const starter = after.some((line) => line.courseId === "starters");
      for (const line of after)
        if (line.courseId === "mains")
          line.place = starter ? { kind: "new", slot: 1 } : { kind: "fire" };
    };
    const [starter, mains] = store.lines;
    const snapshot = store.snapshotForUndo();
    store.removeLine(0);
    expect(mains!.place).toEqual({ kind: "fire" });

    store.restoreLines(snapshot);

    expect(store.lines).toEqual([starter, mains]);
    expect(store.lines[0]).toBe(starter);
    expect(mains!.place).toEqual({ kind: "new", slot: 1 });
  });
});

describe("WorkingOrderStore.lastAdded", () => {
  const product = (menuItemId: string): TillProduct => ({
    ...coffee,
    id: `p-${menuItemId}`,
    name: menuItemId,
    menuItemId,
    menuVersionId: "version-7",
  });
  const beer = product("beer");
  const burger = product("burger");

  it("is nothing before any add", () => {
    expect(new WorkingOrderStore().lastAdded).toBeUndefined();
  });

  it("is the line the latest add made, or the line it grew", () => {
    const s = new WorkingOrderStore();
    s.addMerging(beer, "1");
    s.addMerging(burger, "1");
    expect(s.lastAdded).toBe(s.lines[1]);
    s.addMerging(beer, "1");
    expect(s.lastAdded).toBe(s.lines[0]);
    expect(s.lastAdded!.quantity).toBe("2");
    s.addProduct(coffee, "1");
    expect(s.lastAdded).toBe(s.lines[2]);
  });

  it("stays the same line when its quantity is stepped", () => {
    const s = new WorkingOrderStore();
    s.addMerging(beer, "1");
    s.setLineQuantity(0, "4");
    expect(s.lastAdded).toBe(s.lines[0]);
  });

  it("is nothing once its line has left the order, and an earlier add does not come back", () => {
    const s = new WorkingOrderStore();
    s.addMerging(beer, "1");
    s.addMerging(burger, "1");
    s.removeLine(1);
    expect(s.lastAdded).toBeUndefined();

    s.addMerging(burger, "1");
    s.removeLines([s.lines[1]!]);
    expect(s.lastAdded).toBeUndefined();

    s.addMerging(burger, "1");
    s.loadFrom("draft", [{ product: burger, quantity: "1" }]);
    expect(s.lastAdded).toBeUndefined();
  });
});

describe("WorkingOrderStore.lastAdded when the order's lines are replaced", () => {
  const product = (menuItemId: string): TillProduct => ({
    ...coffee,
    id: `p-${menuItemId}`,
    name: menuItemId,
    menuItemId,
    menuVersionId: "version-7",
  });
  const beer = product("beer");
  const flan = product("flan");

  it("follows the line to the new line that orders the same thing, for the same order", () => {
    const s = new WorkingOrderStore();
    s.addMerging(flan, "1");
    s.addMerging(beer, "2", { note: "no ice" });
    const again = [
      { product: flan, quantity: "1" },
      { product: beer, quantity: "1" },
      { product: beer, quantity: "2", note: "no ice" },
    ];
    s.loadFrom(s.id, again);
    expect(s.lastAdded).toBe(s.lines[2]);
  });

  it("follows nothing into another order, into a line kept apart, or when no line matches", () => {
    const s = new WorkingOrderStore();
    s.addMerging(beer, "1");
    s.loadFrom("another-order", [{ product: beer, quantity: "1" }]);
    expect(s.lastAdded).toBeUndefined();

    s.addMerging(beer, "1");
    s.loadFrom(s.id, [{ product: beer, quantity: "1", noMerge: true }]);
    expect(s.lastAdded).toBeUndefined();

    s.addMerging(beer, "1");
    s.loadFrom(s.id, [{ product: flan, quantity: "1" }]);
    expect(s.lastAdded).toBeUndefined();
  });

  describe("on an order read back from the server", () => {
    const answer = {
      listName: { en: "Cooking" },
      listCustomerName: null,
      listKitchenName: null,
      labelName: { en: "Medium rare" },
      labelCustomerName: null,
      labelKitchenName: null,
    };
    const held = (): OrderLine => ({
      product: beer,
      quantity: "1",
      workingOrderLineId: "held-row",
      optionSnapshots: [answer],
    });
    const saved = (): OrderLine => ({
      product: beer,
      quantity: "1",
      workingOrderLineId: "new-row",
    });
    const withFreshLine = () => {
      const s = new WorkingOrderStore();
      s.loadFrom("order", [held()]);
      s.addProduct(beer, "1");
      return s;
    };

    it("follows a fresh line to its new saved row, past a row that was already saved", () => {
      const s = withFreshLine();
      s.loadFrom(s.id, [held(), saved()]);
      expect(s.lastAdded).toBe(s.lines[1]);
    });

    it("stays on a saved row by its id when the rows come back in another order", () => {
      const s = withFreshLine();
      s.loadFrom(s.id, [saved(), held()]);
      expect(s.lastAdded?.workingOrderLineId).toBe("new-row");
      s.loadFrom(s.id, [held(), saved()]);
      expect(s.lastAdded?.workingOrderLineId).toBe("new-row");
    });

    it("follows a fresh line into the row of portions it was folded into", () => {
      const s = withFreshLine();
      s.loadFrom(s.id, [{ ...held(), quantity: "2", portionLineIds: ["held-row", "new-row"] }]);
      expect(s.lastAdded).toBe(s.lines[0]);
    });

    it("follows a saved row into a row of portions by any of its ids", () => {
      const s = withFreshLine();
      s.loadFrom(s.id, [held(), saved()]);
      s.loadFrom(s.id, [{ ...held(), quantity: "2", portionLineIds: ["held-row", "new-row"] }]);
      expect(s.lastAdded).toBe(s.lines[0]);
    });

    it("is nothing when the fresh line did not reach the server", () => {
      const s = withFreshLine();
      s.loadFrom(s.id, [held()]);
      expect(s.lastAdded).toBeUndefined();
    });
  });

  it("is nothing once Split quantity has split its line", () => {
    const s = new WorkingOrderStore();
    s.addMerging(beer, "3");
    s.splitLine(0);
    expect(s.lastAdded).toBeUndefined();
  });

  it("stays on its line when another line is split", () => {
    const s = new WorkingOrderStore();
    s.addMerging(flan, "3");
    s.addMerging(beer, "1");
    s.splitLine(0);
    expect(s.lastAdded).toBe(s.lines[3]);
  });
});

describe("WorkingOrderStore.splitLine (Split quantity)", () => {
  const product = (menuItemId: string, over: Partial<TillProduct> = {}): TillProduct => ({
    ...coffee,
    id: `p-${menuItemId}`,
    name: menuItemId,
    menuItemId,
    menuVersionId: "version-7",
    ...over,
  });
  const beer = product("beer");
  const burger = product("burger");
  const fish = product("fish", { pricingUnit: "weight", unitPrice: "30.00" });
  const rows = (s: WorkingOrderStore) =>
    s.lines.map(
      (line) => `${line.product.name} ×${line.quantity}${line.noMerge === true ? " apart" : ""}`,
    );

  it("turns Burger ×3 into three rows of one in its place, each kept apart, with its answers", () => {
    const s = new WorkingOrderStore();
    s.addMerging(beer, "1");
    s.addMerging(burger, "3", { note: "no salt" });
    s.addMerging(beer, "1");
    s.setLineCourse(1, "mains");
    const burgerLine = s.lines[1];
    s.markPersisted();
    let notified = 0;
    s.subscribe(() => (notified += 1));

    s.splitLine(1);

    expect(rows(s)).toEqual(["beer ×2", "burger ×1 apart", "burger ×1 apart", "burger ×1 apart"]);
    expect(s.lines[1]).toBe(burgerLine);
    expect(s.lines.slice(1).map((line) => [line.note, line.courseId])).toEqual([
      ["no salt", "mains"],
      ["no salt", "mains"],
      ["no salt", "mains"],
    ]);
    expect(s.total).toBe("7.50");
    expect(s.dirty).toBe(true);
    expect(notified).toBe(1);
  });

  it("gives each split row its own copy of the line's answers and picks", () => {
    const s = new WorkingOrderStore();
    s.addMerging(burger, "2", {
      extras: [
        { listId: "toppings", productId: "p-cheese", name: "Cheese", price: "1.00", quantity: 1 },
      ],
      options: [{ listId: "doneness", labelId: "rare" }],
      optionSnapshots: [
        {
          listName: { en: "Doneness" },
          listCustomerName: null,
          listKitchenName: null,
          labelName: { en: "Rare" },
          labelCustomerName: null,
          labelKitchenName: null,
        },
      ],
    });
    s.splitLine(0);
    const [first, second] = s.lines;
    expect(second!.extras).toEqual(first!.extras);
    expect(second!.extras).not.toBe(first!.extras);
    expect(second!.extras![0]).not.toBe(first!.extras![0]);
    expect(second!.options).not.toBe(first!.options);
    expect(second!.optionSnapshots).not.toBe(first!.optionSnapshots);
    first!.extras![0]!.quantity = 2;
    expect(second!.extras![0]!.quantity).toBe(1);
  });

  it("is not regrouped by a later tap, which starts a line of its own and grows that", () => {
    const s = new WorkingOrderStore();
    s.addMerging(burger, "3");
    s.splitLine(0);
    s.addMerging(burger, "1");
    s.addMerging(burger, "1");
    expect(rows(s)).toEqual(["burger ×1 apart", "burger ×1 apart", "burger ×1 apart", "burger ×2"]);
  });

  it("leaves a line of one, a weighed line and a missing line alone", () => {
    const s = new WorkingOrderStore();
    s.addMerging(burger, "1");
    s.addMerging(fish, "2");
    s.markPersisted();
    let notified = 0;
    s.subscribe(() => (notified += 1));
    s.splitLine(0);
    s.splitLine(1);
    s.splitLine(5);
    expect(rows(s)).toEqual(["burger ×1", "fish ×2"]);
    expect(s.dirty).toBe(false);
    expect(notified).toBe(0);
  });

  it("A803: leaves a 200 ml line in a measure unit with no decimals alone", () => {
    const wine = product("wine", {
      unit: {
        id: "unit-ml",
        staffName: "Millilitre",
        staffAbbreviation: "ml",
        name: { en: "millilitre" },
        abbreviation: { en: "ml" },
        precision: 0,
        hardwareUnit: null,
        measure: true,
      },
    });
    const s = new WorkingOrderStore();
    s.addMerging(wine, "200");
    s.splitLine(0);
    expect(rows(s)).toEqual(["wine ×200"]);
  });

  describe("a portion leaving its unfolded row", () => {
    const split = () => {
      const s = new WorkingOrderStore();
      s.addMerging(burger, "3");
      s.splitLine(0);
      return s;
    };
    const later = { kind: "new", slot: 1 } as const;

    it.each([
      ["moving", (s: WorkingOrderStore) => s.setLinePlaces([0], later)],
      ["removing", (s: WorkingOrderStore) => s.removeLine(0)],
    ])("keeps the other two folded after %s one portion of three", (_, leave) => {
      const s = split();
      const [, second, third] = s.lines;
      leave(s);
      expect(s.splitFamily(second!)).toEqual([second, third]);
      expect(s.splitFamily(third!)).toEqual([second, third]);
      s.foldSplitFamily(second!);
      expect(second!.quantity).toBe("2");
      expect(s.lines).not.toContain(third);
    });

    it.each([
      ["moving", (s: WorkingOrderStore) => s.setLinePlaces([0, 1], later)],
      ["removing", (s: WorkingOrderStore) => (s.removeLine(1), s.removeLine(0))],
    ])("dissolves the fold after %s two portions of three", (_, leave) => {
      const s = split();
      const [first, second, third] = s.lines;
      leave(s);
      expect([first, second, third].map((line) => s.splitFamily(line!))).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    });

    it.each([
      ["Fire now, from no place", undefined, { kind: "fire" } as const],
      ["its own new course", later, { ...later }],
    ])("keeps all three folded when one portion is moved to %s", (_, start, again) => {
      const s = split();
      if (start !== undefined) s.setLinePlaces([0, 1, 2], start);
      const family = [...s.lines];
      s.setLinePlaces([0], again);
      expect(s.splitFamily(family[0]!)).toEqual(family);
    });

    it("keeps the family when every portion moves together", () => {
      const s = split();
      const family = [...s.lines];
      s.setLinePlaces([0, 1, 2], later);
      expect(s.splitFamily(family[0]!)).toEqual(family);
    });
  });

  it("takes no split while the order is being sent", () => {
    const s = new WorkingOrderStore();
    s.addMerging(burger, "2");
    s.sending = true;
    s.splitLine(0);
    expect(rows(s)).toEqual(["burger ×2"]);
  });
});

describe("WorkingOrderStore.lockEdits", () => {
  it("takes no edit while locked, and takes edits again once unlocked", () => {
    const s = new WorkingOrderStore();
    s.addProduct(coffee, "1");
    const unlock = s.lockEdits();

    expect(s.editsLocked).toBe(true);
    s.addProduct(coffee, "1");
    s.setLineQuantity(0, "3");
    expect(s.lines.map((line) => line.quantity)).toEqual(["1"]);

    unlock();
    expect(s.editsLocked).toBe(false);
    s.setLineQuantity(0, "3");
    expect(s.lines.map((line) => line.quantity)).toEqual(["3"]);
  });

  it("ends when the basket is cleared or another order is loaded into it", () => {
    const s = new WorkingOrderStore();
    s.lockEdits();
    s.clear();
    expect(s.editsLocked).toBe(false);
    s.addProduct(coffee, "1");
    expect(s.lineCount).toBe(1);

    s.lockEdits();
    s.loadFrom("wo-2", [{ product: coffee, quantity: "2" }]);
    expect(s.editsLocked).toBe(false);
    s.setLineQuantity(0, "3");
    expect(s.lines[0]!.quantity).toBe("3");
  });

  it("counts every load and clear, a load of the same order included, and not a quantity, label or lock change", () => {
    const s = new WorkingOrderStore();
    const first = s.loadGeneration;

    s.loadFrom("wo-2", [{ product: coffee, quantity: "1" }]);
    s.loadFrom("wo-2", [{ product: coffee, quantity: "1" }]);
    expect(s.loadGeneration).toBe(first + 2);
    s.setLineQuantity(0, "2");
    s.label = "Table 4";
    s.lockEdits()();
    expect(s.loadGeneration).toBe(first + 2);
    s.clear();
    expect(s.loadGeneration).toBe(first + 3);
  });

  it("leaves a later lock in place when an earlier one is unlocked", () => {
    const s = new WorkingOrderStore();
    const earlier = s.lockEdits();
    s.clear();
    s.lockEdits();

    earlier();

    expect(s.editsLocked).toBe(true);
  });
});

describe("whole-order kitchen note", () => {
  it("tracks note edits separately from saved lines and their locked prices", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("order-a", [{ product: coffee, quantity: "2", note: "Dish only" }], "Label", 3);
    expect(store.kitchenNote).toBeNull();
    store.kitchenNote = "  Train at 14:30  ";
    expect(store.kitchenNote).toBe("Train at 14:30");
    expect(store.kitchenNoteDirty).toBe(true);
    expect(store.dirty).toBe(false);
    expect(store.lines).toEqual([{ product: coffee, quantity: "2", note: "Dish only" }]);
    expect(store.total).toBe("3.00");
    store.kitchenNote = null;
    expect(store.kitchenNoteDirty).toBe(false);
  });

  it("loads and resets note ownership explicitly, including a reload of the same order", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("order-a", [], undefined, 3, {
      note: "Table note",
      revision: 8,
      scopeKey: "party:a",
    });
    expect(store.kitchenNote).toBe("Table note");
    expect(store.kitchenNoteScopeKey).toBe("party:a");
    expect(store.kitchenNoteRevision).toBe(8);
    store.kitchenNote = "Draft edit";
    store.loadFrom("order-a", [], undefined, 3);
    expect(store.kitchenNote).toBeNull();
    expect(store.kitchenNoteDirty).toBe(false);
    expect(store.kitchenNoteScopeKey).toBe("order:order-a");
    store.kitchenNote = "Another note";
    store.clear();
    expect(store.kitchenNote).toBeNull();
    expect(store.kitchenNoteScopeKey).toBe(`order:${store.id}`);
    store.loadFrom("order-b", [], undefined, 1, {
      note: null,
      revision: 0,
      scopeKey: "party:b",
    });
    store.clear();
    expect(store.kitchenNoteScopeKey).toBe(`order:${store.id}`);
  });
});

it("refuses kitchen-note edits while sending or reloading without changing lines", () => {
  const store = new WorkingOrderStore();
  store.kitchenNote = "Keep";
  store.sending = true;
  store.kitchenNote = "Sending edit";
  expect(store.kitchenNote).toBe("Keep");
  store.sending = false;
  const release = store.lockEdits();
  store.kitchenNote = "Locked edit";
  expect(store.kitchenNote).toBe("Keep");
  release();
  store.kitchenNote = "Allowed";
  expect(store.kitchenNote).toBe("Allowed");
});

describe("WorkingOrderStore.adoptSaved (A1208)", () => {
  it("takes the lines and revision a save led to, as the same visit of the same saved order", () => {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "wo-1",
      [{ product: coffee, quantity: "3", workingOrderLineId: "l1" }],
      "Ana",
      4,
    );
    store.setLineQuantity(0, "4");
    const generation = store.loadGeneration;
    let changes = 0;
    store.subscribe(() => changes++);

    const saved: OrderLine[] = [
      {
        product: coffee,
        quantity: "4",
        workingOrderLineId: "l1",
        portionLineIds: ["l1", "l2", "l3", "l4"],
      },
    ];
    store.adoptSaved(saved, 5);

    expect(store.lines).toEqual(saved);
    expect(store.revision).toBe(5);
    expect([store.id, store.label, store.persisted, store.dirty]).toEqual([
      "wo-1",
      "Ana",
      true,
      false,
    ]);
    expect(store.loadGeneration).toBe(generation);
    expect(changes).toBe(1);
  });
});

describe("the way an order sells (A1522)", () => {
  it("a draft starts eaten here until the zone says otherwise", () => {
    expect(new WorkingOrderStore().dining).toBe("eat_in");
  });

  it("a draft in a takeaway department starts takeaway, and a cleared basket starts takeaway again", () => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "takeaway", startsAs: "takeaway" });
    expect(store.dining).toBe("takeaway");
    store.addProduct(coffee, "1");
    store.clear();
    expect(store.dining).toBe("takeaway");
  });

  it.each([
    ["takeaway", "takeaway"],
    ["eat_in", "eat_in"],
  ] as const)("a draft in a till-choice department starting %s starts %s", (startsAs, starts) => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "till_choice", startsAs });
    expect(store.dining).toBe(starts);
  });

  it("a region without takeaway VAT starts every draft eaten here", () => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "takeaway", startsAs: "takeaway" });
    store.setDiningStart(null);
    expect(store.dining).toBe("eat_in");
  });

  it("staff's choice on an unsaved draft holds while the department leaves the way to the till", () => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
    let changes = 0;
    store.subscribe(() => changes++);
    store.setDining("takeaway");
    expect(store.dining).toBe("takeaway");
    expect(changes).toBe(1);
    store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
    expect(store.dining).toBe("takeaway");
    store.clear();
    expect(store.dining).toBe("eat_in");
  });

  it("a department since fixed one way gives the unsaved draft and the next draft that way", () => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
    store.setDining("takeaway");
    store.setDiningStart({ policy: "eat_in", startsAs: "eat_in" });
    expect(store.dining).toBe("eat_in");
    store.setDiningStart({ policy: "takeaway", startsAs: "takeaway" });
    store.clear();
    expect(store.dining).toBe("takeaway");
  });

  it("a saved order takes the way the server switched it to, at the revision it answered", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("held", [{ product: coffee, quantity: "1" }], undefined, 3, undefined, "eat_in");
    let changes = 0;
    store.subscribe(() => changes++);
    store.adoptSwitchedDining("takeaway", 4);
    expect([store.dining, store.revision, store.persisted, changes]).toEqual([
      "takeaway",
      4,
      true,
      1,
    ]);
  });

  it("a retrieved takeaway order in a department since set to eat in holds takeaway", () => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "eat_in", startsAs: "eat_in" });
    store.loadFrom(
      "held",
      [{ product: coffee, quantity: "1" }],
      undefined,
      3,
      undefined,
      "takeaway",
    );
    expect(store.dining).toBe("takeaway");
    store.setDiningStart({ policy: "eat_in", startsAs: "eat_in" });
    expect(store.dining).toBe("takeaway");
  });

  it("reloading an order's lines without naming its way keeps the way it has", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("held", [], undefined, 1, undefined, "takeaway");
    store.loadFrom("held", [{ product: coffee, quantity: "1" }]);
    expect(store.dining).toBe("takeaway");
  });

  it("choosing the way a draft already sells notifies no subscriber, yet a later till-choice start keeps the choice", () => {
    const store = new WorkingOrderStore();
    store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
    let changes = 0;
    store.subscribe(() => changes++);
    store.setDining("eat_in");
    expect(changes).toBe(0);
    store.setDiningStart({ policy: "till_choice", startsAs: "takeaway" });
    expect(store.dining).toBe("eat_in");
  });

  it("a switch the server answers with the way the order already sells takes only its revision", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("held", [{ product: coffee, quantity: "1" }], undefined, 3, undefined, "eat_in");
    let changes = 0;
    store.subscribe(() => changes++);
    store.adoptSwitchedDining("eat_in", 4);
    expect([store.dining, store.revision, changes]).toEqual(["eat_in", 4, 0]);
  });

  it("refuses setDining on a saved order, which switches through the server", () => {
    const store = new WorkingOrderStore();
    store.loadFrom("held", [], undefined, 1, undefined, "eat_in");
    expect(() => store.setDining("takeaway")).toThrow(/saved order/);
    expect(store.dining).toBe("eat_in");
  });
});

describe("WorkingOrderStore.addCustomItem", () => {
  const cake = { name: "Birthday cake", unitPriceGross: "12.50", takeawayRateBp: null };
  const offered: TillProduct = { ...coffee, id: "p-cafe", menuItemId: "mi-cafe" };

  it("adds one portion under a stand-in product: the typed name and price, sold each, no menu item, allergens not recorded", () => {
    const store = new WorkingOrderStore();
    store.addCustomItem(cake, "kitchen");
    expect(store.lines).toHaveLength(1);
    const line = store.lines[0]!;
    expect(line.custom).toEqual(cake);
    expect(line.quantity).toBe("1");
    expect(line.makeAt).toBe("kitchen");
    expect(line.product).toMatchObject({
      name: "Birthday cake",
      unitPrice: "12.50",
      pricingUnit: "each",
      allergens: null,
      category: null,
    });
    expect(line.product.menuItemId).toBeUndefined();
    expect(line.product.unit).toBeUndefined();
    expect(store.lastAdded).toBe(line);
    expect(store.total.toString()).toBe("12.50");
  });

  it("sends nowhere when no station is given", () => {
    const store = new WorkingOrderStore();
    store.addCustomItem(cake, null);
    expect(Object.hasOwn(store.lines[0]!, "makeAt")).toBe(false);
  });

  it("merges with nothing: the same item twice is two lines, and a menu dish starts its own", () => {
    const store = new WorkingOrderStore();
    store.addCustomItem(cake, null);
    store.addCustomItem(cake, null);
    store.addMerging(offered, "1");
    store.addMerging(offered, "1");
    expect(store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Birthday cake", "1"],
      ["Birthday cake", "1"],
      ["Coffee", "2"],
    ]);
    expect(store.lines[0]!.product.id).not.toBe(store.lines[1]!.product.id);
  });

  it("takes more portions whatever the menu's periods say: it is on no menu", () => {
    const store = new WorkingOrderStore();
    store.canSelectProduct = () => false;
    store.addCustomItem(cake, null);
    store.setLineQuantity(0, "3");
    expect(store.lines[0]!.quantity).toBe("3");
    expect(store.setLineDetails(0, { quantity: "4", note: "No candles", selection: {} })).toBe(
      true,
    );
    expect(store.lines[0]).toMatchObject({ quantity: "4", note: "No candles", custom: cake });
  });

  it("is refused, and takes no more portions, where the till may not add one", () => {
    const store = new WorkingOrderStore();
    store.addCustomItem(cake, null);
    store.canAddCustomItem = () => false;
    expect(store.addCustomItem(cake, null)).toBe(false);
    store.setLineQuantity(0, "2");
    expect(store.setLineDetails(0, { quantity: "3", note: "", selection: {} })).toBe(false);
    expect(store.lines.map((line) => line.quantity)).toEqual(["1"]);
    store.setLineQuantity(0, "1");
    expect(store.lines).toHaveLength(1);
  });

  it("answers whether it added the line", () => {
    const store = new WorkingOrderStore();
    expect(store.addCustomItem(cake, null)).toBe(true);
    store.sending = true;
    expect(store.addCustomItem(cake, null)).toBe(false);
    expect(store.lines).toHaveLength(1);
  });
});

describe("WorkingOrderStore.customItemApproval", () => {
  const cake = { name: "Birthday cake", unitPriceGross: "12.50", takeawayRateBp: null };
  const marta = { personId: "m-1", pin: "1234" };

  it("is not kept for a basket with no unsaved custom line", () => {
    const store = new WorkingOrderStore();
    store.customItemApproval = marta;
    expect(store.customItemApproval).toBeUndefined();
  });

  it("goes once the saved copy gives every custom line its id", () => {
    const store = new WorkingOrderStore();
    store.addCustomItem(cake, null);
    store.customItemApproval = marta;
    expect(store.customItemApproval).toEqual(marta);
    store.adoptSaved([{ ...store.lines[0]!, custom: true, workingOrderLineId: "l1" }], 2);
    expect(store.customItemApproval).toBeUndefined();
  });
});

describe("setEndedPeriods", () => {
  it("takes a station's new stop time and tells listeners, and is quiet for the same mark", () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const mark = {
      menuId: "lunch",
      periodName: "Lunch",
      station: "Kitchen",
      stationId: "st-kitchen",
      stopped: { at: 1_000, timeZone: "Europe/Madrid" },
    };
    store.setEndedPeriods([mark]);
    const changed = vi.fn();
    store.subscribe(changed);
    store.setEndedPeriods([{ ...mark, stopped: { ...mark.stopped } }]);
    expect(changed).not.toHaveBeenCalled();
    const later = { ...mark, stopped: { ...mark.stopped, at: 2_000 } };
    store.setEndedPeriods([later]);
    expect(store.lines[0]!.endedPeriod?.stopped?.at).toBe(2_000);
    store.setEndedPeriods([{ ...later, stationId: "st-bar" }]);
    expect(store.lines[0]!.endedPeriod?.stationId).toBe("st-bar");
    store.setEndedPeriods([{ ...later, stationId: "st-bar", stopped: undefined }]);
    expect(store.lines[0]!.endedPeriod?.stopped).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(3);
  });
});

describe('WorkingOrderStore "edited"', () => {
  /** Two coffees and a ham, then each event `change` raises, in order. */
  function raisedBy(change: (store: DraftStore) => void): string[] {
    const store = new DraftStore();
    store.loadFrom("draft", [
      { product: { ...coffee, menuItemId: "offer-coffee" }, quantity: "2", makeAt: "bar" },
      { product: ham, quantity: "1" },
    ]);
    const raised: string[] = [];
    store.on("edited", () => raised.push("edited"));
    store.on("changed", () => raised.push("changed"));
    change(store);
    return raised;
  }
  const undone = (store: DraftStore) => store.restoreLines(store.snapshotForUndo());

  it.each<[string, (store: DraftStore) => void]>([
    ["adds a dish", (store) => store.addProduct(ham, "1")],
    ["changes its quantity", (store) => store.setLineQuantity(0, "3")],
    ["writes a note", (store) => store.setLineExtras(0, { note: "no ice" })],
    [
      "changes its details",
      (store) => void store.setLineDetails(0, { quantity: "2", note: "hot", selection: {} }),
    ],
    ["moves it to a course", (store) => store.setLineCourse(0, "drinks")],
    ["moves it to a group", (store) => store.setLinePlaces([0], { kind: "new", slot: 1 })],
    ["chooses where it is made", (store) => store.setLineMakeAt(0, "kitchen")],
    ["chooses its usual station", (store) => store.setLineMakeAt(0, undefined, true)],
    ["splits it", (store) => store.splitLine(0)],
    ["removes it", (store) => store.removeLine(0)],
    ["undoes a removal", undone],
  ])("comes before the change when the person %s", (_, change) => {
    expect(raisedBy(change)).toEqual(["edited", "changed"]);
  });

  it.each<[string, (store: DraftStore) => void]>([
    ["a station no longer listed", (store) => store.setLineMakeAt(0, undefined)],
    ["dishes brought from another order", (store) => store.appendLines([...store.lines])],
    ["a new menu's lines", (store) => store.adoptLines(new Map([[0, { ...store.lines[0]! }]]))],
    ["the lines a send took", (store) => store.removeLines([store.lines[0]!])],
    ["the box's copy", (store) => store.loadFrom("draft", [...store.lines])],
    ["a dish the box calls unavailable", (store) => store.setUnavailableOnServer([true])],
    ["a dish marked blocked", (store) => store.setBlocked(["period_ended"])],
    ["another person holding the order", (store) => void (store.ownershipLocked = true)],
    ["a send", (store) => void (store.sending = true)],
  ])("stays quiet for %s", (_, change) => {
    expect(raisedBy(change)).toEqual(["changed"]);
  });

  it("stays quiet for a dish the order refuses", () => {
    expect(
      raisedBy((store) => {
        store.canSelectProduct = () => false;
        store.addProduct(ham, "1");
      }),
    ).toEqual([]);
  });
});
