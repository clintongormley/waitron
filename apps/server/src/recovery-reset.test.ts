import * as space from "./free-bytes.js";
import * as reset from "./replaced-reset.js";
import { randomBytes } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { loadKeyRing, writePairLinkTx } from "@waitron/credentials";
import { stampDeployment, withNodeTransaction, writeNodeMembership } from "@waitron/db";
import type { MembershipNode } from "@waitron/membership";
import { beginHandoverOperationTx, box, recordHandoverRestrictionTx } from "@waitron/node-db";
import { markJoined } from "./box-tls-install.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { holdVenueElsewhere } from "./testing/venue-held-elsewhere.js";
import { recoveryApp } from "./recovery-surface.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { confirmReset, nodeId, useFailedBox } from "./testing/recovery-reset.js";

const failedBox = useFailedBox();
async function fixture(...args: Parameters<typeof failedBox>) {
  const roots = await failedBox(...args);
  const baseEnv: NodeJS.ProcessEnv = {};
  const restart = vi.fn();
  const app = recoveryApp({
    knownSecrets: NO_SECRETS,
    state: roots.state,
    logDir: roots.stateDir,
    onRetry: vi.fn(),
    failedStart: { roots, baseEnv, onFinished: restart },
  });
  const refused = async (
    expected: number,
    word?: string | URLSearchParams,
    secure?: boolean,
    origin?: string,
  ) => {
    const response = await confirmReset(app, word, secure, origin);
    expect(response.status).toBe(expected);
    expect(await reset.readReplacedResetMarker(roots.stateDir)).toBeNull();
    expect(restart).not.toHaveBeenCalled();
    return response;
  };
  return { ...roots, baseEnv, refused, app };
}
it("requires the exact confirmation on this box over HTTPS", async () => {
  const f = await fixture();
  await f.refused(400, "reset ");
  await f.refused(400, new URLSearchParams("confirmation=reset&confirmation=stop"));
  await f.refused(403, "reset", false);
  await f.refused(403, "reset", true, "https://other.test");
});
it.each(["production", null] as const)("requires a preproduction stamp (%s)", async (stamp) => {
  await (await fixture(stamp)).refused(409);
});
it("resets a box with no recorded role", async () => {
  const f = await fixture("preproduction", false);
  expect((await confirmReset(f.app)).status).toBe(202);
});
it("refuses a box recorded as secondary", async () => {
  const f = await fixture("preproduction", true, ({ node }) =>
    node.update(box).set({ singletonRole: "secondary" }),
  );
  expect(await (await f.refused(409)).json()).toEqual({ reason: "remove_other_boxes" });
});
const other = "00000000-0000-4000-8000-0000000000aa";
const chart = (standing: MembershipNode["standing"], otherStanding: MembershipNode["standing"]) =>
  signedMembershipDoc(1, {
    signerNodeId: nodeId,
    nodes: [
      { nodeId, contactUrl: "https://box.test", standing },
      { nodeId: other, contactUrl: "https://other.test", standing: otherStanding },
    ],
  });
type Arrange = NonNullable<Parameters<typeof failedBox>[2]>;
const restrict: Arrange = ({ node }) =>
  withNodeTransaction(node, (tx) =>
    recordHandoverRestrictionTx(tx, {
      nodeId,
      operationId: null,
      kind: "superseded",
      successorNodeId: other,
      membershipTerm: 1,
    }),
  );
