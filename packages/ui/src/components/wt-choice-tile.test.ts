import { afterAll, afterEach, beforeAll, describe, expect, onTestFinished, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { cleanup, host, loadPhoneFont, mount, PHONE_FONT, textLines } from "../test-helpers.js";
import "../index.js";

afterEach(cleanup);

test("centres a short label when centered is set by property", async () => {
  const tile = (await mount(
    '<wt-choice-tile label="Cash in" selected></wt-choice-tile>',
  )) as HTMLElementTagNameMap["wt-choice-tile"];
  tile.centered = true;
  await tile.updateComplete;
  const label = tile.shadowRoot!.querySelector("[part=label]")!;
  expect(getComputedStyle(label).textAlign).toBe("center");
});

test("selected pills use the dark fill and keep a native pressed state without a check", async () => {
  const tile = await mount(
    '<wt-choice-tile variant="pill" label="Bill 2" selected></wt-choice-tile>',
  );
  host.style.setProperty("--wt-color-text", "rgb(25, 35, 45)");
  host.style.setProperty("--wt-color-surface", "rgb(245, 244, 243)");
  const button = tile.shadowRoot!.querySelector("button")!;
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(tile.shadowRoot!.querySelector("[part=check]")).toBeNull();
  expect(getComputedStyle(button).backgroundColor).toBe("rgb(25, 35, 45)");
  expect(getComputedStyle(button).color).toBe("rgb(245, 244, 243)");
});

test("reserves the leading check column and paints selection with the shared tokens", async () => {
  const tile = await mount(
    '<wt-choice-tile label="Whole bill" hint="€80.52" check-position="start"></wt-choice-tile>',
  );
  host.style.setProperty("--wt-color-surface-lifted", "rgb(211, 233, 241)");
  host.style.setProperty("--wt-color-primary", "rgb(15, 117, 120)");
  host.style.setProperty("--wt-color-primary-text", "rgb(17, 90, 100)");
  const button = tile.shadowRoot?.querySelector("button");
  expect(button).toBeInstanceOf(HTMLButtonElement);
  const mark = tile.shadowRoot!.querySelector<HTMLElement>("[part=check]")!;
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  expect(button!.getBoundingClientRect().height).toBe(56);
  expect(mark.getBoundingClientRect().width).toBe(22);
  expect(mark.getBoundingClientRect().right).toBeLessThan(label.getBoundingClientRect().left);
  expect(button!.getAttribute("aria-pressed")).toBe("false");
  expect(mark.querySelector("wt-icon")).toBeNull();

  tile.setAttribute("selected", "");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button!.getAttribute("aria-pressed")).toBe("true");
  expect(getComputedStyle(button!).backgroundColor).toBe("rgb(211, 233, 241)");
  expect(getComputedStyle(button!).borderInlineStartColor).toBe("rgb(15, 117, 120)");
  expect(getComputedStyle(button!).borderInlineStartWidth).toBe("2px");
  const icon = mark.querySelector("wt-icon")!;
  expect(icon.shadowRoot?.querySelector("path")).toBeInstanceOf(SVGPathElement);
  expect(getComputedStyle(icon).color).toBe("rgb(17, 90, 100)");
});

test("shows the selected mark after the payment hint and omits an empty hint", async () => {
  const tile = await mount(
    '<wt-choice-tile label="Whole bill" hint="€80.52" selected></wt-choice-tile>',
  );
  const hint = tile.shadowRoot!.querySelector("[part=hint]")!;
  const marks = tile.shadowRoot!.querySelectorAll("[part=check]");
  expect(hint?.textContent).toBe("€80.52");
  expect(hint).toBeVisible();
  expect(marks).toHaveLength(1);
  const mark = marks[0]!;
  expect(mark.querySelector("wt-icon")?.shadowRoot?.querySelector("path")).toBeInstanceOf(
    SVGPathElement,
  );
  expect(mark.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    hint.getBoundingClientRect().right,
  );

  Object.assign(tile, { hintSuffix: " paid" });
  await (tile as HTMLElementTagNameMap["wt-choice-tile"]).updateComplete;
  expect(hint.querySelector("[part=hint-suffix]")?.textContent).toBe(" paid");
  tile.setAttribute("hint", "");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(tile.shadowRoot!.querySelector("[part=hint]")).toBeNull();
});

test("supports native activation and disables it when asked", async () => {
  const tile = await mount('<wt-choice-tile label="Items"></wt-choice-tile>');
  const button = tile.shadowRoot?.querySelector("button");
  expect(button).toBeInstanceOf(HTMLButtonElement);
  const pressed = vi.fn();
  tile.addEventListener("click", pressed);
  tile.focus();
  expect(tile.shadowRoot!.activeElement).toBe(button);
  await userEvent.keyboard("{Enter}");
  expect(pressed).toHaveBeenCalledOnce();
  await userEvent.click(button!);
  expect(pressed).toHaveBeenCalledTimes(2);

  tile.setAttribute("disabled", "");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button!.disabled).toBe(true);
  await userEvent.click(tile, { force: true });
  expect(pressed).toHaveBeenCalledTimes(2);
});

/** A real left-button press or release at the middle of `target`, through the browser's input. */
async function mouse(type: "mousePressed" | "mouseReleased", target: Element): Promise<void> {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  const box = target.getBoundingClientRect();
  await cdp().send("Input.dispatchMouseEvent", {
    type,
    x: frame.left + (box.left + box.width / 2) * scale,
    y: frame.top + (box.top + box.height / 2) * scale,
    button: "left",
    clickCount: 1,
  });
}

