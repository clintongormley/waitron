import { html, nothing, type TemplateResult } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { ref } from "lit/directives/ref.js";
import { styleMap } from "lit/directives/style-map.js";
import { mediaAddress } from "@waitron/ui";
import type { ReceiptIndent, ReceiptTableRow, TaxTableRow } from "@waitron/shared";
import { qrSvg } from "@waitron/shared/src/qr.js";
import type { TillSaleResult } from "../api/payments-api.js";

const itemColumns = ["units", "item", "price", "amount"] as const;
const taxColumns = ["rate", "base", "tax", "total"] as const;

/** A frame later: a change of size made inside a resize callback would be reported as a loop. */
const cardSizes = new ResizeObserver((entries) =>
  requestAnimationFrame(() => {
    for (const { target } of entries) stackTaxTables(target as HTMLElement);
  }),
);

/** Puts each rate on its own line where the table's one-line rows are wider than the card. */
function stackTaxTables(card: HTMLElement) {
  // Measuring would shorten the card and so move a page that is scrolled to its end. WebKit still
  // moves it unless offsetHeight is read before the height is let go.
  card.style.blockSize = getComputedStyle(card).blockSize;
  for (const table of card.querySelectorAll(".tax-table")) {
    const width = (stacked: boolean) => {
      table.toggleAttribute("data-stacked", stacked);
      return parseFloat(getComputedStyle(table).width);
    };
    const room = width(true);
    table.toggleAttribute("data-stacked", width(false) > room);
  }
  void card.offsetHeight;
  card.style.blockSize = "";
}

/** Lit hands over the card before drawing its tables; a microtask still runs before any paint. */
function measureDrawn(card?: Element) {
  if (!card) return;
  queueMicrotask(() => stackTaxTables(card as HTMLElement));
  cardSizes.observe(card);
}

function receiptTable<Row>(
  keys: readonly (keyof Row)[],
  rowHeading: keyof Row,
  header: Row | undefined,
  rows: readonly Row[],
  kind: "item-table" | "tax-table",
  indent: (row: Row) => number = () => 0,
) {
  return html`<table class="receipt-table ${kind}" role="table">
    ${
      header
        ? html`<thead role="rowgroup">
            <tr role="row">
              ${keys.map((key) => html`<th role="columnheader" scope="col" ?data-label=${key === rowHeading}>${header[key]}</th>`)}
            </tr>
          </thead>`
        : nothing
    }
    <tbody role="rowgroup">
      ${rows.map(
        (row) =>
          html`<tr role="row" style=${styleMap(indentation(indent(row)))}>
            ${keys.map((key) =>
              key === rowHeading
                ? html`<th role="rowheader" scope="row">${row[key]}</th>`
                : html`<td role="cell">${row[key]}</td>`,
            )}
          </tr>`,
      )}
    </tbody>
  </table>`;
}

function indentation(indent: ReceiptIndent) {
  const width = typeof indent === "number" ? indent : indent.after.length;
  return {
    "--receipt-indent": `min(${width}ch, 25cqi)`,
    textIndent: typeof indent === "number" ? null : "calc(-1 * var(--receipt-indent))",
  };
}

export function renderReceipt(result: TillSaleResult, language: string) {
  if (result.receiptPreview === undefined) return nothing;
  let alignment: "left" | "center" = "left";
  let itemHeader: ReceiptTableRow | undefined;
  const logo = result.receiptTrim?.logo;
  const lines = result.receiptPreview.map((element): TemplateResult | typeof nothing => {
    switch (element.kind) {
      case "align":
        alignment = element.alignment;
        return nothing;
      case "rule":
        return html`<hr />`;
      case "logo":
        return logo
          ? html`<img
              class="logo"
              src=${mediaAddress(result.receiptTrim.logoUrl ?? `/media/${encodeURIComponent(logo)}`)}
              alt=""
            />`
          : nothing;
      case "qr":
        return html`<div class="qr" data-align=${alignment}>
          ${unsafeHTML(qrSvg(element.text))}
        </div>`;
      case "text":
        return html`<p
          class="receipt-line"
          data-align=${alignment}
          ?data-bold=${element.style?.bold}
          ?data-double=${element.style?.double}
          style=${styleMap(indentation(element.indent))}
        >
          <span>${element.text.trimStart()}</span>
        </p>`;
      case "amount": {
        const { caption, indent } = element;
        const prefix =
          typeof indent === "object" && indent.after.startsWith(" ") ? indent.after : undefined;
        const count = prefix?.trimStart();
        return html`<p
          class="receipt-line receipt-amount"
          data-align=${alignment}
          ?data-bold=${element.style?.bold}
          ?data-double=${element.style?.double}
        >
          ${
            prefix === undefined || count === undefined
              ? html`<span style=${styleMap(indentation(indent))}>${caption.trimStart()}</span>`
              : html`<span
                  class="receipt-counted-extra"
                  style=${styleMap(indentation(prefix.length - count.length))}
                  ><span>${count}</span><span>${caption.slice(prefix.length)}</span></span
                >`
          }
          <span>${element.amount}</span>
        </p>`;
      }
      case "table":
        itemHeader = element.table.header ?? itemHeader;
        return receiptTable<ReceiptTableRow>(
          element.table.withRate ? [...itemColumns, "rate"] : itemColumns,
          "item",
          itemHeader,
          element.table.rows.map((row) => ({ ...row, units: row.units.replace(" ", "\u00a0") })),
          "item-table",
          (row) => row.itemIndent ?? 0,
        );
      case "taxTable":
        return receiptTable<TaxTableRow>(
          taxColumns,
          "rate",
          element.header,
          element.rows,
          "tax-table",
        );
    }
  });
  // A new function on every draw, or Lit would not call it again for the same card.
  return html`<article class="ticket" lang=${language} ${ref((card) => measureDrawn(card))}>
    ${lines}
  </article>`;
}
