import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { WtAnswerRow, WtStepSheet } from "@waitron/ui";
import { flush, mountApp, openPartyTable, tabLine } from "../test/party-app-fixture.js";
import { openSentDetails } from "../test/open-sent-row.js";
import { sheetRefusal, expectNoA11yViolations, expectSlidesAway } from "./widgets/test-helpers.js";
import {
  actionSheetPart,
  expectShownOnlyAt,
  frames,
  recordFrames,
  slidIn,
} from "@waitron/ui/src/test-helpers.js";
import { setLocale, t } from "./i18n/t.js";
import { row } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import type { Station } from "./api/kitchen-api.js";
import type { TillApp } from "./till-app.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";

const station = (id: string, name: string, isDefault: boolean): Station => ({
  id,
  name,
  isDefault,
  active: true,
  open: true,
  byHand: null,
  sendsTo: null,
  why: "open",
});
const stations = [station("kitchen", "Kitchen", true), station("bar", "Upstairs bar", false)];
const fired = "2026-09-28T19:50:00.000Z";
const sentWine = {
  ...tabLine,
  stationId: "kitchen",
  movable: true,
  sentAt: fired,
  firedAt: fired,
  state: "queued" as const,
};
const orders = {
  hasGroups: false,
  nextDisplayNumber: 1,
  retainedCourses: [],
  revision: 1,
  reminder: null,
  groups: [],
  ungrouped: [
    row("line-1", "Vino", "1.000", {
      kitchen: { stationId: "kitchen", movable: true, state: "queued", firedAt: fired },
    }),
  ],
};

async function tableWithSentWine(
  overrides: Record<string, unknown> = {},
  width: number | null = 1280,
) {
  const moveDishStation = vi.fn().mockResolvedValue({
    revision: 2,
    stationId: "bar",
    moved: [{ workingOrderLineId: "line-1", fromStationId: "kitchen" }],
  });
  const { el } = await mountApp({
    getTabLines: vi.fn().mockResolvedValue({ lines: [sentWine], revision: 1 }),
    readCurrentOrders: vi.fn().mockResolvedValue(orders),
    listStations: vi.fn().mockResolvedValue(stations),
    moveDishStation,
    ...overrides,
  });
  const screen = await openPartyTable(el);
  if (width !== null) screen.style.width = `${width}px`;
  await flush(el);
  return { el, screen, moveDishStation };
}

const panelOf = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-table-order-screen")!
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
const stationSheet = (el: TillApp) =>
  el.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet[data-move-station-sheet]:not([inert])");
const stationRow = (el: TillApp, id: string) =>
  stationSheet(el)!.querySelector<WtAnswerRow>(`wt-answer-row[data-station="${id}"]`)!;
const dishSheetOpen = (el: TillApp) =>
  panelOf(el)
    .shadowRoot!.querySelector("li[data-open] [data-sent-more]")
    ?.shadowRoot!.querySelector("[popover]")
    ?.matches(":popover-open") === true;

/** Opens the wine's ⋮ sheet and taps Move to station…, then waits for the station sheet. */
async function openStationSheet(el: TillApp) {
  await openSentDetails(panelOf(el), "line-1");
  await flush(el);
  await userEvent.click(
    panelOf(el).shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!,
  );
  await expect.poll(() => stationSheet(el)?.open).toBe(true);
  await stationSheet(el)!.updateComplete;
  return stationSheet(el)!;
}

usePressClock();
beforeEach(() => page.viewport(1280, 900));

afterEach(async () => {
  await commands.parkTouch();
  await page.viewport(1280, 900);
});

