import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  makeT,
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesPayment,
  type TableCodesProvider,
  type TableCodesSettings,
} from "@waitron/dashboard-kit";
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
import "@waitron/ui/src/components/wt-switch.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { priceField, wholeWithin } from "../widgets/form-fields.js";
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

const canOffer = ({ card, email }: TableCodesPayment) => card && email;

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

  @property({ attribute: false }) provider!: TableCodesProvider;
  /** Opens another page, after a sign-in when this person may not. */
  @property({ attribute: false }) openPage!: (
    event: MouseEvent,
    path: string,
    permission: string,
  ) => void;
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
  /** Changes when the card is taken away, so that a late answer is dropped. */
  #visit = 0;

  override willUpdate(changed: PropertyValues) {
    if (changed.has("provider")) this.#forget();
    // Forgetting on removal asks for one more update, which must not start reading again.
    if (!this.#stop && this.isConnected) this.#watch();
  }

  override disconnectedCallback() {
    this.#forget();
    super.disconnectedCallback();
  }

  #forget() {
    this.#visit++;
    this.#stop?.();
    this.#scope?.dispose();
    this.#stop = this.#scope = this.#read = this.latest = this.draft = this.readError = undefined;
    this.saving = false;
    this.#clearRefusal();
    this.#feedback.reset();
  }

  #clearRefusal() {
    this.error = "";
    this.refused = undefined;
  }

  #refuse(error: unknown) {
    this.error = codeMessage(codeOf(error));
    this.refused = this.permissionContinuation && refusedPermission(error);
  }

  readonly #watch = () => {
    this.#stop?.();
    this.readError = undefined;
    this.#stop = this.provider.watchSettings((settings, error) => {
      this.readError = settings ? undefined : { error };
      if (settings) this.#received(settings);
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
    return {
      ...(wholeDishes(dishes) === null ? { dishes: t("backup.retention_invalid") } : {}),
      ...(centsAboveZero(amount) === null ? { amount: t("table_codes.amount_invalid") } : {}),
    };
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
    const visit = this.#visit;
    const { provider } = this;
    const send = {
      limits: async () => ({
        limits: await provider.saveLimits({ dishes, cents, revision: this.#read!.limits.revision }),
      }),
      payment: async () => ({
        payment: await provider.savePayment({
          phonePayment: draft.phonePayment,
          revision: this.#read!.payment.revision,
        }),
      }),
    };
    try {
      for (const half of HALVES) {
        const mine = this.#mine();
        if (!FIELDS[half].some((field) => field in mine)) continue;
        const saved = await send[half]();
        if (visit !== this.#visit) return;
        this.#received(saved);
        this.#take(half);
      }
      this.#showLatest();
    } catch (error) {
      if (visit !== this.#visit) return;
      const code = codeOf(error);
      if (code === "settings.out_of_date" || code === "payment.not_offered")
        await this.#readAgain(code, visit);
      else this.#refuse(error);
    } finally {
      if (visit === this.#visit) this.saving = false;
    }
  }

  async #signIn(continuation: DashboardPermissionContinuation, permission: string) {
    this.saving = true;
    const visit = this.#visit;
    const handOver = { key: CARRIED_CHANGES, value: this.#mine(), draft: this };
    await signInInPlace(continuation, permission, handOver);
    if (visit !== this.#visit) return;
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
  async #readAgain(code: "settings.out_of_date" | "payment.not_offered", visit: number) {
    try {
      const settings = await this.provider.readSettings();
      if (visit !== this.#visit) return;
      this.#received(settings);
      const mine = code === "payment.not_offered" ? {} : this.#mine();
      HALVES.forEach((half) => this.#take(half));
      this.#keep(mine);
      this.error = code === "payment.not_offered" ? codeMessage(code) : t("printers.venue_stale");
    } catch (failure) {
      if (visit === this.#visit) this.#refuse(failure);
    }
  }

  #missing(label: string, path: string, permission: string) {
    return html`<wt-button
      variant="secondary"
      href=${path}
      data-own-click
      @click=${(event: MouseEvent) => this.openPage(event, path, permission)}
      >${label}</wt-button
    >`;
  }

  #payment(draft: Draft, payment: TableCodesPayment) {
    if (canOffer(payment))
      return html`<wt-switch
        name="phonePayment"
        label=${t("table_codes.phone_payment")}
        .checked=${draft.phonePayment}
        ?disabled=${this.saving}
        @wt-change=${(event: CustomEvent<{ checked: boolean }>) =>
          this.#edit({ phonePayment: event.detail.checked })}
      ></wt-switch>`;
    return html`<div class="group" role="group" aria-labelledby="payment">
      <span id="payment">${t("table_codes.phone_payment_needs")}</span>
      <div class="buttons">
        ${
          payment.card
            ? nothing
            : this.#missing(
                sumUpWord("payments.sumup.connect_heading"),
                CARD_PROVIDERS_PATH,
                "hardware.manage",
              )
        }${payment.email ? nothing : this.#missing(t("table_codes.set_up_email"), "/email", "system.manage")}
      </div>
    </div>`;
  }

  #limits(draft: Draft, errors: Partial<Record<keyof Draft, string>>) {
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
      ${this.#payment(draft, this.latest!.payment)}${this.#limits(draft, errors)}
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
