import type {
  BusinessDayClock,
  OutputLanguage,
  RecordExportAudience,
  RecordExportFormat,
} from "@waitron/shared";
import type { Period, TimeEntryRecord, WorkSession } from "./projection.js";
import type { ClockEntryKind, TimeRecord } from "./record-types.js";
import type { AttendanceDay } from "./attendance-types.js";
import type { PaidBreakPolicy } from "./ruleset.js";

import type { HolidayYear } from "./hours-year.js";
import type { HoursOwed } from "./hours-owed.js";

export interface HoursTotals {
  monthClose?: ManagerHours["monthClose"];
  today: string;
  people: {
    personId: string;
    name: string;
    workedMinutes: number;
    nightWorkedMinutes: number;
    publicHolidayWorkedMinutes: number;
    rotaMinutes: number;
    hasContract: boolean;
    contractMinutes: number;
    differenceMinutes: number | null;
    tips?: number;
    balance:
      | (Pick<HoursOwed, "totalMinutes" | "owed" | "makeUp"> & {
          payrollHolidayDays: number;
          payrollExtraMinutes: number;
          yearMinutes: number;
          pastLimit: boolean;
          holidays: Pick<HolidayYear, "year" | "by" | "left" | "earlier" | "unknown">;
        })
      | null;
  }[];
}

export interface AttendanceChange {
  target: { entryId: string } | { missingKind: ClockEntryKind };
  at: string;
  offsetMinutes: number;
}
export type AttendanceCommandPayload =
  | { action: "confirm"; questionId: string }
  | { action: "not-working"; questionId: string }
  | {
      action: "request";
      tipDepartment?: string | null;
      questionId: string | null;
      changes: AttendanceChange[];
      reason: string;
      date?: string;
    }
  | {
      action: "propose";
      personId: string;
      changes: AttendanceChange[];
      reason: string;
      date?: string;
      // A proposed clock-in has no entry id yet. Its start in milliseconds identifies it within this proposal.
      tipEdits?: TipEdit<string | number>[];
      replaces?: string;
      withdraw?: true;
    }
  | { action: "accept"; itemId: string }
  | { action: "decline"; itemId: string; reason?: string }
  | { action: "approve"; itemId: string; keepAsClocked?: true }
  | { action: "disagree"; itemId: string; reason: string };
export type AttendanceCommand = AttendanceCommandPayload & {
  commandId: string;
  expectedRevision: string;
};
export interface AttendanceCommandResult {
  commandId: string;
  entryIds: string[];
  replayed: boolean;
}
export interface AttendanceResponseReceipt {
  id: string;
  requestedByPersonId: string;
  authorizedByPersonId: string;
  personId: string;
  questionId: string | null;
  action: AttendanceCommandPayload["action"];
  input: AttendanceCommandPayload & {
    reviewedEntries?: string[];
    workerAgreed?: boolean;
    noHours?: boolean;
  };
  entryIds: string[];
  createdAt: string;
}
export interface ApprovalHours {
  times: FinishedAttendanceDay["times"];
  minutes: number[];
}
export function matchesClocked(clocked: ApprovalHours, worker?: ApprovalHours): boolean {
  return (
    worker?.times.length === clocked.times.length &&
    worker.times.every(
      ({ kind, at }, index) =>
        kind === clocked.times[index]!.kind && at === clocked.times[index]!.at,
    )
  );
}

export function canKeepHours({ times }: ApprovalHours): boolean {
  return !times.length || times.at(-1)?.kind === "out";
}

export interface CorrectionItem {
  decidedBy?: string;
  decidedTimes?: ApprovalHours["times"];
  comparison?: {
    clocked: ApprovalHours;
    requested: ApprovalHours;
    worker?: ApprovalHours;
    rota: RotaShift[];
  };
  proposedTips?: TipEdit["changes"][];
  tipDepartmentNames?: string[];
  tipDepartment?: string | null;
  id: string;
  requestEntryIds: string[];
  personId: string;
  direction: "worker_request" | "manager_proposal";
  status:
    | "waiting-manager"
    | "waiting-worker"
    | "approved"
    | "declined"
    | "disputed"
    | "kept"
    | "settled"
    | "withdrawn"
    | "overtaken";
  keptByPersonId?: string;
  keptByName?: string;
  requestedByName?: string;
  withdrawnAt?: string;
  workerAgreed?: boolean;
  noHours?: boolean;
  readyToApply: boolean;
  responseEntryIds: string[];
  changes: AttendanceChange[];
  reason: string;
  declineReason?: string;
  requestedByPersonId: string;
  date?: string;
  replaced?: boolean;
  workerVersion?: { itemId?: string; changes: AttendanceChange[] };
  selfApproved: boolean;
  history: TimeEntryRecord[];
}

export interface AttendancePrompt {
  id: string;
  questionId: string | null;
  itemId: string | null;
  personId: string;
  businessDay: string | null;
  day: AttendanceDay | null;
  kind: "automatic-out" | "missing-times" | "proposal";
  automaticEntryId: string | null;
  missingKinds: ClockEntryKind[];
  timeZone: string;
  history: TimeEntryRecord[];
  /** What a question about a till use outside clocked times, or an unclocked rota shift, is about. */
  subject?: AttendanceSubject;
}
export type AttendanceSubject =
  { kind: "till-use"; at: string; offsetMinutes: number } | ({ kind: "rota-shift" } & RotaShift);
