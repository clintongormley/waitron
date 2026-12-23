import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillModifierPicker } from "./modifier-picker.js";
import { formatMoney } from "@waitron/shared";
import { WorkingOrderStore, type OrderLine } from "../state/working-order.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, openCounterDish, tokenLength } from "./test-helpers.js";
import "./basket.js";
import type { StoredLines, TillBasket } from "./basket.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { AdjustDetail } from "../screens/till-table-order-screen.js";

// A stored counter order in the basket offers Cancel and Discount… on its dishes and extras, and Discount the
// bill, from the server's own listing of its lines (B11c).

const product = (id: string, name: string, unitPrice: string): TillProduct => ({
  id,
  name,
  customerName: { es: `${name} menu` },
  pricingUnit: "each",
  unitPrice,
  category: null,
  allergens: null,
});

const croquettes = product("croquettes", "Croquettes", "3.00");
const draughtBeer = product("beer", "Beer", "0.00");
const burger = product("burger", "Hamburger", "10.00");

const tabLine = (over: Partial<TabLine> & Pick<TabLine, "id" | "lineNo">): TabLine => ({
  customerName: "Customer name",
  changesAfterSending: null,
  stationId: null,
  movable: false,
  name: "Stored name",
  productId: null,
  parentLineNo: null,
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "1.00",
  servedAt: null,
  courseId: null,
  sentAt: null,
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
  ...over,
});

const listed: TabLine[] = [
  tabLine({
    id: "l-1",
    lineNo: 1,
    productId: "croquettes",
    quantity: "2.000",
    unitPriceGross: "3.00",
    sentAt: "2026-09-30T09:00:00.000Z",
    firedAt: "2026-09-30T09:00:00.000Z",
    state: "preparing",
  }),
  tabLine({
    id: "l-2",
    lineNo: 2,
    productId: "beer",
    unitPriceGross: "0.00",
    listUnitPriceGross: "2.50",
  }),
  tabLine({ id: "l-3", lineNo: 3, productId: "burger", unitPriceGross: "10.00" }),
  tabLine({
    id: "l-4",
    lineNo: 4,
    parentLineNo: 3,
    productId: "p-bacon",
    listId: "list-extras",
    unitPrecision: null,
    unitPriceGross: "1.50",
  }),
];

const basketLines = (): OrderLine[] => [
  { workingOrderLineId: "l-1", product: croquettes, quantity: "2" },
  { workingOrderLineId: "l-2", product: draughtBeer, quantity: "1" },
  {
    workingOrderLineId: "l-3",
    product: burger,
    quantity: "1",
    extras: [
      { listId: "list-extras", productId: "p-bacon", name: "Bacon", price: "1.50", quantity: 1 },
    ],
  },
];

function storedOrder(): WorkingOrderStore {
  const store = new WorkingOrderStore();
  store.loadFrom("wo-9", basketLines(), undefined, 4);
  return store;
}

const stored: StoredLines = { orderId: "wo-9", revision: 4, lines: listed };

async function mount(store: WorkingOrderStore, storedLines: StoredLines | null = stored) {
  const { el } = await mountWidget<TillBasket>("till-basket", { store, storedLines });
  return el;
}

