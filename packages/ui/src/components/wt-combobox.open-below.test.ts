import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import "./wt-combobox.js";
import "./wt-full-screen-panel.js";
import type { WtCombobox } from "./wt-combobox.js";

afterEach(cleanup);

const HEADER = 40;
const FOOTER = 80;

function options(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    value: String(index),
    label: `Printer ${index}`,
  }));
}

function parts(el: WtCombobox) {
  const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
  const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  return { trigger, popup };
}

/** A full-screen panel `height` tall with a header and a foot bar, its body holding `before` px of form, then the
 * field, then `after` px more. */
async function inPanel({
  height,
  before,
  after = 40,
  rows = 5,
  attributes = "open-below",
  search = "never",
}: {
  height: number;
  before: number;
  after?: number;
  rows?: number;
  attributes?: string;
  search?: string;
}) {
  const panel = await mount(`<wt-full-screen-panel>
      <div slot="header" style="height: ${HEADER}px"></div>
      <div style="height: ${before}px"></div>
      <wt-combobox label="Printer" search="${search}" ${attributes}></wt-combobox>
      <div style="height: ${after}px"></div>
      <div slot="footer" style="height: ${FOOTER}px"></div>
    </wt-full-screen-panel>`);
  host.style.cssText = `position: fixed; inset: 0 auto auto 0; width: 360px; height: ${height}px`;
  await (panel as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const el = panel.querySelector<WtCombobox>("wt-combobox")!;
  el.options = options(rows);
  await el.updateComplete;
  const body = panel.shadowRoot!.querySelector<HTMLElement>(".body")!;
  return { el, body, ...parts(el) };
}

async function open(trigger: HTMLElement) {
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
}

test("an open list follows its field without undoing a scroll that leaves less room", async () => {
  const { body, trigger, popup } = await inPanel({ height: 600, before: 400, after: 600, rows: 8 });
  await open(trigger);
  const madeRoom = body.scrollTop;
  const before = popup.getBoundingClientRect();
  expect(madeRoom).toBeGreaterThan(100);
  body.scrollTop = 10;
  await expect
    .poll(() => popup.getBoundingClientRect().top)
    .toBeCloseTo(before.top + madeRoom - 10, 0);
  expect(popup.getBoundingClientRect().top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(body.scrollTop).toBe(10);
  expect(popup.getBoundingClientRect().height).toBeLessThan(before.height);
});

test("scrolling a list's field away puts keyboard focus back without moving the panel", async () => {
  const { el, body, trigger, popup } = await inPanel({
    height: 600,
    before: 100,
    after: 600,
    rows: 2,
  });
  await open(trigger);
  expect(popup.contains(el.shadowRoot!.activeElement)).toBe(true);
  body.scrollTop = 240;
  await expect.poll(() => popup.matches(":popover-open")).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(trigger);
  expect(body.scrollTop).toBe(240);
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(() => popup.matches(":popover-open")).toBe(true);
  expect(trigger.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    body.getBoundingClientRect().top,
  );
});

test("a field near the foot bar scrolls up so its list opens below it, above the foot bar, where the window has no room below", async () => {
  const height = innerHeight;
  const { body, trigger, popup } = await inPanel({
    height,
    before: height - HEADER - FOOTER - 120,
  });
  await open(trigger);
  const list = popup.getBoundingClientRect();
  const field = trigger.getBoundingClientRect();
  expect(body.scrollTop).toBeGreaterThan(0);
  expect(list.top).toBeCloseTo(field.bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom);
  expect(list.height).toBeGreaterThan(5 * 40);
});

test("the list stops above the foot bar where the window would have room for it below", async () => {
  const height = innerHeight - 400;
  const { body, trigger, popup } = await inPanel({
    height,
    before: height - HEADER - FOOTER - 120,
    rows: 2,
  });
  await open(trigger);
  const list = popup.getBoundingClientRect();
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom);
  expect(list.height).toBeGreaterThan(2 * 40);
});

test("a list too tall for the panel scrolls the field no higher than the panel's top, then shortens", async () => {
  const { body, trigger, popup } = await inPanel({ height: 400, before: 300, rows: 20 });
  await open(trigger);
  const list = popup.getBoundingClientRect();
  const field = trigger.getBoundingClientRect();
  expect(field.top).toBeCloseTo(body.getBoundingClientRect().top, 0);
  expect(list.top).toBeCloseTo(field.bottom, 0);
  expect(list.bottom).toBeCloseTo(body.getBoundingClientRect().bottom - 8, 0);
});

test("a field near the end of a form shorter than its panel scrolls up far enough to show the whole list", async () => {
  // The body is 480 px tall; its content ends about 120 px above the foot bar.
  const { el, body, trigger, popup } = await inPanel({
    height: 600,
    before: 300,
    after: 0,
    rows: 5,
  });
  const gap = body.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
  expect(gap).toBeGreaterThan(80);
  await open(trigger);
  const listbox = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  const list = popup.getBoundingClientRect();
  const field = trigger.getBoundingClientRect();
  const panel = body.getBoundingClientRect();
  expect(listbox.scrollHeight - listbox.clientHeight).toBeLessThanOrEqual(1);
  expect(list.top).toBeCloseTo(field.bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(panel.bottom);
  expect(field.top).toBeGreaterThanOrEqual(panel.top - 1);
  // The margin gives exactly the room scrolled, no more.
  expect(body.scrollHeight - body.clientHeight - body.scrollTop).toBeLessThanOrEqual(1);
});

test("the room made below the field goes when the list closes", async () => {
  const { el, trigger } = await inPanel({ height: innerHeight, before: innerHeight, after: 0 });
  await open(trigger);
  expect(getComputedStyle(el).marginBottom).not.toBe("0px");
  await userEvent.keyboard("{Escape}");
  expect(el.style.marginBlockEnd).toBe("");
  expect(getComputedStyle(el).marginBottom).toBe("0px");
});

test("a window resize while open keeps the list inside the panel's new bounds", async () => {
  const { body, trigger, popup } = await inPanel({ height: innerHeight, before: 200, rows: 4 });
  await open(trigger);
  host.style.height = "320px";
  window.dispatchEvent(new Event("resize"));
  const list = popup.getBoundingClientRect();
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom - 8);
});

test("without open-below the list ignores the panel and passes over the foot bar", async () => {
  const height = innerHeight - 400;
  const { body, trigger, popup } = await inPanel({
    height,
    before: height - HEADER - FOOTER - 120,
    rows: 2,
    attributes: "",
  });
  await open(trigger);
  expect(body.scrollTop).toBe(0);
  expect(popup.getBoundingClientRect().bottom).toBeGreaterThan(body.getBoundingClientRect().bottom);
});

test("a field in a shadow root inside a scrolling box that runs past the window keeps its list inside the window", async () => {
  const box = await mount(`<div style="overflow-y: scroll"><div></div></div>`);
  host.style.cssText = `position: fixed; left: 0; width: 360px; top: ${innerHeight - 300}px`;
  box.style.height = "600px";
  const inner = box.firstElementChild!;
  inner.attachShadow({ mode: "open" }).innerHTML =
    `<div style="height: 200px"></div><wt-combobox label="Printer" search="never" open-below></wt-combobox><div style="height: 600px"></div>`;
  const el = inner.shadowRoot!.querySelector<WtCombobox>("wt-combobox")!;
  el.options = options(5);
  await el.updateComplete;
  const { trigger, popup } = parts(el);
  await open(trigger);
  expect(box.scrollTop).toBeGreaterThan(0);
  const list = popup.getBoundingClientRect();
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(innerHeight - 8);
  expect(list.height).toBeGreaterThan(5 * 40);
});

test("with no scrolling box around it, the list opens below the field inside the window", async () => {
  const el = (await mount(
    `<wt-combobox label="Printer" search="never" open-below></wt-combobox>`,
  )) as WtCombobox;
  host.style.cssText = `position: fixed; left: 0; width: 360px; top: ${innerHeight - 150}px`;
  el.options = options(10);
  await el.updateComplete;
  const { trigger, popup } = parts(el);
  await open(trigger);
  const list = popup.getBoundingClientRect();
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeCloseTo(innerHeight - 8, 0);
});

test("a list that grows while open scrolls the field up again and stays below it", async () => {
  const height = innerHeight;
  const { el, body, trigger, popup } = await inPanel({
    height,
    before: height - HEADER - FOOTER - 220,
    rows: 2,
  });
  await open(trigger);
  const scrolled = body.scrollTop;
  el.options = options(6);
  await el.updateComplete;
  const list = popup.getBoundingClientRect();
  expect(body.scrollTop).toBeGreaterThan(scrolled);
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom);
});

