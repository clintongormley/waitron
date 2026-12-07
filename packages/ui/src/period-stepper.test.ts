import { formatDateRange } from "@waitron/shared";
import { html, render, type TemplateResult } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { periodStepper, periodStepperStyles, type PeriodStepperOptions } from "./index.js";
import { cleanup, mount } from "./test-helpers.js";

afterEach(cleanup);

type Button = HTMLElement & { disabled: boolean; updateComplete: Promise<unknown> };

const base = (): PeriodStepperOptions => ({
  title: html`<h2>30 Nov – 6 Dec 2026</h2>`,
  previousLabel: "Previous week",
  nextLabel: "Next week",
  onStep: vi.fn(),
});

async function draw(options: PeriodStepperOptions): Promise<HTMLElement> {
  const view = await mount("<div></div>");
  render(
    html`<style>
        ${periodStepperStyles.cssText} div.row {
          display: flex;
          align-items: center;
        }</style
      >${periodStepper(options)}`,
    view,
  );
  view.classList.add("row");
  await Promise.all([...view.querySelectorAll<Button>("wt-button")].map((b) => b.updateComplete));
  return view;
}

/** Each line the title's text is drawn on: its top and the width its words fill. */
function titleLines(title: Element) {
  const range = document.createRange();
  range.selectNodeContents(title);
  const rows = new Map<number, { top: number; left: number; right: number }>();
  for (const rect of range.getClientRects()) {
    if (!rect.width) continue;
    const row = rows.get(Math.round(rect.top));
    if (row)
      Object.assign(row, {
        left: Math.min(row.left, rect.left),
        right: Math.max(row.right, rect.right),
      });
    else rows.set(Math.round(rect.top), { top: rect.top, left: rect.left, right: rect.right });
  }
  return [...rows.values()].map(({ top, left, right }) => ({ top, width: right - left }));
}

const step = (view: HTMLElement, name: string) =>
  view.querySelector<Button>(`wt-button[data-step="${name}"]`);

it("draws ‹, the title, › and Today straight into the page's row, in that order", async () => {
  const view = await draw({ ...base(), todayLabel: "Today", onToday: () => {} });
  const drawn = [...view.children].filter((child) => child.localName !== "style");
  expect(drawn.map((child) => child.getAttribute("data-step") ?? child.className)).toEqual([
    "previous",
    "fixed-title",
    "next",
    "today",
  ]);
  expect(drawn.map((child) => child.localName)).toEqual([
    "wt-button",
    "div",
    "wt-button",
    "wt-button",
  ]);
  for (const name of ["previous", "next", "today"])
    expect(step(view, name)!.getAttribute("variant")).toBe("secondary");
  expect(step(view, "previous")!.textContent!.trim()).toBe("‹");
  expect(step(view, "previous")!.getAttribute("aria-label")).toBe("Previous week");
  expect(step(view, "next")!.textContent!.trim()).toBe("›");
  expect(step(view, "next")!.getAttribute("aria-label")).toBe("Next week");
  expect(step(view, "today")!.textContent!.trim()).toBe("Today");
  expect(step(view, "today")!.hasAttribute("aria-label")).toBe(false);
  expect(view.querySelector(".fixed-title > h2")!.textContent).toBe("30 Nov – 6 Dec 2026");
  expect(view.querySelector(".fixed-title")!.children).toHaveLength(1);
});

it("draws Today only when it is given both its word and its action", async () => {
  expect(step(await draw(base()), "today")).toBeNull();
  expect(step(await draw({ ...base(), todayLabel: "Today" }), "today")).toBeNull();
  expect(step(await draw({ ...base(), onToday: () => {} }), "today")).toBeNull();
});

it("steps back, forward and to today", async () => {
  const onStep = vi.fn();
  const onToday = vi.fn();
  const view = await draw({ ...base(), onStep, todayLabel: "Today", onToday });
  await userEvent.click(step(view, "previous")!);
  expect(onStep.mock.calls).toEqual([[-1]]);
  await userEvent.click(step(view, "next")!);
  expect(onStep.mock.calls).toEqual([[-1], [1]]);
  expect(onToday).not.toHaveBeenCalled();
  await userEvent.click(step(view, "today")!);
  expect(onToday).toHaveBeenCalledOnce();
  expect(onStep).toHaveBeenCalledTimes(2);
});

