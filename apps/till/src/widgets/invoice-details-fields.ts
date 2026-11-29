import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import { focusFirstInvalid, submitOnEnter, draftScopeFor } from "@waitron/ui";
import type {
  AddressChosenDetail,
  AddressLookupProvider,
  ComboboxOption,
  WtAddressLookup,
  DraftScope,
  LeaveCoordinator,
  LeaveReason,
} from "@waitron/ui";
import type { AdministrativeArea } from "@waitron/country";
import {
  areaOfChosenAddress,
  cloudAddressProvider,
  countryNameFor,
  documentCountryNameFor,
  getCountryPack,
  RECIPIENT_COUNTRY_CODES,
  RECIPIENT_IDENTIFIER_POLICY,
  recipientIdentifierResult,
  recipientAddressErrors,
  composeRecipientAddress,
  recipientAddressFields,
  type CloudAddressOperation,
  type CloudAddressReply,
  type RecipientAddressDraft,
  type RecipientIdentifier,
  type RecipientIdentifierType,
} from "@waitron/country-packs";
import { isValidEmail } from "@waitron/shared";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-address-lookup.js";
import { currentLocale, t } from "../i18n/t.js";

export type InvoiceRecipient = RecipientIdentifier & {
  legalName: string;
  address: string;
  countryCode: string;
};

/** How the invoice is sent; none (undefined) is receipt paper. `saved` is the saved choice the
 * block could not confirm, sent back as it was. */
export type InvoiceSend =
  { by: "print"; printer: string } | { by: "email"; address: string } | { by: "saved" };

/** A printer's `value` must not be `receipt`, `email` or `saved`, which the list's own choices use. */
export type InvoicePrinterOption = Pick<ComboboxOption, "value" | "label">;

/** Address fields as typed, with the address line they sent. */
export interface RememberedAddress {
  address: string;
  fields: Omit<RecipientAddressDraft, "countryCode">;
}

export interface InvoiceDetails {
  recipient: InvoiceRecipient;
  send: InvoiceSend | undefined;
  /** For the opener to pass back as `rememberedAddress`. */
  typedAddress: RememberedAddress;
}

interface RecipientDraft {
  countryCode: string;
  identifierType: RecipientIdentifierType;
  identifierCountryCode: string;
  taxId: string;
  legalName: string;
  streetAddress: string;
  postalCode: string;
  locality: string;
  province: string;
  medium: string;
  email: string;
}

/** The fields a chosen address fills. */
const SEARCH_FILLS: ReadonlySet<string> = new Set([
  "streetAddress",
  "postalCode",
  "locality",
  "province",
]);

/** Whether a refusal names one of these fields, so it shows under that field. */
export function refusesAField(refusal: string, refusalField: string): boolean {
  return (
    refusal !== "" &&
    [
      "taxId",
      "identifierType",
      "identifierCountryCode",
      "countryCode",
      "legalName",
      "address",
      "email",
      "printer",
    ].includes(refusalField)
  );
}

/** The server splits a Spanish address on commas (`completeSpanishPostalAddress`), so a name such
 * as "Balears, Illes" is written by its first comma-free name. */
function provinceName(area: AdministrativeArea): string {
  return [area.name, ...(area.aliases ?? [])].find((name) => !name.includes(",")) ?? area.name;
}

function samePrinters(a: InvoicePrinterOption[], b: InvoicePrinterOption[] = []): boolean {
  return (
    a.length === b.length &&
    a.every((option, index) => option.value === b[index]!.value && option.label === b[index]!.label)
  );
}

function sameSend(a: InvoiceSend | undefined, b: InvoiceSend | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a.by === "print") return b.by === "print" && a.printer === b.printer;
  if (a.by === "email") return b.by === "email" && a.address === b.address;
  return a.by === b.by;
}

function mediumOf(send: InvoiceSend | undefined): string {
  if (send === undefined) return "receipt";
  if (send.by === "print") return send.printer;
  return send.by;
}

/** Rendered in light DOM so the host's form, focus and field queries reach the fields; the host
 * includes {@link invoiceDetailsFieldsStyles}. */
