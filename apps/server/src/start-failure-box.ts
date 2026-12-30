import { sql } from "drizzle-orm";
import { lastSaleAt } from "./box-health.js";
import { liveCopy } from "./live-copy.js";
import {
  BUSINESS_DAY_SETTINGS,
  billPayments,
  refunds,
  deploymentEnvironmentFor,
  readDeploymentEnvironment,
  readNodeMembership,
  readCloudVenueId,
  readStreamId,
  readSettings,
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
import { classifySavedTimeZone, readVariable } from "@waitron/shared";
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
import { BACKUP_SETTINGS, cloudBackupEnabled } from "./backup-settings-document.js";
import { loadBoxEnv } from "./box-env.js";
import { fileExists } from "./box-tls-install.js";
import { isUnset } from "./env-value.js";
import { hasOnlyPrimary, isFenced } from "./membership-fence.js";
import { isLoopbackHost } from "./primary-url.js";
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
  spare?: URL;
  backupDestination?: {
    kind: "storage" | "cloud" | "scheduled" | "none";
    confirmed?: { at: string; timeZone: string; afterSale: boolean };
  };
  /** For `main` only: the restaurant's list of boxes, if there is one, names this box as the only
   * one still in use. Missing: not so, or not known. */
  alone?: true;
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

  const which = async (): Promise<{ place: Placement; nodeId: string } | Placement> => {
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
          const is = place === "sole" ? "unknown" : place;
          if (!venue?.stamp || open) return is;
          return place === "main" ||
            typeof place === "object" ||
            (place === "sole" && (!venue.hasChart || venue.standing === "serving-primary"))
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
  const read = await which().catch(() => "unknown" as const);
  const known = typeof read === "object" && "place" in read;
  const found = known ? read.place : read;
  let is: StartFailureBox["is"] = typeof found === "string" ? found : "paired";
  // A join mark survives promotion. Only the chart can distinguish those roles here.
  if (found === "unknown" && venue?.standing === "serving-secondary") is = "spare";
  if (found === "unknown" && venue?.standing === "serving-primary")
    is = venue.spare ? "paired" : "main";
  if (found === "main" && !venue?.stamp) is = "unknown";

  const result: StartFailureBox = { is, practice: environment === "preproduction" };
  if (known) result.safeModeNodeId = read.nodeId;
  if ((found !== "unknown" || is === "unknown") && venue?.stamp && venue.alone) result.alone = true;
  if (is === "main" && venue?.stamp && venue.backupDestination !== undefined)
    result.backupDestination = venue.backupDestination;
  const spare = venue?.spare;
  const expected =
    typeof found !== "string" ? found.peerNodeId : is === "spare" ? nodeId : spare?.nodeId;
  if ((is === "paired" || is === "spare") && spare && spare.nodeId === expected) {
    const address = typeof spare.contactUrl === "string" ? URL.parse(spare.contactUrl) : null;
    if (
      address?.protocol === "https:" &&
      !isLoopbackHost(address.hostname) &&
      !address.username &&
      !address.password
    )
      result.spare = address;
  }
  return result;
}

type Placement = Exclude<StartFailureBox["is"], "paired"> | { peerNodeId: string };

async function readVenue(roots: BoxFiles["roots"], nodeId: string | undefined) {
  if ((await venueFile(roots)) === null)
    return { stamp: null, fenced: false, standing: undefined, spare: undefined };
  return readRecoveryDatabase(roots, async (db) => {
    const chart = nodeId ? await readNodeMembership(db) : null;
    return {
      hasChart: chart !== null,
      backupDestination: await readSettings(db, BACKUP_SETTINGS)
        .then(async ({ doc }): Promise<StartFailureBox["backupDestination"]> => {
          if (!doc.stream && !cloudBackupEnabled(doc))
            return { kind: doc.archive === null ? "none" : "scheduled" };
          const kind = doc.stream ? "storage" : "cloud";
          const id = await (doc.stream ? readStreamId(db) : readCloudVenueId(db)).catch(() => null);
          const at =
            nodeId &&
            id &&
            (await liveCopy(roots.stateDir, nodeId, id, doc.stream ?? undefined).read());
          if (!at || Date.parse(at) > Date.now()) return { kind };
          const zone = await readSettings(db, BUSINESS_DAY_SETTINGS)
            .then(({ doc, revision }) => classifySavedTimeZone(revision ? doc.timeZone : undefined))
            .catch(() => undefined);
          if (zone?.kind !== "valid") return { kind };
          let afterSale = false;
          try {
            const sale = await lastSaleAt(db);
            const { payment, refund } = db.get<{
              payment: string | null;
              refund: string | null;
            }>(sql`
              select (select max(coalesce(${billPayments.receivedAt}, ${billPayments.createdAt})) from ${billPayments}) as payment,
                     (select max(${refunds.completedAt}) from ${refunds}) as refund
            `)!;
            afterSale =
              !!sale &&
              [sale, payment, refund].every(
                (time) => time === null || Date.parse(at) > Date.parse(time),
              );
          } catch {
            // An unreadable money history cannot put the live copy first.
          }
          return {
            kind,
            confirmed: {
              at,
              timeZone: zone.timeZone,
              afterSale,
            },
          };
        })
        .catch(() => undefined),
      stamp: await readDeploymentEnvironment(db),
      fenced: !!nodeId && isFenced(chart, nodeId),
      spare: chart?.body.nodes.find((n) => standingOf(chart, n.nodeId) === "serving-secondary"),
      alone: !chart || hasOnlyPrimary(chart, nodeId!),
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
): Promise<Placement | "sole"> {
  // A box that signed its filing away has stopped for good, though its move stays open.
  if (open?.role === "source") return open.state === "filing_relinquished" ? "replaced" : "none";
  if (gone || (await readHandoverRestriction(node, nodeId)) !== null) return "replaced";
  const role = await readNodeModeRow(node, nodeId);
  if (role === null) return "sole";
  if (role.mode === "mirror") return open === null ? "spare" : "moving";
  // Only a chart that shuts the main box out makes it secondary.
  if (role.singletonRole !== "primary") return "replaced";
  const link = await readPairLink(node, nodeId);
  return link?.role === "streams" && link.state === "streaming"
    ? { peerNodeId: link.peerNodeId }
    : "main";
}
