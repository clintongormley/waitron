import type { Database } from "@waitron/db";
import { SimulatorPaymentProvider } from "@waitron/payments";
import type { OnboardingIntent } from "./trading-config.js";

export function buildCardProvider(
  db: Database,
  intent?: OnboardingIntent,
  paymentsEnabled = true,
): SimulatorPaymentProvider | undefined {
  return paymentsEnabled && (intent === "demo" || intent === "prepare")
    ? new SimulatorPaymentProvider(db)
    : undefined;
}
