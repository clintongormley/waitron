import { receiveRestoreArchive, type DriveHost } from "./drive-backup-files.js";
import type { BoxHostClient } from "./box-host-client.js";
import { createSetupRecoveryPreparation } from "./recovery-preparation.js";
import { createHash } from "node:crypto";
import type { createFirstSetupModuleHost } from "./module-operation-host.js";
import { assertOtherFirstSetupAllowed } from "@waitron/provisioning";
import type { cloudVenueSettings } from "./cloud-boot-connection.js";
import { createCloudErrorReports } from "./cloud-error-reports.js";
import { createCloudConnection } from "./cloud-client.js";
import type { CloudConnectionOptions } from "./cloud-client-types.js";
import { createCloudRecoveryClient } from "./cloud-recovery.js";
import { currentBackupVerificationTarget } from "./backup-verification-target.js";
import { join } from "node:path";
import type { Hono } from "hono";
import { enabledModules } from "@waitron/module";
import { AppError, readVariable } from "@waitron/shared";
import { ALL_MODULES } from "./modules.js";
import { writeModuleConfig } from "./module-config.js";
import { createSetupOperationStore } from "./setup-operation.js";
import {
  stageRestoreRequest,
  stageStreamRestore,
  validateArchiveForStaging,
} from "./restore-request.js";
import { stageResetRequest } from "./reset-request.js";
import { boundObjectStore } from "./bounded-store.js";
import { RESTORE_STAGING_DIR } from "./restore-staging-dirs.js";
import { previewRecoveryArchive, previewRecoveryStream } from "./recovery-backup-preview.js";
import {
  clearStagedConfigurationImport,
  readStagedConfigurationImport,
  stageConfigurationImportFile,
} from "./configuration-import.js";
import { configurationImport, validateConfigurationBundle } from "./configuration-transfer.js";
import { createFiscalReadinessStore } from "./fiscal-readiness.js";
import { fiscalReadinessInput, submitFiscalReadiness } from "./fiscal-readiness-runner.js";
import { mountSetup } from "./setup-api.js";
import { createUploadedBackupStore } from "./setup-uploaded-backup.js";
import { createSetupBoxName } from "./setup-box-name.js";
import { saveSetupTrading } from "./setup-cloud-sign-in.js";
import { createBoxJoinAttempt } from "./box-join-attempt.js";
import { createSetupClockSet, type SetupClockSet } from "./setup-clock-set.js";
import { provisionVenue, recoverProvisionedVenue, venueModuleConfig } from "./provision.js";
import { seedInstalledDemo } from "./demo-seed.js";
import { adoptFromPrimary, type AdoptDeps } from "./adopt.js";
import { establishNodeIdentity } from "./node-identity.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import type { TradingConfig } from "./trading-config.js";
import { writeCredentialsRing } from "./box-secrets.js";
import { enrolRestoreDiskKey, type localBoxHost } from "./disk-master-key.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { keyRingVariables } from "./box-env.js";
import { replaceBackupSettings } from "./backup-env-writer.js";
import { createS3FolderStore, type BucketConfig } from "@waitron/stream";
import type { StartServerSeams } from "./boot.js";
import type { ServerConfig } from "./config.js";
import type { VenueDatabase } from "@waitron/db";
import type { KeyRing } from "@waitron/credentials";
import type { ModuleConfig } from "@waitron/module";
import type { Logger } from "./logger.js";
import "./errors.js";

