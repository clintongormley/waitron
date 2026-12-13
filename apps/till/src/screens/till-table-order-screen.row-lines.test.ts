import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { emulateForcedColours } from "@waitron/ui/src/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, distance, paintedPoints, rgb } from "../widgets/test-helpers.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import {
  beer,
  flan,
  ham,
  inWideShell,
  rowSettled,
  showView,
  tickToSelect,
} from "./till-table-order-screen.test-helpers.js";
import { snoozed } from "./till-table-order-screen.current-orders.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(414, 896);
});

/** The order area's sides: the window's on a narrow screen, the order column's inside its
 * dividing border side by side. */
function orderArea(el: HTMLElement, wide: boolean): { left: number; right: number } {
  if (!wide) return { left: 0, right: window.innerWidth };
  const pane = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
  const box = pane.getBoundingClientRect();
  return { left: box.left + parseFloat(getComputedStyle(pane).borderLeftWidth), right: box.right };
}

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

/** Reads pixels from one screenshot of `host`, taken at the first read after the next frame and
 * again only once `changed()` says the page has moved. */
function shots(host: HTMLElement) {
  let read: ((x: number, y: number) => number[]) | null = null;
  return {
    changed() {
      read = null;
    },
    async at(x: number, y: number): Promise<number[]> {
      if (read === null) {
        await frame();
        read = await paintedPoints(host);
      }
      return read(x, y);
    },
  };
}
type Shots = ReturnType<typeof shots>;

it.each([
  // width, height, handheld, the quantity's left edge in a 24 px page padding. The browser window
  // is 720 px tall, so no frame here is scaled to fit it and a screenshot holds each pixel as drawn.
  [390, 720, true, 68],
  [700, 720, false, 76],
  [1024, 720, false, 653],
])(
  "at %i × %i the lines between sent rows run the order area's width, the words unmoved",
  async (width, height, handheld, quantityLeft) => {
    const { el, host } = await inWideShell(width, height, { handheld, currentOrders: snoozed() });
    expect(window.frameElement!.getBoundingClientRect().height, "an unscaled frame").toBe(height);
    await showView(el, "order", { ifShown: true });
    const sent = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await sent.updateComplete;
    const reminder = sent.shadowRoot!.querySelector<HTMLElement>(".reminder")!;
    if (!clear(el, reminder)) await centred(reminder);
    const lined = [
      ...sent.shadowRoot!.querySelectorAll<HTMLElement>(".sent-row:not(.sent-portion), .reminder"),
    ].filter((row) => clear(el, row));
    expect(lined.filter((row) => row.matches(".sent-row")).length).toBeGreaterThanOrEqual(2);
    expect(lined.some((row) => row.matches(".reminder"))).toBe(true);
    const area = orderArea(el, width === 1024);
    const shot = shots(host);
    for (const row of lined) {
      const quantity = row.querySelector(".row-qty");
      if (quantity !== null) expect(quantity.getBoundingClientRect().left).toBe(quantityLeft);
      const box = row.getBoundingClientRect();
      const line = rgb(getComputedStyle(row).borderBottomColor);
      const y = Math.ceil(box.bottom) - 1;
      for (const x of [area.left, area.right - 1]) {
        const painted = await shot.at(x, y);
        const above = await shot.at(x, y - 3);
        const where = `${row.className} at x ${x}: ${painted}, above it ${above}`;
        expect(distance(painted, line), where).toBeLessThan(3);
        expect(distance(above, line), where).toBeGreaterThan(10);
      }
    }
  },
);

