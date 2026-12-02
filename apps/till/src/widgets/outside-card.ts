import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { t } from "../i18n/t.js";

export const outsideCardStyles = css`
  .outside-card {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }
`;

export function outsideCardValues(
  value: OutsideCardDetails,
  sumUpConnected?: boolean,
): OutsideCardDetails {
  const provider =
    sumUpConnected === false
      ? "other"
      : (value.externalProvider ?? (sumUpConnected ? "connected_account" : undefined));
  return {
    ...(provider === undefined ? {} : { externalProvider: provider }),
    ...(value.externalMachine?.trim() ? { externalMachine: value.externalMachine.trim() } : {}),
  };
}

export function outsideCardFields(
  value: OutsideCardDetails,
  change: (value: OutsideCardDetails) => void,
  sumUpConnected: boolean,
  disabled = false,
) {
  return html`<div class="outside-card">
    ${
      sumUpConnected
        ? html`<wt-segmented-control
            name="external-provider"
            equal-width
            .label=${t("tender.outside_source")}
            .options=${[
              { value: "connected_account", label: t("tender.outside_sumup") },
              { value: "other", label: t("tender.outside_other") },
            ]}
            .value=${outsideCardValues(value, sumUpConnected).externalProvider ?? ""}
            .disabled=${disabled}
            @wt-change=${(
              event: CustomEvent<{ value: OutsideCardDetails["externalProvider"] }>,
            ) => {
              event.stopPropagation();
              change({ ...value, externalProvider: event.detail.value });
            }}
          ></wt-segmented-control>`
        : nothing
    }
    <wt-input
      name="externalMachine"
      .label=${t("tender.outside_machine")}
      .value=${value.externalMachine ?? ""}
      .disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        change({ ...value, externalMachine: event.detail.value });
      }}
    ></wt-input>
  </div>`;
}

export function outsideCardSummary(value: OutsideCardDetails) {
  const parts = [
    ...(value.externalProvider === undefined
      ? []
      : [
          t(
            value.externalProvider === "connected_account"
              ? "tender.outside_sumup"
              : "tender.outside_other",
          ),
        ]),
    ...(value.externalMachine ? [value.externalMachine] : []),
  ];
  return parts.length === 0 ? nothing : html`<p data-outside-card-details>${parts.join(" · ")}</p>`;
}
