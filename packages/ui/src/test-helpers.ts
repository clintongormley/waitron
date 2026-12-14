import { afterEach, beforeEach, expect, vi } from "vitest";
import { cdp, commands, page, userEvent } from "vitest/browser";
import { applyTokens } from "./tokens/index.js";
import type { WtDialog } from "./components/wt-dialog.js";
import type { CaptionMetrics } from "./floor-map-caption.js";
import type { WtFormActions } from "./components/wt-form-actions.js";

/** The wrapper element of the most recent mount. Live binding — reassigned by mount(). */
export let host: HTMLElement;

const mounted: HTMLElement[] = [];

export async function mount(html: string): Promise<HTMLElement> {
  host = document.createElement("div");
  document.body.appendChild(host);
  applyTokens(host);
  mounted.push(host);
  host.innerHTML = html;
  const el = host.firstElementChild as HTMLElement & { updateComplete: Promise<unknown> };
  await el.updateComplete;
  return el;
}

export function tableSearchInput(root: ShadowRoot): HTMLInputElement {
  return root
    .querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input.table-search")!
    .shadowRoot!.querySelector("input")!;
}

/** Removes every host mounted since the last cleanup. Use as `afterEach(cleanup)`. */
export function cleanup(): void {
  for (const el of mounted.splice(0)) el.remove();
  // Reset the themed canvas that mountThemed() (a11y-helpers.ts) paints on <body>/<html>.
  document.body.style.background = "";
  document.documentElement.style.background = "";
}

/**
 * Mounts inside a shadow root, the only place `composed: true` is observable: from light DOM an event
 * reaches `document` by bubbling alone. Listen outside the shadow root, e.g. on `document`.
 */
export async function mountInShadowRoot(html: string): Promise<HTMLElement> {
  const wrapper = document.createElement("div");
  document.body.appendChild(wrapper);
  mounted.push(wrapper);
  const shadow = wrapper.attachShadow({ mode: "open" });
  shadow.innerHTML = html;
  const el = shadow.firstElementChild as HTMLElement & { updateComplete: Promise<unknown> };
  await el.updateComplete;
  return el;
}

/**
 * Holds that `table` (a `wt-data-table`) is unscrolled and shows each of its
 * `rows` row menus inside the box and the window with nothing painted over the menu's button.
 * `menu` is the CSS selector for the row menu element the table renders.
 * Unless `overflow` is false, also requires the table to be wider than its box.
 */
export function expectRowMenusOnScreen(
  table: Element,
  rows: number,
  menu = "wt-row-actions",
  overflow = true,
): void {
  const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  if (overflow)
    expect(scroll.scrollWidth, "the table overflows its box").toBeGreaterThan(scroll.clientWidth);
  expect(scroll.scrollLeft).toBe(0);
  const box = scroll.getBoundingClientRect();
  const menus = [...table.shadowRoot!.querySelectorAll(menu)];
  expect(menus).toHaveLength(rows);
  for (const [index, found] of menus.entries()) {
    const button = found.shadowRoot!.querySelector("button")!;
    const at = button.getBoundingClientRect();
    expect(at.right, `row ${index}`).toBeLessThanOrEqual(box.right);
    expect(at.left, `row ${index}`).toBeGreaterThanOrEqual(box.left);
    expect(at.right, `row ${index} against the screen`).toBeLessThanOrEqual(window.innerWidth);
    const hit = found.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
    expect(hit !== null && button.contains(hit), `row ${index} is covered`).toBe(true);
  }
}

/**
 * Mounts a filtered `wt-data-table` at 1280 and at 390 wide, checks its Filters button starts the
 * toolbar, before any search box, and opens Filters: beside the rows at 1280, over the whole screen
 * at 390. `teardown` removes what `mountTable` mounted.
 */
