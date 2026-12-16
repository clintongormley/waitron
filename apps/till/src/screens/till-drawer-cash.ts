import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatMoney } from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  fieldFeedbackStyles,
  formMessage,
  formMessageStyles,
  saveActionState,
  submitOnEnter,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type { TillApi } from "../api/client.js";
import type { DrawerEntryRequest } from "../api/drawer-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { LANDSCAPE_PHONE } from "../widgets/chooser-styles.js";
import {
  SMALL_LANDSCAPE_PHONE,
  AmountFeedback,
  amountEntry,
  centeredAmountColumnStyles,
  centeredAmountEntryStyles,
  typedAmountEntryStyles,
} from "../widgets/till-amount-entry.js";
import { trackDialog } from "../widgets/track-dialog.js";

type Direction = DrawerEntryRequest["kind"] | "";
type Field = "amount" | "reason";
type Change = CustomEvent<{ value: string }>;

@customElement("till-drawer-cash")
export class TillDrawerCash extends LitElement {
  static override styles = [
    typedAmountEntryStyles,
    centeredAmountEntryStyles,
    baseStyles,
    formMessageStyles,
    fieldFeedbackStyles,
    css`
      form {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
        min-block-size: 100%;
        max-inline-size: var(--wt-till-chooser-dialog-width);
        margin-inline: auto;
        padding: var(--wt-space-4);
      }

      wt-full-screen-panel::part(body) {
        display: grid;
      }

      p {
        margin: 0;
      }

      .movement {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }

      .movement > p {
        flex-basis: 100%;
        margin-block-start: calc(var(--wt-space-1) - var(--wt-space-2));
      }

      wt-choice-tile {
        flex: 1 1 calc(50% - var(--wt-space-2) / 2);
      }

      .words {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }

      /* Lines up with the gap between the form's other parts. */
      .amount-entry wt-input {
        margin-block-start: calc(var(--wt-space-3) - var(--wt-space-2));
      }

      ${centeredAmountColumnStyles(".cash", ".amount-entry")}

      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        .movement {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          container-type: inline-size;
          --label-size: var(--wt-font-size-lg);
          --tick-room: var(--wt-font-size-xl);
          --tick-size: var(--wt-font-size-md);
        }

        /* The keypad leaves a fixed column. Scale the label and its tick together. */
        wt-choice-tile {
          --wt-font-size-lg: min(var(--label-size), 12cqi);
          --wt-font-size-xl: min(var(--tick-room), 12.5cqi);
          --wt-font-size-md: min(var(--tick-size), 11cqi);
        }
      }

      @media ${unsafeCSS(SMALL_LANDSCAPE_PHONE)} {
        .movement {
          display: flex;
          flex: 2;
        }

        .words {
          flex-direction: row;
          align-items: center;
        }

        .words > p {
          flex: 1;
        }
      }

      wt-foot-button-bar {
        --wt-foot-content-max-width: calc(
          var(--wt-till-chooser-dialog-width) - 2 * var(--wt-space-4)
        );
      }
    `,
  ];

