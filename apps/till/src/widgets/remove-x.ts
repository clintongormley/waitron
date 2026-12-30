import { css, html, nothing } from "lit";

/** For every surface that draws {@link removeX}: its focus ring is drawn inside it, since its tap
 * area can end at the screen's edge. */
export const removeXStyles = css`
  .remove::part(button):focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  /* The spinner takes the ×'s place, so the column stays as wide. */
  .remove[loading] {
    --wt-button-padding-inline: 0;
  }
  .remove[loading] > span {
    display: none;
  }
`;

/** The × at the right edge of an order's row: a dish's, an extra's and a discount's. `name` is what a
 * screen reader says. */
export function removeX(
  name: string,
  onPress: () => void,
  given: {
    disabled?: boolean;
    loading?: boolean;
    discount?: string;
    putBack?: string;
    removeExtra?: string;
    cancelLine?: string;
    cancelExtra?: string;
    cancelDish?: string;
  } = {},
) {
  return html`<wt-button
    class="remove"
    ?disabled=${given.disabled}
    ?loading=${given.loading}
    variant="ghost"
    size="md"
    data-discount-remove=${given.discount ?? nothing}
    data-put-back=${given.putBack ?? nothing}
    data-remove-extra=${given.removeExtra ?? nothing}
    data-cancel-line=${given.cancelLine ?? nothing}
    data-cancel-extra=${given.cancelExtra ?? nothing}
    data-cancel-dish=${given.cancelDish ?? nothing}
    aria-label=${name}
    @click=${onPress}
  >
    <span aria-hidden="true">×</span>
  </wt-button>`;
}