export async function expectFiltersFirst(
  mountTable: () => Promise<HTMLElement>,
  teardown: () => void,
): Promise<void> {
  const { page, userEvent } = await import("vitest/browser");
  const [width, height] = [window.innerWidth, window.innerHeight];
  try {
    for (const [w, h, side] of [
      [1280, 800, true],
      [390, 844, false],
    ] as const) {
      await page.viewport(w, h);
      expect(window.innerWidth, `${w}`).toBe(w);
      const table = await mountTable();
      const root = table.shadowRoot!;
      const trigger = root.querySelector<HTMLElement>(".filters-trigger")!;
      const toolbar = root.querySelector(".table-toolbar")!;
      expect(
        [...toolbar.children].find((child) => child.getClientRects().length),
        `${w}`,
      ).toBe(trigger);
      const search = root.querySelector<HTMLElement>(".table-search");
      if (search && side)
        expect(trigger.getBoundingClientRect().right).toBeLessThanOrEqual(
          search.getBoundingClientRect().left,
        );
      await userEvent.click(trigger);
      const panel = root.querySelector<HTMLElement>(".filters-panel")!;
      await vi.waitFor(() =>
        expect([panel.hasAttribute("data-side"), panel.matches(":popover-open")], `${w}`).toEqual([
          side,
          !side,
        ]),
      );
      if (!side) expect(panel.hasAttribute("data-fullscreen")).toBe(true);
      teardown();
    }
  } finally {
    await page.viewport(width, height);
  }
}

export interface RowBlankSpot {
  /** The row's own `.row-activate` button, which lies over the spot. */
  button: HTMLButtonElement;
  /** The spot, from `target`'s top-left corner. */
  position: { x: number; y: number };
  /** Clicks `target` at the spot as a pointer does. */
  click(): Promise<void>;
}

/**
 * Waits until what lies at a spot inside `target`, an element in a table row, is that row's own
 * `.row-activate` button, hit-testing in `target`'s own tree. `at` is the spot from `target`'s
 * top-left corner, or works it out from `target`'s box; it defaults to the top-left padding corner.
 */
export async function rowBlankSpot(
  target: Element,
  at: { x: number; y: number } | ((box: DOMRect) => { x: number; y: number }) = { x: 2, y: 2 },
): Promise<RowBlankSpot> {
  const root = target.getRootNode() as Document | ShadowRoot;
  const { button, position } = await vi.waitFor(() => {
    const button = target.closest("tr")?.querySelector<HTMLButtonElement>(".row-activate") ?? null;
    expect(button, "the row's button").not.toBeNull();
    const box = target.getBoundingClientRect();
    const position = typeof at === "function" ? at(box) : at;
    expect(root.elementFromPoint(box.x + position.x, box.y + position.y)).toBe(button);
    return { button: button!, position };
  });
  return {
    button,
    position,
    // Forced, because the row's button over the spot takes the click: unforced, Playwright waits
    // for the button to stop intercepting it until the click times out. A copy, because the click
    // scales the position it is given in place.
    click: () => userEvent.click(target, { position: { ...position }, force: true }),
  };
}

/** `rowBlankSpot`, then its click. */
export async function clickRowBlank(
  target: Element,
  at?: Parameters<typeof rowBlankSpot>[1],
): Promise<RowBlankSpot> {
  const spot = await rowBlankSpot(target, at);
  await spot.click();
  return spot;
}

/**
 * Focuses `target` as a keyboard does, so it matches `:focus-visible`: Tab away from it and back.
 */
export async function focusByKeyboard(target: HTMLElement): Promise<void> {
  target.focus();
  await userEvent.keyboard("{Tab}{Shift>}{Tab}{/Shift}");
  expect(target.matches(":focus-visible"), "focused as by keyboard").toBe(true);
}

/**
 * The one message shown for a form's action row: in the row itself, or — when the row sits in a
 * dialog's footer — above the buttons, where the dialog shows it instead. Where an app draws the
 * message, it is the drawing's alert, which holds the words alone.
 */
