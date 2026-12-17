import type { WtButton } from "@waitron/ui";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { LitElement, ReactiveController } from "lit";

const focusLost = () => {
  const focused = deepActiveElement();
  return focused === null || focused === document.body;
};

/** A redraw can replace the panel or reveal a heading inside a newly mounted list. */
export class RetryFocus implements ReactiveController {
  /** The keyboard was on Try again as a draw began, and has not been placed since. */
  #owed = false;
  #draw = 0;

  constructor(
    private readonly host: LitElement,
    private readonly heading: string | (() => Promise<HTMLElement | null | undefined>) = "h1",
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
    if (button) return button.focus();
    const heading =
      typeof this.heading === "string"
        ? this.host.renderRoot.querySelector<HTMLElement>(this.heading)
        : await this.heading();
    if (draw !== this.#draw || !focusLost()) return;
    if (heading) focusAsHeading(heading);
    else this.host.renderRoot.querySelector("wt-modal")?.focusHeading();
  }
}
