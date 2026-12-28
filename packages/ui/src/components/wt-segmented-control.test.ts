import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanup,
  elementPixels,
  emulateForcedColours,
  host,
  mount,
  mountInShadowRoot,
} from "../test-helpers.js";
import { focusFirstInvalid } from "../interactive.js";
import { EMPTY_REQUIRED } from "../index.js";

afterEach(cleanup);
const options = [
  { value: "public", label: "Anyone" },
  { value: "staff_only", label: "Staff only" },
  { value: "not_sold_separately", label: "Nobody" },
];
async function setup(shadow = false) {
  const el = (await (shadow ? mountInShadowRoot : mount)(
    '<wt-segmented-control name="ordering" label="Ordered on its own by"></wt-segmented-control>',
  )) as HTMLElementTagNameMap["wt-segmented-control"];
  el.options = options;
  el.value = "public";
  await el.updateComplete;
  return el;
}
function buttons(el: HTMLElement) {
  return [...(el.shadowRoot?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])];
}

async function setupInheritance() {
  const el = await setup();
  el.options = [{ value: "", label: "Inherit", inherited: true }, ...options];
  el.inheritedValue = "public";
  el.inheritedSuffix = "inherited";
  el.value = "";
  await el.updateComplete;
  return el;
}

test.each(["light", "dark"] as const)("uses the ring and icon tokens in %s", async (theme) => {
  const el = await setupInheritance();
  host.dataset.theme = theme;
  host.style.setProperty("--wt-color-primary", "rgb(11, 12, 13)");
  host.style.setProperty("--wt-color-primary-text", "rgb(14, 15, 16)");
  host.style.setProperty("--wt-color-text-muted", "rgb(17, 18, 19)");
  host.style.setProperty("--wt-segmented-selected-ink", "rgb(20, 21, 22)");
  const [inherit, followed, fixed] = buttons(el);
  const ring = getComputedStyle(followed!);
  expect(getComputedStyle(inherit!).borderInlineEndColor).toBe("rgba(0, 0, 0, 0)");
  expect([ring.outlineColor, ring.outlineWidth, ring.outlineOffset, ring.color]).toEqual([
    "rgb(11, 12, 13)",
    "2px",
    "-2px",
    "rgb(14, 15, 16)",
  ]);
  expect(ring.backgroundColor).toBe(getComputedStyle(fixed!).backgroundColor);
  expect(followed!.getAttribute("aria-checked")).toBe("false");
  const icon = inherit!.querySelector('wt-icon[name="inherit"][size="sm"]')!;
  expect(getComputedStyle(icon).color).toBe("rgb(20, 21, 22)");
  await userEvent.click(followed!);
  expect(ring.outlineStyle).toBe("none");
  expect(getComputedStyle(icon).color).toBe("rgb(17, 18, 19)");
  delete host.dataset.theme;
});

test("names the followed choice alongside the hint and error until a choice is fixed", async () => {
  const el = await setupInheritance();
  el.hint = "Controls ordering.";
  el.error = "Check your choice.";
  const radioGroup = page.elementLocator(group(el));
  const feedback = "Controls ordering. Check your choice.";
  await expect.element(radioGroup).toHaveAccessibleDescription(`${feedback} Anyone, inherited`);
  await expect.element(page.elementLocator(buttons(el)[0]!)).toHaveAccessibleName("Inherit");
  el.inheritedValue = "missing";
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-followed]")).toBeNull();
  await expect.element(radioGroup).toHaveAccessibleDescription(feedback);
  Object.assign(el, { inheritedValue: "public", value: "public" });
  await el.updateComplete;
  await expect.element(radioGroup).toHaveAccessibleDescription(feedback);
  expect(await focusFirstInvalid(host)).toBe(buttons(el)[1]);
});

test.each([false, true])(
  "draws the error on its own line below the choices, hint=%s",
  async (hint) => {
    host.style.width = "900px";
    const el = await setup();
    el.value = "";
    el.hint = hint ? "Controls ordering." : "";
    el.error = "Choose the kind of payment.";
    await el.updateComplete;
    const error = el.shadowRoot!.querySelector("[data-error]")!.getBoundingClientRect();
    const choices = group(el).getBoundingClientRect();
    expect(error.top).toBeGreaterThanOrEqual(choices.bottom);
    expect(error.left).toBe(choices.left);
  },
);