export async function formMessageOf(actions: WtFormActions): Promise<Element | null> {
  await actions.updateComplete;
  const dialog = actions.slot === "footer" ? actions.parentElement : null;
  const inDialog = dialog?.localName === "wt-dialog" || dialog?.localName === "wt-modal";
  if (inDialog) await (dialog as WtDialog).updateComplete;
  const root = inDialog ? dialog!.shadowRoot! : actions.shadowRoot!;
  return (
    root.querySelector("[data-foot-message] > [role='alert']") ??
    root.querySelector(inDialog ? ".footer > [data-error]" : "[data-error]")
  );
}

/** Sets `value` on a wt-combobox and sends the `wt-change` (bubbling, composed) a click on its row
 * sends. Unlike a click, it neither closes the list nor moves focus to the trigger. */
export async function chooseOption(el: Element, value: string): Promise<void> {
  const box = el as HTMLElement & { value: string; updateComplete?: Promise<unknown> };
  box.value = value;
  box.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await box.updateComplete;
}

/** Sets `values` on a multiple wt-combobox and sends the `wt-change` (bubbling, composed) a click on
 * one of its rows sends, carrying every value now ticked. Unlike clicks, it sends one event for the
 * whole list, where a person ticks one row per click and each click sends its own. */
export async function chooseOptions(el: Element, values: string[]): Promise<void> {
  const box = el as HTMLElement & { values: string[]; updateComplete?: Promise<unknown> };
  box.values = values;
  box.dispatchEvent(
    new CustomEvent("wt-change", { detail: { values }, bubbles: true, composed: true }),
  );
  await box.updateComplete;
}

/**
 * The line boxes of the first non-blank text node inside `element`. A Range over the element's whole
 * contents would also return the boxes of the elements inside it.
 */
export function textLines(element: Element): DOMRectList {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node && !node.textContent!.trim()) node = walker.nextNode();
  const range = document.createRange();
  range.selectNodeContents(node!);
  return range.getClientRects();
}

/** The client rects of `node`'s text, measured where they are drawn: a break inside a word splits
 * them, and an `overflow: hidden` ancestor does not cut them down. */
export function textRects(node: Node): DOMRect[] {
  const range = document.createRange();
  range.selectNodeContents(node);
  return [...range.getClientRects()].filter((rect) => rect.width > 0);
}

/** The buttons of a window's `wt-form-actions`, in the order written, as drawn: `lines` of words,
 * `height`, and how far each stands from the row's `top`, `left` and `right` edges. */
export async function actionButtons(row: Element) {
  const buttons = [
    ...row.querySelectorAll<HTMLElement & { updateComplete: Promise<unknown> }>("wt-button"),
  ];
  await Promise.all(buttons.map((button) => button.updateComplete));
  const edge = row.getBoundingClientRect();
  return buttons.map((button) => {
    const control = button.shadowRoot!.querySelector("button")!;
    const box = control.getBoundingClientRect();
    return {
      label: button.textContent!.replace(/\s+/g, " ").trim(),
      lines: new Set(textRects(button).map((rect) => Math.round(rect.top))).size,
      height: control.offsetHeight,
      width: box.width,
      top: box.top - edge.top,
      left: box.left - edge.left,
      right: edge.right - box.right,
    };
  });
}

/**
 * Whether a box's vertical middle falls within `line`. Middles, not whole boxes: line boxes differ by
 * a pixel between machines' fonts.
 */
export function middleWithin(line: DOMRect): (box: DOMRect) => boolean {
  return (box) => {
    const at = (box.top + box.bottom) / 2;
    return at >= line.top && at <= line.bottom;
  };
}

