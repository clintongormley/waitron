export {
  isLocked,
  isVenueHolderFresh,
  lockVenueDatabase,
  openVenueDatabase,
  readVenueHolder,
  readVenueHolderAsync,
  setVenueHolderKind,
  VENUE_HOLDER_KINDS,
} from "./client.js";
export {
  applicationVersion,
  LOG_FILE_NAME,
  resolveLogDir,
  setVenueHolderIdentity,
} from "./venue-holder-identity.js";
export type {
  Database,
  NodeDatabase,
  NodeTransaction,
  OpenVenueOptions,
  Schema,
  Transaction,
  VenueDatabase,
  VenueHolder,
  VenueHolderKind,
  VenueLock,
} from "./client.js";
// For a contract that hands a query fragment across a package boundary.
export type { SQL } from "drizzle-orm";
export { runMigrations } from "./migrate.js";
export {
  advanceUsedElsewhereSql,
  advancesStillTakenOff,
  standingDeduction,
  cameBackSql,
  closedReopeningSql,
  correctivesOf,
  documentCancelledBy,
  earliestOfRepeats,
  firstOfRepeatsSql,
  linkFromReceipt,
  movedOn,
  originalsOf,
  ownCorrectivesOf,
  returnWholeSql,
} from "./correctives-of.js";
export { newestVersionFirst, standingDocumentId } from "./standing-document.js";
export { removedLine } from "./removed-line.js";
export { tableExists } from "./table-exists.js";
export { tableInService } from "./table-in-service.js";
export { orderDiningLocked, ordersDiningLocked } from "./order-dining.js";
export { needsMoving, resetRowMoves } from "./joined-parts.js";
export type { MigrationDatabase, MigrationOptions } from "./migrate.js";
export { claimRows } from "./job-claim.js";
export type { ClaimSpec } from "./job-claim.js";
// The column vocabulary. Another package reaches it only through this barrel (CLAUDE.md §3), and
// its names are listed by hand rather than starred. Guards: `schema/columns.test.ts` for what each
// helper emits, `scripts/column-vocabulary.test.ts` for nobody else naming the engine's types.
export {
  bigCount,
  binary,
  count,
  day,
  enumCheck,
  enumText,
  enumType,
  flag,
  id,
  json,
  jsonShapeCheck,
  label,
  labelList,
  money,
  newId,
  now,
  nowIso,
  quantity,
  rate,
  smallCount,
  table,
  timeOfDay,
  ts,
  tsString,
} from "./schema/columns.js";
export * from "./schema/taxpayer.js";
export { readTaxpayer } from "./read-taxpayer.js";
export { removeIdFromJson, removeIdsFromJson } from "./json-id-lists.js";
export type { Taxpayer } from "./read-taxpayer.js";
export {
  readVenue,
  readVenueSettings,
  readCloudVenueId,
  saveCloudVenueId,
  forgetCloudVenueId,
  readStreamId,
  ensureStreamId,
  createVenueSettings,
  saveVenueFields,
  readVenueClock,
  readBusinessDayRevision,
  readVenueClockAndPlace,
  readVenueAndBankAccount,
  readVenueInvoiceLocales,
  readVenueStaffLanguage,
} from "./venue.js";
export type { Venue, VenuePlace } from "./venue.js";
export { nodes } from "./schema/nodes.js";
export {
  incidentSourceColumn,
  originChecks,
  customerSaleSourceColumn,
  saleSourceColumn,
  sourceColumn,
} from "./schema/origin.js";
export { invoiceSeries } from "./schema/series.js";
export {
  collectionSchedule,
  billDepartures,
  billOrderedPeriods,
  workingOrderLines,
  workingOrders,
  workingOrderStatus,
  type StagedInvoiceDelivery,
} from "./schema/orders.js";
export { billSetMenuCopies } from "./schema/set-menu-copies.js";
export { orderAmendmentKind, orderAmendments } from "./schema/order-amendments.js";
export { appendOrderAmendment } from "./append-order-amendment.js";
export type { AppendAmendmentInput } from "./append-order-amendment.js";
export { computeAmendmentHash, verifyAmendmentChain } from "./order-amendment-hash.js";
export type {
  AmendmentHashInput,
  AmendmentVerification,
  VerifiableAmendment,
} from "./order-amendment-hash.js";
export { diningTables } from "./schema/dining-tables.js";
export { shortNameColumns } from "./table-short-names.js";
export {
  floorPlanPlacements,
  floorPlanSets,
  floorPlanShape,
  floorPlans,
  floorPlanTables,
  floorResetTables,
  tableMerges,
} from "./schema/floor-plans.js";
export {
  parties,
  partyState,
  partyTables,
  guestTableOrders,
  type GuestTableVisit,
  serviceCommands,
  serviceCommandScope,
} from "./schema/parties.js";
export { orderGroupState, orderGroups, type OrderGroupRequestKind } from "./schema/order-groups.js";
export { orderGroupHoldStations } from "./schema/order-group-hold-stations.js";
export { ORDER_EVENT_KINDS, orderEvents } from "./schema/order-events.js";
export { orderDraftLines, orderDraftState, orderDrafts } from "./schema/order-drafts.js";
export { lineServiceCancellations } from "./schema/line-service-cancellations.js";
export { floorZones } from "./schema/floor-zones.js";
export { kitchenStations } from "./schema/kitchen-stations.js";
export { kitchenCourses } from "./schema/kitchen-courses.js";
export { ticketItems, ticketState } from "./schema/ticket-items.js";
export { deviceNotDeleted, devices } from "./schema/devices.js";
export { deviceApprovedProfiles } from "./schema/device-approved-profiles.js";
export { joinRequestKind, joinRequests } from "./schema/join-requests.js";
export { printAgents } from "./schema/print-agents.js";
export {
  isA4Printer,
  isReceiptPrinter,
  printPaperWidth,
  printResolution,
  printTransport,
  receiptPrintTransport,
  receiptRollColumns,
  printerDocumentFormat,
  printerMedia,
  printerKind,
  printers,
} from "./schema/printers.js";
export { printJobStatus, printJobs } from "./schema/print-jobs.js";
export { receiptReprints } from "./schema/receipt-reprints.js";
export { invoicePdfDownloads } from "./schema/invoice-pdf-downloads.js";
export {
  invoiceCorrections,
  invoiceCorrectionState,
  type InvoiceCorrectionAllocation,
  type InvoiceCorrectionCustomer,
  type InvoiceCorrectionDelivery,
} from "./schema/invoice-corrections.js";
export { invoiceCorrectionRefunds } from "./schema/invoice-correction-refunds.js";
export { kitchenPrintJobLines } from "./schema/kitchen-print-job-lines.js";
export { kitchenPrintJobs } from "./schema/kitchen-print-jobs.js";
export { ticketItemMoves } from "./schema/ticket-item-moves.js";
export { menus, categories, products } from "./schema/menus.js";
export {
  setMenuLineCourses,
  setMenuLines,
  setMenuVariantExclusions,
} from "./schema/menu/set-menus.js";
export type { AllergenMap } from "@waitron/shared";
export {
  purchaseInvoiceVat,
  purchaseInvoices,
  purchaseRegime,
  purchaseVatKind,
} from "./schema/purchase-invoices.js";
export {
  deviceProfiles,
  type PrinterListRole,
  type StoredPrinterLists,
} from "./schema/device-profiles.js";
export { customThemes } from "./schema/custom-themes.js";
export {
  fiscalState,
  saleLines,
  saleReissues,
  sales,
  saleSettlements,
  tenderMethod,
  tenders,
} from "./schema/sales.js";
export { saleLineDishes } from "./schema/sale-line-dishes.js";
export { saleVoids } from "./schema/sale-voids.js";
export {
  reopeningsByPerson,
  standingDeparture,
  unpaidDepartures,
} from "./schema/unpaid-departures.js";
export { deferredClosures } from "./schema/deferred-closures.js";
export type {
  DeferredClosurePartyBlocker,
  DeferredClosureResult,
} from "./schema/deferred-closures.js";
export {
  billKeptTips,
  receivedBeforeTip,
  isTipUsed,
  tipUsedPrint,
  tipUsedSql,
  billPaymentKind,
  billPaymentMethod,
  billPayments,
  billPaymentState,
} from "./schema/bill-payments.js";
export { billAdvances } from "./schema/bill-advances.js";
export { advancePlaces } from "./schema/advance-places.js";
export { advanceOutcome, advanceOutcomes } from "./schema/advance-outcomes.js";
export { billReopenings } from "./schema/bill-reopenings.js";
export { reopeningTakeOffs } from "./schema/reopening-take-offs.js";
export { copiedBillAnswer, copiedBillAnswers } from "./schema/copied-bill-answers.js";
export { returnedRefundMatches, returnedSaleBills } from "./schema/returned-sale-bills.js";
export { CORE_ALERTS } from "./alerts.js";
export { CORE_CLASSIFICATION } from "./classification.js";
export { CORE_CONFIGURATION_TRANSFER } from "./configuration-transfer.js";
export { CORE_BOX_TRANSFER } from "./go-live-transfer.js";
export {
  drawerNeedsClose,
  readDrawerClose,
  saveDrawerCount,
  recountDrawer,
  finishDrawerClose,
} from "./drawer-closes.js";
export { appendDrawerEntry } from "./drawer-entries.js";
export { drawerEntries } from "./schema/drawer-entries.js";
export { waiterFloats } from "./schema/waiter-floats.js";
export {
  openWaiterFloat,
  settleWaiterFloat,
  waiterFloatSummary,
  withdrawWaiterFloat,
} from "./waiter-floats.js";
export { drawerOpens } from "./schema/drawer-opens.js";
export type { DrawerOpenReason } from "./schema/drawer-opens.js";
export { incidents } from "./schema/incidents.js";
export type { IncidentSeverity } from "./schema/incidents.js";
export {
  deploymentEnvironmentFor,
  deploymentTableExists,
  readDeploymentEnvironment,
  readPracticeMode,
  requireStamp,
  stampDeployment,
} from "./deployment.js";
export type {
  DeploymentEnvironment,
  DeploymentMode,
  PracticeMode,
  SingletonRole,
} from "./deployment.js";
export * from "./schema/deployment.js";
export * from "./schema/node-sealed-state.js";
export * from "./schema/master-keys.js";
export {
  insertMasterKey,
  readCurrentMasterKey,
  readCurrentMasterKeyCheck,
  readMasterKeyPublicKeys,
} from "./master-keys.js";
export type { MasterKeyRecord } from "./master-keys.js";
export {
  persistNodeMembershipIfNewer,
  persistNodeMembershipIfNewerTx,
  readNodeMembership,
  readNodeMembershipRow,
  writeNodeMembership,
  writeNodeMembershipTx,
} from "./node-membership.js";
export {
  readMembershipTrustSet,
  readMembershipTrustSetTx,
  readNodePublicKeyTx,
  setNodePublicKey,
  setNodePublicKeyTx,
} from "./node-identity.js";
export { readHistoryNodes } from "./history-nodes.js";
export {
  first as firstBackupRow,
  hasTable as hasBackupTable,
  ident as backupIdentifier,
  compareBackupTables,
  verifyCoreBackupData,
  verifyBackupMembershipIdentity,
  CORE_BACKUP_TABLE_POLICIES,
} from "./backup-evidence.js";
export type { BackupTablePolicy } from "./backup-evidence.js";
export { liveBackupQuery } from "./live-backup-query.js";
export {
  insertReservedNodeTx,
  insertReservedSeriesTx,
  readLiveSeriesIdTx,
  readNodeEndorsement,
  readStandardSeriesId,
  readStandardSeriesIdTx,
  retireNodeSeriesTx,
  insertNodeSeriesTx,
  type ReservedNodeInput,
  type ReservedSeriesInput,
} from "./reserved-identity.js";
export { allocateInvoiceNumber, nextInvoiceNumberOf } from "./allocate-number.js";
export { allocateOrderNumber } from "./allocate-order-number.js";
export { insertInChunks, statementChunks } from "./insert-in-chunks.js";
export {
  orderPlaceFactsSql,
  readOrderPlaces,
  readPlacedOrders,
  type OrderPlaceFacts,
  type OrderPlaces,
  type PlacedOrder,
} from "./order-places.js";
export {
  billPartyTableLabels,
  orderTableLabels,
  partyFamilies,
  partySurvivorNames,
  partySurvivors,
  partyTableLabels,
  tableNames,
  type TableNames,
} from "./party-table-labels.js";
export { withNodeTransaction, withTransaction, withVenueAndNodeTransaction } from "./tenancy.js";
export { withRecoverableWrite } from "./recoverable-write.js";
export { isRefusal, isUniqueViolation } from "./unique-violation.js";
export {
  checkFailed,
  constraintTarget,
  indexViolated,
  refusalOn,
  restrictRefused,
  sameTarget,
  triggerRaised,
  type ConstraintTarget,
  refusalCode,
} from "./constraint-target.js";
export {
  BILL_PAYMENT_CHANGE_REFUSAL,
  BILL_PAYMENT_DELETE_REFUSAL,
  REFUND_CHANGE_REFUSAL,
  REFUND_DELETE_REFUSAL,
  COVERAGE_REFUSAL,
  DEVICE_PRINTER_KIND_REFUSAL,
  DINING_FIXED_REFUSAL,
  FORM_FACTOR_REFUSAL,
  LOCALES_REFUSAL,
  OPEN_PARENT_REFUSAL,
  POST_SETTLEMENT_REFUSAL,
  REOPENED_BILL_PAYMENT_REFUSAL,
  RETURNED_ISSUE_REFUSAL,
  RETURNED_REISSUE_REFUSAL,
  TRANSITION_REFUSAL,
  VARIANT_LOCALES_REFUSAL,
  VARIANT_ONE_LEVEL_REFUSAL,
  VARIANT_PARENT_FIXED_REFUSAL,
} from "./trigger-refusals.js";
export {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  NOT_NULL_VIOLATION,
  RESTRICT_VIOLATION,
  TRIGGER_ABORT,
  UNIQUE_VIOLATION,
} from "./sql-state.js";
export { CORE_MIGRATIONS } from "./migrations.js";

