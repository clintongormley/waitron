import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, frames } from "../test-helpers.js";
import { more, part, place, selectionBar } from "../selecting-header-test-helpers.js";
import type { SelectingAction, WtSelectingHeader } from "./wt-selecting-header.js";
import "./wt-selecting-header.js";

afterEach(() => {
  cleanup();
  document.documentElement.style.fontSize = "";
});

const find: Partial<WtSelectingHeader> = {
  cancelLabel: "Cancel·la",
  actions: [{ id: "download", label: "Descarrega el ZIP" }],
  label: "500 seleccionades",
  countWidthLabel: "",
};
const spanish = {
  cancelLabel: "Cancelar",
  moreLabel: "More actions",
  label: "2 seleccionados",
  countWidthLabel: "2 seleccionados",
};
const spanishProducts: SelectingAction[] = [
  { id: "move", label: "Mover a…" },
  { id: "available", label: "Marcar como disponible" },
  { id: "unavailable", label: "Marcar como no disponible" },
  { id: "vat", label: "Cambiar la tasa para llevar" },
  { id: "delete", label: "Eliminar", destructive: true },
];

const bar = (width: number, state: Partial<WtSelectingHeader> = {}) =>
  selectionBar(width, { ...spanish, actions: spanishProducts, ...state });
/** What a person sees to the right of the number, in order: an action's id, or "⋮". */
const drawn = (el: Element): string[] =>
  [...part(el, ".actions").children]
    .filter((control) => getComputedStyle(control).visibility === "visible")
    .map((control) => control.getAttribute("data-test") ?? "⋮");
const folded = (el: Element): string[] =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-row-choice]")].map(
    (choice) => choice.dataset.test!,
  );
const textAt = (percent: number) => {
  document.documentElement.style.fontSize = `${percent}%`;
};
const resize = async (el: WtSelectingHeader, width: number) => {
  el.parentElement!.style.inlineSize = `${width}px`;
  await frames(2);
};
/** The narrowest width at which `holds` is true, between two widths where it is false and true. */
const narrowest = async (el: WtSelectingHeader, holds: () => boolean, low = 100, high = 2400) => {
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    await resize(el, middle);
    if (holds()) high = middle;
    else low = middle;
  }
  await resize(el, high);
  return high;
};

describe("the bar's height", () => {
  it.each([100, 130, 150, 200, 300])(
    "is the same with everything in the bar and with everything folded, with the text at %i percent",
    async (percent) => {
      textAt(percent);
      for (const label of ["2 seleccionados", "2 seleccionados, 1 oculto"]) {
        const el = await bar(3600, { label });
        expect(drawn(el)).toHaveLength(5);
        const height = el.getBoundingClientRect().height;
        if (percent === 100) expect(height).toBe(52);
        for (const count of [5, 4, 3, 2, 1]) {
          const width = await narrowest(
            el,
            () => drawn(el).length >= count && !el.hasAttribute("data-tight"),
            100,
            3600,
          );
          expect(drawn(el)).toHaveLength(count);
          expect(el.getBoundingClientRect().height, `${label} at ${width}`).toBe(height);
        }
      }
    },
  );

  /** The bar over a list, in a page that loses 15 px of width while it is too long. That padding
   * stands in for a classic scroll bar: this headless Chromium draws none that takes room. */
  const inPage = async (width: number, height: number) => {
    const el = await bar(width, { label: "2 seleccionados, 1 oculto" });
    const pane = el.parentElement!;
    const list = document.createElement("div");
    list.style.blockSize = "300px";
    pane.append(list);
    pane.style.cssText += `; overflow-y: auto; box-sizing: border-box; block-size: ${height}px`;
    // In the next frame: a change of width inside this turn is one the browser reports as a loop.
    const scrollBar = new ResizeObserver(() =>
      requestAnimationFrame(() => {
        pane.style.paddingInlineEnd = pane.scrollHeight > pane.clientHeight ? "15px" : "0px";
      }),
    );
    scrollBar.observe(el);
    onTestFinished(() => scrollBar.disconnect());
    return el;
  };
  /** How often the bar changes what it draws, once it has had time to settle. */
  const refolds = async (el: WtSelectingHeader) => {
    await frames(5);
    let changes = 0;
    const watch = new MutationObserver(() => changes++);
    watch.observe(el.shadowRoot!, { attributeFilter: ["inert"], subtree: true });
    await frames(30);
    watch.disconnect();
    return changes;
  };

  it("settles in a page that only just needs a scroll bar, with the text doubled", async () => {
    textAt(200);
    const plain = await bar(2400);
    // Room for the bar with a number on one line, and not for one with a second line.
    const height = 300 + 12 + plain.getBoundingClientRect().height + 2;
    const probe = await bar(2400, { label: "2 seleccionados, 1 oculto" });
    const widths: number[] = [];
    for (const count of [5, 4, 3, 2])
      widths.push((await narrowest(probe, () => drawn(probe).length >= count)) + 7);
    let scrolled = 0;
    for (const width of widths) {
      const el = await inPage(width, height);
      expect(await refolds(el), `${width} px`).toBe(0);
      if (el.clientWidth < width) scrolled++;
      el.parentElement!.remove();
    }
    expect(scrolled).toBe(widths.length);
  });
});

