import type { RecipientIdentifierType } from "@waitron/country-packs";
import type { InvoiceRecipientFieldsLabels } from "./wt-invoice-recipient-fields.js";

export type InvoiceRecipientLabelKey =
  | "invoice.tax_id"
  | "invoice.document_number"
  | "invoice.identifier_type"
  | "invoice.identifier_country"
  | `invoice.identifier.${RecipientIdentifierType}`
  | "invoice.legal_name"
  | "invoice.country"
  | "invoice.address_lookup.unavailable"
  | "invoice.address_lookup.other_country"
  | "invoice.street_address"
  | "invoice.postal_code"
  | "invoice.locality"
  | "invoice.province"
  | "invoice.identifier_required"
  | "invoice.tax_id_invalid"
  | "invoice.document_number_invalid"
  | "invoice.document_type_invalid"
  | "invoice.document_country_required"
  | "invoice.country_required"
  | "invoice.name_required"
  | "invoice.street_address_required"
  | "invoice.postal_code_invalid"
  | "invoice.locality_required"
  | "invoice.locality_comma"
  | "invoice.province_required"
  | "invoice.province_comma";

export type InvoiceSendLabelKey =
  | "invoice.email"
  | "invoice.send_heading"
  | "invoice.send_print"
  | "invoice.send_email"
  | "invoice.printer"
  | "invoice.email_invalid";

/**
 * The company form's words from an app's catalogue. Without `send`, the send choice's words are
 * empty: pass it wherever the form offers the choice.
 */
export function invoiceRecipientLabels(
  t: (key: InvoiceRecipientLabelKey) => string,
  send?: (key: InvoiceSendLabelKey) => string,
): InvoiceRecipientFieldsLabels {
  const sendWord = (key: InvoiceSendLabelKey) => send?.(key) ?? "";
  const identifierType = (type: RecipientIdentifierType) => t(`invoice.identifier.${type}`);
  return {
    taxId: t("invoice.tax_id"),
    documentNumber: t("invoice.document_number"),
    identifierType: t("invoice.identifier_type"),
    identifierCountry: t("invoice.identifier_country"),
    identifierTypes: {
      "tax-number": identifierType("tax-number"),
      "vat-number": identifierType("vat-number"),
      passport: identifierType("passport"),
      "residence-country-id": identifierType("residence-country-id"),
      "residence-certificate": identifierType("residence-certificate"),
      "other-document": identifierType("other-document"),
    },
    legalName: t("invoice.legal_name"),
    country: t("invoice.country"),
    addressLookupUnavailable: t("invoice.address_lookup.unavailable"),
    addressLookupOtherCountry: t("invoice.address_lookup.other_country"),
    streetAddress: t("invoice.street_address"),
    postalCode: t("invoice.postal_code"),
    locality: t("invoice.locality"),
    province: t("invoice.province"),
    email: sendWord("invoice.email"),
    sendHeading: sendWord("invoice.send_heading"),
    sendPrint: sendWord("invoice.send_print"),
    sendEmail: sendWord("invoice.send_email"),
    printer: sendWord("invoice.printer"),
    identifierRequired: t("invoice.identifier_required"),
    taxIdInvalid: t("invoice.tax_id_invalid"),
    documentNumberInvalid: t("invoice.document_number_invalid"),
    documentTypeInvalid: t("invoice.document_type_invalid"),
    documentCountryRequired: t("invoice.document_country_required"),
    countryRequired: t("invoice.country_required"),
    nameRequired: t("invoice.name_required"),
    streetAddressRequired: t("invoice.street_address_required"),
    postalCodeInvalid: t("invoice.postal_code_invalid"),
    localityRequired: t("invoice.locality_required"),
    localityComma: t("invoice.locality_comma"),
    provinceRequired: t("invoice.province_required"),
    provinceComma: t("invoice.province_comma"),
    emailInvalid: sendWord("invoice.email_invalid"),
  };
}