describe("a busy tile", () => {
  async function busyTile() {
    const tile = (await mount(
      '<wt-choice-tile label="Items" selected></wt-choice-tile>',
    )) as HTMLElement & { busy: boolean; updateComplete: Promise<unknown> };
    const button = tile.shadowRoot!.querySelector("button")!;
    const pressed = vi.fn();
    tile.addEventListener("click", pressed);
    tile.focus();
    const setBusy = async (busy: boolean) => {
      tile.busy = busy;
      await tile.updateComplete;
    };
    return { tile, button, pressed, setBusy };
  }

  test("says it is busy and unavailable only while busy, and keeps its focus", async () => {
    const { tile, button, setBusy } = await busyTile();
    expect([button.getAttribute("aria-busy"), button.getAttribute("aria-disabled")]).toEqual([
      null,
      null,
    ]);
    await setBusy(true);
    expect(tile.hasAttribute("busy")).toBe(true);
    expect([button.getAttribute("aria-busy"), button.getAttribute("aria-disabled")]).toEqual([
      "true",
      "true",
    ]);
    expect(button.disabled).toBe(false);
    expect(tile.shadowRoot!.activeElement).toBe(button);
    await setBusy(false);
    expect(tile.hasAttribute("busy")).toBe(false);
    expect([button.getAttribute("aria-busy"), button.getAttribute("aria-disabled")]).toEqual([
      null,
      null,
    ]);
  });

  test("ignores a tap, Enter and Space while busy, and leaves Tab alone", async () => {
    const { tile, button, pressed, setBusy } = await busyTile();
    const cancelled: [string, boolean][] = [];
    const keys = (event: KeyboardEvent) => cancelled.push([event.key, event.defaultPrevented]);
    window.addEventListener("keydown", keys);
    onTestFinished(() => window.removeEventListener("keydown", keys));
    await setBusy(true);
    await userEvent.click(button, { force: true });
    button.click();
    tile.click();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(pressed).not.toHaveBeenCalled();
    await setBusy(false);
    await userEvent.keyboard("{Enter}");
    expect(pressed).toHaveBeenCalledOnce();
    await setBusy(true);
    await userEvent.keyboard("{Tab}");
    expect(cancelled).toEqual([
      ["Enter", true],
      [" ", true],
      ["Enter", false],
      ["Tab", false],
    ]);
  });

  const nextTask = () => new Promise((done) => setTimeout(done));

  test("a Space press begun while busy and ended after does nothing; a later click or press does", async () => {
    const { tile, pressed, setBusy } = await busyTile();
    await setBusy(true);
    await userEvent.keyboard("{ >}");
    await setBusy(false);
    await userEvent.keyboard("{/ }");
    expect(pressed).not.toHaveBeenCalled();
    await nextTask();
    tile.click();
    expect(pressed).toHaveBeenCalledOnce();
    await userEvent.keyboard(" ");
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  test("a Space press begun while busy and held, repeating, past it does nothing", async () => {
    const { tile, pressed, setBusy } = await busyTile();
    await setBusy(true);
    // One keyboard call holds the key through its repeats, so busy clears on the first keydown.
    const repeats: boolean[] = [];
    const clearOnFirst = (event: KeyboardEvent) => {
      repeats.push(event.repeat);
      tile.busy = false;
    };
    window.addEventListener("keydown", clearOnFirst);
    onTestFinished(() => window.removeEventListener("keydown", clearOnFirst));
    await userEvent.keyboard("{ >3/}");
    expect(repeats).toEqual([false, true, true]);
    expect(pressed).not.toHaveBeenCalled();
  });

  test("a mouse press begun while busy and released after does nothing; a later click or mouse press does", async () => {
    const { tile, button, pressed, setBusy } = await busyTile();
    await setBusy(true);
    await mouse("mousePressed", button);
    await setBusy(false);
    await mouse("mouseReleased", button);
    expect(pressed).not.toHaveBeenCalled();
    await nextTask();
    tile.click();
    expect(pressed).toHaveBeenCalledOnce();
    await mouse("mousePressed", button);
    await mouse("mouseReleased", button);
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  test("a press begun while busy and cancelled holds back no later click", async () => {
    const { tile, button, pressed, setBusy } = await busyTile();
    await setBusy(true);
    const pointer = { bubbles: true, composed: true, isPrimary: true };
    button.dispatchEvent(new PointerEvent("pointerdown", pointer));
    await setBusy(false);
    button.dispatchEvent(new PointerEvent("pointercancel", pointer));
    await nextTask();
    tile.click();
    expect(pressed).toHaveBeenCalledOnce();
  });

  test("shows a waiting pointer while busy", async () => {
    const { button, setBusy } = await busyTile();
    expect(getComputedStyle(button).cursor).toBe("pointer");
    await setBusy(true);
    expect(getComputedStyle(button).cursor).toBe("progress");
  });
});

test("an immediate choice names the action without announcing a toggle state", async () => {
  const tile = await mount(
    '<wt-choice-tile label="Table 9" hint="Free" check-position="none"></wt-choice-tile>',
  );
  const action = tile.shadowRoot!.querySelector("button")!;
  expect(action.hasAttribute("aria-pressed")).toBe(false);
  const hint = tile.shadowRoot!.querySelector("[part=hint]")!;
  const inset = action.getBoundingClientRect().right - hint.getBoundingClientRect().right;
  expect(inset).toBeLessThanOrEqual(16);
});

test("a row that opens more choices says whether they are open, and says nothing otherwise", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Print again"></wt-choice-tile>',
  );
  const button = tile.shadowRoot!.querySelector("button")!;
  expect(button.hasAttribute("aria-expanded")).toBe(false);
  tile.setAttribute("aria-expanded", "false");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button.getAttribute("aria-expanded")).toBe("false");
  tile.setAttribute("aria-expanded", "true");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button.getAttribute("aria-expanded")).toBe("true");
  tile.removeAttribute("aria-expanded");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button.hasAttribute("aria-expanded")).toBe(false);
});

test("a tile whose label is a sign is spoken by its accessible name, and by its label otherwise", async () => {
  const tile = await mount(
    '<wt-choice-tile label="…" accessible-name="Percentage off"></wt-choice-tile>',
  );
  const button = tile.shadowRoot!.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toBe("Percentage off");
  tile.removeAttribute("accessible-name");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button.hasAttribute("aria-label")).toBe(false);
});

test("a hidden check draws no tick but keeps the pressed state and the selected paint", async () => {
  const tile = await mount('<wt-choice-tile label="€20" check-position="hidden"></wt-choice-tile>');
  host.style.setProperty("--wt-color-surface-lifted", "rgb(211, 233, 241)");
  host.style.setProperty("--wt-color-primary", "rgb(15, 117, 120)");
  const button = tile.shadowRoot!.querySelector("button")!;
  expect(button.getAttribute("aria-pressed")).toBe("false");
  expect(tile.shadowRoot!.querySelector("[part=check]")).toBeNull();

  tile.setAttribute("selected", "");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(tile.shadowRoot!.querySelector("[part=check]")).toBeNull();
  expect(tile.shadowRoot!.querySelector("wt-icon")).toBeNull();
  expect(getComputedStyle(button).backgroundColor).toBe("rgb(211, 233, 241)");
  expect(getComputedStyle(button).borderInlineStartColor).toBe("rgb(15, 117, 120)");
});

