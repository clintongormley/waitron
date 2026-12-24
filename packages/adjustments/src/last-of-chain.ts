import { adjustments } from "@waitron/db";
import { sql } from "drizzle-orm";

/** A record that took nothing off, as `recordDiscountTakenOff` writes. */
export const TAKEN_OFF = sql`(${adjustments.action} = 'discount_amount'
    and ${adjustments.reduction} = 0 and ${adjustments.reappliesAdjustmentId} is not null)`;

/**
 * Leaves out a record a reopened bill's record gives again (plan D17), so a chain counts once, as
 * its last record, and not at all once that record is {@link TAKEN_OFF}. A record that a
 * discount held on a bill not yet closed gives again stays, though a share of it was taken off; a
 * reopened bill whose every dish moved away closes with its discount still held.
 */
export const LAST_OF_CHAIN = sql`not exists (select 1 from ${adjustments} as given_again_by
    where given_again_by.reapplies_adjustment_id = ${adjustments.id}
      and (given_again_by.action <> 'discount_amount' or given_again_by.reduction > 0
        or not exists (select 1 from bill_discounts as held
          where held.reapplies_adjustment_id = ${adjustments.id}
            and not exists (select 1 from working_orders as closed
              where closed.id = held.working_order_id and closed.status = 'settled'))))
  and not ${TAKEN_OFF}`;