test.each([false, true])("paints contrast mode, inherit=%s", async (inherits) => {
  const el = await (inherits ? setupInheritance() : setup());
  host.style.padding = "10px";
  try {
    await emulateForcedColours("active");
    const [chosen, adjacent, neutral] = buttons(el);
    // Sample the outline at a whole pixel so its blended edge cannot change the measured colour.
    chosen!.style.inlineSize = "96px";
    await userEvent.tab();
    const at = await elementPixels(host);
    const selected = chosen!.getBoundingClientRect();
    const plain = neutral!.getBoundingClientRect();
    expect(at(selected.left + 5, selected.top + 6)).not.toEqual(at(plain.left + 5, plain.top + 6));
    if (inherits) {
      const ring = getComputedStyle(adjacent!);
      const inset = -parseFloat(ring.outlineOffset);
      expect(inset - parseFloat(ring.outlineWidth)).toBeGreaterThan(4);
      const { left, top, width } = adjacent!.getBoundingClientRect();
      const centre = left + width / 2;
      expect(at(centre, top + inset - 1)).not.toEqual(at(centre, top + inset + 1));
    }
    const focus = at(selected.left + 8, selected.top - 3);
    expect(focus).not.toEqual(at(selected.left + 8, selected.top - 6));
    expect(at(selected.right + 3, selected.top + 8)).toEqual(focus);
    await userEvent.keyboard("{ArrowRight}");
    expect(el.shadowRoot!.activeElement).toBe(adjacent);
    expect(el.value).toBe(inherits ? "public" : "staff_only");
  } finally {
    await emulateForcedColours(null);
  }
});

test("presents one selected option and a single Tab stop in a named radio group", async () => {
  const el = await setup();
  expect(buttons(el).map((button) => button.textContent!.trim())).toEqual([
    "Anyone",
    "Staff only",
    "Nobody",
  ]);
  expect(buttons(el).map((button) => button.getAttribute("aria-checked"))).toEqual([
    "true",
    "false",
    "false",
  ]);
  expect(buttons(el).map((button) => button.tabIndex)).toEqual([0, -1, -1]);
  const group = el.shadowRoot!.querySelector('[role="radiogroup"]')!;
  expect(group.getAttribute("aria-label")).toBe("Ordered on its own by");
  expect(el.name).toBe("ordering");
});

test("selecting a different option sends exactly one composed change and consumes the click", async () => {
  const el = await setup(true);
  const changes = vi.fn();
  const clicks = vi.fn();
  document.addEventListener("wt-change", changes);
  document.addEventListener("click", clicks);
  try {
    expect(buttons(el)).toHaveLength(3);
    await userEvent.click(buttons(el)[1]!);
    await userEvent.click(buttons(el)[1]!);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(changes.mock.calls[0]![0].detail).toEqual({ value: "staff_only" });
    expect(clicks).not.toHaveBeenCalled();
    expect(el.value).toBe("staff_only");
    expect(buttons(el).map((button) => button.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
    ]);
  } finally {
    document.removeEventListener("wt-change", changes);
    document.removeEventListener("click", clicks);
  }
});

test("the selected option can send a change on explicit activation when requested", async () => {
  const el = await setup();
  el.setAttribute("reselect", "");
  await el.updateComplete;
  const changes = vi.fn();
  el.addEventListener("wt-change", changes);
  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(buttons(el)[0]);
  await userEvent.keyboard("{Home}");
  expect(changes).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(changes).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { value: "public" } }),
  );
});

test.each([
  { key: "ArrowRight", value: "staff_only", index: 1 },
  { key: "ArrowDown", value: "staff_only", index: 1 },
  { key: "ArrowLeft", value: "not_sold_separately", index: 2 },
  { key: "ArrowUp", value: "not_sold_separately", index: 2 },
  { key: "End", value: "not_sold_separately", index: 2 },
  { key: "Home", value: "public", index: 0 },
])("$key selects and focuses $value", async ({ key, value, index }) => {
  const el = await setup();
  expect(buttons(el)).toHaveLength(3);
  if (key === "Home") el.value = "not_sold_separately";
  await el.updateComplete;
  const selected = buttons(el).find((button) => button.tabIndex === 0)!;
  selected.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, composed: true }));
  await el.updateComplete;
  expect(el.value).toBe(value);
  expect(el.shadowRoot!.activeElement).toBe(buttons(el)[index]);
  expect(buttons(el).filter((button) => button.tabIndex === 0)).toHaveLength(1);
});

test("manual activation moves focus before committing one native button action", async () => {
  const el = await setup();
  el.setAttribute("manual-activation", "");
  await el.updateComplete;
  const changes = vi.fn();
  el.addEventListener("wt-change", changes);
  el.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(el.shadowRoot!.activeElement).toBe(buttons(el)[1]);
  expect(el.value).toBe("public");
  expect(changes).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(el.value).toBe("staff_only");
  expect(changes).toHaveBeenCalledTimes(1);
});

