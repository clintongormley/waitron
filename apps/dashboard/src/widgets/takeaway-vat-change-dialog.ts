import { EMPTY_REQUIRED } from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatAbsoluteDate, formatDayAndMonth } from "@waitron/shared";
import { isCalendarDate, type TakeawayVatChange } from "@waitron/shared";
import {
  baseStyles,
  bottomMessage,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { vatRateText } from "../i18n/domain.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";

type Field = keyof TakeawayVatChange;

/** A day before `today` is sent as a correction (plan D11). */
export type TakeawayVatSave = TakeawayVatChange & { correction?: true };

const REFUSAL_FIELDS: Readonly<Record<string, Field>> = {
  rate: "rate",
  takeawayVatRate: "rate",
  from: "from",
  takeawayVatFrom: "from",
};

const ALL_CLEARED: ReadonlySet<Field | "bottom"> = new Set(["rate", "from", "bottom"]);

@customElement("dashboard-takeaway-vat-change-dialog")
export class TakeawayVatChangeDialog extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-3);
        width: var(--wt-form-max-width);
        max-width: 100%;
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  /** Set by the host while its request runs. */
  @property({ type: Boolean }) busy = false;
  @property() productName = "";
  /** How many products the change is for; 0 names `productName` instead. */
  @property({ type: Number }) count = 0;
  @property({ attribute: false }) rates: readonly string[] = [];
  /** The first day the change may start, `YYYY-MM-DD` in the venue's calendar; null while the
   * venue's day is unknown, when the dialog saves nothing rather than take the browser's day. */
  @property({ attribute: false }) earliest: string | null = null;
  /** The venue's day; a From before it records a correction. Null refuses every day before
   * `earliest`. A day from `today` up to `earliest` is refused as today's. */
  @property({ attribute: false }) today: string | null = null;
  /** The first day a change already set starts after today, named in the past-day note. */
  @property({ attribute: false }) until: string | null = null;
  @property() note = "";
  /** Drawn before `note` unless the day is before today, when the past-day note replaces it. */
  @property() sameDayNote = "";
  /** The error the host's request was refused with; null clears it. The host sets `busy` in its
   * `takeaway-vat-save` listener, before the request, so a second press sends nothing. */
  @property({ attribute: false }) refusal: unknown = null;
  /** The host's own sentence for the bottom message, such as why it sent nothing. */
  @property() message = "";

  @state() private draft: TakeawayVatChange = { rate: "", from: "" };
  /** The parts of `refusal` no longer shown: the field it names once edited, the bottom message
   * once anything is edited, and both once the dialog closes. A new `refusal` shows again. */
  @state() private refusalCleared: ReadonlySet<Field | "bottom"> = new Set();
  /** Set when the venue's day moved past a From that was not before today when chosen. */
  @state() private dayMoved = false;
  #fromTouched = false;
  /** A correction is sent only for a From that was before today when it was chosen, so a day
   * change while the dialog is open never turns a change into a permanent correction (plan D11).
   * A From chosen while the venue's day is unknown is judged when the day arrives. */
  #chosenPast = false;
  #judged = false;
  #scope?: DraftScope<TakeawayVatChange>;
  #leave?: LeaveCoordinator;
  readonly #feedback = new FormFeedback(this);

  /** Put back, it would draw a fresh draft under a dialog still marked open, so it closes. */
  override disconnectedCallback(): void {
    this.#release();
    if (this.open) {
      this.open = false;
      this.#closed();
    }
    super.disconnectedCallback();
  }

  #closed(): void {
    this.dispatchEvent(new CustomEvent("takeaway-vat-close", { bubbles: true, composed: true }));
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) this.refusalCleared = new Set();
    if (!this.open) {
      this.#release();
      return;
    }
    if (this.isConnected && !this.#scope) {
      const initial = { rate: "", from: this.earliest ?? "" };
      this.draft = initial;
      const { coordinator, scope } = draftScopeFor<TakeawayVatChange>(this, {
        id: this,
        current: () => this.draft,
        snapshot: (draft) => ({ ...draft }),
        equal: (a, b) => a.rate === b.rate && a.from === b.from,
        restore: (draft) => {
          this.draft = { ...draft };
          this.#chosenPast = false;
          this.#judged = this.today !== null;
          this.dayMoved = false;
          this.refusalCleared = ALL_CLEARED;
          this.#feedback.reset();
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      this.#judged = this.today !== null;
      scope.commit(initial);
    } else if (changed.has("earliest") && this.earliest && !this.#fromTouched) {
      this.#scope?.commit({ rate: "", from: this.earliest });
      this.draft = { ...this.draft, from: this.earliest };
      this.#scope?.changed();
    }
    if (this.#scope && changed.has("today")) this.#todayChanged();
  }

  #todayChanged(): void {
    if (this.today === null) return;
    if (!this.#judged) {
      this.#judged = true;
      this.#chosenPast = this.#isPast();
    } else if (this.#isPast() && !this.#chosenPast) {
      this.draft = { ...this.draft, from: "" };
      this.dayMoved = true;
      this.#scope?.changed();
    }
  }

  /** Commits what was sent, so closing asks nothing, and closes the dialog. */
  closeSaved(sent: TakeawayVatChange): void {
    this.#scope?.commit(sent);
    this.#dialog()?.closeAfter("saved");
  }

  #release(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#fromTouched = false;
    this.#chosenPast = false;
    this.#judged = false;
    this.dayMoved = false;
    if (this.refusalCleared !== ALL_CLEARED) this.refusalCleared = ALL_CLEARED;
    this.#feedback.reset();
  }

  #dialog(): WtDialog | null {
    return this.renderRoot.querySelector<WtDialog>("wt-dialog");
  }

  #fromWords(): string {
    if (!this.earliest) return t("takeaway_vat_change.day_required");
    return fill("takeaway_vat_change.too_early", {
      day: formatAbsoluteDate(this.earliest, currentLocale()),
    });
  }

  #isPast(): boolean {
    const { from } = this.draft;
    return this.today !== null && isCalendarDate(from) && from < this.today;
  }

  #pastNote(): string {
    if (!this.#isPast() || !this.rates.includes(this.draft.rate)) return "";
    const locale = currentLocale();
    const words = {
      day: formatAbsoluteDate(this.draft.from, locale),
      rate: vatRateText(this.draft.rate),
      since: formatDayAndMonth(this.draft.from, locale),
    };
    return this.until
      ? fill("takeaway_vat_change.past_note_until", {
          ...words,
          until: formatAbsoluteDate(this.until, locale),
        })
      : fill("takeaway_vat_change.past_note", words);
  }

  #fromRefusalWords(refusal: unknown): string {
    if (this.#isPast()) return t("takeaway_vat_change.no_longer_past");
    return codeOf(refusal) === "product.invalid" &&
      this.earliest &&
      this.draft.from >= this.earliest
      ? t("takeaway_vat_change.later_day")
      : this.#fromWords();
  }

  /** A partial native date reaches the dialog as an empty value. */
  #ownErrors(): Partial<Record<Field, string>> {
    const errors: Partial<Record<Field, string>> = {};
    if (!this.draft.rate) errors.rate = EMPTY_REQUIRED;
    else if (!this.rates.includes(this.draft.rate))
      errors.rate = t("takeaway_vat_change.rate_required");
    if (!this.draft.from && !this.dayMoved) errors.from = EMPTY_REQUIRED;
    else if (!isCalendarDate(this.draft.from))
      errors.from = t(
        this.dayMoved ? "takeaway_vat_change.day_moved" : "takeaway_vat_change.day_required",
      );
    else if (!this.#isPast() && this.earliest && this.draft.from < this.earliest)
      errors.from =
        this.today !== null && this.draft.from >= this.today
          ? t("takeaway_vat_change.today_refused")
          : this.#fromWords();
    return errors;
  }

  /** The refusal still shown: under the field it names, in that field's own sentence, or as the
   * bottom message in its code's words. */
  #refusalShown(): { field?: Field; words: string } | null {
    const refusal = this.refusal;
    if (refusal === null || refusal === undefined) return null;
    const named = paramsOf(refusal)?.field;
    const field = typeof named === "string" ? REFUSAL_FIELDS[named] : undefined;
    if (field)
      return this.refusalCleared.has(field)
        ? null
        : {
            field,
            words:
              field === "from"
                ? this.#fromRefusalWords(refusal)
                : t("takeaway_vat_change.rate_required"),
          };
    if (this.refusalCleared.has("bottom")) return null;
    return { words: codeMessage(codeOf(refusal), currentLocale(), paramsOf(refusal)) };
  }

  #disabled(): boolean {
    return (
      this.busy ||
      this.earliest === null ||
      saveActionState(this.#scope).unchanged ||
      (this.#feedback.attempted && Object.keys(this.#ownErrors()).length > 0)
    );
  }

  #change(event: CustomEvent<{ value: string }>, field: Field): void {
    event.stopPropagation();
    if (this.busy) return;
    this.draft = { ...this.draft, [field]: event.detail.value };
    if (field === "from") {
      this.#fromTouched = true;
      this.#judged = this.today !== null;
      this.#chosenPast = this.#isPast();
      this.dayMoved = false;
    }
    this.refusalCleared = new Set([...this.refusalCleared, field, "bottom"]);
    this.#scope?.changed();
  }

  #save(): void {
    if (!this.open || this.#disabled()) return;
    this.#feedback.press();
    if (Object.keys(this.#ownErrors()).length) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    this.refusalCleared = ALL_CLEARED;
    this.dispatchEvent(
      new CustomEvent<TakeawayVatSave>("takeaway-vat-save", {
        detail:
          this.#isPast() && this.#chosenPast
            ? { ...this.draft, correction: true }
            : { ...this.draft },
        bubbles: true,
        composed: true,
      }),
    );
  }

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (!this.#leave ||
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded");

  #subject(): string {
    if (this.count === 0) return this.productName;
    return this.count === 1
      ? t("takeaway_vat_change.count_one")
      : fill("takeaway_vat_change.count", { count: String(this.count) });
  }

  override render() {
    const refusal = this.#refusalShown();
    const errors: Partial<Record<Field, string>> = {
      ...(this.#feedback.attempted
        ? this.#ownErrors()
        : this.dayMoved
          ? { from: t("takeaway_vat_change.day_moved") }
          : {}),
      ...(refusal?.field ? { [refusal.field]: refusal.words } : {}),
    };
    const bottom = bottomMessage(
      refusal && !refusal.field ? refusal.words : "",
      this.message,
      this.open && this.earliest === null ? t("takeaway_vat_change.day_unknown") : "",
    );
    const disabled = this.#disabled();
    const pastNote = this.#pastNote();
    const note = [this.#isPast() ? "" : this.sameDayNote, this.note].filter(Boolean).join(" ");
    const action = saveActionState(this.#scope);
    return html`<wt-dialog
      heading=${t("takeaway_vat_change.heading")}
      .open=${this.open}
      .dismissible=${!this.busy}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        this.#release();
        this.open = false;
        this.#closed();
      }}
    >
      ${
        this.open
          ? html`<div
              class="fields"
              @keydown=${(event: KeyboardEvent) => {
                submitOnEnter(
                  event,
                  this.renderRoot.querySelector<HTMLElement>("[data-test=takeaway-vat-save]"),
                );
                // Enter in a field is this dialog's even while Save is off, never a form's around it.
                if (event.key === "Enter" && event.composedPath()[0] instanceof HTMLInputElement)
                  event.stopPropagation();
              }}
            >
              <p data-test="takeaway-vat-subject">${this.#subject()}</p>
              <wt-combobox
                name="takeawayVatRate"
                required
                label=${t("takeaway_vat_change.rate")}
                placeholder=${t("editor.choose")}
                .options=${this.rates.map((rate) => ({ value: rate, label: vatRateText(rate) }))}
                .value=${this.draft.rate}
                .error=${errors.rate ?? ""}
                ?disabled=${this.busy}
                @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change(event, "rate")}
              ></wt-combobox>
              <wt-input
                name="takeawayVatFrom"
                type="date"
                .badInputMessage=${t("takeaway_vat_change.day_required")}
                required
                label=${t("takeaway_vat_change.from")}
                .value=${this.draft.from}
                .error=${errors.from ?? ""}
                ?disabled=${this.busy}
                @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change(event, "from")}
              ></wt-input>
              ${note ? html`<p data-test="takeaway-vat-note">${note}</p>` : nothing}
              ${
                pastNote
                  ? html`<wt-banner
                      data-test="takeaway-vat-past-note"
                      tone="info"
                      .message=${pastNote}
                    ></wt-banner>`
                  : nothing
              }
            </div>`
          : nothing
      }
      <wt-form-actions slot="footer" .error=${bottom}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.#dialog()?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="takeaway-vat-save"
          variant=${action.variant}
          ?loading=${this.busy}
          ?disabled=${disabled}
          @click=${() => this.#save()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-takeaway-vat-change-dialog": TakeawayVatChangeDialog;
  }
}
