import { eq } from "drizzle-orm";
import { recordCorrection, recordCustomerCorrection, recordReplacement } from "@waitron/core";
import { readLiveSeriesIdTx, sales, withTransaction, type Database } from "@waitron/db";
import type { Counterparty, FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { loginWithPin } from "@waitron/identity";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import type { DeviceRequestConfig } from "../trading-context.js";

interface FixVenue {
  db: Database;
  backend: FiscalBackend;
  cfg: DeviceRequestConfig;
  clock: TrustedClock;
  deviceId: string;
  adminId: string;
}

/** Corrects the customer's details on the full invoice `saleId`, signed in as the administrator
 * (PIN 1234) on `deviceId`; the correction's sale id. */
export async function correctCustomer(
  venue: FixVenue,
  saleId: string,
  counterparty: Counterparty,
  recipientAddress: string,
): Promise<string> {
  return withTransaction(venue.db, async (tx) => {
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const fixed = await recordCustomerCorrection(tx, venue.backend, {
      origin: venue.cfg.origin,
      operationDescription: "Restaurante",
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "full_corrective")),
      correctsSaleId: brandSaleId(saleId),
      counterparty,
      recipientAddress,
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    return fixed.saleId;
  });
}

/** AEAT refuses the invoice `saleId` as dated in the future (`1112`) and it is replaced,
 * signed in as `correctCustomer` signs in; the replacement's sale id. */
export async function replaceRefused(
  venue: FixVenue,
  saleId: string,
  series: "corrective" | "full_corrective" = "full_corrective",
): Promise<string> {
  return withTransaction(venue.db, async (tx) => {
    await refusedByAeat(tx, saleId);
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const replaced = await recordReplacement(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, series)),
      correctsSaleId: brandSaleId(saleId),
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    return replaced.saleId;
  });
}

/** AEAT refuses the correction `saleId` as dated in the future (`1112`) and it is issued again,
 * signed in as `correctCustomer` signs in; the new correction's sale id. */
export async function repeatRefused(venue: FixVenue, saleId: string): Promise<string> {
  return withTransaction(venue.db, async (tx) => {
    await refusedByAeat(tx, saleId);
    const [refused] = await tx.select().from(sales).where(eq(sales.id, saleId));
    const full = refused!.counterpartyTaxId !== null;
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const again = await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(
        await readLiveSeriesIdTx(tx, venue.cfg.nodeId, full ? "full_corrective" : "corrective"),
      ),
      correctsSaleId: brandSaleId(refused!.correctsSaleId!),
      repeats: brandSaleId(saleId),
      reason: refused!.correctionReason!,
      ...(full && { fullInvoice: true as const }),
      total: "0.00",
      lines: [],
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    return again.saleId;
  });
}
