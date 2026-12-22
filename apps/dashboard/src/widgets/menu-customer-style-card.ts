import { prepareMenuAppearance } from "@waitron/customer-menu/appearance";
import type { CustomerMenuStyle } from "@waitron/shared";
import { pressLinkOnSpace } from "@waitron/ui";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { css, html, nothing } from "lit";
import { t } from "../i18n/t.js";
import { openHere } from "../navigation.js";

export const customerStyleCardStyles = css`
  .style-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .style-label {
    display: block;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .style-name,
  .swatches {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .swatches span {
    inline-size: var(--wt-space-4);
    block-size: var(--wt-space-4);
    border-radius: var(--wt-radius-full);
    border: 1px solid var(--wt-color-border);
  }
`;

/** Only the card goes: the style window and its message still show over Preview. */
export const phonePrintPreviewStyleCard = css`
  .customer-menu-editor[data-print][data-view="preview"] dashboard-menu-customer-style-dialog {
    display: contents;
  }
  .customer-menu-editor[data-print][data-view="preview"]
    dashboard-menu-customer-style-dialog::part(style-card) {
    display: none;
  }
`;

export function styleSwatches(tokens: Readonly<Record<string, string>>) {
  const swatches = [
    tokens["--wt-color-bg"],
    tokens["--wt-menu-heading-color"] ?? tokens["--wt-color-primary-text"],
    tokens["--wt-color-text"],
  ];
  return html`<span class="swatches" aria-hidden="true">
    ${swatches.map((color) => html`<span style=${`background-color: ${color}`}></span>`)}
  </span>`;
}

/** The Customer menu tab's current style, with Change… beside it. */
export function renderCustomerStyleCard(
  style: CustomerMenuStyle | undefined,
  change: { href: string; disabled: boolean; open: () => void },
) {
  const tokens =
    prepareMenuAppearance(WAITRON_DEFAULTS, style?.appearance)?.tokens ?? WAITRON_DEFAULTS.light;
  return html`<div class="style-card" part="style-card">
    <div>
      <span class="style-label">${t("customer_menu.style.open")}</span>
      ${
        style
          ? html`<div class="style-name">
              <strong>${style.name}</strong>${styleSwatches(tokens)}
            </div>`
          : nothing
      }
    </div>
    <wt-button
      variant="secondary"
      href=${change.href}
      data-own-click
      ?disabled=${change.disabled}
      @click=${openHere(change.open)}
      @keydown=${pressLinkOnSpace}
      >${t("customer_menu.style.change")}</wt-button
    >
  </div>`;
}