test("puts a decorative swatch before the button label", async () => {
  const tile = await mount(
    '<wt-choice-tile label="Lunch" check-position="hidden"><span slot="leading" aria-hidden="true">●</span></wt-choice-tile>',
  );
  const button = tile.shadowRoot!.querySelector("button")!;
  const swatch = tile.querySelector('[slot="leading"]')!;
  const label = tile.shadowRoot!.querySelector("[part=label]")!;
  expect(swatch.assignedSlot?.closest("button")).toBe(button);
  expect(swatch).toBeVisible();
  expect(swatch.getBoundingClientRect().right).toBeLessThan(label.getBoundingClientRect().left);
  expect(page.getByRole("button", { name: "Lunch", exact: true }).query()).toBe(button);
});

test("a detail line sits under the label, inside the button and its name, in muted small text", async () => {
  const tile = await mount(
    '<wt-choice-tile label="Bacon" hint="+€1.50"><span slot="detail">Gluten · Milk</span></wt-choice-tile>',
  );
  host.style.setProperty("--wt-color-text-muted", "rgb(90, 91, 92)");
  host.style.setProperty("--wt-font-size-sm", "13px");
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector("[part=label]")!.getBoundingClientRect();
  const detail = tile.querySelector("[slot=detail]")!;
  const line = detail.getBoundingClientRect();
  expect(page.getByRole("button", { name: "Bacon Gluten · Milk +€1.50" }).query()).toBe(button);
  expect(line.top).toBeGreaterThanOrEqual(label.bottom);
  expect(line.left).toBe(label.left);
  const hint = tile.shadowRoot!.querySelector("[part=hint]")!.getBoundingClientRect();
  expect(line.right).toBeLessThanOrEqual(hint.left);
  expect(button.getBoundingClientRect().bottom).toBeGreaterThan(line.bottom);
  expect(getComputedStyle(detail).color).toBe("rgb(90, 91, 92)");
  expect(getComputedStyle(detail).fontWeight).toBe("400");
  expect(getComputedStyle(detail).fontSize).toBe("13px");
});

test("a narrow tile with no detail keeps every letter of its label inside the label, clear of the hint", async () => {
  const tile = await mount(
    '<wt-choice-tile style="inline-size: 155px" label="Split equally" hint="Between guests"></wt-choice-tile>',
  );
  const label = tile.shadowRoot!.querySelector("[part=label]")!;
  const box = label.getBoundingClientRect();
  const hint = tile.shadowRoot!.querySelector("[part=hint]")!.getBoundingClientRect();
  const letters = document.createRange();
  letters.selectNodeContents(label);
  const rects = [...letters.getClientRects()];
  expect(box.width).toBeGreaterThan(0);
  expect(rects.length).toBeGreaterThan(0);
  for (const rect of rects) {
    expect(rect.left).toBeGreaterThanOrEqual(box.left);
    expect(rect.right).toBeLessThanOrEqual(box.right);
    expect(rect.right).toBeLessThanOrEqual(hint.left);
  }
});

test("a default tile keeps a table name's words together beside a long booking hint", async () => {
  const tile = await mount(`
    <wt-choice-tile style="inline-size: 358px" check-position="none"
      label="Terrace 5" hint="Booked for 13:30 · Montgomery and guests · 2 guests">
    </wt-choice-tile>
  `);
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const name = [...label.childNodes].find((node) => node.textContent === "Terrace 5")!;
  const word = new Range();
  word.setStart(name, 0);
  word.setEnd(name, "Terrace".length);
  expect(word.getClientRects()).toHaveLength(1);
});

test("a default tile wraps a long unbroken table name and hint inside the row", async () => {
  const tile = await mount(`
    <wt-choice-tile style="inline-size: 314px" check-position="none"
      label="TerraceWindowTogetherForTheWholeWeddingParty"
      hint="Seated with MontgomeryFitzwilliamFeatherstonehaughLongbottom">
    </wt-choice-tile>
  `);
  const button = tile.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const hint = tile.shadowRoot!.querySelector<HTMLElement>("[part=hint]")!;
  const labelLines = textLines(label);
  const hintLines = textLines(hint);
  expect(labelLines.length).toBeGreaterThan(1);
  expect(hintLines.length).toBeGreaterThan(1);
  const hintBox = hint.getBoundingClientRect();
  for (const line of labelLines) expect(line.right).toBeLessThanOrEqual(hintBox.left);
  for (const line of hintLines) expect(line.right).toBeLessThanOrEqual(button.right - 14);
});

test("a selected pill paints its detail and hint in its own inverted text colour, not the muted one", async () => {
  const tile = await mount(
    '<wt-choice-tile variant="pill" label="Bacon" hint="+€1.50" selected><span slot="detail">Gluten · Milk</span></wt-choice-tile>',
  );
  host.style.setProperty("--wt-color-surface", "rgb(245, 244, 243)");
  host.style.setProperty("--wt-color-text-muted", "rgb(90, 91, 92)");
  const detail = tile.querySelector("[slot=detail]")!;
  const hint = tile.shadowRoot!.querySelector("[part=hint]")!;
  expect(getComputedStyle(detail).color).toBe("rgb(245, 244, 243)");
  expect(getComputedStyle(hint).color).toBe("rgb(245, 244, 243)");

  tile.removeAttribute("selected");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(getComputedStyle(detail).color).toBe("rgb(90, 91, 92)");
  expect(getComputedStyle(hint).color).toBe("rgb(90, 91, 92)");
});

test("a medium-weight label is medium at rest and bold when picked; the default stays bold", async () => {
  const weightOf = (tile: Element) =>
    getComputedStyle(tile.shadowRoot!.querySelector("[part=label]")!).fontWeight;
  const plain = await mount('<wt-choice-tile label="Bill 2"></wt-choice-tile>');
  host.style.setProperty("--wt-font-weight-medium", "500");
  host.style.setProperty("--wt-font-weight-bold", "700");
  expect(weightOf(plain)).toBe("700");
  expect(plain.shadowRoot!.querySelector("[part=label]")!.textContent).toBe("Bill 2");
  const tile = await mount('<wt-choice-tile label="Rare" label-weight="medium"></wt-choice-tile>');
  host.style.setProperty("--wt-font-weight-medium", "500");
  host.style.setProperty("--wt-font-weight-bold", "700");
  expect(weightOf(tile)).toBe("500");
  tile.setAttribute("selected", "");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(weightOf(tile)).toBe("700");
});

