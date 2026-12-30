import type {
  AttendanceChange,
  AttendanceDayView,
  CorrectionItem,
} from "../attendance-contract.js";
import { dayEditorRows, effectiveClockEntries, originalEntry } from "../attendance-day-edit.js";
import { hoursText as t } from "./strings.js";
import { storedAttendanceTime } from "./time.js";

export interface ManagerDay {
  view: AttendanceDayView;
  item?: CorrectionItem;
  name: string;
}

const clockKinds = ["in", "break_start", "break_end", "out"] as const;
export type ClockKind = (typeof clockKinds)[number];
const key = (target: AttendanceChange["target"]) =>
  "entryId" in target ? target.entryId : target.missingKind;
const requested = ({ item }: ManagerDay) =>
  item?.direction === "worker_request" || item?.status === "waiting-worker"
    ? item.changes
    : (item?.workerVersion?.changes ?? []);

/** The day with the later times of its still-open shift, which its read supplies separately. */
export function dayWithOpenShiftTimes(day: AttendanceDayView): AttendanceDayView {
  const later = day.clockOutPreviewEntries ?? [];
  if (!later.length) return day;
  const effective = new Set(
    effectiveClockEntries([...day.record.entries.map(({ entry }) => entry), ...later]).map(
      ({ entryId }) => entryId,
    ),
  );
  const entries = later.map((entry) => ({
    entry,
    author:
      entry.extension?.authorKind === "automatic"
        ? { kind: "automatic" as const, personId: null }
        : {
            kind:
              entry.extension?.authorKind === "manager"
                ? ("manager" as const)
                : ("worker" as const),
            personId: entry.recordedByPersonId ?? day.personId,
          },
    effective: effective.has(entry.entryId),
    confirmed: true,
    confirmedByWorker: false,
    selfApproved: entry.extension?.selfApproved ?? false,
    corrected: false,
    disputed: entry.correctionStatus === "disputed",
    closedPeriodIds: [],
  }));
  return { ...day, record: { ...day.record, entries: [...day.record.entries, ...entries] } };
}

const managerViews = new WeakMap<AttendanceDayView, AttendanceDayView>();
/** The day the manager edits holds the open shift's later times, as the worker's window and the
 * whole-day request check do, so a request moving one keeps it. */
export function managerDayView({ view }: ManagerDay): AttendanceDayView {
  let merged = managerViews.get(view);
  if (!merged) managerViews.set(view, (merged = dayWithOpenShiftTimes(view)));
  return merged;
}

function recorded(view: AttendanceDayView, target: AttendanceChange["target"]) {
  return view.record.entries.find(({ entry }) => entry.entryId === key(target))?.entry;
}

export function recordedDate(
  view: AttendanceDayView,
  target: AttendanceChange["target"],
): string | undefined {
  const entry = recorded(view, target);
  return entry && storedAttendanceTime(entry.eventAt, entry.offsetMinutes).slice(0, 10);
}

export function clockKind(
  view: AttendanceDayView,
  change: AttendanceChange,
): ClockKind | undefined {
  if ("missingKind" in change.target) return change.target.missingKind;
  const previous = recorded(view, change.target);
  const byId = new Map(view.record.entries.map(({ entry }) => [entry.entryId, entry]));
  const root = previous && originalEntry(previous, byId);
  const kind = root?.extension?.missingEntryKind ?? root?.entryKind;
  return clockKinds.find((value) => value === kind);
}

