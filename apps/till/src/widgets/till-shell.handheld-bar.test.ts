import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  mountHandheldFloor,
  openTillMore,
  pageAt,
  resetPage,
  resizeVisibleArea,
} from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import type { BarTable } from "../state/bar-tables.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "../screens/till-floor-screen.js";

let originalLocale = currentLocale();

beforeEach(() => {
  originalLocale = currentLocale();
});

afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function atViewport(width: number, height: number, run: () => Promise<void>): Promise<void> {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  await frame();
  try {
    await run();
  } finally {
    await page.viewport(before.width, before.height);
  }
}

const tablesOf = (count: number, current?: string): BarTable[] =>
  Array.from({ length: count }, (_, i) => ({
    tableId: `t${i + 1}`,
    name: `T${i + 1}`,
    unsent: true,
    current: `t${i + 1}` === current,
    held: false,
  }));

const withLongName = (tables: BarTable[], tableId: string): BarTable[] =>
  tables.map((table) =>
    table.tableId === tableId
      ? { ...table, name: "Outside terrace by the garden beside the long dining room" }
      : table,
  );

const fadeOf = (scroller: HTMLElement) =>
  parseFloat(getComputedStyle(scroller).getPropertyValue("--fade-width"));

const floorOf = (el: TillShell) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-floor-zone-chooser]")!;
const scrollerOf = (el: TillShell) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-bar-table]")!.parentElement!;

async function mountFloorOnPage(formFactor: TillShell["formFactor"]) {
  const { el, host } = await mountHandheldFloor({ formFactor, operatorName: "Ana" });
  host.removeAttribute("data-wt-theme-root");
  host.id = "app";
  host.style.display = "flex";
  host.style.flexDirection = "column";
  el.style.minHeight = "0";
  return el;
}

it("moves the phone bar and keeps the open More sheet joined to it when the visible area shrinks", async () => {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const resize = resizeVisibleArea();
  const el = await mountFloorOnPage("phone-portrait");
  const bar = el.shadowRoot!.querySelector("[data-floor-bar]")!;
  const more = await openTillMore(el);
  const sheet = actionSheetPart(more.shadowRoot!);
  expect(bar.getBoundingClientRect().bottom).toBeGreaterThan(620);
  resize(620);
  await expect.poll(() => bar.getBoundingClientRect().bottom).toBeLessThanOrEqual(620);
  await expect
    .poll(() => sheet.getBoundingClientRect().bottom)
    .toBeCloseTo(bar.getBoundingClientRect().top, 0);
  const layer = more.shadowRoot!.querySelector("[popover]")!;
  const veilBottom =
    layer.getBoundingClientRect().bottom - parseFloat(getComputedStyle(layer, "::before").bottom);
  expect(veilBottom).toBeCloseTo(bar.getBoundingClientRect().top, 0);
});

it("keeps the floor controls visible when a sideways phone loses visible height", async () => {
  await pageAt(844, 390);
  onTestFinished(resetPage);
  const resize = resizeVisibleArea();
  const el = await mountFloorOnPage("till");
  const more = await openTillMore(el);
  const sheet = actionSheetPart(more.shadowRoot!);
  const bottom = () =>
    el.shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect().bottom;
  expect(bottom()).toBeGreaterThan(330);
  resize(330);
  await expect.poll(bottom).toBeLessThanOrEqual(330);
  await expect.poll(() => sheet.getBoundingClientRect().bottom).toBeLessThanOrEqual(330);
});

