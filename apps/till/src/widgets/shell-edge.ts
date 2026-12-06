import { css } from "lit";

/** The table order's foot runs to the window's sides and bottom, so the shell's box holding the
 * screen does too, and the screen pads itself back by --wt-screen-edge. A found receipt asks for the
 * same through the shell's `drillEdge`. A sticky box stops at its scroller's padding, so that box
 * has none. */
export const shellEdgeStyles = css`
  /* The overlay reaches the page edges while its content stays inside the page padding. */
  .drill {
    position: absolute;
    inset: 0 calc(-1 * var(--wt-page-padding, 0px)) calc(-1 * var(--wt-page-padding, 0px));
    padding: 0 var(--wt-page-padding, 0px) var(--wt-page-padding, 0px);
    overflow: auto;
    background: var(--wt-color-bg);
  }
  .shell:has(> [data-drill-controls]) .drill {
    inset-block-end: 0;
    padding-block-end: 0;
  }

  :host([data-order-edge]:not([data-order-edge="counter"])) .shell {
    margin-block-start: calc(-1 * var(--wt-page-padding, 0px));
  }

  :host([data-order-edge="body"]) .body,
  :host([data-order-edge="drill"]) .drill {
    scroll-padding-block-start: calc(var(--wt-tap-min) + var(--wt-space-3));
  }

  :host([data-order-edge="drill"]) .drill {
    padding: 0;
    --wt-screen-edge: var(--wt-page-padding, 0px);
  }

  /* Only the sides here; the next rule adds the table order's bottom. Both screens pad
     themselves back by --wt-screen-edge. */
  :host([data-order-edge="body"]) .body,
  :host([data-order-edge="counter"]) .body {
    margin-inline: calc(-1 * var(--wt-page-padding, 0px));
    --wt-screen-edge: var(--wt-page-padding, 0px);
  }

  /* The shell marks the region when it draws a bar under it, which keeps the page's padding. */
  :host([data-order-edge="body"]) .region:not([data-bar-below]) > .body {
    margin-block-end: calc(-1 * var(--wt-page-padding, 0px));
  }

  /* The portrait floor bar already extends the region to the window's sides. */
  @media (orientation: portrait) {
    :host([data-order-edge="counter"]) .shell:has(> .floor-controls) > .region > .body {
      margin-inline: 0;
      --wt-screen-edge: 0px;
    }
  }
`;

const holds = (nodes: readonly Element[], name: string) =>
  nodes.some((node) => node.localName === name);

/** Sets the shell's `data-order-edge` to "drill" when `drillEdge` is set, whatever the body holds;
 * otherwise to the box holding the table order screen, "body" for the shell's own children and
 * "drill" for those in its drill slot, to "counter" where the body holds the Counter, or removes it
 * when none does. */
export function markOrderEdge(
  shell: HTMLElement,
  drill: readonly Element[],
  drillEdge = false,
): void {
  const body = [...shell.children].filter((node) => !node.slot);
  const edge =
    drillEdge || holds(drill, "till-table-order-screen")
      ? "drill"
      : holds(body, "till-table-order-screen")
        ? "body"
        : holds(body, "till-counter-screen")
          ? "counter"
          : null;
  if (edge === null) shell.removeAttribute("data-order-edge");
  else shell.setAttribute("data-order-edge", edge);
}

/** Whether the shell's edge mark takes its header away: the table order draws its own head, the
 * Counter does not. */
export const edgeHidesHeader = (shell: HTMLElement): boolean =>
  shell.hasAttribute("data-order-edge") && shell.getAttribute("data-order-edge") !== "counter";
