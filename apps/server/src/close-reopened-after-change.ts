import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { isReopenedIn } from "./reopened-party-guard.js";

/** A change by staff leaves a bill that never had its receipt open, even when exactly paid. A
 * reopened one closes again as {@link issueIfFullyPaid} closes it, which answers no invoice. */
export async function closeReopenedAfterChange(
  ...change: Parameters<typeof issueIfFullyPaid>
): Promise<null> {
  const [tx, , , workingOrderId] = change;
  if (await isReopenedIn(tx, null, workingOrderId)) await issueIfFullyPaid(...change);
  return null;
}
