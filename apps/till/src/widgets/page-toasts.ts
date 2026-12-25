import { html, type TemplateResult } from "lit";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import type { CaptureWarning } from "../api/payments-api.js";
import type { MakeNowController } from "../state/make-now-controller.js";
import type { UnprintedReceipts } from "../state/unprinted-receipts.js";
import type { PayNotice } from "./pay-equipment.js";
import { makeNowNotice } from "./page-notices.js";
import "@waitron/ui/src/components/wt-toast.js";

export function captureText(warning: CaptureWarning | null) {
  return warning === null
    ? ""
    : t("card.capture_warning")
        .replace("{requested}", () => formatMoney(warning.requestedAmount, currentLocale()))
        .replace("{actual}", () => formatMoney(warning.reportedAmount, currentLocale()));
}

export function pagePayRefusals(view: PageToastsView) {
  const { warning, closeWarning, closeNfcNotice } = view;
  const tag = view.paySheetOpen() ? null : view.nfcNotice;
  return [
    tag?.tone === "refusal" && !tag.scanUnavailable
      ? { value: tag, said: tag.message, close: closeNfcNotice }
      : undefined,
    warning ? { value: warning, said: captureText(warning), close: closeWarning } : undefined,
    view.unprinted.refusal(),
  ];
}

export interface PageToastsView {
  warning: CaptureWarning | null;
  closeWarning: () => void;
  unprinted: Pick<UnprintedReceipts, "refusal">;
  makeNow: Pick<MakeNowController, "items" | "dismiss">;
  equipmentTaken: string | null;
  openEquipment: () => void;
  closeEquipmentTaken: () => void;
  nfcNotice: PayNotice | null;
  paySheetOpen: () => boolean;
  closeNfcNotice: () => void;
}

function showsNfcToast(notice: PayNotice | null, paySheetOpen: () => boolean): boolean {
  return notice?.tone === "info" && !paySheetOpen();
}

export function showNfcToast(
  root: ParentNode,
  notice: PayNotice | null,
  paySheetOpen: () => boolean,
): void {
  if (showsNfcToast(notice, paySheetOpen))
    root.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-nfc-notice]")!.show();
}

/** The toasts the till draws over any page, and the dishes to make now that sit among them. */
export function pageToasts(view: PageToastsView): TemplateResult {
  return html`<wt-toast
      class="equipment-toast"
      data-card-received
      tone="info"
      close-label=${t("table.submitted_close")}
      .message=${t("bill_pay.confirm_received_option")}
    ></wt-toast>
    <wt-toast
      data-kitchen-pin-toast
      tone="info"
      close-label=${t("table.submitted_close")}
    ></wt-toast>
    ${makeNowNotice(view.makeNow.items, view.makeNow.dismiss)}
    <wt-toast
      class="equipment-toast"
      data-drawer-key-toast
      tone="info"
      close-label=${t("equipment.close")}
    ></wt-toast>
    <wt-toast
      class="equipment-toast"
      data-equipment-toast
      tone="info"
      .duration=${0}
      .open=${view.equipmentTaken !== null && view.nfcNotice === null}
      .message=${view.equipmentTaken ?? ""}
      close-label=${t("equipment.close")}
      @wt-activate=${view.openEquipment}
      @wt-close=${view.closeEquipmentTaken}
    ></wt-toast>
    <wt-toast
      class="equipment-toast"
      data-nfc-notice
      tone="info"
      .duration=${view.nfcNotice?.stays ? 0 : 8000}
      .open=${showsNfcToast(view.nfcNotice, view.paySheetOpen)}
      .message=${view.nfcNotice?.tone === "info" ? view.nfcNotice.message : ""}
      close-label=${t("equipment.close")}
      @wt-close=${view.closeNfcNotice}
    ></wt-toast>`;
}
