import { html, nothing } from "lit";
import type { RoleEquipment } from "../api/device-session-api.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { deliversAsFullInvoice } from "./ticket-delivery.js";

export interface ReceiptPrinterNoteState {
  result: TransactionReceipt;
  receiptEquipment?: RoleEquipment;
  loading: boolean;
  readFailed: boolean;
  blocked: boolean;
  /** The open printer list says for itself that it is loading, unread or empty. */
  listOpen: boolean;
  read: () => void;
}

export const printerReadRetry = (loading: boolean, read: () => void) =>
  html`<wt-button
    data-test="invoice-printer-read-retry"
    variant="secondary"
    ?disabled=${loading}
    @click=${read}
    >${t("hours.refresh")}</wt-button
  >`;

export function receiptPrinterNote(
  state: ReceiptPrinterNoteState,
  designation: "original" | "duplicate",
) {
  const role = state.receiptEquipment;
  const destination = role?.resolved;
  if (state.readFailed)
    return destination?.available || state.listOpen
      ? nothing
      : html`<p data-test="receipt-printers-unread">${t("document.printer_read_failed")}</p>
          ${printerReadRetry(state.loading, state.read)}`;
  if (state.loading) return nothing;
  if (role === undefined || state.blocked || destination?.available) return nothing;
  if (destination != null)
    return html`<p data-test="receipt-printer-off">
      ${t(
        role.choices.length === 0
          ? "document.printer_off_no_other"
          : "document.printer_off_choose_other",
      ).replace("{item}", () => destination.name)}
    </p>`;
  if (role.choices.length === 0)
    return state.listOpen
      ? nothing
      : html`<p data-test="receipt-no-printers">${t("document.no_printers_note")}</p>`;
  return html`<p data-test="receipt-no-printer">
    ${t(
      designation === "duplicate"
        ? "document.no_receipt_printer_assigned_copy"
        : deliversAsFullInvoice(state.result)
          ? "document.no_receipt_printer_assigned_invoice"
          : "document.no_receipt_printer_assigned",
    )}
  </p>`;
}
