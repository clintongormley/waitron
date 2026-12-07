import { navigationGuardFor, type WtRowActions } from "@waitron/ui";
import type { LitElement } from "lit";
import {
  foundDocumentKey,
  noPrintAgain,
  printAgainChanges,
  printAgainKey,
  printAgainSegment,
  type Position,
  type RoutePosition,
} from "./till-history-steps.js";

/** The entry of the sheet last closed by a route other than Back. */
let dismissed: Position | undefined;

function here(): Position | undefined {
  return navigationGuardFor(window)?.position;
}

interface PrintAgainNavigation {
  read(key: string): string | null;
  back(): boolean;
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

/** Opening Print again's sheet on a receipt found in Find a bill adds a history step; closing it
 * by any route but Back removes that step, and Forward onto it later leaves the sheet closed. */
export function printAgainToggled(
  navigation: PrintAgainNavigation,
  event: CustomEvent<{ open: boolean }>,
): void {
  if (!(event.composedPath()[0] as Element).matches("wt-row-actions.print-again")) return;
  const onStep = navigation.read(printAgainKey) !== null;
  if (event.detail.open) {
    if (onStep || navigation.read(foundDocumentKey) === null) return;
    dismissed = undefined;
    navigation.openFoundDocument(printAgainChanges);
  } else if (onStep) {
    const at = here();
    if (navigation.back()) dismissed = at;
    else navigation.writeUrl(noPrintAgain, true);
  }
}

/** Back off Print again's step closes the sheet and keeps the receipt; Forward onto it opens the
 * sheet again, unless the sheet was closed there by another route, when Forward is undone.
 * Returns true when the history move needs nothing more. */
export function printAgainHistory(
  host: LitElement,
  from: RoutePosition | undefined,
  read: (key: string) => string | null,
): boolean {
  const sheet = printAgainSheet(host);
  if (read(printAgainKey) !== null) {
    if (!sheet) return false;
    const at = here();
    if (at && at.epoch === dismissed?.epoch && at.index === dismissed.index) history.back();
    else sheet.show();
    return true;
  }
  if (!from?.route.includes(`/${printAgainSegment}/`)) return false;
  sheet?.hide();
  return read(foundDocumentKey) !== null;
}
