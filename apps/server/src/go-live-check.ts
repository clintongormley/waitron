import { eq, sql } from "drizzle-orm";
import { tryGetCredential, type KeyRing } from "@waitron/credentials";
import {
  invoiceSeries,
  nodes,
  readDeploymentEnvironment,
  withTransaction,
  type Database,
  type VenueDatabase,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import { codeOf } from "@waitron/server-kit";

/** A row that hangs off another comes first, so the refusal names the furthest one along. */
const EMPTY = ["refunds", "payments", "verifactu_records", "sales"] as const;
const SERIES = ["corrective", "full", "full_corrective", "standard"];

export type LiveCheck = "environment" | "box" | (typeof EMPTY)[number] | "series" | "certificate";

declare module "@waitron/shared" {
  interface ErrorParams {
    /** The live restaurant just made is not what it should be, so it may not be used. */
    "go_live.check_failed": { check: LiveCheck };
  }
}

function failed(check: LiveCheck, reason?: string): never {
  throw new AppError("go_live.check_failed", { check }, { reason });
}

/** The first of those tables that holds a row. */
export const soldIn = (venue: Database) =>
  EMPTY.find((table) => venue.all(sql`select 1 from ${sql.identifier(table)} limit 1`).length > 0);

/** Refuses a live restaurant that is not a new, empty production one of box `nodeId`. */
export async function checkLive(
  { venue }: Pick<VenueDatabase, "venue">,
  { nodeId }: { nodeId: string },
  ring: KeyRing,
): Promise<void> {
  if ((await readDeploymentEnvironment(venue)) !== "production") failed("environment");
  const boxes = await venue.select({ id: nodes.id }).from(nodes);
  if (boxes.length !== 1 || boxes[0]!.id !== nodeId) failed("box");
  const sold = soldIn(venue);
  if (sold !== undefined) failed(sold);
  const series = await venue.select().from(invoiceSeries).where(eq(invoiceSeries.nodeId, nodeId));
  const purposes = series.map(({ purpose }) => purpose).sort();
  if (purposes.join() !== SERIES.join()) failed("series");
  const certificate = await withTransaction(venue, (tx) =>
    tryGetCredential(tx, ring, { purpose: "fiscal.aeat" }),
  ).catch((error: unknown) => failed("certificate", codeOf(error)));
  if (certificate === null) failed("certificate");
}