test("picking a medium-weight tile keeps its size when its name fits its column in medium but not in bold", async () => {
  const tile = await mount(
    '<wt-choice-tile style="inline-size: 400px" label="Bearnaise" hint="+€1.50" label-weight="medium"></wt-choice-tile>',
  );
  const updated = () => (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const nameWidth = () => {
    const name = document.createRange();
    name.selectNodeContents(document.createTreeWalker(label, NodeFilter.SHOW_TEXT).nextNode()!);
    return name.getBoundingClientRect().width;
  };
  const medium = nameWidth();
  tile.setAttribute("selected", "");
  await updated();
  const bold = nameWidth();
  tile.removeAttribute("selected");
  await updated();
  expect(bold).toBeGreaterThan(medium + 2);

  const column = document.createElement("style");
  column.textContent = `wt-choice-tile::part(label) {
    inline-size: ${(medium + bold) / 2}px;
    overflow-wrap: break-word;
    contain: inline-size;
  }`;
  host.prepend(column);
  const rect = (element: Element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  };
  const before = { tile: rect(button), label: rect(label) };
  expect(before.tile.height).toBe(56);

  tile.setAttribute("selected", "");
  await updated();
  expect({ tile: rect(button), label: rect(label) }).toEqual(before);
  expect(page.getByRole("button", { name: "Bearnaise +€1.50", exact: true }).query()).toBe(button);
});

test("picking a tile taller than its minimum keeps its height and its label where it was", async () => {
  const tile = await mount(
    '<wt-choice-tile style="inline-size: 155px" label="Split equally between every guest" hint="Even"></wt-choice-tile>',
  );
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector("[part=label]")!;
  const before = { tile: button.getBoundingClientRect(), label: label.getBoundingClientRect() };
  expect(before.tile.height).toBeGreaterThan(56);
  tile.setAttribute("selected", "");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(getComputedStyle(button).borderTopWidth).toBe("2px");
  expect(button.getBoundingClientRect().height).toBe(before.tile.height);
  expect(label.getBoundingClientRect().top).toBe(before.label.top);
});

test("a row-sized action is a 52px line-bordered row: a 20px primary icon, a bold label and a muted 13px hint", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Print again" hint="Bar"><wt-icon slot="leading" name="printer" size="lg"></wt-icon></wt-choice-tile>',
  );
  host.style.setProperty("--wt-color-text-muted", "rgb(90, 91, 92)");
  host.style.setProperty("--wt-color-primary-text", "rgb(17, 90, 100)");
  host.style.setProperty("--wt-color-border", "rgb(200, 201, 202)");
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const hint = tile.shadowRoot!.querySelector<HTMLElement>("[part=hint]")!;
  const icon = tile.querySelector<HTMLElement>("wt-icon")!;
  expect(tile.getAttribute("size")).toBe("row");
  expect(button.hasAttribute("aria-pressed")).toBe(false);
  const box = button.getBoundingClientRect();
  expect(box.height).toBe(52);
  expect(getComputedStyle(button).borderTopLeftRadius).toBe("8px");
  expect(getComputedStyle(button).borderTopWidth).toBe("1px");
  expect(getComputedStyle(button).borderTopColor).toBe("rgb(200, 201, 202)");
  expect(getComputedStyle(label).fontSize).toBe("16px");
  expect(getComputedStyle(label).fontWeight).toBe("600");
  expect(getComputedStyle(hint).fontSize).toBe("13px");
  expect(getComputedStyle(hint).fontWeight).toBe("500");
  expect(getComputedStyle(hint).color).toBe("rgb(90, 91, 92)");
  const iconBox = icon.getBoundingClientRect();
  expect(iconBox.width).toBe(20);
  expect(iconBox.height).toBe(20);
  expect(getComputedStyle(icon).color).toBe("rgb(17, 90, 100)");
  expect(getComputedStyle(button).paddingInlineStart).toBe("14px");
  expect(iconBox.left - box.left).toBe(15);
  expect(label.getBoundingClientRect().left - iconBox.right).toBe(10);
  expect(box.right - hint.getBoundingClientRect().right).toBe(15);
});

test("a one-line row-sized action stays at --wt-menu-row-height with no hint, with a hint beside its label and with a ›, though its words have 8px above and below", async () => {
  await mount(
    `<div>
      <wt-choice-tile size="row" check-position="none" label="Defer payment"><wt-icon slot="leading" name="page"></wt-icon></wt-choice-tile>
      <wt-choice-tile size="row" check-position="none" label="Print again" hint="Bar"><wt-icon slot="leading" name="printer"></wt-icon></wt-choice-tile>
      <wt-choice-tile size="row" check-position="none" label="Refund" hint="Bar" chevron><wt-icon slot="leading" name="card-clock"></wt-icon></wt-choice-tile>
    </div>`,
  );
  host.style.inlineSize = "390px";
  const rowHeight = parseFloat(getComputedStyle(host).getPropertyValue("--wt-menu-row-height"));
  expect(rowHeight).toBeGreaterThan(0);
  const tiles = [...host.querySelectorAll("wt-choice-tile")];
  expect(tiles).toHaveLength(3);
  for (const tile of tiles) {
    const label = tile.getAttribute("label");
    const button = tile.shadowRoot!.querySelector("button")!;
    const labelLines = [...textLines(tile.shadowRoot!.querySelector("[part=label]")!)];
    expect(labelLines, label!).toHaveLength(1);
    const hint = tile.shadowRoot!.querySelector("[part=hint]");
    if (hint !== null) {
      const hintLines = [...textLines(hint)];
      expect(hintLines, label!).toHaveLength(1);
      expect(Math.abs(hintLines[0]!.top - labelLines[0]!.top), `${label} hint beside`).toBeLessThan(
        4,
      );
    }
    expect(getComputedStyle(tile.shadowRoot!.querySelector(".words")!).paddingBlockStart).toBe(
      "8px",
    );
    expect(button.getBoundingClientRect().height, label!).toBe(rowHeight);
  }
});

