import { spanishLocaleLabel } from "../../test/i18n/till-app-text.js";
import { pastFootChange } from "./early-press.test-helpers.js";
import axe from "axe-core";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import { commands, page, userEvent } from "vitest/browser";
import { beforeEach, expect, onTestFinished, vi, type Mock } from "vitest";
import { applyTokens, setContentLanguages } from "@waitron/ui";
import {
  actionButtons,
  actionSheetPart,
  endSlideOf,
  framesRun,
  slideOf,
  slidIn,
  textRects,
} from "@waitron/ui/src/test-helpers.js";
import { normaliseDraftLines, DEFAULT_HOME_ORDER } from "@waitron/shared";
import { SESSION_PERSON_REFUSAL, TillApi } from "../api/client.js";
import { WINDOW_BUTTON_FONT_SIZE, WINDOW_BUTTON_HEIGHT } from "../window-button-size.js";
import type { SessionPerson } from "../api/client.js";
import type { PartyBill, TableState } from "../api/floor-api.js";
import type {
  Draft,
  DraftLine,
  DraftSave,
  DraftSubmission,
  BillDraftSnapshot,
  DraftTakeover,
  PartyDraftSnapshot,
  SubmittedDraft,
  SubmittedGroups,
} from "../api/drafts-api.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { GroupLine, GroupRelease } from "../api/kitchen-api.js";
import type { BillEditState } from "../api/order-types.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import type { TillApp } from "../till-app.js";
import type { DiscountKind } from "../state/discount-answers.js";
import type { TillDiscountSheet } from "./discount-sheet.js";
import type { TillCancelSheet } from "./cancel-sheet.js";
import type { DocumentMember, ServedMenu } from "@waitron/shared";
import { TEXT_130_SHEET } from "@waitron/ui/test/venue-theme-fixture.js";
import { png } from "@waitron/ui/test/venue-logo-fixture.js";
import indexHtml from "../../index.html?raw";
import type { TillShell } from "./till-shell.js";
import type { TillNoticeStrip } from "./notice-strip.js";
import type { SignedInAccount } from "./till-signed-in-account.js";
import { watchKeyboardInsets } from "@waitron/ui/src/keyboard-inset.js";

export { actionButtons, textRects };

export function signedInAccount(): SignedInAccount {
  const personId = "ana";
  return {
    api: new TillApi("", async (url) =>
      url === "/api/session"
        ? Response.json({
            personId,
            displayName: "Ana",
            permissions: [],
            locale: null,
            email: null,
            telephone: null,
          })
        : Response.json({
            locales: [
              { code: "es-ES", label: spanishLocaleLabel },
              { code: "en-GB", label: "English" },
            ],
            loginDefault: "en-GB",
            venueDefault: "en-GB",
          }),
    ),
    personId,
    session: 1,
    confirmPinChange: (open) => open(),
    pinChanged: () => {},
  };
}

/** Whether a `wt-row-actions` menu is open, as its button says. One sliding away is closed, though
 * its layer still matches `:popover-open`. */
export const menuOpen = (menu: Element): boolean =>
  menu.shadowRoot!.querySelector('button[part="trigger"]')?.getAttribute("aria-expanded") ===
  "true";

export async function openAllZones(shell: HTMLElement) {
  const tables = () =>
    shell.shadowRoot!.querySelector<HTMLButtonElement>("[data-floor-bar] > button");
  await vi.waitFor(() => expect(tables()?.disabled).toBe(false));
  await userEvent.click(tables()!);
}

export async function openTillMore(shell: HTMLElement, layer?: "bills" | "phone" | "you") {
  const menu = shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    'wt-row-actions[data-test="more-menu"]',
  )!;
  if (!menuOpen(menu)) await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await menu.updateComplete;
  if (framesRun()) await slidIn(actionSheetPart(menu.shadowRoot!));
  if (layer !== undefined) {
    const link = menu.querySelector<HTMLElement>(`[data-floor-layer-link="${layer}"]`);
    if (link) await userEvent.click(link);
  }
  return menu;
}

/** Checks that the sheet or window `host` is, or draws (as `slideOf` finds it), has closed and is
 * sliding away, ends its slide, and checks that `host` has then left the page. A window must also
 * have stopped being modal, and `host` be inert. Its slide needs a `--wt-duration-move` long enough
 * to still be running. */
export async function expectSlidesAway(host: HTMLElement): Promise<void> {
  const { layer, window } = slideOf(host);
  expect([host.isConnected, layer.matches(":popover-open"), layer.inert]).toEqual([
    true,
    true,
    true,
  ]);
  if (window) expect([host.inert, layer.matches(":modal")]).toEqual([true, false]);
  await endSlideOf(host);
  expect(host.isConnected).toBe(false);
}

export async function openCounterDish(
  props: Pick<HTMLElementTagNameMap["till-counter-screen"], "store" | "storedLines"> &
    Partial<Pick<HTMLElementTagNameMap["till-counter-screen"], "discounts">>,
  index = 0,
) {
  await import("../screens/till-counter-screen.js");
  const { el } = await mountWidget<HTMLElementTagNameMap["till-counter-screen"]>(
    "till-counter-screen",
    props,
  );
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;
  await userEvent.click(
    basket.shadowRoot!.querySelector<HTMLElement>(`[data-draft-row="${index}"]`)!,
  );
  const controls = basket.querySelector<HTMLElement>(`[data-draft-open="${index}"]`)!;
  expect(controls).toBeVisible();
  return { screen: el, basket, controls };
}

export async function showCounterMenu(screen: HTMLElement): Promise<void> {
  const counter = screen as HTMLElementTagNameMap["till-counter-screen"];
  if (!counter.wide) counter.openOrderMenu();
  await counter.updateComplete;
}

export function counterTicketMenu(screen: HTMLElement) {
  return screen
    .shadowRoot!.querySelector("till-basket")!
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      "wt-row-actions.bill-menu",
    )!;
}

export function counterInvoiceAction(screen: HTMLElement): HTMLButtonElement | null {
  return counterTicketMenu(screen).querySelector('[data-action="full-invoice"]');
}

export async function chooseCounterInvoice(screen: HTMLElement): Promise<void> {
  const menu = counterTicketMenu(screen);
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector('button[part="trigger"]')!);
  if (framesRun()) await slidIn(actionSheetPart(menu.shadowRoot!));
  await userEvent.click(counterInvoiceAction(screen)!);
}

