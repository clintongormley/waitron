import { LiveConnection, type LiveData } from "@waitron/dashboard-kit";
import axe from "axe-core";
import { nothing, render } from "lit";
import { commands, userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { applyTokens, setContentLanguages } from "@waitron/ui";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type {
  DashboardApi,
  DocumentMember,
  FrozenOffer,
  MenuDocument,
  MenuPriceRow,
} from "../api/client.js";
import type { MenuReadPart, MenuReadResult } from "../api/menu-api.js";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { DEFAULT_HOME_ORDER } from "@waitron/shared";

import type { MenuPreviewPanel } from "./menu-preview.js";
import type { MenuPublicationsPanel } from "./menu-publications.js";
import { publishAction, scheduleAction } from "./menu-publication-actions.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    // Moves the real cursor off every element, clearing CSS `:hover`. See `parkPointer` in
    // packages/ui/src/vitest-park-pointer.ts for why `userEvent.unhover()` cannot be used for this.
    parkPointer: () => Promise<void>;
    emulateReducedMotion: (reducedMotion: "reduce" | "no-preference" | null) => Promise<void>;
  }
}

/**
 * Mounts by ASSIGNING PROPERTIES rather than parsing an HTML string: dashboard widgets take their data
 * as `@property({ attribute: false })` objects, which cannot travel through markup.
 */

// Standalone widget fixtures use a Spanish venue; app roots replace this with their API configuration.
beforeEach(() => setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] }));

/**
 * The cursor belongs to the shared page, not to the test that moved it, and it outlives the file that
 * moved it.
 */
beforeEach(() => commands.parkPointer());

export type Theme = "light" | "dark";

const mounted: HTMLElement[] = [];
const originalUrl = location.href;
const originalHistoryState: unknown = history.state;

export interface Mounted<T extends HTMLElement> {
  el: T;
  host: HTMLElement;
}

export async function mountWidget<T extends HTMLElement>(
  tag: string,
  props: Partial<T>,
  theme?: Theme,
): Promise<Mounted<T>> {
  const host = document.createElement("div");
  if (tag === "dashboard-app") host.style.height = "100dvh";
  document.body.appendChild(host);
  applyTokens(host);
  if (theme) host.setAttribute("data-theme", theme);
  host.style.background = "var(--wt-color-bg)";
  paintCanvas(host);
  mounted.push(host);

  const el = document.createElement(tag) as T;
  Object.assign(el, props);
  host.appendChild(el);
  await (el as T & { updateComplete: Promise<unknown> }).updateComplete;
  return { el, host };
}

export async function mountMenuPreview<T extends MenuPreviewPanel>(
  tag: string,
  props: Partial<T>,
  theme?: Theme,
) {
  const mounted = await mountWidget<T>(
    tag,
    {
      menuId: "menu-fixture",
      api: {
        getMenuPublications: async () => ({ timeZone: "Europe/Madrid", live: null, editions: [] }),
      } as unknown as DashboardApi,
      ...props,
    },
    theme,
  );
  attachPublishAction(mounted.el);
  mounted.el.requestUpdate();
  await mounted.el.updateComplete;
  return mounted;
}

export async function selectPreviewPane(panel: MenuPreviewPanel, value: "changes" | "menu") {
  const picker = panel.shadowRoot!.querySelector("wt-segmented-control")!;
  picker.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await panel.updateComplete;
}

export async function mountMenuPublications<T extends MenuPublicationsPanel>(
  tag: string,
  props: Partial<T>,
  theme?: Theme,
) {
  const mounted = await mountWidget<T>(tag, props, theme);
  attachScheduleAction(mounted.el);
  await mounted.el.updateComplete;
  return mounted;
}

// Standalone fixtures connect the screen-owned controls to the widget's actions.
function attachPublishAction(panel: MenuPreviewPanel): void {
  const outlet = document.createElement("div");
  panel.addController({
    hostUpdated() {
      if (!outlet.parentNode) panel.renderRoot.prepend(outlet);
      const preview = panel.preview;
      render(
        preview && !panel.failed
          ? publishAction(preview, panel.publishing, panel.menuName, (event) =>
              panel.requestPublish(event, preview),
            )
          : nothing,
        outlet,
      );
    },
  });
}

