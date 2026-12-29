import "./errors.js";
import { randomUUID } from "node:crypto";
import { withIssuanceTransaction } from "@waitron/core";
import type { Database, Transaction } from "@waitron/db";
import {
  cardProviderById,
  type cardReaders,
  type CardProviderContribution,
  type CardProviderRuntimeDeps,
  type ReaderCheckResult,
} from "@waitron/payments";
import {
  codeOf,
  readJsonBody,
  requireManagementSession,
  requireUuidParam,
} from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Hono } from "hono";
import { perDatabase } from "./live-in-process.js";
import type { Logger } from "./logger.js";
import { isPreparationBox } from "./onboarding-policy.js";
import type { PaymentsApiDeps } from "./payments-api-deps.js";
import { run } from "./payments-api-errors.js";
import { requireEconomicWrite } from "./trading-admission.js";

type ReaderCheck = { startedAt: string } & (
  { state: "running"; charged?: true } | ({ state: "finished" } & ReaderCheckResult)
);

const checksOf = perDatabase(() => new Map<string, ReaderCheck>());

/** Whether a reader check still has its charge or its refund under way. */
export function readerCheckRunning(db: Database): boolean {
  return [...checksOf(db).values()].some(({ state }) => state === "running");
}

export function mountPaymentsReaderCheckRoutes(
  app: Hono,
  deps: PaymentsApiDeps,
  log: Logger,
  {
    gated,
    runtimeDeps,
    requireEnabled,
    requireReader,
    requireConnected,
    refuseWhileUnpairing,
    refuseUntilRecordable,
  }: {
    gated: <T>(sessionId: string, fn: (tx: Transaction) => Promise<T>) => Promise<T>;
    runtimeDeps: () => CardProviderRuntimeDeps;
    requireEnabled: (tx: Transaction, seat: CardProviderContribution) => Promise<void>;
    requireReader: (tx: Transaction, id: string) => Promise<typeof cardReaders.$inferSelect>;
    requireConnected: (tx: Transaction, seat: CardProviderContribution) => Promise<void>;
    refuseWhileUnpairing: (id: string) => void;
    refuseUntilRecordable: (tx: Transaction) => Promise<void>;
  },
): void {
  if (!isPreparationBox(deps)) return;
  const route = "/management-api/payments/readers/:id/check";
  const checks = checksOf(deps.db);
  const requireMoney = async (tx: Transaction) => {
    if (!deps.isPrimary() || deps.readerCheckStopping?.aborted)
      throw new AppError("membership.not_primary", {});
    if (deps.clockUnconfirmed?.()) throw new AppError("clock.unconfirmed", {});
    await refuseUntilRecordable(tx);
  };

  app.get(route, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireUuidParam(c.req.param("id"), "CardReaderId");
      await gated(sessionId, (tx) => requireReader(tx, id));
      return c.json(checks.get(id) ?? { state: "idle" }, 200, { "Cache-Control": "no-store" });
    }),
  );
  app.post(route, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireUuidParam(c.req.param("id"), "CardReaderId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const { providerRef, check } = await gated(sessionId, async (tx) => {
        if (body.confirmed !== true)
          throw new AppError("management.request_invalid", { field: "confirmed" });
        await requireMoney(tx);
        refuseWhileUnpairing(id);
        const reader = await requireReader(tx, id);
        if (reader.disabledAt !== null || reader.unpairedAt !== null)
          throw new AppError("reader.not_found", { id });
        const seat = cardProviderById(deps.providers, reader.provider);
        await requireEnabled(tx, seat);
        await requireConnected(tx, seat);
        const check = seat.readers.check;
        if (!check) throw new AppError("reader.check_unsupported", { providerId: seat.providerId });
        return { providerRef: reader.providerRef, check };
      });

      if (checks.get(id)?.state === "running")
        throw new AppError("reader.payment_in_progress", { readerId: id });
      const startedAt = deps.clock.now().instant.toISOString();
      const running = { state: "running", startedAt } as const;
      checks.set(id, running);
      const reference = randomUUID();
      const admitMoney = () =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await requireEconomicWrite(tx, deps.cfg, deps.admission);
            await requireMoney(tx);
          },
          log,
        );
      void check(runtimeDeps(), {
        providerRef,
        reference,
        admitMoney,
        onCharged: () => {
          checks.set(id, { ...running, charged: true });
        },
        ...(deps.readerCheckStopping ? { stopping: deps.readerCheckStopping } : {}),
      }).then(
        (result) => checks.set(id, { state: "finished", startedAt, ...result }),
        (error: unknown) => {
          checks.set(id, {
            state: "finished",
            startedAt,
            charge: "refused",
            refund: "not_attempted",
            reference,
          });
          log("warn", "Prepare reader check stopped", {
            readerId: id,
            reference,
            reason: codeOf(error),
          });
        },
      );
      return c.json(running, 202, { "Cache-Control": "no-store" });
    }),
  );
}
