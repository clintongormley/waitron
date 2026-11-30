import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { dateTimeFormat } from "@waitron/dashboard-kit";
import {
  baseStyles,
  bottomMessage,
  draftScopeFor,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { vatRateText } from "../i18n/domain.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";

/** What `save` carries; the host sends it and hands any refusal back through `refusal`. */
export interface TakeawayVatChange {
  readonly rate: string;
  readonly from: string;
}

type Field = keyof TakeawayVatChange;

/** The dialog's field for each name a refusal of this change can carry (the menu package's
 * `product.invalid` and the route's `management.request_invalid`). */
const REFUSAL_FIELDS: Readonly<Record<string, Field>> = {
  rate: "rate",
  takeawayVatRate: "rate",
  from: "from",
  takeawayVatFrom: "from",
};

const calendarDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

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
  @property() note = "";
  /** The error the host's request was refused with; null clears it. */
  @property({ attribute: false }) refusal: unknown = null;

  @state() private draft: TakeawayVatChange = { rate: "", from: "" };
  @state() private fieldRefusals: Partial<Record<Field, string>> = {};
  @state() private bottomRefusal = "";
  /** Set by Save until the host answers by changing `busy` or `refusal`, or closes the dialog. */
  @state() private sent = false;
  #scope?: DraftScope<TakeawayVatChange>;
  #leave?: LeaveCoordinator;

  override disconnectedCallback(): void {
    this.#release();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) this.#takeRefusal();
    if (changed.has("refusal") || changed.has("busy")) this.sent = false;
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
          this.fieldRefusals = {};
          this.bottomRefusal = "";
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(initial);
    }
  }

  /** Commits what was sent, so closing asks nothing, and closes the dialog. */
  closeSaved(sent: TakeawayVatChange): void {
    this.#scope?.commit(sent);
    this.#dialog()?.closeAfter("saved");
  }

  #release(): void {
    this.sent = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
  }

  #takeRefusal(): void {
    this.fieldRefusals = {};
    this.bottomRefusal = "";
    if (this.refusal === null || this.refusal === undefined) return;
    const words = codeMessage(codeOf(this.refusal), currentLocale(), paramsOf(this.refusal));
    const named = paramsOf(this.refusal)?.field;
    const field = typeof named === "string" ? REFUSAL_FIELDS[named] : undefined;
    if (field) this.fieldRefusals = { [field]: words };
    else this.bottomRefusal = words;
  }

  #dialog(): WtDialog | null {
    return this.renderRoot.querySelector<WtDialog>("wt-dialog");
  }

  #ownErrors(): Partial<Record<Field, string>> {
    const { from } = this.draft;
    if (this.earliest && calendarDay(from) && from < this.earliest)
      return {
        from: fill("takeaway_vat_change.too_early", {
          day: dateTimeFormat(currentLocale(), { dateStyle: "medium", timeZone: "UTC" }).format(
            new Date(`${this.earliest}T00:00:00Z`),
          ),
        }),
      };
    return {};
  }

  #savable(): boolean {
    return (
      !this.busy &&
      !this.sent &&
      this.earliest !== null &&
      this.rates.includes(this.draft.rate) &&
      calendarDay(this.draft.from) &&
      Object.keys(this.#ownErrors()).length === 0 &&
      !saveActionState(this.#scope).unchanged
    );
  }

  #change(event: CustomEvent<{ value: string }>, field: Field): void {
    event.stopPropagation();
    if (this.busy) return;
    this.draft = { ...this.draft, [field]: event.detail.value };
    const rest = { ...this.fieldRefusals };
    delete rest[field];
    this.fieldRefusals = rest;
    this.bottomRefusal = "";
    this.#scope?.changed();
  }

  #save(): void {
    if (!this.open || !this.#savable()) return;
    this.fieldRefusals = {};
    this.bottomRefusal = "";
    this.sent = true;
    this.dispatchEvent(
      new CustomEvent<TakeawayVatChange>("save", {
        detail: { ...this.draft },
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
    const errors = { ...this.#ownErrors(), ...this.fieldRefusals };
    const bottom = bottomMessage(
      this.bottomRefusal,
      this.open && this.earliest === null ? t("takeaway_vat_change.day_unknown") : "",
      Object.keys(errors).length ? t("form.fix_fields") : "",
    );
    const savable = this.#savable();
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
        this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
      }}
    >
      ${
        this.open
          ? html`<div
              class="fields"
              @keydown=${(event: KeyboardEvent) =>
                submitOnEnter(
                  event,
                  this.renderRoot.querySelector<HTMLElement>("[data-test=takeaway-vat-save]"),
                )}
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
                required
                label=${t("takeaway_vat_change.from")}
                .value=${this.draft.from}
                .error=${errors.from ?? ""}
                ?disabled=${this.busy}
                @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change(event, "from")}
              ></wt-input>
              ${this.note ? html`<p data-test="takeaway-vat-note">${this.note}</p>` : nothing}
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
          variant=${savable ? "primary" : "secondary"}
          ?loading=${this.busy}
          ?disabled=${!savable}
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