describe("what folds", () => {
  it("folds the last ordinary action and Delete first, then one more at a time", async () => {
    const el = await bar(2400);
    const steps = new Map<string, string[]>();
    for (let width = 1300; width >= 300; width -= 10) {
      await resize(el, width);
      steps.set(drawn(el).join(), folded(el));
      const { left, right } = el.getBoundingClientRect();
      for (const control of part(el, ".actions").children) {
        if (getComputedStyle(control).visibility === "hidden") continue;
        const box = control.getBoundingClientRect();
        expect(box.right, `${width} px`).toBeLessThanOrEqual(right - 4 + 0.1);
        expect(box.left, `${width} px`).toBeGreaterThan(left);
      }
    }
    expect([...steps]).toEqual([
      ["move,available,unavailable,vat,delete", []],
      ["move,available,unavailable,⋮", ["vat", "delete"]],
      ["move,available,⋮", ["unavailable", "vat", "delete"]],
      ["move,⋮", ["available", "unavailable", "vat", "delete"]],
      ["⋮", ["move", "available", "unavailable", "vat", "delete"]],
    ]);
  });

  it.each([5, 4, 3, 2])(
    "keeps %i controls in the bar down to the last pixel, 8 px after the number",
    async (count) => {
      const el = await bar(2400);
      await narrowest(el, () => drawn(el).length >= count);
      expect(drawn(el)).toHaveLength(count);
      const first = place(el, '[data-test="move"]').left - place(el, '[part="count"]').right;
      expect(first).toBeGreaterThanOrEqual(8 - 0.05);
      const last = count === 5 ? '[data-test="delete"]' : more;
      const before = [...part(el, ".actions").querySelectorAll("wt-button:not([inert])")];
      const beside = before.at(count === 5 ? -2 : -1)!.getBoundingClientRect().right;
      const slack = first - 8 + (place(el, last).left - beside - 8);
      expect(slack).toBeGreaterThanOrEqual(-0.1);
      expect(slack).toBeLessThan(1.1);
    },
  );

  it("breaks the number after its comma before it folds one more action", async () => {
    const el = await bar(2400, { label: "2 seleccionados, 1 oculto" });
    await narrowest(el, () => drawn(el).length === 5);
    const top = (selector: string) => place(el, selector).top;
    expect(top(".out-of-sight")).toBeGreaterThan(top(".counted"));
    expect(
      place(el, '[data-test="move"]').left - place(el, '[part="count"]').right,
    ).toBeGreaterThanOrEqual(8 - 0.05);
  });

  it("draws Delete last under More, in red, below a line that only parts it from other actions", async () => {
    const el = await bar(420);
    await page.getByRole("button", { name: "More actions" }).click();
    const remove = page.getByRole("menuitem", { name: "Eliminar" }).element();
    const menu = remove.parentElement!;
    expect(menu.lastElementChild).toBe(remove);
    const line = remove.previousElementSibling!;
    expect(line.tagName).toBe("HR");
    expect(getComputedStyle(line).borderTopWidth).toBe("1px");
    expect(menu.querySelectorAll("hr")).toHaveLength(1);
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-danger)";
    el.parentElement!.append(probe);
    expect(getComputedStyle(remove).color).toBe(getComputedStyle(probe).color);
    expect(
      getComputedStyle(page.getByRole("menuitem", { name: "Marcar como disponible" }).element())
        .color,
    ).not.toBe(getComputedStyle(probe).color);
  });

  it("draws no line where no action is destructive", async () => {
    const el = await bar(300, { actions: spanishProducts.slice(0, 2) });
    expect(folded(el).length).toBeGreaterThan(0);
    expect(el.shadowRoot!.querySelector("hr")).toBeNull();
  });

  it("never folds an only action, and has no More for it", async () => {
    const el = await bar(200, { actions: spanishProducts.slice(4) });
    expect(drawn(el)).toEqual(["delete"]);
    expect(part(el, more)).toBeNull();
  });

  it("keeps a folded button out of reach and out of the page's width", async () => {
    const el = await bar(300);
    el.parentElement!.style.overflowX = "auto";
    expect(el.parentElement!.scrollWidth).toBe(300);
    const hidden = [...el.shadowRoot!.querySelectorAll("wt-button[inert]")];
    expect(hidden).toHaveLength(5);
    expect(hidden.some((button) => button.hasAttribute("data-test"))).toBe(false);
    expect(page.getByRole("button", { name: "Eliminar" }).query()).toBeNull();
    el.focusCancel();
    await userEvent.tab();
    expect(el.shadowRoot!.activeElement).toBe(part(el, more));
  });

  it("moves nothing when one ticked row becomes two, with or without a hidden one", async () => {
    for (const tail of ["", ", 1 oculto"]) {
      const el = await bar(2400, { label: `1 seleccionado${tail}` });
      for (const count of [5, 2]) {
        await narrowest(el, () => drawn(el).length >= count);
        const before = place(el, '[data-test="move"]').left;
        el.label = `2 seleccionados${tail}`;
        await el.updateComplete;
        expect(drawn(el)).toHaveLength(count);
        // Chromium rounds each piece of text up to a 64th of a pixel.
        expect(Math.abs(place(el, '[data-test="move"]').left - before)).toBeLessThan(0.05);
        el.label = `1 seleccionado${tail}`;
        await el.updateComplete;
      }
    }
  });

  it("closes More when a language with shorter words leaves nothing under it", async () => {
    const el = await bar(560);
    const before = drawn(el);
    expect(before).toContain("⋮");
    await page.getByRole("button", { name: "More actions" }).click();
    const english = ["Move", "On", "Off", "VAT", "Delete"];
    Object.assign(el, {
      cancelLabel: "Cancel",
      moreLabel: "More actions",
      label: "2 selected",
      countWidthLabel: "2 selected",
      actions: spanishProducts.map((action, index) => ({ ...action, label: english[index]! })),
    });
    await el.updateComplete;
    expect(drawn(el)).toEqual(["move", "available", "unavailable", "vat", "delete"]);
    await frames(2);
    Object.assign(el, spanish, { actions: spanishProducts });
    await el.updateComplete;
    expect(drawn(el)).toEqual(before);
    expect(page.getByRole("menuitem").query()).toBeNull();
  });

  it("keeps More open when the language changes and actions stay under it", async () => {
    const el = await bar(420);
    await page.getByRole("button", { name: "More actions" }).click();
    el.actions = el.actions.map((action) => ({ ...action, label: `${action.label} ya` }));
    await el.updateComplete;
    await expect.element(page.getByRole("menuitem", { name: "Eliminar ya" })).toBeVisible();
  });

  it("measures again when the text grows by itself", async () => {
    const el = await bar(2400);
    await narrowest(el, () => drawn(el).length === 5);
    textAt(130);
    await frames(2);
    expect(drawn(el)).not.toContain("delete");
  });

  it("can close at any moment while it is still finding what fits", async () => {
    const el = await bar(300, { open: false });
    for (let turns = 0; turns < 40; turns++) {
      el.open = true;
      for (let turn = 0; turn < turns; turn++) await Promise.resolve();
      el.open = false;
      await el.updateComplete;
      expect(el.getBoundingClientRect().height, `after ${turns} turns`).toBe(0);
    }
  });

  it("still folds after it has been moved in the page", async () => {
    const el = await bar(2400);
    const pane = el.parentElement!;
    el.remove();
    pane.append(el);
    await resize(el, 300);
    expect(drawn(el)).toEqual(["⋮"]);
  });
});

