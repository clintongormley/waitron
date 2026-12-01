import { css } from "lit";

/** The table order's foot runs to the window's sides and bottom, so the shell's box holding the
 * screen does too, and the screen pads itself back by --wt-screen-edge. A sticky box stops at its
 * scroller's padding, so that box has none. */
export const shellEdgeStyles = css`
  :host([data-order-edge]) .shell {
    margin-block-start: calc(-1 * var(--wt-page-padding, 0px));
  }

  :host([data-order-edge="body"]) .body,
  :host([data-order-edge="drill"]) .drill {
    scroll-padding-block-start: calc(var(--wt-tap-min) + var(--wt-space-3));
  }

  :host([data-order-edge="body"]) .body {
    margin: 0 calc(-1 * var(--wt-page-padding, 0px)) calc(-1 * var(--wt-page-padding, 0px));
    --wt-screen-edge: var(--wt-page-padding, 0px);
  }

  :host([data-order-edge="drill"]) .drill {
    padding: 0;
    --wt-screen-edge: var(--wt-page-padding, 0px);
  }
`;

const holdsOrder = (nodes: readonly Element[]) =>
  nodes.some((node) => node.localName === "till-table-order-screen");

/** Sets the shell's `data-order-edge` to the box holding the table order screen, "body" for the
 * shell's own children and "drill" for those in its drill slot, or removes it when neither does. */
export function markOrderEdge(shell: HTMLElement, drill: readonly Element[]): void {
  const edge = holdsOrder(drill)
    ? "drill"
    : holdsOrder([...shell.children].filter((node) => !node.slot))
      ? "body"
      : null;
  if (edge === null) shell.removeAttribute("data-order-edge");
  else shell.setAttribute("data-order-edge", edge);
}
