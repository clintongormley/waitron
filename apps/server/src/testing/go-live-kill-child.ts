// The real save, then the real moves, in a process of their own, killed with SIGKILL after `at`
// renames, or once live is written down as opened if there are fewer, so no clean-up runs: what is on the disk afterwards is what a crash leaves.
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { moveGoLivePieces, openGoLiveSwap, readGoLiveSwap } from "@waitron/provisioning";
import type { BuiltLive } from "../go-live-build.js";
import { createGoLiveKeep } from "../go-live-keep.js";

const [stateDir, built, at] = process.argv.slice(2) as [string, string, string];
const roots = { stateDir, venueDir: join(stateDir, "venue") };
let left = Number(at);
const dieInTurn = () => {
  if (left-- === 0) process.kill(process.pid, "SIGKILL");
};
await createGoLiveKeep(roots, () => {}).save(JSON.parse(built));
dieInTurn();
await moveGoLivePieces(roots, (await readGoLiveSwap(stateDir))!, {
  ...fs,
  rename: async (from, to) => {
    await fs.rename(from, to);
    dieInTurn();
  },
});
await openGoLiveSwap(stateDir, (JSON.parse(built) as BuiltLive).nodeId);
process.kill(process.pid, "SIGKILL");
