import { css } from "lit";
import { invalidFieldsMessage } from "../i18n/t.js";
import { bottomMessage } from "@waitron/ui";
import type { WtInvoiceRecipientFields } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";

/** A full screen holding the invoice details fields: `.invoice-body` is the fields' column, centred
 * as the ticket's column is, and the foot's actions keep to that column's start and width cap. */
export const invoiceFormLayoutStyles = css`
  .invoice-body {
    margin: var(--wt-space-3) auto;
    width: var(--wt-form-max-width);
    max-width: calc(100% - 2 * var(--wt-space-3));
  }
  wt-foot-button-bar {
    --wt-foot-padding-inline: var(--wt-space-3);
  }
  wt-foot-button-bar::part(footer) {
    padding-inline: max(var(--wt-space-3), (100% - var(--wt-form-max-width)) / 2);
  }
`;

/** The one message shown above the foot's buttons; a refusal stands here when its field is not
 * drawn. */
export function invoiceFormMessage(
  fields: WtInvoiceRecipientFields | null,
  refusal: string,
  refusalField: string,
): string {
  const fieldRefused = fields?.showsRefusal(refusal, refusalField) === true;
  return bottomMessage(
    invalidFieldsMessage(fields?.invalidFieldCount(refusal, refusalField) ?? 0),
    fieldRefused ? "" : refusal,
  );
}
