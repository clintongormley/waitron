import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { countButton, countShown } from "../widgets/count-row.test-helpers.js";
import { actionSheetPart, endSlide, frames, slidIn } from "@waitron/ui/src/test-helpers.js";
import { layerLeaving } from "@waitron/ui/src/leaving-layer.js";
import type { WtAnswerRow, WtRowActions } from "@waitron/ui";
import type { PartyBill } from "../api/floor-api.js";
import type { CurrentOrderRow, TabLine } from "../api/kitchen-api.js";
import { en, es } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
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
import {
  openedSentRowPrice,
  openSentDetails,
  sentFacts,
  undoServedCount,
} from "../../test/open-sent-row.js";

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
        perDish: 2,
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
    customerName: "Customer name",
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
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  const shown = panel.shadowRoot!.querySelector<HTMLElement>(`[data-${kind}-line="s-1"]`)!;
  expect(shown.querySelector(".row-name")!.textContent!.trim()).toBe(
    count === 1 ? "Steak" : `Steak\u00a0×\u00a0${count}`,
  );
  expect(shown.querySelector(".row-more")!.textContent!.trim()).toMatch(/^Lime\u00a0×\u00a02/);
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
/** In the sent rows, where the open row's ⋮ sheet is drawn. */
const s = (el: TillTableOrderScreen, selector: string) =>
  el
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!
    .shadowRoot!.querySelector<HTMLElement>(selector)!;
const facts = (el: TillTableOrderScreen) =>
  sentFacts(el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!);
/** Taps `action`'s Cancel… or Discount… in the open row's ⋮ sheet and then its served part. */
async function servedPart(el: TillTableOrderScreen, action: "void" | "comp") {
  await userEvent.click(s(el, `[data-sent-line-${action}]`));
  await el.updateComplete;
  await expect.poll(() => s(el, '[data-sent-part="served"]')).not.toBeNull();
  await userEvent.click(s(el, '[data-sent-part="served"]'));
  await el.updateComplete;
}
/** The open row's ⋮ sheet, holding the dish's actions, is open. */
async function openMore(el: TillTableOrderScreen) {
  const more = s(el, "li[data-open] [data-sent-more]") as WtRowActions;
  await more.updateComplete;
  expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
}

it("A803 portion grouping: the sheet of a grouped row shows the group's count and amounts", async () => {
  const el = await openGrouped("held");
  const sheet = facts(el);
  expect(sheet.getAttribute("heading")).toBe("Steak");
  expect(sheet.querySelector("wt-stepper")!.value).toBe(2);
  expect(text(sheet)).toContain("Lime × 2");
  expect(openedSentRowPrice(sheet)).toBe("€21.00");
  expect(sheet.subtitle).toContain("€10.50 each");
});

it.each([1, 2])("names both senders when steak %i of a folded pair is online", async (guest) => {
  const rows = [2, 1].map((n) => ({
    ...steakRow(`s-${n}`, n, "held"),
    ...(n === guest ? { online: true as const } : { takenBy: "David" }),
  }));
  const el = await openGrouped("held", {
    currentOrders: current({ groups: [currentGroup("g3", 3, "held", rows)], ungrouped: [] }),
  });
  expect(facts(el).subtitle).toContain("Taken by David · Online");
});

