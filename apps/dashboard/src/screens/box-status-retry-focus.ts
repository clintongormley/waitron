/** The `data-test` of the panel holding the focused Try again, or null when focus is elsewhere. */
export function focusedRetryPanel(root: ShadowRoot | null): string | null {
  const active = root?.activeElement;
  return active?.hasAttribute("data-first-read-retry")
    ? (active.closest("[data-test]")?.getAttribute("data-test") ?? null)
    : null;
}

function retryIn(root: ParentNode, ...panels: string[]): HTMLElement | null {
  return root.querySelector<HTMLElement>(
    panels.map((panel) => `[data-test=${panel}] [data-first-read-retry]`).join(", "),
  );
}

/** When the focused Try again in `panel` is gone, focus moves to the same panel's Try again drawn
 * in its place; else to the page panel's Try again if that panel took over the still-failing read;
 * from the page's panel, to a Try again left in the alerts' or network's own panel; otherwise to its
 * section's heading, or the page's when that is gone. */
export function refocusGoneRetry(root: ParentNode, panel: string, stillFailing: boolean): void {
  const same = retryIn(root, panel);
  if (same?.matches(":focus-within")) return;
  const target =
    same ??
    (stillFailing
      ? retryIn(root, "load-error")
      : panel === "load-error"
        ? retryIn(root, "alerts-unavailable", "network-load-error")
        : root.querySelector<HTMLElement>(
            panel === "network-load-error" ? "#network-title" : "h1",
          ));
  const next: (HTMLElement & { updateComplete?: Promise<unknown> }) | null =
    target ?? root.querySelector<HTMLElement>("h1");
  // A Try again drawn in this same update has not drawn its own button yet.
  void Promise.resolve(next?.updateComplete).then(() => next?.focus());
}
