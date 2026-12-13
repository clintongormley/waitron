import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtFloorMap } from "@waitron/ui";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  placeGlyphsFractionally,
  usePhoneFont,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import { mapLook } from "../state/floor-look.js";
import { warningAnswerKey } from "../widgets/step-chip.js";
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
    displayOrder: 0,
    active: true,
    closesAt: null,
    closed: false,
    hasPlan,
    layoutSetName: null,
    layoutDue: null,
    serviceMode: "table_tab",
  };
}

function today(size = 2): TableToday {
  return {
    placement: { x: 2, y: 3, width: size, height: size, shape: "round", rotation: 0 },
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
    canAnswerWarnings: options.canAnswerWarnings ?? true,
    now: options.clock === "real" ? undefined : (options.clock ?? now),
    reducedMotion: true,
  });
  return el;
}

const cardOf = (el: TillFloorScreen, id = "t9") =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-table="${id}"]`)!;
const stepChipOf = (el: TillFloorScreen, id = "t9") =>
  cardOf(el, id).querySelector<HTMLElement>('[data-chip="table-warning"]');
const doneOf = (el: TillFloorScreen, id = "t9") =>
  cardOf(el, id).querySelector<HTMLButtonElement>("[data-warning-snooze]");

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

/** Places the answer buttons' letters as a phone does; call after the cards are drawn. */
function placeAnswerGlyphs(el: TillFloorScreen): void {
  for (const button of el.shadowRoot!.querySelectorAll(".step-answers > wt-button")) {
    placeGlyphsFractionally(button.shadowRoot!);
  }
}

/** The right edge of the card's content box, plus 1 px for sub-pixel differences between fonts. */
function contentRightOf(card: HTMLElement): number {
  return (
    card.getBoundingClientRect().left +
    card.clientLeft +
    card.clientWidth -
    parseFloat(getComputedStyle(card).paddingRight) +
    1
  );
}

/** Sizes the screen so its grid is as wide as the narrowest card it draws; returns that width. */
async function narrowToOneCard(el: TillFloorScreen): Promise<number> {
  el.style.display = "block";
  el.style.width = "600px";
  await el.updateComplete;
  const grid = el.shadowRoot!.querySelector<HTMLElement>(".grid")!;
  const probe = grid.appendChild(document.createElement("div"));
  probe.style.width = "var(--wt-till-table-card-min-width)";
  const narrowest = probe.getBoundingClientRect().width;
  probe.remove();
  el.style.width = `${600 - grid.getBoundingClientRect().width + narrowest}px`;
  await el.updateComplete;
  return narrowest;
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
  it("draws the card as a box with a cover button named like the map, and the warning with Snooze", async () => {
    const table = seated({ signals: [noOrderWarning(inMinutes(0))] });
    const el = await mount([table]);
    const card = cardOf(el);
    expect(card.tagName).toBe("DIV");
    expect(card.classList.contains("step-card")).toBe(true);
    expect(card.classList.contains("card")).toBe(true);
    const cover = card.querySelector<HTMLButtonElement>("button.card-open")!;
    expect(cover.getAttribute("aria-label")).toBe(`T9, ${mapLook([table], now).description}`);
    expect(cover.getAttribute("aria-label")).toBe("T9, Seated, Take the order · 0 min ago");
    expect(stepChipOf(el)!.querySelector(".step-name")!.textContent!.trim()).toBe(
      "Take the order · 0 min ago",
    );
    expect(doneOf(el)!.getAttribute("aria-label")).toBe("Snooze 5 min · T9");
    expect(card.querySelectorAll("button button")).toHaveLength(0);
  });

  it("names a renamed table's cover by today's name and its saved name, as a plain card reads", async () => {
    const table = seated({
      today: { ...today(), placement: null, name: "Window" },
      signals: [noOrderWarning(inMinutes(0))],
    });
    const el = await mount([table]);
    const cover = cardOf(el).querySelector<HTMLButtonElement>("button.card-open")!;
    expect(cover.getAttribute("aria-label")).toBe("Window T9, Seated, Take the order · 0 min ago");
    expect(doneOf(el)!.getAttribute("aria-label")).toBe("Snooze 5 min · Window T9");
  });

  it("opens the table from a click on the box and on the cover", async () => {
    const el = await mount([seated({ signals: [noOrderWarning(inMinutes(0))] })]);
    const opened = record(el, "open-table");
    cardOf(el).click();
    await userEvent.click(cardOf(el).querySelector<HTMLButtonElement>("button.card-open")!);
    expect(opened).toEqual([
      { tableId: "t9", seated: true },
      { tableId: "t9", seated: true },
    ]);
  });

  it("sends table-warning-answer with the displayed warning, and does not open the table", async () => {
    const el = await mount([seated({ signals: [noOrderWarning(inMinutes(0))] })]);
    const opened = record(el, "open-table");
    const done = record(el, "table-warning-answer");
    await userEvent.click(doneOf(el)!);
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

  it("offers Checked beside Snooze on a quiet table's chip, and sends each answer", async () => {
    const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
    const opened = record(el, "open-table");
    const sent = record(el, "table-warning-answer");
    const checked = cardOf(el).querySelector<HTMLButtonElement>("[data-warning-checked]")!;
    expect(checked.getAttribute("aria-label")).toBe("Checked · T9");
    expect(doneOf(el)!.getAttribute("aria-label")).toBe("Snooze 5 min · T9");
    expect(checked.previousElementSibling).toBe(doneOf(el));
    await userEvent.click(doneOf(el)!);
    await userEvent.click(checked);
    const warning = { partyId: "p9", kind: "quiet_table", dueAt: inMinutes(0), tableId: "t9" };
    expect(sent).toEqual([
      { ...warning, answer: "snooze" },
      { ...warning, answer: "checked" },
    ]);
    expect(opened).toEqual([]);
  });

  it("disables a quiet chip's Checked with Snooze while the box is offline", async () => {
    const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
    const checked = () => cardOf(el).querySelector<HTMLButtonElement>("[data-warning-checked]")!;
    expect(checked().disabled).toBe(false);
    el.offlineAt = now;
    await el.updateComplete;
    expect(checked().disabled).toBe(true);
    expect(doneOf(el)!.disabled).toBe(true);
  });

  it("disables a quiet chip's answers while an answer to that shown warning is pending", async () => {
    const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
    const checked = () => cardOf(el).querySelector<HTMLButtonElement>("[data-warning-checked]")!;
    el.answeringWarnings = new Set([warningAnswerKey({ partyId: "p9", dueAt: inMinutes(-5) })]);
    await el.updateComplete;
    expect(checked().disabled).toBe(false);
    el.answeringWarnings = new Set([warningAnswerKey({ partyId: "p9", dueAt: inMinutes(0) })]);
    await el.updateComplete;
    expect(checked().disabled).toBe(true);
    expect(doneOf(el)!.disabled).toBe(true);
  });

  it("keeps Take the order's chip to Snooze alone", async () => {
    const el = await mount([seated({ signals: [noOrderWarning(inMinutes(0))] })]);
    expect(doneOf(el)).not.toBeNull();
    expect(cardOf(el).querySelector("[data-warning-checked]")).toBeNull();
  });

  it.each(["no_order_yet", "quiet_table"] as const)(
    "puts %s in its precedence place among the marks",
    async (kind) => {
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
      const marks = [...cardOf(el).querySelector(".badges")!.children].map(
        (mark) =>
          mark.getAttribute("data-chip") ??
          mark.getAttributeNames().find((name) => name.startsWith("data-")),
      );
      expect(marks).toEqual(["ready", "bill-requested", "table-warning", "data-reserved"]);
    },
  );

  it("keeps the Spanish warning and its whole action inside a narrow card", async () => {
    setLocale("es");
    const el = await mount([
      seated({
        signals: [noOrderWarning(inMinutes(0))],
      }),
    ]);
    el.style.width = "150px";
    el.style.display = "block";
    await el.updateComplete;
    const card = cardOf(el).getBoundingClientRect();
    const chip = stepChipOf(el)!.getBoundingClientRect();
    const done = doneOf(el)!;
    const doneBox = done.getBoundingClientRect();
    expect(done.textContent!.trim()).toBe(es["floor.snooze_warning"]);
    expect(chip.right).toBeLessThanOrEqual(card.right);
    expect(doneBox.right).toBeLessThanOrEqual(card.right);
    expect(done.scrollWidth).toBeLessThanOrEqual(done.clientWidth);
    const name = stepChipOf(el)!.querySelector<HTMLElement>(".step-name")!;
    expect(card.width).toBeLessThan(160);
    expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(card.right);
  });

  describe("at a till's width", () => {
    const fourCards = () => [
      seated({ id: "t1", label: "T1", signals: [noOrderWarning(inMinutes(0))] }),
      seated({ id: "t2", label: "T2", signals: [noOrderWarning(inMinutes(0))] }),
      seated({ id: "t3", label: "T3", signals: [noOrderWarning(inMinutes(0))] }),
      seated({ id: "t4", label: "T4" }),
    ];
    afterEach(async () => {
      await page.viewport(1280, 768);
    });

    it("fits the warning and a whole Snooze action in a narrow card", async () => {
      await page.viewport(1280, 720);
      const el = await mount(fourCards());
      for (const id of ["t1", "t2", "t3"]) {
        const card = cardOf(el, id).getBoundingClientRect();
        expect(card.width).toBeLessThan(150);
        const name = stepChipOf(el, id)!.querySelector<HTMLElement>(".step-name")!;
        const done = doneOf(el, id)!.getBoundingClientRect();
        const tap = parseFloat(
          getComputedStyle(doneOf(el, id)!.shadowRoot!.querySelector("button")!).minHeight,
        );
        expect(tap).toBeGreaterThanOrEqual(44);
        expect(done.width).toBeGreaterThanOrEqual(tap);
        expect(done.height).toBeGreaterThanOrEqual(tap);
        expect(done.top).toBeGreaterThanOrEqual(name.getBoundingClientRect().bottom - 1);
        expect(done.left).toBeGreaterThanOrEqual(card.left);
        expect(done.right).toBeLessThanOrEqual(card.right);
        const cardStyle = getComputedStyle(cardOf(el, id));
        const contentWidth =
          cardOf(el, id).clientWidth -
          parseFloat(cardStyle.paddingLeft) -
          parseFloat(cardStyle.paddingRight);
        const chip = stepChipOf(el, id)!;
        // clientWidth rounds to whole pixels.
        expect(Math.abs(chip.getBoundingClientRect().width - contentWidth)).toBeLessThanOrEqual(1);
        const words = chip.querySelector<HTMLElement>(".step-chip")!;
        expect(Math.abs(words.getBoundingClientRect().width - contentWidth)).toBeLessThanOrEqual(1);
        expect(
          Math.abs(name.getBoundingClientRect().width - words.clientWidth),
        ).toBeLessThanOrEqual(1);
        expect(done.bottom).toBeLessThanOrEqual(card.bottom);
      }
    });

    it.each([
      ["en", en],
      ["es", es],
    ] as const)(
      "keeps the %s timer icon, elapsed minutes and snooze label together on desktop cards",
      async (locale, words) => {
        setLocale(locale);
        await page.viewport(1280, 720);
        await usePhoneFont();
        const el = await mount([seated({ signals: [noOrderWarning(inMinutes(-4))] })]);
        placeAnswerGlyphs(el);
        const label = stepChipOf(el)!.querySelector<HTMLElement>(".step-name")!;
        const icon = label.querySelector("wt-icon")!.getBoundingClientRect();
        const title = textRects(label, words["floor.take_order"]);
        const elapsed = textRects(label, locale === "es" ? "hace 4 min" : "4 min ago");
        const snooze = doneOf(el)!;
        expect(title).toHaveLength(1);
        expect(elapsed).toHaveLength(1);
        expect(textRects(label, "·")).toHaveLength(0);
        expect(textRects(snooze, "5 min")).toHaveLength(1);
        expect(icon.bottom).toBeGreaterThan(title[0]!.top);
        expect(icon.top).toBeLessThan(title[0]!.bottom);
        expect(icon.right).toBeLessThanOrEqual(title[0]!.left);
        expect(snooze.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          label.getBoundingClientRect().bottom - 1,
        );
      },
    );

    it.each([
      ["en", 430],
      ["es", 430],
    ] as const)(
      "fits a quiet card's Snooze and Checked inside a card wider than 180 px (%s, %i px)",
      async (locale, width) => {
        setLocale(locale);
        await page.viewport(width, 720);
        await usePhoneFont();
        const el = await mount([
          seated({ id: "t1", label: "T1", signals: [quietWarning(inMinutes(0))] }),
          seated({ id: "t2", label: "T2", signals: [noOrderWarning(inMinutes(0))] }),
          seated({ id: "t3", label: "T3" }),
        ]);
        placeAnswerGlyphs(el);
        const card = cardOf(el, "t1").getBoundingClientRect();
        expect(card.width).toBeGreaterThan(180);
        const name = stepChipOf(el, "t1")!.querySelector(".step-name")!.getBoundingClientRect();
        const answers = [
          ...cardOf(el, "t1").querySelectorAll<HTMLElement>(
            "[data-warning-snooze], [data-warning-checked]",
          ),
        ];
        expect(answers).toHaveLength(2);
        for (const button of answers) {
          const bounds = button.getBoundingClientRect();
          expect.soft(bounds.left).toBeGreaterThanOrEqual(card.left);
          expect.soft(bounds.right).toBeLessThanOrEqual(card.right);
          expect.soft(bounds.top).toBeGreaterThanOrEqual(name.bottom - 1);
          expect.soft(bounds.height).toBeGreaterThanOrEqual(44);
        }
        expect(stepChipOf(el, "t2")!.querySelectorAll("[data-warning-snooze]")).toHaveLength(1);
        expect(stepChipOf(el, "t2")!.querySelector("[data-warning-checked]")).toBeNull();
      },
    );

    it.each([
      ["en", 300, "beside"],
      ["en", 150, "below"],
      ["es", 150, "below"],
    ] as const)(
      "draws a quiet card's answers as shared secondary buttons under its warning (%s, %i px wide screen)",
      async (locale, width, checkedSits) => {
        setLocale(locale);
        await page.viewport(1280, 720);
        await usePhoneFont();
        const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
        placeAnswerGlyphs(el);
        el.style.display = "block";
        el.style.width = `${width}px`;
        await el.updateComplete;
        const card = cardOf(el);
        const style = getComputedStyle(card);
        const contentLeft = card.getBoundingClientRect().left + card.clientLeft;
        const contentRight = contentRightOf(card);
        const chip = card.querySelector<HTMLElement>(".step-chip")!;
        expect(chip.querySelector("button, wt-button")).toBeNull();
        expect(card.querySelector("button.step-done")).toBeNull();
        const snooze = doneOf(el)!;
        const checked = card.querySelector<HTMLElement>("[data-warning-checked]")!;
        for (const button of [snooze, checked]) {
          expect(button.localName).toBe("wt-button");
          expect(button.getAttribute("variant")).toBe("secondary");
          const bounds = button.getBoundingClientRect();
          expect.soft(bounds.top).toBeGreaterThanOrEqual(chip.getBoundingClientRect().bottom);
          expect.soft(bounds.right).toBeLessThanOrEqual(contentRight);
          expect.soft(bounds.height).toBeGreaterThanOrEqual(44);
          // Spanish Snooze may take two lines on the narrowest card, which a 150 px screen draws.
          if (locale === "en" || button === checked) {
            expect.soft(bounds.height).toBeCloseTo(44, 1);
          }
          const inner = button.shadowRoot!.querySelector("button")!;
          expect.soft(inner.scrollWidth).toBeLessThanOrEqual(inner.clientWidth);
        }
        const first = snooze.getBoundingClientRect();
        const second = checked.getBoundingClientRect();
        expect(first.left).toBeCloseTo(contentLeft + parseFloat(style.paddingLeft), 0);
        if (checkedSits === "beside") {
          expect(second.top).toBeCloseTo(first.top, 0);
          expect(second.left).toBeGreaterThan(first.right);
        } else {
          expect(second.top).toBeGreaterThanOrEqual(first.bottom);
          expect(second.left).toBeCloseTo(first.left, 0);
        }
      },
    );

    it("ends the cards in a row together, the quiet card's row as tall as that card", async () => {
      await page.viewport(800, 1280);
      const el = await mount([
        seated({ id: "t1", label: "T1", signals: [quietWarning(inMinutes(0))] }),
        seated({ id: "t2", label: "T2" }),
      ]);
      const [quiet, beside] = ["t1", "t2"].map((id) => cardOf(el, id).getBoundingClientRect());
      expect(beside!.top).toBeCloseTo(quiet!.top, 0);
      expect(beside!.bottom).toBeCloseTo(quiet!.bottom, 0);
    });

    it("draws Take the order's Snooze as Check the table's: a shared button under the words", async () => {
      await page.viewport(800, 1280);
      await usePhoneFont();
      const el = await mount([
        seated({ id: "t1", label: "T1", signals: [quietWarning(inMinutes(0))] }),
        seated({ id: "t2", label: "T2", signals: [noOrderWarning(inMinutes(0))] }),
      ]);
      placeAnswerGlyphs(el);
      const [quiet, take] = ["t1", "t2"].map((id) => {
        const snooze = doneOf(el, id)!;
        expect(snooze.localName).toBe("wt-button");
        expect(snooze.getAttribute("variant")).toBe("secondary");
        expect(snooze.closest(".step-chip")).toBeNull();
        const words = stepChipOf(el, id)!.querySelector(".step-name")!.getBoundingClientRect();
        const bounds = snooze.getBoundingClientRect();
        expect(bounds.top).toBeGreaterThanOrEqual(words.bottom);
        return { bounds, card: cardOf(el, id).getBoundingClientRect() };
      });
      expect(cardOf(el, "t2").querySelector("button.step-done")).toBeNull();
      expect(take!.bounds.height).toBeCloseTo(quiet!.bounds.height, 1);
      expect(take!.bounds.left - take!.card.left).toBeCloseTo(
        quiet!.bounds.left - quiet!.card.left,
        1,
      );
    });

    it.each([
      ["en", "on one line"],
      ["ca-ES", "on one line"],
      ["ca-ES-valencia", "on one line"],
      ["es", "inside the card"],
    ] as const)(
      "keeps the %s Snooze 5 min %s on the narrowest card the grid draws",
      async (locale, fit) => {
        setLocale(locale);
        await usePhoneFont();
        const el = await mount([
          seated({ id: "t1", label: "T1", signals: [quietWarning(inMinutes(0))] }),
          seated({ id: "t2", label: "T2", signals: [noOrderWarning(inMinutes(0))] }),
        ]);
        placeAnswerGlyphs(el);
        const narrowest = await narrowToOneCard(el);
        for (const id of ["t1", "t2"]) {
          const card = cardOf(el, id);
          expect(card.getBoundingClientRect().width).toBeCloseTo(narrowest, 0);
          const contentRight = contentRightOf(card);
          const checked = cardOf(el, "t1").querySelector<HTMLElement>("[data-warning-checked]")!;
          for (const button of [doneOf(el, id)!, checked]) {
            const bounds = button.getBoundingClientRect();
            if (fit === "on one line" || button === checked) {
              expect.soft(bounds.height).toBeCloseTo(44, 1);
            }
            expect.soft(bounds.right).toBeLessThanOrEqual(contentRight);
            const inner = button.shadowRoot!.querySelector("button")!;
            expect.soft(inner.scrollWidth).toBeLessThanOrEqual(inner.clientWidth);
          }
        }
      },
    );

    it("keeps the Spanish Snooze on one line on a 150 px card", async () => {
      setLocale("es");
      await usePhoneFont();
      const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
      placeAnswerGlyphs(el);
      const narrowest = await narrowToOneCard(el);
      el.style.width = `${parseFloat(el.style.width) + 150 - narrowest}px`;
      await el.updateComplete;
      const card = cardOf(el);
      expect(card.getBoundingClientRect().width).toBeCloseTo(150, 0);
      const snooze = doneOf(el)!.getBoundingClientRect();
      expect.soft(snooze.height).toBeCloseTo(44, 1);
      expect.soft(snooze.right).toBeLessThanOrEqual(contentRightOf(card));
    });

    it("wraps Snooze inside the narrowest card in a font too wide for one line", async () => {
      setLocale("es");
      await usePhoneFont();
      const el = await mount([seated({ signals: [quietWarning(inMinutes(0))] })]);
      const card = cardOf(el);
      // Stands in for a wider font, such as DejaVu Sans, the `system-ui` of CI's Linux.
      const snooze = doneOf(el)!;
      snooze.style.fontSize = "16.5px";
      await narrowToOneCard(el);
      expect.soft(textRects(snooze, es["floor.snooze_warning"])).toHaveLength(2);
      expect.soft(snooze.getBoundingClientRect().right).toBeLessThanOrEqual(contentRightOf(card));
      const inner = snooze.shadowRoot!.querySelector("button")!;
      expect.soft(inner.scrollWidth).toBeLessThanOrEqual(inner.clientWidth);
    });

    it.each([
      ["en", en],
      ["es", es],
    ] as const)("fits the %s warning and Snooze on a 390 px phone", async (locale, words) => {
      setLocale(locale);
      await page.viewport(390, 720);
      const el = await mount(fourCards());
      const card = cardOf(el, "t1").getBoundingClientRect();
      const label = stepChipOf(el, "t1")!.querySelector<HTMLElement>(".step-name")!;
      const snooze = doneOf(el, "t1")!;
      expect(label.textContent).toContain(words["floor.take_order"]);
      const title = textRects(label, words["floor.take_order"]);
      const elapsed = textRects(label, locale === "es" ? "hace 0 min" : "0 min ago");
      expect(title).toHaveLength(1);
      expect(elapsed).toHaveLength(1);
      expect(elapsed[0]!.left).toBeGreaterThanOrEqual(card.left);
      expect(elapsed[0]!.right).toBeLessThanOrEqual(card.right);
      expect(snooze.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        label.getBoundingClientRect().bottom - 1,
      );
      expect(snooze.getBoundingClientRect().right).toBeLessThanOrEqual(card.right);
    });
  });

  it.each([
    ["en", en],
    ["es", es],
  ] as const)(
    "wraps the %s quiet warning above its minutes on a 390 px phone",
    async (locale, words) => {
      setLocale(locale);
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(390, 900);
        const el = await mount([
          seated({ signals: [{ kind: "quiet_table", dueAt: inMinutes(-4) }] }),
        ]);
        const label = stepChipOf(el)!.querySelector<HTMLElement>(".step-name")!;
        const title = textRects(label, words["floor.check_table"]);
        const elapsed = textRects(label, "4 min");
        expect(label.textContent).not.toContain("4 min ago");
        expect(label.textContent).not.toContain("hace 4 min");
        expect(textRects(label, "·")).toHaveLength(0);
        expect(title).toHaveLength(1);
        expect(elapsed).toHaveLength(1);
        expect(elapsed[0]!.top).toBeGreaterThanOrEqual(title[0]!.bottom - 1);
        expect(elapsed[0]!.left).toBeCloseTo(title[0]!.left, 0);
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  it("keeps the plain chip on a button card when the device cannot take orders", async () => {
    const el = await mount([seated({ signals: [noOrderWarning(inMinutes(0))] })], {
      canAnswerWarnings: false,
    });
    expect(cardOf(el).tagName).toBe("BUTTON");
    expect(cardOf(el).classList.contains("card")).toBe(true);
    expect(stepChipOf(el)!.textContent!.trim()).toBe("Take the order · 0 min ago");
    expect(doneOf(el)).toBeNull();
    expect(cardOf(el).querySelector(".card-open")).toBeNull();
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
    "hands the table's details canAnswerWarnings %s, as the cards have it",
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

  it("keeps a button card for a table with no warning", async () => {
    const el = await mount([seated()]);
    expect(cardOf(el).tagName).toBe("BUTTON");
    expect(cardOf(el).querySelector(".card-open")).toBeNull();
  });

  it.each(["ready", "bill"] as const)(
    "keeps the order warning visible beneath %s",
    async (kind) => {
      const signals = [
        noOrderWarning(inMinutes(-5)),
        ...(kind === "bill"
          ? [{ kind: "bill_requested" as const, requestedAt: inMinutes(0) }]
          : []),
      ];
      const el = await mount([seated({ signals, readyToServe: kind === "ready" ? 2 : 0 })]);
      expect(cardOf(el).querySelector('[data-ring="waiting"]')).toBeNull();
      expect(stepChipOf(el)!.textContent).toContain("Take the order · 5 min ago");
    },
  );

  it.each([
    ["12px", "14px", "5 min ago"],
    ["14px", "16px", "5′"],
  ])("keeps the warning and a whole age line at %s", async (small, medium, visibleAge) => {
    const font = await loadPhoneFont();
    try {
      const el = await mount(
        [seated({ today: today(8), signals: [noOrderWarning(inMinutes(-5))] })],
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
        if (!map) expect(cardOf(el).querySelector('[data-ring="waiting"]')).toBeNull();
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
          expect(cardOf(el).querySelector('[data-ring="waiting"]')).toBeNull();
          expect(stepChipOf(el)!.textContent).toContain("Take the order · 5 min ago");
        }
        await vi.advanceTimersByTimeAsync(60_000);
        await el.updateComplete;
        if (!map) expect(stepChipOf(el)!.textContent).toContain("Take the order · 6 min ago");
        expect(reads).toEqual([]);
      },
    );
  });
});