export function attachScheduleAction(panel: MenuPublicationsPanel): void {
  panel.tabIndex = -1;
  const outlet = document.createElement("div");
  panel.heading = {
    scheduleChanged: (available) => {
      if (!outlet.parentNode) panel.renderRoot.prepend(outlet);
      const preview = panel.preview;
      render(
        available && preview
          ? scheduleAction(preview, (event) =>
              panel.openSchedule(event.currentTarget as HTMLElement, preview),
            )
          : nothing,
        outlet,
      );
    },
    focusFallback: () => panel,
  };
}

/**
 * Paints the page CANVAS (`<body>` and `<html>`) with `host`'s resolved theme background, as
 * `index.html` does in the app. axe-core composites the background of any element it cannot trace
 * back to `host` (e.g. one pushed off-viewport by a wide header) against that canvas, and the default
 * WHITE canvas reads as a false color-contrast failure for the dark theme's light text.
 * `<body>`/`<html>` are not themselves theme roots, so read the concrete colour off `host` rather than
 * passing the `var()`.
 */
function paintCanvas(host: HTMLElement): void {
  const bg = getComputedStyle(host).backgroundColor;
  document.body.style.background = bg;
  document.documentElement.style.background = bg;
}

export function cleanupWidgets(): void {
  for (const host of mounted.splice(0)) host.remove();
  history.replaceState(originalHistoryState, "", originalUrl);
  document.body.style.background = "";
  document.documentElement.style.background = "";
}

export interface OpenFoldOptions {
  /**
   * Clicks the header button in the page's own script instead of through the browser driver: no
   * pointer, no scrolling into view, and no driver round trip. For a fold
   * opened as setup, never for a case about the header click itself.
   */
  readonly domClick?: boolean;
}

/** Clicks a closed wt-disclosure's header and waits for it to render open; does nothing when open. */
export async function openDisclosure(
  disclosure: HTMLElementTagNameMap["wt-disclosure"],
  { domClick = false }: OpenFoldOptions = {},
): Promise<void> {
  if (!disclosure.open) {
    const header = disclosure.shadowRoot!.querySelector<HTMLButtonElement>("button.header")!;
    if (domClick) header.click();
    else await userEvent.click(header);
    await disclosure.updateComplete;
  }
  expect(disclosure.open).toBe(true);
}

/**
 * Opens, outermost first, every wt-disclosure that holds `node`, crossing shadow roots. A
 * disclosure reached as a shadow root's host is skipped: `node` is in its header, not its body,
 * and opening it would make a click on that header close it.
 */
export async function openFoldsAround(node: Element, options: OpenFoldOptions = {}): Promise<void> {
  const folds: HTMLElementTagNameMap["wt-disclosure"][] = [];
  let at: Element | null = node;
  while (at) {
    const parent: Element | null = at.parentElement;
    if (parent) {
      if (parent.localName === "wt-disclosure")
        folds.push(parent as HTMLElementTagNameMap["wt-disclosure"]);
      at = parent;
    } else {
      const root = at.getRootNode();
      at = root instanceof ShadowRoot ? root.host : null;
    }
  }
  for (const fold of folds.reverse()) await openDisclosure(fold, options);
}

/**
 * Takes `el` out of the page, lets the update its removal schedules run while it is detached, then
 * puts it back where it was. Re-adding with no wait in between hides a form that takes a draft
 * scope during that detached update.
 */
export async function reattachAfterDetachedUpdate(
  el: HTMLElement & { updateComplete: Promise<unknown> },
): Promise<void> {
  const parent = el.parentNode!;
  const next = el.nextSibling;
  el.remove();
  await el.updateComplete;
  parent.insertBefore(el, next);
  await el.updateComplete;
}

type PutBack = "at once" | "after a detached update";

/** Takes `el` out of the page and puts it back where it was, in the way `how` names. */
export async function putBack(
  el: HTMLElement & { updateComplete: Promise<unknown> },
  how: PutBack,
): Promise<void> {
  if (how === "after a detached update") return reattachAfterDetachedUpdate(el);
  const parent = el.parentNode!;
  const next = el.nextSibling;
  el.remove();
  parent.insertBefore(el, next);
  await el.updateComplete;
}

