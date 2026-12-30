import { randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { KeyRing } from "@waitron/credentials";
import {
  openVenueDatabase,
  recordActivity,
  saveSettings,
  withTransaction,
  type Database,
  type Transaction,
  type VenueDatabase,
} from "@waitron/db";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { hashPasswordAsync, hashPinAsync } from "@waitron/identity";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ModuleConfig, ModuleOperationHost } from "@waitron/module";
import type { FirstSetupOwnerAttempt, NameWait, VenueRequest } from "@waitron/provisioning";
import { AppError, calendarDateKey } from "@waitron/shared";
import { SCRATCH_DIR } from "@waitron/store";
import { writeCloudConnection } from "./cloud-client.js";
import type { SavedCloudState } from "./cloud-client-types.js";
import { remoteAccessEnabledFor } from "./cloud-tunnel.js";
import type { ServerConfig } from "./config.js";
import type { WriteDiskMasterKey } from "./disk-master-key.js";
import {
  activateFirstFiscal,
  firstFiscalPayload,
  firstFiscalProvisionRequest,
} from "./first-fiscal-activation.js";
import { errnoOf } from "./errno.js";
import { createFiscalReadinessChecks } from "./fiscal-readiness-checks.js";
import { carriedSettings } from "./go-live-carried.js";
import { checkLive } from "./go-live-check.js";
import { assertHoursMove, copyVenueForGoLive } from "./go-live-copy.js";
import { keepOnlySlot, WORK_FOLDER, type PracticeSlotDeps } from "./go-live-discard.js";
import { practiceMasterKey } from "./go-live-master-key.js";
import { personGoingLive, stripeOn } from "./go-live-refusals.js";
import { refuseGoLive } from "./go-live-refused.js";
import type { Logger } from "./logger.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { readModuleConfig } from "./module-config.js";
import { createFirstSetupModuleHost } from "./module-operation-host.js";
import { ALL_MODULES } from "./modules.js";
import { establishNodeIdentity } from "./node-identity.js";
import { provisionVenue, recoverProvisionedVenue, venueModuleConfig } from "./provision.js";
import { deleteScratchEntries } from "./scratch.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { STILL_TO_DO } from "./still-to-do.js";
import { writeTradingEnv } from "./trading-config.js";

