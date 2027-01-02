import { freeToChoose } from "../widgets/equipment-labels.js";
import { invoiceFallbackNote } from "../widgets/invoice-fallback-note.js";
import { fieldLoading, failedReadPanel } from "../widgets/first-read-notice.js";
import type { FirstReadView } from "@waitron/ui/src/first-read.js";
import type { TillTicketView } from "./till-ticket-view.js";
import { html, nothing } from "lit";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import type { CorrectionReceiptPrint } from "../api/give-back-types.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { deliversAsFullInvoice } from "./ticket-delivery.js";

export interface ReceiptPrinterNoteState {
  result: Pick<TransactionReceipt, "invoiceType">;
  receiptEquipment?: RoleEquipment;
  loading: boolean;
  readFailed: boolean;
  blocked: boolean;
  /** The open printer list says for itself that it is loading, unread or empty. */
  listOpen: boolean;
  read: () => void;
}

export const paidLoading = (view: FirstReadView) =>
  view === "waiting"
    ? firstReadNotice(view, readStateCopy(currentLocale()), undefined, true)
    : fieldLoading(view);

export const printerReadFailure = (message: string, loading: boolean, read: () => void) =>
  firstReadNotice({ failed: message }, readStateCopy(currentLocale()), read, true, loading);

export function retryStatus(host: HTMLElement) {
  const event: CustomEvent & { read?: Promise<void> } = new CustomEvent("refresh-receipt", {
    bubbles: true,
    composed: true,
    detail: "read-only",
  });
  host.dispatchEvent(event);
  return event.read;
}

export function billsReadFailure(
  offline: boolean | undefined,
  table: string | undefined,
  order: string,
  retry: () => void,
) {
  const failed =
    table === undefined
      ? fill(t("paid.counter_read_failed"), { order })
      : fill(t("paid.bills_read_failed"), { table: table.replace(/ (?=\S+$)/, "\u00a0") });
  if (offline) return firstReadNotice("unreachable", readStateCopy(currentLocale()), retry, true);
  return failedReadPanel(failed, retry);
}

export function paidReadFailure(
  host: TillTicketView & { deliveryOffline?: boolean },
  retryBills?: () => void,
) {
  return firstReadNotice(
    host.deliveryOffline ? "unreachable" : { failed: t("paid.receipt_read_failed") },
    readStateCopy(currentLocale()),
    () => Promise.all([retryStatus(host), retryBills?.()]),
    true,
    host.originalReceiptBusy,
  );
}

export function deliveryReadFailure(host: TillTicketView, automatic: boolean, busy: boolean) {
  if (automatic)
    return html`<p role="status" data-test="delivery-read-failed">
      ${t("invoice.delivery_rechecking")}
    </p>`;
  const message = host.originalReceiptReadFailed
    ? [t("invoice.print_status_failed"), t("invoice.delivery_read_failed")].join(" ")
    : t("invoice.delivery_read_failed");
  return html`<div data-test="delivery-read-failed">
    ${printerReadFailure(message, busy, () => retryStatus(host))}
  </div>`;
}

/** `off` has no `key`: its sentence names the printer. */
type PrinterFault =
  | { kind: "off"; text: string; key?: undefined }
  | { kind: "none" | "unchosen"; text: string; key: StringKey };

/** Why `role`'s receipt printer cannot print: switched off (`off`), none available to the device
 * (`none`), or offered but none chosen (`unchosen`, in `unchosen`'s words). Null while the role is
 * unread, or its printer is ready. */
export function receiptPrinterFault(
  role: RoleEquipment | undefined,
  unchosen: StringKey,
): PrinterFault | null {
  const destination = role?.resolved;
  if (role === undefined || destination?.available) return null;
  const noOther = role.choices.length === 0;
  if (destination != null)
    return {
      kind: "off",
      text: t(
        noOther ? "document.printer_off_no_other" : "document.printer_off_choose_other",
      ).replace("{item}", () => destination.name),
    };
  const key = noOther ? "document.no_printers_note" : unchosen;
  return { kind: noOther ? "none" : "unchosen", text: t(key), key };
}

/** Why a filing's receipts did not print, or null when they may have: this device's printer fault
 * only when the box queued nothing for this device's own filing and `role`'s settings explain why. */
export function filingReceiptFault(
  print: CorrectionReceiptPrint | undefined,
  role: RoleEquipment | undefined,
): PrinterFault | "failed" | null {
  if (print?.status !== "not_queued") return print?.status === "failed" ? "failed" : null;
  const fault =
    print.thisDevice && receiptPrinterFault(role, "document.no_receipt_printer_assigned");
  return fault || "failed";
}

/** What a filed correction's red line says of the receipts its filing printed, `role` read at
 * filing. */
export function filingReceiptNote(
  print: CorrectionReceiptPrint | undefined,
  role: RoleEquipment | undefined,
): string {
  const fault = filingReceiptFault(print, role);
  if (fault === null) return "";
  return fault === "failed" ? t("paid.receipt_failed") : fault.text;
}

const FAULT_TEST = {
  off: "receipt-printer-off",
  none: "receipt-no-printers",
  unchosen: "receipt-no-printer",
} as const;

export function receiptPrinterNote(
  state: ReceiptPrinterNoteState,
  designation: "original" | "duplicate",
) {
  const role = state.receiptEquipment;
  if (state.readFailed)
    return role?.resolved?.available || state.listOpen
      ? nothing
      : html`<div data-test="receipt-printers-unread">
          ${printerReadFailure(t("document.printer_read_failed"), state.loading, state.read)}
        </div>`;
  if (state.loading || state.blocked) return nothing;
  if (state.listOpen && freeToChoose(role))
    return html`<p data-test="receipt-no-printer">${t("equipment.free_to_choose")}</p>`;
  const fault = receiptPrinterFault(
    role,
    designation === "duplicate"
      ? "document.no_receipt_printer_assigned_copy"
      : deliversAsFullInvoice(state.result)
        ? "document.no_receipt_printer_assigned_invoice"
        : "document.no_receipt_printer_assigned",
  );
  if (fault === null || (fault.kind === "none" && state.listOpen)) return nothing;
  return html`<p data-test=${FAULT_TEST[fault.kind]}>${fault.text}</p>`;
}

export function printStatusNote(
  host: TillTicketView,
  stage: FirstReadView,
  automatic: boolean,
  receiptBusy: boolean,
  showPrintReprint: boolean,
  mayHaveArrived: boolean,
) {
  const print = host.originalReceiptPrint;
  return html`${
    host.originalReceiptReadFailed
      ? automatic
        ? html`<p>${t("invoice.print_rechecking")}</p>`
        : host.deliveriesReadFailed
          ? nothing
          : printerReadFailure(t("invoice.print_status_failed"), receiptBusy, () =>
              retryStatus(host),
            )
      : print === undefined
        ? fieldLoading(stage)
        : html`<p>
            ${print.status === "failed" && print.failureCode === "printer.deleted" ? t(showPrintReprint ? "invoice.print_failed_deleted_choose" : "invoice.print_failed_deleted") : t(print.status === "failed" && print.printerWithdrawn ? "invoice.print_failed_withdrawn" : print.status === "failed" && !print.canRetry ? "invoice.print_auto_retry" : print.status === "failed" && mayHaveArrived ? "invoice.print_failed_check" : print.status === "done" && print.handover ? "invoice.print_completed" : `invoice.print_${print.status}`)}
          </p>`
  }
  ${print?.status === "not_queued" ? nothing : invoiceFallbackNote(print?.fallback)}`;
}
