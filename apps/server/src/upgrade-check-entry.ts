import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { CLOUD_CONNECTION_FILE } from "@waitron/store";
import { loadCloudOrigin, readPrivateCloudState } from "./cloud-client.js";
import type { SavedCloudState } from "./cloud-client-types.js";
import { serviceExchange } from "./cloud-translation.js";
import { AppError, readVariable } from "@waitron/shared";
import { DEFAULT_MIGRATIONS_ROOT, DEFAULT_STATE_ROOT } from "./boot.js";
import { loadConfig, resolveConfigDir } from "./config.js";
import { loadBoxEnv } from "./box-env.js";
import { checkUpgradeData, openUpgradeListener } from "./upgrade-checks.js";
import type { Logger } from "./logger.js";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { captureUpgradeTrial } from "./upgrade-trial.js";
import { checkUpgradeSale } from "./upgrade-sale.js";

async function releaseHeld(
  config: ReturnType<typeof loadConfig>,
  env: NodeJS.ProcessEnv,
  version: string,
): Promise<boolean | null> {
  let revoked = false;
  try {
    const origin = loadCloudOrigin(env);
    if (!origin?.startsWith("https://")) return false;
    const state = (await readPrivateCloudState(
      join(config.stateDir, CLOUD_CONNECTION_FILE),
    )) as SavedCloudState;
    const fields = state.version === 2 ? [state.origin, state.environment, state.venueId] : [];
    if (typeof state.version !== "number" || fields.some((field) => typeof field !== "string"))
      throw new AppError("cloud.state_invalid", {});
    if (
      state.version !== 2 ||
      state.origin !== origin ||
      state.environment !== (config.environment === "production" ? "production" : "test") ||
      !state.venueId ||
      state.venueId !== state.view?.registration?.venueId
    )
      return false;
    const answer = await serviceExchange(
      state,
      "release-held",
      randomUUID(),
      JSON.stringify({ version }),
      {},
      undefined,
      async (refusal) => void (revoked = refusal === "revoked"),
      { requireVersion: false, successStatus: 200 },
    );
    if (answer.version !== version || typeof answer.held !== "boolean")
      throw new AppError("cloud.unavailable", {});
    return answer.held;
  } catch (error) {
    const { code, name } = error as NodeJS.ErrnoException;
    if (revoked || code === "ENOENT" || code === "cloud.not_configured") return false;
    process.stderr.write(`Cloud release check unavailable: ${code ?? name}\n`);
    return null;
  }
}

// Run once in its own candidate process: the shared listener exits on a refused bind.
export async function runUpgradeChecks(
  base: NodeJS.ProcessEnv,
  log: Logger,
  mode: "readiness" | "sale" | "capture" | "trial" | "release-held" = "readiness",
  output?: string,
) {
  const stateDir = resolveConfigDir(readVariable(base, "WAITRON_STATE_DIR"), DEFAULT_STATE_ROOT);
  const env = await loadBoxEnv(base, stateDir);
  const config = loadConfig(env, DEFAULT_MIGRATIONS_ROOT, DEFAULT_STATE_ROOT);
  if (mode === "release-held") return releaseHeld(config, env, output!);
  if (mode === "capture") {
    if (!output) throw new Error("Capture requires an output directory");
    return captureUpgradeTrial(config, output);
  }
  if (mode === "trial") return checkUpgradeData(config, env);
  if (mode === "sale") return checkUpgradeSale(config, env);
  const listener = await openUpgradeListener(config, log);
  try {
    return await checkUpgradeData(config, env);
  } finally {
    await listener.close();
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const mode = process.argv[2] ?? "readiness";
    if (
      !["readiness", "sale", "capture", "trial", "release-held"].includes(mode) ||
      (mode === "release-held"
        ? process.argv.length !== 4
        : process.argv.length > (mode === "capture" ? 4 : 3))
    )
      throw new Error(
        "Expected readiness, sale, capture <output>, trial or release-held <version>",
      );
    const details = await runUpgradeChecks(
      process.env,
      (level, event, fields) =>
        process.stderr.write(JSON.stringify({ level, event, ...fields }) + "\n"),
      mode as Parameters<typeof runUpgradeChecks>[2],
      process.argv[3],
    );
    process.stdout.write(JSON.stringify([{ name: mode, ok: true, details }]) + "\n");
  } catch (error) {
    process.stderr.write(String(error instanceof Error ? error.message : error) + "\n");
    process.exitCode = 1;
  }
}
