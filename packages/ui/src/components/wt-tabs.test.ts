import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, mountInShadowRoot } from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import type { WtTabs } from "./wt-tabs.js";
import "./wt-tabs.js";
import "./wt-input.js";

afterEach(cleanup);

test.each([false, true])(
  "sticky=%s keeps its strip visible and focused fields below it",
  async (sticky) => {
    const wrapper = await mountThemed(`<div style="height: 240px; overflow: auto">
    <wt-tabs ${sticky ? "sticky" : ""} label="Department">
      <button slot="actions" style="height: 40px">Add route</button>
      <section slot="service"><div style="height: 300px"></div><wt-input label="Reminder"></wt-input><div style="height: 1400px"></div></section>
    </wt-tabs></div>`);
    const tabs = wrapper.querySelector("wt-tabs")!;
    tabs.items = [{ key: "service", label: "Service" }];
    await tabs.updateComplete;
    const field = tabs.querySelector("wt-input")!;
    await field.updateComplete;
    const strip = tabs.shadowRoot!.querySelector<HTMLElement>(".tab-row")!;
    const before = strip.getBoundingClientRect().top;
    wrapper.scrollTop = 500;
    if (!sticky) {
      expect(strip.getBoundingClientRect().top).toBe(before - 500);
      return;
    }
    expect(strip.getBoundingClientRect().top).toBe(before);
    tabs.style.setProperty("--wt-tabs-sticky-surface", "rgb(12, 23, 34)");
    expect(getComputedStyle(strip).backgroundColor).toBe("rgb(12, 23, 34)");
    await frames();
    tabs.querySelector<HTMLElement>('[slot="actions"]')!.style.height = "120px";
    await frames();
    const input = field.shadowRoot!.querySelector("input")!;
    await expect
      .poll(() => parseFloat(getComputedStyle(input).scrollMarginBlockStart))
      .toBeGreaterThanOrEqual(strip.offsetHeight);
    input.focus();
    input.scrollIntoView({ block: "start" });
    expect(input.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      strip.getBoundingClientRect().bottom,
    );
  },
);
const markup = `<wt-tabs label="Venue operations"><div slot="status">Ready</div><div slot="menus"><input aria-label="Menu name"></div><div slot="routes">Routing</div></wt-tabs>`;
const items = [
  { key: "status", label: "Status" },
  { key: "menus", label: "Menus" },
  { key: "routes", label: "Preparation routing" },
];
async function setup(nested = false) {
  const el = (await (nested ? mountInShadowRoot(markup) : mountThemed(markup))) as WtTabs;
  el.items = items;
  await el.updateComplete;
  return el;
}

test("sticky tab selection keeps the content's scroll position", async () => {
  const tabs = await setup();
  tabs.sticky = true;
  tabs.style.height = "4000px";
  const scroller = document.createElement("div");
  scroller.style.cssText = "height:240px;overflow:auto";
  host.append(scroller);
  scroller.append(tabs);
  await tabs.updateComplete;
  buttons(tabs)[0]!.focus({ preventScroll: true });
  scroller.scrollTop = 800;
  await userEvent.keyboard("{ArrowRight}");
  await userEvent.keyboard("{Enter}");
  expect(tabs.value).toBe("menus");
  expect(scroller.scrollTop).toBe(800);
  await userEvent.click(page.elementLocator(buttons(tabs)[2]!));
  expect(tabs.value).toBe("routes");
  expect(scroller.scrollTop).toBe(800);
});
function buttons(el: WtTabs) {
  return [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
}

test("tabs announce optional details and keep their leading content and width on selection", async () => {
  const tabs = await setup();
  tabs.insertAdjacentHTML("beforeend", '<span slot="leading-menus">●</span>');
  tabs.style.setProperty("--wt-tabs-selected-weight", "800");
  tabs.items = [
    items[0]!,
    { ...items[1]!, leading: true, detail: "4", accessibleLabel: "Menus, 4 pending, late" },
    items[2]!,
  ];
  await tabs.updateComplete;
  const menu = buttons(tabs)[1]!;
  expect(menu.getAttribute("aria-label")).toBe("Menus, 4 pending, late");
  expect(menu.textContent).toContain("4");
  expect(menu.querySelector("slot")?.assignedElements()[0]?.textContent).toBe("●");
  const width = menu.getBoundingClientRect().width;
  menu.click();
  await tabs.updateComplete;
  expect(tabs.value).toBe("menus");
  expect(getComputedStyle(menu).fontWeight).toBe("800");
  expect(menu.getBoundingClientRect().width).toBe(width);
});

test.each(["ltr", "rtl"])("marks the physical edge hiding leading content in %s", async (dir) => {
  const tabs = await setup();
  host.dir = dir;
  host.style.width = "160px";
  tabs.items = items.map((item) => ({ ...item, leading: true }));
  tabs.insertAdjacentHTML(
    "beforeend",
    '<span slot="leading-status">●</span><span slot="leading-routes">●</span>',
  );
  const edges = () =>
    [...tabs.querySelectorAll<HTMLElement>("[slot^=leading-]")].map((dot) => dot.dataset.edge);
  await frames();
  expect(edges()).toEqual([undefined, dir === "ltr" ? "right" : "left"]);
  tabs.value = "routes";
  await frames();
  expect(edges()).toEqual([dir === "ltr" ? "left" : "right", undefined]);
});

test("selects one associated panel and removes hidden content from layout", async () => {
  const el = await setup();
  const tabs = buttons(el);
  expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
  expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
  expect(el.querySelector("input")!.getBoundingClientRect().height).toBe(0);
  for (const tab of tabs) {
    const panel = el.shadowRoot!.getElementById(tab.getAttribute("aria-controls")!)!;
    expect(panel.getAttribute("role")).toBe("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
  }
  tabs[1]!.click();
  await el.updateComplete;
  expect(el.value).toBe("menus");
  expect(el.querySelector("input")!.getBoundingClientRect().height).toBeGreaterThan(0);
  const input = el.querySelector("input")!;
  input.value = "Unfinished menu";
  tabs[0]!.click();
  await el.updateComplete;
  tabs[1]!.click();
  await el.updateComplete;
  expect(el.querySelector("input")).toBe(input);
  expect(input.value).toBe("Unfinished menu");
});

test("emits one composed selection event only for a different tab", async () => {
  const el = await setup(true);
  const listener = vi.fn();
  document.addEventListener("wt-tab-change", listener);
  try {
    buttons(el)[1]!.click();
    await el.updateComplete;
    buttons(el)[1]!.click();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0].detail).toEqual({ value: "menus" });
  } finally {
    document.removeEventListener("wt-tab-change", listener);
  }
});

test("a control inside a panel announces its change under a name the strip does not use", async () => {
  const el = await setup(true);
  const dispatch = vi.spyOn(el, "dispatchEvent");
  buttons(el)[1]!.click();
  await el.updateComplete;
  const stripEvent = dispatch.mock.calls[0]![0].type;
  dispatch.mockRestore();
  const listener = vi.fn();
  el.addEventListener(stripEvent, listener);
  el.querySelector("input")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "routes" }, bubbles: true, composed: true }),
  );
  expect(listener).not.toHaveBeenCalled();
});

test("choosing a tab emits wt-tab-change, bubbling and composed, and stops the click", async () => {
  const el = await setup(true);
  const listener = vi.fn();
  const clicks = vi.fn();
  document.addEventListener("wt-tab-change", listener);
  document.addEventListener("click", clicks);
  try {
    buttons(el)[2]!.click();
    await el.updateComplete;
    expect(clicks).not.toHaveBeenCalled();
    buttons(el)[2]!.click();
    expect(listener).toHaveBeenCalledTimes(1);
    const event = listener.mock.calls[0]![0] as CustomEvent;
    expect(event.detail).toEqual({ value: "routes" });
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
  } finally {
    document.removeEventListener("wt-tab-change", listener);
    document.removeEventListener("click", clicks);
  }
});

