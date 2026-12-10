import { css, html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import { t } from "../i18n/t.js";
import { CARD_PROVIDERS_FROM_READERS_PATH } from "./modules-screen.js";

export function connectProviderButton(variant: "primary" | "secondary"): TemplateResult {
  return html`<wt-button
    data-test="connect-provider"
    variant=${variant}
    href=${CARD_PROVIDERS_FROM_READERS_PATH}
    >${t("payments.connect_provider")}</wt-button
  >`;
}

export function cardProviderNeeded(): TemplateResult {
  return html`<wt-card
    class="card-provider-needed"
    data-test="card-provider-needed"
    role="region"
    aria-labelledby="card-provider-needed-title"
  >
    <h2 slot="header" id="card-provider-needed-title">${t("payments.connect_provider_title")}</h2>
    <p>${t("payments.connect_provider_body")}</p>
    ${connectProviderButton("primary")}
  </wt-card>`;
}

export const cardProviderNeededStyles = css`
  .list-refusal:not([slot]) {
    --wt-floating-refusal-position: relative;
  }
  .card-provider-needed {
    max-inline-size: 720px;
  }
  .card-provider-needed h2 {
    margin-block-start: 0;
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-lg);
  }
  .card-provider-needed p {
    margin-block: 0 var(--wt-space-4);
  }
`;
