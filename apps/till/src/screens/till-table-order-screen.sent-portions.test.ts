import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtAnswerRow, WtRowActions } from "@waitron/ui";
import type { PartyBill } from "../api/floor-api.js";
import type { CurrentOrderRow, TabLine } from "../api/kitchen-api.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { mount, resized } from "./till-table-order-screen.test-helpers.js";
import {
  current,
  currentGroup,
  fired,
  groups,
  now,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { openSentDetails } from "../../test/open-sent-row.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

type Kind = "held" | "fired" | "served";

const bill: PartyBill = {
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-4",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: 1,
  billName: null,
  status: "open",
  total: "21.00",
  outstanding: "21.00",
  hasPayments: false,
  receiptAvailable: false,
};
const servedAt = "2026-09-28T20:05:00.000Z";

function steakRow(id: string, lineNo: number, kind: Kind): CurrentOrderRow {
  const held = kind === "held";
  return row(id, "Steak", "1.000", {
    lineNo,
    netAmount: "10.50",
    released: !held,
    firedAt: held ? null : fired,
    kitchen: { stationId: "grill", movable: true, state: "queued", firedAt: held ? null : fired },
    ...(kind === "served" ? { servedQuantity: "1.000", servedAt } : {}),
    extras: [
      {
        lineId: `${id}-lime`,
        name: "Lime",
        quantity: "2.000",
        netAmount: "1.00",
        unitPriceGross: "0.50",
        priceQuantity: "1.000",
      },
    ],
  });
}

function steakLines(id: string, lineNo: number, kind: Kind): TabLine[] {
  const held = kind === "held";
  const dish: TabLine = {
    changesAfterSending: "held-or-waiting",
    id,
    name: "Steak",
    lineNo,
    groupId: held ? "g3" : "g1",
    productId: "steak",
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "9.50",
    servedAt: kind === "served" ? servedAt : null,
    courseId: null,
    sentAt: held ? null : fired,
    firedAt: held ? null : fired,
    state: "queued",
    note: null,
    listId: null,
    menuItemId: "offer-steak",
    parentProductId: null,
    stationId: "grill",
    movable: true,
    portion: true,
  };
  const lime: TabLine = {
    ...dish,
    portion: false,
    id: `${id}-lime`,
    name: "Lime",
    lineNo: lineNo + 10,
    parentLineNo: lineNo,
    productId: "lime",
    menuItemId: null,
    quantity: "2.000",
    unitPriceGross: "0.50",
  };
  return [dish, lime];
}

/** `count` identical one-unit steaks (two unless said), each with two limes, shown as one
 * "count Steak" row, with that row's sheet open. */
async function openGrouped(kind: Kind, over: Partial<TillTableOrderScreen> = {}, count = 2) {
  const numbers = Array.from({ length: count }, (_, index) => count - index);
  const rows = numbers.map((lineNo) => steakRow(`s-${lineNo}`, lineNo, kind));
  const orders = current({
    reminder: null,
    groups: [
      currentGroup(kind === "held" ? "g3" : "g1", 3, kind === "held" ? "held" : "fired", rows),
    ],
    ungrouped: [],
  });
  const { el } = await mount({
    currentOrders: orders,
    groups,
    now,
    bills: [bill],
    lines: numbers.flatMap((lineNo) => steakLines(`s-${lineNo}`, lineNo, kind)),
    ...over,
  });
  el.style.width = "1280px";
  await resized(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  const shown = panel.shadowRoot!.querySelector<HTMLElement>(`[data-${kind}-line="s-1"]`)!;
  expect(shown.querySelector(".row-qty")!.textContent!.trim()).toBe(String(count));
  expect(shown.querySelector(".row-name")!.textContent!.trim()).toBe("Steak");
  expect(shown.querySelector(".row-more")!.textContent!.trim()).toMatch(/^Lime ×2/);
  await openSentDetails(panel, "s-1");
  await el.updateComplete;
  return el;
}

const q = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
function capture(el: TillTableOrderScreen, type: string) {
  const events: unknown[] = [];
  el.addEventListener(type, (event) => events.push((event as CustomEvent).detail));
  return events;
}
async function openMore(el: TillTableOrderScreen) {
  const more = q(el, "[data-sent-line-dialog] wt-row-actions") as WtRowActions;
  await more.updateComplete;
  await userEvent.click(more.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
}

it("A803 portion grouping: the sheet of a grouped row shows the group's count and amounts", async () => {
  const el = await openGrouped("held");
  const sheet = q(el, "[data-sent-line-dialog]");
  expect(text(sheet.querySelector(".move-dish")!)).toBe("Steak ×2");
  expect(text(sheet.querySelector("[data-sent-line-amount]")!)).toBe("€19.00");
  const cells = (row: Element) => [...row.children].map(text);
  expect(cells(sheet.querySelector('[data-sent-extra="s-1-lime"]')!)).toEqual(["Lime ×2", "€2.00"]);
  expect(cells([...sheet.querySelectorAll(".total-row")].at(-1)!)).toEqual(["Total", "€21.00"]);
});

it("A803 portion grouping: Move station on a grouped row moves every member", async () => {
  const el = await openGrouped("held");
  const events = capture(el, "move-station");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-station]"));
  expect(events).toEqual([
    {
      workingOrderId: "wo-4",
      lineId: "s-1",
      lineIds: ["s-1", "s-2"],
      name: "Steak",
      stationId: "grill",
    },
  ]);
});

it("Fire now on a grouped row names all three held portions", async () => {
  const el = await openGrouped("held", {}, 3);
  const events = capture(el, "fire-held-line");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-fire]"));
  expect(events).toEqual([{ lineId: "s-1", lineIds: ["s-1", "s-2", "s-3"] }]);
});

it("A803 portion grouping: Cancel… on a grouped row names every member", async () => {
  const el = await openGrouped("fired", {}, 3);
  const events = capture(el, "cancel-item");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-void]"));
  expect(events).toEqual([{ lineId: "s-1", lineIds: ["s-1", "s-2", "s-3"] }]);
});

