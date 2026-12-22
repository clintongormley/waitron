import { prepareMenuAppearance } from "@waitron/customer-menu/appearance";
import type { CustomerMenuStyle } from "@waitron/shared";
import { cardFrameStyles, ListRefusalActions, pressLinkOnSpace } from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { css, html, nothing } from "lit";
import { t } from "../i18n/t.js";
import { openHere } from "../navigation.js";

/** The card and the message are items of the tab's toolbar; the windows take no place in it. */
export const customerStyleCardStyles = css`
  :host {
    display: contents;
  }
  wt-modal,
  wt-delete-dialog {
    position: absolute;
  }
  .style-gone {
    --wt-floating-refusal-position: static;
    flex: 1 0 100%;
  }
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

/** Preview hides only the card: the style window and its message still show. */
export const phonePrintStyleCard = css`
  .customer-menu-editor[data-print] dashboard-menu-customer-style-dialog::part(style-card) {
    margin-block-start: var(--wt-space-4);
    ${cardFrameStyles}
  }
  .customer-menu-editor[data-print] dashboard-menu-customer-style-dialog::part(style-gone) {
    margin-block-start: var(--wt-space-3);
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

/** Says the address's style has gone. Close goes to Change…, or to the page's heading without it. */
export function renderCustomerStyleGone(clear: () => void) {
  return html`<wt-banner
    class="style-gone"
    part="style-gone"
    variant="floating-dismissible"
    tone="error"
    .message=${t("customer_menu.style.unavailable")}
    .closeLabel=${t("action.close")}
    @wt-close=${(event: Event) => {
      const root = (event.currentTarget as Element).getRootNode() as ShadowRoot;
      const change = root.querySelector<HTMLElement>(".style-card wt-button:not([disabled])");
      const page = root.host.getRootNode() as ParentNode;
      const target = change?.checkVisibility() ? change : page.querySelector("h1");
      ListRefusalActions.closeAndFocus(event, clear, target);
    }}
  ></wt-banner>`;
}
