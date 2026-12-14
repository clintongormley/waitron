import { css, html, unsafeCSS } from "lit";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";

export const pinDotsStyles = css`
  .pin-display {
    font-size: var(--wt-menu-row-label-size);
    color: var(--wt-color-text);
    line-height: 1;
    letter-spacing: var(--wt-space-4);
    margin-inline-end: calc(-1 * var(--wt-space-4));
  }
  .pad-wrap[inert] {
    opacity: 0.5;
  }
`;

export function pinDots(pin: string, hidden = false) {
  return html`<span class="pin-display" aria-hidden="true" ?hidden=${hidden}
    >${"●".repeat(pin.length)}</span
  >`;
}

/** A PIN's dots as filled circles, one per digit, under a line kept one line tall for what went
 * wrong; a non-empty `status` fills the line and draws the dots red. A `countdown` follows the
 * words outside the alert, so a screen reader is not read each second. */
export const pinCirclesStyles = css`
  .pin-line {
    margin: 0;
    padding-block-start: var(--wt-space-3);
    min-block-size: calc(var(--wt-space-3) + 1lh);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
    line-height: 1.25;
    color: var(--wt-color-danger);
    text-align: center;
    text-wrap: balance;
  }

  .pin-dots {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: calc(var(--wt-font-size-md) + var(--wt-space-1));
    min-block-size: calc(var(--wt-font-size-md) + var(--wt-space-2) + var(--wt-space-3));
    padding-block: var(--wt-space-2) var(--wt-space-3);
  }

  .pin-dots span {
    inline-size: var(--wt-font-size-md);
    block-size: var(--wt-font-size-md);
    border: calc(2 * var(--wt-field-line-width)) solid var(--wt-color-text);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-text);
  }

  .pin-dots[data-wrong] span {
    border-color: var(--wt-color-danger);
    background: var(--wt-color-danger);
  }

  /* Sideways, the words, the dots and two key rows fit between a sheet's top and its buttons. */
  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .pin-line {
      padding-block-start: 0;
      min-block-size: 1lh;
    }

    .pin-dots {
      min-block-size: calc(var(--wt-font-size-md) + var(--wt-space-1) + var(--wt-space-2));
      padding-block: var(--wt-space-1) var(--wt-space-2);
    }
  }
`;

export function pinCircles(count: number, status: string, countdown?: string) {
  const seconds =
    countdown === undefined ? "" : html` <span aria-hidden="true">${countdown}</span>`;
  return html`<p class="pin-line">
      ${status === "" ? "" : html`<span role="alert" data-error>${status}</span>`}${seconds}
    </p>
    <div class="pin-dots" aria-hidden="true" ?data-wrong=${status !== ""}>
      ${Array.from({ length: count }, () => html`<span data-pin-dot></span>`)}
    </div>`;
}

/** Shakes `pinCircles`' dots in `root` sideways once, unless motion is reduced; `reducedMotion`
 * overrides the `prefers-reduced-motion` query. Returns the shake, to cancel when the refusal
 * clears. */
export function shakePinCircles(root: ParentNode, reducedMotion?: boolean): Animation | undefined {
  const reduce = reducedMotion ?? window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return undefined;
  return root.querySelector(".pin-dots")?.animate(
    [0, -8, 8, -6, 6, -3, 0].map((x) => ({
      transform: `translateX(${x}px)`,
      easing: "ease-in-out",
    })),
    { duration: 300 },
  );
}