it("A803 portion grouping: Discount… on a grouped row offers the row's total, a count up to 3 and its extras as one", async () => {
  const el = await openGrouped("fired", {}, 3);
  const events = capture(el, "adjust");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-comp]"));
  expect(events).toEqual([
    {
      kind: "comp",
      target: expect.objectContaining({
        lineId: "s-1",
        lineIds: ["s-1", "s-2", "s-3"],
        quantity: "3",
        total: "31.50",
        unitTotal: "10.50",
        extras: [
          expect.objectContaining({
            lineId: "s-1-lime",
            lineIds: ["s-1-lime", "s-2-lime", "s-3-lime"],
            quantity: "6",
            total: "3.00",
            extra: true,
          }),
        ],
      }),
    },
  ]);
});

it.each(["void", "comp"] as const)(
  "A803 portion grouping: %s on a single row still names one line",
  async (action) => {
    const el = await openGrouped("fired", {}, 1);
    const events = capture(el, action === "void" ? "cancel-item" : "adjust");
    await openMore(el);
    await userEvent.click(q(el, `[data-sent-line-${action}]`));
    expect(events).toHaveLength(1);
    const detail = events[0] as { lineIds?: unknown; target?: { lineIds?: unknown } };
    expect(detail).toMatchObject(
      action === "void" ? { lineId: "s-1" } : { target: { lineId: "s-1", quantity: "1" } },
    );
    expect(action === "void" ? detail.lineIds : detail.target!.lineIds).toBeUndefined();
  },
);

it("A803 portion grouping: two identical unbound one-unit lines show as two rows and act one at a time, as today", async () => {
  const rows = [2, 1].map((lineNo) => steakRow(`s-${lineNo}`, lineNo, "fired"));
  const { el } = await mount({
    currentOrders: current({
      reminder: null,
      groups: [currentGroup("g1", 3, "fired", rows)],
      ungrouped: [],
    }),
    groups,
    now,
    bills: [bill],
    lines: [2, 1].flatMap((lineNo) =>
      steakLines(`s-${lineNo}`, lineNo, "fired").map((line) => ({ ...line, portion: false })),
    ),
  });
  el.style.width = "1280px";
  await resized(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  for (const name of ["sent", "fired"]) {
    const toggle = panel.shadowRoot!.querySelector<HTMLElement>(`[data-${name}-toggle]`);
    if (toggle?.getAttribute("aria-expanded") === "false") {
      await userEvent.click(toggle);
      await panel.updateComplete;
    }
  }
  expect(
    [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-fired-line]")].map(
      (node) => node.dataset.firedLine,
    ),
  ).toEqual(["s-1", "s-2"]);
  await openSentDetails(panel, "s-1");
  await el.updateComplete;
  const events = capture(el, "cancel-item");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-void]"));
  expect(events).toEqual([{ lineId: "s-1" }]);
});

