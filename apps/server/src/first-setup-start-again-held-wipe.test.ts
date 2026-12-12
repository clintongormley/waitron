import {
  holdingsRead,
  withoutSignIn,
  missingHeldDatabase,
  startAgainMissing,
  stageFreshRestore,
  hourAfterWipe,
  seedResolutionRecord,
  exists,
  venueDb,
  type Held,
} from "../test/start-again-held-fixture.js";
import {
  diskSnapshot,
  expectStartAgainDeleted,
  expectStartAgainRefused,
  noConfirmations,
} from "../test/start-again-deleted.js";
import { heldSetup } from "../test/held-setup-database.js";
import { Socket } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { access, rmdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  assertStartAgainAllowedOnDisk,
  finishStartAgainDeletion,
  firstSetupFrozenDigest,
  startAgainMarkerFor,
  writeStartAgainMarker,
  readStartAgainMarker,
} from "@waitron/provisioning";
import { createFirstSetupResolutionActions } from "./first-setup-resolution.js";
import { mountFirstSetupResolutionApi } from "./setup-first-fiscal-api.js";

import { foreignHotJournal } from "../test/foreign-journal.js";
import { runStagedRestore } from "./restore-request.js";

it("a held setup past publication with a master_keys row is offered Start again, which deletes the row with its database", async () => {
  const f = await heldSetup();
  const venueFile = join(f.roots.venueDir, "venue.db");
  const read = new DatabaseSync(venueFile, { readOnly: true });
  try {
    expect(read.prepare("select count(*) as n from master_keys").get()).toEqual({ n: 1 });
  } finally {
    read.close();
  }
  const { ids, actions } = await withoutSignIn(f);
  await expect(actions.startAgainSummary(ids)).resolves.toEqual({ reached: "fiscal-finished" });
  await expect(actions.startAgainFirstSetup(ids)).resolves.toBeUndefined();
  await expect(access(venueFile)).rejects.toMatchObject({ code: "ENOENT" });
});

it("a held setup database: the summary answers and Start again deletes it with no password", async () => {
  const f = await heldSetup();
  const { ids, actions } = await withoutSignIn(f);
  await expect(actions.startAgainSummary(ids)).resolves.toEqual({ reached: "fiscal-finished" });
  await expect(actions.startAgainFirstSetup(ids)).resolves.toBeUndefined();
  await expectStartAgainDeleted(f.roots);
  await noConfirmations(f);
});

it("a held setup database, when the box knows no modules, refuses the summary and Start again setup.not_ready before reading what it holds, and nothing changes", async () => {
  const f = await heldSetup();
  const host = { ...f.host, modules: undefined } as unknown as Held["host"];
  const { ids, actions } = await withoutSignIn(f, host);
  holdingsRead.calls = 0;
  await expectStartAgainRefused(f, () => actions.startAgainSummary(ids).then(() => {}), {
    code: "setup.not_ready",
  });
  await expectStartAgainRefused(f, () => actions.startAgainFirstSetup(ids), {
    code: "setup.not_ready",
  });
  expect(holdingsRead.calls).toBe(0);
});

