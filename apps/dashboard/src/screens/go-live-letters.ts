import { css, type ReactiveControllerHost } from "lit";
import { tidyLetters } from "@waitron/shared";
import {
  lettersError,
  sharedTaxIdFields,
  type SharedTaxId,
} from "@waitron/ui/src/shared-tax-id-fields.js";
import { currentLocale } from "../i18n/t.js";
import { switchHintStyles, switchWithHint } from "../widgets/switch-hint.js";

/** Whether another venue shares the tax ID, and what this one's invoice numbers start with, on the
 * Go live page. What is typed is kept while the switch is off. */
export class GoLiveLetters {
  static readonly styles = css`
    ${switchHintStyles}
    .switch-with-hint {
      margin-block: var(--wt-space-2);
    }
    .switch-with-hint:has(.switch-hint) {
      margin-block-end: var(--wt-space-3);
    }
    wt-input.field {
      margin-block-end: var(--wt-space-4);
    }
  `;
  /** Go live failed: the page starts again with what was pressed, here or on another page. */
  failed = false;
  readonly #host: ReactiveControllerHost;
  readonly #changed: () => void;
  #given = "";
  #held?: SharedTaxId;

  constructor(host: ReactiveControllerHost, changed: () => void) {
    this.#host = host;
    this.#changed = changed;
  }

  /** `given` is the box's. What the page shows stays, whatever a later reading gives, except after a
   * failure that the box still knows of. */
  open(given: string, boxKnowsFailure = false): void {
    if (this.failed && boxKnowsFailure) this.#held = undefined;
    this.failed = false;
    this.#given = given;
    this.#held ??= { on: given !== "", letters: given };
  }

  /** Back to the box's. */
  restore(): void {
    this.#held = undefined;
    this.open(this.#given);
    this.#host.requestUpdate();
  }

  forget(): void {
    this.#held = undefined;
  }

  /** What the press sends: `""` while the switch is off. */
  get sent(): string {
    return this.#held?.on ? tidyLetters(this.#held.letters) : "";
  }

  /** Whether the page shows other than the box gave. */
  get edited(): boolean {
    return (
      this.#held !== undefined &&
      (this.#held.on !== (this.#given !== "") || this.sent !== this.#given)
    );
  }

  /** `""` when they can be used, or the switch is off. */
  get error(): string {
    return this.#held?.on ? lettersError(this.#held.letters, currentLocale()) : "";
  }

  /** Not a change to the draft: reporting one here would close the unsaved-changes question, whose
   * opening takes the focus from the field. */
  tidy(): void {
    this.#held &&= { ...this.#held, letters: tidyLetters(this.#held.letters) };
    this.#host.requestUpdate();
  }

  render(attempted: boolean, disabled: boolean) {
    return sharedTaxIdFields({
      value: this.#held ?? { on: false, letters: "" },
      error: attempted ? this.error : "",
      locale: currentLocale(),
      disabled,
      change: (next) => {
        this.#held = next;
        this.#host.requestUpdate();
        this.#changed();
      },
      onLeave: () => this.tidy(),
      withLine: switchWithHint,
    });
  }
}
