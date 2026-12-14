import type { Transaction } from "@waitron/db";
import { tillSessions } from "@waitron/identity";
import { profileAllows } from "@waitron/layouts";
import { signInClockAction } from "@waitron/workforce/attendance-contract";
import { eq } from "drizzle-orm";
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

/** Records a till session's sign-in as till use, at the session's stored opening time. */
export async function recordSignIn(
  recorder: AttendanceRecorder,
  tx: Transaction,
  session: SignedIn,
): Promise<void> {
  await record(recorder, tx, session, await openedAt(tx, session.sessionId));
}

/** A PIN login's sign-in counts as till use unless the till will ask the person to clock in: the
 * person's answer there decides it (`POST /api/session/till-use`). */
export async function recordLoginSignIn(
  recorder: AttendanceRecorder,
  tx: Transaction,
  device: DeviceBinding,
  session: SignedIn,
): Promise<void> {
  const at = await openedAt(tx, session.sessionId);
  if (profileAllows(device, "clock-in")) {
    const { state } = await readTillClockState(tx, session, new Date(at));
    if (signInClockAction(state) === "in") return;
  }
  await record(recorder, tx, session, at);
}