export const quantityButton = (stepper: Element, step: -1 | 1 = 1) =>
  stepper.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-step="${step}"]`)!;

declare module "vitest/browser" {
  interface BrowserCommands {
    // Moves the real cursor off every element, clearing CSS `:hover`. See `parkPointer` in
    // packages/ui/src/vitest-park-pointer.ts for why `userEvent.unhover()` cannot be used for this.
    parkPointer: () => Promise<void>;
  }
}

/**
 * Mounts by ASSIGNING PROPERTIES, where `packages/ui/src/test-helpers.ts` parses an HTML string: till
 * widgets take objects as `@property({ attribute: false })`, which cannot travel through markup.
 */

// Standalone widget fixtures use a Spanish venue; app roots replace this with their API configuration.
beforeEach(() => setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] }));

/**
 * Starts every test with the mouse cursor off the page, so nothing inherits a `:hover` that an
 * earlier test's click or hover left behind — the cursor belongs to the shared page, not to the test
 * that moved it, and it outlives the file that moved it.
 */
beforeEach(() => commands.parkPointer());

export type Theme = "light" | "dark";

const mounted: HTMLElement[] = [];
const originalUrl = location.href;
const originalHistoryState: unknown = history.state;

/** History moves started and not yet arrived. A move a test's till starts as the test ends lands
 * after its cleanup, at that test's address: the page goes back to its first address when the
 * last arrives, and the next test waits for that. */
let movesUnderWay = 0;
/** The entry the latest move under way lands on; the next move is counted from there. */
let landsAt = -1;
let cleanedUp = false;
let movesArrived: (() => void) | undefined;
for (const name of ["go", "back", "forward"] as const) {
  const move = History.prototype[name] as (this: History, delta?: number) => void;
  History.prototype[name] = function (this: History, delta?: number) {
    const by = name === "back" ? -1 : name === "forward" ? 1 : (delta ?? 0);
    const from = movesUnderWay > 0 ? landsAt : (navigation.currentEntry?.index ?? -1);
    // A move past either end of the session history, or a reload, fires no popstate.
    if (by !== 0 && from + by >= 0 && from + by < navigation.entries().length) {
      movesUnderWay++;
      landsAt = from + by;
    }
    move.call(this, delta);
  };
}
addEventListener("popstate", () => {
  if (movesUnderWay === 0 || --movesUnderWay > 0) return;
  if (cleanedUp) history.replaceState(originalHistoryState, "", originalUrl);
  cleanedUp = false;
  movesArrived?.();
});

beforeEach(async () => {
  if (movesUnderWay === 0) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              `${movesUnderWay} history move(s) started by the previous test never arrived`,
            ),
          ),
        2_000,
      );
      movesArrived = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  } finally {
    movesUnderWay = 0;
    cleanedUp = false;
    movesArrived = undefined;
    history.replaceState(originalHistoryState, "", originalUrl);
  }
});

/** The element under test plus the themed host it was mounted into (pass the host to axe). */
export interface Mounted<T extends HTMLElement> {
  el: T;
  host: HTMLElement;
}

/**
 * Mounts a custom element `tag` with `props` assigned before connection, inside a fresh themed
 * host, and waits for its first render. It paints the host's `--wt-color-bg` as a real deployment
 * does. Pass `theme` to pin `data-theme` so a color-contrast a11y check means what it means in the app;
 * omit it to render in whatever theme the environment resolves to.
 */
export function idleLiveReadFor<T extends object>(api: T): T {
  if (!("readLiveEvents" in api))
    Object.assign(api, {
      readLiveEvents: vi.fn(
        (_types: readonly string[], _onEvent: unknown, options: { signal?: AbortSignal } = {}) =>
          new Promise<void>((resolve) => {
            if (options.signal?.aborted) resolve();
            else options.signal?.addEventListener("abort", () => resolve(), { once: true });
          }),
      ),
    });
  return api;
}

export async function mountWidget<T extends HTMLElement>(
  tag: string,
  props: Partial<T>,
  theme?: Theme,
): Promise<Mounted<T>> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  applyTokens(host);
  if (theme) host.setAttribute("data-theme", theme);
  host.style.background = "var(--wt-color-bg)";
  paintCanvas(host);
  mounted.push(host);

  const el = document.createElement(tag) as T;
  if (tag === "till-app") Object.assign(el, { smallScreen: false });
  Object.assign(el, props);
  if (tag === "till-app" && "api" in el && typeof el.api === "object" && el.api !== null) {
    idleLiveReadFor(el.api);
    if (!("askSaleDeadEnds" in el.api))
      Object.assign(el.api, {
        askSaleDeadEnds: vi.fn().mockResolvedValue({
          sends: false,
          needsPreparation: false,
          numbered: false,
          stations: [],
          deadEnds: [],
        }),
      });
  }
  host.appendChild(el);
  await (el as T & { updateComplete: Promise<unknown> }).updateComplete;
  return { el, host };
}

/** `node`'s text with whitespace collapsed, a row's grey `.option-trailing` text read after a space. */
function shownText(node: Element) {
  const copy = node.cloneNode(true) as Element;
  copy.querySelectorAll(".option-trailing").forEach((trailing) => trailing.before(" "));
  return copy.textContent!.replace(/\s+/g, " ").trim();
}

/** Opens `box`'s list and returns its rows' text, in the order they are drawn. */
export async function shownOptions(box: HTMLElement & { updateComplete: Promise<boolean> }) {
  await userEvent.click(box.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
  await box.updateComplete;
  return [...box.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].map(shownText);
}

/** The open list as drawn: each group's heading (null for a row outside any group) with its rows'
 * text. */
export async function shownGroups(box: HTMLElement & { updateComplete: Promise<boolean> }) {
  await userEvent.click(box.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
  await box.updateComplete;
  return [...box.shadowRoot!.querySelectorAll<HTMLElement>("[role=group], [role=option]")]
    .filter(
      (node) => node.getAttribute("role") === "group" || node.closest("[role=group]") === null,
    )
    .map((node): [string | null, string[]] =>
      node.getAttribute("role") === "group"
        ? [
            shownText(node.querySelector(".group-heading")!),
            [...node.querySelectorAll("[role=option]")].map(shownText),
          ]
        : [null, [shownText(node)]],
    );
}

export async function mountHandheldFloor(props: Partial<TillShell> = {}, theme?: Theme) {
  const mounted = await mountWidget<TillShell>(
    "till-shell",
    { formFactor: "phone-portrait", activeScreen: "floor", ...props },
    theme,
  );
  const floor = document.createElement("till-floor-screen");
  mounted.el.append(floor);
  await vi.waitFor(() => expect(floor.useFloorFooter).toBe(true));
  return { ...mounted, floor };
}

export async function showShellDrill(shell: TillShell): Promise<void> {
  const drill = document.createElement("section");
  drill.slot = "drill";
  shell.append(drill);
  await shell.updateComplete;
  await shell.updateComplete;
}

/**
 * Paints the page canvas as `index.html` does in the app. The harness themes only `host`, and axe
 * composites any element it cannot trace back to `host` (one pushed off-viewport, say) against the page
 * canvas — white by default, a false contrast failure for the dark theme. `<body>`/`<html>` are not theme
 * roots, so the concrete colour is read off `host` rather than passing the `var()`.
 */
function paintCanvas(host: HTMLElement): void {
  const bg = getComputedStyle(host).backgroundColor;
  document.body.style.background = bg;
  document.documentElement.style.background = bg;
}

/** A low-disk staff notice in `shell`'s notice strip, drawn. Registering `till-notice-strip` is the
 * caller's. */
export async function staffNoticeIn(shell: Element): Promise<TillNoticeStrip> {
  const strip = document.createElement("till-notice-strip");
  strip.slot = "notices";
  strip.notices = [
    {
      owner: "core",
      key: "storage.space_low",
      code: "storage.space_low",
      severity: "warning",
      params: {},
    },
  ];
  shell.append(strip);
  await strip.updateComplete;
  return strip;
}

/** Removes every host mounted since the last cleanup. Use as `afterEach(cleanupWidgets)`. */
export function cleanupWidgets(): void {
  for (const host of mounted.splice(0)) host.remove();
  cleanedUp = movesUnderWay > 0;
  history.replaceState(originalHistoryState, "", originalUrl);
  document.body.style.background = "";
  document.documentElement.style.background = "";
}

/** Takes focus off whatever holds it, down through shadow roots, so a key press lands on the page. */
export async function blurAll(): Promise<void> {
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  (active as HTMLElement | null)?.blur();
  await vi.waitFor(() => expect(document.activeElement).toBe(document.body));
}

/**
 * Makes this browser report a touch screen, which headless Chromium lacks; the returned function
 * undoes it.
 */
export function declareTouchScreen(points = 1): () => void {
  Object.defineProperty(navigator, "maxTouchPoints", { value: points, configurable: true });
  return () => {
    delete (navigator as { maxTouchPoints?: unknown }).maxTouchPoints;
  };
}

/** Vitest's own default frame, which `resetPage` puts back. */
const DEFAULT_FRAME = [414, 896] as const;

let restoreWindow = false;

/** Sets the test's viewport without changing theme or page styles. */
export async function resizeTestWindow(width: number, height = window.innerHeight): Promise<void> {
  if (width === window.innerWidth && height === window.innerHeight) return;
  if (!restoreWindow) {
    const initial = [window.innerWidth, window.innerHeight] as const;
    restoreWindow = true;
    onTestFinished(async () => {
      restoreWindow = false;
      await page.viewport(...initial);
    });
  }
  await page.viewport(width, height);
}

let pageStyle: HTMLStyleElement | undefined;

/**
 * Frames the page at `width` × `height` with the till's own page style (`apps/till/index.html`, whose
 * padding narrows the screen on a phone) and its text at `scale`%: 130 adopts the real theme sheet at
 * that size, 100 leaves Waitron's. Undo with {@link resetPage}.
 */
export async function pageAt(width: number, height: number, scale = 100): Promise<void> {
  pageStyle?.remove();
  if (scale === 130) document.adoptedStyleSheets = [...document.adoptedStyleSheets, TEXT_130_SHEET];
  await page.viewport(width, height);
  pageStyle = document.createElement("style");
  pageStyle.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
  document.head.append(pageStyle);
  await document.fonts.ready;
}

/** Changes the visible area while Chromium keeps laying out the page at its original height.
 * A mounted widget must inherit the page root's insets, since a nested theme root resets them. */
export function resizeVisibleArea(): (height: number) => void {
  const root = document.documentElement;
  const themed = root.hasAttribute("data-wt-theme-root");
  applyTokens(root);
  const viewport = window.visualViewport!;
  const stop = watchKeyboardInsets(window, root);
  const readHeight = vi.spyOn(viewport, "height", "get");
  onTestFinished(() => {
    readHeight.mockRestore();
    viewport.dispatchEvent(new Event("resize"));
    stop();
    if (!themed) root.removeAttribute("data-wt-theme-root");
  });
  return (height) => {
    readHeight.mockReturnValue(height);
    viewport.dispatchEvent(new Event("resize"));
  };
}

/** Undoes {@link pageAt}, and any `page.viewport` a case set. */
export async function resetPage(): Promise<void> {
  pageStyle?.remove();
  pageStyle = undefined;
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
    (sheet) => sheet !== TEXT_130_SHEET,
  );
  await page.viewport(...DEFAULT_FRAME);
}

/**
 * Focuses the control inside `host`'s foot button carrying `attribute`, then turns the page to each
 * frame in `turns` in order (a frame wider than tall draws the foot as a row), and reports whether
 * that button held focus before the first turn and after each one.
 */
export async function focusThroughTurns(
  host: HTMLElement & { updateComplete: Promise<boolean> },
  attribute: string,
  turns: readonly (readonly [number, number])[],
): Promise<boolean[]> {
  type Drawn = HTMLElement & { updateComplete: Promise<boolean> };
  const button = () => host.shadowRoot!.querySelector<Drawn>(`wt-foot-button-bar > [${attribute}]`);
  const held = () => host.shadowRoot!.activeElement?.hasAttribute(attribute) ?? false;
  button()!.shadowRoot!.querySelector("button")!.focus();
  const seen = [held()];
  for (const [width, height] of turns) {
    await page.viewport(width, height);
    await expect
      .poll(() => button()?.closest("wt-foot-button-bar")?.getAttribute("layout") ?? null)
      .toBe(width > height ? "row" : null);
    await host.updateComplete;
    await button()?.updateComplete;
    seen.push(held());
  }
  return seen;
}

/**
 * A `--wt-font-family` value naming Noto Sans, loaded by {@link loadPhoneFont} from the server's
 * copy of the file, for a check of what fits on a phone: the page's `system-ui` is San Francisco on
 * macOS but the much wider DejaVu Sans on CI's Linux runner, while a phone draws Roboto or San
 * Francisco, close to Noto Sans in width.
 */
export const PHONE_FONT = '"Waitron test phone font"';

const PHONE_FONT_FILE = new URL(
  "../../../server/src/assets/invoice-noto-sans.ttf",
  import.meta.url,
);

/** Loads {@link PHONE_FONT} into the document, every weight; delete the face returned when done. */
export async function loadPhoneFont(): Promise<FontFace> {
  const face = new FontFace(JSON.parse(PHONE_FONT) as string, `url(${PHONE_FONT_FILE.href})`, {
    weight: "100 900",
  });
  document.fonts.add(await face.load());
  return face;
}

const phoneFontSheet = new CSSStyleSheet();
phoneFontSheet.replaceSync(`[data-wt-theme-root] { --wt-font-family: ${PHONE_FONT} !important; }`);

/** Draws every widget in {@link PHONE_FONT} until the test ends, one mounted later from its first
 * frame: for a layout that depends on the font, which differs between test machines. */
export async function usePhoneFont(): Promise<void> {
  const face = await loadPhoneFont();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, phoneFontSheet];
  onTestFinished(() => {
    document.fonts.delete(face);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => sheet !== phoneFontSheet,
    );
  });
  await measured();
}

const fractionalGlyphs = new CSSStyleSheet();
fractionalGlyphs.replaceSync("* { text-rendering: geometricPrecision; }");

/**
 * Places the glyphs of the text in `root` at fractions of a pixel, as macOS's Chromium does: Linux's
 * puts each at a whole pixel unless the text asks for geometric precision, so a word can need a
 * pixel more there. Set on every element of `root`, because a native button resets the request for
 * what it holds.
 */
export function placeGlyphsFractionally(root: ShadowRoot): void {
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, fractionalGlyphs];
}

/** Sizes the form-action buttons under `host` as the till app does for every window
 * (`till-app-layout-styles.ts`), for a window mounted without the app. */
export function sizeActionsAsTheTill(host: HTMLElement): void {
  host.style.setProperty("--wt-form-actions-button-height", WINDOW_BUTTON_HEIGHT);
  host.style.setProperty("--wt-form-actions-button-font-size", WINDOW_BUTTON_FONT_SIZE);
}

/** Holds that `row` draws `labels` one above the next, each 52 px tall, its words on one line, as
 * wide as the row. */
export async function expectActionsStacked(row: Element, labels: readonly string[]) {
  const buttons = await actionButtons(row);
  expect(buttons.map(({ label, lines, height }) => ({ label, lines, height }))).toEqual(
    labels.map((label) => ({ label, lines: 1, height: 52 })),
  );
  for (const [index, { label, top, left, right }] of buttons.entries()) {
    expect(left, label).toBeCloseTo(0, 0);
    expect(right, label).toBeCloseTo(0, 0);
    if (index === 0) continue;
    const above = buttons[index - 1]!;
    expect(top, label).toBeGreaterThanOrEqual(above.top + above.height);
  }
}

/** Holds that `row` draws `labels` on one line from left to right, the first at its left edge and
 * the last at its right, each 52 px tall with its words on one line. */
export async function expectActionsSideBySide(row: Element, labels: readonly string[]) {
  const buttons = await actionButtons(row);
  expect(buttons.map(({ label, lines, height }) => ({ label, lines, height }))).toEqual(
    labels.map((label) => ({ label, lines: 1, height: 52 })),
  );
  expect(buttons[0]!.left, labels[0]).toBeCloseTo(0, 0);
  expect(buttons.at(-1)!.right, labels.at(-1)).toBeCloseTo(0, 0);
  for (const [index, { label, top, left }] of buttons.entries()) {
    if (index === 0) continue;
    const before = buttons[index - 1]!;
    expect(top, label).toBeCloseTo(before.top, 0);
    expect(left, label).toBeGreaterThanOrEqual(before.left + before.width);
  }
}

/** Holds that `row` draws `label` alone, 52 px tall with its words on one line, at the row's left
 * edge and at its own width. */
export async function expectLoneActionAtLeft(row: Element, label: string) {
  const buttons = await actionButtons(row);
  expect(buttons.map(({ label, lines, height }) => ({ label, lines, height }))).toEqual([
    { label, lines: 1, height: 52 },
  ]);
  expect(buttons[0]!.left, label).toBeCloseTo(0, 0);
  expect(buttons[0]!.right, label).toBeGreaterThan(0);
}

function ownTextNodes(root: Element): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement!.closest("[slot]") === null
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

/** `root`'s own text as drawn, outside any slotted label or breakdown, trimmed. */
export function drawnText(root: Element): string {
  return ownTextNodes(root)
    .map((node) => node.data)
    .join("")
    .trim();
}

/** A range over the first `text` drawn in `root`'s own text, outside any slotted label or
 * breakdown, matching a no-break space for a space. */
export function drawnRange(root: Element, text: string): Range {
  const nodes = ownTextNodes(root);
  const whole = nodes
    .map((node) => node.data)
    .join("")
    .replaceAll("\u00a0", " ");
  const at = (index: number): [Text, number] => {
    for (const node of nodes) {
      if (index <= node.length) return [node, index];
      index -= node.length;
    }
    throw new Error(`no offset ${index}`);
  };
  const start = whole.indexOf(text);
  expect(start).toBeGreaterThanOrEqual(0);
  const range = document.createRange();
  range.setStart(...at(start));
  range.setEnd(...at(start + text.length));
  return range;
}

/** How many lines `range` is drawn on. */
export const linesOf = (range: Range) =>
  new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)))
    .size;

/** The text of each line `el` is drawn on, top to bottom, its spaces dropped. */
export function drawnLines(el: Element): string[] {
  const lines = new Map<number, string>();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent!;
    for (let at = 0; at < text.length; at++) {
      if (/\s/.test(text[at]!)) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const top = Math.round(range.getBoundingClientRect().top);
      lines.set(top, (lines.get(top) ?? "") + text[at]);
    }
  }
  return [...lines.entries()].sort(([a], [b]) => a - b).map(([, text]) => text);
}

export function segmentedButtons(root: ParentNode, selector: string): HTMLButtonElement[] {
  return [
    ...(root.querySelector(selector)?.shadowRoot?.querySelectorAll<HTMLButtonElement>("button") ??
      []),
  ];
}

export function segmentedButton(
  root: ParentNode,
  selector: string,
  value: string,
): HTMLButtonElement | null {
  return segmentedButtons(root, selector).find((button) => button.value === value) ?? null;
}

/** The open Discount sheet: one sliding away is inert. */
export const discountSheet = (app: TillApp) =>
  app.shadowRoot!.querySelector<TillDiscountSheet>("till-discount-sheet:not([inert])");

export const discountKindRadio = (sheet: TillDiscountSheet, kind: DiscountKind) =>
  segmentedButton(sheet.shadowRoot!, "[data-how-much]", kind)!;

export async function tapDiscountKind(
  app: TillApp,
  kind: DiscountKind,
  flush: (app: TillApp) => Promise<void>,
): Promise<void> {
  await userEvent.click(discountKindRadio(discountSheet(app)!, kind));
  await flush(app);
  await discountSheet(app)?.updateComplete;
}

/** The native text fields under `root` and inside every open shadow root below it, so a field drawn
 * by a primitive such as `wt-input` counts. */
export function textFieldsIn(root: ParentNode): Element[] {
  const found = [...root.querySelectorAll("input, textarea, select, [contenteditable]")];
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) found.push(...textFieldsIn(each.shadowRoot));
  return found;
}

/** Each `wt-icon` under `root` as `[name, role, aria-label]`, after checking that it draws a glyph:
 * path data in its shadow root and an SVG with a nonzero box. */
export async function namedIcons(root: ParentNode): Promise<(string | null)[][]> {
  const icons = [...root.querySelectorAll("wt-icon")];
  await Promise.all(icons.map((icon) => icon.updateComplete));
  return icons.map((icon) => {
    const name = icon.getAttribute("name");
    const svg = icon.shadowRoot?.querySelector("svg");
    expect(svg?.querySelector("path")?.getAttribute("d") ?? "", `${name}'s glyph`).not.toBe("");
    const box = svg!.getBoundingClientRect();
    expect(box.width * box.height, `${name}'s drawn size`).toBeGreaterThan(0);
    return [name, icon.getAttribute("role"), icon.getAttribute("aria-label")];
  });
}

