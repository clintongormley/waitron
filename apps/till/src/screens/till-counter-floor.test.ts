import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { heldTable } from "../../test/bill-pay-app.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "../widgets/test-helpers.js";
import type { TillCounterFloor } from "./till-counter-floor.js";
import "./till-counter-floor.js";

afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

const open: CounterWaitingOrder = {
  items: [{ lineId: "line-436", name: "Croquetas", quantity: "2", note: null, extras: [] }],
  id: "waiting-436",
  orderNumber: 436,
  label: null,
  status: "settled",
  openedAt: "2026-12-05T10:00:00.000Z",
  settledAt: "2026-12-05T10:01:00.000Z",
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "7.80",
  counts: { ordered: 2, unsent: 0, held: 0, waiting: 2, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
};

const ready: CounterWaitingOrder = {
  ...open,
  items: [{ lineId: "line-437", name: "Tortilla", quantity: "1", note: null, extras: [] }],
  id: "waiting-437",
  orderNumber: 437,
  readyAt: "2026-12-05T10:05:00.000Z",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 1 },
};

const movedReady: HeldOrderSummary = {
  ...ready,
  id: "moved",
  orderNumber: 438,
  openedAt: "2026-12-05T10:02:00.000Z",
  sentAt: "2026-12-05T10:03:00.000Z",
  readyAt: "2026-12-05T10:06:00.000Z",
  partyId: null,
  billNumber: null,
  billName: null,
  signals: [],
  outstanding: "3.90",
  hasPayments: true,
};

it("sorts Ready orders from both reads together and keeps unsent orders in Parked", async () => {
  const moved = movedReady;
  const parked = {
    ...moved,
    id: "parked",
    orderNumber: 439,
    sentAt: null,
    readyAt: null,
    counts: { ordered: 1, unsent: 1, held: 0, waiting: 0, ready: 0 },
  };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [open, ready],
    parked: [parked, moved],
  });
  const groups = el.shadowRoot!.querySelector("till-counter-sections")!;
  await groups.updateComplete;
  const sections = [...groups.shadowRoot!.querySelectorAll("section")];
  expect(sections.map((section) => section.querySelector("h2")?.textContent?.trim())).toEqual([
    "Ready to hand over 2",
    "Preparing 1",
    "Parked 1",
  ]);
  const ids = (section: HTMLElement) =>
    [...section.querySelectorAll("slot")].map((slot) => slot.assignedElements()[0]?.slot);
  expect(sections.map(ids)).toEqual([[moved.id, ready.id], [open.id], [parked.id]]);

  const movedList = el.shadowRoot!.querySelector("till-held-orders")!;
  await movedList.updateComplete;
  const retrieved: string[] = [];
  el.addEventListener("retrieve-order", (event) =>
    retrieved.push((event as CustomEvent).detail.id),
  );
  const pay = movedList.shadowRoot!.querySelector<HTMLElement>("[data-waiting-pay]")!;
  expect(pay.textContent).toContain("3.90");
  await userEvent.click(pay);
  expect(retrieved).toEqual([moved.id]);
  expect(movedList.shadowRoot!.querySelectorAll("[data-row-choice]")).toHaveLength(1);
});

it("opens a Preparing unpaid order without expanding a preview or showing Pay in the row", async () => {
  const unpaid = { ...open, status: "placed" as const, serviceMode: "ticket_then_pay" as const };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [unpaid],
  });
  const list = el.shadowRoot!.querySelector("till-counter-waiting")!;
  await list.updateComplete;
  const pay = list.shadowRoot!.querySelector("[data-waiting-pay]");
  const summary = list.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
  expect(summary.textContent).toContain("not paid");
  expect(summary.textContent).toContain("Croquetas");
  expect(pay).toBeNull();
  const opened: string[] = [];
  el.addEventListener("pay-waiting-order", (event) =>
    opened.push((event as CustomEvent).detail.id),
  );
  await userEvent.click(summary);
  expect(opened).toEqual([unpaid.id]);
  expect(summary.hasAttribute("aria-expanded")).toBe(false);
});

it("A1891 opening an order in one Counter list closes the order open in the other", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [open, ready],
  });
  const lists = [...el.shadowRoot!.querySelectorAll<LitElement>("till-counter-waiting")];
  expect(lists).toHaveLength(2);
  await Promise.all(lists.map((list) => list.updateComplete));
  const summary = (list: LitElement) =>
    list.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
  const expandedStates = () =>
    [readyList, openList].map((list) => summary(list).getAttribute("aria-expanded"));
  const readyList = lists.find((list) => list.hasAttribute("ready"))!;
  const openList = lists.find((list) => !list.hasAttribute("ready"))!;

  await userEvent.click(summary(openList));
  await Promise.all(lists.map((list) => list.updateComplete));
  expect(expandedStates()).toEqual(["false", "true"]);

  await userEvent.click(summary(readyList));
  await Promise.all(lists.map((list) => list.updateComplete));
  expect(expandedStates()).toEqual(["true", "false"]);

  await userEvent.click(summary(openList));
  await Promise.all(lists.map((list) => list.updateComplete));
  expect(expandedStates()).toEqual(["false", "true"]);
});

async function openMovePicker(list: HTMLElementTagNameMap["till-held-orders"], orderId: string) {
  await list.updateComplete;
  const menu = list.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    `wt-row-actions[data-order-id="${orderId}"]`,
  )!;
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector('button[part="trigger"]')!);
  await userEvent.click(menu.querySelector("[data-row-choice]")!);
  await list.updateComplete;
  return list.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-table-picker]")!;
}

