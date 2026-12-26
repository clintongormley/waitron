import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { TableCodesLimits, TableCodesProvider } from "@waitron/dashboard-kit";
import { centsToDecimal, stringToCents } from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  typedMoney,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { priceField, wholeWithin } from "../widgets/form-fields.js";
import { settingsCard, settingsCardStyles } from "../widgets/settings-card.js";

/** What the fields hold, as typed. */
interface Draft {
  dishes: string;
  amount: string;
}

const draftOf = ({ dishes, cents }: TableCodesLimits): Draft => ({
  dishes: String(dishes),
  amount: centsToDecimal(cents),
});

const wholeDishes = (text: string) => wholeWithin(text, 1, Number.MAX_SAFE_INTEGER);

function centsAboveZero(text: string): number | null {
  const amount = typedMoney(text);
  return (amount !== null && stringToCents(amount)) || null;
}

const sameAmount = (a: string, b: string) => (typedMoney(a) ?? a) === (typedMoney(b) ?? b);

/** What holds in every zone. It reads and saves apart from the zones, so either may fail alone. */
@customElement("dashboard-table-codes-limits-card")
export class TableCodesLimitsCard extends LitElement {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    dashboardReadNoticeStyles,
    FirstListRead.styles,
    FirstListRead.insideCardStyles,
    css`
      :host {
        display: block;
      }
      .body {
        display: grid;
        gap: var(--wt-space-4);
      }
      .limits {
        display: grid;
        gap: var(--wt-space-3);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--wt-space-4);
        max-width: calc(var(--wt-modal-compact-width) - 2 * var(--wt-space-4));
      }
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
    `,
  ];

  @property({ attribute: false }) provider!: TableCodesProvider;

  @state() private draft?: Draft;
  @state() private readError?: { error: unknown };
  @state() private saving = false;
  @state() private error = "";
  readonly #feedback = new FormFeedback(this);
  readonly #firstRead = new FirstListRead(this, () => !this.draft && !this.readError);
  /** The limits the draft started from. */
  #read!: TableCodesLimits;
  /** The newest limits, held back from the fields while something is unsaved. */
  #latest?: TableCodesLimits;
  #scope?: DraftScope<Draft>;
  #stop?: () => void;
  /** Changes when the card is taken away, so that a late answer is dropped. */
  #visit = 0;

  override willUpdate(changed: PropertyValues) {
    if (changed.has("provider")) this.#forget();
    if (!this.#stop) this.#watch();
  }

  override disconnectedCallback() {
    this.#forget();
    super.disconnectedCallback();
  }

  #forget() {
    this.#visit++;
    this.#stop?.();
    this.#scope?.dispose();
    this.#stop = this.#scope = this.#latest = this.draft = this.readError = undefined;
    this.saving = false;
    this.error = "";
    this.#feedback.reset();
  }

  readonly #watch = () => {
    this.#stop?.();
    this.readError = undefined;
    this.#stop = this.provider.watchSettings((settings, error) => {
      this.readError = settings ? undefined : { error };
      if (settings) this.#received(settings.limits);
    });
  };

  #received(limits: TableCodesLimits) {
    // Not the same revision again: that would rewrite an amount being typed, such as 400 for 400.00.
    if (this.#latest && limits.revision <= this.#latest.revision) return;
    this.#latest = limits;
    if (!this.saving && !this.#scope?.isDirty()) this.#showLatest();
  }

  #showLatest() {
    this.#read = this.#latest!;
    this.draft = draftOf(this.#read);
    this.#feedback.reset();
    this.#scope ??= draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft!,
      snapshot: (draft) => draft,
      equal: (a, b) => a.dishes === b.dishes && sameAmount(a.amount, b.amount),
      restore: () => {
        this.error = "";
        this.#showLatest();
      },
    }).scope;
    this.#scope.commit(this.draft);
  }

  #edit(patch: Partial<Draft>) {
    if (!this.draft || this.saving) return;
    this.draft = { ...this.draft, ...patch };
    this.error = "";
    this.#scope!.changed();
    if (!this.#scope!.isDirty() && this.#read !== this.#latest) this.#showLatest();
  }

  #errors({ dishes, amount }: Draft): Partial<Record<keyof Draft, string>> {
    return {
      ...(wholeDishes(dishes) === null ? { dishes: t("backup.retention_invalid") } : {}),
      ...(centsAboveZero(amount) === null ? { amount: t("table_codes.amount_invalid") } : {}),
    };
  }

  async #save() {
    const { draft } = this;
    if (!draft || this.saving || saveActionState(this.#scope).unchanged) return;
    this.#feedback.press();
    const dishes = wholeDishes(draft.dishes);
    const cents = centsAboveZero(draft.amount);
    if (dishes === null || cents === null) {
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    this.saving = true;
    this.error = "";
    const visit = this.#visit;
    try {
      const { revision } = this.#read;
      const saved = await this.provider.saveLimits({ dishes, cents, revision });
      if (visit !== this.#visit) return;
      this.#received(saved);
      this.#showLatest();
    } catch (error) {
      if (visit !== this.#visit) return;
      const code = codeOf(error);
      if (code === "settings.out_of_date") await this.#mergeNewer(draft, visit);
      else this.error = codeMessage(code);
    } finally {
      if (visit === this.#visit) this.saving = false;
    }
  }

  /** Keeps what this person changed, and lets the rest take the values somebody else saved. */
  async #mergeNewer(mine: Draft, visit: number) {
    try {
      const { limits } = await this.provider.readSettings();
      if (visit !== this.#visit) return;
      const before = draftOf(this.#read);
      this.#received(limits);
      this.#showLatest();
      const theirs = this.draft!;
      this.draft = {
        dishes: mine.dishes === before.dishes ? theirs.dishes : mine.dishes,
        amount: sameAmount(mine.amount, before.amount) ? theirs.amount : mine.amount,
      };
      this.#scope!.changed();
      this.error = t("printers.venue_stale");
    } catch (failure) {
      if (visit === this.#visit) this.error = codeMessage(codeOf(failure));
    }
  }

  #limits(draft: Draft, errors: Partial<Record<keyof Draft, string>>) {
    return html`<div class="limits" role="group" aria-labelledby="limits">
      <span id="limits">${t("table_codes.limits")}</span>
      <div
        class="pair"
        @keydown=${(event: KeyboardEvent) =>
          submitOnEnter(event, this.renderRoot.querySelector("wt-form-actions wt-button"))}
      >
        <wt-number-stepper
          required
          name="dishes"
          label=${t("table_codes.dishes")}
          .value=${draft.dishes}
          .min=${1}
          .decreaseLabel=${(label: string) => fill("action.decrease", { label })}
          .increaseLabel=${(label: string) => fill("action.increase", { label })}
          .error=${errors.dishes ?? ""}
          ?disabled=${this.saving}
          @focusout=${() => this.#feedback.leaveNumber("dishes")}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            this.#feedback.editNumber("dishes");
            this.#edit({ dishes: event.detail.value });
          }}
        ></wt-number-stepper>
        ${priceField(
          {
            busy: this.saving,
            locales: [],
            numberFeedback: this.#feedback,
            error: () => errors.amount ?? "",
          },
          "amount",
          t("table_codes.amount"),
          draft.amount,
          (amount) => this.#edit({ amount }),
          true,
        )}
      </div>
    </div>`;
  }

  #form(draft: Draft) {
    const errors = this.#feedback.validation(this.#errors(draft));
    const action = saveActionState(this.#scope);
    return html`<div class="body">
      ${this.#limits(draft, errors)}
      <wt-form-actions .error=${this.error}>
        <wt-button
          variant=${action.variant}
          ?loading=${this.saving}
          ?disabled=${this.saving || action.unchanged || Object.keys(errors).length > 0}
          @click=${() => void this.#save()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </div>`;
  }

  override render() {
    const { draft, readError } = this;
    return settingsCard({
      id: "every-zone",
      heading: t("table_codes.every_zone"),
      action: nothing,
      editing: this.#scope?.isDirty() ?? false,
      body: html`${
        readError
          ? dashboardReadNotice(readError.error, this.#watch, t("table_codes.load_failed"))
          : nothing
      }${draft ? this.#form(draft) : readError ? nothing : this.#firstRead.render()}`,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-limits-card": TableCodesLimitsCard;
  }
}