export function formatViolations(violations: axe.Result[]): string {
  return violations
    .map((violation) => {
      const targets = violation.nodes.map((node) => node.target.join(" ")).join(", ");
      return `${violation.id} [${violation.impact}]: ${violation.help}\n  targets: ${targets}`;
    })
    .join("\n\n");
}

/** The trigger's drawn text and the name a screen reader hears, at one viewport width. */
export interface ChooserFace {
  shown: string[];
  name: string;
}

/**
 * Checks what a `wt-language-chooser` trigger draws and is named at 1280 and at 390 wide,
 * restoring the viewport after.
 */
export async function expectChooserFaces(
  chooser: Element,
  expected: { wide: ChooserFace; phone: ChooserFace },
): Promise<void> {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const expectFaceAt = async (w: number, face: ChooserFace): Promise<void> => {
    await page.viewport(w, 844);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const trigger = chooser.shadowRoot!.querySelector<HTMLElement>('[data-test="lang-trigger"]')!;
    expect(
      [...trigger.querySelectorAll<HTMLElement>("[part]")]
        .filter((part) => getComputedStyle(part).display !== "none")
        .map((part) => (part.querySelector(".code-text") ?? part).textContent!.trim()),
    ).toEqual(face.shown);
    await expect
      .element(page.elementLocator(trigger.shadowRoot!.querySelector("button")!))
      .toHaveAccessibleName(face.name);
  };
  try {
    await expectFaceAt(1280, expected.wide);
    await expectFaceAt(390, expected.phone);
  } finally {
    await page.viewport(width, height);
  }
}

