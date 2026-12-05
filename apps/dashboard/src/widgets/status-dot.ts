import { css, html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-spinner.js";

export type StatusDotTone =
  "success" | "warning" | "danger" | "primary" | "muted" | "hollow" | "busy";

/** Styles for `statusDot`; the host's shadow root must adopt them. */
export const statusDotStyles = css`
  .status-dot {
    flex: none;
    vertical-align: middle;
    margin-inline-end: var(--wt-space-2);
  }
  /* The spinner keeps its own inline-flex display, which sizes its ring. */
  span.status-dot {
    display: inline-block;
    box-sizing: border-box;
    inline-size: var(--wt-space-2);
    block-size: var(--wt-space-2);
    border-radius: var(--wt-radius-full);
    background: var(--status-dot-colour);
  }
  [data-tone="success"] {
    --status-dot-colour: var(--wt-color-success);
  }
  [data-tone="warning"] {
    --status-dot-colour: var(--wt-color-warning);
  }
  [data-tone="danger"] {
    --status-dot-colour: var(--wt-color-danger);
  }
  [data-tone="primary"] {
    --status-dot-colour: var(--wt-color-primary);
  }
  [data-tone="muted"] {
    --status-dot-colour: var(--wt-color-text-muted);
  }
  span[data-tone="hollow"] {
    background: none;
    border: calc(var(--wt-space-1) / 2) solid var(--wt-color-text-muted);
  }
`;

/** A small round dot beside a status word, which carries the meaning: the dot is hidden from
 * assistive technology. `busy` draws the small spinner in its place. */
export function statusDot(tone: StatusDotTone): TemplateResult {
  return tone === "busy"
    ? html`<wt-spinner class="status-dot" data-tone="busy" decorative size="sm"></wt-spinner>`
    : html`<span class="status-dot" data-tone=${tone} aria-hidden="true"></span>`;
}
