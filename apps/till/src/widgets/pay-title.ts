import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-lozenge.js";
import { venueModeLabel } from "../state/venue-mode.js";
import { modeBadge } from "./floor-clock-controls.js";

export const payTitleStyles = css`
  .pay-title {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    column-gap: var(--wt-space-2);
    max-inline-size: 100%;
  }
`;

/** Beside the heading of Cash and Other card machine: a payment that looks real, on a venue that is
 * a demo or in preparation, says so. A child of the screen's `wt-top-bar`; nothing on a live venue. */
export function payTitle(title: string): TemplateResult | typeof nothing {
  const mode = venueModeLabel();
  return mode === ""
    ? nothing
    : html`<span class="pay-title" slot="title"><span>${title}</span> ${modeBadge(mode)}</span>`;
}
