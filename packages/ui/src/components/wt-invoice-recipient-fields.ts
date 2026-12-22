import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui-core/unsaved-changes";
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
import { FormFeedback } from "../form-feedback.js";
import { draftScopeFor } from "../leave-controller.js";
import { submitOnEnter } from "../submit-on-enter.js";
import { invoiceIdentifierFields } from "../invoice-identifier-fields.js";
import type { ComboboxOption } from "./wt-combobox.js";
import type {
  AddressChosenDetail,
  AddressLookupProvider,
  WtAddressLookup,
} from "./wt-address-lookup.js";
import "./wt-combobox.js";
import "./wt-address-lookup.js";
import "./wt-segmented-control.js";

export type InvoiceRecipient = RecipientIdentifier & {
  legalName: string;
  address: string;
  countryCode: string;
};

/** How the invoice is sent; none (undefined) is receipt paper. `saved` is the saved choice the
 * block could not confirm, sent back as it was. */
export type InvoiceSend =
  { by: "print"; printer: string } | { by: "email"; address: string } | { by: "saved" };

/** A Printer choice; `receipt` is receipt paper, and no value may be `email` or `saved`, which the
 * block's own choices use. */
export type InvoicePrinterOption = Pick<
  ComboboxOption,
  "value" | "label" | "group" | "description" | "valueLabel" | "trailing"
>;

/** Address fields as typed, with the address line they sent. */
export interface RememberedAddress {
  address: string;
  fields: Omit<RecipientAddressDraft, "countryCode">;
}

/** The words the fields show, in the host's language. `addressLookupOtherCountry` holds a
 * `{country}` slot. */
