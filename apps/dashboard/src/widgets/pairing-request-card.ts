import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import { fill, t } from "../i18n/t.js";
import { relativeTime } from "./relative-time.js";

export const pairingRequestStyles = css`
  .pairing-requests {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--wt-space-3);
  }
  .pairing-request {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .pairing-request-details {
    flex: 1 1 var(--wt-pairing-request-details-basis);
    min-inline-size: 0;
    overflow-wrap: anywhere;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .pairing-request-name {
    display: block;
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  .pairing-request-actions {
    min-inline-size: 0;
    margin-inline-start: auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: var(--wt-space-2);
    overflow-wrap: anywhere;
  }
`;

export function pairingRequestCard({
  rowTestId,
  name,
  nameTestId,
  at,
  timeTestId,
  now,
  details,
  actions,
}: {
  rowTestId?: string;
  name: string;
  nameTestId: string;
  at: string;
  timeTestId: string;
  now?: () => Date;
  details: TemplateResult | typeof nothing;
  actions: TemplateResult;
}): TemplateResult {
  return html`<li data-test=${rowTestId ?? nothing}>
    <wt-card>
      <div class="pairing-request">
        <div class="pairing-request-details">
          <span class="pairing-request-name" data-test=${nameTestId}>${name}</span>
          <div data-test=${timeTestId}>
            ${relativeTime(t("printers.join_asked"), at, {
              now,
              recentLabel: t("printers.join_a_few_seconds_ago"),
            })}
          </div>
          ${details}
        </div>
        <div class="pairing-request-actions">${actions}</div>
      </div>
    </wt-card>
  </li>`;
}

export function pairingRequestButtons({
  requestId,
  name,
  pairTestId,
  onDeny,
  onPair,
  confirmDeny = false,
  denyDisabled = false,
  denying = false,
  pairDisabled = false,
  primaryPair = true,
}: {
  requestId: string;
  name: string;
  pairTestId: string;
  onDeny: () => void;
  onPair: () => void;
  confirmDeny?: boolean;
  denyDisabled?: boolean;
  denying?: boolean;
  pairDisabled?: boolean;
  primaryPair?: boolean;
}): TemplateResult {
  const deny = t(confirmDeny ? "printers.join_deny_confirm" : "printers.join_deny");
  return html`<wt-button
      variant=${confirmDeny ? "danger" : "secondary"}
      data-test=${`join-deny-${requestId}`}
      data-armed=${confirmDeny ? "true" : nothing}
      aria-label=${`${deny} ${name}`}
      ?disabled=${denyDisabled}
      ?loading=${denying}
      @click=${onDeny}
      >${deny}</wt-button
    >
    <wt-button
      variant=${primaryPair ? "primary" : "secondary"}
      data-test=${pairTestId}
      aria-label=${fill("devices.pair_title", { name })}
      ?disabled=${pairDisabled}
      @click=${onPair}
      >${t("devices.pair")}</wt-button
    >`;
}
