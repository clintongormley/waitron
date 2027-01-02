import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./table-details-sheet.js";
import type { TillTableDetailsSheet } from "./table-details-sheet.js";
import { warningAnswerKey } from "../state/warning-replies.js";
import type { TableParty, TableState, TableToday } from "../api/floor-api.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
beforeEach(() => setLocale("en"));

function today(over: Partial<TableToday> = {}): TableToday {
  return {
    placement: { x: 10, y: 10, width: 8, height: 8, shape: "rect", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

const party: TableParty = {
  kitchenNote: { scope: { partyId: "p1" }, note: null, revision: 0, ownerRevision: 1 },
  id: "p1",
  revision: 1,
  guestCount: 2,
  state: "open",
  name: null,
  displayName: "1",
  openingBillId: null,
  outstanding: "0.00",
  billCount: 1,
  tableIds: ["t1"],
  unsentDrafts: [],
  reminder: null,
};

function table(over: Partial<TableState> = {}): TableState {
  return {
    id: "t1",
    label: "1",
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: today(),
    signals: [],
    party: null,
    shortName: over.label ?? "1",
    ...over,
  };
}

const merged = today({ joinId: "j1", joinSeats: 8 });

async function mount(over: Partial<TillTableDetailsSheet> = {}): Promise<TillTableDetailsSheet> {
  const { el } = await mountWidget<TillTableDetailsSheet>("till-table-details-sheet", {
    table: table(),
    heading: "1",
    actions: true,
    ...over,
  });
  await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
  await slidIn(actionSheetPart(el.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!));
  return el;
}

const buttons = (el: TillTableDetailsSheet) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-today-action]"),
];
const offered = (el: TillTableDetailsSheet) =>
  buttons(el).map((button) => button.dataset["todayAction"]);
const button = (el: TillTableDetailsSheet, action: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-today-action="${action}"]`)!;

function captureEvents(el: TillTableDetailsSheet): string[] {
  const seen: string[] = [];
  for (const type of ["today-action", "details-close"]) {
    el.addEventListener(type, (event) => {
      expect(event.bubbles && event.composed).toBe(true);
      const detail = (event as CustomEvent).detail;
      seen.push(detail == null ? type : `${type} ${JSON.stringify(detail)}`);
      if (type === "details-close") el.remove();
    });
  }
  return seen;
}

it.each([
  { kind: "no_order_yet", title: "Take the order" },
  { kind: "quiet_table", title: "Check the table" },
] as const)(
  "snoozes the $title warning shown for the party at the table",
  async ({ kind, title }) => {
    const dueAt = "2026-11-28T20:05:00.000Z";
    const el = await mount({
      canAnswerWarnings: true,
      now: Date.parse("2026-11-28T20:07:00.000Z"),
      table: table({ party, signals: [{ kind, dueAt }] }),
    });
    const heard: unknown[] = [];
    el.addEventListener("table-warning-answer", (event) => {
      expect(event.bubbles && event.composed).toBe(true);
      heard.push((event as CustomEvent).detail);
    });
    const button = el.shadowRoot!.querySelector<HTMLButtonElement>("[data-warning-snooze]");
    expect(button?.textContent?.trim()).toBe("Snooze 5 min");
    expect(button?.getAttribute("aria-label")).toBe(`Snooze 5 min · ${title}`);
    await userEvent.click(button!);
    expect(heard).toEqual([{ tableId: "t1", partyId: "p1", kind, dueAt, answer: "snooze" }]);
  },
);

it("disables both answers while an answer to the party's shown deadline is pending", async () => {
  const dueAt = "2026-11-28T20:05:00.000Z";
  const el = await mount({
    canAnswerWarnings: true,
    answeringWarnings: new Set([
      warningAnswerKey({ partyId: "p1", dueAt: "2026-11-28T20:00:00.000Z" }),
    ]),
    now: Date.parse("2026-11-28T20:07:00.000Z"),
    table: table({ party, signals: [{ kind: "quiet_table", dueAt }] }),
  });
  const disabled = () =>
    [
      ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-table-warning-band] wt-button"),
    ].map((each) => each.disabled);
  expect(disabled()).toEqual([false, false]);
  el.answeringWarnings = new Set([warningAnswerKey({ partyId: "p1", dueAt })]);
  await el.updateComplete;
  expect(disabled()).toEqual([true, true]);
});

it("offers Checked after Snooze 5 min only for the Check the table warning", async () => {
  const dueAt = "2026-11-28T20:05:00.000Z";
  const el = await mount({
    canAnswerWarnings: true,
    now: Date.parse("2026-11-28T20:07:00.000Z"),
    table: table({ party, signals: [{ kind: "quiet_table", dueAt }] }),
  });
  const heard: unknown[] = [];
  el.addEventListener("table-warning-answer", (event) => heard.push((event as CustomEvent).detail));
  const band = el.shadowRoot!.querySelector("[data-table-warning-band]")!;
  const answers = [...band.querySelectorAll<HTMLElement>("wt-button")];
  expect(answers.map((each) => each.textContent?.trim())).toEqual(["Snooze 5 min", "Checked"]);
  const words = band.querySelector(":scope > span")!.getBoundingClientRect();
  expect(answers[0]!.getBoundingClientRect().top).toBeGreaterThanOrEqual(words.bottom);
  const checked = band.querySelector<HTMLElement>("[data-warning-checked]")!;
  const row = checked.parentElement!.getBoundingClientRect();
  expect(checked.getBoundingClientRect().right).toBeCloseTo(row.right, 0);
  expect(checked.getAttribute("aria-label")).toBe("Checked · Check the table");
  await userEvent.click(checked);
  expect(heard).toEqual([
    { tableId: "t1", partyId: "p1", kind: "quiet_table", dueAt, answer: "checked" },
  ]);

  el.table = table({ party, signals: [{ kind: "no_order_yet", dueAt }] });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-warning-snooze]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-warning-checked]")).toBeNull();
});

describe("till-table-details-sheet's actions for today", () => {
  it("shows no actions unless asked", async () => {
    const el = await mount({ actions: false });
    expect(offered(el)).toEqual([]);
  });

  it("offers a free single table every action but Split", async () => {
    const el = await mount();
    expect(offered(el)).toEqual(["join-with", "seats", "rename", "rotate", "take-off"]);
    expect(buttons(el).map((each) => each.querySelector("wt-menu-row")!.label)).toEqual([
      "Join tables",
      "Seats",
      "Name",
      "Rotate",
      "Take off",
    ]);
  });

  it("leaves Join with… out when told the zone has nothing to join", async () => {
    const el = await mount({ offersJoinWith: false });
    expect(offered(el)).toEqual(["seats", "rename", "rotate", "take-off"]);
  });

  it("offers Take off for a free merge and withholds it while a member has a delivery", async () => {
    const source = table({ today: { ...merged, movedFromSaved: true } });
    const partner = table({ id: "t2", label: "2", today: merged });
    const el = await mount({ table: source, tables: [source, partner] });
    expect(offered(el)).toEqual(["split-off", "seats", "rename", "back", "take-off"]);

    el.tables = [source, { ...partner, pendingDeliveries: 1 }];
    await el.updateComplete;
    expect(offered(el)).toEqual(["split-off", "seats", "rename", "back"]);
  });

  it("does not offer Rotate for a fixed table, nor Take off for a seated one or one needing clearing, nor Join with… for one needing clearing", async () => {
    const fixed = await mount({ table: table({ today: today({ fixed: true }) }) });
    expect(offered(fixed)).toEqual(["join-with", "seats", "rename", "take-off"]);
    cleanupWidgets();

    const seated = await mount({
      table: table({ state: "open-tab", condition: "held", hasOpenTab: true, party }),
    });
    expect(offered(seated)).toEqual(["join-with"]);
    cleanupWidgets();

    const clearing = await mount({ table: table({ condition: "needs_clearing" }) });
    expect(offered(clearing)).toEqual(["seats", "rename", "rotate"]);
    cleanupWidgets();

    const delivery = await mount({ table: table({ pendingDeliveries: 1 }) });
    expect(offered(delivery)).toEqual(["join-with", "seats", "rename", "rotate"]);
  });

  it("offers nothing for a table with no today's row", async () => {
    const none = await mount({ table: table({ today: null }) });
    expect(offered(none)).toEqual([]);
    cleanupWidgets();

    const spare = await mount({ table: table({ today: today({ placement: null }) }) });
    expect(offered(spare)).toEqual([]);
    cleanupWidgets();

    const takenOff = await mount({ table: table({ today: today({ takenOff: true }) }) });
    expect(offered(takenOff)).toEqual([]);
  });

  it("sends the action and asks to close, except after Rotate", async () => {
    const el = await mount({ table: table({ id: "t7", today: merged }) });
    const seen = captureEvents(el);
    await userEvent.click(button(el, "split-off"));
    expect(seen).toEqual([
      `today-action ${JSON.stringify({ action: "split-off", tableId: "t7" })}`,
      "details-close",
    ]);
    cleanupWidgets();

    const single = await mount({ table: table({ id: "t8" }) });
    const after = captureEvents(single);
    await userEvent.click(button(single, "rotate"));
    expect(after).toEqual([`today-action ${JSON.stringify({ action: "rotate", tableId: "t8" })}`]);
  });

  it("names the actions in Spanish", async () => {
    setLocale("es-ES");
    const free = await mount();
    const freeButtons = buttons(free);
    cleanupWidgets();
    const merge = await mount({
      table: table({ id: "t2", today: { ...merged, movedFromSaved: true } }),
    });
    const names = [...freeButtons, ...buttons(merge)].map(
      (each) => each.querySelector("wt-menu-row")!.label,
    );
    expect([...new Set(names)]).toEqual([
      "Unir mesas",
      "Plazas",
      "Nombre",
      "Girar",
      "Quitar",
      "Separar mesas…",
      "Volver a su sitio",
    ]);
  });
});

it("keeps the Join tables keyboard ring inside the scrolling menu", async () => {
  const el = await mount();
  const join = button(el, "join-with");
  await userEvent.keyboard("{ArrowDown}{ArrowUp}");
  expect(join.matches(":focus-visible")).toBe(true);
  const style = getComputedStyle(join);
  const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
  const bounds = join.getBoundingClientRect();
  const rows = actionSheetPart(el.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!, "rows");
  const clip = rows.getBoundingClientRect();
  expect(parseFloat(style.outlineWidth)).toBeGreaterThan(0);
  expect(bounds.left - ring).toBeGreaterThanOrEqual(clip.left);
  expect(bounds.right + ring).toBeLessThanOrEqual(clip.right);
});
