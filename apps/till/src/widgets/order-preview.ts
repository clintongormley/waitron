import { css, html, nothing, type TemplateResult } from "lit";
import { dishQuantityText, storedExtraLabel } from "./dish-format.js";
import { kitchenExtraLine, kitchenExtraStyles } from "./kitchen-extra.js";
import type { OrderPreviewItem } from "../api/orders-api.js";

export const orderPreviewStyles = css`
  ${kitchenExtraStyles}

  button.summary {
    appearance: none;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    padding: var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
    min-height: var(--wt-tap-min);
  }
  button.summary:hover {
    background: var(--wt-color-surface-lifted);
  }
  button.summary:focus-visible {
    outline: var(--wt-focus-ring);
  }
  .order-preview {
    flex-basis: 100%;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .order-preview ul {
    margin: 0;
    list-style: none;
  }
  .order-preview > ul > li {
    padding-block: var(--wt-space-1);
  }
  .order-preview .dish-extras {
    margin-block-start: var(--wt-space-1);
    font-variant-numeric: tabular-nums;
  }
  .order-preview .preview-note {
    white-space: pre-wrap;
    color: var(--wt-color-text-muted);
  }
  .order-preview .preview-quantity {
    font-variant-numeric: tabular-nums;
  }
`;

type PreviewDish = Omit<OrderPreviewItem, "lineId" | "extras"> & {
  extras: Omit<OrderPreviewItem["extras"][number], "lineId">[];
};
export function orderPreview(items: readonly PreviewDish[]): TemplateResult | typeof nothing {
  if (items.length === 0) return nothing;
  return html`<ul role="list">
    ${items.map(
      (item) =>
        html`<li data-preview-dish>
          <span class="preview-quantity"
            >${dishQuantityText(item.name, item.quantity, item.unitName)}</span
          >
          ${
            item.extras.length === 0
              ? nothing
              : html`<ul class="dish-extras" role="list">
                  ${item.extras.map(
                    (extra) =>
                      html`<li data-preview-extra>
                        ${kitchenExtraLine(storedExtraLabel(extra, item.quantity))}
                      </li>`,
                  )}
                </ul>`
          }
          ${item.note === null || item.note === "" ? nothing : html`<div class="preview-note">${item.note}</div>`}
        </li>`,
    )}
  </ul>`;
}
