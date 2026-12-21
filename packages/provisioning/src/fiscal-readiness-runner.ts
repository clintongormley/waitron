import { withIssuanceTransaction } from "@waitron/core";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { errnoOf } from "./errno.js";
import { writeFileDurable } from "./fs-atomic.js";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { recordSale } from "@waitron/core";
import { openVenueDatabase, readVenue, stampDeployment, type Database } from "@waitron/db";
import type { KeyRing } from "@waitron/credentials";
import { prepareIssueClock, type FiscalContribution, type TrustedClock } from "@waitron/fiscal";
import { applyMigrations, migrationOptionsFor } from "@waitron/migrations";
import { orderedMigrationSets, type WaitronModule } from "@waitron/module";
import { nodeId, seriesId, jobOrigin, AppError } from "@waitron/shared";
import { applyVenue, type VenueResult } from "./venue-apply.js";
import {
  initialVenueApplyInput,
  parseInitialVenueInput,
  type InitialVenueInput,
} from "./initial-venue-input.js";
import { planVenue, type VenueRequest } from "./venue-plan.js";
import { readTaxpayerIdentities } from "./taxpayer-guard.js";
import { throwawayApplyInput } from "./throwaway-allocation.js";
import {
  fiscalReadinessBinding,
  type FiscalReadinessInput,
  type FiscalTestResult,
} from "./fiscal-readiness.js";
import { recoverProvisionedVenue } from "./recover-provisioned-venue.js";

export { fiscalReadinessInput } from "./fiscal-readiness-input.js";

async function testVenue(
  db: Database,
  venue: VenueRequest,
  modules: readonly WaitronModule[],
  initialOperations?: InitialVenueInput,
): Promise<VenueResult> {
  if ((await readTaxpayerIdentities(db)).length === 0) {
    await stampDeployment(db, "preproduction");
    const plan = planVenue(venue, modules);
    const input =
      initialOperations === undefined
        ? throwawayApplyInput(plan, modules, ["preproduction"])
        : initialVenueApplyInput(initialOperations);
    return applyVenue(plan, {
      db,
      modules: input !== undefined && "modules" in input ? input.modules : modules,
      ...input,
    });
  }
  // Trading name edits do not change the fiscal binding or rename the isolated sample venue.
  const saved = await readVenue(db);
  return recoverProvisionedVenue(
    db,
    { venue: { ...venue, name: saved.name }, initialOperations },
    modules,
  );
}

export function fiscalReadinessDatabaseKey(input: FiscalReadinessInput): string {
  return fiscalReadinessBinding(input);
}

