import type { AlertSource, WaitronModule } from "@waitron/module";
import { createAlertRegistry, type AlertRegistry } from "./alerts.js";
import { ALL_ALERT_CLAIMS, enabledAlertSources } from "./modules.js";
import { alertSourcesFor, type FiscalDrainPolicy } from "./onboarding-policy.js";
import { ZONE_REPAIR_ALERT_CLAIM } from "./venue-zone-repair.js";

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
