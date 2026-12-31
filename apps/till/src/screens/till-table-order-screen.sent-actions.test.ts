import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtDishFacts, WtMenuRow, WtRowActions, WtStepper } from "@waitron/ui";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { DraftStore } from "../state/draft-sync.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { setLocale } from "../i18n/t.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import {
  cleanupWidgets,
  menuOpen,
  panelBackButton,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import { flan, menuOf, mount, resized } from "./till-table-order-screen.test-helpers.js";
import {
  current,
  fired,
  groups,
  now,
  row as sentDish,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { openSentDetails, sentRowButton } from "../../test/open-sent-row.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

function bill(status: PartyBill["status"]): PartyBill {
  return {
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId: "wo-4",
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v1",
    label: null,
    billNumber: status === "abandoned" ? null : 1,
    billName: null,
    status,
    total: "10.00",
    outstanding: status === "open" ? "10.00" : "0.00",
    hasPayments: status !== "open",
    receiptAvailable: status === "settled",
  };
}
const q = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;
const panelOf = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
/** In the sent rows, where the open row's More sheet is drawn. */
const s = (el: TillTableOrderScreen, selector: string) =>
  panelOf(el).shadowRoot!.querySelector<HTMLElement>(selector)!;
const sheetOf = (el: TillTableOrderScreen) =>
  s(el, "li[data-open] [data-sent-more]") as WtRowActions;
const sheetIsOpen = (el: TillTableOrderScreen) => {
  const sheet = sheetOf(el);
  return sheet !== null && menuOpen(sheet);
};
const sheetSubtitle = (el: TillTableOrderScreen) =>
  s(el, "[data-sent-facts]").shadowRoot!.querySelector('[part="subtitle"]')?.textContent;
const sheetActions = (el: TillTableOrderScreen) =>
  panelOf(el).shadowRoot!.querySelectorAll("li[data-open] [data-sent-more] [data-sent-action]");
/** Closes the open row's More sheet, as a tap on the veiled page does, and waits for its toggle. */
async function closeSheet(el: TillTableOrderScreen) {
  sheetOf(el).hide();
  await new Promise((resolve) => setTimeout(resolve));
  await el.updateComplete;
  await panelOf(el).updateComplete;
  expect(sheetIsOpen(el)).toBe(false);
}
function capture(el: TillTableOrderScreen, type: string) {
  const events: CustomEvent[] = [];
  el.addEventListener(type, (event) => events.push(event as CustomEvent));
  return events;
}
async function openLine(
  kind: "held" | "fired" | "served",
  over: Partial<TillTableOrderScreen> = {},
) {
  const { el } = await mount({ currentOrders: current(), groups, now, ...over });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  await (kind === "held"
    ? openSentDetails(panel, "l-flan")
    : openSentDetails(panel, "l-croq", kind));
  await el.updateComplete;
  await panel.updateComplete;
  return el;
}
/** The open row's More sheet, holding the dish's actions, is open. */
async function openMore(el: TillTableOrderScreen) {
  const more = sheetOf(el);
  expect(more).not.toBeNull();
  await more.updateComplete;
  expect(sheetIsOpen(el)).toBe(true);
  return more;
}

it("opens a fired dish's sheet directly from its row without unfolding its portions", async () => {
  const { el } = await mount({ currentOrders: current(), groups, now });
  const panel = panelOf(el);
  await panel.updateComplete;
  const row = sentRowButton(panel, "l-croq", "fired");
  await userEvent.click(row);
  await el.updateComplete;
  await panel.updateComplete;
  expect(sheetIsOpen(el)).toBe(true);
  expect(sheetOf(el).contains(row)).toBe(true);
  expect(panel.renderRoot.querySelector("[data-sent-portion]")).toBeNull();
  const serve = sheetOf(el).querySelector("[data-sent-serve]")!;
  const facts = sheetOf(el).querySelector("wt-dish-facts")!;
  expect(facts.compareDocumentPosition(serve) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("a mouse hold and release open the fired dish sheet with its actions", async () => {
  const { el } = await mount({ currentOrders: current(), groups, now });
  const panel = panelOf(el);
  await panel.updateComplete;
  await userEvent.click(sentRowButton(panel, "l-croq", "fired"), { delay: 600 });
  await expect.poll(() => sheetIsOpen(el)).toBe(true);
  await expect.poll(() => sheetOf(el).querySelector("[data-sent-line-void]")).not.toBeNull();
  expect(sheetOf(el).querySelector("wt-dish-facts")).toBeVisible();
  expect(sheetOf(el).querySelector("[data-sent-serve=one]")).toBeVisible();
});

it("shows a fired dish’s unit price, send time and order taker together under its name", async () => {
  const orders = current();
  orders.groups[0]!.sentAt = new Date(2026, 8, 28, 15, 19).toISOString();
  const firedAt = new Date(2026, 8, 28, 15, 21).toISOString();
  orders.groups[0]!.rows = [
    sentDish("l-pasta", "Pasta", "2", {
      takenBy: "David",
      firedAt,
      kitchen: { stationId: null, movable: false, state: "queued", firedAt },
    }),
  ];
  const { el } = await mount({ currentOrders: orders, groups, now });
  const panel = panelOf(el);
  await panel.updateComplete;
  await userEvent.click(sentRowButton(panel, "l-pasta", "fired"));
  await el.updateComplete;
  await panel.updateComplete;
  const facts = sheetOf(el).querySelector<WtDishFacts>("wt-dish-facts")!;
  await facts.updateComplete;
  expect(facts.renderRoot.querySelector('[part="title"]')?.textContent).toBe("Pasta");
  expect(facts.renderRoot.querySelector('[part="caption"]')).toBeNull();
  expect(facts.renderRoot.querySelector('[part="subtitle"]')?.textContent).toContain(
    "€2.00 each · Sent 15:19 · Taken by David",
  );
  expect(facts.renderRoot.querySelector('[part="price"]')).toBeNull();
});

it("marks every follow-up action with a chevron and no ellipsis", async () => {
  const el = await openLine("held", { lines: [heldLine()], bills: [bill("open")] });
  const actions = (await openMore(el)).querySelectorAll<WtMenuRow>(
    "[data-sent-action] wt-menu-row",
  );
  expect([...actions].map(({ label }) => label)).toContain("Cancel dish");
  expect([...actions].every(({ label, chevron }) => !label.endsWith("…") && chevron)).toBe(true);
});

it("opens a served dish’s recorded options and lets staff return to its actions", async () => {
  const orders = structuredClone(current());
  orders.groups[0]!.rows[0]!.note = "No salt";
  const el = await openLine("served", { currentOrders: orders });
  const rows = [
    ...(await openMore(el)).querySelectorAll<WtMenuRow>("[data-sent-action] wt-menu-row"),
  ];
  expect(rows[0]?.label).toBe("Options");
  await userEvent.click(rows[0]!.closest("button")!);
  expect(sheetOf(el).querySelector("wt-dish-facts")?.textContent).toContain("No salt");
  expect(sheetOf(el).querySelector("[data-sent-line-unserve]")).toBeNull();
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
  await userEvent.click(s(el, "[data-sent-options-back]"));
  expect(s(el, "[data-sent-line-unserve]")).toBeVisible();
});

it("shows recorded Options above Undo served for a partly served dish", async () => {
  const orders = structuredClone(current());
  orders.groups[0]!.rows[0]!.note = "No salt";
  const el = await openLine("fired", { currentOrders: orders });
  const rows = [
    ...(await openMore(el)).querySelectorAll<WtMenuRow>("[data-sent-action] wt-menu-row"),
  ];
  expect(rows.slice(0, 2).map(({ label }) => label)).toEqual(["Options", "Undo served"]);
  await userEvent.click(rows[0]!.closest("button")!);
  expect(sheetOf(el).querySelector("wt-dish-facts")?.textContent).toContain("No salt");
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
  await userEvent.click(s(el, "[data-sent-options-back]"));
  expect(s(el, "[data-sent-line-unserve]")).toBeVisible();
});

it("leaves out a station move when the dish has been served", async () => {
  const orders = structuredClone(current());
  orders.groups[0]!.rows = [
    sentDish("l-croq", "Croquetas", "2", {
      servedQuantity: "2",
      kitchen: { stationId: "cold", movable: true, state: "queued", firedAt: null },
    }),
  ];
  const el = await openLine("served", { currentOrders: orders });
  expect(sheetIsOpen(el)).toBe(true);
  expect(s(el, "[data-sent-line-station]")).toBeNull();
});

it("the held group keeps Fire while the dish sheet has no Fire now row", async () => {
  const el = await openLine("held", { currentOrders: current({ reminder: null }) });
  expect(s(el, "[data-sent-line-fire]")).toBeNull();
  expect(panelOf(el).shadowRoot!.querySelector('[data-group-fire="g3"]')).not.toBeNull();
});

it("Not served is usable through the native More menu with the exact partial quantity", async () => {
  const el = await openLine("served", { bills: [bill("open")] });
  const events = capture(el, "unserve-lines");
  await openMore(el);
  const undo = s(el, "[data-sent-line-unserve]");
  expect(undo.matches('wt-button[variant="secondary"]')).toBe(true);
  expect(undo.textContent?.trim()).toBe("Served · Undo");
  expect(undo.querySelector('wt-icon[name="choice-check"]')).not.toBeNull();
  await userEvent.click(undo);
  await el.updateComplete;
  const quantity = page.getByRole("group", { name: "How many", exact: true });
  await expect
    .poll(() => quantity.query(), {
      timeout: 1000,
      message: "the quantity group has an accessible name",
    })
    .not.toBeNull();
  await expect.element(quantity.getByText("2", { exact: true })).toBeVisible();
  const decrease = quantity.getByRole("button", { name: "Decrease How many", exact: true });
  const increase = quantity.getByRole("button", { name: "Increase How many", exact: true });
  await expect.element(increase).toBeDisabled();
  await decrease.click();
  await expect.element(decrease).toBeDisabled();
  await el.updateComplete;
  await userEvent.click(q(el, "[data-serve-confirm]"));
  expect(events.map((event) => event.detail)).toEqual([
    { items: [{ lineId: "l-croq", quantity: "1" }] },
  ]);
});

it.each(["placed", "settled"] as const)(
  "a newer %s bill hides Not served while the service read still says open",
  async (status) => {
    const el = await openLine("served", { bills: [bill("open")] });
    const events = capture(el, "unserve-lines");
    await openMore(el);
    const unMake = s(el, "[data-sent-line-unserve]");
    el.bills = [bill(status)];
    unMake.click();
    await el.updateComplete;
    expect(sheetIsOpen(el)).toBe(false);
    await expect.poll(() => s(el, "[data-sent-line-unserve]")).toBeNull();
    expect(q(el, "[data-serve-dialog]").hasAttribute("open")).toBe(false);
    expect(events).toEqual([]);
  },
);

it("Not served cannot confirm a quantity after its bill is paid", async () => {
  const el = await openLine("served", { bills: [bill("open")] });
  const events = capture(el, "unserve-lines");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-unserve]"));
  await el.updateComplete;
  const confirm = q(el, "[data-serve-confirm]");
  el.bills = [bill("settled")];
  confirm.click();
  await el.updateComplete;
  expect(events).toEqual([]);
});

function heldLine(over: Partial<TabLine> = {}): TabLine {
  return {
    customerName: "Customer name",
    changesAfterSending: "held-or-waiting",
    id: "l-flan",
    name: "Flan",
    lineNo: 1,
    groupId: "g3",
    productId: null,
    quantity: "2.000",
    unitPrecision: 0,
    unitPriceGross: "2.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: "queued",
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
    stationId: "cold",
    movable: true,
    ...over,
  };
}

it("sent minus opens cancellation for the dish with its usual one-portion starting choice", async () => {
  const el = await openLine("held", { bills: [bill("open")] });
  const events = capture(el, "cancel-item");
  const stepper = sheetOf(el).querySelector<WtStepper>("[data-sent-quantity]");
  expect(stepper).not.toBeNull();
  await userEvent.click(stepper!.shadowRoot!.querySelector('[data-step="-1"]')!);
  expect(events.map(({ detail }) => detail)).toEqual([{ lineId: "l-flan" }]);
});

it("sent plus adds a new unsent portion from the current menu offer", async () => {
  const draft = new DraftStore();
  const el = await openLine("held", {
    draftStore: draft,
    lines: [heldLine({ productId: flan.id, menuItemId: flan.menuItemId ?? null })],
    products: [flan],
    menus: menuOf([flan]),
    bills: [bill("open")],
  });
  const stepper = sheetOf(el).querySelector<WtStepper>("[data-sent-quantity]");
  expect(stepper).not.toBeNull();
  await userEvent.click(stepper!.shadowRoot!.querySelector('[data-step="1"]')!);
  expect(draft.lines).toMatchObject([{ product: { id: flan.id }, quantity: "1" }]);
  expect(el.lines[0]!.quantity).toBe("2.000");
});

it("disables sent plus when the current menu says the dish is unavailable", async () => {
  const draft = new DraftStore();
  const unavailable = { ...flan, available: false };
  const el = await openLine("held", {
    draftStore: draft,
    lines: [heldLine({ productId: flan.id, menuItemId: flan.menuItemId ?? null })],
    products: [unavailable],
    menus: menuOf([unavailable]),
    bills: [bill("open")],
  });
  const stepper = sheetOf(el).querySelector<WtStepper>("[data-sent-quantity]")!;
  await stepper.updateComplete;
  expect(stepper.renderRoot.querySelector<HTMLButtonElement>('[data-step="1"]')!.disabled).toBe(
    true,
  );
  expect(stepper.renderRoot.querySelector<HTMLButtonElement>('[data-step="-1"]')!.disabled).toBe(
    false,
  );
  expect(draft.lines).toEqual([]);
});

it("prefills Move to another bill with the tapped saved dish", async () => {
  const orders = current();
  const held = orders.groups[2]!;
  held.rows = [{ ...held.rows[0]!, quantity: "1.000" }];
  const el = await openLine("held", {
    currentOrders: orders,
    party: switcherParty,
    bills: [bill("open")],
    lines: [
      heldLine({ quantity: "1.000" }),
      heldLine({ id: "other-flan", lineNo: 9, quantity: "1.000" }),
    ],
  });
  const move = sheetOf(el).querySelector("[data-sent-line-bill]");
  expect(move).not.toBeNull();
  await userEvent.click(move!);
  await el.updateComplete;
  const picker = q(el, "[data-move-dishes]").querySelector("till-portion-picker")!;
  expect([...picker.picks]).toEqual(["l-flan"]);
});

it.each(["served", "unserved"] as const)(
  "unfolds with the keyboard and moves only the tapped %s portion",
  async (state) => {
    const served = state === "served";
    const lineId = served ? "l-croq" : "l-flan";
    const kind = served ? "served" : "held";
    const firedLine = { groupId: "g1", sentAt: fired, firedAt: fired };
    const orders = current({ reminder: null });
    const el = await openLine(kind, {
      currentOrders: orders,
      party: switcherParty,
      bills: [bill("open"), { ...bill("open"), workingOrderId: "bill-2", billNumber: 2 }],
      lines: [served ? heldLine({ ...firedLine, id: lineId, quantity: "4.000" }) : heldLine()],
    });
    if (!served) expect(s(el, "[data-sent-line-bill]")).not.toBeNull();
    await closeSheet(el);
    const arrow = sentRowButton(panelOf(el), lineId, kind)
      .closest("li")!
      .querySelector<HTMLButtonElement>("[data-sent-unfold]")!;
    expect(arrow).toBeInstanceOf(HTMLButtonElement);
    arrow.focus();
    await userEvent.keyboard("{Enter}");
    const portion = s(el, `[data-sent-portion] [data-sent-row="${lineId}"]`);
    expect(portion).toBeVisible();
    await userEvent.click(portion);
    expect(sheetIsOpen(el)).toBe(true);
    const move = () => s(el, "[data-sent-line-bill]");
    expect(move()).not.toBeNull();
    await userEvent.click(move());
    await userEvent.click(panelBackButton(q(el, "[data-action-back]")));
    await expect.poll(() => sheetIsOpen(el)).toBe(true);
    const events = capture(el, "move-dishes");
    await userEvent.click(move());
    await el.updateComplete;
    const picker = q(el, "[data-move-dishes]").querySelector("till-portion-picker")!;
    await picker.updateComplete;
    expect(picker.rows.map((row) => row.members.map(({ id, quantity }) => [id, quantity]))).toEqual(
      [[[lineId, "1"]]],
    );
    if (served) expect(picker.shadowRoot!.querySelector("[data-pick-mark]")).toBeNull();
    const step = picker.shadowRoot!.querySelector<WtStepper>("wt-stepper")!;
    expect(step).toMatchObject({ value: 1, min: 1, max: 1 });
    await userEvent.click(q(el, '[data-move-dishes-to="bill-2"]'));
    await userEvent.click(q(el, "[data-move-dishes-confirm]"));
    expect(events).toHaveLength(1);
    expect(events[0]!.detail).toEqual({
      lineIds: [lineId],
      part: { lineId, quantity: "1", state },
      toBillId: "bill-2",
      review: expect.any(Function),
    });

    events[0]!.detail.review();
    await el.updateComplete;
    expect(q(el, '[data-move-dishes-to="bill-2"]')).toMatchObject({ selected: true });
    const newer = structuredClone(orders);
    newer.groups[served ? 0 : 2]!.rows[0]!.servedQuantity = served ? "0.000" : "2.000";
    el.currentOrders = newer;
    await el.updateComplete;
    expect(q(el, "[data-move-dishes-confirm]")).toHaveAttribute("disabled");
    expect(q(el, "[data-move-dishes]").querySelector("till-portion-picker")?.picks.size).toBe(0);
  },
);

it("leaves Move off the charged cancellation of a saved portion", async () => {
  const orders = current();
  const row = orders.groups[2]!.rows[0]!;
  row.cancelledQuantity = "1.000";
  const { el } = await mount({
    currentOrders: orders,
    groups,
    now,
    party: switcherParty,
    bills: [bill("open")],
    lines: [heldLine({ cancelledQuantity: "1.000" })],
  });
  await openSentDetails(panelOf(el), "l-flan", "cancelled");
  expect(sheetIsOpen(el)).toBe(true);
  expect(s(el, "[data-sent-line-bill]")).toBeNull();
});

it("offers no Recall for a sent dish", async () => {
  const el = await openLine("held", { lines: [heldLine()], bills: [bill("open")] });
  await openMore(el);
  expect(s(el, "[data-sent-line-recall]")).toBeNull();
});

it.each([
  "station",
  "parent-started",
  "extra-started",
  "served",
  "paid",
  "owner",
  "missing-line",
] as const)("the dish sheet excludes Recall when %s prevents it", async (refusal) => {
  const orders = structuredClone(current());
  const store = new DraftStore();
  const lines = [heldLine(refusal === "station" ? { changesAfterSending: "never" } : {})];
  if (refusal === "parent-started") lines[0]!.state = "preparing";
  if (refusal === "extra-started")
    lines.push(heldLine({ id: "l-cream", lineNo: 2, parentLineNo: 1, state: "ready" }));
  if (refusal === "served") orders.groups[2]!.rows[0]!.servedQuantity = "1.000";
  if (refusal === "owner") store.ownershipLocked = true;
  const el = await openLine("held", {
    lines: refusal === "missing-line" ? [] : lines,
    bills: [bill(refusal === "paid" ? "settled" : "open")],
    currentOrders: orders,
    draftStore: store,
  });
  await openMore(el);
  expect(s(el, "[data-sent-line-recall]")).toBeNull();
  expect(s(el, "[data-sent-line-fire]")).toBeNull();
});

it("station move from More carries the sent row's original bill, dish and station, holding the sheet until the app settles", async () => {
  const orders = structuredClone(current());
  orders.groups[2]!.rows[0]!.kitchen!.stationId = "cold";
  orders.groups[2]!.rows[0]!.kitchen!.movable = true;
  const el = await openLine("held", {
    lines: [heldLine()],
    bills: [bill("open")],
    currentOrders: orders,
  });
  const events = capture(el, "move-station");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-station]"));
  await el.updateComplete;
  expect(events.map((event) => event.detail)).toEqual([
    {
      workingOrderId: "wo-4",
      lineId: "l-flan",
      name: "Flan",
      stationId: "cold",
      asked: expect.any(Function),
      settled: expect.any(Function),
    },
  ]);
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
  expect(sheetIsOpen(el)).toBe(true);
  const station = () => s(el, "li[data-open] [data-sent-line-station]") as HTMLButtonElement;
  // Busy, it takes no press but keeps focus: aria-disabled rather than disabled.
  expect(station().disabled).toBe(false);
  expect(station().getAttribute("aria-disabled")).toBe("true");
  expect(station().getAttribute("aria-busy")).toBe("true");
  expect(station().querySelector<WtMenuRow>("wt-menu-row")!.busy).toBe(true);
  const detail = events[0]!.detail as { asked: () => boolean; settled: (opened: boolean) => void };
  expect(detail.asked()).toBe(true);
  detail.settled(false);
  await el.updateComplete;
  expect(sheetIsOpen(el)).toBe(true);
  expect(station().disabled).toBe(false);
  expect(station().hasAttribute("aria-disabled")).toBe(false);
  expect(station().hasAttribute("aria-busy")).toBe(false);
  expect(station().querySelector<WtMenuRow>("wt-menu-row")!.busy).toBe(false);
  await closeSheet(el);
  expect(detail.asked()).toBe(false);
});

it.each(["owner", "paid", "unmovable", "started", "row-unmovable"] as const)(
  "a retained station move refuses newer %s facts",
  async (change) => {
    const orders = structuredClone(current());
    orders.groups[2]!.rows[0]!.kitchen!.movable = true;
    const store = new DraftStore();
    const el = await openLine("held", {
      lines: [heldLine()],
      bills: [bill("open")],
      currentOrders: orders,
      draftStore: store,
    });
    const events = capture(el, "move-station");
    await openMore(el);
    const move = s(el, "[data-sent-line-station]");
    expect(move).not.toBeNull();
    if (change === "owner") store.ownershipLocked = true;
    if (change === "paid") el.bills = [bill("settled")];
    if (change === "unmovable") el.lines = [heldLine({ movable: false })];
    if (change === "started") el.lines = [heldLine({ state: "ready" })];
    if (change === "row-unmovable") {
      const newer = structuredClone(current());
      el.currentOrders = newer;
    }
    move.click();
    await el.updateComplete;
    expect(events).toEqual([]);
  },
);

it("Cancel identifies the held dish without requesting a price", async () => {
  const el = await openLine("held", { lines: [heldLine()], bills: [bill("open")] });
  const seen: CustomEvent[] = [];
  el.addEventListener("cancel-item", (event) => seen.push(event as CustomEvent));
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-void]"));
  await el.updateComplete;
  expect(seen.map((event) => event.detail)).toEqual([
    {
      lineId: "l-flan",
    },
  ]);
});

it.each(["open", "placed", "settled"] as const)(
  "Cancel from a %s Sent dish opens fresh cancellation consent instead of an adjustment",
  async (status) => {
    const orders = structuredClone(current());
    orders.groups[2]!.rows[0]!.billStatus = status;
    const store = new DraftStore();
    store.billStatus = status;
    const el = await openLine("held", {
      currentOrders: orders,
      bills: [bill(status)],
      draftStore: store,
    });
    const cancellations = capture(el, "cancel-item");
    const adjustments = capture(el, "adjust");
    await openMore(el);
    const cancel = s(el, "[data-sent-line-void]");
    expect(cancel).not.toBeNull();
    expect(cancel.querySelector("wt-menu-row")!.getAttribute("label")).toBe("Cancel dish");
    await userEvent.click(cancel);
    await el.updateComplete;
    expect(cancellations.map((event) => [event.detail, event.bubbles, event.composed])).toEqual([
      [{ lineId: "l-flan" }, true, true],
    ]);
    expect(adjustments).toEqual([]);
    expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
    expect(sheetIsOpen(el)).toBe(false);
  },
);

it.each([false, true])(
  "offers changes on a reopened dish only with take-orders (%s)",
  async (takesOrders) => {
    const orders = structuredClone(current());
    orders.groups[2]!.rows[0]!.kitchen!.movable = true;
    const el = await openLine("held", {
      currentOrders: orders,
      takesOrders,
      party: switcherParty,
      bills: [{ ...bill("open"), reopened: true }],
      lines: [heldLine()],
    });
    await openMore(el);
    expect(!!s(el, "[data-sent-line-comp]")).toBe(takesOrders);
    expect(!!s(el, "[data-sent-line-void]")).toBe(takesOrders);
    expect(!!s(el, "[data-sent-line-station]")).toBe(takesOrders);
    expect(!!panelOf(el).toggleSent).toBe(takesOrders);
  },
);

it("keeps Discount and Undo without Cancel on a served dish", async () => {
  const el = await openLine("served", {
    bills: [bill("open")],
    lines: [
      heldLine({ id: "l-croq", lineNo: 3, name: "Croquetas", quantity: "4.000", groupId: "g1" }),
    ],
  });
  await openMore(el);
  expect(s(el, "[data-sent-line-void]")).toBeNull();
  expect(s(el, "[data-sent-line-comp]")).not.toBeNull();
  expect(s(el, "[data-sent-line-unserve]")).not.toBeNull();
});

/** Croquetas wholly served: a part-served dish is one row with what is left of it, so only a
 * wholly served one opens a window holding served portions alone. */
function croquetasServed(orders: ReturnType<typeof current>) {
  Object.assign(orders.groups[0]!.rows[0]!, {
    servedQuantity: "4.000",
    servedAt: "2026-09-28T20:05:00.000Z",
  });
  return orders;
}

it("offers Cancel dish on a paid bill's unserved slice only", async () => {
  const paid = (served = false) => {
    const orders = structuredClone(current());
    if (served) croquetasServed(orders);
    orders.groups[0]!.rows[0]!.billStatus = "settled";
    const store = new DraftStore();
    store.billStatus = "settled";
    return { currentOrders: orders, bills: [bill("settled")], draftStore: store };
  };
  const served = await openLine("served", paid(true));
  expect(sheetActions(served)).toHaveLength(0);
  expect(sheetIsOpen(served)).toBe(true);
  expect(s(served, "[data-sent-facts]")!.checkVisibility()).toBe(true);
  expect(s(served, "[data-sent-line-void]")).toBeNull();
  cleanupWidgets();

  const { el } = await mount({ ...paid(), groups, now });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  await openSentDetails(panel, "l-croq");
  await el.updateComplete;
  const cancellations = capture(el, "cancel-item");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-void]"));
  expect(cancellations.map((event) => event.detail)).toEqual([{ lineId: "l-croq" }]);
});

it.each(["row", "bills"] as const)(
  "offers no Cancel dish on a served dish when only the %s read says the bill is paid",
  async (source) => {
    const orders = croquetasServed(structuredClone(current()));
    if (source === "row") orders.groups[0]!.rows[0]!.billStatus = "settled";
    const el = await openLine("served", {
      currentOrders: orders,
      bills: [bill(source === "bills" ? "settled" : "open")],
    });
    expect(sheetIsOpen(el)).toBe(true);
    expect(sheetActions(el)).toHaveLength(0);
    expect(s(el, "[data-sent-line-void]")).toBeNull();
  },
);

it.each(["owner", "loading", "sending", "abandoned", "row-abandoned", "cancelled"] as const)(
  "Cancel is absent for %s, without hiding the recorded information",
  async (blocked) => {
    const store = new DraftStore();
    if (blocked === "owner") store.ownershipLocked = true;
    if (blocked === "sending") store.sending = true;
    if (blocked === "loading") store.lockEdits();
    const orders = structuredClone(current());
    if (blocked === "row-abandoned") orders.groups[2]!.rows[0]!.billStatus = "abandoned";
    if (blocked === "cancelled") {
      orders.groups[0]!.rows[0]!.cancelledQuantity = "4.000";
      orders.groups[0]!.rows[0]!.servedQuantity = "0.000";
    }
    const el = await openLine(blocked === "cancelled" ? "served" : "held", {
      currentOrders: orders,
      bills: [bill(blocked === "abandoned" ? "abandoned" : "open")],
      draftStore: store,
    });
    expect(s(el, "[data-sent-line-void]")).toBeNull();
    expect(sheetIsOpen(el)).toBe(true);
    expect(sheetSubtitle(el)).toContain("€");
  },
);

it.each([
  "owner",
  "loading",
  "sending",
  "busy",
  "groupCommandBusy",
  "abandoned",
  "row-abandoned",
  "cancelled",
  "gone",
  "api",
  "party",
  "bill",
  "serviceVisit",
  "unread",
  "closed",
] as const)("a retained Cancel cannot begin consent after %s changes", async (change) => {
  const store = new DraftStore();
  const el = await openLine("held", { draftStore: store, bills: [bill("open")] });
  const cancellations = capture(el, "cancel-item");
  await openMore(el);
  const cancel = s(el, "[data-sent-line-void]");
  expect(cancel).not.toBeNull();
  if (change === "owner") store.ownershipLocked = true;
  if (change === "sending") store.sending = true;
  if (change === "loading") store.lockEdits();
  if (change === "busy" || change === "groupCommandBusy") el[change] = true;
  if (change === "abandoned") el.bills = [bill("abandoned")];
  if (change === "api") el.api = {} as TillTableOrderScreen["api"];
  if (change === "party") el.party = { ...switcherParty, id: "other" };
  if (change === "bill") el.orderId = "other";
  if (change === "serviceVisit") el.serviceVisit++;
  if (change === "unread") el.currentOrdersUnread = true;
  if (change === "closed") await closeSheet(el);
  if (change === "row-abandoned" || change === "cancelled" || change === "gone") {
    const orders = structuredClone(current());
    if (change === "row-abandoned") orders.groups[2]!.rows[0]!.billStatus = "abandoned";
    if (change === "cancelled") orders.groups[2]!.rows[0]!.cancelledQuantity = "2.000";
    if (change === "gone") orders.groups[2]!.rows = [];
    el.currentOrders = orders;
  }
  cancel.click();
  await el.updateComplete;
  expect(cancellations).toEqual([]);
});

it.each(["owner", "loading"] as const)("paid Cancel still refuses the %s lock", async (lock) => {
  const store = new DraftStore();
  store.billStatus = "settled";
  const orders = structuredClone(current());
  orders.groups[2]!.rows[0]!.billStatus = "settled";
  const el = await openLine("held", {
    draftStore: store,
    currentOrders: orders,
    bills: [bill("settled")],
  });
  const events = capture(el, "cancel-item");
  await openMore(el);
  const cancel = s(el, "[data-sent-line-void]");
  expect(cancel).not.toBeNull();
  if (lock === "owner") store.ownershipLocked = true;
  else store.lockEdits();
  cancel.click();
  await el.updateComplete;
  expect(events).toEqual([]);
  expect(sheetIsOpen(el)).toBe(false);
  await expect.poll(() => s(el, "[data-sent-line-void]")).toBeNull();
});

it("Cancel also respects a plain order store's reload lock", async () => {
  const store = new WorkingOrderStore();
  const el = await openLine("held", { draftStore: store });
  const events = capture(el, "cancel-item");
  await openMore(el);
  const cancel = s(el, "[data-sent-line-void]");
  expect(cancel).not.toBeNull();
  store.lockEdits();
  cancel.click();
  await el.updateComplete;
  expect(events).toEqual([]);
  expect(sheetIsOpen(el)).toBe(false);
  await expect.poll(() => s(el, "[data-sent-line-void]")).toBeNull();
});

it("a previous Cancel cannot consume a reopened dish window", async () => {
  const el = await openLine("held");
  const events = capture(el, "cancel-item");
  await openMore(el);
  const previous = s(el, "[data-sent-line-void]");
  await closeSheet(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await openSentDetails(panel, "l-flan");
  await el.updateComplete;
  await panel.updateComplete;
  previous.click();
  await el.updateComplete;
  expect(events).toEqual([]);
  expect(sheetIsOpen(el)).toBe(true);
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-void]"));
  expect(events.map((event) => event.detail)).toEqual([{ lineId: "l-flan" }]);
});

it("Sent Discount opens one combined adjustment for the parent and its priced extras", async () => {
  const el = await openLine("held", {
    lines: [
      heldLine(),
      heldLine({ id: "cream", lineNo: 2, parentLineNo: 1, name: "Cream", unitPriceGross: "1.00" }),
      heldLine({ id: "free-extra", lineNo: 3, parentLineNo: 1, unitPriceGross: "0.00" }),
    ],
    bills: [bill("open")],
  });
  const events = capture(el, "adjust");
  await openMore(el);
  const comp = s(el, "[data-sent-line-comp]");
  expect(comp).not.toBeNull();
  await userEvent.click(comp);
  await el.updateComplete;
  expect(
    events.map((e) => [
      e.detail.kind,
      e.detail.target.lineId,
      e.detail.target.total,
      e.detail.target.extras.map(
        (x: { lineId: string; total: string; unitTotal: string | null }) => [
          x.lineId,
          x.total,
          x.unitTotal,
        ],
      ),
      e.bubbles,
      e.composed,
    ]),
  ).toEqual([["comp", "l-flan", "6.00", [["cream", "2.00", null]], true, true]]);
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
  expect(sheetIsOpen(el)).toBe(false);
});
it.each(["paid", "owner", "missing-line"] as const)(
  "Sent Discount is absent when %s prevents a financial edit",
  async (refusal) => {
    const store = new DraftStore();
    const orders = structuredClone(current());
    if (refusal === "paid") orders.groups[2]!.rows[0]!.billStatus = "settled";
    if (refusal === "owner") store.ownershipLocked = true;
    const el = await openLine("held", {
      draftStore: store,
      currentOrders: orders,
      lines: refusal === "missing-line" ? [] : [heldLine()],
      bills: [bill(refusal === "paid" ? "settled" : "open")],
    });
    await openMore(el);
    expect(s(el, "[data-sent-line-comp]")).toBeNull();
  },
);
it.each([
  "bill",
  "row",
  "owner",
  "busy",
  "api",
  "party",
  "serviceVisit",
  "window",
  "gone",
] as const)("a retained Discount cannot open after %s changes", async (change) => {
  const store = new DraftStore();
  const el = await openLine("held", {
    draftStore: store,
    lines: [heldLine()],
    bills: [bill("open")],
  });
  const events = capture(el, "adjust");
  await openMore(el);
  const comp = s(el, "[data-sent-line-comp]");
  expect(comp).not.toBeNull();
  if (change === "bill") el.bills = [bill("settled")];
  if (change === "row") {
    const orders = structuredClone(current());
    orders.groups[2]!.rows[0]!.billStatus = "settled";
    el.currentOrders = orders;
  }
  if (change === "owner") store.ownershipLocked = true;
  if (change === "busy") el.busy = true;
  if (change === "api") el.api = {} as TillTableOrderScreen["api"];
  if (change === "party") el.party = { ...switcherParty, id: "other" };
  if (change === "serviceVisit") el.serviceVisit++;
  if (change === "window") await closeSheet(el);
  if (change === "gone") el.lines = [];
  comp.click();
  await el.updateComplete;
  expect(events).toEqual([]);
});

it("a retained Discount prices the latest dish and new extras before Lit paints the new snapshot", async () => {
  const el = await openLine("held", { lines: [heldLine()], bills: [bill("open")] });
  const events = capture(el, "adjust");
  await openMore(el);
  const comp = s(el, "[data-sent-line-comp]");
  expect(comp).not.toBeNull();
  el.lines = [
    heldLine({ unitPriceGross: "3.00" }),
    heldLine({
      id: "new-extra",
      name: "Cream",
      lineNo: 2,
      parentLineNo: 1,
      unitPriceGross: "1.00",
    }),
  ];
  comp.click();
  await el.updateComplete;
  expect(
    events.map((e) => [
      e.detail.target.total,
      e.detail.target.extras.map((extra: { lineId: string; total: string }) => [
        extra.lineId,
        extra.total,
      ]),
    ]),
  ).toEqual([["8.00", [["new-extra", "2.00"]]]]);
});

async function openCancelledCharged(
  store = new DraftStore(),
  status: PartyBill["status"] = "open",
  { cancelled = "4.000", dishPrice = "2.00", salsaPrice = "0.50" } = {},
) {
  const orders = structuredClone(current());
  orders.groups[0]!.rows[0]!.cancelledQuantity = cancelled;
  orders.groups[0]!.rows[0]!.servedQuantity = "0.000";
  if (status !== "open") orders.groups[0]!.rows[0]!.billStatus = status;
  const { lineNo } = orders.groups[0]!.rows[0]!;
  const croquettes = { lineNo, id: "l-croq", name: "Croquetas", quantity: "4.000", groupId: "g1" };
  return openLine("served", {
    currentOrders: orders,
    draftStore: store,
    lines: [
      heldLine({ ...croquettes, state: "ready", unitPriceGross: dishPrice }),
      heldLine({
        id: "salsa",
        lineNo: 5,
        parentLineNo: lineNo,
        name: "Salsa",
        unitPriceGross: salsaPrice,
      }),
    ],
    bills: [bill(status)],
  });
}

it("a dish cancelled with its charge kept offers Discount for it and its priced extras", async () => {
  const el = await openCancelledCharged();
  const events = capture(el, "adjust");
  expect(sheetSubtitle(el)).toContain("Cancelled, charged");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-comp]"));
  await el.updateComplete;
  expect(
    events.map((e) => [
      e.detail.kind,
      e.detail.target.lineId,
      e.detail.target.total,
      e.detail.target.extras.map((x: { lineId: string; total: string }) => [x.lineId, x.total]),
    ]),
  ).toEqual([["comp", "l-croq", "9.00", [["salsa", "1.00"]]]]);
  expect(q(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
  expect(sheetIsOpen(el)).toBe(false);
});

it("a dish cancelled with its charge kept offers no other action than Discount", async () => {
  const el = await openCancelledCharged();
  await openMore(el);
  for (const action of [
    "[data-sent-line-station]",
    "[data-sent-line-unserve]",
    "[data-sent-line-void]",
    "[data-sent-line-serve]",
    "[data-sent-line-change]",
    "[data-sent-change]",
    "[data-sent-change-fields]",
  ]) {
    expect(q(el, action), action).toBeNull();
    expect(s(el, action), action).toBeNull();
  }
  expect(s(el, "[data-sent-line-comp]")).not.toBeNull();
});

it.each(["settled", "owner", "loading", "sending"] as const)(
  "a dish cancelled with its charge kept offers no Discount when %s prevents it",
  async (refusal) => {
    const store = new DraftStore();
    if (refusal === "owner") store.ownershipLocked = true;
    if (refusal === "loading") store.lockEdits();
    if (refusal === "sending") store.sending = true;
    const el = await openCancelledCharged(store, refusal === "settled" ? "settled" : "open");
    expect(sheetIsOpen(el)).toBe(true);
    expect(sheetActions(el)).toHaveLength(0);
  },
);

it.each(["1.000", "4.000"] as const)(
  "Discount from %s cancelled croquetas of 4 targets the whole dish",
  async (cancelled) => {
    const el = await openCancelledCharged(undefined, "open", { cancelled });
    const events = capture(el, "adjust");
    expect(sheetSubtitle(el)).toContain("Cancelled, charged");
    await openMore(el);
    await userEvent.click(s(el, "[data-sent-line-comp]"));
    await el.updateComplete;
    expect(
      events.map((e) => [
        e.detail.target.quantity,
        e.detail.target.total,
        e.detail.target.unitTotal,
      ]),
    ).toEqual([["4", "9.00", expect.any(String)]]);
  },
);

it("Discount from the live portions of a part-cancelled dish targets the whole dish", async () => {
  const el = await openCancelledCharged(undefined, "open", { cancelled: "1.000" });
  await closeSheet(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  const rows = panel.shadowRoot!.querySelectorAll<HTMLElement>('[data-sent-row="l-croq"]');
  expect(rows).toHaveLength(2);
  const live = sentRowButton(panel, "l-croq", "fired");
  expect([...rows]).toContain(live);
  await openSentDetails(panel, "l-croq", "fired");
  await el.updateComplete;
  await panel.updateComplete;
  expect(sheetSubtitle(el)).not.toContain("Cancelled, charged");
  const events = capture(el, "adjust");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-comp]"));
  await el.updateComplete;
  expect(events.map((e) => e.detail.target.quantity)).toEqual(["4"]);
});

it("a cancelled dish with nothing left to take off offers no Discount", async () => {
  const el = await openCancelledCharged(undefined, "open", {
    dishPrice: "0.00",
    salsaPrice: "0.00",
  });
  expect(sheetIsOpen(el)).toBe(true);
  expect(sheetActions(el)).toHaveLength(0);
});

it("a cancelled dish given away whose extra still costs offers Discount for the extra", async () => {
  const el = await openCancelledCharged(undefined, "open", { dishPrice: "0.00" });
  const events = capture(el, "adjust");
  await openMore(el);
  await userEvent.click(s(el, "[data-sent-line-comp]"));
  await el.updateComplete;
  expect(
    events.map((e) => [
      e.detail.target.total,
      e.detail.target.extras.map((x: { lineId: string; total: string }) => [x.lineId, x.total]),
    ]),
  ).toEqual([["1.00", [["salsa", "1.00"]]]]);
});

it("a sent dish already given away in full offers no Discount, while its other actions stay", async () => {
  const el = await openLine("held", {
    lines: [heldLine({ unitPriceGross: "0.00" })],
    bills: [bill("open")],
  });
  await openMore(el);
  expect(s(el, "[data-sent-line-void]")).not.toBeNull();
  expect(s(el, "[data-sent-line-comp]")).toBeNull();
});