it("A803 portion grouping: serving 2 of a grouped 3 sends the first two members, quantity 1 each", async () => {
  const el = await openGrouped("fired", {}, 3);
  const events = capture(el, "serve-lines");
  await userEvent.click(q(el, "[data-sent-line-serve]"));
  await el.updateComplete;
  const dialog = q(el, "[data-serve-dialog]");
  expect(dialog.hasAttribute("open")).toBe(true);
  expect(text(dialog.querySelector(".move-dish")!)).toBe("Steak ×3");
  expect(text(q(el, "[data-serve-count]"))).toBe("3");
  expect(q(el, "[data-serve-inc]").hasAttribute("disabled")).toBe(true);
  await userEvent.click(q(el, "[data-serve-dec]"));
  await el.updateComplete;
  expect(q(el, "[data-serve-inc]").hasAttribute("disabled")).toBe(false);
  await userEvent.click(q(el, "[data-serve-confirm]"));
  expect(events).toEqual([
    {
      items: [
        { lineId: "s-1", quantity: "1" },
        { lineId: "s-2", quantity: "1" },
      ],
    },
  ]);
});

it("A803 portion grouping: serving all of a grouped row sends every member", async () => {
  const el = await openGrouped("fired", {}, 3);
  const events = capture(el, "serve-lines");
  await userEvent.click(q(el, "[data-sent-line-serve]"));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-confirm]"));
  expect(events).toEqual([
    {
      items: [
        { lineId: "s-1", quantity: "1" },
        { lineId: "s-2", quantity: "1" },
        { lineId: "s-3", quantity: "1" },
      ],
    },
  ]);
});

it("A803 portion grouping: a grouped serve sends nothing once a member has gone", async () => {
  const el = await openGrouped("fired", {}, 3);
  const events = capture(el, "serve-lines");
  await userEvent.click(q(el, "[data-sent-line-serve]"));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-dec]"));
  const orders = structuredClone(el.currentOrders!);
  orders.groups[0]!.rows = orders.groups[0]!.rows.filter((each) => each.lineId !== "s-3");
  el.currentOrders = orders;
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-confirm]"));
  expect(events).toEqual([]);
});

it("A803 portion grouping: Undo served on a grouped row asks how many and takes back the first ones", async () => {
  const el = await openGrouped("served", {}, 3);
  const events = capture(el, "unserve-lines");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-unserve]"));
  await el.updateComplete;
  expect(text(q(el, "[data-serve-count]"))).toBe("3");
  expect(q(el, "[data-serve-dialog] .serve-so-far")).toBeNull();
  await userEvent.click(q(el, "[data-serve-dec]"));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-confirm]"));
  expect(events).toEqual([
    {
      items: [
        { lineId: "s-1", quantity: "1" },
        { lineId: "s-2", quantity: "1" },
      ],
    },
  ]);
});

it("A803 portion grouping: a served row whose portions became ready at different times keeps its window's actions", async () => {
  const rows = [2, 1].map((lineNo) => ({
    ...steakRow(`s-${lineNo}`, lineNo, "served"),
    readyAt: `2026-09-28T20:0${lineNo}:00.000Z`,
  }));
  const currentOrders = current({
    reminder: null,
    groups: [currentGroup("g1", 3, "fired", rows)],
    ungrouped: [],
  });
  const el = await openGrouped("served", { currentOrders });
  expect(text(q(el, "[data-sent-line-dialog] .move-dish"))).toBe("Steak ×2");
  const events = capture(el, "unserve-lines");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-unserve]"));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-confirm]"));
  expect(events).toEqual([
    {
      items: [
        { lineId: "s-1", quantity: "1" },
        { lineId: "s-2", quantity: "1" },
      ],
    },
  ]);
});

