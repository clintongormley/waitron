import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { withNodeTransaction, writeNodeMembership } from "@waitron/db";
import {
  beginHandoverOperationTx,
  box,
  nodePairLink,
  recordHandoverRestrictionTx,
  type HandoverOperationState,
} from "@waitron/node-db";
import { startAgainMarkerFor, writeStartAgainMarker } from "@waitron/provisioning";
import { loadBoxEnv } from "./box-env.js";
import { runEntry, startServerOrFirstSetupResolution } from "./node-entry.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { START_FAILURE_CAUSES } from "./start-failure-cause.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { nodeId, useFailedBox } from "./testing/recovery-reset.js";
import { reportAndPage } from "./testing/start-failure-report.js";

const failedBox = useFailedBox();
type Arrange = NonNullable<Parameters<typeof failedBox>[2]>;
type Roots = Awaited<ReturnType<typeof failedBox>>;

const other = randomUUID();
const inNode =
  (write: (tx: Parameters<Parameters<typeof withNodeTransaction>[1]>[0]) => Promise<unknown>) =>
  ({ node }: Parameters<Arrange>[0]) =>
    withNodeTransaction(node, write);
const role = (mode: "primary" | "mirror", singletonRole: "primary" | "secondary") =>
  inNode((tx) => tx.update(box).set({ mode, singletonRole }));
const link = (kind: "streams" | "serves", state: "pending" | "streaming" | "copied") =>
  inNode((tx) =>
    tx.insert(nodePairLink).values({
      ...{ nodeId, role: kind, state, peerNodeId: other, peerPublicKey: "pub", venueId: "venue" },
      ...{ storeUrl: "https://spare.test:7443", accessKeyId: "key", keyVersion: 1, ringVersion: 1 },
      secretCiphertext: new Uint8Array(1),
      secretIv: new Uint8Array(12),
      secretAuthTag: new Uint8Array(16),
    }),
  );
const spare = role("mirror", "secondary");
const paired = link("streams", "streaming");
const all =
  (...steps: Arrange[]): Arrange =>
  async (...given) => {
    for (const step of steps) await step(...given);
  };
const mark =
  (name: string): Arrange =>
  async (_databases, stateDir) => {
    await mkdir(dirname(join(stateDir, name)), { recursive: true });
    await writeFile(join(stateDir, name), "{}");
  };
const move = (from: string, to: string, state: HandoverOperationState = "prepared") =>
  inNode((tx) =>
    beginHandoverOperationTx(tx, {
      ...{ nodeId, operationId: randomUUID(), sourceNodeId: from, destinationNodeId: to },
      ...{ role: from === nodeId ? "source" : "destination", scenario: "controlled" },
      ...{ binding: {}, fingerprint: "f", state, waitingReason: null },
    }),
  );
const superseded = inNode((tx) =>
  recordHandoverRestrictionTx(tx, {
    ...{ nodeId, operationId: null, kind: "superseded", successorNodeId: other, membershipTerm: 1 },
  }),
);

const entryDeps = ({ stateDir, venueDir }: Roots) => ({
  args: [],
  stateDir,
  venueDir,
  baseEnv: { WAITRON_HTTP_LANDING_PORT: "0" },
  loadBoxEnv,
  readRecoveryState,
  writeRecoveryState,
  startServer: vi.fn(),
  serveRecovery: vi.fn<(app: Hono) => Promise<void>>().mockResolvedValue(),
  serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
  installShutdownHandlers: vi.fn(),
  scheduleStayedUp: vi.fn(),
  log: vi.fn(),
  exit: vi.fn(),
  spareBytes: 0,
});

/** The page's lines, each heading with its steps, and its rows. */
async function shown(app: Hono | undefined) {
  const html = (await reportAndPage(app!)).page.body.replaceAll("&#39;", "'");
  const plain = html.replace(/<\/?strong>/g, "");
  const texts = (pattern: RegExp) => [...plain.matchAll(pattern)].map((match) => match[1]!);
  return {
    // The report's line stands empty until Waitron has the report.
    lines: texts(/<p class="line"[^>]*>(.*?)<\/p>/g).filter((line) => line !== ""),
    ways: texts(/<(?:h2|li)>(.*?)<\/(?:h2|li)>/g),
  };
}

