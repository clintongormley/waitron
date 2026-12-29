import type { Database } from "@waitron/db";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { isPractice } from "./deployment-guard.js";
import type { OnboardingIntent } from "./trading-config.js";

export function buildCardProvider(
  db: Database,
  intent?: OnboardingIntent,
  paymentsEnabled = true,
): SimulatorPaymentProvider | undefined {
  return paymentsEnabled && isPractice(intent) ? new SimulatorPaymentProvider(db) : undefined;
}
