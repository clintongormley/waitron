import type { MiddlewareHandler } from "hono";
import { attachRequestReceiveLimits } from "./request-receive-limits.js";
import { receiveRestoreArchive, type DriveHost } from "./drive-backup-files.js";
import { devDrivesHost } from "./dev-drives-host.js";
import { trimTrailingSlashes } from "./trim-trailing-slashes.js";
import { disarmRestoreDiscard } from "./restore-flow.js";
import { formerMainForReturn, startReturnRecordsDuty } from "./return-records.js";
import type { HeardHoldings } from "./old-box-holdings.js";
import { startResetOrderDuty } from "./reset-order-duty.js";
import { readReplacedResetPhase } from "./replaced-reset.js";
import { mountReturnRecordsApi } from "./return-records-api.js";
import { mountResetOrderApi } from "./reset-order-api.js";
import { CLOUD_STAFF_CERT_FILE, SERVER_PEM_FILE, TAX_OFFICE_DOWNLOADS_DIR } from "@waitron/store";
import {
  boxHostClient,
  boxHostRequests,
  type BoxHostClient,
  type BoxHostRequests,
  type LastOfferedUpgrade,
} from "./box-host-client.js";
import { keepTimeServiceOn } from "./time-service-kept-on.js";
import { timeServiceRetry } from "./time-service-retry.js";
import { boxNameTagJob } from "./box-name-tag.js";
import { createSetupRecoveryPreparation } from "./recovery-preparation.js";
import { createNodeOperationPreparation } from "./node-operation-preparation.js";
import { createLiveModuleOperation } from "./live-module-operation.js";
import type { WaitronModule } from "@waitron/module";
import { createHash } from "node:crypto";
import { reconcileFirstSetupBeforeMode } from "./first-fiscal-mode.js";
import { createFirstSetupModuleHost } from "./module-operation-host.js";
import {
  assertOtherFirstSetupAllowed,
  assertNoStartAgainDeletion,
  readPrivacyContact,
  readRestoreFlowPhase,
  readTaxpayerIdentities,
} from "@waitron/provisioning";
import {
  APPEND_ONLY_CHECK_MS,
  assertAppendOnlyIntact,
  missingBeforeMigration,
  refuseTrading,
  tamperWatchJob,
} from "./append-only-watch.js";
import {
  createAuthorityClockStatus,
  authorityClockAlertSource,
  checkTimeHealth,
  type TimeHealth,
} from "./time-health.js";
import { createCloudArchiveTarget } from "./cloud-archive-target.js";
import { uploadCloudCaptureFile } from "./cloud-backup-upload.js";
import { mountCloudPublic, startStaffListener } from "./cloud-remote.js";
import { startCustomerMenuListener } from "./customer-menu-public.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { cloudConnectionJob } from "./cloud-worker.js";
import { cloudErrorReportsJob, createCloudErrorReports } from "./cloud-error-reports.js";
import { cloudProblemReportsJob, createCloudProblemReports } from "./cloud-problem-reports.js";
import { mountProblemReportApi } from "./problem-report-api.js";
import { writeTunnelConfiguration } from "./cloud-tunnel.js";
import { createContentSuggestionRunner, suggestionsJob } from "./content-suggestion-runner.js";
import { createCloudConnection, loadCloudOrigin, loadCloudSignInCallback } from "./cloud-client.js";
import type { CloudConnectionOptions } from "./cloud-client-types.js";
import { createCloudReplacement } from "./cloud-replacement.js";
import { createCloudRecoveryClient } from "./cloud-recovery.js";
import { currentBackupVerificationTarget } from "./backup-verification-target.js";
import { mountCloudApi } from "./cloud-api.js";
import { mountContentSuggestionsApi } from "./content-suggestions-api.js";
import { liveResourceTypes } from "./live-resources.js";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { eq, inArray } from "drizzle-orm";
import type { Context, Hono } from "hono";
import {
  installChangeFeed,
  subscribeToChanges,
  persistNodeMembershipIfNewer,
  readMembershipTrustSet,
  readNodeMembership,
  openVenueDatabase,
  withTransaction,
  outgoingMail,
  applicationVersion,
  nodes,
  readCloudVenueId,
  readTaxpayer,
  readVenueSettings,
  saveCloudVenueId,
  forgetCloudVenueId,
  type Database,
  type NodeDatabase,
  type SingletonRole,
  type Transaction,
} from "@waitron/db";
import {
  readHandoverRestriction,
  readMirrorLink,
  readNodeMode,
  readNodeModeRow,
  readPairLink,
  setSingletonRole,
} from "@waitron/node-db";
import { askPeerStatus, readVenueAuthority, type SilentReason } from "./boot-peer-check.js";
import { startSpareStore, type SpareStore } from "./spare-store.js";
import {
  copyNeededLink,
  mountLatchBoxStatus,
  takeFirstCopy,
  type FirstCopyStatus,
} from "./spare-copy.js";
import { placeFirstCopy } from "./spare-copy-placement.js";
import { startStoreListener } from "./spare-pipe.js";
import { startSpareFollow } from "./spare-follow.js";
import { startSpareJoin } from "./spare-join.js";
import { runSpareSettings } from "./spare-settings.js";
import { finishPromotedRole } from "./promoted-role.js";
import {
  recordSupersededAtStart,
  closeSupersededOperation,
  repairAtStart,
  runStartPeerCheck,
  type StartPeerCheckOutcome,
} from "./start-peer-check.js";
import {
  credentialProvisioned,
  loadKeyRing,
  readNodeSigningKey,
  readPairSecret,
  venueCredentials,
  type KeyRing,
} from "@waitron/credentials";
import { registerModulePermissions, withPassiveManagementRead } from "@waitron/identity";
import { mountDeviceLiveApi } from "./device-live-api.js";
import { LiveEvents, changeSubscriber, mountLiveApi } from "./live-api.js";
import { backgroundDuties, stopBackgroundDuties } from "./background-duties.js";
import {
  stepDown,
  stepDownForReplacement,
  type StepDownDeps,
  type StepDownRequest,
  type StepDownResult,
} from "./handover-stepdown.js";
import { closeAll } from "./close-all.js";
import { createCardSimulatorSeat } from "./card-simulator.js";
import { StripeReconciler } from "@waitron/payments-stripe";
import {
  type CardProviderContribution,
  type CardProviderRuntimeDeps,
  type CollectionOwners,
  type PaymentProvider,
  type ReaderStatus,
  refreshHeldAlert,
  runDue,
} from "@waitron/payments";
import { recordIncidentOnce, markIncidentHandled, currentIncidentsOf } from "@waitron/core";
import { CARD_PROVIDERS } from "@waitron/composition";
import { applyMigrations, migrationOptionsFor } from "@waitron/migrations";
import { assertOperationalVenue, hasOperationalVenue } from "@waitron/provisioning";
import {
  enabledModules,
  fiscalSlot,
  migrationSetOf,
  modulesWithSets,
  orderedMigrationSets,
  reconcile,
  selectTimeRecordExport,
} from "@waitron/module";
import type { AlertSource, ModuleOperationHost, ModuleRouteContext } from "@waitron/module";
import { DEFAULT_MAX_UPLOAD_BYTES } from "@waitron/media";
import { AppError, builtRelease, type BuiltRelease, readVariable } from "@waitron/shared";
import type { NodeId } from "@waitron/shared";
import {
  ALL_ALERT_CLAIMS,
  ALL_MODULES,
  ALL_MODULE_PERMISSIONS,
  enabledAlertSources,
  enabledFloorAnnotators,
  enabledStaffNoticeSources,
  enabledTableRemovals,
  VENUE_SERVICE,
} from "./modules.js";
import { readModuleConfig, writeModuleConfig, modulesForMigration } from "./module-config.js";
import {
  loadConfig,
  resolveDutyTimings,
  LOG_MAX_BYTES,
  LOG_MAX_FILES,
  type ServerConfig,
} from "./config.js";
import { refuseUnreleasedBuild } from "./release-check.js";
import { assertDeploymentMatches } from "./deployment-guard.js";
import { createDeploymentHolders } from "./deployment-holders.js";
import { promoteMirrorToPrimary, type PromoteRunResult } from "./promote.js";
import type {
  FenceAttestation,
  MirrorPromotionResult,
  PromotionOperationRunner,
  PromoteDeps,
} from "./promote.js";
import { codeOf } from "@waitron/server-kit";
import { createLogger, type Logger } from "./logger.js";
import { withDevMigrationHint } from "./dev-migration-hint.js";
import { createRotatingFileSink, createLogReader, tee } from "./log-file.js";
import { createVerbosityController } from "./verbosity.js";
import { buildHeaderMiddleware } from "./build-header.js";
import { requestIdMiddleware } from "./request-id.js";
import { restartProcess, whenShutdownStarts, SHUTDOWN_DEADLINE_MS } from "./run-server.js";
import { LITESTREAM_SHUTDOWN_TIMEOUT_MS } from "@waitron/stream";
import { unrefTimer, type Timer } from "./unref-timer.js";
import { createOriginAllowlist } from "./allowed-origins.js";
import { requireManagementChangeFromOwnPage } from "./own-page.js";
import { corsForVenue } from "./cors.js";
import { mountDiagnosticsApi } from "./diagnostics-api.js";
import { mountAlertsApi } from "./alerts-api.js";
import { ZONE_REPAIR_ALERT_CLAIM } from "./venue-zone-repair.js";
import { createAlertRegistry } from "./alerts.js";
import {
  appendOnlyRestoredAlertSource,
  awaitingCertAlertSource,
  certificateAlertSource,
  backupAlertSource,
  sealedStateAlertSource,
  firstStartAlertSource,
  type BackupOutcomeHolder,
  batteryAlertSource,
  deviceBatteryAlertSource,
  invoiceDeliveryAlertSource,
  passScreenAlertSource,
  printingAlertSource,
  drawerCloseAlertSource,
  contentSuggestionsAlertSource,
  jobFailingAlertSource,
  stationOutputAlertSource,
  storageAlertSource,
  staffNoticeAlertSource,
} from "./alert-sources.js";
import type { BackupStatus } from "./backup-status.js";
import { createTtlCache } from "./ttl-cache.js";
import { createHealthState, healthApp, type HealthState } from "./health.js";
import { abandonMailClaims, mailSendJob, type MailSenderDeps } from "./mail-sender.js";
import { securityChangeMail } from "./security-change-mail.js";
import { emailChangedMail } from "./email-changed-mail.js";
import { isUnset } from "./env-value.js";
import { roleMembershipMail } from "./role-membership-mail.js";
import { withUnfinishedJoinEnvironment } from "./unfinished-join.js";
import { accountActionMail } from "./account-mail.js";
import { reconcilePassFor, reconcilerAsDuty, reconciliationMoneyGates } from "./reconcile-duty.js";
import { drainJob, reconcileJob } from "./fiscal-jobs.js";
import { stripeAccountResolver, defaultMakeStripe } from "./stripe-account.js";
import { mountWebhook } from "./webhook.js";
import { TradingAdmission } from "./trading-admission.js";
import { moduleRecordGeneration } from "./module-record-generation.js";
import { readZoneContext, validateRetainedZoneClock } from "./venue-zone-context.js";
import { zoneRepairGate } from "./zone-repair-serving.js";
import { mountVenueZoneRepairApi } from "./venue-zone-repair-api.js";
import { mountTillApi } from "./till-api.js";
import { createDiskFullState, noteFullAtStart, watchForDiskFull } from "./disk-full-state.js";
import { mountDiskStopApi } from "./disk-stop-api.js";
import { SPARE_SPACE_BYTES, spareReleased, spareRestorer } from "./spare-space.js";
import { createFreeSpaceState, FREE_SPACE_CHECK_MS, freeSpaceJob } from "./free-space-watch.js";
import { mainServerUrl, mountMainServerApi, mountNodeApi } from "./node-api.js";
import {
  restrictedDownloadDeps,
  restrictedPageRoute,
  type RestrictedPageDeps,
} from "./restricted-page.js";
import { oldBoxDataRoute } from "./old-box-data-page.js";
import { mountOldBoxDataPeerApi } from "./old-box-data-peer-api.js";
import { oneBuildAtATime } from "./old-box-data-turn.js";
import { mountHandoverPage } from "./handover-page-mount.js";
import { createPasswordThrottle } from "./password-throttle.js";
import { startRestricted } from "./restricted-start.js";
import { createHandoverGate } from "./handover-gate.js";
import { mountNodeEnrolApi } from "./node-enrol-api.js";
import { mountPeerStatusApi } from "./peer-status-api.js";
import { mountPrintAgentEnrolApi } from "./print-agent-enrol-api.js";
import { mountHandoverSourceApi } from "./handover-source-api.js";
import { compareFinalCopy } from "./handover-compare.js";
import { mountHandoverDestinationApi } from "./handover-destination-api.js";
import { mountSpareSettingsApi } from "./spare-settings-api.js";
import { mountHandoverActivationApi, postChartToSource } from "./handover-activation.js";
import { readTakenOverFrom } from "./handover-collection.js";
import { mountHandoverPreparationApi } from "./handover-preparation.js";
import { mountHandoverEmergencyApi } from "./handover-emergency-api.js";
import { startHandoverDestinationDuty } from "./handover-destination-duty.js";
import {
  placeAcceptedCopyForStart,
  recordCopyPlaced,
  removePlacedCopies,
} from "./handover-place-copy.js";
import { mountHandoverSourceStartApi } from "./handover-source-start-api.js";
import { mountHandoverStatusApi } from "./handover-status-api.js";
import { mountNodeMembershipApi } from "./node-membership-api.js";
import { openStartupWait, waitForStartupBucket } from "./startup-wait.js";
import {
  deviceClockNoticeSource,
  deviceNoticeSources,
  devicePrinterNoticeSources,
} from "./box-staff-notices.js";
import { clockStartUp, tillClockCheck } from "./clock-start-up.js";
import {
  BOX_EMAIL_CHECK_MS,
  readBoxEmailContext,
  readOpenEmailedIncidents,
  createBoxEmailDuty,
  boxAlertMailJob,
  transientBoxAlertMail,
} from "./box-alert-email.js";
import { createTextEmailSender } from "./text-email.js";
import { mountDeviceApi } from "./device-api.js";
import { createClockWitnessStore } from "./clock-witnesses.js";
import { bootReader } from "./boot-reader.js";
import { clockDisagreesAlertSource } from "./clock-disagrees-alert.js";
import type { IdentityChangeNote } from "@waitron/fiscal";
import { clockUnconfirmedAlertSource, startClockWaiting } from "./clock-unconfirmed-alert.js";
import { clockUnusableAt } from "./clock-unusable.js";
import { mountJoinApi } from "./join-api.js";
import { publishState } from "./live-publish.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import { createPageTestPages } from "./page-test-pages.js";
import { configureDemoPrinter, demoPrinterJob } from "./demo-printer.js";
import { expireInvoiceDeliveryClaims } from "./invoice-delivery.js";
import { readInvoiceDocument, readReceiptEmailDocument } from "./invoice-document.js";
import { saleReceiptLayout } from "./receipt-print.js";
import { readInvoiceEmailPrivacy } from "./invoice-email.js";
import { invoiceMail } from "./invoice-mail.js";
import { recordAttendanceFact } from "./attendance-capture.js";
import { attendanceJob } from "./attendance-loop.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { startTenderRefundResolvers, stopTenderRefundResolvers } from "./tender-refund-sends.js";
import { cardFollowUpJob } from "./card-follow-up.js";
import { boxAlertMail } from "./box-alert-mail.js";
import { attendanceReminderMail } from "./attendance-email.js";
import { mountModulesApi } from "./modules-api.js";
import { mountPaymentsApi } from "./payments-api.js";
import { createCardProviderPool } from "./card-provider-pool.js";
import type { CardProviderPool } from "./card-provider-pool.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";
import { mountThemesApi } from "./themes-api.js";
import { mountReceiptPreviewApi } from "./receipt-preview-api.js";
import { drawLogoRasters } from "./receipt-logo.js";
import { mountManagementApi } from "./management-api.js";
import { mountConfigurationExportApi } from "./configuration-export-api.js";
import { resolveEmailDelivery, resolveMailDeliveryIn, hasSavedSmtp } from "./email-delivery.js";
import { paidEmailRouting } from "./paid-email-routing.js";
import { mountEmailInboxApi } from "./email-inbox-api.js";
import { SERVER_SETTINGS_KEYS } from "./mail-settings.js";
import { mountEmailSettingsApi } from "./email-settings-api.js";
import { mountFiscalCertificateApi } from "./fiscal-certificate-api.js";
import { createCertificateDiagnosisRunner } from "./fiscal-certificate-diagnosis-runner.js";
import { createMailpitClient } from "./mailpit-client.js";
import { createSetupOperationStore } from "./setup-operation.js";
import {
  stageRestoreRequest,
  stageStreamRestore,
  validateArchiveForStaging,
} from "./restore-request.js";
import { stageResetRequest } from "./reset-request.js";
import { boundObjectStore } from "./bounded-store.js";
import { RESTORE_STAGING_DIR } from "./restore-staging-dirs.js";
import { assertOutsideScratchResolved, emptyScratch } from "./scratch.js";
import { refuseUnactivatedEmergencyCopy } from "./emergency-copy-placement.js";
import { previewRecoveryArchive, previewRecoveryStream } from "./recovery-backup-preview.js";
import { errnoOf } from "./errno.js";
import { deleteBackupRoomNote } from "./backup-room-note.js";
import { recordUnconfirmedStart, recordUnexpectedStop } from "./stop-alert.js";
import {
  hasReplacementMark,
  writeReplacementMark,
  writeRestartMark,
  type PreviousStop,
} from "./stop-mark.js";
import { mountReplacementHold } from "./replacement-hold.js";
import {
  clearStagedConfigurationImport,
  readStagedConfigurationImport,
  stageConfigurationImportFile,
} from "./configuration-import.js";
import {
  importConfigurationTables,
  validateConfigurationBundle,
} from "./configuration-transfer.js";
import { createFiscalReadinessStore } from "./fiscal-readiness.js";
import { fiscalReadinessInput, submitFiscalReadiness } from "./fiscal-readiness-runner.js";
import { moduleCoreServices } from "./parties.js";
import { mountMenuApi } from "./menu-api.js";
import { translationContextFor } from "./menu-api-deps.js";
import { mountUnitsApi } from "./units-api.js";
import { mountPurchasingApi } from "./purchasing-api.js";
import { mountReportApi, resolveVenueClock } from "./report-api.js";
import { mountTaxOfficeApi, taxOfficeMonthSource } from "./tax-office-api.js";
import { createTaxOfficeMonthBuilds } from "./tax-office-month-builds.js";
import { lowestFreeBytes } from "./start-space.js";
import { mountInvoiceCustomerDataApi } from "./invoice-customer-data-api.js";
import { mountOrdersApi } from "./orders-api.js";
import { mountWorkforceApi, WORK_TIME_RULES_NOT_FOUND } from "./workforce-api.js";
import { mountManagementAttendanceApi } from "./management-attendance-api.js";
import { mountScheduleApi } from "./schedule-api.js";
import { mountMeApi } from "./me-api.js";
import { mountPersonalDataExportApi, personalDataServerParts } from "./personal-data-export-api.js";
import { mountBoxJoinApi, mountBoxJoinPersonApi } from "./box-join-api.js";
import { createBoxJoinRequests } from "./box-join-requests.js";
import { mountMembershipRemovalApi } from "./membership-removal-api.js";
import { mountOldBoxDataDownloadApi } from "./old-box-data-download-api.js";
import { assertBuiltApp, mountBuiltApps } from "./spa-api.js";
import { mountSetup } from "./setup-api.js";
import { MAX_RESTORE_UPLOAD_BYTES } from "./setup-request-fields.js";
import { createBoxJoinAttempt } from "./box-join-attempt.js";
import { createSetupClockSet, raiseSetupClockSteps } from "./setup-clock-set.js";
import { provisionVenue, recoverProvisionedVenue, venueModuleConfig } from "./provision.js";
import { seedInstalledDemo } from "./demo-seed.js";
import {
  alertSourcesFor,
  certificateDutiesEnabled,
  fiscalDrainEnabled,
  runFiscalDrain,
} from "./onboarding-policy.js";
import { certificateReminderJob } from "./certificate-reminder-worker.js";
import { certificateReminderMail } from "./certificate-reminder-mail.js";
import { resetBeforeFirstDrain } from "./restart-reset.js";
import { fiscalReconciliationJob } from "./fiscal-reconciliation.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { refundProvidersOf } from "./bill-refunds.js";
import { adoptFromPrimary, type AdoptDeps } from "./adopt.js";
import { rememberCheckedAddressesIn, type BoxLookup } from "./mirror-bundle-fetch.js";
import { establishNodeIdentity } from "./node-identity.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { writeTradingEnv, type TradingConfig } from "./trading-config.js";
import { readPendingAdoption, runFinishAdoption } from "./finish-adoption.js";
import { mountDiscovery } from "./discovery-api.js";
import { mountGuidePages } from "./guide-pages.js";
import {
  declarationRoot,
  type KeptDeclarations,
  mountDeclarationPages,
} from "./declaration-pages.js";
import { keepRunningDeclaration, keptDeclarationsReader } from "./keep-declaration.js";
import {
  startMdnsResponder,
  VENUE_NAME_GIVE_WAY_AFTER_MS,
  watchVenueName,
  type VenueNameState,
  type MdnsResponder,
  type MdnsSocket,
} from "./mdns.js";
import { countAsOwnAddresses, type MdnsQuerySocket } from "./box-lookup.js";
import { ownInterfaceAddresses, requestProvenFromBox } from "./request-from-box.js";
import { BOX_HOSTNAME, BOX_LEAF_HOSTNAMES, boxHostnameFor, leafHostnamesFor } from "./box-name.js";
import { createJobRunner } from "./job-runner.js";
import { menuActivationJob } from "./menu-activation.js";
import { owedReceiptJob } from "./owed-receipts.js";
import { dailyReportMail } from "./daily-report-mail.js";
import { monthlyHoursReminderMail } from "./monthly-hours-reminder.js";
import { closeOfDayJob } from "./close-of-day.js";
import { housekeepingJob } from "./housekeeping.js";
import { listBoxIpv4 } from "./box-reach.js";
import {
  ensureBoxSecrets,
  caCertPath,
  ensureLeaf,
  mintedBoxLeaf,
  tightenTlsDir,
  writeCredentialsRing,
} from "./box-secrets.js";
import { resolveTradingTls } from "./trading-tls.js";
import {
  assertRestoredMembershipReadable,
  deferFirstStart,
  readBucketTerm,
  runFirstStart,
} from "./rebuild-first-start.js";
import { landingHostFor, startLandingListener } from "./landing-listener.js";
import { closeListener } from "./close-listener.js";
import { adminShutdownDuties } from "./admin-shutdown-duties.js";
import { clearShutdownMark, hasShutdownMark } from "./admin-shutdown-hold.js";
import { mountBoxStatusApi } from "./box-status.js";
import { mountBoxHealthApi } from "./box-health-api.js";
import { createHostPlaces, mountBoxHostApi } from "./box-host-api.js";
import { collectBoxHealth } from "./box-health.js";
import { sharedClockServiceReading, timeServiceReader } from "./clock-service-reading.js";
import { CLOCK_WATCH_MS, createClockWatch, clockWatchJob } from "./clock-watch.js";
import { clockCorrection, clockStanding, latestClockStepFor } from "./clock-correction.js";
import {
  identityChangeBlocked,
  identityChangeBlockedAlertSource,
} from "./identity-change-alert.js";
import {
  deleteLeftoverIdentityChangeNote,
  identityChangeOpening,
  servesAlone,
} from "./identity-change-opening.js";
import { deleteIdentityChangeNote, readIdentityChangeNote } from "./identity-change-note.js";
import { startClockCheck, startClockState } from "./start-clock-check.js";
import { gateSeatOnStartClock, startClockGateHolds } from "./start-clock-gate.js";
import { clockSyncAlertSource } from "./clock-sync-alert.js";
import { createStagingTurn } from "./backup-staging-turn.js";
import { readDiskUsage, type DiskUsage } from "./disk-usage.js";
import { createSpaceFreer, surveyLeftovers, type LeftoverDeps } from "./free-space-now.js";
import { venueDiskFullMiddleware } from "./boot-failure.js";
import { freeBytes, type Statfs } from "./free-bytes.js";
import { createStaffNoticeLog, readStaffNoticesInTurns } from "./staff-notices.js";
import { mountBoxRetireApi } from "./box-retire.js";
import { mountBackupRecoveryPackMakeApi } from "./backup-recovery-pack-api.js";
import { loadRecoveryPackFonts } from "./invoice-font.js";
import { withRecoveryLock } from "./recovery-lock.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { mountBackupApi } from "./backup-api.js";
import { WaitingMasterKeyHolder } from "./waiting-master-key.js";
import {
  createSealedStateRefresher,
  readSealingKeyFrom,
  sealedStateJob,
  type SealedStateStatus,
} from "./sealed-state.js";
import {
  loadBackupSettings,
  loadNumberedBackupKey,
  loadRecoveryKey,
  loadUsableBackupKey,
} from "./backup-config.js";
import { readArchiveSettingsWithMeta } from "./archive-settings.js";
import { createBackupRoomHooks } from "./backup-deletion-alert.js";
import { recordStartDeletions } from "./start-backup-room-record.js";
import { lowSpaceBackupDeletion, runningLocalBackends } from "./low-space-backups.js";
import { BackupSupervisor, backupsJob } from "./backup-supervisor.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { keyRingVariables, loadBoxEnv } from "./box-env.js";
import { readOnlyGate } from "./read-only-gate.js";
import { isReadOnlyExempt } from "./read-only-exemptions.js";
import { isFenced } from "./membership-fence.js";
import { endMirrorViewer } from "./mirror-session.js";
import { spareReadGate } from "./spare-read-gate.js";
import {
  MAIN_ASK_INTERVAL_MS,
  MAIN_SILENT_MS,
  startMainSilenceWatch,
  type MainAskResult,
  type MainSilenceWatch,
} from "./main-silence-watch.js";
import { readSelectedCopy, readStagedCopy } from "./handover-copy-selection.js";
import { peerKeyOf, signAsThisBox } from "./handover-signing.js";
import { acceptMembershipDocument, servingPrimaryNodeId, standingOf } from "@waitron/membership";
import { fetchPeerMembershipDocument, reconcileMembershipOnBoot } from "./membership-reconcile.js";
import { readFilingModule } from "./node-config.js";
import { offeredOperationDescriptionDefault } from "./operation-description-default.js";
import type { TradingContext } from "./trading-context.js";
import { readVenueContentLanguagePolicy, readVenueLocale } from "./venue-locale.js";
import { readVenueTimeZone } from "./venue-time-zone.js";
import { makeFiscalBackend, systemClock } from "./till-backend.js";
import { buildServeOptions, watchTlsFiles } from "./tls.js";
import {
  readStartupBucket,
  type BucketReplacement,
  StreamHost,
  streamService,
  type StreamHostDeps,
} from "./stream-host.js";
import { mountStreamApi, settingsBucketProbe } from "./stream-api.js";
import { createTurns } from "./backup-turns.js";
import { replaceBackupSettings } from "./backup-env-writer.js";
import { createS3FolderStore, prepareBucketEncryption, type BucketConfig } from "@waitron/stream";
import { Server as HttpsServer } from "node:https";
import "./errors.js";

