import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import "./till-floor-screen.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { TableState, TableParty, TableToday } from "../api/floor-api.js";
import type { ReleaseReminder } from "../api/kitchen-api.js";

function today(): TableToday {
  return {
    placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
  };
}

function table(over: Partial<TableState> = {}): TableState {
  return {
    id: "t4",
    label: "4",
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: null,
    shortName: over.label ?? "4",
    ...over,
  };
}

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "v1" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 3,
    },
    id: "v1",
    revision: 3,
    guestCount: 3,
    state: "open",
    name: null,
    displayName: "4",
    openingBillId: "wo-4",
    outstanding: "44.00",
    billCount: 2,
    tableIds: ["t4"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function seated(over: Partial<TableState> = {}, partyOver: Partial<TableParty> = {}): TableState {
  return table({
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    tabLineCount: 2,
    tabTotal: "14.00",
    party: party(partyOver),
    ...over,
  });
}

const now = Date.parse("2026-09-29T20:00:00.000Z");
const at = (offsetMs: number) => new Date(now + offsetMs).toISOString();
const onMap = { today: today() };
type Token = HTMLElement & { updateComplete: Promise<unknown> };

function held(reminder: ReleaseReminder | null, over: Partial<TableState> = {}): TableState {
  const id = over.id ?? "t4";
  return seated(
    { signals: [{ kind: "held", count: 2 }], ...over },
    { id: `party-${id}`, tableIds: [id], reminder },
  );
}

/** `clock: "real"` leaves the screen on its own clock. */
async function mountAt(tables: TableState[], clock: number | "real" = now) {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [
      {
        id: "z1",
        name: "Comedor",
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
    now: clock === "real" ? undefined : clock,
  });
  return el;
}

const row = (el: TillFloorScreen, id = "t4") =>
  el.shadowRoot!.querySelector<HTMLElement>(`.floor-job-rows [data-job-table="${id}"]`)!;
/** The row's job and its words. */
const jobOn = (el: TillFloorScreen, id = "t4") => [
  row(el, id).dataset.job,
  row(el, id).querySelector(".floor-job-words")!.textContent!.replace(/\s+/g, " ").trim(),
];
async function token(el: TillFloorScreen, id = "t4"): Promise<ShadowRoot> {
  const found = el.shadowRoot!.querySelector<Token>(`[data-tray-table="${id}"] wt-table-token`)!;
  await found.updateComplete;
  return found.shadowRoot!;
}
const tokenHeld = async (el: TillFloorScreen, id = "t4") =>
  (await token(el, id)).querySelector('[data-chip="held"]')?.textContent?.trim();

beforeEach(() => setLocale("en"));
afterEach(() => {
  setLocale("en");
  cleanupWidgets();
});

describe("till-floor-screen: a table holding dishes", () => {
  it("says Held with no countdown while the reminder has no time, and with reminders off", async () => {
    const tables = [
      held({ groupId: "g2", dueAt: null }),
      held(null, { id: "t5", label: "5" }),
      table({ id: "t6", label: "6", ...onMap }),
    ];
    const el = await mountAt(tables);
    for (const id of ["t4", "t5"]) {
      expect(await tokenHeld(el, id)).toBe("Held 2");
      expect((await token(el, id)).querySelector("wt-icon[name=floor-held]")).not.toBeNull();
    }
    cleanupWidgets();
    const list = await mountAt(tables.slice(0, 2));
    for (const id of ["t4", "t5"]) expect(jobOn(list, id)).toEqual(["held", "Held"]);
  });

  it("counts down on the row: Held · fire in 4 min", async () => {
    const el = await mountAt([
      held({ groupId: "g2", dueAt: at(240_000) }),
      held({ groupId: "g2", dueAt: at(1) }, { id: "t5", label: "5" }),
    ]);
    expect(jobOn(el)).toEqual(["held", "Held · fire in 4 min"]);
    expect(jobOn(el, "t5")).toEqual(["held", "Held · fire in 1 min"]);
  });

  it("turns into Fire the next course when due, and drops Held", async () => {
    const el = await mountAt([held({ groupId: "g2", dueAt: at(0) })]);
    expect(jobOn(el)).toEqual(["fire", "Fire the next course · 0 min ago"]);
    expect(row(el).textContent).not.toContain("Held");
  });

  it("shows the held chip and its countdown on an unplaced table's token", async () => {
    const el = await mountAt([
      table({ id: "t5", label: "5", ...onMap }),
      held({ groupId: "g2", dueAt: at(240_000) }),
    ]);
    expect(await tokenHeld(el)).toBe("Held 2 · fire in 4 min");
  });

  it("says it in Spanish", async () => {
    setLocale("es");
    const tables = [
      held({ groupId: "g2", dueAt: at(240_000) }),
      held(null, { id: "t5", label: "5" }),
      table({ id: "t6", label: "6", ...onMap }),
    ];
    const el = await mountAt(tables);
    expect(await tokenHeld(el)).toBe(
      es["floor.held_fire_in"].replace("{n}", "2").replace("{m}", "4"),
    );
    expect(await tokenHeld(el, "t5")).toBe(es["floor.held"].replace("{n}", "2"));
    cleanupWidgets();
    const list = await mountAt(tables.slice(0, 2));
    expect(jobOn(list)).toEqual([
      "held",
      `${es["floor.job_held"]} · ${es["floor.job_fire_in"].replace("{m}", "4")}`,
    ]);
    expect(jobOn(list, "t5")).toEqual(["held", es["floor.job_held"]]);
  });

  describe("on the screen's own clock", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.setSystemTime(now);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("redraws each minute the countdown changes, with no new floor read", async () => {
      const el = await mountAt([held({ groupId: "g2", dueAt: at(150_000) })], "real");
      const reads: unknown[] = [];
      el.addEventListener("floor-refresh", (event) => reads.push(event));
      expect(jobOn(el)).toEqual(["held", "Held · fire in 3 min"]);
      await vi.advanceTimersByTimeAsync(30_000);
      await el.updateComplete;
      expect(jobOn(el)).toEqual(["held", "Held · fire in 2 min"]);
      await vi.advanceTimersByTimeAsync(60_000);
      await el.updateComplete;
      expect(jobOn(el)).toEqual(["held", "Held · fire in 1 min"]);
      await vi.advanceTimersByTimeAsync(60_000);
      await el.updateComplete;
      expect(jobOn(el)).toEqual(["fire", "Fire the next course · 0 min ago"]);
      expect(reads).toEqual([]);
    });

    it("keeps one reminder timer however often the floor redraws", async () => {
      const el = await mountAt([held({ groupId: "g2", dueAt: at(300_000) })], "real");
      expect(vi.getTimerCount()).toBe(1);
      for (let redraw = 0; redraw < 3; redraw++) {
        el.requestUpdate();
        await el.updateComplete;
      }
      expect(vi.getTimerCount()).toBe(1);
    });

    it("keeps no timer for a held table with no time or an unreadable one", async () => {
      const el = await mountAt(
        [
          held({ groupId: "g2", dueAt: null }),
          held({ groupId: "g2", dueAt: "not a time" }, { id: "t5", label: "5" }),
        ],
        "real",
      );
      const redraws = vi.spyOn(el, "requestUpdate");
      await vi.advanceTimersByTimeAsync(120_000);
      expect(redraws).not.toHaveBeenCalled();
      expect(jobOn(el)).toEqual(["held", "Held"]);
      expect(jobOn(el, "t5")).toEqual(["held", "Held"]);
    });

    it("reads the time left now on coming back to the page", async () => {
      const el = await mountAt([held({ groupId: "g2", dueAt: at(300_000) })], "real");
      expect(jobOn(el)).toEqual(["held", "Held · fire in 5 min"]);
      const parent = el.parentElement!;
      el.remove();
      await vi.advanceTimersByTimeAsync(120_000);
      parent.append(el);
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(jobOn(el)).toEqual(["held", "Held · fire in 3 min"]);
    });
  });
});
