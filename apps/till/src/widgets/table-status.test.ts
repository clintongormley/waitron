import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { noOrderWarning, toCorrect } from "../../test/table-warning.js";
import { readyCount } from "../state/floor-look.js";
import { setLocale } from "../i18n/t.js";
import "./table-status.js";
import type { TillTableWarningBand } from "./table-status.js";
import { warningAnswerKey } from "../state/warning-replies.js";
import type { TableParty, TableState } from "../api/floor-api.js";

afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});
beforeEach(() => setLocale("en"));

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "p1" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 1,
    },
    id: "p1",
    revision: 1,
    guestCount: null,
    state: "open",
    name: null,
    displayName: "4",
    openingBillId: null,
    outstanding: "0.00",
    billCount: 1,
    tableIds: ["t4"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function table(over: Partial<TableState> = {}): TableState {
  return {
    id: "t4",
    label: "4",
    zoneId: "z1",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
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

/** A seated row of `of`. */
const row = (of: TableParty, over: Partial<TableState> = {}) => table({ party: of, ...over });

const billRequested = { kind: "bill_requested" as const, requestedAt: "2026-10-10T11:00:00Z" };

const band = (el: TillTableWarningBand) =>
  el.shadowRoot?.querySelector("[data-table-warning-band]");
const words = (el: TillTableWarningBand) => band(el)?.firstElementChild?.textContent?.trim();
const mountBand = (over: Partial<TillTableWarningBand>, theme?: "light" | "dark") =>
  mountWidget<TillTableWarningBand>("till-table-warning-band", over, theme);
it.each([true, false])(
  "puts the quiet-table warning below Forgotten with answer permission %s",
  async (canAnswerWarnings) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-10T11:10:00Z"));
    const p = party();
    const { el } = await mountBand({
      party: p,
      tables: [
        row(p, {
          timingBand: "forgotten",
          signals: [{ kind: "quiet_table", dueAt: "2026-10-10T11:00:00Z" }],
        }),
      ],
      canAnswerWarnings,
    });
    const bands = [...el.shadowRoot!.querySelectorAll("[data-table-warning-band]")];
    expect(
      bands.map((strip) => [
        strip.getAttribute("data-fill"),
        strip.firstElementChild?.textContent?.trim(),
        strip.querySelector("wt-button")?.textContent?.trim() ?? null,
      ]),
    ).toEqual([
      ["danger", "Forgotten", null],
      ["warning", "Check the table · 10 min", canAnswerWarnings ? "Snooze 5 min" : null],
    ]);
  },
);

it("keeps the answers on their own line under the words in a wide band", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-10T11:10:00Z"));
  const p = party();
  const { el, host } = await mountBand({
    party: p,
    tables: [row(p, { signals: [{ kind: "quiet_table", dueAt: "2026-10-10T11:00:00Z" }] })],
    canAnswerWarnings: true,
  });
  host.style.width = "900px";
  await el.updateComplete;
  const strip = band(el)!;
  const text = strip.firstElementChild!.getBoundingClientRect();
  const answers = [...strip.querySelectorAll("wt-button")];
  expect(answers).toHaveLength(2);
  for (const answer of answers)
    expect(answer.getBoundingClientRect().top).toBeGreaterThanOrEqual(text.bottom - 1);
});

it("disables both answers while an answer to the party's shown deadline is pending", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-10T11:10:00Z"));
  const p = party();
  const dueAt = "2026-10-10T11:00:00Z";
  const { el } = await mountBand({
    party: p,
    tables: [row(p, { signals: [{ kind: "quiet_table", dueAt }] })],
    canAnswerWarnings: true,
    answeringWarnings: new Set([
      warningAnswerKey({ partyId: "p1", dueAt: "2026-10-10T10:55:00Z" }),
    ]),
  });
  const disabled = () =>
    [...band(el)!.querySelectorAll<HTMLButtonElement>("wt-button")].map((each) => each.disabled);
  expect(disabled()).toEqual([false, false]);
  el.answeringWarnings = new Set([warningAnswerKey({ partyId: "p1", dueAt })]);
  await el.updateComplete;
  expect(disabled()).toEqual([true, true]);
});

it("updates the call age while the order stays open", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-10-10T11:04:59Z"));
  const p = party();
  const { el } = await mountBand({
    party: p,
    tables: [row(p, { signals: [{ kind: "calling", dueAt: "2026-10-10T11:00:00Z" }] })],
  });
  expect(words(el)).toBe("Calling · 4 min ago");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(words(el)).toBe("Calling · 5 min ago");
});

it("updates the warning’s elapsed minutes while the order stays open", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-10-10T11:04:59Z"));
  const p = party();
  const { el } = await mountBand({
    party: p,
    tables: [row(p, { signals: [noOrderWarning("2026-10-10T11:00:00Z")] })],
  });
  expect(words(el)).toBe("Take the order · 4 min ago");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(words(el)).toBe("Take the order · 5 min ago");
});

