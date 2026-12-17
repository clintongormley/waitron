import { randomUUID } from "node:crypto";
import { workingOrders, type Transaction } from "@waitron/db";
import { eq } from "drizzle-orm";
import { readBillEditState } from "../bill-editing.js";
import { sendCounterRound } from "../working-order-counter.js";
import type { TillSaleDeps } from "../working-order-context.js";
import type { DeviceRequestConfig } from "../trading-context.js";
import { testTradingAdmission } from "./trading-admission.js";

export async function saveCounterAddition(
  tx: Transaction,
  venue: Pick<TillSaleDeps, "db" | "backend" | "clock"> & { cfg: DeviceRequestConfig },
  operatorId: string,
  id: string,
  menuItemId: string,
) {
  const [order] = await tx
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, id));
  const lines = [{ menuItemId, quantity: "1" }];
  return sendCounterRound(
    tx,
    { db: venue.db, backend: venue.backend, clock: venue.clock, admission: testTradingAdmission() },
    venue.cfg,
    id,
    {
      lines,
      operatorId,
      submissionId: randomUUID(),
      revision: order!.revision,
      saveOnly: true,
      expectedEdit: await readBillEditState(tx, id),
      customItemConfirmation: { confirm: async () => null },
    },
    { lines, lateSend: undefined, customItemApprover: undefined },
  );
}
