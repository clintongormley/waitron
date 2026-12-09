import type { WtDialog } from "@waitron/ui";

function openDialogs(root: ShadowRoot, found: WtDialog[] = []): WtDialog[] {
  for (const each of root.querySelectorAll("*")) {
    if (each.localName === "wt-dialog" && (each as WtDialog).open) found.push(each as WtDialog);
    if (each.shadowRoot) openDialogs(each.shadowRoot, found);
  }
  return found;
}

/**
 * Asks every window open inside `root` that a change of pane left unseen to close, the innermost
 * first, each through its own unsaved-changes guard. A guarded window refuses the browser's close
 * request, so a phone's Back reaches history and changes the order screen's pane; a window left
 * open in the hidden pane is unseen and still makes everything outside it inert.
 */
export function closeHiddenDialogs(root: ShadowRoot): void {
  const open = openDialogs(root).reverse();
  // The leave check that let Back through answers every other request "busy" until it finishes.
  setTimeout(() => {
    for (const dialog of open)
      if (
        !dialog.shadowRoot?.querySelector("dialog")?.checkVisibility({ visibilityProperty: true })
      )
        void dialog.requestClose("navigation");
  });
}
