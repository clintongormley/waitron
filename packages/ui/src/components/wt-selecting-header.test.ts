import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, frames, mount, mountInShadowRoot } from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import type { WtSelectingHeader } from "./wt-selecting-header.js";
import "./wt-selecting-header.js";

afterEach(cleanup);

const region = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>('[role="status"]')!;
const cancel = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>("wt-button");
// The bar's observer reports after the first frame's layout and acts in its next frame, after
// callbacks queued earlier in that frame, so only the third frame waited for comes after it acts.
const pastObserversLook = () => frames(3);

it("keeps an empty status region in the accessibility tree and takes no height while closed", async () => {
  const el = await mount('<wt-selecting-header label="3 selected" cancel-label="Cancel">');
  expect(region(el).textContent!.trim()).toBe("");
  expect(getComputedStyle(region(el)).display).not.toBe("none");
  expect(page.getByRole("status").query()).toBe(region(el));
  expect(cancel(el)).toBeNull();
  expect(el.getBoundingClientRect().height).toBe(0);
});

it("puts the label into the region that was already there when it opens, and draws the bar", async () => {
  const el = (await mount(
    '<wt-selecting-header label="1 selected" cancel-label="Cancel">',
  )) as WtSelectingHeader;
  const before = region(el);
  el.open = true;
  await el.updateComplete;
  expect(region(el)).toBe(before);
  expect(before.textContent!.trim()).toBe("1 selected");
  expect(el.hasAttribute("open")).toBe(true);
  expect(cancel(el)!.textContent!.trim()).toBe("Cancel");
  expect(el.getBoundingClientRect().height).toBe(56);
});

/** What each CSS value computes to beside `el`, in its theme. */
const resolved = (el: Element, property: string, value: string): string => {
  const probe = document.createElement("span");
  probe.style.setProperty(property, value);
  el.parentElement!.append(probe);
  const read = getComputedStyle(probe).getPropertyValue(property);
  probe.remove();
  return read;
};
const colour = (el: Element, token: string) =>
  resolved(el, "background-color", `var(--wt-color-${token})`);
const inner = (el: Element, selector: string) =>
  el.shadowRoot!.querySelector(selector)!.shadowRoot!.querySelector("button")!;
const clear = "rgba(0, 0, 0, 0)";

describe.each(["light", "dark"] as const)("painted from tokens (%s theme)", (theme) => {
  it.each([
    ["till", "surface-lifted", 56, "0px"],
    ["dashboard", "row-selected", 52, "8px"],
  ])(
    "draws the %s bar in its ticked rows' colour, with Cancel in teal words and no line",
    async (layout, background, height, radius) => {
      const el = await mountThemed(
        `<wt-selecting-header layout="${layout}" open label="3 selected" cancel-label="Cancel">`,
        theme,
      );
      el.parentElement!.style.inlineSize = "900px";
      await pastObserversLook();
      const bar = getComputedStyle(el);
      expect(bar.backgroundColor).toBe(colour(el, background));
      expect(bar.borderTopLeftRadius).toBe(radius);
      expect(el.getBoundingClientRect().height).toBe(height);
      const title = getComputedStyle(region(el));
      expect(title.color).toBe(colour(el, "text"));
      expect(title.fontSize).toBe(resolved(el, "font-size", "var(--wt-font-size-md)"));
      expect(title.fontWeight).toBe(resolved(el, "font-weight", "var(--wt-font-weight-bold)"));
      const button = getComputedStyle(inner(el, '[part="cancel"]'));
      expect(button.color).toBe(colour(el, "primary-text"));
      expect(button.backgroundColor).toBe(clear);
      expect(button.borderTopColor).toBe(clear);
      expect(button.height).toBe("44px");
    },
  );

  it("draws ordinary white buttons, and Delete in red words and a red line", async () => {
    const el = await dashboardBar(theme);
    el.parentElement!.style.inlineSize = "350px";
    el.actions = [
      { id: "move", label: "Move to…" },
      { id: "available", label: "Mark available" },
      { id: "delete", label: "Delete", destructive: true },
    ];
    el.open = true;
    await el.updateComplete;
    const paint = (button: Element) => {
      const { color, backgroundColor, borderTopColor, borderTopWidth } = getComputedStyle(button);
      return [color, backgroundColor, borderTopColor, borderTopWidth];
    };
    const surface = colour(el, "surface");
    const ordinary = [colour(el, "text"), surface, colour(el, "border"), "1px"];
    const red = [colour(el, "danger"), surface, colour(el, "danger"), "1px"];
    expect(paint(inner(el, '[data-test="move"]'))).toEqual(ordinary);
    expect(paint(inner(el, "wt-row-actions"))).toEqual(ordinary);
    expect(paint(inner(el, '[data-test="delete"]'))).toEqual(red);
    await page.getByRole("button", { name: "Delete" }).hover();
    expect(paint(inner(el, '[data-test="delete"]'))).toEqual(red);
  });

  it("fades a Delete that cannot be pressed to 0.7, whether or not anything is ticked", async () => {
    const el = await dashboardBar(theme);
    el.actions = [{ id: "delete", label: "Delete", destructive: true, disabled: true }];
    el.open = true;
    for (const label of ["0 selected", "2 selected"]) {
      el.label = label;
      await el.updateComplete;
      const remove = getComputedStyle(inner(el, '[data-test="delete"]'));
      expect(remove.opacity).toBe("0.7");
      expect(remove.color).toBe(colour(el, "danger"));
      expect(remove.backgroundColor).toBe(colour(el, "surface"));
      expect(remove.borderTopColor).toBe(colour(el, "danger"));
    }
    el.actions = [{ ...el.actions[0]!, loading: true }];
    await el.updateComplete;
    expect(getComputedStyle(inner(el, '[data-test="delete"]')).opacity).toBe("1");
  });

  it("draws the ordinary keyboard focus ring on Cancel, an action, More and the tick box", async () => {
    const el = await dashboardBar(theme);
    el.parentElement!.style.inlineSize = "350px";
    el.actions = [
      { id: "move", label: "Move to…" },
      { id: "available", label: "Mark available" },
    ];
    Object.assign(el, { open: true, selectAllLabel: "Select all", selectableCount: 3 });
    await el.updateComplete;
    for (const control of [
      () => inner(el, '[part="cancel"]'),
      () => inner(el, '[data-test="move"]'),
      () => inner(el, "wt-row-actions"),
      () => el.shadowRoot!.querySelector(".tick-box")!,
    ]) {
      await userEvent.tab();
      const ring = getComputedStyle(control());
      expect([ring.outlineStyle, ring.outlineWidth]).toEqual(["solid", "2px"]);
      expect(ring.outlineColor).toBe(colour(el, "focus"));
    }
  });

  it("covers what passes behind its rounded corners with the colour behind it", async () => {
    const el = await dashboardBar(theme);
    el.open = true;
    await el.updateComplete;
    expect(getComputedStyle(el).boxShadow).toBe(`${colour(el, "bg")} 0px 0px 0px 4px`);
    el.parentElement!.style.setProperty("--wt-form-actions-surface", "var(--wt-color-surface)");
    expect(getComputedStyle(el).boxShadow).toBe(`${colour(el, "surface")} 0px 0px 0px 4px`);
  });
});

