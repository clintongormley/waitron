import { once } from "node:events";
import type { NodeDatabase } from "@waitron/db";
import { readPairLink } from "@waitron/node-db";
import { readableTurn, type createTurnMemory } from "./pair-turn.js";
import type { SpareUpgradeAnswer } from "./spare-follow.js";
import { listenForInstaller } from "./upgrade-backup.js";

/**
 * The installer of a main box says `look`, or `name <version>` once its own trial of that version
 * has passed. `ready` means that the spare, asked just now, runs the version named, has no upgrade open,
 * is not restarting into its own updated system or trying it, and follows this box's sales; every doubt
 * is `false`. For a person at this box it says `spare` and gets what the spare, asked just now, says of
 * its upgrade, or `null` for none.
 */
export function listenForMainUpgrade(
  path: string,
  box: {
    node: NodeDatabase;
    nodeId: string;
    isMain: () => boolean;
    turn: ReturnType<typeof createTurnMemory>;
    askSpare: () => Promise<SpareUpgradeAnswer | null>;
  },
) {
  return listenForInstaller(path, async (signal, client) => {
    const [line] = await once(client, "data", { signal });
    const version = /^(?:look|spare|name (\S+))\n$/.exec(String(line));
    const turn = readableTurn({ kind: "waitron", version: version?.[1] });
    if (version === null || (version[1] !== undefined && turn === null))
      throw new Error("unreadable question");
    const link = await readPairLink(box.node, box.nodeId);
    if (!box.isMain() || link?.role !== "streams" || link.state !== "streaming")
      return JSON.stringify({ main: false }) + "\n";
    if (turn !== null) box.turn.set(turn);
    const named = box.turn.current()?.version ?? null;
    const spare = await box.askSpare();
    if (version[0] === "spare\n") {
      const upgrade = spare?.upgrade ?? null;
      if (upgrade?.finished) box.turn.set(readableTurn({ ...upgrade, kind: "waitron" }));
      return JSON.stringify({ main: true, spare: upgrade }) + "\n";
    }
    const ready =
      named !== null &&
      spare?.upgrade?.finished === true &&
      spare.upgrade.version === named &&
      spare.following;
    return JSON.stringify({ main: true, named, ready }) + "\n";
  });
}
