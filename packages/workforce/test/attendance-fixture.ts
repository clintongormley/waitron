import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { attendanceMailRows } from "./fixtures.js";
import { beforeEach } from "vitest";
import { CORE_MIGRATIONS, newId, type Transaction, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";

import { jobOrigin } from "@waitron/shared";
import * as api from "../src/index.js";
import { readAttendanceRevision } from "../src/attendance-responses.js";
import {
  insertDraftShift,
  insertRosterVersion,
  seedEmployment,
  seedFixtureVenue,
} from "./fixtures.js";
import { sql } from "drizzle-orm";

export function attendanceFixture() {
  const suite = useVenueDb({
    migrations: [CORE_MIGRATIONS, api.WORKFORCE_MIGRATIONS],
  });
  const backend = new api.WorkforceBackend();
  const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
  let personId: string, other: string, manager: string, nodeId: string, attendanceDayId: string;
  beforeEach(async () => {
    await seedTaxpayer(suite.db);
    await seedFixtureVenue(suite.db);
    nodeId = await seedNode(suite.db);
    const rows = await seedPersons(suite.db, [
      { displayName: "Worker", pinHash: "scrypt$00$00", role: "staff" },
      { displayName: "Other", pinHash: "scrypt$00$00", role: "staff" },
      { displayName: "Manager", pinHash: "scrypt$00$00", role: "manager" },
    ]);
    [personId, other, manager] = rows.map((r) => r.id) as [string, string, string];
    await seedEmployment(suite.db, { personId });
    await run((tx) => api.enqueueAttendanceDay(tx, day()));
    attendanceDayId = (
      await suite.db.select({ id: api.attendanceDays.id }).from(api.attendanceDays)
    )[0]!.id;
  });
  const day = (): api.AttendanceDay => ({
    businessDay: "2026-01-05",
    startAt: "2026-01-05T04:00:00.000Z",
    endAt: "2026-01-06T04:00:00.000Z",
  });
  const event = (at: string) => ({
    nodeId,
    personId,
    at,
    offsetMinutes: 0,
    origin: jobOrigin("dashboard"),
  });
  const fact = (at = "2026-01-05T16:40:00.000Z", key = "last"): api.AttendanceFact => ({
    source: "order",
    key,
    personId,
    kind: "order",
    at,
    offsetMinutes: 0,
  });
  /** One till record's first and latest use, as the staff-activity reader names them. */
  const tillUse = (at: string, row = "r1", latest = at) => [
    fact(at, `staff:${row}:first:${at}`),
    fact(latest, `staff:${row}:latest:${latest}`),
  ];
  const plan = (id: string, startsAt: string, endsAt: string): api.PlannedAttendanceShift => ({
    id,
    personId,
    startsAt,
    endsAt,
    rosterVersionId: "published",
  });
  /** A shift on a published rota, as end-of-day plans it; one per test, as the week is published once. */
  const rotaShift = async (startsAt: string, endsAt: string) => {
    const roster = await insertRosterVersion(suite.db, {});
    await suite.db.run(
      sql`update roster_versions set status = 'published', published_at = '2026-01-01T00:00:00Z' where id = ${roster}`,
    );
    const id = await insertDraftShift(suite.db, {
      personId,
      startsAt,
      endsAt,
      rosterVersionId: roster,
    });
    return plan(id, startsAt, endsAt);
  };
  const input = (patch: Partial<api.AttendanceDayInput> = {}): api.AttendanceDayInput => ({
    day: day(),
    nodeId,
    facts: [fact()],
    planned: [],
    now: new Date("2026-01-06T04:00:00.000Z"),
    ...patch,
  });
  const processor = (
    api as typeof api & {
      processAttendanceDay: (
        tx: Transaction,
        input: api.AttendanceDayInput,
      ) => Promise<api.AttendanceDayResult>;
    }
  ).processAttendanceDay;
  const process = (patch: Partial<api.AttendanceDayInput> = {}) =>
    run((tx) => processor(tx, input(patch)));
  const entries = () => suite.db.select().from(api.timeEntries).orderBy(api.timeEntries.sequenceNo);
  const questions = () => run((tx) => api.listPendingAttendanceQuestions(tx, personId));
  const state = async () => ({
    entries: await entries(),
    questions: await suite.db.select().from(api.attendanceQuestions),
    mail: await attendanceMailRows(suite.db),
    work: await suite.db.select().from(api.attendanceDays),
    answers: await suite.db.select().from(api.attendanceAnswers),
  });
  const notWorking = async (
    questionId: string,
    requester = personId,
    commandId = newId(),
    now = new Date("2026-01-06T09:00:00.000Z"),
  ) => {
    const value = {
      action: "not-working" as const,
      questionId,
      commandId,
      expectedRevision: await run((tx) => readAttendanceRevision(tx, personId)),
    };
    const send = (command = value) =>
      run((tx) =>
        api.executeAttendanceCommand(tx, {
          nodeId,
          requestedByPersonId: requester,
          authorizedByPersonId: requester,
          origin: jobOrigin("dashboard"),
          command,
          now,
        }),
      );
    return { value, send };
  };
  const answerNotWorking = async (questionId: string) => (await notWorking(questionId)).send();
  const open = async (at = "2026-01-05T09:00:00Z") => {
    await run((tx) => backend.clockIn(tx, event(at)));
    return (await entries()).at(-1)!.id;
  };
  /** The clock refuses a second clock-in while one is open, so this writes the record directly. */
  const clockInAgain = (at: string) =>
    run((tx) =>
      api.appendToChain(
        tx,
        { nodeId },
        {
          personId,
          entryKind: "in",
          eventAt: new Date(at).toISOString(),
          eventOffsetMinutes: 0,
          recordedByPersonId: personId,
          origin: event(at).origin,
          extension: {
            authorKind: "worker",
            direction: null,
            missingEntryKind: null,
            respondsToEntryId: null,
            payPeriodClosureId: null,
          },
        },
      ),
    );
  return {
    suite,
    backend,
    run,
    event,
    fact,
    tillUse,
    plan,
    rotaShift,
    input,
    process,
    processor,
    entries,
    questions,
    state,
    open,
    clockInAgain,
    notWorking,
    answerNotWorking,
    day,
    get dayId() {
      return attendanceDayId;
    },
    get personId() {
      return personId;
    },
    get other() {
      return other;
    },
    get manager() {
      return manager;
    },
    get nodeId() {
      return nodeId;
    },
  };
}
