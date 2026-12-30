import type { NodeDatabase } from "@waitron/db";
import { readPairLink } from "@waitron/node-db";
import type { PairTurn } from "./pair-turn.js";
import { listenForInstaller } from "./upgrade-backup.js";

/**
 * Tells the installer, in one line of JSON, whether this box is the spare of a pair and the version
 * its main box names for it. A `version` of `null` also means that the main box is silent.
 */
export function listenForSpareUpgrade(
  path: string,
  box: {
    node: NodeDatabase;
    nodeId: string;
    isMirror: () => boolean;
    turn: () => PairTurn | null;
  },
) {
  return listenForInstaller(path, async () => {
    const link = await readPairLink(box.node, box.nodeId);
    const answer =
      box.isMirror() && link?.role === "serves"
        ? { spare: true, version: box.turn()?.version ?? null }
        : { spare: false };
    return JSON.stringify(answer) + "\n";
  });
}
