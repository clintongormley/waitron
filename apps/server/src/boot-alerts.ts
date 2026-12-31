import { sql } from "drizzle-orm";
import { tableExists } from "@waitron/db";
import { centsToDecimal } from "@waitron/shared";
import { STUCK_AFTER_MS } from "./close-of-day.js";
import { PAYMENTS_MANAGE } from "./payments-api-deps.js";
import type { AlertSource, WaitronModule } from "@waitron/module";
import { jobFailingAlertSource } from "./alert-sources.js";
import { createAlertRegistry, type AlertRegistry } from "./alerts.js";
import { emailsWaitingAlertSource } from "./emails-waiting-alert.js";
import type { JobView } from "./job-runner.js";
import { ALL_ALERT_CLAIMS, enabledAlertSources } from "./modules.js";
import { alertSourcesFor, type FiscalDrainPolicy } from "./onboarding-policy.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { ZONE_REPAIR_ALERT_CLAIM } from "./venue-zone-repair.js";

/** The alerts about the box's background jobs, and those about bills. */
export function jobAndBillAlertSources(
  views: () => Readonly<Record<string, JobView>>,
  now: () => Date,
  stuckBills: { readonly current: readonly string[] },
): readonly AlertSource[] {
  return [
    jobFailingAlertSource({ views, now }),
    emailsWaitingAlertSource(views, now),
    overpaidBillAlertSource(stuckBills),
    {
      area: "payments",
      permission: PAYMENTS_MANAGE,
      async read({ tx, now }) {
        if (!(await tableExists(tx, "payments"))) return [];
        const cutoff = new Date(now.getTime() - STUCK_AFTER_MS).toISOString();
        const waiting = tx.all<{
          id: string;
          bookingId: string;
          applied: number;
          since: string;
        }>(sql`
          select p.id, o.advance_booking_id as bookingId, p.applied, p.created_at as since
          from working_orders o join bill_payments p on p.working_order_id = o.id
          where o.advance_booking_id is not null and p.state = 'pending'
            and not exists (select 1 from payments provider
              where provider.bill_payment_id = p.id and provider.state = 'captured')
            and p.created_at <= ${cutoff}`);
        return waiting.map(({ id, bookingId, applied, since }) => ({
          key: `payment.booking_unresolved:${id}`,
          code: "payment.booking_unresolved",
          screen: "check-card-payments",
          severity: "error" as const,
          since,
          params: { bookingId, billPaymentId: id, amount: centsToDecimal(applied) },
        }));
      },
    },
  ];
}

export function venueAlertRegistry(
  enabledModules: readonly WaitronModule[],
  serverSources: readonly AlertSource[],
  policy: FiscalDrainPolicy,
): AlertRegistry {
  return createAlertRegistry({
    claims: [...ALL_ALERT_CLAIMS, ZONE_REPAIR_ALERT_CLAIM],
    sources: alertSourcesFor([...enabledAlertSources(enabledModules), ...serverSources], policy),
  });
}