test("arrow keys wrap, Home/End reach the ends, all moving focus without selecting, and unrelated keys remain untouched", async () => {
  const el = await setup();
  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(buttons(el)[0]);
  for (const [key, expected] of [
    ["ArrowLeft", 2],
    ["ArrowRight", 0],
    ["End", 2],
    ["Home", 0],
    ["ArrowRight", 1],
  ] as const) {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    (el.shadowRoot!.activeElement as HTMLElement).dispatchEvent(event);
    await el.updateComplete;
    expect(event.defaultPrevented).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(buttons(el)[expected]);
    expect(buttons(el).map((tab) => tab.tabIndex)).toEqual(
      items.map((_, index) => (index === expected ? 0 : -1)),
    );
    expect(el.value).toBe("");
    expect(buttons(el).map((tab) => tab.getAttribute("aria-selected"))).toEqual([
      "true",
      "false",
      "false",
    ]);
  }
  const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  buttons(el)[1]!.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
});

test("arrow keys emit no wt-tab-change; Enter or Space emits one naming the focused tab", async () => {
  const el = await setup();
  const listener = vi.fn();
  el.addEventListener("wt-tab-change", listener);
  try {
    el.focus();
    for (const [moves, choose, expected] of [
      [["{ArrowLeft}"], "{Enter}", 2],
      [["{ArrowRight}", "{ArrowRight}"], " ", 1],
      [["{Home}"], "{Enter}", 0],
      [["{End}"], " ", 2],
    ] as const) {
      listener.mockClear();
      for (const move of moves) await userEvent.keyboard(move);
      await el.updateComplete;
      expect(listener).not.toHaveBeenCalled();
      await userEvent.keyboard(choose);
      await el.updateComplete;
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0]![0].detail).toEqual({ value: items[expected]!.key });
      expect(el.value).toBe(items[expected]!.key);
      expect(el.shadowRoot!.activeElement).toBe(buttons(el)[expected]);
    }
    listener.mockClear();
    buttons(el)[2]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
  } finally {
    el.removeEventListener("wt-tab-change", listener);
  }
});

