import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { requestCard } from "@waitron/ui/src/request-card.js";
export { pairingRequestStyles } from "@waitron/ui/src/request-card.js";
import { fill, t } from "../i18n/t.js";
import { relativeTime } from "./relative-time.js";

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
  return requestCard({
    rowTestId,
    name,
    nameTestId,
    actions,
    details: html`<div data-test=${timeTestId}>
        ${relativeTime(t("printers.join_asked"), at, {
          now,
          recentLabel: t("printers.join_a_few_seconds_ago"),
        })}
      </div>
      ${details} `,
  });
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
