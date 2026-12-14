import { expect, it } from "vitest";
import { renderSavedPrintJobDocument, supportsPrintJobDocument } from "./print-job-document.js";

const printer = { paperWidth: "58mm", resolution: "180dpi" } as const;

it.each(["payment_slip", "category_sales", "tender_refund"])(
  "leaves an unknown version or unreadable %s to the saved bytes",
  (builder) => {
    expect(supportsPrintJobDocument(1, builder)).toBe(true);
    expect(supportsPrintJobDocument(2, builder)).toBe(false);
    expect(renderSavedPrintJobDocument({ version: 2, builder }, printer)).toBeUndefined();
    expect(
      renderSavedPrintJobDocument({ version: 1, builder, input: {} }, printer),
    ).toBeUndefined();
  },
);