/** Three identical steaks drawn as one row, s-1 (and s-2 when `served` is 2) served and the rest
 * not, with its window open. */
async function openPartServed(over: Partial<TillTableOrderScreen> = {}, served = 1) {
  const kindOf = (lineNo: number): Kind => (lineNo <= served ? "served" : "fired");
  const numbers = [3, 2, 1];
  const orders = current({
    reminder: null,
    groups: [
      currentGroup(
        "g1",
        3,
        "fired",
        numbers.map((lineNo) => steakRow(`s-${lineNo}`, lineNo, kindOf(lineNo))),
      ),
    ],
    ungrouped: [],
  });
  const { el } = await mount({
    currentOrders: orders,
    groups,
    now,
    bills: [bill],
    lines: numbers.flatMap((lineNo) => steakLines(`s-${lineNo}`, lineNo, kindOf(lineNo))),
    ...over,
  });
  el.style.width = "1280px";
  await resized(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelectorAll("[data-sent-row]")).toHaveLength(1);
  await openSentDetails(panel, `s-${served + 1}`);
  await el.updateComplete;
  await panel.updateComplete;
  return el;
}

it("A803 portion grouping: a part-served row's window is headed with the row's count and price", async () => {
  const el = await openPartServed();
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  const rowPrice = text(panel.shadowRoot!.querySelector('[data-fired-line="s-2"] .row-price')!);
  const sheet = q(el, "[data-sent-line-dialog]");
  expect(text(sheet.querySelector(".move-dish")!)).toBe("Steak ×3");
  expect(text(sheet.querySelector("[data-sent-line-amount]")!)).toBe("€28.50");
  const cells = (row: Element) => [...row.children].map(text);
  expect(cells(sheet.querySelector('[data-sent-extra="s-2-lime"]')!)).toEqual(["Lime ×2", "€3.00"]);
  expect(cells([...sheet.querySelectorAll(".total-row")].at(-1)!)).toEqual(["Total", rowPrice]);
  expect(rowPrice).toBe("€31.50");
  expect(text(sheet.querySelector("[data-sent-line-served]")!)).toBe("1 of 3 served");
  cleanupWidgets();

  const served = await openGrouped("served", {}, 3);
  expect(text(q(served, "[data-sent-line-dialog] .move-dish"))).toBe("Steak ×3");
});

it("A803 portion grouping: a part-served row's Serve window is headed with the row's count", async () => {
  const el = await openPartServed();
  await userEvent.click(q(el, "[data-sent-line-serve]"));
  await el.updateComplete;
  expect(text(q(el, "[data-serve-dialog] .move-dish"))).toBe("Steak ×3");
  expect(text(q(el, "[data-serve-dialog] .serve-so-far"))).toBe("1 of 3 served");
  expect(text(q(el, "[data-serve-count]"))).toBe("2");
});

it("A803 portion grouping: a part-served row takes back only its served portion and serves only what is left", async () => {
  const el = await openPartServed();
  const undos = capture(el, "unserve-lines");
  const serves = capture(el, "serve-lines");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-unserve]"));
  expect(undos).toEqual([{ items: [{ lineId: "s-1", quantity: "1" }] }]);
  cleanupWidgets();

  const again = await openPartServed();
  const served = capture(again, "serve-lines");
  await userEvent.click(q(again, "[data-sent-line-serve]"));
  await again.updateComplete;
  expect(text(q(again, "[data-serve-count]"))).toBe("2");
  await userEvent.click(q(again, "[data-serve-confirm]"));
  expect(served).toEqual([
    {
      items: [
        { lineId: "s-2", quantity: "1" },
        { lineId: "s-3", quantity: "1" },
      ],
    },
  ]);
  expect(serves).toEqual([]);
});

