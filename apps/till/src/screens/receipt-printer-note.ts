import type { OriginalReceiptPrint } from "../api/invoice-delivery-api.js";
import type { FirstReadView } from "@waitron/ui/src/first-read.js";
import { html, nothing } from "lit";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import type { CorrectionReceiptPrint } from "../api/give-back-types.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, t } from "../i18n/t.js";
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

export const printerLoading = (view: FirstReadView) =>
  html`<div class="first-content-read" role="status" aria-label=${t("login.loading")}>
    ${view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
    ${firstReadNotice(view, readStateCopy(currentLocale()))}
  </div>`;

export const printerReadFailure = (message: string, loading: boolean, read: () => void) =>
  firstReadNotice({ failed: message }, readStateCopy(currentLocale()), read, true, loading);

/** Why `role`'s receipt printer cannot print: switched off (`off`), none available to the device
 * (`none`), or offered but none chosen (`unchosen`, in `unchosen`'s words). Null while the role is
 * unread, or its printer is ready. */
export function receiptPrinterFault(
  role: RoleEquipment | undefined,
  unchosen: StringKey,
): { kind: "off" | "none" | "unchosen"; text: string } | null {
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
  return noOther
    ? { kind: "none", text: t("document.no_printers_note") }
    : { kind: "unchosen", text: t(unchosen) };
}

/** What a filed correction's red line says of the receipts its filing printed: this device's
 * printer fault only when the box queued nothing for this device's own filing, and the settings
 * `role` read at filing explain why. */
export function filingReceiptNote(
  print: CorrectionReceiptPrint | undefined,
  role: RoleEquipment | undefined,
): string {
  if (print === undefined || (print.status !== "not_queued" && print.status !== "failed"))
    return "";
  const fault =
    print.status === "not_queued" && print.thisDevice
      ? receiptPrinterFault(role, "document.no_receipt_printer_assigned")
      : null;
  return fault?.text ?? t("paid.receipt_failed");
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

export function missingReceiptAction(
  designation: "original" | "duplicate" | null,
  print: OriginalReceiptPrint | undefined,
  waitingForPrinter: boolean,
  note: (kind: "original" | "duplicate") => unknown,
) {
  const space = html`<div aria-hidden="true" style="block-size: var(--wt-tap-min)"></div>`;
  if (designation === null)
    return print?.status === "queued" || print?.status === "printing" ? space : nothing;
  return waitingForPrinter ? space : note(designation);
}
