import { deferred } from "../../test/clock-app.js";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import { TillApi } from "../api/client.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { liveConnectionFixture } from "../../test/live-connection.js";
import { heldTable } from "../../test/bill-pay-app.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";
import { galicianKitchen } from "../i18n/strings/kitchen.js";
import { catalanOrderEntry } from "../i18n/strings/order.js";
import { clockTime, currentLocale, setLocale } from "../i18n/t.js";
import { counterZoneSummaries } from "../state/counter-zone-summaries.js";
import type { TillCounterWaiting } from "../widgets/counter-waiting.js";
import { moveTitle, type TillHeldOrders } from "../widgets/held-orders.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  tokenColour,
} from "../widgets/test-helpers.js";
import type { TillCounterFloor } from "./till-counter-floor.js";
import "./till-counter-floor.js";

const startingLocale = currentLocale();
afterEach(async () => {
  cleanupWidgets();
  setLocale(startingLocale);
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

it("lists the most recently parked order first and shows who parked it", async () => {
  const order = { ...movedReady, sentAt: null, readyAt: null };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    parked: [
      { ...order, id: "first", parkedAt: "2026-12-05T10:01:00.000Z" },
      {
        ...order,
        id: "again",
        orderNumber: 439,
        parkedAt: "2026-12-05T10:03:00.000Z",
        parkedBy: "Morgan",
      },
    ],
  });
  const groups = el.shadowRoot!.querySelector("till-counter-sections")!;
  await groups.updateComplete;
  const rows = [...groups.shadowRoot!.querySelectorAll("slot")].map(
    (slot) => slot.assignedElements()[0]!,
  );
  expect(rows.map((row) => row.slot)).toEqual(["again", "first"]);
  expect(rows[0]!.shadowRoot!.querySelector(".counter-list-row .state")?.textContent).toContain(
    "Morgan",
  );
});

it("shows a part-paid parked bill and its balance without the collection name", async () => {
  setLocale("en-GB");
  await pageAt(360, 800);
  const parked = {
    ...movedReady,
    status: undefined,
    sentAt: null,
    readyAt: null,
    label: "Alex",
    items: [{ ...ready.items[0]!, name: "Roast chicken with potatoes and seasonal vegetables" }],
    parkedAt: new Date(Date.now() - 83 * 60000).toISOString(),
    parkedBy: "Morgan Catherine Williams",
  };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    parked: [parked],
  });
  const list = el.shadowRoot!.querySelector("till-held-orders")!;
  await list.updateComplete;
  const row = list.shadowRoot!.querySelector(".counter-list-row");
  expect(row?.querySelector("wt-row-actions")).toBeNull();
  expect(row!.textContent).toContain("438");
  expect(row!.querySelector(".amount-due")?.textContent).toContain("3.90");
  expect(row!.textContent).not.toContain("Alex");
  const detail = row!.querySelector<HTMLElement>(".state")!;
  expect(detail.textContent).toContain(parked.parkedBy);
  expect(detail.textContent).toContain("1 h 23 min");
  const dishes = detail.querySelector<HTMLElement>(".parked-dishes")!;
  expect(dishes.clientWidth).toBeLessThan(dishes.nextElementSibling!.clientWidth);
  const line = detail.querySelector<HTMLElement>(".parked-detail")!;
  expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
  expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth);
});

it("labels the Counter handover action in Galician", async () => {
  setLocale("gl-ES");
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [ready],
  });
  const list = el.shadowRoot!.querySelector<TillCounterWaiting>("till-counter-waiting[ready]")!;
  await list.updateComplete;
  expect(list.shadowRoot!.querySelector("[data-waiting-hand-over]")!.textContent!.trim()).toBe(
    galicianKitchen["waiting.hand_over"],
  );
});