it("puts secondary actions under More at phone width and sends the chosen action once", async () => {
  const el = (await mount(
    '<wt-selecting-header layout="dashboard" open label="2 selected" cancel-label="Cancel" more-label="More actions">',
  )) as WtSelectingHeader;
  el.style.inlineSize = "350px";
  el.actions = [
    { id: "move", label: "Move to…" },
    { id: "available", label: "Mark available" },
    { id: "delete", label: "Delete", destructive: true },
  ];
  const activated: unknown[] = [];
  el.parentElement!.addEventListener("wt-selecting-action", (event) => {
    activated.push((event as CustomEvent).detail);
  });

  await vi.waitFor(() =>
    expect(page.getByRole("button", { name: "More actions" }).query()).not.toBeNull(),
  );
  const trigger = page.getByRole("button", { name: "More actions" }).element();
  const dots = trigger.querySelector("wt-icon")!;
  expect(dots.shadowRoot!.querySelector("svg path")).not.toBeNull();
  expect(getComputedStyle(dots).color).toBe(getComputedStyle(trigger).color);
  expect(page.getByRole("button", { name: "Mark available" }).query()).toBeNull();
  const move = page.getByRole("button", { name: "Move to…" }).element();
  const remove = page.getByRole("button", { name: "Delete" }).element();
  const exit = page.getByRole("button", { name: "Cancel" }).element();
  const count = region(el).getBoundingClientRect();
  expect(exit.getBoundingClientRect().top).toBeLessThan(count.bottom);
  expect(move.getBoundingClientRect().top).toBeGreaterThanOrEqual(count.bottom);
  expect(remove.getBoundingClientRect().left).toBeGreaterThan(move.getBoundingClientRect().left);
  await page.getByRole("button", { name: "Move to…" }).click();
  expect(move.matches(":focus")).toBe(true);
  expect(activated).toEqual([{ action: "move" }]);
  el.focusAction("delete");
  expect(remove.matches(":focus")).toBe(true);
  expect(activated).toEqual([{ action: "move" }]);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Mark available" }).click();
  expect(activated).toEqual([{ action: "move" }, { action: "available" }]);
  expect(page.getByRole("menuitem", { name: "Mark available" }).query()).toBeNull();

  el.actions = el.actions.map((action) =>
    action.id === "available" ? { ...action, loading: true } : action,
  );
  await el.updateComplete;
  const more = el.shadowRoot!.querySelector("wt-row-actions")!;
  expect(more.querySelector('wt-spinner[slot="badge"]')).not.toBeNull();
  let cancelled = 0;
  el.addEventListener("wt-selecting-cancel", () => cancelled++);
  await page.getByRole("button", { name: "More actions" }).click();
  const running = page.getByRole("menuitem", { name: "Mark available" }).element();
  expect(running.getAttribute("aria-busy")).toBe("true");
  expect(running.querySelector("wt-spinner")).not.toBeNull();
  await userEvent.keyboard("{Escape}");
  expect(page.getByRole("menuitem", { name: "Mark available" }).query()).toBeNull();
  expect(cancelled).toBe(0);

  el.style.inlineSize = "900px";
  await expect.element(page.getByRole("button", { name: "Mark available" })).toBeVisible();
  expect(page.getByRole("button", { name: "More actions" }).query()).toBeNull();
});

it("opens in a narrow pane already in its two-row layout, with no frame drawn wide first", async () => {
  const el = (await mount(
    '<wt-selecting-header layout="dashboard" label="2 selected" cancel-label="Cancel" more-label="More actions">',
  )) as WtSelectingHeader;
  el.parentElement!.style.inlineSize = "378px";
  el.actions = [
    { id: "move", label: "Move to…" },
    { id: "delete", label: "Delete", destructive: true },
  ];
  el.open = true;
  await el.updateComplete;
  expect(el.hasAttribute("data-compact")).toBe(true);
  await pastObserversLook();
  expect(el.hasAttribute("data-compact")).toBe(true);
  const count = region(el).getBoundingClientRect();
  const exit = page.getByRole("button", { name: "Cancel" }).element();
  const move = page.getByRole("button", { name: "Move to…" }).element();
  expect(exit.getBoundingClientRect().top).toBeLessThan(count.bottom);
  expect(move.getBoundingClientRect().top).toBeGreaterThanOrEqual(count.bottom);
});