test("disabled choices cannot change by click or keyboard", async () => {
  const el = await setup();
  el.disabled = true;
  await el.updateComplete;
  expect(buttons(el)).toHaveLength(3);
  expect(buttons(el).every((button) => button.disabled)).toBe(true);
  const changes = vi.fn();
  el.addEventListener("wt-change", changes);
  buttons(el)[1]!.click();
  buttons(el)[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
  expect(el.value).toBe("public");
  expect(changes).not.toHaveBeenCalled();
});

test("native Enter and Space choose a button without reaching a form's submit key handler", async () => {
  const el = await setup();
  const keys = vi.fn();
  el.addEventListener("keydown", keys);
  buttons(el)[1]!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(el.value).toBe("staff_only");
  buttons(el)[2]!.focus();
  await userEvent.keyboard(" ");
  await el.updateComplete;
  expect(el.value).toBe("not_sold_separately");
  expect(keys).not.toHaveBeenCalled();
});

test("an unselected group offers its first choice to Tab and ignores unrelated keys", async () => {
  const el = await setup();
  el.value = "";
  await el.updateComplete;
  expect(buttons(el).map((button) => button.tabIndex)).toEqual([0, -1, -1]);
  buttons(el)[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(el.value).toBe("");
  el.value = "not_sold_separately";
  await el.updateComplete;
  buttons(el)[2]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  await el.updateComplete;
  expect(el.value).toBe("public");
});

test("shows the current hint and describes an invalid group with its error", async () => {
  const el = await setup();
  el.hint = "Only staff can order it on its own.";
  el.error = "Choose who can order this dish.";
  await el.updateComplete;
  expect(buttons(el)).toHaveLength(3);
  const group = el.shadowRoot!.querySelector('[role="radiogroup"]')!;
  expect(group.getAttribute("aria-invalid")).toBe("true");
  expect(
    group
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => el.shadowRoot!.getElementById(id)!.textContent!.trim()),
  ).toEqual(["Only staff can order it on its own.", "Choose who can order this dish."]);
  el.error = "";
  await el.updateComplete;
  expect(group.getAttribute("aria-invalid")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
});

test.each(["light", "dark"] as const)("paints selected and plain choices in %s", async (theme) => {
  const el = await setup();
  host.dataset.theme = theme;
  expect(buttons(el)).toHaveLength(3);
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-on-primary", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-color-border", "rgb(13, 14, 15)");
  const [selected, neutral] = buttons(el).map((button) => getComputedStyle(button));
  expect([selected!.backgroundColor, selected!.color]).toEqual(["rgb(10, 11, 12)", "rgb(7, 8, 9)"]);
  expect([neutral!.backgroundColor, neutral!.color, neutral!.borderTopColor]).toEqual([
    "rgb(7, 8, 9)",
    "rgb(10, 11, 12)",
    "rgb(13, 14, 15)",
  ]);
  delete host.dataset.theme;
});

test("inherits a selected colour pair across a shadow root", async () => {
  const el = await setup(true);
  const host = (el.getRootNode() as ShadowRoot).host as HTMLElement;
  host.style.setProperty("--wt-segmented-selected-fill", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-segmented-selected-ink", "rgb(16, 17, 18)");
  const selected = getComputedStyle(buttons(el)[0]!);
  expect([selected.backgroundColor, selected.color]).toEqual([
    "rgb(13, 14, 15)",
    "rgb(16, 17, 18)",
  ]);
});

test("draws every choice in bold medium text with at least the tap height", async () => {
  const el = await setup();
  host.style.setProperty("--wt-font-size-md", "11px");
  host.style.setProperty("--wt-tap-min", "40px");
  const sizes = buttons(el).map((button) => [
    getComputedStyle(button).fontSize,
    getComputedStyle(button).fontWeight,
    button.getBoundingClientRect().height,
  ]);
  expect(sizes).toEqual([
    ["11px", "600", 40],
    ["11px", "600", 40],
    ["11px", "600", 40],
  ]);
});

test.each(["public", "staff_only", "not_sold_separately", ""])(
  "programmatic focus reaches the selected %s choice or first fallback",
  async (value) => {
    const el = await setup();
    el.value = value;
    await el.updateComplete;
    el.focus({ preventScroll: true });
    const selected = buttons(el).find((button) => button.tabIndex === 0)!;
    expect(el.shadowRoot!.activeElement).toBe(selected);
  },
);

/** How many line boxes each word of `button`'s label is drawn across: 1 for a whole word. */
function wordLines(button: HTMLButtonElement): Record<string, number> {
  const lines: Record<string, number> = {};
  const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const word of node.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      lines[word[0]] = range.getClientRects().length;
    }
  }
  return lines;
}
async function setupNarrow(width: number, labels: string[]) {
  const el = await setup();
  host.style.width = `${width}px`;
  el.options = labels.map((label, index) => ({ value: String(index), label }));
  el.value = "0";
  await el.updateComplete;
  return el;
}
const PASS_ES = ["Usar la configuración del perfil", "Mostrar", "Ocultar"];
const group = (el: HTMLElement) =>
  el.shadowRoot!.querySelector<HTMLElement>('[role="radiogroup"]')!;
