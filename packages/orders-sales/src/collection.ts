import { collectionSchedule, type Transaction } from "@waitron/db";

export interface CollectionTimes {
  wantedAt: Date;
  lastOrdersAt: Date;
}

export interface CollectionGuest {
  name: string;
  email: string;
  language: string;
}

export function collectionTimes(
  request: { wantedAt: Date; preparationMinutes: number; now: boolean },
  at: Date,
): CollectionTimes | null {
  const { wantedAt, preparationMinutes, now } = request;
  if (!(wantedAt >= at) || !Number.isFinite(preparationMinutes) || preparationMinutes < 0)
    return null;
  const lastOrdersAt = now ? at : new Date(wantedAt.getTime() - preparationMinutes * 60_000);
  return lastOrdersAt < at ? null : { wantedAt, lastOrdersAt };
}

export async function saveCollection(
  tx: Transaction,
  orderId: string,
  pricing: CollectionTimes & { countedAt: string },
  collection: CollectionGuest,
) {
  await tx.insert(collectionSchedule).values({
    orderId,
    name: collection.name,
    email: collection.email,
    language: collection.language,
    wantedAt: pricing.wantedAt.toISOString(),
    countedAt: new Date(pricing.countedAt).toISOString(),
    prepareAt: pricing.lastOrdersAt.toISOString(),
  });
}
