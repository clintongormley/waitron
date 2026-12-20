import type { Context } from "hono";
import {
  readDeploymentEnvironment,
  readNodeMembership,
  type Database,
  type DeploymentEnvironment,
  type NodeDatabase,
  type NodeTransaction,
} from "@waitron/db";
import { readOpenHandoverOperation, readPairLink } from "@waitron/node-db";
import { clearDemoInbox } from "./mailpit-client.js";
import { readBoxFilesStrictly } from "./box-env.js";
import { isDevMode } from "./config.js";
import { readVariable, type ErrorParams } from "@waitron/shared";
import type { Logger } from "./logger.js";
import { joinedAnotherBox } from "./box-tls-install.js";
import { failedAtFolderSync } from "./fs-atomic.js";
import {
  readReplacedResetMarker,
  removeReplacedResetMarker,
  writeReplacedResetMarker,
} from "./replaced-reset.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";

export interface SelfReset {
  devMode: boolean;
  demo: boolean;
  stateDir: string;
  environment: DeploymentEnvironment;
  setupUrl: string;
  isReadOnly: () => boolean;
  restart: () => void | Promise<void>;
}

export async function selfResetStatus(
  reset: Pick<SelfReset, "stateDir" | "environment" | "isReadOnly">,
  db: Database,
  node: NodeDatabase | NodeTransaction,
  nodeId: string,
  remote: boolean,
): Promise<"available" | ErrorParams["membership.self_reset_unavailable"]["reason"]> {
  if (
    reset.environment !== "preproduction" ||
    (await readDeploymentEnvironment(db)) !== "preproduction"
  )
    return "environment";
  if (remote) return "local_address_required";
  if (await joinedAnotherBox(reset.stateDir)) return "joined_another_box";
  const chart = await readNodeMembership(db);
  if (
    reset.isReadOnly() ||
    (chart !== null &&
      (!chart.body.nodes.some(
        (box) => box.nodeId === nodeId && box.standing === "serving-primary",
      ) ||
        chart.body.nodes.some((box) => box.nodeId !== nodeId && box.standing !== "evicted"))) ||
    (await readPairLink(node, nodeId)) !== null ||
    (await readOpenHandoverOperation(node, nodeId)) !== null
  )
    return "remove_other_boxes";
  if ((await readReplacedResetMarker(reset.stateDir)) !== null) return "reset_pending";
  return "available";
}

export async function stageSelfReset(
  c: Context,
  reset: Pick<SelfReset, "stateDir" | "restart" | "devMode" | "demo">,
  run: (stage: () => Promise<void>) => Promise<void>,
  log?: Logger,
): Promise<void> {
  let staged = false;
  try {
    await run(async () => {
      const files = await readBoxFilesStrictly(reset.stateDir);
      // Development stacks share one inbox. Only a dedicated inbox belongs to this box.
      if (
        !reset.devMode &&
        !isDevMode(files) &&
        (reset.demo || readVariable(files, "WAITRON_ONBOARDING_INTENT") === "demo")
      )
        await clearDemoInbox();
      await writeReplacedResetMarker(reset.stateDir, { phase: "wiping", setAside: false });
      staged = true;
    });
  } catch (error) {
    if (staged || failedAtFolderSync(error)) await removeReplacedResetMarker(reset.stateDir);
    throw error;
  }
  restartAfterResponse(
    outgoingOf(c),
    async () => {
      try {
        await reset.restart();
      } catch (error) {
        await removeReplacedResetMarker(reset.stateDir);
        throw error;
      }
    },
    log,
  );
}