it.each([
  ["previous", { previousDisabled: true }],
  ["next", { nextDisabled: true }],
] as const)("switches off only %s when asked, and ignores a press on it", async (name, flag) => {
  const onStep = vi.fn();
  const onToday = vi.fn();
  const view = await draw({ ...base(), ...flag, onStep, todayLabel: "Today", onToday });
  const other = name === "previous" ? "next" : "previous";
  expect(step(view, name)!.disabled).toBe(true);
  expect(step(view, other)!.disabled).toBe(false);
  expect(step(view, "today")!.disabled).toBe(false);
  step(view, name)!.click();
  expect(onStep).not.toHaveBeenCalled();
  step(view, other)!.click();
  expect(onStep.mock.calls).toEqual([[other === "previous" ? -1 : 1]]);
});

it("switches off only Today when asked, and ignores a press on it", async () => {
  const onStep = vi.fn();
  const onToday = vi.fn();
  const view = await draw({ ...base(), onStep, todayLabel: "Today", onToday, todayDisabled: true });
  expect(step(view, "today")!.disabled).toBe(true);
  expect(step(view, "previous")!.disabled).toBe(false);
  expect(step(view, "next")!.disabled).toBe(false);
  step(view, "today")!.click();
  expect(onToday).not.toHaveBeenCalled();
  step(view, "next")!.click();
  expect(onStep.mock.calls).toEqual([[1]]);
});

it("leaves every step on by default", async () => {
  const view = await draw({ ...base(), todayLabel: "Today", onToday: () => {} });
  expect(step(view, "previous")!.disabled).toBe(false);
  expect(step(view, "next")!.disabled).toBe(false);
  expect(step(view, "today")!.disabled).toBe(false);
});

it("keeps the title box as wide as its widest candidate, whichever title shows", async () => {
  const long = formatDateRange("2026-12-28", "2027-01-03", "en");
  const candidates = ["1 – 7 Jun 2026", long, html`<b>May</b>`];
  const width = async (title: TemplateResult, sizes?: PeriodStepperOptions["candidates"]) => {
    const view = await draw({ ...base(), title, candidates: sizes });
    return view.querySelector(".fixed-title")!.getBoundingClientRect().width;
  };
  const short = await width(html`<h2>May</h2>`, candidates);
  const widest = await width(html`<h2>${long}</h2>`, candidates);
  const bare = await width(html`<h2>May</h2>`);
  expect(bare).toBeGreaterThan(0);
  expect(short).toBeGreaterThan(bare * 2);
  expect(Math.abs(short - widest)).toBeLessThanOrEqual(0.5);
  const view = await draw({ ...base(), candidates });
  const sizers = [...view.querySelectorAll(".fixed-title > .fixed-title-sizer")];
  expect(sizers.map((sizer) => sizer.textContent)).toEqual(["1 – 7 Jun 2026", long, "May"]);
  for (const sizer of sizers) {
    expect(sizer.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(sizer).visibility).toBe("hidden");
  }
});

it("rebuilds the hidden titles only when it is given another candidates array", async () => {
  const candidates = ["1 – 7 Jun 2026", "May 2026"];
  const built = vi.spyOn(candidates, "map");
  const view = await mount("<div></div>");
  const drawWith = (list: readonly string[]) =>
    render(periodStepper({ ...base(), candidates: list }), view);
  drawWith(candidates);
  drawWith(candidates);
  expect(built).toHaveBeenCalledOnce();
  drawWith(["June 2026"]);
  drawWith(candidates);
  expect(built).toHaveBeenCalledTimes(2);
  expect(
    [...view.querySelectorAll(".fixed-title-sizer")].map((sizer) => sizer.textContent),
  ).toEqual(candidates);
});

