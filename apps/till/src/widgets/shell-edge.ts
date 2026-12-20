import { css } from "lit";

/** The table order's foot runs to the window's sides and bottom, so the shell's box holding the
 * screen does too, and the screen pads itself back by --wt-screen-edge. A sticky box stops at its
 * scroller's padding, so that box has none. A drill screen with its own top bar (`drillEdge`) gets
 * the same box, so its bar reaches the window's top and sides. The Counter list and live ticket
 * (`markCounterRise`) rise over the page's top padding the same way. */
export const shellEdgeStyles = css`
  /* The overlay reaches the page edges while its content stays inside the page padding. */
  .drill {
    position: absolute;
    inset: 0 calc(-1 * var(--wt-page-padding, 0px)) calc(-1 * var(--wt-page-padding, 0px));
    padding: 0 var(--wt-page-padding, 0px) var(--wt-page-padding, 0px);
    overflow: auto;
    background: var(--wt-color-bg);
  }
  /* The body's own stack (a sticky bar's z-index, say) stays under a drill, which comes after it. */
  .region:has(> .drill:not([hidden])) > .body {
    isolation: isolate;
  }
  .shell:has(> [data-drill-controls]) .drill {
    inset-block-end: 0;
    padding-block-end: 0;
  }
  /* Beside a sideways floor's job list the region already reaches the window's sides
     (floor-bar-styles.ts), so the drill box reaches no further. */
  @media (orientation: landscape) {
    .drill {
      margin-inline: calc(-1 * var(--wt-floor-job-list-margin, 0px));
    }
  }

  :host([data-order-edge]:not([data-order-edge="counter"])) .shell,
  :host([data-counter-rises]) .shell {
    margin-block-start: calc(-1 * var(--wt-page-padding, 0px));
  }

  :host([data-order-edge="body"]) .body,
  :host([data-order-edge="drill"]) .drill {
    scroll-padding-block-start: calc(var(--wt-tap-min) + var(--wt-space-3));
  }

  :host([data-order-edge="drill"]) .drill {
    z-index: 1;
    padding: 0;
    --wt-screen-edge: var(--wt-page-padding, 0px);
  }

  /* Only the sides here. Both screens pad
     themselves back by --wt-screen-edge. */
  :host([data-order-edge="body"]) .body,
  :host([data-order-edge="counter"]) .body {
    margin-inline: calc(-1 * var(--wt-page-padding, 0px));
    --wt-screen-edge: var(--wt-page-padding, 0px);
  }

  /* The shell marks the region when it draws a bar under it, which keeps the page's padding. */
  :host([data-order-edge="counter"][data-counter-rises]) .region:not([data-bar-below]) > .body,
  :host([data-order-edge="body"]) .region:not([data-bar-below]) > .body {
    margin-block-end: calc(-1 * var(--wt-page-padding, 0px));
  }

  /* The portrait floor bar already extends the region to the window's sides. */
  @media (orientation: portrait) {
    :host(:is([data-order-edge="counter"], [data-order-edge="body"]))
      .shell:has(> .floor-controls)
      > .region
      > .body {
      margin-inline: 0;
      --wt-screen-edge: 0px;
    }
  }
`;

const holds = (nodes: readonly Element[], name: string) =>
  nodes.some((node) => node.localName === name);

/** Sets the shell's `data-order-edge` to the box whose screen reaches the window's edges, "body"
 * for the shell's own children and "drill" for those in its drill slot or when `drillEdge` says the
 * drill's screen reaches the window's edges too, to "counter" where the body holds the Counter, or
 * removes it when none does. */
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

/** The Counter's list and live ticket reach the top edge when the shell has no header or drill. */
export function markCounterRise(shell: HTMLElement): void {
  const root = shell.shadowRoot;
  shell.toggleAttribute(
    "data-counter-rises",
    shell.querySelector(
      ":scope > till-counter-screen:is([data-live-ticket], [data-counter-floor])",
    ) !== null &&
      root?.querySelector(".shell > .head") === null &&
      root.querySelector(".drill[hidden]") !== null,
  );
}

/** True when the shell's edge mark is set for anything but the Counter; the shell then draws no
 * fallback bottom bar. */
export const edgeHidesHeader = (shell: HTMLElement): boolean =>
  shell.hasAttribute("data-order-edge") && shell.getAttribute("data-order-edge") !== "counter";
