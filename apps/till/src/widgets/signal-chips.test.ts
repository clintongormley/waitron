import { beforeEach, describe, expect, it } from "vitest";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import type { TableSignal } from "@waitron/shared";
import { noOrderWarning, toCorrect } from "../../test/table-warning.js";
import { chipState, heldChip, signalChips } from "./signal-chips.js";

const now = Date.parse("2026-09-30T20:00:00.000Z");

beforeEach(() => setLocale("en"));

describe("signalChips", () => {
  it("gives no chip for the signals the floor marks in its own way", () => {
    expect(
      signalChips([
        { kind: "unsent_draft", ownerNames: ["Alex"] },
        { kind: "release_due", groupId: "g2", dueAt: "2026-09-30T20:00:00.000Z" },
        { kind: "needs_clearing", since: "2026-09-30T20:00:00.000Z" },
        toCorrect(),
      ]),
    ).toEqual([]);
  });

  it("gives no chip for held dishes, which the floor draws with their countdown", () => {
    expect(signalChips([{ kind: "held", count: 2 }])).toEqual([]);
  });

  it("says a forgotten wait unless the caller already shows its own Forgotten mark", () => {
    const forgotten = [{ kind: "long_wait" as const, band: "forgotten" as const }];
    expect(signalChips(forgotten)).toEqual([
      { key: "long-wait", text: "Forgotten", tone: "danger", icon: "floor-timer" },
    ]);
    expect(signalChips(forgotten, { forgottenShown: true })).toEqual([]);
  });

  it.each<[string, TableSignal, string]>([
    ["wait", { kind: "long_wait", band: "warm" }, "floor-timer"],
    ["unavailable", { kind: "held_unavailable", groupId: "g2", lineNames: ["Steak"] }, "floor-out"],
    [
      "bill requested",
      { kind: "bill_requested", requestedAt: "2026-09-30T19:59:00.000Z" },
      "floor-bill",
    ],
    [
      "ready",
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
      "floor-ready",
    ],
  ])("draws the %s chip with its icon", (_name, signal, icon) => {
    expect(signalChips([signal]).map((chip) => chip.icon)).toEqual([icon]);
  });

  it("says an overdue wait is late, in amber", () => {
    expect(signalChips([{ kind: "long_wait", band: "overdue" }])).toEqual([
      { key: "long-wait", text: "Late", tone: "warning", icon: "floor-timer" },
    ]);
  });

  it.each([
    ["en", "Food on its way"],
    ["es", "Platos en camino"],
  ])("says a short wait is food on its way, in grey (%s)", (locale, text) => {
    setLocale(locale);
    expect(signalChips([{ kind: "long_wait", band: "warm" }])).toEqual([
      { key: "long-wait", text, tone: "muted", icon: "floor-timer" },
    ]);
  });

  it("draws the order warning with a timer", () => {
    expect(signalChips([noOrderWarning(new Date(now - 300_000).toISOString())], { now })).toEqual([
      {
        key: "table-warning",
        text: "Take the order · 5 min ago",
        tone: "warning",
        icon: "floor-timer",
      },
    ]);
  });

  it("gives the order warning its name before a clock is supplied", () => {
    expect(signalChips([noOrderWarning()])[0]?.text).toBe("Take the order");
  });
});

describe("chipState", () => {
  it("puts every chip signalChips gives, and the held chip, in its table state", () => {
    const signals: TableSignal[] = [
      noOrderWarning(),
      {
        kind: "ready",
        byStation: [
          {
            stationId: "bar",
            stationName: "Bar",
            count: 3,
            oldestReadyAt: null,
            readyWarningAfterMinutes: 3,
          },
          {
            stationId: "kitchen",
            stationName: "Kitchen",
            count: 1,
            oldestReadyAt: null,
            readyWarningAfterMinutes: 3,
          },
        ],
      },
      { kind: "long_wait", band: "overdue" },
      { kind: "held_unavailable", groupId: "g2", lineNames: ["Steak"] },
      { kind: "bill_requested", requestedAt: "2026-09-30T19:59:00.000Z" },
    ];
    expect(signalChips(signals, { now }).map((chip) => chipState(chip, signals))).toEqual([
      "table-warning",
      "ready",
      "ready",
      "overdue",
      "unavailable",
      "bill",
    ]);
    const held = heldChip([{ kind: "held", count: 2 }], Number.POSITIVE_INFINITY, 0);
    expect(held && chipState(held, [{ kind: "held", count: 2 }])).toBe("held");
  });

  it("reads a long wait's band from its signal", () => {
    const warm: TableSignal[] = [{ kind: "long_wait", band: "warm" }];
    const forgotten: TableSignal[] = [{ kind: "long_wait", band: "forgotten" }];
    const [warmChip] = signalChips(warm);
    const [forgottenChip] = signalChips(forgotten);
    expect(warmChip && chipState(warmChip, warm)).toBe("waiting");
    expect(forgottenChip && chipState(forgottenChip, forgotten)).toBe("forgotten");
  });

  it("gives no state for a chip it does not know", () => {
    expect(chipState({ key: "something-else", text: "x", tone: "muted" }, [])).toBeUndefined();
    expect(chipState({ key: "long-wait", text: "x", tone: "warning" }, [])).toBeUndefined();
  });
});

describe("heldChip", () => {
  const now = Date.UTC(2026, 9, 20, 20);
  const held = (count: number) => [{ kind: "held" as const, count }];

  it("gives no chip without held dishes", () => {
    expect(heldChip([noOrderWarning()], now + 240_000, now)).toBeNull();
    expect(heldChip([], Number.POSITIVE_INFINITY, now)).toBeNull();
  });

  it("gives no chip once the dishes are due, which the Time to fire mark shows instead", () => {
    expect(heldChip(held(2), now, now)).toBeNull();
    expect(heldChip(held(2), now - 60_000, now)).toBeNull();
  });

  it("says how many dishes are held when they have no time to fire", () => {
    expect(heldChip(held(2), Number.POSITIVE_INFINITY, now)).toEqual({
      key: "held",
      text: "Held 2",
      tone: "muted",
      icon: "floor-held",
    });
  });

  it("counts down to the time to fire in whole minutes, rounded up", () => {
    expect(heldChip(held(2), now + 240_000, now)?.text).toBe("Held 2 · fire in 4 min");
    expect(heldChip(held(1), now + 1, now)?.text).toBe("Held 1 · fire in 1 min");
  });

  it("says it in Spanish", () => {
    setLocale("es");
    try {
      expect(heldChip(held(2), now + 240_000, now)?.text).toBe(
        es["floor.held_fire_in"].replace("{n}", "2").replace("{m}", "4"),
      );
      expect(heldChip(held(1), Number.POSITIVE_INFINITY, now)?.text).toBe(es["floor.held_one"]);
    } finally {
      setLocale("en");
    }
  });
});

it("marks new guests and allergies as needing staff", () => {
  const dueAt = new Date().toISOString();
  expect(
    signalChips([
      { kind: "sat_down", dueAt },
      { kind: "allergy", dueAt },
    ]).map((c) => c.tone),
  ).toEqual(["warning", "warning"]);
});