/**
 * Testing infrastructure exported for reuse by a module package's OWN test suite. Nothing that
 * drags a test-only dependency in with it belongs here — it would become a transitive dependency of
 * the production surface for every consumer of this package.
 */
export { captureError, driverErrorCode, engineErrorMessage } from "./testing/errors.js";
export { refusalError, type Refusal, type RefusalError } from "./testing/refusals.js";

export { installChangeFeed, removeChangeFeed } from "./change-feed.js";
export { CORE_CHANGE_SOURCES } from "./classification.js";
// withTransaction drains the log and delivers notices after commit.
export { noteChange, subscribeToChanges } from "./change-log.js";
export {
  a4FailureCodes,
  type A4FailureCode,
  a4HoldCodes,
  type A4HoldCode,
  invoiceDeliveries,
  invoiceDeliveryMedium,
  invoiceDeliveryDesignation,
  invoiceDeliveryStatus,
} from "./schema/invoice-deliveries.js";

export { refunds, refundState } from "./schema/refunds.js";
export { nextStationColour } from "./station-colour.js";

// Tables of the modules hosted in core's set, listed by hand so each module package re-exports the
// same objects and its importers do not change.
export { venueCredentials } from "./schema/index.js";
export { customerMenuStyles, mediaBlobs, mediaFonts, mediaImages } from "./schema/index.js";
export {
  handoverActivations,
  handoverScenario,
  handoverPaymentDifferences,
  handoverReturnBatches,
} from "./schema/index.js";
export {
  deviceProfileAdmissionRoles,
  signInChallenges,
  signInChallengeKind,
  accountActions,
  passwordResetAttempts,
  dashboardSessions,
  roles,
  personRoles,
  builtInRole,
  persons,
  personStatus,
  recoveryCodes,
  tillSessions,
  webauthnCredentials,
} from "./schema/index.js";
export { liveDisplayNameKey, loginEmailKey, pendingEmailKey } from "./schema/identity/persons.js";
export {
  contentSuggestionJobs,
  contentSuggestions,
  extraListItems,
  extraLists,
  menuItems,
  menuItemVariantOverrides,
  menuReleases,
  menuVersionImages,
  menuVersions,
  optionLabels,
  optionLists,
  productModifiers,
  productTakeawayVatRates,
  sectionMembers,
  sections,
  takeawayVatCorrections,
  translationSources,
  units,
} from "./schema/index.js";
export {
  SUGGESTION_FAILURES,
  SUGGESTION_JOB_STATES,
  SUGGESTION_REFUSALS,
} from "./schema/menu/suggestions.js";
export type {
  SuggestionJobRow,
  SuggestionRow,
  TranslationSourceRow,
} from "./schema/menu/suggestions.js";
export {
  adjustmentLines,
  adjustmentReasons,
  adjustments,
  adjustmentStage,
  billDiscounts,
} from "./schema/index.js";
export type { AdjustmentSplit, AdjustmentStage } from "./schema/adjustments/adjustments.js";
export {
  allergyLineTicks,
  openingHours,
  departments,
  departmentTransferDestinations,
  departmentTransferRequests,
  kitchenNoticeKind,
  kitchenNotices,
  menuPeriods,
  orderKitchenNotes,
  partyAllergyGuests,
  routingCellPeriods,
  routingCells,
  seasons,
  specialDayDates,
  specialDays,
} from "./schema/index.js";
export { kitchenAllergyBlockCheck } from "./schema/venue-service/kitchen-allergy.js";
export { KITCHEN_NOTICE_DIRECTIONS } from "./schema/venue-service/kitchen-notices.js";
export {
  KITCHEN_SCREEN_KINDS,
  type StoredKitchenView,
  type StoredKitchenViews,
} from "./schema/venue-service/kitchen-screens.js";
export { ZONE_PAINT_KINDS } from "./schema/venue-service/seasons.js";