export function managerDayRows(day: ManagerDay) {
  const view = managerDayView(day);
  const asked = requested(day);
  const requestedTargets = new Set(asked.map(({ target }) => key(target)));
  const recordedAt = (change: AttendanceChange) =>
    recorded(view, change.target)?.eventAt ?? change.at;
  const ordered = dayEditorRows(view, asked).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const boundary = (from: number) =>
    ordered
      .slice(from + 1)
      .map((change) => clockKind(view, change))
      .find((kind) => kind === "in" || kind === "out");
  const rows: { change: AttendanceChange; kind?: ClockKind; shift: number; optional?: true }[] = [];
  let shift = -1;
  let openOnWorkDate = false;
  let unfinished = false;
  const closeUnfinished = () => {
    if (unfinished)
      rows.push({
        change: { target: { missingKind: "out" }, at: "", offsetMinutes: 0 },
        kind: "out",
        shift,
        optional: true,
      });
    unfinished = false;
  };
  ordered.forEach((change, index) => {
    const kind = clockKind(view, change);
    if (kind === "in") {
      closeUnfinished();
      shift++;
      const startDate =
        recordedDate(view, change.target) ??
        storedAttendanceTime(change.at, change.offsetMinutes).slice(0, 10);
      unfinished =
        (!day.item || day.item.status === "waiting-worker") &&
        startDate === view.date &&
        boundary(index) !== "out";
      openOnWorkDate = (!!day.item && startDate === view.date) || unfinished;
    }
    const at = recordedAt(change);
    const shown =
      openOnWorkDate ||
      requestedTargets.has(key(change.target)) ||
      view.record.sessions.some(({ startedAt, endedAt }) => at >= startedAt && at <= endedAt);
    if (kind === "out") openOnWorkDate = false;
    const last = rows.at(-1);
    if (shown && kind === "out" && last?.kind === "break_start" && last.shift === shift)
      rows.push({
        change: { target: { missingKind: "break_end" }, at: "", offsetMinutes: 0 },
        kind: "break_end",
        shift,
        optional: true,
      });
    if (shown) rows.push({ change, kind, shift });
  });
  closeUnfinished();
  return rows;
}

export function managerDayEdits(day: ManagerDay, changes: AttendanceChange[]) {
  const view = managerDayView(day);
  const { item } = day;
  const required =
    item?.direction === "worker_request"
      ? item.changes
      : item?.workerVersion?.itemId
        ? item.workerVersion.changes
        : [];
  return changes.filter((change) => {
    const previous = recorded(view, change.target);
    return (
      !previous ||
      storedAttendanceTime(change.at, change.offsetMinutes) !==
        storedAttendanceTime(previous.eventAt, previous.offsetMinutes) ||
      required.some(({ target }) => key(target) === key(change.target))
    );
  });
}

export function dayOffsetSuffix(date: string, shiftDate: string): string {
  const days =
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${shiftDate}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(days) && days !== 0 ? ` (${days > 0 ? "+" : ""}${days})` : "";
}

export function managerDayField(
  day: ManagerDay,
  original: AttendanceChange,
  kind: ClockKind | undefined,
  date: string,
  time: string,
  shiftDate: string,
  locale: string,
) {
  const { target } = original;
  const previous = recorded(managerDayView(day), target);
  const request = requested(day).find(
    (entry) =>
      key(entry.target) === key(target) && ("entryId" in target || entry.at === original.at),
  );
  const display = (at: string, offset: number) => {
    const wall = storedAttendanceTime(at, offset);
    return (
      wall.slice(11, 16) + dayOffsetSuffix(wall.slice(0, 10), shiftDate).replace(" ", "\u00a0")
    );
  };
  const dispute = day.item?.direction === "manager_proposal";
  const sameTarget = (changes: AttendanceChange[]) =>
    changes.filter((change) => key(change.target) === key(target));
  const proposal =
    dispute &&
    ("entryId" in target
      ? sameTarget(day.item!.changes)[0]
      : request && sameTarget(day.item!.changes)[sameTarget(requested(day)).indexOf(request)]);
  const recordedTime = previous && display(previous.eventAt, previous.offsetMinutes);
  const recordedWall = previous && storedAttendanceTime(previous.eventAt, previous.offsetMinutes);
  const before =
    recordedTime && ((request && !dispute) || recordedWall?.slice(0, 16) !== `${date} ${time}`)
      ? t(locale, "hours.recorded_time", { time: recordedTime })
      : "";
  const proposed =
    proposal &&
    t(locale, "hours.you_proposed", { time: display(proposal.at, proposal.offsetMinutes) });
  const asked =
    request &&
    day.item?.status !== "waiting-worker" &&
    t(locale, dispute ? "hours.worker_says" : "hours.requested_time", {
      displayName: day.name,
      time: display(request.at, request.offsetMinutes),
    });
  return {
    label: kind ? t(locale, `hours.entry_${kind}`) : t(locale, "attendance.time"),
    notes: [before, proposed, asked].filter(Boolean).join(" · "),
    requested: !!request,
  };
}