it("opens in a wide pane on one row straight away", async () => {
  const el = (await mount(
    '<wt-selecting-header layout="dashboard" label="2 selected" cancel-label="Cancel" more-label="More actions">',
  )) as WtSelectingHeader;
  el.parentElement!.style.inlineSize = "900px";
  el.actions = [
    { id: "move", label: "Move to…" },
    { id: "delete", label: "Delete", destructive: true },
  ];
  el.open = true;
  await el.updateComplete;
  expect(el.hasAttribute("data-compact")).toBe(false);
  await pastObserversLook();
  expect(el.hasAttribute("data-compact")).toBe(false);
  const count = region(el).getBoundingClientRect();
  const move = page.getByRole("button", { name: "Move to…" }).element();
  expect(move.getBoundingClientRect().top).toBeLessThan(count.bottom);
});

const dashboardBar = async (theme?: "light" | "dark"): Promise<WtSelectingHeader> => {
  const el = (await mountThemed(
    '<wt-selecting-header layout="dashboard" label="2 selected" cancel-label="Cancel" more-label="More actions">',
    theme,
  )) as WtSelectingHeader;
  el.actions = [
    { id: "move", label: "Move to…" },
    { id: "delete", label: "Delete", destructive: true },
  ];
  return el;
};

/** Every change to `data-compact` from now on, as the value it changed to. */
const compactChanges = (el: Element): (() => boolean[]) => {
  const seen: boolean[] = [];
  const watch = new MutationObserver((records) => {
    for (const record of records)
      seen.push((record.target as Element).hasAttribute("data-compact"));
  });
  watch.observe(el, { attributeFilter: ["data-compact"] });
  return () => {
    for (const record of watch.takeRecords())
      seen.push((record.target as Element).hasAttribute("data-compact"));
    watch.disconnect();
    return seen;
  };
};

/** The inline padding the open bar draws, read from the same tokens its style uses. */
const openInlinePadding = (el: Element): number => {
  const probe = document.createElement("div");
  probe.style.padding = "0 var(--wt-space-1)";
  el.parentElement!.append(probe);
  const { paddingLeft, paddingRight } = getComputedStyle(probe);
  probe.remove();
  return parseFloat(paddingLeft) + parseFloat(paddingRight);
};

it.each([
  [
    "630 px of room for its contents, under the cutoff only once its padding is taken off",
    630,
    true,
  ],
  ["exactly 640 px of room for its contents", 640, true],
  ["641 px of room for its contents", 641, false],
])("opens in its final layout with %s", async (_, content, compact) => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = `${content + openInlinePadding(el)}px`;
  el.open = true;
  await el.updateComplete;
  expect(el.hasAttribute("data-compact")).toBe(compact);
  await pastObserversLook();
  expect(el.hasAttribute("data-compact")).toBe(compact);
});

it("opens in an 800 px pane scaled to 600 px on screen on one row, as its unscaled width calls for", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.cssText = "inline-size: 800px; transform: scale(0.75)";
  el.open = true;
  await el.updateComplete;
  expect(el.hasAttribute("data-compact")).toBe(false);
  const changes = compactChanges(el);
  await pastObserversLook();
  expect(changes()).toEqual([]);
});

it("takes its two-row layout as soon as an open till bar in a narrow pane becomes a dashboard bar", async () => {
  const el = (await mount(
    '<wt-selecting-header open label="2 selected" cancel-label="Cancel" more-label="More actions">',
  )) as WtSelectingHeader;
  el.parentElement!.style.inlineSize = "378px";
  el.layout = "dashboard";
  await el.updateComplete;
  expect(el.hasAttribute("data-compact")).toBe(true);
  await pastObserversLook();
  expect(el.hasAttribute("data-compact")).toBe(true);
});

it("opened while its pane is hidden, draws one row throughout once shown in a wide pane", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.cssText = "inline-size: 900px; display: none";
  el.open = true;
  await el.updateComplete;
  await pastObserversLook();
  const changes = compactChanges(el);
  el.parentElement!.style.display = "";
  await pastObserversLook();
  expect(changes()).toEqual([]);
  expect(el.hasAttribute("data-compact")).toBe(false);
});

it("open in a narrow pane that is hidden and shown again, keeps its two rows throughout", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = "378px";
  el.open = true;
  await el.updateComplete;
  await pastObserversLook();
  const changes = compactChanges(el);
  el.parentElement!.style.display = "none";
  await pastObserversLook();
  el.parentElement!.style.display = "";
  await pastObserversLook();
  expect(changes()).toEqual([]);
  expect(el.hasAttribute("data-compact")).toBe(true);
});

it("reopened in a wide pane, stays on one row even though it was narrow just before it closed", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = "378px";
  el.open = true;
  await el.updateComplete;
  // Resolves just after the bar's own observer has seen the narrow width and queued its next-frame look.
  await new Promise<void>((resolve) => {
    const seen = new ResizeObserver(() => {
      seen.disconnect();
      resolve();
    });
    seen.observe(el);
  });
  el.open = false;
  await el.updateComplete;
  el.parentElement!.style.inlineSize = "900px";
  el.open = true;
  await el.updateComplete;
  expect(el.hasAttribute("data-compact")).toBe(false);
  const changes = compactChanges(el);
  await pastObserversLook();
  expect(changes()).toEqual([]);
});

