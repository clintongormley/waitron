import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { cleanup, host, mount, nextFrame } from "../test-helpers.js";
import "./wt-button.js";
import type { WtFormActions } from "./wt-form-actions.js";
import "./wt-form-actions.js";

// Runs in Chromium, which has scroll-state container queries, and in WebKit
// (WAITRON_UI_CORE_WEBKIT=1), which has not: the row must look held the same way in both.

const errors: string[] = [];
const recordError = (event: ErrorEvent) => errors.push(event.message);
beforeEach(() => {
  errors.length = 0;
  window.addEventListener("error", recordError);
});
afterEach(() => {
  window.removeEventListener("error", recordError);
  cleanup();
  expect(errors, "errors the page reported").toEqual([]);
});

const LINE = "rgb(4, 5, 6)";
const UNPAINTED = "rgba(0, 0, 0, 0)";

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
  await nextFrame();
  return { scroller, row };
}

async function scrollTo(scroller: HTMLElement, top: number) {
  scroller.scrollTop = top;
  await nextFrame();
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
    const view = scroller.getBoundingClientRect();
    const x = box.left + box.width / 2;
    for (const y of [box.bottom + 1, box.bottom + 12, view.bottom - 1])
      expect(document.elementFromPoint(x, y), `below the row, at ${y}, at ${top}`).toBe(row);
  }

  await scrollTo(scroller, end);
  const rested = row.getBoundingClientRect();
  expect(line(row), "at the end").toBe(UNPAINTED);
  expect(paintsBelow(row), "nothing painted below a row at rest").toBe(false);
  for (const x of [rested.left + 1, rested.left + rested.width / 2])
    expect(document.elementFromPoint(x, rested.bottom + 12), `below the rested row at ${x}`).toBe(
      scroller,
    );
});

test("in a scroller with no padding, draws the line along its top edge only while it is held, and being held keeps its height", async () => {
  const { scroller, row } = await mountRow(
    `<div style="height: 200px; overflow-y: auto"><div style="height: 1000px">Fields</div><wt-form-actions error="Correct the highlighted fields to continue."><wt-button slot="cancel">Cancel</wt-button><wt-button variant="primary">Save</wt-button></wt-form-actions></div>`,
  );
  const end = scroller.scrollHeight - scroller.clientHeight;
  const held = row.getBoundingClientRect();
  expect(held.bottom, "held at the scroller's foot").toBe(scroller.getBoundingClientRect().bottom);
  expect(line(row), "held").toBe(LINE);
  expect(bar(row).getBoundingClientRect().top, "the line on the row's top edge").toBe(held.top);
  await scrollTo(scroller, end - 1);
  expect(line(row), "held a pixel before rest").toBe(LINE);

  await scrollTo(scroller, end);
  expect(line(row), "at rest").toBe(UNPAINTED);
  expect(row.getBoundingClientRect().height, "being held keeps the row's height").toBe(held.height);
});

test("with its message, while held, draws the line 8 px above the message on the surface, and neither at rest", async () => {
  const { scroller, row } = await mountRow(
    `<div style="height: 200px; overflow-y: auto"><div style="height: 1000px">Fields</div><wt-form-actions error="Correct the highlighted fields to continue."><wt-button variant="primary">Save</wt-button></wt-form-actions></div>`,
  );
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  const band = () => getComputedStyle(bar(row), "::before");
  const message = row.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(bar(row).getBoundingClientRect().top, "the band ends where the message starts").toBe(
    message.getBoundingClientRect().top,
  );
  expect([band().height, band().borderTopWidth, band().position, band().bottom]).toEqual([
    "9px",
    "1px",
    "absolute",
    `${bar(row).getBoundingClientRect().height}px`,
  ]);
  expect([band().borderTopColor, band().backgroundColor], "held").toEqual([LINE, "rgb(7, 8, 9)"]);

  await scrollTo(scroller, scroller.scrollHeight - scroller.clientHeight);
  expect([band().borderTopColor, band().backgroundColor], "at rest").toEqual([
    UNPAINTED,
    UNPAINTED,
  ]);
});

test("on a page that does not scroll, draws no line and paints nothing below it", async () => {
  const { row } = await mountRow(`<div>${ROW}</div>`);
  expect(document.documentElement.scrollHeight).toBe(document.documentElement.clientHeight);
  expect(line(row)).toBe(UNPAINTED);
  expect(paintsBelow(row)).toBe(false);
});

