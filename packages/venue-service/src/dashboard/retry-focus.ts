import type { WtButton } from "@waitron/ui";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { LitElement, ReactiveController } from "lit";

const focusLost = () => {
  const focused = deepActiveElement();
  return focused === null || focused === document.body;
};

/**
 * Keeps the keyboard on the Try again of a screen whose one failed-load panel is drawn either in
 * the page or by its `wt-data-table`, and takes it to the heading once the panel has gone.
 */
export class RetryFocus implements ReactiveController {
  /** The keyboard was on Try again as a draw began, and has not been placed since. */
  #owed = false;
  #draw = 0;

  constructor(
    private readonly host: LitElement,
    private readonly heading = "h1",
  ) {
    host.addController(this);
  }

  hostDisconnected(): void {
    this.#owed = false;
  }

  hostUpdate(): void {
    const focused = deepActiveElement();
    const button = this.#button();
    this.#owed = (button !== undefined && composedContains(button, focused)) || this.#owed;
  }

  hostUpdated(): void {
    if (this.#owed) void this.#place(++this.#draw);
  }

  get #table(): LitElement | null {
    return this.host.renderRoot.querySelector<LitElement>("wt-data-table");
  }

  #button(): WtButton | undefined {
    for (const root of [this.host.renderRoot, this.#table?.shadowRoot]) {
      const button = root?.querySelector<WtButton>("[data-first-read-retry]");
      if (button) return button;
    }
    return undefined;
  }

  async #place(draw: number): Promise<void> {
    // The table draws its panel in its own update, after the screen's.
    await this.#table?.updateComplete;
    // A later draw places the keyboard itself: a Try again found now may be about to go.
    if (draw !== this.#draw || !this.#owed) return;
    this.#owed = false;
    if (!focusLost()) return;
    const button = this.#button();
    const heading = this.host.renderRoot.querySelector<HTMLElement>(this.heading);
    if (button) button.focus();
    else if (heading) focusAsHeading(heading);
    else this.host.renderRoot.querySelector("wt-modal")?.focusHeading();
  }
}