test("a row with chevron ends with a muted › after its hint, hidden from screen readers; a row without, or a tile that is not a row, draws none", async () => {
  await mount(
    `<div>
      <wt-choice-tile id="opens" size="row" check-position="none" label="Defer payment" hint="Account" chevron><wt-icon slot="leading" name="page" size="lg"></wt-icon></wt-choice-tile>
      <wt-choice-tile id="acts" size="row" check-position="none" label="Print again" hint="Bar"><wt-icon slot="leading" name="printer" size="lg"></wt-icon></wt-choice-tile>
      <wt-choice-tile id="tile" check-position="none" label="Print again" chevron></wt-choice-tile>
    </div>`,
  );
  host.style.setProperty("--wt-color-text-muted", "rgb(90, 91, 92)");
  const opens = host.querySelector("#opens")!;
  expect(opens.hasAttribute("chevron")).toBe(true);
  const button = opens.shadowRoot!.querySelector("button")!;
  const chevrons = opens.shadowRoot!.querySelectorAll('wt-icon[name="chevron-right"]');
  expect(chevrons).toHaveLength(1);
  const chevron = chevrons[0] as HTMLElement;
  expect(button.lastElementChild).toBe(chevron);
  expect(chevron.getAttribute("aria-hidden")).toBe("true");
  expect(getComputedStyle(chevron).color).toBe("rgb(90, 91, 92)");
  expect(getComputedStyle(chevron).flexGrow).toBe("0");
  expect(getComputedStyle(chevron).flexShrink).toBe("0");
  const hint = opens.shadowRoot!.querySelector("[part=hint]")!.getBoundingClientRect();
  const label = opens.shadowRoot!.querySelector("[part=label]")!.getBoundingClientRect();
  const mark = chevron.getBoundingClientRect();
  const box = button.getBoundingClientRect();
  expect(mark.left).toBeGreaterThanOrEqual(hint.right);
  expect(hint.right).toBeGreaterThan(label.right);
  expect(Math.abs(hint.top + hint.height / 2 - (label.top + label.height / 2))).toBeLessThan(2);
  expect(box.right - mark.right).toBe(15);
  const acts = host.querySelector("#acts")!;
  expect(acts.shadowRoot!.querySelector('wt-icon[name="chevron-right"]')).toBeNull();
  const tile = host.querySelector("#tile")!;
  expect(tile.hasAttribute("chevron")).toBe(true);
  expect(tile.shadowRoot!.querySelector('wt-icon[name="chevron-right"]')).toBeNull();
});

test("a row whose › arrives after it is drawn puts a hint that loses its room under the label, and back beside it when the › goes, though the label keeps its size", async () => {
  // The hint is as wide as the ›, so the label's box is the same with the hint beside it and no ›
  // as with the › and the hint under it: nothing but the › itself can trigger a new measurement.
  const tile = await mount(
    `<wt-choice-tile size="row" check-position="none" label="Defer payment" hint="€5"><wt-icon slot="leading" name="page"></wt-icon></wt-choice-tile>
    <style>wt-choice-tile::part(hint), wt-choice-tile::part(chevron) { flex: none; inline-size: 24px; }</style>`,
  );
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const hint = tile.shadowRoot!.querySelector<HTMLElement>("[part=hint]")!;
  const words = tile.shadowRoot!.querySelector<HTMLElement>(".words")!;
  const textBox = tile.shadowRoot!.querySelector<HTMLElement>(".text")!;
  const frames = () =>
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  host.style.inlineSize = "600px";
  const range = document.createRange();
  range.selectNodeContents(label);
  const gap = parseFloat(getComputedStyle(button).columnGap);
  // Room for the label, the gap and the hint, with 12px to spare: less than the ›'s 24px and gap.
  const wordsWidth = Math.ceil(range.getBoundingClientRect().width) + gap + 24 + 12;
  host.style.inlineSize = `${600 - words.getBoundingClientRect().width + wordsWidth}px`;
  const hintUnder = () =>
    hint.getBoundingClientRect().top >= textBox.getBoundingClientRect().bottom - 0.5;
  await frames();
  expect(hintUnder()).toBe(false);
  await vi.waitFor(() => expect(button.hasAttribute("data-hint-under")).toBe(false));
  const before = label.getBoundingClientRect();

  tile.setAttribute("chevron", "");
  await frames();
  expect(hintUnder()).toBe(true);
  const after = label.getBoundingClientRect();
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  await vi.waitFor(() => expect(button.hasAttribute("data-hint-under")).toBe(true));

  tile.removeAttribute("chevron");
  await frames();
  expect(hintUnder()).toBe(false);
  await vi.waitFor(() => expect(button.hasAttribute("data-hint-under")).toBe(false));
});

test("a 390px row-sized action with a long hint that has no spaces keeps its 20px icon and its label on one line, and wraps the hint inside the row", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Print again" hint="KitchenReceiptPrinterWithAnExtraordinarilyLongNameAndNoSpacesAtAll"><wt-icon slot="leading" name="printer"></wt-icon></wt-choice-tile>',
  );
  host.style.inlineSize = "390px";
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const hint = tile.shadowRoot!.querySelector<HTMLElement>("[part=hint]")!;
  const iconBox = tile.querySelector("wt-icon")!.getBoundingClientRect();
  const box = button.getBoundingClientRect();
  expect(box.width).toBe(390);
  expect(iconBox.width).toBe(20);
  expect(iconBox.height).toBe(20);
  const labelLines = [...textLines(label)];
  expect(labelLines).toHaveLength(1);
  expect(labelLines[0]!.left - iconBox.right).toBe(10);
  const hintLines = [...textLines(hint)];
  expect(hintLines.length).toBeGreaterThan(1);
  for (const line of hintLines) {
    expect(line.left).toBeGreaterThanOrEqual(labelLines[0]!.right);
    expect(line.right).toBeLessThanOrEqual(box.right - 14);
  }
});

test("a row-sized action narrower than its words keeps its icon at 20px", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Print again" hint="KitchenReceiptPrinterWithAnExtraordinarilyLongNameAndNoSpacesAtAll"><wt-icon slot="leading" name="printer"></wt-icon></wt-choice-tile>',
  );
  host.style.inlineSize = "100px";
  const iconBox = tile.querySelector("wt-icon")!.getBoundingClientRect();
  expect(iconBox.width).toBe(20);
  expect(iconBox.height).toBe(20);
});

test("a row-sized action grows past 52px when its label wraps", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Make it a full invoice for a company" hint="for a company"></wt-choice-tile>',
  );
  host.style.inlineSize = "160px";
  expect(tile.shadowRoot!.querySelector("button")!.getBoundingClientRect().height).toBeGreaterThan(
    52,
  );
});

test("a tile with no size keeps the default tile's 56px height, 18px label and 14px hint", async () => {
  const tile = await mount('<wt-choice-tile label="Whole bill" hint="€80.52"></wt-choice-tile>');
  expect(tile.getAttribute("size")).toBe("default");
  const button = tile.shadowRoot!.querySelector("button")!;
  expect(button.getBoundingClientRect().height).toBe(56);
  expect(getComputedStyle(tile.shadowRoot!.querySelector("[part=label]")!).fontSize).toBe("18px");
  expect(getComputedStyle(tile.shadowRoot!.querySelector("[part=hint]")!).fontSize).toBe("14px");
});