test("follows a change of its scroller's bottom padding that leaves the row's own size alone", async () => {
  const { scroller, row } = await mountRow(
    `<div ${PADDED}><div style="height: 1000px">Fields</div>${ROW}</div>`,
  );
  const size = row.getBoundingClientRect();
  scroller.style.paddingBottom = "48px";
  await nextFrame();
  expect(row.getBoundingClientRect().width, "the row's width unchanged").toBe(size.width);
  expect(row.getBoundingClientRect().height, "the row's height unchanged").toBe(size.height);

  await scrollTo(scroller, scroller.scrollHeight - scroller.clientHeight - 1);
  const box = row.getBoundingClientRect();
  expect(box.bottom, "held above the new padding").toBe(
    scroller.getBoundingClientRect().bottom - 48,
  );
  expect(line(row), "line a pixel before rest").toBe(LINE);
  expect(paintsBelow(row), "padding painted a pixel before rest").toBe(true);
  const strip = below(row).getBoundingClientRect();
  expect([strip.top, strip.height]).toEqual([box.bottom, 48]);
  expect(document.elementFromPoint(box.left + box.width / 2, box.bottom + 40)).toBe(row);
});

test("stops observing a scroller it has left, measures the one it moves to, and observes nothing once removed", async () => {
  const observed = new Set<Element>();
  const observe = ResizeObserver.prototype.observe;
  const unobserve = ResizeObserver.prototype.unobserve;
  vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (
    this: ResizeObserver,
    target: Element,
    o?: ResizeObserverOptions,
  ) {
    observed.add(target);
    observe.call(this, target, o);
  });
  vi.spyOn(ResizeObserver.prototype, "unobserve").mockImplementation(function (
    this: ResizeObserver,
    target: Element,
  ) {
    observed.delete(target);
    unobserve.call(this, target);
  });
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const { scroller, row } = await mountRow(
    `<div ${PADDED}><div style="height: 1000px">Fields</div>${ROW}</div>`,
  );
  const next = document.createElement("div");
  next.style.cssText = "height: 200px; overflow-y: auto; padding-bottom: 40px";
  host.append(next);
  const watched = () => [scroller, row, next].filter((at) => observed.has(at));
  await vi.waitFor(() => expect(watched()).toEqual([scroller, row]));

  next.append(row);
  await vi.waitFor(() => expect(watched()).toEqual([row, next]));
  expect(below(row).style.height, "measured from the new scroller").toBe("40px");

  row.remove();
  expect(watched()).toEqual([]);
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
    row.error = "Correct the highlighted fields to continue.";
    await row.updateComplete;
    expect(getComputedStyle(bar(row), "::before").display, "no line above its message").toBe(
      "none",
    );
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
  await nextFrame();
  expect(document.activeElement).toBe(field);
  expect(scroller.scrollTop).toBe(top);
});

test.each(["nearest", "end"] as const)(
  "scrolled into view (block %s) while held over its scroller's padding, lands at the form's end with what is said just above it, draws neither there, and leaves no style on the row",
  async (block) => {
    const { scroller, row } = await mountRow(
      `<div ${PADDED}><div style="height: 1000px">Fields</div><p data-said style="margin: 0; height: 30px">Refused</p>${ROW}</div>`,
    );
    expect(paintsBelow(row), "the padding painted below the held row").toBe(true);
    const end = scroller.scrollHeight - scroller.clientHeight;

    row.scrollIntoView({ block });
    await nextFrame();

    expect(line(row), "no line at rest").toBe(UNPAINTED);
    expect(paintsBelow(row), "nothing painted below the row at rest").toBe(false);
    expect(scroller.scrollTop, "at the form's end, and no further").toBe(end);
    expect(scroller.scrollHeight - scroller.clientHeight, "the scrollable area unchanged").toBe(
      end,
    );
    const said = scroller.querySelector<HTMLElement>("[data-said]")!.getBoundingClientRect();
    expect(said.top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top);
    expect(said.bottom).toBe(row.getBoundingClientRect().top);
    expect(row.hasAttribute("style")).toBe(false);
  },
);