test("focus leaving the strip after arrowing gives its Tab stop back to the selected tab", async () => {
  const el = await setup();
  const outside = document.createElement("button");
  host.append(outside);
  el.focus();
  await userEvent.keyboard("{ArrowRight}");
  await el.updateComplete;
  expect(buttons(el).map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
  await userEvent.keyboard("{ArrowRight}");
  await el.updateComplete;
  expect(buttons(el).map((tab) => tab.tabIndex)).toEqual([-1, -1, 0]);
  outside.focus();
  await el.updateComplete;
  expect(buttons(el).map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(el.shadowRoot!.activeElement!.getAttribute("role")).toBe("tabpanel");
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(el.shadowRoot!.activeElement).toBe(buttons(el)[0]);
  expect(el.value).toBe("");
});

test("a focused tab that is taken away hands the Tab stop back to the selected tab", async () => {
  const el = await setup();
  el.focus();
  await userEvent.keyboard("{End}");
  await el.updateComplete;
  el.items = items.slice(0, 2);
  await el.updateComplete;
  expect(buttons(el).map((tab) => tab.tabIndex)).toEqual([0, -1]);
});

test("a strip nested in another's panel reaches the outer listener, which the target check ignores", async () => {
  const outer = (await mountThemed(
    `<wt-tabs label="Outer"><div slot="first"><wt-tabs label="Inner"><div slot="left">Left</div><div slot="right">Right</div></wt-tabs></div><div slot="second">Second</div></wt-tabs>`,
  )) as WtTabs;
  outer.items = [
    { key: "first", label: "First" },
    { key: "second", label: "Second" },
  ];
  const inner = outer.querySelector<WtTabs>("wt-tabs")!;
  inner.items = [
    { key: "left", label: "Left" },
    { key: "right", label: "Right" },
  ];
  await outer.updateComplete;
  await inner.updateComplete;
  const plain = vi.fn();
  const handled = vi.fn();
  const guarded = (event: Event) => {
    if (event.target !== event.currentTarget) return;
    handled(event);
  };
  outer.addEventListener("wt-tab-change", plain);
  outer.addEventListener("wt-tab-change", guarded);
  try {
    buttons(inner)[1]!.click();
    await inner.updateComplete;
    expect(plain).toHaveBeenCalledTimes(1);
    expect(plain.mock.calls[0]![0].detail).toEqual({ value: "right" });
    expect(handled).not.toHaveBeenCalled();
    expect(outer.value).toBe("");

    buttons(outer)[1]!.click();
    await outer.updateComplete;
    expect(handled).toHaveBeenCalledTimes(1);
    expect(handled.mock.calls[0]![0].detail).toEqual({ value: "second" });
  } finally {
    outer.removeEventListener("wt-tab-change", plain);
    outer.removeEventListener("wt-tab-change", guarded);
  }
});

test("accepts a restored selection and falls back when its item disappears", async () => {
  const el = await setup();
  el.value = "routes";
  await el.updateComplete;
  expect(buttons(el)[2]!.getAttribute("aria-selected")).toBe("true");
  el.items = items.slice(0, 2);
  await el.updateComplete;
  expect(buttons(el)[0]!.getAttribute("aria-selected")).toBe("true");
  el.items = [];
  await el.updateComplete;
  expect(buttons(el)).toEqual([]);
  expect(el.shadowRoot!.querySelector('[role="tablist"]')).toBeNull();
});

test("uses theme tokens, touch targets and scrolls within a narrow container", async () => {
  const el = await setup();
  host.style.width = "220px";
  host.style.setProperty("--wt-color-primary", "rgb(10, 20, 30)");
  expect(getComputedStyle(buttons(el)[0]!).borderBottomColor).toBe("rgb(10, 20, 30)");
  expect(buttons(el)[0]!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(buttons(el)[0]!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  const bar = el.shadowRoot!.querySelector<HTMLElement>('[role="tablist"]')!;
  expect(bar.scrollWidth).toBeGreaterThan(bar.clientWidth);
  expect(el.getBoundingClientRect().width).toBeLessThanOrEqual(220);
});

test("keeps a tab action visible beside a scrolling tablist at phone width", async () => {
  const el = (await mountThemed(
    `<wt-tabs label="Venue operations"><button slot="actions">Add route</button><div slot="status">Ready</div></wt-tabs>`,
  )) as WtTabs;
  el.items = items;
  host.style.width = "220px";
  await el.updateComplete;

  const action = el.querySelector<HTMLButtonElement>('button[slot="actions"]')!;
  const tablist = el.shadowRoot!.querySelector<HTMLElement>('[role="tablist"]')!;
  const tabs = buttons(el);
  const hostRect = el.getBoundingClientRect();
  const actionRect = action.getBoundingClientRect();
  const tablistRect = tablist.getBoundingClientRect();
  expect(actionRect.width).toBeGreaterThan(0);
  expect(actionRect.left).toBeGreaterThanOrEqual(tablistRect.right - 1);
  expect(actionRect.right).toBeLessThanOrEqual(hostRect.right + 1);
  expect(actionRect.top).toBeLessThan(tablistRect.bottom);
  expect(tablist.scrollWidth).toBeGreaterThan(tablist.clientWidth);
  expect(tablist.querySelector('button[slot="actions"]')).toBeNull();
  expect(tabs).toHaveLength(3);
});

async function wideAction(width: number) {
  const el = (await mountThemed(
    `<wt-tabs label="Venue operations"><button slot="actions" style="width: 180px; white-space: nowrap">Añadir una impresora</button><div slot="status">Ready</div></wt-tabs>`,
  )) as WtTabs;
  el.items = items;
  host.style.width = `${width}px`;
  await el.updateComplete;
  await frames();
  return el;
}

function centre(box: DOMRect): number {
  return box.top + box.height / 2;
}

// At 300 px the action is wider than half the row; 390 and 641 px are controls where it is not.
test.each([300, 390, 641])(
  "keeps a 180 px action whole and on the tabs' line in a %s px row",
  async (width) => {
    const el = await wideAction(width);
    const action = el.querySelector<HTMLButtonElement>("button[slot=actions]")!;
    const area = el.shadowRoot!.querySelector<HTMLElement>('[part="tab-actions"]')!;
    const row = el.shadowRoot!.querySelector<HTMLElement>('[part="tab-row"]')!;
    const strip = tablist(el).getBoundingClientRect();
    const actionBox = action.getBoundingClientRect();
    expect(area.scrollWidth).toBeLessThanOrEqual(area.clientWidth);
    expect(actionBox.width).toBe(180);
    expect(actionBox.right).toBeLessThanOrEqual(el.getBoundingClientRect().right + 1);
    expect(actionBox.left).toBeGreaterThanOrEqual(strip.right - 1);
    expect(
      Math.abs(centre(actionBox) - centre(buttons(el)[0]!.getBoundingClientRect())),
    ).toBeLessThanOrEqual(1);
    expect(row.clientHeight).toBe(tablist(el).offsetHeight);
  },
);

test("a strip beside a wide action scrolls, and End brings the last tab clear of the action", async () => {
  const el = await wideAction(390);
  const action = el
    .querySelector<HTMLButtonElement>("button[slot=actions]")!
    .getBoundingClientRect();
  expect(tablist(el).scrollWidth).toBeGreaterThan(tablist(el).clientWidth);
  buttons(el)[0]!.focus();
  buttons(el)[0]!.dispatchEvent(
    new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }),
  );
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await frames();
  const last = buttons(el)[2]!.getBoundingClientRect();
  expect(el.shadowRoot!.activeElement).toBe(buttons(el)[2]);
  expectSelectedInView(el);
  expect(last.right).toBeLessThanOrEqual(action.left + 1);
});

test("a selected tab that fits scrolls in only as far as its end, keeping the tabs before it", async () => {
  const el = await setup();
  host.style.width = "220px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  const strip = tablist(el).getBoundingClientRect();
  const tab = buttons(el)[2]!.getBoundingClientRect();
  expect(tab.width).toBeLessThan(tablist(el).clientWidth);
  expect(tablist(el).scrollLeft).toBeGreaterThan(0);
  expect(Math.abs(tab.right - strip.right)).toBeLessThanOrEqual(1);
});

test("a selected tab wider than the strip shows its start, cut where the action begins", async () => {
  const el = await wideAction(300);
  el.value = "routes";
  await el.updateComplete;
  await frames();
  const strip = tablist(el).getBoundingClientRect();
  const tab = buttons(el)[2]!.getBoundingClientRect();
  const action = el
    .querySelector<HTMLButtonElement>("button[slot=actions]")!
    .getBoundingClientRect();
  expect(tab.width).toBeGreaterThan(tablist(el).clientWidth);
  expect(tablist(el).scrollLeft).toBeGreaterThan(0);
  expect(tab.left).toBeGreaterThanOrEqual(strip.left);
  expect(tab.left).toBeLessThan(strip.left + 1);
  expect(strip.right).toBeLessThanOrEqual(action.left + 1);
});

test.each(["ltr", "rtl"] as const)(
  "%s, a selected tab wider than a strip set in from the page's edge still shows its start",
  async (dir) => {
    const el = await wideAction(300);
    host.dir = dir;
    host.style.marginInline = "40px";
    el.value = "routes";
    await el.updateComplete;
    await frames();
    const strip = tablist(el).getBoundingClientRect();
    const tab = buttons(el)[2]!.getBoundingClientRect();
    expect(strip.left).toBeGreaterThanOrEqual(40);
    expect(tab.width).toBeGreaterThan(tablist(el).clientWidth);
    const start = dir === "ltr" ? tab.left - strip.left : strip.right - tab.right;
    expect(start).toBeGreaterThanOrEqual(0);
    expect(start).toBeLessThan(1);
  },
);

test("right to left, a selected tab wider than the strip shows its start at the strip's right edge", async () => {
  const el = await wideAction(300);
  host.dir = "rtl";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  const strip = tablist(el).getBoundingClientRect();
  const tab = buttons(el)[2]!.getBoundingClientRect();
  expect(tab.width).toBeGreaterThan(tablist(el).clientWidth);
  expect(tablist(el).scrollLeft).toBeLessThan(0);
  expect(strip.right - tab.right).toBeGreaterThanOrEqual(0);
  expect(strip.right - tab.right).toBeLessThan(1);
});

test("right to left, a selected tab that fits scrolls in only as far as its end", async () => {
  const el = await setup();
  host.dir = "rtl";
  host.style.width = "220px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  const strip = tablist(el).getBoundingClientRect();
  const tab = buttons(el)[2]!.getBoundingClientRect();
  expect(tab.width).toBeLessThan(tablist(el).clientWidth);
  expect(tablist(el).scrollLeft).toBeLessThan(0);
  expect(Math.abs(tab.left - strip.left)).toBeLessThanOrEqual(1);
});

test("control: at 1280 px neither the tabs nor a wide action scroll", async () => {
  const el = await wideAction(1280);
  expect(tablist(el).scrollWidth).toBeLessThanOrEqual(tablist(el).clientWidth);
  const area = el.shadowRoot!.querySelector<HTMLElement>('[part="tab-actions"]')!;
  expect(area.scrollWidth).toBeLessThanOrEqual(area.clientWidth);
  const action = el
    .querySelector<HTMLButtonElement>("button[slot=actions]")!
    .getBoundingClientRect();
  expect(action.right).toBeCloseTo(el.getBoundingClientRect().right - 4, 0);
});

test("bounds several actions within their own scrolling area at phone width", async () => {
  const el = (await mountThemed(
    `<wt-tabs label="Menu"><div slot="actions"><button>Add a new section</button><button>Include another menu</button><button>Add products to this section</button></div><div slot="structure">Content</div></wt-tabs>`,
  )) as WtTabs;
  el.items = [
    { key: "structure", label: "Structure" },
    { key: "prices", label: "Prices" },
    { key: "preview", label: "Preview" },
  ];
  host.style.width = "390px";
  await el.updateComplete;
  const actions = el.shadowRoot!.querySelector<HTMLElement>(".tab-actions")!;
  const tablist = el.shadowRoot!.querySelector<HTMLElement>('[role="tablist"]')!;
  const hostRect = el.getBoundingClientRect();
  const actionRect = actions.getBoundingClientRect();
  expect(actionRect.right).toBeLessThanOrEqual(hostRect.right + 1);
  const tap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
  expect(tap).toBeGreaterThan(0);
  expect(tablist.clientWidth).toBeGreaterThanOrEqual(2 * tap - 1);
  expect(actionRect.width).toBeCloseTo(hostRect.width - 2 * tap, 0);
  expect(actions.scrollWidth).toBeGreaterThan(actions.clientWidth);
});

test("renders nothing until it is given tabs", async () => {
  const el = (await mountThemed('<wt-tabs label="Venue operations"></wt-tabs>')) as WtTabs;
  expect(el.shadowRoot!.querySelector('[role="tablist"]')).toBeNull();
  expect(buttons(el)).toEqual([]);
  expect(el.shadowRoot!.querySelectorAll('[role="tabpanel"]')).toHaveLength(0);
});

test("reports no selection of its own until a tab is chosen", async () => {
  const el = await setup();
  expect(el.value).toBe("");
  buttons(el)[1]!.click();
  await el.updateComplete;
  expect(el.value).toBe("menus");
});

test("labels the tab bar with the label it was given, and leaves it unlabelled otherwise", async () => {
  const labelled = await setup();
  expect(labelled.shadowRoot!.querySelector('[role="tablist"]')!.getAttribute("aria-label")).toBe(
    "Venue operations",
  );

  const unlabelled = (await mountThemed("<wt-tabs></wt-tabs>")) as WtTabs;
  unlabelled.items = items;
  await unlabelled.updateComplete;
  expect(unlabelled.shadowRoot!.querySelector('[role="tablist"]')!.getAttribute("aria-label")).toBe(
    "",
  );
});

test("names each tab and panel id after the component and its position", async () => {
  const el = await setup();
  const tabs = buttons(el);
  // The "-N" instance counter is what keeps two wt-tabs on one page apart, so the prefix before
  // it has to be there too: an id of "-1-tab-0" would still pair up with its own panel.
  expect(tabs[0]!.id).toMatch(/^wt-tabs-\d+-tab-0$/);
  expect(tabs[2]!.id).toMatch(/^wt-tabs-\d+-tab-2$/);
  const panel = el.shadowRoot!.getElementById(tabs[2]!.getAttribute("aria-controls")!)!;
  expect(panel.id).toMatch(/^wt-tabs-\d+-panel-2$/);
});

test("keyboard navigation scrolls the tab bar sideways and leaves the page where it was", async () => {
  const el = await setup();
  host.style.width = "220px";
  const above = document.createElement("div");
  above.style.height = "200px";
  host.prepend(above);
  const below = document.createElement("div");
  below.style.height = "2000px";
  host.append(below);
  window.scrollTo(0, 0);
  try {
    const bar = el.shadowRoot!.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(bar.scrollLeft).toBe(0);
    // Focus the first tab itself: with the bar narrow enough to scroll, el.focus() lands on the
    // scrolling tablist rather than delegating into a tab.
    buttons(el)[0]!.focus();
    const event = new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true });
    buttons(el)[0]!.dispatchEvent(event);
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(buttons(el)[2]);
    expect(bar.scrollLeft).toBeGreaterThan(0);
    expect(window.scrollY).toBe(0);
  } finally {
    window.scrollTo(0, 0);
  }
});

