import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  isUnreachableReadError,
  makeT,
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesPayment,
  type TableCodesProvider,
  type TableCodesSettings,
  type VenueConnectionFailure,
} from "@waitron/dashboard-kit";
import { centsToDecimal, stringToCents } from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  typedMoney,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { priceField, switchField, wholeWithin, type FieldContext } from "../widgets/form-fields.js";
import { settingsCard, settingsCardStyles } from "../widgets/settings-card.js";
import { CARD_PROVIDERS_PATH } from "./modules-screen.js";

/** A signed-in account change can redraw the page, so the unsaved changes cross it as a hand-over. */
const CARRIED_CHANGES = "table-codes.limits-changes";

/** What the fields hold, as typed. */
interface Draft {
  dishes: string;
  amount: string;
  phonePayment: boolean;
}

/** The two halves, each read and saved with its own revision, in the order they are saved. */
const HALVES = ["limits", "payment"] as const;
type Half = (typeof HALVES)[number];
const FIELDS: Record<Half, readonly (keyof Draft)[]> = {
  limits: ["dishes", "amount"],
  payment: ["phonePayment"],
};

const draftOf = ({ limits, payment }: TableCodesSettings): Draft => ({
  dishes: String(limits.dishes),
  amount: centsToDecimal(limits.cents),
  phonePayment: payment.phonePayment,
});

export const canOffer = ({ card, email }: TableCodesPayment) => card && email;

const wholeDishes = (text: string) => wholeWithin(text, 1, Number.MAX_SAFE_INTEGER);

function centsAboveZero(text: string): number | null {
  const amount = typedMoney(text);
  return (amount !== null && stringToCents(amount)) || null;
}

const sameAmount = (a: string, b: string) => (typedMoney(a) ?? a) === (typedMoney(b) ?? b);

const changes = (from: Draft, to: Draft): Partial<Draft> => ({
  ...(to.dishes === from.dishes ? {} : { dishes: to.dishes }),
  ...(sameAmount(to.amount, from.amount) ? {} : { amount: to.amount }),
  ...(to.phonePayment === from.phonePayment ? {} : { phonePayment: to.phonePayment }),
});

/** Payments-sumup names its own connection; its words are registered with its panel. */
const sumUpWord = makeT<"payments.sumup.connect_heading">();

