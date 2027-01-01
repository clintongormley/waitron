import { CORE_MIGRATIONS, readNodeMembership, writeNodeMembership } from "@waitron/db";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loadKeyRing } from "@waitron/credentials";
import { generateNodeKeyPair, signDocumentBody, type NodeStanding } from "@waitron/membership";
import { NODE_MIGRATIONS } from "@waitron/node-db";
import { expect, it, onTestFinished, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createTurns } from "./backup-turns.js";
import { bootCloud } from "./cloud-boot-connection.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 14).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

/** A live main box holding list 4, which names its spare and a removed box, and Cloud's answer to it. */
async function revokedMain(safeMode: boolean) {
  const { db, node } = suite;
  await seedVenue(db);
  const box = async () => {
    const nodeId = await seedNode(db);
    await establishNodeIdentity({ ownerDb: db, node, ring }, nodeId);
    return { nodeId, privateKey: await readNodeIdentityKey(node, ring, nodeId) };
  };
  const [main, spare, removed, unlisted] = [await box(), await box(), await box(), await box()];
  const list = (term: number, signer: typeof main, standings: [typeof main, NodeStanding][]) => {
    const body = {
      term,
      nodes: standings.map(([{ nodeId }, standing]) => ({
        nodeId,
        contactUrl: `https://${nodeId}`,
        standing,
      })),
    };
    return {
      body,
      signerNodeId: signer.nodeId,
      signature: signDocumentBody(body, signer.privateKey),
      endorsements: [],
    };
  };
  const held = list(4, main, [
    [main, "serving-primary"],
    [spare, "serving-secondary"],
    [removed, "evicted"],
  ]);
  await writeNodeMembership(db, held);
  const takenOverBy = (signer: typeof main, term = 5) =>
    list(term, signer, [
      [main, "sell-only"],
      [signer, "serving-primary"],
    ]);
  const cloud = await installationFixture(undefined, {
    environment: "production",
    startupRenewal: true,
  });
  onTestFinished(cloud.close);
  const stepDown = vi.fn(async () => ({ restarting: true as const, replayed: false }));
  const stopReplaced = vi.fn(async () => {});
  const peer = { db, node, ring, nodeId: main.nodeId };
  const { cloudConnection, takeover } = bootCloud(
    safeMode,
    {
      stateDir: cloud.stateDir,
      managementOrigin: cloud.options.origin,
      tunnelControlDir: undefined,
      environment: "production",
    },
    cloud.options.origin,
    cloud.options,
    undefined,
    undefined,
    { ...peer, log: vi.fn() },
    { ...peer, stepDown, selling: () => true },
    () => true,
    {
      stopReplaced,
      reconnectStream: async () => {},
      turns: createTurns(),
      reload: async () => {},
    },
  );
  return {
    main,
    spare,
    removed,
    unlisted,
    held,
    list,
    takenOverBy,
    stepDown,
    stopReplaced,
    readHeld: () => readNodeMembership(db),
    async answer(chart?: object) {
      cloud.revoke(chart && Buffer.from(JSON.stringify(chart)).toString("base64url"));
      if (safeMode) await takeover!.pass({ signal: new AbortController().signal } as never);
      else await cloudConnection!.refresh();
      expect(cloud.requests.map((request) => request[2])).toEqual(["renew"]);
    },
  };
}

const modes = [
  ["running", false],
  ["safe mode", true],
] as const;

it.each(modes)(
  "a live main box stops on its spare's newer list from Cloud (%s)",
  async (_, safe) => {
    const box = await revokedMain(safe);
    const chart = box.takenOverBy(box.spare);
    await box.answer(chart);
    expect(box.stepDown.mock.calls).toEqual([
      [{ kind: "superseded", successorNodeId: box.spare.nodeId, membershipTerm: 5 }],
    ]);
    expect(box.stopReplaced).not.toHaveBeenCalled();
    expect(await box.readHeld()).toEqual(chart);
  },
);

const harmless = {
  "no list": () => undefined,
  "an older list": ({ takenOverBy, spare }) => takenOverBy(spare, 3),
  "a list numbered the same": ({ takenOverBy, spare }) => takenOverBy(spare, 4),
  "a list signed with a stranger's key": ({ takenOverBy, spare }) =>
    takenOverBy({ ...spare, privateKey: generateNodeKeyPair().privateKey }),
  "a list signed by a removed box": ({ takenOverBy, removed }) => takenOverBy(removed),
  "a list signed by a box that is not its spare": ({ takenOverBy, unlisted }) =>
    takenOverBy(unlisted),
  "a list signed by itself": ({ list, main, spare }) =>
    list(5, main, [
      [main, "sell-only"],
      [spare, "serving-primary"],
    ]),
} satisfies Record<string, (box: Awaited<ReturnType<typeof revokedMain>>) => object | undefined>;

it.each(
  modes.flatMap(([mode, safe]) =>
    Object.entries(harmless).map(([name, chart]) => [name, mode, safe, chart] as const),
  ),
)("a live main box does not stop on %s from Cloud (%s)", async (_name, _mode, safe, chart) => {
  const box = await revokedMain(safe);
  await box.answer(chart(box));
  expect(box.stepDown).not.toHaveBeenCalled();
  expect(box.stopReplaced).not.toHaveBeenCalled();
  expect(await box.readHeld()).toEqual(box.held);
});