it("keeps Move to table open when an earlier parked order leaves the list", async () => {
  const earlier = {
    ...movedReady,
    id: "earlier",
    sentAt: null,
    openedAt: "2026-12-05T10:00:00.000Z",
  };
  const moving = { ...movedReady, sentAt: null };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    parked: [earlier, moving],
  });
  const lists = [...el.shadowRoot!.querySelectorAll("till-held-orders")];
  const list = lists.find((each) => each.orders.some(({ id }) => id === moving.id))!;
  const picker = await openMovePicker(list, moving.id);
  expect(picker.open).toBe(true);

  el.parked = [moving];
  await el.updateComplete;
  expect(picker.isConnected).toBe(true);
  expect(picker.open).toBe(true);
});

it("finishes an already chosen move when the order becomes Ready during the table check", async () => {
  const preparing = {
    ...movedReady,
    readyAt: null,
    counts: { ...movedReady.counts, waiting: 1, ready: 0 },
  };
  const table = heldTable();
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    parked: [preparing],
    tables: [table],
  });
  let finish!: () => void;
  const moves: unknown[] = [];
  el.addEventListener("held-relocation-open", (event) => {
    event.preventDefault();
    finish = (event as CustomEvent<{ ready: () => void }>).detail.ready;
  });
  el.addEventListener("move-held-order", (event) => moves.push((event as CustomEvent).detail));
  const list = el.shadowRoot!.querySelector("till-held-orders")!;
  const picker = await openMovePicker(list, preparing.id);
  await userEvent.click(picker.querySelector(`[data-target="${table.id}"]`)!);
  expect(finish).toBeTypeOf("function");
  expect(moves).toEqual([]);

  el.parked = [movedReady];
  await el.updateComplete;
  expect.soft(picker.isConnected).toBe(true);
  finish();
  expect(moves).toEqual([expect.objectContaining({ orderId: preparing.id, tableId: table.id })]);
});

it("keeps a focused paid preview open when another order becomes Ready", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [ready],
  });
  const list = el.shadowRoot!.querySelector("till-counter-waiting")!;
  await list.updateComplete;
  const summary = list.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
  await userEvent.click(summary);
  expect(summary.getAttribute("aria-expanded")).toBe("true");
  expect(list.shadowRoot!.activeElement).toBe(summary);

  el.waiting = [
    ready,
    { ...ready, id: "newly-ready", orderNumber: 440, readyAt: "2026-12-05T10:08:00.000Z" },
  ];
  await el.updateComplete;
  expect.soft(summary.isConnected).toBe(true);
  expect.soft(summary.getAttribute("aria-expanded")).toBe("true");
  expect(list.shadowRoot!.activeElement).toBe(summary);
});

it("offers Pay for a sent order whose last dish was cancelled with its €9 charge kept", async () => {
  const cancelled = {
    ...movedReady,
    total: "9.00",
    outstanding: "9.00",
    readyAt: null,
    hasPayments: false,
    counts: { ordered: 0, waiting: 0, ready: 0, held: 0, unsent: 0 },
  };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    parked: [cancelled],
  });
  const list = el.shadowRoot!.querySelector("till-held-orders")!;
  await list.updateComplete;
  const pay = list.shadowRoot!.querySelector<HTMLElement>("[data-waiting-pay]");
  expect(pay?.textContent?.trim()).toBe("Pay €9.00");
  const opened: unknown[] = [];
  el.addEventListener("retrieve-order", (event) => opened.push((event as CustomEvent).detail));
  await userEvent.click(pay!);
  expect(opened).toEqual([{ id: cancelled.id }]);
});

const shapes = (el: TillCounterFloor) =>
  [el.shadowRoot!, el.shadowRoot!.querySelector("till-counter-sections")!.shadowRoot!].flatMap(
    (root) => [...root.querySelectorAll(".first-content-read .read-list-shapes wt-placeholder")],
  );

it.each([
  [390, 4],
  [1024, 12],
])(
  "draws grey list shapes at %s px while the lists are unread because no box answers",
  async (width, count) => {
    await pageAt(width, 768);
    const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
      zoneId: "zone-counter",
      ordersUnreachable: true,
      ordersUnread: true,
    });

    const visible = [...shapes(el)].filter((shape) => shape.checkVisibility());
    expect(visible).toHaveLength(count);
    for (const shape of visible) {
      expect(shape.closest(".read-list-shapes")!.getAttribute("aria-hidden")).toBe("true");
    }
  },
);

it.each([
  [390, 4],
  [1024, 12],
])(
  "draws first-read shapes after 300 ms at %s px while a reachable box loads the Counter lists",
  async (width, count) => {
    await pageAt(width, 844);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
        zoneId: "zone-counter",
        ordersUnread: true,
      });

      vi.advanceTimersByTime(299);
      await el.updateComplete;
      expect(shapes(el)).toHaveLength(0);
      vi.advanceTimersByTime(1);
      await el.updateComplete;
      expect([...shapes(el)].filter((shape) => shape.checkVisibility())).toHaveLength(count);
      vi.advanceTimersByTime(4_700);
      await el.updateComplete;
      const waiting = el
        .shadowRoot!.querySelector('[data-stage="waiting"]')!
        .getBoundingClientRect();
      const list = el.shadowRoot!.querySelector(".list")!.getBoundingClientRect();
      expect.soft(waiting.left - list.left).toBe(12);
      expect.soft(list.right - waiting.right).toBe(12);
      expect(waiting.top - list.top).toBe(12);
      el.ordersUnread = false;
      await el.updateComplete;
      expect(shapes(el)).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("draws the loaded orders, and no list shapes, while no box answers after they loaded", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [open],
    ordersUnreachable: true,
  });

  expect(shapes(el)).toHaveLength(0);
  expect(el.shadowRoot!.querySelector("till-counter-waiting")).not.toBeNull();
});