/** Whether the choices have given up whole words to fit their space. */
const givenWay = (el: HTMLElement) => group(el).hasAttribute("data-squeezed");
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
/** The given-way state after each of several animation frames: one value means it has settled. */
async function statesOverFrames(el: HTMLElement): Promise<boolean[]> {
  const states: boolean[] = [];
  for (let i = 0; i < 5; i++) {
    await frame();
    states.push(givenWay(el));
  }
  return states;
}
function expectInsideControl(el: HTMLElement): void {
  expect(group(el).scrollWidth, "the row runs past the control").toBeLessThanOrEqual(
    group(el).clientWidth,
  );
  const right = el.getBoundingClientRect().right;
  for (const button of buttons(el)) {
    expect(button.getBoundingClientRect().right, button.textContent!.trim()).toBeLessThanOrEqual(
      right + 0.5,
    );
  }
}
function lineCount(button: HTMLButtonElement): number {
  const range = document.createRange();
  range.selectNodeContents(button);
  return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
}

test("fills the available width with equal segments when requested", async () => {
  const el = await setupNarrow(320, ["Menu shortcuts", "Full menu"]);
  el.setAttribute("equal-width", "");
  await el.updateComplete;
  const widths = buttons(el).map((button) => button.getBoundingClientRect().width);
  expect(widths[0]).toBeCloseTo(widths[1]!, 1);
  expect(group(el).getBoundingClientRect().width).toBe(320);
  expectInsideControl(el);
});

test("balances a wrapped short choice across its two lines", async () => {
  const label = "Take one dish now";
  const el = await setupNarrow(236, [label, "Ready"]);
  el.equalWidth = true;
  await el.updateComplete;
  const [choice] = buttons(el);
  const text = [...choice!.childNodes].find((node) => node.textContent === label)!;
  const range = document.createRange();
  range.selectNodeContents(text);
  const widths = [...range.getClientRects()].map((rect) => rect.width);

  expect(widths).toHaveLength(2);
  expect(Math.min(...widths)).toBeGreaterThan(Math.max(...widths) * 0.75);
});

test("a control too narrow for its labels on one line wraps them between words, never inside one", async () => {
  const el = await setupNarrow(300, ["Usar la configuración del perfil", "Mostrar", "Ocultar"]);
  const [profile, show, hide] = buttons(el);
  expect(lineCount(profile!), "the long label had to wrap").toBeGreaterThan(1);
  expect(wordLines(profile!)).toEqual({ Usar: 1, la: 1, configuración: 1, del: 1, perfil: 1 });
  expect(wordLines(show!)).toEqual({ Mostrar: 1 });
  expect(wordLines(hide!)).toEqual({ Ocultar: 1 });
  expect(group(el).scrollWidth).toBeLessThanOrEqual(group(el).clientWidth);
  expect(group(el).getBoundingClientRect().width, "the row fills the control").toBe(300);
  expect(givenWay(el), "whole words fit, so the choices have not given way").toBe(false);
});

