import { TRADING_ENV_FILE } from "@waitron/store";
import { join } from "node:path";
import { rm } from "node:fs/promises";
import { writeFileDurable } from "./fs-atomic.js";
import { formatEnvFile } from "./env-file.js";

/** Why this fresh primary was created. Demo and Prepare share the preproduction fiscal environment,
 * but only Demo receives sample content. */
export type OnboardingIntent = "demo" | "prepare" | "live";

/**
 * The provisioned identity of the venue on this node, written out as the env the supervisor sources
 * on the next boot so the box enters TRADING mode.
 *
 * Nothing here names the venue directory: boot derives it from `WAITRON_VENUE_DIR` or, by default,
 * the state root, and an absolute path written here would pin one that a moved state root could not
 * correct.
 */
export interface TradingConfig {
  nodeId: string;
  environment: "production" | "preproduction";
  /** Persist WAITRON_ENV=dev while exercising a Live-shaped onboarding in development. */
  developmentMode?: boolean;
  /** Absent on a joined spare, whose mode is the one its copy of the database records, if any. */
  onboardingIntent?: OnboardingIntent;
}

/** Atomically write `<stateDir>/trading.env` (0600). Returns the path written. */
export async function writeTradingEnv(stateDir: string, cfg: TradingConfig): Promise<string> {
  const path = join(stateDir, TRADING_ENV_FILE);
  const body = formatEnvFile({
    WAITRON_NODE_ID: cfg.nodeId,
    WAITRON_ENV: cfg.developmentMode === true ? "dev" : cfg.environment,
    ...(cfg.onboardingIntent === undefined
      ? {}
      : { WAITRON_ONBOARDING_INTENT: cfg.onboardingIntent }),
  });
  await writeFileDurable(path, body, 0o600);
  return path;
}

/** Remove `<stateDir>/trading.env` so the next boot comes up in SETUP mode. */
export async function clearTradingEnv(stateDir: string): Promise<void> {
  await rm(join(stateDir, TRADING_ENV_FILE), { force: true });
}
