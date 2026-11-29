import { css, html, nothing } from "lit";
import type { CancelBelowPaidView } from "../state/cancel-below-paid.js";
import type { RemoveDiscountDetail } from "./bill-discount-row.js";

/** The Cancel item window's statement that the cancel would leave the bill below what was paid,
 * with an outlined Remove for each discount it lists, above the window's foot. */
export function cancelBelowPaid(view: CancelBelowPaidView | null, counter: boolean) {
  if (view === null) return nothing;
  return html`<div class="below-paid">
    <p data-cancel-below-paid>${view.sentence}</p>
    ${view.removals.map(
      (removal) =>
        html`<wt-button
          data-cancel-discount-remove=${removal.discountId}
          variant="secondary"
          aria-label=${removal.name}
          ?loading=${view.removing === removal.discountId}
          ?disabled=${view.removing !== null}
          @click=${(event: Event) =>
            event.currentTarget?.dispatchEvent(
              new CustomEvent<RemoveDiscountDetail>("remove-discount", {
                detail: { discountId: removal.discountId, removed: removal.removed, counter },
                bubbles: true,
                composed: true,
              }),
            )}
          >${removal.label}</wt-button
        >`,
    )}
  </div>`;
}

export const cancelBelowPaidStyles = css`
  .below-paid {
    display: grid;
    gap: var(--wt-space-2);
    --below-paid-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
  }
  .below-paid p {
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
  }
  .below-paid wt-button {
    --wt-tap-min: var(--below-paid-action-height);
  }
`;
