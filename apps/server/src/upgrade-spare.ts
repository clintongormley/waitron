import type { NodeDatabase } from "@waitron/db";
import { readPairLink } from "@waitron/node-db";
import type { PairTurn } from "./pair-turn.js";
import { listenForInstaller } from "./upgrade-backup.js";

/**
 * Tells the installer, in one line of JSON, whether this box is the spare of a pair and the version
 * its main box names for it. A `version` of `null` also means that the main box is silent; `silent`
 * is there only once this box counts it as such, `closing` while its upgrade may be the reason.
 */
export function listenForSpareUpgrade(
  path: string,
  box: {
    node: NodeDatabase;
    nodeId: string;
    isMirror: () => boolean;
    turn: () => PairTurn | null;
    mainSilent: () => boolean;
    mainCloses: () => boolean;
  },
) {
  return listenForInstaller(path, async () => {
    const link = await readPairLink(box.node, box.nodeId);
    const answer =
      box.isMirror() && link?.role === "serves"
        ? {
            spare: true,
            version: box.turn()?.version ?? null,
            silent: box.mainSilent() || undefined,
            closing: box.mainCloses() || undefined,
          }
        : { spare: false };
    return JSON.stringify(answer) + "\n";
  });
}