it.each(["en-GB", "ca-ES", "ca-ES-valencia"])("sorts Counter orders in %s", async (locale) => {
  setLocale(locale);
  const regional = locale !== "en-GB";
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
  expect(sections.map((section) => section.querySelector("h2")?.textContent?.trim())).toEqual(
    regional
      ? ["A punt per lliurar 2", catalanOrderEntry["counter.floor_preparing"] + " 1", "Aparcades 1"]
      : ["Ready to hand over 2", "Preparing 1", "Parked 1"],
  );
  const ids = (section: HTMLElement) =>
    [...section.querySelectorAll("slot")].map((slot) => slot.assignedElements()[0]?.slot);
  expect(sections.map(ids)).toEqual([[moved.id, ready.id], [open.id], [parked.id]]);

  const paidList = el.shadowRoot!.querySelector<TillCounterWaiting>("till-counter-waiting[ready]")!;
  await paidList.updateComplete;
  expect(paidList.shadowRoot!.querySelector("[data-waiting-hand-over]")!.textContent!.trim()).toBe(
    regional ? "Lliurada" : "Handed over",
  );
  const movedList = el.shadowRoot!.querySelector("till-held-orders")!;
  await movedList.updateComplete;
  const retrieved: unknown[] = [];
  el.addEventListener("retrieve-order", (event) => retrieved.push((event as CustomEvent).detail));
  const pay = movedList.shadowRoot!.querySelector<HTMLElement>("[data-waiting-pay]")!;
  expect(pay.textContent).toContain(regional ? "Cobra 3,90" : "Pay €3.90");
  await userEvent.click(pay);
  expect(retrieved).toEqual([{ id: moved.id, ready: true, pay: true }]);
  expect(movedList.shadowRoot!.querySelectorAll("[data-row-choice]")).toHaveLength(0);
});

it("marks only this Counter's Preparing orders as they cross their kitchen deadlines", async () => {
  setLocale("en-GB");
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  const now = Date.parse("2026-12-05T10:15:45Z");
  const preparationTiming = {
    overdueAt: now + 15_000,
    forgottenAt: now + 30_000,
    forgottenStationName: "Bar",
  };
  vi.setSystemTime(now);
  try {
    const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
      zoneId: "zone-counter",
      waiting: [
        { ...open, sentAt: "2026-12-05T10:01:00Z", preparationTiming },
        { ...ready, sentAt: "2026-12-05T10:01:00Z", preparationTiming },
        { ...open, id: "elsewhere", zoneId: "zone-other", preparationTiming },
      ],
      parked: [
        { ...movedReady, readyAt: null, counts: open.counts, preparationTiming },
        { ...movedReady, id: "parked", sentAt: null, readyAt: null, preparationTiming },
      ],
    });
    const lists = el.shadowRoot!.querySelectorAll<TillCounterWaiting | TillHeldOrders>(
      "till-counter-waiting, till-held-orders",
    );
    const elapsed = async (id: string) => {
      const list = [...lists].find((row) => row.slot === id)!;
      await list.updateComplete;
      return list.shadowRoot!.querySelector(".elapsed");
    };
    expect((await elapsed(open.id))?.hasAttribute("data-preparation-alert")).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect((await elapsed(open.id))?.getAttribute("data-preparation-alert")).toBe("overdue");
    expect((await elapsed(open.id))?.textContent).toContain("15 min");
    expect((await elapsed(open.id))?.textContent).toContain("· Late");
    expect((await elapsed(movedReady.id))?.getAttribute("data-preparation-alert")).toBe("overdue");
    expect((await elapsed(ready.id))?.hasAttribute("data-preparation-alert")).toBe(false);
    expect(await elapsed("parked")).toBeNull();
    expect([...lists].map(({ slot }) => slot)).not.toContain("elsewhere");
    await vi.advanceTimersByTimeAsync(15_000);
    expect((await elapsed(open.id))?.getAttribute("data-preparation-alert")).toBe("forgotten");
    expect((await elapsed(open.id))?.textContent).toContain("· Forgotten");
  } finally {
    vi.useRealTimers();
  }
});

