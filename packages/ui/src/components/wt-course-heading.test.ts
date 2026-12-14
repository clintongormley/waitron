import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { cleanup, loadPhoneFont, mount, mountInShadowRoot, PHONE_FONT } from "../test-helpers.js";
import type { WtCourseHeading } from "./wt-course-heading.js";
import "./wt-course-heading.js";
import "./wt-button.js";

afterEach(cleanup);

const heading = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>('[role="heading"]')!;
const mark = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>('[part="mark"]');

it("reads as a level 3 heading holding its title", async () => {
  const el = await mount("<wt-course-heading>Drinks · fired 12 min ago</wt-course-heading>");
  expect(heading(el).getAttribute("aria-level")).toBe("3");
  const slot = heading(el).querySelector<HTMLSlotElement>("slot:not([name])")!;
  expect(slot.assignedNodes()[0]!.textContent).toBe("Drinks · fired 12 min ago");
});

it("keeps the course title and its separate action reachable when the title can fold", async () => {
  const el = (await mount(
    '<wt-course-heading>Drinks<button slot="end">Serve all</button></wt-course-heading>',
  )) as WtCourseHeading;
  el.expanded = false;
  el.addEventListener("wt-toggle", (event) => {
    el.expanded = (event as CustomEvent<{ open: boolean }>).detail.open;
  });
  await el.updateComplete;
  const toggle = heading(el).querySelector("button[aria-expanded]")!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(toggle.querySelector('[aria-hidden="true"]')?.textContent).toBe("▸");

  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(toggle);
  await userEvent.keyboard("{Enter}");
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.querySelector('[aria-hidden="true"]')?.textContent).toBe("▾");
  await userEvent.click(page.elementLocator(el.querySelector("button")!));
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
});

it("keeps the fold mark beside the first line of a wrapping course title", async () => {
  const el = (await mount(
    '<wt-course-heading style="width: 280px"><span style="display: inline-flex; width: 100%">Sharing plates, drinks and desserts held for the next course</span><button slot="end">Fire</button></wt-course-heading>',
  )) as WtCourseHeading;
  el.expanded = true;
  await el.updateComplete;

  const range = document.createRange();
  range.selectNodeContents(el.firstElementChild!);
  const titleLines = [...range.getClientRects()].filter((box) => box.width > 0);
  expect(titleLines.length).toBeGreaterThan(1);
  const first = titleLines[0]!;
  const triangle = heading(el).querySelector('[aria-hidden="true"]')!.getBoundingClientRect();
  expect(triangle.top).toBeLessThan(first.bottom);
  expect(triangle.bottom).toBeGreaterThan(first.top);
  expect(triangle.right).toBeLessThan(first.left);
});

it("keeps the word spaces around inline markup in a folding course title", async () => {
  const el = (await mount(
    '<wt-course-heading style="width: 280px">Mains <b>held</b> for later</wt-course-heading>',
  )) as WtCourseHeading;
  el.expanded = true;
  await el.updateComplete;

  const range = document.createRange();
  range.setStart(el.firstChild!, 0);
  range.setEnd(el.firstChild!, "Mains".length);
  const before = range.getBoundingClientRect();
  const inline = el.querySelector("b")!.getBoundingClientRect();
  range.selectNodeContents(el.lastChild!);
  range.setStart(el.lastChild!, 1);
  expect(inline.left - before.right).toBeGreaterThan(1);
  expect(range.getBoundingClientRect().left - inline.right).toBeGreaterThan(1);
});

it("takes the heading level it is given", async () => {
  const el = (await mount(
    '<wt-course-heading level="4">Mains</wt-course-heading>',
  )) as WtCourseHeading;
  expect(heading(el).getAttribute("aria-level")).toBe("4");
  el.level = 2;
  await el.updateComplete;
  expect(heading(el).getAttribute("aria-level")).toBe("2");
});

it.each(["0", "-1", "1.5", "7", "abc", ""])(
  "draws level 3 when its level attribute is %j",
  async (value) => {
    const el = await mount(`<wt-course-heading level="${value}">Mains</wt-course-heading>`);
    expect(heading(el).getAttribute("aria-level")).toBe("3");
  },
);

