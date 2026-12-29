// The entire public surface of @waitron/core. Re-exports only — no logic here.
export { formatInvoiceNumber, recordSale } from "./record-sale.js";
export { restate, sameFigures, storedFigures } from "./restatement-figures.js";
export { receiptGrosses, soldGrosses } from "./filed-grosses.js";
export { storedLineFacts } from "./sale-line-rows.js";
export type { RecordSaleInput, RecordSaleLine, RecordSaleTender } from "./record-sale.js";
export { refuseOverSimplifiedLimit } from "./simplified-limit.js";
export { settleSale } from "./settle-sale.js";
export type { SettleSaleInput, SettleSaleTender } from "./settle-sale.js";
export { recordVoid } from "./record-void.js";
export { recordCorrection } from "./record-correction.js";
export type { RecordCorrectionInput } from "./record-correction.js";
export { recordReplacement } from "./record-replacement.js";
export {
  recordCustomerCorrection,
  requireCustomerCorrectable,
} from "./record-customer-correction.js";
export type {
  CustomerCorrectable,
  RecordCustomerCorrectionInput,
} from "./record-customer-correction.js";
export { customerColumns, customerOfVersion, storedCounterparty } from "./counterparty.js";
export { sameStoredCustomer, storedCustomerOf } from "./counterparty.js";
export { readStored } from "./correction-history.js";
export {
  correctionDeductions,
  deductionLinesOf,
  correctionTargetFor,
  correctionTargetsFor,
  earlierCorrectionTotalsOf,
  earlierCorrectionsOf,
  firstOfRepeats,
  latestVersionOf,
  newestVersionFirst,
  versionNamedBySql,
  replacementOrSelf,
  rowsAddedBy,
  rowsAddedByCorrections,
  standsAtCents,
} from "./correction-target.js";
export { standingCredit } from "./standing-credit.js";
export { readReceiptStanding, setMenuPartsLeft } from "./receipt-standing.js";
export { receiptStandingAndLines } from "./receipt-standing.js";
export { previewReissue, recordReissue } from "./record-reissue.js";
export type { RecordReissueInput, ReissueRefusal } from "./record-reissue.js";
export { previewCustomerReissue, recordCustomerReissue } from "./record-customer-reissue.js";
export type { RecordCustomerReissueInput } from "./record-customer-reissue.js";
export {
  namesAlready,
  namesWaitingCustomer,
  readWaitingCustomers,
  WAITING_CUSTOMER_KEY,
  WAITING_CUSTOMER_KIND,
} from "./waiting-customer.js";
export type { WaitingApproval, WaitingCustomer } from "./waiting-customer.js";
export type { ReceiptStanding } from "./receipt-standing.js";
export {
  refuseCreditCorrection,
  requireSupportedCorrection,
  requireTaxpayerDomicile,
} from "./correction-eligibility.js";
export type { RecordReplacementInput } from "./record-replacement.js";
export {
  admittedAsFullInvoice,
  correctionTargetNamesACustomer,
  previewCorrectionAmounts,
  readCorrectableLines,
  readCorrectionAdmission,
  readTargetAdmission,
  targetNamesACustomer,
} from "./correction-history.js";
export { shareByMenuPrice, type CorrectionSelection } from "./correction-allocation.js";
export type {
  CorrectableLine,
  CorrectionPreview,
  FullInvoiceCorrection,
} from "./correction-history.js";
export { listOutstandingSales } from "./list-outstanding-sales.js";
export type { OutstandingSale } from "./list-outstanding-sales.js";
export {
  currentIncidentsOf,
  findIncident,
  incidentRelease,
  listHandledIncidents,
  listOpenIncidents,
  markIncidentHandled,
  openIncidents,
  recordIncident,
  recordIncidentOnce,
  IssuanceRefusal,
  withIssuanceTransaction,
} from "./incidents.js";
export type { VenueIncident } from "./incidents.js";
export type { Incident, IncidentSeverity, RecordIncidentInput } from "./incidents.js";
