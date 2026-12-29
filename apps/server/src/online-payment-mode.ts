import type { PolledPaymentProvider } from "@waitron/payments";
import { AppError } from "@waitron/shared";
import type { OnboardingIntent } from "./trading-config.js";
import "./errors.js";

/**
 * The online payment dependencies of a box in `mode`. Only a live box starts a checkout, because
 * practice has no pretend one; a checkout already started is still looked up and cancelled.
 */
export function onlinePaymentsIn(
  mode: OnboardingIntent | undefined,
  paymentsEnabled: boolean,
  provider: () => Promise<PolledPaymentProvider>,
) {
  if (mode === "live") return { paymentsEnabled, onlineProvider: provider };
  return {
    paymentsEnabled: false,
    onlineProvider: async (): Promise<PolledPaymentProvider> => ({
      ...(await provider()),
      initiate: async () => {
        throw new AppError("module.disabled", { module: "payments" });
      },
    }),
  };
}