// The reasons in axe's colour-contrast messages (`locales/_template.json`) counted as being about
// the colours themselves. axe 4.14.0 never sets `fgAlpha`.
const UNDECIDED_COLOUR_READINGS = new Set(["equalRatio", "fgAlpha", "colorParse"]);

function undecidedColourReadings(incomplete: axe.Result[]): string[] {
  return incomplete
    .filter((result) => result.id === "color-contrast")
    .flatMap((result) =>
      result.nodes.flatMap((node) =>
        node.any
          .filter((check) =>
            UNDECIDED_COLOUR_READINGS.has(
              (check.data as { messageKey?: string } | null)?.messageKey ?? "",
            ),
          )
          .map(
            (check) =>
              `${result.id} [undecided]: ${check.message}\n  targets: ${node.target.join(" ")}`,
          ),
      ),
    );
}

/**
 * Runs the full default axe ruleset against `context` and fails the test on any violation, or on a
 * colour-contrast check axe left undecided for a reason about the colours themselves (`equalRatio`,
 * `fgAlpha`, `colorParse`).
 */
export async function expectNoA11yViolations(context: Element): Promise<void> {
  const results = await axe.run(context);
  expect(results.violations, formatViolations(results.violations)).toEqual([]);
  const colourReadings = undecidedColourReadings(results.incomplete);
  expect(colourReadings, colourReadings.join("\n\n")).toEqual([]);
}

type ServedFields = Pick<
  ServedMenu,
  "structure" | "home" | "orderable" | "endedPeriodName" | "audience"
>;

/** An offer a {@link servedMenus} structure lists; with `section`, inside a section of that name. */
export interface ServedOffer {
  id: string;
  menuId: string;
  productId: string;
  section?: string;
}

/**
 * Gives each menu what a zone-offers body serves beside it: a structure listing that menu's own
 * offers in order, a section placed where its first offer falls, and a Device Home Page at the
 * default order with no shortcuts, so a menu browser shows each offer once. With
 * `shortcuts`, each menu's shortcuts are its offers.
 */
export function servedMenus<M extends { id: string }>(
  menus: readonly M[],
  offers: readonly ServedOffer[],
  { shortcuts = false }: { shortcuts?: boolean } = {},
): (M & ServedFields)[] {
  return menus.map((menu) => {
    const own = offers.filter((offer) => offer.menuId === menu.id);
    const members: DocumentMember[] = [];
    for (const offer of own) {
      const placed: DocumentMember = {
        kind: "product",
        menuItemId: offer.id,
        productId: offer.productId,
      };
      if (offer.section === undefined) {
        members.push(placed);
        continue;
      }
      const sectionId = `${menu.id}/${offer.section}`;
      let section = members.find(
        (member): member is Extract<DocumentMember, { kind: "section" }> =>
          member.kind === "section" && member.sectionId === sectionId,
      );
      if (section === undefined) {
        section = {
          kind: "section",
          sectionId,
          internalName: offer.section,
          names: { en: offer.section },
          image: null,
          color: null,
          members: [],
        };
        members.push(section);
      }
      section.members.push(placed);
    }
    return {
      orderable: true,
      endedPeriodName: null,
      audience: "customer",
      ...menu,
      structure: { members },
      home: {
        shortcuts: shortcuts
          ? own.map((offer) => ({ kind: "product" as const, productId: offer.productId }))
          : [],
        order: DEFAULT_HOME_ORDER,
      },
    };
  });
}

