import { EMPTY_REQUIRED } from "@waitron/ui";
import { localTimeOccurrences, offsetMinutes } from "@waitron/venue-service/hours-occurrences";
import { nextDate } from "../record-dates.js";
import { html, noChange, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { originalEntry } from "../effective-entries.js";
import type { AttendanceDayView, AttendanceChange } from "../attendance-contract.js";
import { countedRows, isSkipped, type FixRow } from "./fix-my-hours-rows.js";
import {
  dayOffsetSuffix,
  managerDayEdits,
  managerDayRows,
  type ManagerDay,
} from "./hours-day-editor.js";
import { validTime, validDate, offsetChoices, timeDraft, wallTime } from "./time.js";
import { hoursText } from "./strings.js";
import "@waitron/ui/src/components/wt-combobox.js";

export interface TimeDraft extends FixRow {
  inferDate?: boolean;
}
export interface Draft {
  tips?: AttendanceDayView["tipShifts"];
  tipDepartment?: string | null;
  rows: TimeDraft[];
  reason: string;
}

function selection(key: string, value: unknown) {
  return key === "departments" && Array.isArray(value) ? [...(value as string[])].sort() : value;
}
const compared = (changes?: Shift["changes"]) => JSON.stringify(changes, selection);

export const equalDrafts = (a: Draft, b: Draft) => {
  const values = (draft: Draft) =>
    JSON.stringify(draft, (key, value: unknown) =>
      key === "inferDate"
        ? undefined
        : key === "rows"
          ? (value as TimeDraft[]).filter(({ added, time }) => !added || time !== "")
          : selection(key, value),
    );
  return values(a) === values(b);
};
export function managerRows(day: ManagerDay) {
  return managerDayRows(day).map(({ change, kind, shift, optional }, _, rows) => ({
    ...timeDraft(
      change,
      optional && wallTime(rows.find((row) => row.shift === shift)!.change).slice(0, 10),
    ),
    kind,
    shift,
    ...(optional && { optional }),
  }));
}
export function rowErrors(row: TimeDraft, zone: string, locale: string) {
  return {
    date:
      isSkipped(row) || validDate(row.date)
        ? ""
        : row.date === ""
          ? EMPTY_REQUIRED
          : hoursText(locale, "attendance.date_required"),
    time: isSkipped(row)
      ? ""
      : !validTime(row.time)
        ? row.time === ""
          ? EMPTY_REQUIRED
          : hoursText(locale, "attendance.time_required")
        : validDate(row.date) && offsetChoices(row, zone).length === 0
          ? hoursText(locale, "attendance.time_skipped")
          : "",
    offset: offsetChoices(row, zone).length > 1 && row.offset === "" ? EMPTY_REQUIRED : "",
  };
}

export function draftChanges(rows: TimeDraft[], zone: string): AttendanceChange[] | null {
  const result: AttendanceChange[] = [];
  for (const row of countedRows(rows)) {
    const choice = offsetChoices(row, zone).find((choice) => String(choice.offset) === row.offset);
    if (!choice) return null;
    result.push({
      target: structuredClone(row.target),
      at: choice.at,
      offsetMinutes: choice.offset,
    });
  }
  return result;
}
export function tipEdits(
  draft: Draft,
  baseline: Draft | undefined,
  zone: string,
  day: ManagerDay | undefined,
  times: AttendanceChange[] | null,
) {
  const edits = (draft.tips ?? []).flatMap<{ entryId: string | number; changes: Shift["changes"] }>(
    ({ entryId, changes }, i) => {
      if (compared(changes) === compared(baseline?.tips?.[i]?.changes)) return [];
      if (!entryId.startsWith("added-")) return [{ entryId, changes }];
      const row = draft.rows.find((r) => r.kind === "in" && addedId(r) === entryId);
      const start = row && draftChanges([row], zone)?.[0];
      return start ? [{ entryId: Date.parse(start.at), changes }] : [];
    },
  );
  const waiting = day?.item?.status === "waiting-worker" && day.item;
  const onlyTips = !!(
    edits.length &&
    day &&
    times &&
    ((!waiting && !managerDayEdits(day, times).length) ||
      (waiting &&
        baseline &&
        equalDrafts(draft, { ...draft, rows: baseline.rows }) &&
        edits.every(({ entryId, changes }) => {
          const shift = day.view.tipShifts?.find((s) => s.entryId === entryId);
          return shift && changes.slice(1).every(({ at }) => at > shift.start && at < shift.end);
        })))
  );
  if (!onlyTips && waiting && baseline && waiting.proposedTips) {
    const starts = baseline.rows.filter((r) => r.kind === "in" && "missingKind" in r.target);
    starts.forEach((start, i) => {
      const row = draft.rows.find((r) => r.shift === start.shift && r.kind === "in");
      const at = row && draftChanges([row], zone)?.[0]?.at;
      const changes = waiting.proposedTips?.[i];
      if (!at || at === start.original.at || !changes?.length) return;
      const entryId = Date.parse(at);
      if (!edits.some((e) => e.entryId === entryId)) edits.push({ entryId, changes });
    });
  }
  return { edits, onlyTips };
}

const addedId = (row: TimeDraft) => "added-" + row.shift;
function shiftId(view: AttendanceDayView, target: AttendanceChange["target"]) {
  const entries = new Map(view.record.entries.map(({ entry }) => [entry.entryId, entry]));
  const entry = "entryId" in target && entries.get(target.entryId);
  return entry && originalEntry(entry, entries).entryId;
}

function proposedShift(view: AttendanceDayView, draft: Draft, shift: Shift) {
  const start = draft.rows.find(
    (row) => row.kind === "in" && (shiftId(view, row.target) || addedId(row)) === shift.entryId,
  );
  const end = start && draft.rows.find((row) => row.shift === start.shift && row.kind === "out");
  const times = start && draftChanges(end?.time ? [start, end] : [start], view.timeZone);
  return times?.[0]
    ? {
        ...shift,
        start: Date.parse(times[0].at),
        end: times[1] ? Date.parse(times[1].at) : shift.end,
      }
    : shift;
}

// Keep partially typed native times with their row across draft copies and removals.
const changeKeys = new WeakMap<object, object>();
const changeKey = (row: object) => changeKeys.get(row) ?? row;

export function departmentFields(
  { view, item }: ManagerDay,
  baseline: Draft | undefined,
  attempted: boolean,
  draft: Draft,
  row: TimeDraft,
  locale: string,
  disabled: boolean,
  update: (tips: Draft["tips"]) => void,
) {
  if (!draft.tips || !view.tipDepartments || row.kind !== "in") return nothing;
  const id = "entryId" in row.target ? shiftId(view, row.target) : addedId(row);
  if (!id) return nothing;
  if ("missingKind" in row.target && !row.time) return nothing;
  const saved = draft.tips.find((s) => s.entryId === id);
  const edited =
    !!saved &&
    compared(saved.changes) !== compared(baseline?.tips?.[draft.tips.indexOf(saved)]?.changes);
  const showErrors = attempted && edited;
  if (!saved && "entryId" in row.target) return nothing;
  const shift = proposedShift(
    view,
    draft,
    saved ?? { entryId: id, start: Date.parse(view.date), end: Infinity, changes: [] },
  );
  const departments =
    view.beforeCutover && shift.start < view.beforeCutover.end
      ? view.beforeCutover.departments
      : view.tipDepartments;
  if (departments.length < 2) return nothing;
  if (!saved) {
    const defaults = view.tipDefaults?.find((d) => d.start <= shift.start && shift.start < d.end);
    const choice = row.original.at && item?.tipDepartment;
    const arrivals = (baseline?.rows ?? draft.rows).filter(
      (r) => "missingKind" in r.target && r.kind === "in" && r.original.at,
    );
    const proposed = item?.proposedTips?.[arrivals.findIndex((r) => r.shift === row.shift)];
    shift.changes =
      choice && departments.some((d) => d.id === choice)
        ? [{ at: 0, departments: [choice] }]
        : (defaults?.changes.filter((c) => c.at < shift.end) ?? [{ at: 0, departments: [] }]);
    if (
      proposed?.length &&
      proposed.every(
        (c) =>
          c.departments.length && c.departments.every((id) => departments.some((d) => d.id === id)),
      )
    )
      shift.changes = proposed;
  }

  const options = departments.map(({ id, name }) => ({ value: id, label: name }));
  const zone = view.timeZone;
  const edit = (change: (rows: Shift["changes"]) => void) => {
    const tips = [...draft.tips!];
    const copy = structuredClone(saved ?? shift);
    copy.changes.forEach((row, i) => changeKeys.set(row, changeKey(shift.changes[i]!)));
    tips[saved ? tips.indexOf(saved) : tips.length] = copy;
    change(copy.changes);
    update(tips);
  };
  const select = (index: number) => {
    const missing = showErrors && !shift.changes[index]!.departments.length;
    return html`<div>
      <span class="clock-label" aria-hidden="true"
        >${hoursText(locale, "hours.department")}
        ${edited ? html`<strong>*</strong>` : nothing}</span
      >
      <wt-combobox
        multiple
        .required=${edited}
        hide-label
        .disabled=${disabled}
        .label=${hoursText(locale, "hours.department")}
        .options=${options}
        .values=${shift.changes[index]!.departments}
        error=${missing ? EMPTY_REQUIRED : ""}
        @wt-change=${(e: CustomEvent<{ values: string[] }>) => edit((rows) => (rows[index]!.departments = e.detail.values))}
      ></wt-combobox>
    </div>`;
  };
  const date = local(shift.start, zone).slice(0, 10);
  return html`${select(0)}
    ${repeat(shift.changes, changeKey, ({ at }, i) => {
      if (!i) return nothing;
      const suffix = at ? dayOffsetSuffix(local(at, zone).slice(0, 10), date) : "";
      const error = !at
        ? EMPTY_REQUIRED
        : hoursText(locale, i === 1 ? "hours.change_outside" : "hours.change_order");
      return html` <div class="time-row break-pair">
          <div>
            <span class="clock-label" aria-hidden="true"
              >${hoursText(locale, "hours.changes_at")} <strong>*</strong></span
            >
            <div class="time-field">
              <wt-input
                type="time"
                .badInputMessage=${hoursText(locale, "attendance.time_required")}
                required
                variant="outlined"
                .disabled=${disabled}
                name=${"change-time-" + (saved ? draft.tips!.indexOf(saved) : draft.tips!.length) + "-" + i}
                .label=${hoursText(locale, "hours.changes_at") + suffix}
                .value=${at ? local(at, zone).slice(11, 16) : noChange}
                error=${showErrors && !ordered(shift, i) ? error : ""}
                @wt-change=${(e: CustomEvent<{ value: string }>) =>
                  edit((rows) => {
                    const time = e.detail.value;
                    rows[i]!.at = time
                      ? ([date, nextDate(date)]
                          .flatMap((day) => localTimeOccurrences(day, time, zone))
                          .map((d) => d.getTime())
                          .find((t) => t >= shift.start) ?? 0)
                      : 0;
                  })}
              ></wt-input
              >${suffix ? html`<span class="day-offset" aria-hidden="true">${suffix.trim()}</span>` : nothing}
            </div>
          </div>
          ${select(i)}
        </div>
        <div class="shift-remove">
          <wt-button
            class="shift-action remove"
            variant="ghost"
            .disabled=${disabled}
            @click=${() => edit((rows) => rows.splice(i, 1))}
            >${hoursText(locale, "hours.remove_change")}</wt-button
          >
        </div>`;
    })}
    <wt-button
      class="shift-action"
      variant="ghost"
      .disabled=${disabled}
      @click=${() => edit((rows) => rows.push({ at: 0, departments: [] }))}
      >${hoursText(locale, "hours.add_change")}</wt-button
    >`;
}

type Shift = NonNullable<Draft["tips"]>[number];
function local(at: number, zone: string) {
  return new Date(at + offsetMinutes(at, zone) * 60000).toISOString();
}
function ordered(shift: Shift, i: number) {
  const at = shift.changes[i]!.at;
  return at > shift.start && at < shift.end && at > shift.changes[i - 1]!.at;
}
export function invalidTips(draft: Draft, baseline: Draft | undefined, view: AttendanceDayView) {
  return (
    draft.tips?.some(
      (shift, i) =>
        compared(shift.changes) !== compared(baseline?.tips?.[i]?.changes) &&
        shift.changes.some(
          (row, j) =>
            !row.departments.length || (j > 0 && !ordered(proposedShift(view, draft, shift), j)),
        ),
    ) ?? false
  );
}

export function workerDepartments(
  choices: AttendanceDayView["tipChoices"],
  rows: TimeDraft[],
  zone: string,
  rota: boolean,
) {
  if (!choices) return;
  const row = rows.find((r) => "missingKind" in r.target && r.target.missingKind === "in");
  if (!row) return;
  const time = offsetChoices(row, zone).find((c) => String(c.offset) === row.offset);
  if (!time) return rota ? undefined : choices.at(-1)?.departments;
  const at = Date.parse(time.at);
  return choices.find((c) => c.start <= at && at < c.end)?.departments;
}

export function withManagerRows(
  draft: Draft,
  rows: TimeDraft[],
  view?: AttendanceDayView,
  baseline?: Draft,
): Draft {
  const next = { ...draft, rows };
  if (!view || !draft.tips) return next;
  const cut = view.beforeCutover?.end;
  next.tips = draft.tips.flatMap((shift, i) => {
    if (
      shift.entryId.startsWith("added-") &&
      !rows.some((r) => r.kind === "in" && addedId(r) === shift.entryId)
    )
      return [];
    if (
      cut &&
      proposedShift(view, draft, shift).start < cut !== proposedShift(view, next, shift).start < cut
    )
      return baseline?.tips?.[i] ?? [];
    return shift;
  });
  return next;
}

export function removableRow(row: TimeDraft, manager?: ManagerDay) {
  if (!row.original.at) return true;
  return (
    manager?.item?.status === "waiting-worker" &&
    "missingKind" in row.target &&
    !manager.item.workerVersion?.changes.some(
      ({ target }) => "missingKind" in target && target.missingKind === row.kind,
    )
  );
}