it("leaves 8 px between the count and the actions", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = "900px";
  el.open = true;
  await el.updateComplete;
  expect(place(el, '[data-test="move"]').left - place(el, '[part="count"]').right).toBeCloseTo(8);
});

it("disables More while there are no selected rows", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = "350px";
  el.actions = [
    { id: "move", label: "Move to…", disabled: true },
    { id: "available", label: "Mark available", disabled: true },
    { id: "delete", label: "Delete", destructive: true, disabled: true },
  ];
  el.open = true;
  await el.updateComplete;
  await expect.element(page.getByRole("button", { name: "More actions" })).toBeDisabled();
  await expect.element(page.getByRole("button", { name: "Delete" })).toBeDisabled();
});

describe("the number", () => {
  const withLabel = async (label: string, width: number) => {
    const el = await dashboardBar();
    el.parentElement!.style.inlineSize = `${width}px`;
    Object.assign(el, { open: true, label, actions: [] });
    await el.updateComplete;
    return el;
  };
  /** The words on each drawn line of the count. */
  const lines = (el: Element): string[] => {
    const drawn = new Map<number, string>();
    const walker = document.createTreeWalker(region(el), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      for (const word of node.textContent!.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const tops = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
        for (const top of tops) drawn.set(top, `${drawn.get(top) ?? ""} ${word[0]}`.trim());
      }
    return [...drawn.values()];
  };

  it.each([
    ["2 selected, 1 hidden", ["2 selected,", "1 hidden"]],
    ["Bat hautatuta, 12 ezkutatuta", ["Bat hautatuta,", "12 ezkutatuta"]],
  ])("breaks %s only after the comma, inside the bar's 52 px", async (label, broken) => {
    const el = await withLabel(label, 900);
    expect(lines(el)).toEqual([label]);
    expect(el.getBoundingClientRect().height).toBe(52);
    el.parentElement!.style.inlineSize = "210px";
    await pastObserversLook();
    expect(lines(el)).toEqual(broken);
    expect(place(el, '[part="count"]').height).toBeLessThanOrEqual(44);
    expect(place(el, '[part="count"]').top).toBeGreaterThanOrEqual(el.getBoundingClientRect().top);
  });

  it.each(["2 selected", "2 selected, 1 hidden", "Bat hautatuta", "3", "3, 1 hidden", ""])(
    "gives a screen reader the page's own words for %j",
    async (label) => {
      const el = await withLabel(label, 900);
      expect(region(el).textContent!.trim()).toBe(label);
    },
  );

  it("keeps a plain number on one line however little room it has", async () => {
    const el = await withLabel("1234 seleccionados", 120);
    expect(lines(el)).toEqual(["1234 seleccionados"]);
  });
});

describe("a running action", () => {
  afterEach(() => {
    document.documentElement.style.fontSize = "";
  });

  it.each([100, 130, 150, 200])(
    "is exactly as wide as at rest, with the text at %i percent",
    async (size) => {
      document.documentElement.style.fontSize = `${size}%`;
      const el = await dashboardBar();
      el.parentElement!.style.inlineSize = "2000px";
      const actions = (loading: boolean) => [
        { id: "available", label: "Mark available", loading },
        { id: "delete", label: "Delete", destructive: true, loading },
      ];
      el.actions = actions(false);
      el.open = true;
      await el.updateComplete;
      const widths = () =>
        ["available", "delete"].map((id) => place(el, `[data-test="${id}"]`).width);
      const rest = widths();
      const spinners = () =>
        ["available", "delete"].map((id) =>
          inner(el, `[data-test="${id}"]`).querySelector("wt-spinner"),
        );
      expect(spinners()).toEqual([null, null]);
      el.actions = actions(true);
      await el.updateComplete;
      expect(spinners().every(Boolean)).toBe(true);
      widths().forEach((width, index) => expect(width).toBeCloseTo(rest[index]!, 1));
    },
  );

  it("has the shared button's 16 px sides at rest, as an action that never runs has", async () => {
    const el = await dashboardBar();
    el.parentElement!.style.inlineSize = "900px";
    el.actions = [
      { id: "move", label: "Move to…" },
      { id: "available", label: "Mark available", loading: false },
      { id: "delete", label: "Delete", destructive: true, loading: false },
    ];
    el.open = true;
    await el.updateComplete;
    for (const id of ["move", "available", "delete"]) {
      const { paddingLeft, paddingRight } = getComputedStyle(inner(el, `[data-test="${id}"]`));
      expect([paddingLeft, paddingRight]).toEqual(["16px", "16px"]);
    }
  });
});

describe("cancelling", () => {
  async function mountOpen() {
    const el = await mountInShadowRoot(
      '<wt-selecting-header open label="3 selected" cancel-label="Cancel"></wt-selecting-header>',
    );
    const events: Event[] = [];
    document.addEventListener("wt-selecting-cancel", (event) => events.push(event));
    const outside: string[] = [];
    el.parentNode!.addEventListener("click", () => outside.push("click"));
    el.parentNode!.addEventListener("keydown", (event) =>
      outside.push((event as KeyboardEvent).key),
    );
    return { el, events, outside };
  }

  it("sends one wt-selecting-cancel when Cancel is pressed, and stops the click", async () => {
    const { el, events, outside } = await mountOpen();
    await userEvent.click(cancel(el)!);
    expect(events).toHaveLength(1);
    const event = events[0] as CustomEvent;
    expect(event.detail).toEqual({});
    expect([event.bubbles, event.composed]).toEqual([true, true]);
    expect(outside).toEqual([]);
  });

  it("sends one wt-selecting-cancel when Escape is pressed inside the header, and stops and claims the key", async () => {
    const { el, events, outside } = await mountOpen();
    const keys: KeyboardEvent[] = [];
    document.addEventListener("keydown", (event) => keys.push(event), { capture: true });
    cancel(el)!.focus();
    await userEvent.keyboard("{Shift}");
    await userEvent.keyboard("{Escape}");
    expect(events).toHaveLength(1);
    expect(outside).toEqual(["Shift"]);
    expect(keys.map((key) => [key.key, key.defaultPrevented])).toEqual([
      ["Shift", false],
      ["Escape", true],
    ]);
  });

  function escapeFrom(target: Element, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      composed: true,
      cancelable: true,
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  }

  it("leaves Escape alone while closed", async () => {
    const { el, events, outside } = await mountOpen();
    (el as WtSelectingHeader).open = false;
    await (el as WtSelectingHeader).updateComplete;
    const event = escapeFrom(el);
    expect(events).toEqual([]);
    expect(outside).toEqual(["Escape"]);
    expect(event.defaultPrevented).toBe(false);
  });

  it("leaves an Escape something inside already claimed", async () => {
    const { el, events, outside } = await mountOpen();
    cancel(el)!.addEventListener("keydown", (event) => event.preventDefault());
    escapeFrom(cancel(el)!);
    expect(events).toEqual([]);
    expect(outside).toEqual(["Escape"]);
  });

  it.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229", { keyCode: 229 }],
  ] as const)("leaves an input method's Escape alone (%s)", async (_how, init) => {
    const { el, events, outside } = await mountOpen();
    const event = escapeFrom(cancel(el)!, init);
    expect(events).toEqual([]);
    expect(outside).toEqual(["Escape"]);
    expect(event.defaultPrevented).toBe(false);
  });

  it("refuses Escape and focusCancel while Cancel is disabled, and takes both again once it is not", async () => {
    const { el, events, outside } = await mountOpen();
    const bar = el as WtSelectingHeader;
    bar.cancelDisabled = true;
    await bar.updateComplete;
    const refused = escapeFrom(cancel(el)!);
    expect(events).toEqual([]);
    expect(outside).toEqual([]);
    expect(refused.defaultPrevented).toBe(true);
    expect(bar.focusCancel()).toBe(false);
    expect(el.shadowRoot!.activeElement).toBeNull();

    bar.cancelDisabled = false;
    await bar.updateComplete;
    expect(bar.focusCancel()).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(cancel(el));
    escapeFrom(cancel(el)!);
    expect(events).toHaveLength(1);

    bar.open = false;
    await bar.updateComplete;
    expect(bar.focusCancel()).toBe(false);
  });
});

