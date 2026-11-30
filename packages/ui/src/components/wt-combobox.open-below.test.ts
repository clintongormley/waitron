import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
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
}: {
  height: number;
  before: number;
  after?: number;
  rows?: number;
  attributes?: string;
}) {
  const panel = await mount(`<wt-full-screen-panel>
      <div slot="header" style="height: ${HEADER}px"></div>
      <div style="height: ${before}px"></div>
      <wt-combobox label="Printer" search="never" ${attributes}></wt-combobox>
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
