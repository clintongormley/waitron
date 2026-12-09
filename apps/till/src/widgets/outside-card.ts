import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { TillOtherCardMachine } from "../api/device-session-api.js";
import type { OutsideCardDetails, Tender } from "../api/payments-api.js";
import type { CardEntry } from "../state/bill-payment.js";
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

/** The name setup gives the listed machine a card names by id only. */
export function listedMachineName(
  card: Tender | CardEntry | undefined,
  machines: readonly TillOtherCardMachine[],
): string | undefined {
  const id =
    card !== undefined && "otherCardMachineId" in card ? card.otherCardMachineId : undefined;
  return id === undefined ? undefined : machines.find((machine) => machine.id === id)?.name;
}

/** {@link outsideCardSummary}, naming the listed machine the card was taken on as `machineName`. */
export function listedCardSummary(card: OutsideCardDetails, machineName: string | undefined) {
  return outsideCardSummary(
    machineName === undefined ? card : { ...card, externalMachine: machineName },
  );
}