it("A803 portion grouping: a part-served row's Not served sends nothing once its served portion is another dish", async () => {
  const el = await openPartServed();
  const undos = capture(el, "unserve-lines");
  await openMore(el);
  const unserve = q(el, "[data-sent-line-unserve]");
  const orders = structuredClone(el.currentOrders!);
  orders.groups[0]!.rows.find((each) => each.lineId === "s-1")!.note = "Rare";
  el.lines = el.lines.map((line) => (line.id === "s-1" ? { ...line, note: "Rare" } : line));
  el.currentOrders = orders;
  unserve.click();
  await el.updateComplete;
  expect(undos).toEqual([]);
  expect(q(el, "[data-sent-line-unserve]")).toBeNull();
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(true);
});

it.each(["open", "settled"] as const)(
  "A803 portion grouping: Cancel… on a part-served row of a %s bill names only the portions left",
  async (status) => {
    const el = await openPartServed({ bills: [{ ...bill, status }] });
    const events = capture(el, "cancel-item");
    await openMore(el);
    expect(q(el, "[data-sent-line-unserve]") === null).toBe(status === "settled");
    await userEvent.click(q(el, "[data-sent-line-void]"));
    expect(events).toEqual([{ lineId: "s-2", lineIds: ["s-2", "s-3"] }]);
  },
);

it("A803 portion grouping: a part-served row's window voids and comps its served portion by itself", async () => {
  const el = await openPartServed();
  const cancels = capture(el, "cancel-item");
  await openMore(el);
  expect(text(q(el, "[data-sent-line-void-served]"))).toBe("Cancel served…");
  await userEvent.click(q(el, "[data-sent-line-void-served]"));
  expect(cancels).toEqual([{ lineId: "s-1" }]);
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
  cleanupWidgets();

  const again = await openPartServed();
  const comps = capture(again, "adjust");
  await openMore(again);
  expect(text(q(again, "[data-sent-line-comp-served]"))).toBe("Discount served…");
  await userEvent.click(q(again, "[data-sent-line-comp-served]"));
  expect(comps).toEqual([
    {
      kind: "comp",
      target: expect.objectContaining({ lineId: "s-1", quantity: "1", total: "10.50" }),
    },
  ]);
  expect((comps[0] as { target: object }).target).not.toHaveProperty("lineIds");
});

it("A803 portion grouping: two served portions of a part-served row are voided and comped together", async () => {
  const el = await openPartServed({}, 2);
  const cancels = capture(el, "cancel-item");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-void-served]"));
  expect(cancels).toEqual([{ lineId: "s-1", lineIds: ["s-1", "s-2"] }]);
  cleanupWidgets();

  const again = await openPartServed({}, 2);
  const comps = capture(again, "adjust");
  await openMore(again);
  await userEvent.click(q(again, "[data-sent-line-comp-served]"));
  expect(comps).toEqual([
    {
      kind: "comp",
      target: expect.objectContaining({ lineIds: ["s-1", "s-2"], quantity: "2", total: "21.00" }),
    },
  ]);
});

it("A803 portion grouping: a paid part-served row offers no Cancel… or Discount… of its served portion", async () => {
  const el = await openPartServed({ bills: [{ ...bill, status: "settled" }] });
  await openMore(el);
  expect(q(el, "[data-sent-line-void]")).not.toBeNull();
  expect(q(el, "[data-sent-line-void-served]")).toBeNull();
  expect(q(el, "[data-sent-line-comp-served]")).toBeNull();
});

it.each(["paid", "another dish"] as const)(
  "A803 portion grouping: a retained served Cancel… or Discount… sends nothing once %s",
  async (change) => {
    for (const action of ["void", "comp"] as const) {
      const el = await openPartServed();
      const events = capture(el, action === "void" ? "cancel-item" : "adjust");
      await openMore(el);
      const button = q(el, `[data-sent-line-${action}-served]`);
      expect(button).not.toBeNull();
      const orders = structuredClone(el.currentOrders!);
      if (change === "paid") {
        for (const each of orders.groups[0]!.rows) each.billStatus = "settled";
        el.bills = [{ ...bill, status: "settled" }];
      } else {
        orders.groups[0]!.rows.find((each) => each.lineId === "s-1")!.note = "Rare";
        el.lines = el.lines.map((line) => (line.id === "s-1" ? { ...line, note: "Rare" } : line));
      }
      el.currentOrders = orders;
      button.click();
      await el.updateComplete;
      expect(events, action).toEqual([]);
      cleanupWidgets();
    }
  },
);