test("a field removed while its list is open keeps no room below it", async () => {
  const { el, trigger } = await inPanel({ height: innerHeight, before: innerHeight, after: 0 });
  await open(trigger);
  expect(el.style.marginBlockEnd).not.toBe("");
  el.remove();
  expect(el.style.marginBlockEnd).toBe("");
});

test("closing the list gives back the host's own inline margin", async () => {
  const { el, body, trigger } = await inPanel({
    height: innerHeight,
    before: innerHeight,
    after: 0,
  });
  el.style.marginBlockEnd = "12px";
  await open(trigger);
  expect(body.scrollTop).toBeGreaterThan(0);
  await userEvent.keyboard("{Escape}");
  expect(el.style.marginBlockEnd).toBe("12px");
});

test("removing an open field gives back the host's own inline margin", async () => {
  const { el, trigger } = await inPanel({ height: innerHeight, before: innerHeight, after: 0 });
  el.style.marginBlockEnd = "12px";
  await open(trigger);
  el.remove();
  expect(el.style.marginBlockEnd).toBe("12px");
});

test("without open-below the host's inline margin survives opening and closing", async () => {
  const { el, trigger } = await inPanel({
    height: innerHeight,
    before: innerHeight,
    after: 0,
    attributes: "",
  });
  el.style.marginBlockEnd = "12px";
  await open(trigger);
  await userEvent.keyboard("{Escape}");
  expect(el.style.marginBlockEnd).toBe("12px");
});