it("A1891 opening an order in one Counter list closes the order open in the other", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [open, ready].map((row) => ({ ...row, closedDeferred: true })),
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
  list.openPicker({ id: orderId, bill: moveTitle(list.orders.find((row) => row.id === orderId)!) });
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

it("keeps a focused deferred preview open when another order becomes Ready", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [{ ...ready, closedDeferred: true }],
  });
  const list = el.shadowRoot!.querySelector("till-counter-waiting")!;
  await list.updateComplete;
  const summary = list.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
  await userEvent.click(summary);
  expect(summary.getAttribute("aria-expanded")).toBe("true");
  expect(list.shadowRoot!.activeElement).toBe(summary);

  el.waiting = [
    { ...ready, closedDeferred: true },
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
  expect(opened).toEqual([{ id: cancelled.id, ready: true, pay: true }]);
});

it("shows time from Send for Ready drinks that needed no preparation", async () => {
  const sentAt = new Date(Date.now() - 150_000).toISOString();
  const items = [{ lineId: "beer", name: "Beer", quantity: "1", note: null, extras: [] }];
  const counts = { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 };
  const noPreparation = { items, counts, sentAt, readyAt: null };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [
      {
        ...ready,
        ...noPreparation,
        status: "placed",
        canHandOver: false,
        settledAt: null,
        serviceMode: "ticket_then_pay",
      },
    ],
    parked: [{ ...movedReady, ...noPreparation }],
  });
  const lists = [
    ...el.shadowRoot!.querySelectorAll<TillHeldOrders | TillCounterWaiting>(
      "till-held-orders, till-counter-waiting",
    ),
  ];
  expect(lists.map(({ ready }) => ready)).toEqual([true, true]);
  for (const list of lists) {
    await list.updateComplete;
    expect(list.shadowRoot!.querySelector(".elapsed")?.textContent).toContain("2 min");
  }
});

const shapes = (el: TillCounterFloor) =>
  [el.shadowRoot!, el.shadowRoot!.querySelector("till-counter-sections")!.shadowRoot!].flatMap(
    (root) => [...root.querySelectorAll(".first-content-read .read-list-shapes wt-placeholder")],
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
      const visible = shapes(el).filter((shape) => shape.checkVisibility());
      expect(visible).toHaveLength(count);
      for (const shape of visible)
        expect(shape.closest(".read-list-shapes")!.getAttribute("aria-hidden")).toBe("true");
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

it.each([
  ["en-GB", "Late 12 min", "Forgotten 23 min"],
  ["es-ES", "Retraso 12 min", "Olvidado 23 min"],
  ["ca-ES", "Retard 12 min", "Oblidat 23 min"],
  ["ca-ES-valencia", "Retard 12 min", "Oblidat 23 min"],
])(
  "in %s, a late Preparing order writes its word and minutes in bold amber, a forgotten one in bold red",
  async (locale, late, forgotten) => {
    setLocale(locale);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const now = Date.parse("2026-12-05T10:30:00Z");
    vi.setSystemTime(now);
    try {
      const sentAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
      const timing = {
        overdueAt: now - 60_000,
        forgottenAt: now + 60_000,
        forgottenStationName: "Bar",
      };
      const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
        zoneId: "zone-counter",
        waiting: [
          { ...open, sentAt: sentAgo(12), preparationTiming: timing },
          {
            ...open,
            id: "forgotten",
            orderNumber: 441,
            sentAt: sentAgo(23),
            preparationTiming: { ...timing, forgottenAt: now - 60_000 },
          },
          { ...open, id: "on-time", orderNumber: 445, sentAt: sentAgo(3) },
        ],
      });
      const lists = [
        ...el.shadowRoot!.querySelectorAll<TillCounterWaiting>("till-counter-waiting"),
      ];
      await Promise.all(lists.map((list) => list.updateComplete));
      const row = (id: string) =>
        lists
          .map((list) => list.shadowRoot!.querySelector(`[data-waiting-order="${id}"]`))
          .find((found) => found !== null)!;
      const check = (id: string, words: string, token: string) => {
        const state = row(id).querySelector<HTMLElement>(".state")!;
        const word = state.querySelector<HTMLElement>(".lateness")!;
        expect(state.textContent!.replace(/\s+/g, " ").trim()).toBe(`Croquetas × 2 · ${words}`);
        expect(word.textContent).toBe(words);
        expect(getComputedStyle(word).fontWeight).toBe(
          getComputedStyle(row(id).querySelector(".number")!).fontWeight,
        );
        expect(getComputedStyle(word).color).toBe(tokenColour(word, token));
        expect(getComputedStyle(state.querySelector(".dishes")!).fontWeight).toBe("400");
        expect(getComputedStyle(state.querySelector(".elapsed")!).color).toBe(
          tokenColour(state, "--wt-color-text-muted"),
        );
        expect(state.querySelector(".preparation-alert-text")).toBeNull();
      };
      check(open.id, late, "--wt-color-warning");
      check("forgotten", forgotten, "--wt-color-danger");
      const plain = row("on-time").querySelector(".state")!;
      expect(plain.querySelector(".lateness")).toBeNull();
      expect(plain.textContent!.replace(/\s+/g, " ").trim()).toBe("Croquetas × 2 · 3 min");
    } finally {
      vi.useRealTimers();
    }
  },
);

