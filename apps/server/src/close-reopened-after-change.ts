import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { isReopenedIn } from "./reopened-party-guard.js";

/**
 * What a change by staff does to its bill once it is made. A bill that never had its receipt stays
 * open even when exactly paid, for staff to close. A reopened one closes again as
 * {@link issueIfFullyPaid} closes it, which answers no invoice.
 */
export async function closeReopenedAfterChange(
  ...change: Parameters<typeof issueIfFullyPaid>
): Promise<null> {
  const [tx, , , workingOrderId] = change;
  if (await isReopenedIn(tx, null, workingOrderId)) await issueIfFullyPaid(...change);
  return null;
}