test("a field whose form ends well above the foot bar of a tall panel shows every row inside the panel", async () => {
  // The body is 480 px tall; its content ends about 170 px above the foot bar.
  const { el, body, trigger, popup } = await inPanel({
    height: 600,
    before: 250,
    after: 0,
    rows: 5,
  });
  const gap = body.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
  expect(gap).toBeGreaterThan(150);
  await open(trigger);
  const listbox = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  expect(listbox.scrollHeight - listbox.clientHeight).toBeLessThanOrEqual(1);
  expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    body.getBoundingClientRect().bottom,
  );
});

test("a field slotted through two shadow roots finds the panel's body as its scrolling box", async () => {
  const height = innerHeight - 400;
  const panel = await mount(`<wt-full-screen-panel>
      <div slot="header" style="height: ${HEADER}px"></div>
      <div class="inner">
        <div style="height: ${height - HEADER - FOOTER - 120}px"></div>
        <wt-combobox label="Printer" search="never" open-below></wt-combobox>
        <div style="height: 40px"></div>
      </div>
      <div slot="footer" style="height: ${FOOTER}px"></div>
    </wt-full-screen-panel>`);
  host.style.cssText = `position: fixed; inset: 0 auto auto 0; width: 360px; height: ${height}px`;
  panel.querySelector(".inner")!.attachShadow({ mode: "open" }).innerHTML =
    `<div><slot></slot></div>`;
  await (panel as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const el = panel.querySelector<WtCombobox>("wt-combobox")!;
  el.options = options(2);
  await el.updateComplete;
  const body = panel.shadowRoot!.querySelector<HTMLElement>(".body")!;
  const { trigger, popup } = parts(el);
  await open(trigger);
  const list = popup.getBoundingClientRect();
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom);
});

