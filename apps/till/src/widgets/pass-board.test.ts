import type { WtButton } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, resetPage, tokenColour } from "./test-helpers.js";
import { CARD_COLUMN_TEXT_WIDTHS, OVERVIEW_COLUMN_REMS } from "../state/kitchen-board-fit.js";
import { type ColumnKey, type ColumnState, PASS_COLUMNS } from "../state/kitchen-columns.js";
import { overviewRows, rowsToMake } from "../state/kitchen-overview.js";
import { passOverviewDishes } from "../state/pass-view.js";
import type { OverviewFact, PassBoard } from "../api/kitchen-api.js";
import {
  PASS_NOW,
  minutesAgo,
  passBoard,
  passCard,
  passItem,
} from "../../test/pass-board-fixtures.js";
import { allergyBlock } from "../../test/kitchen-allergy-fixtures.js";
import { type TillPassBoard, passColumnNames } from "./pass-board.js";
import "./pass-board.js";

beforeEach(async () => {
  await page.viewport(1280, 900);
});
afterEach(resetPage);
afterEach(cleanupWidgets);

async function mountBoard(props: Partial<TillPassBoard> & { board: PassBoard }) {
  const { el } = await mountWidget<TillPassBoard>("till-pass-board", {
    mode: "pass",
    runsPass: true,
    columns: PASS_COLUMNS,
    now: PASS_NOW,
    sending: new Set<string>(),
    reducedMotion: false,
    ...props,
  });
  return el;
}

const root = (el: TillPassBoard) => el.shadowRoot!;
const cardOf = (el: TillPassBoard, key: string) =>
  root(el).querySelector<HTMLElement>(`[data-card="${key}"]`)!;
const itemOf = (el: TillPassBoard, id: string) =>
  root(el).querySelector<HTMLElement>(`[data-item="${id}"]`)!;
const fireOf = (el: TillPassBoard, key: string) =>
  cardOf(el, key).querySelector<WtButton>("[data-pass-fire]");