it("A803 portion grouping: a grouped sheet sends nothing once its members stop matching", async () => {
  const el = await openGrouped("fired");
  const events = capture(el, "serve-lines");
  const serve = q(el, "[data-sent-line-serve]");
  const orders = structuredClone(el.currentOrders!);
  orders.groups[0]!.rows.find((each) => each.lineId === "s-2")!.note = "Rare";
  el.lines = el.lines.map((line) => (line.id === "s-2" ? { ...line, note: "Rare" } : line));
  el.currentOrders = orders;
  serve.click();
  await el.updateComplete;
  expect(events).toEqual([]);
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
});

it("A803 portion grouping: a grouped sheet sends nothing once one of its members is gone", async () => {
  const el = await openGrouped("fired");
  const events = capture(el, "serve-lines");
  const serve = q(el, "[data-sent-line-serve]");
  const orders = structuredClone(el.currentOrders!);
  orders.groups[0]!.rows = orders.groups[0]!.rows.filter((each) => each.lineId !== "s-2");
  el.lines = el.lines.filter((line) => line.id !== "s-2" && line.id !== "s-2-lime");
  el.currentOrders = orders;
  serve.click();
  await el.updateComplete;
  expect(events).toEqual([]);
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
});

/** Opens the grouped row's how-many dialog for three portions, changes the Current orders read
 * with `change`, then confirms two. */
async function serveTwoAfter(
  kind: "fired" | "served",
  change: (rows: CurrentOrderRow[], el: TillTableOrderScreen) => void,
) {
  const el = await openGrouped(kind, {}, 3);
  const events = capture(el, kind === "served" ? "unserve-lines" : "serve-lines");
  if (kind === "served") {
    await openMore(el);
    await userEvent.click(q(el, "[data-sent-line-unserve]"));
  } else await userEvent.click(q(el, "[data-sent-line-serve]"));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-dec]"));
  const orders = structuredClone(el.currentOrders!);
  change(orders.groups[0]!.rows, el);
  el.currentOrders = orders;
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-confirm]"));
  return events;
}

it("A803 portion grouping: a grouped serve sends nothing once one of its portions is served elsewhere", async () => {
  for (const lineId of ["s-1", "s-3"]) {
    const events = await serveTwoAfter("fired", (rows) => {
      Object.assign(
        rows.find((each) => each.lineId === lineId)!,
        {
          servedQuantity: "1.000",
          servedAt,
        },
      );
    });
    expect(events).toEqual([]);
    cleanupWidgets();
  }
});

it("A803 portion grouping: a grouped Undo served sends nothing once the bill is closed", async () => {
  const events = await serveTwoAfter("served", (rows) => {
    for (const each of rows) each.billStatus = "settled";
  });
  expect(events).toEqual([]);
});

it("A803 portion grouping: Discount… on a grouped row cancelled with its charge kept offers only the whole row", async () => {
  const rows = [2, 1].map((lineNo) => ({
    ...steakRow(`s-${lineNo}`, lineNo, "fired"),
    cancelledQuantity: "1.000",
  }));
  const currentOrders = current({
    reminder: null,
    groups: [currentGroup("g1", 3, "fired", rows)],
    ungrouped: [],
  });
  const el = await openGrouped("served", { currentOrders });
  expect(text(q(el, "[data-sent-line-dialog]"))).toContain("Cancelled, charged");
  const events = capture(el, "adjust");
  await openMore(el);
  await userEvent.click(q(el, "[data-sent-line-comp]"));
  expect(events).toEqual([
    {
      kind: "comp",
      target: expect.objectContaining({
        lineIds: ["s-1", "s-2"],
        quantity: "2",
        total: "21.00",
        unitTotal: null,
      }),
    },
  ]);
  expect((events[0] as { target: object }).target).not.toHaveProperty("startCount");
});

/** In the sent rows, where the open row's More sheet is drawn. */
const inSheet = (el: TillTableOrderScreen, selector: string) =>
  el
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!
    .shadowRoot!.querySelector<HTMLElement>(`li[data-open] [data-sent-more] ${selector}`);