/**
 * Resolves once every `<dialog>` close already queued has been delivered. The browser reports a
 * close in a later task, which a zero-delay timer can run ahead of, so this closes a throwaway
 * dialog and waits for ITS report, queued behind the rest.
 */
export async function closeReportsDelivered(): Promise<void> {
  const probe = document.createElement("dialog");
  document.body.append(probe);
  probe.show();
  const reported = new Promise((resolve) =>
    probe.addEventListener("close", resolve, { once: true }),
  );
  probe.close();
  await reported;
  probe.remove();
}

/**
 * Stops console.error printing the rejection of `reason` and passes every other call through; call
 * `mockRestore()` on the result. While a test listens for rejections itself, Vitest's browser
 * runner prints each one from a listener added before any test's (@vitest/browser 4.1.11,
 * dist/client/error-catcher.js).
 */
export function quietRejection(reason: unknown) {
  const printError = console.error.bind(console);
  return vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    const [event] = args;
    if (event instanceof PromiseRejectionEvent && event.reason === reason) return;
    printError(...args);
  });
}

/**
 * Resolves when `dialog` sends `wt-close`. `wt-dialog` sends it only once Chromium reports the
 * native close, which Chromium queues for the next rendered frame, so a test checking what a screen
 * does on `wt-close` waits for this rather than for `vi.waitFor`'s one second.
 */
export function dialogClosed(dialog: Element): Promise<unknown> {
  return new Promise((resolve) => dialog.addEventListener("wt-close", resolve, { once: true }));
}

/** The text of the one message of the form whose action row is in `dialog`'s footer, or "". */
export async function dialogMessageOf(dialog: Element): Promise<string> {
  const actions = dialog.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
    ':scope > wt-form-actions[slot="footer"]',
  )!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

/**
 * Holds that `dialog` shows its form's message `text` once: on the footer's own line, painted above
 * `button`, and nowhere among the dialog's own children.
 */
export async function expectMessageAboveButtons(
  dialog: Element,
  button: Element,
  text: string,
): Promise<void> {
  const actions = dialog.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
    ':scope > wt-form-actions[slot="footer"]',
  )!;
  const message = await formMessageOf(actions);
  expect(message?.textContent?.trim()).toBe(text);
  expect(message!.parentElement).toBe(dialog.shadowRoot!.querySelector(".footer"));
  expect(message!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    button.getBoundingClientRect().top,
  );
  const copies = [...dialog.querySelectorAll('[role="alert"]')].filter(
    (node) => node.textContent?.trim() === text,
  );
  expect(copies).toEqual([]);
}

export async function pickBrandColour(
  host: HTMLElement & { updateComplete: Promise<unknown> },
  colour: string,
): Promise<void> {
  const picker = host.shadowRoot!.querySelector<HTMLInputElement>(
    'input[name="brandColorPicker"]',
  )!;
  picker.value = colour;
  picker.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await host.updateComplete;
}

export function formatViolations(violations: axe.Result[]): string {
  return violations
    .map((violation) => {
      const targets = violation.nodes.map((node) => node.target.join(" ")).join(", ");
      return `${violation.id} [${violation.impact}]: ${violation.help}\n  targets: ${targets}`;
    })
    .join("\n\n");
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
 * `fgAlpha`, `colorParse`). `enable` switches on rules axe ships off, such as `target-size`; it can
 * only add to the default set.
 */
export async function expectNoA11yViolations(
  context: Element,
  options: { enable?: readonly string[] } = {},
): Promise<void> {
  const rules = Object.fromEntries((options.enable ?? []).map((id) => [id, { enabled: true }]));
  const results = await axe.run(context, { rules });
  expect(results.violations, formatViolations(results.violations)).toEqual([]);
  const colourReadings = undecidedColourReadings(results.incomplete);
  expect(colourReadings, colourReadings.join("\n\n")).toEqual([]);
}

export async function menuReadFixture(
  api: DashboardApi,
  id: string,
  parts: readonly MenuReadPart[],
  priceRows: (id: string) => Promise<MenuPriceRow[]> = async () => [],
): Promise<MenuReadResult> {
  const reads = {
    structure: () => api.getMenuStructure(id),
    prices: () => priceRows(id),
    home: () => api.getMenuHome(id),
    status: () => api.getMenuStatus(id),
    preview: () => api.getMenuPreview(id),
  };
  return Object.fromEntries(
    await Promise.all(
      parts.map(async (part) => {
        try {
          return [part, { status: 200, body: await reads[part]() }];
        } catch (error) {
          return [part, { status: 409, body: { error } }];
        }
      }),
    ),
  );
}