/** Valid stored references for browser fixtures; labels remain readable at their call sites. */
export function mediaTestReference(label: string): string {
  const dot = label.lastIndexOf(".");
  const hex = [...new TextEncoder().encode(label.slice(0, dot))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `${hex.padEnd(64, "0")}.${label.slice(dot + 1)}`;
}

/** The rendition address `useMediaPresentations` answers for `source`'s `shape`. */
export function mediaTestRendition(source: string, shape: "square" | "till" | "display"): string {
  const version = shape === "till" ? "v2" : "v1";
  return `/media/renditions/${version}/${source}/${shape}/7500-2500-200.webp`;
}

/** Supplies the public metadata boundary while keeping the real image directive mounted. */
export function useMediaPresentations() {
  const replacements = new Map<string, string>();
  beforeEach(() => {
    replacements.clear();
    const original = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      const url = new URL(String(input), location.origin);
      if (url.pathname !== "/media/presentations") return original(input, options);
      const images = Object.fromEntries(
        (url.searchParams.get("references") ?? "")
          .split(",")
          .filter(Boolean)
          .map((reference) => {
            const source = replacements.get(reference) ?? reference;
            return [
              reference,
              {
                id: reference,
                revision: replacements.has(reference) ? 2 : 1,
                source: `/media/${source}`,
                square: mediaTestRendition(source, "square"),
                till: mediaTestRendition(source, "till"),
                display: mediaTestRendition(source, "display"),
              },
            ];
          }),
      );
      return new Response(JSON.stringify({ images }), {
        headers: { "Content-Type": "application/json" },
      });
    });
  });
  afterEach(() => vi.restoreAllMocks());
  return replacements;
}

/**
 * Where the first line of text inside `element` sits on the page: the bottom of an empty inline
 * block placed in that line, which the browser sets on the line's baseline.
 */
export function textBaseline(element: Element): number {
  const probe = document.createElement("span");
  probe.style.cssText = "display: inline-block; width: 0; height: 0";
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node && !node.textContent!.trim()) node = walker.nextNode();
  node!.parentNode!.insertBefore(probe, node!.nextSibling);
  const bottom = probe.getBoundingClientRect().bottom;
  probe.remove();
  return bottom;
}

/**
 * Where the lockup's word sits on the page: the bottom of its "I", the one rectangle among the
 * word's letters. A letter's outline box would not do: the "W" and "N" points dip below the line.
 */
export function lockupWordBaseline(lockup: Element): number {
  const bar = lockup.shadowRoot!.querySelector<SVGRectElement>("svg > .ink > rect")!;
  const bottom = bar.y.baseVal.value + bar.height.baseVal.value;
  return new DOMPoint(0, bottom).matrixTransform(bar.getScreenCTM()!).y;
}

/**
 * A lockup file's inks in file order — the near-black pieces, then the sky and the teal of the W —
 * spelled as computed styles spell them, so a test can compare them with what the drawn lockup's
 * pieces compute to.
 */
export function lockupFileInks(svg: string): string[] {
  return [
    ...svg.matchAll(/class="(?:ink|sky|teal)" fill="#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})"/g),
  ].map(
    (m) =>
      `rgb(${m
        .slice(1, 4)
        .map((hex) => parseInt(hex, 16))
        .join(", ")})`,
  );
}

/** The native file control inside a `wt-file-input`. */
export function fileControl(picker: Element): HTMLInputElement {
  return picker.shadowRoot!.querySelector<HTMLInputElement>("input[type=file]")!;
}

/** Chooses `files` through the picker's own native control, so the primitive's real `change`
 * handler runs. With no files it sends the empty change the primitive also passes on for a drop
 * that carries no files. */
export function chooseFiles(picker: Element, ...files: File[]): void {
  const input = fileControl(picker);
  const selection = new DataTransfer();
  for (const file of files) selection.items.add(file);
  input.files = selection.files;
  input.dispatchEvent(new Event("change"));
}

/** The name of the file a `wt-file-input` draws as chosen, or null when it draws none. The native
 * control is emptied after every change, so the drawing is the only record a person sees. */
export function drawnFileName(picker: Element): string | null {
  return picker.shadowRoot!.querySelector(".selected strong")?.textContent ?? null;
}

/** The message a `wt-file-input` shows under itself, or null when there is none. */
export function fileError(picker: Element): HTMLElement | null {
  return picker.shadowRoot!.querySelector<HTMLElement>("[data-error]");
}

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateForcedColors: (forcedColors: "active" | "none" | null) => Promise<void>;
  }
}