it("lists paid collections by wanted time only at their counter until release", async () => {
  setLocale("en-GB");
  await pageAt(390, 844);
  const collection = {
    wantedAt: "2030-07-01T10:30:00.000Z",
    prepareAt: "2030-07-01T10:20:00.000Z",
    releasedAt: null,
  };
  const later = {
    ...open,
    counts: { ...open.counts, unsent: 2, waiting: 0 },
    canHandOver: false,
    collection,
  };
  const first = {
    ...later,
    id: "first",
    collection: { ...collection, wantedAt: "2030-07-01T10:25:00.000Z", soldOut: ["Croquetas"] },
  };
  const waiting = [later, first, { ...later, id: "other", zoneId: "other" }];
  const zoneId = "zone-counter";
  expect(counterZoneSummaries([{ id: zoneId, name: "Bar" }], waiting, [], "")[0]).toMatchObject({
    preparing: 0,
    ready: [],
    parked: 0,
  });
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", { zoneId, waiting });
  const groups = el.shadowRoot!.querySelector("till-counter-sections")!;
  const ids = (kind: string) =>
    [...groups.shadowRoot!.querySelectorAll<HTMLSlotElement>("#" + kind + " ~ slot")].map(
      (slot) => slot.name,
    );
  await groups.updateComplete;
  expect(groups.shadowRoot!.querySelector("#later")?.textContent?.trim()).toBe("Later 2");
  expect(ids("later")).toEqual(["first", open.id]);
  const row = (id: string) =>
    groups.querySelector<TillCounterWaiting>(`[slot="${id}"]`)!.shadowRoot!;
  const wanted = clockTime(Date.parse(collection.wantedAt));
  expect(row(open.id).querySelector(".meta")?.textContent?.trim()).toBe(wanted);
  expect(row(open.id).querySelector(".state")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
    "Online · Croquetas × 2",
  );
  expect.soft(row("first").querySelector(".state")?.textContent).toContain("Sold out: Croquetas");
  const waitingRow = groups.querySelector<TillCounterWaiting>('[slot="first"]')!;
  waitingRow.now = Date.parse(collection.prepareAt) + 60_000;
  await waitingRow.updateComplete;
  expect
    .soft(row("first").querySelector(".elapsed .lateness")?.textContent?.trim())
    .toBe("Late 1 min");
  waitingRow.now += 86400000;
  await waitingRow.updateComplete;
  expect
    .soft(row("first").querySelector(".elapsed")?.textContent)
    .toContain(`Late · Yesterday ${clockTime(Date.parse(collection.prepareAt))}`);
  const dishes = row("first").querySelector<HTMLElement>(".dishes")!;
  expect(dishes.scrollWidth).toBeLessThanOrEqual(dishes.clientWidth);
  const released = { ...collection, releasedAt: "2030-07-01T10:20:09.000Z" };
  el.waiting = [
    { ...open, collection: { ...collection, releasedAt: "2030-07-01T10:21:00.000Z" } },
    {
      ...ready,
      collection: { ...released, slipMissing: true, releasedAt: "2030-07-01T10:22:00.000Z" },
    },
  ];
  await el.updateComplete;
  await groups.updateComplete;
  expect(ids("later")).toEqual([]);
  expect(ids("preparing")).toEqual([open.id]);
  expect(ids("ready")).toEqual([ready.id]);
  expect(row(open.id).querySelector(".meta")?.textContent?.trim()).toBe(wanted);
  const preparing = groups.querySelector<TillCounterWaiting>(`[slot="${open.id}"]`)!;
  preparing.now = Date.parse(collection.prepareAt) + 180000;
  await preparing.updateComplete;
  expect.soft(row(open.id).querySelector(".lateness")?.textContent?.trim()).toBe("Late 3 min");
  expect.soft(row(open.id).querySelector(".meta strong")?.textContent).toBe(wanted);
  expect(row(ready.id).querySelector(".lateness")).toBeNull();
  expect(row(ready.id).textContent).toContain("Bag slip not printed");
  expect(row(open.id).textContent).not.toContain("Bag slip not printed");
  expect(row(ready.id).querySelector(".state")?.textContent?.trim()).toMatch(/^Online · Tortilla/);
  expect(row(ready.id).querySelector("[data-waiting-hand-over]")).not.toBeNull();
});