describe("a handheld's bar with more table buttons than fit", () => {
  for (const width of [360, 390]) {
    for (const theme of ["light", "dark"] as const) {
      it(`keeps the zone chooser in view while the table shortcuts scroll, at ${width} in ${theme}`, async () => {
        setLocale("en-GB");
        await atViewport(width, 844, async () => {
          const { el } = await mountHandheldFloor(
            {
              formFactor: "phone-portrait",
              activeScreen: "floor",
              operatorName: "Ana",
              barTables: tablesOf(10, "t10"),
            },
            theme,
          );
          const scroller = scrollerOf(el);
          await vi.waitFor(() => expect(Math.abs(scroller.scrollLeft)).toBeGreaterThan(0));
          expect(scroller.contains(floorOf(el))).toBe(false);
          const bar = el.shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect();
          const floor = floorOf(el).getBoundingClientRect();
          expect(floor.width).toBeGreaterThan(0);
          expect(floor.left).toBeGreaterThanOrEqual(bar.left);
          expect(floor.right).toBeLessThanOrEqual(bar.right);
          scroller.scrollLeft = 0;
          await frame();
          expect(floorOf(el).getBoundingClientRect().left).toBe(floor.left);
        });
      });
    }
  }

  it("fades the cut edge on the side that has more buttons, and neither once they all fit", async () => {
    setLocale("en-GB");
    await atViewport(390, 844, async () => {
      const { el } = await mountHandheldFloor({
        formFactor: "phone-portrait",
        activeScreen: "floor",
        operatorName: "Ana",
        barTables: tablesOf(10),
      });
      const scroller = scrollerOf(el);
      await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("end"));
      expect(getComputedStyle(scroller).maskImage).not.toBe("none");
      scroller.scrollLeft = scroller.scrollWidth;
      await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("start"));
      scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
      await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("both"));
      el.barTables = tablesOf(1);
      await el.updateComplete;
      await vi.waitFor(() => expect(scrollerOf(el).dataset.overflow).toBeUndefined());
      expect(getComputedStyle(scrollerOf(el)).maskImage).toBe("none");
    });
  });

  for (const direction of ["ltr", "rtl"] as const) {
    it(`fades only the start once scrolled to the far end, in ${direction}`, async () => {
      setLocale("en-GB");
      await atViewport(390, 844, async () => {
        const { el, host } = await mountHandheldFloor({
          formFactor: "phone-portrait",
          activeScreen: "floor",
          operatorName: "Ana",
          // Eleven: right to left on macOS, Chromium stopped this strip a pixel short of its far end.
          // That hangs on the font and the platform (a Linux container stopped at the end), so the
          // pixel markOverflow allows is pinned by edge-fade.test.ts, which sets the scroll itself.
          barTables: tablesOf(11),
        });
        host.dir = direction;
        const scroller = scrollerOf(el);
        await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("end"));
        scroller.scrollLeft = direction === "rtl" ? -scroller.scrollWidth : scroller.scrollWidth;
        await frame();
        await frame();
        expect(Math.abs(scroller.scrollLeft)).toBeGreaterThan(0);
        expect(scroller.dataset.overflow).toBe("start");
      });
    });
  }

  it("scrolls the selected table clear of the fade when a button lies beyond it", async () => {
    setLocale("en-GB");
    await atViewport(390, 844, async () => {
      const { el } = await mountHandheldFloor({
        formFactor: "phone-portrait",
        activeScreen: "floor",
        operatorName: "Ana",
        barTables: tablesOf(10, "t5"),
      });
      const scroller = scrollerOf(el);
      const fade = () => parseFloat(getComputedStyle(scroller).getPropertyValue("--fade-width"));
      await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("both"));
      expect(fade()).toBeGreaterThan(0);
      const view = scroller.getBoundingClientRect();
      const box = el.shadowRoot!.querySelector('[data-bar-table="t5"]')!.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(view.left + fade() - 0.5);
      expect(box.right).toBeLessThanOrEqual(view.right - fade() + 0.5);
    });
  });

  it("still fades the hidden buttons when an unselected table's name is wider than the strip", async () => {
    setLocale("en-GB");
    await atViewport(390, 844, async () => {
      const { el } = await mountHandheldFloor({
        formFactor: "phone-portrait",
        activeScreen: "floor",
        operatorName: "Ana",
        barTables: withLongName(tablesOf(10, "t5"), "t3"),
      });
      const scroller = scrollerOf(el);
      const long = el.shadowRoot!.querySelector('[data-bar-table="t3"]')!;
      expect(long.getBoundingClientRect().width).toBeGreaterThan(scroller.clientWidth);
      await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("both"));
      expect(fadeOf(scroller)).toBeGreaterThan(0);
      expect(getComputedStyle(scroller).maskImage).not.toBe("none");
    });
  });

  it("fades at full width while Floor is selected, whatever the tables' names", async () => {
    setLocale("en-GB");
    await atViewport(390, 844, async () => {
      const { el } = await mountHandheldFloor({
        formFactor: "phone-portrait",
        activeScreen: "floor",
        operatorName: "Ana",
        barTables: withLongName(tablesOf(10), "t1"),
      });
      const scroller = scrollerOf(el);
      const full = parseFloat(getComputedStyle(scroller).getPropertyValue("--wt-space-6")) * 2;
      await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("end"));
      await vi.waitFor(() => expect(fadeOf(scroller)).toBe(full));
    });
  });

  for (const direction of ["ltr", "rtl"] as const) {
    it(`shows the start of a selected table's name wider than the strip, in ${direction}`, async () => {
      setLocale("en-GB");
      await atViewport(390, 844, async () => {
        const { el, host } = await mountHandheldFloor({
          formFactor: "phone-portrait",
          activeScreen: "floor",
          operatorName: "Ana",
          barTables: withLongName(tablesOf(10), "t5"),
        });
        host.dir = direction;
        await frame();
        el.activeScreen = "order";
        el.barTables = withLongName(tablesOf(10, "t5"), "t5");
        await el.updateComplete;
        const scroller = scrollerOf(el);
        const button = el.shadowRoot!.querySelector('[data-bar-table="t5"]')!;
        await vi.waitFor(() => expect(Math.abs(scroller.scrollLeft)).toBeGreaterThan(0));
        await frame();
        const view = scroller.getBoundingClientRect();
        const box = button.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(view.width);
        if (direction === "ltr") expect(box.left).toBeCloseTo(view.left, 0);
        else expect(box.right).toBeCloseTo(view.right, 0);
      });
    });
  }

  it("leaves the fade's width alone while the strip scrolls", async () => {
    setLocale("en-GB");
    await atViewport(390, 844, async () => {
      const { el } = await mountHandheldFloor({
        formFactor: "phone-portrait",
        activeScreen: "floor",
        operatorName: "Ana",
        barTables: tablesOf(10),
      });
      const scroller = scrollerOf(el);
      await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("end"));
      await frame();
      await frame();
      scroller.style.setProperty("--fade-width", "7px");
      scroller.scrollLeft = scroller.scrollWidth;
      await vi.waitFor(() => expect(scroller.dataset.overflow).toBe("start"));
      expect(scroller.style.getPropertyValue("--fade-width")).toBe("7px");
    });
  });
});

