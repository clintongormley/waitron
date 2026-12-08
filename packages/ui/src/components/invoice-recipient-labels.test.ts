import { expect, it } from "vitest";
import { invoiceRecipientLabels } from "./invoice-recipient-labels.js";

const recipientWords = {
  taxId: "invoice.tax_id",
  documentNumber: "invoice.document_number",
  identifierType: "invoice.identifier_type",
  identifierCountry: "invoice.identifier_country",
  identifierTypes: {
    "tax-number": "invoice.identifier.tax-number",
    "vat-number": "invoice.identifier.vat-number",
    passport: "invoice.identifier.passport",
    "residence-country-id": "invoice.identifier.residence-country-id",
    "residence-certificate": "invoice.identifier.residence-certificate",
    "other-document": "invoice.identifier.other-document",
  },
  legalName: "invoice.legal_name",
  country: "invoice.country",
  addressLookupUnavailable: "invoice.address_lookup.unavailable",
  addressLookupOtherCountry: "invoice.address_lookup.other_country",
  streetAddress: "invoice.street_address",
  postalCode: "invoice.postal_code",
  locality: "invoice.locality",
  province: "invoice.province",
  identifierRequired: "invoice.identifier_required",
  taxIdInvalid: "invoice.tax_id_invalid",
  documentNumberInvalid: "invoice.document_number_invalid",
  documentTypeInvalid: "invoice.document_type_invalid",
  documentCountryRequired: "invoice.document_country_required",
  countryRequired: "invoice.country_required",
  nameRequired: "invoice.name_required",
  streetAddressRequired: "invoice.street_address_required",
  postalCodeInvalid: "invoice.postal_code_invalid",
  localityRequired: "invoice.locality_required",
  localityComma: "invoice.locality_comma",
  provinceRequired: "invoice.province_required",
  provinceComma: "invoice.province_comma",
};

it("reads each field's word under its own key, and the send choice's from the send catalogue", () => {
  expect(
    invoiceRecipientLabels(
      (key) => key,
      (key) => `send:${key}`,
    ),
  ).toEqual({
    ...recipientWords,
    email: "send:invoice.email",
    sendHeading: "send:invoice.send_heading",
    sendPrint: "send:invoice.send_print",
    sendEmail: "send:invoice.send_email",
    printer: "send:invoice.printer",
    emailInvalid: "send:invoice.email_invalid",
  });
});

it("leaves the send choice's words empty without a send catalogue", () => {
  expect(invoiceRecipientLabels((key) => key)).toEqual({
    ...recipientWords,
    email: "",
    sendHeading: "",
    sendPrint: "",
    sendEmail: "",
    printer: "",
    emailInvalid: "",
  });
});