test("a word wider than the whole control breaks inside itself rather than widen the control", async () => {
  const word = "Supercalifragilisticexpialidocious";
  const el = await setupNarrow(150, [word]);
  const [only] = buttons(el);
  expect(wordLines(only!)[word]).toBeGreaterThan(1);
  const box = el.getBoundingClientRect();
  expect(only!.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
  expect(only!.scrollWidth).toBeLessThanOrEqual(only!.clientWidth);
});

test("a one-letter choice in a host narrower than the tap target stays tap-target wide", async () => {
  const el = await setupNarrow(20, ["A", "B"]);
  expect(buttons(el)).toHaveLength(2);
  for (const button of buttons(el)) {
    expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  }
});

test("when whole words cannot fit side by side, the choices break inside words rather than run past the control", async () => {
  const el = await setupNarrow(200, PASS_ES);
  expect(givenWay(el)).toBe(true);
  expectInsideControl(el);
  expect(group(el).getBoundingClientRect().width, "the row fills the control").toBe(200);
  for (const button of buttons(el)) {
    expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  }
});

test("a scrolling choice row keeps its labels whole and brings a focused choice into view", async () => {
  const el = await setupNarrow(200, PASS_ES);
  el.setAttribute("scroll-overflow", "");
  await el.updateComplete;
  const row = group(el);
  expect(row.scrollWidth).toBeGreaterThan(row.clientWidth);
  expect(buttons(el).map(lineCount)).toEqual([1, 1, 1]);
  el.value = "2";
  await el.updateComplete;
  expect(row.scrollLeft).toBeGreaterThan(0);
  expect(el.shadowRoot!.activeElement).toBeNull();

  el.value = "0";
  await el.updateComplete;
  expect(row.scrollLeft).toBe(0);
  el.focus();
  await userEvent.keyboard("{End}");
  expect(el.shadowRoot!.activeElement).toBe(buttons(el).at(-1));
  expect(row.scrollLeft).toBeGreaterThan(0);
  el.options = [...el.options];
  await el.updateComplete;
  expect(row.scrollLeft).toBeGreaterThan(0);
  host.style.width = "400px";
  await expect.poll(() => row.scrollWidth).toBe(row.clientWidth);
});

test("a filling scrolling row spans the control while its choices fit, and scrolls whole labels when they do not", async () => {
  const el = await setupNarrow(400, ["Overview", "Waiting", "Ready"]);
  el.scrollOverflow = true;
  el.fill = true;
  await el.updateComplete;
  const row = group(el);
  await expect.poll(() => row.getBoundingClientRect().width).toBe(400);
  const [first, , last] = buttons(el);
  expect(first!.getBoundingClientRect().left).toBe(row.getBoundingClientRect().left);
  expect(last!.getBoundingClientRect().right).toBe(row.getBoundingClientRect().right);
  expect(row.scrollWidth).toBe(row.clientWidth);

  host.style.width = "200px";
  el.options = PASS_ES.map((label, index) => ({ value: String(index), label }));
  await el.updateComplete;
  await expect.poll(() => row.scrollWidth).toBeGreaterThan(row.clientWidth);
  expect(row.getBoundingClientRect().width).toBe(200);
  expect(buttons(el).map(lineCount)).toEqual([1, 1, 1]);
});

test("a row without fill stays as wide as its choices", async () => {
  for (const scrolls of [false, true]) {
    const el = await setupNarrow(400, ["Overview", "Waiting", "Ready"]);
    el.scrollOverflow = scrolls;
    await el.updateComplete;
    const row = group(el);
    const all = buttons(el);
    const width = all.at(-1)!.getBoundingClientRect().right - all[0]!.getBoundingClientRect().left;
    expect(row.getBoundingClientRect().width).toBe(width);
    expect(width).toBeLessThan(300);
    cleanup();
  }
});

test("a scrolling choice row fades the trailing edge only while it hides choices", async () => {
  const el = await setupNarrow(200, PASS_ES);
  el.scrollOverflow = true;
  await el.updateComplete;
  const row = group(el);
  const edge = () => getComputedStyle(row).maskImage;
  expect(edge()).toContain("linear-gradient");
  row.scrollLeft = row.scrollWidth;
  await expect.poll(edge).toBe("none");
  row.scrollLeft = 0;
  await expect.poll(edge).toContain("linear-gradient");
  // Leave room for the longest words in the shared font size while the first label still wraps.
  host.style.width = "320px";
  await expect.poll(edge).toBe("none");
  expect(row.scrollWidth).toBe(row.clientWidth);
  expect(lineCount(buttons(el)[0]!)).toBeGreaterThan(1);
});

test("a revealed choice leaves room for the fade over the following choices", async () => {
  const el = await setupNarrow(200, [
    "A long introductory choice",
    "Waiting",
    "Preparing for service",
    "Ready to serve",
  ]);
  el.style.setProperty("--wt-space-3", "16px");
  el.scrollOverflow = true;
  await el.updateComplete;
  el.value = "1";
  await el.updateComplete;
  const row = group(el);
  expect(getComputedStyle(row).maskImage).toContain("linear-gradient");
  expect(
    row.getBoundingClientRect().right - buttons(el)[1]!.getBoundingClientRect().right,
  ).toBeGreaterThanOrEqual(15);
});

test("revealing a label wider than the clear area shows its start", async () => {
  const el = await setupNarrow(200, PASS_ES);
  el.style.setProperty("--wt-space-3", "16px");
  el.scrollOverflow = true;
  await el.updateComplete;
  const [first] = buttons(el);
  host.style.width = `${first!.offsetWidth + 6}px`;
  const row = group(el);
  expect(row.clientWidth - first!.offsetWidth).toBe(6);
  expect(row.scrollWidth).toBeGreaterThan(row.clientWidth);
  el.value = "2";
  await el.updateComplete;
  expect(row.scrollLeft).toBeGreaterThan(0);
  el.value = "0";
  await el.updateComplete;
  expect(row.scrollLeft).toBe(0);
});

test("widening the space back brings whole words back, and each state then holds", async () => {
  const el = await setupNarrow(200, PASS_ES);
  expect(givenWay(el)).toBe(true);
  host.style.width = "300px";
  await expect.poll(() => givenWay(el)).toBe(false);
  expect(await statesOverFrames(el)).toEqual([false, false, false, false, false]);
  for (const button of buttons(el)) {
    expect(
      Object.values(wordLines(button)).every((lines) => lines === 1),
      button.textContent!,
    ).toBe(true);
  }
  expectInsideControl(el);

  host.style.width = "200px";
  await expect.poll(() => givenWay(el)).toBe(true);
  expect(await statesOverFrames(el)).toEqual([true, true, true, true, true]);
  expectInsideControl(el);
});

test("new labels are measured again", async () => {
  const el = await setupNarrow(220, ["Yes", "No", "Maybe"]);
  expect(givenWay(el)).toBe(false);
  el.options = PASS_ES.map((label, index) => ({ value: String(index), label }));
  await el.updateComplete;
  expect(givenWay(el)).toBe(true);
  expectInsideControl(el);
  el.options = ["Yes", "No", "Maybe"].map((label, index) => ({ value: String(index), label }));
  await el.updateComplete;
  expect(givenWay(el)).toBe(false);
});

test("a larger text size is measured again", async () => {
  const el = await setupNarrow(300, PASS_ES);
  expect(givenWay(el)).toBe(false);
  host.style.setProperty("--wt-font-size-md", "24px");
  await expect.poll(() => givenWay(el)).toBe(true);
  expectInsideControl(el);
  host.style.removeProperty("--wt-font-size-md");
  await expect.poll(() => givenWay(el)).toBe(false);
});

test("a larger text size that leaves the control's height alone is measured again", async () => {
  const el = await setupNarrow(400, ["Straight", "Standard", "Rounded"]);
  el.label = "";
  await el.updateComplete;
  host.style.width = `${Math.ceil(group(el).getBoundingClientRect().width) + 2}px`;
  expect(await statesOverFrames(el), "whole words fit").toEqual([
    false,
    false,
    false,
    false,
    false,
  ]);
  const height = el.getBoundingClientRect().height;
  host.style.setProperty("--wt-font-size-md", "16px");
  expect(el.getBoundingClientRect().height, "only the choices could report the change").toBe(
    height,
  );
  await expect.poll(() => givenWay(el)).toBe(true);
  expectInsideControl(el);
});

test("whole words do not widen a parent that sizes its column to its content", async () => {
  const el = await setup();
  host.style.display = "grid";
  host.style.width = "200px";
  el.options = PASS_ES.map((label, index) => ({ value: String(index), label }));
  await el.updateComplete;
  expect(givenWay(el)).toBe(true);
  expect(el.getBoundingClientRect().right).toBeLessThanOrEqual(host.getBoundingClientRect().right);
  expectInsideControl(el);
  expect(await statesOverFrames(el)).toEqual([true, true, true, true, true]);
});

test("whole words give way when a parent that sizes its column to its content narrows", async () => {
  const el = await setup();
  host.style.display = "grid";
  host.style.width = "400px";
  el.options = ["Straight", "Standard", "Rounded"].map((label, index) => ({
    value: String(index),
    label,
  }));
  await el.updateComplete;
  expect(await statesOverFrames(el), "whole words fit").toEqual([
    false,
    false,
    false,
    false,
    false,
  ]);
  host.style.width = "150px";
  await expect.poll(() => givenWay(el)).toBe(true);
  expect(el.getBoundingClientRect().right).toBeLessThanOrEqual(host.getBoundingClientRect().right);
  expectInsideControl(el);
});

test("whole words that exactly fill the space stay whole, and one pixel less gives way", async () => {
  const el = await setupNarrow(400, ["Straight", "Standard", "Rounded"]);
  const exact = group(el).getBoundingClientRect().width;
  host.style.width = `${exact}px`;
  expect(await statesOverFrames(el)).toEqual([false, false, false, false, false]);
  expectInsideControl(el);
  host.style.width = `${exact - 1}px`;
  await expect.poll(() => givenWay(el)).toBe(true);
  expectInsideControl(el);
});

test("a control out of the page is left alone, and measured again when it comes back", async () => {
  const el = await setupNarrow(200, PASS_ES);
  expect(givenWay(el)).toBe(true);
  el.remove();
  expect(await statesOverFrames(el), "nothing is measured out of the page").toEqual([
    true,
    true,
    true,
    true,
    true,
  ]);
  host.style.width = "400px";
  host.append(el);
  await expect.poll(() => givenWay(el)).toBe(false);
  expectInsideControl(el);
});

test("choosing does not measure the row again", async () => {
  const el = await setupNarrow(300, PASS_ES);
  await statesOverFrames(el);
  const measured = vi.spyOn(group(el), "getBoundingClientRect");
  await userEvent.click(buttons(el)[2]!);
  el.disabled = true;
  await el.updateComplete;
  await statesOverFrames(el);
  expect(el.value).toBe("2");
  expect(measured).not.toHaveBeenCalled();
});

test("hides a repeated visible label while keeping the group named and keyboard-operable", async () => {
  const el = await setup();
  el.setAttribute("hide-label", "");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".label")).toBeNull();
  expect(el.shadowRoot!.querySelector('[role="radiogroup"]')!.getAttribute("aria-label")).toBe(
    "Ordered on its own by",
  );
  buttons(el)[0]!.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(el.value).toBe("staff_only");
  expect(el.shadowRoot!.activeElement).toBe(buttons(el)[1]);
});