it.each([0, -1, 1.5, 7, Number.NaN, Number.POSITIVE_INFINITY])(
  "draws level 3 when its level property is %s",
  async (value) => {
    const el = (await mount("<wt-course-heading>Mains</wt-course-heading>")) as WtCourseHeading;
    el.level = value;
    await el.updateComplete;
    expect(heading(el).getAttribute("aria-level")).toBe("3");
  },
);

it("takes each whole level from 1 to 6", async () => {
  const el = (await mount("<wt-course-heading>Mains</wt-course-heading>")) as WtCourseHeading;
  for (const level of [1, 2, 3, 4, 5, 6]) {
    el.level = level;
    await el.updateComplete;
    expect(heading(el).getAttribute("aria-level")).toBe(String(level));
  }
});

it("goes back to level 3 when its level attribute is removed", async () => {
  const el = await mount('<wt-course-heading level="2">Mains</wt-course-heading>');
  expect(heading(el).getAttribute("aria-level")).toBe("2");
  el.removeAttribute("level");
  await (el as WtCourseHeading).updateComplete;
  expect(heading(el).getAttribute("aria-level")).toBe("3");
});

it("draws no mark until it is given one", async () => {
  const el = await mount('<wt-course-heading mark-label="Sent">Mains</wt-course-heading>');
  expect(mark(el)).toBeNull();
});