test("shows the selected tab when a narrow page opens directly on a later tab", async () => {
  const el = (await mountThemed(markup)) as WtTabs;
  host.style.width = "220px";
  el.items = items;
  el.value = "routes";
  await el.updateComplete;

  const bar = el.shadowRoot!.querySelector<HTMLElement>('[role="tablist"]')!;
  const selected = buttons(el)[2]!;
  expect(bar.scrollLeft).toBeGreaterThan(0);
  expect(selected.getBoundingClientRect().right).toBeLessThanOrEqual(
    bar.getBoundingClientRect().right,
  );

  el.value = "status";
  await el.updateComplete;
  expect(bar.scrollLeft).toBeLessThan(20);
  expect(buttons(el)[0]!.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    bar.getBoundingClientRect().left,
  );
});

test("carries each tab's own elements along when the tabs are reordered", async () => {
  // The elements follow the tab key rather than the position, so whatever a browser attaches to a
  // node — focus, a scroll offset, a running transition — stays with the tab the reader chose.
  const el = await setup();
  const [status, , routes] = buttons(el);
  const statusPanel = el.shadowRoot!.getElementById(status!.getAttribute("aria-controls")!)!;

  el.items = [items[2]!, items[0]!, items[1]!];
  await el.updateComplete;

  const reordered = buttons(el);
  expect(reordered.map((tab) => tab.dataset.key)).toEqual(["routes", "status", "menus"]);
  expect(reordered[0]).toBe(routes);
  expect(reordered[1]).toBe(status);
  expect(el.shadowRoot!.getElementById(reordered[1]!.getAttribute("aria-controls")!)).toBe(
    statusPanel,
  );
});

test("a click from a tab that has since been removed still reports that tab", async () => {
  // Nothing is selected once the items are gone, so the chosen key is a change like any other —
  // asking an empty list for its current tab must not be an error.
  const el = await setup();
  const menus = buttons(el)[1]!;
  const listener = vi.fn();
  el.addEventListener("wt-tab-change", listener);

  el.items = [];
  await el.updateComplete;
  menus.click();

  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener.mock.calls[0]![0].detail).toEqual({ value: "menus" });
  expect(el.value).toBe("menus");
});

/** A resize is reported after layout and before the next paint, so read a few frames later. */
async function frames(): Promise<void> {
  for (let i = 0; i < 3; i += 1) await frame();
}
function frame(): Promise<unknown> {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}
function tablist(el: WtTabs) {
  return el.shadowRoot!.querySelector<HTMLElement>('[role="tablist"]')!;
}
function expectSelectedInView(el: WtTabs) {
  const selected = buttons(el).find((tab) => tab.getAttribute("aria-selected") === "true")!;
  const strip = tablist(el).getBoundingClientRect();
  const box = selected.getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(strip.left);
  expect(box.right).toBeLessThanOrEqual(strip.right);
}
async function selectLastWide() {
  const el = await setup();
  host.style.width = "900px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  expect(tablist(el).scrollLeft).toBe(0);
  return el;
}
function recordErrors() {
  const errors: string[] = [];
  const record = (event: ErrorEvent) => errors.push(event.message);
  addEventListener("error", record);
  onTestFinished(() => removeEventListener("error", record));
  return errors;
}

test("keeps the selected tab in view when its strip narrows, with no ResizeObserver loop", async () => {
  const el = await selectLastWide();
  const errors = recordErrors();
  host.style.width = "220px";
  await frames();
  expect(tablist(el).scrollWidth).toBeGreaterThan(tablist(el).clientWidth);
  expect(tablist(el).scrollLeft).toBeGreaterThan(0);
  expectSelectedInView(el);
  expect(errors).toEqual([]);
});

test("control: widening a narrowed strip again leaves the selected tab in view", async () => {
  const el = await setup();
  host.style.width = "220px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  const errors = recordErrors();
  host.style.width = "900px";
  await frames();
  expectSelectedInView(el);
  expect(errors).toEqual([]);
});

test("still keeps the selected tab in view after being taken out of the page and put back", async () => {
  const el = await selectLastWide();
  el.remove();
  host.append(el);
  host.style.width = "220px";
  await frames();
  expect(tablist(el).scrollLeft).toBeGreaterThan(0);
  expectSelectedInView(el);
});

test("stops watching its strip when taken out of the page", async () => {
  const el = await selectLastWide();
  const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
  onTestFinished(() => disconnect.mockRestore());
  el.remove();
  expect(disconnect).toHaveBeenCalled();
});

test("watches a strip rebuilt after its tabs were emptied and given back", async () => {
  const el = await selectLastWide();
  const old = tablist(el);
  const unobserve = vi.spyOn(ResizeObserver.prototype, "unobserve");
  onTestFinished(() => unobserve.mockRestore());
  el.items = [];
  await el.updateComplete;
  expect(unobserve).toHaveBeenCalledWith(old);
  el.items = items;
  await el.updateComplete;
  await frames();
  expect(tablist(el)).not.toBe(old);
  host.style.width = "220px";
  await frames();
  expect(tablist(el).scrollLeft).toBeGreaterThan(0);
  expectSelectedInView(el);
});

test("does not start watching a strip rebuilt while out of the page until it returns", async () => {
  const el = await selectLastWide();
  el.items = [];
  await el.updateComplete;
  el.remove();
  const observe = vi.spyOn(ResizeObserver.prototype, "observe");
  onTestFinished(() => observe.mockRestore());
  el.items = items;
  await el.updateComplete;
  expect(observe).not.toHaveBeenCalled();
  host.append(el);
  expect(observe).toHaveBeenCalledWith(tablist(el));
  host.style.width = "220px";
  await frames();
  expectSelectedInView(el);
});

test("leaves a strip the reader scrolled where it is when only the label changes", async () => {
  const el = await setup();
  host.style.width = "220px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  const observe = vi.spyOn(ResizeObserver.prototype, "observe");
  onTestFinished(() => observe.mockRestore());
  tablist(el).scrollLeft = 0;
  el.label = "Venue";
  await el.updateComplete;
  await frames();
  expect(tablist(el).scrollLeft).toBe(0);
  expect(observe).not.toHaveBeenCalled();
});

