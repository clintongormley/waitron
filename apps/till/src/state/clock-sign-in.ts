import type { SignInClockAction } from "@waitron/workforce/attendance-contract";
import type { TillApi } from "../api/client.js";
import { codeHasWords, codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import type { AttendanceSnapshot } from "./attendance.js";
import type { ClockingSnapshot, TillClockAction } from "./clocking.js";

export type { SignInClockAction } from "@waitron/workforce/attendance-contract";

export interface ClockIntent {
  action: TillClockAction;
  signIn: number;
  session: number;
  api: TillApi;
  continueFromPage: boolean;
}

export function matchesClockIntent(
  intent: ClockIntent | undefined,
  action: TillClockAction,
  signIn: number,
  session: number,
  api: TillApi,
): intent is ClockIntent {
  return (
    intent !== undefined &&
    intent.action === action &&
    intent.signIn === signIn &&
    intent.session === session &&
    intent.api === api
  );
}

export function breakPromptCanClose(
  action: SignInClockAction | false,
  clock: ClockingSnapshot,
): boolean {
  return (
    action === "break-end" &&
    !clock.reading &&
    !clock.busy &&
    clock.state !== null &&
    clock.state.state !== "on_break"
  );
}

export function clockActionUnavailable(
  clock: ClockingSnapshot,
  attendance: AttendanceSnapshot | null,
): boolean {
  return (
    clock.busy ||
    clock.state === null ||
    Boolean(attendance?.busy || attendance?.uncertainCommandId)
  );
}

export function clockMessage({ refusal, error }: ClockingSnapshot): string {
  if (refusal !== null && (error !== "read" || codeHasWords(refusal.code)))
    return codeMessage(refusal.code);
  return error === null
    ? ""
    : t(
        error === "read"
          ? "clock.read_error"
          : error === "write"
            ? "clock.write_error"
            : "clock.uncertain",
      );
}

/** The open Check your times questions already read, or null while they are unknown. */
export function readCheckTimes(attendance: AttendanceSnapshot | null): number | null {
  if (
    attendance === null ||
    attendance.reading ||
    attendance.readError !== null ||
    attendance.inbox === null
  )
    return null;
  return attendance.inbox.prompts.length;
}

export class ClockAccess {
  lost = false;
  #closed = false;

  refusal(snapshot: ClockingSnapshot, host: { requestUpdate(): void }) {
    if (!this.lost || !snapshot.refusal || this.#closed) return undefined;
    return {
      value: snapshot.refusal,
      said: clockMessage(snapshot),
      close: () => {
        this.#closed = true;
        host.requestUpdate();
      },
    };
  }
}