/** A submitted group with its lines read back from the drafts they were saved in, each in the shape
 * a group submission carries: a null or empty field left out. */
export interface SentGroup {
  release: GroupRelease;
  lines: GroupLine[];
}

function asGroupLine(line: DraftLine): GroupLine {
  if (line.sourceLineId != null)
    throw { code: "management.request_invalid", status: 400, field: "sourceLineId" };
  return {
    menuItemId: line.menuItemId,
    quantity: line.quantity,
    ...(line.variantId === null ? {} : { variantId: line.variantId }),
    ...(line.menuVersionId === null ? {} : { menuVersionId: line.menuVersionId }),
    ...(line.options.length === 0 ? {} : { options: line.options }),
    ...(line.extras.length === 0 ? {} : { extras: line.extras }),
    ...(line.note === null ? {} : { note: line.note }),
    ...(line.courseId === null ? {} : { courseId: line.courseId }),
  };
}

/** Submission assertions read that revision's rows even after later saves. */
export function draftSnapshot(draft: Draft): BillDraftSnapshot {
  return {
    draft,
    edit: {
      billId: draft.billId,
      editorId: draft.ownerId,
      editorName: draft.ownerName,
      editorVersion: 1,
      draftId: draft.id,
      draftRevision: draft.revision,
    },
  };
}

export function partyDraftSnapshot(drafts: Draft[]): PartyDraftSnapshot {
  return { drafts, billEdits: drafts.map((draft) => draftSnapshot(draft).edit) };
}

export function draftServer(
  answer: (partyId: string) => SubmittedGroups = () => ({
    tabId: "wo-4",
    revision: 4,
    groups: [],
  }),
) {
  let ids = 0;
  const versions = new Map<string, number>();
  const observed = new Map<string, { editorId: string | null; draftId: string | null }>();
  const replies = new Map<string, SubmittedDraft>();
  const clone = <T>(value: T): T => structuredClone(value);
  const rowsAtRevision = new Map<number, Map<string, DraftLine>>();
  const remember = (draft: Draft): void => {
    const rows = rowsAtRevision.get(draft.revision) ?? new Map<string, DraftLine>();
    for (const line of draft.lines) rows.set(line.id, clone(line));
    rowsAtRevision.set(draft.revision, rows);
  };
  const reidentify = (lines: DraftSave["lines"]): DraftLine[] =>
    normaliseDraftLines(lines).map((line) => {
      const saved: DraftLine = {
        ...line,
        sourceLineId: null,
        source: null,
        id: line.id ?? `line-${++ids}`,
        unavailable: false,
      };
      server.linesById.set(saved.id, saved);
      return saved;
    });
  const server = {
    personId: "p1",
    personName: "Ana",
    drafts: [] as Draft[],
    linesById: new Map<string, DraftLine>(),
    /** The menu items the server reads as unavailable when it answers a line. */
    unavailable: new Set<string>(),
    answer,
    bills: new Set(["wo-4", "wo-check", "bill-1"]),
    edit(billId: string): BillEditState {
      const draft = server.drafts.find(
        (draft) => draft.billId === billId && draft.lines.length > 0,
      );
      const prior = observed.get(billId);
      const current = { editorId: draft?.ownerId ?? null, draftId: draft?.id ?? null };
      if (
        prior !== undefined &&
        (prior.editorId !== current.editorId || prior.draftId !== current.draftId)
      )
        versions.set(billId, (versions.get(billId) ?? (prior.editorId === null ? 0 : 1)) + 1);
      observed.set(billId, current);
      return {
        billId,
        editorId: draft?.ownerId ?? null,
        editorName: draft?.ownerName ?? null,
        editorVersion: versions.get(billId) ?? (draft === undefined ? 0 : 1),
        draftId: draft?.id ?? null,
        draftRevision: draft?.revision ?? null,
      };
    },
    snapshot(draft: Draft | null, billId = draft!.billId): BillDraftSnapshot {
      return { draft: server.flagged(clone(draft)), edit: server.edit(billId) };
    },
    listDrafts: vi.fn(async (partyId: string) => ({
      drafts: server.flagged(clone(server.drafts.filter((draft) => draft.partyId === partyId))),
      billEdits: [...new Set([...server.bills, ...server.drafts.map((draft) => draft.billId)])].map(
        (id) => server.edit(id),
      ),
    })),
    saveDraft: vi.fn(async (partyId: string, save: DraftSave) => {
      server.compare(save.billId, save.expectedEdit);
      const before = server.edit(save.billId);
      if (save.lines.length === 0 && before.draftId === null)
        return server.snapshot(null, save.billId);
      const draft = server.save(partyId, save);
      if (draft.lines.length === 0) {
        server.drafts.splice(server.drafts.indexOf(draft), 1);
        return server.snapshot(null, save.billId);
      }
      return server.snapshot(draft);
    }),
    submitDraft: vi.fn(async (partyId: string, draftId: string, submission: DraftSubmission) =>
      clone(server.apply(partyId, draftId, submission)),
    ),
    takeOverDraft: vi.fn(async (partyId: string, draftId: string, ask: DraftTakeover) => {
      const edit = server.edit(ask.expectedEdit.billId);
      server.compare(edit.billId, ask.expectedEdit, true);
      const draft = server.takeOver(partyId, draftId, ask.revision);
      return server.snapshot(draft);
    }),
    compare(billId: string, expected: DraftSave["expectedEdit"], takeover = false): void {
      const edit = server.edit(billId);
      if (!takeover && edit.editorId !== null && edit.editorId !== server.personId)
        throw {
          code: "draft.taken_over",
          status: 409,
          billId,
          draftId: edit.draftId,
          ownerId: edit.editorId,
          ownerName: edit.editorName,
          edit,
        };
      if (
        expected.editorVersion !== edit.editorVersion ||
        expected.draftId !== edit.draftId ||
        expected.draftRevision !== edit.draftRevision
      )
        throw {
          code: "draft.out_of_date",
          status: 409,
          billId,
          draftId: edit.draftId,
          revision: edit.draftRevision,
          edit,
        };
    },
    /** `unavailable` worked out on each answer, as the server does, never stored. */
    flagged<T extends Draft | Draft[] | null>(answer: T): T {
      for (const draft of answer === null ? [] : Array.isArray(answer) ? answer : [answer])
        for (const line of draft.lines)
          if (line.sourceLineId === null)
            line.unavailable = server.unavailable.has(line.menuItemId);
      return answer;
    },
    save(partyId: string, save: Omit<DraftSave, "expectedEdit" | "personId">): Draft {
      const own = server.drafts.find(
        (draft) =>
          draft.partyId === partyId &&
          draft.ownerId === server.personId &&
          draft.billId === save.billId,
      );
      let draft: Draft;
      if (save.draftId === null) {
        if (own !== undefined) throw refusal("draft.out_of_date", own);
        draft = {
          id: `draft-${++ids}`,
          partyId,
          billId: save.billId,
          ownerId: server.personId,
          ownerName: server.personName,
          revision: 0,
          lines: [],
          takenOverFrom: null,
        };
        server.drafts.push(draft);
      } else {
        draft = server.open(partyId, save.draftId, save.revision, 400);
      }
      draft.revision += 1;
      draft.lines = reidentify(save.lines);
      remember(draft);
      return draft;
    },
    takeOver(partyId: string, draftId: string, revision: number): Draft {
      const draft = server.drafts.find(
        (candidate) => candidate.id === draftId && candidate.partyId === partyId,
      );
      if (draft === undefined) throw { code: "draft.not_found", status: 404, draftId };
      if (draft.ownerId === server.personId) return draft;
      if (draft.revision !== revision) throw refusal("draft.out_of_date", draft);
      draft.takenOverFrom = { personId: draft.ownerId, name: draft.ownerName };
      draft.ownerId = server.personId;
      draft.ownerName = server.personName;
      draft.revision += 1;
      remember(draft);
      return draft;
    },
    /** A submission as the server takes it, whether or not its answer reaches the till. */
    apply(partyId: string, draftId: string, submission: DraftSubmission): SubmittedDraft {
      const replay = replies.get(submission.submissionId);
      if (replay !== undefined) return replay;
      const draft = server.open(partyId, draftId, submission.draftRevision, 404);
      const named = submission.groups.flatMap((group) => group.lineIds);
      if (!named.every((id) => draft.lines.some((line) => line.id === id)))
        throw { code: "management.request_invalid", status: 400, field: "groups" };
      draft.lines = draft.lines.filter((line) => !named.includes(line.id));
      draft.revision += 1;
      remember(draft);
      if (draft.lines.length === 0) server.drafts.splice(server.drafts.indexOf(draft), 1);
      const reply = {
        ...server.answer(partyId),
        edit: server.edit(draft.billId),
        draft: draft.lines.length === 0 ? null : server.flagged(clone(draft)),
      };
      replies.set(submission.submissionId, reply);
      return reply;
    },
    /** `missingStatus`: 400 when only the body names the draft (a save), 404 when the address does. */
    open(partyId: string, draftId: string, revision: number, missingStatus: 400 | 404): Draft {
      const draft = server.drafts.find(
        (candidate) => candidate.id === draftId && candidate.partyId === partyId,
      );
      if (draft === undefined) throw { code: "draft.not_found", status: missingStatus };
      if (draft.ownerId !== server.personId)
        throw {
          code: "draft.taken_over",
          status: 409,
          draftId,
          ownerId: draft.ownerId,
          ownerName: draft.ownerName,
        };
      if (draft.revision !== revision) throw refusal("draft.out_of_date", draft);
      return draft;
    },
    /** The groups a submission sent, their lines read back by id. */
    sentGroups(submission: DraftSubmission): SentGroup[] {
      return submission.groups.map((group) => ({
        release: group.release,
        lines: group.lineIds.map((id) =>
          asGroupLine(
            rowsAtRevision.get(submission.draftRevision)?.get(id) ?? server.linesById.get(id)!,
          ),
        ),
      }));
    },
  };
  return server;
}

