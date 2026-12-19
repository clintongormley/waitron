import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FloorMapFill } from "@waitron/ui";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./table-status.js";
import type { TillTableStatus, TillTableWarningBand } from "./table-status.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { noOrderWarning } from "../../test/table-warning.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
beforeEach(() => setLocale("es-ES"));

const party: TableParty = {
  kitchenNote: { scope: { partyId: "p1" }, note: null, revision: 0, ownerRevision: 1 },
  id: "p1",
  revision: 1,
  guestCount: 4,
  state: "open",
  name: "Ana",
  displayName: "Ana",
  openingBillId: null,
  outstanding: "47.50",
  billCount: 1,
  tableIds: ["t1"],
  unsentDrafts: [],
  reminder: null,
};

function table(over: Partial<TableState> = {}): TableState {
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
    party,
    shortName: over.label ?? "4",
    ...over,
  };
}

const seated = { state: "open-tab" as const, condition: "held" as const, hasOpenTab: true };

const forFill = {
  danger: table({ ...seated, timingBand: "forgotten" }),
  warning: table({
    ...seated,
    signals: [{ kind: "held_unavailable", groupId: "g1", lineNames: ["Steak"] }],
  }),
  bill: table({
    ...seated,
    signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T11:00:00Z" }],
  }),
  ready: table({ ...seated, readyToServe: 2 }),
} satisfies Partial<Record<FloorMapFill, TableState>>;

const BAND_FILLS = Object.keys(forFill) as (keyof typeof forFill)[];

describe.each(["light", "dark"] as const)("till-table-status a11y (%s theme)", (theme) => {
  it.each(BAND_FILLS)("has no violations for the %s band", async (fill) => {
    const { el, host } = await mountWidget<TillTableWarningBand>(
      "till-table-warning-band",
      { party, tables: [forFill[fill]] },
      theme,
    );
    expect(
      el.shadowRoot!.querySelector(`[data-table-warning-band][data-fill="${fill}"]`),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("says to take the order on the band, with the timer, and has no violations", async () => {
    const { el, host } = await mountWidget<TillTableWarningBand>(
      "till-table-warning-band",
      {
        party,
        tables: [table({ ...seated, signals: [noOrderWarning()] })],
        canAnswerWarnings: true,
      },
      theme,
    );
    const band = el.shadowRoot!.querySelector("[data-table-warning-band]")!;
    expect(band.textContent).toContain("Tomar nota");
    expect(band.querySelector('wt-icon[name="floor-timer"]')).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations with the notice open", async () => {
    const { el, host } = await mountWidget<TillTableStatus>(
      "till-table-status",
      { party, tables: [table({ ...forFill.bill, readyToServe: 2, timingBand: "forgotten" })] },
      theme,
    );
    const notice = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      "wt-toast[data-flash-notice]",
    )!;
    await (notice as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(notice.open).toBe(true);
    await expectNoA11yViolations(host);
  });
});