it("names Cancel by its accessible label where the screen gives one", async () => {
  const el = (await mount(
    '<wt-selecting-header open label="3 selected" cancel-label="Cancel" cancel-accessible-label="Cancel selection">',
  )) as WtSelectingHeader;
  const named = (name: string) => page.getByRole("button", { name, exact: true });
  await expect.element(named("Cancel selection")).toBeVisible();
  el.cancelAccessibleLabel = "";
  await el.updateComplete;
  await expect.element(named("Cancel")).toBeVisible();
});

it("shows no actions and takes no height while a dashboard bar is closed", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = "900px";
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll("wt-button, wt-row-actions")).toHaveLength(0);
  expect(el.getBoundingClientRect().height).toBe(0);
});

it("reports which action has focus, and none while focus is on Cancel", async () => {
  const el = await dashboardBar();
  el.open = true;
  await el.updateComplete;
  expect(el.focusedAction()).toBeUndefined();
  el.focusAction("delete");
  expect(el.focusedAction()).toBe("delete");
  el.focusCancel();
  expect(el.focusedAction()).toBeUndefined();
});

it("reserves the plural count's width at one selected, so the actions stay put as the count reaches two", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = "900px";
  el.open = true;
  el.label = "1 product selected";
  el.countWidthLabel = "2 products selected";
  await el.updateComplete;
  const moveLeft = () =>
    page.getByRole("button", { name: "Move to…" }).element().getBoundingClientRect().left;
  const reserved = moveLeft();
  el.label = "2 products selected";
  await el.updateComplete;
  expect(moveLeft()).toBe(reserved);
});

it("lets the count take its own label's width where the screen reserves none", async () => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = "900px";
  el.open = true;
  await el.updateComplete;
  const narrow = region(el).getBoundingClientRect().width;
  el.label = "22 selected";
  await el.updateComplete;
  expect(region(el).getBoundingClientRect().width).toBeGreaterThan(narrow);
});

it("keeps focus on Delete when the bar narrows to phone width and More replaces Mark available", async () => {
  const el = (await mount(
    '<wt-selecting-header layout="dashboard" open label="2 selected" cancel-label="Cancel" more-label="More actions">',
  )) as WtSelectingHeader;
  el.style.inlineSize = "900px";
  el.actions = [
    { id: "move", label: "Move to…" },
    { id: "available", label: "Mark available" },
    { id: "delete", label: "Delete", destructive: true },
  ];
  await vi.waitFor(() => expect(el.hasAttribute("data-compact")).toBe(false));
  await el.updateComplete;
  el.focusAction("delete");
  expect(el.focusedAction()).toBe("delete");
  el.style.inlineSize = "350px";
  await vi.waitFor(() =>
    expect(page.getByRole("button", { name: "More actions" }).query()).not.toBeNull(),
  );
  expect(page.getByRole("button", { name: "Mark available" }).query()).toBeNull();
  expect(el.focusedAction()).toBe("delete");
});

