import { css, html } from "lit";
import type { A4PrintJobPreview } from "../api/printing-api.js";
import { fill } from "../i18n/t.js";

export const invoicePreviewPageStyles = css`
  .invoice-page {
    display: block;
    /* Keep the same print scale in both previews. */
    inline-size: calc(var(--preview-paper-width, 210mm) * 0.75);
    block-size: auto;
    max-inline-size: 100%;
    margin-inline: auto;
    outline: 1px solid var(--wt-color-border);
  }
  .invoice-page + .invoice-page {
    margin-top: var(--wt-space-4);
  }
`;

export function invoicePreviewPages(pages: A4PrintJobPreview["pages"]) {
  return pages.map(
    ({ data, width, height }, index) =>
      html`<img
        class="invoice-page"
        src=${`data:image/png;base64,${data}`}
        width=${width}
        height=${height}
        alt=${fill("printers.preview_invoice_page", { page: String(index + 1) })}
      />`,
  );
}