test("leaves a strip the reader scrolled where it is when only its height changes", async () => {
  const el = await setup();
  host.style.width = "220px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  expect(tablist(el).scrollLeft).toBeGreaterThan(0);
  const before = tablist(el).getBoundingClientRect();
  tablist(el).scrollLeft = 0;
  const style = document.createElement("style");
  style.textContent = `wt-tabs::part(tablist) { min-height: ${before.height + 20}px; }`;
  document.head.append(style);
  onTestFinished(() => style.remove());
  await frames();
  const after = tablist(el).getBoundingClientRect();
  expect(after.width).toBe(before.width);
  expect(after.height).toBeGreaterThan(before.height);
  expect(tablist(el).scrollLeft).toBe(0);
});

test("shows the selected tab again when put back in the page at the same width", async () => {
  const el = await setup();
  host.style.width = "220px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  expect(tablist(el).scrollLeft).toBeGreaterThan(0);
  el.remove();
  host.append(el);
  await frames();
  expectSelectedInView(el);
});

test("brings the selected tab back into view when the tabs alone are reordered", async () => {
  const el = await setup();
  host.style.width = "220px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  const scrolled = tablist(el).scrollLeft;
  expect(scrolled).toBeGreaterThan(20);
  el.items = [items[2]!, items[0]!, items[1]!];
  await el.updateComplete;
  expect(tablist(el).scrollLeft).toBeLessThan(scrolled);
  expectSelectedInView(el);
});

test("a marked tab shows a warning triangle after its label and announces the reason", async () => {
  const el = await setup();
  el.items = [items[0]!, { ...items[1]!, marked: "invalid setting" }, items[2]!];
  await el.updateComplete;
  const marked = buttons(el)[1]!;
  const warning = marked.querySelector<SVGElement>(".label + .mark svg");
  expect(warning).not.toBeNull();
  expect(warning!.getAttribute("aria-hidden")).toBe("true");
  expect(warning!.querySelector("path")?.getAttribute("d")).toBe(
    "M12 3 2 21h20L12 3ZM12 9v5m0 3h.01",
  );
  await expect
    .element(page.getByRole("tab", { name: "Menus, invalid setting", exact: true }))
    .toBeInTheDocument();
  await expect.element(page.getByRole("tab", { name: "Status", exact: true })).toBeInTheDocument();
  expect(buttons(el)[0]!.querySelector(".mark")).toBeNull();
});

test("a marked tab uses the danger colour for its label and warning, selected or not", async () => {
  const el = await setup();
  host.style.setProperty("--wt-color-danger", "rgb(130, 20, 30)");
  host.style.setProperty("--wt-color-text-muted", "rgb(90, 90, 90)");
  host.style.setProperty("--wt-color-text", "rgb(0, 0, 0)");
  el.items = [
    { ...items[0]!, marked: "invalid setting" },
    { ...items[1]!, marked: "invalid setting" },
    items[2]!,
  ];
  await el.updateComplete;
  const [selected, unselected, plain] = buttons(el);
  expect(selected!.getAttribute("aria-selected")).toBe("true");
  for (const tab of [selected!, unselected!]) {
    expect(getComputedStyle(tab.querySelector(".label")!).color).toBe("rgb(130, 20, 30)");
    expect(getComputedStyle(tab.querySelector(".mark path")!).stroke).toBe("rgb(130, 20, 30)");
  }
  expect(getComputedStyle(plain!).color).toBe("rgb(90, 90, 90)");
});

/** Resolves after the frame the strip's next scroll event asks for, in which the strip measures. */
async function scrollStrip(el: WtTabs, to: number): Promise<void> {
  const strip = tablist(el);
  const scrolled = new Promise((resolve) =>
    strip.addEventListener("scroll", () => void frame().then(resolve), { once: true }),
  );
  strip.scrollLeft = to;
  await scrolled;
}
/** Resolves once a ResizeObserver made after the component's has seen the strip at `width`. */
async function resizeStrip(el: WtTabs, width: string): Promise<void> {
  const strip = tablist(el);
  const before = strip.getBoundingClientRect().width;
  await new Promise<void>((resolve) => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry!.contentRect.width === before) return;
      observer.disconnect();
      resolve();
    });
    observer.observe(strip);
    host.style.width = width;
  });
}
function maxScroll(el: WtTabs): number {
  return tablist(el).scrollWidth - tablist(el).clientWidth;
}

function padding(el: WtTabs): number {
  return parseFloat(getComputedStyle(tablist(el)).paddingInlineStart);
}

test("a strip narrower than its tabs reports end at its start, both once a tab is cut at each end, start at its end", async () => {
  const el = await setup();
  host.style.width = "220px";
  await frames();
  expect(maxScroll(el)).toBeGreaterThan(4 * padding(el));
  expect(el.dataset.overflow).toBe("end");
  await scrollStrip(el, padding(el));
  expect(el.dataset.overflow).toBe("end");
  await scrollStrip(el, padding(el) + 1);
  expect(el.dataset.overflow).toBe("both");
  await scrollStrip(el, maxScroll(el) - padding(el) - 1);
  expect(el.dataset.overflow).toBe("both");
  await scrollStrip(el, maxScroll(el) - padding(el));
  expect(el.dataset.overflow).toBe("start");
  await scrollStrip(el, maxScroll(el));
  expect(el.dataset.overflow).toBe("start");
  await scrollStrip(el, 0);
  expect(el.dataset.overflow).toBe("end");
});

test("a strip its tabs fit reports no overflow, and stops reporting it when widened", async () => {
  const el = await setup();
  host.style.width = "900px";
  await frames();
  expect(maxScroll(el)).toBe(0);
  expect(el.hasAttribute("data-overflow")).toBe(false);
  await resizeStrip(el, "220px");
  expect(el.dataset.overflow).toBe("end");
  await resizeStrip(el, "900px");
  expect(el.hasAttribute("data-overflow")).toBe(false);
});

test("reports overflow again when its tabs change at the same width, and none once they are gone", async () => {
  const el = await setup();
  host.style.width = "220px";
  await frames();
  expect(el.dataset.overflow).toBe("end");
  el.items = [items[0]!];
  await el.updateComplete;
  expect(el.hasAttribute("data-overflow")).toBe(false);
  el.items = items;
  await el.updateComplete;
  expect(el.dataset.overflow).toBe("end");
  el.items = [];
  await el.updateComplete;
  expect(el.hasAttribute("data-overflow")).toBe(false);
});

test("a strip opened on its last tab reports the cut at its start", async () => {
  const el = await setup();
  host.style.width = "220px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  expect(Math.abs(tablist(el).scrollLeft)).toBeGreaterThan(0);
  expect(el.dataset.overflow).toBe("start");
});

test("right to left, the strip reports end at its start and start at its far end", async () => {
  const el = await setup();
  host.dir = "rtl";
  host.style.width = "220px";
  await frames();
  expect(tablist(el).scrollLeft).toBe(0);
  expect(el.dataset.overflow).toBe("end");
  await scrollStrip(el, -padding(el) - 1);
  expect(el.dataset.overflow).toBe("both");
  await scrollStrip(el, -maxScroll(el));
  expect(el.dataset.overflow).toBe("start");
});

