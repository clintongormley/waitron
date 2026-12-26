export function composedParent(node: Node): Node | null {
  return node instanceof ShadowRoot ? node.host : node.parentNode;
}

function inTabOrder(element: HTMLElement): boolean {
  if (element.hasAttribute("tabindex")) return element.tabIndex >= 0;
  // A link reports a tabIndex of 0 even with no address, when it takes no focus.
  if (element instanceof HTMLAnchorElement) return element.hasAttribute("href");
  return element.tabIndex >= 0 || element.isContentEditable;
}

/** The parent `node` is drawn in: its slot when it is slotted, its host when it is a shadow root. */
export function renderedParent(node: Node): Node | null {
  return node instanceof Element && node.assignedSlot ? node.assignedSlot : composedParent(node);
}

/** Whether `node`, or anything it is drawn inside, is inert. */
export function inInertTree(node: Node): boolean {
  for (let at: Node | null = node; at; at = renderedParent(at))
    if (at instanceof HTMLElement && at.inert) return true;
  return false;
}

/** Whether the Tab key can stop on `node`. Hidden inputs, and anything inside a `hidden` element,
 * are drawn nowhere, so the visibility check covers them. */
export function isTabbable(node: Node): node is HTMLElement {
  return (
    node instanceof HTMLElement &&
    inTabOrder(node) &&
    !node.matches(":disabled") &&
    node.checkVisibility({ visibilityProperty: true }) &&
    !inInertTree(node)
  );
}

/** Every element inside `root`, and inside the open shadow roots within it, in tree order and a
 * host's shadow root first, leaving out `skip` and everything inside it. With `followSlots`, a
 * host's light children are reached only through the slots they are assigned to, in that place. */
export function* drawnElements(
  root: Node,
  skip: Set<Node> = new Set(),
  followSlots = false,
): Generator<Element> {
  const shadow = root instanceof Element ? root.shadowRoot : null;
  if (shadow && !skip.has(shadow)) yield* drawnElements(shadow, skip, followSlots);
  if (shadow && followSlots) return;
  const children =
    followSlots && root instanceof HTMLSlotElement
      ? root.assignedNodes({ flatten: true })
      : root.childNodes;
  for (const child of children) {
    if (skip.has(child)) continue;
    if (child instanceof Element) yield child;
    yield* drawnElements(child, skip, followSlots);
  }
}

/** The elements `drawnElements` lists that the Tab key can stop on, in the same order. */
export function* tabbables(
  root: Node,
  skip: Set<Node> = new Set(),
  followSlots = false,
): Generator<HTMLElement> {
  for (const element of drawnElements(root, skip, followSlots))
    if (isTabbable(element)) yield element;
}

/** The focused element, looked for through every shadow root on the way down. */
export function deepActiveElement(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

/** Whether `node` is `ancestor` or sits inside it, across shadow-root boundaries. */
export function composedContains(ancestor: Node, node: Node | null): boolean {
  for (let at = node; at; at = composedParent(at)) if (at === ancestor) return true;
  return false;
}

/** Focuses `element`, and says whether focus is now on it or inside it. */
export function takesFocus(element: HTMLElement, options?: FocusOptions): boolean {
  element.focus(options);
  return composedContains(element, deepActiveElement());
}

/** Focuses the first control that takes focus walking outward from `start`: at each ancestor, in
 * turn, the Tab stops inside it, then the ancestor itself, leaving out `skip` and every ancestor
 * already searched. Says whether one took it. */
export function focusOutward(
  start: Node | null,
  skip: Set<Node> = new Set(),
  options?: FocusOptions,
): boolean {
  for (let at = start; at; at = composedParent(at)) {
    for (const candidate of tabbables(at, skip)) if (takesFocus(candidate, options)) return true;
    if (!skip.has(at) && isTabbable(at) && takesFocus(at, options)) return true;
    skip.add(at);
  }
  return false;
}

/** Whether any of `elements`, or anything inside them, can take a Tab stop. */
export function holdsTabbable(elements: Iterable<Element>): boolean {
  for (const element of elements)
    if (isTabbable(element) || !tabbables(element).next().done) return true;
  return false;
}