export * from "./schema/document-delivery-requests.js";

export * from "./schema/device-invoice-save-operations.js";

export * from "./schema/document-page-reprints.js";

export { EQUIPMENT_NOT_NEEDED, setEquipmentNotNeeded } from "./box-status.js";
export { settings } from "./schema/settings.js";

export {
  defineSettingsDocument,
  decodeSettingsRow,
  readSettings,
  saveSettings,
  replaceTransferredSettings,
} from "./settings.js";
export type {
  HeldRow,
  SettingsParse,
  SettingsDocument,
  SettingsRead,
  SettingsChange,
} from "./settings.js";
export {
  DEPARTMENT_PRINTERS,
  VENUE_PRINTERS,
  VENUE_PRINTER_FIELDS,
  type DepartmentPrinters,
  type VenuePrinters,
} from "./chosen-printers.js";

export * from "./schema/outgoing-mail.js";
export {
  enqueueMail,
  cancelMail,
  reopenMail,
  readMail,
  MAIL_LIFETIME_MS,
} from "./outgoing-mail.js";
export type { MailRequest } from "./outgoing-mail.js";

export { activityLog } from "./schema/activity-log.js";

export { ACTIVITY_KINDS } from "./activity-kinds.js";
export type {
  ActivityKindData,
  ActivityKind,
  ActivityKindRule,
  ActivitySubjectKind,
} from "./activity-kinds.js";
export {
  pruneActivityLog,
  recordActivities,
  recordActivity,
  readActivityForSubject,
  readActivityForPerson,
  readActivityInRange,
} from "./activity-log.js";
export type {
  ActivityInput,
  RecordedActivity,
  ActivityEntry,
  ActivityReadOptions,
} from "./activity-log.js";

