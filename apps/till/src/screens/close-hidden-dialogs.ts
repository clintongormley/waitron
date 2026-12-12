import { inInertTree, openModalsInside, type WtDialog } from "@waitron/ui";
import type { LitElement, PropertyValues } from "lit";

type Pane = "order" | "menu";

/** A phone's closed menu is drawn, though inert, until it has slid away. */
const unseen = (dialog: WtDialog) =>
  dialog.open &&
  (inInertTree(dialog) ||
    !dialog.shadowRoot?.querySelector("dialog")?.checkVisibility({ visibilityProperty: true }));

/**
 * Once a narrow screen has drawn a change of pane, asks the windows open inside it that are no
 * longer seen to close, the latest first. One still open and unseen after asking would leave
 * everything outside it inert, so `show` is asked for the pane the screen left, and none after it
 * is asked.
 */
export function closeHiddenDialogs(
  screen: LitElement & { wide: boolean },
  changed: PropertyValues,
  show: (pane: Pane) => void,
): void {
  const left = changed.get("view") as Pane | undefined;
  if (screen.wide || left === undefined) return;
  const open = openModalsInside(screen) as WtDialog[];
  void (async () => {
    await screen.updateComplete;
    for (const dialog of open) {
      if (!screen.isConnected) return;
      if (!unseen(dialog) || (await dialog.requestClose("navigation")) || !unseen(dialog)) continue;
      show(left);
      return;
    }
  })();
}