test("a scrolling box's top border is not room the field scrolls into", async () => {
  const box = await mount(
    `<div style="overflow-y: scroll; height: 200px; border-top: 20px solid; box-sizing: border-box"><div style="height: 150px"></div><wt-combobox label="Printer" search="never" open-below></wt-combobox><div style="height: 40px"></div></div>`,
  );
  host.style.cssText = `position: fixed; inset: 0 auto auto 0; width: 360px`;
  const el = box.querySelector<WtCombobox>("wt-combobox")!;
  el.options = options(20);
  await el.updateComplete;
  const { trigger } = parts(el);
  await open(trigger);
  expect(box.scrollTop).toBeGreaterThan(0);
  expect(trigger.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    box.getBoundingClientRect().top + 20 - 1,
  );
});

/** A 600 px panel whose body holds a filler, `above` (200 px, then a 40 px gap), `next` (`nextHeight` px,
 * then an 8 px gap) and the field. `nextHeight` is given how far above the field's host the body's top
 * edge lands when the field scrolls just enough for its list. */
async function belowTwoFields(nextHeight: (edgeAboveHost: number) => number) {
  const panel = await mount(`<wt-full-screen-panel>
      <div slot="header" style="height: ${HEADER}px"></div>
      <div style="height: 300px"></div>
      <div class="above" style="height: 200px; margin-bottom: 40px"></div>
      <div class="next" style="height: 100px; margin-bottom: 8px"></div>
      <wt-combobox label="Printer" search="never" open-below></wt-combobox>
      <div style="height: 40px"></div>
      <div slot="footer" style="height: ${FOOTER}px"></div>
    </wt-full-screen-panel>`);
  host.style.cssText = `position: fixed; inset: 0 auto auto 0; width: 360px; height: 600px`;
  await (panel as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const el = panel.querySelector<WtCombobox>("wt-combobox")!;
  el.options = options(5);
  await el.updateComplete;
  const body = panel.shadowRoot!.querySelector<HTMLElement>(".body")!;
  const { trigger, popup } = parts(el);
  await open(trigger);
  const listHeight = popup.getBoundingClientRect().height;
  await userEvent.keyboard("{Escape}");
  body.scrollTop = 0;
  const panelBox = body.getBoundingClientRect();
  const field = trigger.getBoundingClientRect();
  const edgeAboveHost =
    panelBox.bottom - 8 - listHeight - field.bottom + el.getBoundingClientRect().top - panelBox.top;
  const next = panel.querySelector<HTMLElement>(".next")!;
  next.style.height = `${nextHeight(edgeAboveHost)}px`;
  const plainScroll = trigger.getBoundingClientRect().bottom + listHeight + 8 - panelBox.bottom;
  await open(trigger);
  return { el, body, next, trigger, popup, plainScroll, edgeAboveHost };
}

test("a scroll that would stop with the panel's top edge through a field above scrolls on to the gap below it", async () => {
  // The edge would land 20 px below the top of the field just above.
  const { el, body, next, trigger, popup, plainScroll, edgeAboveHost } = await belowTwoFields(
    (edge) => edge - 8 + 20,
  );
  const top = body.getBoundingClientRect().top;
  expect(body.scrollTop).toBeCloseTo(plainScroll + edgeAboveHost - 8, 0);
  expect(next.getBoundingClientRect().bottom).toBeCloseTo(top, 0);
  expect(el.getBoundingClientRect().top).toBeCloseTo(top + 8, 0);
  const list = popup.getBoundingClientRect();
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom - 8);
});

test("a field above left with one pixel showing under the panel's top edge counts as cut", async () => {
  const { body, next, plainScroll, edgeAboveHost } = await belowTwoFields((edge) => edge - 8 + 1);
  expect(body.scrollTop).toBeCloseTo(plainScroll + edgeAboveHost - 8, 0);
  expect(next.getBoundingClientRect().bottom).toBeCloseTo(body.getBoundingClientRect().top, 0);
});

test("a scroll that already stops with the panel's top edge in a gap between fields is unchanged", async () => {
  // The edge lands 20 px into the 40 px gap under the field above `next`.
  const { body, plainScroll } = await belowTwoFields((edge) => edge - 8 - 20);
  expect(body.scrollTop).toBeCloseTo(plainScroll, 0);
});