function fade(el: WtTabs): string {
  return getComputedStyle(tablist(el)).maskImage;
}
/** The faded width at each cut end, read from the strip's mask. */
function fadeStops(el: WtTabs): number[] {
  return [...fade(el).matchAll(/rgb\([\d, ]+\) (?:calc\(100% - )?([\d.]+)px/g)].map((match) =>
    Number(match[1]),
  );
}

test("fades only the cut end of the strip, over twice the space-6 token", async () => {
  const el = await setup();
  host.style.setProperty("--wt-space-6", "13px");
  host.style.setProperty("--wt-color-bg", "rgb(1, 2, 3)");
  host.style.width = "900px";
  await frames();
  expect(fade(el)).toBe("none");
  await resizeStrip(el, "220px");
  expect(fade(el)).toBe(
    "linear-gradient(to right, rgba(0, 0, 0, 0) 0px, rgb(1, 2, 3) 0px, rgb(1, 2, 3) calc(100% - 26px), rgba(0, 0, 0, 0) 100%)",
  );
  await scrollStrip(el, padding(el) + 1);
  expect(fade(el)).toBe(
    "linear-gradient(to right, rgba(0, 0, 0, 0) 0px, rgb(1, 2, 3) 26px, rgb(1, 2, 3) calc(100% - 26px), rgba(0, 0, 0, 0) 100%)",
  );
  await scrollStrip(el, maxScroll(el));
  expect(fade(el)).toBe(
    "linear-gradient(to right, rgba(0, 0, 0, 0) 0px, rgb(1, 2, 3) 26px, rgb(1, 2, 3) 100%, rgba(0, 0, 0, 0) 100%)",
  );
});

test("right to left, the fade runs from the right, where the strip starts", async () => {
  const el = await setup();
  host.dir = "rtl";
  host.style.width = "220px";
  await frames();
  expect(el.dataset.overflow).toBe("end");
  expect(fade(el)).toMatch(/^linear-gradient\(to left, /);
});

test("a marked tab keeps its colour under the fade, which masks the strip and not the tab", async () => {
  const el = await setup();
  host.style.setProperty("--wt-color-danger", "rgb(130, 20, 30)");
  host.style.width = "220px";
  el.items = [items[0]!, items[1]!, { ...items[2]!, marked: "invalid setting" }];
  await el.updateComplete;
  await frames();
  expect(el.dataset.overflow).toBe("end");
  const marked = buttons(el)[2]!;
  expect(getComputedStyle(marked).color).toBe("rgb(130, 20, 30)");
  expect(getComputedStyle(marked).maskImage).toBe("none");
  expect(getComputedStyle(marked).opacity).toBe("1");
  expect(fade(el)).not.toBe("none");
});

function fadeWidth(el: WtTabs): number {
  return 2 * parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-6"));
}
/** The selected tab lies clear of each faded end, so no part of it is drawn faint. A fade is
 * never wider than half the room beside the tab. */
function expectSelectedClearOfFade(el: WtTabs) {
  expectSelectedInView(el);
  const selected = buttons(el).find((tab) => tab.getAttribute("aria-selected") === "true")!;
  const strip = tablist(el).getBoundingClientRect();
  const box = selected.getBoundingClientRect();
  const fade = Math.min(fadeWidth(el), (strip.width - box.width) / 2);
  const rtl = getComputedStyle(tablist(el)).direction === "rtl";
  const overflow = el.dataset.overflow ?? "";
  const leftCut = ["both", rtl ? "end" : "start"].includes(overflow);
  const rightCut = ["both", rtl ? "start" : "end"].includes(overflow);
  if (leftCut) expect(box.left).toBeGreaterThanOrEqual(strip.left + fade - 1);
  if (rightCut) expect(box.right).toBeLessThanOrEqual(strip.right - fade + 1);
}

test.each(["ltr", "rtl"] as const)(
  "%s, a selected middle tab stops clear of the fade, leaving its neighbours under it",
  async (dir) => {
    const el = await setup();
    host.dir = dir;
    host.style.width = "260px";
    await frames();
    for (const key of ["menus", "status", "routes", "menus"]) {
      el.value = key;
      await el.updateComplete;
      await frames();
      expectSelectedClearOfFade(el);
    }
    expect(el.dataset.overflow).toBe("both");
  },
);

test.each(["ltr", "rtl"] as const)(
  "%s, a middle tab brought in from the far end stops the fade's width short of the near end, read from the token",
  async (dir) => {
    const el = await setup();
    host.dir = dir;
    host.style.setProperty("--wt-space-6", "20px");
    host.style.width = "260px";
    el.value = "routes";
    await el.updateComplete;
    await frames();
    el.value = "menus";
    await el.updateComplete;
    await frames();
    const strip = tablist(el).getBoundingClientRect();
    const box = buttons(el)[1]!.getBoundingClientRect();
    expect(el.dataset.overflow).toBe("both");
    // The strip stops at a whole pixel, so the tab lands up to a pixel clear of the fade.
    const short = dir === "ltr" ? box.left - strip.left : strip.right - box.right;
    expect(short).toBeGreaterThanOrEqual(40);
    expect(short).toBeLessThan(41);
  },
);

const longMiddle = [
  { key: "a", label: "Alpha" },
  { key: "b", label: "Puntos de seguimiento largo" },
  { key: "c", label: "Charlie" },
  { key: "d", label: "Delta" },
];
/** Selects the long middle tab from `from` in a strip `slack` px wider than that tab. */
async function middleWithSlack(dir: "ltr" | "rtl", slack: number, from: string) {
  const el = (await mountThemed(
    `<wt-tabs label="Probe"><p slot="a">A</p><p slot="b">B</p></wt-tabs>`,
  )) as WtTabs;
  el.items = longMiddle;
  host.dir = dir;
  host.style.width = "1200px";
  el.value = "b";
  await el.updateComplete;
  await frames();
  host.style.width = `${buttons(el)[1]!.getBoundingClientRect().width + slack}px`;
  el.value = from;
  await el.updateComplete;
  await frames();
  el.value = "b";
  await el.updateComplete;
  await frames();
  return el;
}

describe.each(["ltr", "rtl"] as const)("%s, a middle tab nearly as wide as the strip", (dir) => {
  test.each([
    [20, "a"],
    [20, "d"],
    [40, "a"],
    [40, "d"],
    [80, "a"],
    [80, "d"],
    [120, "a"],
    [120, "d"],
  ] as const)("shows whole with %s px to spare, chosen after %s", async (slack, from) => {
    const el = await middleWithSlack(dir, slack, from);
    const strip = tablist(el).getBoundingClientRect();
    const box = buttons(el)[1]!.getBoundingClientRect();
    expect(tablist(el).scrollWidth).toBeGreaterThan(tablist(el).clientWidth);
    expect(box.left).toBeGreaterThanOrEqual(strip.left - 1);
    expect(box.right).toBeLessThanOrEqual(strip.right + 1);
  });
});

test.each(["ltr", "rtl"] as const)(
  "%s, in a strip with little room beside the selected tab, the fade narrows to leave that tab clear",
  async (dir) => {
    const el = await middleWithSlack(dir, 40, "a");
    const strip = tablist(el).getBoundingClientRect();
    const box = buttons(el)[1]!.getBoundingClientRect();
    expect(el.dataset.overflow).toBe("both");
    const room = strip.width - box.width;
    const stops = fadeStops(el);
    expect(stops).toHaveLength(2);
    for (const stop of stops) expect(stop).toBeLessThanOrEqual(room / 2 + 0.5);
    expect(box.left - strip.left).toBeGreaterThanOrEqual(stops[0]! - 1);
    expect(strip.right - box.right).toBeGreaterThanOrEqual(stops[1]! - 1);
  },
);

test("control: in a roomy strip the fade keeps its full width", async () => {
  const el = await middleWithSlack("ltr", 160, "a");
  expect(tablist(el).scrollWidth).toBeGreaterThan(tablist(el).clientWidth);
  expect(fade(el)).toContain(` ${fadeWidth(el)}px`);
});

test("scrolling measures the strip once per frame, and never the tabs' boxes", async () => {
  const el = await setup();
  host.style.width = "220px";
  await frames();
  const strip = tablist(el);
  const styleReads = vi.spyOn(window, "getComputedStyle");
  const boxReads = vi.spyOn(Element.prototype, "getBoundingClientRect");
  onTestFinished(() => {
    styleReads.mockRestore();
    boxReads.mockRestore();
  });
  for (let i = 0; i < 3; i += 1) strip.dispatchEvent(new Event("scroll"));
  await frame();
  expect(styleReads.mock.calls.filter(([read]) => read === strip)).toHaveLength(1);
  expect(boxReads).not.toHaveBeenCalled();
});

test("a scroll just before the strip leaves the page leaves its overflow mark as it was", async () => {
  const el = await setup();
  host.style.width = "220px";
  await frames();
  expect(el.dataset.overflow).toBe("end");
  tablist(el).dispatchEvent(new Event("scroll"));
  el.remove();
  await frames();
  expect(el.dataset.overflow).toBe("end");
});

test("a strip put back in the page after a scroll was pending still reports a later scroll", async () => {
  const el = await setup();
  host.style.width = "220px";
  await frames();
  tablist(el).dispatchEvent(new Event("scroll"));
  el.remove();
  host.append(el);
  await frames();
  expect(el.dataset.overflow).toBe("end");
  await scrollStrip(el, maxScroll(el));
  expect(el.dataset.overflow).toBe("start");
});

function roomBesideSelected(el: WtTabs): number {
  const selected = buttons(el).find((tab) => tab.getAttribute("aria-selected") === "true")!;
  return tablist(el).getBoundingClientRect().width - selected.getBoundingClientRect().width;
}
/** The last tab selected in a 260 px strip, where the room beside it narrows the fade. */
async function selectedWithLittleRoom(list: readonly { key: string; label: string }[] = items) {
  const el = await setup();
  el.items = list;
  host.style.width = "260px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  expect(el.dataset.overflow).toBe("start");
  const [stop] = fadeStops(el);
  expect(stop).toBeGreaterThan(10);
  expect(stop).toBeCloseTo(roomBesideSelected(el) / 2, 0);
  return { el, stop: stop! };
}

test.each([
  ["font-size", "22px"],
  ["padding-inline", "40px"],
])(
  "a selected tab that grows by its %s, in a strip whose width stays, narrows the fade to half the room beside it",
  async (property, value) => {
    const { el, stop } = await selectedWithLittleRoom();
    const width = tablist(el).getBoundingClientRect().width;
    buttons(el)[2]!.style.setProperty(property, value);
    await frames();
    expect(tablist(el).getBoundingClientRect().width).toBe(width);
    const room = roomBesideSelected(el);
    expect(room / 2).toBeLessThan(stop - 1);
    expect(fadeStops(el)[0]).toBeCloseTo(Math.max(0, room / 2), 0);
  },
);

test("a selected tab whose label grows, with the same list of tabs, narrows the fade to half the room beside it", async () => {
  const own = items.map((item) => ({ ...item }));
  const { el, stop } = await selectedWithLittleRoom(own);
  own[2]!.label = "Preparation routing and stations";
  el.requestUpdate();
  await el.updateComplete;
  await frames();
  const room = roomBesideSelected(el);
  expect(room / 2).toBeLessThan(stop - 1);
  expect(fadeStops(el)[0]).toBeCloseTo(Math.max(0, room / 2), 0);
});

test("control: a selected tab that shrinks back widens the fade again", async () => {
  const { el, stop } = await selectedWithLittleRoom();
  buttons(el)[2]!.style.fontSize = "17px";
  await frames();
  expect(fadeStops(el)[0]).toBeLessThan(stop - 1);
  buttons(el)[2]!.style.fontSize = "";
  await frames();
  expect(fadeStops(el)).toEqual([stop]);
});

test("a selected tab that grows after the strip was taken out of the page and put back narrows the fade", async () => {
  const { el, stop } = await selectedWithLittleRoom();
  el.remove();
  host.append(el);
  await frames();
  buttons(el)[2]!.style.fontSize = "17px";
  await frames();
  const room = roomBesideSelected(el);
  expect(room / 2).toBeLessThan(stop - 1);
  expect(fadeStops(el)[0]).toBeCloseTo(Math.max(0, room / 2), 0);
});

test("a selected tab that grows leaves a strip the reader scrolled where it is", async () => {
  const { el } = await selectedWithLittleRoom();
  tablist(el).scrollLeft = 0;
  await frames();
  buttons(el)[2]!.style.fontSize = "22px";
  await frames();
  expect(tablist(el).scrollLeft).toBe(0);
});

function selectedTab(el: WtTabs) {
  return buttons(el).find((tab) => tab.getAttribute("aria-selected") === "true")!;
}
function expectWholeSelectedFits(el: WtTabs, width: number) {
  const strip = tablist(el).getBoundingClientRect();
  expect(strip.width).toBe(width);
  expect(selectedTab(el).getBoundingClientRect().width).toBeLessThanOrEqual(strip.width);
  expectSelectedInView(el);
}
/** Runs `grow` and checks the selected tab got wider and the strip scrolled further from its start. */
async function expectGrowthScrolledIn(el: WtTabs, grow: () => Promise<void>) {
  const width = tablist(el).getBoundingClientRect().width;
  const tabBefore = selectedTab(el).getBoundingClientRect().width;
  const scrollBefore = Math.abs(tablist(el).scrollLeft);
  await grow();
  expect(selectedTab(el).getBoundingClientRect().width).toBeGreaterThan(tabBefore);
  expect(Math.abs(tablist(el).scrollLeft)).toBeGreaterThan(scrollBefore);
  expectWholeSelectedFits(el, width);
}
async function relabelSelected(el: WtTabs, own: { label: string }[], label: string) {
  own[2]!.label = label;
  el.requestUpdate();
  await el.updateComplete;
  await frames();
}

test("a selected tab that grows by its font-size, in a strip whose width stays, is scrolled back so all of it is in view", async () => {
  const { el } = await selectedWithLittleRoom();
  await expectGrowthScrolledIn(el, async () => {
    buttons(el)[2]!.style.fontSize = "18px";
    await frames();
  });
});

test("a selected tab whose label grows, with the same list of tabs, is scrolled back so all of it is in view", async () => {
  const own = items.map((item) => ({ ...item }));
  const { el } = await selectedWithLittleRoom(own);
  await expectGrowthScrolledIn(el, () => relabelSelected(el, own, "Preparation routes too"));
});

test.each(["ltr", "rtl"] as const)(
  "%s, a selected tab that shrinks, pulling the strip back to its new end, and then grows is scrolled back so all of it is in view",
  async (dir) => {
    const own = items.map((item) => ({ ...item }));
    const { el } = await selectedWithLittleRoom(own);
    host.dir = dir;
    el.requestUpdate("value");
    await el.updateComplete;
    await frames();
    const shown = Math.abs(tablist(el).scrollLeft);
    await relabelSelected(el, own, "Prep");
    expect(Math.abs(tablist(el).scrollLeft)).toBeLessThan(shown);
    await expectGrowthScrolledIn(el, () => relabelSelected(el, own, "Preparation routes too"));
  },
);

// Chromium rounds scrollWidth to the nearest pixel but cuts a right-to-left strip's far-end scroll
// position toward zero, so a strip pulled back to an end of 70.69 px reports 70 against an end of
// 71, the position it was left at. The widths are fixed before the tab is selected: with labels
// wide enough, the strip would start at its end, already past that position.
test("rtl, a selected tab that shrinks, pulling the strip back a pixel to an end it rounds up to where it was, and then grows is scrolled back so all of it is in view", async () => {
  const el = await setup();
  host.dir = "rtl";
  host.style.width = "300px";
  const [first, second, selected] = buttons(el);
  first!.style.width = "100px";
  second!.style.width = "100px";
  selected!.style.width = "150.7px";
  el.value = "routes";
  await el.updateComplete;
  await frames();
  const shown = Math.abs(tablist(el).scrollLeft);
  selected!.style.width = "146.7px";
  await frames();
  expect(Math.abs(tablist(el).scrollLeft)).toBe(shown - 1);
  expect(maxScroll(el)).toBe(shown);
  await expectGrowthScrolledIn(el, async () => {
    selected!.style.width = "180px";
    await frames();
  });
});

test("a selected tab that shrinks leaves a strip the reader scrolled to its start where it is", async () => {
  const { el } = await selectedWithLittleRoom();
  const shown = tablist(el).scrollLeft;
  await scrollStrip(el, 0);
  buttons(el)[2]!.style.fontSize = "13px";
  await frames();
  expect(maxScroll(el)).toBeLessThan(shown);
  expect(maxScroll(el)).toBeGreaterThan(1);
  expect(tablist(el).scrollLeft).toBe(0);
});

test("a selected tab that shrinks leaves a strip the reader scrolled to its far end at that end", async () => {
  const el = await setup();
  host.style.width = "220px";
  el.value = "menus";
  await el.updateComplete;
  await frames();
  const shown = tablist(el).scrollLeft;
  await scrollStrip(el, maxScroll(el));
  const end = maxScroll(el);
  expect(end).toBeGreaterThan(shown + 5);
  buttons(el)[1]!.style.fontSize = "13px";
  await frames();
  expect(maxScroll(el)).toBeLessThan(end);
  expect(maxScroll(el)).toBeGreaterThan(shown);
  expect(tablist(el).scrollLeft).toBe(maxScroll(el));
});

test("stops watching a tab once another is selected, and watches the new one", async () => {
  const { el } = await selectedWithLittleRoom();
  const old = buttons(el)[2]!;
  const observe = vi.spyOn(ResizeObserver.prototype, "observe");
  const unobserve = vi.spyOn(ResizeObserver.prototype, "unobserve");
  onTestFinished(() => {
    observe.mockRestore();
    unobserve.mockRestore();
  });
  el.value = "status";
  await el.updateComplete;
  expect(unobserve).toHaveBeenCalledWith(old);
  expect(observe).toHaveBeenCalledWith(buttons(el)[0], { box: "border-box" });
});

test("Tab from the selected tab goes straight to the first control in its panel", async () => {
  const el = (await mountThemed(
    `<wt-tabs label="Product"><div slot="plain"><p>Notes</p><button id="first">First</button></div><div slot="field"><wt-input label="Name"></wt-input></div><div slot="text">Only text</div></wt-tabs>`,
  )) as WtTabs;
  el.items = [
    { key: "plain", label: "Plain" },
    { key: "field", label: "Field" },
    { key: "text", label: "Text" },
  ];
  await el.updateComplete;
  buttons(el)[0]!.focus();
  await userEvent.tab();
  expect(document.activeElement!.id).toBe("first");
  await userEvent.click(page.elementLocator(buttons(el)[1]!));
  await userEvent.tab();
  expect(document.activeElement).toBe(el.querySelector("wt-input"));
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(el.shadowRoot!.activeElement).toBe(buttons(el)[1]);
  await userEvent.click(page.elementLocator(buttons(el)[2]!));
  await userEvent.tab();
  expect(el.shadowRoot!.activeElement!.getAttribute("role")).toBe("tabpanel");
});

test("selecting a tab keeps every tab's width and position, though its label turns bold", async () => {
  const el = (await mountThemed(
    `<wt-tabs label="Product"><div slot="a">a</div><div slot="b">b</div><div slot="c">c</div></wt-tabs>`,
  )) as WtTabs;
  el.items = [
    { key: "a", label: "Allergens and dietary" },
    { key: "b", label: "Availability windows" },
    { key: "c", label: "Prices", help: { label: "About prices", text: "Prices help." } },
  ];
  await el.updateComplete;
  const strip = el.shadowRoot!.querySelector<HTMLElement>('[role="tablist"]')!;
  const boxes = () =>
    buttons(el).map((tab) => {
      const box = tab.getBoundingClientRect();
      return [box.left + strip.scrollLeft, box.width];
    });
  const before = boxes();
  for (const key of ["b", "c"]) {
    el.value = key;
    await el.updateComplete;
    const selected = el.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
    expect(getComputedStyle(selected).fontWeight).not.toBe(
      getComputedStyle(buttons(el)[0]!).fontWeight,
    );
    expect(boxes()).toEqual(before);
  }
  await expect
    .element(page.elementLocator(buttons(el)[1]!))
    .toHaveAccessibleName("Availability windows");
});

async function panelHolding(content: string) {
  const el = (await mountThemed(
    `<wt-tabs label="Product"><section slot="a"><p>Notes</p>${content}</section></wt-tabs>`,
  )) as WtTabs;
  el.items = [{ key: "a", label: "A" }];
  await el.updateComplete;
  buttons(el)[0]!.focus();
  await userEvent.tab();
  return el;
}

test.each([
  ["a hidden input", '<input type="hidden" name="id">'],
  ["a button inside a hidden element", "<div hidden><button>Hidden</button></div>"],
  ["a button inside an inert element", "<div inert><button>Inert</button></div>"],
  ["a button shown nowhere", '<button style="display: none">Gone</button>'],
  ["an invisible button", '<button style="visibility: hidden">Invisible</button>'],
  ["text that cannot be edited", '<p contenteditable="false">Fixed</p>'],
  ["a link with no address", "<a>Nowhere</a>"],
  ["a disabled button", "<button disabled>Off</button>"],
  ["a button taken out of the tab order", '<button tabindex="-1">Skipped</button>'],
])("a panel holding text and %s is a Tab stop of its own", async (_, content) => {
  const el = await panelHolding(content);
  expect(el.shadowRoot!.activeElement!.getAttribute("role")).toBe("tabpanel");
});

test.each([
  ["a details summary", "<details><summary>More</summary><p>Hidden</p></details>", "summary"],
  ["editable text", "<p contenteditable>Edit me</p>", "[contenteditable]"],
  ["a link", '<a href="#notes">Notes</a>', "a"],
])("a panel holding %s gives Tab to it, not to the panel", async (_, content, selector) => {
  const el = await panelHolding(content);
  expect(document.activeElement).toBe(el.querySelector(selector));
  expect(el.shadowRoot!.querySelector('[role="tabpanel"]')!.hasAttribute("tabindex")).toBe(false);
});

test("a panel whose only control sits in a shadow root inside a shadow root gives Tab to it", async () => {
  const el = (await mountThemed(
    `<wt-tabs label="Product"><section slot="a"><p>Notes</p><div></div></section></wt-tabs>`,
  )) as WtTabs;
  el.items = [{ key: "a", label: "A" }];
  await el.updateComplete;
  const inner = document.createElement("div");
  el.querySelector("section > div")!.attachShadow({ mode: "open" }).append(inner);
  const control = document.createElement("button");
  inner.attachShadow({ mode: "open" }).append(control);
  buttons(el)[0]!.focus();
  await userEvent.tab();
  expect(inner.shadowRoot!.activeElement).toBe(control);
});

test("a panel that gains or loses its control after the strip drew is rechecked as focus arrives and before Tab leaves", async () => {
  const el = (await mountThemed(
    `<wt-tabs label="Product"><section slot="a"><p>Notes</p></section></wt-tabs>`,
  )) as WtTabs;
  el.items = [{ key: "a", label: "A" }];
  await el.updateComplete;
  const panel = el.shadowRoot!.querySelector<HTMLElement>('[role="tabpanel"]')!;
  const section = el.querySelector("section")!;
  buttons(el)[0]!.focus();
  const control = document.createElement("button");
  section.append(control);
  await userEvent.tab();
  expect(document.activeElement).toBe(control);

  control.blur();
  control.remove();
  expect(panel.hasAttribute("tabindex")).toBe(false);
  buttons(el)[0]!.focus();
  expect(panel.tabIndex).toBe(0);
});

test("Shift+Tab from after the strip reaches a panel with nothing to focus", async () => {
  const wrapper = await mountThemed(
    `<div><wt-tabs label="Product"><div slot="text">Only text</div></wt-tabs><button id="after">After</button></div>`,
  );
  const el = wrapper.querySelector<WtTabs>("wt-tabs")!;
  el.items = [{ key: "text", label: "Text" }];
  await el.updateComplete;
  wrapper.querySelector<HTMLButtonElement>("#after")!.focus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(el.shadowRoot!.activeElement!.getAttribute("role")).toBe("tabpanel");
});
