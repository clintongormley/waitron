import { registerIcons } from "./wt-icon.js";
import { html, nothing, render } from "lit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, test, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { WtButton } from "./wt-button.js";
import "./wt-button.js";
import "./wt-menu-row.js";
import "./wt-dialog.js";
import "./wt-toast.js";
import { WtDataTable } from "./wt-data-table.js";
import {
  actionSheetPart,
  cleanup,
  endSlide,
  expectShownOnlyAt,
  frames,
  host,
  mount,
  mountInShadowRoot,
  recordFrames,
  slidIn,
  transitionsOf,
  leavingMove,
  SLOW_SHEET,
} from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { setHelpMode } from "../help-mode.js";
import { openWindows, surfaceOutside } from "../modal-layer.js";
import { deepActiveElement } from "../tabbable.js";
import {
  actionChoiceStyles,
  menuSheetSectionHeadingStyles,
  rowActionTail,
  WtRowActions,
} from "./wt-row-actions.js";

async function mountWidget<T extends HTMLElement>(tag: string, props: Partial<T>) {
  const el = (await mount(`<${tag}></${tag}>`)) as T & { updateComplete: Promise<unknown> };
  Object.assign(el, props);
  await el.updateComplete;
  return { el, host };
}

declare module "vitest/browser" {
  interface BrowserCommands {
    clickForNewPage: (
      selector: string,
      click: { button?: "middle"; modifiers?: ("Shift" | "ControlOrMeta")[] },
      waitMs: number,
    ) => Promise<string>;
  }
}

registerIcons({
  bin: "M6 1.75H10V3.25H13.5V4.75H2.5V3.25H6ZM3.75 4.75H12.25V13a1 1 0 0 1-1 1H4.75a1 1 0 0 1-1-1ZM5 4.75V12.75H11V4.75ZM6.5 6.5H7.5V11H6.5ZM8.5 6.5H9.5V11H8.5Z",
});

afterEach(cleanup);

