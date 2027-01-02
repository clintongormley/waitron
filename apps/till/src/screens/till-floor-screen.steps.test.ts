import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtFloorMap } from "@waitron/ui";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  placeGlyphsFractionally,
  revealFloorCard,
  usePhoneFont,
} from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { warningAnswerKey } from "../state/warning-replies.js";
import { noOrderWarning, quietWarning } from "../../test/table-warning.js";
import "./till-floor-screen.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { FloorZone, TableParty, TableState, TableToday } from "../api/floor-api.js";

const now = Date.parse("2026-10-22T20:00:00.000Z");
const inMinutes = (m: number) => new Date(now + m * 60_000).toISOString();

function zone(hasPlan: boolean): FloorZone {
  return {
    id: "z1",
    name: "Dining room",
    active: true,
    closesAt: null,
    closed: false,
    hasPlan,
    layoutSetName: null,
    layoutDue: null,
    serviceMode: "table_tab",
  };
}

function today(size = 2, height = size): TableToday {
  return {
    placement: { x: 2, y: 3, width: size, height, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
  };
}

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    id: "p9",
    kitchenNote: { scope: { partyId: "p9" }, note: null, revision: 0, ownerRevision: 1 },
    revision: 1,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "T9",
    openingBillId: null,
    outstanding: "0.00",
    billCount: 1,
    tableIds: ["t9"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function seated(over: Partial<TableState> = {}): TableState {
  return {
    id: "t9",
    label: "T9",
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
    signals: [],
    party: party(),
    shortName: over.label ?? "T9",
    ...over,
  };
}

async function mount(
  tables: TableState[],
  options: { canAnswerWarnings?: boolean; clock?: number | "real"; map?: boolean } = {},
) {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone(options.map ?? false)],
    tables,
    tablesAnswered: true,
    useFloorFooter: !options.map,
    canAnswerWarnings: options.canAnswerWarnings ?? true,
    now: options.clock === "real" ? undefined : (options.clock ?? now),
    reducedMotion: true,
  });
  return el;
}