/** Exercise the normal record and drain path in a retained, isolated preproduction database. */
export async function submitFiscalReadiness(args: {
  stateDir: string;
  migrationsRoot?: string;
  modules: readonly WaitronModule[];
  venue: VenueRequest;
  contribution: FiscalContribution;
  secret: unknown;
  ring: KeyRing;
  captureReply?: boolean;
  wait?: (ms: number) => Promise<void>;
  readinessInput: FiscalReadinessInput;
  initialOperations?: InitialVenueInput;
  now?: () => Date;
  clock: () => TrustedClock;
}): Promise<FiscalTestResult> {
  if (args.contribution.activationReadiness === "not-applicable") return { status: "accepted" };
  const request = structuredClone(args.venue);
  const modules = [...args.modules];
  const initial =
    args.initialOperations === undefined
      ? undefined
      : parseInitialVenueInput(args.initialOperations);
  if (
    initial === null ||
    initial?.inputs.some(
      (input) =>
        !modules.some(
          (module) =>
            module.name === input.module &&
            module.operations !== undefined &&
            module.provisioning?.seed !== undefined,
        ),
    )
  )
    throw new AppError("setup.request_invalid", { field: "initialOperations" });
  const testIdentity = fiscalReadinessDatabaseKey(args.readinessInput);
  // The sample has a real preproduction chain and retains its own venue directory.
  const directory = join(args.stateDir, `fiscal-readiness-db-${testIdentity}`);
  // Migrate before opening the sample handle so migration can acquire its venue hold.
  await applyMigrations(
    directory,
    migrationOptionsFor(orderedMigrationSets(modules), args.migrationsRoot ?? null),
  );
  const store = await openVenueDatabase(directory);
  const db = store.venue;
  try {
    const existing = await db.execute<{ count: number }>(sql`
      select count(*) as count from sales
    `);
    const gate = join(args.stateDir, "fiscal-readiness-db-next-send");
    const now = args.now ?? (() => new Date());
    const waitForSample = async (fresh: boolean) => {
      if (!args.captureReply) return;
      let previous: { sentAt: number; intervalMs: number };
      try {
        previous = JSON.parse(await readFile(gate, "utf8"));
      } catch (error) {
        if (errnoOf(error) === "ENOENT") return;
        throw error;
      }
      for (;;) {
        const current = now().getTime();
        if (previous.sentAt > current) {
          previous.sentAt = current;
          await writeFileDurable(gate, JSON.stringify(previous), 0o600);
        }
        // Different legal details can share a sample number in the same installation minute.
        const minute = fresh ? (Math.floor(previous.sentAt / 60_000) + 1) * 60_000 : 0;
        const remaining = Math.max(minute, previous.sentAt + previous.intervalMs) - current;
        if (remaining <= 0) return;
        await (args.wait ?? delay)(remaining);
      }
    };
    // A new venue takes its installation name from the current minute.
    if (existing.rows[0]!.count === 0) await waitForSample(true);
    const venue = await testVenue(db, request, modules, initial);
    const secret = args.contribution.provisioningSecret;
    if (secret !== undefined && (args.secret !== undefined || secret.required("preproduction")))
      await secret.seal({ db, ring: args.ring, nodeId: venue.nodeId }, args.secret);

    const sample =
      args.captureReply && existing.rows[0]!.count > 0
        ? await args.contribution.readinessSampleState?.(db, venue.nodeId)
        : undefined;
    if (sample === "conflict") {
      const rejections = await args.contribution.readinessRejections?.(
        db,
        venue.nodeId,
        "latest-record-only",
      );
      return { status: "rejected", rejections };
    }
    if (sample) await waitForSample(sample === "fresh");
    if (existing.rows[0]!.count === 0 || sample === "fresh") {
      const settledAt = now();
      await withIssuanceTransaction(db, async (tx) => {
        const clock = await prepareIssueClock(tx, { nodeId: venue.nodeId }, args.clock());
        return recordSale(
          tx,
          args.contribution.makeBackend({ db, clock, environment: "preproduction" }),
          {
            origin: jobOrigin("readiness_test"),
            nodeId: nodeId(venue.nodeId),
            seriesId: seriesId(venue.seriesIds[0]!),
            operationDescription:
              args.contribution.venueFields?.defaults?.operationDescription ?? "",
            locale: request.invoiceLocales[0]!,
            invoiceLocales: request.invoiceLocales,
            total: "1.00",
            lines: [
              {
                lineNo: 1,
                name: "Fiscal readiness test",
                descriptions: { [request.invoiceLocales[0]!]: "Fiscal readiness test" },
                quantity: "1",
                unitPrice: "1.00",
                vatRate: "0.00",
                lineTotal: "1.00",
              },
            ],
            clock,
            settlement: {
              kind: "immediate",
              tenders: [{ method: "cash", amount: "1.00", tipAmount: "0.00", settledAt }],
            },
          },
        );
      });
      if (args.captureReply) {
        await writeFileDurable(
          gate,
          JSON.stringify({ sentAt: now().getTime(), intervalMs: 0 }),
          0o600,
        );
      }
    }
    let lastSend: { sentAt: number; intervalMs: number } | undefined;
    let refusal: FiscalTestResult | undefined;
    let reply: FiscalTestResult["reply"];
    const uncertain = (): FiscalTestResult =>
      reply === undefined ? { status: "uncertain" } : { status: "uncertain", reply };
    let result;
    try {
      result = await args.contribution.drain(
        {
          db,
          ring: args.ring,
          environment: "preproduction",
          skipRetryMs: 0,
          setupSample: args.captureReply
            ? {
                nextSend(sentAt, intervalMs) {
                  lastSend = { sentAt: sentAt.getTime(), intervalMs };
                },
                unavailable() {
                  reply = undefined;
                },
                refused(code, message) {
                  refusal = { status: "rejected", rejections: [{ code, message }] };
                },
              }
            : undefined,
          observeTestReply: args.captureReply
            ? (sample) => {
                reply = sample;
              }
            : undefined,
        },
        now(),
      );
    } catch {
      return uncertain();
    }
    if (lastSend) await writeFileDurable(gate, JSON.stringify(lastSend), 0o600);
    if (result.recordsAccepted > 0) return { status: "accepted" };
    if (refusal) return refusal;
    const rejections = await args.contribution.readinessRejections?.(
      db,
      venue.nodeId,
      args.captureReply ? "latest-record-only" : "latest",
    );
    if (result.recordsHalted > 0 || (rejections?.length ?? 0) > 0) {
      return rejections === undefined ? { status: "rejected" } : { status: "rejected", rejections };
    }
    return uncertain();
  } finally {
    await store.close();
  }
}