export function missingPayment(
  payment: TableCodesPayment,
  openPage: TableCodesLimitsCard["openPage"],
) {
  function missing(label: string, path: string, ...permissions: string[]) {
    return html`<wt-button
      variant="secondary"
      href=${path}
      data-own-click
      @click=${(event: MouseEvent) => openPage(event, path, ...permissions)}
      >${label}</wt-button
    >`;
  }

  return html`<div class="group" role="group" aria-labelledby="payment">
    <span id="payment">${t("table_codes.phone_payment_needs")}</span>
    <div class="buttons">
      ${
        payment.card
          ? nothing
          : missing(
              sumUpWord("payments.sumup.connect_heading"),
              CARD_PROVIDERS_PATH,
              "hardware.manage",
            )
      }${payment.email ? nothing : missing(t("table_codes.set_up_email"), "/email", "person.manage", "system.manage")}
    </div>
  </div>`;
}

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
      .group {
        display: grid;
        gap: var(--wt-space-3);
      }
      .buttons {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
      }
      .warnings span {
        display: block;
        margin-block: var(--wt-space-3);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: start;
        gap: var(--wt-space-4);
        max-width: calc(var(--wt-modal-compact-width) - 2 * var(--wt-space-4));
      }
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
    `,
  ];

  @property({ attribute: false }) onPayment?: (payment: TableCodesPayment) => void;
  @property({ attribute: false }) payFirstZones: string[] = [];
  @property({ attribute: false }) provider!: TableCodesProvider;
  /** Opens another page, after a sign-in for each of its permissions this person lacks. */
  @property({ attribute: false }) openPage!: (
    event: MouseEvent,
    path: string,
    ...permissions: string[]
  ) => void;
  /** The page says when the box cannot be reached, and its Try again reads this card again. */
  @property({ attribute: false }) onConnectionFailure!: VenueConnectionFailure;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;

  @state() private draft?: Draft;
  @state() private readError?: { error: unknown };
  @state() private saving = false;
  @state() private error = "";
  /** The permission a refusal named, which the next press signs in for. */
  @state() private refused?: string;
  readonly #feedback = new FormFeedback(this);
  readonly #firstRead = new FirstListRead(this, () => !this.draft && !this.readError);
  /** What each half of the draft started from. */
  #read?: TableCodesSettings;
  /** The newest settings, held back from the fields while something is unsaved. */
  @state() private latest?: TableCodesSettings;
  #scope?: DraftScope<Draft>;
  #stop?: () => void;
  #unsaved = false;

  override willUpdate(changed: PropertyValues) {
    if (changed.has("provider")) this.#forget();
    // Forgetting on removal asks for one more update, which must not start reading again.
    if (!this.#stop && this.isConnected) void this.#watch();
  }

  override updated() {
    const unsaved = this.#scope?.isDirty() ?? false;
    if (unsaved === this.#unsaved) return;
    this.#unsaved = unsaved;
    this.dispatchEvent(new CustomEvent("unsaved-change", { detail: unsaved }));
  }

  override disconnectedCallback() {
    this.#forget();
    super.disconnectedCallback();
  }

  #forget() {
    this.#stop?.();
    this.#scope?.dispose();
    this.#stop = this.#scope = this.#read = this.latest = this.draft = undefined;
    this.#setReadError();
    this.saving = false;
    this.#clearRefusal();
    this.#feedback.reset();
  }

  #setReadError(failure?: { error: unknown }) {
    this.readError = failure;
    this.onConnectionFailure(isUnreachableReadError(failure?.error), this.#watch);
  }

  #clearRefusal() {
    this.error = "";
    this.refused = undefined;
  }

  #refuse(error: unknown) {
    this.error = codeMessage(codeOf(error));
    this.refused = this.permissionContinuation && refusedPermission(error);
  }

  /** Settles at the watch's first answer, or when it stops without one. */
  readonly #watch = (): Promise<void> => {
    this.#stop?.();
    return new Promise((settle) => {
      const stop = this.provider.watchSettings((settings, error) => {
        this.#setReadError(settings ? undefined : { error });
        if (settings) this.#received(settings);
        settle();
      });
      this.#stop = () => {
        stop();
        settle();
      };
    });
  };

  #received(settings: Partial<TableCodesSettings>) {
    const last = this.latest;
    const { limits, payment } = { ...last, ...settings } as TableCodesSettings;
    this.latest = {
      // Not the same revision again: that would rewrite an amount being typed, such as 400 for 400.00.
      limits: last && limits.revision <= last.limits.revision ? last.limits : limits,
      // The same revision again may carry a new `card` or `email`.
      payment: last && payment.revision < last.payment.revision ? last.payment : payment,
    };
    this.onPayment?.(this.latest.payment);
    if (!canOffer(this.latest.payment)) this.#take("payment");
    if (!this.saving && !this.#scope?.isDirty()) this.#showLatest();
    if (!last) this.#takeCarried();
  }

  #takeCarried() {
    const carried = this.permissionContinuation?.takeHandOver(CARRIED_CHANGES) as
      Partial<Draft> | undefined;
    if (!carried) return;
    this.#clearRefusal();
    this.#keep(carried);
  }

  /** Puts a person's changes back over the newest values. */
  #keep(mine: Partial<Draft>) {
    this.draft = { ...this.draft!, ...mine };
    if (!canOffer(this.latest!.payment)) this.#take("payment");
    this.#scope!.changed();
  }

  #showLatest() {
    for (const half of HALVES) if (this.#read?.[half] !== this.latest![half]) this.#take(half);
  }

  /** Puts one half's newest values in the fields, and leaves the other half as it is. */
  #take(half: Half) {
    this.#read = { ...(this.#read ?? this.latest!), [half]: this.latest![half] };
    const read = draftOf(this.#read);
    this.draft = {
      ...(this.draft ?? read),
      ...Object.fromEntries(FIELDS[half].map((field) => [field, read[field]])),
    };
    if (half === "limits") this.#feedback.reset();
    this.#scope ??= draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft!,
      snapshot: (draft) => draft,
      equal: (a, b) => Object.keys(changes(a, b)).length === 0,
      restore: () => {
        this.#clearRefusal();
        HALVES.forEach((each) => this.#take(each));
      },
    }).scope;
    this.#scope.commit(read);
  }

  #edit(patch: Partial<Draft>) {
    if (!this.draft || this.saving) return;
    this.draft = { ...this.draft, ...patch };
    this.#clearRefusal();
    this.#scope!.changed();
    if (!this.#scope!.isDirty()) this.#showLatest();
  }

  #errors({ dishes, amount }: Draft): Partial<Record<keyof Draft, string>> {
    const errors: Partial<Record<keyof Draft, string>> = {};
    if (dishes.trim() === "") {
      if (this.#feedback.attempted) errors.dishes = EMPTY_REQUIRED;
    } else if (wholeDishes(dishes) === null) errors.dishes = t("backup.retention_invalid");
    if (amount.trim() === "") {
      if (this.#feedback.attempted) errors.amount = EMPTY_REQUIRED;
    } else if (centsAboveZero(amount) === null) errors.amount = t("table_codes.amount_invalid");
    return errors;
  }

  async #save() {
    const { draft } = this;
    if (!draft || saveActionState(this.#scope).unchanged) return;
    this.#feedback.press();
    const dishes = wholeDishes(draft.dishes);
    const cents = centsAboveZero(draft.amount);
    if (dishes === null || cents === null) {
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    this.saving = true;
    this.#clearRefusal();
    const { provider } = this;
    const { phonePayment } = draft;
    const scope = this.#scope;
    try {
      for (const half of HALVES) {
        const mine = this.#mine();
        if (!FIELDS[half].some((field) => field in mine)) continue;
        const { revision } = this.#read![half];
        const saved =
          half === "limits"
            ? { limits: await provider.saveLimits({ dishes, cents, revision }) }
            : { payment: await provider.savePayment({ phonePayment, revision }) };
        if (scope !== this.#scope) return;
        // A read may have brought a newer `card` or `email` while the save was out.
        const { card, email } = this.latest!.payment;
        this.#received(saved.payment ? { payment: { ...saved.payment, card, email } } : saved);
        this.#take(half);
      }
      this.#showLatest();
    } catch (error) {
      if (scope !== this.#scope) return;
      const code = codeOf(error);
      if (code === "settings.out_of_date" || code === "payment.not_offered")
        await this.#readAgain(code);
      else this.#refuse(error);
    } finally {
      if (scope === this.#scope) this.saving = false;
    }
  }

  async #signIn(continuation: DashboardPermissionContinuation, permission: string) {
    this.saving = true;
    const scope = this.#scope;
    const handOver = { key: CARRIED_CHANGES, value: this.#mine(), draft: this };
    await signInInPlace(continuation, permission, "permission_sign_in.save", handOver);
    if (scope !== this.#scope) return;
    this.saving = false;
    this.#takeCarried();
    if (!this.#scope!.isDirty()) this.#showLatest();
  }

  #press() {
    if (this.saving) return;
    const { permissionContinuation, refused } = this;
    if (permissionContinuation && refused) void this.#signIn(permissionContinuation, refused);
    else void this.#save();
  }

  /** What this person changed and has not saved. */
  #mine() {
    return changes(draftOf(this.#read!), this.draft!);
  }

  /** Keeps what this person changed, unless the box cannot offer it, and takes the rest anew. */
  async #readAgain(code: "settings.out_of_date" | "payment.not_offered") {
    const scope = this.#scope;
    try {
      const settings = await this.provider.readSettings();
      if (scope !== this.#scope) return;
      this.#received(settings);
      const mine = code === "payment.not_offered" ? {} : this.#mine();
      HALVES.forEach((half) => this.#take(half));
      this.#keep(mine);
      this.error = code === "payment.not_offered" ? codeMessage(code) : t("printers.venue_stale");
    } catch (failure) {
      if (scope === this.#scope) this.#refuse(failure);
    }
  }

  #payment(draft: Draft, payment: TableCodesPayment, context: FieldContext) {
    if (canOffer(payment))
      return html`<div>
        ${switchField(
          context,
          "phonePayment",
          t("table_codes.phone_payment"),
          draft.phonePayment,
          (phonePayment) => this.#edit({ phonePayment }),
        )}
        <div class="warnings" role="status">
          ${
            payment.phonePayment && !draft.phonePayment
              ? this.payFirstZones.map(
                  (zone) => html`<span>${fill("table_codes.stop_orders", { zone })}</span>`,
                )
              : nothing
          }
        </div>
      </div>`;
    return missingPayment(payment, this.openPage);
  }

  #limits(draft: Draft, context: FieldContext) {
    return html`<div class="group" role="group" aria-labelledby="limits">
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
          .error=${context.error("dishes")}
          ?disabled=${this.saving}
          @focusout=${() => this.#feedback.leaveNumber("dishes")}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            this.#feedback.editNumber("dishes");
            this.#edit({ dishes: event.detail.value });
          }}
        ></wt-number-stepper>
        ${priceField(
          context,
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
    const context: FieldContext = {
      busy: this.saving,
      locales: [],
      numberFeedback: this.#feedback,
      error: (key) => errors[key as keyof Draft] ?? "",
    };
    return html`<div class="body">
      ${this.#payment(draft, this.latest!.payment, context)}${this.#limits(draft, context)}
      <wt-form-actions .error=${this.error}>
        <wt-button
          variant=${action.variant}
          ?loading=${this.saving}
          ?disabled=${this.saving || action.unchanged || Object.keys(errors).length > 0}
          @click=${() => this.#press()}
          >${t(this.refused ? "permission_sign_in.heading" : "action.save")}</wt-button
        >
      </wt-form-actions>
    </div>`;
  }

  override render() {
    const { draft, readError } = this;
    const shownByPage = isUnreachableReadError(readError?.error);
    if (shownByPage && !draft) return nothing;
    return settingsCard({
      id: "every-zone",
      heading: t("table_codes.every_zone"),
      action: nothing,
      editing: this.#scope?.isDirty() ?? false,
      body: html`${
        readError && !shownByPage
          ? dashboardReadNotice(readError.error, this.#watch, t("table_codes.settings_load_failed"))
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
