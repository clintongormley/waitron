import { css, html, nothing, type TemplateResult } from "lit";
import "./components/wt-icon.js";

/** Only the drawing: the control around it carries the name and the checked state. */
export function tickBox(state: boolean | "mixed", className = ""): TemplateResult {
  return html`<span
    class="tick-box ${className}"
    aria-hidden="true"
    ?data-ticked=${Boolean(state)}
    ?data-mixed=${state === "mixed"}
    >${state === true ? html`<wt-icon name="check"></wt-icon>` : nothing}</span
  >`;
}

export const tickBoxStyles = css`
  .tick-box {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: var(--wt-space-5);
    height: var(--wt-space-5);
    border: var(--wt-field-line-width-active) solid var(--wt-color-text-muted);
    border-radius: calc(var(--wt-radius-sm) * 1.5);
    background: transparent;
  }
  .tick-box[data-ticked] {
    border-color: var(--wt-color-primary);
    background: var(--wt-color-primary);
  }
  .tick-box wt-icon {
    width: min(var(--wt-font-size-md), var(--wt-space-4));
    height: min(var(--wt-font-size-md), var(--wt-space-4));
    color: var(--wt-color-on-primary);
  }
  .tick-box[data-mixed]::before {
    content: "";
    inline-size: var(--wt-space-3);
    block-size: var(--wt-field-line-width-active);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-on-primary);
  }
  @media (forced-colors: active) {
    .tick-box[data-mixed]::before {
      background: CanvasText;
    }
  }
`;
