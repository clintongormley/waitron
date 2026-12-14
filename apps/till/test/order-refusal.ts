/** The app's refusals as a person sees them: the red lines in the order screen's foot, then what the
 * app draws in red in its own page (a band, the Counter's box, a screen's own error). */

/** Every order screen in `root`, through the shadow roots of what it holds. */
export const orderScreens = (root: ParentNode): HTMLElement[] => [
  ...deep(root, "till-table-order-screen"),
];

/** Every red line in an order screen's foot (the dock, or the raised menu's foot) in `root`, through
 * shadow roots, those shown first. */
export function orderFootLines(root: ParentNode): HTMLElement[] {
  const lines = orderScreens(root).flatMap((order) => [
    ...deep(
      order.shadowRoot!,
      "wt-foot-button-bar:is([data-order-foot-bar], [data-selection-foot]) > p.form-message, .menu-sheet-footer wt-foot-button-bar > p.form-message",
    ),
  ]);
  const shown = lines.filter((line) => line.checkVisibility());
  return shown.length > 0 ? shown : lines;
}

/** What the app says it refused, in the order a person reads it, one entry per sentence. */
export function appRefusals(app: Element): HTMLElement[] {
  const lines = orderFootLines(app.shadowRoot!);
  const seen = new Set<string>();
  const unique = lines.filter(
    (line) => !seen.has(line.textContent!) && seen.add(line.textContent!),
  );
  return [...unique, ...app.shadowRoot!.querySelectorAll<HTMLElement>(".error")];
}

/** The refusal a person reads first, or `null` when the app shows none. */
export const appRefusal = (app: Element): HTMLElement | null => appRefusals(app)[0] ?? null;

function* deep(root: ParentNode, selector: string): Generator<HTMLElement> {
  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    if (node.matches(selector)) yield node;
    if (node.shadowRoot !== null) yield* deep(node.shadowRoot, selector);
  }
}

/** A press on a spot of an order screen that does nothing itself (its top bar, or the screen when it
 * has none): `within` is the screen, or the app holding it. The next press on the order screen,
 * outside a window it opened over itself, ends the lines it shows. */
export async function pressOrder(within: Element): Promise<void> {
  type Lit = Element & { updateComplete: Promise<unknown> };
  const order =
    within.localName === "till-table-order-screen" ? within : orderScreens(within.shadowRoot!)[0]!;
  const spot = order.shadowRoot!.querySelector("wt-top-bar") ?? order;
  spot.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  await (within as Lit).updateComplete;
  await (order as Lit).updateComplete;
}

/** All the words `app` shows in its own page, then those of the lines in its order screen's foot. */
export const appText = (app: Element): string =>
  [app.shadowRoot!, ...orderFootLines(app.shadowRoot!)].map((node) => node.textContent).join(" ");