describe("a handheld's bar above phone width", () => {
  it("keeps the zone chooser where it is as table shortcuts appear, at 1024", async () => {
    setLocale("en-GB");
    await atViewport(1024, 768, async () => {
      const { el } = await mountHandheldFloor({
        activeScreen: "floor",
        operatorName: "Marta Ruiz",
        barTables: [],
      });
      await frame();
      const at = [floorOf(el).getBoundingClientRect().left];
      for (const count of [1, 2]) {
        el.barTables = tablesOf(count);
        await el.updateComplete;
        await frame();
        at.push(floorOf(el).getBoundingClientRect().left);
      }
      expect(at).toEqual([at[0], at[0], at[0]]);
    });
  });
});

it("re-sizes the fade when the selected button's text grows and shrinks, without scrolling the strip", async () => {
  await atViewport(390, 844, async () => {
    const { el } = await mountHandheldFloor({
      formFactor: "phone-portrait",
      activeScreen: "floor",
      operatorName: "Ana",
      barTables: tablesOf(10, "t5"),
    });
    const strip = scrollerOf(el);
    const selected = el.shadowRoot!.querySelector<HTMLElement>('[data-bar-table="t5"]')!;
    const width = strip.getBoundingClientRect().width;
    const height = strip.getBoundingClientRect().height;
    selected.style.height = `${selected.getBoundingClientRect().height}px`;
    await vi.waitFor(() => expect(fadeOf(strip)).toBeGreaterThan(0));
    const fullFade = fadeOf(strip);
    await frame();
    await frame();
    strip.scrollLeft = 0;
    await frame();
    const fontSize = parseFloat(getComputedStyle(selected).fontSize);
    selected.style.fontSize = `${fontSize * 24}px`;
    expect(selected.getBoundingClientRect().width).toBeGreaterThan(width);
    expect(strip.getBoundingClientRect().width).toBe(width);
    expect(strip.getBoundingClientRect().height).toBe(height);
    await vi.waitFor(() => expect(fadeOf(strip)).toBe(0));
    expect(strip.scrollLeft).toBe(0);
    selected.style.removeProperty("font-size");
    await vi.waitFor(() => expect(fadeOf(strip)).toBe(fullFade));
    expect(strip.scrollLeft).toBe(0);
  });
});
