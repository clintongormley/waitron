import type { Database, Transaction } from "@waitron/db";
import type { KeyRing } from "@waitron/credentials";
import type { CloudConnection } from "./cloud-client.js";
import {
  hasSavedSmtp,
  resolveInvoiceEmailDelivery,
  resolveMailDeliveryIn,
} from "./email-delivery.js";
import type { ServerConfig } from "./config.js";

export function paidEmailRouting(
  db: Database,
  ring: KeyRing,
  config: Pick<ServerConfig, "devMode" | "onboardingIntent">,
  cloud: Pick<CloudConnection, "paidEmailRelayEnabled"> | undefined,
) {
  const paidRelayAllowed = async (tx: Transaction) =>
    !config.devMode &&
    config.onboardingIntent !== "demo" &&
    (await cloud?.paidEmailRelayEnabled().catch(() => false)) === true &&
    !(await hasSavedSmtp(tx));
  const invoiceEmailAvailableIn = async (tx: Transaction) =>
    (await paidRelayAllowed(tx)) ||
    (await resolveMailDeliveryIn(tx, ring, config, "invoice")).mode !== "unconfigured";
  return {
    paidRelayAllowed,
    invoiceEmailAvailableIn,
    invoiceEmailAvailable: async () =>
      (await paidRelayAllowed(db)) ||
      (await resolveInvoiceEmailDelivery(db, ring, config)).mode !== "unconfigured",
  };
}
