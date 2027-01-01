import { css, html, nothing } from "lit";
import { t } from "../i18n/t.js";

export const productsAddActionStyles = css`
  wt-button.add-action:not([disabled]) {
    --wt-action-background: var(--wt-color-palette-teal);
    --wt-action-text: var(--wt-color-on-palette-teal);
    --wt-action-hover: var(--wt-color-palette-teal);
  }
`;

export function productsAddAction(ready: boolean, add: () => void) {
  return html`<wt-button
    class="add-action"
    data-test="add-product"
    variant="primary"
    .disabled=${!ready}
    @click=${ready ? add : nothing}
    >${t("products.add_product")}</wt-button
  >`;
}
