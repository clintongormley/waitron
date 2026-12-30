import { css, type ReactiveControllerHost } from "lit";
import { tidyLetters } from "@waitron/shared";
import {
  lettersError,
  sharedTaxIdFields,
  type SharedTaxId,
} from "@waitron/ui/src/shared-tax-id-fields.js";
import { switchHintStyles, switchWithHint } from "../widgets/switch-hint.js";
import { fieldFeedbackStyles } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { paramsOf } from "../i18n/codes.js";
import { GoLiveMatches, type TaxIdMatch } from "./go-live-matches.js";
import { currentLocale, fill, t } from "../i18n/t.js";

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
    ${fieldFeedbackStyles}
    .switch-with-hint:has(wt-switch[invalid]) {
      margin-block-end: 0;
    }
    .settings-card .error {
      margin-block: var(--wt-space-1) var(--wt-space-4);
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
  #initialOn = false;
  #matches = new GoLiveMatches();
  clash?: TaxIdMatch;
  #held?: SharedTaxId;

  constructor(host: ReactiveControllerHost, changed: () => void) {
    this.#host = host;
    this.#changed = changed;
  }

  /** `given` is the box's. What the page shows stays, whatever a later reading gives, except after a
   * failure that the box still knows of. */
  open(
    { letters: given, taxId }: { letters: string; taxId: string },
    api: DashboardApi,
    boxKnowsFailure = false,
  ): void {
    this.clash = undefined;
    const matches = this.#matches;
    void matches
      .read(taxId, async () => api.getGoLiveMatches())
      .then(() => {
        if (matches === this.#matches && this.#held && !matches.touched) {
          this.#initialOn = this.#given !== "" || matches.suggested;
          this.#held = { ...this.#held, on: this.#initialOn };
          this.#host.requestUpdate();
        }
      });
    if (this.failed && boxKnowsFailure) this.#held = undefined;
    this.failed = false;
    this.#given = given;
    if (!this.#held) this.#initialOn = given !== "";
    this.#held ??= { on: this.#initialOn, letters: given };
  }

  /** Back to the box's. */
  restore(): void {
    this.clash = undefined;
    this.#held = { on: this.#initialOn, letters: this.#given };
    this.#host.requestUpdate();
  }

  forget(): void {
    this.#matches = new GoLiveMatches();
    this.clash = undefined;
    this.#held = undefined;
  }

  /** What the press sends: `""` while the switch is off. */
  get sent(): string {
    return this.#held?.on ? tidyLetters(this.#held.letters) : "";
  }

  /** Whether the page shows other than the box gave. */
  get edited(): boolean {
    return (
      this.#held !== undefined && (this.#held.on !== this.#initialOn || this.sent !== this.#given)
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

  // A second press goes to the box because the other venue may have changed.
  blocked(): boolean {
    this.#matches.touched = true;
    if (this.error) return true;
    this.clash = this.clash ? undefined : this.#matches.taken(this.sent);
    return !!this.clash;
  }

  remember(error: unknown): TaxIdMatch {
    const params = paramsOf(error);
    const venue = {
      name: typeof params?.name === "string" ? params.name : null,
      letters:
        params && "letters" in params && typeof params.letters === "string"
          ? params.letters
          : this.sent,
    };
    this.#matches.refused(venue);
    return venue;
  }

  refused(error: unknown, page: { letters: string; taxId: string }, api: DashboardApi): void {
    this.failed = true;
    this.#matches.touched = true;
    this.open(page, api, true);
    this.clash = this.remember(error);
    this.#host.requestUpdate();
  }

  #message(): string {
    if (!this.clash) return "";
    const { name: venue, letters } = this.clash;
    if (letters)
      return venue
        ? fill("go_live.prefix_taken", { venue, letters })
        : fill("go_live.prefix_taken_unnamed", { letters });
    return venue
      ? fill("go_live.shared_off_refused", { venue })
      : t("go_live.shared_off_refused_unnamed");
  }

  render(attempted: boolean, disabled: boolean) {
    return sharedTaxIdFields({
      value: this.#held ?? { on: false, letters: "" },
      error: attempted && this.#held?.on ? this.error || this.#message() : "",
      switchError: attempted && !this.#held?.on ? this.#message() : "",
      locale: currentLocale(),
      disabled,
      change: (next) => {
        this.#matches.touched = true;
        this.clash = undefined;
        this.#held = next;
        this.#host.requestUpdate();
        this.#changed();
      },
      onLeave: () => this.tidy(),
      withLine: switchWithHint,
    });
  }
}
