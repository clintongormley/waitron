import { expect, it } from "vitest";
import { PERMISSION_TEXT } from "./permissions.js";
import { en, es } from "./strings.js";

it.each(["sales", "reports", "people", "venue"])(
  "explains every %s permission in both interface languages",
  (area) => {
    const permissions = Object.entries(PERMISSION_TEXT).filter(([, text]) => text.area === area);
    expect(permissions.length).toBeGreaterThan(0);
    for (const [permission, text] of permissions) {
      expect(text.help, permission).toBeTruthy();
      expect(en[text.help!], permission).toBeTruthy();
      expect(es[text.help!], permission).toBeTruthy();
    }
  },
);

// Reopen bill on the till names this permission in these words ("issue corrective receipts and
// invoices"), so the two change together.
it("names the permission to correct an issued document as the till does", () => {
  expect(PERMISSION_TEXT["sale.rectify"].label).toBe("permission.sale.rectify");
  expect(en["permission.sale.rectify"]).toBe("Issue corrective receipts and invoices");
  expect(en["permission.sale.rectify.help"]).toContain("a corrective receipt or invoice");
});

it("names the till's Refund action as the till does in Spanish", () => {
  for (const key of ["permission.sale.refund.help", "permission.sale.rectify.help"] as const) {
    expect(es[key], key).toContain("Devolución en el recibo de una caja");
    expect(es[key], key).not.toContain("Devolver dinero");
  }
});

it("distinguishes authorising cash for a card payment from refunding the card", () => {
  const cashForCard = Object.entries(PERMISSION_TEXT).find(
    ([permission]) => permission === "sale.refund_cash_for_card",
  )?.[1];
  expect(cashForCard?.area).toBe("sales");
  expect(cashForCard && en[cashForCard.label]).toBe("Give cash back for card payments");
  expect(cashForCard && es[cashForCard.label]).toBe("Devolver en efectivo pagos con tarjeta");
});
