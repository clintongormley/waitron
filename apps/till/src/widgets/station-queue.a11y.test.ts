import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { StationThresholds } from "@waitron/shared";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  resetPage,
  segmentedButtons,
  segmentedButton,
} from "./test-helpers.js";
import "./station-queue.js";
import type { TillStationQueue } from "./station-queue.js";
import type { KitchenNotice, StationQueueGroup } from "../api/client.js";
import { kitchenStamps } from "../../test/kitchen-stamps.js";

// The shipped DB defaults. Unless a case injects `now`, every card ages off the REAL wall clock
// against its fixed `queuedAt` and renders `forgotten`.
const DEFAULT_THRESHOLDS: StationThresholds = {
  warmAfterMinutes: 5,
  overdueAfterMinutes: 10,
  forgottenAfterMinutes: 15,
};

// One order with a line in each of the three kitchen states + a second order, so axe sees the queued,
// preparing and (inert) ready cells plus a labelled and an unlabelled ticket in one mount.
const groups: StationQueueGroup[] = [
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-1",
    orderNumber: 5,
    label: "Table 4",
    queuedAt: "2026-08-17T10:00:00.000Z",
    status: "placed", // awaiting the fiscal collect — no handover button
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    items: [
      {
        allergy: null,
        id: "ti-1",
        workingOrderLineId: "wol-1",
        state: "queued",
        name: "Paella",
        crossRefs: [
          {
            kind: "with",
            name: "CHIPS",
            perDish: 2,
            stationName: "Fryer",
            addAllergens: { gluten: { kinds: ["wheat" as const] } },
          },
        ],
        quantity: "2.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
      {
        allergy: null,
        id: "ti-2",
        workingOrderLineId: "wol-2",
        state: "preparing",
        name: "Agua",
        crossRefs: [{ kind: "for", name: "BURG", stationName: "Grill" }],
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "preparing",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
      {
        allergy: null,
        id: "ti-3",
        workingOrderLineId: "wol-3",
        state: "ready",
        name: "Café",
        crossRefs: [{ kind: "for", name: "AGUA", stationName: null }],
        quantity: "3.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "ready",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: "2026-08-17T10:00:00.000Z",
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
    ],
  },
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-2",
    orderNumber: 6,
    label: null,
    queuedAt: "2026-08-17T10:05:00.000Z",
    status: "settled", // a Mode-P pickup — its card carries the collect button (a11y-checked here)
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    items: [
      {
        allergy: null,
        id: "ti-4",
        workingOrderLineId: "wol-4",
        state: "queued",
        name: "Vino",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:05:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:05:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:05:00.000Z",
      },
    ],
  },
];

// A coursed order for the course-grouping / held-greying a11y sweep: a fired
// null course (no header), a fired named course, and a HELD later course (greyed lines without a Fire button).
const coursedGroups: StationQueueGroup[] = [
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-c",
    orderNumber: 7,
    label: "Table 2",
    queuedAt: "2026-08-17T10:00:00.000Z",
    status: "placed",
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    items: [
      {
        allergy: null,
        id: "it-bread",
        workingOrderLineId: "wl-bread",
        state: "preparing",
        name: "Pan",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "preparing",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
      {
        allergy: null,
        id: "it-start",
        workingOrderLineId: "wl-start",
        state: "queued",
        name: "Ensalada",
        quantity: "1.000",
        course: { id: "co-start", name: "Entrantes", displayOrder: 1 },
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
      {
        allergy: null,
        id: "it-main",
        workingOrderLineId: "wl-main",
        state: "queued",
        name: "Solomillo",
        quantity: "1.000",
        // HELD — greyed and non-advanceable.
        course: { id: "co-main", name: "Principales", displayOrder: 2 },
        firedAt: null,
        phase: "held",
        requestedAt: null,
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
    ],
  },
];

const modifierGroups: StationQueueGroup[] = [
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-mod",
    orderNumber: 9,
    label: null,
    queuedAt: "2026-08-17T10:00:00.000Z",
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    status: "placed",
    items: [
      {
        allergy: null,
        id: "ti-mod",
        workingOrderLineId: "wol-mod",
        state: "queued",
        name: "Cortado",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
        modifiers: [{ name: "Grande" }, { name: "Leche avena" }],
      },
    ],
  },
];

const customisationGroups: StationQueueGroup[] = [
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-cust",
    orderNumber: 12,
    label: null,
    queuedAt: "2026-08-17T10:00:00.000Z",
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    status: "placed",
    items: [
      {
        allergy: null,
        id: "ti-cust",
        workingOrderLineId: "wol-cust",
        state: "queued",
        name: "Chuletón",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
        note: "sin sal",
      },
    ],
  },
];

const allergenGroups: StationQueueGroup[] = [
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-al",
    orderNumber: 11,
    label: null,
    queuedAt: "2026-08-17T10:00:00.000Z",
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    status: "placed",
    items: [
      {
        allergy: null,
        id: "ti-al",
        workingOrderLineId: "wol-al",
        state: "queued",
        name: "Hamburguesa",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
        asServed: { allergens: { milk: {} }, pending: false },
      },
      {
        allergy: null,
        id: "ti-al-pending",
        workingOrderLineId: "wol-al-pending",
        state: "queued",
        name: "Especial",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
        asServed: { allergens: {}, pending: true },
      },
    ],
  },
];