it.each([820, 1280])(
  "keeps the dish and quantity visible beside a late start at %i px",
  async (width) => {
    setLocale("es-ES");
    await pageAt(width, 844);
    const iso = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
    const waiting = [
      {
        ...open,
        sentAt: iso(-3),
        collection: { wantedAt: iso(5), prepareAt: iso(-5), releasedAt: iso(-3) },
      },
      {
        ...open,
        id: "later",
        collection: { wantedAt: iso(20), prepareAt: iso(10), releasedAt: null },
      },
      ready,
    ];
    const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
      zoneId: "zone-counter",
      waiting,
    });
    const row = el.shadowRoot!.querySelector<TillCounterWaiting>(`[slot="${open.id}"]`)!;
    await row.updateComplete;
    await vi.waitFor(() => expect(row.getBoundingClientRect().width).toBeLessThan(width / 3));
    expect(row.getBoundingClientRect().width).toBeGreaterThan(width / 4);
    const dishes = row.shadowRoot!.querySelector<HTMLElement>(".dishes")!;
    expect(dishes.querySelector("span")!.getBoundingClientRect().right).toBeLessThanOrEqual(
      dishes.getBoundingClientRect().right,
    );
    el.style.height = "800px";
    el.waiting = [waiting[0]!, ready, { ...ready, id: "another" }];
    await el.updateComplete;
    const groups = el.shadowRoot!.querySelector("till-counter-sections")!;
    await groups.updateComplete;
    const preparing = groups.shadowRoot!.querySelector("#preparing")!.parentElement!;
    expect(preparing.getBoundingClientRect().bottom).toBe(groups.getBoundingClientRect().bottom);
  },
);

it.each(["products", "collection_schedule"])(
  "refreshes the connected counter on %s",
  async (type) => {
    const live = liveConnectionFixture();
    try {
      const refresh = vi.fn();
      await mountWidget<TillCounterFloor>("till-counter-floor", { live: live.connection, refresh });
      live.ready();
      await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
      refresh.mockClear();
      live.change(type);
      await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    } finally {
      live.connection.stop();
    }
  },
);

it("does not count the time spent paying as a late kitchen start", async () => {
  const order = {
    ...open,
    settledAt: "2030-07-01T10:21:30.000Z",
    collection: {
      wantedAt: "2030-07-01T10:30:00.000Z",
      prepareAt: "2030-07-01T10:20:00.000Z",
      releasedAt: "2030-07-01T10:21:31.000Z",
    },
  };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [order],
  });
  const row = el.shadowRoot!.querySelector("till-counter-waiting")!.shadowRoot!;
  expect(row.querySelector(".state")?.textContent).toContain("Croquetas");
  expect(row.querySelector(".lateness")).toBeNull();
});

