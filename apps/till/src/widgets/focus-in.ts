import type { ReactiveElement } from "lit";

/** Focuses the first of `selectors` found in `host` once it has rendered, entering a top bar's
 * back control. */
export async function focusIn(
  host: ReactiveElement,
  selectors: string | readonly string[],
  options?: FocusOptions,
): Promise<void> {
  await host.updateComplete;
  for (const selector of typeof selectors === "string" ? [selectors] : selectors) {
    let found = host.shadowRoot?.querySelector<HTMLElement>(selector);
    if (found?.localName === "wt-top-bar") {
      await (found as ReactiveElement).updateComplete;
      found = found.shadowRoot!.querySelector<HTMLElement>("wt-button");
    }
    if (found === null || found === undefined) continue;
    await (found as Partial<ReactiveElement>).updateComplete;
    return found.focus(options);
  }
}
