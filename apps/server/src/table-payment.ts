import { codeOf, type Logger } from "@waitron/server-kit";
import { eq } from "drizzle-orm";
import { departments, diningTables, floorZones, type Transaction } from "@waitron/db";
import { readPaymentsSettings } from "@waitron/payments";
import { sumUpConnectedIn } from "./outside-card.js";

export interface TablePaymentDeps {
  log?: Logger;
  paymentsEnabled?: boolean;
  /** False on a practice box, whose guests' own pages refuse to pay. */
  takesOnlinePayments?: boolean;
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
}

export async function tableReceiptEmailAvailable(tx: Transaction, deps: TablePaymentDeps) {
  try {
    return (await deps.invoiceEmailAvailable?.(tx)) === true;
  } catch (error) {
    deps.log?.("warn", "invoice_delivery.email_check_failed", { errorCode: codeOf(error) });
    return false;
  }
}

export async function tableAllowsPayment(tx: Transaction, tableId: string) {
  const [room] = await tx
    .select({ zone: floorZones.phonePayment, department: departments.phonePayment })
    .from(diningTables)
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(eq(diningTables.id, tableId));
  return room?.zone ?? room?.department ?? false;
}

export async function phonePaymentAvailable(
  tx: Transaction,
  deps?: TablePaymentDeps,
  tableId?: string,
) {
  return (
    !!deps &&
    deps.takesOnlinePayments !== false &&
    (tableId === undefined || (await tableAllowsPayment(tx, tableId))) &&
    (await tablePaymentOffered(tx, deps.paymentsEnabled)) &&
    tableReceiptEmailAvailable(tx, deps)
  );
}

export async function tablePaymentOffered(tx: Transaction, paymentsEnabled?: boolean) {
  const { doc } = await readPaymentsSettings(tx);
  return sumUpConnectedIn(tx, doc.providers, paymentsEnabled);
}