it("keeps the separator beside the dishes on narrow online Ready rows", async () => {
  setLocale("en-GB");
  await pageAt(820, 844);
  const time = new Date(Date.now() - 60_000).toISOString();
  const order = {
    ...ready,
    readyAt: time,
    collection: { wantedAt: time, prepareAt: time, releasedAt: time },
  };
  const waiting = [
    { ...order, items: [...open.items, ...ready.items] },
    {
      ...order,
      id: "long",
      orderNumber: 438,
      items: [{ ...open.items[0]!, name: "Strawberry cheesecake" }],
    },
  ];
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting,
  });
  for (const { id } of waiting) {
    const row = el.shadowRoot!.querySelector<TillCounterWaiting>(`[slot="${id}"]`)!;
    await row.updateComplete;
    await vi.waitFor(() => expect(row.getBoundingClientRect().width).toBeLessThan(820 / 3));
    const state = row.shadowRoot!.querySelector(".state")!;
    const dishes = state.querySelector(".dishes")!.getBoundingClientRect();
    const dot = state.querySelectorAll(".separator")[1]!.getBoundingClientRect();
    expect.soft(dot.top, id).toBe(dishes.top);
  }
});

it("names a counter without collection orders", async () => {
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", { zoneName: "Deli" });
  expect(el.shadowRoot!.querySelector("wt-top-bar")?.heading).toBe("Deli");
  expect(el.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
});

it("keeps Resume under the finger through expiry and ignores a read older than the save", async () => {
  setLocale("en");
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  try {
    let paused = true;
    const late = deferred<Awaited<ReturnType<TillApi["collectionPause"]>>>();
    let reads = 0;
    const reply = () => ({
      enabled: true as const,
      paused,
      opensAt: null,
      timeZone: "Europe/Madrid",
    });
    const api = new TillApi("", async () => Response.json({ paused: false, opensAt: null }));
    api.collectionPause = () => (++reads === 2 ? late.promise : Promise.resolve(reply()));
    const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
      zoneId: "zone-counter",
      api,
    });
    const root = el.shadowRoot!;
    await vi.waitFor(() =>
      expect(root.querySelector("wt-row-actions")?.label).toBe("Resume collection orders"),
    );
    const menu = root.querySelector("wt-row-actions")!;
    await vi.advanceTimersByTimeAsync(15_000);
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await userEvent.click(menu.querySelector("wt-menu-row")!.shadowRoot!.querySelector("button")!);
    await vi.waitFor(() => expect(menu.label).toBe("Pause collection orders"));
    late.resolve(reply());
    await late.promise;
    await el.updateComplete;
    await menu.updateComplete;
    expect(menu.label).toBe("Pause collection orders");
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.waitFor(() => expect(menu.label).toBe("Resume collection orders"));
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    paused = false;
    await vi.advanceTimersByTimeAsync(15_000);
    expect([...menu.querySelectorAll("wt-menu-row")].map((row) => row.label)).toEqual([
      "Resume collection orders",
    ]);
    menu.hide();
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.waitFor(() => expect(menu.label).toBe("Pause collection orders"));
  } finally {
    vi.useRealTimers();
  }
});

it("keeps a refusal that arrives after the pause menu closes", async () => {
  const save = deferred<Response>();
  const api = new TillApi("", async (_, init) =>
    init?.method === "POST"
      ? save.promise
      : Response.json({ enabled: true, paused: false, opensAt: null, timeZone: "Europe/Madrid" }),
  );
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    api,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-row-actions")).toBeTruthy());
  const menu = el.shadowRoot!.querySelector("wt-row-actions")!;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  await userEvent.click(menu.querySelector("wt-menu-row")!.shadowRoot!.querySelector("button")!);
  menu.hide();
  await endSlideOf(menu);
  save.resolve(new Response(null, { status: 500 }));
  await vi.waitFor(() => expect(menu.querySelector("[role=alert]")).toBeTruthy());
  await userEvent.click(trigger);
  await menu.updateComplete;
  expect(menu.querySelector("[role=alert]")).toBeTruthy();
});