describe("till-table-warning-band", () => {
  it("reads a merge's band from all of the party's tables, in its table order", async () => {
    const p = party({ tableIds: ["t5", "t4"] });
    const { el } = await mountBand({
      party: p,
      tables: [
        table({ id: "t9", state: "free", condition: "free", hasOpenTab: false }),
        row(p, { id: "t3" }),
        row(p, { id: "t4", pendingToServe: 3 }),
        row(p, { id: "t5", pendingToServe: 3, signals: [billRequested] }),
        row(party({ id: "p2" }), { id: "t6", readyToServe: 9 }),
      ],
    });
    expect(words(el)).toBe("Bill requested");
    expect(band(el)?.getAttribute("data-fill")).toBe("bill");
  });

  it("a re-read updates the band's dish count", async () => {
    const p = party();
    const { el } = await mountBand({ party: p, tables: [row(p, { readyToServe: 1 })] });
    expect(words(el)).toBe("1 ready");
    const reread = row(p, { readyToServe: 3 });
    el.tables = [reread];
    await el.updateComplete;
    expect(words(el)).toBe("3 ready");
  });

  it("the band shows the collection icon ahead of an overdue wait", async () => {
    const p = party();
    const overdue = { kind: "long_wait" as const, band: "overdue" as const };
    const { el } = await mountBand({
      party: p,
      tables: [row(p, { readyToServe: 2, signals: [overdue] })],
    });
    expect(band(el)!.querySelector('wt-icon[name="floor-ready"]')).not.toBeNull();
    expect(words(el)).toBe("2 ready");
  });

  it("keeps Ready on the open order after refresh", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = party();
    const tables = [row(p, { readyToServe: 1 })];
    const { el: strip } = await mountBand({ party: p, tables });
    expect(words(strip)).toBe("1 ready");
    strip.tables = [row(p, { readyToServe: 2 })];
    await strip.updateComplete;
    vi.advanceTimersByTime(4_001);
    await strip.updateComplete;
    expect(words(strip)).toBe("2 ready");
  });

  it("says one dish ready, and a merge's ready dishes once", async () => {
    const p = party({ tableIds: ["t4", "t5"] });
    const { el } = await mountBand({
      party: p,
      tables: [row(p, { id: "t4", readyToServe: 1 }), row(p, { id: "t5", readyToServe: 1 })],
    });
    expect(words(el)).toBe("1 ready");
  });

  it("shows the ready dishes in Spanish", async () => {
    setLocale("es-ES");
    const p = party();
    const { el } = await mountBand({ party: p, tables: [row(p, { readyToServe: 2 })] });
    expect(words(el)).toBe("2 listos");
  });

  it("names the station in the band and counts its ready dishes", async () => {
    const p = party();
    const { el } = await mountBand({
      party: p,
      tables: [
        row(p, {
          readyToServe: 150,
          signals: [
            {
              kind: "ready",
              byStation: [
                {
                  stationId: "k",
                  stationName: "Kitchen",
                  count: 1,
                  oldestReadyAt: null,
                  readyWarningAfterMinutes: 3,
                },
              ],
            },
          ],
        }),
      ],
    });
    expect(readyCount(el.tables[0]!)).toBe(1);
    expect(words(el)).toBe("Collect from Kitchen");
  });

  it("says one ready dish in Spanish", async () => {
    setLocale("es-ES");
    const p = party();
    const { el } = await mountBand({ party: p, tables: [row(p, { readyToServe: 1 })] });
    expect(words(el)).toBe("1 listo");
  });
});

for (const theme of ["light", "dark"] as const) {
  for (const [over, label, token] of [
    [{ signals: [billRequested] }, "Bill requested", "--wt-color-tab-bill-tint"],
    [{ signals: [], readyToServe: 2 }, "2 ready", "--wt-color-tab-ready-tint"],
    [{ signals: [billRequested], readyToServe: 2 }, "2 ready", "--wt-color-tab-bill-tint"],
    [
      { signals: [billRequested], readyToServe: 2, timingBand: "forgotten" },
      "2 ready",
      "--wt-color-tab-danger-tint",
    ],
  ] as const) {
    it(`paints ${label} with its signal colour in ${theme}`, async () => {
      const p = party();
      const { el, host } = await mountBand(
        {
          party: p,
          tables: [row(p, { ...over, signals: [...over.signals] })],
        },
        theme,
      );
      expect(words(el)).toBe(label);
      const control = document.createElement("span");
      control.style.backgroundColor = `var(${token})`;
      host.appendChild(control);
      expect(getComputedStyle(band(el)!).backgroundColor).toBe(
        getComputedStyle(control).backgroundColor,
      );
    });
  }
}

it("leaves Bill requested and both Check answers when courses show the delay", async () => {
  const p = party();
  const { el } = await mountBand({
    party: p,
    canAnswerWarnings: true,
    courseWaitsShown: true,
    tables: [
      row(p, {
        timingBand: "forgotten",
        signals: [
          billRequested,
          { kind: "long_wait", band: "forgotten" },
          { kind: "quiet_table", dueAt: new Date().toISOString() },
        ],
      }),
    ],
  });
  const strips = el.shadowRoot!.querySelectorAll("[data-table-warning-band]");
  expect(strips[0]!.textContent).toContain("Bill requested");
  expect(strips[1]!.textContent).toContain("Check the table");
  expect(strips[1]!.querySelectorAll("wt-button")).toHaveLength(2);
});

it("keeps each guest answer below Forgotten on the order", async () => {
  const p = party({ guestCount: 2 });
  const dueAt = new Date().toISOString();
  const { el } = await mountBand({
    party: p,
    canAnswerWarnings: true,
    tables: [
      row(p, {
        timingBand: "forgotten",
        signals: [
          { kind: "sat_down", dueAt },
          { kind: "calling", dueAt },
          { kind: "allergy", dueAt },
        ],
      }),
    ],
  });
  expect(
    [...el.shadowRoot!.querySelectorAll("wt-button")].map((b) =>
      b.getAttribute("aria-label")?.replace(/\s+/g, " "),
    ),
  ).toEqual(["On my way · Calling · just now", "OK · Allergy alert", "OK · Sat down · 2 guests"]);
});

it("leaves a receipt to correct off the order's own band", async () => {
  const p = party();
  const { el } = await mountBand({ party: p, tables: [row(p, { signals: [toCorrect()] })] });
  expect(band(el)).toBeNull();
});
