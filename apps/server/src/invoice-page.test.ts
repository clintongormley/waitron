import { describe, expect, it } from "vitest";
import { invoiceTextWidth, wrapInvoiceText } from "./invoice-page.js";

const SIZE = 9;

describe("wrapInvoiceText", () => {
  it("keeps a number and its % together across a no-break space, and keeps the no-break space", () => {
    const rate = "21\u00a0%";
    const room = invoiceTextWidth("IVA 21", SIZE) + 0.5;
    expect(invoiceTextWidth(rate, SIZE)).toBeLessThan(room);
    expect(invoiceTextWidth(`IVA ${rate}`, SIZE)).toBeGreaterThan(room);

    expect(wrapInvoiceText(`IVA ${rate}`, room, SIZE)).toEqual(["IVA", rate]);
  });

  it("still breaks at an ordinary space", () => {
    const room = invoiceTextWidth("IVA", SIZE) + 0.5;
    expect(invoiceTextWidth("IVA 21", SIZE)).toBeGreaterThan(room);

    expect(wrapInvoiceText("IVA 21 %", room, SIZE)).toEqual(["IVA", "21", "%"]);
  });

  it("drops no-break and ordinary spaces at either end of the text", () => {
    const room = invoiceTextWidth("IVA 21 % and more room", SIZE);

    expect(wrapInvoiceText("\u00a0 IVA 21\u00a0% \u00a0", room, SIZE)).toEqual(["IVA 21\u00a0%"]);
    expect(wrapInvoiceText("\u00a0 \u00a0", room, SIZE)).toEqual([]);
    expect(wrapInvoiceText("", room, SIZE)).toEqual([]);
  });
});
