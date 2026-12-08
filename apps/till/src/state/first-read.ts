import {
  watchFirstRead as watchSharedFirstRead,
  type FirstReadStage,
  type FirstReadView as SharedFirstReadView,
} from "@waitron/ui/src/first-read.js";
import { isBoxUnreachable, isNetworkFailure } from "../api/client.js";
import type { StringKey } from "../i18n/strings.js";

export { startFirstRead, type FirstReadStage } from "@waitron/ui/src/first-read.js";

export function watchFirstRead(show: (stage: FirstReadStage) => void) {
  return watchSharedFirstRead(show, true);
}
export type FailedReadView = "box-unreachable" | { failed: StringKey };
export type FirstReadView = SharedFirstReadView | FailedReadView;

export function failedTillRead(error: unknown, message: StringKey): FailedReadView {
  return isBoxUnreachable(error) || isNetworkFailure(error)
    ? "box-unreachable"
    : { failed: message };
}

export function firstReadFailed(view: FirstReadView | undefined): boolean {
  return view === "unreachable" || view === "box-unreachable" || typeof view === "object";
}
