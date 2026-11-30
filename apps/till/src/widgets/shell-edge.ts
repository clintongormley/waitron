import { css } from "lit";

/** The table order's foot runs to the window's sides and bottom, so the shell's box holding the
 * screen does too, and the screen pads itself back by --wt-screen-edge. A sticky box stops at its
 * scroller's padding, so that box has none. */
export const shellEdgeStyles = css`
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

/** Which of the shell's boxes holds the table order screen, for the shell's `data-order-edge`:
 * `children` are the shell's own, `drill` those in its drill slot; "" when neither does. */
export function orderEdge(children: readonly Element[], drill: readonly Element[]): string {
  if (holdsOrder(drill)) return "drill";
  return holdsOrder(children.filter((node) => !node.slot)) ? "body" : "";
}
