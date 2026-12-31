import "./errors.js";
import { AppError } from "@waitron/shared";
import { requireBodyUuid, requirePeriod } from "@waitron/server-kit";
import type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceDayApprovalTarget,
} from "@waitron/workforce/attendance-contract";

function invalid(field: string): never {
  throw new AppError("management.request_invalid", { field });
}
function object(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: readonly string[], field: string): void {
  if (
    Object.keys(value).length !== allowed.length ||
    allowed.some((key) => !Object.hasOwn(value, key))
  )
    invalid(field);
}
function uuid(value: unknown, field: string): string {
  return requireBodyUuid(value, field).toLowerCase();
}
export function optionalDeclineReason(value: unknown): string | undefined {
  if (value === undefined || (typeof value === "string" && !value.trim())) return;
  return reason(value);
}
function reason(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > 500)
    invalid("reason");
  return value.trim();
}
function instant(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      value,
    ) ||
    !Number.isFinite(Date.parse(value))
  )
    invalid("at");
  requirePeriod(value.slice(0, 10), "at");
  return value;
}
function changes(value: unknown, fullDay: boolean): AttendanceChange[] {
  if (!Array.isArray(value) || value.length < 1 || (!fullDay && value.length > 2))
    invalid("changes");
  const result = value.map((raw: unknown): AttendanceChange => {
    const item = object(raw, "changes");
    keys(item, ["target", "at", "offsetMinutes"], "changes");
    const target = object(item.target, "target");
    let parsed: AttendanceChange["target"];
    if (Object.hasOwn(target, "entryId")) {
      keys(target, ["entryId"], "target");
      parsed = { entryId: uuid(target.entryId, "entryId") };
    } else {
      keys(target, ["missingKind"], "target");
      const kind = target.missingKind;
      if (kind !== "in" && kind !== "out" && kind !== "break_start" && kind !== "break_end")
        invalid("missingKind");
      parsed = { missingKind: kind };
    }
    const offset = item.offsetMinutes;
    if (typeof offset !== "number" || !Number.isInteger(offset) || Math.abs(offset) > 840)
      invalid("offsetMinutes");
    return { target: parsed, at: instant(item.at), offsetMinutes: offset };
  });
  if (!fullDay && result.length === 2) {
    const [first, last] = result as [AttendanceChange, AttendanceChange];
    if (
      !("missingKind" in first.target) ||
      !("missingKind" in last.target) ||
      !(
        (first.target.missingKind === "in" && last.target.missingKind === "out") ||
        (first.target.missingKind === "break_start" && last.target.missingKind === "break_end")
      ) ||
      Date.parse(first.at) >= Date.parse(last.at)
    )
      invalid("changes");
  }
  return result;
}
function tipEdits(value: unknown) {
  function rows(raw: unknown): unknown[] {
    if (!Array.isArray(raw) || !raw.length) invalid("tipEdits");
    return raw;
  }
  return rows(value).map((raw) => {
    const edit = object(raw, "tipEdits");
    keys(edit, ["entryId", "changes"], "tipEdits");
    return {
      entryId:
        typeof edit.entryId === "number" && Number.isSafeInteger(edit.entryId)
          ? edit.entryId
          : uuid(edit.entryId, "entryId"),
      changes: rows(edit.changes).map((part) => {
        const row = object(part, "tipEdits");
        keys(row, ["at", "departments"], "tipEdits");
        const { at } = row;
        if (typeof at !== "number" || !Number.isSafeInteger(at)) invalid("tipEdits");
        return {
          at,
          departments: rows(row.departments).map((id) => {
            if (typeof id !== "string" || !id) invalid("tipEdits");
            return id;
          }),
        };
      }),
    };
  });
}
export function parseAttendanceCommand(
  value: unknown,
  mode: "worker" | "manager",
): AttendanceCommand {
  const body = object(value, "command");
  const commandId = uuid(body.commandId, "commandId");
  if (typeof body.expectedRevision !== "string" || body.expectedRevision.length === 0)
    invalid("expectedRevision");
  const base = { commandId, expectedRevision: body.expectedRevision };
  const action = body.action;
  if (mode === "manager" && action !== "propose" && action !== "approve" && action !== "decline")
    invalid("action");
  if (mode === "worker" && action === "propose") invalid("action");
  if (action === "confirm" || action === "not-working") {
    keys(body, ["commandId", "expectedRevision", "action", "questionId"], "command");
    return { ...base, action, questionId: uuid(body.questionId, "questionId") };
  }
  if (action === "request" || action === "propose") {
    const fullDay = action === "propose" || Object.hasOwn(body, "date");
    const edits =
      action === "propose" && Object.hasOwn(body, "tipEdits") ? tipEdits(body.tipEdits) : undefined;
    const choice = action === "request" && fullDay && Object.hasOwn(body, "tipDepartment");
    const id = body.tipDepartment;
    if (choice && id !== null && (typeof id !== "string" || !id)) invalid("tipDepartment");
    const onlyDepartments = edits && Array.isArray(body.changes) && !body.changes.length;
    const withdraw = action === "propose" && body.withdraw === true;
    if (
      withdraw &&
      (edits ||
        !Array.isArray(body.changes) ||
        body.changes.length ||
        body.reason !== "" ||
        !body.replaces)
    )
      invalid("withdraw");
    const replaces = action === "propose" && Object.hasOwn(body, "replaces");
    keys(
      body,
      [
        "commandId",
        "expectedRevision",
        "action",
        action === "request" ? "questionId" : "personId",
        "changes",
        "reason",
        ...(fullDay ? ["date"] : []),
        ...(choice ? ["tipDepartment"] : []),
        ...(edits ? ["tipEdits"] : []),
        ...(withdraw ? ["withdraw"] : []),
        ...(replaces ? ["replaces"] : []),
      ],
      "command",
    );
    const common = {
      ...base,
      changes: onlyDepartments || withdraw ? [] : changes(body.changes, fullDay),
      reason: (onlyDepartments || withdraw) && body.reason === "" ? "" : reason(body.reason),
      ...(fullDay && { date: requirePeriod(body.date, "date") }),
    };
    if (
      choice &&
      !common.changes.some((c) => "missingKind" in c.target && c.target.missingKind === "in")
    )
      invalid("tipDepartment");
    return action === "request"
      ? {
          ...common,
          action,
          ...(choice && { tipDepartment: id as string | null }),
          questionId: body.questionId === null ? null : uuid(body.questionId, "questionId"),
        }
      : {
          ...common,
          action,
          personId: uuid(body.personId, "personId"),
          ...(edits && { tipEdits: edits }),
          ...(withdraw && { withdraw: true as const }),
          ...(replaces && { replaces: uuid(body.replaces, "replaces") }),
        };
  }
  if (
    action === "approve" ||
    action === "decline" ||
    action === "accept" ||
    action === "disagree"
  ) {
    const keep = mode === "manager" && action === "approve" && body.keepAsClocked === true;
    keys(
      body,
      [
        "commandId",
        "expectedRevision",
        "action",
        "itemId",
        ...(keep ? ["keepAsClocked"] : []),
        ...(action === "disagree" || (action === "decline" && Object.hasOwn(body, "reason"))
          ? ["reason"]
          : []),
      ],
      "command",
    );
    const common = { ...base, itemId: uuid(body.itemId, "itemId") };
    if (keep) return { ...common, action, keepAsClocked: true };
    if (action === "decline" && body.reason !== undefined) {
      const text = optionalDeclineReason(body.reason);
      return { ...common, action, ...(text && { reason: text }) };
    }
    return action === "disagree"
      ? { ...common, action, reason: reason(body.reason) }
      : { ...common, action };
  }
  return invalid("action");
}

