import { html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-combobox.js";
import type { DepartmentReceiptPrinters } from "../api/department-receipts.js";
import { printerChoiceDetail } from "../i18n/domain.js";
import { t } from "../i18n/t.js";
import { inheritedOption } from "./product-editor-model.js";

/** Of the switched-off printers, the list keeps only the saved and the picked one. */
export function departmentReceiptPrinter(field: {
  printers: DepartmentReceiptPrinters;
  value: string | null;
  disabled: boolean;
  error: string;
  change: (printerId: string | null) => void;
}): TemplateResult {
  const { id: saved, choices, venue } = field.printers;
  const help = t("receipts.printer_help");
  return html`<div>
    <wt-combobox
      name="receiptPrinterId"
      label=${t("printers.venue_receipt")}
      search="auto"
      searchPlaceholder=${t("categories.combobox_search")}
      noResultsLabel=${t("categories.combobox_no_results")}
      inherited-suffix=${t("inherit.suffix")}
      .hint=${help}
      .options=${[
        {
          ...inheritedOption(venue?.name ?? t("equipment.none_printer")),
          trailing: venue ? printerChoiceDetail(venue) : undefined,
        },
        ...choices
          .filter(({ id, active }) => active || id === saved || id === field.value)
          .map((printer) => ({
            value: printer.id,
            label: printer.name,
            trailing: printerChoiceDetail(printer),
          })),
      ]}
      .value=${field.value ?? ""}
      .error=${field.error}
      ?disabled=${field.disabled}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        field.change(event.detail.value || null);
      }}
    ></wt-combobox>
    <p class="note printer-help" aria-hidden="true">${help}</p>
  </div>`;
}