test("draws its label by default", async () => {
  const el = await setup();
  expect(el.shadowRoot!.querySelector(".label")?.textContent).toBe("Ordered on its own by");
});

test.each(["invalid", "error"])(
  "marks a missing choice without a sentence via %s",
  async (source) => {
    const el = await setup();
    el.required = true;
    el.value = "";
    host.style.setProperty("--wt-color-danger", "rgb(11, 12, 13)");
    if (source === "invalid") el.setAttribute("invalid", "");
    else el.error = EMPTY_REQUIRED;
    await el.updateComplete;
    const group = el.shadowRoot!.querySelector('[role="radiogroup"]')!;
    expect(group.getAttribute("aria-invalid")).toBe("true");
    expect(group.hasAttribute("aria-describedby")).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(await focusFirstInvalid(host)).toBe(buttons(el)[0]);
    const label = el.shadowRoot!.querySelector(".label")!;
    expect(getComputedStyle(label).color).toBe("rgb(11, 12, 13)");
    for (const button of buttons(el)) {
      expect(getComputedStyle(button).borderTopColor).toBe("rgb(11, 12, 13)");
      expect(getComputedStyle(button).color).not.toBe("rgb(11, 12, 13)");
    }
    el.removeAttribute("invalid");
    el.error = "";
    el.value = "staff_only";
    await el.updateComplete;
    expect(group.hasAttribute("aria-invalid")).toBe(false);
    expect(getComputedStyle(label).color).not.toBe("rgb(11, 12, 13)");
  },
);