function queryKeys(value: URLSearchParams, allowed: readonly string[]): void {
  if (value.size !== allowed.length || allowed.some((key) => !value.has(key))) invalid("query");
}
export function parseAttendanceDayQuery(
  value: URLSearchParams,
  mode: "worker" | "manager",
): { date: string; personId?: string } {
  queryKeys(value, mode === "manager" ? ["date", "personId"] : ["date"]);
  const date = requirePeriod(value.get("date"), "date");
  return mode === "manager"
    ? { date, personId: uuid(value.get("personId"), "personId") }
    : { date };
}

export function parseAttendanceDayApprovals(value: unknown): AttendanceDayApprovalTarget[] {
  const body = object(value, "days");
  keys(body, ["days"], "days");
  if (!Array.isArray(body.days) || body.days.length === 0) invalid("days");
  return body.days.map((raw: unknown) => {
    const day = object(raw, "days");
    keys(
      day,
      ["personId", "date", "digest", ...(day.openedDay === true ? ["openedDay"] : [])],
      "days",
    );
    const personId = uuid(day.personId, "personId");
    const date = requirePeriod(day.date, "date");
    if (typeof day.digest !== "string" || !/^[0-9A-F]{64}$/.test(day.digest)) invalid("digest");
    return {
      personId,
      date,
      digest: day.digest,
      ...(day.openedDay === true && { openedDay: true as const }),
    };
  });
}