it("draws each desktop action once in order, and keeps a running one reachable by Tab and the same width", async () => {
  const el = (await mountThemed(
    '<wt-selecting-header layout="dashboard" open label="2 selected" cancel-label="Cancel" more-label="More actions">',
    "light",
  )) as WtSelectingHeader;
  el.style.inlineSize = "900px";
  const actions = (
    state: Partial<Record<"move" | "available" | "unavailable" | "delete", object>>,
  ) => [
    { id: "move", label: "Move to…", ...state.move },
    { id: "available", label: "Mark available", loading: false, ...state.available },
    { id: "unavailable", label: "Mark unavailable", loading: false, ...state.unavailable },
    { id: "delete", label: "Delete", destructive: true, ...state.delete },
  ];
  el.actions = actions({});
  await vi.waitFor(() => expect(el.hasAttribute("data-compact")).toBe(false));
  await el.updateComplete;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).element() as HTMLButtonElement;
  expect(
    [...el.shadowRoot!.querySelectorAll("wt-button")].map((found) => found.textContent!.trim()),
  ).toEqual(["Cancel", "Move to…", "Mark available", "Mark unavailable", "Delete"]);
  const idleWidth = button("Mark available").getBoundingClientRect().width;

  el.actions = actions({
    move: { disabled: true },
    available: { disabled: true, loading: true },
    unavailable: { disabled: true },
    delete: { disabled: true },
  });
  await el.updateComplete;
  expect(button("Move to…").disabled).toBe(true);
  expect(button("Mark unavailable").disabled).toBe(true);
  const running = button("Mark available");
  expect(running.disabled).toBe(false);
  expect(running.getAttribute("aria-busy")).toBe("true");
  expect(running.getBoundingClientRect().width).toBe(idleWidth);
  await userEvent.tab();
  expect(button("Cancel").matches(":focus")).toBe(true);
  await userEvent.tab();
  expect(running.matches(":focus")).toBe(true);
  expect(button("Delete").disabled).toBe(true);

  el.actions = actions({ delete: { disabled: true, loading: true } });
  await el.updateComplete;
  expect(button("Delete").disabled).toBe(true);
});

it("keeps More enabled at phone width while it holds a running action, lists only the actions it holds, and returns focus to it after a choice", async () => {
  const el = (await mount(
    '<wt-selecting-header layout="dashboard" open label="2 selected" cancel-label="Cancel" more-label="More actions">',
  )) as WtSelectingHeader;
  el.style.inlineSize = "350px";
  el.actions = [
    { id: "move", label: "Move to…" },
    { id: "available", label: "Mark available", loading: true, disabled: true },
    { id: "unavailable", label: "Mark unavailable", loading: false, disabled: true },
    { id: "delete", label: "Delete", destructive: true },
  ];
  const more = page.getByRole("button", { name: "More actions" });
  await vi.waitFor(() => expect(more.query()).not.toBeNull());
  expect((more.element() as HTMLButtonElement).disabled).toBe(false);
  const bar = el.shadowRoot!.querySelector("wt-row-actions")!;
  expect(bar.querySelector('wt-spinner[slot="badge"]')).not.toBeNull();
  await more.click();
  const items = page.getByRole("menuitem").elements() as HTMLButtonElement[];
  expect(items.map((item) => [item.textContent!.trim(), item.disabled])).toEqual([
    ["Mark available", true],
    ["Mark unavailable", true],
  ]);
  await userEvent.keyboard("{Escape}");

  el.actions = el.actions.map(({ id, label, destructive }) => ({ id, label, destructive }));
  await el.updateComplete;
  expect(bar.querySelector('wt-spinner[slot="badge"]')).toBeNull();
  await more.click();
  await page.getByRole("menuitem", { name: "Mark unavailable" }).click();
  expect(more.element().matches(":focus")).toBe(true);
});

const box = (el: Element) => el.shadowRoot!.querySelector<HTMLInputElement>('[name="select-all"]')!;
const place = (el: Element, selector: string) =>
  el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();

it("puts Cancel before the count in the till's bar", async () => {
  const el = await mount('<wt-selecting-header open label="2 selected" cancel-label="Cancel">');
  expect(place(el, '[part="cancel"]').left).toBe(el.getBoundingClientRect().left + 12);
  expect(place(el, '[part="cancel"]').right).toBeLessThan(place(el, '[part="count"]').left);
});

it.each([350, 900])(
  "keeps Cancel at the left and Delete at the right edge at %i px, away from the other actions",
  async (width) => {
    const el = await dashboardBar();
    el.parentElement!.style.inlineSize = `${width}px`;
    el.actions = [
      { id: "move", label: "Move to…" },
      { id: "available", label: "Mark available" },
      { id: "delete", label: "Delete", destructive: true },
    ];
    el.open = true;
    await el.updateComplete;
    const bar = el.getBoundingClientRect();
    const last = width === 350 ? "wt-row-actions" : '[data-test="available"]';
    expect(place(el, '[part="cancel"]').left).toBe(bar.left + 4);
    expect(place(el, '[data-test="delete"]').right).toBeCloseTo(bar.right - 4);
    expect(place(el, '[data-test="delete"]').left).toBeGreaterThan(place(el, last).right + 8);
    expect(box(el)).toBeNull();
  },
);

