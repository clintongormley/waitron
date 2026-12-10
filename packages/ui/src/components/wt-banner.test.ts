import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import type { WtBanner } from "./wt-banner.js";
import "./wt-banner.js";

afterEach(cleanup);

const action = (el: WtBanner) => el.shadowRoot!.querySelector("wt-button");
const button = (el: WtBanner) => action(el)?.shadowRoot!.querySelector("button") ?? null;
const message = (el: WtBanner) => el.shadowRoot!.querySelector(".message")!.textContent;
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const shown = async (el: WtBanner) => {
  await nextFrame();
  await nextFrame();
  await el.updateComplete;
};

test("shows its message and its action, and is announced politely", async () => {
  const el = (await mount(
    '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
  )) as WtBanner;
  expect(el.getAttribute("role")).toBe("status");
  await shown(el);
  expect(message(el)).toBe("Waitron was updated.");
  expect(action(el)!.getAttribute("variant")).toBe("primary");
  expect(action(el)!.textContent!.trim()).toBe("Reload");
});

test("shows a slotted icon and formatted message with a link-style action", async () => {
  const el = (await mount(
    '<wt-banner action-label="Show only these" action-variant="link"><span slot="icon" aria-hidden="true">!</span><strong slot="message">Two printers need attention.</strong></wt-banner>',
  )) as WtBanner;
  await shown(el);
  expect(el.querySelector('[slot="icon"]')!.assignedSlot?.name).toBe("icon");
  expect(el.querySelector('[slot="message"]')!.assignedSlot?.name).toBe("message");
  expect(action(el)!.getAttribute("variant")).toBe("link");
});

test.each([
  ["strip", '<wt-banner message="Waitron was updated."></wt-banner>'],
  [
    "panel",
    '<wt-banner variant="panel" danger-icon="no-wifi" message="Waitron was updated."></wt-banner>',
  ],
])(
  "the %s draws its live region empty for a whole frame before putting the message in",
  async (_variant, markup) => {
    const el = (await mount(markup)) as WtBanner;
    expect(message(el)).toBe("");
    await nextFrame();
    await el.updateComplete;
    expect(message(el)).toBe("");
    await nextFrame();
    await el.updateComplete;
    expect(message(el)).toBe("Waitron was updated.");
  },
);

test("empties its live region again when it is moved, and refills it two frames later", async () => {
  const el = (await mount('<wt-banner message="Waitron was updated."></wt-banner>')) as WtBanner;
  const move = async () => {
    el.remove();
    host.append(el);
    await el.updateComplete;
  };
  await shown(el);
  await move();
  expect(message(el)).toBe("");
  await nextFrame();
  await move();
  await nextFrame();
  await el.updateComplete;
  expect(message(el)).toBe("");
  await shown(el);
  expect(message(el)).toBe("Waitron was updated.");
});

test("a new message replaces the shown one", async () => {
  const el = (await mount('<wt-banner message="Waitron was updated."></wt-banner>')) as WtBanner;
  await shown(el);
  el.message = "Something else.";
  await el.updateComplete;
  expect(message(el)).toBe("Something else.");
});

test("keeps a role it was given", async () => {
  const el = (await mount('<wt-banner role="alert" message="x"></wt-banner>')) as WtBanner;
  expect(el.getAttribute("role")).toBe("alert");
});