const rowOf = (el: TillFloorScreen, id = "t9") =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-job-table="${id}"]`)!;
const openOf = (el: TillFloorScreen, id = "t9") =>
  rowOf(el, id).querySelector<HTMLButtonElement>(".floor-job-open")!;
const wordsOf = (el: TillFloorScreen, id = "t9") =>
  rowOf(el, id).querySelector<HTMLElement>(".floor-job-words")!;
const answersOf = (el: TillFloorScreen, id = "t9") => [
  ...rowOf(el, id).querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button"),
];
const namesOf = (buttons: HTMLElement[]) =>
  buttons.map((button) => button.getAttribute("aria-label"));

function textRects(element: HTMLElement, words: string): DOMRect[] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const start = node.textContent!.indexOf(words);
    if (start < 0) continue;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + words.length);
    return [...range.getClientRects()];
  }
  return [];
}

/** Places the answer buttons' letters as a phone does; call after the rows are drawn. */
function placeAnswerGlyphs(el: TillFloorScreen): void {
  for (const button of el.shadowRoot!.querySelectorAll(".floor-job-answers > wt-button")) {
    placeGlyphsFractionally(button.shadowRoot!);
  }
}

function record(el: TillFloorScreen, type: string): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

beforeEach(() => setLocale("en"));
afterEach(() => {
  setLocale("en");
  cleanupWidgets();
});

describe("till-floor-screen: a table's order warning", () => {
  it("names the table, its job and the wait on the row, with Snooze beside the row's own button", async () => {
    const el = await mount([seated({ signals: [noOrderWarning(inMinutes(0))] })]);
    expect(rowOf(el).dataset.job).toBe("table-warning");
    expect(rowOf(el).querySelector(".floor-job-name")!.textContent).toBe("T9");
    expect(wordsOf(el).textContent).toBe("Take the order · 0 min ago");
    await expect
      .element(page.getByRole("button", { name: "T9 Take the order · 0 min ago", exact: true }))
      .toBeVisible();
    expect(namesOf(answersOf(el))).toEqual(["Snooze 5 min · T9"]);
    expect(rowOf(el).querySelectorAll("button wt-button, button button")).toHaveLength(0);
  });

  it("names a renamed table's row and its Snooze by today's name", async () => {
    const el = await mount([
      seated({
        today: { ...today(), placement: null, name: "Window" },
        signals: [noOrderWarning(inMinutes(0))],
      }),
    ]);
    expect(rowOf(el).querySelector(".floor-job-name")!.textContent).toBe("Window");
    expect(namesOf(answersOf(el))).toEqual(["Snooze 5 min · Window"]);
  });

  it("opens the table from a click on its row", async () => {
    const el = await mount([seated({ signals: [noOrderWarning(inMinutes(0))] })]);
    const opened = record(el, "open-table");
    await userEvent.click(openOf(el));
    expect(opened).toEqual([{ tableId: "t9", seated: true }]);
  });

  it("sends table-warning-answer with the displayed warning, and does not open the table", async () => {
    const el = await mount([seated({ signals: [noOrderWarning(inMinutes(0))] })]);
    const opened = record(el, "open-table");
    const done = record(el, "table-warning-answer");
    await userEvent.click(answersOf(el)[0]!);
    expect(done).toEqual([
      {
        partyId: "p9",
        kind: "no_order_yet",
        dueAt: "2026-10-22T20:00:00.000Z",
        tableId: "t9",
        answer: "snooze",
      },
    ]);
    expect(opened).toEqual([]);
  });

  it("offers Checked after Snooze on a quiet table's row, and sends each answer", async () => {
    const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
    const opened = record(el, "open-table");
    const sent = record(el, "table-warning-answer");
    const [snooze, checked] = answersOf(el);
    expect(namesOf(answersOf(el))).toEqual(["Snooze 5 min · T9", "Checked · T9"]);
    await userEvent.click(snooze!);
    await userEvent.click(checked!);
    const warning = { partyId: "p9", kind: "quiet_table", dueAt: inMinutes(0), tableId: "t9" };
    expect(sent).toEqual([
      { ...warning, answer: "snooze" },
      { ...warning, answer: "checked" },
    ]);
    expect(opened).toEqual([]);
  });

  it("disables a quiet row's Checked with Snooze while the box is offline", async () => {
    const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
    const disabled = () => answersOf(el).map((button) => button.disabled);
    expect(disabled()).toEqual([false, false]);
    el.offlineAt = now;
    await el.updateComplete;
    expect(disabled()).toEqual([true, true]);
  });

  it("disables a quiet row's answers while an answer to that shown warning is pending", async () => {
    const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
    const disabled = () => answersOf(el).map((button) => button.disabled);
    el.answeringWarnings = new Set([warningAnswerKey({ partyId: "p9", dueAt: inMinutes(-5) })]);
    await el.updateComplete;
    expect(disabled()).toEqual([false, false]);
    el.answeringWarnings = new Set([warningAnswerKey({ partyId: "p9", dueAt: inMinutes(0) })]);
    await el.updateComplete;
    expect(disabled()).toEqual([true, true]);
  });

  it.each([
    ["no_order_yet", "Take the order"],
    ["quiet_table", "Check the table"],
  ] as const)(
    "puts %s in its precedence place: food to collect, the bill on the row, then its icon",
    async (kind, words) => {
      const el = await mount([
        seated({
          readyToServe: 2,
          nextReservation: { time: "21:30" },
          signals: [
            { kind, dueAt: inMinutes(0) },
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
            { kind: "bill_requested", requestedAt: inMinutes(-1) },
          ],
        }),
      ]);
      const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-job-table="t9"]')];
      expect(rows.map((row) => row.dataset.job)).toEqual(["ready", "bill"]);
      expect(
        [...rows[1]!.querySelectorAll(".floor-job-marks .visually-hidden")].map(
          (mark) => mark.textContent,
        ),
      ).toEqual([`, ${words}`]);
    },
  );

  it.each(
    (["en", "es", "ca-ES", "ca-ES-valencia"] as const).flatMap((locale) =>
      ([320, 390, 1280] as const).map((width) => [locale, width] as const),
    ),
  )(
    "keeps the %s warnings and their answers whole, on one line each, inside their rows at %i px",
    async (locale, width) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      setLocale(locale);
      try {
        await page.viewport(width, 900);
        await usePhoneFont();
        const el = await mount([
          seated({ id: "t1", label: "T1", signals: [quietWarning(inMinutes(-4))] }),
          seated({
            id: "t2",
            label: "T2",
            party: party({ id: "p2" }),
            signals: [noOrderWarning(inMinutes(-4))],
          }),
        ]);
        placeAnswerGlyphs(el);
        for (const [id, title, answers] of [
          ["t1", "floor.check_table", ["floor.snooze_warning", "floor.checked_warning"]],
          ["t2", "floor.take_order", ["floor.snooze_warning"]],
        ] as const) {
          const row = rowOf(el, id).getBoundingClientRect();
          const words = wordsOf(el, id);
          const ago = words.querySelector(".floor-job-time")!.textContent!;
          expect(words.textContent).toBe(`${t(title)} · ${ago}`);
          expect(ago).toContain("4 min");
          expect.soft(textRects(words, t(title))).toHaveLength(1);
          expect.soft(textRects(words, ago)).toHaveLength(1);
          expect.soft(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
          const buttons = answersOf(el, id);
          expect(buttons.map((button) => button.textContent!.trim())).toEqual(
            answers.map((key) => t(key)),
          );
          for (const button of buttons) {
            expect.soft(button.getAttribute("variant")).toBe("secondary");
            const bounds = button.getBoundingClientRect();
            expect.soft(bounds.top).toBeGreaterThanOrEqual(words.getBoundingClientRect().bottom);
            expect.soft(bounds.left).toBeGreaterThanOrEqual(row.left);
            expect.soft(bounds.right).toBeLessThanOrEqual(row.right);
            expect.soft(bounds.bottom).toBeLessThanOrEqual(row.bottom);
            expect.soft(bounds.width).toBeGreaterThanOrEqual(44);
            expect.soft(bounds.height).toBeCloseTo(44, 1);
            const inner = button.shadowRoot!.querySelector("button")!;
            expect.soft(inner.scrollWidth).toBeLessThanOrEqual(inner.clientWidth);
          }
        }
        const [snooze, checked] = answersOf(el, "t1").map((button) =>
          button.getBoundingClientRect(),
        );
        if (locale === "es" && width === 320) {
          expect(checked!.top).toBeGreaterThanOrEqual(snooze!.bottom);
        } else {
          expect(checked!.top).toBeCloseTo(snooze!.top, 0);
          expect(checked!.left).toBeGreaterThan(snooze!.right);
        }
        const row = answersOf(el, "t1")[0]!.parentElement!;
        const inset = parseFloat(getComputedStyle(row).paddingRight);
        expect(checked!.right + inset).toBeCloseTo(row.getBoundingClientRect().right, 0);
        const alone = answersOf(el, "t2")[0]!.getBoundingClientRect();
        expect(alone.left).toBeCloseTo(snooze!.left, 1);
        expect(alone.height).toBeCloseTo(snooze!.height, 1);
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  it("centres Calling beside the table name without answer buttons", async () => {
    const signals = [{ kind: "calling" as const, dueAt: inMinutes(0) }];
    const el = await mount([seated({ signals })], { canAnswerWarnings: false });
    expect(answersOf(el)).toEqual([]);
    const name = rowOf(el).querySelector(".floor-job-name")!.getBoundingClientRect();
    const words = wordsOf(el).getBoundingClientRect();
    expect(words.top + words.height / 2).toBeCloseTo(name.top + name.height / 2, 1);
  });

  it("shows the warning without answers when the device cannot take orders, and still opens the table", async () => {
    const el = await mount([seated({ signals: [noOrderWarning(inMinutes(0))] })], {
      canAnswerWarnings: false,
    });
    expect(wordsOf(el).textContent).toBe("Take the order · 0 min ago");
    expect(answersOf(el)).toEqual([]);
    const opened = record(el, "open-table");
    await userEvent.click(openOf(el));
    expect(opened).toEqual([{ tableId: "t9", seated: true }]);
  });

  it("shows an unplaced table's warning as a plain chip on its token", async () => {
    const el = await mount(
      [
        seated({ id: "t1", label: "T1", party: null, signals: [], today: today() }),
        seated({
          today: { ...today(), placement: null },
          signals: [noOrderWarning(inMinutes(0))],
        }),
      ],
      { map: true },
    );
    const token = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      '[data-tray-table="t9"] wt-table-token',
    )!;
    await token.updateComplete;
    const chip = token.shadowRoot!.querySelector('[data-chip="table-warning"]')!;
    expect(chip.textContent!.trim()).toBe("Take the order · 0 min ago");
    expect(chip.classList.contains("tone-warning")).toBe(true);
    expect(token.shadowRoot!.querySelector("[data-warning-snooze]")).toBeNull();
    expect(el.shadowRoot!.querySelector('[data-tray-table="t9"] [data-warning-snooze]')).toBeNull();
  });

  it.each([true, false])(
    "hands the table's details canAnswerWarnings %s, as the jobs list has it",
    async (canAnswerWarnings) => {
      const el = await mount(
        [seated({ today: today(), signals: [noOrderWarning(inMinutes(0))] })],
        {
          canAnswerWarnings,
          map: true,
        },
      );
      el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
        new CustomEvent("wt-table-details", {
          detail: { tableId: "t9" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;
      const sheet = el.shadowRoot!.querySelector("till-table-details-sheet")!;
      expect(sheet.canAnswerWarnings).toBe(canAnswerWarnings);
    },
  );

  it("hands the table's details the answers still pending", async () => {
    const el = await mount([seated({ today: today(), signals: [quietWarning(inMinutes(0))] })], {
      map: true,
    });
    el.answeringWarnings = new Set([warningAnswerKey({ partyId: "p9", dueAt: inMinutes(0) })]);
    el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
      new CustomEvent("wt-table-details", {
        detail: { tableId: "t9" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector("till-table-details-sheet")!;
    expect(sheet.answeringWarnings).toBe(el.answeringWarnings);
  });

  it("disables the answers in the table's details while the box is offline, and sends one online", async () => {
    const el = await mount([seated({ today: today(), signals: [quietWarning(inMinutes(0))] })], {
      map: true,
    });
    el.shadowRoot!.querySelector("wt-floor-map")!.dispatchEvent(
      new CustomEvent("wt-table-details", {
        detail: { tableId: "t9" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    const sent: unknown[] = [];
    el.addEventListener("table-warning-answer", (event) =>
      sent.push((event as CustomEvent).detail),
    );
    const sheet = el.shadowRoot!.querySelector("till-table-details-sheet")!;
    const answers = () => [
      ...sheet.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
        "[data-table-warning-band] wt-button",
      ),
    ];
    const disabled = () => answers().map((button) => button.disabled);
    await expect.poll(disabled).toEqual([false, false]);
    el.offlineAt = now;
    await el.updateComplete;
    await expect.poll(disabled).toEqual([true, true]);
    answers()[1]!.shadowRoot!.querySelector("button")!.click();
    expect(sent).toEqual([]);

    el.offlineAt = undefined;
    await el.updateComplete;
    await expect.poll(disabled).toEqual([false, false]);
    await userEvent.click(answers()[1]!);
    expect(sent).toEqual([
      {
        partyId: "p9",
        kind: "quiet_table",
        dueAt: inMinutes(0),
        tableId: "t9",
        answer: "checked",
      },
    ]);
  });

  it("gives a table with no warning no row, and opens it from its card in the folded group", async () => {
    const el = await mount([seated()]);
    expect(rowOf(el)).toBeNull();
    const card = el.shadowRoot!.querySelector<HTMLElement>('wt-disclosure [data-table="t9"]')!;
    expect(card.closest("wt-disclosure")!.heading).toBe("1 table seated, nothing needed");
    await revealFloorCard(card);
    const opened = record(el, "open-table");
    await userEvent.click(card);
    expect(opened).toEqual([{ tableId: "t9", seated: true }]);
  });

  it.each([
    ["ready", { readyToServe: 2 }],
    ["bill", { signals: [{ kind: "bill_requested" as const, requestedAt: inMinutes(0) }] }],
  ] as const)("keeps the order warning named on the row beneath %s", async (kind, over) => {
    const el = await mount([
      seated({
        ...over,
        signals: [noOrderWarning(inMinutes(-5)), ...("signals" in over ? over.signals : [])],
      }),
    ]);
    expect(rowOf(el).dataset.job).toBe(kind);
    expect(rowOf(el).querySelector(".floor-job-marks")!.textContent).toBe(", Take the order");
  });

  it.each([
    ["12px", 8, "14px", "5 min ago"],
    ["14px", 8, "16px", "5′"],
    ["15px", 8, "17px", "5′"],
    ["12px", 7, "14px", "5 min ago"],
    ["14px", 7, "16px", "5′"],
    ["15px", 7, "17px", "5′"],
  ] as const)("age at %s on 8×%i", async (small, height, medium, visibleAge) => {
    const font = await loadPhoneFont();
    try {
      const el = await mount(
        [seated({ today: today(8, height), signals: [noOrderWarning(inMinutes(-5))] })],
        { map: true },
      );
      const map = el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!;
      map.style.fontFamily = PHONE_FONT;
      map.style.setProperty("--wt-font-size-sm", small);
      map.style.setProperty("--wt-font-size-md", medium);
      map.requestUpdate();
      const tile = () => map.shadowRoot!.querySelector('[data-table-id="t9"]');
      const age = () => tile()?.querySelector<HTMLElement>('[part="time"]');
      await expect.poll(() => age()?.textContent).toBe(visibleAge);
      expect(tile()!.querySelector('[part="job"]')?.textContent).toBe("Take the order");
      if (height === 8 && small === "14px") {
        const shape = tile()!
          .querySelector('[part="shape"][data-shape="round"]')!
          .getBoundingClientRect();
        const radius = shape.width / 2;
        for (const part of tile()!.querySelectorAll<HTMLElement>('[part="job"], [part="time"]')) {
          const lines = textRects(part, part.textContent!);
          expect(lines.length).toBeGreaterThan(0);
          for (const line of lines) {
            const x = Math.max(shape.left + radius - line.left, line.right - shape.left - radius);
            const y = Math.max(shape.top + radius - line.top, line.bottom - shape.top - radius);
            expect(Math.hypot(x, y)).toBeLessThan(radius);
          }
        }
      }
      expect(age()!.scrollWidth).toBeLessThanOrEqual(age()!.clientWidth);
      expect(tile()!.getAttribute("aria-label")).toContain("Take the order, 5 min ago");
      expect(map.tables[0]!.description).toBe("Seated, Take the order · 5 min ago");
    } finally {
      document.fonts.delete(font);
    }
  });

  it.each([
    ["en", "Take the order", "5 min ago"],
    ["es", "Tomar nota", "hace 5 min"],
  ] as const)(
    "keeps the short %s warning age inside the round table at 390 px",
    async (locale, title, fullAge) => {
      const font = await loadPhoneFont();
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      setLocale(locale);
      try {
        await page.viewport(390, 700);
        const el = await mount(
          [seated({ today: today(8), signals: [noOrderWarning(inMinutes(-5))] })],
          { map: true },
        );
        const map = el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!;
        map.style.fontFamily = PHONE_FONT;
        map.style.setProperty("--wt-font-size-sm", "14px");
        map.style.setProperty("--wt-font-size-md", "14px");
        map.style.minBlockSize = "123px";
        map.requestUpdate();
        const tile = () => map.shadowRoot!.querySelector('[data-table-id="t9"]');
        const age = () => tile()?.querySelector<HTMLElement>('[part="time"]');
        await expect.poll(() => age()?.textContent).toBe("5′");
        expect(tile()!.querySelector('[part="job"]')?.textContent).toBe(title);
        expect(tile()!.getAttribute("aria-label")).toContain(`${title}, ${fullAge}`);
        const shape = tile()!
          .querySelector('[part="shape"][data-shape="round"]')!
          .getBoundingClientRect();
        expect(Math.round(shape.width)).toBe(82);
        const [text] = textRects(age()!, "5′");
        const centreX = shape.left + shape.width / 2;
        const centreY = shape.top + shape.height / 2;
        const edgeX = Math.max(centreX - text!.left, text!.right - centreX);
        expect(Math.hypot(edgeX, text!.bottom - centreY)).toBeLessThan(shape.width / 2);
      } finally {
        document.fonts.delete(font);
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  describe("on the screen's own clock", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.setSystemTime(now);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([false, true])(
      "redraws the order warning and its elapsed wait without a floor read (map=%s)",
      async (map) => {
        const el = await mount(
          [
            seated({
              today: map ? today() : null,
              signals: [noOrderWarning(inMinutes(0))],
            }),
          ],
          { clock: "real", map },
        );
        const reads = record(el, "floor-refresh");
        if (map) {
          const jobTime = () =>
            el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!.tables[0]!.job?.time;
          await vi.advanceTimersByTimeAsync(59_999);
          expect(jobTime()).toBe("0 min ago");
          await vi.advanceTimersByTimeAsync(1);
          await el.updateComplete;
          expect(jobTime()).toBe("1 min ago");
        }
        await vi.advanceTimersByTimeAsync(map ? 239_999 : 299_999);
        await el.updateComplete;
        if (!map) expect(wordsOf(el).textContent).toBe("Take the order · 4 min ago");
        await vi.advanceTimersByTimeAsync(1);
        await el.updateComplete;
        if (map) {
          const row = el
            .shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!
            .tables.find((row) => row.id === "t9")!;
          expect(row.fill).toBe("warning");
          expect(row.outline).toBeNull();
          expect(row.cue?.text).toBe("5 min ago");
          expect(row.job?.time).toBe("5 min ago");
        } else {
          expect(rowOf(el).dataset.job).toBe("table-warning");
          expect(wordsOf(el).textContent).toBe("Take the order · 5 min ago");
        }
        await vi.advanceTimersByTimeAsync(60_000);
        await el.updateComplete;
        if (!map) expect(wordsOf(el).textContent).toBe("Take the order · 6 min ago");
        expect(reads).toEqual([]);
      },
    );
  });
});