describe("the tick box for all", () => {
  const withBox = async (selected: number, selectable: number, width = 900) => {
    const el = await dashboardBar();
    el.parentElement!.style.inlineSize = `${width}px`;
    el.actions = [{ id: "delete", label: "Delete", destructive: true }];
    Object.assign(el, {
      open: true,
      selectAllLabel: "Select all",
      selectedCount: selected,
      selectableCount: selectable,
    });
    await el.updateComplete;
    const asked: unknown[] = [];
    el.parentElement!.addEventListener("wt-selecting-all", (event) =>
      asked.push((event as CustomEvent).detail),
    );
    return { el, asked };
  };

  it.each([
    ["empty at none", 0, 3, "false", true],
    ["a dash at some", 2, 3, "mixed", true],
    ["ticked at every row that can be ticked, greyed rows left out", 3, 3, "true", false],
  ])(
    "is %s, and asks for all until all are ticked",
    async (_, selected, selectable, state, all) => {
      const { el, asked } = await withBox(selected, selectable);
      const input = box(el);
      const checked = input.indeterminate ? "mixed" : String(input.checked);
      expect(checked).toBe(state);
      const drawn = el.shadowRoot!.querySelector(".tick-box")!;
      expect(drawn.hasAttribute("data-ticked")).toBe(state !== "false");
      expect(drawn.hasAttribute("data-mixed")).toBe(state === "mixed");
      await page.getByRole("checkbox", { name: "Select all" }).click();
      await el.updateComplete;
      expect(asked).toEqual([{ all }]);
      // The page has not changed the counts, so the box still tells the truth about them.
      expect(input.indeterminate ? "mixed" : String(input.checked)).toBe(state);
    },
  );

  it("cannot be pressed when no row can be ticked", async () => {
    const { el } = await withBox(0, 0);
    expect(box(el).disabled).toBe(true);
    expect(box(el).checked).toBe(false);
  });

  it("stands before the count on one row when wide, and on a phone under Cancel and Delete", async () => {
    const { el } = await withBox(1, 3);
    const order = async () => {
      const seen: string[] = [];
      el.focusCancel();
      for (let stop = 0; stop < 3; stop++) {
        if (stop > 0) await userEvent.tab();
        const active = el.shadowRoot!.activeElement!;
        seen.push(active === box(el) ? "box" : active.textContent!.trim());
      }
      return seen;
    };
    expect(place(el, ".all").left).toBeGreaterThan(place(el, '[part="cancel"]').right);
    expect(place(el, '[part="count"]').left - place(el, ".tick-box").right).toBeCloseTo(8);
    expect(await order()).toEqual(["Cancel", "box", "Delete"]);
    const status = region(el);

    el.parentElement!.style.inlineSize = "350px";
    await vi.waitFor(() => expect(el.hasAttribute("data-compact")).toBe(true));
    await el.updateComplete;
    expect(place(el, '[data-test="delete"]').top).toBe(place(el, '[part="cancel"]').top);
    expect(place(el, ".all").top).toBeGreaterThanOrEqual(place(el, '[part="cancel"]').bottom);
    expect(place(el, ".tick-box").left).toBe(place(el, '[part="cancel"]').left);
    expect(await order()).toEqual(["Cancel", "Delete", "box"]);
    expect(region(el)).toBe(status);
  });

  it("gives a finger the usual target and shows the keyboard's place", async () => {
    const { el } = await withBox(1, 3);
    expect([place(el, ".all").width, place(el, ".all").height]).toEqual([44, 44]);
    el.focusCancel();
    await userEvent.tab();
    const drawn = getComputedStyle(el.shadowRoot!.querySelector(".tick-box")!);
    expect(drawn.outlineStyle).toBe("solid");
    expect(drawn.outlineColor).toBe(colour(el, "focus"));
  });

  it("draws no keyboard ring where the pointer switch turns rings off", async () => {
    const { el } = await withBox(1, 3);
    el.focusCancel();
    await userEvent.tab();
    const drawn = el.shadowRoot!.querySelector(".tick-box")!;
    expect(getComputedStyle(drawn).outlineStyle).toBe("solid");
    // On the page's root, where trackPointerFocus sets it.
    const root = document.documentElement.style;
    onTestFinished(() => void root.removeProperty("--pointer-focus-ring"));
    root.setProperty("--pointer-focus-ring", "none");
    expect(getComputedStyle(drawn).outlineStyle).toBe("none");
  });

  it("is filled with the rows' surface while empty, inside the rows' own edge", async () => {
    const { el } = await withBox(0, 3);
    const paint = () => {
      const { backgroundColor, borderTopColor } = getComputedStyle(
        el.shadowRoot!.querySelector(".tick-box")!,
      );
      return [backgroundColor, borderTopColor];
    };
    expect(paint()).toEqual([colour(el, "surface"), colour(el, "text-muted")]);
    el.selectedCount = 1;
    await el.updateComplete;
    expect(paint()).toEqual([colour(el, "primary"), colour(el, "primary")]);
  });

  it("fades by the shared amount while it cannot be pressed", async () => {
    const { el } = await withBox(0, 0);
    el.style.setProperty("--wt-opacity-disabled", "0.23");
    expect(getComputedStyle(el.shadowRoot!.querySelector(".all")!).opacity).toBe("0.23");
  });
});