function deepActive(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

const box = (sheet: Element) => {
  const { left, right, width } = sheet.getBoundingClientRect();
  return { left, right, width };
};

describe("a table's sent dish moves station in a step sheet", () => {
  it("closes the dish's action sheet on a downward touch drag from its handle", async () => {
    await page.viewport(390, 844);
    const { el } = await tableWithSentWine({}, 390);
    await openSentDetails(panelOf(el), "line-1");
    await flush(el);
    expect(dishSheetOpen(el)).toBe(true);

    await commands.touchGesture({
      at: "[data-sent-more] wt-step-sheet [part=handle]",
      moveBy: { x: 0, y: 80 },
    });
    await expect.poll(() => dishSheetOpen(el)).toBe(false);
    expect(stationSheet(el)).toBeNull();
  });

  it.each([390, 1280])(
    "places the station step against the order column at %i wide",
    async (width) => {
      await page.viewport(width, 800);
      const { el } = await tableWithSentWine({}, width);
      await openSentDetails(panelOf(el), "line-1");
      await flush(el);
      const more = panelOf(el).shadowRoot!.querySelector("li[data-open] [data-sent-more]")!;
      // Until it is placed with its rows in, the sheet is unseen where it was first put.
      await expect
        .poll(() => more.shadowRoot!.querySelector("wt-step-sheet")!.hasAttribute("data-placing"))
        .toBe(false);
      await slidIn(actionSheetPart(more.shadowRoot!, "sheet"));
      const dish = box(actionSheetPart(more.shadowRoot!, "sheet"));
      await userEvent.click(
        panelOf(el).shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!,
      );
      await expect.poll(() => stationSheet(el)?.open).toBe(true);
      await stationSheet(el)!.updateComplete;
      const step = box(stationSheet(el)!.shadowRoot!.querySelector("[part='sheet']")!);
      if (width === 390) {
        expect(dish).toEqual({ left: 0, right: 390, width: 390 });
        expect(step).toEqual(dish);
      } else {
        expect(dish.right).toBe(width);
        expect(step.right).toBeLessThanOrEqual(dish.left);
        expect(step.width).toBeGreaterThan(0);
      }
    },
  );

  it("comes back under the order column when the window narrows from 1280 × 800 to 390 × 844", async () => {
    await page.viewport(1280, 800);
    const { el, screen } = await tableWithSentWine({}, null);
    const sheet = await openStationSheet(el);
    const inset = () => sheet.style.getPropertyValue("--wt-row-actions-sheet-inline-inset").trim();
    const orderLeft = Math.round(
      screen.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect().left,
    );
    expect(orderLeft).toBeGreaterThan(0);
    expect(inset()).toMatch(new RegExp(`^${orderLeft}(\\.\\d+)?px 0px$`));

    await page.viewport(390, 844);
    await expect.poll(inset).toBe("0px 0px");
  });

  it.each([390, 1280])(
    "draws the stations across the same surface as the dish actions at %i wide",
    async (width) => {
      await page.viewport(width, 800);
      const { el } = await tableWithSentWine({}, width);
      await openSentDetails(panelOf(el), "line-1");
      await flush(el);
      const more = panelOf(el).shadowRoot!.querySelector("li[data-open] [data-sent-more]")!;
      const dishGround = getComputedStyle(
        actionSheetPart(more.shadowRoot!, "sheet"),
      ).backgroundColor;
      await userEvent.click(
        panelOf(el).shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!,
      );
      await expect.poll(() => stationSheet(el)?.open).toBe(true);
      const sheet = stationSheet(el)!;
      await sheet.updateComplete;
      const surface = sheet.shadowRoot!.querySelector("[part='sheet']")!;
      expect(getComputedStyle(surface).backgroundColor).toBe(dishGround);
      const answers = sheet.querySelectorAll("wt-answer-row");
      expect(answers).toHaveLength(stations.length);
      expect(answers[0]!.getBoundingClientRect().width).toBe(surface.clientWidth);
      // The sheet's own line runs down each side.
      expect(surface.getBoundingClientRect().width - surface.clientWidth).toBe(2);
    },
  );

  it("shows all four stations unscrolled on a 1280 × 800 till with the dish low, without jumping after it opens", async () => {
    await page.viewport(1280, 800);
    const four = [
      ...stations,
      station("prep", "Downstairs bar prep", false),
      station("pastry", "Pastry", false),
    ];
    const { el, screen } = await tableWithSentWine({
      listStations: vi.fn().mockResolvedValue(four),
    });
    screen.style.marginTop = "256px";
    await flush(el);
    await openSentDetails(panelOf(el), "line-1");
    await flush(el);
    const more = panelOf(el).shadowRoot!.querySelector("li[data-open] [data-sent-more]")!;
    const trigger = more.querySelector("[data-sent-row]")!.getBoundingClientRect();
    expect(trigger.top).toBeGreaterThan(340);
    await expect.poll(() => more.querySelector("[data-sent-line-station]") !== null).toBe(true);
    await frames(2);
    const panel = () =>
      stationSheet(el)?.shadowRoot?.querySelector<HTMLElement>("[part='sheet']") ?? null;
    const recording = recordFrames(panel);
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!,
    );
    await expect.poll(() => stationSheet(el)?.open).toBe(true);
    const sheet = stationSheet(el)!;
    await sheet.updateComplete;
    const rows = panel()!.querySelector<HTMLElement>("[part='rows']")!;
    await expect.poll(() => rows.scrollHeight <= rows.clientHeight + 1).toBe(true);
    expect(sheet.querySelectorAll("wt-answer-row")).toHaveLength(4);
    await frames(3);
    const box = panel()!.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(8);
    expect(box.bottom).toBeLessThanOrEqual(792);
    expect(box.right).toBeLessThanOrEqual(trigger.left);
    expectShownOnlyAt(recording.stop(), box);
  });

  /** Each frame from the tap: when, whether the ⋮ sheet or the step's sheet is seen, and how many
   * layers veil the page at full strength. */
  function recordSheets(el: TillApp) {
    const seen: { at: number; sheet: boolean; veils: number }[] = [];
    let running = true;
    const layers = () => {
      const more = panelOf(el).shadowRoot!.querySelector("li[data-open] [data-sent-more]");
      return [
        [more?.shadowRoot?.querySelector("[popover]"), actionSheetPart(more?.shadowRoot)],
        [
          stationSheet(el)?.shadowRoot?.querySelector("[popover]"),
          stationSheet(el)?.shadowRoot?.querySelector("[part='sheet']"),
        ],
      ];
    };
    const tick = (at: number) => {
      if (!running) return;
      const open = layers().filter(([layer]) => layer?.matches(":popover-open") === true);
      seen.push({
        at,
        sheet: open.some(([, sheet]) => {
          const box = sheet!.getBoundingClientRect();
          return (
            sheet!.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
            box.width > 0 &&
            box.height > 0
          );
        }),
        veils: open.filter(([layer]) => {
          const veil = getComputedStyle(layer!, "::before");
          return (
            veil.display !== "none" &&
            veil.visibility === "visible" &&
            veil.opacity === "1" &&
            veil.backdropFilter === "blur(4px)"
          );
        }).length,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return () => {
      running = false;
      return seen;
    };
  }

  /** Stations that take `ms` to come once `slow` is set, or are refused with `refuse`. */
  function slowStations(ms: number, refuse = false) {
    const read = { slow: false };
    const listStations = vi.fn(async () => {
      if (!read.slow) return stations;
      await new Promise((resolve) => setTimeout(resolve, ms));
      if (refuse) throw { code: "server.internal" };
      return stations;
    });
    return { read, listStations };
  }

  async function tapStationRecording(el: TillApp) {
    await openSentDetails(panelOf(el), "line-1");
    await flush(el);
    await frames(2);
    const stop = recordSheets(el);
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!,
    );
    return stop;
  }

  it.each([390, 1280])(
    "shows a sheet, the page veiled once, on every frame from the tap until the step at %i wide",
    async (width) => {
      await page.viewport(width, 800);
      const { read, listStations } = slowStations(200);
      const { el } = await tableWithSentWine({ listStations }, width);
      read.slow = true;
      const stop = await tapStationRecording(el);
      await expect.poll(() => stationSheet(el)?.open, { timeout: 2000 }).toBe(true);
      await expect.poll(() => stationSheet(el)!.hasAttribute("data-placing")).toBe(false);
      await expect.poll(() => dishSheetOpen(el)).toBe(false);
      await frames(3);
      const seen = stop();
      expect(seen.at(-1)!.at - seen[0]!.at, "ms recorded").toBeGreaterThanOrEqual(200);
      expect(seen.filter((frame) => !frame.sheet).length, "frames with no sheet seen").toBe(0);
      expect(
        seen.filter((frame) => frame.veils !== 1).length,
        "frames not veiled exactly once",
      ).toBe(0);
    },
  );

  it("keeps the ⋮ sheet, its choices held, while the stations come", async () => {
    const { read, listStations } = slowStations(200);
    const { el } = await tableWithSentWine({ listStations });
    read.slow = true;
    await openSentDetails(panelOf(el), "line-1");
    await flush(el);
    const station = () =>
      panelOf(el).shadowRoot!.querySelector<HTMLButtonElement>(
        "li[data-open] [data-sent-line-station]",
      );
    await userEvent.click(station()!);
    await flush(el);
    expect(dishSheetOpen(el)).toBe(true);
    expect(stationSheet(el)).toBeNull();
    // Busy, it takes no press but keeps focus: aria-disabled rather than disabled.
    expect(station()!.disabled).toBe(false);
    expect(station()!.getAttribute("aria-disabled")).toBe("true");
    expect(station()!.getAttribute("aria-busy")).toBe("true");
    await expect.poll(() => stationSheet(el)?.open, { timeout: 2000 }).toBe(true);
  });

  it("opens no step once the ⋮ sheet is closed while the stations come", async () => {
    const { read, listStations } = slowStations(200);
    const { el } = await tableWithSentWine({ listStations });
    read.slow = true;
    await openSentDetails(panelOf(el), "line-1");
    await flush(el);
    await userEvent.click(
      panelOf(el).shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!,
    );
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => dishSheetOpen(el)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await flush(el);
    expect(stationSheet(el)).toBeNull();
  });

  it("shows a sheet on every frame when the stations read fails, the step listing those known", async () => {
    const { read, listStations } = slowStations(200, true);
    const { el } = await tableWithSentWine({ listStations });
    read.slow = true;
    const stop = await tapStationRecording(el);
    await expect.poll(() => stationSheet(el)?.open, { timeout: 2000 }).toBe(true);
    await expect.poll(() => dishSheetOpen(el)).toBe(false);
    await frames(3);
    const seen = stop();
    expect(seen.at(-1)!.at - seen[0]!.at, "ms recorded").toBeGreaterThanOrEqual(200);
    expect(seen.filter((frame) => !frame.sheet).length, "frames with no sheet seen").toBe(0);
    expect(
      [...stationSheet(el)!.querySelectorAll<WtAnswerRow>("wt-answer-row")].map((row) => row.label),
    ).toEqual(["Kitchen", "Upstairs bar"]);
  });

  it("lists the stations, the current one marked as making it now, under the step's heading", async () => {
    const { el } = await tableWithSentWine();
    const sheet = await openStationSheet(el);
    expect(el.shadowRoot!.querySelector("till-station-choice-dialog")).toBeNull();
    expect(sheet.heading).toBe(t("table.move_station_heading"));
    expect(sheet.backLabel).toBe("Vino");
    const rows = [...sheet.querySelectorAll<WtAnswerRow>("wt-answer-row")];
    expect(
      rows.map((each) => [each.dataset.station, each.label, each.description, each.current]),
    ).toEqual([
      ["kitchen", "Kitchen", t("table.station_making"), true],
      ["bar", "Upstairs bar", "", false],
    ]);
  });

  it("keeps off the dish's row, as the Cancel sheet does, on a 1280 × 560 till", async () => {
    await page.viewport(1280, 560);
    const { el } = await tableWithSentWine();
    const sheet = await openStationSheet(el);
    await frames(3);
    const box = sheet.shadowRoot!.querySelector("[part='sheet']")!.getBoundingClientRect();
    const row = panelOf(el).shadowRoot!.querySelector("li[data-open]")!.getBoundingClientRect();
    const off = box.bottom <= row.top || box.top >= row.bottom || box.right <= row.left;
    expect(off, JSON.stringify({ box, row })).toBe(true);
  });

  it("keeps above the order's Pay and Send, as the Cancel sheet does", async () => {
    const { el } = await tableWithSentWine();
    const sheet = await openStationSheet(el);
    expect(sheet.floor).toBe(
      el
        .shadowRoot!.querySelector("till-table-order-screen")!
        .shadowRoot!.querySelector("[data-order-foot-bar]"),
    );
    expect(sheet.floor).not.toBeNull();
  });

  it("moves the dish with one tap on another station, then closes", async () => {
    const { el, moveDishStation } = await tableWithSentWine();
    await openStationSheet(el);
    await userEvent.click(stationRow(el, "bar"));
    await flush(el);
    expect(moveDishStation).toHaveBeenCalledOnce();
    expect(moveDishStation).toHaveBeenCalledWith(
      "wo-4",
      {
        submissionId: expect.any(String),
        lineIds: ["line-1"],
        stationId: "bar",
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      },
      expect.any(Object),
    );
    expect(stationSheet(el)).toBeNull();
  });

  it("closes on the box's answer, then slides away", async () => {
    const { el, moveDishStation } = await tableWithSentWine();
    const sheet = await openStationSheet(el);
    el.style.setProperty("--wt-duration-move", "9s");
    await userEvent.click(stationRow(el, "bar"));
    await flush(el);
    expect(moveDishStation).toHaveBeenCalledOnce();
    expect(sheet.open).toBe(false);
    await expectSlidesAway(sheet);
  });

  it("sends nothing for a tap on the station already making it", async () => {
    const { el, moveDishStation } = await tableWithSentWine();
    await openStationSheet(el);
    await userEvent.click(stationRow(el, "kitchen"));
    await flush(el);
    expect(moveDishStation).not.toHaveBeenCalled();
    expect(stationSheet(el)?.open).toBe(true);
  });

  it("is busy while the box answers, and keeps a refusal in the sheet in today's words", async () => {
    let refuse!: (reason: unknown) => void;
    const moveDishStation = vi.fn(() => new Promise((_, reject) => (refuse = reject)));
    const { el } = await tableWithSentWine({ moveDishStation });
    await openStationSheet(el);
    await userEvent.click(stationRow(el, "bar"));
    await flush(el);
    expect(stationSheet(el)!.busy).toBe(true);
    refuse({ code: "ticket.already_started" });
    await flush(el);
    const sheet = stationSheet(el)!;
    expect(sheet.open).toBe(true);
    expect(sheet.busy).toBe(false);
    expect(sheetRefusal(sheet)).toBe(t("move_station.refused.ticket.already_started"));
    const alert = sheet.querySelector(".form-message[role=alert]")!;
    expect(alert.textContent).toBe(t("move_station.refused.ticket.already_started"));
    // In the danger colour, as every refusal in a sheet is.
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-danger)";
    sheet.append(probe);
    expect(getComputedStyle(alert).color).toBe(getComputedStyle(probe).color);
    probe.remove();
  });

  it("goes Back to the dish's ⋮ sheet", async () => {
    await page.viewport(1280, 800);
    const { el } = await tableWithSentWine();
    const sheet = await openStationSheet(el);
    await expect.poll(() => dishSheetOpen(el)).toBe(false);
    await userEvent.click(sheet.shadowRoot!.querySelector<HTMLElement>("[part='back']")!);
    await flush(el);
    expect(stationSheet(el)).toBeNull();
    await expect.poll(() => dishSheetOpen(el)).toBe(true);
    expect(
      panelOf(el).shadowRoot!.querySelector("li[data-open] [data-sent-line-station]"),
    ).not.toBeNull();
  });

  it("closes on Escape, moving nothing", async () => {
    const { el, moveDishStation } = await tableWithSentWine();
    await openStationSheet(el);
    await userEvent.keyboard("{Escape}");
    await flush(el);
    expect(stationSheet(el)).toBeNull();
    expect(moveDishStation).not.toHaveBeenCalled();
  });

  it.each([
    ["Escape", 390],
    ["Escape", 1280],
    ["a tap on the veiled page", 390],
    ["a tap on the veiled page", 1280],
    ["a swipe from the heading", 390],
  ] as const)("gives focus back to the dish row after %s at %i wide", async (how, width) => {
    await page.viewport(width, 800);
    const { el } = await tableWithSentWine({}, width);
    const step = await openStationSheet(el);
    const bar = stationRow(el, "bar").shadowRoot!.querySelector("button")!;
    bar.focus();
    expect(deepActive()).toBe(bar);
    const trigger = panelOf(el).shadowRoot!.querySelector("li[data-open] [data-sent-row]")!;
    if (how === "Escape") await userEvent.keyboard("{Escape}");
    else if (how === "a swipe from the heading")
      await commands.touchGesture({
        at: "wt-step-sheet[data-move-station-sheet] h2",
        moveBy: { x: 0, y: 80 },
      });
    else
      await userEvent.click(step.shadowRoot!.querySelector<HTMLElement>("[part='layer']")!, {
        position: { x: 4, y: 4 },
      });
    await flush(el);
    expect(stationSheet(el)).toBeNull();
    expect(deepActive()).toBe(trigger);
  });

  it.each(["light", "dark"] as const)("is accessible in the %s theme", async (theme) => {
    setLocale("en");
    const { el } = await tableWithSentWine();
    const sheet = await openStationSheet(el);
    el.parentElement!.setAttribute("data-theme", theme);
    await expectNoA11yViolations(sheet);
  });
});

it("moves a mixed selection together including the portion already at the destination", async () => {
  const water = row("water", "Water", "1.000", {
    lineNo: 2,
    kitchen: { stationId: "bar", movable: true, state: "queued", firedAt: fired },
  });
  const { el, screen, moveDishStation } = await tableWithSentWine({
    readCurrentOrders: vi
      .fn()
      .mockResolvedValue({ ...orders, ungrouped: [orders.ungrouped[0], water] }),
    getTabLines: vi.fn().mockResolvedValue({
      lines: [sentWine, { ...sentWine, id: "water", lineNo: 2, stationId: "bar" }],
      revision: 1,
    }),
  });
  const panel = panelOf(el);
  for (const id of ["line-1", "water"]) {
    panel.shadowRoot!.querySelector<HTMLElement>(`[data-sent-select="${id}"]`)!.click();
    await flush(el);
  }
  const station = screen.shadowRoot!.querySelector<HTMLElement>("[data-selected-station]");
  expect(station).not.toBeNull();
  pastEarlyPress();
  await userEvent.click(station!);
  await flush(el);
  const sheet = stationSheet(el)!;
  expect(sheet.backLabel).toBe("");
  expect(sheet.querySelector(":scope > [data-sheet-message]")?.textContent).toContain(
    "Vino · Water",
  );
  expect(sheet.querySelector("[current]")).toBeNull();
  moveDishStation.mockRejectedValueOnce({ code: "ticket.already_started" });
  await userEvent.click(stationRow(el, "bar"));
  await flush(el);
  expect(sheetRefusal(stationSheet(el)!)).toBe(
    t("move_station.order_refused.ticket.already_started"),
  );
  expect(screen.sentSelection.count).toBe(2);
  await userEvent.click(stationRow(el, "bar"));
  await flush(el);
  expect(moveDishStation).toHaveBeenLastCalledWith(
    "wo-4",
    expect.objectContaining({ lineIds: ["line-1", "water"], stationId: "bar" }),
    expect.any(Object),
  );
  expect(stationSheet(el)).toBeNull();
  expect(screen.sentSelection.count).toBe(0);
});

it("marks a shared station for 100 portions, retains ticks on dismissal and explains the 101st", async () => {
  const dishes = Array.from({ length: 101 }, (_, i) =>
    row("wine-" + i, "Wine", "1.000", {
      lineNo: i + 1,
      kitchen: { stationId: "kitchen", movable: true, state: "queued", firedAt: fired },
    }),
  );
  const { el, screen } = await tableWithSentWine({
    readCurrentOrders: vi.fn().mockResolvedValue({ ...orders, ungrouped: dishes }),
  });
  screen.sentSelection.toggle(dishes.slice(0, 100).map((d) => d.lineId));
  await flush(el);
  const station = () => screen.shadowRoot!.querySelector<HTMLElement>("[data-selected-station]")!;
  pastEarlyPress();
  await userEvent.click(station());
  await flush(el);
  expect(stationRow(el, "kitchen").current).toBe(true);
  expect(stationSheet(el)!.textContent).toContain("Wine\u00a0×\u00a0100");
  await userEvent.keyboard("{Escape}");
  await flush(el);
  expect(stationSheet(el)).toBeNull();
  expect(screen.sentSelection.count).toBe(100);
  expect(screen.shadowRoot!.activeElement).toBe(station());
  screen.sentSelection.toggle(["wine-100"]);
  await flush(el);
  await userEvent.click(station());
  expect(screen.shadowRoot!.querySelector("[slot=message][role=alert]")?.textContent).toContain(
    "Too many dishes to move",
  );
  const cancel = () => screen.shadowRoot!.querySelector<HTMLElement>("[data-selected-cancel]")!;
  await userEvent.click(cancel());
  expect(screen.shadowRoot!.querySelector("[slot=message][role=alert]")?.textContent).toContain(
    "Too many dishes to cancel",
  );
  // The first two portions now share a row. Station still counts both.
  screen.lines = dishes.map(({ lineId, lineNo }, index) => ({
    ...sentWine,
    portion: true,
    unitPrecision: 0,
    priceQuantity: "1.000",
    id: lineId,
    lineNo,
    productId: index < 2 ? "wine" : lineId,
  }));
  await screen.updateComplete;
  expect(station().hasAttribute("unavailable")).toBe(true);
  expect(cancel().hasAttribute("unavailable")).toBe(false);
  const opened = vi.fn((event: Event) => event.stopPropagation());
  screen.addEventListener("cancel-item", opened);
  await userEvent.click(cancel());
  const rows = (
    opened.mock.calls[0]![0] as CustomEvent<
      import("./screens/item-cancellation.js").CancelItemDetail
    >
  ).detail.selection!.rows;
  expect(rows).toHaveLength(100);
  expect(rows).toContainEqual({ lineId: "wine-0", lineIds: ["wine-0", "wine-1"] });
  expect(stationSheet(el)).toBeNull();
});

it("counts the dishes already started or ready and names a single dish when the others are unticked", async () => {
  const dishes = [
    row("a", "Soup", "2.000", {
      kitchen: { stationId: "kitchen", movable: false, state: "preparing", firedAt: fired },
    }),
    row("b", "Wine", "1.000", {
      lineNo: 2,
      kitchen: { stationId: "bar", movable: false, state: "ready", firedAt: fired },
    }),
    row("c", "Tea", "1.000", { lineNo: 3, kitchen: null }),
    row("d", "Water", "1.000", { lineNo: 4 }),
  ];
  const { el, screen } = await tableWithSentWine({
    readCurrentOrders: vi.fn().mockResolvedValue({ ...orders, ungrouped: dishes }),
  });
  const explain = async (ids: string[]) => {
    screen.sentSelection.toggle(ids);
    await flush(el);
    pastEarlyPress();
    await userEvent.click(
      screen.shadowRoot!.querySelector<HTMLElement>("[data-selected-station]")!,
    );
    return screen.shadowRoot!.querySelector("[slot=message][role=alert]")?.textContent;
  };
  expect(await explain(["a", "b"])).toContain("The kitchen has started 3 of these dishes.");
  expect(await explain(["b"])).toContain("The kitchen has started Soup.");
  screen.sentSelection.toggle(["a"]);
  expect(await explain(["c"])).toContain("No station makes Tea.");
  expect(await explain(["d"])).toContain("No station makes 2 of these dishes.");
});

it("shows app refusals in the sent selection foot", async () => {
  const markServed = vi.fn().mockRejectedValue({ code: "server.internal" });
  const { el, screen } = await tableWithSentWine({ markServed });
  screen.sentSelection.toggle(["line-1"]);
  await flush(el);
  await userEvent.click(panelOf(el).shadowRoot!.querySelector<HTMLElement>("[data-serve-all]")!);
  expect(markServed).toHaveBeenCalledOnce();
  await flush(el);
  expect(
    screen.shadowRoot!.querySelector("[data-selection-foot] [role=alert]")?.textContent,
  ).toContain(t("table.error"));
});