/** Sets the forced-colours emulation (a Windows contrast theme) through Playwright, or hands it back
 * to the browser with `null`. It checks the setting took: the media query answers it, and when
 * active a red, blue-shadowed box loses both colours. */
export async function emulateForcedColours(value: "active" | "none" | null): Promise<void> {
  await commands.emulateForcedColors(value);
  if (value === null) return;
  expect(matchMedia("(forced-colors: active)").matches).toBe(value === "active");
  if (value === "none") return;
  const control = document.createElement("div");
  control.style.cssText =
    "width: 40px; height: 40px; background: rgb(255, 0, 0); box-shadow: inset 0 0 0 10px rgb(0, 0, 255)";
  document.body.appendChild(control);
  try {
    const at = await elementPixels(control);
    const box = control.getBoundingClientRect();
    expect(at(box.left + 20, box.top + 20)).not.toEqual([255, 0, 0]);
    expect(at(box.left + 2, box.top + 2)).not.toEqual([0, 0, 255]);
  } finally {
    control.remove();
  }
}

/** Reads an element's pixels from a real screenshot, as [r, g, b] at a point in page px. */
export async function elementPixels(el: Element): Promise<(x: number, y: number) => number[]> {
  const shot: unknown = await page.screenshot({ element: el, base64: true, save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${shot as string}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  const box = el.getBoundingClientRect();
  const k = image.width / box.width;
  return (x, y) => [
    ...context
      .getImageData(Math.floor((x - box.left) * k), Math.floor((y - box.top) * k), 1, 1)
      .data.slice(0, 3),
  ];
}

/**
 * A `--wt-font-family` value naming Noto Sans, loaded by {@link loadPhoneFont} from the package's
 * own subset of the server's file, for a check of what fits on a phone: the page's `system-ui` is
 * San Francisco on macOS but the much wider DejaVu Sans on CI's Linux runner, while a phone draws
 * Roboto or San Francisco, close to Noto Sans in width.
 */
export const PHONE_FONT = '"Waitron test phone font"';

export const PHONE_FONT_FILE = new URL("../test/fonts/phone-noto-sans.ttf", import.meta.url);

/** Loads {@link PHONE_FONT} into the document, every weight; delete the face returned when done. */
export async function loadPhoneFont(): Promise<FontFace> {
  const face = new FontFace(JSON.parse(PHONE_FONT) as string, `url(${PHONE_FONT_FILE.href})`, {
    weight: "100 900",
  });
  document.fonts.add(await face.load());
  return face;
}

export interface DrawnFrame {
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Drawn where a person could see it: open, not hidden, not transparent, not empty. */
  shown: boolean;
}

/**
 * Records, at the start of every frame until `stop()`, the box `element()` was left at by the frame
 * before and whether it could be seen there. Start it before the tap that opens what it watches.
 */
export function recordFrames(element: () => Element | null | undefined): {
  stop: () => DrawnFrame[];
} {
  const frames: DrawnFrame[] = [];
  let running = true;
  const tick = () => {
    if (!running) return;
    const watched = element();
    if (watched) {
      const { top, bottom, left, right, width, height } = watched.getBoundingClientRect();
      const visible = watched.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      frames.push({ top, bottom, left, right, shown: visible && width > 0 && height > 0 });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return {
    stop: () => {
      running = false;
      return frames;
    },
  };
}

/** Resolves after `count` frames have been drawn. */
export async function frames(count: number): Promise<void> {
  for (let drawn = 0; drawn < count; drawn += 1)
    await new Promise((resolve) => requestAnimationFrame(resolve));
}

/** Holds that every frame in `recorded` that showed the element showed it at `final`, within 1 px,
 * and that at least one did. */
export function expectShownOnlyAt(recorded: readonly DrawnFrame[], final: DOMRect): void {
  const shown = recorded.filter((frame) => frame.shown);
  expect(shown.length, "frames that showed it").toBeGreaterThan(0);
  const edges = ({
    top,
    bottom,
    left,
    right,
  }: Pick<DrawnFrame, "top" | "bottom" | "left" | "right">) => [top, bottom, left, right];
  const want = edges(final);
  for (const frame of shown) {
    const got = edges(frame);
    expect(
      got.every((edge, index) => Math.abs(edge - want[index]!) <= 1),
      `a frame showed it at ${got.join(", ")}, not ${want.join(", ")} (top, bottom, left, right)`,
    ).toBe(true);
  }
}

/** Whether the browser's frames run: fake timers that take over `requestAnimationFrame` hold them,
 * and with them a sheet waiting to be placed. Fake intervals alone, or a spy on it under real timers, do not. */
export function framesRun(): boolean {
  return !vi.isFakeTimers() || String(requestAnimationFrame).includes("[native code]");
}

/** Resolves once `sheet`, opened by now, has its place and has stopped moving in. */
export async function slidIn(sheet: Element): Promise<void> {
  await frames(2);
  await Promise.all(sheet.getAnimations().map((run) => run.finished));
}

/** Ends what moves as `sheet` comes in or goes, and the veil of the `layer` around it. */
export async function endSlide(layer: Element, sheet: Element): Promise<void> {
  for (const run of [...layer.getAnimations({ subtree: true }), ...sheet.getAnimations()])
    run.finish();
  await frames(2);
}

/** What slides when the sheet `host` is or draws goes: `host` is a `wt-step-sheet`, a
 * `wt-row-actions` that shows its rows as a sheet, a `wt-dialog`, or an element whose shadow root
 * holds one of those. A window, a modal step sheet's or a `wt-dialog`, slides as its native dialog
 * and the rising panel in it, if any. */
export function slideOf(host: Element): { layer: HTMLElement; sheet: Element; window: boolean } {
  const own = "wt-step-sheet, wt-row-actions";
  const drawn = host.matches(`${own}, wt-dialog`)
    ? host
    : (host.shadowRoot!.querySelector(own) ?? host.shadowRoot!.querySelector("wt-dialog")!);
  const window = drawn.matches("wt-dialog")
    ? drawn
    : drawn.shadowRoot!.querySelector<WtDialog>("wt-dialog");
  if (window) {
    const layer = window.shadowRoot!.querySelector("dialog")!;
    const sheet = window.querySelector("wt-full-screen-panel[rising]") ?? layer;
    return { layer, sheet, window: true };
  }
  const root = drawn.shadowRoot!;
  const layer = root.querySelector<HTMLElement>("[popover]")!;
  return { layer, sheet: layer.querySelector(".sheet") ?? actionSheetPart(root), window: false };
}

/** Ends the slide of the sheet `host` is or draws, as `slideOf` finds it. */
export async function endSlideOf(host: Element): Promise<void> {
  const { layer, sheet } = slideOf(host);
  await endSlide(layer, sheet);
}

/** Style declarations that make a sheet's moves last 9 s, long enough to read while they run, and a
 * wide panel's step `--wt-space-4` 23 px. */
export const SLOW_SHEET = "--wt-duration-move: 9s; --wt-space-4: 23px";

/** How `transitionsOf` reports a sheet under `SLOW_SHEET` going: `property` along `path`. */
export function leavingMove(property: string, path: string[]) {
  return { property, path, easing: "ease-in", duration: 9000 };
}

/** Every transition running on `element`, or on its `pseudo`, and the values it runs between. */
export function transitionsOf(element: Element, pseudo: string | null = null) {
  return (element.getAnimations({ subtree: true }) as CSSTransition[])
    .map((run) => ({ run, effect: run.effect as KeyframeEffect }))
    .filter(({ effect }) => effect.target === element && effect.pseudoElement === pseudo)
    .map(({ run, effect }) => ({
      property: run.transitionProperty,
      path: effect.getKeyframes().map((frame) => frame[run.transitionProperty]),
      easing: effect.getTiming().easing,
      duration: effect.getTiming().duration,
    }));
}

/** The input's content box, where it lays out the typed text. */
export function inputContentBox(input: HTMLInputElement) {
  const box = input.getBoundingClientRect();
  const s = getComputedStyle(input);
  const px = (v: string) => Number.parseFloat(v);
  return {
    left: box.left + px(s.borderLeftWidth) + px(s.paddingLeft),
    right: box.right - px(s.borderRightWidth) - px(s.paddingRight),
    top: box.top,
    bottom: box.bottom,
  };
}

/** The typed value's box: the text's measured width, placed where the input aligns it. */
export function typedTextBox(input: HTMLInputElement, text = input.value) {
  const s = getComputedStyle(input);
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = s.font;
  const width = ctx.measureText(text).width;
  const content = inputContentBox(input);
  const alignedEnd = s.textAlign === "end" || s.textAlign === "right";
  return alignedEnd
    ? { left: content.right - width, right: content.right }
    : { left: content.left, right: content.left + width };
}

/** A drawn part inside a row action's shared sheet. */
export function actionSheetPart(
  root: ParentNode | null | undefined,
  part: "sheet" | "rows" | "handle" = "sheet",
): HTMLElement {
  return root
    ?.querySelector("wt-step-sheet")
    ?.shadowRoot?.querySelector<HTMLElement>(`[part="${part}"]`) as HTMLElement;
}

export interface AccessibilityNode {
  nodeId: string;
  childIds?: string[];
  ignored: boolean;
  role?: { value: string };
  name?: { value: string };
  properties?: { name: string; value: { value: unknown } }[];
}

/** What Chromium's accessibility tree holds for the page under test. */
export async function accessibilityNodes(): Promise<AccessibilityNode[]> {
  // Typed here: `send` comes from the Playwright provider's types, which packages that typecheck
  // this file without that provider do not load.
  const session = cdp() as unknown as { send(method: string, params?: object): Promise<unknown> };
  const frames = (await session.send("Page.getFrameTree")) as {
    frameTree: { childFrames: { frame: { id: string } }[] };
  };
  const tree = (await session.send("Accessibility.getFullAXTree", {
    frameId: frames.frameTree.childFrames[0]!.frame.id,
  })) as { nodes: AccessibilityNode[] };
  return tree.nodes;
}

/** The name Chromium gives each dialog a screen reader finds on the page. */
export async function accessibleDialogs(): Promise<(string | undefined)[]> {
  return (await accessibilityNodes())
    .filter((node) => !node.ignored && node.role?.value === "dialog")
    .map((node) => node.name?.value);
}

/** Name text is 10px a character and job text 8px, so each case can put a width on a boundary. */
export function fakeCaptionMetrics(overrides: Partial<CaptionMetrics> = {}): CaptionMetrics {
  return {
    widthOf: (text) => text.length * 10,
    jobWidthOf: (text) => text.length * 8,
    fitsJob: () => true,
    nameSize: 10,
    lineHeight: { name: 12, job: 10, time: 8 },
    compactHeight: 30,
    threeLineHeight: 60,
    badgeSpace: 12,
    inset: 4,
    jobInset: 6,
    cueInset: 0,
    minCueSpace: 44,
    cueIconSpace: 14,
    ...overrides,
  };
}

/** Settles once the browser has delivered `native`'s own `close` event, which it sends in a later
 * task than the close. */
export const nativeCloseOf = (native: HTMLDialogElement) =>
  new Promise((resolve) => native.addEventListener("close", resolve, { once: true }));

/**
 * Resolves once every `<dialog>` close already queued has been delivered. The browser reports a
 * close in a later task, which a zero-delay timer can run ahead of, so this closes a throwaway
 * dialog and waits for ITS report, queued behind the rest.
 */
export async function closeReportsDelivered(): Promise<void> {
  const probe = document.createElement("dialog");
  document.body.append(probe);
  probe.show();
  const reported = nativeCloseOf(probe);
  probe.close();
  await reported;
  probe.remove();
}
