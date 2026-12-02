import { recordCustomerCorrection } from "@waitron/core";
import { readLiveSeriesIdTx, withTransaction, type Database } from "@waitron/db";
import type { Counterparty, FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { loginWithPin } from "@waitron/identity";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import type { DeviceRequestConfig } from "../trading-context.js";

/** Corrects the customer's details on the full invoice `saleId`, signed in as the administrator
 * (PIN 1234) on `deviceId`; the correction's sale id. */
export async function correctCustomer(
  venue: {
    db: Database;
    backend: FiscalBackend;
    cfg: DeviceRequestConfig;
    clock: TrustedClock;
    deviceId: string;
    adminId: string;
  },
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