const sheetOpen = (el: TillTableOrderScreen) =>
  el
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!
    .shadowRoot!.querySelector<WtRowActions>("li[data-open] [data-sent-more]")!
    .shadowRoot!.querySelector("[popover]")!
    .matches(":popover-open");
const parts = (el: TillTableOrderScreen) =>
  [
    ...el
      .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!
      .shadowRoot!.querySelectorAll<WtAnswerRow>("li[data-open] [data-sent-part]"),
  ].map((part) => [part.dataset.sentPart, part.label, part.tone]);

it.each([
  ["void", "served", "cancel-item", [{ lineId: "s-1" }]],
  ["void", "unserved", "cancel-item", [{ lineId: "s-2", lineIds: ["s-2", "s-3"] }]],
  [
    "comp",
    "served",
    "adjust",
    [{ kind: "comp", target: expect.objectContaining({ lineId: "s-1", quantity: "1" }) }],
  ],
  [
    "comp",
    "unserved",
    "adjust",
    [
      {
        kind: "comp",
        target: expect.objectContaining({ lineIds: ["s-2", "s-3"], quantity: "2" }),
      },
    ],
  ],
] as const)(
  "on a part-served row, %s… asks which part in the same sheet, and its %s part sends that part",
  async (action, part, type, sent) => {
    const el = await openPartServed();
    const events = capture(el, type);
    const choice = inSheet(el, `[data-sent-line-${action}]`)!;
    expect(choice).not.toBeNull();
    expect(inSheet(el, `[data-sent-line-${action}-served]`)).toBeNull();
    await userEvent.click(choice);
    await el.updateComplete;
    await expect
      .poll(() => parts(el))
      .toEqual([
        ["unserved", "2 not served yet", action === "void" ? "danger" : ""],
        ["served", "1 served", action === "void" ? "danger" : ""],
      ]);
    expect(sheetOpen(el)).toBe(true);
    expect(events).toEqual([]);
    expect(inSheet(el, "[data-sent-action]")).toBeNull();
    const first = inSheet(el, '[data-sent-part="unserved"]')!;
    await expect.poll(() => first.matches(":focus-within")).toBe(true);
    await userEvent.click(inSheet(el, `[data-sent-part="${part}"]`)!);
    await el.updateComplete;
    expect(events).toEqual(sent);
    expect(sheetOpen(el)).toBe(false);
  },
);

it("the which-part step says its counts in Spanish, one served portion in the singular", async () => {
  setLocale("es");
  const el = await openPartServed();
  await userEvent.click(inSheet(el, "[data-sent-line-void]")!);
  await expect
    .poll(() => parts(el).map(([, label]) => label))
    .toEqual([es["table.part_unserved"].replace("{n}", "2"), es["table.part_served_one"]]);
  cleanupWidgets();

  const two = await openPartServed({}, 2);
  await userEvent.click(inSheet(two, "[data-sent-line-comp]")!);
  await expect
    .poll(() => parts(two).map(([, label]) => label))
    .toEqual([
      es["table.part_unserved"].replace("{n}", "1"),
      es["table.part_served"].replace("{n}", "2"),
    ]);
});

it("a part-served row whose served part may not be cancelled cancels the rest without asking", async () => {
  const el = await openPartServed({ bills: [{ ...bill, status: "settled" }] });
  const events = capture(el, "cancel-item");
  await userEvent.click(inSheet(el, "[data-sent-line-void]")!);
  await el.updateComplete;
  expect(parts(el)).toEqual([]);
  expect(events).toEqual([{ lineId: "s-2", lineIds: ["s-2", "s-3"] }]);
});

it("a retained which-part answer sends nothing once the sheet has closed", async () => {
  const el = await openPartServed();
  const events = capture(el, "cancel-item");
  await userEvent.click(inSheet(el, "[data-sent-line-void]")!);
  await expect.poll(() => parts(el)).toHaveLength(2);
  const served = inSheet(el, '[data-sent-part="served"]')!;
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => sheetOpen(el)).toBe(false);
  await new Promise((resolve) => setTimeout(resolve));
  served.click();
  await el.updateComplete;
  expect(events).toEqual([]);
});