test("a large tile is 64px with its 20px bold label 20px in and its muted 18px hint on the same line at the right end", async () => {
  const tile = await mount(
    '<wt-choice-tile size="large" check-position="hidden" style="inline-size: 358px" label="10%" hint="€7.32"></wt-choice-tile>',
  );
  host.style.setProperty("--wt-color-text-muted", "rgb(90, 91, 92)");
  host.style.setProperty("--wt-color-text", "rgb(20, 21, 22)");
  expect(tile.getAttribute("size")).toBe("large");
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const hint = tile.shadowRoot!.querySelector<HTMLElement>("[part=hint]")!;
  const box = button.getBoundingClientRect();
  expect(box.height).toBe(64);
  expect(getComputedStyle(label).fontSize).toBe("20px");
  expect(getComputedStyle(label).fontWeight).toBe("600");
  expect(getComputedStyle(label).color).toBe("rgb(20, 21, 22)");
  expect(getComputedStyle(hint).fontSize).toBe("18px");
  expect(getComputedStyle(hint).color).toBe("rgb(90, 91, 92)");
  const labelBox = label.getBoundingClientRect();
  const hintBox = hint.getBoundingClientRect();
  expect(labelBox.left - box.left).toBe(20);
  expect(box.right - hintBox.right).toBe(20);
  expect(hintBox.left).toBeGreaterThan(labelBox.right);
  expect(hintBox.top + hintBox.height / 2).toBeCloseTo(labelBox.top + labelBox.height / 2, 0);
  expect(textLines(hint)).toHaveLength(1);
});

test("picking a large hidden-check tile keeps its pressed state, paints the chosen look and moves nothing", async () => {
  const tile = await mount(
    '<wt-choice-tile size="large" check-position="hidden" style="inline-size: 358px" label="10%" hint="€7.32"></wt-choice-tile>',
  );
  host.style.setProperty("--wt-color-surface-lifted", "rgb(211, 233, 241)");
  host.style.setProperty("--wt-color-primary", "rgb(15, 117, 120)");
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector("[part=label]")!;
  const hint = tile.shadowRoot!.querySelector("[part=hint]")!;
  const before = { label: label.getBoundingClientRect(), hint: hint.getBoundingClientRect() };
  expect(button.getAttribute("aria-pressed")).toBe("false");
  expect(getComputedStyle(button).borderTopWidth).toBe("1px");
  tile.setAttribute("selected", "");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(tile.shadowRoot!.querySelector("[part=check]")).toBeNull();
  expect(getComputedStyle(button).borderTopWidth).toBe("2px");
  expect(getComputedStyle(button).borderInlineStartColor).toBe("rgb(15, 117, 120)");
  expect(getComputedStyle(button).backgroundColor).toBe("rgb(211, 233, 241)");
  expect(button.getBoundingClientRect().height).toBe(64);
  expect(label.getBoundingClientRect().left).toBe(before.label.left);
  expect(hint.getBoundingClientRect().right).toBe(before.hint.right);
});

test("a large immediate-action tile with no hint is 64px, its 20px label 20px in, with no pressed state", async () => {
  const tile = await mount(
    '<wt-choice-tile size="large" check-position="none" label="Custom amount"></wt-choice-tile>',
  );
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  expect(button.hasAttribute("aria-pressed")).toBe(false);
  expect(tile.shadowRoot!.querySelector("[part=hint]")).toBeNull();
  expect(button.getBoundingClientRect().height).toBe(64);
  expect(getComputedStyle(label).fontSize).toBe("20px");
  expect(label.getBoundingClientRect().left - button.getBoundingClientRect().left).toBe(20);
});

test("a row-sized action draws its icon at --wt-menu-row-icon-size", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Print again" hint="Bar"><wt-icon slot="leading" name="printer"></wt-icon></wt-choice-tile>',
  );
  expect(getComputedStyle(host).getPropertyValue("--wt-menu-row-icon-size").trim()).toBe("20px");
  host.style.setProperty("--wt-menu-row-icon-size", "24px");
  const iconBox = tile.querySelector("wt-icon")!.getBoundingClientRect();
  expect(iconBox.width).toBe(24);
  expect(iconBox.height).toBe(24);
});

const deferredRow =
  '<wt-choice-tile size="row" check-position="none" label="Close as deferred payment" hint="pay later"><wt-icon slot="leading" name="card-clock"></wt-icon></wt-choice-tile>';

function rowParts(tile: Element) {
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const hint = tile.shadowRoot!.querySelector<HTMLElement>("[part=hint]")!;
  const icon = tile.querySelector("wt-icon")!.getBoundingClientRect();
  const middle = (box: { top: number; bottom: number }) => (box.top + box.bottom) / 2;
  return {
    button,
    labelLines: [...textLines(label)],
    hintLines: [...textLines(hint)],
    icon,
    middle,
  };
}

test("a row-sized action whose hint has no room on the label's line puts the hint under the label at its left edge and centres the icon on the two lines", async () => {
  const tile = await mount(deferredRow);
  host.style.inlineSize = "600px";
  // Just wide enough for the label on one line, whatever the machine's font, so the hint has no
  // room.
  const { button, labelLines: wide } = rowParts(tile);
  const end = getComputedStyle(button);
  const room =
    wide[0]!.right -
    host.getBoundingClientRect().left +
    parseFloat(end.paddingInlineEnd) +
    parseFloat(end.borderInlineEndWidth);
  host.style.inlineSize = `${Math.ceil(room) + 4}px`;
  await vi.waitFor(() => {
    const { labelLines, hintLines, icon, middle } = rowParts(tile);
    expect(labelLines).toHaveLength(1);
    expect(hintLines).toHaveLength(1);
    const [label, hint] = [labelLines[0]!, hintLines[0]!];
    expect(hint.top).toBeGreaterThanOrEqual(label.bottom - 0.5);
    expect(Math.abs(hint.left - label.left)).toBeLessThan(0.5);
    expect(Math.abs(middle(icon) - (label.top + hint.bottom) / 2)).toBeLessThan(1);
  });
});

test("a row-sized action whose label wraps keeps its icon level with the label's first line, and centres it again once the label fits", async () => {
  const tile = await mount(deferredRow);
  host.style.inlineSize = "200px";
  await vi.waitFor(() => {
    const { labelLines, hintLines, icon, middle } = rowParts(tile);
    expect(new Set(labelLines.map((line) => Math.round(line.top))).size).toBeGreaterThan(1);
    expect(Math.abs(middle(icon) - middle(labelLines[0]!))).toBeLessThan(1);
    expect(hintLines[0]!.top).toBeGreaterThanOrEqual(labelLines.at(-1)!.bottom - 0.5);
    expect(Math.abs(hintLines[0]!.left - labelLines[0]!.left)).toBeLessThan(0.5);
  });
  host.style.inlineSize = "600px";
  await vi.waitFor(() => {
    const { button, labelLines, icon, middle } = rowParts(tile);
    expect(labelLines).toHaveLength(1);
    expect(Math.abs(middle(icon) - middle(button.getBoundingClientRect()))).toBeLessThan(1);
  });
});