describe("data-tight", () => {
  const tight = (el: Element) => el.hasAttribute("data-tight");

  it.each([
    ["one action", find, "download"],
    ["More alone", {}, "⋮"],
    [
      "More and the tick box for all",
      { selectAllLabel: "Seleccionar todo", selectableCount: 3 },
      "⋮",
    ],
  ] as const)("is set once the full number does not fit beside %s", async (_name, state, last) => {
    const el = await bar(900, state);
    expect(tight(el)).toBe(false);
    await narrowest(el, () => !tight(el));
    expect(drawn(el)).toEqual([last]);
    const gap =
      part(el, ".actions > :not([inert])").getBoundingClientRect().left -
      place(el, ".counted").right;
    expect(gap).toBeGreaterThanOrEqual(8 - 0.05);
    expect(gap).toBeLessThan(9.1);
    await resize(el, el.clientWidth - 1);
    expect(tight(el)).toBe(true);
  });

  it("goes by the number shown now, and lets the width kept for a wider one go", async () => {
    const el = await bar(900, {
      ...find,
      label: "1 seleccionada",
      countWidthLabel: "2 seleccionades",
    });
    const width = await narrowest(el, () => !tight(el));
    expect(el.scrollWidth).toBe(el.clientWidth);
    el.label = "2 seleccionades";
    await el.updateComplete;
    expect(tight(el)).toBe(true);
    expect(await narrowest(el, () => !tight(el))).toBeGreaterThan(width);
  });

  it("counts a number on two lines by its wider line", async () => {
    const el = await bar(900, { label: "2 seleccionados,", countWidthLabel: "" });
    const plain = await narrowest(el, () => !tight(el));
    el.label = "2 seleccionados, 1 oculto";
    await el.updateComplete;
    expect(await narrowest(el, () => !tight(el))).toBe(plain);
  });

  it("goes when the bar closes", async () => {
    const el = await bar(150);
    expect(tight(el)).toBe(true);
    el.open = false;
    await el.updateComplete;
    expect(tight(el)).toBe(false);
  });
});

