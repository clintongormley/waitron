import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { withTransaction, workingOrders, type Database } from "@waitron/db";
import { readBillEditState } from "../bill-editing.js";
import { partyRevision } from "../parties.js";

/**
 * The request giving several dishes of a table's bill Free, read as the bill stands now, under
 * `overrides.reasonId`. A dish is named by its line, or by every portion line of its till row.
 */
export async function discountItemsRequest(
  db: Database,
  billId: string,
  dishes: readonly (string | readonly string[])[],
  overrides: Record<string, unknown> = {},
) {
  return withTransaction(db, async (tx) => {
    const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
    const partyId = bill!.partyId!;
    const body: Record<string, unknown> = {
      submissionId: randomUUID(),
      expectedEdit: await readBillEditState(tx, billId),
      expectedPartyRevision: await partyRevision(tx, partyId),
      expectedBillRevision: bill!.revision,
      action: "comp",
      dishes: dishes.map((dish) =>
        typeof dish === "string" ? { lineId: dish } : { lineId: dish[0]!, lineIds: [...dish] },
      ),
      ...overrides,
    };
    return { path: `/api/parties/${partyId}/discount-items`, body };
  });
}
