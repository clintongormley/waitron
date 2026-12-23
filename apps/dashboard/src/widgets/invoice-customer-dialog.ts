import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { documentCountryNameFor } from "@waitron/country-packs";
import { live } from "lit/directives/live.js";
import {
  subscribeLocalDay,
  isValidEmail,
  formatRecentMinute,
  formatMoney,
  formatRecentDate,
} from "@waitron/shared";
import {
  ChangeObserver,
  MediaQueryController,
  saveFile,
  baseStyles,
  formMessage,
  formMessageStyles,
  FormFeedback,
  focusFirstInvalid,
  draftScopeFor,
  navigationGuardFor,
  submitOnEnter,
  rowLinkColumn,
  rowLinkChevron,
  type DataTableColumn,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { DRAWER_BREAKPOINT } from "../sidebar-fold.js";
import type { DashboardApi } from "../api/client.js";
import type {
  InvoiceCustomerSearchDto,
  CustomerSearchDto,
  GuestPaymentDto,
} from "../api/orders-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { invoicePreviewAddress } from "../navigation.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { countOf } from "./count-text.js";

type FoundInvoice = InvoiceCustomerSearchDto["invoices"][number];
const previewAddress = ({ issueDay, saleId }: Pick<FoundInvoice, "issueDay" | "saleId">) =>
  invoicePreviewAddress(issueDay, issueDay, saleId);
const bill = (row: GuestPaymentDto) =>
  fill("orders.order_number", { number: String(row.orderNumber) });
const minute = (value: string) => formatRecentMinute(value, currentLocale());
function paymentStatus({ state }: GuestPaymentDto) {
  switch (state) {
    case "initiated":
    case "attempting":
      return t("orders.detail.payment_state_pending");
    case "failed":
      return t("orders.detail.payment_state_failed");
    case "voided":
      return t("orders.status.voided");
    default:
      return t("orders.detail.payment_state_received");
  }
}
function delivery(receipt: NonNullable<GuestPaymentDto["receipt"]>) {
  const { status, sentAt } = receipt;
  if (status === "sent")
    return [t("invoice_customer.sent"), sentAt && minute(sentAt)].filter(Boolean).join(" · ");
  return t(`orders.detail.outcome_${status === "sending" ? "queued" : status}`);
}
type Refusal =
  | { code: string; action: "find" }
  | { code: string; action: "download"; group: InvoiceCustomerSearchDto };

@customElement("dashboard-invoice-customer-dialog")
export class InvoiceCustomerDialog extends LitElement {
  readonly #phone = new MediaQueryController(this, DRAWER_BREAKPOINT);

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new LocaleChangeController(this, () => this.requestUpdate());
  }
  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    formMessageStyles,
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
      section {
        display: grid;
        min-width: 0;
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-2);
      }
      h3 {
        margin: 0;
        font-size: inherit;
        overflow-wrap: anywhere;
      }
      .more {
        margin-block-start: var(--wt-space-2);
      }
      wt-data-table::part(customer-detail) {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .refusal {
        margin-block-start: var(--wt-space-1);
        display: grid;
        justify-items: start;
        --wt-form-message-margin: 0;
        gap: var(--wt-space-3);
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) canInspectInvoices = false;
  @state() private taxId = "";
  @state() private expanded = new Set<number>();
  @state() private searching = false;
  @state() private found: CustomerSearchDto | null = null;
  @state() private downloading = false;
  @state() private fieldRefusal = "";
  @state() private refusal: Refusal | null = null;
  /** The form says nothing about the field until Find is first pressed. */
  readonly #feedback = new FormFeedback(this);
  #generation = 0;
  #download = 0;
  #scope?: DraftScope<string>;
  #leave?: LeaveCoordinator;

  #clearOutcome(): void {
    this.#generation++;
    this.#download++;
    this.searching = false;
    this.downloading = false;
    this.found = null;
    this.expanded = new Set();
    this.fieldRefusal = "";
    this.refusal = null;
  }

  #reset(): void {
    this.#clearOutcome();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.taxId = "";
    this.#feedback.reset();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && !this.open) this.#reset();
    if (this.open && this.isConnected && this.#scope === undefined) this.#track();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open)
      void this.shadowRoot!.querySelector("wt-dialog")!.updateComplete.then(() => {
        if (this.open) this.shadowRoot!.querySelector("wt-input")?.focus();
      });
  }

  #track(): void {
    const { coordinator, scope } = draftScopeFor<string>(this, {
      id: this,
      current: () => this.taxId,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.#clearOutcome();
        this.taxId = value;
      },
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit(this.taxId);
  }

  override disconnectedCallback(): void {
    this.#reset();
    this.open = false;
    super.disconnectedCallback();
  }

  #edit(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.#clearOutcome();
    this.taxId = event.detail.value;
    this.#scope?.changed();
  }
  #awaitingInput() {
    return !this.taxId.trim();
  }
  #ownProblem() {
    return this.taxId.includes("@") && !isValidEmail(this.taxId.replace(/\s/gu, "").toLowerCase())
      ? t("receipts.invalid_email")
      : "";
  }
  async #find(): Promise<void> {
    if (this.searching || this.downloading || this.#awaitingInput()) return;
    this.#feedback.press();
    if (this.#ownProblem() !== "") {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    const generation = ++this.#generation;
    this.searching = true;
    this.found = null;
    this.expanded = new Set();
    this.fieldRefusal = "";
    this.refusal = null;
    const sent = this.taxId;
    try {
      const found = await this.api.findCustomers(sent);
      if (generation !== this.#generation) return;
      this.found = found;
      this.#scope?.commit(sent);
    } catch (error) {
      if (generation !== this.#generation) return;
      const field = (error as { params?: { field?: string } } | null)?.params?.field;
      if (codeOf(error) === "management.request_invalid" && field === "email") {
        this.fieldRefusal = t("receipts.invalid_email");
      } else this.refusal = { code: codeOf(error), action: "find" };
    } finally {
      if (generation === this.#generation) this.searching = false;
    }
    if (this.fieldRefusal) {
      await this.updateComplete;
      if (this.isConnected && generation === this.#generation && this.fieldRefusal)
        await focusFirstInvalid(this.renderRoot);
    }
  }

  async #downloadData(group: InvoiceCustomerSearchDto): Promise<void> {
    if (this.downloading || this.found === null) return;
    const download = ++this.#download;
    const sent = this.taxId;
    this.downloading = true;
    this.refusal = null;
    try {
      const { taxId, identifierType, identifierCountryCode } = group;
      const file = await (identifierType === undefined
        ? this.api.downloadInvoiceCustomerData(taxId)
        : this.api.downloadInvoiceCustomerData(taxId, { identifierType, identifierCountryCode }));
      if (download !== this.#download) return;
      saveFile(file.blob, file.fileName ?? "invoice-customer-data.zip");
      this.#scope?.commit(sent);
    } catch (error) {
      if (download !== this.#download) return;
      this.refusal = { code: codeOf(error), action: "download", group };
    } finally {
      if (download === this.#download) this.downloading = false;
    }
  }

  #refusalText(refusal: Refusal): string {
    if (refusal.code === "authorization.not_permitted") return t("invoice_customer.not_permitted");
    if (refusal.code === "node.read_only") return t("invoice_customer.read_only");
    if (refusal.code === "invoice_customer.not_found" && refusal.action === "download")
      return t("invoice_customer.vanished");
    return codeMessage(refusal.code);
  }

  #renderSignIn(refusal: Refusal) {
    return refusal.code === "authorization.not_permitted"
      ? html`<wt-button
          data-test="admin-sign-in"
          @click=${(event: Event) =>
            event.currentTarget!.dispatchEvent(
              new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
            )}
          >${t("staff.sign_in_as_admin")}</wt-button
        >`
      : nothing;
  }

  #columns(): DataTableColumn<FoundInvoice>[] {
    return [
      { key: "invoice", label: t("invoice_customer.col.invoice"), cell: (row) => row.invoice },
      {
        key: "issued",
        label: t("invoice_customer.col.issued"),
        cell: (row) => formatRecentDate(row.issuedAt, currentLocale()),
      },
      { key: "name", label: t("invoice_customer.col.name"), cell: (row) => row.name },
      {
        key: "total",
        label: t("invoice_customer.col.total"),
        numeric: true,
        cell: (row) => formatMoney(row.total, currentLocale()),
      },
      ...(this.canInspectInvoices ? [rowLinkColumn<FoundInvoice>(t("orders.view"))] : []),
    ];
  }

  #more(index: number, length: number, title: string) {
    return length > 3 && !this.expanded.has(index)
      ? html`<div class="more">
          <wt-button
            variant="secondary"
            aria-label=${t("invoice_customer.more") + " · " + title}
            data-test="more"
            @click=${(event: Event) => {
              const heading = (event.currentTarget as HTMLElement)
                .closest("section")!
                .querySelector("h3")!;
              focusAsHeading(heading);
              this.expanded = new Set(this.expanded).add(index);
            }}
          >
            ${t("invoice_customer.more")}</wt-button
          >
        </div>`
      : nothing;
  }
  #payments(rows: GuestPaymentDto[]) {
    const title = countOf("invoice_customer.payments", rows.length);
    const refund = (row: GuestPaymentDto) =>
      row.refunded === "0.00"
        ? ""
        : fill("orders.detail.refund", { amount: formatMoney(row.refunded, currentLocale()) });
    const amount = (row: GuestPaymentDto) => formatMoney(row.amount, currentLocale());
    const detail = (text: string) =>
      text ? html`<div part="customer-detail">${text}</div>` : nothing;
    const columns: DataTableColumn<GuestPaymentDto>[] = [
      {
        key: "bill",
        label: t("orders.col.bill"),
        cell: (r) => html`${bill(r)}${detail(minute(r.createdAt))}`,
      },
      {
        key: "status",
        label: t("orders.status"),
        cell: (r) => html`${paymentStatus(r)}${detail(refund(r))}`,
      },
      { key: "amount", label: t("sales.amount"), numeric: true, cell: amount },
      {
        key: "receipt",
        label: t("orders.print_document.receipt"),
        cell: ({ receipt }) =>
          receipt ? html`${receipt.invoice}${detail(delivery(receipt))}` : "—",
      },
    ];
    const links = this.canInspectInvoices && rows.some((r) => r.receipt);
    if (links)
      columns.push({
        ...rowLinkColumn<GuestPaymentDto>(t("orders.view")),
        cell: (r) => (r.receipt ? rowLinkChevron() : html`<span part="row-link-chevron"></span>`),
      });
    return html`<section>
      <h3><span role="status">${title}</span></h3>
      <wt-data-table
        aria-label=${title}
        noMatchesMessage=${tableNoMatches()}
        .columns=${columns}
        .rows=${this.expanded.has(0) ? rows : rows.slice(0, 3)}
        .phoneRow=${this.#phone.matches ? (r: GuestPaymentDto) => ({ title: bill(r), end: amount(r), detail: html`${minute(r.createdAt)} · ${paymentStatus(r)}${refund(r) ? html`<br />${refund(r)}` : nothing}${r.receipt ? html`<br />${t("orders.print_document.receipt")} ${r.receipt.invoice} · ${delivery(r.receipt)}` : nothing}` }) : undefined}
        .rowActivation=${(r: GuestPaymentDto) => (links && r.receipt ? "click" : "none")}
        .rowHref=${links ? (r: GuestPaymentDto) => (r.receipt ? previewAddress(r.receipt) : null) : undefined}
        .rowClick=${
          links
            ? (r: GuestPaymentDto) => {
                if (r.receipt) void navigationGuardFor(window)?.write(previewAddress(r.receipt));
              }
            : undefined
        }
        .rowClickLabel=${(r: GuestPaymentDto) => fill("tax_office.open_label", { number: r.receipt?.invoice ?? "" })}
      ></wt-data-table
      >${this.#more(0, rows.length, title)}
    </section>`;
  }
  #renderFound() {
    const result = this.found;
    if (!result) return nothing;
    if ("payments" in result ? !result.payments.length : !result.customers.length)
      return html`<div data-test="none">${emptyReadMessage(t("invoice_customer.none"))}</div>`;
    if ("payments" in result) return this.#payments(result.payments);
    return html`${result.customers.map((found, index) => {
      const { identifierType, identifierCountryCode } = found;
      const repeated = result.customers.some(
        (other) =>
          other !== found &&
          other.identifierType === identifierType &&
          other.identifierCountryCode === identifierCountryCode,
      );
      const label = [
        t(`invoice_customer.identifier.${identifierType ?? "tax-number"}`),
        identifierCountryCode && documentCountryNameFor(identifierCountryCode, currentLocale()),
        repeated && found.taxId,
      ]
        .filter(Boolean)
        .join(" · ");
      const count = countOf("invoice_customer.count", found.invoices.length);
      const title = label + " · " + count;
      return html`<section>
        <h3>${label} · <span role="status" data-test="count">${count}</span></h3>
        <wt-data-table
          aria-label=${title}
          noMatchesMessage=${tableNoMatches()}
          .rows=${this.expanded.has(index) ? found.invoices : found.invoices.slice(0, 3)}
          .columns=${this.#columns()}
          .phoneRow=${
            this.#phone.matches
              ? (row: FoundInvoice) => ({
                  title: row.invoice,
                  end: formatMoney(row.total, currentLocale()),
                  detail: phoneRowJoined(
                    [formatRecentDate(row.issuedAt, currentLocale()), row.name],
                    " · ",
                  ),
                })
              : undefined
          }
          .rowKey=${(row: FoundInvoice) => row.invoice}
          .rowHref=${this.canInspectInvoices ? previewAddress : undefined}
          .rowClick=${
            this.canInspectInvoices
              ? (row: FoundInvoice) => void navigationGuardFor(window)?.write(previewAddress(row))
              : undefined
          }
          .rowClickLabel=${(row: FoundInvoice) => fill("tax_office.open_label", { number: row.invoice })}
        ></wt-data-table>
        ${this.#more(index, found.invoices.length, title)}
        <div>
          <wt-button
            aria-label=${t("person.download_data") + " · " + title}
            variant="secondary"
            data-test="download"
            ?disabled=${this.downloading}
            @click=${() => void this.#downloadData(found)}
            >${t("person.download_data")}</wt-button
          >
        </div>
        ${
          this.refusal?.action === "download" && this.refusal.group === found
            ? html`<div class="refusal" data-test="refusal">
                ${formMessage(this.#refusalText(this.refusal))} ${this.#renderSignIn(this.refusal)}
              </div>`
            : nothing
        }
      </section>`;
    })}
    ${
      this.downloading
        ? html`<p role="status" data-test="preparing">${t("invoice_customer.preparing")}</p>`
        : nothing
    }`;
  }

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#leave ||
    (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  #close(): void {
    this.#reset();
    this.open = false;
    this.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  }

  override render() {
    const ownProblem = this.#feedback.attempted && !this.#awaitingInput() ? this.#ownProblem() : "";
    const ready = !this.#awaitingInput() && ownProblem === "" && !this.downloading;
    const findRefusal = this.refusal?.action === "find" ? this.#refusalText(this.refusal) : "";
    const dialog = () => this.shadowRoot!.querySelector<WtDialog>("wt-dialog");
    return html`<wt-dialog
      .open=${this.open}
      heading=${t("invoice_customer.heading")}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#close();
      }}
    >
      ${
        this.open
          ? html`<div
              class="fields"
              @keydown=${(event: KeyboardEvent) =>
                submitOnEnter(
                  event,
                  this.shadowRoot!.querySelector<HTMLElement>("[data-test=find]"),
                )}
            >
              <wt-input
                name="taxId"
                required
                autocomplete="off"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                .label=${t("invoice_customer.tax_id")}
                .placeholder=${t("invoice_customer.tax_id_hint")}
                .value=${live(this.taxId)}
                .error=${ownProblem || this.fieldRefusal}
                @wt-change=${this.#edit}
              ></wt-input>
              ${this.#renderFound()}
              ${this.refusal?.action === "find" ? this.#renderSignIn(this.refusal) : nothing}
            </div>`
          : nothing
      }
      <wt-form-actions slot="footer" .error=${findRefusal}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="close"
          @click=${() => void dialog()?.requestClose("navigation")}
          >${t("action.close")}</wt-button
        >
        <wt-button
          data-test="find"
          variant=${ready || this.searching ? "primary" : "secondary"}
          ?loading=${this.searching}
          ?disabled=${!ready}
          @click=${() => void this.#find()}
          >${t("invoice_customer.find")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-invoice-customer-dialog": InvoiceCustomerDialog;
  }
}
