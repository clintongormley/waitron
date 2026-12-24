import { adjustments } from "@waitron/db";
import { sql } from "drizzle-orm";

/**
 * Leaves out a record a reopened bill's record gives again (plan D17), so a chain counts once, as
 * its last record, and not at all once that record is one that took nothing off, as
 * `recordDiscountTakenOff` writes.
 */
export const LAST_OF_CHAIN = sql`not exists (select 1 from ${adjustments} as given_again_by
    where given_again_by.reapplies_adjustment_id = ${adjustments.id})
  and not (${adjustments.action} = 'discount_amount' and ${adjustments.reduction} = 0
    and ${adjustments.reappliesAdjustmentId} is not null)`;