export interface AttendanceInbox {
  personId: string;
  revision: string;
  prompts: AttendancePrompt[];
  items: CorrectionItem[];
  timeZone: string;
}
/**
 * Approval covers effective clock entries for shifts that started on this work date.
 * An approved day can still have a pending change in `AttendanceDayView.items` or `PersonHours.pending`.
 */
export interface DayApproval {
  status: "pending" | "approved";
  digest: string;
}
interface TipEdit<T = string> {
  entryId: T;
  changes: { at: number; departments: string[] }[];
}
export interface AttendanceDayView {
  tipDefaults?: (Pick<TipEdit, "changes"> & { start: number; end: number })[];
  tipChoices?: { start: number; end: number; departments: { id: string; name: string }[] }[];
  tipDepartments?: { id: string; name: string }[];
  beforeCutover?: { end: number; departments: { id: string; name: string }[] };
  tipShifts?: (TipEdit & { start: number; end: number })[];
  personId: string;
  date: string;
  timeZone: string;
  revision: string;
  record: TimeRecord;
  clockOutPreviewEntries?: TimeEntryRecord[];
  /** The clock-in of the first shift after this day's own, which no time of this day may reach. */
  nextClockIn?: { at: string; offsetMinutes: number };
  paidBreakPolicy?: PaidBreakPolicy;
  approval?: DayApproval;
  /** The person's published rota shifts on this day. */
  rotaShifts?: RotaShift[];
  items: CorrectionItem[];
}
export interface RotaShift {
  startsAt: string;
  startsOffsetMinutes: number;
  endsAt: string;
  endsOffsetMinutes: number;
}
export interface AttendanceDayApprovalTarget {
  openedDay?: true;
  personId: string;
  date: string;
  digest: string;
}
export interface FinishedAttendanceDay extends AttendanceDayApprovalTarget {
  reviewDifferenceMinutes?: number;
  reviewShifts?: import("./hours-differences.js").HoursComparison["shifts"];
  plannedMinutes?: number;
  workedMinutes?: number;
  breakMinutes?: number;
  times: { kind: ClockEntryKind; at: string; offsetMinutes: number; automatic: boolean }[];
}
export interface AttendanceManagerQueue {
  items: CorrectionItem[];
  finishedDays: FinishedAttendanceDay[];
}

export interface AttendanceLookups {
  viewer: { personId: string; canSelfApprove: boolean };
  people: { personId: string; displayName: string }[];
}

export type OwnAttendanceCommand = AttendanceCommand & {
  action: "request" | "confirm" | "not-working" | "accept" | "disagree";
};
export interface HoursSelection {
  kind: "week" | "month" | "pay-period";
  date?: string;
}
export interface HoursDay {
  comparison?: import("./hours-differences.js").HoursComparison;
  leave?: { kind: import("./absence-kinds.js").AbsenceKind; status: "approved" | "requested" };
  date: string;
  sessions: WorkSession[];
  approval?: DayApproval;
  workedMinutes: number;
}
export interface HoursOpenShift {
  start: TimeEntryRecord;
  breakStart: TimeEntryRecord | null;
  questionId?: string;
}
export interface HoursClosure {
  closureId: string;
  period: Period;
  clock: BusinessDayClock;
  scheduledCloseAt: string;
  closedAt: string;
  closureHash: string;
  frozenWorkedMinutes: number;
}
export interface PersonHours {
  personId: string;
  selection: HoursSelection;
  period: Period;
  businessDay: string;
  clock: BusinessDayClock;
  asOf: string;
  days: HoursDay[];
  workedMinutes: number;
  record: TimeRecord;
  openShifts: HoursOpenShift[];
  pending: {
    prompts: (AttendancePrompt & { workDate?: string })[];
    items: CorrectionItem[];
    automaticEntryIds: string[];
  };
  closures: HoursClosure[];
  /** The worker's read includes the exclusive end of the latest payroll closure. */
  payrollClosedBefore?: string | null;
}
export interface ManagerHours {
  selection: HoursSelection;
  period: Period;
  businessDay: string;
  asOf: string;
  people: { personId: string; displayName: string; hours: PersonHours }[];
  monthClose?: {
    graceDays: number;
    canEdit: boolean;
    scheduledCloseAt: string | null;
    closedAt: string | null;
    holidayCoverageComplete: boolean;
    timeZone: string;
  };
}

export interface AttendanceExportSelection {
  from: string;
  before: string;
  format: RecordExportFormat;
  audience: RecordExportAudience;
  locale: OutputLanguage;
}
export type ManagerAttendanceExportSelection = AttendanceExportSelection & { personId?: string };
export interface AttendanceExportOptions {
  available: boolean;
  canExportAll: boolean;
}

export type SignInClockAction = "in" | "break-end";

/** The clock prompt a till shows after a sign-in, or false for none. */
export function signInClockAction(clock: {
  state: "out" | "working" | "on_break";
  firstClockIn: boolean;
}): SignInClockAction | false {
  if (clock.state === "on_break") return "break-end";
  return clock.state === "out" && clock.firstClockIn ? "in" : false;
}