export function documentProduct(menuItemId: string, productId: string): DocumentMember {
  return { kind: "product", menuItemId, productId };
}

export function documentSection(
  sectionId: string,
  internalName: string,
  members: DocumentMember[],
): DocumentMember {
  return {
    kind: "section",
    sectionId,
    internalName,
    names: { es: `${internalName} para clientes` },
    image: null,
    color: null,
    members,
  };
}

/**
 * A published-menu document holding `members` at its top level, with one offer per product it
 * holds, named `names[productId]`. The offer's customer and kitchen names read differently, so a view
 * showing either fails rather than passing by coincidence.
 */
export function menuDocument(
  members: DocumentMember[],
  names: Record<string, string>,
  menuName = "Lunch Menu",
): MenuDocument {
  const offers: Record<string, FrozenOffer> = {};
  const walk = (list: DocumentMember[]): void => {
    for (const member of list)
      if (member.kind === "section") walk(member.members);
      else if (member.kind === "product")
        offers[member.menuItemId] = frozenOffer(member, names[member.productId]!, menuName);
  };
  walk(members);
  return {
    format: 9,
    menuNames: {},
    menuId: "menu-lunch",
    menuName,
    root: { members },
    offers,
    home: {
      shortcuts: [],
      order: DEFAULT_HOME_ORDER,
    },
  };
}

function frozenOffer(
  member: Extract<DocumentMember, { kind: "product" }>,
  name: string,
  menuName: string,
): FrozenOffer {
  return {
    id: member.menuItemId,
    menuId: "menu-lunch",
    productId: member.productId,
    grossPrice: null,
    unitPrice: "3.00",
    menuName,
    name,
    customerName: { es: `${name} para clientes` },
    kitchenName: `${name.toUpperCase()} KITCHEN`,
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: EACH_UNIT_ID,
      name: { en: "Each" },
      precision: 0,
      abbreviation: { en: "ea" },
      hardwareUnit: null,
    },
    allergens: null,
    diet: null,
    dietOverride: null,
    dietaryDeclarations: [],
    image: null,
    description: null,
    variants: [],
    placements: [],
    offeredModifiers: [],
  };
}

export function combinedFixture(
  productId: string,
  price: string,
  variants: { variantId: string; price: string | null }[] = [],
  ownPrice: string | null = null,
  productPrice = price,
  productVariants: Record<string, string | null> = {},
): import("@waitron/shared").CombinedOffer {
  type Decimal = import("@waitron/shared").Decimal;
  type Setting<T> = import("@waitron/shared").Setting<T>;
  const decided = <T>(
    value: T,
    kind: "own" | "product" | "parent" = "product",
    otherwise: Setting<T> | null = null,
  ): Setting<T> => ({ state: "decided", value, source: { kind }, otherwise });
  const product = decided(productPrice as Decimal);
  const effectivePrice = ownPrice === null ? product : decided(price as Decimal, "own", product);
  return {
    productId,
    price: effectivePrice,
    variants: variants.map((v) => {
      const productVariantPrice = productVariants[v.variantId] ?? null;
      const parent = decided(
        price as Decimal,
        "parent",
        ownPrice === null ? null : decided(productPrice as Decimal, "parent"),
      );
      const fallback =
        productVariantPrice === null ? parent : decided(productVariantPrice as Decimal);
      return {
        variantId: v.variantId,
        price: {
          ...(v.price === null ? fallback : decided(v.price as Decimal, "own", fallback)),
          level: v.price !== null || productVariantPrice !== null ? "variant" : "product",
        },
      };
    }),
  };
}

export function lookCardButton(el: HTMLElementTagNameMap["dashboard-look-card"], name: string) {
  const selector = `[data-test=${name}]`;
  const root = el.shadowRoot!;
  if (name === "use-waitron") {
    return [...root.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(selector)].find(
      (button) => button.getClientRects().length > 0,
    )!;
  }
  return root.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;
}

/**
 * Where a "fixed from … · Undo" line's "·" is: drawn or not, and whether Undo shares the colour's
 * line. `words` is the span holding the fixed words; the "·" is the element after it.
 */