describe("a bar too tight for its number", () => {
  const cut = (el: Element, selector: string) =>
    part(el, selector).scrollWidth > part(el, selector).clientWidth;
  /** Nothing over its neighbour or out of the bar, and the first word and what follows the comma
   * at their full width. */
  const expectWhole = (el: WtSelectingHeader) => {
    const range = document.createRange();
    for (const selector of [".first", ".out-of-sight"]) {
      const words = el.shadowRoot!.querySelector(selector);
      if (!words) continue;
      range.selectNodeContents(words);
      const { left, right } = range.getBoundingClientRect();
      const { left: from, right: to } = place(el, '[part="count"]');
      expect(left, selector).toBeGreaterThanOrEqual(from - 0.05);
      expect(right, selector).toBeLessThanOrEqual(to + 0.05);
    }
    const last = place(el, ".actions > :not([inert])");
    const count = place(el, '[part="count"]');
    if (last.top < count.bottom) expect(last.left - count.right).toBeGreaterThanOrEqual(8 - 0.05);
    else expect(last.left).toBeGreaterThanOrEqual(el.getBoundingClientRect().left + 4);
    expect(last.right).toBeLessThanOrEqual(el.getBoundingClientRect().right - 4 + 0.05);
    expect(el.scrollWidth).toBe(el.clientWidth);
  };

  /** The number's first word, the dots and what follows the comma, each on one line. */
  const dotted = (el: Element) => {
    const [first, rest] = [place(el, ".first"), place(el, ".rest")];
    const outOfSight = el.shadowRoot!.querySelector(".out-of-sight");
    return (
      rest.top === first.top &&
      (!outOfSight || outOfSight.getBoundingClientRect().height === first.height)
    );
  };

  it.each([
    ["one action", find],
    ["one action and a hidden row", { ...find, label: "500 seleccionades, 1 oculta" }],
    ["a number written as a word", { ...find, label: "Bat hautatutakoak, bat ezkutuan" }],
    ["More alone", { label: "500 seleccionados, 12 ocultos" }],
  ] as const)("cuts only the word after the number with … beside %s", async (_name, state) => {
    const el = await bar(900, state);
    expect(cut(el, ".rest")).toBe(false);
    const first = place(el, ".first").width;
    const loose = await narrowest(el, () => !el.hasAttribute("data-tight"));
    expect(cut(el, ".rest")).toBe(false);
    const tightest = await narrowest(el, () => dotted(el), 100, loose - 2);
    expect(loose - tightest).toBeGreaterThan(20);
    for (const width of [loose - 2, tightest]) {
      await resize(el, width);
      expect(el.hasAttribute("data-tight")).toBe(true);
      expect(dotted(el)).toBe(true);
      expect(cut(el, ".rest")).toBe(true);
      expect(getComputedStyle(part(el, ".rest")).textOverflow).toBe("ellipsis");
      expect(place(el, ".first").width).toBe(first);
      expectWhole(el);
      expect(part(el, '[role="status"]').textContent!.trim()).toBe(state.label);
      expect(el.getBoundingClientRect().height).toBe(52);
    }
  });

  it.each([100, 150, 200, 300])(
    "draws the dots whole or not at all at %i percent",
    async (percent) => {
      textAt(percent);
      const el = await bar(3600, find);
      const dots = document.createElement("span");
      dots.textContent = "…";
      dots.style.position = "absolute";
      part(el, ".first").append(dots);
      const { width } = dots.getBoundingClientRect();
      dots.remove();
      await narrowest(el, () => dotted(el), 100, 3600);
      expect(el.hasAttribute("data-tight")).toBe(true);
      expect(place(el, ".rest").width).toBeGreaterThanOrEqual(width);
    },
  );

  it("gives an only button a line of its own where a few letters would not fit beside the number", async () => {
    textAt(200);
    const el = await bar(900, { ...find, label: "500 seleccionades, 1 oculta" });
    const under = () => place(el, ".actions").top >= place(el, ".chosen").bottom;
    const button = () => place(el, '[data-test="download"]');
    const whole = button();
    const beside = await narrowest(el, () => !under());
    expect(button().width).toBeGreaterThanOrEqual(4 * 28);
    expect(button().width).toBeLessThan(whole.width);
    await resize(el, beside - 1);
    expect(under()).toBe(true);
    expect(button().width).toBe(whole.width);
    expect(button().height).toBe(whole.height);
    expect(button().right).toBe(el.getBoundingClientRect().right - 4);
    expect(place(el, '[part="cancel"]').left).toBe(el.getBoundingClientRect().left + 4);
    await frames(3);
    expect(under()).toBe(true);
  });

  it.each([
    ["Catalan", find],
    ["Spanish", { ...find, label: "500 seleccionadas", cancelLabel: "Cancelar" }],
    ["Catalan beside a hidden row", { ...find, label: "500 seleccionades, 1 oculta" }],
    ["More beside a hidden row", { label: "500 seleccionados, 12 ocultos" }],
  ] as const)("keeps everything in a phone's bar with larger text: %s", async (_name, state) => {
    for (const percent of [130, 150, 200]) {
      textAt(percent);
      const el = await bar(358, state);
      for (const width of [358, 328, 288]) {
        await resize(el, width);
        expectWhole(el);
      }
      await resize(el, 358);
      expectWhole(el);
    }
  });

  it("puts an only button's words on two lines only where the number alone leaves too little room", async () => {
    textAt(150);
    const el = await bar(900, find);
    const button = () => {
      const { width, height } = place(el, '[data-test="download"]');
      return [width, height];
    };
    const [width, height] = button();
    let broken = 0;
    for (let narrow = 500; narrow >= 300; narrow -= 10) {
      await resize(el, narrow);
      expectWhole(el);
      expect(el.hasAttribute("data-tight")).toBe(true);
      const dots = place(el, ".rest").top === place(el, ".first").top;
      const drawnNow = button();
      if (dots) expect(drawnNow, `${narrow} px`).toEqual([width, height]);
      else broken++;
      await frames(3);
      expect(button()).toEqual(drawnNow);
    }
    expect(broken).toBeGreaterThan(0);
    expect(button()[1]).toBeGreaterThan(height!);
    const [narrowed] = button();
    el.requestUpdate();
    await el.updateComplete;
    expect(button()[0]).toBe(narrowed);
    await narrowest(el, () => !el.hasAttribute("data-tight"));
    expect(button()).toEqual([width, height]);
  });

  it("leaves an only button all the room beside a number of one digit", async () => {
    textAt(200);
    const el = await bar(358, { ...find, label: "2 seleccionades" });
    const gap = place(el, '[data-test="download"]').left - place(el, ".first").right;
    expect(gap).toBeCloseTo(8, 0);
  });

  it("grows taller without the browser reporting a loop, when it turns narrow in one step", async () => {
    textAt(200);
    const el = await bar(1200, find);
    const { height } = el.getBoundingClientRect();
    const loops = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener("error", loops);
    onTestFinished(() => window.removeEventListener("error", loops));
    await resize(el, 330);
    await frames(2);
    expect(el.getBoundingClientRect().height).toBeGreaterThan(height);
    expect(loops).not.toHaveBeenCalled();
  });
});