it("centres the title large, bold and in figures of one width, capitalised", async () => {
  const view = await draw({ ...base(), title: html`<h2>week 49</h2>` });
  const reference = document.createElement("span");
  reference.style.fontSize = "var(--wt-font-size-lg)";
  reference.style.fontWeight = "var(--wt-font-weight-bold)";
  view.append(reference);
  const box = getComputedStyle(view.querySelector(".fixed-title")!);
  const title = getComputedStyle(view.querySelector(".fixed-title > h2")!);
  const expected = getComputedStyle(reference);
  expect(box.display).toBe("grid");
  expect(box.justifyItems).toBe("center");
  expect(box.textAlign).toBe("center");
  expect(box.textWrapMode).toBe("nowrap");
  expect(title.fontSize).toBe(expected.fontSize);
  expect(title.fontWeight).toBe(expected.fontWeight);
  expect(title.fontVariantNumeric).toBe("tabular-nums");
  expect(title.marginBlockStart).toBe("0px");
  expect(title.gridArea).toBe("1 / 1");
  expect(
    getComputedStyle(view.querySelector(".fixed-title > h2")!, "::first-letter").textTransform,
  ).toBe("uppercase");
});

it("shrinks the title box in a row too narrow for it and wraps the title inside it", async () => {
  const long = formatDateRange("2026-12-28", "2027-01-03", "en");
  const view = await draw({
    ...base(),
    title: html`<h2>${long}</h2>`,
    candidates: [long, "September 2026"],
    todayLabel: "Today",
    onToday: () => {},
  });
  const box = () => view.querySelector(".fixed-title")!.getBoundingClientRect();
  const title = view.querySelector(".fixed-title > h2")!;
  const lines = () => titleLines(title);
  view.style.inlineSize = "800px";
  const wide = box().width;
  expect(lines()).toHaveLength(1);
  const controls = [...view.children].filter((child) => child.localName === "wt-button");
  const buttonsWidth = controls.reduce((sum, b) => sum + b.getBoundingClientRect().width, 0);
  view.style.inlineSize = `${Math.round(buttonsWidth + wide * 0.7)}px`;
  const narrow = box();
  expect(narrow.width).toBeLessThan(wide);
  const [first, second, ...rest] = lines();
  expect(rest).toHaveLength(0);
  expect(second!.top).toBeGreaterThan(first!.top);
  expect(Math.abs(first!.width - second!.width)).toBeLessThan(first!.width / 3);
  const words = title.getBoundingClientRect();
  expect(words.left).toBeGreaterThanOrEqual(narrow.left);
  expect(words.right).toBeLessThanOrEqual(narrow.right);
  const buttons = ["previous", "next", "today"].map((name) =>
    step(view, name)!.getBoundingClientRect(),
  );
  for (const button of buttons) expect(button.top).toBeCloseTo(buttons[0]!.top, 0);
  expect(narrow.top).toBeLessThan(buttons[0]!.bottom);
  expect(buttons[2]!.right).toBeLessThanOrEqual(view.getBoundingClientRect().right);
});

it("balances a title that could break in several places, rather than filling its first line", async () => {
  const month = "Septiembre de 2026";
  const view = await draw({ ...base(), title: html`<h2>${month}</h2>`, candidates: [month] });
  const title = view.querySelector(".fixed-title > h2")!;
  view.style.inlineSize = "800px";
  const wide = view.querySelector(".fixed-title")!.getBoundingClientRect().width;
  const controls = [...view.children].filter((child) => child.localName === "wt-button");
  const buttonsWidth = controls.reduce((sum, b) => sum + b.getBoundingClientRect().width, 0);
  view.style.inlineSize = `${Math.round(buttonsWidth + wide * 0.85)}px`;
  const [first, second, ...rest] = titleLines(title);
  expect(rest).toHaveLength(0);
  expect(second, "the title wraps").toBeDefined();
  const [shorter, longer] = [first!.width, second!.width].sort((a, b) => a - b);
  expect(shorter! / longer!).toBeGreaterThan(0.5);
});
