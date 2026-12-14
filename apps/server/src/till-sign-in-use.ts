import { readVenueClock, type Transaction } from "@waitron/db";
import { tillSessions } from "@waitron/identity";
import { profileAllows } from "@waitron/layouts";
import { staffActivity } from "@waitron/workforce";
import { signInClockAction } from "@waitron/workforce/attendance-contract";
import { addDay, businessDayAt } from "@waitron/shared";
import { and, between, eq, gte, lte } from "drizzle-orm";
import type { AttendanceRecorder } from "./attendance-capture.js";
import type { DeviceBinding } from "./device-session.js";
import { readTillClockState } from "./till-clock-state.js";

interface SignedIn {
  sessionId: string;
  personId: string;
}

async function openedAt(tx: Transaction, sessionId: string): Promise<string> {
  const [stored] = await tx
    .select({ openedAt: tillSessions.openedAt })
    .from(tillSessions)
    .where(eq(tillSessions.id, sessionId));
  return stored!.openedAt;
}

function record(
  recorder: AttendanceRecorder,
  tx: Transaction,
  session: SignedIn,
  at: string,
): Promise<void> {
  return recorder(tx, {
    source: "session",
    key: session.sessionId,
    personId: session.personId,
    kind: "sign-in",
    at,
    offsetMinutes: 0,
    outcome: "qualified",
  });
}

/** Records a till session's sign-in as till use, at the session's stored opening time, unless a
 * recorded span already covers that time: a rota published since could otherwise file the same
 * instant again under another shift. A span is filed under the business day its times fall on, or
 * under its shift's start day, so looking at the sign-in's business day and the days either side
 * misses only a span of a shift that began before the previous business day. */
export async function recordSignIn(
  recorder: AttendanceRecorder,
  tx: Transaction,
  session: SignedIn,
): Promise<void> {
  const at = await openedAt(tx, session.sessionId);
  const second = new Date(Math.floor(Date.parse(at) / 1000) * 1000).toISOString();
  const day = businessDayAt(await readVenueClock(tx), new Date(second));
  const [covering] = await tx
    .select({ id: staffActivity.id })
    .from(staffActivity)
    .where(
      and(
        between(staffActivity.businessDay, addDay(day, -1), addDay(day, 1)),
        eq(staffActivity.personId, session.personId),
        lte(staffActivity.firstAt, second),
        gte(staffActivity.lastAt, second),
      ),
    )
    .limit(1);
  if (covering === undefined) await record(recorder, tx, session, at);
}

/** A PIN login's sign-in counts as till use unless the till will ask the person to clock in: the
 * person's answer there decides it (`POST /api/session/till-use`). Answers whether it held the
 * record back. */
export async function recordLoginSignIn(
  recorder: AttendanceRecorder,
  tx: Transaction,
  device: DeviceBinding,
  session: SignedIn,
): Promise<boolean> {
  const at = await openedAt(tx, session.sessionId);
  if (profileAllows(device, "clock-in")) {
    const { state } = await readTillClockState(tx, session, new Date(at));
    if (signInClockAction(state) === "in") return true;
  }
  await record(recorder, tx, session, at);
  return false;
}