it("an opened sent row keeps its frame inside the list, its line not drawn to the window's sides", async () => {
  const { el, host } = await inWideShell(390, 720, { handheld: true, currentOrders: snoozed() });
  await showView(el, "order", { ifShown: true });
  const sent = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await sent.updateComplete;
  const closed = sent.shadowRoot!.querySelector<HTMLElement>("li.sent-row:has(> [data-sent-row])")!;
  const before = closed.getBoundingClientRect();
  closed.querySelector<HTMLElement>("[data-sent-row]")!.click();
  await sent.updateComplete;
  const opened = sent.shadowRoot!.querySelector<HTMLElement>(".sent-row[data-open]")!;
  expect(opened).toBe(closed);
  const box = opened.getBoundingClientRect();
  expect(box.left).toBeGreaterThan(before.left);
  expect(box.right).toBeLessThan(before.right);
  const others = sent.shadowRoot!.querySelector<HTMLElement>(".sent-row:not([data-open])")!;
  const line = rgb(getComputedStyle(others).borderBottomColor);
  const frame = rgb(getComputedStyle(opened).borderBottomColor);
  const y = Math.ceil(box.bottom) - 1;
  const shot = shots(host);
  for (const x of [0, Math.floor(box.left) - 2, Math.ceil(box.right) + 1, window.innerWidth - 1]) {
    const painted = await shot.at(x, y);
    expect(distance(painted, line), `x ${x}: ${painted}`).toBeGreaterThan(10);
    expect(distance(painted, frame), `x ${x}: ${painted}`).toBeGreaterThan(10);
  }
});

/** The order area's grey line colour, read from a closed sent row's bottom border. */
function lineColour(el: HTMLElement) {
  const sent = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  const row = sent.shadowRoot!.querySelector<HTMLElement>(".sent-row:not([data-open])")!;
  return rgb(getComputedStyle(row).borderBottomColor);
}

/** Whether `row` is drawn whole, clear of the screen's top bar, the order dock and the pane's
 * scrolled-out parts. */
