import { css, html, type TemplateResult } from "lit";
import { navigationGuardFor } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import { t } from "../i18n/t.js";
import { CARD_PROVIDERS_FROM_READERS_PATH } from "./modules-screen.js";

/** Through the app's guard, so a page with unsaved changes can still stop the move. */
export function openCardProviders(): void {
  const guard = navigationGuardFor(window);
  if (guard) void guard.write(CARD_PROVIDERS_FROM_READERS_PATH);
  else location.assign(CARD_PROVIDERS_FROM_READERS_PATH);
}

export function connectProviderButton(variant: "primary" | "secondary"): TemplateResult {
  return html`<wt-button data-test="connect-provider" variant=${variant} @click=${openCardProviders}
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
    <h2 id="card-provider-needed-title">${t("payments.connect_provider_title")}</h2>
    <p>${t("payments.connect_provider_body")}</p>
    ${connectProviderButton("primary")}
  </wt-card>`;
}

export const cardProviderNeededStyles = css`
  .card-provider-needed {
    max-inline-size: 720px;
  }
  .card-provider-needed h2 {
    margin-block: 0 var(--wt-space-2);
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }
  .card-provider-needed p {
    margin-block: 0 var(--wt-space-4);
  }
`;