it("shows a timed pause in venue time and returns focus to retry a refused resume", async () => {
  setLocale("en");
  await pageAt(390, 844);
  let refused = true;
  const api = new TillApi("", async (_, init) => {
    if (init?.method !== "POST")
      return Response.json({
        enabled: true,
        paused: true,
        opensAt: "2026-07-14T11:45:00Z",
        timeZone: "Europe/Madrid",
      });
    if (refused) {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return new Response(null, { status: 500 });
    }
    return Response.json({ paused: false, opensAt: null });
  });
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    zoneName: "Deli",
    api,
  });
  const root = el.shadowRoot!;
  const bar = () => root.querySelector("wt-top-bar");
  await vi.waitFor(() => expect(bar()?.subtitle).toBe("Collection orders paused until 13:45"));
  const menu = root.querySelector("wt-row-actions")!;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  const retry = menu.querySelector("wt-menu-row")!.shadowRoot!.querySelector("button")!;
  retry.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(menu.querySelector("[role=alert]")?.textContent).toContain(
      "Request unsuccessful, please try again.",
    ),
  );
  expect(
    parseFloat(getComputedStyle(menu.querySelector("[role=alert]")!).paddingInlineStart),
  ).toBeGreaterThan(0);
  expect(retry.matches(":focus")).toBe(true);
  refused = false;
  await endSlideOf(menu);
  menu.style.setProperty("--wt-duration-move", "9s");
  await userEvent.click(retry);
  await vi.waitFor(() => expect(menu.shadowRoot!.querySelector("[data-leaving]")).toBeTruthy());
  expect([...menu.querySelectorAll("wt-menu-row")].map((row) => row.label)).toEqual([
    "Resume collection orders",
  ]);
  await endSlideOf(menu);
  await vi.waitFor(() => expect(bar()?.subtitle).toBe(""));
});

it("pauses collection orders at this counter and resumes without changing the waiting list", async () => {
  setLocale("en");
  const changes: unknown[] = [];
  let paused = false;
  const api = new TillApi("", async (url, init) => {
    if (String(url) === "/api/orders/collection/pause/zone-counter")
      return Response.json({ enabled: true, paused, opensAt: null, timeZone: "Europe/Madrid" });
    if (String(url) !== "/api/orders/collection/pause" || init?.method !== "POST")
      return new Response(null, { status: 404 });
    const body = JSON.parse(String(init.body)) as { minutes: number | null };
    changes.push(body);
    paused = body.minutes !== 0;
    return Response.json({ paused, opensAt: null });
  });
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    zoneName: "Deli",
    api,
    waiting: [ready],
  });
  const root = el.shadowRoot!;
  const menu = () => root.querySelector("wt-row-actions");
  await vi.waitFor(() => expect(menu()?.label).toBe("Pause collection orders"));
  const choose = async (label: string) => {
    await userEvent.click(menu()!.shadowRoot!.querySelector("button")!);
    const row = [...menu()!.querySelectorAll("wt-menu-row")].find((item) => item.label === label);
    await userEvent.click(row!.shadowRoot!.querySelector("button")!);
  };
  for (const [label, minutes] of [
    ["For 15 minutes", 15],
    ["For 30 minutes", 30],
    ["For 1 hour", 60],
    ["Until I turn it back on", null],
  ] as const) {
    await choose(label);
    await vi.waitFor(() => expect(menu()?.label).toBe("Resume collection orders"));
    expect(root.querySelector("wt-top-bar")?.subtitle).toBe("Collection orders paused");
    expect(menu()?.sheetHeading).toBe("Deli");
    await choose("Resume collection orders");
    await vi.waitFor(() => expect(menu()?.label).toBe("Pause collection orders"));
    expect(changes.splice(0)).toEqual([
      { zoneId: "zone-counter", minutes },
      { zoneId: "zone-counter", minutes: 0 },
    ]);
  }
  expect(root.querySelector("till-counter-waiting")?.orders[0]?.id).toBe(ready.id);
});
