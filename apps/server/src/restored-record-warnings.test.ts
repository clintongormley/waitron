import { stagedHourRestore } from "./testing/staged-hour-restore.js";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { recordSale } from "@waitron/core";
import { withTransaction } from "@waitron/db";
import type { SeriesId } from "@waitron/shared";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { TAXPAYER_A } from "@waitron/fiscal-verifactu/test/fixtures.js";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import { saleInput, steadyClock } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import type { WaitronModule } from "@waitron/module";
import { ALL_MODULES } from "./modules.js";
import { warnAboutRestoredRecords } from "./restored-record-warnings.js";

vi.mock("./clock-service-reading.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./clock-service-reading.js")>()),
  timeServiceReader: () => async () => false,
}));

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const PROTECTION = "verifactu_records_append_only_update";
const DROP_PROTECTION = `drop trigger ${PROTECTION};`;
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function sellThree() {
  const { nodeId } = TAXPAYER_A;
  const instant = new Date("2026-10-16T12:00:00Z");
  const clock = { ...steadyClock, now: () => ({ ...steadyClock.now(), instant }) };
  const backend = new VerifactuBackend({
    deploymentEnvironment: "preproduction",
    environment: "preproduction",
    clock,
    db: suite.db,
  });
  const [series] = suite.db.all<{ id: SeriesId }>(
    sql`select id from invoice_series where node_id = ${nodeId} and purpose = 'standard' and retired_at is null`,
  );
  for (let sale = 0; sale < 3; sale++)
    await withTransaction(suite.db, (tx) =>
      recordSale(tx, backend, saleInput({ nodeId, seriesId: series!.id, clock })),
    );
}

/** A recovery staged from a backup of three sales, its copy changed by `damage`. */
async function recoveryOf(damage: string) {
  const archive = suite.db.archiveTo.bind(suite.db);
  vi.spyOn(suite.db, "archiveTo").mockImplementationOnce(async (path) => {
    await sellThree();
    await archive(path);
    const copy = new DatabaseSync(path);
    copy.exec(damage);
    copy.close();
  });
  const staged = await stagedHourRestore(suite, "archive", "restored-records");
  cleanups.push(staged.cleanup);
  const read = <T>(statement: string): T[] => {
    const db = new DatabaseSync(join(staged.venueDir, "venue.db"), { readOnly: true });
    try {
      return db.prepare(statement).all() as T[];
    } finally {
      db.close();
    }
  };
  const alerts = () =>
    read<{ code: string }>("select code from incidents order by code").map((row) => row.code);
  const protections = () =>
    read(`select name from sqlite_master where type = 'trigger' and name = '${PROTECTION}'`).length;
  const lines: { event: string; params: unknown; alerts: string[] }[] = [];
  const run = () =>
    staged.run((_level, event, params) => {
      if (/^(append_only\.|restore\.record)/.test(event))
        lines.push({ event, params, alerts: alerts() });
    });
  return { run, dieAt: staged.run, alerts, protections, lines };
}

it("stores no alert for an unchanged backup", async () => {
  const recovery = await recoveryOf("");
  expect(await recovery.run()).toBe(true);
  expect(recovery.alerts()).toEqual([]);
  expect(recovery.lines).toEqual([
    { event: "restore.records_checked", params: { ok: true }, alerts: [] },
  ]);
});

it("stores both alerts, each after its log line, when an earlier attempt had already repaired the copy", async () => {
  const recovery = await recoveryOf(
    `${DROP_PROTECTION} update verifactu_records set importe_total = '99.99' where secuencia = 2;`,
  );
  const died = recovery.dieAt((_level, event) => {
    if (event === "restore.migrated") throw new Error("died after the repair");
  });
  await expect(died).rejects.toThrow("died after the repair");
  expect(recovery.protections()).toBe(1);

  expect(await recovery.run()).toBe(true);
  expect(recovery.alerts()).toEqual([
    "append_only.triggers_restored",
    "chain.restored_records_faulty",
  ]);
  expect(recovery.protections()).toBe(1);
  expect(recovery.lines).toEqual([
    { event: "append_only.triggers_restored", params: { triggers: [PROTECTION] }, alerts: [] },
    {
      event: "restore.records_checked",
      params: { ok: false, module: "fiscal-verifactu" },
      alerts: ["append_only.triggers_restored"],
    },
  ]);
});

it("finishes the recovery when the invoice check throws", async () => {
  const recovery = await recoveryOf(DROP_PROTECTION);
  const fiscal = ALL_MODULES.find((module) => module.name === "fiscal-verifactu")!;
  vi.spyOn(fiscal.handover!, "checkCopy").mockRejectedValueOnce(new Error("unreadable"));
  expect(await recovery.run()).toBe(true);
  expect(recovery.alerts()).toEqual(["append_only.triggers_restored"]);
  expect(recovery.lines.map(({ event, params }) => ({ event, params }))).toEqual([
    { event: "append_only.triggers_restored", params: { triggers: [PROTECTION] } },
    {
      event: "restore.record_check_failed",
      params: { check: "invoices", errorCode: "handover.copy_check_failed" },
    },
  ]);
});

it("still checks the invoices when the protection's alert cannot be stored", async () => {
  const recovery = await recoveryOf(
    `${DROP_PROTECTION} update verifactu_records set importe_total = '99.99' where secuencia = 2;
     create trigger refuse_alert before insert on incidents when new.code like 'append_only.%'
     begin select raise(abort, 'refused'); end;`,
  );
  expect(await recovery.run()).toBe(true);
  expect(recovery.alerts()).toEqual(["chain.restored_records_faulty"]);
  expect(recovery.lines.map((line) => line.event)).toEqual([
    "append_only.triggers_restored",
    "restore.record_check_failed",
    "restore.records_checked",
  ]);
});

it("gives other work a turn while it compares", async () => {
  const venueDir = await mkdtemp(join(tmpdir(), "restored-records-"));
  cleanups.push(() => rm(venueDir, { recursive: true, force: true }));
  new DatabaseSync(join(venueDir, "venue.db")).close();
  let turns = 0;
  let turnsBeforeTheEnd: number | undefined;
  let read = 0;
  const checkCopy: NonNullable<NonNullable<WaitronModule["handover"]>["checkCopy"]> = async (
    query,
  ) => {
    setImmediate(() => turns++);
    const rows = query.rows(
      "with recursive n(i) as (select 1 union all select i + 1 from n where i < 501) select i from n",
    );
    for await (const row of rows) read = Number(row["i"]);
    turnsBeforeTheEnd = turns;
    return "ok";
  };
  const log = vi.fn();
  const modules = [{ name: "made-up", handover: { checkCopy } } as unknown as WaitronModule];
  await warnAboutRestoredRecords(suite.db, venueDir, [], { modules, log });
  expect({ read, turnsBeforeTheEnd }).toEqual({ read: 501, turnsBeforeTheEnd: 1 });
  expect(log.mock.calls).toEqual([["info", "restore.records_checked", { ok: true }]]);
});
