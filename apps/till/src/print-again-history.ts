import type { WtRowActions } from "@waitron/ui";
import type { LitElement } from "lit";
import {
  foundDocumentKey,
  noPrintAgain,
  printAgainChanges,
  printAgainKey,
  printAgainSegment,
  type HistoryStep,
  type RoutePosition,
} from "./till-history-steps.js";

interface PrintAgainNavigation {
  read(key: string): string | null;
  back(toOpening?: boolean, toRoute?: string, otherwise?: () => void): boolean;
  openFoundDocument(changes: Record<string, string>): void;
  writeUrl(changes: Record<string, string | null>, replace: boolean): void;
}

function printAgainSheet(host: LitElement): WtRowActions | null {
  return (
    host.renderRoot
      .querySelector("till-ticket-view")
      ?.shadowRoot?.querySelector<WtRowActions>("wt-row-actions.print-again") ?? null
  );
}

/** Whether `step` is Print again's step on a receipt found in Find a bill, which records as its
 * opening the entry that receipt was opened from. Signing out goes straight back to that entry; the
 * receipt's own Back is reachable only as the sheet closes, which takes its own step back, so one
 * step more reaches the same entry. */
export function onFoundPrintAgain(
  step: HistoryStep | undefined,
  read: (key: string) => string | null,
): boolean {
  return step?.opening !== undefined && read(printAgainKey) !== null;
}

/** Opening Print again's sheet on a receipt found in Find a bill adds a history step; closing it
 * by any route but Back removes that step. */
export function printAgainToggled(
  navigation: PrintAgainNavigation,
  event: CustomEvent<{ open: boolean }>,
): void {
  if (!(event.composedPath()[0] as Element).matches("wt-row-actions.print-again")) return;
  const onStep = navigation.read(printAgainKey) !== null;
  if (event.detail.open) {
    if (!onStep && navigation.read(foundDocumentKey) !== null)
      navigation.openFoundDocument(printAgainChanges);
  } else if (onStep)
    navigation.back(false, undefined, () => navigation.writeUrl(noPrintAgain, true));
}

/** Back off Print again's step closes the sheet and keeps the receipt; Forward onto it is undone,
 * leaving the sheet closed. Returns true when the history move needs nothing more. */
export function printAgainHistory(
  host: LitElement,
  from: RoutePosition | undefined,
  read: (key: string) => string | null,
): boolean {
  const sheet = printAgainSheet(host);
  if (read(printAgainKey) !== null) {
    if (!sheet) return false;
    history.back();
    return true;
  }
  if (!from?.route.includes(`/${printAgainSegment}/`)) return false;
  sheet?.hide();
  return read(foundDocumentKey) !== null;
}