const dietGroups: StationQueueGroup[] = [
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-di",
    orderNumber: 21,
    label: null,
    queuedAt: "2026-08-17T10:00:00.000Z",
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    status: "placed",
    items: [
      {
        allergy: null,
        id: "ti-di-v",
        workingOrderLineId: "wol-di-v",
        state: "queued",
        name: "Ensalada",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
        asServedDiet: { vegan: "yes", vegetarian: "yes", contains: [], halal: "yes" },
      },
      {
        allergy: null,
        id: "ti-di-m",
        workingOrderLineId: "wol-di-m",
        state: "queued",
        name: "Chuleta",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
        asServedDiet: { vegan: "no", vegetarian: "no", contains: ["meat"] },
      },
      {
        allergy: null,
        id: "ti-di-p",
        workingOrderLineId: "wol-di-p",
        state: "queued",
        name: "Especial",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
        asServedDiet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
      },
    ],
  },
];

// One notice of each kind, with every optional part shown somewhere: a started void, a changed line
// with its new note, a weighed quantity, a move naming its new table, a signed change each way, and
// a change naming the extra taken off the dish.
const baseNotice: KitchenNotice = {
  id: "kn-void",
  stationId: "st-1",
  workingOrderId: "wo-1",
  orderLabel: "#5 · Table 4",
  kind: "void",
  lineName: "Burger",
  unitName: null,
  soldInEach: false,
  quantity: "1.000",
  note: null,
  wasStarted: true,
  movedTo: null,
  reroutedTo: null,
  direction: null,
  cancelledExtra: null,
  createdAt: "2026-08-17T10:10:00.000Z",
};
const notices: KitchenNotice[] = [
  baseNotice,
  {
    ...baseNotice,
    id: "kn-recalled",
    kind: "recalled",
    wasStarted: false,
    quantity: "0.250",
    unitName: { "es-ES": "kg" },
  },
  { ...baseNotice, id: "kn-changed", kind: "changed", wasStarted: false, note: "no onions" },
  // A kitchen-note change listing several dishes, one started and one with its own note.
  {
    ...baseNotice,
    id: "kn-note-change",
    kind: "changed",
    wasStarted: false,
    orderNoteChange: { before: "Old train", after: "New train" },
    dishes: [
      {
        lineName: "Burger",
        unitName: null,
        soldInEach: false,
        quantity: "1.000",
        note: "no onions",
        wasStarted: false,
      },
      {
        lineName: "Croquetas",
        unitName: null,
        soldInEach: false,
        quantity: "2.000",
        note: null,
        wasStarted: true,
      },
    ],
  },
  { ...baseNotice, id: "kn-moved", kind: "moved", wasStarted: false, movedTo: "Terraza 2" },
  // Moved to the counter, onto an order with another number.
  {
    ...baseNotice,
    id: "kn-moved-counter",
    kind: "moved",
    wasStarted: false,
    movedTo: null,
    orderLabel: "#28 → #27",
  },
  { ...baseNotice, id: "kn-rerouted", kind: "rerouted", wasStarted: false, reroutedTo: "Grill" },
  // A HOLD correction's two directions.
  { ...baseNotice, id: "kn-added", kind: "changed", wasStarted: false, direction: "added" },
  { ...baseNotice, id: "kn-removed", kind: "changed", wasStarted: false, direction: "removed" },
  // An extra taken off the dish.
  { ...baseNotice, id: "kn-extra", kind: "changed", wasStarted: false, cancelledExtra: "Gherkins" },
];