describe("crossing between one row and two", () => {
  const openAt = async (width: number, selectAllLabel: string) => {
    const el = await dashboardBar();
    el.parentElement!.style.inlineSize = `${width}px`;
    el.actions = [
      { id: "move", label: "Move to…" },
      { id: "available", label: "Mark available" },
      { id: "unavailable", label: "Mark unavailable" },
      { id: "delete", label: "Delete", destructive: true },
    ];
    Object.assign(el, { open: true, selectAllLabel, selectedCount: 1, selectableCount: 3 });
    await el.updateComplete;
    return el;
  };
  const cross = async (el: WtSelectingHeader, width: number) => {
    const compact = width === 350;
    expect(el.hasAttribute("data-compact")).toBe(!compact);
    el.parentElement!.style.inlineSize = `${width}px`;
    await vi.waitFor(() => expect(el.hasAttribute("data-compact")).toBe(compact));
    await frames(2);
  };
  const part = (el: Element, selector: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(selector)!;
  const more = "wt-row-actions";
  const action = (id: string) => `wt-button[data-test="${id}"]`;

  const kept: [name: string, selector: string, selectAllLabel: string][] = [
    ["Cancel", '[part="cancel"]', ""],
    ["the first action", action("move"), ""],
    ["Delete", action("delete"), ""],
    ["Cancel, beside a tick box", '[part="cancel"]', "Select all"],
    ["the first action, beside a tick box", action("move"), "Select all"],
    ["Delete, beside a tick box", action("delete"), "Select all"],
    ["the tick box", '[name="select-all"]', "Select all"],
  ];
  it.each(
    kept.flatMap(([name, selector, all]) => [
      [name, "narrowing", 900, 350, selector, all] as const,
      [name, "widening", 350, 900, selector, all] as const,
    ]),
  )("keeps focus on %s when %s", async (_name, _way, from, to, selector, all) => {
    const el = await openAt(from, all);
    const held = part(el, selector);
    held.focus();
    expect(el.shadowRoot!.activeElement).toBe(held);
    await cross(el, to);
    expect(el.shadowRoot!.activeElement).toBe(held);
  });

  it.each([
    ["More when an action folds into it", {}, more],
    ["Cancel when More cannot be pressed", { disabled: true }, '[part="cancel"]'],
  ])("hands focus to %s", async (_name, state, target) => {
    const el = await openAt(900, "Select all");
    part(el, action("available")).focus();
    el.actions = el.actions.map((each) =>
      each.id.endsWith("available") ? { ...each, ...state } : each,
    );
    // In the same turn as the crossing, before the disabled action could lose focus by itself.
    (el as unknown as { compact: boolean }).compact = true;
    el.parentElement!.style.inlineSize = "350px";
    await vi.waitFor(() => expect(part(el, more)).not.toBeNull());
    await frames(2);
    expect(el.shadowRoot!.activeElement).toBe(part(el, target));
  });

  it.each([
    ["the first action out of the menu", [], action("available")],
    ["the next one when that is disabled", ["available"], action("unavailable")],
  ])("hands focus from More to %s when widening", async (_name, disabled: string[], target) => {
    const el = await openAt(350, "Select all");
    el.actions = el.actions.map((each) => ({ ...each, disabled: disabled.includes(each.id) }));
    await el.updateComplete;
    part(el, more).focus();
    expect(el.shadowRoot!.activeElement).toBe(part(el, more));
    await cross(el, 900);
    expect(el.shadowRoot!.activeElement).toBe(part(el, target));
  });

  it("hands focus from More to Cancel when every action out of the menu is disabled", async () => {
    const el = await openAt(350, "");
    part(el, more).focus();
    el.actions = el.actions.map((each) => ({
      ...each,
      disabled: each.id.endsWith("available"),
    }));
    (el as unknown as { compact: boolean }).compact = false;
    el.parentElement!.style.inlineSize = "900px";
    await vi.waitFor(() => expect(part(el, more)).toBeNull());
    await frames(2);
    expect(el.shadowRoot!.activeElement).toBe(part(el, '[part="cancel"]'));
  });

  it("hands focus from an open menu's choice to the same action when widening", async () => {
    const el = await openAt(350, "Select all");
    await page.getByRole("button", { name: "More actions" }).click();
    const choice = page.getByRole("menuitem", { name: "Mark unavailable" }).element();
    (choice as HTMLElement).focus();
    expect(el.shadowRoot!.activeElement).toBe(choice);
    await cross(el, 900);
    expect(el.shadowRoot!.activeElement).toBe(part(el, action("unavailable")));
  });

  it.each([
    [900, 350],
    [350, 900],
  ])("leaves focus outside the bar where it is from %i to %i px", async (from, to) => {
    const el = await openAt(from, "Select all");
    const outside = document.createElement("button");
    el.parentElement!.append(outside);
    outside.focus();
    await cross(el, to);
    expect(document.activeElement).toBe(outside);
    outside.blur();
    await cross(el, from);
    expect(document.activeElement).toBe(document.body);
  });
});

it.each([
  ["wide, with no tick box", 900, ""],
  ["wide", 900, "Select all"],
  ["on a phone", 350, "Select all"],
])("keeps Cancel level with the first line of actions that wrap, %s", async (_, width, all) => {
  const el = await dashboardBar();
  el.parentElement!.style.inlineSize = `${width}px`;
  el.actions = [
    { id: "move", label: "Move to another category…" },
    { id: "available", label: "Mark as available for sale everywhere" },
    { id: "unavailable", label: "Mark as not available for sale anywhere" },
    { id: "delete", label: "Delete for good and all", destructive: true },
  ];
  Object.assign(el, {
    open: true,
    label: "1234 products selected",
    selectAllLabel: all,
    selectableCount: 2000,
  });
  await el.updateComplete;
  const exit = place(el, '[part="cancel"]');
  expect(place(el, '[data-test="move"]').top).toBe(exit.top);
  expect(place(el, '[data-test="delete"]').top).toBeGreaterThanOrEqual(exit.bottom);
  if (width === 900) {
    const count = place(el, '[part="count"]');
    expect((count.top + count.bottom) / 2).toBeCloseTo((exit.top + exit.bottom) / 2);
  }
});