function refusal(code: string, draft: Draft) {
  return { code, status: 409, draftId: draft.id, revision: draft.revision };
}

export type DraftServer = ReturnType<typeof draftServer>;

/** A reason that allows a cancel and needs nobody's approval. */
export const cancelReason: AdjustmentReason = {
  id: "r-cancel",
  name: "Mistake",
  kind: "void",
  actions: ["cancel"],
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
};

/** An app API stub's adjustment calls: the cancel reason, a preview nobody need approve, and an
 * apply answering the party at `partyRevision`. */
export function adjustmentStubs(
  partyRevision = 4,
): Record<"listAdjustmentReasons" | "previewAdjustment" | "applyAdjustment", Mock> {
  return {
    listAdjustmentReasons: vi.fn().mockResolvedValue([cancelReason]),
    previewAdjustment: vi.fn().mockResolvedValue({
      reduction: "1.00",
      nominalValue: "1.00",
      needsApproval: null,
      billTotal: { before: "10.00", after: "9.00" },
      lines: [],
    }),
    applyAdjustment: vi.fn().mockResolvedValue({
      adjustmentIds: ["a-1"],
      revision: 1,
      party: { id: "v1", revision: partyRevision },
    }),
  };
}

function emitFrom(source: Element, type: string, detail: unknown = {}): void {
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

/** An opened bill's cancellation read and successful cancellation, before any fixture override. */
export function cancellationStubs(
  billId = "wo-4",
  quantity = "1",
): Record<"getCancellation" | "cancelItem", Mock> {
  return {
    getCancellation: vi.fn(async (_target: unknown, lineId: string): Promise<CancellationRead> => ({
      billId,
      revision: 3,
      billRevision: 0,
      context: {
        billStatus: "open",
        stage: "started",
        components: [
          {
            id: "kitchen-1",
            lineId,
            state: "preparing",
            firedAt: "2026-10-17T10:00:00Z",
            requestedAt: null,
            stationId: "station-1",
            quantity,
            kitchenQuantity: quantity,
            servedQuantity: "0.000",
            cancelledQuantity: "0.000",
          },
        ],
      },
    })),
    cancelItem: vi.fn().mockResolvedValue({ revision: 4 }),
  };
}

/** Cancels an open table's dish through its Cancel sheet, using the context that sheet read. */
export async function cancelThroughSheet(
  app: HTMLElement,
  screen: Element,
  lineId: string,
  settle: () => Promise<void>,
  quantity?: "1",
): Promise<void> {
  emitFrom(screen, "cancel-item", { lineId });
  await settle();
  const dialog = app.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet:not([inert])");
  expect(dialog).not.toBeNull();
  emitFrom(dialog!, "cancel-item-choice", {
    lineId,
    quantity: quantity ?? "1",
    outcome: "remove_charge",
    consent: dialog!.consent,
    reasonId: cancelReason.id,
  });
  await settle();
}

const placeholderInput = (el: HTMLElement) =>
  el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;

/** Measured with the page's own layout, not the window's canvas: a span in the placeholder's font
 * and letter spacing, against the field's unrounded box less its borders and padding. */
export function drawn(el: HTMLElement) {
  const input = placeholderInput(el);
  const control = getComputedStyle(input);
  const placeholder = getComputedStyle(input, "::placeholder");
  const px = (value: string) => parseFloat(value);
  return {
    placeholder: input.placeholder,
    width(text: string): number {
      const probe = document.createElement("span");
      probe.style.cssText = "position: absolute; visibility: hidden; white-space: pre";
      probe.style.font = placeholder.font;
      probe.style.letterSpacing = placeholder.letterSpacing;
      probe.textContent = text;
      document.body.append(probe);
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      return width;
    },
    textBox:
      input.getBoundingClientRect().width -
      px(control.borderLeftWidth) -
      px(control.borderRightWidth) -
      px(control.paddingLeft) -
      px(control.paddingRight),
  };
}

/** Adds a placeholder rule inside the `wt-input`'s own shadow tree. */
export function stylePlaceholder(el: HTMLElement, rule: string): void {
  const style = document.createElement("style");
  style.textContent = `.field-control::placeholder { ${rule} }`;
  el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.append(style);
}

/** A ResizeObserver reports after the frame's animation callbacks, so this waits two frames. */
export async function measured(): Promise<void> {
  for (let frame = 0; frame < 2; frame++)
    await new Promise((resolve) => requestAnimationFrame(resolve));
}

export async function floorRooms(floor: TillFloorScreen, choose?: string) {
  const { useFloorFooter, tablesAnswered, allZones, bills } = floor;
  Object.assign(floor, {
    useFloorFooter: true,
    tablesAnswered: true,
    allZones: true,
    bills: false,
  });
  await floor.updateComplete;
  const rows = [
    ...floor.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
      "[data-floor-overview-zone]",
    ),
  ];
  if (choose !== undefined) rows.find((row) => row.dataset.floorOverviewZone === choose)!.click();
  Object.assign(floor, { useFloorFooter, tablesAnswered, allZones, bills });
  await floor.updateComplete;
  return rows;
}

/** Opens List's folded groups, so the cards in them are drawn. */
export async function openFloorGroups(
  floor: HTMLElement & { updateComplete: Promise<unknown> },
): Promise<void> {
  const groups = floor.shadowRoot!.querySelectorAll<
    HTMLElement & { open: boolean; updateComplete: Promise<unknown> }
  >(".floor-job-tables");
  for (const group of groups) {
    group.open = true;
    await group.updateComplete;
  }
}

/** Presses the header of the folded group `card` is in, unless it is open already. */
export async function revealFloorCard(card: Element): Promise<void> {
  const group = card.closest<HTMLElementTagNameMap["wt-disclosure"]>("wt-disclosure:not([open])");
  if (group === null) return;
  await group.updateComplete;
  await userEvent.click(group.shadowRoot!.querySelector("button")!);
  await group.whenSettled();
}