test("a row-sized action moved elsewhere on the page still follows its label's wrapping, and one that stops being a row stops", async () => {
  const tile = await mount(deferredRow);
  const button = tile.shadowRoot!.querySelector("button")!;
  host.style.inlineSize = "200px";
  await vi.waitFor(() => expect(button.hasAttribute("data-label-wraps")).toBe(true));
  tile.remove();
  host.append(tile);
  host.style.inlineSize = "600px";
  await vi.waitFor(() => {
    const { labelLines, icon, middle } = rowParts(tile);
    expect(labelLines).toHaveLength(1);
    expect(Math.abs(middle(icon) - middle(button.getBoundingClientRect()))).toBeLessThan(1);
  });
  host.style.inlineSize = "200px";
  await vi.waitFor(() => expect(button.hasAttribute("data-label-wraps")).toBe(true));
  tile.setAttribute("size", "default");
  await vi.waitFor(() => expect(button.hasAttribute("data-label-wraps")).toBe(false));
});

test("a row-sized action whose label wraps and has no hint keeps its icon level with the label's first line", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Close as deferred payment"><wt-icon slot="leading" name="card-clock"></wt-icon></wt-choice-tile>',
  );
  host.style.inlineSize = "200px";
  await vi.waitFor(() => {
    const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
    const lines = [...textLines(label)];
    const icon = tile.querySelector("wt-icon")!.getBoundingClientRect();
    expect(new Set(lines.map((line) => Math.round(line.top))).size).toBeGreaterThan(1);
    expect(
      Math.abs((icon.top + icon.bottom) / 2 - (lines[0]!.top + lines[0]!.bottom) / 2),
    ).toBeLessThan(1);
  });
});

/** Sets the row's width so its label's medium text fits on one line and its bold text does not. */
async function betweenWeights(tile: Element) {
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const [visible, bold] = [...label.children] as HTMLElement[];
  const textWidth = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
  };
  host.style.inlineSize = "600px";
  const chrome = 600 - label.getBoundingClientRect().width;
  const [mediumWidth, boldWidth] = [textWidth(visible!), textWidth(bold!)];
  expect(boldWidth - mediumWidth).toBeGreaterThan(4);
  host.style.inlineSize = `${chrome + (mediumWidth + boldWidth) / 2}px`;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  expect(textLines(visible!)).toHaveLength(1);
  expect(new Set([...textLines(bold!)].map((line) => Math.round(line.top))).size).toBe(2);
}

function expectIconCentred(tile: Element) {
  const button = tile.shadowRoot!.querySelector("button")!;
  expect(button.hasAttribute("data-label-wraps")).toBe(false);
  const icon = tile.querySelector("wt-icon")!.getBoundingClientRect();
  const row = button.getBoundingClientRect();
  expect(Math.abs((icon.top + icon.bottom) / 2 - (row.top + row.bottom) / 2)).toBeLessThan(1);
}

const mediumRow =
  '<wt-choice-tile size="row" check-position="none" label-weight="medium" label="Close as deferred payment"><wt-icon slot="leading" name="card-clock"></wt-icon></wt-choice-tile>';

test("a medium-weight row-sized action whose medium label fits on one line keeps its icon centred, though its bold copy would wrap", async () => {
  const tile = await mount(mediumRow);
  await betweenWeights(tile);
  expectIconCentred(tile);
});

test("a row-sized action switched to the medium weight measures its medium label again", async () => {
  const tile = await mount(mediumRow);
  await betweenWeights(tile);
  tile.setAttribute("label-weight", "bold");
  const button = tile.shadowRoot!.querySelector("button")!;
  await vi.waitFor(() => expect(button.hasAttribute("data-label-wraps")).toBe(true));
  tile.setAttribute("label-weight", "medium");
  await vi.waitFor(() => expectIconCentred(tile));
});

test("a row-sized action detached from the page watches its label only once it is back", async () => {
  const observe = vi.spyOn(ResizeObserver.prototype, "observe");
  const tile = await mount(deferredRow);
  const label = tile.shadowRoot!.querySelector("[part=label]")!;
  const watches = () => observe.mock.calls.filter(([target]) => target === label).length;
  tile.setAttribute("size", "default");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const before = watches();
  tile.remove();
  tile.setAttribute("size", "row");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(watches()).toBe(before);
  host.append(tile);
  expect(watches()).toBe(before + 1);
});

const longHintRow =
  '<wt-choice-tile size="row" check-position="none" label="Close as deferred payment" hint="for a company with a long trading name"><wt-icon slot="leading" name="card-clock"></wt-icon></wt-choice-tile>';

function expectHintLinesFromLabelEdge(tile: Element) {
  const { labelLines, hintLines } = rowParts(tile);
  expect(hintLines.length).toBeGreaterThan(1);
  expect(hintLines[0]!.top).toBeGreaterThanOrEqual(labelLines.at(-1)!.bottom - 0.5);
  for (const line of hintLines) expect(Math.abs(line.left - labelLines[0]!.left)).toBeLessThan(0.5);
}

test("a row-sized action whose hint drops under the label and wraps starts each of its lines at the label's left edge", async () => {
  const tile = await mount(longHintRow);
  host.style.inlineSize = "240px";
  await vi.waitFor(() => expectHintLinesFromLabelEdge(tile));
});

test("a row-sized action whose hint arrives after it is drawn and drops under the label starts each of its lines at the label's left edge", async () => {
  const tile = await mount(longHintRow.replace(/ hint="[^"]*"/, ""));
  host.style.inlineSize = "240px";
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  tile.setAttribute("hint", "for a company with a long trading name");
  await vi.waitFor(() => expectHintLinesFromLabelEdge(tile));
});

test("a row-sized action whose hint wraps beside the label keeps its lines at the row's end", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Refund" hint="only the items still on the receipt and not already refunded"><wt-icon slot="leading" name="card-clock"></wt-icon></wt-choice-tile>',
  );
  host.style.inlineSize = "240px";
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const { labelLines, hintLines } = rowParts(tile);
  const hintBox = tile.shadowRoot!.querySelector("[part=hint]")!.getBoundingClientRect();
  expect(hintLines.length).toBeGreaterThan(1);
  expect(hintBox.left).toBeGreaterThan(labelLines[0]!.right);
  for (const line of hintLines) expect(Math.abs(line.right - hintBox.right)).toBeLessThan(0.5);
});

