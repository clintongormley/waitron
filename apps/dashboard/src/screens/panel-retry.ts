import type { WtButton } from "@waitron/ui";
import type { LitElement, ReactiveController } from "lit";

/**
 * Try again for a screen that shows any of its failed reads in one panel: one retry at a time, out
 * until `read` settles. The panel can move meanwhile, into or out of a table that draws its own.
 * Wherever it is, its Try again is busy, and a keyboard user who was on it goes there with it.
 */
export class PanelRetry implements ReactiveController {
  #run: Promise<void> | null = null;
  /** The keyboard is on Try again, or was until a draw took the button away. */
  #focused = false;
  #drawnOut = false;
  #carried?: Promise<void>;

  /** `panels` selects what can draw the panel: its wrappers, and the tables with their own. */
  constructor(
    private readonly host: LitElement,
    private readonly panels: string,
    private readonly read: () => Promise<unknown>,
  ) {
    host.addController(this);
  }

  get out(): boolean {
    return this.#run !== null;
  }

  readonly start = (): Promise<void> => (this.#run ??= this.#retry());

  async #retry(): Promise<void> {
    try {
      await this.read();
      // The pressed button looks for its focus once this settles, so the last move comes first.
      this.host.requestUpdate();
      await this.host.updateComplete;
      await this.#carried;
    } finally {
      this.#run = null;
      this.host.requestUpdate();
    }
  }

  hostUpdate(): void {
    this.#focused =
      this.out &&
      (this.#button()?.matches(":focus-within") === true || (this.#focused && this.#focusLost));
  }

  hostUpdated(): void {
    if (this.out || this.#drawnOut) this.#carried = this.#carry(this.#focused);
    this.#drawnOut = this.out;
  }

  get #focusLost(): boolean {
    return this.host.ownerDocument.activeElement === this.host.ownerDocument.body;
  }

  #button(): WtButton | null {
    for (const at of this.host.renderRoot.querySelectorAll(this.panels)) {
      const button = (at.shadowRoot ?? at).querySelector<WtButton>("[data-first-read-retry]");
      if (button) return button;
    }
    return null;
  }

  async #carry(focused: boolean): Promise<void> {
    // A table draws its panel in its own update, after the screen's.
    await Promise.all(
      Array.from(
        this.host.renderRoot.querySelectorAll<LitElement>(this.panels),
        (at) => at.updateComplete,
      ),
    );
    const button = this.#button();
    if (!button) return;
    button.loading = this.out;
    await button.updateComplete;
    if (focused && this.#focusLost) button.focus();
    this.#focused = false;
  }
}
