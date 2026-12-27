import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { loadKeyRing, writePairLinkTx } from "@waitron/credentials";
import {
  CORE_MIGRATIONS,
  readNodeMembership,
  stampDeployment,
  withNodeTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { MembershipNode } from "@waitron/membership";
import {
  NODE_MIGRATIONS,
  beginHandoverOperationTx,
  box,
  recordHandoverRestrictionTx,
} from "@waitron/node-db";
import { hasOnlyPrimary } from "./membership-fence.js";
import {
  changeUnfinished,
  notServingPrimary,
  pairedOrHandingOver,
  replacedOrHandedOver,
} from "./other-box-check.js";
import { selfResetStatus } from "./self-reset.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });
const dirs: AsyncDisposable[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => dir[Symbol.asyncDispose]()));
});

const nodeId = randomUUID();
const other = randomUUID();
const self: MembershipNode = {
  nodeId,
  contactUrl: "https://box.test",
  standing: "serving-primary",
};
const removed: MembershipNode = {
  nodeId: other,
  contactUrl: "https://spare.test",
  standing: "evicted",
};

const chart = (term: number, nodes: MembershipNode[]) =>
  writeNodeMembership(suite.db, signedMembershipDoc(term, { signerNodeId: nodeId, nodes }));

async function state(stateDir: string, name: string) {
  await mkdir(dirname(join(stateDir, name)), { recursive: true });
  await writeFile(join(stateDir, name), "{}");
}

/** The serving box, whose second box was removed and is still on the chart. */
async function standaloneBox() {
  const dir = await mkdtempDisposable(join(tmpdir(), "other-box-"));
  dirs.push(dir);
  await withNodeTransaction(suite.node, (tx) =>
    tx
      .insert(box)
      .values({ nodeId, mode: "primary", singletonRole: "primary", roleChangedAt: new Date() }),
  );
  await chart(1, [self, removed]);
  return dir.path;
}

async function answers(stateDir: string) {
  const held = await readNodeMembership(suite.db);
  return {
    replacedOrHandedOver: await replacedOrHandedOver(stateDir, nodeId),
    changeUnfinished: await changeUnfinished(stateDir),
    notServingPrimary: await notServingPrimary(suite.node, nodeId),
    notOnlyPrimary: !hasOnlyPrimary(held!, nodeId),
    pairedOrHandingOver: await pairedOrHandingOver(suite.node, nodeId),
  };
}
const nothing = {
  replacedOrHandedOver: false,
  changeUnfinished: false,
  notServingPrimary: false,
  notOnlyPrimary: false,
  pairedOrHandingOver: false,
};

it("finds nothing on a box whose second box was removed properly", async () => {
  expect(await answers(await standaloneBox())).toEqual(nothing);
});

it("finds nothing on a box with no recorded role", async () => {
  const stateDir = await standaloneBox();
  await suite.node.delete(box);
  expect(await answers(stateDir)).toEqual(nothing);
});

const cases: [string, keyof typeof nothing, (stateDir: string) => Promise<unknown>][] = [
  ["a newer box replaced it", "replacedOrHandedOver", (dir) => state(dir, "replaced.json")],
  ["it handed over", "replacedOrHandedOver", (dir) => writeRelinquishmentMark(dir, nodeId)],
  [
    "a move is unfinished",
    "changeUnfinished",
    (dir) => state(dir, "environment-recovery-move.json"),
  ],
  ["a requested reset is waiting", "changeUnfinished", (dir) => state(dir, "reset-request.json")],
  ["a join is unfinished", "changeUnfinished", (dir) => state(dir, "pending-adoption.json")],
  [
    "a reset of this box is waiting",
    "changeUnfinished",
    (dir) => state(dir, "replaced-reset.json"),
  ],
  ["a swap to live is unfinished", "changeUnfinished", (dir) => state(dir, "go-live/swap.json")],
  ["a restore is unfinished", "changeUnfinished", (dir) => state(dir, "flows/restore/record.json")],
  [
    "it is not the primary",
    "notServingPrimary",
    () => suite.node.update(box).set({ singletonRole: "secondary" }),
  ],
  [
    "it was superseded",
    "notServingPrimary",
    () =>
      withNodeTransaction(suite.node, (tx) =>
        recordHandoverRestrictionTx(tx, {
          nodeId,
          operationId: null,
          kind: "superseded",
          successorNodeId: other,
          membershipTerm: 1,
        }),
      ),
  ],
  [
    "another box still stands on the chart",
    "notOnlyPrimary",
    () => chart(2, [self, { ...removed, standing: "serving-secondary" }]),
  ],
  [
    "the chart does not name it the serving box",
    "notOnlyPrimary",
    () => chart(2, [{ ...self, standing: "sell-only" }]),
  ],
  [
    "it is paired",
    "pairedOrHandingOver",
    () =>
      withNodeTransaction(suite.node, (tx) =>
        writePairLinkTx(
          tx,
          loadKeyRing({ WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64") }),
          nodeId,
          {
            role: "streams",
            state: "pending",
            peerNodeId: other,
            peerPublicKey: "pub",
            storeUrl: "https://spare.test:7443",
            venueId: "venue",
            accessKeyId: "spare-access-key",
            secretAccessKey: "spare-secret-key",
          },
        ),
      ),
  ],
  [
    "a handover is open",
    "pairedOrHandingOver",
    () =>
      withNodeTransaction(suite.node, (tx) =>
        beginHandoverOperationTx(tx, {
          nodeId,
          operationId: randomUUID(),
          role: "destination",
          scenario: "emergency",
          sourceNodeId: other,
          destinationNodeId: nodeId,
          binding: {},
          fingerprint: "f",
          state: "return_pending",
          waitingReason: null,
        }),
      ),
  ],
];
it.each(cases)("finds that %s (%s)", async (_, found, arrange) => {
  const stateDir = await standaloneBox();
  await arrange(stateDir);
  expect(await answers(stateDir)).toEqual({ ...nothing, [found]: true });
});

it("refuses to answer a reset over a stored chart without a node list", async () => {
  const stateDir = await standaloneBox();
  await stampDeployment(suite.db, "preproduction");
  const status = () =>
    selfResetStatus(
      { stateDir, environment: "preproduction", isReadOnly: () => false },
      suite.db,
      suite.node,
      nodeId,
      false,
    );
  expect(await status()).toBe("available");
  await writeNodeMembership(suite.db, { body: { term: 2 } } as never);
  await expect(status()).rejects.toThrow(TypeError);
});
