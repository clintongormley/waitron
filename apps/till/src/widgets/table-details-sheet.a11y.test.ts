import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./table-details-sheet.js";
import type { TillTableDetailsSheet } from "./table-details-sheet.js";
import type { TableState } from "../api/floor-api.js";
import { noOrderWarning, quietWarning } from "../../test/table-warning.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
beforeEach(() => setLocale("es-ES"));

function table(over: Partial<TableState> & { enRoute?: number } = {}): TableState {
  return {
    id: "t1",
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

const everything = table({
  state: "open-tab",
  condition: "held",
  hasOpenTab: true,
  pendingToServe: 6,
  readyToServe: 3,
  enRoute: 1,
  pendingDeliveries: 2,
  nextReservation: { time: "20:30" },
  signals: [
    noOrderWarning(),
    { kind: "long_wait", band: "overdue" },
    { kind: "held_unavailable", groupId: "g1", lineNames: ["Croquetas"] },
    { kind: "bill_requested", requestedAt: "2026-10-10T11:00:00Z" },
  ],
  party: {
    kitchenNote: { scope: { partyId: "p1" }, note: null, revision: 0, ownerRevision: 1 },
    id: "p1",
    revision: 1,
    guestCount: 4,
    state: "open",
    name: "Ana",
    displayName: "Ana",
    openingBillId: null,
    outstanding: "47.50",
    billCount: 2,
    tableIds: ["t1"],
    unsentDrafts: [
      {
        billId: "bill-1",
        billNumber: 1,
        ownerId: "p-luis",
        ownerName: "Luis",
        lineCount: 2,
        savedAt: "2026-10-26T12:00:00.000Z",
      },
    ],
    reminder: { groupId: "g1", dueAt: "2026-10-10T11:00:00Z" },
  },
});

const placed: TableState["today"] = {
  placement: { x: 10, y: 10, width: 8, height: 8, shape: "rect", rotation: 0 },
  seats: 4,
  fixed: false,
  takenOff: false,
  joinId: null,
  joinSeats: null,
  zoneRevision: 0,
};

describe.each(["light", "dark"] as const)("till-table-details-sheet a11y (%s theme)", (theme) => {
  const cases: [string, TableState][] = [
    ["a free table", table()],
    ["a seated party with everything", everything],
    ["a table needing clearing", table({ condition: "needs_clearing" })],
  ];
  it.each(cases)("has no violations for %s", async (_name, shown) => {
    const { host } = await mountWidget<TillTableDetailsSheet>(
      "till-table-details-sheet",
      {
        table: shown,
        heading: "Terraza 4",
        now: Date.parse("2026-10-10T12:00:00Z"),
        primary:
          shown.condition === "needs_clearing"
            ? { label: "floor.mark_cleared", run: () => {} }
            : undefined,
      },
      theme,
    );
    await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
    await expectNoA11yViolations(host);
  });

  it("has no violations for an order warning with Snooze", async () => {
    const { el, host } = await mountWidget<TillTableDetailsSheet>(
      "till-table-details-sheet",
      {
        table: everything,
        heading: "Terraza 4",
        now: Date.parse("2026-10-10T12:00:00Z"),
        canSnoozeWarnings: true,
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-warning-snooze]")).not.toBeNull();
    await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
    await expectNoA11yViolations(host);
  });

  it("has no violations for a quiet table's warning with Snooze and Checked", async () => {
    const { el, host } = await mountWidget<TillTableDetailsSheet>(
      "till-table-details-sheet",
      {
        table: { ...everything, signals: [quietWarning()] },
        heading: "Terraza 4",
        now: Date.parse("2026-10-10T12:00:00Z"),
        canSnoozeWarnings: true,
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-warning-snooze]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-warning-checked]")).not.toBeNull();
    await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
    await expectNoA11yViolations(host);
  });

  it("has no violations for a table shown under today's name", async () => {
    const { el, host } = await mountWidget<TillTableDetailsSheet>(
      "till-table-details-sheet",
      { table: table({ today: placed }), heading: "Window", savedName: "Terraza 4", actions: true },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-saved-name]")).not.toBeNull();
    await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
    await expectNoA11yViolations(host);
  });

  const withActions: [string, TableState][] = [
    ["a free table's actions", table({ today: placed })],
    ["a merge's actions", table({ today: { ...placed, joinId: "j1", joinSeats: 8 } })],
  ];
  it.each(withActions)("has no violations for %s", async (_name, shown) => {
    const { el, host } = await mountWidget<TillTableDetailsSheet>(
      "till-table-details-sheet",
      { table: shown, heading: "Terraza 4", actions: true },
      theme,
    );
    expect(el.shadowRoot!.querySelectorAll("[data-today-action]").length).toBeGreaterThan(0);
    await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
    await expectNoA11yViolations(host);
  });
});
