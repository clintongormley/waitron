import type {
  AttendanceCommandPayload,
  AttendancePrompt,
  OwnAttendanceCommand,
} from "@waitron/workforce/attendance-contract";
import { attendanceQuestionDate, storedAttendanceTime } from "@waitron/workforce/hours-time";
import type { AttendanceSnapshot } from "../state/attendance.js";

type Answer = AttendanceCommandPayload & { action: OwnAttendanceCommand["action"] };

/** The answer listeners Check your times and My hours' day both bind to their question events. */
export function questionListeners(actions: {
  send(answer: Answer): void;
  edit(promptId: string, disagree?: boolean): void;
  prompts(): readonly AttendancePrompt[];
}) {
  return {
    edit: (event: CustomEvent<{ prompt: { id: string } }>) => {
      event.stopPropagation();
      actions.edit(event.detail.prompt.id);
    },
    confirm: (event: CustomEvent<{ questionId: string }>) => {
      event.stopPropagation();
      actions.send({ action: "confirm", questionId: event.detail.questionId });
    },
    notWorking: (event: CustomEvent<{ questionId: string }>) => {
      event.stopPropagation();
      actions.send({ action: "not-working", questionId: event.detail.questionId });
    },
    decide: (event: CustomEvent<{ itemId: string; action: "accept" | "disagree" }>) => {
      event.stopPropagation();
      if (event.detail.action === "accept")
        actions.send({ action: "accept", itemId: event.detail.itemId });
      else {
        const prompt = actions.prompts().find(({ itemId }) => itemId === event.detail.itemId);
        if (prompt) actions.edit(prompt.id, true);
      }
    },
  };
}

/**
 * The day My hours opens on: the first open question's day once the inbox read has settled, null
 * when it settled with none, undefined while it is still being read.
 */
export function questionDay(snapshot: AttendanceSnapshot): string | null | undefined {
  if (snapshot.reading) return undefined;
  for (const prompt of snapshot.inbox?.prompts ?? []) {
    const date = attendanceQuestionDate(prompt);
    if (date) return date;
    const item = snapshot.inbox!.items.find(({ id }) => id === prompt.itemId);
    // An item with no date of its own belongs to its first change's day, as the server dates it.
    const change = item?.changes[0];
    if (item?.date) return item.date;
    if (change) return storedAttendanceTime(change.at, change.offsetMinutes).slice(0, 10);
  }
  return null;
}
