import { afterEach, expect, test, vi } from "vitest";
import { cleanup, host, mount } from "../test-helpers.js";
import "./wt-button.js";
import type { WtFormActions } from "./wt-form-actions.js";
import "./wt-form-actions.js";

// Runs in Chromium, which has scroll-state container queries, and in WebKit
// (WAITRON_UI_CORE_WEBKIT=1), which has not: the row must look held the same way in both.

afterEach(cleanup);

const LINE = "rgb(4, 5, 6)";
const UNPAINTED = "rgba(0, 0, 0, 0)";

const frames = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

const bar = (row: WtFormActions) => row.shadowRoot!.querySelector<HTMLElement>("[data-bar]")!;
const below = (row: WtFormActions) => row.shadowRoot!.querySelector<HTMLElement>(".below")!;
const line = (row: WtFormActions) => getComputedStyle(bar(row)).borderTopColor;
const paintsBelow = (row: WtFormActions) => {
  const style = getComputedStyle(below(row));
  return style.display !== "none" && style.visibility === "visible";
};

async function mountRow(html: string) {
  const scroller = (await mount(html)) as HTMLElement;
  host.style.setProperty("--wt-color-border", LINE);
  const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  await frames();
  return { scroller, row };
}

async function scrollTo(scroller: HTMLElement, top: number) {
  scroller.scrollTop = top;
  await frames();
  expect(scroller.scrollTop).toBe(top);
}

const ROW = '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>';
const PADDED =
  'style="height: 200px; overflow-y: auto; padding-bottom: 24px; box-sizing: border-box"';

test("while held, draws the border token's line along its top and paints the scroller's padding below it, until the scroller's very end", async () => {
  const { scroller, row } = await mountRow(
    `<div ${PADDED}><div style="height: 1000px">Fields</div>${ROW}</div>`,
  );
  const end = scroller.scrollHeight - scroller.clientHeight;
  for (const top of [0, end - 1]) {
    await scrollTo(scroller, top);
    const box = row.getBoundingClientRect();
    expect(box.bottom, `held at ${top}`).toBe(scroller.getBoundingClientRect().bottom - 24);
    expect(line(row), `line at ${top}`).toBe(LINE);
    expect(paintsBelow(row), `padding painted at ${top}`).toBe(true);
    const strip = below(row).getBoundingClientRect();
    expect([strip.top, strip.height]).toEqual([box.bottom, 24]);
    const x = box.left + box.width / 2;
    expect(document.elementFromPoint(x, box.bottom + 12), `below the row at ${top}`).toBe(row);
  }

  await scrollTo(scroller, end);
  const rested = row.getBoundingClientRect();
  expect(line(row), "at the end").toBe(UNPAINTED);
  expect(paintsBelow(row), "nothing painted below a row at rest").toBe(false);
  expect(document.elementFromPoint(rested.left + 1, rested.bottom + 12)).toBe(scroller);
});

test("draws no line and paints nothing below it while nothing overflows", async () => {
  const { scroller, row } = await mountRow(
    `<div ${PADDED}><div style="height: 40px">Fields</div>${ROW}</div>`,
  );
  expect(scroller.scrollHeight).toBe(scroller.clientHeight);
  expect(line(row)).toBe(UNPAINTED);
  expect(paintsBelow(row)).toBe(false);
});

test("followed by more of its scroller, draws neither once it rests above what follows, though the scroller scrolls on", async () => {
  const { scroller, row } = await mountRow(
    `<div ${PADDED}><div><div style="height: 400px">Fields</div>${ROW}</div><div data-after style="height: 600px">After</div></div>`,
  );
  expect(line(row), "held over the fields").toBe(LINE);
  expect(paintsBelow(row), "held over the fields").toBe(true);

  // Scrolled so the row's own place, below the 400 px of fields, ends this far above the foot of
  // the padded view.
  const restAbove = (gap: number) =>
    scrollTo(scroller, 400 + row.getBoundingClientRect().height - (200 - 24 - gap));
  await restAbove(-1);
  expect(line(row), "held a pixel above its place").toBe(LINE);
  expect(paintsBelow(row), "held a pixel above its place").toBe(true);
  await restAbove(0);
  expect(line(row), "at its place").toBe(UNPAINTED);
  expect(paintsBelow(row), "at its place").toBe(false);
  await restAbove(40);
  const rested = row.getBoundingClientRect();
  expect(rested.bottom).toBe(scroller.getBoundingClientRect().bottom - 24 - 40);
  expect(scroller.scrollTop).toBeLessThan(scroller.scrollHeight - scroller.clientHeight);
  expect(line(row), "at rest above what follows").toBe(UNPAINTED);
  expect(paintsBelow(row), "at rest above what follows").toBe(false);
  expect(document.elementFromPoint(rested.left + 1, rested.bottom + 12)).toBe(
    scroller.querySelector("[data-after]"),
  );
});

test.each([
  ["in a dialog's footer slot", '<wt-form-actions slot="footer">', ""],
  ["laid out in place", "<wt-form-actions>", "--wt-form-actions-in-place: true;"],
])(
  "%s, in a scroller that overflows, draws no line and paints nothing below it",
  async (_, open, inPlace) => {
    const { row } = await mountRow(
      `<div style="height: 200px; overflow-y: auto; padding-bottom: 24px; box-sizing: border-box; ${inPlace}">${open}<wt-button variant="primary">Save</wt-button></wt-form-actions><div style="height: 1000px">Fields</div></div>`,
    );
    await vi.waitFor(() => expect(getComputedStyle(row).position).toBe("static"));
    expect(getComputedStyle(bar(row)).borderTopWidth).toBe("0px");
    expect(paintsBelow(row)).toBe(false);
  },
);

test("at rest above what follows, scrolls nothing for a field focused just below it", async () => {
  const { scroller, row } = await mountRow(
    `<div ${PADDED}><div><div style="height: 400px">Fields</div>${ROW}<input aria-label="Next" style="display: block; height: 16px; box-sizing: border-box" /></div><div style="height: 600px">After</div></div>`,
  );
  const top = 400 + row.getBoundingClientRect().height - (200 - 24 - 40);
  await scrollTo(scroller, top);
  const field = scroller.querySelector("input")!;
  expect(field.getBoundingClientRect().top).toBe(row.getBoundingClientRect().bottom);
  field.focus();
  await frames();
  expect(document.activeElement).toBe(field);
  expect(scroller.scrollTop).toBe(top);
});