async function failedPage(roots: Roots, lastErrorCode: string) {
  await writeRecoveryState(roots.stateDir, { ...roots.state, lastErrorCode });
  const deps = entryDeps(roots);
  await runEntry(deps);
  return shown(deps.serveRecovery.mock.calls[0]?.[0]);
}

const UNUSABLE = "This box cannot be used.";
const SPARE = "This is the spare box. The main box can keep working without it.";
const ELSEWHERE = "This restaurant now sells on another box.";
const LOST = "Sales made after the last backup may be lost.";
const OFF = "Shut down this box.";
const SCAN = "Scan the QR code on the spare box with a till or phone on the restaurant's network.";
const STEPS = [
  OFF,
  "Open the setup page of a Waitron box that is not set up yet.",
  "Choose Join or recover a restaurant, then choose a backup that is not kept on this box.",
];
const page = (lines: string[], ...ways: string[]) => ({ lines, ways });
const NOTHING = page([]);
const STOPPED = page([UNUSABLE]);
const RECOVER = page([UNUSABLE, LOST], "Recover the restaurant on another box", ...STEPS);
const SWITCH = ["Switch to the spare box", OFF, SCAN];
const IF_SPARE = ["If you have a spare box", OFF, SCAN];
const BOTH = page([UNUSABLE, LOST], ...IF_SPARE, "If you do not have a spare box", ...STEPS);
const IS_SPARE = page([SPARE]);
const REPLACED = page([ELSEWHERE, UNUSABLE]);

const UNKNOWN = "server.internal";
const FULL = "storage.disk_full";
const VERSION = "provisioning.schema_mismatch";
const WAITING = "handover.placement_failed";
const COPY = "The emergency copy on this box has not been activated yet.";
const STUCK = "Part of Waitron is stuck. Turning the box off and on again frees it.";
const handovers = Object.fromEntries(
  Object.keys(START_FAILURE_CAUSES)
    .filter((code) => code.startsWith("handover."))
    .map((code) => [code, code === WAITING ? NOTHING : RECOVER]),
);
const handedOver: Arrange = (_databases, stateDir) => writeRelinquishmentMark(stateDir, nodeId);
const chart: Arrange = ({ db }) => {
  const nodes = [{ nodeId, contactUrl: "https://box.test", standing: "sell-only" as const }];
  return writeNodeMembership(db, signedMembershipDoc(2, { nodes }));
};
const elsewhere = { [UNKNOWN]: page([ELSEWHERE]), [VERSION]: REPLACED, [FULL]: REPLACED };
const silent = { [UNKNOWN]: NOTHING, [VERSION]: STOPPED, [FULL]: STOPPED };
const alone = { [UNKNOWN]: NOTHING, [VERSION]: RECOVER, [FULL]: RECOVER };

it("lists every handover cause", () => {
  expect(Object.keys(handovers)).toContain(WAITING);
  expect(Object.keys(handovers).length).toBeGreaterThan(1);
});

