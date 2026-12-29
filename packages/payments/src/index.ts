export { reserveReaderAttempt } from "./reader-attempt.js";
export type {
  AbandonedAttemptAudit,
  AbandonedAttemptOutcome,
  AsyncPaymentProvider,
  CheckoutRequest,
  CheckoutResult,
  PolledPaymentProvider,
  CardDetails,
  CardDetailFollowUp,
  BookingCollectParams,
  CollectParams,
  CompletedRefunds,
  CollectionOwners,
  ForwardResult,
  InboundSettlement,
  InitiateParams,
  InitiateResult,
  PaymentProvider,
  PaymentResult,
  PaymentResultState,
  PaymentState,
  ProviderCapabilities,
  ReaderStopResult,
  RequestReaderStop,
  RefundAnswer,
  RefundLookup,
  RefundLookupQuery,
  RefundOutcome,
  RefundRefusalReason,
  RefundSend,
} from "./provider.js";
// The test doubles under ./testing/ are NOT re-exported, so importing the package root cannot
// reach one.
export {
  assertReaderStartable,
  assertReversible,
  associatePaymentWithSale,
  captureAttempting,
  existingReferences,
  expireInitiated,
  failAttempting,
  fillCapturedCard,
  findCapturedPaymentForWorkingOrder,
  findCapturedPaymentForWorkingOrderAnyProvider,
  findPaymentByBillPayment,
  findPaymentsByBillPayments,
  findPaymentByRef,
  getPaymentByRef,
  hasPaymentWithExternalRef,
  insertAttempting,
  insertCapturedPayment,
  insertFailedPayment,
  insertInitiated,
  listAbandonedRefundOutcomes,
  listAttempting,
  listCapturesMissingCard,
  listReconcilable,
  listRefundAuditRows,
  listPaymentAuditRuns,
  listAuditCandidates,
  listBackupPayments,
  claimAbandonedCapture,
  isAbandonedCaptureClaimable,
  markReconcileRemediated,
  recordFailedRefund,
  recordRefund,
  recordVoid,
  recordedRefundRefs,
  settleInitiated,
  stampAttemptingRef,
} from "./store.js";
export type {
  AttemptingPayment,
  CapturedPaymentForOrder,
  PaymentRow,
  ReconcilableRow,
  RefundAuditRow,
  SettledInitiated,
} from "./store.js";
export { carryProviderRows } from "./carry.js";
export { countProviderCancelledResolutions, recordAttemptResolution } from "./resolutions.js";
export { listOpenHolds, recordHold, recordHoldOutcome } from "./holds.js";
export type { HoldOutcome, OpenHold } from "./holds.js";
export { refreshHeldAlert, recordOnlineIssue, saveLateCharge } from "./held-alert.js";
export type { HeldAlertSink } from "./held-alert.js";
export {
  appendReaderToProfiles,
  isKnownReader,
  clearUnlistedReaderChoice,
  readerChoiceClearedOnProfile,
  readProfileReaderList,
  readReaderEquipment,
  readReaderRole,
  readerHeldBy,
  readerPaymentInProgress,
  releaseDeviceReader,
  resolveDeviceReaderId,
  selectDeviceReader,
  setProfileReaderList,
  settleDeviceReader,
  settleProfileReaderDevices,
} from "./device-readers.js";
export type {
  ListedReader,
  ProfileReaderList,
  ReaderEquipment,
  ReaderInfo,
  ReaderRoleState,
  SelectDeviceReaderInput,
  SelectDeviceReaderResult,
} from "./device-readers.js";
export { MANUAL_PROVIDER, recordManualCardPayment, recordManualRefund } from "./manual.js";
export { SimulatorPaymentProvider } from "./simulator.js";
export {
  CheckoutAmountMismatch,
  CheckoutCreationRefused,
  IN_PROGRESS_PAYMENT_STATES,
  refundLookupOf,
} from "./provider.js";
export { ChargeNotSavedError, saveCharge } from "./charge-not-saved.js";
export type { ManualCardPaymentParams, ManualCardPaymentResult } from "./manual.js";
export { PAYMENTS_ALERTS } from "./alerts.js";
export { PAYMENTS_HANDOVER, summariseOpenPayments } from "./handover-summary.js";
export type { OpenPayments, OpenPaymentState } from "./handover-summary.js";
export { PAYMENTS_MIGRATIONS } from "./migrations.js";
export {
  DEFAULT_SETTLEMENT_LAG_MS,
  BACKUP_AUDIT_PADDING_MS,
  BACKUP_MATCH_WINDOW_MS,
  classify,
  reconcilePayments,
} from "./reconcile.js";
export type { OrphanRemediation } from "./errors.js";
export type {
  Classification,
  ClassifiedRow,
  IncidentSink,
  MismatchClass,
  PaymentMismatch,
  PaymentReconcileResult,
  BackupPaymentMatch,
  BackupPaymentUnmatched,
  PaymentReconciler,
  ReconcileDeps,
  RefundEvidence,
  ReconcilePeriod,
  ReversalFn,
  SettlementRecord,
  SettlementReportSource,
} from "./reconcile.js";
export { PAYMENTS_CLASSIFICATION } from "./classification.js";
export { paymentsBoxTransfer } from "./go-live-transfer.js";
export { paymentsBackupVerification } from "./backup-verification.js";
export { PAYMENTS_CHANGE_SOURCES } from "./classification.js";
export type {
  AddReaderResult,
  ReconcileMoneyGates,
  CardProviderBuildDeps,
  CardProviderContribution,
  CardProviderRuntimeDeps,
  ConnectResult,
  ProviderCredentialField,
  ReaderAddMode,
  ReaderCheckResult,
  ReaderStatus,
  VendorReader,
} from "./card-provider.js";
export { cardProviderById, selectCardProviders } from "./card-provider.js";
export { cardReaders } from "./schema/card-readers.js";

export { payments } from "./schema/payments.js";
export { runState, reconciliationRuns } from "./schema/reconciliation-runs.js";
export type { RunState } from "./schema/reconciliation-runs.js";
export type { DutyOutcome, PeriodDuty, RunPeriod } from "./reconciliation-schedule/duty.js";
export { DEFAULTS } from "./reconciliation-schedule/derive.js";
export { runDue } from "./reconciliation-schedule/run.js";
export type { RunRecord, SchedulerDeps, TickResult } from "./reconciliation-schedule/run.js";
export { SCHEDULER_TABLES } from "./reconciliation-schedule/tables.js";
export { SCHEDULER_BACKUP_VERIFICATION } from "./reconciliation-schedule/backup-verification.js";

export { reversePayment } from "./reverse.js";

export {
  hasCaptureMismatch,
  recordCaptureMismatch,
  findCaptureWarning,
} from "./capture-mismatch.js";
export type { CaptureMismatch, CaptureMismatchSink } from "./capture-mismatch.js";
export {
  PAYMENTS_SETTINGS,
  PAYMENTS_PERMISSIONS,
  readPaymentsSettings,
  otherCardMachineFault,
  otherCardMachineNameKey,
  type OtherCardMachine,
} from "./settings.js";
export { PAYMENTS_PROVISIONING } from "./provisioning.js";

export { PAYMENT_CHANGE_REFUSAL, PAYMENT_DELETE_REFUSAL } from "./trigger-refusals.js";

export { paymentResolutionOutcome, paymentHoldOutcome } from "./schema/payments.js";
export { paymentOwner, PAYMENTS_PERSONAL_DATA } from "./personal-data.js";
