import { css, html, nothing, type TemplateResult } from "lit";
import { EMPTY_REQUIRED, type FormFeedback, submitOnEnter } from "@waitron/ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import type { TillOtherCardMachine } from "../api/device-session-api.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import { lastOtherCardMachine } from "../state/local-storage.js";
import { outsideCardValues } from "./outside-card.js";
import { payNotice, payRefusal, type PayNotice } from "./pay-equipment.js";
import { payTitle, payTitleStyles } from "./pay-title.js";
import { quietPay } from "./quiet-pay.js";
import { footLine } from "./recovery-refusal.js";
import { mainLast } from "./sideways-foot.js";
import { ignoreEarlyPress } from "./reason-steps.js";

/** The machine Other card machine opens on: the venue's only one, or the one this device last
 * recorded a card on. */
export function openingMachine(
  machines: readonly TillOtherCardMachine[],
  venue: string | undefined,
): string | undefined {
  return machines.length === 1 ? machines[0]!.id : lastOtherCardMachine(venue);
}

/** What Other card machine records, or undefined while a listed machine is not chosen. With none
 * listed, it records where the card's money went instead. */
export function otherCardEntry(
  machines: readonly TillOtherCardMachine[],
  machineId: string | undefined,
  reference: string,
  sumUpConnected: boolean,
): ({ externalRef?: string; otherCardMachineId?: string } & OutsideCardDetails) | undefined {
  const configured = machines.length > 0;
  if (configured && !machines.some((machine) => machine.id === machineId)) return;
  const ref = reference.trim();
  return {
    ...(ref === "" ? {} : { externalRef: ref }),
    ...(configured ? { otherCardMachineId: machineId } : outsideCardValues({}, sumUpConnected)),
  };
}