/** A table's rows in List's Jobs: each one's job, words, and the names of the icons after them. */
export function floorJobRows(floor: HTMLElement, tableId: string) {
  return [
    ...floor.shadowRoot!.querySelectorAll<HTMLElement>(
      `.floor-job-rows [data-job-table="${tableId}"]`,
    ),
  ].map((row) => ({
    job: row.dataset.job,
    words: row.querySelector(".floor-job-words")!.textContent,
    marks: [...row.querySelectorAll(".floor-job-marks .visually-hidden")].map((mark) =>
      mark.textContent!.replace(/^, /, ""),
    ),
  }));
}

export async function toggleFloorView(
  floor: HTMLElement & { bills: boolean; updateComplete: Promise<unknown> },
): Promise<void> {
  floor.bills = !floor.bills;
  await floor.updateComplete;
}

export const rgb = (colour: string) => colour.match(/\d+/g)!.slice(0, 3).map(Number);
export const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));

/** One real screenshot of `within`, and a reader of the colour painted at page point (x, y) in it.
 * Take a new one once the page has changed. */
export async function paintedPoints(
  within: HTMLElement,
): Promise<(x: number, y: number) => number[]> {
  // With `save: false` the screenshot comes back as the base64 string itself.
  const shot: unknown = await page.screenshot({ element: within, base64: true, save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${shot as string}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  const box = within.getBoundingClientRect();
  const k = image.width / box.width;
  return (x, y) => [
    ...context
      .getImageData(Math.round((x - box.left) * k), Math.round((y - box.top) * k), 1, 1)
      .data.slice(0, 3),
  ];
}

/** The colour painted at page point (x, y), read from a real screenshot of `within`. */
export async function paintedAt(within: HTMLElement, x: number, y: number): Promise<number[]> {
  return (await paintedPoints(within))(x, y);
}

/** `calc(var(--wt-tap-min) + 2 * var(--wt-space-3))` in px, read from the tokens in force. */
export function oneLine(inside: HTMLElement = document.body): number {
  const probe = document.createElement("div");
  probe.style.height = "calc(var(--wt-tap-min) + 2 * var(--wt-space-3))";
  inside.append(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height;
}

export const QUIET_COUNTER: Partial<TillShell> = {
  formFactor: "till",
  activeScreen: "counter",
  counterZones: [{ id: "bar", name: "Bar" }],
  selectedCounterZoneId: "bar",
  operatorName: "Ana",
  legalName: "Bar Lucy Ltd",
};

export const BUSY_COUNTER: Partial<TillShell> = {
  formFactor: "till",
  activeScreen: "counter",
  showCounter: true,
  counterZones: [
    { id: "a", name: "Bar" },
    { id: "b", name: "Terrace" },
  ],
  selectedCounterZoneId: "a",
  operatorName: "Ana Fairbanks",
  affordances: ["expo"],
  transferAvailable: true,
  transferCount: 2,
  legalName: "Bar Lucy Ltd",
};

export async function startCounterBasket(app: HTMLElement): Promise<void> {
  const counter = app.shadowRoot?.querySelector("till-counter-screen");
  await counter?.updateComplete;
  const floor = counter?.shadowRoot?.querySelector("till-counter-floor");
  if (!floor) return;
  await floor.updateComplete;
  floor.shadowRoot?.querySelector<HTMLElement>(".new-order wt-button")?.click();
  await counter?.updateComplete;
}

export const COUNTER_LOGO = png(120, 40);

/** One bill of a seated party as `GET /api/parties/:id/bills` answers it: open, unnamed, no
 * payment, owing `outstanding`. */
export function partyBillOf(
  partyId: string,
  workingOrderId: string,
  billNumber = 1,
  over: Partial<PartyBill> = {},
): PartyBill {
  const outstanding = over.outstanding ?? "0.00";
  return {
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId,
    revision: 1,
    invoiceType: "F2",
    recipient: null,
    partyId,
    label: null,
    billNumber,
    billName: null,
    status: "open",
    total: outstanding,
    outstanding,
    hasPayments: false,
    receiptAvailable: false,
    ...over,
  };
}

function mountedFloor(): Mock | undefined {
  return mountedApi()?.getTablesState;
}

function mountedApi(): Record<string, Mock | undefined> | undefined {
  const till = document.querySelector("till-app") as {
    api?: Record<string, Mock | undefined>;
  } | null;
  return till?.api;
}

/** What `mock` has answered so far: its fulfilled results only, never one still held. */
function fulfilled(mock: Mock | undefined): unknown[] {
  return (mock?.mock.settledResults ?? []).flatMap((result) =>
    result.type === "fulfilled" ? [result.value] : [],
  );
}

/**
 * A bills read that answers what a server holding the floor would: for a party, the bill a seat
 * created for it (a fulfilled `seatTable` or `seatAtTables` answer of the mounted `till-app`'s api,
 * its `tabId`) as Bill 1, then the bill the floor answers name for it (`openingBillId`), then each
 * of `more(partyId)`, numbered in that order, all open. With one bill it owes the floor row's
 * `outstanding`; with several, each owes `0.00`, as the fake does not split the amount.
 * It reads what `floor()`'s mock has answered so far, by default the mounted `till-app`'s
 * `getTablesState`, and never calls it or waits on it; a party neither seated nor on the floor has
 * no bills. Floor answers naming two different bills for one party describe a state this fake
 * cannot hold (the earlier bill paid or gone), so it fails the test with an uncaught error: give
 * such a case its own bills read.
 */
export function floorPartyBills(
  floor: () => Mock | undefined = mountedFloor,
  more: (partyId: string) => readonly string[] = () => [],
): Mock {
  return vi.fn(async (partyId: string): Promise<PartyBill[]> => {
    const api = mountedApi();
    const seated = [...fulfilled(api?.seatTable), ...fulfilled(api?.seatAtTables)].flatMap(
      (answer) => {
        const seat = answer as { partyId?: string; tabId?: string } | null;
        return seat?.partyId === partyId && typeof seat.tabId === "string" ? [seat.tabId] : [];
      },
    );
    let named: string | null = null;
    let party: TableState["party"] = null;
    for (const answer of fulfilled(floor())) {
      if (!Array.isArray(answer)) continue;
      const row = (answer as TableState[]).find((table) => table.party?.id === partyId)?.party;
      if (row == null) continue;
      party = row;
      if (row.openingBillId == null) continue;
      if (named !== null && named !== row.openingBillId) {
        const error = new Error(
          `floorPartyBills: the floor named ${named} and then ${row.openingBillId} for party ${partyId}; give this case its own bills read`,
        );
        queueMicrotask(() => {
          throw error;
        });
        throw error;
      }
      named = row.openingBillId;
    }
    const ids = [...new Set([...seated, ...(named === null ? [] : [named]), ...more(partyId)])];
    return ids.map((id, at) =>
      partyBillOf(
        partyId,
        id,
        at + 1,
        ids.length === 1 && party ? { outstanding: party.outstanding } : {},
      ),
    );
  });
}

/**
 * A method-level API stub given what `TillApi` does at its fetch: a call made while
 * `namePersonFrom`'s source gives a person, refused with the person code, hands that person to the
 * refusal listener before the caller sees the refusal. As in the client, a call naming nobody returns
 * the stub's own answer, with no extra step.
 */
export function notingPersonRefusals<T extends object>(api: T): T {
  let source: () => SessionPerson | null = () => null;
  let onRefused: (person: SessionPerson) => void = () => {};
  const namePersonFrom = (
    personSource: () => SessionPerson | null,
    listener: (person: SessionPerson) => void,
  ): void => {
    source = personSource;
    onRefused = listener;
  };
  // An own property, so a copy spread from this stub registers with the same listener.
  Object.assign(api, { namePersonFrom });
  idleLiveReadFor(api);
  const wrapped = new WeakMap<object, unknown>();
  const wrap = (method: (...args: unknown[]) => unknown) =>
    new Proxy(method, {
      apply(target, thisArg, args) {
        const person = source();
        const answer: unknown = Reflect.apply(target, thisArg, args);
        if (person === null || !(answer instanceof Promise)) return answer;
        return answer.catch((error: unknown) => {
          if ((error as { code?: unknown } | null)?.code === SESSION_PERSON_REFUSAL)
            onRefused(person);
          throw error;
        });
      },
    });
  return new Proxy(api, {
    get(target, key, receiver) {
      const value: unknown = Reflect.get(target, key, receiver);
      if (typeof value !== "function" || key === "namePersonFrom" || key === "readLiveEvents")
        return value;
      if (!wrapped.has(value)) wrapped.set(value, wrap(value as (...args: unknown[]) => unknown));
      return wrapped.get(value);
    },
  });
}

export function touchContextMenu(target: HTMLElement): boolean {
  const init = {
    bubbles: true,
    composed: true,
    cancelable: true,
    pointerType: "touch",
    pointerId: 91,
  };
  target.dispatchEvent(new PointerEvent("pointerdown", init));
  const menu = new PointerEvent("contextmenu", init);
  target.dispatchEvent(menu);
  window.dispatchEvent(new PointerEvent("pointercancel", init));
  return menu.defaultPrevented;
}

/** The computed colour a `--wt-*` colour token resolves to inside `host`, read through a probe. */
export function tokenColour(host: HTMLElement | ShadowRoot, token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  host.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

/** The width in px a length resolves to inside `host`, read through a probe: a custom property
 * named `--…`, or any CSS length. */
export function tokenLength(host: HTMLElement | ShadowRoot, token: string): number {
  const probe = document.createElement("div");
  probe.style.width = token.startsWith("--") ? `var(${token})` : token;
  host.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

/** The WCAG contrast of two opaque, whole-number computed `rgb()` colours. */
export function rgbContrast(a: string, b: string): number {
  const luminance = (colour: string) => {
    expect(colour).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    const [r, g, bl] = rgb(colour)
      .map((part) => part / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

export function panelBackButton(back: HTMLElement): HTMLElement {
  return back.matches("wt-top-bar")
    ? back.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!
    : back;
}

/** Whether a dish-options tile is chosen. */
export function choiceSelected(choice: Element): boolean {
  if (choice.localName !== "wt-choice-tile")
    throw new Error(`not a choice tile: ${choice.localName}`);
  return (choice as Element & { selected: boolean }).selected;
}

/** A counted extra's step control, `id` being its row's `pick-<list>-<product>`. */
export function extraStepButton(picker: HTMLElement, id: string, step: -1 | 1 = 1): HTMLElement {
  return quantityButton(picker.shadowRoot!.querySelector(`#${id} wt-stepper`)!, step);
}

/** How many of a counted extra are taken, read from its stepper. */
export function extraCount(picker: HTMLElement, id: string): number {
  return picker.shadowRoot!.querySelector<HTMLElement & { value: number }>(`#${id} wt-stepper`)!
    .value;
}

/** The full-screen panel's close at the start of its top bar. */
export function pickerCancel(picker: HTMLElement): HTMLElement {
  return panelBackButton(picker.shadowRoot!.querySelector<HTMLElement>("wt-top-bar")!);
}

/** Steps a modifier picker's portion stepper to `count` with its own − and +. */
export async function stepPortionsTo(
  picker: HTMLElement & { updateComplete: Promise<boolean> },
  count: number,
): Promise<void> {
  const stepper = picker.shadowRoot!.querySelector<HTMLElement & { value: number }>(
    ".dish-options-quantity",
  )!;
  while (stepper.value !== count) {
    quantityButton(stepper, stepper.value < count ? 1 : -1).click();
    await picker.updateComplete;
  }
}

/** The box typed into for a modifier picker's line note: the panel's field or the window's text area. */
export function lineNoteBox(picker: HTMLElement): HTMLInputElement | HTMLTextAreaElement {
  return picker
    .shadowRoot!.querySelector('[data-test="line-note"]')!
    .shadowRoot!.querySelector<HTMLInputElement | HTMLTextAreaElement>("textarea, input")!;
}

/** A name's text, without the room a counted name starts with. */
export const nameText = (name: Element) =>
  [...name.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!;

/** The lines a name shows, top first. Chromium draws a cut line's text as a second, shortened box
 * at the line's start with the "…" after it: `text` is that box, `right` the end of its "…". */
export function shownLines(name: HTMLElement): { text: DOMRect; right: number; cut: boolean }[] {
  const bottom = name.getBoundingClientRect().bottom;
  const boxes = textRects(nameText(name)).filter((box) => box.top < bottom);
  const pen = document.createElement("canvas").getContext("2d")!;
  pen.font = getComputedStyle(name).font;
  pen.textRendering = "geometricPrecision";
  return [...new Set(boxes.map((box) => box.top))].map((top) => {
    const line = boxes.filter((box) => box.top === top);
    const text = line.reduce((narrowest, box) => (box.width < narrowest.width ? box : narrowest));
    const cut = line.length > 1;
    return { text, right: text.right + (cut ? pen.measureText("…").width : 0), cut };
  });
}

/** Whether a shown line keeps clear of `count`, grown by `ring` on every side. */
export function clearOf(line: { text: DOMRect; right: number }, count: DOMRect, ring = 0): boolean {
  return (
    count.right + ring <= line.text.left ||
    line.right <= count.left - ring ||
    count.bottom + ring <= line.text.top ||
    line.text.bottom <= count.top - ring
  );
}

/** A read-only dish panel's groups as drawn: each heading, then the answers under it. */
export function recordedGroups(picker: HTMLElement): string[][] {
  return [...picker.shadowRoot!.querySelectorAll(".recorded-group")].map((group) =>
    [...group.querySelectorAll(".choice-heading-name, .recorded-value")].map((part) =>
      part.textContent!.trim(),
    ),
  );
}

/** Fails unless `row` offers exactly these buttons, by the names the browser's role engine reads,
 * and none is named like the basket's removed Choices button. */
export function expectButtonsNamed(row: Element, names: readonly string[]): void {
  const within = page.elementLocator(row);
  expect(within.getByRole("button", { name: /Choices|Modifiers/i }).query()).toBeNull();
  expect(within.getByRole("button").elements(), "buttons in the row").toHaveLength(names.length);
  for (const name of new Set(names))
    expect(within.getByRole("button", { name, exact: true }).elements(), name).toHaveLength(
      names.filter((each) => each === name).length,
    );
}

/** Focuses a button after a Tab press, so its keyboard ring shows, and checks no part of the ring is
 * past the button. */
export async function expectRingInside(button: HTMLElement): Promise<void> {
  await userEvent.tab();
  button.focus();
  const inner = button.shadowRoot!.querySelector("button")!;
  expect(inner.matches(":focus-visible")).toBe(true);
  const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(inner);
  expect(outlineStyle).toBe("solid");
  expect(parseFloat(outlineWidth)).toBeGreaterThan(0);
  expect(parseFloat(outlineWidth) + parseFloat(outlineOffset)).toBeLessThanOrEqual(0);
}

/** Ticks a new row's selection box as a keyboard does, focus then Space: at rest the box is hidden
 * until it has keyboard focus, so a pointer cannot reach it. */
export async function pressTick(tick: HTMLElement): Promise<void> {
  tick.focus();
  await userEvent.keyboard(" ");
  pastFootChange();
}

/** Gives a new row's selection box keyboard focus, as Tab does, so it is drawn. */
export async function focusTick(tick: HTMLElement): Promise<void> {
  tick.focus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Tab}");
  expect(tick.matches(":focus-visible")).toBe(true);
}

/** The layers of a computed `box-shadow` that paint anything, and how dark they make the page
 * together where they all fall at full strength. */
export function shadowStrength(boxShadow: string): { painted: string[]; alpha: number } {
  const layers = boxShadow.split(/,(?![^(]*\))/).map((layer) => layer.trim());
  const alphaOf = (layer: string) => {
    const channels = /rgba?\(([^)]*)\)/.exec(layer)?.[1].split(",") ?? [];
    return channels.length === 4 ? Number(channels[3]) : channels.length === 3 ? 1 : 0;
  };
  const painted = layers.filter((layer) => alphaOf(layer) > 0);
  return { painted, alpha: 1 - painted.reduce((clear, layer) => clear * (1 - alphaOf(layer)), 1) };
}

export function sheetRefusal(sheet: Element): string {
  return sheet.querySelector(".form-message[role=alert]")?.textContent ?? "";
}
