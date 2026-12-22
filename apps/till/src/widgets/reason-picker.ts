import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import type { FailedReadView } from "../state/first-read.js";
import { firstReadNotice } from "./first-read-notice.js";

export function voidReasons(reasons: AdjustmentReason[] | null): AdjustmentReason[] {
  return (reasons ?? []).filter((reason) => reason.actions.includes("cancel"));
}

export interface ReasonPicker {
  reasons: AdjustmentReason[] | null;
  reasonsLoading: boolean;
  reasonsFailure?: FailedReadView;
  reasonId: string;
  note: string;
  disabled: boolean;
  reasonError: string;
  noteError: string;
  onReason(reasonId: string): void;
  onNote(note: string): void;
  onRetry(): unknown;
  under?: unknown;
  /** Offers every reason, Discount ones included, rather than only the Cancel ones. */
  every?: boolean;
  /** A labelled dropdown on the full-screen refund details. */
  boxed?: boolean;
}

export function reasonPicker(picker: ReasonPicker) {
  const offered = picker.every ? (picker.reasons ?? []) : voidReasons(picker.reasons);
  const chosen = offered.find((reason) => reason.id === picker.reasonId);
  return html`<wt-combobox
      ?preserve-order=${true /* Preserve configured reason position. */}
      name="reason"
      required
      .variant=${picker.boxed ? "boxed" : "filled"}
      ?label-above=${picker.boxed ?? false}
      .label=${t(picker.boxed ? "give_back.why" : "adjust.reason")}
      .placeholder=${t("adjust.reason_required")}
      searchPlaceholder=${t("form.combobox_search")}
      noResultsLabel=${t("form.combobox_no_results")}
      .options=${offered.map((reason) => ({ value: reason.id, label: reason.name }))}
      .value=${picker.reasonId}
      .disabled=${picker.disabled || picker.reasonsLoading}
      .error=${picker.reasonError}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        picker.onReason(event.detail.value);
      }}
    ></wt-combobox>
    ${picker.under ?? nothing}
    ${
      chosen?.noteRequired
        ? html`<wt-input
            name="note"
            required
            autocomplete="off"
            .label=${t("adjust.note")}
            .placeholder=${t("adjust.note_placeholder")}
            .value=${live(picker.note)}
            .disabled=${picker.disabled}
            .error=${picker.noteError}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              picker.onNote(event.detail.value);
            }}
          ></wt-input>`
        : nothing
    }
    ${picker.reasons !== null && offered.length === 0 ? emptyReadMessage(t("adjust.no_reasons")) : nothing}
    ${
      picker.reasons === null && picker.reasonsFailure !== undefined
        ? html`<div data-reasons-retry>
            ${firstReadNotice(
              picker.reasonsFailure,
              () => {
                if (!picker.disabled && !picker.reasonsLoading) return picker.onRetry();
              },
              true,
              picker.disabled || picker.reasonsLoading,
            )}
          </div>`
        : nothing
    }`;
}