it("shows each dish’s extras and the shared options and note on a folded sent row", async () => {
  const steak = { ...steakRow("s-1", 1, "held"), note: "No salt" };
  const [dish, lime] = steakLines("s-1", 1, "held");
  const el = await openGrouped("held", {
    currentOrders: current({
      groups: [
        currentGroup("g3", 3, "held", [
          {
            ...steak,
            quantity: "2.000",
            netAmount: "21.00",
            extras: [{ ...steak.extras[0]!, quantity: "4.000", netAmount: "2.00" }],
          },
        ]),
      ],
      ungrouped: [],
    }),
    lines: [
      {
        ...dish!,
        quantity: "2.000",
        optionSnapshots: [
          {
            listName: { en: "Size" },
            listCustomerName: { en: "Customer size" },
            listKitchenName: "Kitchen size",
            labelName: { en: "Medium" },
            labelCustomerName: { en: "Customer medium" },
            labelKitchenName: "Kitchen medium",
          },
        ],
      },
      { ...lime!, quantity: "4.000" },
    ],
  });
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  const sheet = facts(el);
  expect(text(sheet)).toContain("Lime × 2");
  expect(openedSentRowPrice(sheet)).toBe("€21.00");
  const summary = panel.shadowRoot!.querySelector<HTMLElement>('[data-held-line="s-1"] .row-more')!;
  expect(text(summary)).toBe("Lime × 2 · Medium · No salt");
  summary.style.inlineSize = "max-content";
  const walker = document.createTreeWalker(summary, NodeFilter.SHOW_TEXT);
  let note = walker.nextNode();
  while (note !== null && !note.textContent?.endsWith("No salt")) note = walker.nextNode();
  expect(note).not.toBeNull();
  const end = note!.textContent!.length;
  const range = document.createRange();
  range.setStart(summary, 0);
  range.setEnd(note!, end - " salt".length);
  summary.style.inlineSize = `${range.getBoundingClientRect().width + 1}px`;
  range.setStart(note!, end - "No salt".length);
  range.setEnd(note!, end);
  expect.soft(range.getClientRects().length, "No salt stays on one line").toBe(1);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => sheetOpen(el)).toBe(false);
  await userEvent.click(s(el, "[data-sent-unfold]"));
  await panel.updateComplete;
  const portions = [...panel.shadowRoot!.querySelectorAll("[data-sent-portion] .row-more")];
  expect(portions.map((portion) => text(portion))).toEqual([
    `Lime × 2 · Medium · ${t("table.group_held")}`,
    `Lime × 2 · Medium · ${t("table.group_held")}`,
  ]);
});

it("A803 portion grouping: Move station on a grouped row moves every member", async () => {
  const el = await openGrouped("held");
  const events = capture(el, "move-station");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-station]"));
  expect(events).toEqual([
    {
      workingOrderId: "wo-4",
      lineId: "s-1",
      lineIds: ["s-1", "s-2"],
      name: "Steak",
      stationId: "grill",
      asked: expect.any(Function),
      settled: expect.any(Function),
    },
  ]);
});

it("Fire on the course heading sends the selected group", async () => {
  const el = await openGrouped(
    "held",
    {
      groups: groups.map((group) => (group.id === "g3" ? { ...group, summary: "3 Steak" } : group)),
    },
    3,
  );
  const events = capture(el, "fire-group");
  expect(s(el, "[data-sent-line-fire]")).toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => sheetOpen(el)).toBe(false);
  await userEvent.click(s(el, '[data-group-fire="g3"]'));
  expect(q(el, "[data-fire-summary]").textContent).toContain("3 Steak");
  await userEvent.click(q(el, "[data-fire-confirm]"));
  expect(events).toEqual([{ groupId: "g3" }]);
});

it("A803 portion grouping: Cancel… on a grouped row names every member", async () => {
  const el = await openGrouped("fired", {}, 3);
  const events = capture(el, "cancel-item");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-void]"));
  expect(events).toEqual([
    {
      lineId: "s-1",
      lineIds: ["s-1", "s-2", "s-3"],
      amountsKnown: true,
    },
  ]);
});

it("A803 portion grouping: Discount… on a grouped row offers the row's total, a count up to 3 and its extras as one", async () => {
  const el = await openGrouped("fired", {}, 3);
  const events = capture(el, "adjust");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-comp]"));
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
      sentLineId: "s-1",
    },
  ]);
});

it.each(["void", "comp"] as const)(
  "A803 portion grouping: %s on a single row still names one line",
  async (action) => {
    const el = await openGrouped("fired", {}, 1);
    const events = capture(el, action === "void" ? "cancel-item" : "adjust");
    await openMore(el);
    await userEvent.click(s(el, `[data-sent-line-${action}]`));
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
  await resizeTestWindow(1280);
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
  await userEvent.click(s(el, "[data-sent-line-void]"));
  expect(events).toEqual([{ lineId: "s-1", amountsKnown: true }]);
});