export interface LiveBuildDeps {
  practice: Pick<VenueDatabase, "venue" | "node">;
  practiceNodeId: string;
  ring: KeyRing;
  config: Pick<ServerConfig, "stateDir" | "migrationsRoot" | "managementOrigin">;
  environment: Readonly<Record<string, string | undefined>>;
  build: string;
  /** The server's own count, from the Go live page's last opening. */
  nameWait: NameWait;
  timeServiceSynchronised: () => Promise<boolean>;
  confirmedTime?: (() => number | undefined) | undefined;
  writeDiskMasterKey?: WriteDiskMasterKey;
  turns: PracticeSlotDeps["turns"];
  writeDiskMasterSlot?: PracticeSlotDeps["writeDiskMasterSlot"];
  /** Where practice remembers whether its certificate was not accepted. */
  certificate?: Pick<FiscalCertificateSeat, "refusal"> | undefined;
  log: Logger;
  now: () => Date;
  testClock?: ModuleOperationHost["testClock"];
  /** Told once the tax agency's test is over. */
  onChecked?: () => void;
  /** Set only by a test: waits out the count before a name may be chosen. */
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export interface GoLiveRequest {
  /** From the signed-in request, never the page. */
  personId: string;
  sessionId: string;
  venue: Omit<VenueRequest, "admin">;
  email?: unknown;
}

export interface BuiltLive {
  folder: string;
  practiceNodeId: string;
  nodeId: string;
}

export interface PreparedLive {
  folder: string;
  practiceNodeId: string;
  nodeId: string;
  finish(connection?: SavedCloudState): Promise<BuiltLive>;
  close(): Promise<void>;
}

type LiveHost = ReturnType<typeof createFirstSetupModuleHost>;

const isLink = (path: string) =>
  lstat(path).then(
    (found) => found.isSymbolicLink(),
    (error: unknown) => {
      if (errnoOf(error) === "ENOENT") return false;
      throw error;
    },
  );

/** The next start empties `scratch` too, unless it is a link or a delete fails. */
async function emptyWorkFolder(stateDir: string, log: Logger): Promise<string> {
  const scratch = join(stateDir, SCRATCH_DIR);
  const folder = join(scratch, WORK_FOLDER);
  if ((await isLink(scratch)) || (await isLink(folder))) refuseGoLive("work_folder");
  await deleteScratchEntries(stateDir, [WORK_FOLDER], log);
  await mkdir(scratch, { recursive: true, mode: 0o700 });
  await mkdir(folder, { mode: 0o700 }).catch((error: unknown) => {
    if (errnoOf(error) === "EEXIST") refuseGoLive("work_folder");
    throw error;
  });
  return folder;
}

async function administrator(practice: Database, personId: string): Promise<VenueRequest["admin"]> {
  const person = await personGoingLive(practice, personId);
  const { displayName, email, firstNames, lastNames, locale } = person;
  // The copy brings the person's real ones; somebody who signs in by passkey may have none.
  const made = () => randomBytes(32).toString("base64url");
  const pinHash = await hashPinAsync(made());
  const passwordHash = await hashPasswordAsync(made());
  return { displayName, email, firstNames, lastNames, locale, pinHash, passwordHash };
}

function copyOf(deps: LiveBuildDeps, liveNodeId: string, sessionId: string, timeZone: string) {
  const now = deps.now();
  const today = calendarDateKey(now, timeZone);
  return { practiceNodeId: deps.practiceNodeId, liveNodeId, sessionId, today, now };
}

function setupDeps(
  deps: LiveBuildDeps,
  live: {
    folder: string;
    store: VenueDatabase;
    host: LiveHost;
    moduleConfig: ModuleConfig;
    connection?: SavedCloudState;
  },
  { personId, sessionId }: GoLiveRequest,
) {
  const { ring, config, practice, writeDiskMasterKey } = deps;
  const { folder, store, host, moduleConfig } = live;
  const { venue: db, node } = store;
  return {
    environment: "production",
    ...{ db, node, ring, stateDir: folder },
    ...createFiscalReadinessChecks({
      ...{ store, ring, build: deps.build, moduleConfig, availableModules: host.modules },
      config: { stateDir: folder, migrationsRoot: config.migrationsRoot },
    }),
    provision: (req, beforeTransaction) =>
      provisionVenue(
        {
          ownerDb: db,
          moduleConfig: venueModuleConfig(moduleConfig, req.venue.fiscalTerritory),
          database: join(folder, "venue"),
          stateDir: folder,
          beforeTransaction,
          async beforeCommit(tx, { nodeId }) {
            const copy = copyOf(deps, nodeId!, sessionId, req.venue.timeZone);
            const { connection } = live;
            await copyVenueForGoLive(
              practice,
              tx,
              copy,
              connection && {
                origin: connection.origin,
                venueId: connection.venueId,
                installationId: connection.goLive!.sourceInstallationId,
                remoteAccess: remoteAccessEnabledFor(connection),
              },
            );
            const line = { kind: "venue.live_started", subjectId: nodeId!, personId } as const;
            await recordActivity(tx, { ...line, data: {} });
            // Stripe's login is not copied, so live cannot tell by itself.
            if (await stripeOn(practice.venue))
              await saveSettings(tx, STILL_TO_DO, {
                doc: { dismissed: [], hadStripe: true },
                ...{ expectedRevision: 0, personId },
              });
          },
        },
        req,
        host.modules,
      ),
    recoverProvision: (req) => recoverProvisionedVenue(db, req, host.modules),
    establishIdentity: (nodeId) => establishNodeIdentity({ ownerDb: db, node, ring }, nodeId),
    seedMembership: (nodeId) =>
      seedTermZeroMembership({ db, node, ring }, nodeId, config.managementOrigin),
    persistTrading: async (trading) => {
      await writeTradingEnv(folder, trading);
    },
    takeMasterKey: (nodeId) => practiceMasterKey(deps, { venue: db, stateDir: folder, nodeId }),
    writeDiskMasterKey:
      writeDiskMasterKey &&
      (async (boxId, key, retire, current) => {
        // Setup then removes every other master-key slot, and practice still opens the disk with
        // its own.
        if (!retire) await deps.turns(() => writeDiskMasterKey(boxId, key, retire, current));
      }),
  } satisfies SetupDeps;
}

/** Chooses the invoice name of each part that has one, once the wait for it is over. */
async function chooseNames(
  deps: LiveBuildDeps,
  host: LiveHost,
  owner: FirstSetupOwnerAttempt,
  territory: string,
  signal: AbortSignal,
): Promise<FirstSetupOwnerAttempt> {
  const { prepare, select, import: importName } = host.preparation;
  const wait = deps.wait ?? ((ms, signal) => sleep(ms, undefined, { signal }));
  for (const { module } of host.offerings(territory)) {
    for (;;) {
      signal.throwIfAborted();
      // A comparison is stale after 30 seconds, so each round takes its own.
      const compare = { action: "compare-clocks", browser: null };
      const compared = await prepare(owner, module, compare, { onBox: false });
      const proposal = {
        ...(deps.confirmedTime ? { confirmed: true } : {}),
        comparisonId: (compared as { id: string }).id,
      };
      const { state, preparation: waiting } = await select(
        owner,
        module,
        proposal,
        undefined,
        undefined,
        "browser-owner",
      );
      owner = { ...owner, revision: state.revision };
      if (waiting === undefined) {
        const chosen = state.frozen.modules.find((held) => held.module === module)!;
        const { input } = chosen.request as { input: unknown };
        const { revision } = await importName(owner, module, input);
        owner = { ...owner, revision };
        break;
      }
      const { remainingMs } = waiting as { remainingMs: number };
      await wait(remainingMs, signal);
    }
  }
  return owner;
}

/** Makes a live restaurant beside practice, which sells on. */
export async function prepareLive(
  deps: LiveBuildDeps,
  request: GoLiveRequest,
  signal: AbortSignal,
): Promise<PreparedLive> {
  const { practice, practiceNodeId, config } = deps;
  // A time a person confirmed is less sure, so then the wait counts from the press.
  if (deps.confirmedTime) deps.nameWait.restart();
  // The disk holds three master-key slots, and a run cut short leaves one.
  await keepOnlySlot(practice.venue, practiceNodeId, deps);
  const folder = await emptyWorkFolder(config.stateDir, deps.log);
  const venueDir = join(folder, "venue");
  await mkdir(venueDir);
  await applyMigrations(venueDir, migrationOptionsFor(manifestSets(), config.migrationsRoot));
  const store = await openVenueDatabase(venueDir);
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= store.close());
  try {
    // The box's network name comes from its first four characters.
    const nodeId = practiceNodeId.slice(0, 4) + randomUUID().slice(4);
    const admin = await administrator(practice.venue, request.personId);
    const moduleConfig = await readModuleConfig(practice.venue);
    const host = createFirstSetupModuleHost({
      environment: deps.environment,
      stateDir: folder,
      venueDir,
      modules: ALL_MODULES,
      moduleConfig: () => moduleConfig,
      database: () => store.venue,
      nameWait: deps.nameWait,
      testClock: deps.testClock,
      timeServiceSynchronised: deps.timeServiceSynchronised,
      goLiveTime:
        deps.confirmedTime &&
        (() => deps.confirmedTime?.() ?? refuseGoLive("time_not_synchronised")),
    });
    const live: Parameters<typeof setupDeps>[1] = { folder, store, host, moduleConfig };
    const setup = setupDeps(deps, live, request);
    const venue = { ...request.venue, admin };
    const { capability, state: claim } = await host.owner.claimPreparedFirstSetup(
      { environment: "production", request: venue },
      undefined,
      { nodeId, administratorId: request.personId },
    );
    const { attemptId, revision, ownerGeneration } = claim;
    const claimed = { attemptId, revision, ownerGeneration, capability };
    const state = await host.owner.authorize(claimed);
    const provision = firstFiscalProvisionRequest(state);
    // The claim has tidied the tax ID as setup tidied practice's.
    const asked = { ...request, venue: provision.venue };
    const settings = async (tx: Transaction) => ({
      mode: "live",
      ...(await carriedSettings(tx, deps.ring, asked)),
    });
    const refusal = deps.certificate?.refusal;
    // One read, so the certificate marked below can only be the one the test is made with.
    const { saved, tested } = await practice.venue.withReadTransaction(async (tx) => ({
      saved: await settings(tx),
      tested: await refusal?.installed(tx, practiceNodeId),
    }));
    const early = await firstFiscalPayload(host, state, saved);
    const { contribution, aeatCert } = early;
    const copy = copyOf(deps, nodeId, request.sessionId, provision.venue.timeZone);
    await assertHoursMove(practice, copy, provision.venue.dayCutover);
    // Each try makes a new sample, whose number would otherwise repeat within a minute.
    const seriesCode = `T${randomBytes(6).toString("hex")}`;
    const sample = { ...provision, venue: { ...provision.venue, seriesCode } };
    signal.throwIfAborted();
    const test = await setup.runFiscalTest({ request: sample, contribution, secret: aeatCert });
    const { status } = test;
    const rejected = "rejections" in test ? (test.rejections ?? []) : [];
    const rejectionCodes = rejected.map(({ code }) => code);
    // Any other answer came after the agency had let the certificate in, as `closeOnAnswer` has it.
    if (tested && (status === "accepted" || rejected.length > 0))
      await withTransaction(practice.venue, (tx) =>
        rejectionCodes.includes("fiscal.certificate_not_accepted")
          ? refusal!.mark(tx, tested, deps.now())
          : refusal!.clear(tx),
      );
    if (status !== "accepted" && status !== "not-applicable")
      throw new AppError("go_live.refused", { reason: "fiscal_test", status, rejectionCodes });
    deps.onChecked?.();
    const owner = await chooseNames(deps, host, claimed, venue.fiscalTerritory, signal);
    return {
      ...{ folder, practiceNodeId, nodeId, close },
      async finish(connection) {
        if (connection) {
          await writeCloudConnection(folder, connection);
          live.connection = connection;
        }
        // Practice may have saved others during the wait.
        const body = await practice.venue.withReadTransaction(settings);
        await host.coordinator.run((hold) =>
          activateFirstFiscal(host, setup, owner, body, hold, { log: deps.log }),
        );
        await checkLive(store, { nodeId }, deps.ring);
        await close();
        return { folder, practiceNodeId, nodeId };
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
