import { css, html, nothing, type ReactiveControllerHost } from "lit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { lettersFault, tidyLetters } from "@waitron/shared";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import { fill, t } from "../i18n/t.js";

/** Whether another venue shares the tax ID, and what this one's invoice numbers start with, on the
 * Go live page. What is typed is kept while the switch is off. */
export class GoLiveLetters {
  static readonly styles = css`
    .shared-tax-id {
      display: flex;
      margin-block: var(--wt-space-2);
    }
    .shared-tax-id.on {
      margin-block-end: 0;
    }
    .settings-card .letters-why {
      margin-block-end: var(--wt-space-3);
      color: var(--wt-color-text-muted);
    }
    .letters {
      margin-block-end: var(--wt-space-4);
    }
  `;
  /** Go live failed: the page starts again with what was pressed, here or on another page. */
  failed = false;
  readonly #host: ReactiveControllerHost;
  readonly #changed: () => void;
  #given = "";
  #held?: { on: boolean; letters: string };

  constructor(host: ReactiveControllerHost, changed: () => void) {
    this.#host = host;
    this.#changed = changed;
  }

  /** `given` is the box's. Once the page shows some they stay, whatever a later reading gives,
   * except after a failure that the box still knows of. */
  open(given = "", boxKnowsFailure = false): void {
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

  /** What the press sends: nothing while the switch is off. */
  get sent(): { letters?: string } {
    return this.#held?.on ? { letters: tidyLetters(this.#held.letters) } : {};
  }

  /** Whether the page shows other than the box gave. */
  get edited(): boolean {
    return this.#held !== undefined && this.sent.letters !== (this.#given || undefined);
  }

  /** `""` when they can be used, or the switch is off. */
  get error(): string {
    const { letters } = this.sent;
    const fault = letters === undefined ? undefined : lettersFault(letters);
    if (fault === undefined) return "";
    if (fault === "empty") return EMPTY_REQUIRED;
    if (fault === "long") return t("go_live.letters_long");
    return fill("go_live.letters_character", fault);
  }

  tidy(): void {
    this.#set({ letters: tidyLetters(this.#held?.letters ?? "") });
  }

  #set(change: { on?: boolean; letters?: string }): void {
    this.#held = { on: false, letters: "", ...this.#held, ...change };
    this.#host.requestUpdate();
    this.#changed();
  }

  render(attempted: boolean, disabled: boolean) {
    const { on = false, letters = "" } = this.#held ?? {};
    const why = on ? t("go_live.shared_tax_id_why") : "";
    const error = attempted ? this.error : "";
    return html`<wt-switch
        class=${on ? "shared-tax-id on" : "shared-tax-id"}
        name="sharedTaxId"
        label=${t("go_live.shared_tax_id")}
        description=${why}
        .checked=${on}
        ?disabled=${disabled}
        @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
          event.stopPropagation();
          this.#set({ on: event.detail.checked });
        }}
      ></wt-switch>
      ${
        on
          ? html`<p class="letters-why" aria-hidden="true">${why}</p>
              <wt-input
                class="letters"
                name="invoiceNumberPrefix"
                autocomplete="off"
                autocapitalize="characters"
                autocorrect="off"
                spellcheck="false"
                label=${t("go_live.letters")}
                hint=${t("go_live.letters_example")}
                required
                ?disabled=${disabled}
                ?invalid=${error !== ""}
                error=${error}
                .value=${letters}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  this.#set({ letters: event.detail.value });
                }}
                @focusout=${() => this.tidy()}
              ></wt-input>`
          : nothing
      }`;
  }
}
