import {
  deploymentEnvironmentFor,
  readDeploymentEnvironment,
  readNodeMembership,
  type NodeDatabase,
} from "@waitron/db";
import {
  box,
  readHandoverRestriction,
  readNodeModeRow,
  readOpenHandoverOperation,
  readPairLink,
} from "@waitron/node-db";
import { readRestoreFlowPhase } from "@waitron/provisioning";
import { readVariable } from "@waitron/shared";
import {
  HANDOVER_DIR,
  NODE_FILE,
  PENDING_ADOPTION_FILE,
  REPLACED_RESET_FILE,
  RESET_REQUEST_FILE,
} from "@waitron/store";
import { standingOf } from "@waitron/membership";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { loadBoxEnv } from "./box-env.js";
import { fileExists } from "./box-tls-install.js";
import { isUnset } from "./env-value.js";
import { isFenced } from "./membership-fence.js";
import {
  readRecoveryDatabase,
  venueFile,
  type EnvironmentRecoveryDeps,
} from "./recovery-environment.js";
import { hasRelinquishmentMark, hasReplacementMark } from "./stop-mark.js";

export type BoxFiles = Pick<EnvironmentRecoveryDeps, "roots" | "baseEnv">;

export interface StartFailureBox {
  /**
   * `paired`: the main box, with a spare that has joined. `moving`: a spare with a handover open,
   * so the main box may have stopped for good. `none`: nothing may be said of another box, because
   * this one is being erased, is moving to another, or never had a restaurant. `unknown`: its files
   * do not say.
   */
  is: "main" | "paired" | "spare" | "moving" | "replaced" | "none" | "unknown";
  practice: boolean;
  safeModeNodeId?: string;
}

/** The restaurant sells, or may sell, on another box, so this one may not open a second one. */
export const sellsElsewhere = (box?: StartFailureBox) =>
  box?.is === "spare" || box?.is === "moving" || box?.is === "replaced";

export async function mayOpenSetup(files: BoxFiles) {
  const box = await readStartFailureBox(files);
  return box.is === "main" || box.is === "paired" || box.is === "unknown";
}

/** Reads a box that is not running, writing nothing. Never rejects. */
export async function readStartFailureBox({ roots, baseEnv }: BoxFiles): Promise<StartFailureBox> {
  const { stateDir } = roots;
  const env = await loadBoxEnv(baseEnv, stateDir).catch(() => ({}));
  const nodeId =
    readVariable(env, "WAITRON_NODE_ID") ||
    (await readRecoveryDatabase(
      roots,
      async (db) => {
        const node = db as unknown as NodeDatabase;
        const rows = await node.select({ id: box.nodeId }).from(box).limit(2);
        return rows.length === 1 ? rows[0]!.id : undefined;
      },
      NODE_FILE,
    ).catch(() => undefined));
  const named = readVariable(env, "WAITRON_ENV");
  const venue = await readVenue(roots, nodeId).catch(() => undefined);
  // Setup writes the variable, so an unset one tells nothing about a box that lost its settings.
  const environment = venue?.stamp ?? (isUnset(named) ? null : deploymentEnvironmentFor(named));

  const which = async (): Promise<
    StartFailureBox["is"] | { place: StartFailureBox["is"]; nodeId: string }
  > => {
    if (await hasReplacementMark(stateDir)) return "replaced";
    for (const name of [RESET_REQUEST_FILE, REPLACED_RESET_FILE, PENDING_ADOPTION_FILE])
      if (await fileExists(join(stateDir, name))) return "none";
    if (nodeId) {
      const gone = venue?.fenced || (await hasRelinquishmentMark(stateDir, nodeId));
      return readRecoveryDatabase(
        roots,
        async (db) => {
          const node = db as unknown as NodeDatabase;
          const open = await readOpenHandoverOperation(node, nodeId);
          const place = await placeInPair(node, nodeId, gone, open);
          // A first box can sell without a role row, but has no known place in a pair.
          const is = place === "sole" ? "unknown" : place;
          if (!venue?.stamp || open) return is;
          return place === "main" || place === "paired" || (place === "sole" && !venue.hasChart)
            ? { place: is, nodeId }
            : is;
        },
        NODE_FILE,
      ).catch(() => (gone ? "none" : "unknown"));
    }
    const marks = await readdir(join(stateDir, HANDOVER_DIR)).catch(() => []);
    if (marks.some((name) => name.startsWith("relinquished-") && !name.endsWith(".tmp")))
      return "unknown";
    const empty = venue?.stamp === null && (await readRestoreFlowPhase(stateDir)) === null;
    return empty ? "none" : "unknown";
  };
  const result = await which().catch(() => "unknown" as const);
  const found = typeof result === "string" ? result : result.place;
  // A join mark survives promotion. Only the chart can distinguish those roles here.
  if (found === "unknown" && venue?.standing === "serving-secondary")
    return { is: "spare", practice: environment === "preproduction" };
  if (found === "unknown" && venue?.standing === "serving-primary")
    return { is: venue.hasSpare ? "paired" : "main", practice: environment === "preproduction" };
  // Its chart, in the same file, may say that another box sells now.
  const is = found === "main" && !venue?.stamp ? "unknown" : found;
  return {
    is,
    practice: environment === "preproduction",
    ...(typeof result === "object" && { safeModeNodeId: result.nodeId }),
  };
}

async function readVenue(roots: BoxFiles["roots"], nodeId: string | undefined) {
  if ((await venueFile(roots)) === null) return { stamp: null, fenced: false, standing: undefined };
  return readRecoveryDatabase(roots, async (db) => {
    const chart = nodeId ? await readNodeMembership(db) : null;
    return {
      hasChart: chart !== null,
      stamp: await readDeploymentEnvironment(db),
      fenced: !!nodeId && isFenced(chart, nodeId),
      hasSpare: chart?.body.nodes.some((n) => standingOf(chart, n.nodeId) === "serving-secondary"),
      standing: nodeId && chart ? standingOf(chart, nodeId) : undefined,
    };
  });
}

/** `gone`: its files outside `node.db` say that another box replaced it. */
async function placeInPair(
  node: NodeDatabase,
  nodeId: string,
  gone: boolean,
  open: Awaited<ReturnType<typeof readOpenHandoverOperation>>,
): Promise<StartFailureBox["is"] | "sole"> {
  // A box that signed its filing away has stopped for good, though its move stays open.
  if (open?.role === "source") return open.state === "filing_relinquished" ? "replaced" : "none";
  if (gone || (await readHandoverRestriction(node, nodeId)) !== null) return "replaced";
  const role = await readNodeModeRow(node, nodeId);
  if (role === null) return "sole";
  if (role.mode === "mirror") return open === null ? "spare" : "moving";
  // Only a chart that shuts the main box out makes it secondary.
  if (role.singletonRole !== "primary") return "replaced";
  const link = await readPairLink(node, nodeId);
  return link?.role === "streams" && link.state === "streaming" ? "paired" : "main";
}