export const invoiceDetailsFieldsStyles = css`
  till-invoice-details-fields {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
    width: var(--wt-form-max-width);
    max-width: 100%;
  }

  till-invoice-details-fields[layout="screen"] {
    gap: var(--wt-space-2);
    width: auto;
  }

  till-invoice-details-fields .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--wt-tap-min) * 3.75)), 1fr));
    gap: var(--wt-space-2) var(--wt-space-5);
  }

  /* The Spanish postcode label does not fit half a phone's width. */
  till-invoice-details-fields .pair:lang(es) {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--wt-tap-min) * 5)), 1fr));
  }

  till-invoice-details-fields .send-heading {
    margin: var(--wt-space-2) 0 0;
    padding-inline: calc(var(--wt-space-4) - var(--wt-space-3));
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    letter-spacing: var(--wt-letter-spacing-caps);
    text-transform: uppercase;
  }

  till-invoice-details-fields .note {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

/**
 * The full invoice's recipient and send fields. It never saves and draws no window or foot: the
 * opener reads {@link check}, {@link changed} and {@link failed}, and calls {@link commit} after a
 * save. It fires `invoice-details-change` whenever what those report may have changed, and
 * `invoice-details-edit` when the refused field is edited.
 */
@customElement("till-invoice-details-fields")
export class TillInvoiceDetailsFields extends LitElement {
  @property({ attribute: false }) refusal = "";
  @property({ attribute: false }) refusalField = "";
  /** `screen` is the full screen's order, with Print it or Email it and one Printer dropdown. */
  @property({ reflect: true }) layout: "window" | "screen" = "window";
  @property({
    attribute: false,
    hasChanged: (value: InvoicePrinterOption[], old?: InvoicePrinterOption[]) =>
      !samePrinters(value, old),
  })
  printers: InvoicePrinterOption[] = [];
  @property({ attribute: false }) emailOffered = false;
  /** Shown under the send choice, such as why Email is not offered. */
  @property({ attribute: false }) emailNote = "";
  /** Lists the saved choice the block cannot confirm under this label. */
  @property({ attribute: false }) unconfirmedLabel = "";
  /** Shows the send choice, even when receipt paper is all it offers. */
  @property({ attribute: false }) offerSend = false;
  /** Chosen on opening, and again whenever the chosen option is withdrawn. */
  @property({
    attribute: false,
    hasChanged: (value?: InvoiceSend, old?: InvoiceSend) => !sameSend(value, old),
  })
  send?: InvoiceSend;
  /** The Email field's starting text when {@link send} is not an email. */
  @property({ attribute: false }) emailAddress = "";
  /** The saved choice is no longer offered, so opening on {@link send} already counts as a change. */
  @property({ attribute: false }) sendReplaced = false;
  @property({ attribute: false }) recipient?: InvoiceRecipient | null;
  /** Fills the address fields in place of splitting {@link recipient}'s address, when its line is
   * that address. */
  @property({ attribute: false }) rememberedAddress?: RememberedAddress;
  @property({ attribute: false }) addressProvider?: AddressLookupProvider;
  @property({ attribute: false }) lookupAddress?: (
    operation: CloudAddressOperation,
    signal: AbortSignal,
  ) => Promise<CloudAddressReply>;
  /** The button Enter in a single-line field presses. */
  @property({ attribute: false }) submitButton: () => HTMLElement | null = () => null;
  @state() private cloudProvider?: AddressLookupProvider;
  @state() private addressAttribution?: { text: string };
  #availabilityRequest?: AbortController;
  #addressRequest?: AbortController;
  @state() private attempted = false;
  @state() private countryCode = "ES";
  @state() private identifierType: RecipientIdentifierType = "tax-number";
  @state() private identifierCountryCode = "";
  @state() private taxId = "";
  @state() private legalName = "";
  @state() private streetAddress = "";
  @state() private postalCode = "";
  @state() private locality = "";
  @state() private province = "";
  @state() private medium = "receipt";
  @state() private email = "";
  /** The chosen country a found address was not in, until another choice or country. */
  @state() private foreignAddressCountry?: string;

  #active = true;
  /** The printer Print it returns to. */
  #printMedium?: string;
  #scope?: DraftScope<RecipientDraft>;
  #leave?: LeaveCoordinator;
  #baseline?: RecipientDraft;
  #submitted?: RecipientDraft;
  #opening = {};
  readonly #beforeLeave = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  /** A reattached block registers its draft again. */
  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  /** For a window's `beforeClose`; absent with no application to ask. */
  get beforeLeave(): ((reason: LeaveReason) => Promise<boolean>) | undefined {
    return this.#leave ? this.#beforeLeave : undefined;
  }

  get changed(): boolean {
    return this.#scope?.isDirty() === true;
  }

  /** A check found an invalid field that is still invalid. */
  get failed(): boolean {
    return this.attempted && Object.values(this.#errors()).some(Boolean);
  }

  #value(): RecipientDraft {
    return {
      countryCode: this.countryCode,
      identifierType: this.identifierType,
      identifierCountryCode: this.identifierCountryCode,
      taxId: this.taxId,
      legalName: this.legalName,
      streetAddress: this.streetAddress,
      postalCode: this.postalCode,
      locality: this.locality,
      province: this.province,
      medium: this.medium,
      email: this.email,
    };
  }

  #offered(): InvoicePrinterOption[] {
    if (!this.offerSend) return [];
    const offered = [{ value: "receipt", label: t("invoice.delivery_receipt") }, ...this.printers];
    if (this.emailOffered) offered.push({ value: "email", label: t("invoice.delivery_email") });
    if (this.unconfirmedLabel !== "")
      offered.push({ value: "saved", label: this.unconfirmedLabel });
    return offered;
  }

  #send(): InvoiceSend | undefined {
    if (!this.offerSend || this.medium === "receipt") return undefined;
    if (this.medium === "email") return { by: "email", address: this.email };
    if (this.medium === "saved") return { by: "saved" };
    return { by: "print", printer: this.medium };
  }

  #notify(): void {
    this.dispatchEvent(
      new CustomEvent("invoice-details-change", { bubbles: true, composed: true }),
    );
  }

  #changed(): void {
    this.#scope?.changed();
    this.#notify();
  }

  /**
   * Marks the errors and, while any field is invalid, focuses the first and returns nothing.
   * Otherwise returns the details and keeps them for {@link commit}.
   */
  check(): InvoiceDetails | undefined {
    if (!this.isConnected || !this.#active) return undefined;
    this.attempted = true;
    if (Object.values(this.#errors()).some(Boolean)) {
      void this.updateComplete.then(() => focusFirstInvalid(this));
      return undefined;
    }
    const identifier = this.#identifierResult();
    if (!identifier.valid) return undefined;
    this.#submitted = this.#value();
    this.#cancelAddressSearch();
    const address = composeRecipientAddress(this.#value());
    const { streetAddress, postalCode, locality, province } = this;
    return {
      recipient: {
        ...identifier.value,
        legalName: this.legalName.trim(),
        address,
        countryCode: this.countryCode,
      },
      send: this.#send(),
      typedAddress: { address, fields: { streetAddress, postalCode, locality, province } },
    };
  }

  /** Forgets the latest check, for a save that keeps none of these fields. */
  forgetCheck(): void {
    this.#submitted = undefined;
    this.#cancelAddressSearch();
  }

  /**
   * Taken when a save starts. The returned call, once the save has succeeded, takes what the
   * latest check sent as the starting point, and answers whether nothing has changed since.
   */
  commit(): () => boolean {
    const opening = this.#opening;
    const submitted = this.#submitted;
    const scope = this.#scope;
    const addressAttribution = this.addressAttribution;
    return () => {
      if (!this.isConnected || !this.#active || this.#opening !== opening) return false;
      if (this.addressAttribution === addressAttribution) this.addressAttribution = undefined;
      if (submitted) {
        this.#baseline = { ...submitted };
        scope?.commit(submitted);
        this.#notify();
        if (scope?.isDirty()) return false;
      }
      this.addressAttribution = undefined;
      return true;
    };
  }

  /** Stops the fields for good, as their window closes. */
  close(): void {
    this.#active = false;
    this.#release();
  }

  focusTaxId(): void {
    this.querySelector<HTMLElement>("wt-input[name=taxId]")?.focus();
  }

  #release(): void {
    this.#stopAddressLookup();
    this.#scope?.dispose();
    this.#scope = undefined;
  }

  override willUpdate(changed: PropertyValues): void {
    if (
      (changed.has("printers") || changed.has("emailOffered") || changed.has("unconfirmedLabel")) &&
      this.#baseline !== undefined &&
      !this.#offered().some((option) => option.value === this.medium)
    ) {
      this.medium = mediumOf(this.send);
      this.#changed();
    }
    if (!this.isConnected || !this.#active) return;
    if (this.#scope) {
      if (
        changed.has("countryCode") ||
        changed.has("lookupAddress") ||
        changed.has("addressProvider")
      )
        this.#readAddressProvider();
      return;
    }
    if (this.#baseline === undefined) {
      this.medium = mediumOf(this.send);
      this.email = this.send?.by === "email" ? this.send.address : this.emailAddress;
      if (this.medium !== "email") this.#printMedium = this.medium;
      const saved = this.recipient;
      if (saved) {
        this.identifierType = saved.identifierType ?? "tax-number";
        this.identifierCountryCode = saved.identifierCountryCode ?? "";
        this.taxId = saved.taxId;
        this.legalName = saved.legalName;
        this.countryCode = saved.countryCode;
        const remembered = this.rememberedAddress;
        Object.assign(
          this,
          remembered?.address === saved.address
            ? remembered.fields
            : recipientAddressFields(saved.address, saved.countryCode),
        );
      }
      // "" equals no option, so opening on a replaced saved choice is already a change.
      this.#baseline = { ...this.#value(), medium: this.sendReplaced ? "" : this.medium };
    }
    const { coordinator, scope } = draftScopeFor<RecipientDraft>(this, {
      id: this,
      current: () => this.#value(),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) =>
        Object.keys(a).every((key) => {
          const field = key as keyof RecipientDraft;
          if (field === "email" && a.medium !== "email" && b.medium !== "email") return true;
          if (
            field === "identifierCountryCode" &&
            a.identifierType === "tax-number" &&
            b.identifierType === "tax-number"
          )
            return true;
          const canonical = (draft: RecipientDraft) => {
            const value = draft[field];
            if (field !== "taxId") return value.trim();
            if (draft.identifierType !== "tax-number") return value;
            const result = recipientIdentifierResult({ taxId: value });
            return result.valid ? result.value.taxId : value.trim();
          };
          return canonical(a) === canonical(b);
        }),
      restore: (value) => {
        this.#cancelAddressSearch();
        this.addressAttribution = undefined;
        Object.assign(this, value);
        this.#notify();
      },
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit(this.#baseline);
    this.#readAddressProvider();
    this.#notify();
  }

  #readAddressProvider(): void {
    this.#stopAddressLookup();
    this.cloudProvider = undefined;
    const lookup = this.lookupAddress;
    if (this.countryCode !== "ES" || this.addressProvider || !lookup) return;

    const availability = (this.#availabilityRequest = new AbortController());
    void cloudAddressProvider(
      (operation, signal) => {
        if (operation.kind === "available") return lookup(operation, availability.signal);
        this.#addressRequest?.abort();
        const request = (this.#addressRequest = new AbortController());
        return lookup(
          operation,
          signal ? AbortSignal.any([request.signal, signal]) : request.signal,
        );
      },
      () => (currentLocale() === "es-ES" ? "es" : "en"),
    )
      .then((provider) => {
        if (this.#active && !availability.signal.aborted) this.cloudProvider = provider;
      })
      .catch(() => {});
  }

  override disconnectedCallback(): void {
    this.#opening = {};
    this.#release();
    this.addressAttribution = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #identifierResult() {
    return recipientIdentifierResult({
      taxId: this.taxId,
      ...(this.identifierType === "tax-number"
        ? {}
        : {
            identifierType: this.identifierType,
            identifierCountryCode: this.identifierCountryCode,
          }),
    });
  }

  #errors() {
    const identity = this.#identifierResult();
    const address = recipientAddressErrors(this.#value());
    return {
      taxId:
        !identity.valid && identity.field === "taxId"
          ? t(
              this.taxId.trim() === ""
                ? "invoice.identifier_required"
                : this.identifierType === "tax-number"
                  ? "invoice.tax_id_invalid"
                  : "invoice.document_number_invalid",
            )
          : "",
      identifierType:
        !identity.valid && identity.field === "identifierType"
          ? t("invoice.document_type_invalid")
          : "",
      identifierCountryCode:
        !identity.valid && identity.field === "identifierCountryCode"
          ? t("invoice.document_country_required")
          : "",
      countryCode: address.countryCode ? t("invoice.country_required") : "",
      legalName: this.legalName.trim() === "" ? t("invoice.name_required") : "",
      streetAddress: address.streetAddress ? t("invoice.street_address_required") : "",
      postalCode: address.postalCode ? t("invoice.postal_code_invalid") : "",
      locality:
        address.locality === "invalid"
          ? t("invoice.locality_comma")
          : address.locality
            ? t("invoice.locality_required")
            : "",
      province:
        address.province === "invalid"
          ? t("invoice.province_comma")
          : address.province
            ? t("invoice.province_required")
            : "",
      email:
        !this.offerSend || this.medium !== "email" || isValidEmail(this.email)
          ? ""
          : t("invoice.email_invalid"),
    };
  }

  #change(
    field: Exclude<keyof RecipientDraft, "medium">,
    event: CustomEvent<{ value: string }>,
  ): void {
    event.stopPropagation();
    if (!this.isConnected || !this.#active) return;
    if (field === "identifierType")
      this.identifierType = event.detail.value as RecipientIdentifierType;
    else this[field] = event.detail.value;
    if (SEARCH_FILLS.has(field)) {
      if (field !== "streetAddress") this.#cancelAddressSearch();
      this.addressAttribution = undefined;
    }
    if (field === "countryCode") {
      this.addressAttribution = undefined;
      this.foreignAddressCountry = undefined;
    }
    this.#changed();
    this.#edited(field === "streetAddress" ? "address" : field);
    if (field === "identifierType" && this.identifierType === "tax-number")
      this.#edited("identifierCountryCode");
  }

  /** Free the box connection as well as invalidating the answer. */
  #cancelAddressSearch(): void {
    this.#addressRequest?.abort();
    this.#addressRequest = undefined;
    this.querySelector<WtAddressLookup>("wt-address-lookup")?.cancelSearch();
  }

  #stopAddressLookup(): void {
    this.#availabilityRequest?.abort();
    this.#availabilityRequest = undefined;
    this.#cancelAddressSearch();
  }

  #onAddressChosen(event: CustomEvent<AddressChosenDetail>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.#active) return;
    const address = event.detail.address;
    if (address.countryCode !== this.countryCode) {
      this.foreignAddressCountry = this.countryCode;
      return;
    }
    this.foreignAddressCountry = undefined;
    this.addressAttribution = address.attribution ? { text: address.attribution } : undefined;
    const pack = getCountryPack(this.countryCode);
    const area = pack === undefined ? undefined : areaOfChosenAddress(pack, address);
    this.streetAddress = address.lines.join(", ");
    this.postalCode = address.postalCode;
    this.locality = address.locality;
    this.province = area === undefined ? "" : provinceName(area);
    this.#changed();
    this.#edited("address");
  }

  #chooseSend(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.#active) return;
    this.medium = event.detail.value;
    if (this.medium !== "email") this.#printMedium = this.medium;
    this.#changed();
    this.#edited("printer");
  }

  #chooseBy(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.#active) return;
    const kept = this.#offered().some((option) => option.value === this.#printMedium);
    this.medium =
      event.detail.value === "email"
        ? "email"
        : ((kept ? this.#printMedium : undefined) ?? this.printers[0]?.value ?? "receipt");
    this.#changed();
    this.#edited("printer");
  }

  #edited(field: string): void {
    if (field === this.refusalField) {
      this.dispatchEvent(
        new CustomEvent("invoice-details-edit", {
          detail: { field },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  #fieldError(field: string, localError: string): string {
    return (this.attempted && localError) || (this.refusalField === field ? this.refusal : "");
  }

  #enter(event: KeyboardEvent): void {
    submitOnEnter(event, this.submitButton());
  }

  #emailField() {
    return html`<wt-input
      name="email"
      type="email"
      required
      autocomplete="off"
      .label=${t("invoice.email")}
      .value=${live(this.email)}
      .error=${this.#fieldError("email", this.#errors().email)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("email", event)}
      @keydown=${(event: KeyboardEvent) => this.#enter(event)}
    ></wt-input>`;
  }

  #renderSend() {
    const offered = this.#offered();
    if (offered.length === 0) return nothing;
    return html`<wt-combobox
        name="delivery"
        search="never"
        .label=${t("invoice.delivery")}
        .options=${offered}
        .value=${this.medium}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#chooseSend(event)}
      ></wt-combobox>
      ${this.medium === "email" ? this.#emailField() : nothing}`;
  }

  /** The screen's send choice: Print it or Email it, then the printer or the customer's email. */
  #renderSendSection() {
    if (this.#offered().length === 0) return nothing;
    const byEmail = this.medium === "email";
    const printers = [
      ...this.printers,
      { value: "receipt", label: t("invoice.delivery_receipt") },
      ...(this.unconfirmedLabel === "" ? [] : [{ value: "saved", label: this.unconfirmedLabel }]),
    ];
    return html`<h2 class="send-heading" data-send-heading>${t("invoice.send_heading")}</h2>
      ${
        this.emailOffered
          ? html`<wt-segmented-control
              name="delivery"
              equal-width
              hide-label
              variant="dark"
              .label=${t("invoice.send_heading")}
              .options=${[
                { value: "print", label: t("invoice.send_print") },
                { value: "email", label: t("invoice.send_email") },
              ]}
              .value=${byEmail ? "email" : "print"}
              @wt-change=${(event: CustomEvent<{ value: string }>) => this.#chooseBy(event)}
            ></wt-segmented-control>`
          : nothing
      }
      ${
        byEmail
          ? this.#emailField()
          : html`<wt-combobox
              name="printer"
              search="never"
              .label=${t("invoice.printer")}
              .options=${printers}
              .value=${this.medium}
              .error=${this.#fieldError("printer", "")}
              @wt-change=${(event: CustomEvent<{ value: string }>) => this.#chooseSend(event)}
            ></wt-combobox>`
      }`;
  }

  override render() {
    const errors = this.#errors();
    const identifierType = html`<wt-combobox
      name="identifierType"
      search="never"
      required
      .label=${t("invoice.identifier_type")}
      .value=${this.identifierType}
      .options=${(["tax-number", "vat-number", "passport", "residence-country-id", "residence-certificate", "other-document"] as const).map((value) => ({ value, label: t(`invoice.identifier.${value}`) }))}
      .error=${this.#fieldError("identifierType", errors.identifierType)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("identifierType", event)}
    ></wt-combobox>`;
    const identifierCountry =
      this.identifierType === "tax-number"
        ? nothing
        : html`<wt-combobox
            name="identifierCountryCode"
            required
            .label=${t("invoice.identifier_country")}
            .value=${this.identifierCountryCode}
            .options=${RECIPIENT_IDENTIFIER_POLICY.documentCountryCodes.map((value) => ({ value, label: documentCountryNameFor(value, currentLocale()) }))}
            .error=${this.#fieldError("identifierCountryCode", errors.identifierCountryCode)}
            @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("identifierCountryCode", event)}
          ></wt-combobox>`;
    const taxId = html`<wt-input
      name="taxId"
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      required
      autocomplete="off"
      .label=${t(this.identifierType === "tax-number" ? "invoice.tax_id" : "invoice.document_number")}
      .value=${live(this.taxId)}
      .error=${this.#fieldError("taxId", errors.taxId)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("taxId", event)}
      @keydown=${(event: KeyboardEvent) => this.#enter(event)}
    ></wt-input>`;
    const legalName = html`<wt-input
      name="legalName"
      required
      autocomplete="off"
      .label=${t("invoice.legal_name")}
      .value=${live(this.legalName)}
      .error=${this.#fieldError("legalName", errors.legalName)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("legalName", event)}
      @keydown=${(event: KeyboardEvent) => this.#enter(event)}
    ></wt-input>`;
    const address = html`<wt-address-lookup
      name="address"
      .appliedAttribution=${this.addressAttribution?.text}
      .provider=${this.countryCode === "" ? undefined : (this.addressProvider ?? this.cloudProvider)}
      country-code=${this.countryCode}
      .ignoredSearchWords=${getCountryPack(this.countryCode)?.addressSearchIgnoredWords}
      unavailable-label=${t("invoice.address_lookup.unavailable")}
      .message=${
        this.foreignAddressCountry === undefined
          ? ""
          : t("invoice.address_lookup.other_country").replace("{country}", () =>
              countryNameFor(this.foreignAddressCountry!, currentLocale()),
            )
      }
      @wt-address-chosen=${(event: CustomEvent<AddressChosenDetail>) => this.#onAddressChosen(event)}
      required
      autocomplete="off"
      .label=${t("invoice.street_address")}
      .value=${live(this.streetAddress)}
      .error=${this.#fieldError("address", errors.streetAddress)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("streetAddress", event)}
      @keydown=${(event: KeyboardEvent) => this.#enter(event)}
    ></wt-address-lookup>`;
    const postalCode = html`<wt-input
      name="postalCode"
      ?required=${this.countryCode === "ES"}
      autocomplete="off"
      .label=${t("invoice.postal_code")}
      .value=${live(this.postalCode)}
      .error=${this.attempted ? errors.postalCode : ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("postalCode", event)}
      @keydown=${(event: KeyboardEvent) => this.#enter(event)}
    ></wt-input>`;
    const locality = html`<wt-input
      name="locality"
      required
      autocomplete="off"
      .label=${t("invoice.locality")}
      .value=${live(this.locality)}
      .error=${this.attempted ? errors.locality : ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("locality", event)}
      @keydown=${(event: KeyboardEvent) => this.#enter(event)}
    ></wt-input>`;
    const province = html`<wt-input
      name="province"
      ?required=${this.countryCode === "ES"}
      autocomplete="off"
      .label=${t("invoice.province")}
      .value=${live(this.province)}
      .error=${this.attempted ? errors.province : ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("province", event)}
      @keydown=${(event: KeyboardEvent) => this.#enter(event)}
    ></wt-input>`;
    const country = html`<wt-combobox
      name="countryCode"
      required
      .label=${t("invoice.country")}
      .value=${this.countryCode}
      .options=${RECIPIENT_COUNTRY_CODES.map((value) => ({ value, label: countryNameFor(value, currentLocale()) }))}
      .error=${this.#fieldError("countryCode", errors.countryCode)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("countryCode", event)}
    ></wt-combobox>`;
    const note =
      this.emailNote === "" ? nothing : html`<p class="note" data-email-note>${this.emailNote}</p>`;
    if (this.layout === "screen")
      return html`${taxId}${identifierType}${identifierCountry}${legalName}${country}${address}
        <div class="pair">${postalCode}${locality}</div>
        ${province}${this.#renderSendSection()}${note}`;
    return html`${identifierType}${identifierCountry}${taxId}${legalName}${address}${postalCode}${locality}${province}${country}${this.#renderSend()}${note}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-invoice-details-fields": TillInvoiceDetailsFields;
  }
}
