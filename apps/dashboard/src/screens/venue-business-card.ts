import { css, html, nothing, type TemplateResult } from "lit";
import { countryNameFor } from "@waitron/country-packs";
import { formatIban } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import type { VenueDetailsModel } from "../api/venue-api.js";
import { guideHref } from "../help-guide.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export const businessCardStyles = css`
  #business-card > header {
    justify-content: start;
    margin-block-end: 0;
  }
  .business-rows {
    margin: var(--wt-space-3) 0 0;
  }
  .business-rows > div {
    display: grid;
    grid-template-columns: var(--wt-settings-label-width) minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--wt-space-1) var(--wt-space-4);
    min-block-size: calc(var(--wt-tap-min) + 2 * var(--wt-space-2));
    padding-block: var(--wt-space-2);
    border-block-start: 1px solid var(--wt-color-border);
  }
  .business-rows dt,
  .business-unset {
    color: var(--wt-color-text-muted);
  }
  .business-rows dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  @media (max-width: 48rem) {
    .business-rows > div {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .business-rows dt,
    .business-rows dd:first-of-type {
      grid-column: 1;
    }
    .business-rows dd.business-action {
      grid-area: 1 / 2 / span 2;
    }
  }
`;

interface BusinessActions {
  taxDetails?: () => void;
  taxId?: () => void;
  legalName(): void;
  registeredAddress(): void;
  bankAccount(): void;
}

function changeButton(
  dataTest: string,
  label: StringKey,
  change: (() => void) | undefined,
): TemplateResult | typeof nothing {
  return change
    ? html`<dd class="business-action">
        <wt-button data-test=${dataTest} aria-label=${t(label)} @click=${change}
          >${t("action.change")}</wt-button
        >
      </dd>`
    : nothing;
}

export function businessCard(
  model: VenueDetailsModel,
  actions?: BusinessActions,
  combined = false,
): TemplateResult {
  const { issuer, taxpayerDomicile, bankAccount } = model;
  const unset = html`<span class="business-unset">${t("venue_details.unset")}</span>`;
  return html`<section
    id="business-card"
    class="settings-card"
    aria-labelledby="business-title"
    data-test="issuer"
  >
    <header>
      <h2 id="business-title">${t("venue_settings.card.business")}</h2>
      <wt-help-tooltip
        mode="help-mode"
        aria-label=${fill("help.badge_label", { part: t("venue_settings.card.business") })}
        guide-href=${guideHref("venue.business-details")}
        guide-label=${t("venue_details.business_guide")}
        >${t("venue_details.business_help")}</wt-help-tooltip
      >
    </header>
    <dl class="business-rows">
      ${
        combined
          ? html`<div>
              <dt>${t("venue_details.tax_details")}</dt>
              <dd>
                <span data-test="saved-legalName">${issuer.legalName}</span><br />
                <span data-test="saved-taxId">${issuer.taxId}</span>
              </dd>
              ${changeButton("change-tax-details", "venue_details.change_tax_details", actions?.taxDetails)}
            </div>`
          : html`<div>
                <dt>${t("venue_details.legal_name")}</dt>
                <dd data-test="saved-legalName">${issuer.legalName}</dd>
                ${changeButton("change-legal-name", "venue_details.change_legal_name", actions?.legalName)}
              </div>
              <div>
                <dt>${t("venue_details.tax_id")}</dt>
                <dd data-test="saved-taxId">${issuer.taxId}</dd>
                ${changeButton("change-tax-id", "venue_details.change_tax_id", actions?.taxId)}
              </div>`
      }
      <div>
        <dt>${t("venue_details.country")}</dt>
        <dd data-test="saved-country">${countryNameFor(issuer.country, currentLocale())}</dd>
      </div>
      <div>
        <dt>${t("venue_details.taxpayer_domicile")}</dt>
        <dd data-test="saved-taxpayerDomicile">${taxpayerDomicile ?? unset}</dd>
        ${changeButton("change-taxpayer-domicile", "venue_details.change_taxpayer_domicile", actions?.registeredAddress)}
      </div>
      <div>
        <dt>${t("venue_details.bank_account")}</dt>
        <dd data-test="saved-bankAccount">
          ${
            bankAccount
              ? html`<div>${formatIban(bankAccount.iban)}</div>
                  ${bankAccount.bankName ? html`<div>${bankAccount.bankName}</div>` : nothing}`
              : unset
          }
        </dd>
        ${changeButton("change-bank-account", "venue_details.change_bank_account", actions?.bankAccount)}
      </div>
    </dl>
  </section>`;
}