export {
  isPreparationSource,
  type PreparationSource,
  VENUE_SETTINGS,
  BUSINESS_DAY_SETTINGS,
  FIRST_DAY_START,
} from "./venue-settings.js";
export {
  RECOVERY_PACK_SETTINGS,
  readPackRecord,
  readPackRecordForSave,
  removePackRecord,
  savePackRecord,
} from "./recovery-pack-record.js";
export type { PackRecord } from "./recovery-pack-record.js";
export type { BankAccount, VenueSettings, BusinessDaySettings } from "./venue-settings.js";

export { dayCutoverChanges } from "./schema/day-cutover-changes.js";
export { dayReports } from "./schema/day-reports.js";
export { returnedRows } from "./schema/returned-rows.js";

export { staffRoles, personStaffRoles } from "./schema/identity/staff-roles.js";

export {
  todayColumns,
  todaySet,
  OFF_FLOOR,
  type TodayRow,
  mergeOf,
  LEFT_MERGE,
  type MergeMember,
} from "./floor-today-columns.js";

export {
  stationPrinterPairs,
  readStationPrinterPairs,
  withPrinter,
} from "./station-printer-list.js";

export {
  foldForUniqueness,
  withFoldedPersonKeys,
  withFoldedPersonChanges,
} from "./schema/identity/fold.js";
export { tableTypes } from "./schema/table-types.js";