function clear(el: HTMLElement, row: HTMLElement): boolean {
  const box = row.getBoundingClientRect();
  const rect = (selector: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
  const pane = rect("[data-draft-pane]")!;
  const top = Math.max(0, rect("[data-order-top-bar]")?.bottom ?? 0, pane.top);
  const bottom = Math.min(
    window.innerHeight,
    rect("[data-order-dock]")?.top ?? Infinity,
    pane.bottom,
  );
  return box.top >= top && box.bottom <= bottom;
}

/** Waits for `row` to settle, scrolls it into view unless it is already clear, and checks its line and its own background
 * reach the order area's sides: the line at its last pixel row, from `edge` px in, the background
 * at its middle 2 px inside each side. */
async function reachesSides(
  el: HTMLElement,
  shot: Shots,
  row: HTMLElement,
  area: { left: number; right: number },
  edge = 0,
): Promise<void> {
  const top = row.getBoundingClientRect().top;
  await rowSettled(row);
  if (row.getBoundingClientRect().top !== top) shot.changed();
  if (!clear(el, row)) {
    row.scrollIntoView({ block: "center" });
    await rowSettled(row);
    shot.changed();
  }
  const box = row.getBoundingClientRect();
  const line = lineColour(el);
  const fill = rgb(getComputedStyle(row).backgroundColor);
  const y = Math.ceil(box.bottom) - 1;
  const middle = Math.round((box.top + box.bottom) / 2);
  for (const x of [area.left + edge, area.right - 1]) {
    const painted = await shot.at(x, y);
    const above = await shot.at(x, y - 3);
    const where = `${row.className} line at x ${x}: ${painted}, above it ${above}`;
    expect(distance(painted, line), where).toBeLessThan(3);
    expect(distance(above, line), where).toBeGreaterThan(10);
  }
  for (const x of [area.left + edge + 2, area.right - 3]) {
    const painted = await shot.at(x, middle);
    expect(distance(painted, fill), `${row.className} fill at x ${x}: ${painted}`).toBeLessThan(3);
  }
}

const draftEntries = (el: HTMLElement) => [
  ...el
    .shadowRoot!.querySelector<HTMLElement>(".draft-section > till-basket")!
    .shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry.draft-row"),
];

it.each([
  // width, height, handheld, where the draft quantity starts.
  [390, 720, true, 68],
  [370, 720, true, 63.5],
  [350, 720, true, 60],
  [700, 720, false, 76],
  [1024, 720, false, 653],
])(
  "at %i × %i the draft rows' backgrounds and lines run the order area's width, the words unmoved",
  async (width, height, handheld, quantityLeft) => {
    const { el, host } = await inWideShell(width, height, { handheld, currentOrders: snoozed() });
    el.draftStore!.addProduct(beer, "2");
    el.draftStore!.addProduct(flan, "1");
    await el.updateComplete;
    await showView(el, "order", { ifShown: true });
    const drafts = draftEntries(el);
    expect(drafts.length).toBeGreaterThanOrEqual(2);
    expect(drafts.some((row) => row.hasAttribute("data-last-added"))).toBe(true);
    const area = orderArea(el, width === 1024);
    const shot = shots(host);
    for (const row of drafts) {
      await reachesSides(el, shot, row, area);
      expect(row.querySelector(".row-qty")!.getBoundingClientRect().left).toBe(quantityLeft);
    }
  },
);

it.each([
  // width, handheld, where the menu-ended row's quantity starts.
  [390, true, 68],
  [1024, false, 653],
])(
  "at %i px a ticked row, a menu-ended row and an unfolded dish run the order area's width",
  async (width, handheld, quantityLeft) => {
    const { el, host } = await inWideShell(width, 720, { handheld, currentOrders: snoozed() });
    el.draftStore!.addProduct(beer, "2");
    el.draftStore!.addProduct(flan, "1");
    el.draftStore!.addProduct(ham, "1");
    el.draftStore!.setEndedPeriods([
      undefined,
      undefined,
      { menuId: "menu-table", periodName: "Lunch", station: "Kitchen" },
    ]);
    await el.updateComplete;
    await showView(el, "order", { ifShown: true });
    const area = orderArea(el, !handheld);
    const ended = draftEntries(el).find((row) => row.matches(".period-ended-entry"))!;
    // The amber edge, --wt-space-1 wide, covers the line's first pixels.
    const amberWidth = parseFloat(getComputedStyle(ended).getPropertyValue("--wt-space-1"));
    const shot = shots(host);
    await reachesSides(el, shot, ended, area, amberWidth);
    expect(ended.querySelector(".row-qty")!.getBoundingClientRect().left).toBe(quantityLeft);
    const probe = ended.appendChild(document.createElement("span"));
    probe.style.color = "var(--wt-color-warning)";
    const amber = rgb(getComputedStyle(probe).color);
    probe.remove();
    const middle = Math.round(
      (ended.getBoundingClientRect().top + ended.getBoundingClientRect().bottom) / 2,
    );
    expect(distance(await shot.at(area.left + 1, middle), amber)).toBeLessThan(3);

    el.shadowRoot!.querySelector<HTMLElement>('[data-split-draft-line="0"]')!.click();
    await el.updateComplete;
    shot.changed();
    await reachesSides(
      el,
      shot,
      el.shadowRoot!.querySelector<HTMLElement>(".draft-family-controls")!,
      area,
    );

    await tickToSelect(el, 1);
    shot.changed();
    const ticked = draftEntries(el).find((row) => row.hasAttribute("data-ticked"))!;
    await reachesSides(el, shot, ticked, area);
  },
);

it.each([
  // width, height, handheld, where the heading starts.
  [390, 720, true, 32],
  [350, 720, true, 32],
  [700, 720, false, 40],
  [1024, 720, false, 617],
])(
  "at %i × %i the new course's heading band runs the order area's width without moving the heading",
  async (width, height, handheld, headingLeft) => {
    const { el, host } = await inWideShell(width, height, { handheld, currentOrders: snoozed() });
    el.draftStore!.addProduct(beer, "2");
    el.draftStore!.addProduct(flan, "1");
    await el.updateComplete;
    await showView(el, "order", { ifShown: true });
    const header = el.shadowRoot!.querySelector<HTMLElement>(".draft-course-header")!;
    // The band is the page's colour on a narrow screen, so it is repainted to be told apart.
    header.style.setProperty("--wt-color-bg", "rgb(200, 0, 0)");
    header.scrollIntoView({ block: "center" });
    await rowSettled(header);
    const words = header.querySelector("wt-course-heading")!.getBoundingClientRect().left;
    const box = header.getBoundingClientRect();
    const band = rgb(getComputedStyle(header).backgroundColor);
    expect(band).toEqual([200, 0, 0]);
    const area = orderArea(el, width === 1024);
    const shot = shots(host);
    const middle = Math.round((box.top + box.bottom) / 2);
    for (const x of [area.left + 2, area.right - 3]) {
      const painted = await shot.at(x, middle);
      expect(distance(painted, band), `band at x ${x}: ${painted}, words ${words}`).toBeLessThan(3);
    }
    expect(words).toBe(headingLeft);
  },
);

/** A screen with sent rows, two new dishes and a third whose menu has ended. `beforeDrafts` runs
 * on the order view before the dishes are added. */
async function withMenuEndedRow(
  width: number,
  handheld: boolean,
  beforeDrafts: (shell: Awaited<ReturnType<typeof inWideShell>>) => Promise<void> = async () => {},
) {
  const shell = await inWideShell(width, 720, { handheld, currentOrders: snoozed() });
  const { el } = shell;
  await showView(el, "order", { ifShown: true });
  await beforeDrafts(shell);
  el.draftStore!.addProduct(beer, "2");
  el.draftStore!.addProduct(flan, "1");
  el.draftStore!.addProduct(ham, "1");
  el.draftStore!.setEndedPeriods([
    undefined,
    undefined,
    { menuId: "menu-table", periodName: "Lunch", station: "Kitchen" },
  ]);
  await el.updateComplete;
  const ended = draftEntries(el).find((row) => row.matches(".period-ended-entry"))!;
  return { ...shell, ended };
}

/** Scrolls `row` into the middle of the pane and returns its box once it has settled. */
async function centred(row: HTMLElement): Promise<DOMRect> {
  row.scrollIntoView({ block: "center" });
  await rowSettled(row);
  return row.getBoundingClientRect();
}

it.each([
  [390, true],
  [1024, false],
])(
  "at %i px in forced colours the menu-ended edge and the lines below rows keep the system colours",
  async (width, handheld) => {
    await emulateForcedColours("active");
    try {
      const { el, host, ended } = await withMenuEndedRow(width, handheld, async ({ el, host }) => {
        const sent = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
        await sent.updateComplete;
        const reminder = sent.shadowRoot!.querySelector<HTMLElement>(".reminder")!;
        if (!clear(el, reminder)) await centred(reminder);
        const lined = [
          ...sent.shadowRoot!.querySelectorAll<HTMLElement>(
            ".sent-row:not(.sent-portion), .reminder",
          ),
        ].filter((row) => clear(el, row));
        expect(lined.filter((row) => row.matches(".sent-row")).length).toBeGreaterThanOrEqual(2);
        expect(lined.some((row) => row.matches(".reminder"))).toBe(true);
        const shot = shots(host);
        for (const row of lined) {
          const box = row.getBoundingClientRect();
          const line = rgb(getComputedStyle(row).borderBottomColor);
          const y = Math.ceil(box.bottom) - 1;
          for (const x of [Math.ceil(box.left) + 2, Math.floor(box.right) - 3]) {
            const painted = await shot.at(x, y);
            const above = await shot.at(x, y - 3);
            const where = `${row.className} line at x ${x}: ${painted}, above it ${above}, line ${line}`;
            expect(distance(painted, line), where).toBeLessThan(3);
            expect(distance(above, line), where).toBeGreaterThan(10);
          }
        }
      });
      const shot = shots(host);
      const box = await centred(ended);
      shot.changed();
      const edge = rgb(getComputedStyle(ended).borderInlineStartColor);
      const fill = rgb(getComputedStyle(ended).backgroundColor);
      expect(distance(edge, fill), `edge ${edge}, fill ${fill}`).toBeGreaterThan(10);
      const middle = Math.round((box.top + box.bottom) / 2);
      const atStart = await shot.at(Math.floor(box.left) + 1, middle);
      expect(distance(atStart, edge), `menu-ended edge at its start: ${atStart}`).toBeLessThan(3);

      const plain = draftEntries(el).filter(
        (row) => !row.matches(".period-ended-entry, [data-last-added], [data-ticked]"),
      );
      expect(plain.length).toBeGreaterThanOrEqual(1);
      for (const row of plain) {
        const rowBox = await centred(row);
        shot.changed();
        const line = rgb(getComputedStyle(row).borderBottomColor);
        const x = Math.round((rowBox.left + rowBox.right) / 2);
        const y = Math.ceil(rowBox.bottom) - 1;
        const painted = await shot.at(x, y);
        const above = await shot.at(x, y - 3);
        const where = `new dish's line: ${painted}, above it ${above}, line ${line}`;
        expect(distance(painted, line), where).toBeLessThan(3);
        expect(distance(above, line), where).toBeGreaterThan(10);
      }

      const header = el.shadowRoot!.querySelector<HTMLElement>(".draft-course-header")!;
      // Unforced, the band's reach would paint this red beside it.
      header.style.setProperty("--wt-color-bg", "rgb(200, 0, 0)");
      const headerBox = await centred(header);
      shot.changed();
      const band = rgb(getComputedStyle(header).backgroundColor);
      const area = orderArea(el, !handheld);
      const headerMiddle = Math.round((headerBox.top + headerBox.bottom) / 2);
      for (const x of [area.left + 2, area.right - 3]) {
        const painted = await shot.at(x, headerMiddle);
        expect(distance(painted, band), `beside the heading at x ${x}: ${painted}`).toBeLessThan(3);
      }

      el.shadowRoot!.querySelector<HTMLElement>('[data-split-draft-line="0"]')!.click();
      await el.updateComplete;
      const unfolded = el.shadowRoot!.querySelector<HTMLElement>(".draft-family-controls")!;
      const unfoldedBox = await centred(unfolded);
      shot.changed();
      const unfoldedLine = rgb(getComputedStyle(unfolded).borderBottomColor);
      const x = Math.round((unfoldedBox.left + unfoldedBox.right) / 2);
      const painted = await shot.at(x, Math.ceil(unfoldedBox.bottom) - 1);
      expect(distance(painted, unfoldedLine), `unfolded dish's line: ${painted}`).toBeLessThan(3);
    } finally {
      await emulateForcedColours(null);
    }
  },
);

it("at 390 px right to left the menu-ended edge is at the row's start, on the right", async () => {
  const { el, host, ended } = await withMenuEndedRow(390, true);
  host.dir = "rtl";
  await el.updateComplete;
  const box = await centred(ended);
  const probe = ended.appendChild(document.createElement("span"));
  probe.style.color = "var(--wt-color-warning)";
  const amber = rgb(getComputedStyle(probe).color);
  probe.remove();
  const area = orderArea(el, false);
  const middle = Math.round((box.top + box.bottom) / 2);
  const shot = shots(host);
  const right = await shot.at(area.right - 2, middle);
  expect(distance(right, amber), `at the right: ${right}`).toBeLessThan(3);
  for (const x of [area.left + 1, Math.floor(box.left) + 1]) {
    const painted = await shot.at(x, middle);
    expect(distance(painted, amber), `at x ${x}: ${painted}`).toBeGreaterThan(10);
  }
  const amberWidth = parseFloat(getComputedStyle(ended).getPropertyValue("--wt-space-1"));
  await reachesSides(el, shot, ended, { left: area.left, right: area.right - amberWidth });
});