test("draws no button without an action label", async () => {
  const el = (await mount('<wt-banner message="Waitron was updated."></wt-banner>')) as WtBanner;
  expect(action(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("button")).toBeNull();
});

test("pressing the action sends one wt-banner-action and stops the click", async () => {
  const el = (await mount(
    '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
  )) as WtBanner;
  const seen: Event[] = [];
  const record = (event: Event) => seen.push(event);
  for (const type of ["click", "wt-banner-action"]) document.addEventListener(type, record);
  try {
    await userEvent.click(button(el)!);
  } finally {
    for (const type of ["click", "wt-banner-action"]) document.removeEventListener(type, record);
  }
  expect(seen.map((event) => event.type)).toEqual(["wt-banner-action"]);
  const action = seen[0] as CustomEvent;
  expect(action.bubbles).toBe(true);
  expect(action.composed).toBe(true);
  expect(action.detail).toEqual({});
});

test.each(["{Enter}", " "])("the keyboard presses the action too (%s)", async (key) => {
  const el = (await mount(
    '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
  )) as WtBanner;
  const pressed = vi.fn();
  el.addEventListener("wt-banner-action", pressed);
  button(el)!.focus();
  await userEvent.keyboard(key);
  expect(pressed).toHaveBeenCalledOnce();
});

test("paints the strip and its action from tokens", async () => {
  const el = (await mount(
    '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
  )) as WtBanner;
  host.style.setProperty("--wt-color-surface-raised", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-border", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-primary", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-color-on-primary", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-tap-min", "51px");
  const strip = getComputedStyle(el);
  expect(strip.backgroundColor).toBe("rgb(1, 2, 3)");
  expect(strip.color).toBe("rgb(4, 5, 6)");
  expect(strip.borderBottomColor).toBe("rgb(7, 8, 9)");
  expect(strip.borderLeftColor).toBe("rgb(10, 11, 12)");
  const painted = getComputedStyle(button(el)!);
  expect(painted.backgroundColor).toBe("rgb(10, 11, 12)");
  expect(painted.color).toBe("rgb(13, 14, 15)");
  expect(painted.minHeight).toBe("51px");
});

test("the error tone paints its edge and bottom border from the danger token, words unchanged", async () => {
  const el = (await mount(
    '<wt-banner tone="error" message="Disk full." action-label="Open Box status"></wt-banner>',
  )) as WtBanner;
  host.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-border", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-primary", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-color-danger", "rgb(21, 22, 23)");
  const strip = getComputedStyle(el);
  expect(strip.borderLeftColor).toBe("rgb(21, 22, 23)");
  expect(strip.borderBottomColor).toBe("rgb(21, 22, 23)");
  expect(strip.color).toBe("rgb(4, 5, 6)");
});

test("tone defaults to info and reflects to its attribute", async () => {
  const el = (await mount('<wt-banner message="Waitron was updated."></wt-banner>')) as WtBanner;
  expect(el.tone).toBe("info");
  el.tone = "error";
  await el.updateComplete;
  expect(el.getAttribute("tone")).toBe("error");
});

const panelMarkup =
  '<wt-banner variant="panel" tone="error" danger-icon="no-wifi" message="Can\'t reach the box." action-label="Try again" action-variant="secondary"></wt-banner>';
const bar = (el: WtBanner) => el.shadowRoot!.querySelector<HTMLElement>(".bar")!;
const icon = (el: WtBanner) => el.shadowRoot!.querySelector<SVGElement>("svg[data-danger-icon]");

const refusalMarkup =
  '<wt-banner variant="floating-dismissible" tone="error" close-label="Close" message="The device could not be updated."></wt-banner>';

test("the floating refusal covers the top of the list without moving its rows", async () => {
  const el = (await mount(`${refusalMarkup}<p>First row</p>`)) as WtBanner;
  host.style.cssText = "position: relative; width: 390px";
  const row = el.nextElementSibling!;
  const rowTop = row.getBoundingClientRect().top;
  await shown(el);
  const panel = getComputedStyle(bar(el));
  expect(panel.borderTopWidth).toBe("1px");
  expect(panel.borderTopLeftRadius).toBe("16px");
  expect(icon(el)?.querySelector("path")?.getAttribute("d")).toContain("M12 3 2 21h20L12 3Z");
  expect(el.getBoundingClientRect().top).toBe(host.getBoundingClientRect().top);
  expect(el.getBoundingClientRect().bottom).toBeGreaterThan(row.getBoundingClientRect().top);
  const close = el.shadowRoot!.querySelector("wt-icon-button")!.getBoundingClientRect();
  const panelBox = bar(el).getBoundingClientRect();
  const words = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  expect(panelBox.right - close.right).toBeLessThan(24);
  expect(words.width).toBeGreaterThan(240);
  el.remove();
  expect(row.getBoundingClientRect().top).toBe(rowTop);
});

test("an in-page refusal leaves 12 px above it when revealed in scrolled content", async () => {
  const scroller = await mount(`
    <div style="height: 160px; width: 390px; overflow: auto">
      <div style="height: 100px"></div>
      <div style="height: 400px"></div>
    </div>
  `);
  scroller.scrollTop = 250;
  scroller.firstElementChild!.insertAdjacentHTML(
    "afterend",
    refusalMarkup.replace("<wt-banner ", "<wt-banner in-page "),
  );
  const el = scroller.querySelector("wt-banner")!;
  expect(el.getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().top);
  await shown(el);
  expect(el.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBe(12);
});

test("the floating refusal announces the failure and its Close button emits wt-close", async () => {
  const el = (await mount(refusalMarkup)) as WtBanner;
  host.style.position = "relative";
  await shown(el);
  expect(el.getAttribute("role")).toBe("alert");
  expect(message(el)).toBe("The device could not be updated.");
  const close = el.shadowRoot!.querySelector("wt-icon-button")!;
  await close.updateComplete;
  const control = close.shadowRoot!.querySelector("button")!;
  expect(control.getAttribute("aria-label")).toBe("Close");
  expect(control.getBoundingClientRect().height).toBe(44);
  expect(control.getBoundingClientRect().width).toBe(44);
  const closeIcon = control.querySelector("wt-icon")!;
  await closeIcon.updateComplete;
  const drawing = closeIcon.shadowRoot!.querySelector("svg")!;
  expect(drawing.getBoundingClientRect().width).toBe(16);
  expect(drawing.getBoundingClientRect().height).toBe(16);
  expect(drawing.getBBox().width).toBe(12);
  const closed = vi.fn();
  host.addEventListener("wt-close", closed);
  control.focus();
  await userEvent.keyboard("{Enter}");
  expect(closed).toHaveBeenCalledOnce();
  expect(closed.mock.calls[0]![0]).toMatchObject({ composed: true, detail: {} });
});

test("the panel variant draws a lifted danger-tinted panel with 10 px corners and no strip edges", async () => {
  const el = (await mount(panelMarkup)) as WtBanner;
  host.style.setProperty("--wt-color-notice-danger-tint", "rgb(31, 32, 33)");
  host.style.setProperty("--wt-color-surface-raised", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-shadow-2", "rgb(41, 42, 43) 0px 8px 24px 0px");
  await shown(el);
  const panel = getComputedStyle(bar(el));
  expect(panel.backgroundColor).toBe("rgb(31, 32, 33)");
  expect(panel.boxShadow).toBe("rgb(41, 42, 43) 0px 8px 24px 0px");
  expect(panel.borderTopLeftRadius).toBe("10px");
  expect(panel.borderBottomRightRadius).toBe("10px");
  expect([panel.paddingTop, panel.paddingInlineStart]).toEqual(["10px", "14px"]);
  const strip = getComputedStyle(el);
  expect(strip.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect([strip.borderLeftWidth, strip.borderBottomWidth]).toEqual(["0px", "0px"]);
  expect(el.getAttribute("variant")).toBe("panel");
});

test("the panel's title is bold 15 px beside the no-WiFi icon in the danger colour", async () => {
  const el = (await mount(panelMarkup)) as WtBanner;
  host.style.setProperty("--wt-color-danger", "rgb(21, 22, 23)");
  await shown(el);
  const title = el.shadowRoot!.querySelector<HTMLElement>(".message")!;
  expect(getComputedStyle(title).fontWeight).toBe("600");
  expect(getComputedStyle(title).fontSize).toBe("15px");
  const drawn = icon(el)!;
  expect(drawn.getAttribute("aria-hidden")).toBe("true");
  expect(drawn.querySelector("path")!.getAttribute("d")).toContain("M3 3l18 18");
  expect(getComputedStyle(drawn).color).toBe("rgb(21, 22, 23)");
  expect(drawn.getBoundingClientRect().width).toBe(22);
  expect(drawn.getBoundingClientRect().right).toBeLessThan(title.getBoundingClientRect().left);
});

test("the panel's outlined action ends the title's line when it fits, 44 px tall, and still sends wt-banner-action", async () => {
  const el = (await mount(panelMarkup)) as WtBanner;
  el.style.width = "600px";
  await shown(el);
  await action(el)!.updateComplete;
  const panel = bar(el).getBoundingClientRect();
  const title = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  const control = button(el)!;
  const drawn = control.getBoundingClientRect();
  expect(action(el)!.getAttribute("variant")).toBe("secondary");
  expect(getComputedStyle(control).borderTopWidth).toBe("1px");
  expect(getComputedStyle(control).borderTopColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(drawn.height).toBe(44);
  expect(panel.right - drawn.right).toBeCloseTo(14, 0);
  expect(drawn.left).toBeGreaterThan(title.right);
  expect(drawn.top + drawn.height / 2).toBeCloseTo(title.top + title.height / 2, 0);
  const pressed = vi.fn();
  el.addEventListener("wt-banner-action", pressed);
  await userEvent.click(control);
  expect(pressed).toHaveBeenCalledOnce();
});

test("the panel's action goes under the title, lined up with it, when the line is too narrow", async () => {
  const el = (await mount(panelMarkup)) as WtBanner;
  el.style.width = "220px";
  await shown(el);
  await action(el)!.updateComplete;
  const title = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  const drawn = button(el)!.getBoundingClientRect();
  expect(drawn.height).toBe(44);
  expect(drawn.top).toBeGreaterThanOrEqual(title.bottom);
  expect(drawn.left).toBeCloseTo(title.left, 0);
});

test("a panel with no icon starts its title at the panel's inner edge", async () => {
  const el = (await mount(
    '<wt-banner variant="panel" tone="error" message="Could not load the floor."></wt-banner>',
  )) as WtBanner;
  await shown(el);
  expect(icon(el)).toBeNull();
  const title = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  expect(title.left - bar(el).getBoundingClientRect().left).toBe(14);
});

test("the warning icon draws the triangle, and the strip variant draws no icon", async () => {
  const el = (await mount(
    '<wt-banner variant="panel" tone="error" danger-icon="warning" message="x"></wt-banner>',
  )) as WtBanner;
  expect(icon(el)!.querySelector("path")!.getAttribute("d")).toContain("M12 3 2 21h20L12 3Z");
  el.variant = "strip";
  await el.updateComplete;
  expect(icon(el)).toBeNull();
});
