import { describe, expect, it } from "vitest";
import { CustomerChange, sameCustomer } from "./customer-change.js";
import type { CustomerChangeView } from "../api/customer-change-api.js";

const acme = {
  taxId: "B12345674",
  legalName: "Acme SL",
  address: "Calle Mayor 1, 28001 Madrid",
  countryCode: "ES",
};

const none = {
  default: null,
  printers: [],
  emailAvailable: false,
  emailNeedsReceiptContact: false,
};

const view = (over: Partial<CustomerChangeView> = {}): CustomerChangeView => ({
  customer: acme,
  latestNumber: "F/7",
  offered: true,
  alwaysMoves: false,
  delivery: none,
  moveDelivery: none,
  ...over,
});

/** An original emailed to the old customer: the corrective's default is that address, the new
 * invoice's the till's receipt printer. */
const emailed = {
  delivery: {
    default: { medium: "email" as const, recipient: "accounts@acme.test" },
    printers: [{ id: "rp-1", name: "Bar", kind: "receipt" as const }],
    emailAvailable: true,
    emailNeedsReceiptContact: false,
  },
  moveDelivery: {
    default: { medium: "receipt" as const, printerId: "rp-1", printerName: "Bar" },
    printers: [{ id: "rp-1", name: "Bar", kind: "receipt" as const }],
    emailAvailable: true,
    emailNeedsReceiptContact: false,
  },
};

const other = { ...acme, taxId: "B87654323", legalName: "Other SL" };

describe("sameCustomer", () => {
  it.each([
    ["the same tax number", { taxId: "B12345674" }, true],
    ["the same tax number typed in lower case with spaces", { taxId: " b12345674 " }, true],
    ["another tax number", { taxId: "B87654323" }, false],
    [
      "the same number under another document type",
      { taxId: "B12345674", identifierType: "passport", identifierCountryCode: "ES" },
      false,
    ],
    ["a number the country pack refuses", { taxId: "B1" }, false],
  ] as const)("%s", (_name, typed, same) => {
    expect(sameCustomer(acme, typed)).toBe(same);
  });

  it("tells an issuing country apart", () => {
    const passport = {
      taxId: "X1234567",
      identifierType: "passport" as const,
      identifierCountryCode: "FR",
    };
    expect(sameCustomer(passport, { ...passport })).toBe(true);
    expect(sameCustomer(passport, { ...passport, identifierCountryCode: "DE" })).toBe(false);
  });

  it("matches nothing when the invoice names no customer", () => {
    expect(sameCustomer(null, { taxId: "B12345674" })).toBe(false);
  });
});

describe("CustomerChange", () => {
  it("sends the recipient under one submission id, with no delivery when the form shows none", () => {
    const change = new CustomerChange("sale-1", view());
    const recipient = { ...acme, legalName: "Acme Catering SL" };
    const body = change.body(recipient);
    expect(body).toEqual({ submissionId: change.submissionId, recipient });
    expect(change.body(recipient).submissionId).toBe(body.submissionId);
    expect(body.submissionId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("sends the way the form shows as kept, or the way staff chose", () => {
    const change = new CustomerChange(
      "sale-1",
      view({
        delivery: {
          default: { medium: "a4", printerId: "pp-1", printerName: "Office" },
          printers: [
            { id: "pp-1", name: "Office", kind: "a4" },
            { id: "rp-1", name: "Bar", kind: "receipt" },
          ],
          emailAvailable: false,
          emailNeedsReceiptContact: false,
        },
      }),
    );
    expect(change.body(acme).correctiveDelivery).toEqual({
      medium: "print",
      printerId: "pp-1",
      byDefault: true,
    });
    change.chosen = { medium: "print", printerId: "rp-1" };
    expect(change.body(acme).correctiveDelivery).toEqual({ medium: "print", printerId: "rp-1" });
  });

  it("never sends the old customer's address kept as the default as the way for a move's new invoice", () => {
    const change = new CustomerChange("sale-1", view(emailed));
    expect(change.moves(other)).toBe(true);
    expect(change.body(other).correctiveDelivery).toBeUndefined();
    expect(change.moves(acme)).toBe(false);
    expect(change.body(acme).correctiveDelivery).toEqual({
      medium: "email",
      recipient: "accounts@acme.test",
      byDefault: true,
    });
    change.chosen = { medium: "email", recipient: "accounts@other.test" };
    expect(change.body(other).correctiveDelivery).toEqual({
      medium: "email",
      recipient: "accounts@other.test",
    });
  });

  it("moves the invoice on a press keeping the customer when the box says that press moves it", () => {
    const change = new CustomerChange("sale-1", view({ ...emailed, alwaysMoves: true }));
    expect(change.moves(acme)).toBe(true);
    expect(change.choice(acme)).toBe(change.view.moveDelivery);
    expect(change.body(acme).correctiveDelivery).toBeUndefined();
  });

  it("names the customer the invoice is to now", () => {
    expect(new CustomerChange("sale-1", view()).oldName).toBe("Acme SL");
    expect(new CustomerChange("sale-1", view({ customer: null })).oldName).toBe("");
  });
});