test("a required group draws the shared red star 4 px after its label and says it is required", async () => {
  const el = await setup();
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  const group = el.shadowRoot!.querySelector('[role="radiogroup"]')!;
  expect(el.shadowRoot!.querySelector("[data-required]")).toBeNull();
  expect(group.hasAttribute("aria-required")).toBe(false);
  el.required = true;
  await el.updateComplete;
  const mark = el.shadowRoot!.querySelector(".label [data-required]")!;
  expect(mark.textContent).toBe("*");
  expect(mark.getAttribute("aria-hidden")).toBe("true");
  expect(getComputedStyle(mark).color).toBe("rgb(13, 14, 15)");
  expect(getComputedStyle(mark).marginInlineStart).toBe("4px");
  expect(group.getAttribute("aria-required")).toBe("true");
  expect(group.getAttribute("aria-label")).toBe("Ordered on its own by");
});

test("turning equal segments off measures the row again, so the choices stay inside the control", async () => {
  const el = await setupNarrow(300, PASS_ES);
  el.setAttribute("equal-width", "");
  await el.updateComplete;
  host.style.width = "200px";
  await expect.poll(() => group(el).getBoundingClientRect().width).toBe(200);
  await frame();
  el.removeAttribute("equal-width");
  await el.updateComplete;
  expectInsideControl(el);
});

/** The box of `text`'s first occurrence inside `button`. */
function textBox(button: HTMLButtonElement, text: string): DOMRect {
  const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.textContent!.indexOf(text);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + text.length);
    return range.getBoundingClientRect();
  }
  throw new Error(`no "${text}" in ${button.textContent}`);
}

