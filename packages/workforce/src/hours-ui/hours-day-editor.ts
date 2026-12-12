import type {
  AttendanceChange,
  AttendanceDayView,
  CorrectionItem,
} from "../attendance-contract.js";
import { dayEditorRows, originalEntry } from "../attendance-day-edit.js";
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
  item?.direction === "worker_request" ? item.changes : (item?.workerVersion?.changes ?? []);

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
  const asked = requested(day);
  const requestedTargets = new Set(asked.map(({ target }) => key(target)));
  const recordedAt = (change: AttendanceChange) =>
    recorded(day.view, change.target)?.eventAt ?? change.at;
  const ordered = dayEditorRows(day.view, asked).sort(
    (a, b) => Date.parse(recordedAt(a)) - Date.parse(recordedAt(b)),
  );
  const boundary = (from: number) =>
    ordered
      .slice(from + 1)
      .map((change) => clockKind(day.view, change))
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
    const kind = clockKind(day.view, change);
    if (kind === "in") {
      closeUnfinished();
      shift++;
      const startDate =
        recordedDate(day.view, change.target) ??
        storedAttendanceTime(change.at, change.offsetMinutes).slice(0, 10);
      unfinished = !day.item && startDate === day.view.date && boundary(index) !== "out";
      openOnWorkDate = (!!day.item && startDate === day.view.date) || unfinished;
    }
    const at = recordedAt(change);
    const shown =
      openOnWorkDate ||
      requestedTargets.has(key(change.target)) ||
      day.view.record.sessions.some(({ startedAt, endedAt }) => at >= startedAt && at <= endedAt);
    if (kind === "out") openOnWorkDate = false;
    if (shown) rows.push({ change, kind, shift });
  });
  closeUnfinished();
  return rows;
}

export function managerDayEdits(day: ManagerDay, changes: AttendanceChange[]) {
  return changes.filter((change) => {
    const previous = recorded(day.view, change.target);
    return (
      change.at !== previous?.eventAt ||
      change.offsetMinutes !== previous.offsetMinutes ||
      (day.item?.direction === "worker_request" &&
        requested(day).some(({ target }) => key(target) === key(change.target)))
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
  const previous = recorded(day.view, target);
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