const signs: [string, Arrange, string?][] = [
  ["a newer box replaced it", (_, dir) => writeFile(join(dir, "replaced.json"), "{}")],
  ["it handed over", (_, dir) => writeRelinquishmentMark(dir, nodeId)],
  ["a handover restricts it", restrict],
  [
    "it is paired",
    ({ node }) =>
      withNodeTransaction(node, (tx) =>
        writePairLinkTx(
          tx,
          loadKeyRing({ WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64") }),
          nodeId,
          {
            role: "serves",
            state: "awaiting_copy",
            peerNodeId: other,
            peerPublicKey: "pub",
            storeUrl: "https://box.test:7443",
            venueId: "venue",
            accessKeyId: "access-key",
            secretAccessKey: "secret-key",
          },
        ),
      ),
  ],
  [
    "the chart lists its spare",
    ({ db }) => writeNodeMembership(db, chart("serving-primary", "serving-secondary")),
  ],
  [
    "a handover is open",
    ({ node }) =>
      withNodeTransaction(node, (tx) =>
        beginHandoverOperationTx(tx, {
          nodeId,
          operationId: other,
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
  [
    "the chart does not name it as the main box",
    ({ db }) => writeNodeMembership(db, chart("sell-only", "evicted")),
  ],
  ["it joined another box", (_, dir) => markJoined(dir, other), "joined_another_box"],
];
it.each(signs)("refuses a box with no recorded role when %s", async (_, arrange, reason) => {
  const response = await (await fixture("preproduction", false, arrange)).refused(409);
  expect(await response.json()).toEqual({ reason: reason ?? "remove_other_boxes" });
});
it("checks host overrides independently of trading settings", async () => {
  const f = await fixture();
  for (const env of [
    { WAITRON_ENV: "production" },
    { WAITRON_ONBOARDING_INTENT: "live" },
    { WAITRON_NODE_ID: "11111111-1111-4111-8111-111111111111" },
  ]) {
    Object.assign(f.baseEnv, env);
    await f.refused(409);
    for (const key of Object.keys(env)) delete f.baseEnv[key];
  }
});
it("checks for a join after the page opened", async () => {
  const f = await fixture();
  expect((await f.app.request("/")).status).toBe(200);
  await mkdir(join(f.stateDir, "tls"));
  await writeFile(join(f.stateDir, "tls/joined.json"), "{}");
  await f.refused(409);
});
it("refuses a superseded primary", async () => {
  await (await fixture("preproduction", true, restrict)).refused(409);
});
it("checks current disk space even after an unrelated startup failure", async () => {
  const f = await fixture();
  using probe = vi.spyOn(space, "freeBytes").mockResolvedValue(0);
  expect(await (await f.refused(409)).json()).toEqual({ reason: "full" });
  expect(probe).toHaveBeenCalled();
});
it("respects the venue lock", async () => {
  const f = await fixture();
  const hold = await holdVenueElsewhere(f.venueDir);
  try {
    await f.refused(409);
  } finally {
    await hold.stop();
  }
});
it.each([
  "environment-recovery-move.json",
  "reset-request.json",
  "pending-adoption.json",
  "replaced.json",
  "flows/restore/record.json",
])("leaves %s alone", async (name) => {
  const f = await fixture();
  await mkdir(join(f.stateDir, "flows/restore"), { recursive: true });
  await writeFile(join(f.stateDir, name), "{}");
  await f.refused(409);
});
it("rechecks a safety refusal and a full disk", async () => {
  const f = await fixture();
  await writeRecoveryState(f.stateDir, { ...f.state, refused: true });
  await f.refused(409);
  await writeRecoveryState(f.stateDir, { ...f.state, lastErrorCode: "storage.disk_full" });
  await f.refused(409);
});
it("does not restart when staging fails", async () => {
  const f = await fixture();
  const write = vi
    .spyOn(reset, "writeReplacedResetMarker")
    .mockRejectedValueOnce(new Error("write failed"));
  try {
    await f.refused(500);
    expect(await readRecoveryState(f.stateDir)).toEqual(f.state);
  } finally {
    write.mockRestore();
  }
});

it("refuses production in trading settings even with a preproduction database", async () => {
  const f = await fixture();
  const file = join(f.stateDir, "trading.env");
  await writeFile(file, (await readFile(file, "utf8")).replace("preproduction", "production"));
  await f.refused(409);
});
it.each([false, true])(
  "clears only the dedicated Demo inbox before staging (development %s)",
  async (dev) => {
    const f = await fixture();
    const file = join(f.stateDir, "trading.env");
    await writeFile(file, (await readFile(file, "utf8")).replace("prepare", "demo"));
    if (dev) f.baseEnv.WAITRON_ENV = "dev";
    const inbox = ["previous venue"];
    let available = false;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url !== "http://127.0.0.1:8025/api/v1/messages" || init?.method !== "DELETE")
        throw new Error("Unexpected request");
      if (!available) return new Response(null, { status: 503 });
      inbox.length = 0;
      return new Response("ok");
    });
    try {
      if (!dev) {
        await f.refused(500);
        expect(await readRecoveryState(f.stateDir)).toEqual(f.state);
        expect(await readFile(file, "utf8")).toContain("demo");
      }
      available = true;
      expect((await confirmReset(f.app)).status).toBe(202);
      expect(inbox).toEqual(dev ? ["previous venue"] : []);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

/** Stands in for the box's practice inbox, holding one venue's email until it is cleared. */
function practiceInbox() {
  const inbox = ["previous venue"];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url !== "http://127.0.0.1:8025/api/v1/messages" || init?.method !== "DELETE")
      throw new Error("Unexpected request");
    inbox.length = 0;
    return new Response("ok");
  });
  return inbox;
}

it.each([
  ["demo", []],
  ["prepare", ["previous venue"]],
] as const)(
  "reads the %s mode saved in the database of a spare whose file names none",
  async (mode, left) => {
    const f = await fixture("preproduction", true, ({ db }) =>
      stampDeployment(db, "preproduction", mode),
    );
    const file = join(f.stateDir, "trading.env");
    await writeFile(
      file,
      (await readFile(file, "utf8")).replace("WAITRON_ONBOARDING_INTENT=prepare\n", ""),
    );
    const inbox = practiceInbox();
    try {
      expect((await confirmReset(f.app)).status).toBe(202);
      expect(inbox).toEqual(left);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it.each([
  ["demo", []],
  ["prepare", ["previous venue"]],
] as const)(
  "resets a box whose older database has no column for the mode, and whose file says %s",
  async (mode, left) => {
    const f = await fixture();
    const venue = new DatabaseSync(join(f.venueDir, "venue.db"));
    venue.exec(`create table older as select id, environment, stamped_at from deployment;
      drop table deployment;
      alter table older rename to deployment`);
    venue.close();
    const file = join(f.stateDir, "trading.env");
    await writeFile(file, (await readFile(file, "utf8")).replace("prepare", mode));
    const inbox = practiceInbox();
    try {
      expect((await confirmReset(f.app)).status).toBe(202);
      expect(inbox).toEqual(left);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
