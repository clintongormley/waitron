import { withTransaction, type Database } from "@waitron/db";
import { payingPhone } from "../guest-payment.js";
import { openVisit, resolveVisit, tableCodes } from "../guest-visit.js";

export async function scanTable(db: Database, tableId: string) {
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const code = await withTransaction(db, async (tx) =>
    (await tableCodes(tx, ring, false)).get(tableId)!,
  );
  const at = Date.now();
  const scan = await openVisit(db, ring, code, at);
  if ("error" in scan) throw new Error(scan.error);
  return Object.assign((billId?: string) => resolveVisit(db, ring, scan.pass, at, billId), {
    ring,
    pass: scan.pass,
    payer: (billId: string) =>
      withTransaction(db, (tx) =>
        payingPhone(tx, { ring, pass: scan.pass, language: "en" }, new Date(at), billId),
      ),
  });
}
