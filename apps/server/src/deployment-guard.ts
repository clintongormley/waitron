import { readDeploymentEnvironment, readPracticeMode } from "@waitron/db";
import type { Database } from "@waitron/db";
import { AppError } from "@waitron/shared";
import type { FiscalContribution } from "@waitron/fiscal";
import type { DeploymentEnvironment } from "./config.js";
import type { OnboardingIntent } from "./trading-config.js";
import "./errors.js";

export async function assertDeploymentMatches(
  db: Database,
  hostEnvironment: DeploymentEnvironment,
  fiscalContributions: readonly FiscalContribution[] = [],
): Promise<void> {
  const stamped = await readDeploymentEnvironment(db);
  if (stamped === null) {
    if (hostEnvironment === "production") {
      for (const contribution of fiscalContributions) {
        if (await contribution.hasNonproductionRecords?.(db)) {
          throw new AppError("deployment.environment_mismatch", {
            databaseEnvironment: "nonproduction",
            hostEnvironment,
          });
        }
      }
    }
    return;
  }
  if (stamped === hostEnvironment) return;
  throw new AppError("deployment.environment_mismatch", {
    databaseEnvironment: stamped,
    hostEnvironment,
  });
}

/**
 * The mode this start runs in: the one its database records, which every copy of it carries, or the
 * configured one where it records none; `undefined` when neither says. Refuses when the two differ.
 */
export async function resolveMode(
  db: Database,
  configured: OnboardingIntent | undefined,
): Promise<OnboardingIntent | undefined> {
  const saved = await readPracticeMode(db);
  if (saved !== null && configured !== undefined && saved !== configured)
    throw new AppError("server.config_invalid", {
      variable: "WAITRON_ONBOARDING_INTENT",
      reason: "intent_database_mismatch",
    });
  return saved ?? configured;
}