export function dotOf(root: ShadowRoot, words: Element, undo: Element) {
  const dot = words.nextElementSibling!;
  const range = document.createRange();
  range.selectNodeContents(words);
  const rects = range.getClientRects();
  const last = rects[rects.length - 1]!;
  const sameLine = (box: DOMRect) => {
    const middle = (box.top + box.bottom) / 2;
    return middle > last.top && middle < last.bottom;
  };
  const box = dot.getBoundingClientRect();
  const hit = root.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
  return {
    drawn: hit === dot,
    dotOnColourLine: sameLine(box) && box.left >= last.right - 1,
    undoOnColourLine: sameLine(undo.getBoundingClientRect()),
  };
}

/** The colour `value` (a CSS colour, `var(...)` included) computes to inside `root`. */
export function computedColour(root: ShadowRoot, value: string): string {
  const probe = document.createElement("span");
  probe.style.color = value;
  root.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

/** The width in pixels `value` (a CSS length, `var(...)` included) computes to inside `root`. */
export function computedLength(root: ShadowRoot | HTMLElement, value: string): number {
  const probe = document.createElement("span");
  probe.style.display = "block";
  probe.style.width = value;
  root.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

export function paletteFill(root: ShadowRoot, colour: string): string {
  return computedColour(root, `var(--wt-color-palette-${colour})`);
}

type LogoShape = "source" | "square" | "till" | "display";
const LOGO_SHAPES: readonly LogoShape[] = ["source", "square", "till", "display"];

/**
 * The address the test reply gives `reference`'s `shape` rendition: a 400x100 image the test server
 * serves from apps/dashboard, a query apart for each reference and shape. The presentation route
 * only answers addresses under /media/; the browser drops the "..", so the image really loads.
 */
export function servedLogo(reference: string, shape: LogoShape): string {
  return `/media/../test/images/wide-logo.svg?${reference.slice(0, 16)}-${shape}`;
}

/** Answers the image presentation route for `references` with `servedLogo`'s addresses. */
export function serveLogos(references: readonly string[]): void {
  beforeEach(() => {
    const original = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      const url = new URL(String(input), location.origin);
      if (url.pathname !== "/media/presentations") return original(input, options);
      const asked = (url.searchParams.get("references") ?? "").split(",");
      const images = Object.fromEntries(
        asked
          .filter((reference) => references.includes(reference))
          .map((reference) => [
            reference,
            {
              id: reference,
              revision: 1,
              ...Object.fromEntries(
                LOGO_SHAPES.map((shape) => [shape, servedLogo(reference, shape)]),
              ),
            },
          ]),
      );
      return new Response(JSON.stringify({ images }));
    });
  });
  afterEach(() => vi.restoreAllMocks());
}

/** Counts timestamps drawn inside the elements and reports any that cross a line break. */
export function timesAcrossLines(elements: readonly Node[]): { checked: number; broken: string[] } {
  const broken: string[] = [];
  let checked = 0;
  for (const element of elements) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (const match of node.textContent!.matchAll(
        /(?:\d{4}[-\u2011]\d{2}[-\u2011]\d{2}[ \u00a0]|[\p{L}\p{N}.]+(?:\u00a0[\p{L}\p{N}.]+)*\u00a0)\d{2}:\d{2}/gu,
      )) {
        checked += 1;
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        if (tops.size > 1) broken.push(match[0]);
      }
    }
  }
  return { checked, broken };
}

export type DetailsEditAction = "edit" | "save" | "cancel";

export function detailsEditTest(action: DetailsEditAction): string {
  return `${action}-printer-details`;
}

export function detailsEditButton<T extends HTMLElement = HTMLElement>(
  el: HTMLElement,
  action: DetailsEditAction,
): T | null {
  return el.shadowRoot!.querySelector<T>(`[data-test=${detailsEditTest(action)}]`);
}

/** Presses the details' Edit, and throws when there is none to press. */
export function openDetailsEdit(el: HTMLElement): void {
  const edit = detailsEditButton(el, "edit");
  if (!edit) throw new Error("The printer details show no Edit to press.");
  edit.click();
}

export function saveDetailsEdit(el: HTMLElement): void {
  detailsEditButton(el, "save")!.click();
}