function eventsOf(el: TillPassBoard, name: string): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener(name, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

const toFireCard = passCard({
  key: "group:p1:g1",
  target: { kind: "group", partyId: "p1", groupId: "g1" },
  kind: "new_order",
  requestedAt: minutesAgo(7),
  orders: [
    { dining: "eat_in", orderId: "order-1", orderNumber: 12, tableLabel: "T4", kitchenNote: null },
  ],
  group: { displayNumber: 2, position: 1 },
  items: [passItem({ id: "req-1", phase: "requested", firedAt: null, requestedAt: minutesAgo(7) })],
  releaseTicketItemIds: ["req-1"],
  releaseContext: "ctx-1",
});

const blockedCard = passCard({
  key: "bill:order-2",
  target: { kind: "bill", workingOrderId: "order-2" },
  kind: "next_course",
  orders: [
    { dining: "eat_in", orderId: "order-2", orderNumber: 13, tableLabel: "T5", kitchenNote: null },
  ],
  items: [
    passItem({
      id: "blocked-1",
      orderId: "order-2",
      phase: "requested",
      stationName: "Fryer",
      stationClosed: true,
    }),
  ],
  releaseTicketItemIds: [],
  releaseContext: "ctx-2",
});

const extraCard = passCard({
  key: "bill:order-3",
  target: { kind: "bill", workingOrderId: "order-3" },
  kind: "added",
  orders: [
    { dining: "eat_in", orderId: "order-3", orderNumber: 14, tableLabel: "T6", kitchenNote: null },
  ],
  items: [
    passItem({
      id: "extra-1",
      orderId: "order-3",
      phase: "requested",
      stationName: "Bar",
      stationClosed: true,
      extra: true,
    }),
  ],
  releaseTicketItemIds: ["extra-1"],
  releaseContext: "ctx-3",
});

const groupInProgress = passCard({
  key: "group:p2:g2",
  target: { kind: "group", partyId: "p2", groupId: "g2" },
  party: { id: "p2", revision: 4 },
  group: { displayNumber: 3, position: 1 },
  orders: [
    { dining: "eat_in", orderId: "order-4", orderNumber: 15, tableLabel: "T7", kitchenNote: null },
  ],
  items: [passItem({ id: "g-1", orderId: "order-4" })],
});

const billInProgress = passCard({
  key: "bill:order-5",
  target: { kind: "bill", workingOrderId: "order-5" },
  orders: [
    { dining: "eat_in", orderId: "order-5", orderNumber: 16, tableLabel: "T8", kitchenNote: null },
  ],
  items: [passItem({ id: "b-1", orderId: "order-5" })],
});

const heldCard = passCard({
  key: "bill:order-6",
  target: { kind: "bill", workingOrderId: "order-6" },
  kind: "held",
  requestedAt: null,
  orders: [
    { dining: "eat_in", orderId: "order-6", orderNumber: 17, tableLabel: "T9", kitchenNote: null },
  ],
  items: [passItem({ id: "held-1", orderId: "order-6", phase: "held", firedAt: null })],
});

const twoBillCard = passCard({
  key: "group:p3:g3",
  target: { kind: "group", partyId: "p3", groupId: "g3" },
  party: { id: "p3", revision: 2 },
  group: { displayNumber: 4, position: 1 },
  orders: [
    {
      dining: "eat_in",
      orderId: "order-21",
      orderNumber: 21,
      tableLabel: "T11",
      kitchenNote: null,
    },
    {
      dining: "eat_in",
      orderId: "order-22",
      orderNumber: 22,
      tableLabel: "T11",
      kitchenNote: null,
    },
  ],
  items: [
    passItem({ id: "two-1", orderId: "order-21" }),
    passItem({ id: "two-2", orderId: "order-22" }),
  ],
});

const readyCard = passCard({
  key: "bill:order-7",
  target: { kind: "bill", workingOrderId: "order-7" },
  readyAt: minutesAgo(3),
  allReady: true,
  orders: [
    { dining: "eat_in", orderId: "order-7", orderNumber: 18, tableLabel: "T10", kitchenNote: null },
  ],
  items: [passItem({ id: "ready-1", orderId: "order-7", phase: "ready", state: "ready" })],
});

/** Columns drawn side by side share a top edge and run left to right; the narrow list stacks them. */
function expectSideBySide(sections: readonly HTMLElement[]): void {
  expect(sections.length).toBeGreaterThan(1);
  const rects = sections.map((section) => section.getBoundingClientRect());
  for (let i = 1; i < rects.length; i++) {
    expect(rects[i]!.top).toBe(rects[0]!.top);
    expect(rects[i]!.left).toBeGreaterThanOrEqual(rects[i - 1]!.right);
  }
}

describe("A773 pass board widget", () => {
  it("draws one column per shown key in the chosen order, headed by its word and card count", async () => {
    expect(window.innerWidth).toBe(1280);
    const el = await mountBoard({
      board: passBoard({
        held: [heldCard],
        toFire: [toFireCard],
        inProgress: [groupInProgress, billInProgress],
        ready: [readyCard],
      }),
    });
    const columns = [...root(el).querySelectorAll<HTMLElement>("[data-column]")];
    expect(columns.map((column) => column.dataset.column)).toEqual([
      "toFire",
      "inProgress",
      "ready",
    ]);
    expectSideBySide(columns);
    const words = {
      toFire: "pass.column.to_fire",
      inProgress: "pass.column.in_progress",
      ready: "pass.column.ready",
    } as const;
    const counts = { toFire: 2, inProgress: 2, ready: 1 };
    for (const column of columns) {
      const key = column.dataset.column as keyof typeof words;
      expect(column.querySelector(".column-heading")!.textContent).toContain(t(words[key]));
      expect(column.querySelector("[data-column-count]")!.textContent!.trim()).toBe(
        String(counts[key]),
      );
      expect(column.querySelectorAll("[data-card]")).toHaveLength(counts[key]);
    }
    expect(root(el).querySelector('[data-column="overview"]')).toBeNull();
  });

  it("draws a To fire card dashed with its request time in the heading, and Fire emits its key once", async () => {
    const el = await mountBoard({ board: passBoard({ toFire: [toFireCard] }) });
    const card = cardOf(el, toFireCard.key);
    const text = card.textContent!.replace(/\s+/g, " ");
    expect(text).not.toContain("New order");
    expect(text).toContain("T4");
    expect(card.querySelector(".group-name")).toBeNull();
    expect(getComputedStyle(card).borderTopStyle).toBe("dashed");
    expect(card.querySelector(".age")).toBeNull();
    expect(card.querySelector(".ticket-head")!.textContent).toContain("Asked 7 min ago");
    expect(itemOf(el, "req-1").textContent).toContain(t("pass.waiting_for_pass"));
    expect(itemOf(el, "req-1").textContent).toContain("Grill");

    const fire = fireOf(el, toFireCard.key)!;
    expect(fire.shadowRoot!.querySelector("button")!.disabled).toBe(false);
    expect(fire.disabled).toBe(false);
    expect(fire.textContent!.trim()).toBe(t("pass.fire"));
    expect(fire.classList.contains("lever")).toBe(false);
    expect(fire.hasAttribute("data-fire")).toBe(false);
    expect(fire.hasAttribute("data-group-fire")).toBe(false);

    const fired = eventsOf(el, "pass-fire");
    await userEvent.click(fire);
    expect(fired).toEqual([{ key: toFireCard.key }]);
  });

  it.each([
    ["en-GB", "Fryer is closed for today: this dish can't be sent"],
    ["es-ES", "Fryer está cerrada por hoy: este plato no se puede marchar"],
    ["ca-ES", "Fryer està tancada per avui: aquest plat no es pot enviar"],
    ["ca-ES-valencia", "Fryer està tancada per hui: este plat no es pot enviar"],
  ])("describes why Fire is disabled for a blocked dish in %s", async (locale, refusal) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const el = await mountBoard({ board: passBoard({ toFire: [blockedCard, extraCard] }) });
      expect(fireOf(el, blockedCard.key)!.disabled).toBe(true);
      expect(
        itemOf(el, "blocked-1").querySelector("[data-station-closed]")?.textContent?.trim(),
      ).toBe(refusal);
      expect(fireOf(el, extraCard.key)!.disabled).toBe(false);
      expect(itemOf(el, "extra-1").textContent).toContain(
        t("pass.station_closed_extra").replaceAll("{station}", "Bar"),
      );
    } finally {
      setLocale(previous);
    }
  });

  it("turns a card's Fire off while its Fire is out", async () => {
    const el = await mountBoard({
      board: passBoard({ toFire: [toFireCard, extraCard] }),
      sending: new Set([toFireCard.key]),
    });
    expect(fireOf(el, toFireCard.key)!.disabled).toBe(true);
    expect(fireOf(el, extraCard.key)!.disabled).toBe(false);
  });

  it("marks a dimmed dish and still says why in words", async () => {
    const card = passCard({
      items: [
        passItem({ id: "dim-1", informational: true, stationName: "Bar" }),
        passItem({
          id: "dim-2",
          informational: true,
          phase: "requested",
          stationName: "Oven",
        }),
        passItem({ id: "own-1" }),
      ],
    });
    const el = await mountBoard({ board: passBoard({ inProgress: [card] }) });
    const dim = itemOf(el, "dim-1");
    expect(dim.hasAttribute("data-dimmed")).toBe(true);
    expect(dim.textContent).toContain(t("station.state.queued"));
    expect(dim.textContent).toContain(t("pass.already_at").replace("{station}", "Bar"));
    const other = itemOf(el, "dim-2");
    expect(other.hasAttribute("data-dimmed")).toBe(true);
    expect(other.textContent).toContain(t("pass.other_pass").replace("{station}", "Oven"));
    expect(itemOf(el, "own-1").hasAttribute("data-dimmed")).toBe(false);
  });

  it("draws no Fire, Ready or Reprint on a monitor", async () => {
    const board = passBoard({
      toFire: [toFireCard],
      inProgress: [groupInProgress, billInProgress],
    });
    const levers = "[data-pass-fire], [data-group-ready], [data-ready], [data-reprint]";
    const pass = await mountBoard({ board, showReprint: true });
    expect(root(pass).querySelectorAll(levers).length).toBeGreaterThan(0);
    cleanupWidgets();
    const monitor = await mountBoard({ board, mode: "monitor", showReprint: true });
    expect(root(monitor).querySelectorAll(levers)).toHaveLength(0);
  });

  it("emits a group's Ready and a bill's Ready from In progress cards", async () => {
    const el = await mountBoard({
      board: passBoard({ inProgress: [groupInProgress, billInProgress] }),
    });
    const groupReady = eventsOf(el, "pass-group-ready");
    const billReady = eventsOf(el, "pass-bill-ready");
    const group = cardOf(el, groupInProgress.key).querySelector<HTMLElement>(
      '[data-group-ready="g2"]',
    )!;
    expect(group.textContent!.trim()).toBe(t("expo.group_ready"));
    await userEvent.click(group);
    expect(groupReady).toEqual([{ key: groupInProgress.key }]);
    await userEvent.click(
      cardOf(el, billInProgress.key).querySelector<HTMLElement>('[data-ready="order-5"]')!,
    );
    expect(billReady).toEqual([{ key: billInProgress.key }]);
  });

  it.each([false, true])("offers one Ready per bill card with no course: %s", async (noCourse) => {
    const bill = passCard({
      ...billInProgress,
      items: [
        passItem({
          id: "s-1",
          orderId: "order-5",
          course: noCourse ? null : { id: "starters", name: "Starters", displayOrder: 1 },
        }),
        passItem({
          id: "m-1",
          orderId: "order-5",
          course: noCourse ? null : { id: "mains", name: "Mains", displayOrder: 2 },
        }),
      ],
    });
    const el = await mountBoard({ board: passBoard({ inProgress: [bill] }) });
    const levers = [...cardOf(el, bill.key).querySelectorAll<WtButton>("[data-ready]")];
    expect(levers).toHaveLength(1);
    expect(levers[0]!.textContent!.trim()).toBe(t("expo.ready"));
    expect(levers[0]!.getAttribute("data-ready")).toBe("order-5");
  });

  it("draws a card Hide emptied with its heading, age and levers, and no dish line (D83)", async () => {
    const emptied = passCard({ ...groupInProgress, requestedAt: minutesAgo(9), items: [] });
    const el = await mountBoard({ board: passBoard({ inProgress: [emptied] }), showReprint: true });
    const card = cardOf(el, emptied.key);
    expect(card.querySelector(".number")!.textContent).toContain("15");
    expect(card.querySelector(".label")!.textContent).toBe("T7");
    expect(card.querySelector(".age")!.textContent).toBe("9 min");
    expect(card.querySelector('[data-group-ready="g2"]')).not.toBeNull();
    expect(card.querySelector('[data-reprint="order-4"]')).not.toBeNull();
    expect(card.querySelectorAll("[data-item]")).toHaveLength(0);
  });

  it("draws no line for a dish Hide hid, yet keeps its lateness, the overdue count and its bill Ready (D73)", async () => {
    const hidden = passCard({
      ...billInProgress,
      requestedAt: minutesAgo(50),
      items: [],
      hiddenItems: [
        passItem({
          id: "cold-late",
          orderId: "order-5",
          stationName: "Cold",
          stationId: "st-cold",
          state: "preparing",
          phase: "preparing",
          queuedAt: minutesAgo(50),
          informational: true,
          passControlled: false,
        }),
      ],
    });
    const el = await mountBoard({ board: passBoard({ inProgress: [hidden] }) });
    const card = cardOf(el, hidden.key);
    expect(card.querySelectorAll("[data-item]")).toHaveLength(0);
    expect(card.classList.contains("age-forgotten")).toBe(true);
    expect(root(el).querySelector("[data-overdue-count]")!.textContent!.trim()).toBe(
      `1 ${t("station.overdue_count")}`,
    );
    expect(card.querySelector('[data-ready="order-5"]')!.textContent!.trim()).toBe(t("expo.ready"));
  });

  it("marks the head of a card Hide emptied for its hidden dish's allergy, as Show would (D83)", async () => {
    const hidden = passCard({
      ...billInProgress,
      items: [],
      hiddenItems: [
        passItem({
          id: "cold-allergic",
          orderId: "order-5",
          stationName: "Cold",
          stationId: "st-cold",
          state: "preparing",
          phase: "preparing",
          informational: true,
          passControlled: false,
          allergy: allergyBlock,
        }),
      ],
    });
    const el = await mountBoard({ board: passBoard({ inProgress: [hidden] }) });
    const card = cardOf(el, hidden.key);
    expect(card.querySelectorAll("[data-item]")).toHaveLength(0);
    expect(card.querySelectorAll(".ticket-head [data-allergy-marker]")).toHaveLength(1);
  });

  it("names the waiter once on a held Pass display card with allergies", async () => {
    const card = { ...heldCard, heldAllergies: [{ who: "May", allergens: { milk: {} } }] };
    const el = await mountBoard({ board: passBoard({ held: [card] }), mode: "monitor" });
    const text = cardOf(el, card.key).textContent!;
    expect(text).toContain("May: milk");
    expect(text.match(/Held by the waiter/g)).toHaveLength(1);
  });

  it("draws a held card dashed, untimed and without buttons, its dishes held", async () => {
    const el = await mountBoard({ board: passBoard({ held: [heldCard] }), showReprint: true });
    const card = cardOf(el, heldCard.key);
    expect(card.textContent?.match(/Held by the waiter/g)).toHaveLength(1);
    expect(getComputedStyle(card).borderTopStyle).toBe("dashed");
    expect(card.querySelector(".age")).toBeNull();
    expect(card.querySelectorAll("button, wt-button")).toHaveLength(0);
    expect(itemOf(el, "held-1").classList.contains("held")).toBe(true);
    expect(getComputedStyle(itemOf(el, "held-1")).borderTopStyle).toBe("none");
  });

  it("draws the owner's column order and leaves the columns they hid out", async () => {
    const el = await mountBoard({
      board: passBoard({
        held: [heldCard],
        toFire: [toFireCard],
        inProgress: [billInProgress],
        ready: [readyCard],
      }),
      columns: {
        order: ["ready", "toFire", "held", "inProgress", "overview"],
        hidden: ["toFire", "overview"],
        collapsed: [],
      },
    });
    const columns = [...root(el).querySelectorAll<HTMLElement>("[data-column]")];
    expect(columns.map((column) => column.dataset.column)).toEqual(["ready", "held", "inProgress"]);
    expect(cardOf(el, toFireCard.key)).toBeNull();
  });

  it("names each bill on a two-bill card's Reprint, and each emits its own bill", async () => {
    const el = await mountBoard({
      board: passBoard({ inProgress: [twoBillCard, billInProgress] }),
      showReprint: true,
    });
    const reprints = [
      ...cardOf(el, twoBillCard.key).querySelectorAll<HTMLElement>("[data-reprint]"),
    ];
    expect(reprints.map((button) => button.textContent!.trim())).toEqual([
      `${t("expo.reprint")} #21`,
      `${t("expo.reprint")} #22`,
    ]);
    const one = cardOf(el, billInProgress.key).querySelector<HTMLElement>("[data-reprint]")!;
    expect(one.textContent!.trim()).toBe(t("expo.reprint"));
    expect(one.hasAttribute("aria-label")).toBe(false);

    const captured: CustomEvent[] = [];
    el.addEventListener("pass-reprint", (event) => captured.push(event as CustomEvent));
    for (const reprint of reprints) await userEvent.click(reprint);
    expect(captured.map((event) => event.detail)).toEqual([
      { orderId: "order-21" },
      { orderId: "order-22" },
    ]);
    expect(captured.every((event) => event.bubbles && event.composed)).toBe(true);
  });

  it("draws no Reprint when the screen does not ask for it", async () => {
    const el = await mountBoard({ board: passBoard({ inProgress: [billInProgress] }) });
    expect(el.showReprint).toBe(false);
    expect(root(el).querySelector("[data-reprint]")).toBeNull();
    expect(root(el).querySelector("[data-ready]")).not.toBeNull();
  });

  it("gives Fire and both Ready actions a full-width 64 px target", async () => {
    const el = await mountBoard({
      board: passBoard({ toFire: [toFireCard], inProgress: [groupInProgress, billInProgress] }),
    });
    for (const selector of ["[data-pass-fire]", "[data-group-ready]", "[data-ready]"]) {
      const action = root(el).querySelector<HTMLElement>(selector)!;
      const button = action.shadowRoot!.querySelector("button")!;
      expect(button.getBoundingClientRect().height, selector).toBe(64);
      expect(getComputedStyle(button).fontSize).toBe("23px");
      expect(getComputedStyle(button).fontWeight).toBe("800");
      const footer = action.closest("footer")!;
      const style = getComputedStyle(footer);
      expect(button.getBoundingClientRect().width).toBeCloseTo(
        footer.getBoundingClientRect().width -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
      );
    }
  });

  it("dispatches Fire and both Readys composed and bubbling", async () => {
    const el = await mountBoard({
      board: passBoard({ toFire: [toFireCard], inProgress: [groupInProgress, billInProgress] }),
    });
    const captured: CustomEvent[] = [];
    for (const name of ["pass-fire", "pass-group-ready", "pass-bill-ready"])
      el.addEventListener(name, (event) => captured.push(event as CustomEvent));
    await userEvent.click(fireOf(el, toFireCard.key)!);
    await userEvent.click(root(el).querySelector<HTMLElement>('[data-group-ready="g2"]')!);
    await userEvent.click(root(el).querySelector<HTMLElement>('[data-ready="order-5"]')!);
    expect(captured.map((event) => [event.type, event.bubbles, event.composed])).toEqual([
      ["pass-fire", true, true],
      ["pass-group-ready", true, true],
      ["pass-bill-ready", true, true],
    ]);
  });

  it("gives each Fire a name that says which bills it fires", async () => {
    const twoBillToFire = passCard({
      ...twoBillCard,
      key: "group:p3:g3-fire",
      kind: "new_order",
      items: [
        passItem({ id: "fire-21", orderId: "order-21", phase: "requested", firedAt: null }),
        passItem({ id: "fire-22", orderId: "order-22", phase: "requested", firedAt: null }),
      ],
      releaseTicketItemIds: ["fire-21", "fire-22"],
      releaseContext: "ctx-21",
    });
    const el = await mountBoard({ board: passBoard({ toFire: [toFireCard, twoBillToFire] }) });
    expect(fireOf(el, toFireCard.key)!.getAttribute("aria-label")).toBe(`${t("pass.fire")} #12`);
    expect(fireOf(el, twoBillToFire.key)!.getAttribute("aria-label")).toBe(
      `${t("pass.fire")} #21 · #22`,
    );
  });

  it.each(["pass", "monitor"] as const)(
    "shows the counter order’s place once in %s mode",
    async (mode) => {
      const card = passCard({
        orders: [
          {
            orderId: "counter-order",
            orderNumber: 3,
            dining: "eat_in",
            counter: true,
            billName: "Ana",
            kitchenNote: null,
          },
        ],
        items: [passItem({ course: null, orderId: "counter-order" })],
      });
      const el = await mountBoard({ mode, board: passBoard({ inProgress: [card] }) });
      const title = cardOf(el, card.key).querySelector(".ticket-title")!;
      expect(title.textContent!.replace(/\s+/g, " ").trim()).toBe("Counter Ana");
      expect(cardOf(el, card.key).querySelector(".number")!.textContent).toBe("#3");
    },
  );

  it("shows each named course once in the order its dishes are shown", async () => {
    const starters = { id: "starters", name: "Starters", displayOrder: 1 };
    const mains = { id: "mains", name: "Mains", displayOrder: 2 };
    const card = passCard({
      items: [
        passItem({ id: "sorbet", course: { id: "sweets", name: "Desserts", displayOrder: null } }),
        passItem({ id: "soup", course: starters }),
        passItem({ id: "fish", course: mains }),
        passItem({ id: "steak", course: mains }),
      ],
    });
    const el = await mountBoard({ board: passBoard({ inProgress: [card] }) });
    expect(cardOf(el, card.key).querySelector(".course-name")?.textContent).toBe(
      "Desserts + Starters + Mains",
    );
  });

  it("keeps the lateness warning when a dish is cooking on a To fire card", async () => {
    const card = passCard({
      ...toFireCard,
      requestedAt: minutesAgo(12),
      items: [
        passItem({
          id: "requested",
          phase: "requested",
          firedAt: null,
          requestedAt: minutesAgo(1),
        }),
        passItem({
          id: "cooking",
          phase: "preparing",
          state: "preparing",
          queuedAt: minutesAgo(12),
        }),
      ],
    });
    const el = await mountBoard({ board: passBoard({ toFire: [card] }) });
    const tile = cardOf(el, card.key);
    expect(tile.querySelector(".age")).toBeNull();
    expect(tile.querySelector(".ticket-head")!.textContent).toContain("Asked 1 min ago");
    expect(getComputedStyle(tile).borderTopStyle).toBe("dashed");
    expect(getComputedStyle(tile).borderTopColor).toBe(
      tokenColour(el.parentElement!, "--wt-color-danger"),
    );
    expect(root(el).querySelector("[data-overdue-count]")!.textContent!.trim()).toBe(
      `1 ${t("station.overdue_count")}`,
    );
  });

  it("dates a Ready card by when it was ready, in whole minutes passed", async () => {
    const halfPast = passCard({ ...readyCard, key: "bill:order-8", readyAt: minutesAgo(3.5) });
    const el = await mountBoard({ board: passBoard({ ready: [halfPast] }) });
    expect(cardOf(el, halfPast.key).querySelector(".age")!.textContent!.trim()).toBe("Ready 3 min");
  });

  describe("in Spanish", () => {
    let previous: string;
    beforeEach(() => {
      previous = currentLocale();
      setLocale("es-ES");
    });
    afterEach(() => setLocale(previous));

    it("reads the column headings from the Spanish menu", async () => {
      const el = await mountBoard({
        board: passBoard({ held: [heldCard], toFire: [toFireCard], inProgress: [billInProgress] }),
      });
      const heading = (key: string) =>
        root(el).querySelector(`[data-column="${key}"] .column-heading`)!.textContent;
      expect(
        root(el).querySelector('[data-column="toFire"] [data-held-part]')!.textContent,
      ).toContain(t("pass.column.held", "es-ES"));
      expect(heading("toFire")).toContain(t("pass.column.to_fire", "es-ES"));
      expect(heading("inProgress")).toContain(t("pass.column.in_progress", "es-ES"));
      expect(t("pass.column.to_fire", "es-ES")).not.toBe(t("pass.column.to_fire", "en"));
    });
  });

  it("colours a card by its dishes' age on the board's clock, flashes forgotten, and counts overdue cards", async () => {
    const aged = (key: string, minutes: number, overrides = {}) =>
      passCard({
        key,
        items: [
          passItem({
            id: `${key}-item`,
            queuedAt: minutesAgo(minutes),
            band: "fresh",
            ...overrides,
          }),
        ],
      });
    const warm = aged("warm", 7);
    const forgotten = aged("forgotten", 20);
    const dimmedLate = aged("dimmed-late", 12, { informational: true });
    const board = passBoard({ inProgress: [warm, forgotten, dimmedLate] });
    const el = await mountBoard({ board });
    expect(cardOf(el, "warm").classList.contains("age-warm")).toBe(true);
    expect(cardOf(el, "forgotten").classList.contains("age-forgotten")).toBe(true);
    expect(cardOf(el, "forgotten").classList.contains("flash")).toBe(true);
    expect(cardOf(el, "dimmed-late").classList.contains("age-overdue")).toBe(true);
    expect(root(el).querySelector("[data-overdue-count]")!.textContent!.trim()).toBe(
      `2 ${t("station.overdue_count")}`,
    );

    cleanupWidgets();
    const still = await mountBoard({ board, reducedMotion: true });
    expect(cardOf(still, "forgotten").classList.contains("age-forgotten")).toBe(true);
    expect(cardOf(still, "forgotten").classList.contains("flash")).toBe(false);
  });

  it("keeps a ready dish's lateness: its Forgotten mark, its card's colour and the overdue count", async () => {
    const ready = passCard({
      key: "ready",
      readyAt: minutesAgo(1),
      allReady: true,
      items: [
        passItem({
          id: "ready-item",
          phase: "ready",
          state: "ready",
          readyAt: minutesAgo(1),
          queuedAt: minutesAgo(20),
          band: "fresh",
        }),
      ],
    });
    const el = await mountBoard({ board: passBoard({ ready: [ready] }) });
    expect(itemOf(el, "ready-item").querySelector("[data-forgotten]")).not.toBeNull();
    expect(cardOf(el, "ready").classList.contains("age-forgotten")).toBe(true);
    expect(root(el).querySelector("[data-overdue-count]")!.textContent!.trim()).toBe(
      `1 ${t("station.overdue_count")}`,
    );
  });

  const overviewFacts: OverviewFact[] = [
    {
      lineId: "o-1",
      stationId: "st-grill",
      name: "Paella",
      qty: "2",
      phase: "waiting",
      informational: false,
    },
    {
      lineId: "o-2",
      stationId: "st-grill",
      name: "Paella",
      qty: "1",
      phase: "held",
      informational: false,
    },
    {
      lineId: "o-3",
      stationId: "st-grill",
      name: "Croquettes",
      qty: "3",
      phase: "requested",
      informational: false,
    },
    {
      lineId: "o-4",
      stationId: "st-grill",
      name: "Omelette",
      qty: "1",
      phase: "preparing",
      informational: false,
    },
    {
      lineId: "o-5",
      stationId: "st-grill",
      name: "Water",
      qty: "1",
      phase: "ready",
      informational: false,
    },
    {
      lineId: "o-6",
      stationId: "st-bar",
      name: "Wine",
      qty: "1",
      phase: "waiting",
      informational: true,
    },
  ];
  const allShown = { order: PASS_COLUMNS.order, hidden: [], collapsed: [] };
  const withOverview: ColumnState = {
    order: [...PASS_COLUMNS.order],
    hidden: ["held", "toFireOnly"],
    collapsed: [],
  };

  it.each([390, 1280])(
    "keeps the empty Overview heading without an empty card at %i px",
    async (width) => {
      await page.viewport(width, 900);
      const el = await mountBoard({ board: passBoard({ overview: [] }), columns: allShown });
      const column = root(el).querySelector('[data-column="overview"]')!;
      expect(column.querySelector("[data-column-count]")!.textContent!.trim()).toBe("0");
      expect(column.querySelector("[data-overview]")!.getBoundingClientRect().height).toBe(0);
    },
  );

  it("draws Overview's rows from the pass's own dishes, including held quantities, when it is shown", async () => {
    const board = passBoard({ toFire: [toFireCard], overview: overviewFacts });
    const el = await mountBoard({ board, columns: allShown });
    const column = root(el).querySelector<HTMLElement>('[data-column="overview"]')!;
    expect(column).not.toBeNull();
    expect(column.querySelector(".column-heading")!.textContent).toContain(t("station.overview"));
    const rows = overviewRows(passOverviewDishes(board));
    expect(column.querySelector("[data-column-count]")!.textContent!.trim()).toBe(
      String(rowsToMake(rows)),
    );
    const drawn = [...column.querySelectorAll<HTMLElement>("[data-overview-row]")].map((row) => [
      row.querySelector(".overview-name")!.textContent,
      row.querySelector("[data-overview-making]")!.textContent,
      row.querySelector("[data-overview-held]")?.textContent ?? null,
    ]);
    expect(drawn).toEqual([
      ["Paella", "2", "1 held"],
      ["Omelette", "1", null],
      ["Croquettes", "0", "3 held"],
    ]);
    expect(rows.map((row) => row.name)).toEqual(drawn.map(([name]) => name));
  });

  it("redraws Overview's rows from each new board", async () => {
    const el = await mountBoard({
      board: passBoard({ overview: overviewFacts }),
      columns: allShown,
    });
    el.board = passBoard({ overview: [{ ...overviewFacts[0]!, name: "Noodle paella" }] });
    await el.updateComplete;
    const names = [...root(el).querySelectorAll("[data-overview-row] .overview-name")].map(
      (name) => name.textContent,
    );
    expect(names).toEqual(["Noodle paella"]);
  });

  it("keeps a collapsed column's heading and count, draws none of its cards, and only asks to open it", async () => {
    const el = await mountBoard({
      board: passBoard({
        toFire: [toFireCard],
        inProgress: [billInProgress],
        overview: overviewFacts,
      }),
      columns: { order: PASS_COLUMNS.order, hidden: [], collapsed: ["toFire", "overview"] },
    });
    const column = (key: string) => root(el).querySelector<HTMLElement>(`[data-column="${key}"]`)!;
    expect(column("toFire").querySelector(".column-heading")!.textContent).toContain(
      t("pass.column.to_fire"),
    );
    expect(column("toFire").querySelector("[data-column-count]")!.textContent!.trim()).toBe("1");
    expect(column("toFire").querySelectorAll("[data-card]")).toHaveLength(0);
    expect(column("overview").querySelector("[data-overview]")).toBeNull();
    expect(column("inProgress").querySelectorAll("[data-card]")).toHaveLength(1);

    const toggle = column("toFire").querySelector<HTMLButtonElement>("[data-column-toggle]")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(
      column("inProgress").querySelector("[data-column-toggle]")!.getAttribute("aria-expanded"),
    ).toBe("true");
    const toggled = eventsOf(el, "toggle-column");
    await userEvent.click(toggle);
    await el.updateComplete;
    expect(toggled).toEqual([{ key: "toFire" }]);
    expect(column("toFire").querySelectorAll("[data-card]")).toHaveLength(0);
  });

  it("draws one list of sections on a narrow screen, in the owner's order, with the same cards", async () => {
    const board = passBoard({
      held: [heldCard],
      toFire: [toFireCard],
      inProgress: [billInProgress],
      ready: [readyCard],
      overview: overviewFacts,
    });
    const columns = {
      order: ["ready", "toFire", "overview", "inProgress", "held"] as ColumnKey[],
      hidden: ["held"] as ColumnKey[],
      collapsed: [],
    };
    const wide = await mountBoard({ board, columns });
    expectSideBySide([...root(wide).querySelectorAll<HTMLElement>("[data-column]")]);
    const wideCards = [...root(wide).querySelectorAll<HTMLElement>("[data-card]")].map(
      (card) => card.dataset.card,
    );
    cleanupWidgets();

    await page.viewport(390, 844);
    expect(window.innerWidth).toBe(390);
    const el = await mountBoard({ board, columns });
    const sections = [...root(el).querySelectorAll<HTMLElement>("[data-column]")];
    expect(sections.map((section) => section.dataset.column)).toEqual([
      "ready",
      "toFire",
      "overview",
      "inProgress",
    ]);
    const rects = sections.map((section) => section.getBoundingClientRect());
    for (let i = 1; i < rects.length; i++) {
      expect(rects[i]!.left).toBe(rects[0]!.left);
      expect(rects[i]!.top).toBeGreaterThanOrEqual(rects[i - 1]!.bottom);
    }
    expect(
      [...root(el).querySelectorAll<HTMLElement>("[data-card]")].map((card) => card.dataset.card),
    ).toEqual(wideCards);

    const toggled = eventsOf(el, "toggle-column");
    await userEvent.click(sections[0]!.querySelector<HTMLElement>("[data-column-toggle]")!);
    expect(toggled).toEqual([{ key: "ready" }]);
  });

  it("keeps the header row and its Columns button when every column is hidden", async () => {
    const el = await mountBoard({
      board: passBoard({ toFire: [toFireCard] }),
      columns: { order: PASS_COLUMNS.order, hidden: [...PASS_COLUMNS.order], collapsed: [] },
    });
    expect(root(el).querySelectorAll("[data-column]")).toHaveLength(0);
    const head = root(el).querySelector("[data-board-head]")!;
    expect(head).not.toBeNull();
    const columnsButton = head.querySelector<HTMLElement>("[data-columns-open]")!;
    expect(columnsButton.textContent!.trim()).toBe(t("station.columns"));
    const opened = eventsOf(el, "open-columns");
    await userEvent.click(columnsButton);
    expect(opened).toEqual([{ opener: columnsButton }]);
  });

  const sectionsOf = (el: TillPassBoard) => [
    ...root(el).querySelectorAll<HTMLElement>("[data-column]"),
  ];
  const sectionOf = (el: TillPassBoard, key: string) =>
    root(el).querySelector<HTMLElement>(`[data-column="${key}"]`)!;
  const tokenPx = (el: TillPassBoard, token: string) =>
    parseFloat(getComputedStyle(el).getPropertyValue(token));
  const everyColumnBoard = passBoard({
    held: [heldCard],
    toFire: [toFireCard],
    inProgress: [billInProgress],
    ready: [readyCard],
    overview: overviewFacts,
  });

  it("keeps Overview within the width the fit check budgets for it, however long a dish's name", async () => {
    await page.viewport(1920, 900);
    const longName = "Creamy lobster rice with artichokes, tender garlic shoots and its sauce";
    const board = passBoard({
      ...everyColumnBoard,
      overview: [{ ...overviewFacts[0]!, name: longName }],
    });
    const el = await mountBoard({ board, columns: allShown });
    const sections = sectionsOf(el);
    expectSideBySide(sections);
    const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
    expect(sectionOf(el, "overview").getBoundingClientRect().width).toBeLessThanOrEqual(
      OVERVIEW_COLUMN_REMS * remPx + 0.5,
    );
    const cardWidths = sections
      .filter((section) => section.dataset.column !== "overview")
      .map((section) => section.getBoundingClientRect().width);
    for (const width of cardWidths) expect(width).toBeCloseTo(cardWidths[0]!, 0);
  });

  it("draws a collapsed column on a wide board as a strip one tap wide", async () => {
    const el = await mountBoard({
      board: everyColumnBoard,
      columns: { ...allShown, collapsed: ["toFire"] },
    });
    expectSideBySide(sectionsOf(el));
    expect(sectionOf(el, "toFire").getBoundingClientRect().width).toBe(tokenPx(el, "--wt-tap-min"));
  });

  it("counts a collapsed column as its strip when deciding whether the columns fit", async () => {
    await page.viewport(900, 900);
    const open = await mountBoard({ board: everyColumnBoard, columns: allShown });
    expect(root(open).querySelector(".list")).not.toBeNull();
    cleanupWidgets();

    const el = await mountBoard({
      board: everyColumnBoard,
      columns: { ...allShown, collapsed: ["held", "toFire", "ready"] },
    });
    expect(root(el).querySelector(".kanban")).not.toBeNull();
    expectSideBySide(sectionsOf(el));
  });

  it("draws a collapsed section in the narrow list as a full-width heading, not a strip", async () => {
    await page.viewport(390, 844);
    const el = await mountBoard({
      board: everyColumnBoard,
      columns: { ...allShown, collapsed: ["toFire"] },
    });
    const section = sectionOf(el, "toFire");
    const toggle = section.querySelector<HTMLElement>("[data-column-toggle]")!;
    expect(getComputedStyle(toggle).writingMode).toBe("horizontal-tb");
    expect(toggle.getBoundingClientRect().width).toBe(section.getBoundingClientRect().width);
  });

  it.each([1280, 390])("draws the kitchen heading bar at %i px", async (width) => {
    await page.viewport(width, 844);
    const narrow = width === 390;
    const el = await mountBoard({
      board: passBoard({ toFire: [toFireCard] }),
      columns: { ...PASS_COLUMNS, collapsed: narrow ? ["toFire"] : [] },
    });
    expect(root(el).querySelector(narrow ? ".list" : ".kanban")).not.toBeNull();
    const toggle = sectionOf(el, "toFire").querySelector<HTMLButtonElement>("button")!;
    const title = toggle.querySelector<HTMLElement>(".column-title")!;
    const count = toggle.querySelector<HTMLElement>("[data-column-count]")!;
    const chevron = toggle.querySelector<HTMLElement>("wt-icon")!;
    const barStyle = getComputedStyle(toggle);
    const pillStyle = getComputedStyle(count.shadowRoot!.querySelector("span")!);

    expect(toggle.getBoundingClientRect().height).toBe(52);
    expect(barStyle.borderTopWidth).toBe("1px");
    expect(barStyle.borderTopRightRadius).toBe("8px");
    expect(barStyle.backgroundColor).toBe(tokenColour(root(el), "--wt-color-surface"));
    expect(getComputedStyle(title).fontSize).toBe("19px");
    expect(getComputedStyle(title).fontWeight).toBe("700");
    expect(getComputedStyle(title).textTransform).toBe("none");
    expect(getComputedStyle(title).color).toBe(tokenColour(root(el), "--wt-color-text"));
    expect(count.textContent?.trim()).toBe("1");
    expect(pillStyle.fontSize).toBe("17px");
    expect(pillStyle.backgroundColor).toBe(tokenColour(root(el), "--wt-color-badge-neutral-tint"));
    const chevronBox = chevron.getBoundingClientRect();
    expect(chevronBox.left).toBeGreaterThan(count.getBoundingClientRect().right);
    expect(toggle.getBoundingClientRect().right - chevronBox.right).toBeCloseTo(
      parseFloat(barStyle.paddingRight) + parseFloat(barStyle.borderRightWidth),
      1,
    );
    expect(getComputedStyle(chevron).color).toBe(tokenColour(root(el), "--wt-color-text-muted"));
    await expect
      .element(page.elementLocator(toggle))
      .toHaveAccessibleName(`${t("pass.column.to_fire")} 1`);
  });

  it("keeps the narrow list's Overview as narrow as a card column on a till, and full width on a phone", async () => {
    await page.viewport(900, 900);
    const till = await mountBoard({ board: everyColumnBoard, columns: allShown });
    expect(root(till).querySelector(".list")).not.toBeNull();
    const tillOverview = sectionOf(till, "overview").querySelector<HTMLElement>("[data-overview]")!;
    expect(tillOverview.getBoundingClientRect().width).toBeLessThanOrEqual(
      CARD_COLUMN_TEXT_WIDTHS * parseFloat(getComputedStyle(till).fontSize) + 0.5,
    );
    cleanupWidgets();

    await page.viewport(390, 844);
    const phone = await mountBoard({ board: everyColumnBoard, columns: allShown });
    const section = sectionOf(phone, "overview");
    expect(section.querySelector("[data-overview]")!.getBoundingClientRect().width).toBe(
      section.getBoundingClientRect().width,
    );
  });

  it("refits columns when text grows", async () => {
    await page.viewport(800, 900);
    const el = await mountBoard({ board: everyColumnBoard, columns: PASS_COLUMNS });
    expect(root(el).querySelector(".kanban")).not.toBeNull();
    el.textScale = 1.15;
    await el.updateComplete;
    expect(root(el).querySelector(".list")).not.toBeNull();
    expect(getComputedStyle(root(el).querySelector(".item-name")!).fontSize).toBe("29.9px");
  });

  it("stacks quantity above the dish sooner for Large", async () => {
    await page.viewport(330, 900);
    const el = await mountBoard({ board: everyColumnBoard, columns: PASS_COLUMNS });
    const tracks = () =>
      getComputedStyle(root(el).querySelector(".item")!).gridTemplateColumns.split(" ");
    expect(tracks()).toHaveLength(2);
    el.textScale = 1.15;
    await el.updateComplete;
    expect(tracks()).toHaveLength(1);
  });

  it("turns to the narrow list when the screen narrows, also after it is moved", async () => {
    const el = await mountBoard({ board: everyColumnBoard, columns: withOverview });
    expect(root(el).querySelector(".kanban")).not.toBeNull();
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(root(el).querySelector(".list")).not.toBeNull());

    await page.viewport(1280, 900);
    await vi.waitFor(() => expect(root(el).querySelector(".kanban")).not.toBeNull());
    const parent = el.parentElement!;
    el.remove();
    parent.appendChild(el);
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(root(el).querySelector(".list")).not.toBeNull());
  });

  it("puts the screen's lead in its header row before the overdue count and Columns, and its status under that row", async () => {
    const overdue = passCard({
      key: "late",
      items: [passItem({ id: "late-item", queuedAt: minutesAgo(12), band: "fresh" })],
    });
    const el = await mountBoard({ board: passBoard({ inProgress: [overdue] }) });
    const lead = document.createElement("h1");
    lead.slot = "lead";
    lead.textContent = "Pass";
    const status = document.createElement("p");
    status.slot = "status";
    status.textContent = "Not updated since 12:00";
    el.append(lead, status);
    await el.updateComplete;

    const head = root(el).querySelector<HTMLElement>("[data-board-head]")!;
    const leadSlot = head.querySelector<HTMLSlotElement>('slot[name="lead"]');
    expect(leadSlot?.assignedElements()).toEqual([lead]);
    const statusSlot = root(el).querySelector<HTMLSlotElement>('slot[name="status"]');
    expect(statusSlot?.assignedElements()).toEqual([status]);
    expect(head.contains(statusSlot)).toBe(false);

    const [leadBox, countBox, columnsBox] = [
      lead,
      head.querySelector("[data-overdue-count]")!,
      head.querySelector("[data-columns-open]")!,
    ].map((node) => node.getBoundingClientRect());
    for (const box of [countBox!, columnsBox!]) {
      expect(box.top).toBeLessThan(leadBox!.bottom);
      expect(box.bottom).toBeGreaterThan(leadBox!.top);
    }
    expect(leadBox!.right).toBeLessThanOrEqual(countBox!.left);
    expect(countBox!.right).toBeLessThanOrEqual(columnsBox!.left);
    const statusBox = status.getBoundingClientRect();
    expect(statusBox.top).toBeGreaterThanOrEqual(head.getBoundingClientRect().bottom);
    expect(statusBox.bottom).toBeLessThanOrEqual(sectionsOf(el)[0]!.getBoundingClientRect().top);
  });

  describe("D95 the pass's Held + To fire", () => {
    const before = (a: Node, b: Node) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

    it("draws held cards at the bottom of To fire, under a Held part, by default", async () => {
      expect(window.innerWidth).toBe(1280);
      const el = await mountBoard({
        board: passBoard({
          held: [heldCard],
          toFire: [toFireCard],
          inProgress: [billInProgress],
          ready: [readyCard],
        }),
      });
      const columns = [...root(el).querySelectorAll<HTMLElement>("[data-column]")];
      expect(columns.map((column) => column.dataset.column)).toEqual([
        "toFire",
        "inProgress",
        "ready",
      ]);
      const toFire = root(el).querySelector<HTMLElement>('[data-column="toFire"]')!;
      const fireCard = toFire.querySelector(`[data-card="${toFireCard.key}"]`)!;
      const part = toFire.querySelector<HTMLElement>("[data-held-part]")!;
      const held = toFire.querySelector<HTMLElement>(`[data-card="${heldCard.key}"]`)!;
      expect(before(fireCard, part)).toBe(true);
      expect(before(part, held)).toBe(true);
      expect(part.textContent!.replace(/\s+/g, " ").trim()).toBe(`${t("pass.column.held")} · 1`);
      expect(part.querySelector("[data-held-count]")!.textContent!.trim()).toBe("1");
      expect(toFire.querySelector("[data-column-count]")!.textContent!.trim()).toBe("2");
      expect(getComputedStyle(held).borderTopStyle).toBe("dashed");
      expect(held.querySelector(".age")).toBeNull();
      expect(held.querySelector("[data-pass-fire]")).toBeNull();
      expect(fireCard.querySelector("[data-pass-fire]")).not.toBeNull();
      expect(root(el).querySelector('[data-column="held"]')).toBeNull();
      expect(root(el).querySelector('[data-column="toFireOnly"]')).toBeNull();

      el.board = passBoard({ toFire: [toFireCard] });
      await el.updateComplete;
      expect(root(el).querySelector("[data-held-part]")).toBeNull();
      expect(
        root(el).querySelector('[data-column="toFire"] [data-column-count]')!.textContent!.trim(),
      ).toBe("1");
    });

    it("heads the separate Held column Held, never To fire, in English and in Spanish", async () => {
      const previous = currentLocale();
      const columns: ColumnState = {
        order: ["held", "toFireOnly", "inProgress", "ready", "toFire", "overview"],
        hidden: ["toFire", "overview"],
        collapsed: [],
      };
      const board = passBoard({ held: [heldCard], toFire: [toFireCard] });
      const heading = (el: TillPassBoard, key: string) =>
        root(el).querySelector(`[data-column="${key}"] .column-heading`)!.textContent;
      try {
        for (const locale of ["en", "es-ES"] as const) {
          setLocale(locale);
          const el = await mountBoard({ board, columns });
          expect(heading(el, "held")).toContain(t("pass.column.held", locale));
          expect(heading(el, "held")).not.toContain(t("pass.column.to_fire", locale));
          expect(heading(el, "toFireOnly")).toContain(t("pass.column.to_fire", locale));
          cleanupWidgets();
        }
      } finally {
        setLocale(previous);
      }
    });

    const fourCards = passBoard({
      held: [heldCard],
      toFire: [toFireCard],
      inProgress: [billInProgress],
      ready: [readyCard],
    });

    it("draws neither the held part nor a card in a collapsed To fire, and still counts both", async () => {
      const el = await mountBoard({
        board: fourCards,
        columns: { ...PASS_COLUMNS, collapsed: ["toFire"] },
      });
      const toFire = root(el).querySelector<HTMLElement>('[data-column="toFire"]')!;
      expect(toFire.querySelector("[data-held-part]")).toBeNull();
      expect(toFire.querySelectorAll("[data-card]")).toHaveLength(0);
      expect(toFire.querySelector("[data-column-count]")!.textContent!.trim()).toBe("2");
    });

    it("draws the To fire card, the held part and the held card in that order in the narrow list", async () => {
      await page.viewport(390, 844);
      expect(window.innerWidth).toBe(390);
      const el = await mountBoard({ board: fourCards });
      expect(root(el).querySelector(".list")).not.toBeNull();
      const sections = [...root(el).querySelectorAll<HTMLElement>("[data-column]")];
      expect(sections.map((section) => section.dataset.column)).toEqual([
        "toFire",
        "inProgress",
        "ready",
      ]);
      const toFire = sections[0]!;
      const fireCard = toFire.querySelector(`[data-card="${toFireCard.key}"]`)!;
      const part = toFire.querySelector("[data-held-part]")!;
      const held = toFire.querySelector(`[data-card="${heldCard.key}"]`)!;
      expect(before(fireCard, part)).toBe(true);
      expect(before(part, held)).toBe(true);
    });

    it("reads the held part and To fire's heading from the Spanish menu", async () => {
      const previous = currentLocale();
      setLocale("es-ES");
      try {
        const el = await mountBoard({ board: fourCards });
        const toFire = root(el).querySelector<HTMLElement>('[data-column="toFire"]')!;
        expect(toFire.querySelector("[data-held-part]")!.textContent).toContain(
          t("pass.column.held", "es-ES"),
        );
        expect(toFire.querySelector(".column-heading")!.textContent).toContain(
          t("pass.column.to_fire", "es-ES"),
        );
      } finally {
        setLocale(previous);
      }
    });

    it("draws what each shown column's name says, so overlapping columns draw a card twice", async () => {
      await page.viewport(1920, 900);
      expect(window.innerWidth).toBe(1920);
      const el = await mountBoard({
        board: fourCards,
        columns: { order: [...PASS_COLUMNS.order], hidden: [], collapsed: [] },
      });
      const column = (key: string) =>
        root(el).querySelector<HTMLElement>(`[data-column="${key}"]`)!;
      const toFire = column("toFire");
      const part = toFire.querySelector("[data-held-part]")!;
      expect(before(part, toFire.querySelector(`[data-card="${heldCard.key}"]`)!)).toBe(true);
      expect(column("held").querySelector(`[data-card="${heldCard.key}"]`)).not.toBeNull();
      expect(toFire.querySelector(`[data-card="${toFireCard.key}"]`)).not.toBeNull();
      expect(column("toFireOnly").querySelector(`[data-card="${toFireCard.key}"]`)).not.toBeNull();
      for (const key of ["toFire", "toFireOnly"]) {
        expect(column(key).querySelector(".column-heading")!.textContent).toContain(
          t("pass.column.to_fire"),
        );
      }
      const fires = () => [
        ...root(el).querySelectorAll<WtButton>(`[data-pass-fire="${toFireCard.key}"]`),
      ];
      expect(fires()).toHaveLength(2);
      expect(toFire.contains(fires()[0]!)).toBe(true);
      expect(fires().map((fire) => fire.disabled)).toEqual([false, false]);
      const fired = eventsOf(el, "pass-fire");
      await userEvent.click(fires()[1]!);
      expect(fired).toEqual([{ key: toFireCard.key }]);
      await userEvent.click(fires()[0]!);
      expect(fired).toEqual([{ key: toFireCard.key }, { key: toFireCard.key }]);
      el.sending = new Set([toFireCard.key]);
      await el.updateComplete;
      expect(fires().map((fire) => fire.disabled)).toEqual([true, true]);
    });

    it("draws held cards on no column when neither Held + To fire nor Held is shown, and Overview still counts them", async () => {
      await page.viewport(1920, 900);
      const el = await mountBoard({
        board: passBoard({
          ...fourCards,
          overview: [
            {
              lineId: "held-1",
              stationId: "st-grill",
              name: "Paella",
              qty: "1",
              phase: "held",
              informational: false,
            },
          ],
        }),
        columns: {
          order: ["overview", "toFireOnly", "inProgress", "ready"],
          hidden: [],
          collapsed: [],
        },
      });
      expect(cardOf(el, heldCard.key)).toBeNull();
      expect(root(el).querySelector("[data-held-part]")).toBeNull();
      const row = root(el).querySelector<HTMLElement>(
        '[data-column="overview"] [data-overview-row]',
      )!;
      expect(row.querySelector(".overview-name")!.textContent).toBe("Paella");
      expect(row.querySelector("[data-overview-held]")!.textContent).toBe("1 held");
    });

    it("names Held + To fire, Held and To fire apart in the Columns window", () => {
      expect([...passColumnNames()]).toEqual([
        ["overview", t("station.overview")],
        ["toFire", t("pass.columns_held_to_fire")],
        ["held", t("pass.column.held")],
        ["toFireOnly", t("pass.column.to_fire")],
        ["inProgress", t("pass.column.in_progress")],
        ["ready", t("pass.column.ready")],
      ]);
      expect(t("pass.columns_held_to_fire", "es-ES")).toBe("En espera + Por marchar");
    });
  });
});