test("a field beside the open one, cut by the panel's top edge down past the open field, scrolls the open field no higher than the panel's top", async () => {
  const panel = await mount(`<wt-full-screen-panel>
      <div slot="header" style="height: ${HEADER}px"></div>
      <div style="height: 300px"></div>
      <div style="display: flex; align-items: flex-start">
        <div style="height: 900px; margin-top: -300px; width: 100px; flex: none"></div>
        <wt-combobox label="Printer" search="never" open-below style="flex: 1"></wt-combobox>
      </div>
      <div style="height: 40px"></div>
      <div slot="footer" style="height: ${FOOTER}px"></div>
    </wt-full-screen-panel>`);
  host.style.cssText = `position: fixed; inset: 0 auto auto 0; width: 360px; height: 600px`;
  await (panel as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const el = panel.querySelector<WtCombobox>("wt-combobox")!;
  el.options = options(5);
  await el.updateComplete;
  const body = panel.shadowRoot!.querySelector<HTMLElement>(".body")!;
  const { trigger, popup } = parts(el);
  await open(trigger);
  expect(body.scrollTop).toBeGreaterThan(0);
  expect(el.getBoundingClientRect().top).toBeCloseTo(body.getBoundingClientRect().top, 0);
  const field = trigger.getBoundingClientRect();
  const list = popup.getBoundingClientRect();
  expect(list.top).toBeCloseTo(field.bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom - 8);
});

// `stay-in-box` places the list inside the same box, adding no room to it. The body here runs
// from 40 px to `height` − 80 px.
test("with stay-in-box the list opens below a field that has room for it in the box, scrolling nothing", async () => {
  // The till's invoice Printer list (device-sheet.ts) can name more printers than the stylesheet's
  // cap of six rows' height shows at once.
  const { el, body, trigger, popup } = await inPanel({
    height: 600,
    before: 0,
    rows: 8,
    attributes: "stay-in-box",
  });
  await open(trigger);
  const list = popup.getBoundingClientRect();
  expect(body.scrollTop).toBe(0);
  expect(el.style.marginBlockEnd).toBe("");
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom - 8);
  const row = el.shadowRoot!.querySelector('[role="option"]')!.getBoundingClientRect();
  expect(
    el.shadowRoot!.querySelector('[role="listbox"]')!.getBoundingClientRect().height,
  ).toBeCloseTo(row.height * 6, 0);
});

test("with stay-in-box the list opens above a field whose room below in the box is short, scrolling nothing and adding no room", async () => {
  // Field 340–396 px: 116 px below it in the box, 292 above, and five rows need about 250.
  const { el, body, trigger, popup } = await inPanel({
    height: 600,
    before: 300,
    after: 0,
    attributes: "stay-in-box",
  });
  const field = trigger.getBoundingClientRect();
  await open(trigger);
  const list = popup.getBoundingClientRect();
  const listbox = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  expect(body.scrollTop).toBe(0);
  expect(trigger.getBoundingClientRect().top).toBeCloseTo(field.top, 0);
  expect(getComputedStyle(el).marginBottom).toBe("0px");
  expect(list.bottom).toBeCloseTo(field.top, 0);
  expect(list.top).toBeGreaterThanOrEqual(body.getBoundingClientRect().top + 8);
  expect(listbox.scrollHeight - listbox.clientHeight).toBeLessThanOrEqual(1);
});

test("with stay-in-box a list too tall for either side is cut to the larger room inside the box", async () => {
  // Body 40–320 px, field 140–196 px: 116 px below in the box, 92 above.
  const { el, body, trigger, popup } = await inPanel({
    height: 400,
    before: 100,
    rows: 20,
    attributes: "stay-in-box",
  });
  await open(trigger);
  const list = popup.getBoundingClientRect();
  const listbox = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  expect(body.scrollTop).toBe(0);
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeCloseTo(body.getBoundingClientRect().bottom - 8, 0);
  expect(listbox.scrollHeight).toBeGreaterThan(listbox.clientHeight);
});

