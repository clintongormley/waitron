import { withIssuanceTransaction } from "@waitron/core";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { recordSale } from "@waitron/core";
import { openVenueDatabase, readVenue, stampDeployment, type Database } from "@waitron/db";
import type { KeyRing } from "@waitron/credentials";
import {
  prepareIssueClock,
  type FiscalContribution,
  type FiscalSampleFailure,
  type TrustedClock,
} from "@waitron/fiscal";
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

/** Exercise the normal record and drain path in an isolated preproduction database, which it leaves
 * in `stateDir`. */
export async function submitFiscalReadiness(args: {
  stateDir: string;
  migrationsRoot?: string;
  modules: readonly WaitronModule[];
  venue: VenueRequest;
  contribution: FiscalContribution;
  secret: unknown;
  ring: KeyRing;
  captureReply?: boolean;
  /** For the certificate check, with `captureReply`: keeps the venue's `seriesCode`, says in
   * `failure` why no answer came, and gives up a send still waiting once `signal` aborts. */
  check?: { signal: AbortSignal };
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
  // Browser and command samples have different series and cannot reopen each other's venue.
  const directory = join(
    args.stateDir,
    `fiscal-readiness-db-${testIdentity}${args.captureReply ? "-browser" : ""}`,
  );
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
    const now = args.now ?? (() => new Date());
    // Two different sample databases can start their counters in the same installation minute.
    if (args.captureReply && !args.check) request.seriesCode = `T${testIdentity.slice(0, 18)}`;
    const venue = await testVenue(db, request, modules, initial);
    const secret = args.contribution.provisioningSecret;
    if (secret !== undefined && (args.secret !== undefined || secret.required("preproduction")))
      await secret.seal({ db, ring: args.ring, nodeId: venue.nodeId }, args.secret);

    const sample =
      args.captureReply && existing.rows[0]!.count > 0
        ? await args.contribution.readinessSampleState?.(db, venue.nodeId)
        : undefined;
    if (sample === "interrupted") await args.contribution.resetInFlight({ db }, now());
    if (sample === "conflict") {
      const rejections = await args.contribution.readinessRejections?.(
        db,
        venue.nodeId,
        "latest-record-only",
      );
      return { status: "rejected", rejections };
    }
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
    }
    let refusal: FiscalTestResult | undefined;
    let reply: FiscalTestResult["reply"];
    let why: Pick<FiscalTestResult, "failure"> = {};
    const uncertain = (): FiscalTestResult => ({
      status: "uncertain",
      ...(reply && { reply }),
      ...why,
    });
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
                unavailable() {
                  reply = undefined;
                },
                refused(code, message) {
                  refusal = { status: "rejected", rejections: [{ code, message }] };
                },
                ...(args.check && {
                  signal: args.check.signal,
                  failed(failure: FiscalSampleFailure) {
                    why = { failure };
                  },
                }),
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
    if (result.recordsAccepted > 0) return { status: "accepted" };
    if (refusal) return { ...refusal, ...why };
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
