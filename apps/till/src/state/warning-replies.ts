import type { TableSignal } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import type { TableWarning } from "./table-signals.js";
import { t } from "../i18n/t.js";

type QuietWarning = Extract<TableWarning, { kind: "quiet_table" }>;

type GuestJob = Extract<TableSignal, { kind: "calling" | "sat_down" | "allergy" }>;
export type WarningReply =
  | { answer: "acknowledge"; warning: GuestJob }
  | { answer: "snooze"; warning: TableWarning }
  | { answer: "checked"; warning: QuietWarning };

export type TableWarningAnswer =
  | (GuestJob & { answer: "acknowledge"; tableId: string; partyId?: string })
  | ({ tableId: string; partyId: string; dueAt: string } & (
      | { kind: TableWarning["kind"]; answer: "snooze" }
      | { kind: QuietWarning["kind"]; answer: "checked" }
    ));

export function warningReplies(warning: TableWarning): WarningReply[] {
  const later: WarningReply = { answer: "snooze", warning };
  return warning.kind === "quiet_table" ? [later, { answer: "checked", warning }] : [later];
}

export function warningReplyText(reply: WarningReply): string {
  if (reply.answer === "acknowledge")
    return t(reply.warning.kind === "calling" ? "floor.on_my_way" : "floor.guest_ok");
  return t(reply.answer === "snooze" ? "floor.snooze_warning" : "floor.checked_warning");
}

/** The box copies a party's warning onto every table the party sits at, so the table is not part
 * of the key: answers given at two joined tables are answers to one warning. */
export function warningAnswerKey(at: TableWarningAnswer | { partyId: string; dueAt: string }) {
  if ("answer" in at && at.answer === "acknowledge")
    return `${at.kind} ${at.partyId ?? at.tableId} ${at.dueAt}`;
  return `${at.partyId} ${at.dueAt}`;
}

export function answeringWarning(
  pending: ReadonlySet<string>,
  table: TableState,
  warning: TableWarning,
): boolean {
  return pending.has(warningAnswerKey({ partyId: table.party!.id, dueAt: warning.dueAt }));
}

export function warningAnswerDetail(table: TableState, reply: WarningReply): TableWarningAnswer {
  if (reply.answer === "acknowledge")
    return {
      tableId: table.id,
      answer: reply.answer,
      ...reply.warning,
      ...(reply.warning.kind === "calling" ? {} : { partyId: table.party!.id }),
    };
  const at = { tableId: table.id, partyId: table.party!.id };
  // Two identical branches: one spread of the union does not narrow to TableWarningAnswer.
  return reply.answer === "checked"
    ? { ...at, ...reply.warning, answer: reply.answer }
    : { ...at, ...reply.warning, answer: reply.answer };
}