test("a row-sized action with a tall detail under its label keeps a wrapped hint beside them at the row's end", async () => {
  const tile = await mount(
    '<wt-choice-tile size="row" check-position="none" label="Refund" hint="only the items still on the receipt"><wt-icon slot="leading" name="card-clock"></wt-icon><span slot="detail">One<br>two<br>three<br>four<br>five</span></wt-choice-tile>',
  );
  host.style.inlineSize = "300px";
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const { labelLines, hintLines } = rowParts(tile);
  const hintBox = tile.shadowRoot!.querySelector("[part=hint]")!.getBoundingClientRect();
  expect(hintLines.length).toBeGreaterThan(1);
  expect(hintBox.top).toBeGreaterThan(labelLines[0]!.bottom);
  expect(hintBox.left).toBeGreaterThan(labelLines[0]!.right);
  for (const line of hintLines) expect(Math.abs(line.right - hintBox.right)).toBeLessThan(0.5);
});

function expectIconLevelWithFirstLine(tile: Element) {
  const button = tile.shadowRoot!.querySelector("button")!;
  const label = tile.shadowRoot!.querySelector("[part=label]")!;
  const lines = [...textLines(label.firstElementChild!)];
  expect(new Set(lines.map((line) => Math.round(line.top))).size).toBe(2);
  expect(button.hasAttribute("data-label-wraps")).toBe(true);
  const icon = tile.querySelector("wt-icon")!.getBoundingClientRect();
  expect(
    Math.abs((icon.top + icon.bottom) / 2 - (lines[0]!.top + lines[0]!.bottom) / 2),
  ).toBeLessThan(1);
}

test("a medium-weight row-sized action measures its label again when picking turns it bold, and again when unpicking turns it back", async () => {
  const tile = await mount(mediumRow.replace('check-position="none"', 'check-position="end"'));
  await betweenWeights(tile);
  expectIconCentred(tile);
  tile.setAttribute("selected", "");
  await vi.waitFor(() => expectIconLevelWithFirstLine(tile));
  tile.removeAttribute("selected");
  await vi.waitFor(() => expectIconCentred(tile));
});

test("a medium-weight row-sized action measures its label again when its text changes and the bold copy keeps the label's size", async () => {
  const tile = await mount(mediumRow);
  await betweenWeights(tile);
  const label = tile.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
  const before = label.getBoundingClientRect();
  tile.setAttribute("label", "Close as deferred payment now");
  await (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const after = label.getBoundingClientRect();
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  await vi.waitFor(() => expectIconLevelWithFirstLine(tile));
});

describe("in the phone font, a tile that grows with its words", () => {
  let phoneFont: FontFace;
  beforeAll(async () => {
    phoneFont = await loadPhoneFont();
  });
  afterAll(() => {
    document.fonts.delete(phoneFont);
  });
  async function phoneMount(markup: string) {
    const tile = await mount(markup);
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.fontFamily = "var(--wt-font-family)";
    await document.fonts.ready;
    const inner = tile.shadowRoot!;
    const label = inner.querySelector<HTMLElement>('[part="label"]')!;
    expect(getComputedStyle(label).fontFamily).toBe(PHONE_FONT);
    return { tile, label, button: () => inner.querySelector("button")!.getBoundingClientRect() };
  }

  test("a default tile whose words pass its minimum height grows only by its words, 2px each side", async () => {
    const { tile, label, button } = await phoneMount(
      '<wt-choice-tile style="width: 171px" label="Coca-Cola Zero (with Cola)" hint="€1.50" check-position="hidden"></wt-choice-tile>',
    );
    expect(textLines(label).length).toBeGreaterThanOrEqual(2);
    const words = tile.shadowRoot!.querySelector(".text")!.getBoundingClientRect().height;
    expect(words + 4).toBeGreaterThan(56);
    expect(button().height).toBeCloseTo(words + 4, 0);
  });

  test("a pill whose label wraps grows only by its words, 2px each side", async () => {
    const { tile, label, button } = await phoneMount(
      '<wt-choice-tile variant="pill" style="inline-size: 160px" label="Split between guests"></wt-choice-tile>',
    );
    expect(textLines(label).length).toBeGreaterThanOrEqual(2);
    const words = tile.shadowRoot!.querySelector(".text")!.getBoundingClientRect().height;
    expect(words + 12).toBeGreaterThan(44);
    expect(button().height).toBeCloseTo(Math.max(44, words + 4), 0);
  });

  test("a row-sized action with a wrapped label and its hint under it grows by its words, 8px above and below them and 2px each side", async () => {
    const { tile, button } = await phoneMount(
      '<wt-choice-tile size="row" check-position="none" style="inline-size: 200px" label="Close as deferred payment" hint="pay later"><wt-icon slot="leading" name="card-clock"></wt-icon></wt-choice-tile>',
    );
    await vi.waitFor(() => {
      const { labelLines, hintLines } = rowParts(tile);
      expect(labelLines.length).toBeGreaterThanOrEqual(2);
      expect(hintLines[0]!.top).toBeGreaterThanOrEqual(labelLines.at(-1)!.bottom - 0.5);
    });
    const inner = tile.shadowRoot!;
    const top = inner.querySelector(".text")!.getBoundingClientRect().top;
    const bottom = inner.querySelector('[part="hint"]')!.getBoundingClientRect().bottom;
    expect(bottom - top + 2 * 10).toBeGreaterThan(52);
    expect(button().height).toBeCloseTo(bottom - top + 2 * (8 + 2), 0);
    expect(top - button().top).toBeCloseTo(8 + 2, 0);
  });

  test.each([
    ["S", "hint-drops", false],
    ["Compartir", "hint-drops", true],
    ["Compartir", "", false],
  ])("the hint of %s with option '%s' goes under the label: %s", async (name, option, under) => {
    const { tile, label } = await phoneMount(
      `<wt-choice-tile ${option} label-weight="medium" style="width: 179px" label="${name}" hint="€48.00/kg"></wt-choice-tile>`,
    );
    const hint = tile.shadowRoot!.querySelector('[part="hint"]')!.getBoundingClientRect();
    expect(hint.top >= label.getBoundingClientRect().bottom).toBe(under);
    expect(hint.right < tile.getBoundingClientRect().right - 60).toBe(under);
  });
});
