import { html, nothing, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { DeferredOffer } from "../state/deferred-close.js";

export function deferredButton(
  offer: DeferredOffer,
  way: string,
  busy: boolean,
  press: () => void,
): TemplateResult | typeof nothing {
  if (way !== "whole" || offer.state === "hidden") return nothing;
  const reason = offer.state === "off" ? t(offer.reason) : null;
  return html`<div class="deferred">
    <wt-button
      variant="secondary"
      data-pay-deferred
      aria-description=${reason ?? nothing}
      .disabled=${busy || reason !== null}
      @click=${() => {
        if (reason === null) press();
      }}
    >
      ${t("deferred_close.title")}
    </wt-button>
    ${reason === null ? nothing : html`<p data-pay-deferred-reason>${reason}</p>`}
  </div>`;
}