const rows = (el: TillBasket) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(".line")];
/** A line's action, by the line's place in the basket. */
const within = (el: TillBasket, index: number | string, attribute: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[${attribute}="${index}"]`);
const all = (el: TillBasket, selector: string) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>(selector)].length;

function adjustments(el: HTMLElement): AdjustDetail[] {
  const heard: AdjustDetail[] = [];
  el.addEventListener("adjust", (event) => heard.push((event as CustomEvent<AdjustDetail>).detail));
  return heard;
}

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

it.each(["info", "hold", "double click"])(
  "A738 a sent unpaid row's panel offers Move to station for exactly its movable dish via %s",
  async (entry) => {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "placed-order",
      [
        {
          workingOrderLineId: "queued-dish",
          product: product("soup", "Staff soup", "5.00"),
          quantity: "2",
          note: "No salt",
          extras: [
            { listId: "sides", productId: "bread", name: "Bread", price: "1.00", quantity: 1 },
          ],
        },
      ],
      undefined,
      7,
    );
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      readOnly: true,
      storedLines: null,
    });
    Object.assign(el, {
      stationMoveLines: {
        orderId: "placed-order",
        revision: 7,
        lines: [
          tabLine({
            id: "queued-dish",
            lineNo: 1,
            productId: "soup",
            movable: true,
            stationId: "kitchen",
            sentAt: "2026-10-19T10:00:00Z",
            state: "queued",
          }),
        ],
      },
    });
    await el.updateComplete;
    const heard: unknown[] = [];
    el.addEventListener("move-station", (event) => heard.push((event as CustomEvent).detail));
    const row = rows(el)[0]!;
    if (entry === "info")
      await userEvent.click(row.querySelector<HTMLElement>("[data-line-detail]")!);
    if (entry === "hold")
      await userEvent.click(row.querySelector<HTMLElement>(".name")!, { delay: 650 });
    if (entry === "double click")
      await userEvent.dblClick(row.querySelector<HTMLElement>(".name")!);
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
    expect(picker).not.toBeNull();
    await picker.updateComplete;
    expect(picker.readOnly).toBe(true);
    expect(picker.initialSelections?.note).toBe("No salt");
    expect(picker.initialSelections?.extras?.[0]?.name).toBe("Bread");
    expect(picker.shadowRoot!.querySelector(".confirm")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-bill-discount]")).toBeNull();
    const action = picker.querySelector<HTMLElement>("[data-move-station]");
    expect(action, "the row's panel must offer its own dish's station action").not.toBeNull();
    expect(action!.textContent).toContain(t("table.move_station"));
    await userEvent.click(action!);
    expect(heard).toEqual([
      {
        workingOrderId: "placed-order",
        lineId: "queued-dish",
        name: "Staff soup",
        stationId: "kitchen",
        counter: true,
      },
    ]);
    expect(el.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
    expect(store.lines[0]!.quantity).toBe("2");
    expect(store.lines[0]!.note).toBe("No salt");
    expect(store.lines[0]!.extras?.[0]?.name).toBe("Bread");
    expect(store.dirty).toBe(false);
  },
);

it("A738 accepts a movable dish whose optional parent field is absent", async () => {
  const store = storedOrder();
  const dish = { ...listed[0]!, movable: true, state: "queued" as const };
  delete dish.parentLineNo;
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    storedLines: stored,
    stationMoveLines: { ...stored, lines: [dish] },
  });
  el.openLineDetails(store.lines[0]!);
  await el.updateComplete;
  const picker = el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
  expect(picker.querySelector("[data-move-station]")).not.toBeNull();
});

describe("till-basket: a stored counter order", () => {
  it("offers Make at on unsent dishes only with a station choice, and names the chosen station", async () => {
    const store = storedOrder();
    store.setLineMakeAt(2, "bar");
    const el = await mount(store);
    expect(all(el, "[data-make-at]")).toBe(0);
    el.makeAtStations = [
      {
        id: "bar",
        name: "Bar",
        isDefault: false,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "open" as const,
      },
      {
        id: "grill",
        name: "Grill",
        isDefault: true,
        active: true,
        open: true,
        byHand: null,
        sendsTo: null,
        why: "default" as const,
      },
    ];
    await el.updateComplete;
    expect(within(el, 0, "data-make-at")).toBeNull();
    expect(within(el, 2, "data-make-at")!.textContent).toContain("Make at: Bar");
    const heard: number[] = [];
    el.addEventListener("open-make-at", (event) =>
      heard.push((event as CustomEvent<number>).detail),
    );
    within(el, 2, "data-make-at")!.click();
    expect(heard).toEqual([2]);
  });

  it("tells a custom item kept at a station no longer listed apart from one sent nowhere", async () => {
    const store = new WorkingOrderStore();
    store.addCustomItem({ name: "Cake", unitPriceGross: "12.50", takeawayRateBp: null }, "gone");
    store.addCustomItem({ name: "Candles", unitPriceGross: "2.00", takeawayRateBp: null }, null);
    const station = (id: string, name: string) => ({
      id,
      name,
      isDefault: id === "grill",
      active: true,
      open: true,
      byHand: null,
      sendsTo: null,
      why: "open" as const,
    });
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      makeAtStations: [station("bar", "Bar"), station("grill", "Grill")],
    });
    expect(within(el, 0, "data-make-at")!.textContent!.trim()).toBe(
      t("move_station.make_at_unlisted"),
    );
    expect(within(el, 1, "data-make-at")!.textContent!.trim()).toBe(
      `${t("move_station.make_at")}…`,
    );
  });

  it("offers Move to station for a movable sent dish, and omits a started dish", async () => {
    const el = await mount(storedOrder(), {
      ...stored,
      lines: listed.map((line) =>
        line.id === "l-1" || line.id === "l-2" ? { ...line, movable: true } : line,
      ),
    });
    expect(within(el, 0, "data-move-station")).not.toBeNull();
    expect(within(el, 1, "data-move-station")).toBeNull();
    el.storedLines = {
      ...stored,
      lines: listed.map((line) => (line.id === "l-1" ? { ...line, movable: false } : line)),
    };
    await el.updateComplete;
    expect(within(el, 0, "data-move-station")).toBeNull();
  });
  function checkCross(row: Element, label: string) {
    const controls = row.querySelectorAll(".remove, [data-cancel-line], [data-cancel-extra]");
    expect(controls).toHaveLength(1);
    const cross = controls[0]!;
    expect(cross.textContent?.trim()).toBe("×");
    const button = cross.shadowRoot!.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe(label);
    const { width, height } = button.getBoundingClientRect();
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  }

  it("routes sent dish remove through Cancel and keeps +", async () => {
    const el = await mount(storedOrder());

    expect(within(el, 0, "data-cancel-line")).not.toBeNull();
    checkCross(rows(el)[0]!.parentElement!, "Cancel · Croquettes");
    checkCross(rows(el)[1]!, "Remove Beer");
    const remove = rows(el)[0]!.querySelector<HTMLElement>(".remove")!;
    expect(remove).not.toBeNull();
    const heard = adjustments(el);
    remove.click();
    expect(heard).toMatchObject([{ kind: "cancel", counter: true, target: { lineId: "l-1" } }]);
    expect(el.store.lines).toHaveLength(3);
    expect(rows(el)[0]!.querySelector(".step-dec")).toBeNull();
    expect(rows(el)[0]!.querySelector(".step-inc")).not.toBeNull();
    expect(within(el, 0, "data-cancel-line")!.getAttribute("aria-label")).toBe(
      `${t("table.cancel_line")} · Croquettes`,
    );
  });

  it("keeps + on a dish the kitchen has and has not started, which has no −", async () => {
    const lines = listed.map((row) =>
      row.id === "l-1" ? { ...row, state: "queued" as const } : row,
    );
    const el = await mount(storedOrder(), { ...stored, lines });

    expect(within(el, 0, "data-cancel-line")).not.toBeNull();
    expect(rows(el)[0]!.querySelector(".step-dec")).toBeNull();
    expect(rows(el)[0]!.querySelector(".step-inc")).not.toBeNull();
  });

  it("keeps + on a dish whose extra the kitchen has started", async () => {
    const sentAt = "2026-09-30T09:00:00.000Z";
    const sent = { sentAt, firedAt: sentAt };
    const lines = listed.map((row) =>
      row.id === "l-3"
        ? { ...row, ...sent }
        : row.id === "l-4"
          ? { ...row, ...sent, state: "preparing" as const }
          : row,
    );
    const el = await mount(storedOrder(), { ...stored, lines });

    expect(rows(el)[2]!.querySelector(".step-inc")).not.toBeNull();
    expect(rows(el)[2]!.querySelectorAll(".step-gap")).toHaveLength(1);
    expect(within(el, 2, "data-cancel-line")).not.toBeNull();
    expect(rows(el)[1]!.querySelector(".step-inc")).not.toBeNull();
  });

  it("keeps the dish the kitchen has lined up with the others, stacked or not", async () => {
    const el = await mount(storedOrder());
    el.parentElement!.style.width = "600px";
    const edge = (row: HTMLElement, selector: string, side: "left" | "right") =>
      Math.round(row.querySelector(selector)!.getBoundingClientRect()[side]);
    const columns = () =>
      rows(el).map((row) => ({
        total: edge(row, ".line-total", "right"),
        note: edge(row, ".note-toggle", "right"),
      }));

    expect(new Set(columns().map((row) => JSON.stringify(row))).size).toBe(1);
    el.stacked = true;
    await el.updateComplete;
    expect(new Set(columns().map((row) => JSON.stringify(row))).size).toBe(1);
    expect(new Set(rows(el).map((row) => edge(row, ".count", "left"))).size).toBe(1);
  });

  it("keeps remove and −/+ on the dishes the kitchen does not have, which offer no Cancel", async () => {
    const el = await mount(storedOrder());

    for (const index of [1, 2]) {
      expect(rows(el)[index]!.querySelector(".remove")).not.toBeNull();
      expect(rows(el)[index]!.querySelector(".step-dec")).not.toBeNull();
    }
    expect(all(el, "[data-cancel-line]")).toBe(1);
  });

  it.each([
    ["while its order is edited", { compactRows: true }],
    ["read only", { readOnly: true }],
    ["in a round", { compactRows: true, counterRound: true }],
  ])(
    "limits Cancel to the sent dish on an editable compact row of the Counter's basket, %s",
    async (_case, props) => {
      const { el } = await mountWidget<TillBasket>("till-basket", {
        store: storedOrder(),
        storedLines: stored,
        counterTicket: true,
        lineDetails: true,
        stacked: true,
        ...props,
      });
      const compact = [
        ...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .draft-row"),
      ];
      expect(compact.length).toBeGreaterThan(0);
      expect(all(el, "[data-cancel-dish]")).toBe(_case === "read only" ? 0 : 1);
      const opened: HTMLElement[] = [];
      for (const line of [...el.store.lines]) {
        el.openedLine = line;
        await el.updateComplete;
        const row = el.shadowRoot!.querySelector<HTMLElement>(
          ".order-lines > .draft-row[data-open]",
        );
        if (row === null) continue;
        opened.push(row);
        expect(row.querySelector("[data-cancel-dish]") !== null).toBe(
          _case === "in a round" && line.workingOrderLineId === "l-1",
        );
      }
      expect(opened.length).toBeGreaterThan(0);
      const selector = ".order-lines > .draft-row [data-cancel-dish]";
      const buttons = el.shadowRoot!.querySelectorAll(selector);
      const ids = Array.from(buttons, (button) => button.getAttribute("data-cancel-dish"));
      expect(ids).toEqual(_case === "in a round" ? ["l-1"] : []);
    },
  );

  it("offers Discount on a saved compact row of the Counter's basket only while that row is opened", async () => {
    const store = storedOrder();
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      storedLines: stored,
      counterTicket: true,
      compactRows: true,
    });
    const compact = () => [
      ...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .draft-row"),
    ];
    const offers = (row: Element) => row.querySelectorAll("[data-comp-line], [data-row-choice]");
    expect(compact().map((row) => row.textContent!.includes("Hamburger"))).toEqual([false, true]);
    expect(compact().map((row) => offers(row).length)).toEqual([0, 0]);
    // The dish the kitchen has is drawn as a full row, which keeps its Discount… at all times.
    const full = el.shadowRoot!.querySelector(".order-lines > .entry:not(.draft-row)")!;
    expect(full.textContent).toContain("Croquettes");
    expect(full.querySelectorAll("[data-comp-line]")).toHaveLength(1);
    expect(all(el, "[data-discount-bill]")).toBe(1);

    const { screen, basket, controls } = await openCounterDish({ store, storedLines: stored }, 2);
    expect(basket.querySelectorAll("[data-comp-line]")).toHaveLength(1);
    expect(controls.querySelector("[data-cancel-dish]")).toBeNull();
    const discount = controls.querySelector<HTMLElement>("[data-comp-line]")!;
    expect(discount.getAttribute("aria-label")).toBe("Discount · Hamburger");
    const heard = adjustments(screen);
    discount.click();
    expect(
      heard.map(({ kind, target }) => ({ kind, extras: target.extras?.map((one) => one.lineId) })),
    ).toEqual([{ kind: "comp", extras: ["l-4"] }]);

    await expect.poll(() => basket.querySelector("[data-comp-line]")).toBeNull();
  });

  it("keeps the bill's discount and a full row's Discount… 16 px in from the Counter basket's end", async () => {
    const store = storedOrder();
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      storedLines: stored,
      counterTicket: true,
      compactRows: true,
    });
    el.style.width = "390px";
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const inset = (selector: string) =>
      el.getBoundingClientRect().right -
      el.shadowRoot!.querySelector(selector)!.getBoundingClientRect().right;
    const space4 = tokenLength(el.shadowRoot!, "--wt-space-4");
    expect(inset("[data-discount-bill]"), "the bill's").toBe(space4);
    expect(inset(".order-lines > .entry:not(.draft-row) [data-comp-line]"), "a full row's").toBe(
      space4,
    );
  });

  it("offers one Discount… on every dish, and the bill's discount once", async () => {
    const el = await mount(storedOrder());

    expect(all(el, "[data-comp-line]")).toBe(3);
    expect(all(el, "[data-discount-line]")).toBe(0);
    expect(all(el, "[data-discount-bill]")).toBe(1);
    expect(el.shadowRoot!.querySelector("[data-discount-bill]")!.textContent!.trim()).toBe(
      t("table.discount_bill"),
    );
    expect(within(el, 2, "data-comp-line")!.getAttribute("aria-label")).toBe(
      `${t("comp.title")} · Hamburger`,
    );
    expect(within(el, 2, "data-comp-line")!.textContent!.trim()).toBe(t("comp.title"));
  });

  it("offers an extra, whole and named with its dish, in its dish's one Discount…, and offers no Cancel while its dish is not with the kitchen", async () => {
    const el = await mount(storedOrder());
    const heard = adjustments(el);
    const bacon = t("table.extra_of").replace("{extra}", "Bacon").replace("{dish}", "Hamburger");

    expect(all(el, '[data-comp-dish~="l-4"]')).toBe(0);
    expect(all(el, '[data-comp-dish~="l-3"]')).toBe(1);
    expect(all(el, "[data-discount-extra]")).toBe(0);
    expect(all(el, "[data-cancel-extra]")).toBe(0);
    within(el, 2, "data-comp-line")!.click();

    const extra = {
      lineId: "l-4",
      name: bacon,
      ownName: "Bacon",
      quantity: "1",
      total: "1.50",
      unitTotal: null,
      started: false,
      extra: true,
    };
    expect(heard).toEqual([
      {
        kind: "comp",
        counter: true,
        target: {
          lineId: "l-3",
          name: "Hamburger",
          quantity: "1",
          total: "11.50",
          unitTotal: null,
          started: false,
          extras: [extra],
        },
      },
    ]);
  });

  it("names an extra exactly as typed when its name spells the dish's slot", async () => {
    const store = new WorkingOrderStore();
    const lines = basketLines();
    lines[2]!.extras![0]!.name = "Tea {dish} $&";
    store.loadFrom("wo-9", lines, undefined, 4);
    const el = await mount(store);
    const heard = adjustments(el);
    within(el, 2, "data-comp-line")!.click();
    expect(heard[0]!.target.extras!.map(({ name, ownName }) => [name, ownName])).toEqual([
      ["Tea {dish} $& (with Hamburger)", "Tea {dish} $&"],
    ]);
  });

  it.each([undefined, "daily"])("keeps Cancel on dish only, %s", async (setMenuId) => {
    const store = storedOrder();
    if (setMenuId) store.lines[2]!.setMenuId = setMenuId;
    const sent = {
      ...stored,
      lines: listed.map((row) => ({ ...row, sentAt: "2026-09-30T09:00:00.000Z" })),
    };
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      storedLines: sent,
      counterTicket: true,
      counterRound: true,
      compactRows: true,
    });
    const row = () => el.cancelControl("l-3")!.closest(".entry")!;
    expect(row().textContent).toContain("Bacon");
    expect(all(el, "[data-cancel-extra]")).toBe(0);
    checkCross(row(), "Cancel · Hamburger");
    const height = row().getBoundingClientRect().height;
    const unlock = store.lockEdits();
    await el.updateComplete;
    expect(el.cancelControl("l-3")).toHaveProperty("disabled", true);
    expect(row().querySelector(".remove")).toBe(el.cancelControl("l-3"));
    unlock();
    el.orderInFlight = true;
    await el.updateComplete;
    expect(el.cancelControl("l-3")).toHaveProperty("disabled", true);
    expect(row().querySelector(".remove")).toHaveProperty("disabled", true);
    expect(row().getBoundingClientRect().height).toBe(height);
    el.store.markSaved(5);
    el.requestUpdate();
    await el.updateComplete;
    expect(el.cancelControl("l-3")).toHaveProperty("disabled", true);
  });

  it("cancels an extra on its own and whole once its dish is with the kitchen", async () => {
    const sentBurger: StoredLines = {
      ...stored,
      lines: listed.map((line) =>
        line.lineNo === 3
          ? { ...line, sentAt: "2026-09-30T09:00:00.000Z", state: "queued" as const }
          : line,
      ),
    };
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store: storedOrder(),
      storedLines: sentBurger,
      lineDetails: true,
      allowPickRemoval: true,
    });
    const heard = adjustments(el);

    expect(all(el, "[data-cancel-extra]")).toBe(1);
    const cross = within(el, "2-0", "data-cancel-extra")!;
    expect(cross.closest(".option")).not.toBeNull();
    const option = cross.closest(".option")!;
    expect(option.querySelector("[data-remove-extra]")).toBeNull();
    for (const width of [390, 320]) {
      el.parentElement!.style.width = width + "px";
      checkCross(option, "Cancel · Bacon (with Hamburger)");
      const name = option.querySelector(".name")!.getBoundingClientRect();
      const button = cross.getBoundingClientRect();
      expect(button.top, String(width)).toBeLessThan(name.bottom);
      expect(button.bottom).toBeGreaterThan(name.top);
      const price = option.querySelector(".option-total")!.getBoundingClientRect();
      expect(price.right).toBeCloseTo(
        rows(el)[2]!.querySelector(".line-total")!.getBoundingClientRect().right,
      );
      expect(button.right <= price.left || price.right <= button.left).toBe(true);
    }
    cross.click();

    expect(heard).toEqual([
      {
        kind: "cancel",
        counter: true,
        target: expect.objectContaining({
          lineId: "l-4",
          quantity: "1",
          unitTotal: null,
          extra: true,
        }),
      },
    ]);
  });

  it("shows each part of a dish split by a give-away with its own extra, and offers that extra in its part's Discount… while it still costs something", async () => {
    const store = new WorkingOrderStore();
    const bacon = {
      listId: "list-extras",
      productId: "p-bacon",
      name: "Bacon",
      price: "1.50",
      quantity: 1,
    };
    store.loadFrom(
      "wo-9",
      [
        { workingOrderLineId: "l-3", product: burger, quantity: "1", extras: [bacon] },
        {
          workingOrderLineId: "l-5",
          product: { ...burger, unitPrice: "0.00" },
          quantity: "1",
          extras: [{ ...bacon, price: "0.00" }],
        },
      ],
      undefined,
      4,
    );
    const split: StoredLines = {
      ...stored,
      lines: [
        listed[2]!,
        listed[3]!,
        {
          ...listed[2]!,
          id: "l-5",
          lineNo: 5,
          unitPriceGross: "0.00",
          listUnitPriceGross: "10.00",
        },
        {
          ...listed[3]!,
          id: "l-6",
          lineNo: 6,
          parentLineNo: 5,
          unitPriceGross: "0.00",
          listUnitPriceGross: "1.50",
        },
      ],
    };
    const el = await mount(store, split);
    const heard = adjustments(el);
    const extraTotals = [...el.shadowRoot!.querySelectorAll(".option-total")];

    expect(extraTotals[0]!.querySelector("s")).toBeNull();
    expect(extraTotals[1]!.querySelector("s")!.textContent).toBe(
      formatMoney("1.50", currentLocale()),
    );
    within(el, 0, "data-comp-line")!.click();
    within(el, 1, "data-comp-line")!.click();
    expect(
      heard.map(({ target }) => [
        target.lineId,
        target.extras!.map((extra) => [extra.lineId, extra.total]),
      ]),
    ).toEqual([
      ["l-3", [["l-4", "1.50"]]],
      ["l-5", []],
    ]);
  });

  it("shows a dish's price before it was given away, struck through", async () => {
    const el = await mount(storedOrder());

    const total = rows(el)[1]!.querySelector(".line-total")!;
    expect(total.querySelector("s")!.textContent).toBe(formatMoney("2.50", currentLocale()));
    expect(total.querySelector("[data-price-was]")!.textContent!.trim()).toBe(t("table.price_was"));
    expect(total.textContent).toContain(formatMoney("0.00", currentLocale()));
    expect(rows(el)[0]!.querySelector(".line-total s")).toBeNull();
  });

  it("shows an extra's price before its dish was given away, struck through", async () => {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "wo-9",
      [
        {
          workingOrderLineId: "l-3",
          product: { ...burger, unitPrice: "0.00" },
          quantity: "2",
          extras: [
            {
              listId: "list-extras",
              productId: "p-bacon",
              name: "Bacon",
              price: "0.00",
              quantity: 1,
            },
          ],
        },
      ],
      undefined,
      4,
    );
    const comped: StoredLines = {
      ...stored,
      lines: [
        { ...listed[2]!, quantity: "2.000", unitPriceGross: "0.00", listUnitPriceGross: "10.00" },
        { ...listed[3]!, quantity: "2.000", unitPriceGross: "0.00", listUnitPriceGross: "1.50" },
      ],
    };
    const el = await mount(store, comped);

    expect(rows(el)[0]!.querySelector(".line-total s")!.textContent).toBe(
      formatMoney("20.00", currentLocale()),
    );
    const extra = el.shadowRoot!.querySelector(".option-total")!;
    expect(extra.querySelector("s")!.textContent).toBe(formatMoney("3.00", currentLocale()));
    expect(extra.textContent).toContain(formatMoney("0.00", currentLocale()));
  });

  it("sends Cancel on several whole units with each unit's price, from the counter", async () => {
    const el = await mount(storedOrder());
    const heard = adjustments(el);

    within(el, 0, "data-cancel-line")!.click();

    expect(heard).toEqual([
      {
        kind: "cancel",
        counter: true,
        target: {
          lineId: "l-1",
          name: "Croquettes",
          quantity: "2",
          total: "6.00",
          unitTotal: "3.00",
          started: true,
        },
      },
    ]);
  });

  it("comps one of a dish with its extras by each unit's share of them", async () => {
    const store = storedOrder();
    const twoBurgers: StoredLines = {
      ...stored,
      lines: listed.map((line) =>
        line.lineNo === 3 || line.lineNo === 4 ? { ...line, quantity: "2.000" } : line,
      ),
    };
    const el = await mount(store, twoBurgers);
    const heard = adjustments(el);

    within(el, 2, "data-comp-line")!.click();

    expect(heard.map(({ kind, target }) => [kind, target.total, target.unitTotal])).toEqual([
      ["comp", "23.00", "11.50"],
    ]);
  });

  it("comps the whole order as the server listed it", async () => {
    const el = await mount(storedOrder());
    const heard = adjustments(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-discount-bill]")!.click();

    expect(heard).toEqual([
      {
        kind: "discount",
        counter: true,
        target: {
          lineId: null,
          name: t("adjust.whole_bill"),
          quantity: null,
          total: "17.50",
          unitTotal: null,
        },
      },
    ]);
  });
});

describe("till-basket: no adjustments until the basket matches the stored order", () => {
  const none = (el: TillBasket) =>
    all(el, "[data-cancel-line]") + all(el, "[data-comp-line]") + all(el, "[data-discount-bill]");

  it("offers none on a walk-up basket", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(croquettes, "2");
    const el = await mount(store, null);
    expect(none(el)).toBe(0);
    expect(rows(el)[0]!.querySelector(".remove")).not.toBeNull();
  });

  it("offers none once the basket is changed, and the dish the kitchen has still has no remove", async () => {
    const store = storedOrder();
    const el = await mount(store);

    store.setLineQuantity(2, "2");
    await el.updateComplete;

    expect(none(el)).toBe(0);
    expect(rows(el)[0]!.querySelector(".remove")).toBeNull();
    expect(rows(el)[0]!.querySelector(".step-dec")).toBeNull();
  });

  it("offers none while the basket is being sent", async () => {
    const store = storedOrder();
    const el = await mount(store);

    store.sending = true;
    await el.updateComplete;

    expect(none(el)).toBe(0);
  });

  it("offers none when the listing is of another revision or another order", async () => {
    const other = await mount(storedOrder(), { ...stored, revision: 5 });
    expect(none(other)).toBe(0);
    const elsewhere = await mount(storedOrder(), { ...stored, orderId: "wo-8" });
    expect(none(elsewhere)).toBe(0);
    expect(rows(elsewhere)[0]!.querySelector(".remove")).not.toBeNull();
  });
});

describe("A1208 a retrieved row of identical portions", () => {
  const cheese = {
    listId: "list-extras",
    productId: "p-cheese",
    name: "Cheese",
    price: "1.00",
    quantity: 1,
  };
  const sent = { sentAt: "2026-10-29T09:00:00.000Z", firedAt: "2026-10-29T09:00:00.000Z" };
  const dish = (id: string, lineNo: number) =>
    tabLine({
      id,
      lineNo,
      productId: "burger",
      unitPriceGross: "10.00",
      portion: true,
      movable: true,
      stationId: "grill",
      state: "queued",
      ...sent,
    });
  const topping = (id: string, lineNo: number, parentLineNo: number) =>
    tabLine({
      id,
      lineNo,
      parentLineNo,
      productId: "p-cheese",
      listId: "list-extras",
      unitPrecision: null,
      unitPriceGross: "1.00",
    });
  const portions: StoredLines = {
    orderId: "wo-9",
    revision: 4,
    lines: [
      dish("b-1", 1),
      dish("b-2", 2),
      dish("b-3", 3),
      topping("c-1", 4, 1),
      topping("c-2", 5, 2),
      topping("c-3", 6, 3),
    ],
  };
  function rowOfThree(): WorkingOrderStore {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "wo-9",
      [
        {
          workingOrderLineId: "b-1",
          portionLineIds: ["b-1", "b-2", "b-3"],
          product: burger,
          quantity: "3",
          extras: [cheese],
        },
      ],
      undefined,
      4,
    );
    return store;
  }
  const cheeseOfBurger = () =>
    t("table.extra_of").replace("{extra}", "Cheese").replace("{dish}", "Hamburger");

  it("keeps + on a row when the kitchen has started the extra of a dish other than its first", async () => {
    const el = await mount(rowOfThree(), portions);
    expect(rows(el)[0]!.querySelector(".step-inc")).not.toBeNull();

    el.storedLines = {
      ...portions,
      lines: portions.lines.map((row) =>
        row.id === "c-2" ? { ...row, state: "preparing" as const } : row,
      ),
    };
    await el.updateComplete;

    expect(rows(el)[0]!.querySelector(".step-inc")).not.toBeNull();
  });

  it("comps the row as every dish in it, counted in dishes", async () => {
    const el = await mount(rowOfThree(), portions);
    const heard = adjustments(el);

    within(el, 0, "data-comp-line")!.click();

    expect(heard).toEqual([
      {
        kind: "comp",
        counter: true,
        target: {
          lineId: "b-1",
          lineIds: ["b-1", "b-2", "b-3"],
          name: "Hamburger",
          quantity: "3",
          total: "33.00",
          unitTotal: "11.00",
          started: false,
          extras: [
            {
              lineId: "c-1",
              lineIds: ["c-1", "c-2", "c-3"],
              name: cheeseOfBurger(),
              ownName: "Cheese",
              quantity: "3",
              total: "3.00",
              unitTotal: null,
              started: false,
              extra: true,
              kitchenTold: true,
            },
          ],
        },
      },
    ]);
  });

  it("cancels the row as every dish in it", async () => {
    const el = await mount(rowOfThree(), portions);
    const heard = adjustments(el);

    within(el, 0, "data-cancel-line")!.click();

    expect(heard).toEqual([
      {
        kind: "cancel",
        counter: true,
        target: expect.objectContaining({
          lineId: "b-1",
          lineIds: ["b-1", "b-2", "b-3"],
          quantity: "3",
        }),
      },
    ]);
    expect(heard[0]!.target).not.toHaveProperty("extras");
  });

  it("offers the row's cheese, in the row's Discount…, as the cheese of every dish in it", async () => {
    const el = await mount(rowOfThree(), portions);
    const heard = adjustments(el);

    expect(all(el, '[data-comp-dish~="c-1"]')).toBe(0);
    within(el, 0, "data-comp-line")!.click();

    expect(
      heard.map(({ kind, counter, target }) => ({ kind, counter, target: target.extras![0] })),
    ).toEqual([
      {
        kind: "comp",
        counter: true,
        target: {
          lineId: "c-1",
          lineIds: ["c-1", "c-2", "c-3"],
          name: cheeseOfBurger(),
          ownName: "Cheese",
          quantity: "3",
          total: "3.00",
          unitTotal: null,
          started: false,
          extra: true,
          kitchenTold: true,
        },
      },
    ]);
  });

  it("offers no Cancel on the row's cheese, which the server cancels only one line at a time", async () => {
    const el = await mount(rowOfThree(), portions);

    expect(within(el, "0", "data-cancel-line")).not.toBeNull();
    expect(within(el, "0", "data-comp-line")).not.toBeNull();
    expect(all(el, "[data-cancel-extra]")).toBe(0);
  });

  it("moves the row to another station as every dish in it", async () => {
    const el = await mount(rowOfThree(), portions);
    const heard: unknown[] = [];
    el.addEventListener("move-station", (event) => heard.push((event as CustomEvent).detail));

    within(el, "0", "data-move-station")!.click();

    expect(heard).toEqual([
      {
        workingOrderId: "wo-9",
        lineId: "b-1",
        lineIds: ["b-1", "b-2", "b-3"],
        name: "Hamburger",
        stationId: "grill",
        counter: true,
      },
    ]);
  });

  it("offers nothing on a row, or its extras, whose listing lacks one of its dishes", async () => {
    const lacking: StoredLines = {
      ...portions,
      lines: portions.lines.filter((line) => line.id !== "b-3" && line.id !== "c-3"),
    };
    const store = rowOfThree();
    const el = await mount(store, lacking);
    expect(all(el, ".remove")).toBe(0);

    expect(all(el, "[data-comp-line], [data-cancel-line], [data-move-station]")).toBe(0);
    expect(all(el, "[data-cancel-extra]")).toBe(0);
    expect(all(el, "[data-discount-bill]")).toBe(1);
    const { el: details } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      storedLines: lacking,
      stationMoveLines: lacking,
    });
    details.openLineDetails(store.lines[0]!);
    await details.updateComplete;
    const picker = details.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
    expect(picker.querySelector("[data-move-station]")).toBeNull();
  });

  it("moves the row from its panel as every dish in it", async () => {
    const store = rowOfThree();
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      storedLines: portions,
      stationMoveLines: portions,
    });
    const heard: unknown[] = [];
    el.addEventListener("move-station", (event) => heard.push((event as CustomEvent).detail));
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;

    await userEvent.click(picker.querySelector<HTMLElement>("[data-move-station]")!);

    expect(heard).toEqual([
      {
        workingOrderId: "wo-9",
        lineId: "b-1",
        lineIds: ["b-1", "b-2", "b-3"],
        name: "Hamburger",
        stationId: "grill",
        counter: true,
      },
    ]);
  });
});