const partyGroups: StationQueueGroup[] = [
  {
    dining: "eat_in",
    kitchenNote: null,
    orderId: "wo-p",
    orderNumber: 9,
    label: "Table 4",
    queuedAt: "2026-08-17T10:00:00.000Z",
    status: "open",
    thresholds: DEFAULT_THRESHOLDS,
    bumpMode: "line",
    party: { id: "v-4", revision: 12 },
    printProblem: true,
    items: [
      {
        allergy: null,
        id: "it-moved",
        workingOrderLineId: "wl-moved",
        state: "queued",
        name: "Pan",
        quantity: "1.000",
        course: null,
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "waiting",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
      {
        allergy: null,
        id: "it-salad",
        workingOrderLineId: "wl-salad",
        state: "preparing",
        name: "Ensalada",
        quantity: "1.000",
        course: null,
        group: { id: "g-2", position: 2, displayNumber: 2, numberPartyId: "v-4", state: "fired" },
        firedAt: "2026-08-17T10:00:00.000Z",
        phase: "preparing",
        requestedAt: "2026-08-17T10:00:00.000Z",
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
      {
        allergy: null,
        id: "it-steak",
        workingOrderLineId: "wl-steak",
        state: "queued",
        name: "Solomillo",
        quantity: "2.000",
        course: null,
        group: { id: "g-3", position: 3, displayNumber: 3, numberPartyId: "v-4", state: "held" },
        firedAt: null,
        phase: "held",
        requestedAt: null,
        readyAt: null,
        passControlled: false,
        queuedAt: "2026-08-17T10:00:00.000Z",
      },
    ],
  },
];

beforeEach(async () => {
  await page.viewport(1280, 900);
});
afterEach(resetPage);
afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-station-queue a11y (%s theme)", (theme) => {
  it("an empty queue has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups: [] },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("the board (cards across three columns) has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups, stationId: "st-1" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("a board with Overview has no violations", async () => {
    const held = { ...groups[0]!, orderId: "wo-held", orderNumber: 7, label: "Table 7" };
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: [
          ...groups,
          {
            ...held,
            items: held.items.map((item) => ({
              ...item,
              id: `${item.id}-held`,
              firedAt: null,
              ...kitchenStamps({ state: item.state, firedAt: null }),
            })),
          },
        ],
        stationId: "st-1",
        columns: {
          order: ["overview", "waiting", "preparing", "ready"],
          hidden: [],
          collapsed: [],
        },
        now: Date.parse("2026-08-17T10:20:00.000Z"),
        reducedMotion: true,
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-overview-held]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it.each([
    {
      name: "Waiting with its Held part",
      order: ["overview", "waiting", "preparing", "ready"],
      part: true,
    },
    {
      name: "Waiting and Held apart",
      order: ["overview", "held", "waitingOnly", "preparing", "ready"],
      part: false,
    },
  ] as const)("a board showing $name has no violations", async ({ order, part }) => {
    const held = { ...groups[0]!, orderId: "wo-held", orderNumber: 7, label: "Table 7" };
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: [
          ...groups,
          {
            ...held,
            items: held.items.map((item) => ({
              ...item,
              id: `${item.id}-held`,
              firedAt: null,
              ...kitchenStamps({ state: item.state, firedAt: null }),
            })),
          },
        ],
        stationId: "st-1",
        columns: { order: [...order], hidden: [], collapsed: [] },
        now: Date.parse("2026-08-17T10:20:00.000Z"),
        reducedMotion: true,
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-held-part]") !== null).toBe(part);
    expect(el.shadowRoot!.querySelector('[data-column="held"]') !== null).toBe(!part);
    await expectNoA11yViolations(host);
  });

  it("the board's narrow tabs: Waiting's panel with its Held part has no violations", async () => {
    await page.viewport(390, 844);
    const held = { ...groups[0]!, orderId: "wo-held", orderNumber: 7, label: "Table 7" };
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: [
          ...groups,
          {
            ...held,
            items: held.items.map((item) => ({
              ...item,
              id: `${item.id}-held`,
              firedAt: null,
              ...kitchenStamps({ state: item.state, firedAt: null }),
            })),
          },
        ],
        stationId: "st-1",
        columns: {
          order: ["overview", "waiting", "preparing", "ready"],
          hidden: [],
          collapsed: [],
        },
        now: Date.parse("2026-08-17T10:20:00.000Z"),
        reducedMotion: true,
      },
      theme,
    );
    segmentedButton(el.shadowRoot!, "[data-column-tabs]", "waiting")!.click();
    await el.updateComplete;
    const panel = el.shadowRoot!.querySelector<HTMLElement>("[data-tab-panel]")!;
    expect(panel.dataset.tabPanel).toBe("waiting");
    expect(panel.querySelector("[data-held-part]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("the board's narrow tabs: the narrow tabs have no violations", async () => {
    await page.viewport(390, 844);
    const props = {
      groups,
      stationId: "st-1",
      columns: {
        order: ["overview", "waiting", "preparing", "ready"],
        hidden: [],
        collapsed: [],
      },
      now: Date.parse("2026-08-17T10:20:00.000Z"),
      reducedMotion: true,
    } satisfies Partial<TillStationQueue>;
    const first = await mountWidget<TillStationQueue>("till-station-queue", props, theme);
    const second = await mountWidget<TillStationQueue>("till-station-queue", props, theme);
    const page390 = document.createElement("div");
    document.body.append(page390);
    page390.append(first.host, second.host);
    await Promise.all([first.el.updateComplete, second.el.updateComplete]);
    for (const { el } of [first, second]) {
      expect(segmentedButtons(el.shadowRoot!, "[data-column-tabs]")).toHaveLength(4);
    }
    try {
      await expectNoA11yViolations(page390);
    } finally {
      page390.remove();
    }
  });

  it("the late bar: a late tab and a late strip have no violations", async () => {
    const props = (collapsed: ("waiting" | "preparing")[]) =>
      ({
        groups,
        stationId: "st-1",
        columns: { order: ["overview", "waiting", "preparing", "ready"], hidden: [], collapsed },
        now: Date.parse("2026-08-17T10:20:00.000Z"),
        reducedMotion: true,
      }) satisfies Partial<TillStationQueue>;
    await page.viewport(390, 844);
    const narrow = await mountWidget<TillStationQueue>("till-station-queue", props([]), theme);
    expect(
      segmentedButtons(narrow.el.shadowRoot!, "[data-column-tabs]").some((button) =>
        button.part.contains("attention"),
      ),
    ).toBe(true);
    await expectNoA11yViolations(narrow.host);
    cleanupWidgets();
    await page.viewport(1280, 900);
    const wide = await mountWidget<TillStationQueue>(
      "till-station-queue",
      props(["waiting", "preparing"]),
      theme,
    );
    expect(wide.el.shadowRoot!.querySelector("[data-column-toggle][data-late]")).not.toBeNull();
    await expectNoA11yViolations(wide.host);
  });

  it("a board with a collapsed column has no violations", async () => {
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups,
        stationId: "st-1",
        columns: { order: ["waiting", "preparing", "ready"], hidden: [], collapsed: ["ready"] },
        now: Date.parse("2026-08-17T10:20:00.000Z"),
        reducedMotion: true,
      },
      theme,
    );
    const ready = el.shadowRoot!.querySelector('[data-column-toggle="ready"]');
    expect(ready?.getAttribute("aria-expanded")).toBe("false");
    await expectNoA11yViolations(host);
  });

  it("the board's header row with a hidden column has no violations", async () => {
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups,
        stationId: "st-1",
        columns: { order: ["waiting", "preparing", "ready"], hidden: ["preparing"], collapsed: [] },
        now: Date.parse("2026-08-17T10:20:00.000Z"),
        reducedMotion: true,
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-board-head] [data-columns-open]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("the board with orders whose dishes were sent under other numbers has no violations", async () => {
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: groups.map((group) => ({ ...group, formerNumbers: [28, 30] })),
        stationId: "st-1",
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector(".number .was")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("a card listing another station's dishes has no violations", async () => {
    const { host, el } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: [
          {
            ...groups[0]!,
            elsewhere: [
              {
                id: "other-burger",
                name: "Burger",
                quantity: "2.000",
                unitName: null,
                unitPrecision: null,
                soldInEach: true,
                stationName: "Grill",
                state: "preparing",
                held: false,
              },
            ],
          },
        ],
        stationId: "st-1",
      },
      theme,
    );
    if (!el.shadowRoot!.querySelector(".elsewhere")) throw new Error("other station missing");
    await expectNoA11yViolations(host);
  });

  it("Move buttons on queued held and fired dishes have no violations", async () => {
    const { host, el } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups: [...groups, ...coursedGroups], stationId: "st-1", canMove: true },
      theme,
    );
    if (el.shadowRoot!.querySelectorAll("[data-move-station]").length < 3)
      throw new Error("Move buttons missing");
    await expectNoA11yViolations(host);
  });

  it("whole-ticket bump mode, with a card's heading button, has no violations", async () => {
    const { host, el } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: groups.map((g) => ({ ...g, bumpMode: "ticket" as const })),
        stationId: "st-1",
      },
      theme,
    );
    if (el.shadowRoot!.querySelector("button[data-card-head]") === null)
      throw new Error("heading button missing");
    await expectNoA11yViolations(host);
  });

  it("the course-grouped board (headers and greyed held lines) has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups: coursedGroups, stationId: "st-1", ...{} },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("a dish with selected options (ordering modifiers, indented sub-text) has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups: modifierGroups, stationId: "st-1" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("a dish with a per-line note (indented sub-text) has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups: customisationGroups, stationId: "st-1" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("the as-served allergen board (allergen icons, a dish still pending review) has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups: allergenGroups, stationId: "st-1" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("the as-served diet board (vegan/vegetarian/halal badges, contains-meat chip, not-reviewed note) has no violations", async () => {
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups: dietGroups, stationId: "st-1" },
      theme,
    );
    expect(el.shadowRoot!.querySelector('[data-diet="vegan"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-diet-pending]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("the reprint board (per-order Reprint wt-button on each card) has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups, stationId: "st-1", showReprint: true },
      theme,
    );
    await expectNoA11yViolations(host);
  });
  it("A773 fire paper: a Bar card naming the stations it goes with has no violations", async () => {
    const muscatWine = {
      allergy: null,
      id: "ti-moscatel",
      workingOrderLineId: "wol-moscatel",
      state: "queued" as const,
      name: "Moscatel",
      quantity: "1.000",
      course: null,
      firedAt: "2026-08-17T10:00:00.000Z",
      queuedAt: "2026-08-17T10:00:00.000Z",
      group: {
        id: "g-4",
        position: 4,
        displayNumber: 4,
        numberPartyId: "pa-1",
        state: "fired" as const,
        goesWith: ["Grill", "Pastry"],
      },
    };
    const { host, el } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: [{ ...groups[0]!, items: [{ ...muscatWine, ...kitchenStamps(muscatWine) }] }],
        stationId: "st-bar",
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-goes-with]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("a party's card by group (held note, printing problem, Reprint) has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: partyGroups,
        stationId: "st-1",
        ...{},
        showReprint: true,
      },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("the notices strip, one of each kind, above the board has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups, notices, stationId: "st-1" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("the notices strip above an empty queue has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      { groups: [], notices },
      theme,
    );
    await expectNoA11yViolations(host);
  });
  it("a moved dish has no violations", async () => {
    const { host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: [
          {
            ...groups[0]!,
            items: [
              {
                ...groups[0]!.items[0]!,
                lastMove: {
                  fromStationName: "Grill",
                  personName: "Luis",
                  deviceName: "Till 2",
                  movedAt: "2026-10-10T18:12:00.000Z",
                },
              },
            ],
          },
        ],
        stationId: "st-1",
        canMove: true,
      },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("dishes sent after their period have no violations", async () => {
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: [
          {
            ...groups[0]!,
            items: groups[0]!.items.map((item) => ({ ...item, afterPeriod: "Lunch" })),
          },
        ],
        stationId: "st-1",
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-after-period]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("a board with a fresh, warm, overdue, forgotten and held card and the header line has no violations", async () => {
    const at = (minute: number) => `2026-08-17T10:${String(minute).padStart(2, "0")}:00.000Z`;
    const card = (orderNumber: number, minute: number, fired = true): StationQueueGroup => ({
      ...groups[0]!,
      orderId: `wo-age-${orderNumber}`,
      orderNumber,
      label: `Table ${orderNumber}`,
      queuedAt: at(minute),
      items: [
        {
          ...groups[0]!.items[0]!,
          id: `ti-age-${orderNumber}`,
          name: "Octopus",
          firedAt: fired ? at(minute) : null,
          queuedAt: at(minute),
        },
      ],
    });
    const { el, host } = await mountWidget<TillStationQueue>(
      "till-station-queue",
      {
        groups: [card(1, 18), card(2, 13), card(3, 8), card(4, 0), card(5, 0, false)],
        stationId: "st-1",
        now: Date.parse(at(20)),
        reducedMotion: true,
      },
      theme,
    );
    for (const band of ["fresh", "warm", "overdue", "forgotten", "held"]) {
      expect(
        el.shadowRoot!.querySelector(`[data-card].${band === "held" ? "held" : `age-${band}`}`),
      ).not.toBeNull();
    }
    expect(el.shadowRoot!.querySelector("[data-kitchen-counts]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
