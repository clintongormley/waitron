import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { bookingStatusName, bookingText } from "@waitron/dashboard-modules";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { documentCountryNameFor } from "@waitron/country-packs";
import { live } from "lit/directives/live.js";
import {
  subscribeLocalDay,
  formatMoney,
  formatRecentMinute,
  formatRecentDate,
} from "@waitron/shared";
import {
  ChangeObserver,
  MediaQueryController,
  saveFile,
  baseStyles,
  visuallyHiddenStyles,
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
import {
  phoneRowJoined,
  phoneRowLabelled,
  type TablePhoneRow,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { DRAWER_BREAKPOINT } from "../sidebar-fold.js";
import type { DashboardApi } from "../api/client.js";
import type { InvoiceCustomerSearchDto, CustomerSearchDto } from "../api/orders-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { invoicePreviewAddress } from "../navigation.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { countOf } from "./count-text.js";

type FoundInvoice = InvoiceCustomerSearchDto["invoices"][number];
const previewAddress = ({ issueDay, saleId }: Pick<FoundInvoice, "issueDay" | "saleId">) =>
  invoicePreviewAddress(issueDay, issueDay, saleId);
type Delivery = NonNullable<InvoiceCustomerSearchDto["receipts"]>[number];
type GuestDocument = Extract<Delivery, { issueDay: string }>;
const documentKind = (row: GuestDocument) =>
  t(row.fullInvoice ? "orders.print_document.invoice" : "orders.print_document.receipt");
type GuestPayment = NonNullable<InvoiceCustomerSearchDto["payments"]>[number];
const minute = (value: string) => formatRecentMinute(value, currentLocale());
function paymentStatus({ state }: GuestPayment) {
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
function delivery({ status, sentAt }: Delivery) {
  if (status === "failed") return t("invoice_customer.not_delivered");
  return status === "sent"
    ? [t("invoice_customer.sent"), sentAt && minute(sentAt)].filter(Boolean).join(" · ")
    : t(`orders.detail.outcome_${status === "sending" ? "queued" : status}`);
}
type Refusal =
  | { code: string; action: "find" | "more"; message?: string }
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
      .result-total {
        ${visuallyHiddenStyles}
      }
      :host {
        display: contents;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-3);
        width: var(--wt-form-max-width);
        max-width: 100%;
      }
      @media (max-width: 48rem) {
        wt-input::part(field) {
          row-gap: var(--wt-space-1);
        }
      }
      section {
        display: grid;
        min-width: 0;
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-3);
      }
      h3 {
        margin: 0;
        font-size: inherit;
        overflow-wrap: anywhere;
      }
      wt-data-table::part(secondary) {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .more-results {
        margin-block-start: var(--wt-space-3);
      }
      .more-results .refusal {
        margin-block-start: var(--wt-space-4);
      }
      .more {
        margin-block: var(--wt-space-2);
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      p,
      .refusal {
        margin-block-start: var(--wt-space-2);
      }
      .refusal {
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
  @state() private searchText = "";
  @state() private expanded = new Set<number>();
  @state() private searching = false;
  @state() private found: CustomerSearchDto | null = null;
  @state() private downloading: InvoiceCustomerSearchDto | null = null;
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
    this.downloading = null;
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
    this.searchText = "";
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
      current: () => this.searchText,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.#clearOutcome();
        this.searchText = value;
      },
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit(this.searchText);
  }

  override disconnectedCallback(): void {
    this.#reset();
    this.open = false;
    super.disconnectedCallback();
  }

  #edit(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.#clearOutcome();
    this.searchText = event.detail.value;
    this.#scope?.changed();
  }
  #awaitingInput() {
    return !this.searchText.trim();
  }
  #ownProblem() {
    if ([...this.searchText.replace(/\s/gu, "")].length < 3) return t("invoice_customer.too_short");
    return this.searchText.indexOf("@") !== this.searchText.lastIndexOf("@")
      ? t("invoice_customer.multiple_at")
      : "";
  }
  async #find(page?: number): Promise<void> {
    if (this.searching || this.downloading || this.#awaitingInput()) return;
    this.#feedback.press();
    if (this.#ownProblem() !== "") {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    const generation = ++this.#generation;
    this.searching = true;
    const previous =
      page !== undefined && this.found && "customers" in this.found ? this.found.customers : null;
    if (!previous) {
      this.found = null;
      this.expanded = new Set();
    }
    this.fieldRefusal = "";
    this.refusal = null;
    const sent = this.searchText;
    try {
      let found =
        page === undefined
          ? await this.api.findCustomers(sent)
          : await this.api.findCustomers(sent, page);
      if (generation !== this.#generation) return;
      if (previous) {
        // The page prefix locates a download. The digest identifies the same group across pages.
        const key = ({ groupId }: InvoiceCustomerSearchDto) => groupId.replace(/^\d+\./u, "");
        const shown = new Set(previous.map(key));
        while ("customers" in found) {
          const customers = found.customers.filter((group) => !shown.has(key(group)));
          if (customers.length || found.nextPage === undefined) {
            found = { ...found, customers };
            break;
          }
          found = await this.api.findCustomers(sent, found.nextPage);
          if (generation !== this.#generation) return;
        }
      }
      this.#scope?.commit(sent);
      if (previous && "customers" in found) {
        this.found = { ...found, customers: [...previous, ...found.customers] };
        await this.updateComplete;
        const heading = this.shadowRoot!.querySelectorAll("h3")[previous.length];
        if (heading && generation === this.#generation) focusAsHeading(heading);
      } else if (previous && "state" in found) {
        this.refusal = {
          action: "more",
          code: "",
          message: t(`invoice_customer.search_${found.state}`),
        };
      } else this.found = found;
    } catch (error) {
      if (generation !== this.#generation) return;
      const field = (error as { params?: { field?: string } } | null)?.params?.field;
      if (previous) this.refusal = { code: codeOf(error), action: "more" };
      else if (codeOf(error) === "management.request_invalid" && field === "taxId") {
        this.fieldRefusal = t("invoice_customer.document_number_invalid");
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
    const sent = this.searchText;
    this.downloading = group;
    this.refusal = null;
    try {
      const file = await this.api.downloadInvoiceCustomerData(sent, group.groupId);
      if (download !== this.#download) return;
      saveFile(file.blob, file.fileName ?? "invoice-customer-data.zip");
      this.#scope?.commit(sent);
    } catch (error) {
      if (download !== this.#download) return;
      this.refusal = { code: codeOf(error), action: "download", group };
    } finally {
      if (download === this.#download) this.downloading = null;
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

  #columns(deliveries: Map<string, string>): DataTableColumn<FoundInvoice>[] {
    return [
      { key: "invoice", label: t("invoice_customer.col.invoice"), cell: (row) => row.invoice },
      {
        key: "issued",
        label: t("invoice_customer.col.issued"),
        cell: (row) => formatRecentDate(row.issuedAt, currentLocale()),
      },
      {
        key: "name",
        label: t("invoice_customer.col.name"),
        cell: (row) =>
          html`${row.name}${deliveries.has(row.saleId) ? html`<span part="secondary">${deliveries.get(row.saleId)}</span>` : nothing}`,
      },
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
  #resultTable(title: string) {
    return <Row>(
      rows: Row[],
      columns: DataTableColumn<Row>[],
      phoneRow: (row: Row) => TablePhoneRow,
      document?: (row: Row) => GuestDocument | undefined,
    ) => {
      const links = this.canInspectInvoices && document && rows.some(document);
      if (links)
        columns.push({
          ...rowLinkColumn<Row>(t("orders.view")),
          cell: (row) => (document(row) ? rowLinkChevron() : nothing),
        });
      return html`<wt-data-table
        aria-label=${title}
        noMatchesMessage=${tableNoMatches()}
        .rows=${rows}
        .columns=${columns}
        .rowKey=${(_: Row, index: number) => String(index)}
        .rowActivation=${(row: Row) => (links && document(row) ? "click" : "none")}
        .rowHref=${links ? (row: Row) => (document(row) ? previewAddress(document(row)!) : null) : undefined}
        .rowClick=${links ? (row: Row) => void navigationGuardFor(window)?.write(previewAddress(document(row)!)) : undefined}
        .rowClickLabel=${(row: Row) => (document?.(row) ? t("orders.view") + " · " + document(row)!.invoice : "")}
        .phoneRow=${this.#phone.matches ? phoneRow : undefined}
      ></wt-data-table>`;
    };
  }

  #bookings(found: InvoiceCustomerSearchDto, title: string) {
    if (!found.bookings?.length) return nothing;
    type Visit = NonNullable<InvoiceCustomerSearchDto["bookings"]>[number];
    const when = (row: Visit) =>
      formatRecentDate(row.bookingDate, currentLocale()) + " " + row.bookingTime.slice(0, 5);
    const guests = (row: Visit) =>
      row.partySize === 1
        ? bookingText("booking.one_guest", currentLocale())
        : bookingText("booking.guests", currentLocale()).replace("{count}", String(row.partySize));
    const state = (row: Visit) => bookingStatusName(row.status, currentLocale());
    return this.#resultTable(title)(
      found.bookings,
      [
        { key: "booking", label: t("invoice_customer.booking_time"), cell: when },
        { key: "status", label: t("orders.status"), cell: state },
        {
          key: "guests",
          numeric: true,
          label: bookingText("booking.party_size", currentLocale()),
          cell: (row) => row.partySize,
        },
      ],
      (row) => ({ title: when(row), end: state(row), detail: guests(row) }),
    );
  }

  #guestTable(found: InvoiceCustomerSearchDto, title: string) {
    const order = found.orders?.[0];
    const payments = found.payments ?? [];
    const number = (row: { orderNumber: number }) =>
      fill("orders.order_number", { number: String(row.orderNumber) });
    const collection = t("invoice_customer.collection");
    const documents =
      found.receipts?.filter((row): row is GuestDocument => "issueDay" in row) ?? [];
    const table = this.#resultTable(title);
    const orderTable = order
      ? table(
          [order],
          [
            { key: "number", label: t("orders.col.bill"), cell: number },
            { key: "collection", label: collection, cell: (row) => minute(row.wantedAt) },
            {
              key: "status",
              label: t("orders.status"),
              cell: (row) => t(`orders.status.${row.status}`),
            },
          ],
          (row) => ({
            title: number(row),
            detail: phoneRowJoined(
              [
                phoneRowLabelled(collection, minute(row.wantedAt)),
                t(`orders.status.${row.status}`),
              ],
              " · ",
            ),
          }),
        )
      : nothing;
    if (!payments.length) {
      if (order) return orderTable;
      if (!documents.length) return nothing;
      const issued = (row: GuestDocument) => documentKind(row) + " · " + minute(row.issuedAt);
      const total = (row: GuestDocument) => formatMoney(row.total, currentLocale());
      const email = t("orders.detail.medium_email");
      return table(
        documents,
        [
          {
            key: "number",
            label: t("orders.print_document.document"),
            cell: (row) => html`${row.invoice}<span part="secondary">${issued(row)}</span>`,
          },
          {
            key: "status",
            label: email,
            cell: (row) =>
              row.sentAt
                ? html`${t("invoice_customer.sent")}<span part="secondary"
                      >${minute(row.sentAt)}</span
                    >`
                : delivery(row),
          },
          { key: "total", label: t("invoice_customer.col.total"), numeric: true, cell: total },
        ],
        (row) => ({
          title: row.invoice,
          end: total(row),
          detail: html`${issued(row)}<span part="secondary"
              >${row.sentAt ? delivery(row) : phoneRowLabelled(email, delivery(row))}</span
            >`,
        }),
        (row) => row,
      );
    }
    const rows = payments.map((payment) => ({
      number: number(payment),
      when: minute(payment.createdAt),
      amount: formatMoney(payment.amount, currentLocale()),
      state: paymentStatus(payment),
      refund:
        payment.refunded === "0.00"
          ? ""
          : fill("orders.detail.refund", {
              amount: formatMoney(payment.refunded, currentLocale()),
            }),
      receipt: documents.find((row) => row.saleId === payment.saleId),
    }));
    return html`${orderTable}${table(
      rows,
      [
        {
          key: "number",
          label: t("orders.col.bill"),
          cell: (row) => html`${row.number}<span part="secondary">${row.when}</span>`,
        },
        {
          key: "status",
          label: t("orders.status"),
          cell: (row) => html`${row.state}<span part="secondary">${row.refund}</span>`,
        },
        { key: "amount", label: t("sales.amount"), numeric: true, cell: (row) => row.amount },
        {
          key: "document",
          label: t("orders.print_document.document"),
          cell: ({ receipt }) =>
            receipt
              ? html`${receipt.invoice}<span part="secondary">${delivery(receipt)}</span>`
              : "—",
        },
      ],
      (row) => ({
        title: row.number,
        end: row.amount,
        detail: html`${phoneRowJoined([row.when, row.state], " · ")}
        ${row.refund ? html`<span part="secondary">${row.refund}</span>` : nothing}
        ${row.receipt ? html`<span part="secondary">${documentKind(row.receipt)} ${row.receipt.invoice} · ${delivery(row.receipt)}</span>` : nothing}`,
      }),
      (row) => row.receipt,
    )}`;
  }
  #renderFound() {
    const result = this.found;
    if (!result) return nothing;
    if ("state" in result && result.state === "failed") return nothing;
    if ("state" in result)
      return html`<p role="status">${t(`invoice_customer.search_${result.state}`)}</p>`;
    if (!result.customers.length)
      return html`<div data-test="none">${emptyReadMessage(t("invoice_customer.none"))}</div>`;
    return html`${result.customers.map((found, index) => {
      const { identifierType, identifierCountryCode } = found;
      const deliveries = new Map(
        found.receipts?.map((row) => [
          row.saleId,
          [row.email, delivery(row)].filter(Boolean).join(" · "),
        ]),
      );
      const label = found.invoices.length
        ? [
            t(`invoice_customer.identifier.${identifierType ?? "tax-number"}`),
            identifierCountryCode && documentCountryNameFor(identifierCountryCode, currentLocale()),
            found.taxId,
          ]
            .filter(Boolean)
            .join(" · ")
        : [found.name, found.phone, found.email].filter(Boolean).join(" · ");
      const primary = found.invoices.length
        ? countOf("invoice_customer.count", found.invoices.length)
        : found.orders?.[0] && found.payments?.length
          ? fill("orders.order_number", { number: String(found.orders[0].orderNumber) })
          : found.orders
            ? t("invoice_customer.order")
            : found.payments
              ? t("invoice_customer.payment")
              : found.receipts?.length
                ? t("invoice_customer.document")
                : "";
      const visits = found.bookings?.length
        ? countOf("invoice_customer.bookings", found.bookings.length)
        : "";
      const count = [primary, visits].filter(Boolean).join(" · ");
      const title = label + " · " + count;
      const headingCount = count.replace(/(\d+) | (?=\d+$)/g, "$1\u00a0");
      return html`<section>
        <h3>${label} · <span data-test="count">${headingCount}</span></h3>
        ${
          found.invoices.length
            ? html`<wt-data-table
                aria-label=${title}
                noMatchesMessage=${tableNoMatches()}
                .rows=${this.expanded.has(index) ? found.invoices : found.invoices.slice(0, 3)}
                .columns=${this.#columns(deliveries)}
                .phoneRow=${
                  this.#phone.matches
                    ? (row: FoundInvoice) => ({
                        title: row.invoice,
                        end: formatMoney(row.total, currentLocale()),
                        detail: phoneRowJoined(
                          [
                            formatRecentDate(row.issuedAt, currentLocale()),
                            row.name,
                            deliveries.get(row.saleId) ?? "",
                          ],
                          " · ",
                        ),
                      })
                    : undefined
                }
                .rowKey=${(row: FoundInvoice) => row.invoice}
                .rowHref=${this.canInspectInvoices ? previewAddress : undefined}
                .rowClick=${
                  this.canInspectInvoices
                    ? (row: FoundInvoice) =>
                        void navigationGuardFor(window)?.write(previewAddress(row))
                    : undefined
                }
                .rowClickLabel=${(row: FoundInvoice) => fill("tax_office.open_label", { number: row.invoice })}
              ></wt-data-table>`
            : this.#guestTable(found, title)
        }
        ${this.#more(index, found.invoices.length, title)} ${this.#bookings(found, title)}
        <div>
          <wt-button
            aria-label=${t("person.download_data") + " · " + title}
            variant="secondary"
            data-test="download"
            ?disabled=${this.downloading !== null}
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
        ${
          this.downloading === found
            ? html`<p role="status" data-test="preparing">${t("invoice_customer.preparing")}</p>`
            : nothing
        }
      </section>`;
    })}${
      result.nextPage === undefined
        ? nothing
        : html`<div class="more-results">
            <wt-button
              data-test="more-customers"
              ?loading=${this.searching}
              ?disabled=${this.downloading !== null}
              @click=${() => void this.#find(result.nextPage)}
            >
              ${t("invoice_customer.more_results")}
            </wt-button>
            ${this.refusal?.action === "more" ? html`<div class="refusal">${formMessage(this.refusal.message ?? this.#refusalText(this.refusal))} ${this.#renderSignIn(this.refusal)}</div>` : nothing}
          </div>`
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
    const findRefusal =
      this.found && "state" in this.found && this.found.state === "failed"
        ? t("invoice_customer.search_failed")
        : this.refusal?.action === "find"
          ? this.#refusalText(this.refusal)
          : "";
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
                wrap-label
                required
                autocomplete="off"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                .label=${t("invoice_customer.tax_id")}
                .placeholder=${t("invoice_customer.tax_id_hint")}
                .value=${live(this.searchText)}
                .error=${ownProblem || this.fieldRefusal}
                @wt-change=${this.#edit}
              ></wt-input>
              <span class="result-total" role="status"
                >${this.found && "customers" in this.found && this.found.customers.length ? countOf("invoice_customer.results", this.found.customers.length) : nothing}</span
              >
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
          ?loading=${this.searching && !this.found}
          ?disabled=${!ready || (this.searching && this.found !== null)}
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