export function cancelDetailsEdit(el: HTMLElement): void {
  detailsEditButton(el, "cancel")!.click();
}

export function streamsOver(liveData: LiveData) {
  const streams: (EventTarget & { url: string; close: ReturnType<typeof vi.fn> })[] = [];
  const liveUpdates = new LiveConnection(liveData, {
    open: (url) => {
      const stream = Object.assign(new EventTarget(), { url, readyState: 0, close: vi.fn() });
      streams.push(stream);
      return stream;
    },
  });
  return { streams, liveUpdates };
}

export function chooseMenuColour(form: Element, value: string): void {
  const chooser = form.shadowRoot!.querySelector("wt-colour-chooser")!;
  chooser.show();
  chooser.shadowRoot!.querySelector<HTMLButtonElement>(`[data-value="${value}"]`)!.click();
}

/**
 * The hint `switchWithHint` draws starts where its switch's label starts, just under it, smaller and
 * muted. `scope` holds that one switch and its hint.
 */
export function expectHintUnderLabel(scope: ParentNode, text: string): void {
  const control = scope.querySelector("wt-switch")!;
  const label = control.shadowRoot!.querySelector("label")!;
  const hint = scope.querySelector<HTMLElement>(".switch-hint")!;
  expect(hint.getAttribute("aria-hidden")).toBe("true");
  expect(hint.textContent!.trim()).toBe(text);
  const words = document.createRange();
  words.selectNodeContents(hint);
  const [labelBox, hintBox] = [label.getBoundingClientRect(), words.getBoundingClientRect()];
  expect(Math.abs(hintBox.left - labelBox.left)).toBeLessThan(1);
  expect(hintBox.top - labelBox.bottom).toBeGreaterThanOrEqual(0);
  expect(hintBox.top - labelBox.bottom).toBeLessThan(8);
  const [labelStyle, hintStyle] = [getComputedStyle(label), getComputedStyle(hint)];
  expect(parseFloat(hintStyle.fontSize)).toBeLessThan(parseFloat(labelStyle.fontSize));
  expect(hintStyle.color).not.toBe(labelStyle.color);
}

export const dateFilter = (el: HTMLElement) =>
  el.shadowRoot!.querySelector("wt-date-range-filter")!;

export const dateFilterField = (el: HTMLElement, name: string) =>
  dateFilter(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `wt-input[name=${name}]`,
  )!;

export async function openCustomDates(
  el: HTMLElement & { updateComplete: Promise<unknown> },
): Promise<void> {
  const filter = dateFilter(el);
  if (filter.chosen === "custom") return;
  filter.dispatchEvent(new CustomEvent("wt-date-preset", { detail: { key: "custom" } }));
  await el.updateComplete;
  await filter.updateComplete;
}

/** `selector`'s matches in `root`, looking inside each `dashboard-alert-row` there too, in the order
 * they are drawn. */
export function inAlertRows(root: ParentNode, selector: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`${selector}, dashboard-alert-row`)].flatMap(
    (found) =>
      found.localName === "dashboard-alert-row" && !found.matches(selector)
        ? inAlertRows(found.shadowRoot!, selector)
        : [found],
  );
}

/** The focused element in `root`, or inside the `dashboard-alert-row` focused there. */
export function focusInAlertRows(root: ShadowRoot): Element | null {
  const active = root.activeElement;
  return active?.localName === "dashboard-alert-row"
    ? focusInAlertRows(active.shadowRoot!)
    : active;
}

/** The first of `inAlertRows`, or `null`. */
export function firstInAlertRows(root: ParentNode, selector: string): HTMLElement | null {
  return inAlertRows(root, selector)[0] ?? null;
}

/** What `node` shows, read inside each `dashboard-alert-row` in it too. */
export function textInAlertRows(node: Node): string {
  if (node instanceof Element && node.localName === "dashboard-alert-row")
    return textInAlertRows(node.shadowRoot!);
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  return [...node.childNodes].map(textInAlertRows).join("");
}

/** Every failed-load panel drawn under `root`, nested shadow trees included. */
export function readPanels(root: ParentNode): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>("[data-first-read-failed]"),
    ...[...root.querySelectorAll("*")].flatMap((node) =>
      node.shadowRoot ? readPanels(node.shadowRoot) : [],
    ),
  ];
}
