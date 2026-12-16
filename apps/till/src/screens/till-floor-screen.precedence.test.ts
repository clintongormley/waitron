import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import "./till-floor-screen.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { TableParty, TableState, TableToday } from "../api/floor-api.js";
import type { TableSignal } from "@waitron/shared";
import { noOrderWarning } from "../../test/table-warning.js";

const now = Date.parse("2026-09-30T20:00:00.000Z");
const past = new Date(now - 60_000).toISOString();
const ahead = new Date(now + 10 * 60_000).toISOString();

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "v2" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 3,
    },
    id: "v2",
    revision: 3,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "Table 2",
    openingBillId: "wo-2",
    outstanding: "20.00",
    billCount: 1,
    tableIds: ["t2"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function today(over: Partial<TableToday> = {}): TableToday {
  return {
    placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

function table(over: Partial<TableState> = {}): TableState {
  return {
    id: "t2",
    label: "Table 2",
    zoneId: "z1",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    tabLineCount: 2,
    tabTotal: "20.00",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    party: party(),
    signals: [],
    shortName: over.label ?? "Table 2",
    ...over,
  };
}

const longWait = (band: "warm" | "overdue" | "forgotten"): TableSignal => ({
  kind: "long_wait",
  band,
});
const due = party({ reminder: { groupId: "g2", dueAt: past } });

async function mountFloor(
  tables: TableState[],
  over: Partial<TillFloorScreen> = {},
): Promise<{ el: TillFloorScreen; host: HTMLElement }> {
  return mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [
      {
        id: "z1",
        name: "Dining room",
        displayOrder: 0,
        active: true,
        closesAt: null,
        closed: false,
        hasPlan: false,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
      },
    ],
    tables,
    tablesAnswered: true,
    useFloorFooter: true,
    now,
    ...over,
  });
}

const card = (el: TillFloorScreen, id = "t2") =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-table="${id}"]`)!;
const groupOf = (el: TillFloorScreen, id = "t2") =>
  card(el, id)?.closest("wt-disclosure")?.getAttribute("heading") ?? null;
/** The table's rows in Jobs: each one's job, words, and the names of the icons after them. */
const rowsOf = (el: TillFloorScreen, id = "t2") =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>(`.floor-job-rows [data-job-table="${id}"]`)].map(
    (row) => ({
      job: row.dataset.job,
      words: row.querySelector(".floor-job-words")!.textContent,
      marks: [...row.querySelectorAll(".floor-job-marks .visually-hidden")].map((mark) =>
        mark.textContent!.replace(/^, /, ""),
      ),
    }),
  );
const pulses = (ring: Element) => [...ring.classList].filter((c) => c.startsWith("wt-pulse-"));

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("till-floor-screen: a late table's row", () => {
  it.each([
    ["overdue", { timingBand: "overdue" }, "Late"],
    ["forgotten", { timingBand: "forgotten" }, "Forgotten"],
    ["fire", { party: due }, "Fire the next course · 1 min ago"],
    ["waiting", { signals: [longWait("warm")] }, "Food on its way"],
  ] as [string, Partial<TableState>, string][])(
    "a table in %s leads its row with it",
    async (job, over, words) => {
      const { el } = await mountFloor([table(over)]);
      expect(rowsOf(el)).toEqual([{ job, words, marks: [] }]);
      expect(card(el)).toBeNull();
    },
  );

  it("leads with the most urgent state and keeps the others as icons", async () => {
    const { el } = await mountFloor([
      table({ timingBand: "forgotten", party: due }),
      table({
        id: "t3",
        label: "Table 3",
        party: party({ id: "v3", tableIds: ["t3"] }),
        signals: [{ kind: "bill_requested", requestedAt: past }, longWait("warm")],
      }),
    ]);
    expect(rowsOf(el)).toEqual([
      { job: "forgotten", words: "Forgotten", marks: ["Fire the next course"] },
    ]);
    expect(rowsOf(el, "t3")).toEqual([
      { job: "bill", words: "Wants to pay · 1 min ago", marks: ["Food on its way"] },
    ]);
  });

  it.each([
    [
      "unavailable",
      { signals: [{ kind: "held_unavailable", groupId: "g3", lineNames: ["Steak"] }] },
    ],
    ["fire", { party: due }],
    ["bill", { signals: [{ kind: "bill_requested", requestedAt: past }] }],
    ["ready", { readyToServe: 1 }],
    ["table-warning", { signals: [noOrderWarning()] }],
    [
      "not-sent",
      {
        party: party({
          unsentDrafts: [
            {
              billId: "bill-1",
              billNumber: 1,
              ownerId: "p-alex",
              ownerName: "Alex",
              lineCount: 2,
              savedAt: "2026-10-26T12:00:00.000Z",
            },
          ],
        }),
      },
    ],
  ] as [string, Partial<TableState>][])(
    "keeps Food on its way as an icon under %s",
    async (top, over) => {
      const { el } = await mountFloor([
        table({ ...over, signals: [...(over.signals ?? []), longWait("warm")] }),
      ]);
      expect(rowsOf(el).map(({ job, marks }) => ({ job, marks }))).toEqual([
        { job: top, marks: ["Food on its way"] },
      ]);
    },
  );

  it("shows a bill-and-waiting table the same on its row and in the tray", async () => {
    const signals: TableSignal[] = [
      { kind: "bill_requested", requestedAt: past },
      longWait("warm"),
    ];
    const list = await mountFloor([table({ signals })]);
    expect(rowsOf(list.el)).toEqual([
      { job: "bill", words: "Wants to pay · 1 min ago", marks: ["Food on its way"] },
    ]);
    cleanupWidgets();
    const map = await mountFloor(
      [
        table({ id: "t1", label: "Table 1", party: null, state: "free", today: today() }),
        table({ signals, today: today({ placement: null }) }),
      ],
      { reducedMotion: false },
    );
    const token = map.el.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("[data-tray-table=t2] wt-table-token")!;
    await token.updateComplete;
    const rings = token.shadowRoot!.querySelectorAll<HTMLElement>("[data-ring]");
    expect(rings).toHaveLength(1);
    expect(rings[0]!.dataset.ring).toBe("waiting");
  });

  it("leads a row with the wait signal's band when the floored band has not caught up", async () => {
    const { el } = await mountFloor([
      table({ timingBand: "fresh", signals: [longWait("overdue")] }),
      table({
        id: "t3",
        label: "Table 3",
        party: party({ id: "v3", tableIds: ["t3"] }),
        timingBand: "fresh",
        signals: [longWait("forgotten")],
      }),
    ]);
    expect(rowsOf(el)).toEqual([{ job: "overdue", words: "Late", marks: [] }]);
    expect(rowsOf(el, "t3")).toEqual([{ job: "forgotten", words: "Forgotten", marks: [] }]);
  });

  it("hands its reduced motion to the unplaced token", async () => {
    const tables = [
      table({ id: "t1", label: "Table 1", party: null, state: "free", today: today() }),
      table({ timingBand: "forgotten", today: today({ placement: null }) }),
    ];
    const tokenRing = (el: TillFloorScreen) => {
      const token = el.shadowRoot!.querySelector<HTMLElement>(
        "[data-tray-table=t2] wt-table-token",
      )!;
      return token.shadowRoot!.querySelector<HTMLElement>('[data-ring="forgotten"]')!;
    };
    const still = await mountFloor(tables, { reducedMotion: true });
    await (
      still.el.shadowRoot!.querySelector("wt-table-token") as HTMLElement & {
        updateComplete: Promise<unknown>;
      }
    ).updateComplete;
    expect(pulses(tokenRing(still.el))).toEqual([]);
    cleanupWidgets();
    const moving = await mountFloor(tables, { reducedMotion: false });
    await (
      moving.el.shadowRoot!.querySelector("wt-table-token") as HTMLElement & {
        updateComplete: Promise<unknown>;
      }
    ).updateComplete;
    expect(pulses(tokenRing(moving.el))).toEqual(["wt-pulse-fast"]);
  });

  it("outlines an unplaced token from its wait chip when the floored band has not caught up", async () => {
    const tables = [
      table({ id: "t1", label: "Table 1", party: null, state: "free", today: today() }),
      table({
        timingBand: "fresh",
        signals: [longWait("overdue")],
        today: today({ placement: null }),
      }),
    ];
    const { el } = await mountFloor(tables, { reducedMotion: false });
    const token = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "[data-tray-table=t2] wt-table-token",
    )!;
    await token.updateComplete;
    const ring = token.shadowRoot!.querySelector<HTMLElement>('[data-ring="overdue"]')!;
    expect(ring).not.toBeNull();
    expect(pulses(ring)).toEqual(["wt-pulse-slow"]);
  });
});

describe("till-floor-screen: a row's jobs in the order of precedence", () => {
  const draft = {
    billId: "bill-1",
    billNumber: 1,
    ownerId: "p-alex",
    ownerName: "Alex",
    lineCount: 2,
    savedAt: "2026-10-26T12:00:00.000Z",
  };

  it("leads with the most urgent job and lists the rest as icons in order, the food under To collect", async () => {
    const { el } = await mountFloor([
      table({
        timingBand: "forgotten",
        readyToServe: 2,
        pendingToServe: 3,
        nextReservation: { time: "21:30" },
        party: party({ reminder: { groupId: "g2", dueAt: past }, unsentDrafts: [draft] }),
        signals: [
          noOrderWarning(),
          {
            kind: "ready",
            byStation: [
              {
                stationId: "bar",
                stationName: "Bar",
                count: 2,
                oldestReadyAt: null,
                readyWarningAfterMinutes: 3,
              },
            ],
          },
          { kind: "bill_requested", requestedAt: past },
          { kind: "release_due", groupId: "g2", dueAt: past },
          { kind: "held_unavailable", groupId: "g3", lineNames: ["Steak"] },
          longWait("forgotten"),
        ],
      }),
    ]);
    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-job="ready"]')].map((row) =>
        row.querySelector(".floor-job-detail")!.textContent!.trim(),
      ),
    ).toEqual(["2 ready"]);
    expect(rowsOf(el)).toEqual([
      {
        job: "forgotten",
        words: "Forgotten",
        marks: [
          "Sold out: tell the table",
          "Fire the next course",
          "Wants to pay",
          "Take the order",
          "Not sent",
        ],
      },
    ]);
  });

  it("puts N to serve after Nothing needed on a folded card", async () => {
    const { el } = await mountFloor([table({ pendingToServe: 2 })]);
    expect(
      [...card(el).querySelector(".badges")!.children].map((mark) => mark.textContent!.trim()),
    ).toEqual(["Nothing needed", "2 to serve"]);
  });

  it("puts Late before the bill and Food on its way after the unsent order", async () => {
    const { el } = await mountFloor([
      table({
        signals: [{ kind: "bill_requested", requestedAt: past }, longWait("overdue")],
      }),
      table({
        id: "t3",
        label: "Table 3",
        party: party({ id: "v3", tableIds: ["t3"], unsentDrafts: [draft] }),
        signals: [longWait("warm")],
      }),
    ]);
    expect(rowsOf(el)).toEqual([{ job: "overdue", words: "Late", marks: ["Wants to pay"] }]);
    expect(rowsOf(el, "t3")).toEqual([
      { job: "not-sent", words: "Not sent", marks: ["Food on its way"] },
    ]);
  });

  it("draws one whole Not sent icon for two unsent orders, inside the row at 390 px", async () => {
    await page.viewport(390, 900);
    try {
      const { el, host } = await mountFloor([
        table({
          signals: [{ kind: "bill_requested", requestedAt: past }],
          party: party({
            unsentDrafts: [
              { ...draft, ownerName: "AlexandradelRosariodelasMercedesFernandezFernandez" },
              { ...draft, billId: "bill-2", billNumber: 2, lineCount: 1 },
            ],
          }),
        }),
      ]);
      expect(rowsOf(el)).toEqual([
        { job: "bill", words: "Wants to pay · 1 min ago", marks: ["Not sent"] },
      ]);
      const reference = document.createElement("wt-icon") as HTMLElement & {
        updateComplete: Promise<unknown>;
      };
      reference.setAttribute("name", "floor-unsent");
      host.append(reference);
      await reference.updateComplete;
      const full = reference.getBoundingClientRect().width;
      expect(full).toBeGreaterThan(0);
      const row = el.shadowRoot!.querySelector(".floor-job-rows [data-job-table=t2]")!;
      const icons = row.querySelectorAll(".floor-job-marks wt-icon");
      expect([...icons].map((icon) => icon.getAttribute("name"))).toEqual(["floor-unsent"]);
      const bounds = icons[0]!.getBoundingClientRect();
      expect(bounds.width).toBe(full);
      expect(bounds.right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

describe("till-floor-screen: the folded groups' cards", () => {
  const seated = (
    id: string,
    over: Partial<TableState> = {},
    partyOver: Partial<TableParty> = {},
  ) =>
    table({
      id,
      label: `Table ${id.slice(1)}`,
      party: party({ id: `v${id.slice(1)}`, tableIds: [id], ...partyOver }),
      ...over,
    });
  const calm = (el: TillFloorScreen, id = "t2") => card(el, id).classList.contains("calm");
  const nothingNeeded = (el: TillFloorScreen, id = "t2") =>
    card(el, id).querySelector<HTMLElement>("[data-nothing-needed]");

  it("says Nothing needed, muted, with a check, on a seated table that needs nothing", async () => {
    const { el, host } = await mountFloor([table()]);
    host.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-color-table-calm-edge", "rgb(7, 8, 9)");
    host.style.setProperty("--wt-color-primary-disabled", "rgb(13, 14, 15)");
    host.style.setProperty("--wt-color-primary", "rgb(10, 11, 12)");
    const line = nothingNeeded(el)!;
    expect(line.textContent!.trim()).toBe("Nothing needed");
    const icon = line.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "wt-icon[name=floor-check]",
    )!;
    await icon.updateComplete;
    const svg = icon.shadowRoot!.querySelector("svg")!;
    expect(svg.querySelector("path")).not.toBeNull();
    expect(getComputedStyle(line).color).toBe("rgb(1, 2, 3)");
    expect(getComputedStyle(svg).fill).toBe("rgb(1, 2, 3)");
    expect(calm(el)).toBe(true);
    expect(groupOf(el)).toBe("1 table seated, nothing needed");
    expect(getComputedStyle(card(el)).borderLeftColor).toBe("rgb(7, 8, 9)");
  });

  it("gives a table a row, and no folded card, once anything is needed", async () => {
    const draft = {
      billId: "bill-1",
      billNumber: 1,
      ownerId: "p-alex",
      ownerName: "Alex",
      lineCount: 2,
      savedAt: "2026-10-26T12:00:00.000Z",
    };
    const ids = ["t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9"];
    const { el } = await mountFloor(
      [
        seated("t2", { timingBand: "overdue" }),
        seated("t3", {
          signals: [{ kind: "held_unavailable", groupId: "g3", lineNames: ["Steak"] }],
        }),
        seated("t4", {}, { reminder: { groupId: "g4", dueAt: past } }),
        seated("t5", { signals: [{ kind: "bill_requested", requestedAt: past }] }),
        seated("t6", { readyToServe: 1 }),
        seated("t7", { signals: [noOrderWarning()] }),
        seated("t8", {}, { unsentDrafts: [draft] }),
        seated("t9", { timingBand: "fresh", signals: [longWait("warm")] }),
      ],
      { reducedMotion: false },
    );
    expect(ids.map((id) => [id, card(el, id), rowsOf(el, id).map(({ job }) => job)])).toEqual([
      ["t2", null, ["overdue"]],
      ["t3", null, ["unavailable"]],
      ["t4", null, ["fire"]],
      ["t5", null, ["bill"]],
      ["t6", null, ["ready"]],
      ["t7", null, ["table-warning"]],
      ["t8", null, ["not-sent"]],
      ["t9", null, ["waiting"]],
    ]);
  });

  it("a held course counting down keeps a row of its own, not a folded card", async () => {
    const { el } = await mountFloor([
      table({
        signals: [{ kind: "held", count: 2 }],
        party: party({ reminder: { groupId: "g2", dueAt: ahead } }),
      }),
    ]);
    expect(card(el)).toBeNull();
    expect(rowsOf(el)).toEqual([{ job: "held", words: "Held · fire in 10 min", marks: [] }]);
  });

  it("a paid party needing nothing shows Paid and Nothing needed", async () => {
    const { el } = await mountFloor([
      table({ hasOpenTab: false, party: party({ outstanding: "0.00" }) }),
    ]);
    expect(card(el).querySelector("[data-paid]")).not.toBeNull();
    expect(nothingNeeded(el)).not.toBeNull();
    expect(card(el).querySelector(".badges")!.firstElementChild).toBe(nothingNeeded(el));
    expect(calm(el)).toBe(true);
  });

  it("a free table is not calm and says Free", async () => {
    const { el } = await mountFloor([
      table({
        state: "free",
        condition: "free",
        hasOpenTab: false,
        tabLineCount: undefined,
        tabTotal: undefined,
        party: null,
      }),
    ]);
    expect(calm(el)).toBe(false);
    expect(nothingNeeded(el)).toBeNull();
    expect(groupOf(el)).toBe("1 table free");
    expect(card(el).textContent).toContain("Free");
  });

  it("says it in Spanish", async () => {
    setLocale("es");
    try {
      const { el } = await mountFloor([table()]);
      expect(nothingNeeded(el)!.textContent!.trim()).toBe(es["floor.nothing_needed"]);
    } finally {
      setLocale("en");
    }
  });

  it("paints Reserved on the map's reserved tokens", async () => {
    const { el, host } = await mountFloor([
      table({
        state: "free",
        condition: "free",
        hasOpenTab: false,
        party: null,
        nextReservation: { time: "21:30" },
      }),
    ]);
    expect(groupOf(el)).toBe("1 table free");
    expect(card(el).querySelector("[data-reserved]")!.textContent!.trim()).toBe("Reserved 21:30");
    host.style.setProperty("--wt-color-table-reserved", "rgb(7, 8, 9)");
    host.style.setProperty("--wt-color-on-table-reserved", "rgb(10, 11, 12)");
    host.style.setProperty("--wt-color-surface-raised", "rgb(13, 14, 15)");
    host.style.setProperty("--wt-color-text", "rgb(16, 17, 18)");
    host.style.setProperty("--wt-color-primary", "rgb(19, 20, 21)");
    const chip = getComputedStyle(card(el).querySelector("[data-reserved]")!);
    expect(chip.backgroundColor).toBe("rgb(7, 8, 9)");
    expect(chip.borderTopColor).toBe("rgb(7, 8, 9)");
    expect(chip.color).toBe("rgb(10, 11, 12)");
  });
});
