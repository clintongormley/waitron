import { captureText } from "../widgets/page-toasts.js";
import { html, nothing } from "lit";
import type { CaptureWarning, TillSaleResult } from "../api/payments-api.js";
import type { EquipmentChange } from "../api/device-session-api.js";
import type { PaymentSlipAction } from "../widgets/pay-equipment.js";
import type { SettlementDocumentClose } from "../widgets/settlement-document-dialog.js";
import type { CounterPaidView } from "../state/counter-paid-settlement.js";
import type { PaidTable } from "../state/paid-settlement.js";
import type { SettlementDocument } from "../state/till-app-types.js";
import type { TillDocumentDelivery } from "./till-document-delivery.js";

export function settlementDocumentView({
  capture,
  document,
  result,
  paidTable,
  counterPaid,
  panelInset,
  paymentSlip,
  canOpenDrawer,
  canPrintReceipt,
  invoiceLocale,
  invoicePrintersEnabled,
  documentDelivery,
  close,
}: {
  capture: CaptureWarning | null;
  document: SettlementDocument;
  result: TillSaleResult;
  paidTable: PaidTable;
  counterPaid: CounterPaidView | undefined;
  panelInset: number | undefined;
  paymentSlip: PaymentSlipAction | undefined;
  canOpenDrawer: boolean;
  canPrintReceipt: boolean;
  invoiceLocale: string | undefined;
  invoicePrintersEnabled: boolean;
  documentDelivery: TillDocumentDelivery;
  close(detail: SettlementDocumentClose): void;
}) {
  const delivery = documentDelivery.view;
  return html`<till-settlement-document-dialog
    slot=${counterPaid === undefined ? nothing : "counter-paid"}
    .captureMessage=${captureText(capture)}
    .counterPaid=${counterPaid}
    .paidTendered=${document.cashTendered}
    .result=${result}
    .cashChange=${document.cashChange}
    .paid=${document.paid ?? null}
    .earlierCards=${document.earlierCards}
    .paidTable=${paidTable}
    .deliveryOffline=${(delivery.originalReceiptReadFailed && delivery.printOffline) || (delivery.invoiceDeliveriesReadFailed && delivery.emailOffline)}
    .panelInset=${panelInset}
    .newSale=${document.surface === "counter" && !document.keepsBasket}
    .countedSlipId=${document.slipPaymentId}
    .paymentSlip=${paymentSlip}
    .canOpenDrawer=${canOpenDrawer}
    .invoiceLocale=${invoiceLocale}
    .originalReceiptAvailable=${delivery.originalReceiptAvailable}
    .originalReceiptPrint=${delivery.originalReceiptPrint}
    .originalReceiptBusy=${delivery.originalReceiptBusy}
    .originalReceiptReadFailed=${delivery.originalReceiptReadFailed}
    .deliveries=${delivery.invoiceDeliveries}
    .deliveriesReadFailed=${delivery.invoiceDeliveriesReadFailed}
    .invoicePrintersEnabled=${invoicePrintersEnabled}
    .useDeviceInvoicePrinter=${delivery.useDeviceInvoicePrinter}
    .invoiceEquipment=${delivery.invoiceEquipment}
    .receiptEquipment=${delivery.receiptEquipment}
    .invoicePrinterValue=${delivery.invoicePrinterValue}
    .invoicePrinterLoading=${delivery.invoicePrinterLoading}
    .invoicePrinterReadFailed=${delivery.invoicePrinterReadFailed}
    .invoicePrinterBlocked=${delivery.invoicePrinterBlocked}
    .invoicePrinterError=${delivery.invoicePrinterError}
    .deliveryBusy=${delivery.invoiceDeliveryBusy}
    .deliveryRefusal=${delivery.invoiceDeliveryRefusal}
    .emailOpen=${delivery.invoiceEmailOpen}
    .emailRefusal=${delivery.invoiceEmailRefusal}
    .undelivered=${document.undelivered}
    .emailedTo=${delivery.invoiceEmailedTo}
    .canPrintReceipt=${canPrintReceipt}
    @invoice-printer-open=${(event: CustomEvent<{ role: "receipt" | "invoice" }>) => void documentDelivery.readInvoicePrinters(event.detail.role)}
    @equipment-change=${(event: CustomEvent<EquipmentChange>) => documentDelivery.onInvoiceEquipmentChange(event)}
    @invoice-printer-retry=${() => documentDelivery.onInvoicePrinterRetry()}
    @settlement-close=${({ detail }: CustomEvent<SettlementDocumentClose>) => close(detail)}
  ></till-settlement-document-dialog>`;
}
