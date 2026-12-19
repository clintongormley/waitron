import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { noOrderWarning } from "../../test/table-warning.js";
import { readyCount } from "../state/floor-look.js";
import { setLocale } from "../i18n/t.js";
import { CLOSED_NOTICE_GUARD_MS } from "./table-status.js";
import type { TillTableStatus, TillTableWarningBand } from "./table-status.js";
import { warningAnswerKey } from "../state/warning-replies.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import type { WtToast } from "@waitron/ui";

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

async function mount(over: Partial<TillTableStatus> = {}) {
  return mountWidget<TillTableStatus>("till-table-status", over);
}

const band = (el: TillTableWarningBand) =>
  el.shadowRoot?.querySelector("[data-table-warning-band]");
const words = (el: TillTableWarningBand) => band(el)?.firstElementChild?.textContent?.trim();
const mountBand = (over: Partial<TillTableWarningBand>, theme?: "light" | "dark") =>
  mountWidget<TillTableWarningBand>("till-table-warning-band", over, theme);
const toast = (el: TillTableStatus) =>
  el.shadowRoot!.querySelector<WtToast>("wt-toast[data-flash-notice]");
const toastMessage = (el: TillTableStatus) =>
  toast(el)!.shadowRoot!.querySelector<HTMLButtonElement>("button.message");
const closeButton = (el: TillTableStatus) =>
  toast(el)!.shadowRoot!.querySelector<HTMLButtonElement>("button.close");

async function settled(el: TillTableStatus): Promise<void> {
  await el.updateComplete;
  const notice = toast(el);
  if (notice) await notice.updateComplete;
}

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

