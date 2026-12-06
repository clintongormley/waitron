import {
  css,
  html,
  nothing,
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
} from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";

/** Measured against the screen's own width, not the window's: the same number as the dashboard's
 * narrow width, `DRAWER_BREAKPOINT` in `dashboard-app.ts`. */
const PHONE_WIDTH_REM = 48;

/** Whether its host, the screen itself, is 48 rem wide or less. While it is, the host carries
 * `phone-rows`, which `phoneRowStyles` reads, and its list draws one `phoneRow` per row. */
export class PhoneRows implements ReactiveController {
  narrow = false;
  readonly #host: ReactiveControllerHost & HTMLElement;
  // A frame later, never inside the observer's callback: the rows' new heights would re-trigger it.
  readonly #resize = new ResizeObserver(() => {
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#measure());
  });
  #frame = 0;

  constructor(host: ReactiveControllerHost & HTMLElement) {
    this.#host = host;
    host.addController(this);
  }

  hostConnected(): void {
    this.#resize.observe(this.#host);
    // Now, so the first frame after it is placed is already drawn for its width.
    this.#measure();
  }

  hostDisconnected(): void {
    this.#resize.disconnect();
    cancelAnimationFrame(this.#frame);
  }

  #measure(): void {
    const width = this.#host.getBoundingClientRect().width;
    if (width === 0) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const narrow = width <= PHONE_WIDTH_REM * rem;
    if (narrow === this.narrow) return;
    this.narrow = narrow;
    this.#host.toggleAttribute("phone-rows", narrow);
    this.#host.requestUpdate();
  }
}

/** For a host whose `wt-data-table` draws `phoneRow` cells, with `wrap-to-fit` while narrow so a
 * long word wraps rather than widening the table. Include `phone-row-cell` in `rowCellParts` so
 * only the summary takes horizontal padding and the menu fits its button. */
export const phoneRowStyles = css`
  :host([phone-rows]) wt-data-table[wrap-to-fit] {
    --wt-table-cell-padding-inline: var(--wt-space-4);
  }
  :host([phone-rows]) wt-data-table[wrap-to-fit]::part(table-head):not(:focus-within) {
    ${visuallyHiddenStyles}
  }
  :host([phone-rows]) wt-data-table[wrap-to-fit]::part(phone-row-cell) {
    padding-inline: 0;
  }
  :host([phone-rows]) wt-data-table[wrap-to-fit]::part(phone-row-cell)::before {
    border-inline-start: 0;
  }
  :host([phone-rows]) wt-data-table[wrap-to-fit]::part(phone-row-top),
  :host([phone-rows]) wt-data-table[wrap-to-fit]::part(phone-row-detail) {
    padding-inline: var(--wt-space-4);
  }
  wt-data-table::part(phone-row-top) {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--wt-space-3);
  }
  wt-data-table::part(phone-row-title) {
    overflow-wrap: anywhere;
    font-weight: var(--wt-font-weight-bold);
  }
  wt-data-table::part(phone-row-end) {
    white-space: nowrap;
  }
  wt-data-table::part(phone-row-detail) {
    display: block;
    margin-top: var(--wt-space-1);
    overflow-wrap: anywhere;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
`;

type Content = string | TemplateResult | readonly TemplateResult[] | typeof nothing;

/** One row of a list on a phone: `title` bold on the left, `end` on the right, `detail` under them. */
export function phoneRow({
  title,
  end,
  detail,
}: {
  title: Content;
  end: Content;
  detail: Content;
}): TemplateResult {
  return html`<span part="phone-row-top"
      ><span part="phone-row-title">${title}</span><span part="phone-row-end">${end}</span></span
    ><span part="phone-row-detail">${detail}</span>`;
}
