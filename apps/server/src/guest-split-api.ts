import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { withTransaction, workingOrders } from "@waitron/db";
import { readRawJsonBody } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { asObject, requireBillParam } from "./bill-payments-api.js";
import { takesPayments } from "./device-session.js";
import { readTillBill, setGuestSplit } from "./guest-split.js";
import { currentTable } from "./guest-visit.js";
import { phonePaymentAvailable } from "./table-payment.js";
import type { Logger } from "./logger.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { submissionIdOf } from "./till-request-fields.js";
import { assertRequestDevice, requireSession } from "./till-session.js";
import { gateZones } from "./zone-access.js";
import "./errors.js";

function wholeNumber(value: unknown, least: number, field: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < least) throw invalid(field);
  return value as number;
}

export function mountGuestSplitApi(app: Hono, deps: TillApiDeps, log: Logger, run: Run): void {
  app.post("/api/working-orders/:id/guest-split", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      if (session.device !== null && !takesPayments(session.device))
        throw new AppError("device.forbidden_action", { action: "pay" });
      const billId = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: billId }]);
      const body = asObject(await readRawJsonBody<unknown>(c));
      const submissionId = submissionIdOf(body);
      const people = wholeNumber(body.people, 1, "people");
      const paid = wholeNumber(body.paid, 0, "paid");
      const now = deps.clock.now().instant;
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const bill = await readTillBill(tx, deps, billId, now);
          if (!bill.split) {
            if (
              bill.status !== "open" ||
              bill.saleId ||
              bill.cancelled ||
              Number(bill.outstanding) <= 0
            )
              return bill;
            const [order] = await tx
              .select({ partyId: workingOrders.partyId })
              .from(workingOrders)
              .where(eq(workingOrders.id, billId));
            const table = order?.partyId && (await currentTable(tx, order.partyId));
            if (!table || !(await phonePaymentAvailable(tx, deps, table.tableId))) return bill;
          }
          const set = { kind: "change", people, paid } as const;
          await setGuestSplit(tx, { submissionId, billId, set }, null, now, undefined, undefined);
          return readTillBill(tx, deps, billId, now);
        }),
      );
    }),
  );
}
