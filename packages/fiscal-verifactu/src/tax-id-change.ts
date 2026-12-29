import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  readDeploymentEnvironment,
  readTaxpayer,
  taxpayer,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { AppError, type NodeId } from "@waitron/shared";
import "./errors.js";

import { withHourAdmission } from "./allocation-envelope.js";
import {
  activatePreparedModuleAllocation,
  createAllocationPreparation,
} from "./allocation-preparation.js";
import {
  boxClockSample,
  canSelectHour,
  clockRefusal,
  compareHourClocks,
  wallClockStepped,
} from "./hour-clock.js";
import { observeTimeServiceHourClock } from "./hour-clock-time-service.js";
import { readHourHistory } from "./hour-history-reader.js";
import { projectHourHistory } from "./hour-history.js";
import { encodeMinuteIdentity, EPOCH_MS, MINUTE_MS } from "./hour-identity.js";
import { readHourRelease } from "./hour-release.js";
import { withIdentityChangeAuthority } from "./identity-change-authority.js";
import { currentSif } from "./registro-sif.js";
import { deriveReservedSeriesCodes, liveSeriesBases } from "./reserved-series.js";
import { WAITRON_ID_SISTEMA } from "./software.js";

interface Change {
  nodeId: NodeId;
  expected: string;
  taxId: string;
  operatorId: string;
  readClock: () => Promise<boolean>;
  check: (tx: Transaction) => Promise<void>;
  clearSettings: (tx: Transaction) => Promise<void>;
}

function refuse(reason: string): never {
  throw new AppError("sif.identity_change_waiting", { reason });
}

export async function changePreparationTaxId(db: Database, change: Change): Promise<void> {
  const { nodeId, expected, taxId, operatorId, readClock, check, clearSettings } = change;
  const environment = "preproduction";
  async function source(tx: Transaction) {
    if ((await readDeploymentEnvironment(tx)) !== environment) refuse("live");
    if ((await readTaxpayer(tx))?.taxId !== expected) refuse("head_moved");
    await check(tx);
    const sif = await currentSif(tx, nodeId);
    if (sif.nif !== expected) refuse("head_moved");
    return sif.id;
  }
  const sourceId = await withTransaction(db, source);
  const internet = await observeTimeServiceHourClock(readClock);
  const box = boxClockSample();
  const decision = compareHourClocks([internet, box], readHourRelease()?.instantMs ?? null);
  if (!canSelectHour(decision)) refuse(clockRefusal(decision));
  const minute = Math.floor((box.instantMs - EPOCH_MS) / MINUTE_MS);
  const minuteMs = EPOCH_MS + minute * MINUTE_MS;
  await withTransaction(db, async (tx) => {
    if ((await source(tx)) !== sourceId) refuse("head_moved");
    const history = projectHourHistory({
      scope: { taxpayerNif: taxId, environment },
      sources: [await readHourHistory(tx, environment)],
    });
    if (history.contradictions.length) refuse("history_invalid");
    if (history.usedMinutes.includes(minute)) refuse("minute_in_use");
    const bases = await liveSeriesBases(tx, { nodeId });
    const now = boxClockSample();
    if (
      wallClockStepped(
        { wallMs: box.instantMs, monotonicMs: box.monotonicFinishedMs },
        { wallMs: now.instantMs, monotonicMs: now.monotonicFinishedMs },
      )
    )
      refuse("clock_corrected");
    await tx.update(taxpayer).set({ taxId }).where(eq(taxpayer.id, 1));
    const identity = encodeMinuteIdentity(minuteMs);
    const issuedAt = new Date(minuteMs).toISOString();
    const eventId = randomUUID();
    const binding = {
      module: "fiscal-verifactu",
      action: "identity-change",
      eventId,
      sourceId,
      targetNodeId: nodeId,
    };
    const actor = "tax-id/" + operatorId;
    const evidenceId = "tax-id/" + eventId;
    await withIdentityChangeAuthority(binding, actor, async (authority) => {
      const operation = {
        binding,
        authority,
        input: {
          allocation: {
            version: 1,
            allocationId: evidenceId,
            taxpayerNif: taxId,
            softwareId: WAITRON_ID_SISTEMA,
            environment,
            installationIdentity: identity,
            series: deriveReservedSeriesCodes(bases, identity),
            source: "hour",
            reservationEvidence: null,
            issuedAt,
          },
          approval: {
            version: 2,
            eventId,
            operatorId: "identity-change:" + actor,
            sourceId,
            targetNodeId: nodeId,
            oldMachineOffline: false,
            oldMachineAbsent: false,
            oldMachineRelinquished: true,
            noParallelRecovery: true,
            confirmedAt: issuedAt,
            incidentEvidence: evidenceId,
          },
        },
      };
      return withHourAdmission(
        operation,
        { requiredBases: bases, priorActivation: "none", oldMachineRelinquished: true },
        (evidence) =>
          createAllocationPreparation(async (scope) => ({ ...scope, evidence })).prepare(
            operation,
            (prepared) => activatePreparedModuleAllocation(tx, { nodeId }, prepared),
          ),
      );
    });
    await clearSettings(tx);
  });
}