it.each<[string, Arrange, Record<string, object>, ("production" | "preproduction")?]>([
  ["a main box alone", all(), alone],
  ["a practice box", all(), silent, "preproduction"],
  [
    "a main box with a spare",
    paired,
    {
      [UNKNOWN]: page([], ...SWITCH),
      [FULL]: page([UNUSABLE], ...SWITCH),
      "migrations.incomplete": page(["The restaurant's data is still on this box."], ...SWITCH),
      "go_live.swap_unfinished": NOTHING,
    },
  ],
  ["a main box whose invitation nobody used", link("streams", "pending"), alone],
  ["a spare that became the main box", link("serves", "copied"), alone],
  [
    "the spare",
    all(spare, link("serves", "copied")),
    {
      [UNKNOWN]: IS_SPARE,
      [VERSION]: page([SPARE, UNUSABLE]),
      "node.emergency_copy_unactivated": page([COPY, UNUSABLE]),
      "provisioning.database_holder_stalled": page([STUCK]),
      ...handovers,
    },
  ],
  ["a spare taking over", all(spare, move(other, nodeId)), { ...silent, ...handovers }],
  ["a box with a replacement mark", all(paired, mark("replaced.json")), elsewhere],
  ["a box with a handover mark", all(paired, handedOver), elsewhere],
  ["a box with a restriction", all(paired, superseded), elsewhere],
  ["a main box made secondary", all(paired, role("primary", "secondary")), elsewhere],
  ["a box its chart shuts out", all(paired, chart), elsewhere],
  [
    "a box whose move to another box is open",
    all(paired, handedOver, superseded, move(nodeId, other)),
    silent,
  ],
  [
    "a box that stopped selling and has not given up filing",
    all(paired, superseded, move(nodeId, other, "source_stepped_down")),
    silent,
  ],
  [
    "a box that gave up filing to another box",
    all(paired, handedOver, superseded, move(nodeId, other, "filing_relinquished")),
    elsewhere,
  ],
  ["a box being reset", all(paired, mark("reset-request.json")), silent],
  ["a box joining another", all(mark("pending-adoption.json")), silent],
  [
    "a box without a recorded role",
    inNode((tx) => tx.delete(box)),
    { "node.state_missing": page([], ...IF_SPARE), [VERSION]: BOTH },
  ],
])("%s: the lines and the ways out", async (_, arrange, pages, stamp = "production") => {
  const roots = await failedBox(stamp, true, arrange);
  const drawn: Record<string, object> = {};
  for (const code of Object.keys(pages)) drawn[code] = await failedPage(roots, code);
  expect(drawn).toEqual(pages);
});

it.each([
  ["that was never set up", null, STOPPED],
  ["that lost its settings", "production" as const, BOTH],
])("a box %s", async (_, stamp, expected) => {
  const roots = await failedBox(stamp, false);
  await writeFile(join(roots.stateDir, "trading.env"), "");
  expect(await failedPage(roots, FULL)).toEqual(expected);
});

it("shows both ways on a full disk when node.db cannot be opened", async () => {
  const roots = await failedBox("production", true, spare);
  await writeFile(join(roots.venueDir, "node.db"), "x".repeat(4096));
  await writeRecoveryState(roots.stateDir, FRESH);
  const deps = entryDeps(roots);
  const full = Object.assign(new Error("no space left"), { code: "ENOSPC" });
  await runEntry({
    ...deps,
    statfs: async () => ({ bavail: 0, frsize: 1 }),
    writeRecoveryState: () => Promise.reject(full),
  });
  expect(await shown(deps.serveRecovery.mock.calls[0]?.[0])).toEqual(BOTH);
});

it.each(["supervised", "direct"])("a start refused on the spare says so (%s)", async (mode) => {
  const roots = await failedBox("production", true, spare);
  await writeRecoveryState(roots.stateDir, FRESH);
  const record = join(roots.stateDir, "flows/setup/record.json");
  await mkdir(dirname(record), { recursive: true });
  await writeFile(record, "{}");
  const attempt = { attemptId: randomUUID(), frozenDigest: "a".repeat(64) };
  await writeStartAgainMarker(roots, await startAgainMarkerFor(roots, attempt));
  await writeFile(record, '{"changed":"after the marker"}');
  const deps = entryDeps(roots);
  if (mode === "supervised") await runEntry(deps);
  else
    await startServerOrFirstSetupResolution(
      {
        ...deps.baseEnv,
        WAITRON_STATE_DIR: roots.stateDir,
        WAITRON_VENUE_DIR: roots.venueDir,
      },
      {},
      {
        startServer: deps.startServer,
        requestRestart: deps.exit,
        serveResolution: async (app) => {
          await deps.serveRecovery(app);
          return { close: async () => {} };
        },
      },
    );
  expect(await shown(deps.serveRecovery.mock.calls[0]?.[0])).toEqual(IS_SPARE);
});