describe("till-table-status", () => {
  it("draws nothing without a party or without its table", async () => {
    const p = party();
    const { el } = await mount({ party: null, tables: [row(p)] });
    expect(el.shadowRoot!.children.length).toBe(0);
    el.party = p;
    el.tables = [row(party({ id: "p2" }))];
    await el.updateComplete;
    expect(el.shadowRoot!.children.length).toBe(0);
  });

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

  it("flashes only the bill request even when dishes are ready", async () => {
    const p = party();
    const { el } = await mount({
      party: p,
      tables: [row(p, { readyToServe: 2, signals: [billRequested] })],
    });
    await settled(el);
    expect(toast(el)!.open).toBe(true);
    expect(toast(el)!.message).toBe("Bill requested");
    expect(toast(el)!.tone).toBe("info");
  });

  it("keeps Ready on the open order without a timed notice on entry or refresh", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = party();
    const tables = [row(p, { readyToServe: 1 })];
    const { el } = await mount({ party: p, tables });
    const { el: strip } = await mountBand({ party: p, tables });
    await settled(el);
    expect(toast(el)!.open).toBe(false);
    expect(words(strip)).toBe("1 ready");
    el.tables = [row(p, { readyToServe: 2 })];
    strip.tables = el.tables;
    await settled(el);
    await strip.updateComplete;
    expect(toast(el)!.open).toBe(false);
    vi.advanceTimersByTime(4_001);
    await strip.updateComplete;
    expect(words(strip)).toBe("2 ready");
    expect(toast(el)!.open).toBe(false);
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

  it("does not flash for a forgotten order", async () => {
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { timingBand: "forgotten" })] });
    await settled(el);
    expect(toast(el)!.open).toBe(false);
    expect(toast(el)!.message).toBe("");
  });

  it("a forgotten wait signal leaves Bill requested alone in the notice", async () => {
    const p = party();
    const forgotten = { kind: "long_wait" as const, band: "forgotten" as const };
    const { el } = await mount({
      party: p,
      tables: [row(p, { timingBand: "fresh", signals: [forgotten, billRequested] })],
    });
    await settled(el);
    expect(toast(el)!.open).toBe(true);
    expect(toast(el)!.message).toBe("Bill requested");
  });

  it("flashes nothing when nothing is urgent", async () => {
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { pendingToServe: 2 })] });
    await settled(el);
    expect(toast(el)!.open).toBe(false);
  });

  it("the notice goes on its own after 4 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    vi.advanceTimersByTime(3_999);
    expect(toast(el)!.open).toBe(true);
    vi.advanceTimersByTime(1);
    expect(toast(el)!.open).toBe(false);
  });

  it("the notice goes with a tap", async () => {
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    toastMessage(el)!.click();
    expect(toast(el)!.open).toBe(false);
  });

  it("the open notice blocks nothing outside itself", async () => {
    const p = party();
    const { el, host } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    const beside = document.createElement("button");
    beside.textContent = "beside";
    beside.style.position = "fixed";
    beside.style.top = "50vh";
    beside.style.left = "50vw";
    host.appendChild(beside);
    await settled(el);
    expect(toast(el)!.open).toBe(true);
    expect(el.shadowRoot!.querySelector("dialog[open]")).toBeNull();
    const box = beside.getBoundingClientRect();
    expect(document.elementFromPoint(box.left + 2, box.top + 2)).toBe(beside);
  });

  it.each([
    ["goes on its own", () => vi.advanceTimersByTime(4_000)],
    ["goes with a tap on its close", (el: TillTableStatus) => closeButton(el)!.click()],
    [
      "is cleared by a re-read",
      (el: TillTableStatus) => (el.tables = [row(el.party!, { pendingToServe: 2 })]),
    ],
  ])("a notice that %s keeps its open size for a moment, then lets it go", async (_, close) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    const open = toast(el)!.getBoundingClientRect();
    expect(open.height).toBeGreaterThan(0);

    close(el);
    await settled(el);
    expect(toast(el)!.open).toBe(false);
    const kept = toast(el)!.getBoundingClientRect();
    expect([kept.width, kept.height]).toEqual([open.width, open.height]);

    vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);
    expect(toast(el)!.getBoundingClientRect().height).toBe(0);
  });

  it("a re-read just after the notice closes keeps the closed notice's size", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    const open = toast(el)!.getBoundingClientRect();
    closeButton(el)!.click();
    await settled(el);

    el.tables = [row(p, { pendingToServe: 2 })];
    await settled(el);
    const kept = toast(el)!.getBoundingClientRect();
    expect([kept.width, kept.height]).toEqual([open.width, open.height]);
  });

  it("a notice taken off the page while it keeps its size keeps none once put back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = party();
    const { el, host } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    closeButton(el)!.click();
    await settled(el);
    expect(toast(el)!.getBoundingClientRect().height).toBeGreaterThan(0);

    el.remove();
    el.tables = [row(p, { pendingToServe: 2 })];
    host.appendChild(el);
    await settled(el);
    expect(toast(el)!.open).toBe(false);
    expect(toast(el)!.getBoundingClientRect().height).toBe(0);
    vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);
    expect(toast(el)!.getBoundingClientRect().height).toBe(0);
  });

  it("does not flash again for the same party, and does for another", async () => {
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    toastMessage(el)!.click();
    expect(toast(el)!.open).toBe(false);

    const same = party();
    el.party = same;
    el.tables = [row(same, { signals: [billRequested] })];
    await settled(el);
    expect(toast(el)!.open).toBe(false);

    const other = party({ id: "p2" });
    el.party = other;
    el.tables = [row(other, { signals: [billRequested] })];
    await settled(el);
    expect(toast(el)!.open).toBe(true);
    expect(toast(el)!.message).toBe("Bill requested");
  });

  it("closes the notice when the next party has nothing to flash", async () => {
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    expect(toast(el)!.message).toBe("Bill requested");
    expect(toast(el)!.open).toBe(true);

    const quiet = party({ id: "p2" });
    el.party = quiet;
    el.tables = [row(quiet)];
    await settled(el);
    expect(toast(el)!.open).toBe(false);
  });

  it("closes the notice when a re-read leaves the party nothing to flash", async () => {
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    expect(toast(el)!.open).toBe(true);

    el.tables = [row(p, { pendingToServe: 2 })];
    await settled(el);
    expect(toast(el)!.open).toBe(false);
  });

  it("flashes a party whose table arrives in a later read", async () => {
    const p = party();
    const { el } = await mount({ party: p, tables: [] });
    expect(toast(el)).toBeNull();
    el.tables = [row(p, { signals: [billRequested] })];
    await settled(el);
    expect(toast(el)!.open).toBe(true);
  });

  it("removes the notice's space when its table disappears", async () => {
    const p = party();
    const { el } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    expect(el.hasAttribute("open")).toBe(true);
    el.tables = [];
    await settled(el);
    expect(toast(el)).toBeNull();
    expect(el.hasAttribute("open")).toBe(false);
  });

  it("flashes the same party again after being put back on the page", async () => {
    const p = party();
    const { el, host } = await mount({ party: p, tables: [row(p, { signals: [billRequested] })] });
    await settled(el);
    toastMessage(el)!.click();
    el.remove();
    host.appendChild(el);
    await settled(el);
    expect(toast(el)!.open).toBe(true);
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
