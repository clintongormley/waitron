import { composedParent, isTabbable, tabbables } from "@waitron/ui/src/tabbable.js";

/** A control to give focus back to, and how to find it again once its row is drawn afresh. */
export interface FocusOpener {
  control: HTMLElement;
  root: ParentNode & Node;
  selector: string;
}

function focused(): Element | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

/** The control with focus, taken as the `wt-` primitive holding it, as its page drew it; none while
 * the page body has it. */
export function focusedControl(): FocusOpener | undefined {
  const inner = focused();
  if (!(inner instanceof HTMLElement) || inner === document.body) return undefined;
  let at = inner;
  for (let root = at.getRootNode(); root instanceof ShadowRoot; root = at.getRootNode()) {
    if (!root.host.localName.startsWith("wt-")) break;
    at = root.host as HTMLElement;
  }
  const root = at.getRootNode() as ParentNode & Node;
  const named = [...at.attributes]
    .filter(({ name }) => name === "aria-label" || name.startsWith("data-"))
    .map(({ name, value }) => `[${name}="${CSS.escape(value)}"]`);
  const classes = [...at.classList].map((name) => `.${CSS.escape(name)}`);
  return { control: at, root, selector: `${at.localName}${classes.join("")}${named.join("")}` };
}

function takesFocus(element: HTMLElement): boolean {
  element.focus();
  for (let at: Node | null = focused(); at; at = composedParent(at))
    if (at === element) return true;
  return false;
}

/** Focus for a step taken off the page rather than closed: back to `opener`, or the control drawn
 * in its place, while `kept`; otherwise, as `wt-dialog` does when what opened it is gone, to the
 * first control that takes focus walking outward from `place`, where the step was drawn. */
export function returnFocus(opener: FocusOpener | undefined, kept: boolean, place: Node): void {
  const control = !opener?.control.isConnected
    ? opener?.root.isConnected
      ? opener.root.querySelector<HTMLElement>(opener.selector)
      : null
    : opener.control;
  if (kept && control && takesFocus(control)) return;
  const skip = new Set<Node>();
  for (let at: Node | null = place; at; at = composedParent(at)) {
    for (const candidate of tabbables(at, skip)) if (takesFocus(candidate)) return;
    if (!skip.has(at) && isTabbable(at) && takesFocus(at)) return;
    skip.add(at);
  }
}
