import type {
  AttendanceCommandPayload,
  AttendancePrompt,
  OwnAttendanceCommand,
} from "@waitron/workforce/attendance-contract";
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
  return snapshot.inbox?.prompts.find(({ businessDay }) => businessDay)?.businessDay ?? null;
}