/** How many rows the open list shows whole, and whether its bottom edge cuts a row between a
 * quarter and three quarters of the way down, so it reads as going on. */
function rowsShown(el: WtCombobox) {
  const listbox = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  const shown = listbox.getBoundingClientRect();
  const rows = [...listbox.querySelectorAll("[role=option]")].map((row) =>
    row.getBoundingClientRect(),
  );
  const quarter = (row: DOMRect) => row.height / 4 - 0.5;
  return {
    whole: rows.filter((row) => row.top >= shown.top - 0.5 && row.bottom <= shown.bottom + 0.5)
      .length,
    cut: rows.some(
      (row) => shown.bottom - row.top >= quarter(row) && row.bottom - shown.bottom >= quarter(row),
    ),
  };
}

test("with stay-in-box a list cut to its room ends a row that would show almost whole at three quarters of it", async () => {
  // Body 40–350 px, field 140–196 px, nothing to scroll: 146 px below it, which shows all but the
  // last few px of a third row.
  const { el, trigger, popup } = await inPanel({
    height: 430,
    before: 100,
    rows: 20,
    attributes: "stay-in-box",
  });
  await open(trigger);
  expect(popup.getBoundingClientRect().top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(rowsShown(el)).toEqual({ whole: 2, cut: true });
});

test("with stay-in-box, when neither side has room for three rows, the box scrolls its field to its top, adding no room, and the list opens below", async () => {
  // Body 40–306 px, field 180–236 px: 132 px above it, 62 below; three rows need about 150.
  // Scrolled, 202 px below it, which ends a few px into a fifth row.
  const { el, body, trigger, popup } = await inPanel({
    height: 386,
    before: 140,
    after: 400,
    rows: 20,
    attributes: "stay-in-box",
  });
  const content = body.scrollHeight;
  await open(trigger);
  const field = trigger.getBoundingClientRect();
  const list = popup.getBoundingClientRect();
  expect(body.scrollTop).toBe(140);
  expect(field.top).toBeCloseTo(body.getBoundingClientRect().top, 0);
  expect(list.top).toBeCloseTo(field.bottom, 0);
  expect(list.bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom - 8);
  expect(body.scrollHeight).toBe(content);
  expect(getComputedStyle(el).marginBottom).toBe("0px");
  expect(rowsShown(el).whole).toBeGreaterThanOrEqual(3);
  expect(rowsShown(el).cut).toBe(true);

  body.scrollTop = 0;
  await expect
    .poll(() => popup.getBoundingClientRect().bottom)
    .toBeCloseTo(trigger.getBoundingClientRect().top, 0);
  expect(body.scrollTop).toBe(0);
});

test("with stay-in-box, at the end of the box's content with no room for three rows either side, the box scrolls back until the field meets its foot, and the list opens above", async () => {
  // Body 40–306 px scrolled to its end: field 180–236 px, 132 px above it, 62 below. Scrolled
  // back, 202 px above it, which ends a few px into a fifth row.
  const { el, body, trigger, popup } = await inPanel({
    height: 386,
    before: 400,
    after: 70,
    rows: 20,
    attributes: "stay-in-box",
  });
  const content = body.scrollHeight;
  body.scrollTop = content;
  const end = body.scrollTop;
  await open(trigger);
  const field = trigger.getBoundingClientRect();
  const list = popup.getBoundingClientRect();
  expect(body.scrollTop).toBe(end - 70);
  expect(field.bottom).toBeCloseTo(body.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeCloseTo(field.top, 0);
  expect(list.top).toBeGreaterThanOrEqual(body.getBoundingClientRect().top + 8);
  expect(body.scrollHeight).toBe(content);
  expect(getComputedStyle(el).marginBottom).toBe("0px");
  expect(rowsShown(el).whole).toBeGreaterThanOrEqual(3);
  expect(rowsShown(el).cut).toBe(true);
});

test("with stay-in-box and no scrolling box around it, a field near the window's foot opens its list above, inside the window", async () => {
  const el = (await mount(
    `<wt-combobox label="Printer" search="never" stay-in-box></wt-combobox>`,
  )) as WtCombobox;
  host.style.cssText = `position: fixed; left: 0; width: 360px; top: ${innerHeight - 100}px`;
  el.options = options(5);
  await el.updateComplete;
  const { trigger, popup } = parts(el);
  await open(trigger);
  const list = popup.getBoundingClientRect();
  expect(list.bottom).toBeCloseTo(trigger.getBoundingClientRect().top, 0);
  expect(list.top).toBeGreaterThanOrEqual(8);
});

test("with stay-in-box the part of a box above the window is no room for the list", async () => {
  // The box runs from −400 to 400 px and the field from 150 to 206 px: 186 px below it, 142 above
  // inside the window, 542 above counting the hidden part. Twenty rows fit neither.
  const box = await mount(
    `<div style="overflow-y: scroll; height: 800px"><div style="height: 550px"></div><wt-combobox label="Printer" search="never" stay-in-box></wt-combobox><div style="height: 900px"></div></div>`,
  );
  host.style.cssText = "position: fixed; left: 0; width: 360px; top: -400px";
  const el = box.querySelector<WtCombobox>("wt-combobox")!;
  el.options = options(20);
  await el.updateComplete;
  const { trigger, popup } = parts(el);
  await open(trigger);
  const list = popup.getBoundingClientRect();
  expect(trigger.getBoundingClientRect().top).toBeCloseTo(150, 0);
  expect(list.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
  expect(list.bottom).toBeCloseTo(400 - 8, 0);
});

test("with reserve-popup-space the open list's height is kept below the field as the host's margin, and the host's own margin comes back on close", async () => {
  // The till's other-card payment form (other-card-pay.ts) reserves the room.
  const { el, trigger, popup } = await inPanel({
    height: 600,
    before: 40,
    after: 600,
    attributes: 'open-below reserve-popup-space variant="boxed" label-above required',
    search: "auto",
  });
  el.options = [
    { value: "bar", label: "Bar terminal", trailing: "bank" },
    { value: "terrace", label: "Terrace terminal", trailing: "SumUp" },
  ];
  el.style.marginBlockEnd = "12px";
  await open(trigger);
  expect(el.style.marginBlockEnd).toBe(`${popup.getBoundingClientRect().height}px`);
  await userEvent.keyboard("{Escape}");
  expect(el.style.marginBlockEnd).toBe("12px");
});

test("with open-below, a field that already has room below opens its list without scrolling or adding room", async () => {
  const { el, body, trigger, popup } = await inPanel({
    height: 600,
    before: 300,
    after: 600,
    rows: 3,
  });
  body.scrollTop = 100;
  await open(trigger);
  expect(body.scrollTop).toBe(100);
  expect(el.style.marginBlockEnd).toBe("");
  expect(popup.getBoundingClientRect().top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
});

test("without open-below a list too tall for the window fills the room below the field to 8 px above the window's foot", async () => {
  const [width, height] = [innerWidth, innerHeight];
  // The room cuts a row past three quarters of its height, where a stay-in-box list would stop sooner.
  await page.viewport(360, 314);
  try {
    const { el, trigger, popup } = await inPanel({
      height: 314,
      before: 20,
      rows: 80,
      attributes: "",
    });
    await open(trigger);
    expect(popup.getBoundingClientRect().top).toBeCloseTo(
      trigger.getBoundingClientRect().bottom,
      0,
    );
    expect(popup.getBoundingClientRect().bottom).toBeCloseTo(innerHeight - 8, 0);
    const listEnd = el
      .shadowRoot!.querySelector('[role="listbox"]')!
      .getBoundingClientRect().bottom;
    const cut = [...el.shadowRoot!.querySelectorAll('[role="option"]')]
      .map((row) => row.getBoundingClientRect())
      .find((row) => row.bottom > listEnd)!;
    expect(listEnd - cut.top).toBeGreaterThan((cut.height * 3) / 4);
  } finally {
    await page.viewport(width, height);
  }
});
