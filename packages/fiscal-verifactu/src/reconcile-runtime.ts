import {
  readHistoryNodes,
  readTaxpayer,
  withTransaction,
  type Database,
  type DeploymentEnvironment,
} from "@waitron/db";
import { nodeId as brandNodeId } from "@waitron/shared";
import type { FiscalContribution } from "@waitron/fiscal";
import {
  aeatClientResolver,
  aeatEndpointFor,
  mtlsFetch,
  type ClientResolver,
} from "./aeat-transport.js";
import { createReconciliationSweep, type ReconciliationSweepResult } from "./reconcile-sweep.js";
import type { ReconcileScope } from "./reconcile.js";

export async function reconciliationScope(
  db: Database,
  identity: { nodeId: string; taxpayerId: string; environment: DeploymentEnvironment },
): Promise<ReconcileScope> {
  return {
    ...identity,
    historyNodeIds: await readHistoryNodes(db, brandNodeId(identity.nodeId)),
  };
}

export const createRuntimeReconciliation: NonNullable<
  FiscalContribution["createReconciliation"]
> = (deps) => {
  let taxpayerId: string | undefined;
  let sweep: ReturnType<typeof createReconciliationSweep> | undefined;
  let running: Promise<ReconciliationSweepResult> | undefined;
  let activeSignal: AbortSignal | undefined;
  const resolvers: ClientResolver[] = [];
  return (now, signal) => {
    running ??= run(now, signal).finally(() => {
      running = undefined;
    });
    return running;
  };

  async function run(now: Date, signal?: AbortSignal): Promise<ReconciliationSweepResult> {
    activeSignal = signal;
    try {
      const taxpayer = await withTransaction(deps.db, readTaxpayer);
      if (taxpayer === null) throw new Error("reconciliation requires the venue taxpayer");
      if (sweep === undefined || taxpayerId !== taxpayer.taxId) {
        taxpayerId = taxpayer.taxId;
        sweep = createReconciliationSweep({
          db: deps.db,
          clock: deps.clock,
          scope: await reconciliationScope(deps.db, {
            nodeId: deps.nodeId,
            taxpayerId,
            environment: deps.environment,
          }),
          retryMs: deps.skipRetryMs,
          includeCurrentPeriod: true,
          now: () => deps.clock.now().instant,
          resolveClient: () => {
            const resolver = aeatClientResolver(
              {
                db: deps.db,
                ring: deps.ring,
                endpointFor: aeatEndpointFor(deps.environment),
                reportUnreadableReply: deps.reportUnreadableReply,
                fetchFor: (material) => {
                  const transport = mtlsFetch(material);
                  const stop = activeSignal;
                  return stop === undefined
                    ? transport
                    : {
                        ...transport,
                        fetch: (input, init) => {
                          const signals = [stop];
                          if (init?.signal) signals.push(init.signal);
                          if (typeof input === "object" && "signal" in input)
                            signals.push(input.signal);
                          const signal = AbortSignal.any(signals);
                          signal.throwIfAborted();
                          return transport.fetch(input, { ...init, signal });
                        },
                      };
                },
              },
              deps.log,
            );
            resolvers.push(resolver);
            return resolver.resolve();
          },
        });
      }
      const result = await sweep(now, signal);
      for (const period of result.periods) {
        deps.log?.(
          period.outcome === "unknown" ? "warn" : "info",
          "fiscal.reconciliation_observed",
          {
            year: period.year,
            month: period.month,
            outcome: period.outcome,
            errorCode: period.errorCode,
            checked: period.result?.checked,
            deferred: period.result?.deferred?.length ?? 0,
            notChecked: period.result?.notChecked?.length ?? 0,
            notCheckedInvoices: period.result?.notChecked?.slice(0, 20),
            unplaced: period.result?.unplaced ?? 0,
            unreadReasons: period.result?.unreadReasons?.slice(0, 20),
          },
        );
      }
      return result;
    } finally {
      for (const resolver of resolvers.splice(0)) await resolver.closeAll();
    }
  }
};
