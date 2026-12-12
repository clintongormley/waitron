import { recordCustomerCorrection, recordReplacement } from "@waitron/core";
import { readLiveSeriesIdTx, withTransaction, type Database } from "@waitron/db";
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