describe("A797 pass card heading", () => {
  it("names a bill's tables by their short names, not its label", async () => {
    const card = passCard({
      key: "group:p9:g9",
      target: { kind: "group", partyId: "p9", groupId: "g9" },
      orders: [
        {
          dining: "eat_in",
          orderId: "order-9",
          orderNumber: 21,
          tableLabel: "Terrace 4 + Terrace 5",
          tableShortNames: ["T4", "T5"],
          kitchenNote: null,
        },
      ],
    });
    const el = await mountBoard({ board: passBoard({ inProgress: [card] }) });

    expect(cardOf(el, card.key).querySelector(".label")!.textContent).toBe("T4 + T5");
  });
});

describe("a takeaway order's pass card heading", () => {
  // Fails if a takeaway order's pass card stops saying Take away in the till's language, or an
  // eat-in card gains it.
  it.each([
    ["en-GB", "Take away"],
    ["es-ES", "Para llevar"],
  ])(
    "says Take away on a takeaway order's card in %s, and nothing on an eat-in one",
    async (locale, words) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const takeaway = passCard({
          ...toFireCard,
          key: "bill:takeaway",
          target: { kind: "bill", workingOrderId: "order-9" },
          orders: [
            { ...toFireCard.orders[0]!, orderId: "order-9", orderNumber: 19, dining: "takeaway" },
          ],
        });
        const el = await mountBoard({ board: passBoard({ toFire: [toFireCard, takeaway] }) });
        const mark = (key: string) =>
          cardOf(el, key).querySelector(".ticket-head [data-take-away]")?.textContent?.trim();
        expect(mark(takeaway.key)).toBe(words);
        expect(mark(toFireCard.key)).toBeUndefined();
      } finally {
        setLocale(previous);
      }
    },
  );
});
