import { cpSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { resumeGoLiveSwap } from "./go-live-swap-start.js";
import type { EntryDeps } from "./node-entry-deps.js";
import {
  boxEnv,
  config,
  fileHashes,
  CUTS,
  goLive,
  nodeId,
  root,
  slot,
  socketPath,
  started,
  stateDir,
} from "./testing/go-live-box.js";
import { checkUpgradeSale } from "./upgrade-sale.js";

vi.mock("@waitron/composition", async (original) =>
  (await import("./testing/go-live-agency.js")).withAgency(await original()),
);
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));

const LONG = { timeout: 120_000 };

const KEPT = ["backup.env", "disk-root", "flows", "module-records", "trading.env"];
/** The path and hash of each file of practice that Go live leaves alone. */
const keptFiles = () => fileHashes((name) => KEPT.includes(name.split("/")[0]!));

it.each(CUTS)("power cut %s: practice sells on, and Go live then works", LONG, async (cut) => {
  await rm(stateDir, { recursive: true, force: true });
  cpSync(join(root, "practice"), stateDir, { recursive: true });
  const before = await keptFiles();
  // Only live makes `module-records`.
  for (const name of KEPT) expect(name in before, name).toBe(name !== "module-records");
  const { slots } = await goLive([slot], cut);
  expect(slots).toHaveLength(cut === "during the wait" ? 1 : 2);
  expect(await readdir(join(stateDir, "scratch"))).toEqual(["go-live"]);

  expect(await started()).toBe(200);
  expect(await readdir(join(stateDir, "scratch"))).toEqual([]);
  expect(await keptFiles()).toEqual(before);
  const practice = await config();
  expect(practice).toMatchObject({ onboardingIntent: "prepare", node: { nodeId } });
  const sale = await checkUpgradeSale(practice, await boxEnv(), { socketPath });
  // After the one recorded before the cut.
  expect(sale.fiscalRecords).toBe(2);

  const again = await goLive(slots);
  expect(again.slots).toEqual([slot, expect.stringContaining(again.live!.nodeId)]);
  const deps = { stateDir, venueDir: join(stateDir, "venue"), log: () => {} };
  // It moves live in and checks each of its files, `trading.env` among them.
  const swap = await resumeGoLiveSwap(deps as unknown as EntryDeps);
  expect(swap).toMatchObject({ to: "live", liveNodeId: again.live!.nodeId });
});