test("an option's detail is drawn as its own line under its label, and its name reads both apart", async () => {
  const el = await setup();
  el.options = [
    { value: "waiting", label: "Waiting", detail: "12" },
    { value: "ready", label: "Ready", detail: "3", accessibleLabel: "Ready 3, 1 late" },
  ];
  el.value = "ready";
  await el.updateComplete;
  const [waiting, ready] = buttons(el);
  const name = textBox(waiting!, "Waiting");
  const detail = textBox(waiting!, "12");
  expect(detail.top, "the detail starts below its label").toBeGreaterThanOrEqual(name.bottom - 1);
  expect(detail.top - name.bottom, "no empty line between them").toBeLessThan(detail.height / 2);
  const style = getComputedStyle(waiting!);
  const contentTop =
    waiting!.getBoundingClientRect().top +
    parseFloat(style.borderTopWidth) +
    parseFloat(style.paddingTop);
  expect(Math.abs(name.top - contentTop), "no empty line above the label").toBeLessThan(
    name.height / 2,
  );
  await expect.element(page.elementLocator(waiting!)).toHaveAccessibleName("Waiting 12");
  await expect.element(page.elementLocator(ready!)).toHaveAccessibleName("Ready 3, 1 late");
});

test("an option without a detail draws its label alone, on one line", async () => {
  const el = await setup();
  el.options = [{ value: "waiting", label: "Waiting", detail: "12" }, ...options];
  await el.updateComplete;
  const plain = buttons(el).slice(1);
  expect(plain.map((button) => button.children.length)).toEqual([0, 0, 0]);
  expect(plain.map((button) => button.textContent!.trim())).toEqual(
    options.map((option) => option.label),
  );
  expect(plain.map((button) => button.hasAttribute("aria-label"))).toEqual([false, false, false]);
  expect(lineCount(buttons(el)[0]!)).toBe(2);
  expect(plain.map(lineCount)).toEqual([1, 1, 1]);
});

test("a detail reads the muted token, and the selected choice's own ink once chosen", async () => {
  const el = await setup();
  host.style.setProperty("--wt-color-text-muted", "rgb(17, 18, 19)");
  host.style.setProperty("--wt-segmented-selected-ink", "rgb(20, 21, 22)");
  el.options = [
    { value: "waiting", label: "Waiting", detail: "12" },
    { value: "ready", label: "Ready", detail: "3" },
  ];
  el.value = "ready";
  await el.updateComplete;
  const detailOf = (button: HTMLButtonElement) => button.querySelector("[part~='detail']")!;
  const [waiting, ready] = buttons(el);
  expect(getComputedStyle(detailOf(waiting!)).color).toBe("rgb(17, 18, 19)");
  expect(getComputedStyle(detailOf(ready!)).color).toBe("rgb(20, 21, 22)");
});

test("an arrow key moves the choice without scrolling the page or reaching a key handler outside", async () => {
  const el = await setup();
  const outside = vi.fn();
  el.addEventListener("keydown", outside);
  const arrow = new KeyboardEvent("keydown", {
    key: "ArrowDown",
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  buttons(el)[0]!.dispatchEvent(arrow);
  await el.updateComplete;
  expect(el.value).toBe("staff_only");
  expect(arrow.defaultPrevented, "the page would scroll").toBe(true);
  expect(outside).not.toHaveBeenCalled();
});

test("a group with no hint or error is described by nothing, and an error alone describes it", async () => {
  const el = await setup();
  const radioGroup = group(el);
  expect(radioGroup.hasAttribute("aria-describedby")).toBe(false);
  el.error = "Choose who can order this dish.";
  await el.updateComplete;
  expect(radioGroup.getAttribute("aria-describedby")!.split(" ")).toHaveLength(1);
  await expect
    .element(page.elementLocator(radioGroup))
    .toHaveAccessibleDescription("Choose who can order this dish.");
});

test("every choice is a button part a screen can style, and a choice needing attention also says so", async () => {
  const el = await setup();
  el.options = [options[0]!, { ...options[1]!, attention: true }, options[2]!];
  await el.updateComplete;
  expect(buttons(el).map((button) => button.part.contains("button"))).toEqual([true, true, true]);
  expect(buttons(el).map((button) => button.part.contains("attention"))).toEqual([
    false,
    true,
    false,
  ]);
});

test("an unanswered required choice marks its label and every border without a sentence", async () => {
  const el = await setup();
  el.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  el.value = "";
  el.required = true;
  el.invalid = true;
  await el.updateComplete;
  const group = el.shadowRoot!.querySelector('[role="radiogroup"]')!;
  expect(group.getAttribute("aria-invalid")).toBe("true");
  expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(getComputedStyle(el.shadowRoot!.querySelector(".label")!).color).toBe("rgb(13, 14, 15)");
  for (const button of buttons(el))
    expect(getComputedStyle(button).borderTopColor).toBe("rgb(13, 14, 15)");
  expect(await focusFirstInvalid(host)).toBe(buttons(el)[0]);
  el.invalid = false;
  await el.updateComplete;
  expect(group.hasAttribute("aria-invalid")).toBe(false);
});
