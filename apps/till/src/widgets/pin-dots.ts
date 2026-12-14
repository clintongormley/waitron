import { css, html, nothing, unsafeCSS, type TemplateResult, type LitElement } from "lit";
import { t } from "../i18n/t.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";

export const pinCirclesStyles = css`
  .pad-wrap[inert] {
    opacity: 0.5;
  }
  .pin-line [role="status"] {
    color: var(--wt-color-text-muted);
    font-weight: normal;
  }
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

  .pin-dots .form-message {
    line-height: var(--wt-font-size-md);
    margin: 0;
    text-align: center;
  }
  .pin-dots [data-pin-dot] {
    inline-size: var(--wt-font-size-md);
    block-size: var(--wt-font-size-md);
    border: calc(2 * var(--wt-field-line-width)) solid var(--wt-color-text);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-text);
  }

  .pin-dots[data-wrong] [data-pin-dot] {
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

interface PinLine {
  prompt?: string | TemplateResult;
  line?: string;
  countdown?: number;
}

export function pinCountdown(countdown: number) {
  return countdown > 0
    ? html` <span aria-hidden="true"
        >${t("login.throttled").replace("{n}", String(countdown))}</span
      >`
    : nothing;
}

export function pinLine({ prompt = "", line = "", countdown = 0 }: PinLine) {
  return html`<p class="pin-line">
    <span role="status">${line ? "" : prompt}</span
    >${line ? html`<span role="alert" data-error>${line}</span>` : nothing}${pinCountdown(countdown)}
  </p>`;
}

export function pinCircles({
  typed,
  sent = 0,
  mismatch,
  ...message
}: PinLine & { typed: number; sent?: number; mismatch?: unknown }) {
  const count = message.line && !typed ? sent : typed;
  return html`${pinLine(message)}
    <div class="pin-dots" ?data-wrong=${Boolean(message.line)}>
      ${mismatch ?? Array.from({ length: count }, () => html`<span aria-hidden="true" data-pin-dot></span>`)}
    </div>`;
}

export class PinShake {
  readonly #host: LitElement & { reducedMotion?: boolean };
  #animation?: Animation;
  #pending = false;
  constructor(host: LitElement & { reducedMotion?: boolean }) {
    this.#host = host;
    host.addController(this);
  }
  shake(): void {
    this.#pending = true;
    this.#host.requestUpdate();
  }
  hostUpdated(): void {
    if (!this.#host.renderRoot.querySelector(".pin-dots[data-wrong]")) this.#animation?.cancel();
    else if (this.#pending)
      this.#animation = shakePinCircles(this.#host.renderRoot, this.#host.reducedMotion);
    this.#pending = false;
  }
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