async function afterInitialPlacement() {
  // The initial size notice places the menu on the next frame and can itself change its size.
  for (let frame = 0; frame < 4; frame++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

it("keeps an anchored menu next to a trigger scrolling inside an enclosing shadow root", async () => {
  const scroller = await mountInShadowRoot(`
    <div style="height: 350px; overflow: auto">
      <div style="height: 900px; padding-top: 180px">
        <wt-row-actions label="Menu"><button>Edit</button></wt-row-actions>
      </div>
    </div>`);
  const menu = scroller.querySelector<WtRowActions>("wt-row-actions")!;
  await menu.updateComplete;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  menu.show();
  await afterInitialPlacement();
  const before = popup.getBoundingClientRect().top;
  const triggerBefore = trigger.getBoundingClientRect().top;
  scroller.scrollTop = 90;
  expect(trigger.getBoundingClientRect().top).toBeCloseTo(triggerBefore - 90, 0);
  await expect.poll(() => popup.getBoundingClientRect().top).toBeCloseTo(before - 90, 0);
});

it("follows a trigger slotted into a scrolling pop-up", async () => {
  const container = await mount(`
    <div>
      <style>wt-row-actions[data-parent]::part(popup) { max-height: 160px !important; }</style>
      <wt-row-actions data-parent label="Account" opens-below>
        <div style="height: 60px"></div>
        <wt-row-actions label="Language" data-keep-open>
          <button>English</button><button>Spanish</button>
        </wt-row-actions>
        <div style="height: 180px"></div>
      </wt-row-actions>
    </div>`);
  const [parent, child] = container.querySelectorAll<WtRowActions>("wt-row-actions");
  await parent!.updateComplete;
  await child!.updateComplete;
  parent!.show();
  child!.show();
  const parentPopup = parent!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const childPopup = child!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const trigger = child!.shadowRoot!.querySelector("button")!;
  await afterInitialPlacement();
  const bottom = trigger.getBoundingClientRect().bottom;
  parentPopup.scrollTop = 32;
  expect(trigger.getBoundingClientRect().bottom).toBeCloseTo(bottom - 32, 0);
  await expect.poll(() => childPopup.getBoundingClientRect().top).toBeCloseTo(bottom - 28, 0);

  parentPopup.scrollTop = 122;
  const clipped = trigger.getBoundingClientRect();
  expect(clipped.bottom).toBeGreaterThan(0);
  expect(clipped.bottom).toBeLessThan(parentPopup.getBoundingClientRect().top);
  await expect.poll(() => childPopup.matches(":popover-open")).toBe(false);
  expect(parentPopup.matches(":popover-open")).toBe(true);
  expect(parentPopup.scrollTop).toBe(122);
});

it("keeps focus on a slotted opener when Escape closes its menu", async () => {
  const menu = (await mount(`<wt-row-actions align="end">
    <wt-button slot="opener" variant="secondary">Language</wt-button>
    <div role="menu">
      <button role="menuitemradio" aria-checked="true">English</button>
      <button role="menuitemradio" aria-checked="false">Spanish</button>
    </div>
  </wt-row-actions>`)) as WtRowActions;
  const opener = menu.querySelector<WtButton>("wt-button")!;
  await opener.updateComplete;
  await userEvent.click(opener.shadowRoot!.querySelector("button")!);
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  expect(popup.matches(":popover-open")).toBe(true);
  expect(document.activeElement).toBe(menu.querySelector('[aria-checked="true"]'));
  await userEvent.keyboard("{Escape}");
  expect(popup.matches(":popover-open")).toBe(false);
  expect(document.activeElement).toBe(opener);
});

it("opens a slotted opener's menu as wide as the opener when its choices are narrower", async () => {
  const menu = (await mount(`<wt-row-actions align="end">
    <wt-button slot="opener" variant="secondary" style="inline-size: 320px">Language</wt-button>
    <div role="menu">
      <button role="menuitemradio" aria-checked="true">English</button>
      <button role="menuitemradio" aria-checked="false">Spanish</button>
    </div>
  </wt-row-actions>`)) as WtRowActions;
  const opener = menu.querySelector<WtButton>("wt-button")!;
  await opener.updateComplete;
  await userEvent.click(opener.shadowRoot!.querySelector("button")!);
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  expect(popup.matches(":popover-open")).toBe(true);
  expect(popup.getBoundingClientRect().width).toBeCloseTo(opener.getBoundingClientRect().width, 0);
});

it("closes a menu with a slotted opener when focus moves elsewhere on the page, but not between its choices", async () => {
  const menu = (await mount(`<wt-row-actions align="end">
    <wt-button slot="opener" variant="secondary">Language</wt-button>
    <div role="menu">
      <button role="menuitemradio" aria-checked="true">English</button>
      <button role="menuitemradio" aria-checked="false">Spanish</button>
    </div>
  </wt-row-actions>`)) as WtRowActions;
  const opener = menu.querySelector<WtButton>("wt-button")!;
  const elsewhere = document.createElement("button");
  elsewhere.textContent = "Elsewhere";
  host.append(elsewhere);
  await opener.updateComplete;
  await userEvent.click(opener.shadowRoot!.querySelector("button")!);
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  await userEvent.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(menu.querySelector('[aria-checked="false"]'));
  expect(popup.matches(":popover-open")).toBe(true);
  elsewhere.focus();
  expect(popup.matches(":popover-open")).toBe(false);
  expect(document.activeElement).toBe(elsewhere);
});

it("keeps a growing pop-up above its trigger before the size observer places it again", async () => {
  const menu = (await mount(`<wt-row-actions label="Menu" style="position:fixed;bottom:8px">
    <button>Edit</button>
  </wt-row-actions>`)) as WtRowActions;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  menu.show();
  const edge = trigger.getBoundingClientRect().top - 4;
  expect(popup.getBoundingClientRect().bottom).toBeCloseTo(edge, 0);
  menu.insertAdjacentHTML("beforeend", "<button>Delete</button>".repeat(5));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(popup.getBoundingClientRect().bottom).toBeCloseTo(edge, 0);
});

it("follows its moved trigger when the window resizes, and leaves a long menu where it is scrolled while a visible row has focus", async () => {
  const menu = (await mount(`<wt-row-actions label="Menu" style="position:fixed;top:8px">
    ${"<button>Action</button>".repeat(40)}
  </wt-row-actions>`)) as WtRowActions;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  menu.show();
  expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
  const below = () => popup.getBoundingClientRect().top - trigger.getBoundingClientRect().bottom;
  const gap = below();
  const rows = menu.querySelectorAll("button");
  rows[3]!.focus();
  popup.scrollTop = 20;
  expect(rows[3]!.getBoundingClientRect().top).toBeGreaterThan(popup.getBoundingClientRect().top);
  menu.style.top = "40px";
  window.dispatchEvent(new Event("resize"));
  expect(below()).toBeCloseTo(gap, 0);
  expect(popup.scrollTop).toBe(20);
});

it("closes a menu when a scroll takes its trigger off screen", async () => {
  const scroller = await mount(`<div style="height:350px;overflow:auto">
    <div style="height:900px;padding-top:180px">
      <wt-row-actions label="Menu"><button>Edit</button></wt-row-actions>
    </div>
  </div>`);
  const menu = scroller.querySelector<WtRowActions>("wt-row-actions")!;
  await menu.updateComplete;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  menu.show();
  expect(popup.matches(":popover-open")).toBe(true);
  scroller.scrollTop = 320;
  expect(trigger.getBoundingClientRect().bottom).toBeLessThan(0);
  await expect.poll(() => popup.matches(":popover-open")).toBe(false);
  expect(scroller.scrollTop).toBe(320);
});

describe("an anchored menu at a scroll boundary", () => {
  test.each([
    { source: "scroller", edge: "bottom", clip: "top" },
    { source: "scroller", edge: "top", clip: "bottom" },
    { source: "scroller", edge: "right", clip: "left" },
    { source: "scroller", edge: "left", clip: "right" },
    { source: "window", edge: "bottom", clip: "top" },
    { source: "window", edge: "top", clip: "bottom" },
    { source: "window", edge: "right", clip: "left" },
    { source: "window", edge: "left", clip: "right" },
  ] as const)("closes at the $clip edge of the $source", async ({ source, edge, clip }) => {
    const windowClip = source === "window";
    const { clientWidth, clientHeight } = document.documentElement;
    const scroller = await mount(`
      <div style="position:fixed;left:${windowClip ? -40 : 40}px;top:${windowClip ? -40 : 40}px;
        width:${windowClip ? clientWidth + 100 : 160}px;
        height:${windowClip ? clientHeight + 100 : 240}px;border:6px solid;overflow:auto">
        <div style="position:relative;width:${2 * clientWidth + 900}px;height:${2 * clientHeight + 900}px">
          <wt-row-actions label="Menu" align="start" style="position:absolute;left:${clientWidth + 250}px;top:${clientHeight + 250}px">
            <button>Edit</button>
          </wt-row-actions>
        </div>
      </div>`);
    const menu = scroller.querySelector<WtRowActions>("wt-row-actions")!;
    await menu.updateComplete;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const frame = scroller.getBoundingClientRect();
    const innerLeft = frame.left + scroller.clientLeft;
    const innerTop = frame.top + scroller.clientTop;
    const boundary = windowClip
      ? { left: 0, top: 0, right: clientWidth, bottom: clientHeight }
      : {
          left: innerLeft,
          top: innerTop,
          right: innerLeft + scroller.clientWidth,
          bottom: innerTop + scroller.clientHeight,
        };
    const initial = trigger.getBoundingClientRect();
    scroller.scrollTo(initial.left - 120, initial.top - 120);
    await frames(2);
    menu.show();
    await afterInitialPlacement();
    const horizontal = clip === "left" || clip === "right";
    const scroll = horizontal ? "scrollLeft" : "scrollTop";
    const inside = clip === "left" || clip === "top" ? 1 : -1;
    const limit = boundary[clip];
    scroller[scroll] += trigger.getBoundingClientRect()[edge] - (limit + inside);
    await frames(2);
    expect(trigger.getBoundingClientRect()[edge]).toBe(limit + inside);
    expect(popup.matches(":popover-open")).toBe(true);
    if (!windowClip && clip === "right") {
      expect(popup.getBoundingClientRect().left).toBe(limit - 1);
    }

    scroller[scroll] += inside;
    expect(trigger.getBoundingClientRect()[edge]).toBe(limit);
    await expect.poll(() => popup.matches(":popover-open")).toBe(false);
  });
});

test.each([
  { mode: "anchored menu", sheet: "", open: false },
  { mode: "bottom sheet", sheet: "bottom-sheet", open: true },
])("scrolls the page with an open $mode", async ({ sheet, open }) => {
  const pageContent = await mount(`<div style="height:${innerHeight + 400}px;padding-top:100px">
    <wt-row-actions label="Menu" ${sheet}><button>Edit</button></wt-row-actions>
  </div>`);
  const menu = pageContent.querySelector<WtRowActions>("wt-row-actions")!;
  await menu.updateComplete;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  menu.show();
  await afterInitialPlacement();
  window.scrollTo(0, 250);
  try {
    await expect.poll(() => window.scrollY).toBe(250);
    await frames(2);
    expect(trigger.getBoundingClientRect().bottom).toBeLessThan(0);
    expect(popup.matches(":popover-open")).toBe(open);
  } finally {
    window.scrollTo(0, 0);
    await frames(2);
  }
});

it("leaves a 4px gap under an anchored menu trigger", async () => {
  const menu = (await mount(
    '<wt-row-actions label="Menu"><button>Edit</button></wt-row-actions>',
  )) as WtRowActions;
  menu.show();
  const trigger = menu.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  const popup = menu.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
  expect(popup.top - trigger.bottom).toBeCloseTo(4, 1);
});

test.each([
  { ordinary: true, tail: false, order: ["Edit"] },
  { ordinary: true, tail: true, order: ["Edit", "separator", "Delete"] },
  { ordinary: false, tail: true, order: ["Delete"] },
])("adds a divider only between two groups of menu actions ($order)", (scenario) => {
  const menu = document.createElement("div");
  render(
    html`${scenario.ordinary ? html`<button>Edit</button>` : nothing}${rowActionTail(
      scenario.ordinary,
      [nothing, scenario.tail ? html`<button>Delete</button>` : nothing],
    )}`,
    menu,
  );
  expect(
    [...menu.children].map((child) => (child.localName === "hr" ? "separator" : child.textContent)),
  ).toEqual(scenario.order);
});

/** The box inside the 1 px line along a menu sheet's top and sides. */
function insideLine(sheet: Element) {
  const { top, left, right } = sheet.getBoundingClientRect();
  return { top: top + 1, left: left + 1, right: right - 1 };
}

async function menuSheet(contents: string, attributes = "") {
  const el = await mount(
    `<wt-row-actions label="Table 4" bottom-sheet ${attributes}>${contents}</wt-row-actions>`,
  );
  const trigger = el.shadowRoot!.querySelector("button")!;
  const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  await userEvent.click(trigger);
  return { el, trigger, popup };
}

test("swiping down from a phone sheet heading closes it and returns focus to its button", async () => {
  await page.viewport(390, 844);
  try {
    const el = (await mount(
      '<wt-row-actions label="Table 4" bottom-sheet sheet-heading="Table actions"><button>Edit</button></wt-row-actions>',
    )) as WtRowActions;
    const trigger = el.shadowRoot!.querySelector("button")!;
    await userEvent.click(trigger);
    const title = page.getByRole("heading", { name: "Table actions" });
    const heading = title.element();
    expect(heading.checkVisibility()).toBe(true);
    for (const type of ["pointerdown", "pointermove", "pointerup"]) {
      heading.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          isPrimary: true,
          pointerId: 1,
          pointerType: "touch",
          clientY: type === "pointerdown" ? 0 : 80,
        }),
      );
    }
    await el.updateComplete;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(el.shadowRoot!.activeElement).toBe(trigger);
    await expect.poll(() => heading.checkVisibility()).toBe(false);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("show leaves the menu closed before its sheet has drawn", async () => {
  const place = await mount("<div></div>");
  const menu = document.createElement("wt-row-actions");
  menu.bottomSheet = true;
  place.append(menu);
  menu["performUpdate"]();
  const popup = menu.shadowRoot!.querySelector("[popover]")!;
  const sheet = menu.shadowRoot!.querySelector("wt-step-sheet")!;
  expect(sheet.hasUpdated).toBe(false);

  menu.show();
  expect(popup.matches(":popover-open")).toBe(false);

  await sheet.updateComplete;
  menu.show();
  expect(popup.matches(":popover-open")).toBe(true);
});

test("the sheet ends above the bar and paints a border under every full-width action", async () => {
  await page.viewport(390, 844);
  try {
    const { el, popup } = await menuSheet(
      "<div data-sheet-heading>Service</div><wt-menu-row action label='Edit'></wt-menu-row><button style='padding:0'><wt-menu-row label='Join'></wt-menu-row></button>",
      'sheet-heading="Table actions" style="--wt-menu-sheet-bottom-offset: 80px"',
    );
    host.style.setProperty("--wt-color-veil", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-blur-veil", "7px");
    host.style.setProperty("--wt-color-border", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-color-surface", "rgb(10, 11, 12)");
    host.style.setProperty("--wt-radius-lg", "19px");
    const sheet = actionSheetPart(popup);
    await expect.poll(() => sheet.getBoundingClientRect().bottom).toBeCloseTo(764, 0);
    expect(sheet.getBoundingClientRect().width).toBe(390);
    expect(popup.getBoundingClientRect().bottom).toBe(764);
    expect(getComputedStyle(popup).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    const veil = getComputedStyle(popup, "::before");
    expect([veil.backgroundColor, veil.backdropFilter]).toEqual(["rgb(1, 2, 3)", "blur(7px)"]);
    const edge = getComputedStyle(sheet);
    for (const side of ["Top", "Left", "Right"] as const)
      expect([edge[`border${side}Width`], edge[`border${side}Color`]]).toEqual([
        "1px",
        "rgb(4, 5, 6)",
      ]);
    expect(edge.borderBottomWidth).toBe("0px");
    for (const width of [390, 1280]) {
      await page.viewport(width, 844);
      await expect.poll(() => sheet.getBoundingClientRect().width).toBe(width === 390 ? 390 : 420);
      const box = insideLine(sheet);
      expect(getComputedStyle(sheet).backgroundColor).toBe("rgb(10, 11, 12)");
      expect(getComputedStyle(sheet).borderTopLeftRadius).toBe("19px");
      expect(getComputedStyle(el.querySelector("button")!).borderBlockEndWidth).toBe("0px");
      for (const row of el.querySelectorAll("wt-menu-row")) {
        expect(row.getBoundingClientRect().left).toBeCloseTo(box.left, 1);
        expect(row.getBoundingClientRect().right).toBeCloseTo(box.right, 1);
        const line = getComputedStyle(row);
        expect([line.borderBlockEndWidth, line.borderBlockEndColor]).toEqual([
          "1px",
          "rgb(4, 5, 6)",
        ]);
      }
    }
    const heading = getComputedStyle(sheet.querySelector("h2")!);
    expect([heading.paddingTop, heading.paddingBottom]).toEqual(["10px", "4px"]);
    const section = getComputedStyle(el.querySelector("[data-sheet-heading]")!);
    expect([section.textTransform, section.paddingTop]).toEqual(["uppercase", "16px"]);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("the veil covers only the window inside the sheet's inline inset, and is denser and not blurred under reduced transparency", async () => {
  await commands.emulateReducedTransparency(true);
  onTestFinished(() => commands.emulateReducedTransparency(false));
  const { popup } = await menuSheet(
    "<button>Edit</button>",
    'style="--wt-row-actions-sheet-inline-inset: 100px 50px"',
  );
  host.style.setProperty("--wt-color-veil-solid", "rgb(1, 2, 3)");
  const veil = getComputedStyle(popup, "::before");
  expect([veil.left, veil.right]).toEqual(["100px", "50px"]);
  expect([veil.backgroundColor, veil.backdropFilter]).toEqual(["rgb(1, 2, 3)", "none"]);
});

describe.each(["light", "dark"] as const)("the menu sheet's grab handle (%s theme)", (theme) => {
  test("uses the theme border and sits 10 px below the line along the top edge", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mountThemed(
        '<wt-row-actions label="Table 4" bottom-sheet><button>Edit</button></wt-row-actions>',
        theme,
      );
      await userEvent.click(el.shadowRoot!.querySelector("button")!);
      const sheet = actionSheetPart(el.shadowRoot!);
      const handle = actionSheetPart(el.shadowRoot!, "handle");
      const probe = document.createElement("span");
      host.append(probe);
      probe.style.color = "var(--wt-color-border)";
      const border = getComputedStyle(probe).color;
      const drawn = getComputedStyle(handle);
      expect([drawn.width, drawn.height, drawn.backgroundColor]).toEqual(["40px", "5px", border]);
      expect(drawn.backgroundColor).not.toBe(getComputedStyle(sheet).backgroundColor);
      expect(handle.getBoundingClientRect().top - insideLine(sheet).top).toBe(10);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

test("the menu switches just above 480 px and puts the panel above a low trigger", async () => {
  await page.viewport(480, 600);
  try {
    const { el, popup, trigger } = await menuSheet(
      "<button>Edit</button>",
      'style="position: fixed; bottom: 40px; right: 12px" align="end"',
    );
    const sheet = actionSheetPart(popup, "sheet");
    await expect.poll(() => sheet.getBoundingClientRect().bottom).toBeCloseTo(600, 0);
    expect(sheet.getBoundingClientRect().width).toBe(480);

    await page.viewport(481, 600);
    await expect.poll(() => sheet.getBoundingClientRect().width).toBe(420);
    const button = trigger.getBoundingClientRect();
    expect(sheet.getBoundingClientRect().bottom).toBeCloseTo(button.top - 8, 0);
    expect(sheet.getBoundingClientRect().right).toBeCloseTo(button.right, 0);
    const first = el.querySelector("button")!;
    expect(first.getBoundingClientRect().top - insideLine(sheet).top).toBe(16);
    expect(getComputedStyle(actionSheetPart(popup, "handle")).display).toBe("none");
    expect(popup.getBoundingClientRect()).toMatchObject({ left: 0, width: 481 });

    await page.viewport(480, 600);
    await expect.poll(() => sheet.getBoundingClientRect().bottom).toBeCloseTo(600, 0);
    expect(sheet.getBoundingClientRect().width).toBe(480);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a wide menu's heading starts at the top of its panel", async () => {
  await page.viewport(1280, 900);
  const { popup } = await menuSheet("<button>Edit</button>", 'sheet-heading="Table actions"');
  const panel = actionSheetPart(popup);
  const heading = panel.querySelector("h2")!;
  await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
  expect(heading.getBoundingClientRect().top).toBeCloseTo(insideLine(panel).top, 1);
});

test.each([
  ["tries above by default", "", 300, "above"],
  ["tries below when requested", "opens-below", 300, "below"],
  ["tries above when there is too little room below", "opens-below", 820, "above"],
  ["opens over its trigger when it does not fit above", "opens-over", 16, "over"],
] as const)("a wide menu panel %s", async (_name, placement, top, expected) => {
  await page.viewport(1280, 900);
  const { popup, trigger } = await menuSheet(
    "<button>Edit</button>",
    `${placement} style="position: fixed; top: ${top}px; left: 36px"`,
  );
  const panel = actionSheetPart(popup, "sheet");
  const button = trigger.getBoundingClientRect();
  if (expected === "below")
    await expect.poll(() => panel.getBoundingClientRect().top).toBeCloseTo(button.bottom + 8, 0);
  else if (expected === "over")
    await expect.poll(() => panel.getBoundingClientRect().top).toBeCloseTo(button.top, 0);
  else await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(button.top - 8, 0);
  // Over its trigger, its top corners are the trigger's, so the trigger's own corners do not show.
  const corners = getComputedStyle(panel);
  const row = getComputedStyle(trigger).borderTopLeftRadius;
  expect(row).not.toBe(corners.borderBottomLeftRadius);
  expect([corners.borderTopLeftRadius, corners.borderTopRightRadius]).toEqual(
    Array(2).fill(expected === "over" ? row : corners.borderBottomLeftRadius),
  );
});

test("a panel uses the room below a high trigger and keeps that edge as rows arrive", async () => {
  await page.viewport(1280, 900);
  const { el, popup, trigger } = await menuSheet(
    "<button>Edit</button>",
    'align="start" sheet-heading="Bills" style="position: fixed; top: 16px; left: 36px"',
  );
  const panel = actionSheetPart(popup, "sheet");
  const rows = actionSheetPart(popup, "rows");
  const button = trigger.getBoundingClientRect();
  await expect.poll(() => panel.getBoundingClientRect().top).toBeCloseTo(button.bottom + 8, 0);
  expect(panel.getBoundingClientRect().left).toBeCloseTo(button.left, 0);
  el.insertAdjacentHTML("beforeend", "<button>View a bill</button>".repeat(30));
  await expect.poll(() => rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
  expect(panel.getBoundingClientRect().top).toBeCloseTo(button.bottom + 8, 0);
  expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8);
});

test("rows arriving stay on the opening side until the menu reopens or changes mode", async () => {
  await page.viewport(1280, 900);
  const { el, popup, trigger } = await menuSheet(
    "<button>Edit</button>",
    'style="position: fixed; top: 300px; left: 4px"',
  );
  const panel = actionSheetPart(popup, "sheet");
  const rows = actionSheetPart(popup, "rows");
  const edge = trigger.getBoundingClientRect().top - 8;
  await slidIn(panel);
  expect(panel.getBoundingClientRect().bottom).toBeCloseTo(edge, 0);
  expect(panel.getBoundingClientRect().left).toBe(8);
  el.insertAdjacentHTML("beforeend", "<button>View a bill</button>".repeat(30));
  await expect.poll(() => rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
  (el as WtRowActions).reposition();
  expect(panel.getBoundingClientRect().bottom).toBeCloseTo(edge, 0);

  await userEvent.keyboard("{Escape}");
  await userEvent.click(trigger);
  await slidIn(panel);
  expect(panel.getBoundingClientRect().top).toBeCloseTo(
    trigger.getBoundingClientRect().bottom + 8,
    0,
  );

  try {
    await page.viewport(480, 600);
    await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(600, 0);
    for (const extra of el.querySelectorAll("button:not(:first-child)")) extra.remove();
    await page.viewport(1280, 900);
    await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(edge, 0);
  } finally {
    await page.viewport(1280, 900);
  }
});

describe("a panel taller than the room on either side of its trigger", () => {
  const group = (count: number) =>
    `${Array.from(
      { length: count },
      (_, index) => `<wt-menu-row action label="Action ${index + 1}"></wt-menu-row>`,
    ).join("")}`;

  afterEach(() => page.viewport(1280, 900));

  test("is drawn whole, moved over its trigger to the screen's bottom margin", async () => {
    await page.viewport(1280, 800);
    const { popup, trigger } = await menuSheet(
      group(9),
      'style="position: fixed; top: 308px; right: 30px" align="end"',
    );
    const panel = actionSheetPart(popup, "sheet");
    const rows = actionSheetPart(popup, "rows");
    await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
    await slidIn(panel);
    const box = panel.getBoundingClientRect();
    const button = trigger.getBoundingClientRect();
    expect(box.height).toBeGreaterThan(button.top - 16);
    expect(box.height).toBeGreaterThan(800 - button.bottom - 16);
    expect(rows.scrollHeight).toBe(rows.clientHeight);
    expect(box.bottom).toBeCloseTo(792, 0);
    expect(box.top).toBeLessThan(button.top);
    expect(box.right).toBeCloseTo(button.right, 0);
  });

  test("is drawn whole from the screen's top margin when there is more room above", async () => {
    await page.viewport(1280, 800);
    const { popup, trigger } = await menuSheet(
      group(9),
      'style="position: fixed; top: 448px; left: 30px"',
    );
    const panel = actionSheetPart(popup, "sheet");
    const rows = actionSheetPart(popup, "rows");
    await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
    await slidIn(panel);
    const box = panel.getBoundingClientRect();
    expect(rows.scrollHeight).toBe(rows.clientHeight);
    expect(box.top).toBeCloseTo(8, 0);
    expect(box.bottom).toBeGreaterThan(trigger.getBoundingClientRect().bottom);
  });

  test("rows arriving after it opened move it over its trigger once they fit neither side", async () => {
    await page.viewport(1280, 800);
    const { el, popup, trigger } = await menuSheet(
      "",
      'style="position: fixed; top: 349px; right: 30px" align="end"',
    );
    const panel = actionSheetPart(popup, "sheet");
    const rows = actionSheetPart(popup, "rows");
    await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
    await slidIn(panel);
    expect(panel.getBoundingClientRect().bottom).toBeCloseTo(
      trigger.getBoundingClientRect().top - 8,
      0,
    );
    el.insertAdjacentHTML("beforeend", group(9));
    await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    expect(panel.getBoundingClientRect().top).toBeLessThan(trigger.getBoundingClientRect().top);
  });

  test("rows arriving after it opened above move it below its trigger when they fit only there", async () => {
    await page.viewport(1280, 800);
    const { el, popup, trigger } = await menuSheet(
      "",
      'style="position: fixed; top: 173px; right: 30px" align="end"',
    );
    const panel = actionSheetPart(popup, "sheet");
    const rows = actionSheetPart(popup, "rows");
    await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
    await slidIn(panel);
    const button = trigger.getBoundingClientRect();
    expect(panel.getBoundingClientRect().bottom).toBeCloseTo(button.top - 8, 0);
    el.insertAdjacentHTML("beforeend", group(4));
    await expect.poll(() => panel.getBoundingClientRect().top).toBeCloseTo(button.bottom + 8, 0);
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    expect(panel.getBoundingClientRect().height).toBeGreaterThan(button.top - 16);
  });

  /** A ⋮ low on a 1280 × 800 till whose rows its page adds once it reports itself open, as the
   * till's sent dish does. */
  async function lateRows(count: number) {
    await page.viewport(1280, 800);
    const el = (await mount(
      '<wt-row-actions label="Dish" bottom-sheet align="end" style="position: fixed; top: 349px; right: 30px"></wt-row-actions>',
    )) as WtRowActions;
    el.addEventListener("wt-row-actions-toggle", (event) => {
      const { open } = (event as CustomEvent<{ open: boolean }>).detail;
      if (open && el.childElementCount === 0)
        queueMicrotask(() => el.insertAdjacentHTML("beforeend", group(count)));
    });
    const trigger = el.shadowRoot!.querySelector("button")!;
    const panel = actionSheetPart(el.shadowRoot!, "sheet");
    return { el, trigger, panel };
  }

  test("rows its page adds as it opens: with nothing moving, the panel is first shown where it ends up", async () => {
    await commands.emulateReducedMotion("reduce");
    onTestFinished(() => commands.emulateReducedMotion(null));
    const { trigger, panel } = await lateRows(9);
    const recording = recordFrames(() => panel);
    await userEvent.click(trigger);
    await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    await frames(3);
    expectShownOnlyAt(recording.stop(), panel.getBoundingClientRect());
  });

  test("rows replaced by fewer while it is open, as a step does, keep its top edge on every frame", async () => {
    const { el, trigger, panel } = await lateRows(9);
    await userEvent.click(trigger);
    await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    await frames(2);
    const before = panel.getBoundingClientRect();
    expect(before.top).toBeLessThan(trigger.getBoundingClientRect().top);
    const recording = recordFrames(() => panel);
    el.replaceChildren();
    el.insertAdjacentHTML("beforeend", group(4));
    await expect.poll(() => panel.getBoundingClientRect().height).toBeLessThan(before.height - 100);
    await frames(3);
    const tops = recording
      .stop()
      .filter((frame) => frame.shown)
      .map((frame) => Math.round(frame.top));
    expect(new Set(tops)).toEqual(new Set([Math.round(before.top)]));
    expect(panel.getBoundingClientRect().top).toBeCloseTo(before.top, 0);
  });

  test("over its trigger, rows outgrowing the window keep it over the trigger, filling the window", async () => {
    const { el, trigger, panel } = await lateRows(9);
    await userEvent.click(trigger);
    await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    await frames(2);
    el.insertAdjacentHTML("beforeend", group(20));
    const rows = panel.querySelector<HTMLElement>('[part="rows"]')!;
    await expect.poll(() => rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
    await frames(3);
    const box = panel.getBoundingClientRect();
    expect([Math.round(box.top), Math.round(box.bottom)]).toEqual([8, 792]);
  });

  test("a tap on its ⋮ while the ⋮ shows keyboard focus never rings the panel it opens", async () => {
    const { el, trigger, panel } = await lateRows(4);
    trigger.focus();
    await userEvent.keyboard("{Shift}");
    expect(trigger.matches(":focus-visible")).toBe(true);
    await userEvent.click(trigger);
    await expect.poll(() => el.querySelectorAll("wt-menu-row")).toHaveLength(4);
    await frames(2);
    expect(panel.matches(":focus")).toBe(true);
    expect(getComputedStyle(panel).outlineStyle).toBe("none");
  });

  test("taller than the window, opens on the side with more room and scrolls", async () => {
    await page.viewport(1280, 800);
    const { popup, trigger } = await menuSheet(
      group(20),
      'style="position: fixed; top: 308px; left: 30px"',
    );
    const panel = actionSheetPart(popup, "sheet");
    const rows = actionSheetPart(popup, "rows");
    await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
    await slidIn(panel);
    const box = panel.getBoundingClientRect();
    expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 8, 0);
    expect(box.bottom).toBeCloseTo(792, 0);
    expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
  });
});

describe("a wide panel whose rows grow after it opened", () => {
  afterEach(() => page.viewport(1280, 900));

  /** A panel opened below its ⋮ on a 1280 × 800 till, then the ⋮ moved down so the room under it
   * is exactly the panel's height, as a panel that has grown to fill its side is. */
  async function filledBelow() {
    await page.viewport(1280, 800);
    const actions = Array.from(
      { length: 5 },
      (_, index) => `<button style="height: 52px">Action ${index + 1}</button>`,
    ).join("");
    const { el, popup, trigger } = await menuSheet(
      actions,
      'opens-below align="end" style="position: fixed; top: 100px; right: 30px"',
    );
    const panel = actionSheetPart(popup, "sheet");
    const rows = actionSheetPart(popup, "rows");
    await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
    await slidIn(panel);
    const { height } = panel.getBoundingClientRect();
    const tall = trigger.getBoundingClientRect().height;
    el.style.top = `${792 - height - 8 - tall}px`;
    (el as WtRowActions).reposition();
    expect(panel.getBoundingClientRect().top).toBeCloseTo(
      trigger.getBoundingClientRect().bottom + 8,
      0,
    );
    expect(panel.getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    return { el, panel, rows };
  }

  test("a line added above the rows shrinks none of them, and the panel is placed again whole", async () => {
    const { el, panel, rows } = await filledBelow();
    el.insertAdjacentHTML("afterbegin", '<p style="margin: 0; height: 46px">Refused.</p>');
    await frames(4);
    const heights = [...el.querySelectorAll("button")].map(
      (button) => button.getBoundingClientRect().height,
    );
    expect(heights).toEqual([52, 52, 52, 52, 52]);
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    const box = panel.getBoundingClientRect();
    expect(box.bottom).toBeLessThanOrEqual(792.5);
    expect(box.top).toBeGreaterThanOrEqual(7.5);
  });
});

test.each(["display", "visibility"])(
  "a hidden opener (%s) centres the panel in its pane",
  async (hiddenBy) => {
    await page.viewport(1280, 900);
    const el = (await mount(`<wt-row-actions bottom-sheet label="Table"
    style="--wt-row-actions-sheet-inline-inset: 520px 0px">
    <button>Edit</button></wt-row-actions>`)) as WtRowActions;
    const trigger = el.shadowRoot!.querySelector("button")!;
    if (hiddenBy === "display") trigger.hidden = true;
    else trigger.style.visibility = "hidden";
    el.show();
    const panel = actionSheetPart(el.shadowRoot!, "sheet");
    await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
    await slidIn(panel);
    const { left, right, top, bottom } = panel.getBoundingClientRect();
    expect((left + right) / 2).toBeCloseTo(900, 0);
    expect((top + bottom) / 2).toBeCloseTo(450, 0);
  },
);

test("a long menu sheet scrolls only its rows, keeping the grab handle and heading at its top", async () => {
  await page.viewport(390, 500);
  try {
    const rows = Array.from({ length: 30 }, (_, index) => `<button>Bill ${index + 1}</button>`);
    const { el, popup } = await menuSheet(rows.join(""), 'sheet-heading="Bills"');
    const sheet = actionSheetPart(popup);
    const heading = sheet.querySelector("h2")!;
    const last = el.querySelector<HTMLElement>("button:last-of-type")!;
    await slidIn(sheet);
    expect(sheet.getBoundingClientRect().bottom).toBeCloseTo(500, 0);
    const top = heading.getBoundingClientRect().top - sheet.getBoundingClientRect().top;
    last.scrollIntoView({ block: "end" });
    await expect.poll(() => last.getBoundingClientRect().bottom).toBeLessThanOrEqual(500);
    expect(sheet.scrollTop).toBe(0);
    expect(sheet.scrollHeight).toBeLessThanOrEqual(sheet.clientHeight);
    expect(heading.getBoundingClientRect().top - sheet.getBoundingClientRect().top).toBe(top);
    expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a long menu sheet's rows run to its bottom edge, and the --wt-space-5 gap comes only after the last row", async () => {
  await page.viewport(390, 500);
  try {
    const rows = Array.from({ length: 30 }, (_, index) => `<button>Bill ${index + 1}</button>`);
    const { el, popup } = await menuSheet(rows.join(""), 'sheet-heading="Bills"');
    host.style.setProperty("--wt-space-5", "27px");
    const sheet = actionSheetPart(popup);
    const scroller = actionSheetPart(popup, "rows");
    const buttons = [...el.querySelectorAll<HTMLElement>("button")];
    await slidIn(sheet);
    expect(sheet.getBoundingClientRect().bottom).toBeCloseTo(500, 0);
    const edge = sheet.getBoundingClientRect().bottom;
    expect(scroller.getBoundingClientRect().bottom).toBeCloseTo(edge, 1);
    const lowestShown = Math.max(
      ...buttons
        .map((button) => button.getBoundingClientRect())
        .filter((box) => box.top < edge)
        .map((box) => box.bottom),
    );
    expect(lowestShown).toBeGreaterThanOrEqual(edge - 0.1);

    scroller.scrollTop = scroller.scrollHeight;
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
    expect(scroller.scrollTop).toBe(scroller.scrollHeight - scroller.clientHeight);
    expect(edge - buttons.at(-1)!.getBoundingClientRect().bottom).toBeCloseTo(27, 1);
    expect(scroller.getBoundingClientRect().bottom).toBeCloseTo(edge, 1);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("the menu sheet leaves --wt-space-5 under its last row", async () => {
  await page.viewport(390, 844);
  try {
    const { el, popup } = await menuSheet("<button>Edit</button><button>Any date</button>");
    host.style.setProperty("--wt-space-5", "27px");
    const sheet = actionSheetPart(popup);
    const last = el.querySelector<HTMLElement>("button:last-of-type")!;
    await slidIn(sheet);
    expect(sheet.getBoundingClientRect().bottom).toBeCloseTo(844, 0);
    expect(sheet.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom).toBe(27);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a section heading in a menu sheet reads as a heading, with --wt-space-4 above it", async () => {
  const { el } =
    await menuSheet(`<style>[data-section-heading] { ${menuSheetSectionHeadingStyles.cssText} }</style>
    <button>Bar 1</button><h3 data-section-heading>Terrace</h3><button>Terrace 4</button>`);
  host.style.setProperty("--wt-space-4", "23px");
  const heading = getComputedStyle(el.querySelector("[data-section-heading]")!);
  expect(heading.paddingTop).toBe("23px");
  expect(heading.textTransform).toBe("uppercase");
  expect(heading.fontWeight).not.toBe(getComputedStyle(el.querySelector("button")!).fontWeight);
});

test("rows in a wide menu without a fixed heading scroll through its top gap", async () => {
  await page.viewport(700, 500);
  try {
    const buttons = Array.from({ length: 20 }, (_, index) => `<button>Bill ${index + 1}</button>`);
    const { el, popup } = await menuSheet(buttons.join(""));
    const panel = actionSheetPart(popup, "sheet");
    const rows = actionSheetPart(popup, "rows");
    const first = el.querySelector("button")!;
    const panelTop = insideLine(panel).top;
    const firstTop = () => first.getBoundingClientRect().top;
    expect(firstTop() - panelTop).toBe(16);

    rows.scrollTop = 16;
    expect(firstTop()).toBeCloseTo(panelTop, 1);
    expect(rows.getBoundingClientRect().top).toBeCloseTo(panelTop, 1);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a wide sheet docked to the bar scrolls growing rows without leaving the bar", async () => {
  await page.viewport(700, 500);
  try {
    const { el, popup } = await menuSheet(
      "<wt-menu-row action label='First'></wt-menu-row>",
      'dock-to-bar style="position: fixed; bottom: 0; --wt-menu-sheet-bottom-offset: 80px"',
    );
    const panel = actionSheetPart(popup);
    const rows = actionSheetPart(popup, "rows");
    const box = () => panel.getBoundingClientRect();
    const barTop = popup.getBoundingClientRect().bottom;
    const inset = parseFloat(getComputedStyle(popup).getPropertyValue("--wt-space-2"));
    await slidIn(panel);
    expect(box().bottom).toBeCloseTo(barTop, 0);
    expect(barTop).toBe(420);
    expect(box().top).toBeGreaterThan(inset);
    expect(getComputedStyle(rows).paddingBlockEnd).toBe("0px");
    const paint = getComputedStyle(panel);
    expect(parseFloat(paint.borderTopLeftRadius)).toBeGreaterThan(0);
    expect(paint.borderTopRightRadius).toBe(paint.borderTopLeftRadius);
    expect([paint.borderBottomLeftRadius, paint.borderBottomRightRadius]).toEqual(["0px", "0px"]);

    el.insertAdjacentHTML(
      "beforeend",
      "<wt-menu-row action label='More'></wt-menu-row>".repeat(12),
    );
    await expect.poll(() => box().top).toBeCloseTo(inset, 0);
    expect(box().bottom).toBeCloseTo(barTop, 0);
    expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
    const last = el.querySelector("wt-menu-row:last-child")!;
    last.scrollIntoView({ block: "end" });
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(barTop);
    expect(box().bottom).toBeCloseTo(barTop, 0);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("the visible bar stays active and its sheet trigger closes on the second tap", async () => {
  const { el, trigger, popup } = await menuSheet(
    "<button>Find a bill</button>",
    'style="position: fixed; bottom: 0; right: 0; --wt-menu-sheet-bottom-offset: 80px"',
  );
  const map = document.createElement("button");
  map.textContent = "Map";
  map.style.cssText = "position: fixed; bottom: 0; left: 0;";
  const showMap = vi.fn();
  map.addEventListener("click", showMap);
  host.append(map);

  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(trigger);
  expect(popup.matches(":popover-open")).toBe(true);
  await endSlide(popup, actionSheetPart(popup));
  el.style.setProperty("--wt-duration-move", "9s");
  await userEvent.click(map);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect([popup.inert, popup.hasAttribute("data-leaving")]).toEqual([true, true]);
  expect(showMap).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(map);
  await endSlide(popup, actionSheetPart(popup));
  expect(popup.matches(":popover-open")).toBe(false);
});

test("a sheet can start focus on its dialog and tab into the first action", async () => {
  const { el, trigger, popup } = await menuSheet(
    "<button disabled>Unavailable</button><button>Clock out</button>",
    "focus-sheet",
  );
  expect(actionSheetPart(popup).matches(":focus")).toBe(true);
  await userEvent.tab();
  expect(el.querySelector("button:enabled")!.matches(":focus")).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test.each(["forward", "backward", "Escape"])(
  "the menu sheet dismisses from the keyboard (%s)",
  async (direction) => {
    const { el, trigger } = await menuSheet(
      '<wt-menu-row action disabled label="Unavailable"></wt-menu-row><wt-menu-row action label="Edit"></wt-menu-row><div><button>Move</button></div>',
    );
    const edit = page.getByRole("button", { name: "Edit" });
    expect(edit.element().matches(":focus")).toBe(true);
    if (direction === "forward") {
      await userEvent.tab();
      expect(document.activeElement).toBe(el.querySelector("div > button"));
      await userEvent.tab();
    } else {
      await userEvent.keyboard(direction === "Escape" ? "{Escape}" : "{Shift>}{Tab}{/Shift}");
    }
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(el.shadowRoot!.activeElement).toBe(trigger);
  },
);

test.each(["pointer", "keyboard"])(
  "a %s action crosses the row's shadow root once and closes the sheet",
  async (input) => {
    const { el, trigger } = await menuSheet('<wt-menu-row action label="Print"></wt-menu-row>');
    const picked = vi.fn();
    el.querySelector("wt-menu-row")!.addEventListener("click", picked);
    if (input === "pointer") await page.getByRole("button", { name: "Print" }).click();
    else await userEvent.keyboard("{Enter}");
    expect(picked).toHaveBeenCalledTimes(1);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(el.shadowRoot!.activeElement).toBe(trigger);
  },
);

test("a plain row's slotted control precedes its help button in the sheet's Tab order", async () => {
  setHelpMode(true);
  try {
    const { el, trigger } = await menuSheet(
      '<wt-menu-row label="Notifications" help="Send a reminder." help-label="Help: Notifications"><input type="checkbox" aria-label="Notifications"></wt-menu-row>',
    );
    expect(document.activeElement).toBe(el.querySelector("input"));
    await userEvent.tab();
    expect(
      page.getByRole("button", { name: "Help: Notifications" }).element().matches(":focus"),
    ).toBe(true);
    await userEvent.tab();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  } finally {
    setHelpMode(false);
  }
});

describe("a row choice that takes no tap", () => {
  async function choices() {
    const { el } = await menuSheet(`<style>${actionChoiceStyles.cssText}</style>
      <button type="button" data-row-choice><wt-menu-row label="Fire now"></wt-menu-row></button>
      <button type="button" data-row-choice disabled><wt-menu-row label="Discount…" chevron></wt-menu-row></button>
      <button type="button" data-row-choice aria-disabled="true"><wt-menu-row label="Move…" chevron></wt-menu-row></button>
      <button type="button" data-row-choice aria-disabled="true" aria-busy="true"><wt-menu-row label="Change…" busy></wt-menu-row></button>`);
    const probe = document.createElement("span");
    probe.style.opacity = "var(--wt-opacity-disabled)";
    host.append(probe);
    const look = (choice: Element) => {
      const row = getComputedStyle(choice);
      return {
        opacity: row.opacity,
        line: row.borderBottomColor,
        lineWidth: row.borderBottomWidth,
        content: getComputedStyle(choice.querySelector("wt-menu-row")!).opacity,
        text: row.color,
      };
    };
    const [enabled, disabled, waiting, busy] = [...el.querySelectorAll("button")].map(look);
    return {
      enabled: enabled!,
      disabled: disabled!,
      waiting: waiting!,
      busy: busy!,
      faded: getComputedStyle(probe).opacity,
    };
  }

  test("fades its content, not the line under it", async () => {
    const { enabled, disabled, waiting, faded } = await choices();
    expect(faded).not.toBe("1");
    for (const row of [disabled, waiting]) {
      expect(row.opacity).toBe("1");
      expect([row.line, row.lineWidth]).toEqual([enabled.line, enabled.lineWidth]);
      expect(row.content).toBe(faded);
    }
  });

  test("busy, keeps its label and icon at full strength", async () => {
    const { enabled, busy } = await choices();
    expect(busy).toEqual(enabled);
  });
});

test("a native bill choice uses the shared row layout and keeps checked focus and activation", async () => {
  const { el, trigger } = await menuSheet(`<style>${actionChoiceStyles.cssText}</style>
    <div role="menu" aria-label="Bills">
      <button type="button" data-row-choice role="menuitemradio" aria-checked="false">
        <wt-menu-row label="Bill 1" value="2" chevron divider></wt-menu-row>
      </button>
      <button type="button" data-row-choice role="menuitemradio" aria-checked="true">
        <wt-menu-row label="Bill 2" value="3" check></wt-menu-row>
      </button>
    </div>`);
  const [first, checked] = el.querySelectorAll<HTMLButtonElement>("button");
  expect(document.activeElement).toBe(checked);
  const bill = page.getByRole("menuitemradio", { name: "Bill 2 3" });
  await expect.element(bill).toBeVisible();
  const row = checked!.querySelector("wt-menu-row")!;
  const value = row.shadowRoot!.querySelector(".value")!;
  const icon = row.shadowRoot!.querySelector("wt-icon[name='check']")!;
  host.style.setProperty("--wt-color-primary", "rgb(7, 8, 9)");
  expect(getComputedStyle(icon).color).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(checked!).paddingInlineStart).toBe("0px");
  expect(checked!.getBoundingClientRect().height).toBe(52);
  expect(getComputedStyle(checked!).borderRadius).toBe("0px");
  expect(icon.getBoundingClientRect().left - value.getBoundingClientRect().right).toBeCloseTo(6);
  await userEvent.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(first);
  const selected = vi.fn();
  first!.addEventListener("click", selected);
  await userEvent.keyboard("{Enter}");
  expect(selected).toHaveBeenCalledOnce();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

test("an anchored menu clips through the middle of an opt-in action row", async () => {
  await page.viewport(600, 400);
  try {
    const el = await mount(`<wt-row-actions label="Actions" opens-below>
      <wt-menu-row action label="First"></wt-menu-row>
      <wt-menu-row help="Details" help-label="Help: second"><span>Information</span></wt-menu-row>
      <wt-menu-row action label="Second"></wt-menu-row>
      <wt-menu-row action label="Third"></wt-menu-row>
    </wt-row-actions>`);
    el.style.cssText = "position: fixed; top: 225px; left: 16px;";
    const trigger = el.shadowRoot!.querySelector("button")!;
    const popup = el.shadowRoot!.querySelector("[popover]")!;
    await userEvent.click(trigger);
    const second = el.querySelectorAll("wt-menu-row")[2]!.getBoundingClientRect();
    expect(popup.getBoundingClientRect().top).toBeCloseTo(
      trigger.getBoundingClientRect().bottom + 4,
      0,
    );
    expect(popup.getBoundingClientRect().bottom).toBeCloseTo(second.top + second.height / 2 + 1, 0);
  } finally {
    await page.viewport(1280, 900);
  }
});

async function mountActions() {
  const mounted = await mountWidget<WtRowActions>("wt-row-actions", {
    label: "Actions for Receipt printer",
  });
  const edit = document.createElement("wt-button");
  edit.textContent = "Edit";
  const remove = document.createElement("wt-button");
  remove.textContent = "Delete";
  mounted.el.append(edit, remove);
  await Promise.all([edit.updateComplete, remove.updateComplete]);
  const trigger = mounted.el.shadowRoot!.querySelector("button")!;
  const popup = mounted.el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  return { ...mounted, edit, remove, trigger, popup };
}

describe("direct Delete", () => {
  it.each(["click", "Enter", "Space"])("forwards %s once without opening a popup", async (key) => {
    const el = (await mount(
      '<wt-row-actions label="Actions: Starters"><wt-button data-action="delete" aria-label="Delete: Starters">Delete</wt-button></wt-row-actions>',
    )) as WtRowActions;
    const action = el.querySelector<WtButton>("wt-button")!;
    await action.updateComplete;
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("button")!.getAttribute("aria-label")).toBe(
        "Delete: Starters",
      ),
    );
    const trigger = el.shadowRoot!.querySelector("button")!;
    const native = action.shadowRoot!.querySelector("button")!;
    const called = vi.fn();
    native.addEventListener("click", called);
    trigger.focus();
    if (key === "click") await userEvent.click(trigger);
    else await userEvent.keyboard(key === "Space" ? " " : "{Enter}");
    expect(called).toHaveBeenCalledTimes(1);
    expect(trigger.hasAttribute("aria-expanded")).toBe(false);
    expect(trigger.hasAttribute("aria-haspopup")).toBe(false);
    expect(trigger.hasAttribute("popovertarget")).toBe(false);
    expect(trigger.querySelector("wt-icon")!.getAttribute("name")).toBe("bin");
    el.show();
    expect(el.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(trigger);
    for (const state of ["disabled", "loading"] as const) {
      action[state] = true;
      await action.updateComplete;
      await userEvent.click(trigger);
      expect(called).toHaveBeenCalledTimes(1);
      action[state] = false;
      await action.updateComplete;
    }
  });

  it("keeps a sole Remove and mixed Delete actions as menus", async () => {
    for (const content of [
      "<wt-button>Remove</wt-button>",
      '<wt-button>Edit</wt-button><wt-button data-action="delete">Delete</wt-button>',
      '<wt-button data-action="delete">Delete</wt-button><wt-button>Edit</wt-button>',
    ]) {
      const el = (await mount(
        `<wt-row-actions label="Actions">${content}</wt-row-actions>`,
      )) as WtRowActions;
      await userEvent.click(el.shadowRoot!.querySelector("button")!);
      expect(el.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
      el.hide();
    }
  });
});

describe("row actions", () => {
  it("renders a slotted name inside the native trigger, opens the menu and returns focus on Escape", async () => {
    const { el, trigger, popup } = await mountActions();
    const name = document.createElement("span");
    name.slot = "trigger";
    name.textContent = "Ann · Working";
    el.append(name);
    await el.updateComplete;
    const slot = trigger.querySelector<HTMLSlotElement>('slot[name="trigger"]');
    expect(slot?.assignedElements()).toEqual([name]);
    expect(getComputedStyle(name).color).toBe(getComputedStyle(trigger).color);
    await userEvent.click(name);
    expect(popup.matches(":popover-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(popup.matches(":popover-open")).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(trigger);
  });
  it("shows the kebab icon on its trigger, not the hamburger — this is a per-row menu, not navigation", async () => {
    const el = await mount('<wt-row-actions label="Department actions"></wt-row-actions>');
    const icon = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-icon"]>("button wt-icon")!;
    expect(icon.getAttribute("name")).toBe("kebab");
    await icon.updateComplete;
    expect(icon.shadowRoot!.querySelector("path")?.getAttribute("d")).toBeTruthy();
  });
  it("shows a caller-supplied icon instead of the kebab, for a non-row menu (e.g. account menu) reusing this same disclosure", async () => {
    const { el } = await mountWidget<WtRowActions>("wt-row-actions", {
      label: "Account menu",
      icon: "person",
    });
    const icon = el.shadowRoot!.querySelector("button wt-icon")!;
    expect(icon.getAttribute("name")).toBe("person");
  });
  it("defaults the trigger icon to md, but takes a caller-supplied size (e.g. a larger account-menu trigger)", async () => {
    const { el } = await mountWidget<WtRowActions>("wt-row-actions", {
      label: "Department actions",
    });
    expect(el.shadowRoot!.querySelector("button wt-icon")!.getAttribute("size")).toBe("md");

    const { el: bigger } = await mountWidget<WtRowActions>("wt-row-actions", {
      label: "Account menu",
      iconSize: "lg",
    });
    expect(bigger.shadowRoot!.querySelector("button wt-icon")!.getAttribute("size")).toBe("lg");
  });
  it("exposes its trigger as part trigger, so a host can style it", async () => {
    const outer = await mount("<div></div>");
    const root = outer.attachShadow({ mode: "open" });
    root.innerHTML = `<style>wt-row-actions::part(trigger) { border-top-style: dashed; }</style>
      <wt-row-actions label="Add"></wt-row-actions>`;
    const actions = root.querySelector("wt-row-actions")!;
    await actions.updateComplete;
    const trigger = actions.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(trigger).borderTopStyle).toBe("dashed");
  });

  it("registers the reusable action disclosure", async () => {
    const el = await mount('<wt-row-actions label="Department actions"></wt-row-actions>');
    expect(el.shadowRoot?.querySelector("button")?.getAttribute("aria-label")).toBe(
      "Department actions",
    );
  });
  async function openInTable(align: "start" | "end" | undefined, direction = "ltr") {
    const { el: table } = await mountWidget<WtDataTable>("wt-data-table", {
      ariaLabel: "Print agents",
      rows: [{}],
      columns: [
        { key: "name", label: "Name", cell: () => "Kitchen agent" },
        {
          key: "actions",
          label: "Actions",
          align: "end",
          cell: () =>
            html`<wt-row-actions label="Agent actions" align=${align ?? nothing}
              ><wt-button>Edit</wt-button><wt-button>Delete</wt-button></wt-row-actions
            >`,
        },
      ],
    });
    // A narrow table leaves room on both sides so alignment is observed, not clamped to the viewport.
    table.style.width = "260px";
    table.style.margin = "150px auto";
    table.dir = direction;
    const actions = table.shadowRoot!.querySelector<WtRowActions>("wt-row-actions")!;
    await actions.updateComplete;
    const trigger = actions.shadowRoot!.querySelector("button")!;
    const popup = actions.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const firstFrame = new Promise<DOMRect>((resolve) => {
      trigger.addEventListener(
        "click",
        () => requestAnimationFrame(() => resolve(popup.getBoundingClientRect())),
        { once: true },
      );
    });
    await userEvent.click(trigger);
    return {
      bounds: await firstFrame,
      anchor: trigger.getBoundingClientRect(),
      row: actions.closest("tr")!.getBoundingClientRect(),
    };
  }

  it.each(["ltr", "rtl"])(
    "opens inside the row by default on the first frame (%s)",
    async (direction) => {
      await page.viewport(1024, 900);
      try {
        const { bounds, anchor, row } = await openInTable(undefined, direction);
        expect(anchor.right - bounds.width).toBeGreaterThan(8);
        expect(anchor.left + bounds.width).toBeLessThan(1024 - 8);
        expect(bounds.top).toBeCloseTo(anchor.bottom + 4, 0);
        if (direction === "ltr") {
          expect(anchor.left + bounds.width).toBeGreaterThan(row.right);
          expect(bounds.right).toBeLessThanOrEqual(row.right);
          expect(bounds.right).toBeCloseTo(anchor.right, 0);
        } else {
          expect(anchor.right - bounds.width).toBeLessThan(row.left);
          expect(bounds.left).toBeGreaterThanOrEqual(row.left);
          expect(bounds.left).toBeCloseTo(anchor.left, 0);
        }
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it("aligns the popup's left edge under the trigger with explicit start", async () => {
    const { bounds, anchor } = await openInTable("start");
    expect(bounds.top).toBeCloseTo(anchor.bottom + 4, 0);
    expect(bounds.left).toBeCloseTo(anchor.left, 0);
  });

  it("aligns the popup's right edge under the trigger when align is end (e.g. the account menu)", async () => {
    const { bounds, anchor } = await openInTable("end");
    expect(bounds.top).toBeCloseTo(anchor.bottom + 4, 0);
    expect(bounds.right).toBeCloseTo(anchor.right, 0);
  });

  it("starts plain popup text at the start edge even when align is end", async () => {
    const el = await mount(
      '<wt-row-actions label="Alerts" align="end"><p>Payment check failed</p></wt-row-actions>',
    );
    (el as WtRowActions).show();
    const text = el.querySelector("p")!;
    expect(getComputedStyle(text).textAlign).toBe("start");
  });

  it("allows an action to keep the popup open while it asks for confirmation", async () => {
    const { trigger, remove, popup } = await mountActions();
    remove.setAttribute("data-keep-open", "");
    await userEvent.click(trigger);
    await userEvent.click(remove);
    expect(popup.matches(":popover-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("names the hamburger and reflects both open and closed states without menu semantics", async () => {
    const { el, host, trigger, popup } = await mountActions();
    expect(trigger.getAttribute("aria-label")).toBe("Actions for Receipt printer");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
    expect(popup.matches(":popover-open")).toBe(true);
    expect(el.shadowRoot!.querySelector('[role="menu"]')).toBeNull();
    await expectNoA11yViolations(host);
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  });

  it("supports Tab then Enter to activate an action and close the disclosure", async () => {
    const { el, edit, trigger, popup } = await mountActions();
    const action = vi.fn();
    edit.addEventListener("click", action);
    trigger.focus();
    await userEvent.keyboard("{Enter}{Tab}");
    expect(edit.shadowRoot!.activeElement).toBe(edit.shadowRoot!.querySelector("button"));
    await userEvent.keyboard("{Enter}");
    expect(action).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
    expect(el.shadowRoot!.activeElement).toBe(trigger);
  });

  it("closes on Escape and returns focus to its trigger", async () => {
    const { el, trigger, popup } = await mountActions();
    trigger.focus();
    await userEvent.keyboard("{Enter}{Tab}{Escape}");
    await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
    expect(el.shadowRoot!.activeElement).toBe(trigger);
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  });

  it("dismisses on an outside click without taking focus from that destination", async () => {
    const { host, trigger, popup } = await mountActions();
    const outside = document.createElement("button");
    outside.textContent = "Outside";
    host.append(outside);
    await userEvent.click(trigger);
    await userEvent.click(outside);
    expect(popup.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(outside);
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  });

  it("keeps the disclosure open when non-action content is clicked", async () => {
    const { el, trigger, popup } = await mountActions();
    const explanation = document.createElement("span");
    explanation.textContent = "Choose an action";
    el.append(explanation);
    await userEvent.click(trigger);
    await userEvent.click(explanation);
    expect(popup.matches(":popover-open")).toBe(true);
  });

  it("leaves keyboard focus in a modal opened by an action", async () => {
    const { el, edit, host, trigger, popup } = await mountActions();
    const dialog = document.createElement("dialog");
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Printer name");
    dialog.append(input);
    host.append(dialog);
    edit.addEventListener("click", () => dialog.showModal());
    await userEvent.click(trigger);
    await userEvent.click(edit);
    expect(dialog.open).toBe(true);
    expect(popup.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(input);
    const closed = new Promise<void>((resolve) => {
      dialog.addEventListener("close", () => resolve(), { once: true });
    });
    dialog.close();
    await closed;
    expect(el.shadowRoot!.activeElement).toBe(trigger);
  });

  it("lets the last action receive a real pointer click beyond a horizontally scrolling table", async () => {
    const action = vi.fn();
    const { el: table, host } = await mountWidget<WtDataTable>("wt-data-table", {
      ariaLabel: "Printers",
      rows: [{}],
      columns: [
        {
          key: "name",
          label: "Name",
          cell: () => html`<span style="display: block; width: 600px">Receipt printer</span>`,
        },
        {
          key: "actions",
          label: "Actions",
          cell: () =>
            html`<wt-row-actions label="Actions for Receipt printer">
              <wt-button>Edit</wt-button><wt-button>Print test</wt-button
              ><wt-button @click=${action}>Delete</wt-button>
            </wt-row-actions>`,
        },
      ],
    });
    host.style.width = "320px";
    const scroller = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    const actions = table.shadowRoot!.querySelector<WtRowActions>("wt-row-actions")!;
    await actions.updateComplete;
    scroller.scrollLeft = scroller.scrollWidth;
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    await userEvent.click(actions.shadowRoot!.querySelector("button")!);
    const popup = actions.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    await vi.waitFor(() => expect(popup.style.top).not.toBe(""));
    const remove = actions.querySelectorAll<WtButton>("wt-button")[2];
    await remove.updateComplete;
    expect(remove.getBoundingClientRect().top).toBeGreaterThan(
      scroller.getBoundingClientRect().bottom,
    );
    await userEvent.click(remove);
    expect(action).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
  });
});

it("delegates host focus and paints the keyboard focus ring from tokens", async () => {
  const { el, host, trigger } = await mountActions();
  host.style.setProperty("--wt-focus-ring", "3px solid rgb(1, 2, 3)");
  host.style.setProperty("--wt-focus-offset", "5px");
  await userEvent.keyboard("{Tab}");
  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(trigger);
  expect(getComputedStyle(trigger).outlineColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(trigger).outlineWidth).toBe("3px");
  expect(getComputedStyle(trigger).outlineOffset).toBe("5px");
});

it("meets the tap target and uses the theme tokens", async () => {
  const { host, trigger, popup } = await mountActions();
  host.style.setProperty("--wt-color-text", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-surface", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-tap-min", "52px");
  expect(trigger.getBoundingClientRect().width).toBeGreaterThanOrEqual(52);
  expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  expect(getComputedStyle(trigger).color).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(popup).backgroundColor).toBe("rgb(4, 5, 6)");
});

it("does not close for disabled actions or already handled Escape", async () => {
  const { el, trigger, popup } = await mountActions();
  const action = document.createElement("a");
  action.href = "#";
  action.textContent = "Unavailable action";
  action.setAttribute("aria-disabled", "true");
  el.append(action);
  await userEvent.click(trigger);
  action.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  expect(popup.matches(":popover-open")).toBe(true);
  action.removeAttribute("aria-disabled");
  action.setAttribute("disabled", "");
  action.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  expect(popup.matches(":popover-open")).toBe(true);
  const handled = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  handled.preventDefault();
  action.dispatchEvent(handled);
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.click(trigger);
  trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(popup.matches(":popover-open")).toBe(false);
});

describe("an action judged before its own click listeners run", () => {
  it("closes when the action disables itself in its own click handler", async () => {
    const { edit, popup } = await mountActions();
    edit.addEventListener("click", () => edit.setAttribute("disabled", ""));
    popup.showPopover();
    edit.click();
    expect(edit.hasAttribute("disabled")).toBe(true);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("closes under a real pointer click when the handler disables the action through a later update", async () => {
    const { edit, trigger, popup } = await mountActions();
    edit.addEventListener("click", () => queueMicrotask(() => (edit.disabled = true)));
    await userEvent.click(trigger);
    await userEvent.click(edit);
    expect(edit.disabled).toBe(true);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("stays open when the action was disabled before the click, even if its handler enables it", async () => {
    const { el, popup } = await mountActions();
    const action = document.createElement("a");
    action.href = "#";
    action.textContent = "Unavailable action";
    action.setAttribute("aria-disabled", "true");
    action.addEventListener("click", (event) => {
      event.preventDefault();
      action.removeAttribute("aria-disabled");
    });
    el.append(action);
    popup.showPopover();
    action.click();
    expect(action.hasAttribute("aria-disabled")).toBe(false);
    expect(popup.matches(":popover-open")).toBe(true);
  });

  it("stays open for a data-keep-open action that disables itself in its own click handler", async () => {
    const { edit, popup } = await mountActions();
    edit.setAttribute("data-keep-open", "");
    edit.addEventListener("click", () => edit.setAttribute("disabled", ""));
    popup.showPopover();
    edit.click();
    expect(popup.matches(":popover-open")).toBe(true);
  });
});

test("puts a badge-slotted element inside the trigger button", async () => {
  const el = (await mount(
    '<wt-row-actions label="Alerts"><span slot="badge">3</span><wt-button>See all</wt-button></wt-row-actions>',
  )) as WtRowActions;
  const slot = el.shadowRoot!.querySelector<HTMLSlotElement>("button slot[name=badge]")!;
  expect(slot.assignedElements().map((e) => e.textContent)).toEqual(["3"]);
});

test("show() opens the popup under its trigger and hide() closes it", async () => {
  const el = (await mount(
    '<wt-row-actions label="Alerts" align="end"><wt-button>See all</wt-button></wt-row-actions>',
  )) as WtRowActions;
  // Room on both sides, so the trailing-edge alignment is observed rather than clamped.
  el.style.marginInlineStart = "300px";
  const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  el.show();
  expect(popup.matches(":popover-open")).toBe(true);
  // Only a popup measured while open has a width to subtract from the trigger's right edge.
  const anchor = el.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  const bounds = popup.getBoundingClientRect();
  expect(bounds.top).toBeCloseTo(anchor.bottom + 4, 0);
  expect(bounds.right).toBeCloseTo(anchor.right, 0);
  el.hide();
  expect(popup.matches(":popover-open")).toBe(false);
});

test("reposition() places an open popup under its moved trigger, and leaves a closed one alone", async () => {
  const { el, trigger, popup } = await mountActions();
  el.show();
  const openedTop = popup.getBoundingClientRect().top;
  expect(openedTop).toBeCloseTo(trigger.getBoundingClientRect().bottom + 4, 0);
  el.style.marginBlockStart = "40px";
  el.reposition();
  expect(popup.getBoundingClientRect().top).toBeCloseTo(openedTop + 40, 0);
  expect(popup.getBoundingClientRect().top).toBeCloseTo(
    trigger.getBoundingClientRect().bottom + 4,
    0,
  );
  el.hide();
  const closedTop = popup.style.top;
  el.style.marginBlockStart = "80px";
  el.reposition();
  expect(popup.matches(":popover-open")).toBe(false);
  expect(popup.style.top).toBe(closedTop);
});

test("show(), hide() and reposition() do nothing before the first render", () => {
  const el = document.createElement("wt-row-actions");
  expect(() => el.show()).not.toThrow();
  expect(() => el.hide()).not.toThrow();
  expect(() => el.reposition()).not.toThrow();
});

test("show() does nothing once the menu has been removed from the page", async () => {
  const el = (await mount(
    '<wt-row-actions label="Alerts"><wt-button>See all</wt-button></wt-row-actions>',
  )) as WtRowActions;
  const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  el.remove();
  expect(() => el.show()).not.toThrow();
  expect(popup.matches(":popover-open")).toBe(false);
  expect(() => el.hide()).not.toThrow();
});

test("a consumer can size the popup through its part", async () => {
  const style = document.createElement("style");
  style.textContent = "wt-row-actions.wide::part(popup) { width: 300px; }";
  document.head.append(style);
  try {
    const el = (await mount(
      '<wt-row-actions class="wide" label="Alerts"><wt-button>See all</wt-button></wt-row-actions>',
    )) as WtRowActions;
    el.show();
    expect(
      el.shadowRoot!.querySelector<HTMLElement>("[popover]")!.getBoundingClientRect().width,
    ).toBe(300);
  } finally {
    style.remove();
  }
});

test("pins the badge to the trigger's top trailing corner", async () => {
  const el = (await mount(
    '<wt-row-actions label="Alerts"><span slot="badge">3</span></wt-row-actions>',
  )) as WtRowActions;
  const trigger = el.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  const badge = el.querySelector("span")!.getBoundingClientRect();
  expect(badge.top).toBeCloseTo(trigger.top, 0);
  expect(badge.right).toBeCloseTo(trigger.right, 0);
});

test("a menu given no label ships an unnamed button, and opens from its trailing edge", async () => {
  // Not a virtue: an unlabelled menu's button has no accessible name, and no axe test scans this
  // state. This pins only that no invented English fills the gap.
  const el = (await mount("<wt-row-actions></wt-row-actions>")) as WtRowActions;
  expect(el.shadowRoot!.querySelector("button")!.getAttribute("aria-label")).toBe("");
  expect(el.align).toBe("end");
});

test("show() on a menu just added to the page, before it has rendered, opens nothing", async () => {
  const el = document.createElement("wt-row-actions");
  document.body.append(el);
  try {
    // Connected, so the shadow root exists, but the first render has not run and there is no
    // popup element to open yet.
    expect(() => el.show()).not.toThrow();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<HTMLElement>("[popover]")!.matches(":popover-open")).toBe(
      false,
    );
  } finally {
    el.remove();
  }
});

test("keeps a wide menu panel above its floor, which it would otherwise run over", async () => {
  await page.viewport(1280, 800);
  try {
    const rows = Array.from({ length: 7 }, (_, index) => `<button>Action ${index + 1}</button>`);
    const floor = document.createElement("div");
    floor.style.cssText = "position: fixed; inset: auto 0 0 auto; width: 400px; height: 80px";
    document.body.append(floor);
    for (const floored of [false, true]) {
      const el = (await mount(
        `<wt-row-actions label="Sirloin" bottom-sheet align="end" style="position: fixed; right: 30px; top: 338px">${rows.join("")}</wt-row-actions>`,
      )) as WtRowActions;
      if (floored) el.floor = floor;
      el.show();
      await afterInitialPlacement();
      const box = actionSheetPart(el.shadowRoot).getBoundingClientRect();
      if (floored) expect(box.bottom).toBeLessThanOrEqual(712.5);
      else expect(box.bottom).toBeGreaterThan(720);
      el.hide();
      el.remove();
    }
    floor.remove();
  } finally {
    await page.viewport(1280, 900);
  }
});

async function openMenuAt(position: Record<string, string>) {
  const { el, trigger, popup } = await mountActions();
  for (const [name, value] of Object.entries(position)) el.style.setProperty(name, value);
  el.show();
  return { popup: popup.getBoundingClientRect(), trigger: trigger.getBoundingClientRect() };
}

test("a menu at the right edge of the screen holds its popup exactly 8px inside that edge", async () => {
  const edge = await openMenuAt({
    position: "fixed",
    "inset-inline-end": "0",
    "inset-block-start": "0",
  });
  expect(edge.popup.right).toBeCloseTo(innerWidth - 8, 0);

  // A menu with room on every side: a popup that merely wrapped narrower at the edge could satisfy
  // the margin above without having been moved at all.
  const roomy = await openMenuAt({
    position: "fixed",
    "inset-inline-start": "40%",
    "inset-block-start": "40%",
  });
  expect(edge.popup.width).toBeCloseTo(roomy.popup.width, 0);
});

test("a menu at the bottom of the screen opens its popup directly above its trigger", async () => {
  const edge = await openMenuAt({
    position: "fixed",
    "inset-inline-start": "40%",
    "inset-block-end": "0",
  });
  expect(edge.popup.bottom).toBeCloseTo(edge.trigger.top - 4, 0);
  expect(edge.popup.top).toBeGreaterThanOrEqual(8 - 0.5);
});

test.each([false, true])(
  "on a phone, a menu on one of the last rows opens above its trigger, never over it (opens-below %s)",
  async (opensBelow) => {
    await page.viewport(390, 844);
    try {
      const { el, trigger, popup } = await mountActions();
      el.opensBelow = opensBelow;
      el.style.setProperty("position", "fixed");
      el.style.setProperty("inset-inline-end", "16px");
      el.style.setProperty("inset-block-start", "790px");
      for (const label of ["Duplicate", "Move"]) {
        const action = document.createElement("wt-button");
        action.textContent = label;
        el.append(action);
        await action.updateComplete;
      }
      await el.updateComplete;
      await userEvent.click(trigger);

      const box = popup.getBoundingClientRect();
      const anchor = trigger.getBoundingClientRect();
      expect(box.bottom).toBeLessThanOrEqual(anchor.top + 0.5);
      expect(box.top).toBeGreaterThanOrEqual(8 - 0.5);
      expect(popup.scrollHeight).toBeLessThanOrEqual(popup.clientHeight);
      expect(
        el.shadowRoot!.elementFromPoint(
          anchor.left + anchor.width / 2,
          anchor.top + anchor.height / 2,
        ),
      ).toSatisfy((hit: Element) => trigger.contains(hit));
    } finally {
      await page.viewport(1280, 900);
    }
  },
);

describe("opens-below", () => {
  async function longMenu(count: number) {
    const { el, trigger, popup } = await mountActions();
    el.style.setProperty("position", "fixed");
    el.style.setProperty("inset-inline-start", "40%");
    el.style.setProperty("inset-block-start", "48px");
    const picked: string[] = [];
    const actions = Array.from({ length: count }, (_, index) => {
      const action = document.createElement("wt-button");
      action.textContent = `Action ${index + 1}`;
      action.addEventListener("click", () => picked.push(action.textContent!));
      return action;
    });
    el.append(...actions);
    await Promise.all(actions.map((action) => action.updateComplete));
    return { el, trigger, popup, actions, picked };
  }

  it("docks a long menu above the keyboard and restores the anchor when undocked", async () => {
    await page.viewport(480, 360);
    const resizeErrors: string[] = [];
    const onError = (event: ErrorEvent) => {
      if (event.message.includes("ResizeObserver")) resizeErrors.push(event.message);
    };
    window.addEventListener("error", onError);
    try {
      const { el, trigger, popup, actions, picked } = await longMenu(15);
      el.opensBelow = true;
      el.style.setProperty("--wt-keyboard-inset", "36px");
      el.style.setProperty("--wt-keyboard-top", "24px");
      el.style.setProperty("--wt-color-veil", "rgb(9, 10, 11)");
      expect(getComputedStyle(popup, "::before").content).toBe("none");
      el.style.setProperty("--wt-color-surface", "rgb(12, 13, 14)");
      await el.updateComplete;
      await userEvent.click(trigger);
      el.setAttribute("bottom-sheet", "");
      await el.updateComplete;
      const sheet = actionSheetPart(popup);
      await vi.waitFor(() => {
        const box = sheet.getBoundingClientRect();
        expect(popup.getBoundingClientRect().height).toBe(innerHeight);
        expect(box.left).toBe(0);
        expect(box.right).toBe(innerWidth);
        expect(box.bottom).toBeCloseTo(innerHeight - 36, 0);
        expect(box.top).toBeGreaterThanOrEqual(24 + trigger.getBoundingClientRect().height);
      });
      expect(getComputedStyle(sheet).backgroundColor).toBe("rgb(12, 13, 14)");
      expect(getComputedStyle(popup, "::before").backgroundColor).toBe("rgb(9, 10, 11)");
      const rows = actionSheetPart(popup, "rows");
      expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
      el.style.setProperty("--wt-menu-sheet-bottom-offset", "36px");
      await vi.waitFor(() => {
        expect(sheet.getBoundingClientRect().bottom).toBeCloseTo(innerHeight - 72, 0);
      });
      await userEvent.click(actions.at(-1)!);
      expect(picked).toEqual(["Action 15"]);

      await userEvent.click(trigger);
      el.removeAttribute("bottom-sheet");
      await vi.waitFor(() => {
        expect(popup.getBoundingClientRect().left).toBeGreaterThan(0);
        expect(popup.getBoundingClientRect().top).toBeCloseTo(
          trigger.getBoundingClientRect().bottom + 4,
          0,
        );
      });
      expect(resizeErrors).toEqual([]);
    } finally {
      window.removeEventListener("error", onError);
      await page.viewport(1280, 900);
    }
  });

  it("dismisses a bottom sheet without tapping the covered control", async () => {
    const el = await mount(
      '<wt-row-actions label="Actions" bottom-sheet><button>Edit</button></wt-row-actions>',
    );
    const outside = document.createElement("button");
    outside.textContent = "Other action";
    outside.style.cssText = "position: fixed; top: 0; right: 0;";
    const otherAction = vi.fn();
    outside.addEventListener("click", otherAction);
    host.append(outside);
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const trigger = el.shadowRoot!.querySelector("button")!;
    await userEvent.click(trigger);
    expect(popup.matches(":popover-open")).toBe(true);
    el.querySelector("button")!.focus();
    await userEvent.click(outside, { force: true });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(otherAction).not.toHaveBeenCalled();
    expect(el.shadowRoot!.activeElement).toBe(trigger);
  });

  it("a menu taller than the room under its trigger opens under it, fits the window and scrolls its last action into reach", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup, actions, picked } = await longMenu(15);
      el.opensBelow = true;
      await el.updateComplete;
      await userEvent.click(trigger);

      const box = popup.getBoundingClientRect();
      const anchor = trigger.getBoundingClientRect();
      expect(box.top).toBeCloseTo(anchor.bottom + 4, 0);
      // Rounded down to cut through an action's middle: less than one action's pitch above the edge.
      const pitch =
        actions[1]!.getBoundingClientRect().top - actions[0]!.getBoundingClientRect().top;
      expect(box.bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
      expect(box.bottom).toBeGreaterThan(innerHeight - 8 - pitch);
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
      const last = actions.at(-1)!;
      await userEvent.click(last);
      expect(picked).toEqual(["Action 15"]);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it.each(["above", "below", "sheet"] as const)(
    "repositions an open %s menu on resize and keeps its focused last action in view without observer loops",
    async (placement) => {
      const errors: string[] = [];
      const onError = (event: ErrorEvent) => errors.push(event.message);
      window.addEventListener("error", onError);
      await page.viewport(900, 800);
      try {
        const { el, trigger, popup, actions } = await longMenu(15);
        el.opensBelow = placement === "below";
        el.bottomSheet = placement === "sheet";
        const menu = document.createElement("div");
        menu.setAttribute("role", "menu");
        for (const action of actions) action.setAttribute("role", "menuitem");
        menu.append(...actions);
        el.append(menu);
        el.style.insetInlineStart = "auto";
        el.style.right = "8px";
        await el.updateComplete;
        await userEvent.click(trigger);
        const last = actions.at(-1)!;
        last.focus();
        await page.viewport(390, 400);
        await vi.waitFor(() => {
          const box = popup.getBoundingClientRect();
          const inset = el.bottomSheet ? 0 : 8;
          expect(box.right).toBeLessThanOrEqual(innerWidth - inset + 0.5);
          expect(box.bottom).toBeLessThanOrEqual(innerHeight - inset + 0.5);
          if (el.opensBelow)
            expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 4, 0);
          const rows = el.bottomSheet ? actionSheetPart(popup, "rows") : popup;
          expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            rows.getBoundingClientRect().bottom + 0.5,
          );
        });
        expect(last.shadowRoot!.activeElement).toBe(last.shadowRoot!.querySelector("button"));
        const scroll = vi.spyOn(last, "scrollIntoView");
        window.dispatchEvent(new Event("resize"));
        expect(scroll).toHaveBeenCalledTimes(1);
        expect(errors.filter((message) => message.includes("ResizeObserver"))).toEqual([]);
      } finally {
        window.removeEventListener("error", onError);
        await page.viewport(1280, 900);
      }
    },
  );

  it("positions the drawn height when a host caps its scrolling menu below the trigger", async () => {
    await page.viewport(390, 400);
    try {
      const { el, trigger, popup } = await longMenu(15);
      const style = document.createElement("style");
      style.textContent = `wt-row-actions::part(popup) { max-height: calc(100vh - ${trigger.getBoundingClientRect().bottom + 12}px); overflow-y: auto; }`;
      host.append(style);
      el.show();
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
      expect(popup.getBoundingClientRect().top).toBeCloseTo(
        trigger.getBoundingClientRect().bottom + 4,
        0,
      );
      expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("removes its window resize listener on close and removal, and installs a fresh one on reopen", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    try {
      const { el, popup } = await longMenu(3);
      el.show();
      const listener = add.mock.calls.find(([type]) => type === "resize")![1];
      el.hide();
      await vi.waitFor(() => expect(remove).toHaveBeenCalledWith("resize", listener));
      el.show();
      expect(popup.matches(":popover-open")).toBe(true);
      remove.mockClear();
      el.remove();
      expect(remove).toHaveBeenCalledWith("resize", listener);
    } finally {
      add.mockRestore();
      remove.mockRestore();
    }
  });

  it("does not open over its own trigger, so a second tap there reaches the trigger, not an action", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup } = await longMenu(15);
      el.opensBelow = true;
      await el.updateComplete;
      el.show();
      const anchor = trigger.getBoundingClientRect();
      const hit = document.elementFromPoint(
        anchor.left + anchor.width / 2,
        anchor.top + anchor.height / 2,
      );
      expect(hit).toBe(el);
      expect(popup.getBoundingClientRect().top).toBeGreaterThanOrEqual(anchor.bottom - 0.5);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("without it, the same menu opens directly above its trigger, never over it", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup } = await longMenu(5);
      el.style.setProperty("inset-block-start", "200px");
      el.show();
      const box = popup.getBoundingClientRect();
      const anchor = trigger.getBoundingClientRect();
      // Taller than either side's room, it takes the roomier side, above, capped to it.
      expect(box.bottom).toBeCloseTo(anchor.top - 4, 0);
      expect(box.top).toBeCloseTo(8, 0);
      expect(popup.style.maxHeight).toBe(`${anchor.top - 12}px`);
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
      el.hide();

      // At the same trigger, the room under it shows more than one action and a half.
      el.opensBelow = true;
      await el.updateComplete;
      el.show();
      expect(popup.getBoundingClientRect().top).toBeCloseTo(
        trigger.getBoundingClientRect().bottom + 4,
        0,
      );
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("leaves a menu that fits under its trigger at its own height", async () => {
    const { el, trigger, popup } = await longMenu(2);
    el.show();
    const natural = popup.getBoundingClientRect().height;
    el.hide();
    el.opensBelow = true;
    await el.updateComplete;
    el.show();
    const box = popup.getBoundingClientRect();
    expect(box.height).toBeCloseTo(natural, 0);
    expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 4, 0);
  });

  it("a list whose last action already ends inside the room is not cut short", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup, edit, remove } = await mountActions();
      el.style.setProperty("position", "fixed");
      el.style.setProperty("inset-block-start", "8px");
      el.opensBelow = true;
      await el.updateComplete;
      el.show();
      const natural = popup.getBoundingClientRect().height;
      el.hide();
      const height = trigger.getBoundingClientRect().height;
      el.style.setProperty("inset-block-start", `${innerHeight - 12 - natural + 1 - height}px`);
      el.show();

      expect(popup.getBoundingClientRect().top).toBeCloseTo(
        trigger.getBoundingClientRect().bottom + 4,
        0,
      );
      const cut = cutOf(popup);
      for (const action of [edit, remove]) {
        expect(action.getBoundingClientRect().bottom).toBeLessThanOrEqual(cut + 0.5);
      }
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("a list taller than the room on either side opens on the roomier side, capped to it, and scrolls", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup, actions, picked } = await longMenu(15);
      el.opensBelow = true;
      await el.updateComplete;
      el.style.setProperty("inset-block-start", "350px");
      el.show();
      const box = popup.getBoundingClientRect();
      expect(box.top).toBeCloseTo(8, 0);
      expect(box.bottom).toBeCloseTo(trigger.getBoundingClientRect().top - 4, 0);
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
      await userEvent.click(actions.at(-1)!);
      expect(picked).toEqual(["Action 15"]);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("a list of no actions it can find still opens under its trigger, capped to the room", async () => {
    await page.viewport(600, 400);
    try {
      const el = (await mount("<wt-row-actions opens-below></wt-row-actions>")) as WtRowActions;
      el.style.setProperty("position", "fixed");
      el.style.setProperty("inset-block-start", "48px");
      const rows = Array.from({ length: 15 }, (_, index) => {
        const row = document.createElement("div");
        row.textContent = `Row ${index + 1}`;
        row.style.setProperty("padding-block", "var(--wt-space-3)");
        return row;
      });
      el.append(...rows);
      await el.updateComplete;
      el.show();

      const trigger = el.shadowRoot!.querySelector("button")!;
      const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      const box = popup.getBoundingClientRect();
      expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 4, 0);
      expect(box.bottom).toBeCloseTo(innerHeight - 8, 0);
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  /** The popup's visible bottom edge: where its scrolling area stops showing content. */
  const cutOf = (popup: HTMLElement) =>
    popup.getBoundingClientRect().top + popup.clientTop + popup.clientHeight;

  it("a list cut short is cut through the middle of an action, so the half that shows says there is more", async () => {
    await page.viewport(600, 400);
    try {
      const { el, popup } = await longMenu(15);
      const actions = [...el.querySelectorAll("wt-button")];
      el.opensBelow = true;
      await el.updateComplete;
      for (let top = 40; top <= 130; top += 7) {
        el.style.setProperty("inset-block-start", `${top}px`);
        el.show();
        const cut = cutOf(popup);
        const middles = actions.map((action) => {
          const box = action.getBoundingClientRect();
          return box.top + box.height / 2;
        });
        expect(
          Math.min(...middles.map((middle) => Math.abs(middle - cut))),
          `trigger top ${top}px`,
        ).toBeLessThanOrEqual(1);
        expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
        el.hide();
      }
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("actions inside a slotted group are cut through the middle too", async () => {
    await page.viewport(600, 400);
    try {
      const el = (await mount("<wt-row-actions opens-below></wt-row-actions>")) as WtRowActions;
      el.style.setProperty("position", "fixed");
      el.style.setProperty("inset-block-start", "48px");
      const group = document.createElement("div");
      group.setAttribute("role", "group");
      group.style.setProperty("display", "grid");
      const actions = Array.from({ length: 15 }, (_, index) => {
        const action = document.createElement("wt-button");
        action.textContent = `Action ${index + 1}`;
        return action;
      });
      group.append(...actions);
      el.append(group);
      await Promise.all(actions.map((action) => action.updateComplete));
      el.show();

      const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      const cut = cutOf(popup);
      const middles = actions.map((action) => {
        const box = action.getBoundingClientRect();
        return box.top + box.height / 2;
      });
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
      expect(Math.min(...middles.map((middle) => Math.abs(middle - cut)))).toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  /** How far under its top a popup must reach to show one whole action and half of the next. */
  async function roomForOneAndAHalf(el: WtRowActions, popup: HTMLElement) {
    el.style.setProperty("inset-block-start", "8px");
    el.show();
    const second = el.querySelectorAll("wt-button")[1]!.getBoundingClientRect();
    const need = second.top + second.height / 2 - popup.getBoundingClientRect().top;
    el.hide();
    return need;
  }

  it.each([
    ["one whole action and half the next fits", 2, true],
    ["less than that", -2, false],
  ])(
    "with room under the trigger for %s, it opens there or directly above it",
    async (_name, spare, opensUnder) => {
      await page.viewport(600, 400);
      try {
        const { el, trigger, popup } = await longMenu(5);
        el.opensBelow = true;
        await el.updateComplete;
        const need = await roomForOneAndAHalf(el, popup);
        const height = trigger.getBoundingClientRect().height;
        el.style.setProperty("inset-block-start", `${innerHeight - 12 - need - spare - height}px`);
        el.show();

        const box = popup.getBoundingClientRect();
        const anchor = trigger.getBoundingClientRect();
        if (opensUnder) {
          expect(box.top).toBeCloseTo(anchor.bottom + 4, 0);
          expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
        } else {
          expect(box.bottom).toBeCloseTo(anchor.top - 4, 0);
          expect(box.top).toBeCloseTo(8, 0);
          expect(popup.style.maxHeight).toBe(`${anchor.top - 12}px`);
        }
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it("hidden actions do not count toward the one action and a half the room must show", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup } = await longMenu(5);
      el.opensBelow = true;
      await el.updateComplete;
      const need = await roomForOneAndAHalf(el, popup);
      const height = trigger.getBoundingClientRect().height;
      el.style.setProperty("inset-block-start", `${innerHeight - 12 - need + 2 - height}px`);
      const hidden = Array.from({ length: 3 }, () => {
        const action = document.createElement("wt-button");
        action.hidden = true;
        return action;
      });
      el.prepend(...hidden);
      el.show();

      const anchor = trigger.getBoundingClientRect();
      expect(popup.getBoundingClientRect().bottom).toBeCloseTo(anchor.top - 4, 0);
      expect(popup.style.maxHeight).toBe(`${anchor.top - 12}px`);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("a trigger at the window's bottom edge opens the list directly above it, whole", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup } = await longMenu(4);
      el.opensBelow = true;
      await el.updateComplete;
      el.style.setProperty("inset-block-start", "350px");
      el.show();
      const box = popup.getBoundingClientRect();
      expect(box.bottom).toBeCloseTo(trigger.getBoundingClientRect().top - 4, 0);
      expect(box.top).toBeGreaterThanOrEqual(8 - 0.5);
      expect(popup.scrollHeight).toBeLessThanOrEqual(popup.clientHeight);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("turned off, the next open drops the height it capped", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup } = await longMenu(15);
      el.opensBelow = true;
      await el.updateComplete;
      el.show();
      const cut = popup.style.maxHeight;
      expect(cut).not.toBe("");
      el.hide();
      el.opensBelow = false;
      await el.updateComplete;
      el.show();
      // Too tall for either side, it still caps to the whole room under the trigger, not the cut.
      const room = `${innerHeight - 12 - trigger.getBoundingClientRect().bottom}px`;
      expect(popup.style.maxHeight).toBe(room);
      expect(room).not.toBe(cut);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

describe("fit-trigger and the anchor gap", () => {
  async function sizedTrigger(width: number, action: string, attributes = "fit-trigger") {
    const el = (await mount(`<wt-row-actions label="Menu" ${attributes}>
        <span slot="trigger" style="display: inline-block; width: ${width}px">Bar menu</span>
        <button>${action}</button>
      </wt-row-actions>`)) as WtRowActions;
    const trigger = el.shadowRoot!.querySelector("button")!;
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const span = el.querySelector<HTMLElement>("[slot=trigger]")!;
    return { el, trigger, popup, span };
  }

  it.each([
    { case: "content narrower than a wide trigger", width: 400, action: "Bar" },
    {
      case: "content wider than the trigger",
      width: 220,
      action: "A very long menu name that runs well past the box it opens from",
    },
    { case: "a trigger narrower than the usual minimum", width: 60, action: "Bar", set: true },
  ])("is exactly its trigger's width for $case", async ({ width, action, set }) => {
    await page.viewport(900, 800);
    try {
      const { el, trigger, popup } = await sizedTrigger(width, action, set ? "" : "fit-trigger");
      if (set) {
        // Set as a property, so only the reflected attribute can lift the usual minimum width.
        el.fitTrigger = true;
        await el.updateComplete;
      }
      el.show();
      expect(popup.getBoundingClientRect().width).toBeCloseTo(
        trigger.getBoundingClientRect().width,
        1,
      );
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("keeps its trigger's width after the window resizes and the trigger narrows", async () => {
    await page.viewport(900, 800);
    try {
      const { el, trigger, popup, span } = await sizedTrigger(400, "Bar");
      el.show();
      span.style.width = "150px";
      await page.viewport(600, 800);
      await vi.waitFor(() =>
        expect(popup.getBoundingClientRect().width).toBeCloseTo(
          trigger.getBoundingClientRect().width,
          1,
        ),
      );
      expect(trigger.getBoundingClientRect().width).toBeLessThan(200);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("without it, or once it is turned off, the popup keeps its own max-content width", async () => {
    const { el, trigger, popup } = await sizedTrigger(400, "Bar");
    el.show();
    el.hide();
    el.fitTrigger = false;
    await el.updateComplete;
    el.show();
    expect(popup.style.width).toBe("");
    expect(getComputedStyle(popup).width).not.toBe(`${trigger.getBoundingClientRect().width}px`);
    expect(popup.getBoundingClientRect().width).toBeLessThan(trigger.getBoundingClientRect().width);
  });

  it.each([false, true])(
    "the gap reads --wt-space-1 under the trigger (opens-below=%s)",
    async (opensBelow) => {
      const { el, trigger, popup } = await sizedTrigger(200, "Bar", "");
      el.opensBelow = opensBelow;
      el.style.setProperty("--wt-space-1", "8px");
      await el.updateComplete;
      el.show();
      expect(popup.getBoundingClientRect().top).toBeCloseTo(
        trigger.getBoundingClientRect().bottom + 8,
        1,
      );
    },
  );

  it("the gap reads --wt-space-1 above the trigger", async () => {
    await page.viewport(600, 400);
    try {
      const { el, trigger, popup } = await sizedTrigger(200, "Bar", "");
      el.style.setProperty("position", "fixed");
      el.style.setProperty("inset-block-end", "8px");
      el.style.setProperty("--wt-space-1", "8px");
      el.show();
      expect(popup.getBoundingClientRect().bottom).toBeCloseTo(
        trigger.getBoundingClientRect().top - 8,
        1,
      );
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("reserves the gap even if the list would fit without it", async () => {
    await page.viewport(600, 400);
    try {
      const el = (await mount(`<wt-row-actions label="Menu" opens-below>
          ${Array.from({ length: 5 }, (_, index) => `<button>Action ${index + 1}</button>`).join("")}
        </wt-row-actions>`)) as WtRowActions;
      const trigger = el.shadowRoot!.querySelector("button")!;
      const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      el.style.setProperty("position", "fixed");
      el.style.setProperty("inset-block-start", "8px");
      el.show();
      const natural = popup.getBoundingClientRect().height;
      el.hide();
      const height = trigger.getBoundingClientRect().height;
      el.style.setProperty("inset-block-start", `${innerHeight - 12 - natural - height}px`);
      el.show();
      expect(popup.scrollHeight).toBeLessThanOrEqual(popup.clientHeight);
      el.hide();
      el.style.setProperty("inset-block-start", `${innerHeight - 8 - natural - height}px`);
      el.show();
      expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
      expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

describe("starts-at-top and stays-below", () => {
  const choices = Array.from(
    { length: 6 },
    (_, index) =>
      `<button role="menuitemradio" aria-checked="${index === 5}" style="display: block; block-size: 44px">Choice ${index + 1}</button>`,
  ).join("");
  async function headedMenu(attributes: string, top: string) {
    const el = (await mount(`<wt-row-actions label="Menus" opens-below ${attributes}>
        <div><p style="margin: 0; block-size: 80px">What the choices are for</p>
        <div role="menu">${choices}</div></div>
      </wt-row-actions>`)) as WtRowActions;
    el.style.setProperty("position", "fixed");
    el.style.setProperty("inset-block-start", top);
    await el.updateComplete;
    const trigger = el.shadowRoot!.querySelector("button")!;
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    return { el, trigger, popup, checked: el.querySelectorAll("button")[5]! };
  }

  it.each([false, true])(
    "opens a scrolling menu at its top only with starts-at-top, focus on its checked choice either way (starts-at-top=%s)",
    async (startsAtTop) => {
      await page.viewport(600, 300);
      try {
        const { trigger, popup, checked } = await headedMenu(
          startsAtTop ? "starts-at-top" : "",
          "8px",
        );
        await userEvent.click(trigger);
        expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
        expect(document.activeElement).toBe(checked);
        await new Promise((done) => requestAnimationFrame(() => done(null)));
        if (startsAtTop) expect(popup.scrollTop).toBe(0);
        else expect(popup.scrollTop).toBeGreaterThan(0);
        // An arrow key still brings the choice it moves to into view.
        await userEvent.keyboard("{ArrowUp}");
        const moved = checked.previousElementSibling!.getBoundingClientRect();
        expect(moved.bottom).toBeLessThanOrEqual(popup.getBoundingClientRect().bottom + 0.5);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it.each(["Enter", "a click with no pointer"])(
    "with starts-at-top, opened by %s, scrolls only as far as brings its checked choice into view; show() after opens at the top",
    async (how) => {
      await page.viewport(600, 300);
      try {
        const { el, trigger, popup, checked } = await headedMenu("starts-at-top", "8px");
        trigger.focus();
        if (how === "Enter") await userEvent.keyboard("{Enter}");
        // A script's click carries no pointer, as a key's does; checked before the popup's
        // first size report can place it again.
        else trigger.click();
        expect(document.activeElement).toBe(checked);
        const seen = popup.getBoundingClientRect().top + popup.clientTop;
        expect(checked.getBoundingClientRect().bottom).toBeCloseTo(seen + popup.clientHeight, 0);
        expect(popup.scrollTop).toBeGreaterThan(0);
        await userEvent.keyboard("{Escape}");
        expect(popup.matches(":popover-open")).toBe(false);
        el.show();
        await new Promise((done) => requestAnimationFrame(() => done(null)));
        expect(popup.scrollTop).toBe(0);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it.each([false, true])(
    "with too little room for two choices under it, opens above only without stays-below (stays-below=%s)",
    async (staysBelow) => {
      await page.viewport(600, 400);
      try {
        const { trigger, popup } = await headedMenu(staysBelow ? "stays-below" : "", "300px");
        await userEvent.click(trigger);
        const box = trigger.getBoundingClientRect();
        const seen = popup.getBoundingClientRect();
        if (staysBelow) {
          expect(seen.top).toBeCloseTo(box.bottom + 4, 0);
          expect(seen.bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
        } else expect(seen.bottom).toBeLessThanOrEqual(box.top + 0.5);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );
});

describe("roomShortfall", () => {
  /** Opens the menu with its trigger at `top`, closing it first if it is open. */
  async function openAt(el: WtRowActions, top: number) {
    el.hide();
    el.style.setProperty("inset-block-start", `${top}px`);
    await el.updateComplete;
    el.show();
  }

  it.each([
    [2, "the second choice is whole"],
    [6, "the whole menu shows, unscrolled"],
  ])("with the trigger raised by the shortfall for %i, %s, and with 3 less, not", async (count) => {
    await page.viewport(600, 500);
    try {
      const el = (await mount(`<wt-row-actions label="Menus" stays-below starts-at-top>
            <div><p style="margin: 0; block-size: 80px">What the choices are for</p>
            <div role="menu">${Array.from(
              { length: 6 },
              (_, index) =>
                `<button role="menuitem" style="display: block; block-size: 44px">Choice ${index + 1}</button>`,
            ).join("")}</div></div>
          </wt-row-actions>`)) as WtRowActions;
      el.style.setProperty("position", "fixed");
      await openAt(el, 300);
      const short = el.roomShortfall(count);
      expect(short).toBeGreaterThan(3);
      const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      const shows = () => {
        if (count === 6) return popup.scrollHeight <= popup.clientHeight;
        const seen = popup.getBoundingClientRect().top + popup.clientTop + popup.clientHeight;
        return el.querySelectorAll("button")[1]!.getBoundingClientRect().bottom <= seen + 0.5;
      };
      expect(shows()).toBe(false);
      await openAt(el, 300 - short);
      expect(el.roomShortfall(count)).toBeCloseTo(0, 1);
      expect(shows()).toBe(true);
      await openAt(el, 300 - short + 3);
      expect(shows()).toBe(false);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

test("roomShortfall measures a fit-trigger popup at its trigger's width from its first opening", async () => {
  const el = (await mount(`<wt-row-actions label="Menus" stays-below fit-trigger
      style="position: fixed; inset-block-start: 100px; inset-inline-start: 8px">
      <div role="menu">${Array.from(
        { length: 3 },
        (_, index) =>
          `<button role="menuitem">Choice ${index + 1}, whose words wrap at the trigger's width</button>`,
      ).join("")}</div>
    </wt-row-actions>`)) as WtRowActions;
  const second = el.querySelectorAll("button")[1]!;
  let first = { short: NaN, height: NaN };
  el.addEventListener(
    "wt-row-actions-toggle",
    () => (first = { short: el.roomShortfall(2), height: second.offsetHeight }),
    { once: true },
  );
  el.show();
  const lines = document.createRange();
  lines.selectNodeContents(second);
  expect(lines.getClientRects().length, "the choice wraps").toBeGreaterThan(1);
  expect(first.height).toBe(second.offsetHeight);
  expect(first.short).toBeCloseTo(el.roomShortfall(2), 1);
});

test("Escape that closes the menu goes no further, so a dialog around it stays open", async () => {
  const { el, host, popup } = await mountActions();
  el.show();
  const outside = vi.fn();
  host.addEventListener("keydown", outside);
  const escape = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  popup.dispatchEvent(escape);
  expect(popup.matches(":popover-open")).toBe(false);
  expect(escape.defaultPrevented).toBe(true);
  expect(outside).not.toHaveBeenCalled();
});

describe("standard icon trigger", () => {
  it("a reflected disabled setting disables the trigger, stops show() and closes an open popup with a toggle event", async () => {
    const { el, trigger, popup } = await mountActions();
    el.setAttribute("disabled", "");
    await el.updateComplete;
    expect(trigger.disabled).toBe(true);
    el.show();
    expect(popup.matches(":popover-open")).toBe(false);
    (el as WtRowActions).disabled = false;
    await el.updateComplete;
    expect(el.hasAttribute("disabled")).toBe(false);
    el.show();
    expect(popup.matches(":popover-open")).toBe(true);
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
    const toggles: boolean[] = [];
    el.addEventListener("wt-row-actions-toggle", (event) =>
      toggles.push((event as CustomEvent<{ open: boolean }>).detail.open),
    );
    (el as WtRowActions).disabled = true;
    await el.updateComplete;
    expect(popup.matches(":popover-open")).toBe(false);
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
    expect(toggles).toEqual([false]);
  });

  it("renders the configured icon as the empty trigger slot's fallback", async () => {
    const { el, trigger } = await mountActions();
    const slot = el.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="trigger"]')!;
    expect(slot).not.toBeNull();
    expect(slot.assignedElements()).toEqual([]);
    expect(trigger.querySelector("wt-icon")!.getAttribute("name")).toBe("kebab");
  });

  it("exposes only the trigger and popup parts", async () => {
    const { el, trigger, popup } = await mountActions();
    expect([...el.shadowRoot!.querySelectorAll("[part]")]).toEqual([trigger, popup]);
    expect(trigger.getAttribute("part")).toBe("trigger");
    expect(popup.getAttribute("part")).toBe("popup");
  });
});

describe("a link entry", () => {
  async function mountLinkAndButton({ disabled = false } = {}) {
    const el = (await mount(
      `<wt-row-actions label="Actions for Wine">
        <a href="#wine"${disabled ? ' aria-disabled="true"' : ""}>Open Wine</a>
        <wt-button variant="secondary"${disabled ? " disabled" : ""}>Edit</wt-button>
      </wt-row-actions>`,
    )) as WtRowActions;
    const edit = el.querySelector<WtButton>("wt-button")!;
    await edit.updateComplete;
    el.show();
    return { el, link: el.querySelector("a")!, button: edit.shadowRoot!.querySelector("button")! };
  }

  // Not display: the link is a flex box, the button inside wt-button an inline-flex one; the two
  // boxes are compared by size instead.
  const boxProperties = [
    "justifyContent",
    "alignItems",
    "boxSizing",
    "width",
    "minWidth",
    "minHeight",
    "height",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderTopStyle",
    "borderTopColor",
    "borderBottomWidth",
    "borderLeftWidth",
    "borderRightWidth",
    "borderTopLeftRadius",
    "backgroundColor",
    "color",
    "fontFamily",
    "fontSize",
    "fontWeight",
    "lineHeight",
    "textDecorationLine",
  ] as const;

  it("draws the same box as an action button beside it", async () => {
    const { link, button } = await mountLinkAndButton();
    const linkStyle = getComputedStyle(link);
    const buttonStyle = getComputedStyle(button);
    const pick = (style: CSSStyleDeclaration) =>
      Object.fromEntries(boxProperties.map((name) => [name, style[name]]));
    expect(pick(linkStyle)).toEqual(pick(buttonStyle));
    expect(link.getBoundingClientRect().width).toBe(button.getBoundingClientRect().width);
    expect(link.getBoundingClientRect().height).toBe(button.getBoundingClientRect().height);
  });

  it("paints a plain link row and its icon from the list tokens", async () => {
    const { el, link } = await mountLinkAndButton();
    const icon = document.createElement("wt-icon");
    icon.name = "menu-open";
    icon.size = "lg";
    link.prepend(icon);
    await icon.updateComplete;
    host.style.setProperty("--wt-color-text", "rgb(7, 8, 9)");
    host.style.setProperty("--wt-color-text-muted", "rgb(10, 11, 12)");
    host.style.setProperty("--wt-radius-sm", "7px");
    host.style.setProperty("--wt-tap-min", "51px");
    host.style.setProperty("--wt-space-1", "5px");
    host.style.setProperty("--wt-space-3", "13px");
    host.style.setProperty("--wt-font-size-md", "15px");
    host.style.setProperty("--wt-font-size-lg", "21px");
    host.style.setProperty("--wt-font-weight-normal", "500");
    const style = getComputedStyle(link);
    expect(style.borderTopWidth).toBe("0px");
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.color).toBe("rgb(7, 8, 9)");
    expect(style.borderTopLeftRadius).toBe("7px");
    expect(style.minHeight).toBe("51px");
    expect(style.columnGap).toBe("13px");
    expect(style.fontSize).toBe("15px");
    expect(style.fontWeight).toBe("500");
    expect(style.textDecorationLine).toBe("none");
    expect(style.justifyContent).toBe("start");
    const iconStyle = getComputedStyle(icon);
    expect([iconStyle.color, iconStyle.width, iconStyle.height]).toEqual([
      "rgb(10, 11, 12)",
      "21px",
      "21px",
    ]);
    expect(getComputedStyle(el.shadowRoot!.querySelector("[popover]")!).paddingTop).toBe("5px");
  });

  it("shows the token focus ring when reached by keyboard, as the button does", async () => {
    const { el, link, button } = await mountLinkAndButton();
    host.style.setProperty("--wt-color-focus", "rgb(10, 11, 12)");
    el.shadowRoot!.querySelector("button")!.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(link);
    expect(link.matches(":focus-visible")).toBe(true);
    const ring = (style: CSSStyleDeclaration) => [
      style.outlineStyle,
      style.outlineWidth,
      style.outlineColor,
      style.outlineOffset,
    ];
    const linkRing = ring(getComputedStyle(link));
    expect(linkRing).toEqual(["solid", "2px", "rgb(10, 11, 12)", "2px"]);
    await userEvent.tab();
    expect(button.matches(":focus-visible")).toBe(true);
    expect(ring(getComputedStyle(button))).toEqual(linkRing);
  });

  it("gives only the hovered enabled row the neutral fill", async () => {
    const { link, button } = await mountLinkAndButton();
    host.style.setProperty("--wt-color-field-fill", "rgb(20, 21, 22)");
    await userEvent.hover(link);
    expect(getComputedStyle(link).backgroundColor).toBe("rgb(20, 21, 22)");
    await userEvent.hover(button);
    expect(getComputedStyle(button).backgroundColor).toBe("rgb(20, 21, 22)");
    expect(getComputedStyle(link).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("takes a disabled button's look when marked aria-disabled, with no hover fill", async () => {
    const { link, button } = await mountLinkAndButton({ disabled: true });
    host.style.setProperty("--wt-opacity-disabled", "0.31");
    const faded = (style: CSSStyleDeclaration) => [style.opacity, style.cursor];
    expect(faded(getComputedStyle(link))).toEqual(["0.31", "not-allowed"]);
    expect(faded(getComputedStyle(link))).toEqual(faded(getComputedStyle(button)));
    await userEvent.hover(link);
    expect(getComputedStyle(link).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await userEvent.hover(button);
    expect(getComputedStyle(button).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("is still a link: choosing it navigates and closes the menu", async () => {
    const { el, link } = await mountLinkAndButton();
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const before = location.href;
    history.replaceState(null, "", "#start");
    try {
      expect(link.tagName).toBe("A");
      link.click();
      expect(location.hash).toBe("#wine");
      expect(popup.matches(":popover-open")).toBe(false);
    } finally {
      history.replaceState(null, "", before);
    }
  });

  async function clickOutcome(
    link: HTMLAnchorElement,
    activate: () => Promise<void>,
  ): Promise<{ hash: string; defaultPrevented: boolean | undefined }> {
    const before = location.href;
    history.replaceState(null, "", "#start");
    let defaultPrevented: boolean | undefined;
    const record = (event: Event) => (defaultPrevented = event.defaultPrevented);
    link.addEventListener("click", record);
    try {
      await activate();
      return { hash: location.hash, defaultPrevented };
    } finally {
      link.removeEventListener("click", record);
      history.replaceState(null, "", before);
    }
  }

  // Playwright waits for an aria-disabled element to become enabled before clicking it; a person
  // can still press a greyed link.
  it("does not open its page when clicked while marked aria-disabled, and stays open", async () => {
    const { el, link } = await mountLinkAndButton({ disabled: true });
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const outcome = await clickOutcome(link, () => userEvent.click(link, { force: true }));
    expect(outcome).toEqual({ hash: "#start", defaultPrevented: true });
    expect(popup.matches(":popover-open")).toBe(true);
  });

  it("does not open its page on Enter while marked aria-disabled", async () => {
    const { el, link } = await mountLinkAndButton({ disabled: true });
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    link.focus();
    expect(document.activeElement).toBe(link);
    const outcome = await clickOutcome(link, () => userEvent.keyboard("{Enter}"));
    expect(outcome).toEqual({ hash: "#start", defaultPrevented: true });
    expect(popup.matches(":popover-open")).toBe(true);
  });

  it("opens its page on a real click when not disabled", async () => {
    const { el, link } = await mountLinkAndButton();
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const outcome = await clickOutcome(link, () => userEvent.click(link));
    expect(outcome).toEqual({ hash: "#wine", defaultPrevented: false });
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("opens its page once on Space and closes the menu", async () => {
    const { el, link } = await mountLinkAndButton();
    const clicked = vi.fn();
    link.addEventListener("click", clicked);
    link.focus();
    const outcome = await clickOutcome(link, () => userEvent.keyboard(" "));
    expect(outcome).toEqual({ hash: "#wine", defaultPrevented: false });
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  });

  it("opens a wt-button link once on held Space and closes the menu", async () => {
    const el = (await mount(
      '<wt-row-actions label="Account"><wt-button href="#hours">My hours</wt-button></wt-row-actions>',
    )) as WtRowActions;
    const button = el.querySelector("wt-button")!;
    await button.updateComplete;
    const clicked = vi.fn((event: Event) => event.preventDefault());
    button.addEventListener("click", clicked);
    el.show();
    const presses: KeyboardEvent[] = [];
    button.addEventListener("keydown", (event) => presses.push(event));
    button.focus();
    await userEvent.keyboard("{ >2/}");
    expect(presses.map((event) => event.defaultPrevented)).toEqual([true, true]);
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  });

  it("opens its page on Enter when not disabled", async () => {
    const { el, link } = await mountLinkAndButton();
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    link.focus();
    const outcome = await clickOutcome(link, () => userEvent.keyboard("{Enter}"));
    expect(outcome).toEqual({ hash: "#wine", defaultPrevented: false });
    expect(popup.matches(":popover-open")).toBe(false);
  });

  async function newPageOutcome(
    link: HTMLAnchorElement,
    click: { button?: "middle"; modifiers?: ("Shift" | "ControlOrMeta")[] },
    waitMs: number,
  ): Promise<{ opened: string; defaultPrevented: boolean | undefined }> {
    // about:blank, so a page the gesture opens does not load the test page.
    link.setAttribute("href", "about:blank#wine");
    link.setAttribute("data-new-page", "");
    const type = click.button === "middle" ? "auxclick" : "click";
    let defaultPrevented: boolean | undefined;
    const record = (event: Event) => (defaultPrevented = event.defaultPrevented);
    link.addEventListener(type, record);
    try {
      const opened = await commands.clickForNewPage("[data-new-page]", click, waitMs);
      return { opened, defaultPrevented };
    } finally {
      link.removeEventListener(type, record);
    }
  }

  const newPageGestures = [
    { gesture: "a middle-click", click: { button: "middle" as const } },
    { gesture: "a Shift-click", click: { modifiers: ["Shift" as const] } },
    {
      gesture: "a Control-click (Command-click on macOS)",
      click: { modifiers: ["ControlOrMeta" as const] },
    },
  ];

  it.each(newPageGestures)(
    "does not open a new page on $gesture while marked aria-disabled",
    async ({ click }) => {
      const { el, link } = await mountLinkAndButton({ disabled: true });
      const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      expect(await newPageOutcome(link, click, 1000)).toEqual({
        opened: "none",
        defaultPrevented: true,
      });
      expect(popup.matches(":popover-open")).toBe(true);
    },
  );

  it.each(newPageGestures)("opens a new page on $gesture when not disabled", async ({ click }) => {
    const { link } = await mountLinkAndButton();
    expect(await newPageOutcome(link, click, 5000)).toEqual({
      opened: "about:blank#wine",
      defaultPrevented: false,
    });
  });
});

test("reports opening before other views render their queued changes", async () => {
  const { el, popup } = await mountActions();
  const opened = vi.fn();
  el.addEventListener("wt-row-actions-toggle", opened, { once: true });
  el.show();
  expect(popup.matches(":popover-open")).toBe(true);
  expect(opened).toHaveBeenCalledWith(expect.objectContaining({ detail: { open: true } }));
});

test("reinserted after removal while open reports closed and opens normally again", async () => {
  const { el, trigger, popup } = await mountActions();
  const reportedOpened = vi.fn();
  const states: boolean[] = [];
  host.addEventListener("wt-row-actions-toggle", reportedOpened, { once: true });
  el.addEventListener("wt-row-actions-toggle", (event) => {
    states.push((event as CustomEvent<{ open: boolean }>).detail.open);
  });
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  expect(popup.matches(":popover-open")).toBe(true);
  expect(reportedOpened).toHaveBeenCalledOnce();
  expect(reportedOpened.mock.calls[0]![0]).toMatchObject({ bubbles: true, composed: true });
  expect(states).toEqual([true]);

  el.remove();
  expect(states).toEqual([true, false]);
  host.append(el);
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");

  await userEvent.click(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  expect(popup.matches(":popover-open")).toBe(false);
  expect(states).toEqual([true, false, true, false]);
});

test("removal during opening does not let a pending toggle report a closed popup as open", async () => {
  const { el, trigger, popup } = await mountActions();
  const toggled = new Promise<void>((resolve) =>
    popup.addEventListener("toggle", () => resolve(), { once: true }),
  );
  trigger.click();
  expect(popup.matches(":popover-open")).toBe(true);
  el.remove();
  await toggled;

  host.append(el);
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
});

describe("a help badge inside a menu row, and a menu that changes size", () => {
  it("stays open for a click on a data-keep-open element inside a slotted element's shadow root", async () => {
    if (!customElements.get("test-keep-open-row")) {
      customElements.define(
        "test-keep-open-row",
        class extends HTMLElement {
          constructor() {
            super();
            this.attachShadow({ mode: "open" }).innerHTML =
              "<slot></slot><button data-keep-open>?</button>";
          }
        },
      );
    }
    const { el, trigger, popup } = await mountActions();
    const row = document.createElement("test-keep-open-row");
    const help = document.createElement("wt-button");
    help.textContent = "Rename";
    row.append(help);
    el.append(row);
    await help.updateComplete;
    await userEvent.click(trigger);
    expect(popup.matches(":popover-open")).toBe(true);
    await userEvent.click(row.shadowRoot!.querySelector("button")!);
    expect(popup.matches(":popover-open")).toBe(true);
    await userEvent.click(help);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("a data-keep-open element outside the menu does not keep it open", async () => {
    const { host, trigger, edit, popup } = await mountActions();
    host.setAttribute("data-keep-open", "");
    await userEvent.click(trigger);
    expect(popup.matches(":popover-open")).toBe(true);
    await userEvent.click(edit);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("a data-keep-open on the wt-row-actions element itself does not keep it open", async () => {
    const { el, trigger, edit, popup } = await mountActions();
    el.setAttribute("data-keep-open", "");
    await userEvent.click(trigger);
    expect(popup.matches(":popover-open")).toBe(true);
    await userEvent.click(edit);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("an open menu that grows stays inside the window", async () => {
    await page.viewport(390, 800);
    const errors: string[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.message);
    window.addEventListener("error", onError);
    try {
      const { el, host, trigger, popup } = await mountActions();
      host.style.display = "flex";
      host.style.justifyContent = "flex-end";
      el.align = "end";
      await el.updateComplete;
      await userEvent.click(trigger);
      expect(popup.matches(":popover-open")).toBe(true);
      const wide = document.createElement("wt-button");
      wide.textContent = "A thirty-character long label!";
      expect(wide.textContent).toHaveLength(30);
      el.append(wide);
      // Until the button renders, its bare text wraps inside the popup and fits.
      await wide.updateComplete;
      await vi.waitFor(() =>
        expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth - 8),
      );
      for (let frame = 0; frame < 2; frame++)
        await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(errors.filter((message) => message.includes("ResizeObserver"))).toEqual([]);
    } finally {
      window.removeEventListener("error", onError);
      await page.viewport(1280, 900);
    }
  });

  it("a closed menu is not watched for size", async () => {
    const observe = vi.spyOn(ResizeObserver.prototype, "observe");
    const unobserve = vi.spyOn(ResizeObserver.prototype, "unobserve");
    const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
    const outside = document.createElement("button");
    outside.textContent = "Outside";
    document.body.append(outside);
    try {
      const { el, trigger, edit, popup } = await mountActions();
      const watchesPopup = () => observe.mock.calls.filter(([target]) => target === popup).length;
      const observers = () =>
        observe.mock.contexts.filter((_, index) => observe.mock.calls[index]![0] === popup);
      const stops = () =>
        unobserve.mock.contexts.filter(
          (observer, index) =>
            observers().includes(observer) && unobserve.mock.calls[index]![0] === popup,
        ).length +
        disconnect.mock.contexts.filter((observer) => observers().includes(observer)).length;
      expect(watchesPopup()).toBe(0);

      await userEvent.click(trigger);
      expect(watchesPopup()).toBe(1);
      let before = stops();
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(stops()).toBeGreaterThan(before));

      await userEvent.click(trigger);
      expect(watchesPopup()).toBe(2);
      before = stops();
      await userEvent.click(edit);
      expect(popup.matches(":popover-open")).toBe(false);
      await vi.waitFor(() => expect(stops()).toBeGreaterThan(before));

      el.show();
      expect(watchesPopup()).toBe(3);
      before = stops();
      await userEvent.click(outside);
      expect(popup.matches(":popover-open")).toBe(false);
      await vi.waitFor(() => expect(stops()).toBeGreaterThan(before));
    } finally {
      outside.remove();
      vi.restoreAllMocks();
    }
  });
});

describe("role-menu navigation", () => {
  async function menu() {
    const el = (await mount(`<wt-row-actions label="Bills"><div role="menu">
      <button role="menuitemradio" aria-checked="false" id="first">First</button>
      <button role="menuitem" disabled>Unavailable</button>
      <button role="menuitemradio" aria-checked="true" id="checked">Current</button>
      <button role="menuitem" hidden>Hidden</button>
      <button role="menuitem" id="last">New bill</button>
    </div></wt-row-actions>`)) as WtRowActions;
    const trigger = el.shadowRoot!.querySelector("button")!;
    const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    return {
      el,
      trigger,
      popup,
      first: el.querySelector<HTMLButtonElement>("#first")!,
      checked: el.querySelector<HTMLButtonElement>("#checked")!,
      last: el.querySelector<HTMLButtonElement>("#last")!,
    };
  }

  it("names a menu, focuses its checked choice and wraps arrows past disabled and hidden rows", async () => {
    const { trigger, first, checked, last } = await menu();
    await userEvent.click(trigger);
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(document.activeElement).toBe(checked);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(last);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(first);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(last);
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(first);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(last);
    await userEvent.keyboard("a");
    expect(document.activeElement).toBe(last);
  });

  it("closes on Tab and continues after the trigger", async () => {
    const { trigger, last, popup } = await menu();
    const outside = document.createElement("button");
    outside.textContent = "After the menu";
    host.append(outside);
    await userEvent.click(trigger);
    last.focus();
    await userEvent.keyboard("{Tab}");
    expect(popup.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(outside);
  });

  it("closes on Shift+Tab and goes back to the control before the trigger", async () => {
    const { trigger, checked, popup } = await menu();
    const before = document.createElement("button");
    before.textContent = "Before the menu";
    host.prepend(before);
    await userEvent.click(trigger);
    expect(document.activeElement).toBe(checked);
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(popup.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(before);
  });

  it("keeps the arrow keys it moves by from the page and the row around it", async () => {
    const { trigger, checked, last } = await menu();
    const around: KeyboardEvent[] = [];
    host.addEventListener("keydown", (event) => around.push(event));
    await userEvent.click(trigger);
    expect(document.activeElement).toBe(checked);
    const down = new KeyboardEvent("keydown", {
      key: "ArrowDown",
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    checked.dispatchEvent(down);
    expect(document.activeElement).toBe(last);
    expect(down.defaultPrevented).toBe(true);
    expect(around).toEqual([]);
  });
});

it("opens on the first enabled menu item when a checked choice is disabled or invisible", async () => {
  const el = (await mount(`<wt-row-actions label="Bills"><div role="menu">
    <button role="menuitemradio" aria-checked="true" disabled>Unavailable</button>
    <button role="menuitem" style="visibility:hidden">Invisible</button>
    <button role="menuitem">New bill</button>
  </div></wt-row-actions>`)) as WtRowActions;
  el.show();
  expect(document.activeElement).toBe(el.querySelectorAll("button")[2]);
  await userEvent.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(el.querySelectorAll("button")[2]);
});

it("an empty menu tolerates navigation and Escape still closes it", async () => {
  const el = (await mount(
    '<wt-row-actions label="Bills"><div role="menu"></div></wt-row-actions>',
  )) as WtRowActions;
  const trigger = el.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  await userEvent.keyboard("{ArrowDown}{ArrowUp}{Home}{End}");
  expect(el.shadowRoot!.activeElement).toBe(trigger);
  await userEvent.keyboard("{Escape}");
  expect(el.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
});

it("starts action buttons through nested help rows and paints their decorative icons", async () => {
  const el = (await mount(
    '<wt-row-actions label="Actions"><div><wt-menu-row><wt-button icon="menu-edit">Edit</wt-button></wt-menu-row></div></wt-row-actions>',
  )) as WtRowActions;
  const button = el.querySelector<WtButton>("wt-button")!;
  await button.updateComplete;
  el.show();
  const native = button.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(native).justifyContent).toBe("start");
  const icon = native.querySelector("wt-icon")!;
  await icon.updateComplete;
  expect(icon.shadowRoot!.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(icon.shadowRoot!.querySelector("path")?.getAttribute("d")).toBeTruthy();
});

it("keeps a notice's close icon in the ordinary text colour inside an action menu", async () => {
  const el = (await mount(`<wt-row-actions label="Actions">
    <wt-button icon="menu-edit">Edit</wt-button>
    <wt-toast open tone="error" message="Could not disconnect" close-label="Close"></wt-toast>
  </wt-row-actions>`)) as WtRowActions;
  host.style.setProperty("--wt-color-text", "rgb(10, 20, 30)");
  host.style.setProperty("--wt-color-text-muted", "rgb(50, 60, 70)");
  const toast = el.querySelector("wt-toast")!;
  await toast.updateComplete;
  el.show();
  const icon = getComputedStyle(toast.shadowRoot!.querySelector("wt-icon")!);
  expect(icon.color).toBe("rgb(10, 20, 30)");
  expect(icon.flexShrink).toBe("1");
});

it("paints a direct menu divider and destructive row from their tokens", async () => {
  const el =
    (await mount(`<wt-row-actions label="Actions"><wt-button icon="menu-edit">Edit</wt-button>
    <hr><wt-button icon="menu-delete" variant="danger">Delete</wt-button></wt-row-actions>`)) as WtRowActions;
  host.style.setProperty("--wt-color-danger", "rgb(21, 31, 41)");
  host.style.setProperty("--wt-color-border", "rgb(22, 32, 42)");
  host.style.setProperty("--wt-space-1", "5px");
  const action = el.querySelector<WtButton>('[variant="danger"]')!;
  await action.updateComplete;
  el.show();
  const native = action.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(native).color).toBe("rgb(21, 31, 41)");
  expect(getComputedStyle(native.querySelector("wt-icon")!).color).toBe("rgb(21, 31, 41)");
  const line = getComputedStyle(el.querySelector("hr")!);
  expect([line.borderTopColor, line.borderTopWidth, line.marginTop, line.marginBottom]).toEqual([
    "rgb(22, 32, 42)",
    "1px",
    "5px",
    "5px",
  ]);
});

it("start-aligns each line of a wrapping link label", async () => {
  const el = (await mount(
    '<wt-row-actions label="Actions"><a href="#details">Open the complete details of this order</a></wt-row-actions>',
  )) as WtRowActions;
  const link = el.querySelector("a")!;
  link.style.width = "120px";
  el.show();
  const label = document.createRange();
  label.selectNodeContents(link);
  expect(label.getClientRects().length).toBeGreaterThan(1);
  expect(getComputedStyle(link).textAlign).toBe("start");
});

it("paints a disabled trigger at the disabled opacity", async () => {
  const el = await mount('<wt-row-actions label="Devices" disabled></wt-row-actions>');
  host.style.setProperty("--wt-opacity-disabled", "0.3");
  expect(getComputedStyle(el.shadowRoot!.querySelector("button")!).opacity).toBe("0.3");
});

describe("how a menu sheet comes in", () => {
  const SLIDE = {
    property: "translate",
    path: ["0px 100%", "none"],
    easing: "ease-out",
    duration: 9000,
  };
  const SLOW = `style="${SLOW_SHEET}"`;
  const FADE = { property: "opacity", path: ["0", "1"], easing: "ease-out", duration: 9000 };
  const ROLE_MENU =
    '<div role="menu"><button role="menuitemradio" aria-checked="true">Bill 1</button><button role="menuitemradio" aria-checked="false">Bill 2</button></div>';

  beforeEach(async () => {
    await commands.emulateReducedMotion("no-preference");
  });
  afterEach(async () => {
    await commands.emulateReducedMotion(null);
    await page.viewport(1280, 900);
  });

  it.each([
    ["actions", "", "<button>Edit</button>"],
    ["a menu of choices opened at its top", "starts-at-top", ROLE_MENU],
  ])("with %s, slides up its full height while the veil fades in", async (_, attributes, rows) => {
    await page.viewport(390, 844);
    const { el, popup, trigger } = await menuSheet(
      rows,
      `style="--wt-duration-move: 9s; --wt-menu-sheet-bottom-offset: 80px" ${attributes}`,
    );
    const sheet = actionSheetPart(popup);
    for (const opened of ["first", "again"]) {
      expect(transitionsOf(sheet), opened).toEqual([SLIDE]);
      expect(transitionsOf(popup, "::before"), opened).toEqual([FADE]);
      expect(document.activeElement, opened).toBe(el.querySelector("button"));
      expect(popup.scrollTop, opened).toBe(0);
      expect(sheet.getBoundingClientRect().top, opened).toBeGreaterThan(700);
      (el as WtRowActions).hide();
      await endSlide(popup, sheet);
      expect(popup.getAnimations({ subtree: true }), opened).toEqual([]);
      await userEvent.click(trigger);
    }
  });

  it("opened wide and then narrow, slides up its full height the second time", async () => {
    const { el, popup } = await menuSheet("<button>Edit</button>", SLOW);
    await frames(2);
    (el as WtRowActions).hide();
    await endSlide(popup, actionSheetPart(popup));
    await page.viewport(390, 844);
    (el as WtRowActions).show();
    expect(transitionsOf(actionSheetPart(popup))).toEqual([SLIDE]);
  });

  it("joined to the bar, a wide one slides up its full height without fading", async () => {
    const { popup } = await menuSheet("<button>Edit</button>", `dock-to-bar ${SLOW}`);
    await frames(2);
    expect(transitionsOf(actionSheetPart(popup))).toEqual([SLIDE]);
  });

  describe("from a row of another menu sheet, left open under it", () => {
    async function menuInMenu(width: number) {
      await page.viewport(width, 844);
      const outer = await menuSheet(
        '<button>Pay</button><wt-row-actions label="Table" bottom-sheet data-keep-open><button slot="opener">Table</button><button>Move</button></wt-row-actions>',
        `sheet-heading="Bill 1" ${SLOW}`,
      );
      const el = outer.el.querySelector<WtRowActions>("wt-row-actions")!;
      await el.updateComplete;
      const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      const opener = el.querySelector<HTMLElement>("[slot=opener]")!;
      const open = async () => {
        opener.click();
        await frames(3);
        expect(popup.matches(":popover-open")).toBe(true);
      };
      await frames(2);
      return { outer, el, popup, open, surface: actionSheetPart(outer.popup) };
    }
    const settle = (popup: Element) => {
      for (const run of popup.getAnimations({ subtree: true })) run.finish();
    };
    const drawsVeil = (popup: Element) =>
      getComputedStyle(popup, "::before").visibility === "visible";

    it.each([390, 1280])(
      "at %i wide, takes its place without moving, under the one veil, and gives it back",
      async (width) => {
        const { outer, el, popup, open, surface } = await menuInMenu(width);
        settle(outer.popup);
        for (const opened of ["first", "again"]) {
          await open();
          expect([drawsVeil(outer.popup), drawsVeil(popup)], opened).toEqual([true, false]);
          expect(getComputedStyle(outer.popup, "::before").opacity, opened).toBe("1");
          expect(getComputedStyle(surface).opacity, opened).toBe("0");
          expect(transitionsOf(surface), opened).toEqual([]);
          expect(transitionsOf(actionSheetPart(popup)), opened).toEqual([]);

          el.hide({ restoreFocus: true });
          expect(getComputedStyle(surface).opacity, opened).toBe("1");
          expect(transitionsOf(surface), opened).toEqual([]);
          expect(transitionsOf(outer.popup, "::before"), opened).toEqual([]);
          expect(outer.popup.matches(":popover-open"), opened).toBe(true);
        }
      },
    );

    it("lets the veil under it finish a fade it opened during", async () => {
      const { outer, open } = await menuInMenu(390);
      await open();
      expect(transitionsOf(outer.popup, "::before")).toEqual([FADE]);
    });

    it("closed along with the other menu, leaves that one to slide in again, drawn", async () => {
      const { outer, open, surface } = await menuInMenu(390);
      await open();
      (outer.el as WtRowActions).hide();
      await endSlide(outer.popup, surface);
      await userEvent.click(outer.trigger);
      expect(transitionsOf(surface)).toEqual([SLIDE]);
      expect(getComputedStyle(surface).opacity).toBe("1");
    });

    it("taken off the page while open, draws the other menu again", async () => {
      const { el, open, surface } = await menuInMenu(390);
      await open();
      el.remove();
      await frames(2);
      expect(getComputedStyle(surface).opacity).toBe("1");
    });
  });

  it("is in place at once under reduced motion", async () => {
    await commands.emulateReducedMotion("reduce");
    await page.viewport(390, 844);
    const { popup } = await menuSheet("<button>Edit</button>");
    expect(popup.getAnimations({ subtree: true })).toEqual([]);
    expect(actionSheetPart(popup).getBoundingClientRect().bottom).toBe(844);
    expect(getComputedStyle(popup, "::before").opacity).toBe("1");
  });
});

describe("how a menu sheet goes", () => {
  const SLOW = `style="position: fixed; right: 20px; top: 20px; ${SLOW_SHEET}; --wt-menu-sheet-bottom-offset: 80px"`;
  const ROWS = '<button id="first">Edit</button><button>Copy</button>';

  beforeEach(async () => {
    await commands.emulateReducedMotion("no-preference");
    await page.viewport(390, 844);
  });
  afterEach(async () => {
    await commands.emulateReducedMotion(null);
    await page.viewport(1280, 900);
  });

  async function shown(attributes = "") {
    const behind = document.createElement("button");
    behind.style.cssText = "position: fixed; inset: 64px 0 0; width: 100%";
    const menu = await menuSheet(ROWS, `${SLOW} ${attributes}`);
    host.prepend(behind);
    await frames(3);
    await endSlide(menu.popup, actionSheetPart(menu.popup));
    const el = menu.el as WtRowActions;
    const toggles: boolean[] = [];
    el.addEventListener("wt-row-actions-toggle", (event) =>
      toggles.push((event as CustomEvent<{ open: boolean }>).detail.open),
    );
    return { ...menu, el, behind, toggles, sheet: actionSheetPart(menu.popup) };
  }

  it("is closed at once to its button, events and openWindows, while the sheet slides down behind the bar and takes no tap", async () => {
    const { el, popup, trigger, behind, toggles, sheet } = await shown();
    const box = sheet.getBoundingClientRect();
    el.hide();
    expect(toggles).toEqual([false]);
    expect(openWindows()).not.toContain(el);
    expect(el.shadowRoot!.activeElement).toBe(trigger);
    await el.updateComplete;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(transitionsOf(sheet)).toEqual([
      leavingMove("translate", ["none", "0px calc(100% + 32px)"]),
    ]);
    expect(transitionsOf(popup, "::before")).toEqual([leavingMove("opacity", ["1", "0"])]);
    expect(sheet.getBoundingClientRect().height).toBe(box.height);
    expect(popup.getBoundingClientRect().bottom, "the bar's top edge").toBe(764);
    expect(getComputedStyle(popup).overflow).toBe("clip");
    expect(document.elementFromPoint(100, box.top + 20)).toBe(behind);
    expect(surfaceOutside(behind)).toBe(false);
    await frames(2);
    expect(popup.matches(":popover-open")).toBe(true);
    await endSlide(popup, sheet);
    expect(popup.matches(":popover-open")).toBe(false);
    expect(toggles).toEqual([false]);
  });

  it.each([
    [
      "a row",
      (menu: Awaited<ReturnType<typeof shown>>) => menu.el.querySelector("button")!.click(),
    ],
    ["its button", (menu: Awaited<ReturnType<typeof shown>>) => menu.trigger.click()],
    ["a tap outside it", (menu: Awaited<ReturnType<typeof shown>>) => menu.popup.click()],
    ["Escape", () => userEvent.keyboard("{Escape}")],
    ["Tab past its last row", () => userEvent.keyboard("{Shift>}{Tab}{/Shift}")],
  ])("slides away when closed by %s, focus back on its button", async (_, close) => {
    const menu = await shown();
    await close(menu);
    expect(transitionsOf(menu.sheet)).toEqual([
      leavingMove("translate", ["none", "0px calc(100% + 32px)"]),
    ]);
    expect(menu.el.shadowRoot!.activeElement).toBe(menu.trigger);
    await frames(2);
    expect(menu.toggles).toEqual([false]);
  });

  it("closed after focus moved to another control, leaves it there", async () => {
    const { el, behind, sheet } = await shown();
    behind.focus();
    el.hide();
    expect(transitionsOf(sheet)).toEqual([
      leavingMove("translate", ["none", "0px calc(100% + 32px)"]),
    ]);
    expect(document.activeElement).toBe(behind);
  });

  it("pressed again halfway, opens again in front of what was opened since", async () => {
    const { el, popup, trigger, toggles, sheet } = await shown();
    el.hide();
    const over = document.createElement("div");
    over.popover = "manual";
    over.style.cssText = "position: fixed; inset: 0; width: 100%; height: 100%";
    host.append(over);
    over.showPopover();
    trigger.click();
    await el.updateComplete;
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await frames(3);
    await endSlide(popup, sheet);
    expect(popup.matches(":popover-open")).toBe(true);
    expect(toggles).toEqual([false, true]);
    const { bottom, top } = sheet.getBoundingClientRect();
    expect(bottom).toBe(764);
    expect(document.activeElement).toBe(el.querySelector("button"));
    expect(document.elementFromPoint(100, top + 30)).toBe(el.querySelector("button"));
  });

  it("is neither opened again nor moved by Escape, a new window size or a scroll", async () => {
    const { el, sheet, popup, trigger } = await shown();
    el.hide();
    const { style } = sheet;
    const placed = style.cssText;
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.dispatchEvent(new Event("scroll"));
    el.reposition();
    await page.viewport(1280, 900);
    await frames(3);
    expect(style.cssText).toBe(placed);
    expect(el.hasAttribute("data-sheet-panel")).toBe(false);
    await el.updateComplete;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await endSlide(popup, sheet);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it.each([
    ["beside its button, back towards it, fading", "", ["none", "0px -23px"], true],
    ["joined to the bar, down behind it", "dock-to-bar", ["none", "0px calc(100% + 32px)"], false],
  ])("a wide panel %s", async (_, attributes, path, fades) => {
    await page.viewport(1280, 900);
    const { el, sheet } = await shown(attributes);
    el.hide();
    const moves = transitionsOf(sheet);
    expect(moves).toContainEqual(leavingMove("translate", path));
    expect(moves.filter(({ property }) => property !== "translate")).toEqual(
      fades ? [leavingMove("opacity", ["1", "0"])] : [],
    );
  });

  describe("with a menu sheet from one of its rows open over it", () => {
    async function menuOverMenu(width: number) {
      await page.viewport(width, 844);
      const { el, popup, sheet, trigger } = await shown();
      const row = document.createElement("div");
      row.innerHTML =
        '<wt-row-actions label="Table" bottom-sheet data-keep-open><button slot="opener">Table</button><button>Move</button></wt-row-actions>';
      const inner = row.firstElementChild as WtRowActions;
      el.append(inner);
      await inner.updateComplete;
      inner.querySelector<HTMLElement>("[slot=opener]")!.click();
      await frames(3);
      const layer = inner.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      return { el, popup, sheet, trigger, inner, layer, over: actionSheetPart(layer) };
    }
    const veils = (...layers: Element[]) =>
      layers.map((layer) => getComputedStyle(layer, "::before").visibility === "visible");

    it.each([
      [390, ["none", "0px calc(100% + 32px)"]],
      [1280, ["none", "0px -23px"]],
    ])(
      "at %i wide, Back shows it at once with nothing moving, and it then slides away as ever",
      async (width, path) => {
        const { el, popup, sheet, inner, layer, over } = await menuOverMenu(width);
        inner.hide({ restoreFocus: true });
        expect(layer.matches(":popover-open")).toBe(false);
        expect(getComputedStyle(sheet).opacity).toBe("1");
        for (const each of [sheet, over]) expect(transitionsOf(each)).toEqual([]);
        expect(transitionsOf(popup, "::before")).toEqual([]);
        expect(veils(popup)).toEqual([true]);

        el.hide();
        expect(transitionsOf(sheet)).toContainEqual(leavingMove("translate", path));
        expect(transitionsOf(popup, "::before")).toEqual([leavingMove("opacity", ["1", "0"])]);
      },
    );

    it.each([
      [390, ["none", "0px calc(100% + 32px)"]],
      [1280, ["none", "0px -23px"]],
    ])(
      "at %i wide, closed with it, the one on top slides away under the one veil, and the one under it is not seen",
      async (width, path) => {
        const { el, popup, sheet, trigger, inner, layer, over } = await menuOverMenu(width);
        el.hide({ restoreFocus: true });
        await Promise.all([el.updateComplete, inner.updateComplete]);
        for (const menu of [el, inner])
          expect(
            menu.shadowRoot!.querySelector('[part="trigger"]')!.getAttribute("aria-expanded"),
          ).toBe("false");
        expect(el.shadowRoot!.activeElement).toBe(trigger);
        expect(transitionsOf(over)).toContainEqual(leavingMove("translate", path));
        expect(veils(popup, layer)).toEqual([true, false]);
        expect(transitionsOf(popup, "::before")).toEqual([leavingMove("opacity", ["1", "0"])]);
        expect(getComputedStyle(sheet).opacity).toBe("0");

        await endSlide(layer, over);
        await endSlide(popup, sheet);
        for (const each of [popup, layer]) expect(each.matches(":popover-open")).toBe(false);
        trigger.click();
        await frames(3);
        await endSlide(popup, sheet);
        expect(getComputedStyle(sheet).opacity).toBe("1");
        expect(veils(popup)).toEqual([true]);
      },
    );
  });

  /** A button on the bar below the menu's layer, which the browser closes the menu for. */
  function barButton() {
    const bar = document.createElement("button");
    bar.textContent = "Bar";
    bar.style.cssText = "position: fixed; inset: auto 0 0; height: 80px; width: 100%";
    const taps = vi.fn();
    bar.addEventListener("click", taps);
    host.append(bar);
    return { bar, taps };
  }

  it("slides away when a tap on the bar below it closes it, and the tap still reaches the bar", async () => {
    const { el, popup, trigger, toggles, sheet } = await shown();
    const { bar, taps } = barButton();
    await userEvent.click(bar);
    expect(taps).toHaveBeenCalledOnce();
    expect(toggles).toEqual([false]);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(openWindows()).not.toContain(el);
    expect(transitionsOf(sheet)).toEqual([
      leavingMove("translate", ["none", "0px calc(100% + 32px)"]),
    ]);
    expect(transitionsOf(popup, "::before")).toEqual([leavingMove("opacity", ["1", "0"])]);
    expect([popup.matches(":popover-open"), popup.inert]).toEqual([true, true]);
    await userEvent.click(bar);
    expect(taps).toHaveBeenCalledTimes(2);
    expect(popup.matches(":popover-open"), "a tap on the page cuts its slide short").toBe(false);
    expect(popup.inert).toBe(false);
    await frames(2);
    expect(toggles).toEqual([false]);
    await userEvent.click(trigger);
    expect(popup.matches(":popover-open")).toBe(true);
    await userEvent.click(bar);
    expect(trigger.getAttribute("aria-expanded"), "opened again, still closed by the bar").toBe(
      "false",
    );
  });

  it("slides away on Escape pressed while focus is outside it", async () => {
    const { el, popup, toggles, sheet } = await shown();
    (deepActiveElement() as HTMLElement).blur();
    await userEvent.keyboard("{Escape}");
    expect(el.shadowRoot!.querySelector("button")!.getAttribute("aria-expanded")).toBe("false");
    expect(transitionsOf(sheet)).toEqual([
      leavingMove("translate", ["none", "0px calc(100% + 32px)"]),
    ]);
    expect([popup.matches(":popover-open"), popup.inert]).toEqual([true, true]);
    await frames(2);
    expect(toggles).toEqual([false]);
    await endSlide(popup, sheet);
    expect(popup.matches(":popover-open")).toBe(false);
    expect(popup.popover).toBe("auto");
  });

  it.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229", { keyCode: 229 }],
  ] as const)(
    "leaves an input method's Escape pressed while focus is outside it alone (%s)",
    async (_how, init) => {
      const { popup, trigger, toggles } = await shown();
      (deepActiveElement() as HTMLElement).blur();
      const event = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        composed: true,
        cancelable: true,
        ...init,
      });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect([popup.matches(":popover-open"), popup.inert]).toEqual([true, false]);
      await frames(2);
      expect(toggles).toEqual([]);
    },
  );

  it("has its slide cut short by a second Escape, focus staying where it is", async () => {
    const { popup } = await shown();
    const outside = document.createElement("button");
    outside.textContent = "Outside";
    host.append(outside);
    outside.focus();
    await userEvent.keyboard("{Escape}");
    expect([popup.matches(":popover-open"), popup.inert]).toEqual([true, true]);
    await userEvent.keyboard("{Escape}");
    expect([popup.matches(":popover-open"), popup.inert, popup.popover]).toEqual([
      false,
      false,
      "auto",
    ]);
    expect(deepActiveElement()).toBe(outside);
  });

  it("keeps sliding on a second Escape that a handler on the page takes first", async () => {
    const { popup, sheet } = await shown();
    (deepActiveElement() as HTMLElement).blur();
    await userEvent.keyboard("{Escape}");
    const takes = (event: KeyboardEvent) => event.preventDefault();
    document.addEventListener("keydown", takes);
    onTestFinished(() => document.removeEventListener("keydown", takes));
    await userEvent.keyboard("{Escape}");
    expect([popup.matches(":popover-open"), popup.inert]).toEqual([true, true]);
    await endSlide(popup, sheet);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("slides away under a window opened over it, which stays in front", async () => {
    const { popup, toggles, sheet } = await shown();
    const dialog = document.createElement("wt-dialog");
    dialog.heading = "Over the menu";
    host.append(dialog);
    dialog.open = true;
    await dialog.updateComplete;
    const native = dialog.shadowRoot!.querySelector("dialog")!;
    expect(native.matches(":modal")).toBe(true);
    expect(transitionsOf(sheet)).toEqual([
      leavingMove("translate", ["none", "0px calc(100% + 32px)"]),
    ]);
    expect([popup.matches(":popover-open"), popup.inert]).toEqual([true, true]);
    const { top, left } = native.getBoundingClientRect();
    expect(document.elementFromPoint(left + 20, top + 20)).toBe(dialog);
    await frames(2);
    expect(toggles).toEqual([false]);
    await endSlide(popup, sheet);
    expect(popup.matches(":popover-open")).toBe(false);
    expect(native.matches(":modal")).toBe(true);
  });

  it("goes at once under reduced motion when a tap on the bar below closes it", async () => {
    await commands.emulateReducedMotion("reduce");
    const { popup, trigger, toggles } = await shown();
    const { bar, taps } = barButton();
    await userEvent.click(bar);
    expect(taps).toHaveBeenCalledOnce();
    expect([popup.matches(":popover-open"), popup.inert]).toEqual([false, false]);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await frames(2);
    expect(toggles).toEqual([false]);
  });

  it("goes at once under reduced motion", async () => {
    await commands.emulateReducedMotion("reduce");
    const { el, popup, trigger, toggles } = await shown();
    el.hide();
    expect(popup.matches(":popover-open")).toBe(false);
    expect(popup.inert).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(trigger);
    await frames(2);
    expect(toggles).toEqual([false]);
  });

  it("goes at once, leaving nothing behind, when its row leaves the page halfway", async () => {
    const { el, popup } = await shown();
    el.hide();
    el.remove();
    await frames(2);
    expect(popup.matches(":popover-open")).toBe(false);
    expect(popup.inert).toBe(false);
    host.append(el);
    el.show();
    expect(popup.matches(":popover-open")).toBe(true);
  });
});
