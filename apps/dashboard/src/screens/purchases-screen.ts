import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, pageTitleStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import {
  PhoneRowLayout,
  phoneRowLayoutProbe,
  phoneRowLayoutStyles,
} from "@waitron/ui/src/phone-row-layout.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import { fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import "../widgets/purchase-list.js";
import "../widgets/purchase-form.js";
import {
  purchaseRefusalErrors,
  type PurchaseFormErrors,
  type UpdatePurchaseDetail,
} from "../widgets/purchase-form.js";
import type { DashboardApi } from "../api/client.js";
import type { PurchaseInvoice, PurchaseInvoiceInput } from "../api/reporting-api.js";

import { titleRowStyles } from "../widgets/title-row.js";

@customElement("dashboard-purchases-screen")
export class PurchasesScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    titleRowStyles,
    phoneRowLayoutStyles,
    FirstListRead.styles,
    emptyReadMessageStyles,
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      .load-error {
        margin-block-end: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readError = error;
    },
  );

  readonly #layout = new PhoneRowLayout(this, (focused) =>
    focused.matches("dashboard-purchase-list")
      ? this.renderRoot.querySelector<HTMLElement>("[data-test=add-purchase]")
      : null,
  );

  @state() private invoices?: PurchaseInvoice[];
  readonly #invoiceRead = new FirstListRead(
    this,
    () => this.invoices === undefined && !this.#queries.failing("listPurchaseInvoices"),
  );
  #latestReload: Promise<void> | undefined;
  @state() private formOpen = false;
  #formOpening = {};
  @state() private editingInvoice: PurchaseInvoice | null = null;
  @state() private readError: unknown;
  @state() private deleteRefusalKey: string | null = null;
  readonly #listRefusal = new ListRefusalActions(this, "dashboard-purchase-list", () => {
    this.deleteRefusalKey = null;
  });
  @state() private formErrors: PurchaseFormErrors = {};
  @state() private deleting: PurchaseInvoice | null = null;
  @state() private deleteError: string | null = null;
  // Set synchronously on entry, so a double-fired event files at most one mutation.
  @state() private busy = false;

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#formOpening = {};
    super.disconnectedCallback();
  }

  /** A delete question shows the invoice's number and supplier as they were when asked; a list that
   * shows either otherwise, or no invoice, closes it unless its delete is being sent, and a refusal
   * the closed question held is said on the page. */
  override willUpdate(changed: PropertyValues): void {
    this.#keepRetryFocus();
    const asked = this.deleting;
    if (!(changed.has("invoices") || changed.has("busy")) || asked === null || this.busy) return;
    const current = this.invoices?.find((i) => i.id === asked.id);
    if (
      current?.supplierInvoiceNumber === asked.supplierInvoiceNumber &&
      current.supplierName === asked.supplierName
    )
      return;
    if (this.deleteError !== null) this.deleteRefusalKey = this.deleteError;
    this.deleting = null;
  }

  async #load(): Promise<void> {
    this.#listRefusal.clear();
    await this.#reload();
  }

  /** A failed read does not reject: the queries' error callback has already kept its error. */
  #reload(): Promise<void> {
    this.#latestReload = this.#queries
      .watch("listPurchaseInvoices", [], (value) => {
        this.invoices = value;
      })
      .catch(() => {});
    return this.#latestReload;
  }

  /** A retry first waits for a read already in flight, and asks again only if the list is still
   * failing. A reload started during that wait, as a finished write does, is waited for instead. */
  async #retry(): Promise<void> {
    const reload = this.#latestReload;
    await this.#queries.settled("listPurchaseInvoices");
    if (this.#latestReload !== reload) await this.#latestReload;
    else if (this.#queries.failing("listPurchaseInvoices")) await this.#reload();
  }

  /** A list that loads by itself, as live data does, takes the panel away from a Try again that
   * holds focus without being pressed. */
  #keepRetryFocus(): void {
    if (
      !this.#queries.failing("listPurchaseInvoices") &&
      this.shadowRoot?.activeElement?.hasAttribute("data-first-read-retry")
    )
      this.renderRoot.querySelector("h1")?.focus();
  }

  #openForm(): void {
    this.#formOpening = {};
    this.#listRefusal.clear();
    this.formErrors = {};
    this.editingInvoice = null;
    this.formOpen = true;
  }

  #onEdit(event: CustomEvent<{ id: string }>): void {
    event.stopPropagation();
    const invoice = this.invoices?.find((i) => i.id === event.detail.id);
    if (invoice === undefined) return;
    this.#formOpening = {};
    this.#listRefusal.clear();
    this.formErrors = {};
    this.editingInvoice = invoice;
    this.formOpen = true;
  }

  async #onCreate(event: CustomEvent<PurchaseInvoiceInput>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    this.busy = true;
    this.formErrors = {};
    const opening = this.#formOpening;
    const completeWrite =
      this.shadowRoot!.querySelector("dashboard-purchase-form")!.writeCompletion();
    try {
      try {
        await this.api.createPurchaseInvoice(event.detail);
      } catch (error) {
        if (this.isConnected && opening === this.#formOpening)
          this.formErrors = purchaseRefusalErrors(error);
        return;
      }
      await this.#afterWrite(completeWrite);
    } finally {
      this.busy = false;
    }
  }

  async #afterWrite(completeWrite: () => boolean): Promise<void> {
    if (completeWrite()) this.formOpen = false;
    await this.#reload();
  }

  async #onUpdate(event: CustomEvent<UpdatePurchaseDetail>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    this.busy = true;
    this.formErrors = {};
    const opening = this.#formOpening;
    const completeWrite =
      this.shadowRoot!.querySelector("dashboard-purchase-form")!.writeCompletion();
    try {
      try {
        await this.api.updatePurchaseInvoice(event.detail.id, event.detail.patch);
      } catch (error) {
        if (this.isConnected && opening === this.#formOpening)
          this.formErrors = purchaseRefusalErrors(error);
        return;
      }
      await this.#afterWrite(completeWrite);
    } finally {
      this.busy = false;
    }
  }

  #onDelete(event: CustomEvent<{ id: string }>): void {
    event.stopPropagation();
    if (this.busy) return;
    const invoice = this.invoices?.find((i) => i.id === event.detail.id);
    if (invoice === undefined) return;
    this.#listRefusal.clear();
    this.deleteError = null;
    this.deleting = invoice;
  }

  async #confirmDelete(event: Event): Promise<void> {
    event.stopPropagation();
    const invoice = this.deleting;
    if (this.busy || invoice === null) return;
    this.busy = true;
    this.deleteError = null;
    try {
      try {
        await this.api.deletePurchaseInvoice(invoice.id);
      } catch (error) {
        if (this.deleting === invoice) this.deleteError = codeOf(error);
        return;
      }
      if (this.deleting === invoice) this.deleting = null;
      await this.#reload();
      await this.updateComplete;
      if (
        this.isConnected &&
        this.deleting === null &&
        !this.formOpen &&
        deepActiveElement() === document.body
      )
        this.renderRoot.querySelector<HTMLElement>("[data-test=add-purchase]")?.focus();
    } finally {
      this.busy = false;
    }
  }

  #renderDeleteDialog(): TemplateResult {
    const invoice = this.deleting;
    return html`<wt-delete-dialog
      .open=${invoice !== null}
      .impact=${
        invoice === null
          ? null
          : {
              target: { id: invoice.id, name: invoice.supplierInvoiceNumber },
              ends: [],
              removes: [],
              refusals: [],
            }
      }
      .copy=${{
        heading: fill("purchase.delete_question", { number: invoice?.supplierInvoiceNumber ?? "" }),
        summary: () => ({
          sentence: fill("purchase.delete_text", { supplier: invoice?.supplierName ?? "" }),
          ends: [],
          irreversible: t("action.delete_warning"),
        }),
        ends: "",
        refusals: "",
        cancel: t("action.cancel"),
        confirm: t("action.delete"),
        retry: "",
        loading: "",
        refusal: () => "",
      }}
      .submitting=${this.busy && invoice !== null}
      .actionError=${this.deleteError ? codeMessage(this.deleteError) : ""}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.deleting = null;
        this.deleteError = null;
      }}
      @wt-delete-confirm=${(event: Event) => void this.#confirmDelete(event)}
    ></wt-delete-dialog>`;
  }

  override render(): TemplateResult {
    const invoices = this.invoices;
    const readFailed = this.#queries.failing("listPurchaseInvoices");
    return html`
      ${phoneRowLayoutProbe}
      <div class="heading">
        <h1 tabindex="-1">${t("purchase.title")}</h1>
        <wt-button variant="primary" data-test="add-purchase" @click=${() => this.#openForm()}
          >${t("purchase.add")}</wt-button
        >
      </div>
      ${this.#listRefusal.render(
        this.deleteRefusalKey === null ? null : codeMessage(this.deleteRefusalKey),
        t("action.close"),
      )}
      ${
        readFailed && this.deleteRefusalKey === null
          ? html`<div class="load-error" data-test="load-error">
              ${dashboardReadNotice(this.readError, () => this.#retry(), t("purchase.load_error"))}
            </div>`
          : nothing
      }
      ${
        invoices === undefined
          ? readFailed
            ? nothing
            : this.#invoiceRead.render()
          : invoices.length > 0
            ? this.#layout.narrow === undefined
              ? nothing
              : html`<dashboard-purchase-list
                  .invoices=${invoices}
                  .narrow=${this.#layout.narrow}
                  @edit-purchase=${(e: CustomEvent<{ id: string }>) => this.#onEdit(e)}
                  @delete-purchase=${(e: CustomEvent<{ id: string }>) => this.#onDelete(e)}
                ></dashboard-purchase-list>`
            : html`<wt-card data-test="no-invoices"
                >${emptyReadMessage(t("purchase.empty"))}</wt-card
              >`
      }
      ${this.#renderDeleteDialog()}

      <dashboard-purchase-form
        .open=${this.formOpen}
        .invoice=${this.editingInvoice}
        .invoices=${invoices ?? []}
        .busy=${this.busy}
        .fieldErrors=${this.formErrors}
        @create-purchase=${(e: CustomEvent<PurchaseInvoiceInput>) => void this.#onCreate(e)}
        @update-purchase=${(e: CustomEvent<UpdatePurchaseDetail>) => void this.#onUpdate(e)}
        @wt-close=${() => {
          this.#formOpening = {};
          this.formOpen = false;
        }}
      ></dashboard-purchase-form>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-purchases-screen": PurchasesScreen;
  }
}
