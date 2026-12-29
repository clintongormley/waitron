import { expect } from "vitest";
import { drawn } from "./drawn.js";

/** The app's refusals as a person sees them: the red lines in an order's foot, then what the app
 * draws in red in its own page (the floor or Counter list’s box, a screen's own error). */

/** Every order screen, the table's, the Counter's or a reopened bill's own, in `root`, through the shadow roots of what it
 * holds. */
export const orderScreens = (root: ParentNode): HTMLElement[] =>
  drawn(root, "till-table-order-screen, till-counter-screen, till-reopened-bill-screen");

const FOOT_LINES =
  "wt-foot-button-bar:is([data-order-foot-bar], [data-selection-foot]) > p.form-message, .menu-sheet-footer wt-foot-button-bar > p.form-message";

/** Whether a person can see `line`: what an order's raised menu covers is drawn but `inert`. */
function seen(line: HTMLElement): boolean {
  for (let node: Element | undefined = line; node !== undefined;) {
    if (node.closest("[inert]") !== null) return false;
    const root = node.getRootNode();
    node = root instanceof ShadowRoot ? root.host : undefined;
  }
  return line.checkVisibility();
}

/** Every red line in an order screen's foot (the dock, or the raised menu's foot) in `root`, through
 * shadow roots, those shown first. The Counter's order draws them above its other buttons while it
 * shows no foot bar. */
export function orderFootLines(root: ParentNode): HTMLElement[] {
  const lines = orderScreens(root).flatMap((order) => [
    ...drawn(order.shadowRoot!, FOOT_LINES),
    ...[...(order.shadowRoot!.querySelector("till-tender-pay")?.shadowRoot?.children ?? [])].filter(
      (line): line is HTMLElement => line.matches('p.form-message[slot="message"]'),
    ),
  ]);
  const shown = lines.filter(seen);
  return shown.length > 0 ? shown : lines;
}

/** What the app says it refused, in the order a person reads it. A sentence drawn twice among the foot
 * lines a person sees fails the test; a copy in a box outside the foot does not. With the
 * order hidden, its feet's copies of a line are one entry. */
export function appRefusals(app: Element): HTMLElement[] {
  const lines = orderFootLines(app.shadowRoot!);
  const said = lines.map((line) => line.textContent!);
  if (lines.some(seen)) expect(said, "a refusal is drawn twice").toEqual([...new Set(said)]);
  return [
    ...lines.filter((_, index) => said.indexOf(said[index]!) === index),
    ...app.shadowRoot!.querySelectorAll<HTMLElement>(".error"),
    ...findBillBoxes(app),
    ...drawn(app.shadowRoot!, "[data-floor-refusal] > wt-banner"),
  ];
}

/** The refusal a person reads first, or `null` when the app shows none. */
export const appRefusal = (app: Element): HTMLElement | null => appRefusals(app)[0] ?? null;

/** Waits until a person can see a refusal that says `words`, and reads it before any other. */
export async function expectRefusal(app: Element, words: string): Promise<void> {
  const read = () => {
    const refusal = appRefusal(app);
    return refusal !== null && seen(refusal) ? refusal.textContent : null;
  };
  await expect.poll(read, { timeout: 2_000 }).toContain(words);
}

/** A press on a spot of an order screen that does nothing itself (its top bar, or the screen when it
 * has none): `within` is the screen, or the app holding it. The next press on the order screen,
 * outside a window it opened over itself, ends the lines it shows. */
export async function pressOrder(within: Element): Promise<void> {
  type Lit = Element & { updateComplete: Promise<unknown> };
  const order =
    within.localName === "till-table-order-screen" || within.localName === "till-counter-screen"
      ? within
      : orderScreens(within.shadowRoot!)[0]!;
  const spot = order.shadowRoot!.querySelector("wt-top-bar") ?? order;
  spot.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  await (within as Lit).updateComplete;
  await (order as Lit).updateComplete;
}

const findBillBoxes = (app: Element) =>
  app
    .shadowRoot!.querySelector("till-find-bill-screen:not([hidden])")
    ?.shadowRoot?.querySelectorAll<HTMLElement>("[data-local-refusals] > wt-banner") ?? [];

export const appText = (app: Element): string =>
  [app.shadowRoot!, ...orderFootLines(app.shadowRoot!), ...findBillBoxes(app)]
    .map((node) => node.textContent)
    .join(" ");

export function receiptLine(app: Element): HTMLElement | null {
  const receipt = app.shadowRoot!.querySelector("till-settlement-document-dialog");
  return receipt
    ? (drawn(
        receipt.shadowRoot!,
        ':is(.footer, wt-foot-button-bar, .paid-delivery) > .form-message[role="alert"]',
      ).find(seen) ?? null)
    : null;
}
