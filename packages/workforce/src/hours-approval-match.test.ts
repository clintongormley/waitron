import { sql } from "drizzle-orm";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { beforeEach, expect, it } from "vitest";
import { CORE_MIGRATIONS, newId, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { jobOrigin } from "@waitron/shared";
import { insertDraftShift, insertRosterVersion, seedFixtureVenue } from "../test/fixtures.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { WorkforceBackend } from "./clocking.js";
import { readAttendanceRevision } from "./attendance-responses.js";
import { readRecordedEntries } from "./record-reads.js";
import { readAttendanceManagerQueue } from "./attendance-approval-queue.js";
import { readAttendanceDay } from "./attendance-reads.js";
import { executeAttendanceCommand } from "./index.js";
import type { AttendanceCommand, AttendanceCommandPayload } from "./attendance-contract.js";
import { currentItem, workerDate } from "./hours-ui/hours-approval-queue.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
const backend = new WorkforceBackend();
const origin = jobOrigin("dashboard");
const now = new Date("2026-01-07T08:00:00.000Z");
let asker: string, disputer: string, manager: string, nodeId: string;

beforeEach(async () => {
  await seedTaxpayer(suite.db);
  await seedFixtureVenue(suite.db);
  nodeId = await seedNode(suite.db);
  const rows = await seedPersons(suite.db, [
    { displayName: "Asker", pinHash: "scrypt$00$00", role: "staff" },
    { displayName: "Disputer", pinHash: "scrypt$00$00", role: "staff" },
    { displayName: "Manager", pinHash: "scrypt$00$00", role: "manager" },
  ]);
  [asker, disputer, manager] = rows.map((row) => row.id) as [string, string, string];
});

async function shift(personId: string) {
  const input = { nodeId, personId, offsetMinutes: 0, origin };
  await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T09:00:00Z" }));
  await run((tx) => backend.clockOut(tx, { ...input, at: "2026-01-05T17:00:00Z" }));
  const entries = await readRecordedEntries(suite.db, { personId });
  return entries.find((entry) => entry.entryKind === "out")!.entryId;
}
async function send(payload: AttendanceCommandPayload, subject: string, requester: string) {
  const command: AttendanceCommand = {
    ...payload,
    commandId: newId(),
    expectedRevision: await run((tx) => readAttendanceRevision(tx, subject)),
  };
  await run((tx) =>
    executeAttendanceCommand(tx, {
      nodeId,
      requestedByPersonId: requester,
      authorizedByPersonId: requester,
      origin,
      command,
      now,
    }),
  );
  return command.commandId;
}

it("matches every request the queue read lists against its own day read", async () => {
  const askedOut = await shift(asker);
  await send(
    {
      action: "request",
      questionId: null,
      reason: "Stayed to close",
      changes: [{ target: { entryId: askedOut }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 }],
    },
    asker,
    asker,
  );
  const disputedOut = await shift(disputer);
  const proposal = await send(
    {
      action: "propose",
      personId: disputer,
      date: "2026-01-05",
      reason: "Left early",
      changes: [
        { target: { entryId: disputedOut }, at: "2026-01-05T16:00:00Z", offsetMinutes: 0 },
        { target: { missingKind: "break_start" }, at: "2026-01-05T12:00:00Z", offsetMinutes: 0 },
        { target: { missingKind: "break_end" }, at: "2026-01-05T12:30:00Z", offsetMinutes: 0 },
      ],
    },
    disputer,
    manager,
  );
  await send(
    { action: "disagree", itemId: proposal, reason: "I left at the recorded time" },
    disputer,
    disputer,
  );

  const paidBreakPolicy = { thresholdMinutes: 360, allowanceMinutes: 15, splitGapMinutes: 60 };
  const queue = await run((tx) => readAttendanceManagerQueue(tx, { paidBreakPolicy }));
  expect(queue.items.map(({ personId, status }) => ({ personId, status }))).toEqual(
    expect.arrayContaining([
      { personId: asker, status: "waiting-manager" },
      { personId: disputer, status: "disputed" },
    ]),
  );
  expect(queue.items).toHaveLength(2);
  for (const item of queue.items) {
    const day = await run((tx) =>
      readAttendanceDay(tx, { personId: item.personId, date: workerDate(item) }, paidBreakPolicy),
    );
    expect(currentItem(day, item), `${item.status} request ${item.id}`).toEqual(
      day.items.find(({ id }) => id === item.id),
    );
    expect(currentItem(day, item)).toBeDefined();
    if (item.status === "disputed")
      expect(item.comparison).toMatchObject({
        requested: { minutes: [405] },
        clocked: { minutes: [480] },
        worker: { minutes: [480] },
      });
  }
  const rosterVersionId = await insertRosterVersion(suite.db, {});
  await insertDraftShift(suite.db, {
    personId: asker,
    rosterVersionId,
    startsAt: "2026-01-05T09:00:00Z",
    endsAt: "2026-01-05T15:00:00Z",
    startsOffsetMinutes: 0,
    endsOffsetMinutes: 0,
  });
  await suite.db.run(
    sql`update roster_versions set status='published', published_at='2026-01-01T00:00:00Z' where id=${rosterVersionId}`,
  );
  const changed = await run((tx) =>
    readAttendanceDay(tx, { personId: asker, date: "2026-01-05" }, paidBreakPolicy),
  );
  expect(
    currentItem(
      changed,
      queue.items.find((i) => i.personId === asker)!,
    ),
  ).toBeUndefined();
});