export interface StartedServer {
  health: HealthState;
  /**
   * Promote a read-only mirror to the venue's primary in-process, then restart into `mode=primary`.
   * Present only in mirror mode. Refuses without a fence attestation (`promotion.fence_not_attested`).
   */
  promoteMirrorToPrimary?: (
    attestation: FenceAttestation,
    withModuleOperations?: PromotionOperationRunner,
    /** Awaited after the promotion and before the restart is scheduled; a failure still restarts. */
    beforeRestart?: () => Promise<void>,
  ) => Promise<MirrorPromotionResult>;
  /**
   * Resolves once background work has stopped, the listeners are closed, every password reset the
   * management API answered has written its token and read the mail settings for its email (the send
   * itself is not waited for) and the venue store is closed; rejects if any of that fails.
   */
  close(): Promise<void>;
  /**
   * Present when the start answered while it waited for its peers: settles when the rest of the
   * start has finished, and rejects with the error that failed it.
   */
  fullyStarted?: Promise<void>;
  markRestart?: () => Promise<void>;
}

/** The mode-specific half of `close()` (see `makeStartedServer`). */
interface BootTeardown {
  stopWork: () => Promise<void>;
  /**
   * Waits for the token writes of the password resets the management API answered and for their
   * emails' mail-settings reads, not for the sends.
   */
  settleRequests: () => Promise<void>;
  closePools: () => Promise<void>;
}

/**
 * Next to the bundle, where `scripts/copy-migrations.mjs` puts them. Run from source this resolves to
 * a directory that does not exist; `WAITRON_MIGRATIONS_DIR` is the from-source route. `fileURLToPath`,
 * not `.pathname`: a path containing a space would otherwise arrive percent-encoded.
 *
 * Exported so `boot.test.ts` can assert this exact value is absolute and named `drizzle`.
 */
export const DEFAULT_MIGRATIONS_ROOT = fileURLToPath(new URL("drizzle", import.meta.url));

/**
 * The default store for the box's self-signed cert and generated secrets, beside the server entry
 * point. `WAITRON_STATE_DIR` overrides it. The from-source default is gitignored because it holds
 * SECRETS.
 */
export const DEFAULT_STATE_ROOT = fileURLToPath(new URL("state", import.meta.url));

/**
 * The upper bound on a single product-image upload, in bytes: how large an upload the server will
 * buffer. A constant rather than config: it is a DoS ceiling, not an operator knob.
 */
export const MAX_UPLOAD_BYTES = DEFAULT_MAX_UPLOAD_BYTES;

/** The payments this box's card sweep may resolve: its own, those of the boxes it took over from
 * (`readTakenOverFrom`), and the rows naming no box only while it is the venue's singleton primary.
 *
 * Exported for a direct test (`boot-pending-sweep.test.ts`). */
export function sweepOwners(
  nodeId: NodeId,
  role: SingletonRole,
  takenOverFrom: readonly NodeId[],
): CollectionOwners {
  return { nodeId, takenOverFrom, unowned: role === "primary" };
}

/**
 * The card follow-up job enumerates the demo/prepare simulator (if one was built),
 * plus every pooled card provider this taxpayer has a sealed credential for. A provider with no sealed
 * credential is not swept: its `resolvePending` would only fail on the missing credential.
 *
 * Exported for a direct test (`boot-pending-sweep.test.ts`). */
export function connectedCardProviderSweep(deps: {
  db: Database;
  pool: CardProviderPool;
  contributions: readonly Pick<CardProviderContribution, "providerId" | "credentialPurpose">[];
  simulator: PaymentProvider | undefined;
}): () => Promise<readonly PaymentProvider[]> {
  return async () => {
    const out: PaymentProvider[] = [];
    if (deps.simulator !== undefined) out.push(deps.simulator);
    const purposes = [...new Set(deps.contributions.map((c) => c.credentialPurpose))];
    if (purposes.length > 0) {
      const held = await withTransaction(deps.db, async (tx) => {
        const rows = await tx
          .select({ purpose: venueCredentials.purpose })
          .from(venueCredentials)
          .where(inArray(venueCredentials.purpose, purposes));
        return new Set(rows.map((r) => r.purpose));
      });
      for (const c of deps.contributions) {
        if (!held.has(c.credentialPurpose)) continue;
        out.push(await deps.pool.get(c.providerId));
      }
    }
    return out;
  };
}

const listenerBindFailures = new WeakMap<ReturnType<typeof serve>, Error>();

/**
 * Bind the one HTTP listener and wire its listen-failure handler. Called LAST in each branch, so the
 * mounted app is complete before it binds.
 */
function startListening(
  config: ServerConfig,
  app: Hono,
  now: () => Date,
  log: Logger,
): ReturnType<typeof serve> {
  let bound = false;
  // "listening" is logged from `serve`'s `listeningListener`, not after this call: the socket binds
  // asynchronously, after `serve()` has returned.
  const server = serve(
    buildServeOptions(
      { fetch: app.fetch, port: config.httpPort, hostname: config.httpHost },
      config.tls,
    ),
    (info) => {
      bound = true;
      log("info", "server.listening", { port: info.port, environment: config.environment });
    },
  );
  // A bind failure arrives here AFTER `startServer` has returned, so unlike every other boot failure
  // it cannot escape as a rejection; logging and exiting here keeps the same fail-loud posture.
  // `bound` keeps a later, unrelated 'error' on a healthy listener from exiting the process as a
  // bind failure.
  server.on("error", (error: NodeJS.ErrnoException) => {
    /* v8 ignore start */
    if (bound) return;
    /* v8 ignore stop */
    listenerBindFailures.set(server, error);
    const failure = new AppError("server.listen_failed", {
      port: config.httpPort,
      // `code` is optional on the error TYPE; the fallback is type-required.
      /* v8 ignore start */
      code: error.code ?? "unknown",
      /* v8 ignore stop */
    });
    // Exit from the write's completion callback: on a pipe stdout writes are asynchronous, so exiting
    // straight after `log(...)` can drop the line. `process.exitCode` alone is not enough while the
    // background loop keeps the process alive.
    createLogger((line) => process.stdout.write(line, () => process.exit(1)), now)(
      "error",
      failure.code,
      failure.params,
    );
  });
  if (config.tls && server instanceof HttpsServer) {
    watchTlsFiles(server, config.tls, new URL(config.managementOrigin).hostname, () =>
      log("error", "cloud.certificate_reload_failed"),
    );
  }
  return server;
}

/** Bind a TRADING listener over the box's own minted leaf: an operator `WAITRON_TLS_*` still wins,
 * and a leaf-less box keeps plain HTTP. Every trading bind goes through here so none can fall back to
 * plain HTTP and break phones that already trust the leaf. The setup bind uses the secrets it has
 * just ensured instead. */
export function startTradingListener(
  config: ServerConfig,
  app: Hono,
  now: () => Date,
  log: Logger,
): ReturnType<typeof serve> {
  return startListening({ ...config, tls: resolveTradingTls(config) }, app, now, log);
}

/**
 * The `StartedServer` every mode returns, with the shared `close()` sequence written once. `close()`
 * is idempotent, and stops advertising `waitron.local` before anything else comes apart.
 */
function makeStartedServer(
  server: ReturnType<typeof serve>,
  health: HealthState,
  log: Logger,
  teardown: BootTeardown,
  mdns: Pick<MdnsResponder, "stop">,
  landing: { close(): Promise<void> } | undefined,
  promoteMirrorToPrimary?: StartedServer["promoteMirrorToPrimary"],
): StartedServer {
  // Checked and set before the first `await`, so a second concurrent `close()` returns at once
  // rather than repeating the sequence; it does not wait for the first to finish.
  let closed = false;
  return {
    health,
    ...(promoteMirrorToPrimary === undefined ? {} : { promoteMirrorToPrimary }),
    close: async () => {
      if (closed) return;
      closed = true;
      await mdns.stop().catch(() => {});
      await closeAll([
        teardown.stopWork,
        // closeListener drops idle keep-alive sockets (then all, after a grace) so this resolves —
        // Node's server.close() otherwise waits forever on the setup page's poll connection.
        async () => {
          await closeListener(server);
          const failure = listenerBindFailures.get(server);
          if (failure !== undefined) throw failure;
        },
        teardown.settleRequests,
        () => landing?.close().catch(() => {}),
        teardown.closePools,
      ]);
      log("info", "server.stopped");
    },
  };
}

/** Test seams; production leaves them unset. */
export interface StartServerSeams {
  timings?: Parameters<typeof resolveDutyTimings>[0];
  stream?: Pick<StreamHostDeps, "walLimitBytes" | "spawn" | "store" | "mainCheckIntervalMs">;
  appendOnlyWatch?: { intervalMs?: number };
  /** The spare file's size; defaults to SPARE_SPACE_BYTES. */
  spareBytes?: number;
  /** Shares its filesystem reader with the spare-room check and request error boundary. */
  freeSpaceWatch?: { intervalMs?: number; statfs?: Statfs };
  testClock?: ModuleOperationHost["testClock"];
  /** Replaces `requestFromBox`, the check for what a request from the box only withholds. */
  requestFromBox?: (c: Context) => boolean;
  /** Replaces `requestProvenFromBox`, the fail-closed check for what only the box may do. */
  requestProvenFromBox?: (c: Context) => boolean;
  /** The box's clock service; unset, the server talks to the host's socket. */
  boxHost?: BoxHostClient;
  /** The box's host requests; unset, the server talks to the host's socket. */
  boxHostRequests?: BoxHostRequests;
  /** Hands a test the main app every route is registered on; production leaves it unset. */
  observeApp?: (app: Hono) => void;
  /** Every card provider the till and the card sweeps reach, built on the server's own handle. */
  cardPool?: (deps: { db: Database }) => CardProviderPool;
  /** The full start's stepdown, for a test that mounts its own route behind the handover gate. */
  stepdown?: {
    mount(app: Hono, stepDown: (request: StepDownRequest) => Promise<StepDownResult>): void;
  };
  /**
   * Stands in for the start check on a box that is not a mirror. A suite sets it, saying why at the
   * site, when its chart lists a joined box that is not running. `superseded` takes the restricted
   * start only with a `successorNodeId`; with `null` it takes Ruling R7's path, where only a held
   * chart that fences this box stops it from selling.
   */
  peerCheck?: () => Promise<StartPeerCheckOutcome>;
  /**
   * How often a waiting start asks again, the total bucket wait, and whether a carry-on request
   * counts as reaching it over HTTPS (tests serve plain HTTP).
   */
  waitingStart?: { intervalMs?: number; bucketWaitMs?: number; secure?: (c: Context) => boolean };
  /** What this build's release stamp says; unset, the stamp `builtRelease()` reads. */
  builtRelease?: BuiltRelease;
  /** The folder holding the running release's declaration; unset, `declarationRoot()`. */
  declarationRoot?: string;
  /** The mDNS responder's socket; unset, the real multicast one. */
  mdnsSocket?: () => MdnsSocket;
  /**
   * The socket a setup or pre-production main box's trading start asks whether another box answers
   * `waitron.local`.
   */
  mdnsQuerySocket?: () => MdnsQuerySocket;
  /** Draws the delay between those asks; unset, `Math.random`. */
  venueNameAskRandom?: () => number;
  /** The steady clock a pre-production main box times its give-way window on; unset, `performance.now`. */
  venueNameClock?: () => number;
  /**
   * Resolves another box's name for the setup routes, adopt, the start check and the store pipe;
   * unset, `lookupBoxName`.
   */
  boxLookup?: BoxLookup;
  /**
   * This box's addresses as a new box's join request sends them to the main box; unset, the
   * configured box addresses or its interface addresses.
   */
  joinAddresses?: () => string[];
  /**
   * Takes every restart a start asks for, so a test running servers in its own process is not
   * stopped: `"restart"` where production calls `restartProcess`, `"signal"` where it sends itself
   * SIGTERM.
   */
  restart?: (kind: "restart" | "signal") => void;
  /** The entry point runs the staged venue wipe before starting this server again. */
  resetOnRestart?: true;
  previousStop?: PreviousStop;
  /** Awaited by the joining spare's first-copy job before each attempt. */
  spareCopy?: { hold?: Promise<void> };
  spareSettings?: { checkMs?: number; retryMs?: number };
  /** A spare's watch on its main box: how often it asks, how long until silent, and the ask. */
  mainSilence?: {
    intervalMs?: number;
    silentAfterMs?: number;
    ask?: () => Promise<MainAskResult>;
  };
  /** The folder the host mounts USB drives under; unset, `STORAGE_DRIVES_ROOT`. */
  drivesRoot?: string;
}

/**
 * The one place the real implementations meet.
 *
 * Boot failures ESCAPE, deliberately: invalid config, an unloadable key ring, a failed migration or
 * a venue database it cannot open reject this call, or, for a box that answered while it waited for
 * its peers, the returned server's `fullyStarted`, and the caller decides. A host that boots
 * half-configured and retries in the background is a host whose operator believes it is working.
 */
export async function startServer(
  env: Record<string, string | undefined>,
  base: NodeJS.ProcessEnv = {},
  seams: StartServerSeams = {},
): Promise<StartedServer> {
  const undoOnFailure: Array<() => Promise<void>> = [];
  const beforeClose: Array<() => Promise<void>> = [];
  let waiting: StartedServer | undefined;
  let announced: () => void = () => {};
  const waitBegan = new Promise<void>((resolve) => (announced = resolve));
  const booted = bootServer(env, base, seams, undoOnFailure, beforeClose, (whileWaiting) => {
    waiting = whileWaiting;
    announced();
  })
    .then((server) => closingAlso(server, beforeClose))
    .catch(async (error: unknown) => {
      // Newest first, so anything that runs on the venue store stops before the store closes. An undo
      // that fails is dropped: the boot's own error is the one the supervisor has to see.
      for (const undo of undoOnFailure.reverse()) {
        try {
          await undo();
        } catch {
          // Dropped; see above.
        }
      }
      throw error;
    });
  await Promise.race([booted, waitBegan]);
  if (waiting === undefined) return await booted;
  // A box that waits for its peers has started: it answers while the rest of its start waits.
  const whileWaiting = waiting;
  let current: StartedServer = whileWaiting;
  const fullyStarted = booted.then((server) => {
    current = server;
  });
  // The caller that starts the process reads the failure; this only keeps it from being unhandled.
  const continued = fullyStarted.catch(() => {});
  return {
    health: whileWaiting.health,
    fullyStarted,
    markRestart: async () => current.markRestart?.(),
    close: async () => {
      await closeAll([...beforeClose, () => whileWaiting.close()]);
      // A shutdown after the wait ended waits for the rest of the start, up to the shutdown deadline.
      await continued;
      await current.close();
    },
  };
}

/** `server`, whose `close()` first runs each of `beforeClose` in turn, closing it even when one fails. */
function closingAlso(
  server: StartedServer,
  beforeClose: Array<() => Promise<void>>,
): StartedServer {
  return { ...server, close: () => closeAll([...beforeClose, () => server.close()]) };
}

/**
 * Throws `node.state_missing` when node.db holds neither a role group nor a signing key for this box,
 * and the held chart lists it in any standing but `serving-primary`, or with another box as
 * `serving-primary`. A key row this box's ring cannot open throws as `readNodeSigningKey` does.
 */
async function refuseLostNodeState(
  db: Database,
  node: NodeDatabase,
  ring: KeyRing,
  nodeId: string,
): Promise<void> {
  if ((await readNodeModeRow(node, nodeId)) !== null) return;
  const held = await readNodeMembership(db);
  if (held === null) return;
  const standing = standingOf(held, nodeId);
  if (standing === undefined) return;
  if (standing === "serving-primary" && servingPrimaryNodeId(held) === nodeId) return;
  if ((await readNodeSigningKey(node, ring, nodeId)) !== null) return;
  throw new AppError("node.state_missing", {});
}

/**
 * `startServer`'s body. Whatever it starts that must be stopped if a later step throws is pushed onto
 * `undoOnFailure`; nothing there runs once it has returned a server, whose own `close()` takes over.
 * What `beforeClose` holds runs before the returned server's own `close()`, whichever mode returned
 * it, so it must leave the server able to finish closing.
 */
