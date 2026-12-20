import { realpathSync } from "node:fs";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import type { Hono } from "hono";
import { afterEach } from "vitest";
import { CORE_MIGRATIONS, stampDeployment, withNodeTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { NODE_MIGRATIONS, box, recordHandoverRestrictionTx } from "@waitron/node-db";
import { FRESH, writeRecoveryState } from "../recovery-state.js";

const nodeId = "99999999-9999-4999-8999-999999999999";
export function useFailedBox() {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });
  const dirs: AsyncDisposable[] = [];
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => dir[Symbol.asyncDispose]()));
  });
  return async (
    stamp: "production" | "preproduction" | null = "preproduction",
    role: boolean | "restricted" = true,
  ) => {
    const dir = await mkdtempDisposable(join(tmpdir(), "reset-"));
    dirs.push(dir);
    const root = realpathSync(dir.path);
    const stateDir = join(root, "state"),
      venueDir = join(stateDir, "venue");
    await mkdir(venueDir, { recursive: true });
    if (stamp) await stampDeployment(suite.db, stamp);
    if (role)
      await withNodeTransaction(suite.node, (tx) =>
        tx
          .insert(box)
          .values({ nodeId, mode: "primary", singletonRole: "primary", roleChangedAt: new Date() }),
      );
    if (role === "restricted")
      await withNodeTransaction(suite.node, (tx) =>
        recordHandoverRestrictionTx(tx, {
          nodeId,
          operationId: null,
          kind: "superseded",
          successorNodeId: "00000000-0000-4000-8000-0000000000aa",
          membershipTerm: 1,
        }),
      );
    await suite.db.archiveTo(join(venueDir, "venue.db"));
    await suite.node.archiveTo(join(venueDir, "node.db"));
    await writeFile(
      join(stateDir, "trading.env"),
      "WAITRON_ENV=preproduction\nWAITRON_ONBOARDING_INTENT=prepare\nWAITRON_NODE_ID=" +
        nodeId +
        "\n",
    );
    const state = {
      ...FRESH,
      level: "recovery" as const,
      failures: 3,
      lastErrorCode: "server.internal",
    };
    await writeRecoveryState(stateDir, state);
    return { root, stateDir, venueDir, state };
  };
}
export async function confirmReset(
  app: Hono,
  word: string | URLSearchParams = "reset",
  secure = true,
  origin = "https://box.test",
) {
  const socket = secure ? new TLSSocket(new Socket()) : new Socket();
  try {
    return await app.request(
      "https://box.test/recovery-api/reset",
      {
        method: "POST",
        headers: { Origin: origin },
        body: typeof word === "string" ? new URLSearchParams({ confirmation: word }) : word,
      },
      { incoming: { socket } },
    );
  } finally {
    socket.destroy();
  }
}