it("A803 portion grouping: Undo served on a grouped row asks how many and takes back the first ones", async () => {
  const el = await openGrouped("served", {}, 3);
  const events = capture(el, "unserve-lines");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-unserve]"));
  await el.updateComplete;
  const count = undoServedCount(el);
  expect(countShown(count)).toBe("3");
  expect(text(q(el, "[data-serve-dialog] .move-dish"))).toBe("Steak × 3");
  expect(q(el, "[data-serve-dialog] .serve-so-far")).toBeNull();
  await userEvent.click(countButton(count, -1));
  expect(countButton(count, 1).disabled).toBe(false);
  await userEvent.click(countButton(count, 1));
  expect(countShown(count)).toBe("3");
  expect(countButton(count, 1).disabled).toBe(true);
  await userEvent.click(countButton(count, -1));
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
  const sheet = facts(el);
  expect(sheet.getAttribute("heading")).toBe("Steak");
  expect(sheet.querySelector("wt-stepper")!.value).toBe(2);
  const events = capture(el, "unserve-lines");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-unserve]"));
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
async function openPartServed(
  over: Partial<TillTableOrderScreen> = {},
  served = 1,
  place: (el: TillTableOrderScreen) => void | Promise<void> = async (el) => {
    await resizeTestWindow(1280);
    el.style.width = "1280px";
  },
  note: string | null = null,
) {
  const kindOf = (lineNo: number): Kind => (lineNo <= served ? "served" : "fired");
  const numbers = [3, 2, 1];
  const orders = current({
    reminder: null,
    groups: [
      currentGroup(
        "g1",
        3,
        "fired",
        numbers.map((lineNo) => ({ ...steakRow(`s-${lineNo}`, lineNo, kindOf(lineNo)), note })),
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
  await place(el);
  await resized(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelectorAll("[data-sent-row]")).toHaveLength(2);
  await openSentDetails(panel, `s-${served + 1}`, "fired");
  await el.updateComplete;
  await panel.updateComplete;
  return el;
}

it("A803 portion grouping: a part-served row shows the remaining quantity and its price per dish", async () => {
  const el = await openPartServed();
  const sheet = facts(el);
  expect(sheet.getAttribute("heading")).toBe("Steak");
  expect(sheet.querySelector("wt-stepper")!.value).toBe(2);
  expect(text(sheet)).toContain("Lime × 2");
  expect(openedSentRowPrice(sheet)).toBe("€21.00");
  expect(sheet.subtitle).toContain("€10.50 each");
  expect(sheet.subtitle).toContain("1 of 3 served");
  await userEvent.click(s(el, "[data-sent-line-void]"));
  await expect.poll(() => s(el, '[data-sent-part="served"]')).not.toBeNull();
  expect(facts(el).getAttribute("caption")).toContain("by Luis");
  expect(text(facts(el))).toContain("1 of 3 served");
  expect(text(facts(el))).not.toContain("Sent ");
  cleanupWidgets();

  const served = await openGrouped("served", {}, 3);
  const servedFacts = facts(served);
  expect(servedFacts.getAttribute("heading")).toBe("Steak");
  expect(servedFacts.querySelector("wt-stepper")!.value).toBe(3);
});

it("a dish's sheet still says what it said while it slides away, then empties", async () => {
  const el = await openPartServed();
  const more = s(el, "li[data-open] [data-sent-more]") as WtRowActions;
  const popup = more.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const said = facts(el);
  const text = more.textContent;
  more.style.setProperty("--wt-duration-move", "9s");
  more.hide();
  await el.updateComplete;
  await frames(2);
  expect(popup.matches(":popover-open")).toBe(true);
  expect(facts(el)).toBe(said);
  expect(more.textContent).toBe(text);
  await endSlide(popup, actionSheetPart(popup));
  expect(s(el, "[data-sent-facts]")).toBeNull();
});

it("A803 portion grouping: a part-served row takes back only its served portion and serves only what is left", async () => {
  const el = await openPartServed();
  const undos = capture(el, "unserve-lines");
  const serves = capture(el, "serve-lines");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-unserve]"));
  expect(undos).toEqual([{ items: [{ lineId: "s-1", quantity: "1" }] }]);
  expect(serves).toEqual([]);
});

it("A803 portion grouping: a part-served row's Not served sends nothing once its served portion is another dish", async () => {
  const el = await openPartServed();
  const undos = capture(el, "unserve-lines");
  await openMore(el);
  const unserve = s(el, "[data-sent-line-unserve]");
  const orders = structuredClone(el.currentOrders!);
  orders.groups[0]!.rows.find((each) => each.lineId === "s-1")!.note = "Rare";
  el.lines = el.lines.map((line) => (line.id === "s-1" ? { ...line, note: "Rare" } : line));
  el.currentOrders = orders;
  unserve.click();
  await el.updateComplete;
  expect(undos).toEqual([]);
  await frames(2);
  (s(el, "li[data-open] [data-sent-more]") as WtRowActions).show();
  await el.updateComplete;
  await openMore(el);
  expect(s(el, "[data-sent-line-unserve]")).toBeNull();
  expect(s(el, "li[data-open] [data-sent-facts]")).not.toBeNull();
});

it.each(["open", "settled"] as const)(
  "A803 portion grouping: Cancel… on a part-served row of a %s bill names only the portions left",
  async (status) => {
    const el = await openPartServed({ bills: [{ ...bill, status }] });
    const events = capture(el, "cancel-item");
    await openMore(el);
    expect(s(el, "[data-sent-line-unserve]") === null).toBe(status === "settled");
    await userEvent.click(s(el, "[data-sent-line-void]"));
    if (status === "open") {
      await el.updateComplete;
      await userEvent.click(s(el, '[data-sent-part="unserved"]'));
    }
    expect(events).toEqual([
      {
        lineId: "s-2",
        lineIds: ["s-2", "s-3"],
        ...(status === "open" ? { amountsKnown: true } : {}),
      },
    ]);
  },
);

it("A803 portion grouping: a part-served row's window voids and comps its served portion by itself", async () => {
  const el = await openPartServed();
  const cancels = capture(el, "cancel-item");
  await openMore(el);
  await servedPart(el, "void");
  expect(cancels).toEqual([{ lineId: "s-1", amountsKnown: true }]);
  expect(s(el, "li[data-open] [data-sent-facts]")).toBeNull();
  cleanupWidgets();

  const again = await openPartServed();
  const comps = capture(again, "adjust");
  await openMore(again);
  await servedPart(again, "comp");
  expect(comps).toEqual([
    {
      kind: "comp",
      target: expect.objectContaining({ lineId: "s-1", quantity: "1", total: "10.50" }),
      sentLineId: "s-2",
    },
  ]);
  expect((comps[0] as { target: object }).target).not.toHaveProperty("lineIds");
});

it("A803 portion grouping: two served portions of a part-served row are voided and comped together", async () => {
  const el = await openPartServed({}, 2);
  const cancels = capture(el, "cancel-item");
  await openMore(el);
  await servedPart(el, "void");
  expect(cancels).toEqual([
    {
      lineId: "s-1",
      lineIds: ["s-1", "s-2"],
      amountsKnown: true,
    },
  ]);
  cleanupWidgets();

  const again = await openPartServed({}, 2);
  const comps = capture(again, "adjust");
  await openMore(again);
  await servedPart(again, "comp");
  expect(comps).toEqual([
    {
      kind: "comp",
      target: expect.objectContaining({ lineIds: ["s-1", "s-2"], quantity: "2", total: "21.00" }),
      sentLineId: "s-3",
    },
  ]);
});

it("A803 portion grouping: a paid part-served row offers no Cancel… or Discount… of its served portion", async () => {
  const el = await openPartServed({ bills: [{ ...bill, status: "settled" }] });
  await openMore(el);
  expect(s(el, "[data-sent-line-void]")).not.toBeNull();
  await userEvent.click(s(el, "[data-sent-line-void]"));
  await el.updateComplete;
  expect(s(el, "[data-sent-part]")).toBeNull();
});

it.each(["paid", "another dish"] as const)(
  "A803 portion grouping: a retained served Cancel… or Discount… sends nothing once %s",
  async (change) => {
    for (const action of ["void", "comp"] as const) {
      const el = await openPartServed();
      const events = capture(el, action === "void" ? "cancel-item" : "adjust");
      await openMore(el);
      await userEvent.click(s(el, `[data-sent-line-${action}]`));
      await el.updateComplete;
      await expect.poll(() => s(el, '[data-sent-part="served"]')).not.toBeNull();
      const button = s(el, '[data-sent-part="served"]');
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
  const el = await openGrouped("served");
  const events = capture(el, "unserve-lines");
  await openMore(el);
  const serve = s(el, "[data-sent-line-unserve]");
  const orders = structuredClone(el.currentOrders!);
  orders.groups[0]!.rows.find((each) => each.lineId === "s-2")!.note = "Rare";
  el.lines = el.lines.map((line) => (line.id === "s-2" ? { ...line, note: "Rare" } : line));
  el.currentOrders = orders;
  serve.click();
  await el.updateComplete;
  expect(events).toEqual([]);
  await expect.poll(() => s(el, "li[data-open] [data-sent-facts]")).toBeNull();
});

it("A803 portion grouping: a grouped sheet sends nothing once one of its members is gone", async () => {
  const el = await openGrouped("served");
  const events = capture(el, "unserve-lines");
  await openMore(el);
  const serve = s(el, "[data-sent-line-unserve]");
  const orders = structuredClone(el.currentOrders!);
  orders.groups[0]!.rows = orders.groups[0]!.rows.filter((each) => each.lineId !== "s-2");
  el.lines = el.lines.filter((line) => line.id !== "s-2" && line.id !== "s-2-lime");
  el.currentOrders = orders;
  serve.click();
  await el.updateComplete;
  expect(events).toEqual([]);
  await expect.poll(() => s(el, "li[data-open] [data-sent-facts]")).toBeNull();
});

/** Opens the grouped served row's Undo served how-many dialog for three portions, changes the
 * Current orders read with `change`, then confirms two. */
async function unserveTwoAfter(
  change: (rows: CurrentOrderRow[], el: TillTableOrderScreen) => void,
) {
  const el = await openGrouped("served", {}, 3);
  const events = capture(el, "unserve-lines");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-unserve]"));
  await el.updateComplete;
  await userEvent.click(countButton(undoServedCount(el), -1));
  const orders = structuredClone(el.currentOrders!);
  change(orders.groups[0]!.rows, el);
  el.currentOrders = orders;
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-confirm]"));
  return events;
}

it("A803 portion grouping: a grouped Undo served sends nothing once the bill is closed", async () => {
  const events = await unserveTwoAfter((rows) => {
    for (const each of rows) each.billStatus = "settled";
  });
  expect(events).toEqual([]);
});

it("A803 portion grouping: Discount… on a grouped row cancelled with its charge kept offers only the whole row", async () => {
  const rows = [2, 1].map((lineNo) => ({
    ...steakRow(`s-${lineNo}`, lineNo, "fired"),
    takenBy: "David",
    cancelledQuantity: "1.000",
  }));
  const currentOrders = current({
    reminder: null,
    groups: [currentGroup("g1", 3, "fired", rows)],
    ungrouped: [],
  });
  const el = await openGrouped("served", { currentOrders });
  expect(facts(el).subtitle).toContain("Cancelled, charged · Taken by David");
  expect(facts(el).subtitle).not.toContain("Luis");
  const events = capture(el, "adjust");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-comp]"));
  expect(events).toEqual([
    {
      kind: "comp",
      target: expect.objectContaining({
        lineIds: ["s-1", "s-2"],
        quantity: "2",
        total: "21.00",
        unitTotal: null,
      }),
      sentLineId: "s-1",
    },
  ]);
});

/** In the sent rows, where the open row's More sheet is drawn. */
const inSheet = (el: TillTableOrderScreen, selector: string) =>
  el
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!
    .shadowRoot!.querySelector<HTMLElement>(`li[data-open] [data-sent-more] ${selector}`);
const sheetOpen = (el: TillTableOrderScreen) => {
  const popup = el
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!
    .shadowRoot!.querySelector<WtRowActions>("li[data-open] [data-sent-more]")!
    .shadowRoot!.querySelector("[popover]")!;
  return popup.matches(":popover-open") && !layerLeaving(popup);
};
const parts = (el: TillTableOrderScreen) =>
  [
    ...el
      .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!
      .shadowRoot!.querySelectorAll<WtAnswerRow>("li[data-open] [data-sent-part]"),
  ].map((part) => [part.dataset.sentPart, part.label, part.tone]);

it.each([
  ["void", "served", "cancel-item", [{ lineId: "s-1", amountsKnown: true }]],
  [
    "void",
    "unserved",
    "cancel-item",
    [
      {
        lineId: "s-2",
        lineIds: ["s-2", "s-3"],
        amountsKnown: true,
      },
    ],
  ],
  [
    "comp",
    "served",
    "adjust",
    [
      {
        kind: "comp",
        target: expect.objectContaining({ lineId: "s-1", quantity: "1" }),
        sentLineId: "s-2",
      },
    ],
  ],
  [
    "comp",
    "unserved",
    "adjust",
    [
      {
        kind: "comp",
        target: expect.objectContaining({ lineIds: ["s-2", "s-3"], quantity: "2" }),
        sentLineId: "s-2",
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

it("the which-part step draws both answers across the dish sheet", async () => {
  const el = await openPartServed();
  const action = inSheet(el, "[data-sent-line-void]")!;
  const width = action.getBoundingClientRect().width;
  await userEvent.click(action);
  await expect.poll(() => inSheet(el, "[data-sent-part]")).not.toBeNull();
  expect(parts(el)).toHaveLength(2);
  for (const part of ["unserved", "served"]) {
    expect(inSheet(el, `[data-sent-part="${part}"]`)!.getBoundingClientRect().width).toBe(width);
  }
});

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

it.each(["en", "es"] as const)(
  "a part-served measured dish's sheet counts what is served with its unit (%s)",
  async (locale) => {
    setLocale(locale);
    const strings = locale === "en" ? en : es;
    const measured = { countsWholePortions: false, unitName: { en: "ml", es: "ml" } };
    const juice = row("j-1", "Juice", "250.000", {
      ...measured,
      servedQuantity: "100.000",
      kitchen: { stationId: "grill", movable: true, state: "queued", firedAt: fired },
    });
    const [line] = steakLines("j-1", 1, "fired");
    const { el } = await mount({
      currentOrders: current({
        reminder: null,
        groups: [currentGroup("g1", 3, "fired", [juice])],
        ungrouped: [],
      }),
      groups,
      now,
      bills: [bill],
      lines: [{ ...line!, ...measured, name: "Juice", quantity: "250.000", portion: false }],
    });
    await resized(el);
    const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await panel.updateComplete;
    await openSentDetails(panel, "j-1");
    expect(facts(el).subtitle).toContain(
      strings["table.row_served_of"].replace("{served}", "100 ml").replace("{quantity}", "250 ml"),
    );
  },
);

it("a part-served row whose served part may not be cancelled cancels the rest without asking", async () => {
  const el = await openPartServed({ bills: [{ ...bill, status: "settled" }] });
  const events = capture(el, "cancel-item");
  await userEvent.click(inSheet(el, "[data-sent-line-void]")!);
  await el.updateComplete;
  expect(parts(el)).toEqual([]);
  expect(events).toEqual([{ lineId: "s-2", lineIds: ["s-2", "s-3"] }]);
});

it.each(["void", "comp"] as const)(
  "the which-part step under %s… goes back to the dish's actions when the bill settles while it is open",
  async (action) => {
    const el = await openPartServed();
    const events = capture(el, action === "void" ? "cancel-item" : "adjust");
    await userEvent.click(inSheet(el, `[data-sent-line-${action}]`)!);
    await expect.poll(() => parts(el)).toHaveLength(2);
    const answer = inSheet(el, '[data-sent-part="unserved"]')!;
    await expect.poll(() => answer.matches(":focus-within")).toBe(true);
    el.bills = [{ ...bill, status: "settled" }];
    await el.updateComplete;
    await expect.poll(() => parts(el)).toEqual([]);
    expect(sheetOpen(el)).toBe(true);
    expect(events).toEqual([]);
    // Discount… is gone once the bill settles, so focus lands on the sheet's first action.
    const landing = inSheet(
      el,
      action === "void" ? "[data-sent-line-void]" : "[data-sent-action]:not([disabled])",
    )!;
    expect(landing).not.toBeNull();
    await expect.poll(() => landing.matches(":focus")).toBe(true);
    el.bills = [bill];
    await el.updateComplete;
    await el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!.updateComplete;
    expect(parts(el)).toEqual([]);
    expect(inSheet(el, `[data-sent-line-${action}]`)).not.toBeNull();
    el.bills = [{ ...bill, status: "settled" }];
    await el.updateComplete;
    if (action === "comp") {
      expect(inSheet(el, "[data-sent-line-comp]")).toBeNull();
      return;
    }
    await userEvent.click(inSheet(el, "[data-sent-line-void]")!);
    await el.updateComplete;
    expect(parts(el)).toEqual([]);
    expect(events).toEqual([{ lineId: "s-2", lineIds: ["s-2", "s-3"] }]);
  },
);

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

it.each([
  ["void", "table.void_line"],
  ["comp", "comp.title"],
] as const)(
  "the which-part step under %s… is headed by a Back to the dish's actions, first in tab order",
  async (action, words) => {
    const el = await openPartServed();
    await userEvent.click(inSheet(el, `[data-sent-line-${action}]`)!);
    await expect.poll(() => parts(el)).toHaveLength(2);
    const back = inSheet(el, "[data-sent-part-back]")!;
    expect(back).not.toBeNull();
    expect(back.localName).toBe("button");
    expect(back.textContent!.trim()).toBe(t(words));
    expect(back.querySelector("wt-icon")!.getAttribute("name")).toBe("chevron-left");
    const more = s(el, "li[data-open] [data-sent-more]");
    const controls = [...more.querySelectorAll("button:not([slot=opener]), wt-answer-row")];
    expect(controls[0]).toBe(back);
    const probe = el.parentElement!.appendChild(document.createElement("span"));
    probe.style.color = "var(--wt-color-primary-text)";
    const look = getComputedStyle(back);
    expect([
      look.color,
      look.fontSize,
      look.fontWeight,
      look.paddingTop,
      look.paddingInlineStart,
      look.paddingInlineEnd,
      look.paddingBottom,
      look.columnGap,
    ]).toEqual([getComputedStyle(probe).color, "15px", "600", "8px", "14px", "14px", "0px", "6px"]);
    probe.remove();
    for (const theme of ["light", "dark"] as const) {
      el.parentElement!.setAttribute("data-theme", theme);
      await expectNoA11yViolations(el.parentElement!);
    }
    await userEvent.click(back);
    await el.updateComplete;
    await expect.poll(() => parts(el)).toEqual([]);
    expect(sheetOpen(el)).toBe(true);
    expect(inSheet(el, "[data-sent-part-back]")).toBeNull();
    const choice = inSheet(el, `[data-sent-line-${action}]`)!;
    expect(choice).not.toBeNull();
    await expect.poll(() => choice.matches(":focus")).toBe(true);
  },
);

it("keeps the which-part step inside the order column at till width", async () => {
  await page.viewport(1280, 800);
  try {
    const note =
      "Cut the steak before serving and bring the lime, sauce and potatoes in separate bowls. Please bring the allergen list for the sauce and check that the potatoes are cooked without butter.";
    const el = await openPartServed(
      {},
      1,
      (screen) => {
        screen.style.height = "800px";
      },
      note,
    );
    const more = s(el, "li[data-open] [data-sent-more]");
    const sheet = actionSheetPart(more.shadowRoot!, "sheet");
    await slidIn(sheet);
    const column = q(el, "[data-draft-pane]").getBoundingClientRect();
    const first = sheet.getBoundingClientRect();
    expect(first.left).toBeGreaterThanOrEqual(column.left - 0.5);
    await userEvent.click(inSheet(el, "[data-sent-line-void]")!);
    await expect.poll(() => parts(el)).toHaveLength(2);
    const next = sheet.getBoundingClientRect();
    expect(next.bottom).toBeCloseTo(first.bottom, 0);
    expect(next.left).toBeCloseTo(first.left, 0);
    expect(next.right).toBeLessThanOrEqual(column.right + 0.5);
    expect(inSheet(el, '[data-sent-part="served"]')).toBeVisible();
  } finally {
    await page.viewport(1280, 900);
  }
});
