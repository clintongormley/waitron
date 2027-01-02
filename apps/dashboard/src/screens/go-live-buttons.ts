import { buttonsOverflow } from "@waitron/ui-core/button-row-style";
import type { LitElement } from "lit";
import type { WtButton, WtFormActions } from "@waitron/ui";

/** Whether the row's buttons do not fit on one line. Measures each at the width of its own words,
 * which is the same stacked or not. */
export async function mustStack(row: WtFormActions): Promise<boolean> {
  const buttons = [...row.querySelectorAll<WtButton>("wt-button")];
  await Promise.all([row, ...buttons].map((drawn) => drawn.updateComplete));
  const line = row.renderRoot.querySelector("[data-actions]")!;
  return buttonsOverflow(line, buttons);
}

/** Calls `back` once, when the person is next back in this tab. */
export function onceBack(back: () => void): void {
  const stop = new AbortController();
  const { signal } = stop;
  const look = () => {
    if (document.visibilityState !== "visible") return;
    stop.abort();
    back();
  };
  document.addEventListener("visibilitychange", look, { signal });
  // A tab opened in a window beside this one never hides it.
  window.addEventListener("focus", look, { signal });
}

export async function focusMainButton(screen: LitElement): Promise<void> {
  await screen.updateComplete;
  screen.renderRoot.querySelector<HTMLElement>("wt-button[variant=primary]")?.focus();
}

export const beforeAskingAgain = () => new Promise((done) => setTimeout(done, 2_000));