async function bootServer(
  startEnv: Record<string, string | undefined>,
  base: NodeJS.ProcessEnv,
  seams: StartServerSeams,
  undoOnFailure: Array<() => Promise<void>>,
  beforeClose: Array<() => Promise<void>>,
  announceWaiting: (whileWaiting: StartedServer) => void,
): Promise<StartedServer> {
  const env = await withUnfinishedJoinEnvironment(startEnv, DEFAULT_STATE_ROOT);
  const now = () => new Date();
  const config = loadConfig(env, DEFAULT_MIGRATIONS_ROOT, DEFAULT_STATE_ROOT);
  refuseUnreleasedBuild(config.environment, seams.builtRelease ?? builtRelease());
  await assertOutsideScratchResolved(config.stateDir, config.venueDir, "WAITRON_VENUE_DIR");
  await assertOutsideScratchResolved(config.stateDir, config.logDir, "WAITRON_LOG_DIR");
  const timings = resolveDutyTimings(seams.timings);
  // Each configured built-SPA directory must hold an `index.html`; checked before the store is opened
  // or migrations run, and in both modes, so a wrong or never-built dir fails the boot loudly.
  if (config.dashboardAppDir !== undefined) {
    assertBuiltApp(config.dashboardAppDir, "WAITRON_DASHBOARD_APP_DIR");
  }
  if (config.tillAppDir !== undefined) {
    assertBuiltApp(config.tillAppDir, "WAITRON_TILL_APP_DIR");
  }
  if (config.setupAppDir !== undefined) {
    assertBuiltApp(config.setupAppDir, "WAITRON_SETUP_APP_DIR");
  }
  await assertNoStartAgainDeletion(config.venueDir);
  let moduleConfig: import("@waitron/module").ModuleConfig = { overrides: new Map() };
  const verbosity = createVerbosityController({ defaultLevel: "info", now });
  const stdoutSink = (line: string) => process.stdout.write(line);
  // Stdout only: it reports that the file sink has failed.
  const stdoutLog = createLogger(stdoutSink, now);
  // Logging never throws into a request path: a lost log directory loses the file, not the sale.
  const fileSink = createRotatingFileSink(
    { dir: config.logDir, maxBytes: LOG_MAX_BYTES, maxFiles: LOG_MAX_FILES },
    () => stdoutLog("warn", "log.file_unavailable"),
  );
  const reader = createLogReader({ dir: config.logDir, maxFiles: LOG_MAX_FILES });
  // The two halves are deliberately NOT filtered alike. The FILE half masks URL credentials, because
  // the recovery page serves that file's tail to anyone on the venue's LAN with no login. The STDOUT
  // half is left whole: it is the installer's channel, reachable only with a shell on the box, and
  // masking it would erase the difference between a wrong password and none at all. Pinned by
  // `recovery-surface.test.ts` → "the caught error's own words on the page". That is `redactSecrets`
  // alone: the personal-data mask runs in `createLogger`, before the split, so it applies to both.
  const log = createLogger(tee(stdoutSink, fileSink), now, () => verbosity.current());
  const hostClient = seams.boxHost ?? boxHostClient();
  const localHostRequests = seams.boxHostRequests ?? boxHostRequests();
  const hostPlaces = createHostPlaces();
  const drives: DriveHost = {
    requests: localHostRequests,
    places: hostPlaces,
    root: seams.drivesRoot,
  };
  const setupDrives = devDrivesHost(config.devMode, env, drives);
  const boxHost = keepTimeServiceOn(hostClient, log, now);
  const timeServiceSynchronised = timeServiceReader(boxHost);
  let setupKeyRing: ReturnType<typeof loadKeyRing> | undefined;
  // Built in setup mode, once the log exists, before any setup route is mounted.
  let setupClockSet: ReturnType<typeof createSetupClockSet> | undefined;
  const firstSetupHost = createFirstSetupModuleHost({
    testClock: seams.testClock,
    ...(config.node === undefined
      ? { setBoxClock: (request, person) => setupClockSet!(request, person) }
      : {}),
    timeServiceSynchronised,
    database: () => db,
    environment: env,
    stateDir: config.stateDir,
    venueDir: config.venueDir,
    modules: ALL_MODULES,
    moduleConfig: () => moduleConfig,
    freezeConfiguration: async (request, newTaxpayer) => {
      if (setupKeyRing === undefined) throw new AppError("setup.not_ready", {});
      const staged = await readStagedConfigurationImport(config.stateDir, setupKeyRing);
      if (
        staged === null ||
        staged.bundle.venue.country !== request.country ||
        (!newTaxpayer && staged.bundle.venue.taxId !== request.taxId)
      )
        throw new AppError("setup.request_invalid", { field: "configurationImport" });
      if (newTaxpayer && staged.bundle.venue.taxId === request.taxId)
        throw new AppError("setup.request_invalid", { field: "taxId" });
      return { digest: createHash("sha256").update(staged.artifact).digest("hex"), newTaxpayer };
    },
    assertClaimAllowed: async () => {
      if ((await readTaxpayerIdentities(db)).length > 0 || (await hasOperationalVenue(db)))
        throw new AppError("setup.attempt_conflict", {});
    },
  });
  const availableModules = firstSetupHost.modules;
  const cloudOrigin = loadCloudOrigin(env);
  const cloudSignInCallback =
    config.environment === "production"
      ? undefined
      : loadCloudSignInCallback(env, config.managementOrigin);
  const cloudAccountSignIn: CloudConnectionOptions["signIn"] = cloudSignInCallback
    ? {
        callback: cloudSignInCallback,
        readProfile: () =>
          withTransaction(db, async (tx) => {
            const owner = await readTaxpayer(tx);
            if (!owner) throw new AppError("cloud.request_invalid", {});
            const { doc } = await readVenueSettings(tx);
            const trim = (field: string | null) => field?.trim() ?? "";
            return [
              owner.country.trim(),
              doc.name.trim(),
              [
                trim(doc.addressLine1),
                trim(doc.addressLine2),
                trim(doc.postalCode),
                trim(doc.city),
                trim(doc.province),
              ],
              owner.taxId.trim(),
              owner.legalName.trim(),
            ];
          }),
      }
    : undefined;
  const cloudVenue = {
    readVenueId: () => readCloudVenueId(db),
    readVenueName: async () => (await readVenueSettings(db)).doc.name,
    recordVenueId: (id: string) => withTransaction(db, (tx) => saveCloudVenueId(tx, id)),
    forgetVenueId: () => withTransaction(db, forgetCloudVenueId),
  };
  // The addresses this box tells the LAN to reach it on: the leaf's IP SANs, discovery's URLs and the
  // mDNS answers all read this one resolver.
  //
  // It does NOT keep them agreeing over time: the leaf is minted once and reused (except on the first
  // start after a restore, `rebuild-first-start.ts`), while discovery and mDNS resolve per request.
  // Changing `WAITRON_BOX_ADDRESSES` on a box that already holds `<stateDir>/tls/server.pem` moves the
  // QR and mDNS answers to an address the certificate does not cover. Set it on the FIRST boot of a
  // state dir, or discard the `tls/` files to re-mint.
  const boxAddresses = (): string[] => config.boxAddresses ?? listBoxIpv4();
  countAsOwnAddresses(config.boxAddresses ?? []);
  // Before any surface that gates on a management session is mounted, in either mode.
  registerModulePermissions(ALL_MODULE_PERMISSIONS);
  try {
    await writeTunnelConfiguration(config.tunnelControlDir);
  } catch (error) {
    log("error", "cloud.refresh_failed", { errorCode: codeOf(error) });
  }
  // Before either placement and any open of venue.db, which would switch a file not in WAL mode.
  await refuseUnactivatedEmergencyCopy(config.venueDir, config.node?.nodeId);
  // Both placements run here and not in entry so that `startServer`-based starts and the dev entry
  // place too. It follows entry's ahead check, whose close drains the old file's -wal before placing
  // removes it (pinned in `boot.place-copy.test.ts`). A box with no identity has no node id to read
  // an operation by, and nothing is placed.
  if (config.node !== undefined)
    await placeFirstCopy({
      stateDir: config.stateDir,
      venueDir: config.venueDir,
      nodeId: config.node.nodeId,
      log,
    });
  const placement =
    config.node === undefined
      ? null
      : await placeAcceptedCopyForStart({
          venueDir: config.venueDir,
          stateDir: config.stateDir,
          nodeId: config.node.nodeId,
          log,
        });
  // Before ANY write, including migrations: a host pointed at another environment's database must
  // stop here. A short-lived open, closed before `applyMigrations` opens the directory itself.
  const stampProbe = await openVenueDatabase(config.venueDir);
  let migrationModules: readonly WaitronModule[] = availableModules;
  let letGoOfCheckedAddresses: () => Promise<void>;
  try {
    // The first moment this start holds a node handle.
    if (placement?.kind === "copy_placed_owed") {
      await recordCopyPlaced({
        node: stampProbe.node,
        nodeId: config.node!.nodeId,
        stateDir: config.stateDir,
        operationId: placement.operationId,
        log,
      });
    } else if (config.node !== undefined) {
      await removePlacedCopies({
        node: stampProbe.node,
        nodeId: config.node.nodeId,
        stateDir: config.stateDir,
        log,
      });
    }
    // Only once this process holds the venue folder: a second process must not delete a running
    // process's restore working folders.
    await emptyScratch(config.stateDir, log);
    // In every mode: a mirror skips the start's peer check but still asks the main box later.
    letGoOfCheckedAddresses = await rememberCheckedAddressesIn(config.stateDir, (error) =>
      log("warn", "mirror.checked_address_unsaved", { errorCode: codeOf(error) }),
    );
    undoOnFailure.push(letGoOfCheckedAddresses);
    // Before the server's own close, which gives up the venue folder: an address kept by a call
    // still running while it closes then stays in memory, never written into a folder not held.
    beforeClose.push(letGoOfCheckedAddresses);
    await reconcileFirstSetupBeforeMode(config, firstSetupHost.store);
    await assertDeploymentMatches(
      stampProbe.venue,
      config.environment,
      availableModules.flatMap((module) => (module.fiscal === undefined ? [] : [module.fiscal])),
    );
  } finally {
    await stampProbe.close();
  }

  // `applyMigrations` opens and closes its own store, so running it BEFORE the long-lived open below
  // keeps the two from overlapping and leaves nothing open behind a failed migration. Setup mode
  // migrates the full schema; trading also keeps installed optional sets current while Off.
  const firstPass = migrationOptionsFor(
    config.node === undefined
      ? []
      : orderedMigrationSets(availableModules).filter(
          (set) => set.name === "core" || set.database === "node",
        ),
    config.migrationsRoot,
  );
  const firstPassTables = firstPass.flatMap((set) => set.appendOnlyTables ?? []);
  const firstPassRestored = await missingBeforeMigration(config.venueDir, firstPassTables);
  if (firstPass.length > 0) {
    await withDevMigrationHint(log, config.devMode, () =>
      applyMigrations(config.venueDir, firstPass),
    );
    const moduleProbe = await openVenueDatabase(config.venueDir);
    try {
      moduleConfig = await readModuleConfig(moduleProbe.venue);
      migrationModules = await modulesForMigration(
        moduleProbe,
        availableModules,
        enabledModules(availableModules, moduleConfig),
      );
    } finally {
      await moduleProbe.close();
    }
  }
  const enabledAtStart =
    config.node === undefined ? availableModules : enabledModules(availableModules, moduleConfig);
  const migrationOptions = migrationOptionsFor(
    orderedMigrationSets(migrationModules),
    config.migrationsRoot,
  );
  const appendOnlyTables = migrationOptions.flatMap((set) => set.appendOnlyTables ?? []);
  const expectedTriggers = migrationOptions.flatMap((set) => set.expectedTriggers ?? []);
  const restoredTriggers = [
    ...firstPassRestored,
    ...(await missingBeforeMigration(
      config.venueDir,
      appendOnlyTables.filter((name) => !firstPassTables.includes(name)),
      expectedTriggers,
    )),
  ];
  await withDevMigrationHint(log, config.devMode, () =>
    applyMigrations(config.venueDir, migrationOptions),
  );
  // The long-lived open. On a primary with a backup configured, the backup supervisor opens its own
  // beside it.
  const store = await openVenueDatabase(config.venueDir);
  undoOnFailure.push(() => store.close());
  // Again, because undoing runs newest first: saving stops before the store gives up the venue folder.
  undoOnFailure.push(letGoOfCheckedAddresses);
  const released = () => spareReleased(config.stateDir, log);
  const restoreSpare = spareRestorer({
    stateDir: config.stateDir,
    venueDir: config.venueDir,
    bytes: seams.spareBytes ?? SPARE_SPACE_BYTES,
    log,
    ...(seams.freeSpaceWatch?.statfs ? { statfs: seams.freeSpaceWatch.statfs } : {}),
  });
  const diskFull = createDiskFullState({
    dir: config.venueDir,
    now,
    log,
    spareReleased: released,
  });
  const stopWatchingDisk = watchForDiskFull(diskFull, [store.venue, store.node]);
  undoOnFailure.push(async () => stopWatchingDisk());
  await noteFullAtStart(diskFull, { dir: config.venueDir, log, spareReleased: released });
  const freeSpace = createFreeSpaceState({ log });
  const db = store.venue;
  const cloudReportOptions = {
    db,
    stateDir: config.stateDir,
    venueDir: config.venueDir,
    environment: config.environment,
  };
  if (config.node === undefined) moduleConfig = await readModuleConfig(db);
  assertAppendOnlyIntact(db, appendOnlyTables, expectedTriggers);
  // A missing trigger also shows up after a crash between a set's migration and its trigger
  // install, or on the first start of a release that marks an existing table append-only, so this
  // is a warning, not a refusal.
  const appendOnlyRestored = {
    restoredAt: restoredTriggers.length > 0 ? now().toISOString() : null,
  };
  if (restoredTriggers.length > 0) {
    log("warn", "append_only.triggers_restored", { triggers: restoredTriggers });
  }

  let appliedModuleVersions: Record<string, number> = {};
  if (config.node !== undefined) {
    const myModuleVersions = await schemaVersionsByModule(store, availableModules);
    appliedModuleVersions = myModuleVersions;
    const migrated = new Set(
      Object.entries(myModuleVersions)
        .filter(([, v]) => v > 0)
        .map(([n]) => n),
    );
    const r = reconcile(
      modulesWithSets(enabledAtStart).map((m) => m.name),
      migrated,
    );
    if (r.softDisabled.length > 0 || r.toMigrate.length > 0) {
      log("info", "module.reconcile", { softDisabled: r.softDisabled, toMigrate: r.toMigrate });
    }
  }

  const build = applicationVersion(process.env);
  const health = createHealthState(now());
  const app = healthApp(health, now, { venueDir: config.venueDir });
  seams.observeApp?.(app);
  // Used by the full, waiting and restricted starts and the stepdown gate, so all answer the same
  // origins.
  const allowOrigin = createOriginAllowlist({
    advertisedOrigin: config.managementOrigin,
    readMembership: () => readNodeMembership(db),
    devMode: config.devMode,
    vitePorts: {
      till: readVariable(process.env, "WAITRON_TILL_VITE_PORT"),
      dashboard: readVariable(process.env, "WAITRON_DASHBOARD_VITE_PORT"),
      setup: readVariable(process.env, "WAITRON_SETUP_VITE_PORT"),
    },
    now: () => Date.now(),
  });
  const handoverGate = createHandoverGate({ cors: corsForVenue(allowOrigin) });
  // /health is mounted above the request log. Wrap the gate so its refusals also carry a request ID.
  const requestMetadata = requestIdMiddleware(log, now);
  app.use("*", requestMetadata);
  // The gate supplies CORS for /api refusals ahead of the normal route layer.
  app.use("*", handoverGate.middleware);
  let stepDownHere: (request: StepDownRequest) => Promise<StepDownResult> = () =>
    Promise.reject(new Error("stepdown called on a start that has not provided one"));
  seams.stepdown?.mount(app, (request) => stepDownHere(request));
  const restartSeam = seams.restart;
  const restart = restartSeam ? () => restartSeam("restart") : restartProcess;
  const signalRestart = restartSeam
    ? () => restartSeam("signal")
    : () => process.kill(process.pid, "SIGTERM");
  const boxLookup = seams.boxLookup;
  const storeLookup =
    boxLookup === undefined ? undefined : (name: string) => boxLookup(name, { fresh: false });
  const buildMetadata = buildHeaderMiddleware(build);
  app.use("*", buildMetadata);
  const isOwnPageOrigin = async (origin: string) =>
    origin === config.managementOrigin || (await allowOrigin(origin));
  const ownPageCheck = requireManagementChangeFromOwnPage(isOwnPageOrigin, log);
  // Must stay ahead of every route, so a route added later is covered without being named.
  app.use("*", ownPageCheck);
  let shutdownGate: MiddlewareHandler = (_c, next) => next();
  app.use("*", (c, next) => shutdownGate(c, next));
  app.use("*", venueDiskFullMiddleware(config.venueDir, seams.freeSpaceWatch?.statfs));
  app.use("*", async (c, next) => {
    if (c.req.method === "GET" && c.req.header("x-waitron-live") === "1") {
      await withPassiveManagementRead(next);
    } else await next();
  });

  // Setup and recovery must answer /public/availability before their HTML catch-all.
  let cloudServing = () => false;
  let readCloudEmergency: () => { address: string } | null = () => null;
  mountCloudPublic(app, () => cloudServing());

  // Help, guide pages and certificate downloads precede every mode-specific gate and SPA catch-all.
  // Machine discovery remains setup-only; the fallback CA does not certify operator TLS.
  let spare = false;
  // The certificate pages read the venue-name watch of the setup start or of a pre-production main
  // box's full start, which starts after this mount.
  let readVenueNameState: () => VenueNameState = () => "not-asked";
  const fromBox = seams.requestProvenFromBox ?? requestProvenFromBox;
  mountDiscovery(
    app,
    {
      stateDir: config.stateDir,
      hostname: BOX_HOSTNAME,
      port: config.httpPort,
      secure:
        config.node === undefined ||
        config.tls !== undefined ||
        mintedBoxLeaf(config.stateDir) !== undefined,
      listIpv4: boxAddresses,
      discoveryEnabled: config.node === undefined,
      notSetUp: config.node === undefined,
      serveBoxCa: config.tls === undefined,
      repairAllowed: (c) => !spare || fromBox(c),
      connectionHostnames: BOX_LEAF_HOSTNAMES,
      venueNameState: () => readVenueNameState(),
    },
    log,
  );
  mountGuidePages(app, {}, log);
  const releaseDeclaration = seams.declarationRoot ?? declarationRoot();
  let keptDeclarations: KeptDeclarations | undefined;
  const declarationPages = { root: releaseDeclaration, build, kept: () => keptDeclarations };
  mountDeclarationPages(app, declarationPages, log);

  if (config.node === undefined) {
    // SETUP MODE — this box is bound to no venue. Beyond the routes mounted above, it serves
    // `/health` and the unauthenticated setup surface, and runs no background work: there is
    // nothing to submit yet.
    //
    // `ensureBoxSecrets` runs regardless of `config.tls`: the box's own vault key must exist whichever
    // front-door cert is served. An operator's `WAITRON_TLS_*` pair still wins as the served cert.
    const ensured = await ensureBoxSecrets({
      stateDir: config.stateDir,
      hostnames: BOX_LEAF_HOSTNAMES,
      now,
      listIpv4: boxAddresses,
    });
    // `ensureBoxSecrets` may have just written `secrets.env`, so the ring is merged afresh, as a
    // trading start merges it: an environment key wins, or what setup seals would not open there.
    const ring = loadKeyRing(await loadBoxEnv(base, config.stateDir));
    setupKeyRing = ring;
    const persistTrading = async (cfg: TradingConfig): Promise<void> => {
      await writeTradingEnv(config.stateDir, cfg);
    };
    // What `provisioning.foreign_taxpayer` names: operator-typed configuration rather than a secret,
    // which is why it may be echoed.
    const ownerDatabaseName = config.venueDir;
    const openBoundedBucket = (bucket: BucketConfig) =>
      boundObjectStore(createS3FolderStore(bucket));
    let cloudRecoveryTarget: ReturnType<typeof currentBackupVerificationTarget> | undefined;
    const cloudRecovery =
      cloudOrigin && config.environment === "preproduction"
        ? createCloudRecoveryClient({
            stateDir: config.stateDir,
            origin: cloudOrigin,
            environment: config.environment,
            snapshotProtocol: 2,
            target: () => (cloudRecoveryTarget ??= currentBackupVerificationTarget()),
          })
        : undefined;
    const cloudSignIn =
      cloudOrigin && cloudAccountSignIn
        ? {
            origin: config.managementOrigin,
            connection: createCloudConnection({
              stateDir: config.stateDir,
              origin: cloudOrigin,
              signIn: { ...cloudAccountSignIn, setup: true },
              ...cloudVenue,
              environment: "test",
            }),
          }
        : undefined;
    const firstSetupCoordinator = firstSetupHost.coordinator;
    const firstSetupStore = firstSetupHost.store;
    const firstSetup = {
      coordinator: firstSetupCoordinator,
      assertOtherAllowed: () => assertOtherFirstSetupAllowed(config.venueDir, firstSetupStore),
    };
    const testClock = seams.testClock;
    const setupClock = createSetupClockSet({
      stateDir: config.stateDir,
      host: boxHost,
      log,
      // The steady clock the module measured the device on.
      ...(testClock === undefined
        ? {}
        : { wall: () => testClock.wall(), monotonic: () => testClock.monotonic() }),
    });
    setupClockSet = setupClock;
    const recoveryPreparation = createSetupRecoveryPreparation({
      testClock: seams.testClock,
      setBoxClock: setupClock,
      timeServiceSynchronised,
      stateDir: config.stateDir,
      venueDir: config.venueDir,
      stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
      migrationsRoot: config.migrationsRoot,
      // Recovery configures its own host; first setup's instances are already bound.
      modules: ALL_MODULES,
      coordinator: firstSetupCoordinator,
      cloudRecovery,
      bucket: { litestreamBin: config.litestreamBin, now, log, openStore: openBoundedBucket },
    });
    const adoptDeps: AdoptDeps = {
      ownerDb: db,
      ownerNode: store.node,
      ring,
      environmentKeys: keyRingVariables(base),
      persistCredentialsRing: (r) => writeCredentialsRing(config.stateDir, r),
      persistBackupSettings: (s) => replaceBackupSettings(config.stateDir, s),
      environment: config.configuredEnvironment,
      persistTrading,
      assertStartsWith: (trading) => {
        // Merged as `loadBoxEnv` merges `trading.env`: a value already set wins.
        const next = { ...env };
        if (isUnset(readVariable(next, "WAITRON_NODE_ID"))) next.WAITRON_NODE_ID = trading.nodeId;
        if (isUnset(readVariable(next, "WAITRON_ENV"))) next.WAITRON_ENV = trading.environment;
        const nextConfig = loadConfig(next, DEFAULT_MIGRATIONS_ROOT, DEFAULT_STATE_ROOT);
        refuseUnreleasedBuild(nextConfig.environment, seams.builtRelease ?? builtRelease());
      },
      persistModuleConfig: async (c) => {
        await writeModuleConfig(db, c, null);
      },
      stateDir: config.stateDir,
      database: ownerDatabaseName,
      listIpv4: boxAddresses,
      now,
    };
    const joinAttempt = createBoxJoinAttempt({
      lookup: seams.boxLookup,
      ...(seams.joinAddresses !== undefined
        ? { addresses: seams.joinAddresses }
        : config.boxAddresses === undefined
          ? {}
          : { addresses: () => config.boxAddresses! }),
      advertisedOrigin: config.managementOrigin,
      spareStorePort: config.spareStorePort,
      now,
    });
    mountSetup(
      app,
      {
        installationOrigin: config.installationOrigin,
        advertisedOrigin: config.managementOrigin,
        environment: config.environment,
        firstSetup,
        firstFiscal: firstSetupHost,
        devMode: config.devMode,
        operations: createSetupOperationStore(config.stateDir, {
          coordinator: firstSetupCoordinator,
          guard: firstSetup.assertOtherAllowed,
        }),
        writeClockSteps: () => setupClock.writePending(),
        initialiseErrorReports: async (environment) => {
          await createCloudErrorReports({ ...cloudReportOptions, environment }).setEnabled(
            true,
            true,
          );
        },
        cloudRecovery,
        cloudSignIn,
        requestFromBox: seams.requestFromBox,
        joinAttempt,
        prepareRecovery: recoveryPreparation,
        recoveryOperationPath: readVariable(base, "WAITRON_RECOVERY_OPERATION_FILE"),
        receiveArchive: receiveRestoreArchive(
          join(config.stateDir, RESTORE_STAGING_DIR),
          setupDrives.root,
        ),
        drives: setupDrives,
        stageRecovery: recoveryPreparation.stage,
        discardStagedRecovery: recoveryPreparation.discard,
        clearStagedRecovery: recoveryPreparation.clearStaged,
        previewRestore: (request) =>
          previewRecoveryArchive({
            ...request,
            stateDir: config.stateDir,
            stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
            migrationsRoot: config.migrationsRoot,
            modules: availableModules,
          }),
        previewCloudRestore:
          cloudRecovery === undefined
            ? undefined
            : (pointId) =>
                cloudRecovery.preview(
                  (request) =>
                    previewRecoveryArchive({
                      ...request,
                      stateDir: config.stateDir,
                      stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
                      migrationsRoot: config.migrationsRoot,
                      modules: availableModules,
                    }),
                  pointId,
                ),
        previewBucketRestore: async (source, signal) =>
          previewRecoveryStream({
            ...source,
            stateDir: config.stateDir,
            stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
            migrationsRoot: config.migrationsRoot,
            modules: availableModules,
            litestreamBin: config.litestreamBin,
            signal,
            now,
            log,
            openStore: openBoundedBucket,
          }),
        stageRestore: (request, { oldBoxGone }) =>
          stageRestoreRequest(config.stateDir, request, (candidate, authority) =>
            validateArchiveForStaging(
              candidate,
              {
                stateDir: config.stateDir,
                migrationsRoot: config.migrationsRoot,
                modules: availableModules,
                oldBoxGone,
                now,
                openStore: openBoundedBucket,
              },
              authority,
            ),
          ),
        stageReset: (operationId) => stageResetRequest(config.stateDir, operationId),
        stageBucketRestore: async (input, signal) =>
          stageStreamRestore({
            ...input,
            stateDir: config.stateDir,
            stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
            migrationsRoot: config.migrationsRoot,
            modules: availableModules,
            litestreamBin: config.litestreamBin,
            signal,
            now,
            log,
            openStore: openBoundedBucket,
          }),
        stageConfiguration: (artifactPath, passphrase, signal) =>
          stageConfigurationImportFile(
            config.stateDir,
            ring,
            artifactPath,
            passphrase,
            async (bundle) => {
              const resolvedConfig = venueModuleConfig(moduleConfig, bundle.venue.fiscalTerritory);
              const modules = enabledModules(availableModules, resolvedConfig);
              validateConfigurationBundle(
                bundle,
                modules,
                await schemaVersionsByModule(store, modules),
              );
              return modules;
            },
            signal,
          ),
        clearConfiguration: () => clearStagedConfigurationImport(config.stateDir),
        runFiscalTest: async ({ request, contribution, secret }) => {
          const resolvedConfig = venueModuleConfig(moduleConfig, request.venue.fiscalTerritory);
          const modules = enabledModules(availableModules, resolvedConfig);
          const moduleVersions = await schemaVersionsByModule(store, modules);
          const input = fiscalReadinessInput({
            venue: request.venue,
            contribution,
            secret,
            moduleVersions,
            applicationVersion: build,
          });
          return createFiscalReadinessStore(
            config.stateDir,
            () =>
              submitFiscalReadiness({
                stateDir: config.stateDir,
                migrationsRoot: config.migrationsRoot,
                modules,
                venue: request.venue,
                contribution,
                secret,
                ring,
                readinessInput: input,
              }),
            ring.current.key,
          ).run(input);
        },
        assertFiscalReady: async ({ request, contribution, secret }) => {
          const resolvedConfig = venueModuleConfig(moduleConfig, request.venue.fiscalTerritory);
          const modules = enabledModules(availableModules, resolvedConfig);
          const moduleVersions = await schemaVersionsByModule(store, modules);
          await createFiscalReadinessStore(
            config.stateDir,
            async () => ({ status: "uncertain" }),
            ring.current.key,
          ).assertReady(
            fiscalReadinessInput({
              venue: request.venue,
              contribution,
              secret,
              moduleVersions,
              applicationVersion: build,
            }),
          );
        },
        // The fiscal slot comes from the REQUEST's territory: the box's `moduleConfig` base is
        // default-on, which with two fiscal-slot members would be ambiguous.
        provision: async (req, beforeTransaction) => {
          const resolvedConfig = venueModuleConfig(moduleConfig, req.venue.fiscalTerritory);
          const modules = enabledModules(availableModules, resolvedConfig);
          const staged = req.configurationImport
            ? await readStagedConfigurationImport(config.stateDir, ring)
            : null;
          if (req.configurationImport && staged === null) {
            throw new AppError("setup.request_invalid", { field: "configurationImport" });
          }
          if (
            staged !== null &&
            (staged.bundle.venue.country !== req.venue.country ||
              (!req.newTaxpayer && staged.bundle.venue.taxId !== req.venue.taxId))
          ) {
            throw new AppError("setup.request_invalid", { field: "configurationImport" });
          }
          if (staged !== null && req.newTaxpayer && staged.bundle.venue.taxId === req.venue.taxId) {
            throw new AppError("setup.request_invalid", { field: "taxId" });
          }
          if (
            req.configurationDigest !== undefined &&
            (staged === null ||
              createHash("sha256").update(staged.artifact).digest("hex") !==
                req.configurationDigest)
          )
            throw new AppError("setup.attempt_conflict", {});
          const versions =
            staged === null ? undefined : await schemaVersionsByModule(store, modules);
          const result = await provisionVenue(
            {
              ownerDb: db,
              beforeTransaction,
              moduleConfig: resolvedConfig,
              database: ownerDatabaseName,
              stateDir: config.stateDir,
              ...(staged === null
                ? {}
                : {
                    beforeCommit: async (tx) => {
                      await importConfigurationTables(tx, staged.bundle, modules, versions!);
                    },
                  }),
            },
            req,
            availableModules,
          );
          return result;
        },
        recoverProvision: async (req) => {
          const result = await recoverProvisionedVenue(db, req, availableModules);
          return result;
        },
        seedDemo: (result, req) => seedInstalledDemo(db, result, req.venue),
        adoptJoined: (joined, hooks) => adoptFromPrimary(adoptDeps, joined, hooks),
        establishIdentity: (nodeId) =>
          establishNodeIdentity({ ownerDb: db, node: store.node, ring }, nodeId),
        seedMembership: (nodeId) =>
          seedTermZeroMembership({ db, node: store.node, ring }, nodeId, config.managementOrigin),
        // Handed to the fiscal contribution's `provisioningSecret.seal` seat, so boot imports no
        // regime package.
        db,
        node: store.node,
        ring,
        stateDir: config.stateDir,
        persistTrading,
        requestRestart: signalRestart,
        setupAppDir: config.setupAppDir,
      },
      log,
    );
    const tls = config.tls ?? { certFile: ensured.certFile, keyFile: ensured.keyFile };
    const server = startListening({ ...config, tls }, app, now, log);
    attachRequestReceiveLimits(server as HttpsServer);
    undoOnFailure.push(() => closeListener(server));
    const venueName = watchVenueName({
      hostname: BOX_HOSTNAME,
      devMode: config.devMode,
      httpHost: config.httpHost,
      random: seams.venueNameAskRandom ?? Math.random,
      makeSocket: seams.mdnsQuerySocket,
      ownAddresses: () => [...ownInterfaceAddresses(), ...(config.boxAddresses ?? [])],
    });
    undoOnFailure.push(() => venueName.stop());
    readVenueNameState = venueName.state;
    const responder = startMdnsResponder({
      names: venueName.names,
      makeSocket: seams.mdnsSocket,
      devMode: config.devMode,
      httpHost: config.httpHost,
      getAddresses: boxAddresses,
      log,
    });
    undoOnFailure.push(() => responder.stop());
    const mdns: Pick<MdnsResponder, "stop"> = {
      stop: async () => {
        await venueName.stop();
        await responder.stop();
      },
    };
    return makeStartedServer(
      server,
      health,
      log,
      {
        stopWork: () => Promise.resolve(),
        settleRequests: () => Promise.resolve(),
        closePools: () => store.close(),
      },
      mdns,
      startLandingListener({ ...config, notSetUp: true }, log, {}, venueName.state),
    );
  }

  // TRADING MODE — a venue is bound.
  //
  // Logged rather than thrown: a certificate folder left readable is no reason to stop selling.
  try {
    await tightenTlsDir(config.stateDir);
  } catch (error: unknown) {
    log("warn", "tls.tighten_failed", { errno: errnoOf(error) });
  }

  // The env straight through: `loadKeyRing` owns the WAITRON_CREDENTIALS_KEY* names and their
  // validation. Loaded here rather than in the shared prefix, so an unprovisioned box needs no key.
  const ring = loadKeyRing(env);

  // Joining start: while the adoption latch exists, each start tries to finish joining
  // (`runFinishAdoption`). In this mode boot serves `/health` and a minimal
  // `/api/box/status`, and reads no deployment axes or membership.
  const ownHostname = boxHostnameFor(config.node.nodeId);
  const ownNameOnly: readonly string[] = [ownHostname];
  const ownAndVenueNames: readonly string[] = [ownHostname, BOX_HOSTNAME];
  const leafHostnames = leafHostnamesFor(config.node.nodeId);
  // Called only once a start is past its refusals and not fenced, so a start that refuses, or a
  // fenced box, leaves `tls/` as it was. Logged rather than thrown, as above: the old leaf still
  // serves the tills that trust it.
  const checkLeaf = async () => {
    if (config.tls !== undefined) return;
    try {
      await ensureLeaf({
        stateDir: config.stateDir,
        hostnames: leafHostnames,
        listIpv4: boxAddresses,
        now,
      });
    } catch (error: unknown) {
      log("warn", "tls.leaf_reissue_failed", {
        errno: errnoOf(error) ?? null,
        errorCode: codeOf(error),
      });
    }
  };
  // Only a spare whose pair link serves its main box runs the store that box streams to, behind a
  // listener admitting that box's client certificate alone. Each stop is registered on
  // `undoOnFailure` here, so the caller registers neither. Called after `checkLeaf` where the start
  // runs it: the listener reads the leaf once, when it starts.
  const ownNodeId = config.node.nodeId;
  const startServedStore = async (): Promise<SpareStore | undefined> => {
    const link = await readPairLink(store.node, ownNodeId);
    if (link?.role !== "serves") return undefined;
    const spareStore = await startSpareStore({
      bin: config.versitygwBin,
      stateDir: config.stateDir,
      accessKeyId: link.accessKeyId,
      secretAccessKey: await readPairSecret(store.node, ring, ownNodeId),
      loopbackPort: config.spareStoreLoopbackPort,
      log,
    });
    undoOnFailure.push(() => spareStore.stop());
    const leafFile = join(config.stateDir, SERVER_PEM_FILE);
    const listener = await startStoreListener({
      port: config.spareStorePort,
      host: config.httpHost,
      certFile: leafFile,
      keyFile: leafFile,
      caFile: caCertPath(config.stateDir),
      peerHostname: boxHostnameFor(link.peerNodeId),
      upstreamPort: config.spareStoreLoopbackPort,
      log,
    });
    undoOnFailure.push(() => listener.close());
    return {
      loopbackUrl: spareStore.loopbackUrl,
      async stop() {
        await listener.close();
        await spareStore.stop();
      },
    };
  };
  const pendingAdoption = await readPendingAdoption(config.stateDir);
  if (pendingAdoption !== null) {
    spare = true;
    let copyStatus: FirstCopyStatus | undefined;
    mountLatchBoxStatus(app, () => copyStatus);
    mountPeerStatusApi(
      app,
      { db, node: store.node, ring, nodeId: config.node.nodeId, joining: true },
      log,
    );
    mountNodeMembershipApi(app, { db, node: store.node, nodeId: config.node.nodeId }, log);
    const finishWorker = runFinishAdoption({
      ownerDb: db,
      node: store.node,
      ring,
      nodeId: ownNodeId,
      stateDir: config.stateDir,
      restart,
      log,
    });
    // A rejection before close() must not become a process-level unhandled rejection.
    finishWorker.catch((err) =>
      log("error", "adoption.worker_rejected", { errorCode: codeOf(err) }),
    );
    undoOnFailure.push(() => finishWorker.catch(() => {}));
    await checkLeaf();
    const latchStore = await startServedStore();
    const copyAbort = new AbortController();
    const copyLink =
      latchStore && (await copyNeededLink({ db, node: store.node, nodeId: ownNodeId }));
    const firstCopy =
      latchStore &&
      copyLink &&
      takeFirstCopy({
        stateDir: config.stateDir,
        node: store.node,
        ring,
        nodeId: ownNodeId,
        litestreamBin: config.litestreamBin,
        store: latchStore,
        link: copyLink,
        now,
        log,
        signal: copyAbort.signal,
        readRecoveryKey: async () => loadRecoveryKey(await loadBoxEnv(base, config.stateDir)),
        migrationsRoot: config.migrationsRoot,
        restart,
        report: (status) => (copyStatus = status),
        ...(seams.spareCopy?.hold === undefined ? {} : { hold: seams.spareCopy.hold }),
      }).catch((error: unknown) => {
        if (!copyAbort.signal.aborted)
          log("error", "spare.first_copy_failed", { errorCode: codeOf(error) });
      });
    const stopFirstCopy = async () => {
      copyAbort.abort();
      await firstCopy;
    };
    undoOnFailure.push(stopFirstCopy);
    const server = startTradingListener(config, app, now, log);
    undoOnFailure.push(() => closeListener(server));
    const mdns = startMdnsResponder({
      names: () => ownNameOnly,
      makeSocket: seams.mdnsSocket,
      devMode: config.devMode,
      httpHost: config.httpHost,
      getAddresses: boxAddresses,
      log,
    });
    undoOnFailure.push(() => mdns.stop());
    return makeStartedServer(
      server,
      health,
      log,
      {
        stopWork: async () => {
          await finishWorker.catch(() => {});
          await stopFirstCopy();
          await latchStore?.stop();
        },
        settleRequests: () => Promise.resolve(),
        closePools: () => store.close(),
      },
      mdns,
      startLandingListener(landingHostFor(config, true), log),
    );
  }

  const [ownNode] = await db
    .select({ id: nodes.id })
    .from(nodes)
    .where(eq(nodes.id, config.node.nodeId));
  if (ownNode === undefined)
    throw new AppError("server.node_config_invalid", { key: "WAITRON_NODE_ID" });
  const node = config.node;
  assertOperationalVenue(await hasOperationalVenue(db));

  await assertRestoredMembershipReadable(config.stateDir, db);
  // Not a self-promotion: it applies a promotion this box already committed and signed with its own
  // key, whose role write was lost. Before the peer reconciliation, which stays demote-only.
  await finishPromotedRole({ venue: db, node: store.node, ring, nodeId: config.node.nodeId, log });
  // Before the start check: a spare that lost its node.db cannot sign its question, so the main box
  // it counts reads as silent and the start would wait, answering the venue's name.
  await refuseLostNodeState(db, store.node, ring, config.node.nodeId);
  const listenBox = (page: Hono, stopWork: BootTeardown["stopWork"], names = ownNameOnly) => {
    const server = startTradingListener(config, page, now, log);
    undoOnFailure.push(() => closeListener(server));
    const mdns = startMdnsResponder({
      names: () => names,
      makeSocket: seams.mdnsSocket,
      devMode: config.devMode,
      httpHost: config.httpHost,
      getAddresses: boxAddresses,
      log,
    });
    undoOnFailure.push(() => mdns.stop());
    return makeStartedServer(
      server,
      health,
      log,
      { stopWork, settleRequests: () => Promise.resolve(), closePools: () => store.close() },
      mdns,
      startLandingListener(config, log),
    );
  };
  const restrictedStart = () => {
    let heardHoldings: () => HeardHoldings | null = () => null;
    const returnRecords = startReturnRecordsDuty({
      db,
      node: store.node,
      ring,
      nodeId: node.nodeId,
      modules: enabledAtStart,
      stateDir: config.stateDir,
      lookup: seams.boxLookup,
      log,
      mainHoldings: () => heardHoldings(),
    });
    undoOnFailure.push(() => returnRecords.stop());
    const resetOrder = startResetOrderDuty({
      db,
      node: store.node,
      ring,
      nodeId: node.nodeId,
      modules: enabledAtStart,
      stateDir: config.stateDir,
      venueDir: config.venueDir,
      returnPass: () => returnRecords.passNow(),
      lookup: seams.boxLookup,
      log,
      restart: signalRestart,
    });
    undoOnFailure.push(() => resetOrder.stop());
    heardHoldings = () => resetOrder.mainHoldings();
    health.takesNoSales = true;
    const restrictedPage: RestrictedPageDeps = {
      venue: db,
      node: store.node,
      nodeId: node.nodeId,
      log,
      returnState: returnRecords.state,
      resetOrdered: () => resetOrder.answer()?.order != null,
      resetPhase: () => readReplacedResetPhase(config.stateDir),
    };
    const oldBoxDataTurn = oneBuildAtATime();
    return startRestricted({
      app,
      returnRecords,
      resetOrder,
      nodeId: node.nodeId,
      environment: config.environment,
      readMembership: () => readNodeMembership(db),
      cors: corsForVenue(allowOrigin),
      routes: [
        restrictedPageRoute(restrictedPage),
        oldBoxDataRoute({
          ...restrictedDownloadDeps(restrictedPage),
          modules: enabledAtStart,
          totpKeyRing: ring,
          passkey: {
            rpId: config.managementRpId,
            managementOrigin: config.managementOrigin,
            nodeId: restrictedPage.nodeId,
          },
          mainHoldings: () => resetOrder.mainHoldings(),
          mainCopy: () => resetOrder.mainCopy(),
          turn: oldBoxDataTurn,
        }),
        (restrictedApp) =>
          mountOldBoxDataPeerApi(
            restrictedApp,
            {
              db,
              node: store.node,
              ring,
              nodeId: node.nodeId,
              modules: enabledAtStart,
              resetOrdered: restrictedPage.resetOrdered,
              turn: oldBoxDataTurn,
            },
            log,
          ),
        (restrictedApp) =>
          mountPeerStatusApi(
            restrictedApp,
            { db, node: store.node, ring, nodeId: node.nodeId },
            log,
          ),
        (restrictedApp) =>
          mountNodeMembershipApi(restrictedApp, { db, node: store.node, nodeId: node.nodeId }, log),
        (restrictedApp) =>
          mountHandoverStatusApi(
            restrictedApp,
            { db, node: store.node, ring, nodeId: node.nodeId },
            log,
          ),
        (restrictedApp) =>
          mountHandoverSourceApi(
            restrictedApp,
            {
              venue: db,
              node: store.node,
              stateDir: config.stateDir,
              ring,
              nodeId: node.nodeId,
              modules: enabledAtStart,
            },
            log,
          ),
      ],
      log,
      listen: listenBox,
    });
  };
  if ((await readHandoverRestriction(store.node, config.node.nodeId)) !== null) {
    await closeSupersededOperation({ node: store.node, nodeId: config.node.nodeId }, log);
    return restrictedStart();
  }
  const replacementHold = async (evidence?: BucketReplacement): Promise<StartedServer> => {
    const runner = createJobRunner({ now, log });
    const stop = () => runner.stopJobs();
    undoOnFailure.push(stop);
    await mountReplacementHold({
      app,
      db,
      config,
      nodeId: node.nodeId,
      ring,
      health,
      runner,
      save:
        evidence === undefined ? undefined : () => writeReplacementMark(config.stateDir, evidence),
      disk: diskFull,
      space: freeSpace,
      now,
      log,
    });
    return listenBox(app, stop, []);
  };
  if (await hasReplacementMark(config.stateDir)) return replacementHold();
  const startupWait = {
    db,
    node: store.node,
    nodeId: node.nodeId,
    ring,
    config,
    log,
    now,
    health,
    modules: enabledAtStart,
    cors: corsForVenue(allowOrigin),
    pageCheck: ownPageCheck,
    store: seams.stream?.store,
    intervalMs: seams.waitingStart?.intervalMs,
    secure: seams.waitingStart?.secure,
    mdnsSocket: seams.mdnsSocket,
    boxAddresses,
    ownNameOnly,
    ownAndVenueNames,
    listenTrading: (app: Hono) => startTradingListener(config, app, now, log),
    listenLanding: () => startLandingListener(config, log),
    closeStore: () => store.close(),
    restart,
  };
  let canCheckBucket = false;
  let carriedOnWithoutPeer = false;
  // One read keeps a concurrent promotion from producing a torn `(mirror, primary)` pair.
  const initialAxes = await readNodeMode(store.node, config.node.nodeId);
  // A mirror files nothing, so it has nothing to ask its peers before it starts.
  if (initialAxes.mode !== "mirror") {
    await repairAtStart({ db, node: store.node, nodeId: config.node.nodeId });
    const checkPeers = () =>
      seams.peerCheck === undefined
        ? runStartPeerCheck({
            db,
            node: store.node,
            ring,
            nodeId: node.nodeId,
            stateDir: config.stateDir,
            advertisedOrigin: config.managementOrigin,
            log,
            lookup: seams.boxLookup,
          })
        : seams.peerCheck();
    let outcome = await checkPeers();
    canCheckBucket = outcome.result === "proceed" && outcome.hasCountedPeer !== true;
    if (outcome.result === "wait") {
      const waitingStart = openStartupWait(startupWait, {
        kind: "peer",
        waitingOn: outcome.waitingOn ?? [],
        fenced: isFenced(await readNodeMembership(db), node.nodeId),
        check: checkPeers,
      });
      announceWaiting(waitingStart.server);
      const end = await waitingStart.ended;
      if (end.kind === "stopped") return waitingStart.server;
      carriedOnWithoutPeer = end.kind === "carried-on";
      outcome = end.kind === "checked" ? end.outcome : { result: "proceed", successorNodeId: null };
    }
    if (outcome.result === "superseded" && outcome.successorNodeId !== null) {
      // The check saved any newer chart in venue.db first; the restriction goes to node.db after.
      const held = await readNodeMembership(db);
      await recordSupersededAtStart(
        { node: store.node, nodeId: config.node.nodeId },
        outcome.successorNodeId,
        held?.body.term ?? 0,
      );
      return restrictedStart();
    }
    // `superseded` with no successor comes only from a newer chart that fences this box, which the
    // check handed to `saveVerifiedMembership`; once saved, the chart read below fences it (Ruling R7).
  }
  // A returned box that died before it was fenced would otherwise boot with a stale chart and SELL
  // while the box that took over is also primary — two nodes filing under one NIF (CLAUDE.md §5). So a
  // non-mirror node holding a mirror link best-effort asks the box that link names for its signed
  // chart, and persists it if it verifies and is strictly newer. It sends no credential, so a real
  // box refuses it today (docs/backlog/replication-cloud.md, "Still open after A63" (ii)). It runs BEFORE the held-membership read below,
  // so a persisted superseding document flows into the `fenced` demote. An unreachable peer lets
  // boot proceed as primary: the MVP's accepted window. Demote-only: it can never self-promote.
  if (initialAxes.mode !== "mirror") {
    const peer = await readMirrorLink(store.node, config.node.nodeId);
    if (peer !== null) {
      const [trustSet, held, authority] = await Promise.all([
        readMembershipTrustSet(db),
        readNodeMembership(db),
        readVenueAuthority(config.stateDir),
      ]);
      const listed = held?.body.nodes.find((n) => n.nodeId === peer.originNodeId)?.contactUrl;
      const origin = listed === undefined || listed === "" ? peer.originUrl : listed;
      await reconcileMembershipOnBoot({
        held,
        nodeId: config.node.nodeId,
        // The held chart and the mirror link are this box's own trusted records, so no SSRF screen.
        peerUrl: `${trimTrailingSlashes(origin)}/management-api/membership`,
        fetchPeerMembership: (url) =>
          fetchPeerMembershipDocument(url, { authority, timeoutMs: 5_000 }),
        // Persist-if-accepted, so a newer verified chart is held even when it does not fence this node.
        // Judged against the chart held BEFORE it, never the incoming one: a retirement chart is
        // signed by the node it evicts.
        acceptDocument: async (incoming, currentTerm) => {
          const result = acceptMembershipDocument(incoming, currentTerm, trustSet, held);
          if (result.accepted) await persistNodeMembershipIfNewer(db, incoming);
          return result;
        },
        log,
      });
    }
  }
  // Read without re-verifying: boot trusts its own held row as it trusts the deployment axes.
  const heldMembership = await readNodeMembership(db);
  const fenced = isFenced(heldMembership, config.node.nodeId);
  let axes = initialAxes;
  if (fenced && axes.singletonRole === "primary") {
    // Demote the singleton axis, which stops every singleton duty. `mode` stays 'primary'; the
    // read-only gate below, not the mode, enforces the fence.
    await setSingletonRole(
      { venue: db, node: store.node },
      config.node.nodeId,
      "secondary",
      "fenced",
    );
    // Re-read rather than synthesize: both axes from one read of the current row, so `mode` cannot
    // be stale if it flipped since the initial read.
    axes = await readNodeMode(store.node, config.node.nodeId);
  }
  const holders = createDeploymentHolders(axes.mode, axes.singletonRole);
  const readSingletonRole = () => holders.singletonRole.current;
  health.readSingletonRole = readSingletonRole;
  // Shared by reference between the fiscal pass that WRITES it and the box-status read that surfaces
  // it: a node without a `fiscal.aeat` cert sells and chains locally, and its drain skips filing.
  const awaitingFiscalCert = { current: false };
  const clockWitnesses = createClockWitnessStore();
  const boxBoot = bootReader();
  const isMirror = holders.mode.current === "mirror";
  spare = isMirror;
  // The boot-captured read-only posture; the gate's own per-request predicate re-reads `mode` live,
  // so a promotion lifts it without a restart.
  const fencedOrMirror = isMirror || fenced;
  const restoreFirstStart = (await readRestoreFlowPhase(config.stateDir)) === "first-start";
  const adminHold = await hasShutdownMark(config.stateDir);
  const heartbeatAt =
    adminHold || seams.previousStop?.restart ? null : seams.previousStop?.heartbeatAt;
  const unexpectedStop = !fencedOrMirror && !restoreFirstStart ? (heartbeatAt ?? null) : null;
  // A restored box finishes its restore here (rebuild-first-start.ts), before the trading listener
  // reads the certificate and before the sealed-state refresh below seals it. After the peer
  // reconciliation above, so a peer that answers during THIS start can fence the box before its
  // term moves. A peer that does not answer now is not waited for: a fencing document it serves
  // later at a term no higher than the new one reads as not newer (docs/backlog.md).
  // A mirror or a fenced node defers it: nothing is re-issued or signed, and the bucket copy is
  // held. A failure does not keep the box shut: it sells, does not stream, and raises
  // restore.first_start_failed until a later start finishes. The exception is a restored
  // membership document that fails its signature check, or unreadable restore state: either
  // fails the start. Discard authority ends after this step returns, before sale routes are mounted.
  const firstStart = fencedOrMirror
    ? await deferFirstStart(config.stateDir, log)
    : await runFirstStart({
        stateDir: config.stateDir,
        db,
        node: store.node,
        ring,
        nodeId: config.node.nodeId,
        advertisedOrigin: config.managementOrigin,
        hostnames: leafHostnames,
        listIpv4: boxAddresses,
        now,
        log,
        bucketTerm: () => readBucketTerm(db, ring),
      });
  await disarmRestoreDiscard(config.stateDir);
  const isSingletonPrimary = holders.singletonRole.current === "primary";
  const acceptingSales = isSingletonPrimary && !fencedOrMirror;
  let sellingUnconfirmed = false;
  if (
    acceptingSales &&
    !restoreFirstStart &&
    canCheckBucket &&
    seams.previousStop?.restart === false &&
    heldMembership !== null &&
    servingPrimaryNodeId(heldMembership) === node.nodeId
  ) {
    const result = await waitForStartupBucket(
      startupWait,
      (signal) => readStartupBucket(startupWait, signal),
      announceWaiting,
      seams.waitingStart?.bucketWaitMs,
    );
    if (result.stopped !== undefined) return result.stopped;
    if (typeof result.answer === "object") return replacementHold(result.answer);
    sellingUnconfirmed = result.answer === "silent";
  }

  if (adminHold && acceptingSales) {
    const held = openStartupWait(startupWait, {
      kind: "shutdown",
      clear: () => clearShutdownMark(config.stateDir),
    });
    announceWaiting(held.server);
    if ((await held.ended).kind === "stopped") return held.server;
  }

  // Before the tills' notice sources, which read it. Closed on a node that is not primary at its
  // start: the watch looks only on the primary, so it would not close it there (plan decision 14).
  const clockStart = clockStartUp({ primaryAtStart: isSingletonPrimary });
  const authorityClock = createAuthorityClockStatus();
  // Asked on each call, unlike `isSingletonPrimary`: the role can change while the box runs.
  const filesRecords = () =>
    fiscalDrainEnabled(config) && holders.singletonRole.current === "primary";
  const secureCookies = resolveTradingTls(config) !== undefined;
  const isReadOnly = () => holders.mode.current === "mirror" || fenced;
  if (fencedOrMirror) {
    app.use(
      "*",
      // A mirror gates by mode, per request, so a live promotion lifts it; a fenced node gates on the
      // boot-captured `fenced`, and leaves the fence only through a fresh boot.
      readOnlyGate(isReadOnly, (c) =>
        isReadOnlyExempt(c.req, { mirror: holders.mode.current === "mirror", fenced }),
      ),
    );
  }
  await endMirrorViewer(db);
  let mainAskAuthority: Promise<string | undefined> | undefined;
  const askMainBox = async (mainId: string): Promise<MainAskResult> => {
    const held = await readNodeMembership(db);
    const main = held?.body.nodes.find((n) => n.nodeId === mainId);
    const own = held?.body.nodes.find((n) => n.nodeId === node.nodeId);
    const authority = await (mainAskAuthority ??= readVenueAuthority(config.stateDir));
    const self = { db, node: store.node, ring, nodeId: node.nodeId };
    let reason: SilentReason = "not_established";
    const answer = await askPeerStatus({
      sign: (body) => signAsThisBox(self, "query", body),
      publicKeyOf: await peerKeyOf(self, held),
      ownOrigin: own?.contactUrl || config.managementOrigin,
      authorityOf: () => authority,
      onSilent: (_id, why) => {
        reason = why;
      },
    })({ nodeId: mainId, url: main?.contactUrl ?? "", standing: "serving-primary" });
    return answer === null ? reason : "answered";
  };
  const mainNodeId =
    isMirror && heldMembership !== null ? servingPrimaryNodeId(heldMembership) : undefined;
  // Set once the trading responder starts, which announces a silence found before then.
  const venueNameAnswers: { responder?: MdnsResponder } = {};
  const mainSilence: MainSilenceWatch | undefined =
    mainNodeId === undefined || mainNodeId === node.nodeId
      ? undefined
      : startMainSilenceWatch({
          ask: seams.mainSilence?.ask ?? (() => askMainBox(mainNodeId)),
          now: Date.now,
          intervalMs: seams.mainSilence?.intervalMs ?? MAIN_ASK_INTERVAL_MS,
          silentAfterMs: seams.mainSilence?.silentAfterMs ?? MAIN_SILENT_MS,
          silentFromFirst:
            (await readStagedCopy(config.stateDir)) !== null ||
            (await readSelectedCopy(config.stateDir)) !== null,
          onChange: (silent) =>
            silent
              ? venueNameAnswers.responder?.announce(BOX_HOSTNAME)
              : venueNameAnswers.responder?.withdraw(BOX_HOSTNAME),
          log,
        });
  undoOnFailure.push(async () => mainSilence?.stop());
  const staffPageGates: MiddlewareHandler[] = [
    requestMetadata,
    handoverGate.middleware,
    buildMetadata,
  ];
  if (isMirror) {
    const gate = spareReadGate({
      main: () => mainSilence?.state(),
      mainUrl: async () => mainServerUrl(await readNodeMembership(db)),
      log,
    });
    app.use("*", gate);
    staffPageGates.push(gate);
  }
  if (isMirror)
    mountMainServerApi(
      app,
      { readMembership: () => readNodeMembership(db), main: () => mainSilence?.state() },
      log,
    );

  // The node whose DATA the node-scoped read paths display. On a mirror it is the ORIGIN primary,
  // whose node_id the venue's sales carry; `config.node.nodeId` stays the node's own identity for
  // every WRITE path.
  let dataNodeId: string = config.node.nodeId;
  if (isMirror) {
    const loaded = await readMirrorLink(store.node, config.node.nodeId);
    if (loaded === null) {
      throw new AppError("server.config_invalid", {
        variable: "box",
        reason: "mirror_requires_mirror_link",
      });
    }
    dataNodeId = loaded.originNodeId;
  }

  // `makeFiscalBackend` cross-checks `filingModule` against the enabled fiscal module, so a node
  // whose records were filed under another regime fails the boot rather than chaining under the
  // wrong one (CLAUDE.md §5).
  const filingModule = await readFilingModule(db, config.node);
  // Resolved through the generic slot so `boot.ts` names no regime package
  // (`scripts/module-seams.test.ts`).
  const enabledFiscal = fiscalSlot(enabledAtStart, filingModule);
  const declarationsSeat = enabledFiscal.declarations;
  if (declarationsSeat !== undefined)
    keptDeclarations = keptDeclarationsReader(db, declarationsSeat);
  const tillClock = systemClock();
  // Bound once the job runner is built below. The close-of-day job stamps bills opened while the
  // clock held, so a stop soon after the hold ends does not lose its moment.
  let wakeOnClockReleased = () => {};
  // Every end of a hold sets it, so the job never stamps a bill with an earlier hold's end.
  let clockReleasedAt: Date | null = null;
  const clockReleased = (at: Date | null) => {
    clockReleasedAt = at;
    wakeOnClockReleased();
  };
  const startClock = startClockState(() => clockReleased(tillClock.now().instant));
  // Bound once the clock correction is built below; until then no set can be with the host.
  let clockSetting = () => false;
  const startClockHolds = startClockGateHolds(startClock, filesRecords, () => clockSetting());
  const startClockWaits = () =>
    startClockWaiting({ state: startClock, filesRecords, witnesses: clockWitnesses });
  const nodeBackend = gateSeatOnStartClock(
    makeFiscalBackend(enabledAtStart, filingModule, db, env),
    startClockHolds,
  );
  let waitingIdentityChange: IdentityChangeNote | null = null;
  // Only a node that can add a record is asked: a mirror's copy may hold its own node's chain from
  // before it handed over, made under the producer it ran then.
  if (!fencedOrMirror && nodeBackend.checkFilingIdentity !== undefined) {
    const checkFilingIdentity = nodeBackend.checkFilingIdentity.bind(nodeBackend);
    // The gate that keeps a waiting box from selling holds only on a box that files records, so any
    // other ignores the note.
    const note = filesRecords() ? await readIdentityChangeNote(config.stateDir) : null;
    const answer = await withTransaction(db, (tx) => checkFilingIdentity(tx, node.nodeId, note));
    if (note !== null && answer?.pending) {
      waitingIdentityChange = note;
      // Asked only once a person confirms, when the correction and the job runner built below exist.
      startClock.holdForIdentityChange({
        standing: () =>
          clockStanding({
            steps: correction.steps,
            wall: () => Date.now(),
            monotonic: boxBoot.elapsed,
          }),
        onHeld: () => jobRunner.wake("clock.watch"),
      });
      log("warn", "identity_change.waiting", { release: note.release });
    } else if (note !== null && answer?.leftover) {
      await deleteLeftoverIdentityChangeNote({
        note,
        deleteNote: () => deleteIdentityChangeNote(config.stateDir),
        log,
      });
    }
  }
  const operationDescriptionDefault = offeredOperationDescriptionDefault(
    enabledFiscal.venueFields?.defaults?.operationDescription,
  );
  const venueLocale = await readVenueLocale(db);
  const tradingContext: TradingContext = {
    locale: venueLocale,
    ...node,
    simplifiedInvoiceLimit: nodeBackend.simplifiedInvoiceLimit,
    operationDescriptionRequired: enabledFiscal.venueFields !== undefined,
    operationDescriptionDefault,
    practiceMode: config.onboardingIntent === "demo" || config.onboardingIntent === "prepare",
    clockUnconfirmed: startClockHolds,
  };
  const cloudConnection = cloudOrigin
    ? createCloudConnection({
        stateDir: config.stateDir,
        managementOrigin: config.managementOrigin,
        onEmergencyHintsError: (error) =>
          log("warn", "cloud.emergency_state_failed", {
            errorCode: codeOf(error),
            errno: errnoOf(error) ?? null,
          }),
        tunnelDir: config.tunnelControlDir,
        origin: cloudOrigin,
        signIn: cloudAccountSignIn
          ? {
              ...cloudAccountSignIn,
              currentNodeId: () => (cloudPrimary() ? node.nodeId : undefined),
            }
          : undefined,
        ...cloudVenue,
        environment: config.environment === "production" ? "production" : "test",
      })
    : undefined;
  const deviceChooserEnabled = config.devMode || config.onboardingIntent === "demo";
  const captureAccountEmail = config.devMode || config.onboardingIntent === "demo";
  const captureOnly = !config.devMode && config.onboardingIntent === "demo";
  const resolveAccountEmail = () =>
    resolveEmailDelivery(db, ring, captureAccountEmail, captureOnly);
  const accountRelayAllowed = async (tx: Transaction) => captureOnly || !(await hasSavedSmtp(tx));
  const accountMailMode = async (tx: Transaction) => {
    if (!(await accountRelayAllowed(tx))) {
      try {
        return (await resolveMailDeliveryIn(tx, ring, config, "notice")).mode;
      } catch (error) {
        log("error", "mail.delivery_unavailable", { rule: "notice", errorCode: codeOf(error) });
        return "unconfigured" as const;
      }
    }
    try {
      if (await cloudConnection?.emailRelayEnabled()) return "cloud" as const;
    } catch {
      return "cloud" as const;
    }
    return (await resolveMailDeliveryIn(tx, ring, config, "notice")).mode;
  };
  const paidMail = paidEmailRouting(db, ring, config, cloudConnection);
  const cloudMail: Pick<
    MailSenderDeps,
    | "resolveAccountRelay"
    | "sendCloudEmail"
    | "noticeRelayAllowed"
    | "paidRelayAllowed"
    | "accountRelayAllowed"
  > = {
    paidRelayAllowed: paidMail.paidRelayAllowed,
    accountRelayAllowed,
    resolveAccountRelay: async (signal: AbortSignal) => {
      if (!cloudConnection || !(await accountRelayAllowed(db))) return null;
      return cloudConnection.emailRelay(signal);
    },
    sendCloudEmail: cloudConnection?.sendEmail,
    ...(cloudConnection &&
      !captureAccountEmail && {
        noticeRelayAllowed: async (tx, kind) =>
          !(await hasSavedSmtp(tx)) &&
          (kind !== "certificate_reminder" ||
            (await cloudConnection.emailRelayEnabled().catch(() => false))),
      }),
  };
  const boxNoticeRelayAllowed = async (tx: Transaction) =>
    (await cloudConnection?.emailRelayEnabled()) === true && !(await hasSavedSmtp(tx));
  const assertAccountMailPrimary = async () => {
    if (holders.singletonRole.current !== "primary") throw new AppError("node.read_only", {});
  };
  // Interim: the venue row's id; removed by S18e or S28.
  const tradingAdmission = new TradingAdmission();
  health.readTradingAdmission = () => tradingAdmission.snapshot();
  const scope = { nodeId: tradingContext.nodeId };
  const context = await withTransaction(db, async (tx) => {
    const context = await readZoneContext(tx, scope);
    if (context.savedZone.kind === "valid")
      await validateRetainedZoneClock(tx, scope, context.savedZone.timeZone, now());
    return context;
  });
  if (!fenced) await checkLeaf();
  const spareStore = isMirror ? await startServedStore() : undefined;
  if (context.savedZone.kind !== "valid") {
    tradingAdmission.repairOnly(context.savedZone.kind);
    const gate = zoneRepairGate(tradingAdmission);
    app.use("*", gate);
    mountWebhook(
      app,
      {
        db,
        ring,
        nodeId: tradingContext.nodeId,
        admission: tradingAdmission,
        environment: config.environment,
        makeStripe: defaultMakeStripe,
      },
      log,
    );
    mountNodeApi(
      app,
      {
        nodeId: tradingContext.nodeId,
        acceptingSales: false,
        environment: config.environment,
        readMembership: () => readNodeMembership(db),
        readTradingAdmission: () => tradingAdmission.snapshot(),
      },
      log,
    );
    const management = mountManagementApi(
      app,
      {
        db,
        cfg: { nodeId: tradingContext.nodeId },
        secureCookies,
        rpId: config.managementRpId,
        origin: config.managementOrigin,
        googleOidc: config.googleOidc,
        venueLocale,
        credentialKeyRing: ring,
        accountMailMode,
        assertAccountMailPrimary,
      },
      log,
    );
    const settle = async () => {
      await management.settle();
      await withTransaction(db, async () => {});
    };
    undoOnFailure.push(settle);
    mountMeApi(
      app,
      {
        db,
        venueLocale,
        onboardingIntent: config.onboardingIntent,
        modules: enabledAtStart.map((module) => module.name),
        credentialKeyRing: ring,
        rpId: config.managementRpId,
        origin: config.managementOrigin,
        accountMailMode,
        assertAccountMailPrimary,
        readTradingAdmission: () => tradingAdmission.snapshot(),
      },
      log,
    );
    mountVenueZoneRepairApi(
      app,
      {
        db,
        scope,
        admission: tradingAdmission,
        managementOrigin: config.managementOrigin,
        requestRestart: signalRestart,
        now,
      },
      log,
    );
    mountBuiltApps(
      app,
      {
        ...(config.dashboardAppDir === undefined
          ? {}
          : { dashboardAppDir: config.dashboardAppDir }),
      },
      log,
    );
    const repairMailRunner = createJobRunner({ now, log });
    const stopRepairMail = () => repairMailRunner.stopJobs();
    undoOnFailure.push(stopRepairMail);
    if (!fencedOrMirror && holders.singletonRole.current === "primary") {
      const owner = accountActionMail({
        keyRing: ring,
        emailChangeUrl: `${config.managementOrigin}/`,
        venueLocale,
        readTimeZone: () => readVenueTimeZone(db),
        readPrivacyNoticeUrl: async () =>
          (await withTransaction(db, readPrivacyContact))?.privacyNoticeUrl ?? null,
      });
      const owners = [
        owner,
        securityChangeMail({ venueLocale, readTimeZone: () => readVenueTimeZone(db) }),
      ];
      await withTransaction(db, (tx) => abandonMailClaims(tx, owners, now()));
      repairMailRunner.add(
        mailSendJob({
          db,
          owners,
          now,
          isPrimary: () => holders.singletonRole.current === "primary",
          resolveDelivery: (tx, rule) => resolveMailDeliveryIn(tx, ring, config, rule),
          ...cloudMail,
          log,
          maxSleepMs: 5000,
        }),
      );
    }
    const server = startTradingListener(config, app, now, log);
    undoOnFailure.push(() => closeListener(server));
    return makeStartedServer(
      server,
      health,
      log,
      {
        stopWork: stopRepairMail,
        settleRequests: settle,
        closePools: () => store.close(),
      },
      { stop: () => Promise.resolve() },
      startLandingListener(landingHostFor(config, isMirror), log, declarationPages),
    );
  }
  if (acceptingSales && declarationsSeat !== undefined) {
    await keepRunningDeclaration({
      root: releaseDeclaration,
      seat: declarationsSeat,
      db,
      now,
      log,
    });
  }
  tradingAdmission.admit();
  const jobRunner = createJobRunner({ now, log });
  wakeOnClockReleased = () => {
    jobRunner.wake("bills.close_of_day");
    jobRunner.wake("attendance.end_of_day");
  };
  const stopJobRunner = async () => {
    await jobRunner.stopJobs();
    await jobRunner.stopServices();
  };
  undoOnFailure.push(stopJobRunner);
  health.readJobs = () => jobRunner.views();
  const printStop = new AbortController();
  undoOnFailure.push(async () => printStop.abort());
  const liveEvents = new LiveEvents();
  const changeSources = migrationModules.flatMap((module) => module.changes ?? []);
  const resourceTypes = liveResourceTypes(changeSources, [
    ...SERVER_SETTINGS_KEYS,
    ...availableModules.flatMap((module) =>
      (module.settings ?? []).map((document) => document.module),
    ),
  ]);
  // `withWriteLock`, not `withTransaction`: creating triggers writes no `change_log` row to drain.
  await db.withWriteLock(() => installChangeFeed(db, changeSources));
  mountLiveApi(
    app,
    {
      db,
      bus: liveEvents,
      resourceTypes,
    },
    log,
  );

  const reconciler = new StripeReconciler({
    db,
    resolveAccount: stripeAccountResolver({
      db,
      ring,
      environment: config.environment,
      makeStripe: defaultMakeStripe,
    }),
    ...(timings.settlementLagMs === undefined ? {} : { settlementLagMs: timings.settlementLagMs }),
  });
  const auditDuties = [
    { duty: reconcilerAsDuty(reconciler), credentialPurpose: "payments.stripe" as const },
    ...CARD_PROVIDERS.flatMap((provider) =>
      provider.createReconciler === undefined
        ? []
        : [
            {
              duty: reconcilerAsDuty(
                provider.createReconciler({
                  db,
                  ring,
                  environment: config.environment,
                  incidents: recordIncidentOnce,
                  captureAlerts: { raise: recordIncidentOnce, handle: markIncidentHandled },
                  reconcileMoney: reconciliationMoneyGates({
                    db,
                    backend: nodeBackend,
                    admission: tradingAdmission,
                    cfg: tradingContext,
                    clock: systemClock(),
                    clockUnconfirmed: startClockHolds,
                    isPrimary: () => holders.singletonRole.current === "primary",
                    isReadOnly,
                  }),
                  heldAlerts: {
                    raise: recordIncidentOnce,
                    current: currentIncidentsOf,
                    handle: markIncidentHandled,
                  },
                }),
              ),
              credentialPurpose: provider.credentialPurpose,
            },
          ],
    ),
  ];

  // Registered before the API mounts so it wraps them.
  app.use("/api/*", corsForVenue(allowOrigin));
  // A rerouted till fetches menu photos cross-origin.
  app.use("/media/*", corsForVenue(allowOrigin));

  mountDeviceLiveApi(
    app,
    {
      db,
      bus: liveEvents,
      resourceTypes,
      devMode: config.devMode,
      deviceChooserEnabled,
    },
    log,
  );

  mountWebhook(
    app,
    {
      db,
      ring,
      nodeId: config.node.nodeId,
      admission: tradingAdmission,
      environment: config.environment,
      makeStripe: defaultMakeStripe,
    },
    log,
  );
  const { contentLanguageRules, contentLanguageNote } = await readVenueContentLanguagePolicy(db);
  const cardSimulator = await createCardSimulatorSeat({
    db,
    onboardingIntent: config.onboardingIntent,
    paymentsEnabled: enabledAtStart.some((module) => module.name === "payments"),
  });
  // One pool, shared by the pay route and the payments management surface below, so a reader added
  // or a credential rotated there evicts the exact provider the next sale uses.
  const cardPool =
    seams.cardPool?.({ db }) ??
    createCardProviderPool({
      providers: CARD_PROVIDERS,
      db,
      ring,
      environment: config.environment,
      incidents: recordIncidentOnce,
      captureAlerts: { raise: recordIncidentOnce, handle: markIncidentHandled },
    });
  const clockService = sharedClockServiceReading(boxHost, now);
  const readClockService = clockService.read;
  const recordHeads = (tx: Transaction) => nodeBackend.recordHeads?.(tx) ?? Promise.resolve({});
  // Before the tills' routes, which set the clock through it.
  const correction = clockCorrection({
    host: boxHost,
    backend: nodeBackend,
    store: clockWitnesses,
    clock: tillClock,
    boot: boxBoot,
    read: (fn) => db.withWriteLock(() => fn(db)),
    transaction: (fn) => withTransaction(db, fn),
    // Called only once a set has run, after the email duty below has started.
    onCorrected: (incident) => boxEmails.remember(incident),
    onSetEnded: clockReleased,
    nodeId: tradingContext.nodeId,
    log,
    start: { state: startClock, heads: recordHeads },
  });
  clockSetting = () => correction.unwrittenStep() === "setting";
  const tableRemovals = enabledTableRemovals(
    ALL_MODULES.filter((module) => (appliedModuleVersions[migrationSetOf(module)] ?? 0) > 0),
  );
  const workforceEnabled =
    !fencedOrMirror && enabledAtStart.some((module) => module.name === "workforce");
  const timeRecordExporter = selectTimeRecordExport(enabledAtStart);
  const attendanceRecorder = workforceEnabled ? recordAttendanceFact : undefined;
  const testPages = createPageTestPages(undefined, () =>
    publishState(liveEvents, "print_jobs", log),
  );
  mountTillApi(
    app,
    {
      db,
      exporter: timeRecordExporter,
      backend: nodeBackend,
      admission: tradingAdmission,
      liveEvents,
      clock: tillClock,
      cfg: tradingContext,
      floorAnnotators: enabledFloorAnnotators(enabledAtStart),
      tableRemovals,
      secureCookies,
      get cardProvider() {
        return cardSimulator.current();
      },
      refundSimulator: cardSimulator.forExistingPayments,
      pool: cardPool,
      paymentsEnabled: enabledAtStart.some((module) => module.name === "payments"),
      disk: diskFull,
      clockUnconfirmed: startClockHolds,
      providers: CARD_PROVIDERS,
      venueLocale,
      onboardingIntent: config.onboardingIntent,
      devMode: config.devMode,
      deviceChooserEnabled,
      invoiceEmailAvailable: paidMail.invoiceEmailAvailableIn,
      addressLookup: { connection: cloudConnection, isPrimary: () => cloudServing() },
      testPages,
      workforceEnabled,
      attendanceResponsesEnabled: isSingletonPrimary,
      cloudEmergency: () => readCloudEmergency(),
      attendance: attendanceRecorder,
      boxClock: {
        correction,
        startUp: clockStart,
        steady: () => performance.now(),
        requestFromBox: seams.requestFromBox,
        start: { state: startClock, heads: recordHeads },
      },
    },
    log,
  );
  mountNodeApi(
    app,
    {
      nodeId: tradingContext.nodeId,
      acceptingSales,
      admissionsClosed: () => health.takesNoSales === true || health.adminPaused?.() === true,
      readTradingAdmission: () => tradingAdmission.snapshot(),
      environment: config.environment,
      readMembership: () => readNodeMembership(db),
    },
    log,
  );
  // Deliberately outside the `!fencedOrMirror` block: a spare asks its main box for its agent's
  // token, and any other such node refuses.
  const enrolAuthority =
    isMirror && !fenced ? await readVenueAuthority(config.stateDir) : undefined;
  mountNodeEnrolApi(
    app,
    {
      db,
      nodeId: tradingContext.nodeId,
      isPrimary: isSingletonPrimary && !fencedOrMirror,
      requestProvenFromBox: seams.requestProvenFromBox,
      ...(isMirror && !fenced
        ? {
            spare: {
              node: store.node,
              ring,
              exchange: {
                timeoutMs: 5_000,
                authorityOf: () => enrolAuthority,
                lookup: seams.boxLookup,
              },
            },
          }
        : {}),
    },
    log,
  );
  const readRecoveryKey = async (): Promise<string | undefined> =>
    loadRecoveryKey(await loadBoxEnv(base, config.stateDir));
  const peerDeps = { db, node: store.node, ring, nodeId: tradingContext.nodeId };
  let readSendingStream = () => ({ state: "off" }) as import("@waitron/stream").StreamView;
  const spareFollow =
    isMirror || acceptingSales
      ? startSpareFollow({
          ...peerDeps,
          stateDir: config.stateDir,
          litestreamBin: config.litestreamBin,
          mirror: isMirror,
          ...(spareStore === undefined ? {} : { store: spareStore }),
          readRecoveryKey,
          now,
          log,
          readStream: () => readSendingStream(),
          ...(seams.stream?.spawn === undefined ? {} : { spawn: seams.stream.spawn }),
          ...(storeLookup === undefined ? {} : { lookup: storeLookup }),
        })
      : undefined;
  undoOnFailure.push(async () => spareFollow?.stop());
  mountPeerStatusApi(
    app,
    { ...peerDeps, followNow: now, readFollow: () => spareFollow?.progress() ?? null },
    log,
  );
  mountHandoverStatusApi(app, peerDeps, log);
  mountPrintAgentEnrolApi(
    app,
    { ...peerDeps, isPrimary: isSingletonPrimary && !fencedOrMirror },
    log,
  );
  const handoverDestinationDuty = await startHandoverDestinationDuty({
    ...peerDeps,
    stateDir: config.stateDir,
    venueDir: config.venueDir,
    log,
    restart,
    statfs: seams.freeSpaceWatch?.statfs,
    compare: (operation, indicator, copyPath, options) =>
      compareFinalCopy(
        {
          ...peerDeps,
          stateDir: config.stateDir,
          modules: enabledAtStart,
          migrationsRoot: config.migrationsRoot,
        },
        operation,
        indicator,
        copyPath,
        options,
      ),
  });
  if (handoverDestinationDuty !== undefined) {
    undoOnFailure.push(() => handoverDestinationDuty.stop());
  }
  const chartPost = postChartToSource({ db, node: store.node, nodeId: tradingContext.nodeId, log });
  undoOnFailure.push(() => chartPost.stop());
  mountHandoverDestinationApi(
    app,
    {
      ...peerDeps,
      stateDir: config.stateDir,
      venueDir: config.venueDir,
      migrationsRoot: config.migrationsRoot,
    },
    log,
    () => handoverDestinationDuty?.wake(),
  );
  // The backup routes write `backup.env` in these turns too: two writes side by side would share its
  // staging name.
  const backupTurns = createTurns();
  mountSpareSettingsApi(app, { ...peerDeps, stateDir: config.stateDir, turns: backupTurns }, log);
  mountNodeMembershipApi(
    app,
    {
      db,
      node: store.node,
      nodeId: tradingContext.nodeId,
      stepDown: (request) => stepDownHere(request),
      selling: () => holders.mode.current !== "mirror" && !fenced,
    },
    log,
  );
  // Daily attendance can run during startup. A month close needs the clock watch's anchor.
  let monthCloseClockUnconfirmed = () => true;
  if (workforceEnabled) {
    jobRunner.add(
      attendanceJob({
        db,
        exporter: timeRecordExporter,
        nodeId: tradingContext.nodeId,
        clockUnconfirmed: () => monthCloseClockUnconfirmed(),
        now,
        isPrimary: () => holders.singletonRole.current === "primary",
        maxSleepMs: timings.maxTickMs,
      }),
    );
  }
  if (certificateDutiesEnabled(enabledFiscal, config)) {
    jobRunner.add(
      certificateReminderJob({
        db,
        seat: enabledFiscal.certificate,
        nodeId: tradingContext.nodeId,
        venueLanguage: venueLocale === "es-ES" ? "es" : "en",
        now,
        isPrimary: () => holders.singletonRole.current === "primary",
        resolveDelivery: resolveAccountEmail,
        ...(cloudConnection &&
          !captureAccountEmail && {
            cloud: {
              enabled: cloudConnection.emailRelayEnabled,
              resolveGrant: cloudConnection.emailRelay,
            },
          }),
      }),
    );
  }
  // The operational surface (print agents, devices, pairing, card readers) is not mounted on a
  // read-only node at all, so even its safe-verb reads are absent, not merely its writes refused.
  // Un-mounting at boot rather than gating per request is deliberate; see read-only-gate.ts's header.
  if (!fencedOrMirror) {
    // A clock step can date new mail before start, so identify prior episodes by their row ids.
    const previousEpisodeMailIds = new Set<string>();
    const owners = [
      invoiceMail({
        db,
        readDocument: (tx, delivery) =>
          readReceiptEmailDocument(nodeBackend, tx, tradingContext, delivery.saleId),
        readPrivacy: (tx, delivery) => readInvoiceEmailPrivacy(nodeBackend, tx, delivery.saleId),
      }),
      dailyReportMail({
        managementOrigin: config.managementOrigin,
        nodeId: tradingContext.nodeId,
        venueLanguage: venueLocale === "es-ES" ? "es" : "en",
      }),
      securityChangeMail({ venueLocale, readTimeZone: () => readVenueTimeZone(db) }),
      emailChangedMail({ venueLocale, readTimeZone: () => readVenueTimeZone(db) }),
      roleMembershipMail({ venueLocale, readTimeZone: () => readVenueTimeZone(db) }),
      boxAlertMail({
        previousEpisodeMailIds,
        venueLanguage: venueLocale === "es-ES" ? "es" : "en",
        log,
      }),
      ...(certificateDutiesEnabled(enabledFiscal, config)
        ? [
            certificateReminderMail({
              seat: enabledFiscal.certificate,
              nodeId: tradingContext.nodeId,
              venueLanguage: venueLocale === "es-ES" ? "es" : "en",
            }),
          ]
        : []),
      ...(workforceEnabled
        ? [
            attendanceReminderMail({
              nodeId: tradingContext.nodeId,
              venueLanguage: venueLocale === "es-ES" ? "es" : "en",
            }),
            monthlyHoursReminderMail({
              managementOrigin: config.managementOrigin,
              venueLanguage: venueLocale === "es-ES" ? "es" : "en",
            }),
          ]
        : []),
      accountActionMail({
        keyRing: ring,
        emailChangeUrl: `${config.managementOrigin}/`,
        venueLocale,
        readTimeZone: () => readVenueTimeZone(db),
        readPrivacyNoticeUrl: async () =>
          (await withTransaction(db, readPrivacyContact))?.privacyNoticeUrl ?? null,
      }),
    ];
    await withTransaction(db, async (tx) => {
      if (isSingletonPrimary) {
        const rows = await tx
          .select({ id: outgoingMail.id })
          .from(outgoingMail)
          .where(transientBoxAlertMail());
        for (const row of rows) previousEpisodeMailIds.add(row.id);
        await abandonMailClaims(tx, owners, now());
      }
      // Mail owns email claims, including a pending mail whose delivery is still sending.
      await expireInvoiceDeliveryClaims(tx, now(), true);
    });
    jobRunner.add(
      mailSendJob({
        db,
        owners,
        now,
        isPrimary: () => holders.singletonRole.current === "primary" && diskFull.since() === null,
        resolveDelivery: (tx, rule) => resolveMailDeliveryIn(tx, ring, config, rule),
        ...cloudMail,
        log,
        bus: liveEvents,
        boxAlertsOnly: () => health.adminPaused?.() ?? false,
        maxSleepMs: 60_000,
      }),
    );
    const demoPrinter = await configureDemoPrinter(db, tradingContext.practiceMode === true);
    if (demoPrinter !== null) {
      jobRunner.add(demoPrinterJob(db, demoPrinter, log));
    }
    // ONE pairing window for the venue: every surface that has a knock shares this holder. In memory,
    // so a restart or a promotion starts SHUT — a node that has just taken over must not inherit an
    // open door.
    const pairingMode = createPairingMode({
      changed: () => publishState(liveEvents, "pairing", log),
    });
    const printerNotices = devicePrinterNoticeSources({ now, testPages });
    mountDeviceApi(
      app,
      {
        db,
        cfg: tradingContext,
        secureCookies,
        pairingMode,
        devMode: config.devMode,
        deviceChooserEnabled,
        venueDomain: config.venueDomain,
        disk: diskFull,
        notices: {
          sources: deviceNoticeSources(
            {
              disk: diskFull,
              space: freeSpace,
              clockCheck: tillClockCheck({
                startUp: clockStart,
                backend: nodeBackend,
                filesRecords,
                start: startClock,
              }),
              // The waiting start alone: its words say devices are awaited, untrue during a set.
              startClockWaits,
            },
            enabledAtStart,
          ),
          deviceSources: async (deviceId) => [
            ...printerNotices(deviceId),
            await deviceClockNoticeSource(
              { witness: (id) => clockWitnesses.witness(id), status: readClockService },
              deviceId,
            ),
          ],
          clock: tillClock,
          filing: () => ({ enabled: filesRecords() }),
        },
        clockWitnesses,
        requestFromBox: seams.requestFromBox,
        attendance: attendanceRecorder,
        attendanceClock: tillClock,
      },
      log,
    );
    mountJoinApi(
      app,
      { db, cfg: tradingContext, pairingMode, deviceAddress: `${config.managementOrigin}/till/` },
      log,
    );
    mountPrintApi(
      app,
      {
        db,
        bus: liveEvents,
        stopping: AbortSignal.any([handoverGate.closed, printStop.signal]),
        cfg: tradingContext,
        readMembership: () => readNodeMembership(db),
        pairingMode,
        venueLocale,
        listIpv4: boxAddresses,
        receiptQrText: nodeBackend.receiptQrText,
        readInvoiceDocument: (tx, saleId) =>
          readInvoiceDocument(nodeBackend, tx, tradingContext, saleId),
        layOutSaleReceipt: saleReceiptLayout(nodeBackend, tradingContext),
        testPages,
      },
      log,
    );
    mountPaymentsApi(
      app,
      {
        db,
        backend: nodeBackend,
        admission: tradingAdmission,
        clock: tillClock,
        cfg: tradingContext,
        isPrimary: () => holders.singletonRole.current === "primary",
        ring,
        environment: config.environment,
        pool: cardPool,
        paymentsEnabled: enabledAtStart.some((module) => module.name === "payments"),
        providers: CARD_PROVIDERS,
        simulator: cardSimulator.forExistingPayments,
        cardSimulator,
        onboardingIntent: config.onboardingIntent,
        attendance: attendanceRecorder,
        clockUnconfirmed: startClockHolds,
      },
      log,
    );
  }
  mountModulesApi(
    app,
    {
      db,
      modules: availableModules,
      isPrimary: () => holders.singletonRole.current === "primary",
      migrationsRoot: config.migrationsRoot,
      enabled: enabledAtStart.map((module) => module.name),
      providers: CARD_PROVIDERS,
    },
    log,
  );
  const backupDeadlines: { archive: string | null; cloud: string | null } = {
    archive: null,
    cloud: null,
  };
  mountThemesApi(app, { db }, log);
  mountVenueSettingsApi(
    app,
    {
      db,
      fiscal: enabledFiscal,
      venueLocale,
      contentLanguageRules,
      contentLanguageNote,
      readBackupDeadlines: () => ({ ...backupDeadlines }),
      addressLookup: { connection: cloudConnection, isPrimary: () => cloudServing() },
    },
    log,
  );
  mountReceiptPreviewApi(
    app,
    {
      db,
      cfg: tradingContext,
      receiptQrText: nodeBackend.receiptQrText,
      validateOperationDescription: enabledFiscal.venueFields?.validateOperationDescription,
    },
    log,
  );
  const managementApi = mountManagementApi(
    app,
    {
      db,
      cfg: { nodeId: tradingContext.nodeId },
      venueCfg: tradingContext,
      validateOperationDescription: enabledFiscal.venueFields?.validateOperationDescription,
      secureCookies,
      rpId: config.managementRpId,
      origin: config.managementOrigin,
      googleOidc: config.googleOidc,
      venueLocale,
      credentialKeyRing: ring,
      tableRemovals,
      accountMailMode,
      assertAccountMailPrimary,
    },
    log,
  );
  const settleManagementRequests = async (): Promise<void> => {
    await managementApi.settle();
    // An answered reset's mail-settings, time-zone and privacy-page reads joined the write queue
    // before `settle` resolved.
    await withTransaction(db, async () => {});
  };
  undoOnFailure.push(settleManagementRequests);
  if (config.onboardingIntent === "prepare" || config.onboardingIntent === "live") {
    mountConfigurationExportApi(
      app,
      {
        db,
        cfg: {
          nodeId: tradingContext.nodeId,
        },
        modules: enabledAtStart,
        moduleVersions: appliedModuleVersions,
      },
      log,
    );
  }
  mountEmailSettingsApi(
    app,
    {
      db,
      ring,
      config,
      ...(cloudConnection && {
        cloud: cloudConnection,
        refreshCloudMail: () => cloudConnection.emailRelay(),
      }),
    },
    log,
  );
  const certificateDiagnosis =
    enabledFiscal.certificate?.diagnose !== undefined &&
    enabledFiscal.certificate.diagnoseInChild !== undefined
      ? createCertificateDiagnosisRunner({ fiscalId: enabledFiscal.id })
      : undefined;
  if (certificateDiagnosis) undoOnFailure.push(() => certificateDiagnosis.stop());
  if (enabledFiscal.certificate !== undefined) {
    mountFiscalCertificateApi(
      app,
      {
        db,
        ring,
        seat: enabledFiscal.certificate,
        diagnosisRunner: certificateDiagnosis,
        nodeId: tradingContext.nodeId,
        environment: config.environment,
        filing: filesRecords,
        now,
      },
      log,
    );
  }
  mountEmailInboxApi(
    app,
    {
      db,
      resolveMode: async () => (await resolveAccountEmail()).mode,
      mailpit: createMailpitClient("http://127.0.0.1:8025"),
    },
    log,
  );
  mountDiagnosticsApi(app, { db, reader, verbosity, now }, log);
  mountMenuApi(
    app,
    {
      db,
      clock: tillClock,
      clockUnconfirmed: startClockHolds,
      venueCfg: tradingContext,
      managementOrigin: config.managementOrigin,
      contentLanguageRules,
      contentLanguageNote,
      venueLocale,
    },
    log,
  );
  mountUnitsApi(app, { db, venueLocale }, log);
  mountPurchasingApi(app, { db }, log);
  const wakeFiscalDrain = () => jobRunner.wake("fiscal.drain");
  // Every ENABLED module's routes, so a module toggled off mounts nothing. `core.seatTable` closes
  // over the full `tradingContext` here, so `nodeId` never enters a module's cfg.
  const nodePreparation = createNodeOperationPreparation({
    testClock: seams.testClock,
    clockCorrection: correction,
    timeServiceSynchronised,
    db,
    nodeDb: store.node,
    node: { nodeId: tradingContext.nodeId },
    modules: enabledModules(ALL_MODULES, moduleConfig),
    credentialKeyRing: ring,
    stateDir: config.stateDir,
    venueDir: config.venueDir,
    coordinator: firstSetupHost.coordinator,
    environment: env,
    isLiveWritable: () =>
      holders.mode.current === "primary" && holders.singletonRole.current === "primary" && !fenced,
  });
  const routeCtx: ModuleRouteContext = {
    recordGeneration: moduleRecordGeneration({
      nodeId: tradingContext.nodeId,
      environment: config.environment,
      clock: tillClock,
      returnSource: (tx) =>
        formerMainForReturn({ db, node: store.node, ring, nodeId: tradingContext.nodeId }, tx),
      mode: () => holders.mode.current,
      role: () => holders.singletonRole.current,
      fenced: () => fenced,
      trading: tradingAdmission,
      clockUnconfirmed: startClockHolds,
    }),
    liveOperations: createLiveModuleOperation({
      node: { nodeId: tradingContext.nodeId },
      preparation: nodePreparation,
      requestFromBox: seams.requestFromBox,
    }),
    db,
    cfg: {
      contentDefaultLanguage: venueLocale,
      operationDescriptionRequired: enabledFiscal.venueFields !== undefined,
      operationDescriptionDefault,
    },
    maxUploadBytes: MAX_UPLOAD_BYTES,
    renderReceiptLogo: drawLogoRasters,
    core: moduleCoreServices(tradingContext, tableRemovals, () => tillClock.now().instant),
    fiscalDrain: {
      filing: filesRecords,
      awaitingCertificate: () => awaitingFiscalCert.current,
      wake: wakeFiscalDrain,
    },
  };
  mountReturnRecordsApi(
    app,
    {
      db,
      node: store.node,
      ring,
      nodeId: tradingContext.nodeId,
      modules: enabledAtStart,
      requireWritable: () => routeCtx.recordGeneration!.requireWritable(),
      wake: wakeFiscalDrain,
      now,
    },
    log,
  );
  mountResetOrderApi(
    app,
    {
      db,
      node: store.node,
      ring,
      nodeId: tradingContext.nodeId,
      modules: enabledAtStart,
      now,
      reloadStream: () => backupTurns(() => streamHost.reload()),
    },
    log,
  );
  for (const m of enabledAtStart) m.routes?.mount(app, routeCtx, log);
  // `dataNodeId`, not this node's own id: see its declaration above.
  mountReportApi(
    app,
    {
      db,
      cfg: { nodeId: dataNodeId },
      venueLocale,
      hasReturnedInvoices: nodeBackend.hasReturnedInvoices?.bind(nodeBackend),
      returnedInvoices: nodeBackend.returnedInvoices?.bind(nodeBackend),
    },
    log,
  );
  const taxOfficeFreeBytes = () => lowestFreeBytes([config.stateDir, config.venueDir]);
  const taxOfficeMonthBuilds = createTaxOfficeMonthBuilds({
    dir: join(config.stateDir, TAX_OFFICE_DOWNLOADS_DIR),
    now,
    entries: taxOfficeMonthSource({ db, backend: nodeBackend, tradingContext, log }),
    changed: () => publishState(liveEvents, "tax_office_download", log),
    wake: () => jobRunner.wake("tax_office.month_zip"),
    log,
    freeBytes: taxOfficeFreeBytes,
  });
  jobRunner.add(taxOfficeMonthBuilds.job());
  mountTaxOfficeApi(
    app,
    {
      db,
      cfg: { nodeId: dataNodeId },
      backend: nodeBackend,
      tradingContext,
      venueLocale,
      builds: taxOfficeMonthBuilds,
      freeBytes: taxOfficeFreeBytes,
    },
    log,
  );
  mountOrdersApi(
    app,
    {
      db,
      backend: nodeBackend,
      cfg: { nodeId: dataNodeId },
      tradingContext,
      devMode: config.devMode,
      deviceChooserEnabled,
      invoiceEmailAvailable: paidMail.invoiceEmailAvailable,
    },
    log,
  );
  mountInvoiceCustomerDataApi(
    app,
    {
      db,
      backend: nodeBackend,
      tradingContext,
      venueLocale,
      onMirror: () => holders.mode.current === "mirror",
      now,
    },
    log,
  );
  mountWorkforceApi(
    app,
    {
      db,
      cfg: { nodeId: tradingContext.nodeId },
      exporter: timeRecordExporter,
      ...(enabledAtStart.some((module) => module.name === "workforce-es")
        ? {}
        : {
            resolveRules: async () => {
              throw new AppError(WORK_TIME_RULES_NOT_FOUND, {});
            },
          }),
    },
    log,
  );
  if (workforceEnabled && isSingletonPrimary)
    mountManagementAttendanceApi(
      app,
      {
        db,
        cfg: { nodeId: tradingContext.nodeId },
        now,
        exporter: timeRecordExporter,
      },
      log,
    );
  const describeShifts: NonNullable<WaitronModule["describeShifts"]> = async (tx, shiftIds) => {
    const descriptions = new Map<string, string>();
    for (const module of enabledAtStart) {
      if (module.describeShifts === undefined) continue;
      for (const [id, description] of await module.describeShifts(tx, shiftIds))
        descriptions.set(id, description);
    }
    return descriptions;
  };
  mountScheduleApi(
    app,
    { db, describeShifts, disk: diskFull, devMode: config.devMode, deviceChooserEnabled },
    log,
  );
  mountMeApi(
    app,
    {
      db,
      describeShifts,
      readTradingAdmission: () => tradingAdmission.snapshot(),
      venueLocale,
      onboardingIntent: config.onboardingIntent,
      get simulatedCardPayments() {
        return cardSimulator.current() !== undefined;
      },
      changePosition: () => liveEvents.position,
      modules: enabledAtStart.map((m) => m.name),
      credentialKeyRing: ring,
      rpId: config.managementRpId,
      origin: config.managementOrigin,
      accountMailMode,
      assertAccountMailPrimary,
    },
    log,
  );
  mountPersonalDataExportApi(
    app,
    {
      db,
      modules: enabledAtStart,
      serverParts: personalDataServerParts(enabledAtStart, db),
      venueLocale,
      now,
    },
    log,
  );
  // Filled by the supervisor's sweep and read by the backups alert source below.
  const backupOutcomes: BackupOutcomeHolder = { failed: new Map() };
  const stagingTurn = createStagingTurn();
  const backupRoom = createBackupRoomHooks({
    db,
    nodeId: tradingContext.nodeId,
    fiscal: enabledFiscal,
  });
  await recordStartDeletions({
    stateDir: config.stateDir,
    venueDir: config.venueDir,
    record: backupRoom.recordArchivesDeleted,
    log,
  });
  // A write-lock turn, not a transaction: a run, or the free-space watch, on a nearly full disk must
  // still read it.
  const latestClockStep = latestClockStepFor(correction, async () => {
    const read = nodeBackend.latestClockStep?.bind(nodeBackend);
    return read === undefined ? null : db.withWriteLock(() => read(db));
  });
  const cloudPrimary = () =>
    holders.mode.current === "primary" && holders.singletonRole.current === "primary" && !fenced;
  const backupSupervisor = new BackupSupervisor({
    bus: liveEvents,
    onReloaded: () => jobRunner.wake("backups.scheduled"),
    buildConfig: async () =>
      loadBackupSettings({
        env: await loadBoxEnv(base, config.stateDir),
        readSealedWithMeta: () => readArchiveSettingsWithMeta(db, ring),
      }),

    readSingletonRole: () => holders.singletonRole.current,
    venueDir: config.venueDir,
    modules: availableModules,
    environment: config.environment,
    stateDir: config.stateDir,
    jitterSeed: tradingContext.nodeId,
    // The venue's wall clock, so a wall-clock schedule fires in the venue's local time.
    readClock: () =>
      withTransaction(db, async (tx) => {
        return resolveVenueClock(tx, tradingContext.nodeId);
      }),
    cloudTarget: createCloudArchiveTarget({
      stateDir: config.stateDir,
      connection: cloudConnection,
      sourceNodeId: tradingContext.nodeId,
      isPrimary: cloudPrimary,
      upload: async (grant, file, metadata, signal) => {
        await uploadCloudCaptureFile(grant, file, metadata, { signal });
      },
    }),
    readCloudStatus: cloudConnection?.status,
    outcomes: backupOutcomes,
    onScheduled: (at, cloud) => {
      backupDeadlines.archive = at === null ? null : new Date(at).toISOString();
      backupDeadlines.cloud = cloud ? backupDeadlines.archive : null;
    },
    stagingTurn,
    readInstallationStart: backupRoom.readInstallationStart,
    recordArchivesDeleted: backupRoom.recordArchivesDeleted,
    latestClockStep,
    nodeId: tradingContext.nodeId,
    log,
  });
  undoOnFailure.push(() => backupSupervisor.stop());
  correction.addAnchor({ reanchor: () => backupSupervisor.noteClockStep() });
  await backupSupervisor.reload({ resumeCloudDeadline: true });
  jobRunner.add(backupsJob(backupSupervisor, () => holders.singletonRole.current === "primary"));
  const sealedStateStatus: SealedStateStatus = { failedSince: null, errorCode: null };
  // After migrations, so the row's manifest names the schema the database holds.
  const sealedState = createSealedStateRefresher({
    db,
    node: store.node,
    nodeId: tradingContext.nodeId,
    stateDir: config.stateDir,
    venueDir: config.venueDir,
    modules: availableModules,
    resolvers: {},
    environment: config.environment,
    readSealingKey: () => readSealingKeyFrom(db, config.stateDir, base),
    now,
    log,
    status: sealedStateStatus,
  });
  // Reached by every boot past setup and adoption, standby and mirror included: each node writes its
  // own row by design (one row per node; owner, 2026-09-24).
  await sealedState.refresh();
  // The live copy of venue.db to the owner's bucket, primary only. `start()` returns without
  // waiting for the bucket, so a bucket that never answers cannot hold boot or a sale.
  const streamHost = new StreamHost({
    bus: liveEvents,
    db,
    node: store.node,
    ring,
    nodeId: tradingContext.nodeId,
    venueDir: config.venueDir,
    stateDir: config.stateDir,
    litestreamBin: config.litestreamBin,
    log,
    now,
    isPrimary: () => holders.singletonRole.current === "primary",
    mayStream: () => firstStart.mayStream,
    readRecoveryKey: async () => {
      const env = await loadBoxEnv(base, config.stateDir);
      const numbered = loadNumberedBackupKey(env);
      if (numbered !== undefined) return { key: numbered.key, numbered };
      const key = loadRecoveryKey(env);
      return key === undefined ? undefined : { key };
    },
    refreshSealedState: () => sealedState.refresh(),
    ...(storeLookup === undefined ? {} : { storeLookup }),
    ...seams.stream,
  });
  let shutdownStep = "shutdown_preparation";
  let streamStopping = false;
  let streamStopTimer: Timer | undefined;
  const stopStream = () => {
    streamStopping = true;
    streamStopTimer?.cancel();
    return streamHost.stop();
  };
  undoOnFailure.push(async () => {
    streamStopping = true;
    streamStopTimer?.cancel();
  });
  void whenShutdownStarts().then((startedAt) => {
    if (streamStopping) return;
    const reserve = SHUTDOWN_DEADLINE_MS - LITESTREAM_SHUTDOWN_TIMEOUT_MS - 100;
    const stopAtReserve = () => {
      log("warn", "server.shutdown_step_overran", {
        step: shutdownStep,
        streamState: streamHost.status().state,
      });
      void stopStream().catch((error: unknown) =>
        log("error", "stream.stop_failed", { errorCode: codeOf(error) }),
      );
    };
    const remaining = reserve - (performance.now() - startedAt);
    if (remaining <= 0) stopAtReserve();
    else streamStopTimer = unrefTimer(remaining, stopAtReserve);
  });
  const stopSealingNodeCommits = store.node.onCommit(() => jobRunner.wake("backups.sealed_state"));
  jobRunner.add(
    sealedStateJob(
      {
        refresh: async () => {
          const outcome = await sealedState.refresh();
          const status = streamHost.status();
          if (
            outcome === "sealed" &&
            status.state === "off" &&
            "reason" in status &&
            status.reason === "reseal_required"
          )
            jobRunner.wake("stream");
          return outcome;
        },
        settled: () => sealedState.settled(),
      },
      stopSealingNodeCommits,
    ),
  );
  await jobRunner.addService({
    ...streamService(streamHost, () => holders.singletonRole.current === "primary"),
    stop: stopStream,
  });
  readSendingStream = () => streamHost.status();
  health.readStream = () => streamHost.status();
  // Only the one main box records its spare.
  const spareJoin = acceptingSales
    ? startSpareJoin({
        db,
        node: store.node,
        ring,
        nodeId: tradingContext.nodeId,
        stateDir: config.stateDir,
        stream: streamHost,
        turns: backupTurns,
        log,
        ...(storeLookup === undefined ? {} : { storeLookup }),
      })
    : undefined;
  undoOnFailure.push(async () => spareJoin?.stop());
  // The settings carry the recovery key, so every send is checked under the venue authority.
  const spareAuthority = acceptingSales ? await readVenueAuthority(config.stateDir) : undefined;
  const spareSettings = acceptingSales
    ? runSpareSettings({
        db,
        node: store.node,
        ring,
        nodeId: tradingContext.nodeId,
        stateDir: config.stateDir,
        exchange: {
          timeoutMs: 5_000,
          authorityOf: () => spareAuthority,
          lookup: seams.boxLookup,
        },
        ...seams.spareSettings,
        log,
      })
    : undefined;
  undoOnFailure.push(async () => spareSettings?.stop());

  // Dashboard alerts, mounted after the backup supervisor exists because the backups source reads
  // it. The claims come from every module; the checks run only for the enabled set, whose tables are
  // migrated.
  const cardRuntimeDeps = (): CardProviderRuntimeDeps => ({
    db,
    ring,
  });
  // The reader status is reused for five minutes so an open dashboard's minute-by-minute poll does
  // not hammer the provider; the backup freshness for one minute.
  const backupCache = createTtlCache<BackupStatus>({ ttlMs: 60_000, now });
  const batteryCache = createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now });
  const backupSource = backupAlertSource({
    listStatus: () =>
      backupCache.get("status", () => backupSupervisor.status().then((s) => s.backupStatus)),
    outcomes: backupOutcomes,
    now,
    readStream: () => streamHost.status(),
    readSpare: () => spareFollow?.facts() ?? Promise.resolve(null),
  });
  jobRunner.add(
    freeSpaceJob({
      dir: config.venueDir,
      state: freeSpace,
      disk: diskFull,
      intervalMs: seams.freeSpaceWatch?.intervalMs ?? FREE_SPACE_CHECK_MS,
      now,
      log,
      restoreSpare,
      freeOldBackups: lowSpaceBackupDeletion({
        nodeId: tradingContext.nodeId,
        dir: config.venueDir,
        staging: stagingTurn,
        backends: () => runningLocalBackends(backupSupervisor.current()),
        installationStartedAt: backupRoom.readInstallationStart,
        latestClockStep,
        retainDays: () => backupSupervisor.current().retention?.days,
        onArchivesDeleted: backupRoom.recordArchivesDeleted,
        now,
        log,
        ...(seams.freeSpaceWatch?.statfs ? { statfs: seams.freeSpaceWatch.statfs } : {}),
      }),
      ...(seams.freeSpaceWatch?.statfs ? { statfs: seams.freeSpaceWatch.statfs } : {}),
    }),
  );
  const emailNoticeLog = createStaffNoticeLog(log);
  const emailNoticeSources = enabledStaffNoticeSources(enabledAtStart);
  const readModuleNotices = async () => {
    const reading = emailNoticeLog.begin();
    const read = await readStaffNoticesInTurns(
      db,
      emailNoticeSources.map(({ owner, source }) => ({
        owner,
        source: { read: (ctx) => source.read({ ...ctx, filing: { enabled: filesRecords() } }) },
      })),
      { reading: tillClock.now(), log: emailNoticeLog.log },
    );
    reading.settle(read.unavailable);
    return read;
  };
  const upgradeResultCache = createTtlCache<LastOfferedUpgrade | null>({ ttlMs: 60_000, now });
  const readLastOfferedUpgrade = () =>
    upgradeResultCache.get("result", async () => (await hostClient.lastOfferedUpgrade?.()) ?? null);
  const boxEmails = createBoxEmailDuty({
    db,
    now,
    disk: diskFull,
    space: freeSpace,
    moduleNotices: readModuleNotices,
    emailedIncidents: () => readOpenEmailedIncidents(db),
    backupStopped: () => backupOutcomes.runStopped,
    lastOfferedUpgrade: readLastOfferedUpgrade,
    context: () =>
      readBoxEmailContext(db, {
        ring,
        practiceMode: captureAccountEmail,
        captureOnly,
        venueLanguage: venueLocale === "es-ES" ? "es" : "en",
      }),
    cloudRelayEnabled: async () => !captureAccountEmail && boxNoticeRelayAllowed(db),
    paidCloudRelayEnabled: () => paidMail.paidRelayAllowed(db),
    send: createTextEmailSender(),
    isPrimary: () => holders.singletonRole.current === "primary",
    log,
  });
  if (acceptingSales && unexpectedStop !== null)
    await recordUnexpectedStop(db, unexpectedStop, now()).catch((error: unknown) =>
      log("warn", "server.stop_alert_failed", { errorCode: codeOf(error) }),
    );
  if (sellingUnconfirmed)
    await recordUnconfirmedStart(db, now()).catch((error: unknown) =>
      log("warn", "server.unconfirmed_start_alert_failed", { errorCode: codeOf(error) }),
    );
  jobRunner.add(boxAlertMailJob(boxEmails, BOX_EMAIL_CHECK_MS));
  // A mirror or fenced box writes no alert here; the note waits for a start that trades.
  if (!fencedOrMirror)
    await raiseSetupClockSteps({
      db,
      stateDir: config.stateDir,
      remember: boxEmails.remember,
      log,
    });
  // Before the listener opens, so its first answer already knows whether the start is confirmed.
  await startClockCheck({
    state: startClock,
    clockStatus: readClockService,
    heads: () => db.withWriteLock(() => recordHeads(db)),
  });
  const identityChange =
    waitingIdentityChange === null
      ? null
      : identityChangeOpening({
          backend: nodeBackend,
          nodeId: node.nodeId,
          note: waitingIdentityChange,
          state: startClock,
          synchronised: timeServiceSynchronised,
          mayOpen: async (tx) =>
            filesRecords() && !isReadOnly() && (await servesAlone(tx, node.nodeId)),
          deleteNote: () => deleteIdentityChangeNote(config.stateDir),
          log,
        });
  if (identityChange !== null) await correction.inTurn(identityChange.attemptIdentityChange);
  const identityChangeIsBlocked = () =>
    identityChange !== null &&
    identityChangeBlocked({ state: startClock, latestRefusal: identityChange.latestRefusal });
  if (startClock.status === "by_internet")
    log("info", "clock_start.confirmed", {
      source: "internet",
      boxAt: tillClock.now().instant.toISOString(),
      heads: startClock.mark,
    });
  else log("warn", "clock_start.waiting", { hostAnswers: startClock.hostAnswers });
  const timeHealthCache = createTtlCache<TimeHealth>({ ttlMs: 60_000, now });
  const readTimeHealth = () =>
    timeHealthCache.get("sync", () =>
      checkTimeHealth({
        status: readClockService,
      }),
    );
  // A reading of the time service taken before a set is not served after it.
  correction.addAnchor({
    reanchor: async () => {
      clockService.clear();
      timeHealthCache.clear();
    },
  });
  const chainNodeId = config.node.nodeId;
  const clockWatch = createClockWatch({
    backend: nodeBackend,
    store: clockWitnesses,
    clock: tillClock,
    read: (fn) => db.withWriteLock(() => fn(db)),
    correction,
    startUp: clockStart,
    start: {
      state: startClock,
      clockStatus: readClockService,
      clearClockStatus: () => {
        clockService.clear();
        timeHealthCache.clear();
      },
      filesRecords,
      heads: recordHeads,
      ...(identityChange === null
        ? {}
        : { attemptIdentityChange: identityChange.attemptIdentityChange }),
      retryTimeService: timeServiceRetry({
        host: boxHost,
        state: startClock,
        steps: correction.steps,
        monotonic: boxBoot.elapsed,
        log,
      }),
      futureDateRefusal: {
        nodeId: chainNodeId,
        latest: async (tx, abovePosition) =>
          (await nodeBackend.latestFutureDateRefusal?.(tx, chainNodeId, abovePosition)) ?? null,
      },
    },
    readTimeService: readClockService,
    onJumpChecked: () => jobRunner.wake("attendance.end_of_day"),
    log,
    monotonic: boxBoot.elapsed,
  });
  correction.addAnchor(clockWatch);
  jobRunner.add(clockWatchJob(clockWatch, CLOCK_WATCH_MS));
  monthCloseClockUnconfirmed = () => startClockHolds() || clockWatch.hasUncheckedJump();
  if (workforceEnabled) jobRunner.wake("attendance.end_of_day");
  const paymentsEnabled = enabledAtStart.some((module) => module.name === "payments");
  const translationContext = translationContextFor({ venueLocale, contentLanguageRules });
  const serverAlertSources: AlertSource[] = [
    jobFailingAlertSource({ views: () => jobRunner.views(), now }),
    clockSyncAlertSource({
      status: readClockService,
      production: config.environment === "production",
    }),
    backupSource,
    storageAlertSource({ space: freeSpace, disk: diskFull }),
    staffNoticeAlertSource(readModuleNotices),
    sealedStateAlertSource(sealedStateStatus),
    firstStartAlertSource(firstStart),
    appendOnlyRestoredAlertSource(appendOnlyRestored),
    awaitingCertAlertSource(awaitingFiscalCert),
    authorityClockAlertSource(
      authorityClock.read,
      async (_tx, at) =>
        startClockHolds() ||
        clockUnusableAt(nodeBackend, { instant: at, offsetMinutes: tillClock.now().offsetMinutes }),
    ),
    clockDisagreesAlertSource(
      clockWitnesses,
      readClockService,
      async () => (await spareFollow?.facts())?.clock ?? null,
    ),
    clockUnconfirmedAlertSource(() => (identityChangeIsBlocked() ? null : startClockWaits())),
    identityChangeBlockedAlertSource(identityChangeIsBlocked),
    printingAlertSource(tradingContext.nodeId),
    drawerCloseAlertSource(),
    contentSuggestionsAlertSource(translationContext),
    invoiceDeliveryAlertSource({ testPages }),
    stationOutputAlertSource({
      stationStates: (tx, at) => VENUE_SERVICE.stationStates(tx, at),
    }),
    passScreenAlertSource(),
    deviceBatteryAlertSource(),
  ];
  if (paymentsEnabled)
    serverAlertSources.push(
      batteryAlertSource({
        providers: CARD_PROVIDERS,
        runtimeDeps: cardRuntimeDeps,
        cache: batteryCache,
      }),
    );
  if (certificateDutiesEnabled(enabledFiscal, config)) {
    serverAlertSources.push(
      certificateAlertSource(enabledFiscal.certificate, {
        nodeId: tradingContext.nodeId,
      }),
    );
  }
  const alertRegistry = createAlertRegistry({
    claims: [...ALL_ALERT_CLAIMS, ZONE_REPAIR_ALERT_CLAIM],
    sources: alertSourcesFor(
      [...enabledAlertSources(enabledAtStart), ...serverAlertSources],
      config,
    ),
  });
  mountAlertsApi(app, { db, registry: alertRegistry, now }, log);
  mountDiskStopApi(app, { db, disk: diskFull }, log);

  const shutdown = adminShutdownDuties({
    db,
    node: store.node,
    nodeId: node.nodeId,
    ring,
    config,
    runner: jobRunner,
    backup: backupSupervisor,
    host: hostClient,
    streamHost,
    readSpare: () => spareFollow?.status() ?? Promise.resolve(null),
    readBoxEnv: () => loadBoxEnv(base, config.stateDir),
    workforceEnabled,
    now,
    log,
    isMain: () => !handoverGate.isClosed() && cloudPrimary(),
  });
  shutdownGate = shutdown.middleware;
  health.adminPaused = () => shutdown.status().phase !== "idle";
  undoOnFailure.push(shutdown.close);
  mountBoxStatusApi(
    app,
    {
      db,
      cfg: { nodeId: tradingContext.nodeId },
      environment: config.environment,
      health,
      now,
      tlsCertPath: config.tls?.certFile,
      // Read through the supervisor, so box-status and the duty share one view.
      readBackup: () => backupSupervisor.status().then((s) => s.backupStatus),
      shutdown,
      readStream: () => streamHost.status(),
      readSpare: () => spareFollow?.status() ?? Promise.resolve(null),
      // The same holders the read-only gate and the duty loop read, so the status matches what the
      // box enforces and tracks a live promotion.
      readMode: () => holders.mode.current,
      readSingletonRole: () => holders.singletonRole.current,
      readTime: readTimeHealth,
      readAwaitingFiscalCertificate: () => awaitingFiscalCert.current,
      readJobs: () => jobRunner.views(),
    },
    log,
  );

  const localBackupDirs = () =>
    backupSupervisor.current().destinations.flatMap((d) => (d.kind === "local-fs" ? [d.dir] : []));
  const leftoverDeps: LeftoverDeps = {
    logDir: config.logDir,
    stateDir: config.stateDir,
    now,
    staging: stagingTurn,
    log,
    backupDirs: localBackupDirs,
  };
  const diskUsageCache = createTtlCache<DiskUsage>({ ttlMs: 60_000, now });
  const pageNoticeLog = createStaffNoticeLog(log);
  const pageNoticeSources = deviceNoticeSources(
    { disk: diskFull, space: freeSpace },
    enabledAtStart,
  );
  const fiscalOutbox = enabledFiscal.outbox;
  mountBoxHealthApi(
    app,
    {
      db,
      upgradeSettings: hostClient,
      readHealth: () =>
        collectBoxHealth(db, {
          now,
          notices: {
            sources: pageNoticeSources,
            clock: tillClock,
            filing: filesRecords,
            log: pageNoticeLog,
          },
          stream: () => streamHost.status(),
          spare: () => spareFollow?.status() ?? Promise.resolve(null),
          ...(fiscalOutbox === undefined
            ? {}
            : {
                outbox: {
                  read: (tx) => fiscalOutbox.read(tx),
                  awaitingCertificate: () => awaitingFiscalCert.current,
                },
              }),
          authorityClock: authorityClock.read,
          startClock: startClockWaits,
          timeHealth: readTimeHealth,
          lastOfferedUpgrade: readLastOfferedUpgrade,
          shutdown: shutdown.view,
          disk: diskFull,
          space: freeSpace,
          usage: () =>
            diskUsageCache.get("usage", () =>
              readDiskUsage({
                venueDir: config.venueDir,
                logDir: config.logDir,
                backupDirs: localBackupDirs(),
              }),
            ),
          free: () => freeBytes(config.venueDir),
          leftovers: () => surveyLeftovers(leftoverDeps),
          paymentsEnabled,
          canFree: () => !isReadOnly(),
        }),
      restart,
      freeSpace: createSpaceFreer({
        ...leftoverDeps,
        venueDir: config.venueDir,
        space: freeSpace,
        disk: diskFull,
        restoreSpare,
        // A deletion changes what the disk holds, so the next read walks it afresh.
        onFreed: () => diskUsageCache.clear(),
      }),
      clockSet: {
        backend: nodeBackend,
        clock: tillClock,
        steady: () => performance.now(),
        requestFromBox: seams.requestFromBox,
        devMode: config.devMode,
        correction,
        start: { state: startClock, heads: recordHeads },
      },
    },
    log,
  );
  mountBoxHostApi(app, { db, host: localHostRequests, places: hostPlaces }, log);

  // Mounted on every node: `retireSelf`'s own guards refuse a serving node.
  mountBoxRetireApi(app, { appDb: db, node: store.node, ring, nodeId: tradingContext.nodeId }, log);
  // One store, so the Servers page lists the requests the new boxes' routes hold.
  const boxJoinRequests = createBoxJoinRequests({
    changed: () => publishState(liveEvents, "box_joins", log),
  });
  // Mounted on every node: a mirror or fenced node's read-only gate refuses the removal, and a
  // node that is not the chart's serving primary refuses it itself.
  mountMembershipRemovalApi(
    app,
    {
      db,
      node: store.node,
      ring,
      nodeId: tradingContext.nodeId,
      reloadStream: () => backupTurns(() => streamHost.reload()),
      readSpare: () => spareFollow?.status() ?? Promise.resolve(null),
      readBackup: () =>
        backupCache.get("status", () => backupSupervisor.status().then((s) => s.backupStatus)),
      listJoinRequests: () => boxJoinRequests.listed(),
      ...(seams.resetOnRestart && {
        selfReset: {
          stateDir: config.stateDir,
          environment: config.environment,
          setupUrl: new URL("/", config.managementOrigin).href,
          isReadOnly,
          restart,
        },
      }),
    },
    log,
  );
  mountOldBoxDataDownloadApi(
    app,
    {
      db,
      node: store.node,
      ring,
      nodeId: tradingContext.nodeId,
      modules: enabledAtStart,
      now,
      stateDir: config.stateDir,
      lookup: seams.boxLookup,
      venueLocale,
    },
    log,
  );

  if (cloudConnection) {
    readCloudEmergency = () => cloudConnection.emergencyHints(config.managementOrigin);
    await cloudConnection
      .status()
      .catch((error: unknown) =>
        log("warn", "cloud.emergency_state_failed", { errorCode: codeOf(error) }),
      );
  }
  const cloudReplacement =
    cloudConnection && cloudOrigin && config.environment !== "production"
      ? createCloudReplacement({
          stateDir: config.stateDir,
          origin: cloudOrigin,
          nodeId: tradingContext.nodeId,
          connection: cloudConnection,
        })
      : undefined;
  try {
    await cloudReplacement?.resume();
  } catch (error) {
    log("warn", "cloud.replacement_resume_failed", { errorCode: codeOf(error) });
  }
  cloudServing = cloudPrimary;
  const errorReports = createCloudErrorReports({
    ...cloudReportOptions,
    connection: cloudConnection,
  });
  const problemReportsWritable = () => cloudPrimary() && diskFull.since() === null;
  const release = seams.builtRelease ?? builtRelease();
  const problemReports = cloudConnection
    ? createCloudProblemReports({
        ...cloudReportOptions,
        nodeId: node.nodeId,
        version: release.bundled ? release.version : null,
        paymentsEnabled: enabledAtStart.some((module) => module.name === "payments"),
        isPrimary: problemReportsWritable,
        now,
        log,
        connection: cloudConnection,
      })
    : undefined;
  mountProblemReportApi(
    app,
    {
      db,
      devMode: config.devMode,
      deviceChooserEnabled,
      reports: problemReports,
      allowOrigin: isOwnPageOrigin,
    },
    log,
  );
  mountCloudApi(
    app,
    {
      db,
      managementOrigin: config.managementOrigin,
      signInCallback: cloudSignInCallback !== undefined && cloudConnection !== undefined,
      // Roles can change live; fencing takes effect through a server restart.
      isPrimary: cloudPrimary,
      connection: cloudConnection,
      errorReports,
      replacement: cloudReplacement,
    },
    log,
  );
  const suggestionRunner = cloudConnection
    ? createContentSuggestionRunner({
        db,
        connection: cloudConnection,
        context: translationContext,
        isPrimary: cloudPrimary,
      })
    : undefined;
  mountContentSuggestionsApi(
    app,
    {
      db,
      connection: cloudConnection,
      cloudOrigin,
      context: translationContext,
      managementOrigin: config.managementOrigin,
      isPrimary: cloudPrimary,
      wake: () => jobRunner.wake("cloud.suggestions"),
    },
    log,
  );

  const waitingMasterKey = new WaitingMasterKeyHolder();
  mountBackupApi(
    app,
    {
      supervisor: backupSupervisor,
      db,
      ring,
      stateDir: config.stateDir,
      readRecoveryKey,
      readBoxEnv: () => loadBoxEnv(base, config.stateDir),
      sealedState,
      readCloudStatus: cloudConnection?.status,
      readStream: () => streamHost.status(),
      stream: streamHost,
      turns: backupTurns,
      waitingMasterKey,
    },
    log,
  );
  mountBackupRecoveryPackMakeApi(
    app,
    {
      cloud: cloudConnection
        ? {
            connection: cloudConnection,
            managementOrigin: config.managementOrigin,
            isPrimary: cloudPrimary,
          }
        : undefined,
      db,
      ring,
      node: tradingContext,
      turns: backupTurns,
      waitingMasterKey,
      readBoxEnv: () => loadBoxEnv(base, config.stateDir),
      backups: () => backupSupervisor.current(),
      loadFonts: loadRecoveryPackFonts,
      now,
      stateDir: config.stateDir,
      stream: streamHost,
      sealedState,
      reloadBackups: () => backupSupervisor.reload(),
    },
    log,
  );
  mountStreamApi(
    app,
    {
      db,
      node: store.node,
      nodeId: config.node.nodeId,
      ring,
      stream: streamHost,
      isPrimary: () => holders.singletonRole.current === "primary",

      readRecoveryKey,
      sealedState,
      probe: settingsBucketProbe,
      prepareEncryption: (bucket, signal) => prepareBucketEncryption(bucket, undefined, { signal }),
      turns: backupTurns,
    },
    log,
  );

  if (isSingletonPrimary) {
    const bundleDeps = {
      appDb: db,
      node: store.node,
      ring,
      stateDir: config.stateDir,
      boxHostname: BOX_HOSTNAME,
      advertisedOrigin: config.managementOrigin,
      designated: config.node,
      wakeSpareJoin: () => spareJoin?.wake(),
    };
    mountBoxJoinApi(
      app,
      { appDb: db, node: store.node, ring, designated: config.node, requests: boxJoinRequests },
      log,
    );
    mountBoxJoinPersonApi(app, { ...bundleDeps, requests: boxJoinRequests }, log);
  }

  const promoteDeps: PromoteDeps = {
    db,
    node: store.node,
    holders,
    log,
    ring,
    nodeId: tradingContext.nodeId,
  };

  // A note that cannot be deleted refuses the promotion.
  const deleteNoteForPromotion = async (): Promise<void> => {
    try {
      await deleteBackupRoomNote(config.stateDir);
    } catch (error) {
      log("error", "backup.room_note_delete_failed", { errno: errnoOf(error) ?? null });
      throw error;
    }
  };

  // An already-primary re-run is a no-op that skips the restart.
  const promoteMirrorRun = async (
    attestation: FenceAttestation,
    withModuleOperations?: PromotionOperationRunner,
    beforeRestart?: () => Promise<void>,
  ): Promise<MirrorPromotionResult> => {
    await deleteNoteForPromotion();
    const result = await promoteMirrorToPrimary(
      {
        ...promoteDeps,
        modules: enabledAtStart,
        withModuleOperations,
      },
      attestation,
    );
    if (!result.alreadyPrimary) {
      try {
        // A backup reload during the promotion may have written the note again. Once stopped, a
        // reload still running deletes any note it writes after this, or logs why it could not
        // (`BackupSupervisor`'s `#writeNote`). A re-run would answer already primary and never
        // restart, so a failed deletion here is logged and the restart goes ahead.
        await backupSupervisor.stop();
        await deleteBackupRoomNote(config.stateDir).catch((error: unknown) =>
          log("error", "backup.room_note_delete_failed", { errno: errnoOf(error) ?? null }),
        );
        await beforeRestart?.();
      } finally {
        // On the NEXT tick, so the in-process caller's result is returned first.
        setTimeout(restart, 0);
      }
    }
    return result;
  };

  const promoteRun = async (
    attestation: FenceAttestation,
    withModuleOperations: PromotionOperationRunner,
    beforeRestart: () => Promise<void>,
  ): Promise<PromoteRunResult> => {
    const result = await promoteMirrorRun(attestation, withModuleOperations, beforeRestart);
    return { alreadyPrimary: result.alreadyPrimary, restarting: !result.alreadyPrimary };
  };

  const handoverPasswordThrottle = createPasswordThrottle();
  const emergencyHandover = mountHandoverEmergencyApi(
    app,
    {
      ...peerDeps,
      stateDir: config.stateDir,
      venueDir: config.venueDir,
      modules: enabledModules(ALL_MODULES, moduleConfig),
      origin: config.managementOrigin,
      rpId: config.managementRpId,
      credentialKeyRing: ring,
      passwordThrottle: handoverPasswordThrottle,
      ...(spareFollow === undefined
        ? {}
        : {
            follow: {
              stopForSwitch: (options) => spareFollow.stopForSwitch(options),
              progress: () => spareFollow.progress(),
              restart,
              migrationsRoot: config.migrationsRoot,
            },
          }),
      backup: {
        readBackupKey: async () => loadUsableBackupKey(await loadBoxEnv(base, config.stateDir)),
        environment: config.environment,
        migrationsRoot: config.migrationsRoot,
        uploadLimit: MAX_RESTORE_UPLOAD_BYTES,
        restart,
      },
      drives,
    },
    log,
  );
  mountHandoverPreparationApi(
    app,
    {
      node: store.node,
      nodeId: tradingContext.nodeId,
      appDb: db,
      nodePreparation,
      passwordThrottle: handoverPasswordThrottle,
      switchSignIn: emergencyHandover.switchSignIn,
      requestFromBox: seams.requestFromBox,
    },
    log,
  );
  mountHandoverActivationApi(
    app,
    {
      node: store.node,
      nodeId: tradingContext.nodeId,
      stateDir: config.stateDir,
      appDb: db,
      nodePreparation,
      passwordThrottle: handoverPasswordThrottle,
      switchSignIn: emergencyHandover.switchSignIn,
      run: isMirror ? promoteRun : null,
      emergency: emergencyHandover,
    },
    log,
  );
  mountHandoverSourceStartApi(
    app,
    {
      ...peerDeps,
      stateDir: config.stateDir,
      venueDir: config.venueDir,
      migrationsRoot: config.migrationsRoot,
      advertisedOrigin: config.managementOrigin,
      venueCanPromote: nodePreparation.hasRecoveryOperation,
      gate: handoverGate,
      stepDownAfterOffer: async (c, binding) => {
        await stepDownHere({ binding, kind: "handed-over", self: c });
      },
    },
    log,
  );

  if (!fenced && config.setupAppDir !== undefined)
    mountHandoverPage(
      app,
      {
        root: config.setupAppDir,
        node: store.node,
        nodeId: tradingContext.nodeId,
        servesDashboard: true,
      },
      log,
    );

  mountBuiltApps(app, config, log);

  jobRunner.add(
    tamperWatchJob({
      db,
      tables: appendOnlyTables,
      expectedTriggers,
      intervalMs: seams.appendOnlyWatch?.intervalMs ?? APPEND_ONLY_CHECK_MS,
      refuse: refuseTrading({
        stateDir: config.stateDir,
        now,
        log,
        kill: signalRestart,
        store: { lock: withRecoveryLock, read: readRecoveryState, write: writeRecoveryState },
      }),
      log,
    }),
  );

  // A mirror's ambient administrator session must stay off the staff entrance.
  const staffAdmitted = () => cloudConnection?.staffAdmitted() ?? Promise.resolve(false);
  let staffListener =
    !isMirror &&
    cloudConnection &&
    config.staff &&
    config.environment !== "production" &&
    existsSync(join(config.stateDir, CLOUD_STAFF_CERT_FILE))
      ? startStaffListener(config, app, log, staffAdmitted, staffPageGates)
      : undefined;
  undoOnFailure.push(async () => {
    await staffListener?.close();
  });

  const customerConfig = !isMirror && cloudConnection ? config.customerMenu : undefined;
  const customerView = customerConfig && createPublicMenuView(db, venueLocale);
  const startCustomer = () =>
    customerConfig && customerView
      ? startCustomerMenuListener(
          { ...customerConfig, stateDir: config.stateDir },
          customerView,
          log,
          staffAdmitted,
          () => cloudPrimary() && !handoverGate.isClosed(),
        )
      : undefined;
  let customerListener =
    customerConfig && existsSync(join(config.stateDir, CLOUD_STAFF_CERT_FILE))
      ? startCustomer()
      : undefined;
  const closeCustomer = async () => {
    customerView?.close();
    await customerListener?.close();
  };
  undoOnFailure.push(closeCustomer);

  // After every mount above, so the app is complete before it binds.
  const server = startTradingListener(config, app, now, log);
  undoOnFailure.push(() => closeListener(server));

  // The change feed is in-process: the transaction that wrote the change hands it over once it has
  // committed (`@waitron/db`'s `withTransaction`). Nothing connects, so nothing can drop and there
  // is no batch of changes to miss, which is why no snapshot refresh is broadcast on startup.
  const unsubscribeFromChanges = subscribeToChanges(changeSubscriber(liveEvents, log));
  undoOnFailure.push(async () => liveEvents.close());
  undoOnFailure.push(async () => unsubscribeFromChanges());
  // A running menu pass must settle before the stream stops on a failed start.
  undoOnFailure.splice(undoOnFailure.indexOf(stopJobRunner), 1);
  undoOnFailure.push(stopJobRunner);
  jobRunner.add(
    boxNameTagJob({
      db,
      log,
      host: localHostRequests,
      live: () => config.onboardingIntent === "live",
      wake: () => jobRunner.wake("box.name_tag"),
    }),
  );
  jobRunner.add(
    menuActivationJob({
      db,
      isPrimary: () => holders.singletonRole.current === "primary",
      now,
      log,
      maxWaitMs: timings.maxTickMs,
    }),
  );
  jobRunner.add(
    owedReceiptJob({
      db,
      layOutSaleReceipt: saleReceiptLayout(nodeBackend, tradingContext),
      backend: nodeBackend,
      cfg: tradingContext,
      isPrimary: () => holders.singletonRole.current === "primary",
      log,
    }),
  );
  jobRunner.add(
    closeOfDayJob({
      admission: tradingAdmission,
      db,
      backend: nodeBackend,
      clock: tillClock,
      cfg: tradingContext,
      log,
      selling: {
        mode: () => holders.mode.current,
        role: () => holders.singletonRole.current,
        fenced: () => fenced,
      },
      clockUnconfirmed: startClockHolds,
      // A set with the host holds from its step on (`clockCorrection`'s `steps`).
      clockHoldsBegun: () => startClock.waitsBegun() + correction.steps(),
      clockReleasedAt: () => clockReleasedAt,
    }),
  );

  // A filing primary resets abandoned claims once before its first drain.
  const fiscalDrain = resetBeforeFirstDrain({
    reset: (at) => enabledFiscal.resetInFlight({ db }, at),
    drain: (at, signal) =>
      enabledFiscal.drain(
        {
          db,
          ring,
          environment: config.environment,
          skipRetryMs: timings.skipRetryMs,
          log,
          observeAuthorityTime: authorityClock.observe,
          signal,
        },
        at,
      ),
    skipRetryMs: timings.skipRetryMs,
    log,
  });

  const reconciliationPass = enabledFiscal.createReconciliation?.({
    db,
    ring,
    nodeId: tradingContext.nodeId,
    clock: tillClock,
    environment: config.environment,
    skipRetryMs: timings.skipRetryMs,
    log,
  });
  if (reconciliationPass) {
    jobRunner.add(
      fiscalReconciliationJob({
        pass: reconciliationPass,
        enabled: () => readSingletonRole() === "primary" && fiscalDrainEnabled(config),
        maxWaitMs: Math.min(timings.maxTickMs, 60_000),
        retryMs: timings.skipRetryMs,
        log,
      }),
    );
  }

  const dutyDeps = {
    getRole: readSingletonRole,
    health,
    timings,
    log,
  };
  jobRunner.add(
    drainJob({
      ...dutyDeps,
      drain: (at, signal) => runFiscalDrain(config, fiscalDrain, at, signal),
      awaitingCert: awaitingFiscalCert,
    }),
  );
  jobRunner.add(
    reconcileJob({
      ...dutyDeps,
      reconcile: reconcilePassFor({
        paymentsInstalled: migrationModules.some((module) => module.name === "payments"),
        duties: auditDuties,
        refreshHeld: (at) =>
          withTransaction(db, (tx) =>
            refreshHeldAlert(
              tx,
              {
                raise: recordIncidentOnce,
                current: currentIncidentsOf,
                handle: markIncidentHandled,
              },
              { now: at, by: null },
            ),
          ),
        onHeldRefreshFailure: (error) =>
          log("warn", "payment.held_alert_refresh_failed", { errorCode: codeOf(error) }),
        credentialProvisioned: (purpose) => credentialProvisioned(db, purpose),
        runDue: (at, duties, signal) =>
          runDue(
            {
              db,
              duties,
              horizonDays: timings.scheduler.horizonDays,
              maxPeriodsPerTick: timings.scheduler.maxPeriodsPerTick,
              maxAttempts: timings.scheduler.maxAttempts,
              backoffBaseMs: timings.scheduler.backoffBaseMs,
              staleAfterMs: timings.scheduler.staleAfterMs,
              skipRetryMs: timings.skipRetryMs,
            },
            at,
            signal,
          ),
      }),
    }),
  );

  // Read once: rows naming this box as destination appear only in a promotion, which restarts it.
  const takenOverFrom = await readTakenOverFrom(db, tradingContext.nodeId);
  const refundProviderFor = refundProvidersOf({
    simulator: cardSimulator.forExistingPayments,
    pool: cardPool,
  });
  jobRunner.add(
    cardFollowUpJob(
      {
        // A sweep can cancel a payment. Only the box holding the venue's database asks the provider.
        sweepProviders: fencedOrMirror
          ? () => Promise.resolve([])
          : connectedCardProviderSweep({
              db,
              pool: cardPool,
              contributions: CARD_PROVIDERS,
              simulator: cardSimulator.forExistingPayments,
            }),
        owners: () => sweepOwners(tradingContext.nodeId, readSingletonRole(), takenOverFrom),
        settle: (stopSignal) =>
          settlePendingBillPayments(
            {
              db,
              backend: nodeBackend,
              admission: tradingAdmission,
              clock: tillClock,
              cfg: tradingContext,
              clockUnconfirmed: startClockHolds,
              log,
            },
            stopSignal,
          ),
        recoverRefunds: (stopSignal) =>
          recoverTenderRefunds({
            db,
            backend: nodeBackend,
            admission: tradingAdmission,
            cfg: tradingContext,
            clock: tillClock,
            refundProviderFor,
            attendance: attendanceRecorder,
            clockUnconfirmed: startClockHolds,
            invoiceEmailAvailable: paidMail.invoiceEmailAvailableIn,
            stopSignal,
            log,
          }),
        startRefundResolvers: () => startTenderRefundResolvers(db),
        stopRefundResolvers: () => stopTenderRefundResolvers(db),
      },
      {
        getRole: readSingletonRole,
        recoversRefunds: !fencedOrMirror,
        admissionReady: () => tradingAdmission.snapshot().state === "ready",
        log,
      },
    ),
  );

  // A stepdown closes the gate while admitted requests drain; tills must stop finding it then.
  const answersVenueName = () =>
    (acceptingSales && !handoverGate.isClosed() && !health.adminPaused?.()) ||
    mainSilence?.state().silent === true;
  let venueNameGivenWay = false;
  const venueName =
    config.environment === "production" || isMirror
      ? undefined
      : watchVenueName({
          hostname: BOX_HOSTNAME,
          devMode: config.devMode,
          httpHost: config.httpHost,
          random: seams.venueNameAskRandom ?? Math.random,
          makeSocket: seams.mdnsQuerySocket,
          ownAddresses: () => [...ownInterfaceAddresses(), ...(config.boxAddresses ?? [])],
          giveWayAfterMs: VENUE_NAME_GIVE_WAY_AFTER_MS,
          answering: answersVenueName,
          now: seams.venueNameClock,
          onChange: (state) => {
            const gaveWay = state === "other-box-answers";
            if (gaveWay === venueNameGivenWay) return;
            venueNameGivenWay = gaveWay;
            log("info", gaveWay ? "venue_name.given_way" : "venue_name.taken_back", {});
          },
        });
  undoOnFailure.push(async () => venueName?.stop());
  if (venueName !== undefined) readVenueNameState = venueName.state;
  // It gives way only once asks it made while answering have kept hearing another box for the whole
  // window, long enough for a box in setup mode beside it to have heard it and gone quiet if this box
  // answered throughout; an ask that heard nobody ends that, and a failed ask changes nothing, so a
  // failure never takes this box away from its tills.
  const givenWay = () => venueName?.state() === "other-box-answers";
  const mdns = startMdnsResponder({
    names: () => (!givenWay() && answersVenueName() ? ownAndVenueNames : ownNameOnly),
    makeSocket: seams.mdnsSocket,
    devMode: config.devMode,
    httpHost: config.httpHost,
    getAddresses: boxAddresses,
    log,
  });
  undoOnFailure.push(() => mdns.stop());
  venueNameAnswers.responder = mdns;
  if (mainSilence?.state().silent === true) mdns.announce(BOX_HOSTNAME);
  if (cloudConnection)
    jobRunner.add(
      cloudConnectionJob({
        connection: cloudConnection,
        managementOrigin: config.managementOrigin,
        onEmergencyError: (error, level) =>
          log(level, "cloud.emergency_read_failed", { errorCode: codeOf(error) }),
        isPrimary: cloudPrimary,
        ...(config.staff && config.environment !== "production"
          ? {
              onStaffCertificate: async (signal) => {
                if (signal.aborted || !cloudPrimary()) return;
                if (staffListener?.isListening()) staffListener.checkNow();
                else {
                  await staffListener?.close();
                  if (!signal.aborted && cloudPrimary())
                    staffListener = startStaffListener(
                      config,
                      app,
                      log,
                      staffAdmitted,
                      staffPageGates,
                    );
                }
                if (customerListener?.isListening()) customerListener.checkNow();
                else if (customerConfig) {
                  await customerListener?.close();
                  if (!signal.aborted && cloudPrimary()) customerListener = startCustomer();
                }
              },
            }
          : {}),
        onError: (error) => log("error", "cloud.refresh_failed", { errorCode: codeOf(error) }),
      }),
    );
  if (cloudConnection) jobRunner.add(cloudErrorReportsJob(errorReports, cloudPrimary));
  if (problemReports) jobRunner.add(cloudProblemReportsJob(problemReports, problemReportsWritable));
  if (suggestionRunner)
    jobRunner.add(
      suggestionsJob(suggestionRunner, cloudPrimary, (error) =>
        log("error", "content.suggestion_runner_failed", { errorCode: codeOf(error) }),
      ),
    );
  undoOnFailure.splice(undoOnFailure.indexOf(stopJobRunner), 1);
  undoOnFailure.push(stopJobRunner);
  const duties = backgroundDuties({
    certificateDiagnosis,
    unsubscribeFromChanges,
    jobRunner,
    liveEvents,
    handoverDestinationDuty,
    chartPost,
    spareStore,
    spareJoin,
    spareSettings,
    spareFollow,
    mainSilence,
  });
  const started = makeStartedServer(
    server,
    health,
    log,
    {
      stopWork: () => {
        printStop.abort();
        const closingShutdown = shutdown.close();
        return closeAll([
          async () => {
            try {
              shutdownStep = "jobRunner";
              await jobRunner.stopJobs();
            } finally {
              shutdownStep = "cloudListeners";
              await closeAll([() => staffListener?.close(), closeCustomer]);
            }
          },
          () => closingShutdown,
          () =>
            stopBackgroundDuties(duties, (name) => {
              shutdownStep = name;
            }),
        ]);
      },
      settleRequests: settleManagementRequests,
      closePools: () => store.close(),
    },
    {
      stop: async () => {
        await venueName?.stop();
        await mdns.stop();
      },
    },
    startLandingListener(landingHostFor(config, isMirror), log, declarationPages, venueName?.state),
    isMirror ? promoteMirrorRun : undefined,
  );
  const stepDownDeps: StepDownDeps = {
    node: store.node,
    nodeId: config.node.nodeId,
    gate: handoverGate,
    duties,
    close: () => started.close(),
    restart,
    log,
  };
  stepDownHere = (request) => stepDown(stepDownDeps, request);
  if (carriedOnWithoutPeer)
    streamHost.observeNewerMain((evidence) =>
      stepDownHere({
        kind: "superseded",
        successorNodeId: evidence.successorNodeId,
        membershipTerm: evidence.membershipTerm,
      }),
    );
  else if (acceptingSales && firstStart.mayStream)
    streamHost.observeReplacement((evidence) => {
      health.takesNoSales = true;
      void mdns.stop().catch(() => {});
      return stepDownForReplacement(stepDownDeps, () =>
        writeReplacementMark(config.stateDir, evidence),
      );
    });
  jobRunner.add(
    housekeepingJob({
      db,
      isPrimary: () => holders.singletonRole.current === "primary",
      clockUnconfirmed: startClockHolds,
      readClock: () => withTransaction(db, (tx) => resolveVenueClock(tx, tradingContext.nodeId)),
      jitterSeed: tradingContext.nodeId,
      now,
      log,
      maxWaitMs: timings.maxTickMs,
    }),
  );

  if (!fenced)
    started.markRestart = async () => {
      shutdown.beginClose();
      if (
        !handoverGate.isClosed() &&
        shutdown.status().phase !== "ready" &&
        holders.mode.current === "primary" &&
        holders.singletonRole.current === "primary"
      )
        await writeRestartMark(config.stateDir);
    };
  return started;
}