export const otherCardPayStyles = css`
  ${payTitleStyles}

  .other-card-loading,
  .other-card-steps,
  .other-card-fields {
    max-inline-size: var(--wt-form-max-width);
    margin-inline: auto;
  }

  .other-card-loading,
  .other-card-steps {
    margin-block: 0 var(--wt-space-4);
  }

  .other-card-steps {
    padding: var(--wt-space-3) var(--wt-space-4) var(--wt-space-3) var(--wt-space-6);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface-lifted);
    font-size: var(--wt-font-size-md);
    line-height: 1.5;
  }

  .other-card-fields {
    display: grid;
    gap: var(--wt-space-3);
    padding-inline: var(--wt-space-1);
    --other-card-machine-height: calc(var(--wt-tap-min) + var(--wt-space-1));
  }

  .other-card-fields wt-combobox {
    --wt-field-height: var(--other-card-machine-height);
  }

  .other-card-fields wt-combobox::part(value) {
    font-size: var(--wt-text-control-font-size);
    font-weight: var(--wt-font-weight-bold);
  }

  .other-card-fields wt-combobox::part(selected-option) {
    background: var(--wt-color-surface-lifted);
  }

  .other-card-reference,
  .other-card-machine {
    display: grid;
    gap: var(--wt-space-1);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .other-card-machine-value {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    min-block-size: var(--other-card-machine-height);
    padding-inline: var(--wt-space-3);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }

  .other-card-machine-value strong {
    color: var(--wt-color-text);
    font-size: var(--wt-text-control-font-size);
    overflow-wrap: anywhere;
  }

  .other-card-reference wt-input {
    --wt-color-bg: var(--wt-color-surface);
  }

  .other-card-actions[layout="row"]::part(footer) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

export function otherCardPay(view: {
  billName: string;
  amount: string;
  loading?: TemplateResult;
  breakdown: string;
  machines: readonly TillOtherCardMachine[];
  machineId: string | undefined;
  sumUpConnected: boolean;
  reference: string;
  refused: boolean;
  feedback: string;
  recovery: TemplateResult | typeof nothing;
  notice: PayNotice | null;
  capture?: TemplateResult | typeof nothing;
  busy: boolean;
  ready: boolean;
  missingMachine: boolean;
  checks: FormFeedback;
  row: boolean;
  back: () => void;
  decline: () => void;
  record: () => void;
  choose: (id: string) => void;
  type: (reference: string) => void;
}) {
  const { machines, machineId, amount, busy, checks, missingMachine } = view;
  const recording = busy || checks.attempted;
  const missing = missingMachine && !checks.shows("machine");
  const ready = view.ready && !missing && !(view.refused && missingMachine);
  // If the selected machine disappears, staff must choose before recording against another one.
  const single = machines.length === 1 && machines[0]?.id === machineId ? machines[0] : undefined;
  const fieldError = view.refused ? t("other_card.removed") : missing ? EMPTY_REQUIRED : "";
  const destination = (machine: TillOtherCardMachine) =>
    machine.paysInto === "connected_account" && view.sumUpConnected
      ? "SumUp"
      : t("other_card.bank");
  return quietPay({
    title: t("bill_pay.method_other_terminal"),
    titleWithBadge: payTitle(t("bill_pay.method_other_terminal")),
    subtitle: view.billName,
    back: t("action.pay"),
    wrapBack: false,
    close: view.back,
    amount: amount || undefined,
    amountLabel: recording || !view.ready ? "" : t("other_card.amount"),
    breakdown:
      view.breakdown === "" ? nothing : html`<span slot="breakdown">${view.breakdown}</span>`,
    body: html`${
        amount === ""
          ? view.feedback === ""
            ? html`<div class="other-card-loading">${view.loading}</div>`
            : nothing
          : recording || !view.ready
            ? nothing
            : html`<ol class="other-card-steps">
                <li>${fill(t("other_card.type_amount"), { amount })}</li>
                <li>${t("other_card.wait")}</li>
                <li>${t("other_card.tap")}</li>
              </ol>`
      }
      <div class="other-card-fields">
        ${
          single
            ? html`<div class="other-card-machine">
                <span>${t("other_card.machine")}</span>
                <div class="other-card-machine-value">
                  <strong>${single.name}</strong>
                  <span>${destination(single)}</span>
                </div>
              </div>`
            : machines.length > 0
              ? html`<wt-combobox
                  name="otherCardMachineId"
                  variant="boxed"
                  label-above
                  open-below
                  reserve-popup-space
                  search="auto"
                  required
                  .label=${t("other_card.machine")}
                  .value=${machineId ?? ""}
                  .error=${fieldError}
                  .disabled=${busy}
                  .options=${machines.map((machine) => ({
                    value: machine.id,
                    label: machine.name,
                    trailing: destination(machine),
                  }))}
                  @wt-change=${(event: CustomEvent<{ value: string }>) => view.choose(event.detail.value)}
                ></wt-combobox>`
              : nothing
        }
        <label
          class="other-card-reference"
          @click=${(event: MouseEvent) =>
            (event.currentTarget as HTMLElement).querySelector("wt-input")?.focus()}
        >
          <span aria-hidden="true">${t("tender.card_ref")}</span>
          <wt-input
            name="externalRef"
            autocomplete="off"
            variant="outlined"
            .label=${t("tender.card_ref")}
            .placeholder=${t("other_card.slip")}
            .value=${view.reference}
            .disabled=${busy}
            @wt-change=${(event: CustomEvent<{ value: string }>) => view.type(event.detail.value)}
            @keydown=${(event: KeyboardEvent) =>
              submitOnEnter(
                event,
                (
                  (event.currentTarget as Node).getRootNode() as ParentNode
                ).querySelector<HTMLElement>(".other-card-actions [data-pay-continue]"),
              )}
          ></wt-input>
        </label>
        ${payNotice(view.notice)}
      </div>`,
    actions: html`<wt-foot-button-bar
      class="other-card-actions"
      layout=${view.row ? "row" : nothing}
      >${view.capture}${payRefusal(view.notice, "message")}${footLine(machines.length === 0 && fieldError ? fieldError : view.feedback, view.recovery)}${mainLast(
        view.row,
        html`<wt-button
          data-pay-continue
          data-quiet-pay-record
          ${ignoreEarlyPress()}
          variant=${ready || busy ? "primary" : "secondary"}
          .disabled=${busy || !ready}
          .loading=${busy}
          @click=${(event: MouseEvent) => {
            if (!missingMachine) {
              checks.press();
              return view.record();
            }
            checks.dismiss("machine");
            void checks.focus((event.currentTarget as Node).getRootNode() as ShadowRoot);
          }}
          >${amount === "" ? t("bill_pay.method_other_terminal") : fill(t("other_card.record"), { amount })}</wt-button
        >`,
        recording || !view.ready
          ? nothing
          : html`<wt-button
              data-other-card-declined
              data-quiet-pay-declined
              variant="secondary"
              .disabled=${busy}
              @click=${view.decline}
              >${t("other_card.declined")}</wt-button
            >`,
      )}</wt-foot-button-bar
    >`,
  });
}