  @property({ attribute: false }) api!: Pick<TillApi, "saveDrawerEntry">;
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @property() printerId = "";
  @property() printerName = "";
  @property({ type: Boolean }) opensDrawer = false;
  @state() private draft = { kind: "" as Direction, amount: "", reason: "" };
  @state() private busy = false;
  @state() private switchOperator = false;
  @state() private refusals: Partial<Record<Field | "request", string>> = {};
  readonly #feedback = new AmountFeedback(this);
  #leave?: ReturnType<typeof draftScopeFor<typeof this.draft>>;
  #submission?: DrawerEntryRequest;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#leave = draftScopeFor(this, {
      id: this,
      current: () => this.draft,
      snapshot: (draft) => draft,
      equal: (a, b) => a.kind === b.kind && a.amount === b.amount && a.reason === b.reason,
      restore: (draft) => (this.draft = draft),
    });
  }

  override disconnectedCallback(): void {
    this.#leave?.scope.dispose();
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #change(field: Field | "kind", value: string): void {
    if (this.busy) return;
    this.draft = { ...this.draft, [field]: value };
    this.#leave?.scope.changed();
    this.#feedback.dismiss(field, "request");
  }

  #fieldChanged(field: Field, event: Change): void {
    event.stopPropagation();
    const { value } = event.detail;
    if (
      field === "amount" &&
      (event.currentTarget as HTMLElement).localName === "till-numeric-pad" &&
      value.length >= this.draft.amount.length &&
      !/^\d{0,12}(?:\.\d{0,2})?$/.test(value)
    )
      return;
    this.#change(field, value);
  }

  #showRefusal(error: unknown): void {
    const refusal = (error ?? {}) as { code?: string; field?: unknown };
    const { code, field } = refusal;
    if (code === "drawer.entry_invalid_field" && (field === "amount" || field === "reason")) {
      this.refusals = {
        [field]: t(field === "amount" ? "drawer_entry.amount_error" : "drawer_entry.reason_error"),
      };
      void this.#feedback.focus(this.renderRoot);
    } else {
      this.switchOperator = code === "authorization.not_permitted";
      this.refusals = {
        request: this.switchOperator
          ? t("drawer_entry.permission")
          : code === "drawer.assignment_changed" || code === "drawer.no_printer"
            ? t("drawer_entry.reopen")
            : code === "submission.id_reused"
              ? t("drawer_entry.reused")
              : code === undefined
                ? t("drawer_close.failed")
                : codeMessage(code, currentLocale(), refusal),
      };
    }
    this.#feedback.newRefusal();
  }

  #checks() {
    const entered = this.draft.amount
      .trim()
      .replace(/^(\d+)[.,]$/, "$1")
      .replace(",", ".");
    const amount =
      /^\d{1,12}(?:\.\d{1,2})?$/.test(entered) && /[1-9]/.test(entered)
        ? entered.replace(/^0+(?=\d)/, "")
        : null;
    const reason = this.draft.reason.trim();
    const errors = {
      amount: amount === null ? t(entered ? "drawer_entry.amount_error" : "amount.required") : "",
      reason: !reason
        ? t("drawer_entry.reason_required")
        : reason.length > 500
          ? t("drawer_entry.reason_error")
          : "",
    };
    return { amount, reason, errors };
  }

  async #save(): Promise<void> {
    const { kind } = this.draft;
    if (this.busy || saveActionState(this.#leave?.scope).unchanged) return;
    this.#feedback.press();
    this.refusals = {};
    this.switchOperator = false;
    const { amount, reason, errors } = this.#checks();
    if (!kind || amount === null || errors.reason) {
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    const previous = this.#submission;
    const submission =
      previous?.kind === kind && previous.amount === amount && previous.reason === reason
        ? previous
        : { printerId: this.printerId, submissionId: crypto.randomUUID(), kind, amount, reason };
    this.#submission = submission;
    this.busy = true;
    try {
      await this.api.saveDrawerEntry(submission);
      this.#leave?.scope.commit(this.draft);
      this.renderRoot.querySelector<WtDialog>("wt-dialog")?.closeAfter("saved");
      this.dispatchEvent(new CustomEvent("drawer-cash-saved"));
    } catch (error) {
      this.#showRefusal(error);
    } finally {
      this.busy = false;
    }
  }

  #close(): void {
    void this.renderRoot.querySelector<WtDialog>("wt-dialog")?.requestClose("navigation");
  }

  readonly #beforeClose: NonNullable<WtDialog["beforeClose"]> = async (reason) =>
    !this.busy &&
    (this.#leave?.coordinator === undefined ||
      (await this.#leave.coordinator.request({ scopes: [this], reason, proceed() {} })) ===
        "proceeded");

  override render() {
    const { amount, errors: checks } = this.#checks();
    const errors = { ...this.#feedback.remaining(this.refusals) };
    errors.amount ||= this.#feedback.error(checks.amount);
    const missingKind = this.#feedback.attempted && !this.draft.kind;
    if (this.#feedback.attempted) errors.reason ||= checks.reason;
    const fields = new Set<Field>();
    if (errors.amount) fields.add("amount");
    if (errors.reason) fields.add("reason");
    const { unchanged } = saveActionState(this.#leave?.scope);
    const available =
      !unchanged &&
      !missingKind &&
      (!this.#feedback.attempted || (!checks.amount && !checks.reason));
    const formattedAmount = formatMoney(amount ?? "0", currentLocale());
    const action =
      !this.draft.kind || amount === null
        ? t("drawer_entry.save")
        : t(
            this.draft.kind === "cash_in" ? "drawer_entry.add_amount" : "drawer_entry.take_amount",
          ).replace("{amount}", () => formattedAmount);
    const title = t("drawer_entry.title");
    const entry = amountEntry({
      name: "amount",
      label: t("drawer_entry.amount"),
      value: this.draft.amount,
      placeholder: "0.00",
      required: true,
      error: errors.amount,
      reserveError: t("drawer_entry.amount_error"),
      compact: true,
      centered: true,
      disabled: this.busy,
      change: (event) => this.#fieldChanged("amount", event),
      keydown: (event) =>
        submitOnEnter(event, this.renderRoot.querySelector('[data-cash-action="save"]')),
      enter: () => {
        if (available) void this.#save();
      },
    });
    return html`
      <wt-dialog
        ${trackDialog()}
        full-screen
        aria-label=${title}
        .open=${true}
        .opener=${this.opener}
        .dismissible=${!this.busy}
        .beforeClose=${this.#beforeClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (event.target === event.currentTarget)
            this.dispatchEvent(new CustomEvent("drawer-cash-dismiss"));
        }}
      >
        <wt-full-screen-panel .bodyLabel=${title}>
          <wt-top-bar
            slot="header"
            .heading=${title}
            .subtitle=${this.printerName ? t("drawer_entry.printer").replace("{printer}", () => this.printerName) : ""}
            .backLabel=${t("tab.floor")}
            .backDisabled=${this.busy}
            @wt-back=${this.#close}
          ></wt-top-bar>
          <form
            @submit=${(event: Event) => {
              event.preventDefault();
              void this.#save();
            }}
          >
            <div class="cash" data-words-above="small">
              <div class="words">
                <div
                  class="movement"
                  role="group"
                  tabindex="-1"
                  aria-invalid=${missingKind ? "true" : nothing}
                  aria-describedby=${missingKind ? "direction-error" : nothing}
                  aria-label=${t("drawer_entry.direction")}
                >
                  <wt-choice-tile
                    centered
                    .label=${t("drawer_entry.in")}
                    .selected=${this.draft.kind === "cash_in"}
                    .disabled=${this.busy}
                    @click=${() => this.#change("kind", "cash_in")}
                  ></wt-choice-tile>
                  <wt-choice-tile
                    centered
                    .label=${t("drawer_entry.out")}
                    .selected=${this.draft.kind === "cash_out"}
                    .disabled=${this.busy}
                    @click=${() => this.#change("kind", "cash_out")}
                  ></wt-choice-tile>
                  ${missingKind ? html`<p class="error" id="direction-error">${t("drawer_entry.direction_error")}</p>` : nothing}
                </div>
                ${this.opensDrawer ? nothing : html`<p>${t("drawer_close.use_key")}</p>`}
              </div>
              <div class="amount-entry">
                <div>
                  ${entry.label} ${entry.field}
                  <wt-input
                    name="reason"
                    required
                    .label=${t("drawer_entry.reason")}
                    .value=${this.draft.reason}
                    .error=${errors.reason ?? ""}
                    .disabled=${this.busy}
                    @wt-change=${(event: Change) => this.#fieldChanged("reason", event)}
                    @keydown=${(event: KeyboardEvent) =>
                      submitOnEnter(
                        event,
                        this.renderRoot.querySelector('[data-cash-action="save"]'),
                      )}
                  ></wt-input>
                </div>
                ${entry.pad}
              </div>
            </div>
          </form>
          <wt-foot-button-bar slot="footer">
            ${formMessage(this.#feedback.message(errors, fields), "message")}
            ${
              this.switchOperator
                ? html`<wt-button
                    variant="secondary"
                    @click=${() => this.dispatchEvent(new CustomEvent("logout", { bubbles: true, composed: true }))}
                    >${t("action.logout")}</wt-button
                  >`
                : nothing
            }
            <wt-button
              data-cash-action="save"
              variant="primary"
              .disabled=${!available || this.busy}
              .loading=${this.busy}
              @click=${this.#save}
              >${action}${this.opensDrawer && this.draft.kind ? t("drawer_entry.opens_drawer") : ""}</wt-button
            >
          </wt-foot-button-bar>
        </wt-full-screen-panel>
      </wt-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-drawer-cash": TillDrawerCash;
  }
}