export interface InvoiceRecipientFieldsLabels {
  taxId: string;
  documentNumber: string;
  identifierType: string;
  identifierCountry: string;
  identifierTypes: Record<RecipientIdentifierType, string>;
  legalName: string;
  country: string;
  addressLookupUnavailable: string;
  addressLookupOtherCountry: string;
  streetAddress: string;
  postalCode: string;
  locality: string;
  province: string;
  email: string;
  sendHeading: string;
  sendPrint: string;
  sendEmail: string;
  printer: string;
  /** Shown under an empty Printer field; without it, no printer is required. */
  printerRequired?: string;
  identifierRequired: string;
  taxIdInvalid: string;
  documentNumberInvalid: string;
  documentTypeInvalid: string;
  documentCountryRequired: string;
  countryRequired: string;
  nameRequired: string;
  streetAddressRequired: string;
  postalCodeInvalid: string;
  localityRequired: string;
  localityComma: string;
  provinceRequired: string;
  provinceComma: string;
  emailInvalid: string;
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

/** The fields a recipient refusal (`invoice.recipient_invalid`) may name. */
export const RECIPIENT_REFUSAL_FIELDS: readonly string[] = [
  "taxId",
  "identifierType",
  "identifierCountryCode",
  "legalName",
  "address",
];

const IDENTITY_FIELDS: ReadonlySet<string> = new Set([
  "taxId",
  "identifierType",
  "identifierCountryCode",
]);

const REFUSABLE_FIELDS: ReadonlySet<string> = new Set([
  ...RECIPIENT_REFUSAL_FIELDS,
  "countryCode",
  "email",
  "printer",
]);

/** The server splits a Spanish address on commas (`completeSpanishPostalAddress`), so a name such
 * as "Balears, Illes" is written by its first comma-free name. */
function provinceName(area: AdministrativeArea): string {
  return [area.name, ...(area.aliases ?? [])].find((name) => !name.includes(",")) ?? area.name;
}

function samePrinters(a: InvoicePrinterOption[], b: InvoicePrinterOption[] = []): boolean {
  return (
    a.length === b.length &&
    a.every((option, index) => {
      const other = b[index]!;
      return (
        option.value === other.value &&
        option.label === other.label &&
        option.group === other.group &&
        option.description === other.description &&
        option.valueLabel === other.valueLabel &&
        option.trailing === other.trailing
      );
    })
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
 * includes {@link invoiceRecipientFieldsStyles}. */
export const invoiceRecipientFieldsStyles = css`
  wt-invoice-recipient-fields {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  wt-invoice-recipient-fields .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--wt-tap-min) * 3.75)), 1fr));
    gap: var(--wt-space-2) var(--wt-space-5);
  }

  /* The Spanish postcode label does not fit half a phone's width. */
  wt-invoice-recipient-fields .pair:lang(es) {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--wt-tap-min) * 5)), 1fr));
  }

  wt-invoice-recipient-fields .send-heading {
    margin: var(--wt-space-2) 0 0;
    padding-inline: calc(var(--wt-space-4) - var(--wt-space-3));
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    letter-spacing: var(--wt-letter-spacing-caps);
    text-transform: uppercase;
  }

  wt-invoice-recipient-fields .note {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

/**
 * The full invoice's recipient and send fields. It never saves and draws no frame or foot: the
 * opener reads {@link check}, {@link changed} and {@link failed}, and calls {@link commit} after a
 * save. It fires `wt-invoice-recipient-change` whenever what those report may have changed, and
 * `wt-invoice-recipient-edit` when the refused field is edited.
 */
@customElement("wt-invoice-recipient-fields")
export class WtInvoiceRecipientFields extends LitElement {
  @property({ attribute: false }) labels!: InvoiceRecipientFieldsLabels;
  /** The host's locale, which names the countries. */
  @property({ attribute: false }) locale = "en";
  @property({ attribute: false }) refusal = "";
  @property({ attribute: false }) refusalField = "";
  @property({
    attribute: false,
    hasChanged: (value: InvoicePrinterOption[], old?: InvoicePrinterOption[]) =>
      !samePrinters(value, old),
  })
  printers: InvoicePrinterOption[] = [];
  /** The printer Print it takes when none chosen earlier is still offered; one of {@link printers}. */
  @property({ attribute: false }) startPrinter = "receipt";
  @property({ attribute: false }) emailOffered = false;
  /** Shown under the send choice, such as why Email is not offered. */
  @property({ attribute: false }) emailNote = "";
  /** Lists the saved choice the block cannot confirm under this label. */
  @property({ attribute: false }) unconfirmedLabel = "";
  /** Shows the send choice, even when receipt paper is all it offers. */
  @property({ attribute: false }) offerSend = false;
  /** Leaves out the recipient, which is then neither drawn nor checked: {@link checkSend}. */
  @property({ attribute: false }) sendOnly = false;
  /** Leaves out the heading over the send choice, which still names the bar aloud. */
  @property({ attribute: false }) hideSendHeading = false;
  /** Opens the printer list over what surrounds it, instead of making room below the field. */
  @property({ attribute: false }) floatPrinterList = false;
  /** Chosen on opening, and again whenever the chosen option is withdrawn. */
  @property({
    attribute: false,
    hasChanged: (value?: InvoiceSend, old?: InvoiceSend) => !sameSend(value, old),
  })
  send?: InvoiceSend;
  /** The Email field's starting text when {@link send} is not an email. */
  @property({ attribute: false }) emailAddress = "";
  /** Opening already counts as a change: the saved delivery is no longer offered, or what is shown
   * is not the choice the opener holds. */
  @property({ attribute: false }) openedChanged = false;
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
  readonly #feedback = new FormFeedback(this);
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
  /** The email the block opened with for a recipient, and that recipient's identity, until the
   * person types an email: another identity's invoice must not go to it. `saved` while the saved
   * choice it opened on is that email and the person has picked no other. */
  #openedEmail?: { identity: string; email: string; saved: boolean };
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

  /** For the screen's `beforeClose`; absent with no application to ask. */
  get beforeLeave(): ((reason: LeaveReason) => Promise<boolean>) | undefined {
    return this.#leave ? this.#beforeLeave : undefined;
  }

  /** Whether a refusal naming `refusalField` shows under that field as the block is drawn now. */
  showsRefusal(refusal: string, refusalField: string): boolean {
    if (refusal === "" || !REFUSABLE_FIELDS.has(refusalField)) return false;
    if (refusalField === "email" || refusalField === "printer")
      return this.#offered().length > 0 && (this.medium === "email") === (refusalField === "email");
    if (this.sendOnly) return false;
    if (refusalField === "identifierCountryCode") return this.identifierType !== "tax-number";
    return true;
  }

  invalidFieldCount(refusal: string, refusalField: string): number {
    const marked = this.#feedback.attempted
      ? Object.entries(this.#drawnErrors()).filter(([, error]) => error !== "")
      : [];
    const additionalRefusal =
      this.showsRefusal(refusal, refusalField) && !marked.some(([field]) => field === refusalField);
    return marked.length + Number(additionalRefusal);
  }

  get changed(): boolean {
    return this.#scope?.isDirty() === true;
  }

  /** The identifier as typed, unchecked. */
  get identifier(): RecipientIdentifier {
    return this.identifierType === "tax-number"
      ? { taxId: this.taxId }
      : {
          taxId: this.taxId,
          identifierType: this.identifierType,
          identifierCountryCode: this.identifierCountryCode,
        };
  }

  /** A check found an invalid field that is still invalid. */
  get failed(): boolean {
    return this.#feedback.attempted && this.#invalid();
  }

  /** The send choice as it stands, unchecked. */
  get chosenSend(): InvoiceSend | undefined {
    return this.#send();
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

  /** The Printer field's choices: the printers, in the order given, then the saved choice. */
  #printerChoices(): InvoicePrinterOption[] {
    return [
      ...this.printers,
      ...(this.unconfirmedLabel === "" ? [] : [{ value: "saved", label: this.unconfirmedLabel }]),
    ];
  }

  #offered(): string[] {
    if (!this.offerSend) return [];
    const offered = this.#printerChoices().map((choice) => choice.value);
    if (this.emailOffered) offered.push("email");
    return offered;
  }

  #send(): InvoiceSend | undefined {
    if (!this.offerSend || this.medium === "receipt" || this.medium === "") return undefined;
    if (this.medium === "email") return { by: "email", address: this.email };
    if (this.medium === "saved") return { by: "saved" };
    return { by: "print", printer: this.medium };
  }

  #notify(): void {
    this.dispatchEvent(
      new CustomEvent("wt-invoice-recipient-change", { detail: {}, bubbles: true, composed: true }),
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
    if (!this.#press(true)) return undefined;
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

  /**
   * As {@link check}, answering only how the document is sent; for {@link sendOnly}. `focus` false
   * marks the errors and leaves the focus alone.
   */
  checkSend(focus = true): { send: InvoiceSend | undefined } | undefined {
    if (!this.#press(focus)) return undefined;
    this.#submitted = this.#value();
    return { send: this.#send() };
  }

  /** Marks the errors, and answers whether there are none. */
  #press(focus: boolean): boolean {
    if (!this.isConnected || !this.#active) return false;
    this.#feedback.press();
    if (!this.#invalid()) return true;
    if (focus) void this.#feedback.focus(this);
    return false;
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

  /** Stops the fields for good, as their screen closes. */
  close(): void {
    this.#active = false;
    this.#release();
  }

  /** Focuses the tax number with the caret after it: focus handed into the field selects its
   * text, and a key pressed then would replace the whole number. */
  focusTaxId(): void {
    const field = this.querySelector<HTMLElement>("wt-input[name=taxId]");
    field?.focus();
    const input = field?.shadowRoot?.querySelector("input");
    input?.setSelectionRange(input.value.length, input.value.length);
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
      !this.#offered().includes(this.medium)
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
      if (this.email !== "" && this.taxId.trim() !== "")
        this.#openedEmail = {
          identity: this.#identity(),
          email: this.email,
          saved: this.medium === "saved",
        };
      // "" equals no option, so opening is already a change.
      this.#baseline = { ...this.#value(), medium: this.openedChanged ? "" : this.medium };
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
      () => (this.locale === "es-ES" ? "es" : "en"),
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

  #identity(): string {
    const result = this.#identifierResult();
    const taxId = result.valid ? result.value.taxId : this.taxId.trim();
    const country = this.identifierType === "tax-number" ? "" : this.identifierCountryCode;
    return [this.identifierType, country, taxId].join(" ");
  }

  /** The opened email for the identity it belongs to, and none for another. */
  #followIdentity(): void {
    const opened = this.#openedEmail;
    if (opened === undefined) return;
    const same = this.#identity() === opened.identity;
    this.email = same ? opened.email : "";
    if (opened.saved) this.medium = same ? "saved" : this.startPrinter;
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

  #sendErrors() {
    return {
      email:
        !this.offerSend || this.medium !== "email" || isValidEmail(this.email)
          ? ""
          : this.labels.emailInvalid,
      printer: this.#printerMissing() ? this.labels.printerRequired! : "",
    };
  }

  #printerMissing(): boolean {
    if (this.labels.printerRequired === undefined || this.medium === "email") return false;
    const offered = this.#offered();
    return offered.length > 0 && !offered.includes(this.medium);
  }

  /** The errors of the fields now drawn. */
  #drawnErrors(): Record<string, string> {
    return this.sendOnly
      ? this.#sendErrors()
      : { ...this.#recipientErrors(), ...this.#sendErrors() };
  }

  #invalid(): boolean {
    return Object.values(this.#drawnErrors()).some(Boolean);
  }

  #recipientErrors() {
    const identity = this.#identifierResult();
    const address = recipientAddressErrors(this.#value());
    const taxNumber = this.identifierType === "tax-number";
    return {
      taxId:
        !identity.valid && identity.field === "taxId"
          ? !taxNumber
            ? this.labels.documentNumberInvalid
            : this.taxId.trim() === ""
              ? this.labels.identifierRequired
              : this.labels.taxIdInvalid
          : "",
      identifierType:
        !identity.valid && identity.field === "identifierType"
          ? this.labels.documentTypeInvalid
          : "",
      identifierCountryCode:
        (!identity.valid && identity.field === "identifierCountryCode") ||
        (!taxNumber && this.identifierCountryCode.trim() === "")
          ? this.labels.documentCountryRequired
          : "",
      countryCode: address.countryCode ? this.labels.countryRequired : "",
      legalName: this.legalName.trim() === "" ? this.labels.nameRequired : "",
      address: address.streetAddress ? this.labels.streetAddressRequired : "",
      postalCode: address.postalCode ? this.labels.postalCodeInvalid : "",
      locality:
        address.locality === "invalid"
          ? this.labels.localityComma
          : address.locality
            ? this.labels.localityRequired
            : "",
      province:
        address.province === "invalid"
          ? this.labels.provinceComma
          : address.province
            ? this.labels.provinceRequired
            : "",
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
    if (field === "email") this.#openedEmail = undefined;
    if (IDENTITY_FIELDS.has(field)) this.#followIdentity();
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
    if (this.#openedEmail) this.#openedEmail.saved = false;
    this.#changed();
    this.#edited("printer");
  }

  #chooseBy(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.#active) return;
    const kept = this.#printMedium !== undefined && this.#offered().includes(this.#printMedium);
    this.medium =
      event.detail.value === "email"
        ? "email"
        : ((kept ? this.#printMedium : undefined) ?? this.startPrinter);
    if (this.#openedEmail) this.#openedEmail.saved = false;
    this.#changed();
    this.#edited("printer");
    this.#edited("email");
  }

  #edited(field: string): void {
    if (field === this.refusalField) {
      this.dispatchEvent(
        new CustomEvent("wt-invoice-recipient-edit", {
          detail: { field },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  #fieldError(field: string, localError: string): string {
    return (
      (this.#feedback.attempted && localError) || (this.refusalField === field ? this.refusal : "")
    );
  }

  #enter(event: KeyboardEvent): void {
    submitOnEnter(event, this.submitButton());
  }

  #emailField(error: string) {
    return html`<wt-input
      name="email"
      type="email"
      required
      autocomplete="off"
      .label=${this.labels.email}
      .value=${live(this.email)}
      .error=${this.#fieldError("email", error)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("email", event)}
      @keydown=${(event: KeyboardEvent) => this.#enter(event)}
    ></wt-input>`;
  }

  /** Print it or Email it, then the printer or the customer's email. */
  #renderSendSection() {
    if (this.#offered().length === 0) return nothing;
    const byEmail = this.medium === "email";
    const errors = this.#sendErrors();
    const required = this.labels.printerRequired !== undefined;
    // The refusal is why a printer has left the list, so it speaks before the empty field does.
    const refusedPrinter = this.refusalField === "printer" ? this.refusal : "";
    return html`${this.hideSendHeading ? nothing : html`<h2 class="send-heading" data-send-heading>${this.labels.sendHeading}</h2>`}
    ${
      this.emailOffered && (!required || this.#printerChoices().length > 0)
        ? html`<wt-segmented-control
            name="delivery"
            equal-width
            hide-label
            .label=${this.labels.sendHeading}
            .options=${[
              { value: "print", label: this.labels.sendPrint },
              { value: "email", label: this.labels.sendEmail },
            ]}
            .value=${byEmail ? "email" : "print"}
            @wt-change=${(event: CustomEvent<{ value: string }>) => this.#chooseBy(event)}
          ></wt-segmented-control>`
        : nothing
    }
    ${
      byEmail
        ? this.#emailField(errors.email)
        : html`<wt-combobox
            name="printer"
            search="never"
            ?open-below=${!this.floatPrinterList}
            ?required=${required}
            ?preserve-order=${true /* The opener's order: its own printers first, then the others by name. */}
            .label=${this.labels.printer}
            .options=${this.#printerChoices()}
            .value=${this.medium}
            .error=${refusedPrinter || this.#fieldError("printer", errors.printer)}
            @wt-change=${(event: CustomEvent<{ value: string }>) => this.#chooseSend(event)}
          ></wt-combobox>`
    }`;
  }

  override render() {
    return html`${this.sendOnly ? nothing : this.#renderRecipient()}${this.#renderSendSection()}
    ${this.emailNote === "" ? nothing : html`<p class="note" data-email-note>${this.emailNote}</p>`}`;
  }

  #renderRecipient() {
    const errors = this.#recipientErrors();
    return html`${invoiceIdentifierFields({
        values: this.#value(),
        numberLabel:
          this.identifierType === "tax-number" ? this.labels.taxId : this.labels.documentNumber,
        typeLabel: this.labels.identifierType,
        countryLabel: this.labels.identifierCountry,
        documentLabel: (type: RecipientIdentifierType) => this.labels.identifierTypes[type],
        countryOptions: () =>
          RECIPIENT_IDENTIFIER_POLICY.documentCountryCodes.map((value) => ({
            value,
            label: documentCountryNameFor(value, this.locale),
          })),
        error: (field) => this.#fieldError(field, errors[field]),
        change: (field, event) => this.#change(field, event),
        numberKeydown: (event) => this.#enter(event),
      })}
      <wt-input
        name="legalName"
        required
        autocomplete="off"
        .label=${this.labels.legalName}
        .value=${live(this.legalName)}
        .error=${this.#fieldError("legalName", errors.legalName)}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("legalName", event)}
        @keydown=${(event: KeyboardEvent) => this.#enter(event)}
      ></wt-input>
      <wt-combobox
        name="countryCode"
        required
        .label=${this.labels.country}
        .value=${this.countryCode}
        .options=${RECIPIENT_COUNTRY_CODES.map((value) => ({ value, label: countryNameFor(value, this.locale) }))}
        .error=${this.#fieldError("countryCode", errors.countryCode)}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("countryCode", event)}
      ></wt-combobox>
      <wt-address-lookup
        name="address"
        .appliedAttribution=${this.addressAttribution?.text}
        .provider=${this.countryCode === "" ? undefined : (this.addressProvider ?? this.cloudProvider)}
        country-code=${this.countryCode}
        .ignoredSearchWords=${getCountryPack(this.countryCode)?.addressSearchIgnoredWords}
        unavailable-label=${this.labels.addressLookupUnavailable}
        .message=${
          this.foreignAddressCountry === undefined
            ? ""
            : this.labels.addressLookupOtherCountry.replace("{country}", () =>
                countryNameFor(this.foreignAddressCountry!, this.locale),
              )
        }
        @wt-address-chosen=${(event: CustomEvent<AddressChosenDetail>) => this.#onAddressChosen(event)}
        required
        autocomplete="off"
        .label=${this.labels.streetAddress}
        .value=${live(this.streetAddress)}
        .error=${this.#fieldError("address", errors.address)}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("streetAddress", event)}
        @keydown=${(event: KeyboardEvent) => this.#enter(event)}
      ></wt-address-lookup>
      <div class="pair">
        <wt-input
          name="postalCode"
          ?required=${this.countryCode === "ES"}
          autocomplete="off"
          .label=${this.labels.postalCode}
          .value=${live(this.postalCode)}
          .error=${this.#feedback.attempted ? errors.postalCode : ""}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("postalCode", event)}
          @keydown=${(event: KeyboardEvent) => this.#enter(event)}
        ></wt-input>
        <wt-input
          name="locality"
          required
          autocomplete="off"
          .label=${this.labels.locality}
          .value=${live(this.locality)}
          .error=${this.#feedback.attempted ? errors.locality : ""}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("locality", event)}
          @keydown=${(event: KeyboardEvent) => this.#enter(event)}
        ></wt-input>
      </div>
      <wt-input
        name="province"
        ?required=${this.countryCode === "ES"}
        autocomplete="off"
        .label=${this.labels.province}
        .value=${live(this.province)}
        .error=${this.#feedback.attempted ? errors.province : ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("province", event)}
        @keydown=${(event: KeyboardEvent) => this.#enter(event)}
      ></wt-input>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-invoice-recipient-fields": WtInvoiceRecipientFields;
  }
}
