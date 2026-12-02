import { inArray } from "drizzle-orm";
import { withTransaction, type Database, type SingletonRole } from "@waitron/db";
import { venueCredentials } from "@waitron/credentials";
import {
  type CardProviderContribution,
  type CollectionOwners,
  type PaymentProvider,
} from "@waitron/payments";
import type { NodeId } from "@waitron/shared";
import type { CardProviderPool } from "./card-provider-pool.js";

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