it("draws the sent mark as a tick before its word, and reads its word as part of the heading", async () => {
  const el = await mount(
    '<wt-course-heading mark="sent" mark-label="Sent">Drinks</wt-course-heading>',
  );
  const pill = mark(el)!;
  expect(pill.getAttribute("aria-hidden")).toBe("true");
  expect(heading(el).textContent!.trim()).toBe("Sent");
  expect(heading(el).querySelector(".visually-hidden")!.textContent).toBe("Sent");
  const icon = pill.querySelector("wt-icon")!;
  expect(icon.getAttribute("name")).toBe("check");
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  expect(pill.textContent!.trim()).toBe("Sent");
  expect(icon.compareDocumentPosition(pill.querySelector("span")!)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

it("is named by its title and then the mark's word, as the browser reads it", async () => {
  await mount(
    '<wt-course-heading mark="sent" mark-label="Sent">Drinks<button slot="end">Serve all</button></wt-course-heading>',
  );
  const session = cdp();
  const frames = (await session.send("Page.getFrameTree" as never)) as {
    frameTree: { childFrames: { frame: { id: string } }[] };
  };
  const tree = (await session.send(
    "Accessibility.getFullAXTree" as never,
    { frameId: frames.frameTree.childFrames[0]!.frame.id } as never,
  )) as { nodes: { role?: { value: string }; name?: { value: string } }[] };
  const names = tree.nodes
    .filter((node) => node.role?.value === "heading")
    .map((node) => node.name?.value);
  expect(names).toEqual(["DRINKS Sent"]);
});

it("puts the end slot outside the heading, after the mark", async () => {
  const el = await mount(
    '<wt-course-heading mark="sent" mark-label="Sent">Drinks<button slot="end">Serve all</button></wt-course-heading>',
  );
  const end = el.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="end"]')!;
  expect(end.assignedElements()[0]!.textContent).toBe("Serve all");
  expect(heading(el).contains(end)).toBe(false);
  const button = el.querySelector("button")!.getBoundingClientRect();
  expect(button.left).toBeGreaterThanOrEqual(mark(el)!.getBoundingClientRect().right);
});

it("paints the heading from tokens: uppercase, bold, letter-spaced, muted, on the page", async () => {
  const el = await mount("<wt-course-heading>Mains</wt-course-heading>");
  el.style.setProperty("--wt-color-bg", "rgb(1, 2, 3)");
  el.style.setProperty("--wt-color-text-muted", "rgb(4, 5, 6)");
  el.style.setProperty("--wt-font-size-sm", "11px");
  el.style.setProperty("--wt-font-weight-bold", "700");
  el.style.setProperty("--wt-letter-spacing-caps", "0.5em");
  el.style.setProperty("--wt-course-heading-padding-bottom", "2px");
  el.style.setProperty("--wt-space-3", "3px");
  el.style.setProperty("--wt-space-4", "4px");
  const box = getComputedStyle(el);
  expect(box.backgroundColor).toBe("rgb(1, 2, 3)");
  expect([box.paddingTop, box.paddingRight, box.paddingBottom, box.paddingLeft]).toEqual([
    "3px",
    "4px",
    "2px",
    "4px",
  ]);
  const text = getComputedStyle(heading(el));
  expect(text.color).toBe("rgb(4, 5, 6)");
  expect(text.fontSize).toBe("11px");
  expect(text.fontWeight).toBe("700");
  expect(text.letterSpacing).toBe("5.5px");
  expect(text.textTransform).toBe("uppercase");
});

it("paints the sent mark from tokens, in plain upright letters", async () => {
  const el = await mount(
    '<wt-course-heading mark="sent" mark-label="Sent">Drinks</wt-course-heading>',
  );
  el.style.setProperty("--wt-color-tab-ready-tint", "rgb(7, 8, 9)");
  el.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
  el.style.setProperty("--wt-color-success", "rgb(13, 14, 15)");
  el.style.setProperty("--wt-font-size-sm", "11px");
  el.style.setProperty("--wt-font-weight-bold", "800");
  el.style.setProperty("--wt-radius-full", "77px");
  el.style.setProperty("--wt-space-1", "1px");
  el.style.setProperty("--wt-space-2", "2px");
  const pill = getComputedStyle(mark(el)!);
  expect(pill.backgroundColor).toBe("rgb(7, 8, 9)");
  expect(pill.color).toBe("rgb(10, 11, 12)");
  expect(pill.fontSize).toBe("11px");
  expect(pill.fontWeight).toBe("800");
  expect(pill.borderTopLeftRadius).toBe("77px");
  expect([pill.paddingTop, pill.paddingRight]).toEqual(["1px", "2px"]);
  expect(pill.textTransform).toBe("none");
  expect(pill.letterSpacing).toBe("normal");
  expect(getComputedStyle(mark(el)!.querySelector("wt-icon")!).color).toBe("rgb(13, 14, 15)");
});

it.each([
  ["now", "sends now"],
  ["held", "held · fire later"],
] as const)(
  "draws the %s mark as its word alone, and reads its word as part of the heading",
  async (kind, word) => {
    const el = await mount(
      `<wt-course-heading mark="${kind}" mark-label="${word}">Mains</wt-course-heading>`,
    );
    const pill = mark(el)!;
    expect(pill.getAttribute("aria-hidden")).toBe("true");
    expect(pill.querySelector("wt-icon")).toBeNull();
    expect(pill.textContent!.trim()).toBe(word);
    expect(heading(el).querySelector(".visually-hidden")!.textContent).toBe(word);
  },
);

it.each([
  ["now", "--wt-color-primary", "--wt-color-on-primary"],
  ["held", "--wt-color-badge-neutral-tint", "--wt-color-text"],
] as const)("paints the %s mark from tokens", async (kind, fill, ink) => {
  const el = await mount(
    `<wt-course-heading mark="${kind}" mark-label="Word">Mains</wt-course-heading>`,
  );
  el.style.setProperty(fill, "rgb(21, 22, 23)");
  el.style.setProperty(ink, "rgb(24, 25, 26)");
  el.style.setProperty("--wt-radius-full", "77px");
  const visibleMark = mark(el)!;
  const pill = getComputedStyle(visibleMark.shadowRoot?.querySelector("span") ?? visibleMark);
  expect(pill.backgroundColor).toBe("rgb(21, 22, 23)");
  expect(pill.color).toBe("rgb(24, 25, 26)");
  expect(pill.borderTopLeftRadius).toBe("77px");
});

it("draws passive Held with the shared grey badge and reads the words once in the heading", async () => {
  const el = await mount(
    '<wt-course-heading mark="held" mark-label="held · fire later">Mains</wt-course-heading>',
  );
  const badge =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-lozenge"]>('wt-lozenge[part="mark"]');
  expect(badge, "Held uses the shared status badge").not.toBeNull();
  await expect
    .element(page.getByRole("heading", { name: /^mains held · fire later$/i }))
    .toBeVisible();
  await badge!.updateComplete;
  const pill = getComputedStyle(badge!.shadowRoot!.querySelector("span")!);
  expect(pill.borderTopStyle).toBe("none");
  expect(pill.boxShadow).toBe("none");
});

it("draws the Held timing button's edge when its fill matches the heading", async () => {
  const el = await mount(
    '<wt-course-heading mark="held" mark-label="Held" mark-action>Mains</wt-course-heading>',
  );
  el.style.setProperty("--wt-color-bg", "rgb(16, 18, 22)");
  el.style.setProperty("--wt-color-surface-sunken", "rgb(16, 18, 22)");
  el.style.setProperty("--wt-color-field-line", "rgb(125, 131, 144)");
  el.style.setProperty("--wt-field-line-width", "1px");
  const button = getComputedStyle(mark(el)!);
  expect(button.backgroundColor).toBe(getComputedStyle(el).backgroundColor);
  expect(button.boxShadow).toBe("rgb(125, 131, 144) 0px 0px 0px 1px inset");
});

it("paints the timing button with the venue font and the pill’s typography", async () => {
  const el = await mount(
    '<wt-course-heading mark="now" mark-label="Sends now" mark-action>Mains</wt-course-heading>',
  );
  el.style.setProperty("--wt-font-family", "monospace");
  el.style.setProperty("--wt-font-size-sm", "11px");
  el.style.setProperty("--wt-font-weight-bold", "800");
  const button = getComputedStyle(mark(el)!);
  expect([button.fontFamily, button.fontSize, button.fontWeight]).toEqual([
    "monospace",
    "11px",
    "800",
  ]);
});

it("focuses the timing action on request and tells the surrounding order which timing was chosen", async () => {
  const el = (await mountInShadowRoot(
    '<wt-course-heading mark="held" mark-label="Held" mark-action>Mains</wt-course-heading>',
  )) as WtCourseHeading;
  const order = (el.getRootNode() as ShadowRoot).host;
  const choices: unknown[] = [];
  const clicks: Event[] = [];
  order.addEventListener("wt-mark-action", (event) => choices.push((event as CustomEvent).detail));
  order.addEventListener("click", (event) => clicks.push(event));
  const action = page.getByRole("button", { name: "Held Mains" });
  await expect.element(action).toBeVisible();
  expect(action.element().hasAttribute("aria-describedby")).toBe(false);
  expect(el.shadowRoot!.querySelector("#mark-hint")).toBeNull();
  await expect.element(page.getByRole("heading", { name: "Mains", exact: true })).toBeVisible();
  el.focusMark();
  expect(el.shadowRoot!.activeElement).toBe(action.element());
  await userEvent.keyboard("{Enter}");
  expect(choices).toEqual([{ mark: "held" }]);
  expect(clicks).toEqual([]);
});

it("keeps a sent course's timing as text when its order enables timing actions", async () => {
  const el = (await mount(
    '<wt-course-heading mark="sent" mark-label="Sent" mark-action>Drinks</wt-course-heading>',
  )) as WtCourseHeading;
  expect(page.getByRole("button").query()).toBeNull();
  expect(heading(el).textContent!.trim()).toBe("Sent");
  expect(mark(el)?.textContent?.trim()).toBe("Sent");
  el.focusMark();
  expect(el.shadowRoot!.activeElement).toBeNull();
});

it("reflects dropping, and paints it from tokens as a dashed outline inside a lifted wash", async () => {
  const el = (await mount("<wt-course-heading>Mains</wt-course-heading>")) as WtCourseHeading;
  el.style.setProperty("--wt-color-surface-lifted", "rgb(31, 32, 33)");
  el.style.setProperty("--wt-color-primary", "rgb(34, 35, 36)");
  el.style.setProperty("--wt-field-line-width-active", "3px");
  el.style.setProperty("--wt-space-1", "5px");
  el.style.setProperty("--wt-radius-sm", "7px");
  expect(getComputedStyle(el).outlineStyle).toBe("none");
  el.dropping = true;
  await el.updateComplete;
  expect(el.hasAttribute("dropping")).toBe(true);
  const box = getComputedStyle(el);
  expect(box.backgroundColor).toBe("rgb(31, 32, 33)");
  expect(box.outlineStyle).toBe("dashed");
  expect(box.outlineColor).toBe("rgb(34, 35, 36)");
  expect(box.outlineWidth).toBe("3px");
  expect(box.outlineOffset).toBe("-5px");
  expect(box.borderTopLeftRadius).toBe("10.5px");
  el.dropping = false;
  await el.updateComplete;
  expect(el.hasAttribute("dropping")).toBe(false);
});

describe("laying out a title, the mark and an action", () => {
  let phoneFont: FontFace;
  beforeAll(async () => {
    phoneFont = await loadPhoneFont();
  });
  afterAll(() => {
    document.fonts.delete(phoneFont);
  });
  const title = "Sharing plates · fired\u00a08\u00a0minutes\u00a0ago";
  const rect = (el: Element) => el.getBoundingClientRect();
  const titleBox = (el: Element) => heading(el);
  const parts = (el: Element) => {
    const style = getComputedStyle(el);
    return {
      title: rect(titleBox(el)),
      mark: rect(mark(el)!),
      button: rect(el.querySelector("wt-button")!),
      left: rect(el).left + parseFloat(style.paddingLeft),
      right: rect(el).right - parseFloat(style.paddingRight),
    };
  };
  /** The title's text, line by line: each line's width, by the text's own boxes. */
  function lines(el: Element): number[] {
    const words = document.createRange();
    words.selectNodeContents(el.firstChild!);
    const tops: { top: number; width: number }[] = [];
    for (const box of words.getClientRects()) {
      if (box.width === 0) continue;
      const line = tops.find((each) => Math.abs(each.top - box.top) < 2);
      if (line) line.width += box.width;
      else tops.push({ top: box.top, width: box.width });
    }
    return tops.map((line) => line.width);
  }
  /** Where the title's letters are drawn, which is wider than its box when they overflow it. */
  function inked(el: Element): DOMRect {
    const words = document.createRange();
    words.selectNodeContents(el.firstChild!);
    const boxes = [...words.getClientRects()].filter((box) => box.width > 0);
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    const right = Math.max(...boxes.map((box) => box.right));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    return new DOMRect(left, top, right - left, bottom - top);
  }
  async function laidOut(width: number, words = title) {
    const el = await mount(
      `<wt-course-heading mark="sent" mark-label="Ordered" style="width: ${width}px">${words}<wt-button slot="end">Serve course</wt-button></wt-course-heading>`,
    );
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    await (el.querySelector("wt-button") as HTMLElement & { updateComplete: Promise<unknown> })
      .updateComplete;
    expect(getComputedStyle(heading(el)).fontFamily).toBe(PHONE_FONT);
    for (let frame = 0; frame < 2; frame++)
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    return el;
  }
  const apart = (a: DOMRect, b: DOMRect) =>
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  const sameLine = (a: DOMRect, b: DOMRect) => a.top < b.bottom && b.top < a.bottom;
  /** The title's first line of text, by the text's own boxes. */
  function firstLine(el: Element): DOMRect {
    const words = document.createRange();
    words.selectNodeContents(el.firstChild!);
    const boxes = [...words.getClientRects()].filter((box) => box.width > 0);
    const top = Math.min(...boxes.map((box) => box.top));
    const line = boxes.filter((box) => Math.abs(box.top - top) < 2);
    const left = Math.min(...line.map((box) => box.left));
    const right = Math.max(...line.map((box) => box.right));
    const bottom = Math.max(...line.map((box) => box.bottom));
    return new DOMRect(left, top, right - left, bottom - top);
  }
  const middle = (box: DOMRect) => (box.top + box.bottom) / 2;
  /** The mark's word, by its text's own box. */
  function markWord(el: Element): DOMRect {
    const words = document.createRange();
    words.selectNodeContents(mark(el)!.querySelector("span")!);
    return words.getBoundingClientRect();
  }
  /** The mark and the action sit at the right of the title's first line, level with its words,
   * and the title's letters stay left of them, a gap clear. */
  function endOnFirstLine(el: Element, gap: number) {
    const { title: words, mark: pill, button, left, right } = parts(el);
    const first = firstLine(el);
    const ink = inked(el);
    expect(Math.abs(middle(markWord(el)) - middle(first))).toBeLessThanOrEqual(0.5);
    expect(sameLine(first, button)).toBe(true);
    expect(pill.top).toBeLessThan(first.bottom);
    expect(button.top).toBeLessThan(first.bottom);
    expect(button.right).toBeCloseTo(right, 0);
    expect(words.left).toBeCloseTo(left, 0);
    expect(words.right).toBeLessThanOrEqual(pill.left - gap + 0.5);
    expect(ink.left).toBeGreaterThanOrEqual(left - 0.5);
    expect(ink.right).toBeLessThanOrEqual(pill.left - gap + 0.5);
  }

  it("keeps everything on one line, the mark just before the action at the right, when there is room", async () => {
    const el = await laidOut(900);
    el.style.setProperty("--wt-space-2", "8px");
    const { title: words, mark: pill, button, left, right } = parts(el);
    expect(lines(el)).toHaveLength(1);
    expect(words.left).toBeCloseTo(left, 0);
    expect(sameLine(words, pill)).toBe(true);
    expect(sameLine(pill, button)).toBe(true);
    expect(button.left - pill.right).toBeCloseTo(8, 0);
    expect(button.right).toBeCloseTo(right, 0);
  });

  it("keeps the mark and action at the right of the title's first line, the title wrapping in the space left of them, when they do not fit beside it", async () => {
    const el = await laidOut(480);
    el.style.setProperty("--wt-space-2", "8px");
    const { mark: pill, button } = parts(el);
    expect(lines(el).length).toBeGreaterThanOrEqual(2);
    expect(sameLine(pill, button)).toBe(true);
    expect(button.left - pill.right).toBeCloseTo(8, 0);
    endOnFirstLine(el, 8);
  });

  /** The mark and the action on a line of their own under the title, at the right, a row gap
   * below it, and the title across the whole heading. */
  function endDropped(el: Element, rowGap: number) {
    const { title: words, mark: pill, button, left, right } = parts(el);
    const end = rect(el.shadowRoot!.querySelector(".end")!);
    expect(words.left).toBeCloseTo(left, 0);
    expect(words.right).toBeCloseTo(right, 0);
    expect(pill.top).toBeGreaterThanOrEqual(words.bottom);
    expect(button.top).toBeGreaterThanOrEqual(words.bottom);
    expect(end.top - words.bottom).toBeCloseTo(rowGap, 0);
    expect(sameLine(pill, button)).toBe(true);
    expect(button.right).toBeCloseTo(right, 0);
  }

  it("keeps the mark and action beside the title while it has ten of its letter sizes beside them, and drops them under it, at the right, once it has less", async () => {
    const el = (await laidOut(900)) as HTMLElement;
    el.style.setProperty("--wt-font-size-sm", "12px");
    el.style.setProperty("--wt-space-2", "8px");
    el.style.setProperty("--wt-space-3", "12px");
    el.style.setProperty("--wt-space-4", "16px");
    const end = rect(el.shadowRoot!.querySelector(".end")!).width;
    el.style.width = `${16 + 120 + 8 + end + 16 + 1}px`;
    endOnFirstLine(el, 8);
    expect(parts(el).title.width).toBeGreaterThanOrEqual(120);
    el.style.width = `${16 + 120 + 8 + end + 16 - 1}px`;
    endDropped(el, 12);
  });

  it("drops the mark and action under a title that would be narrower than its least column beside them, keeping the title to two lines", async () => {
    const el = await laidOut(300);
    el.style.setProperty("--wt-space-2", "8px");
    el.style.setProperty("--wt-space-3", "12px");
    endDropped(el, 12);
    expect(lines(el).length).toBeLessThanOrEqual(2);
    const { mark: pill, button } = parts(el);
    expect(button.left - pill.right).toBeCloseTo(8, 0);
  });

  it("balances a title that takes two lines beside the mark and action", async () => {
    const el = await laidOut(480);
    const drawn = lines(el);
    expect(drawn).toHaveLength(2);
    expect(Math.min(...drawn) / Math.max(...drawn)).toBeGreaterThan(0.6);
  });

  it("lets the title back onto one line, the mark and action still beside it, when the heading widens", async () => {
    const el = (await laidOut(480)) as HTMLElement;
    expect(lines(el).length).toBeGreaterThanOrEqual(2);
    el.style.width = "900px";
    expect(lines(el)).toHaveLength(1);
    endOnFirstLine(el, Number.parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2")));
  });

  it.each([300, 390, 480, 600])(
    "never overlaps the title, the mark and the action, or draws past the heading, at %ipx",
    async (width) => {
      const el = await laidOut(width);
      const { title: words, mark: pill, button, left, right } = parts(el);
      const ink = inked(el);
      expect(apart(pill, button)).toBe(true);
      expect(apart(ink, button)).toBe(true);
      expect(apart(ink, pill)).toBe(true);
      expect(sameLine(pill, button)).toBe(true);
      expect(ink.left).toBeGreaterThanOrEqual(left - 0.5);
      expect(Math.max(pill.right, button.right, words.right)).toBeLessThanOrEqual(right + 0.5);
      expect(button.right).toBeCloseTo(right, 0);
      const gap = Number.parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
      if (width >= 390) endOnFirstLine(el, gap);
      else endDropped(el, Number.parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-3")));
    },
  );

  describe.each([
    "Drinks\u00a0· Fired\u00a05\u00a0min\u00a0ago",
    "Sharing plates · fired\u00a08\u00a0minutes\u00a0ago",
  ])("with a time phrase that cannot break, %j", (words) => {
    it.each([250, 300, 480, 600, 900])("keeps the phrase on one line at %ipx", async (width) => {
      const el = await laidOut(width, words);
      const phrase = document.createRange();
      phrase.setStart(el.firstChild!, words.lastIndexOf(" ") + 1);
      phrase.setEnd(el.firstChild!, words.length);
      const tops = new Set(
        [...phrase.getClientRects()]
          .filter((box) => box.width > 0)
          .map((box) => Math.round(box.top)),
      );
      expect(tops.size).toBe(1);
    });
  });

  it("breaks a name too long for the space left of the mark and action, keeping its letters there", async () => {
    const el = await laidOut(390, "Charcuterieandcheeseboards · fired 8 min ago");
    expect(lines(el).length).toBeGreaterThanOrEqual(2);
    endOnFirstLine(el, Number.parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2")));
  });

  it("is as tall as the mark and its own padding on one line with no action", async () => {
    const el = await mount(
      '<wt-course-heading mark="sent" mark-label="Sent" style="width: 600px">Drinks · fired 12 min ago</wt-course-heading>',
    );
    el.style.setProperty("--wt-space-3", "12px");
    el.style.setProperty("--wt-course-heading-padding-bottom", "6px");
    expect(rect(el).height).toBeCloseTo(12 + rect(mark(el)!).height + 6, 0);
  });

  it("balances the title's lines", async () => {
    const el = await mount("<wt-course-heading>Mains</wt-course-heading>");
    expect(getComputedStyle(titleBox(el)).textWrapStyle).toBe("balance");
  });

  it("puts the mark at the end of the line when there is no action", async () => {
    const el = await mount(
      '<wt-course-heading mark="sent" mark-label="Sent" style="width: 600px">Drinks</wt-course-heading>',
    );
    const right = rect(el).right - parseFloat(getComputedStyle(el).paddingRight);
    expect(rect(mark(el)!).right).toBeCloseTo(right, 0);
  });

  it("puts the action at the end of the line when there is no mark", async () => {
    const el = await mount(
      '<wt-course-heading style="width: 600px">Mains · Held<wt-button slot="end">Fire</wt-button></wt-course-heading>',
    );
    const right = rect(el).right - parseFloat(getComputedStyle(el).paddingRight);
    const button = rect(el.querySelector("wt-button")!);
    expect(button.right).toBeCloseTo(right, 0);
    expect(sameLine(rect(titleBox(el)), button)).toBe(true);
  });
});

describe("the end group", () => {
  const end = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>(".end")!;

  it("is hidden, taking no gap, with no mark and no action", async () => {
    const el = await mount("<wt-course-heading>Mains</wt-course-heading>");
    expect(end(el).hidden).toBe(true);
    expect(getComputedStyle(end(el)).display).toBe("none");
  });

  it("hides again once its action is taken away", async () => {
    const el = (await mount(
      '<wt-course-heading>Mains<button slot="end">Fire</button></wt-course-heading>',
    )) as WtCourseHeading;
    await el.updateComplete;
    expect(end(el).hidden).toBe(false);
    const slot = el.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="end"]')!;
    const changed = new Promise((resolve) => {
      slot.addEventListener("slotchange", resolve, { once: true });
    });
    el.querySelector("button")!.remove();
    await changed;
    await el.updateComplete;
    expect(end(el).hidden).toBe(true);
    expect(getComputedStyle(end(el)).display).toBe("none");
  });

  it("draws a sent mark with no word until it is given one", async () => {
    const el = await mount('<wt-course-heading mark="sent">Mains</wt-course-heading>');
    expect(mark(el)!.textContent!.trim()).toBe("");
    expect(heading(el).textContent!.trim()).toBe("");
  });
});