export function mountSetupRoutes({
  app,
  config,
  store,
  ring,
  base,
  seams,
  log,
  now,
  build,
  moduleConfig,
  firstSetupHost,
  cloudOrigin,
  publicDemoSignIn,
  cloudAccountSignIn,
  cloudVenue,
  cloudReportOptions,
  boxAddresses,
  boxHost,
  timeServiceSynchronised,
  localHost,
  setupDrives,
  signalRestart,
  setSetupClock,
  assertStartsWith,
}: {
  app: Hono;
  config: ServerConfig;
  store: VenueDatabase;
  ring: KeyRing;
  base: NodeJS.ProcessEnv;
  seams: StartServerSeams;
  log: Logger;
  now: () => Date;
  build: string;
  moduleConfig: ModuleConfig;
  firstSetupHost: ReturnType<typeof createFirstSetupModuleHost>;
  cloudOrigin: string | undefined;
  publicDemoSignIn: boolean;
  cloudAccountSignIn: CloudConnectionOptions["signIn"];
  cloudVenue: ReturnType<typeof cloudVenueSettings>;
  cloudReportOptions: Parameters<typeof createCloudErrorReports>[0];
  boxAddresses: () => string[];
  boxHost: BoxHostClient;
  timeServiceSynchronised: () => Promise<boolean>;
  localHost: ReturnType<typeof localBoxHost>;
  setupDrives: DriveHost;
  signalRestart: () => void;
  setSetupClock: (clock: SetupClockSet) => void;
  assertStartsWith: AdoptDeps["assertStartsWith"];
}): void {
  const db = store.venue;
  const availableModules = firstSetupHost.modules;
  // What `provisioning.foreign_taxpayer` names: operator-typed configuration rather than a secret,
  // which is why it may be echoed.
  const ownerDatabaseName = config.venueDir;
  const openBoundedBucket = (bucket: BucketConfig) => boundObjectStore(createS3FolderStore(bucket));
  let cloudRecoveryTarget: ReturnType<typeof currentBackupVerificationTarget> | undefined;
  const cloudRecovery = cloudOrigin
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
          demo: publicDemoSignIn,
          connection: createCloudConnection({
            stateDir: config.stateDir,
            origin: cloudOrigin,
            onEmergencyChart: undefined,
            signIn: { ...cloudAccountSignIn, setup: true },
            ...cloudVenue,
            environment: "test",
          }),
        }
      : undefined;
  const boxName = createSetupBoxName(config.stateDir, log);
  const persistTrading = (cfg: TradingConfig) =>
    saveSetupTrading(cloudSignIn, config.stateDir, cfg, log);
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
  setSetupClock(setupClock);
  const recoveryRoots = { stateDir: config.stateDir, venueDir: config.venueDir };
  const recoveryPreparation = createSetupRecoveryPreparation({
    testClock: seams.testClock,
    setBoxClock: setupClock,
    timeServiceSynchronised,
    ...recoveryRoots,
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
    assertStartsWith,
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
  const uploadedBackup = createUploadedBackupStore(join(config.stateDir, RESTORE_STAGING_DIR));
  mountSetup(
    app,
    {
      installationOrigin: config.installationOrigin,
      writeDiskMasterKey: localHost.writeDiskMasterKey,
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
      boxName,
      requestFromBox: seams.requestFromBox,
      joinAttempt,
      prepareRecovery: recoveryPreparation,
      recoveryOperationPath: readVariable(base, "WAITRON_RECOVERY_OPERATION_FILE"),
      receiveArchive: receiveRestoreArchive(
        join(config.stateDir, RESTORE_STAGING_DIR),
        setupDrives.root,
        uploadedBackup,
      ),
      uploadedBackup,
      drives: setupDrives,
      stageRecovery: recoveryPreparation.stage,
      discardStagedRecovery: recoveryPreparation.discard,
      checkRecoverySource: recoveryPreparation.checkSource,
      clearStagedRecovery: recoveryPreparation.clearStaged,
      previewRestore: (request) =>
        previewRecoveryArchive({
          ...request,
          ...recoveryRoots,
          liveLocation: { openStore: openBoundedBucket },
          stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
          migrationsRoot: config.migrationsRoot,
          modules: availableModules,
        }),
      previewCloudRestore:
        cloudRecovery === undefined
          ? undefined
          : (pointId, masterKey) =>
              cloudRecovery.preview(
                (request) =>
                  previewRecoveryArchive({
                    ...request,
                    masterKey,
                    ...recoveryRoots,
                    stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
                    migrationsRoot: config.migrationsRoot,
                    modules: availableModules,
                  }),
                pointId,
              ),
      previewBucketRestore: async (source, signal) =>
        previewRecoveryStream({
          ...source,
          ...recoveryRoots,
          stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
          migrationsRoot: config.migrationsRoot,
          modules: availableModules,
          litestreamBin: config.litestreamBin,
          signal,
          now,
          log,
          openStore: openBoundedBucket,
        }),
      stageRestore: (request, { oldBoxGone, masterKey }) =>
        stageRestoreRequest(config.stateDir, request, (candidate, authority) =>
          validateArchiveForStaging(
            candidate,
            {
              ...recoveryRoots,
              migrationsRoot: config.migrationsRoot,
              modules: availableModules,
              oldBoxGone,
              now,
              openStore: openBoundedBucket,
              enrolRestoreDiskKey: enrolRestoreDiskKey(localHost.writeDiskMasterKey, masterKey),
            },
            authority,
          ),
        ),
      stageReset: (operationId) => stageResetRequest(config.stateDir, operationId),
      stageBucketRestore: async (input, signal) =>
        stageStreamRestore({
          ...input,
          ...recoveryRoots,
          stagingDir: join(config.stateDir, RESTORE_STAGING_DIR),
          migrationsRoot: config.migrationsRoot,
          modules: availableModules,
          litestreamBin: config.litestreamBin,
          signal,
          now,
          log,
          openStore: openBoundedBucket,
          enrolRestoreDiskKey: enrolRestoreDiskKey(localHost.writeDiskMasterKey, input.masterKey),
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
      runFiscalTest: async ({ request, contribution, secret, captureReply }) => {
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
              captureReply,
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
            createHash("sha256").update(staged.artifact).digest("hex") !== req.configurationDigest)
        )
          throw new AppError("setup.attempt_conflict", {});
        const result = await provisionVenue(
          {
            ownerDb: db,
            beforeTransaction,
            moduleConfig: resolvedConfig,
            database: ownerDatabaseName,
            stateDir: config.stateDir,
            ...(req.initialAllocation && { initialNodeId: await boxName.newNodeId() }),
            ...(await configurationImport(staged, store, modules, req)),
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
}
