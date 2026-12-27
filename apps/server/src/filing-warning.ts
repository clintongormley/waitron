import type { Database } from "@waitron/db";
import type { FiscalOutboxSeat } from "@waitron/fiscal";
import type { NodeId } from "@waitron/shared";
import { refusedInvoices, type ReturnStops } from "./return-stop-alert.js";

export function filingWarning(
  db: Database,
  nodeId: NodeId,
  filesRecords: () => boolean,
  outbox: FiscalOutboxSeat | undefined,
  stops: ReturnStops,
) {
  return async () => {
    const read = outbox?.needsAttention;
    if (!filesRecords() || !read) return false;
    return db.withWriteLock(
      async () => (await read(db, nodeId)) || (await refusedInvoices(db, stops)),
    );
  };
}
