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
});
