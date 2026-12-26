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