it("a committed setup with saved trading settings and an empty write-ahead log can start again after losing its database", async () => {
  const f = await missingHeldDatabase({ tradingSettings: true });
  await writeFile(`${venueDb(f)}-wal`, "");
  await startAgainMissing(f);
  await expectStartAgainDeleted(f.roots);
  await expect(access(join(f.roots.stateDir, "trading.env"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("a held setup with its database, trading settings and a nonempty write-ahead log can still start again", async () => {
  const f = await heldSetup({ tradingSettings: true, crash: { walBytes: 8000 } });
  const { ids, actions } = await withoutSignIn(f);
  await expect(actions.startAgainSummary(ids)).resolves.toEqual({ reached: "fiscal-finished" });
  await expect(actions.startAgainFirstSetup(ids)).resolves.toBeUndefined();
  await expectStartAgainDeleted(f.roots);
});

it.each(["mismatched node", "remaining write-ahead log"] as const)(
  "a committed setup with a missing database and %s refuses Start again and keeps its files",
  async (leftover) => {
    const f =
      leftover === "mismatched node"
        ? await missingHeldDatabase({ tradingSettings: true })
        : await heldSetup({ tradingSettings: true, crash: { walBytes: 8000, invoices: 1 } });
    if (leftover === "mismatched node")
      await writeFile(
        join(f.roots.stateDir, "trading.env"),
        "WAITRON_NODE_ID=11111111-1111-4111-8111-111111111111\n",
      );
    else await unlink(venueDb(f));
    const { ids, actions } = await withoutSignIn(f);
    const refusal = {
      code: "setup.not_ready",
      params: { cause: "unexpected" },
      reason: expect.stringContaining(
        leftover === "mismatched node" ? "state/trading.env" : "venue.db-wal",
      ),
    };
    await expectStartAgainRefused(
      f,
      async () => {
        await actions.startAgainSummary(ids);
      },
      refusal,
    );
    await expectStartAgainRefused(
      f,
      () =>
        actions.startAgainFirstSetup({
          ...ids,
          confirmMissingDatabase: {
            nothingFiledOrSold: true,
            shown: { reached: "fiscal-finished" },
          },
        }),
      refusal,
    );
  },
);

it("with the setup database missing and a hot journal left where it was, Start again's wipe leaves no journal", async () => {
  const f = await missingHeldDatabase();
  const journal = join(f.roots.venueDir, "venue.db-journal");
  foreignHotJournal(journal, "rolls-back");
  await startAgainMissing(f);
  await expect(access(journal)).rejects.toMatchObject({ code: "ENOENT" });
});

it("with the setup database missing and no journal, Start again's wipe deletes the setup", async () => {
  await startAgainMissing(await missingHeldDatabase());
});

it("a held setup database, wiped, then the fresh-box restore writes into the usual folders", async () => {
  const f = await heldSetup();
  expect(await exists(await seedResolutionRecord(f))).toBe(true);
  const { ids, actions } = await withoutSignIn(f);
  await actions.startAgainFirstSetup(ids);
  await stageFreshRestore(f, { ...f.archive, outcome: await hourAfterWipe(f) });
  await expect(runStagedRestore(f.archive.restore)).resolves.toBe(true);
  expect(await exists(join(f.roots.venueDir, "venue.db"))).toBe(true);
  expect(await exists(join(f.roots.stateDir, "trading.env"))).toBe(true);
  for (const dir of [f.roots.venueDir, f.roots.stateDir])
    expect(await exists(join(dir, "first-setup-resolutions"))).toBe(false);
}, 180_000);

it("control: the same fresh-box restore beside a held setup database that was not wiped is refused, and places nothing", async () => {
  const f = await heldSetup();
  await stageFreshRestore(f);
  const venue = (await diskSnapshot(f.roots)).venue;
  await expect(runStagedRestore(f.archive.restore)).rejects.toMatchObject({
    code: expect.stringMatching(/^setup\.attempt_(conflict|uncertain)$/),
  });
  expect((await diskSnapshot(f.roots)).venue).toEqual(venue);
  expect(await exists(join(f.roots.stateDir, "trading.env"))).toBe(false);
}, 180_000);

it("a missing setup database, wiped, then the fresh-box restore writes into the usual folders", async () => {
  const f = await missingHeldDatabase();
  expect(await exists(await seedResolutionRecord(f))).toBe(true);
  await startAgainMissing(f);
  await stageFreshRestore(f, { ...f.archive, outcome: await hourAfterWipe(f) });
  await expect(runStagedRestore(f.archive.restore)).resolves.toBe(true);
  expect(await exists(join(f.roots.venueDir, "venue.db"))).toBe(true);
  expect(await exists(join(f.roots.stateDir, "trading.env"))).toBe(true);
  for (const dir of [f.roots.venueDir, f.roots.stateDir])
    expect(await exists(join(dir, "first-setup-resolutions"))).toBe(false);
}, 180_000);

it("control: the same fresh-box restore beside a missing setup database that was not wiped is refused, and places nothing", async () => {
  const f = await missingHeldDatabase();
  await stageFreshRestore(f);
  const venue = (await diskSnapshot(f.roots)).venue;
  await expect(runStagedRestore(f.archive.restore)).rejects.toMatchObject({
    code: expect.stringMatching(/^setup\.attempt_(conflict|uncertain)$/),
  });
  expect((await diskSnapshot(f.roots)).venue).toEqual(venue);
  expect(await exists(join(f.roots.stateDir, "trading.env"))).toBe(false);
}, 180_000);

it("a power cut during a held wipe: the next start finishes the deletion", async () => {
  const f = await heldSetup();
  const { ids } = await withoutSignIn(f);
  let removed = 0;
  const actions = createFirstSetupResolutionActions({
    ...f.roots,
    host: f.host,
    remove: async (path, kind) => {
      if (removed++ === 1) throw new Error("power cut");
      await (kind === "file" ? unlink(path) : rmdir(path));
    },
  });
  await expect(actions.startAgainFirstSetup(ids)).rejects.toMatchObject({
    code: "setup.start_again_incomplete",
  });
  expect(removed).toBe(2);
  expect(await readStartAgainMarker(f.roots.venueDir)).not.toBeNull();
  await finishStartAgainDeletion(f.roots);
  await expectStartAgainDeleted(f.roots);
});

it("a deletion already marked: Start again answers setup.start_again_incomplete and the route asks for a restart", async () => {
  const f = await heldSetup();
  const state = (await f.host.store.read())!;
  await writeStartAgainMarker(
    f.roots,
    await startAgainMarkerFor(
      await assertStartAgainAllowedOnDisk(f.roots, { held: true, nodeId: state.frozen.nodeId }),
      { attemptId: state.frozen.attemptId, frozenDigest: firstSetupFrozenDigest(state) },
      { held: true },
    ),
  );
  const { ids, actions } = await withoutSignIn(f);
  const requestRestart = vi.fn();
  const app = new Hono();
  mountFirstSetupResolutionApi(app, f.host, () => {}, {
    startAgain: actions.startAgainFirstSetup,
    requestRestart,
  });
  const socket = new TLSSocket(new Socket());
  try {
    const response = await app.request(
      "https://box.test/setup-api/first-setup/resolution/start-again",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids),
      },
      { incoming: { socket } },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "setup.start_again_incomplete" },
    });
  } finally {
    socket.destroy();
  }
  await vi.waitFor(() => expect(requestRestart).toHaveBeenCalledOnce());
});
