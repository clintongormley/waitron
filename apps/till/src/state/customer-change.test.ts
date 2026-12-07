import { describe, expect, it, vi } from "vitest";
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

describe("CustomerChange.send", () => {
  const lost = () => new TypeError("Failed to fetch");
  const refusedAs = (code: string) => Object.assign(new Error(code), { code, status: 409 });
  const filed = {
    kind: "details" as const,
    corrective: { number: "R/1", customer: "Acme Catering SL", sent: null },
  };
  const options = { signal: new AbortController().signal };
  const renamed = (legalName: string) => ({ ...acme, legalName });

  it("answers with an earlier unanswered press's outcome when the box says the id holds that press", async () => {
    const change = new CustomerChange("sale-1", view());
    const changeCustomer = vi
      .fn()
      .mockRejectedValueOnce(lost())
      .mockRejectedValueOnce(refusedAs("submission.id_reused"))
      .mockResolvedValueOnce(filed);
    await expect(
      change.send({ changeCustomer }, renamed("Acme Catering SL"), options),
    ).rejects.toThrow("Failed to fetch");
    change.override = { personId: "boss", pin: "1234" };
    await expect(change.send({ changeCustomer }, renamed("Acme Events SL"), options)).resolves.toBe(
      filed,
    );
    const sent = changeCustomer.mock.calls.map(([saleId, body, given]) => {
      expect(saleId).toBe("sale-1");
      expect(given).toBe(options);
      return body as { submissionId: string; recipient: { legalName: string }; override?: unknown };
    });
    expect(sent.map((body) => body.submissionId)).toEqual(Array(3).fill(change.submissionId));
    expect(sent.map((body) => body.recipient.legalName)).toEqual([
      "Acme Catering SL",
      "Acme Events SL",
      "Acme Catering SL",
    ]);
    expect(sent[2]!.override).toEqual({ personId: "boss", pin: "1234" });
  });

  it("asks for nothing earlier when the box files the edited press", async () => {
    const change = new CustomerChange("sale-1", view());
    const changeCustomer = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValueOnce(filed);
    await expect(change.send({ changeCustomer }, renamed("A SL"), options)).rejects.toThrow();
    await expect(change.send({ changeCustomer }, renamed("B SL"), options)).resolves.toBe(filed);
    expect(changeCustomer).toHaveBeenCalledTimes(2);
  });

  it("keeps a press the box refused out of the presses it asks about", async () => {
    const change = new CustomerChange("sale-1", view());
    const reused = refusedAs("submission.id_reused");
    const changeCustomer = vi
      .fn()
      .mockRejectedValueOnce(refusedAs("sale.customer_unchanged"))
      .mockRejectedValueOnce(reused);
    await expect(change.send({ changeCustomer }, renamed("A SL"), options)).rejects.toThrow();
    await expect(change.send({ changeCustomer }, renamed("B SL"), options)).rejects.toBe(reused);
    expect(changeCustomer).toHaveBeenCalledTimes(2);
  });

  it("gives the box's own refusal of the earlier press's resend", async () => {
    const change = new CustomerChange("sale-1", view());
    const pin = refusedAs("pin.invalid");
    const changeCustomer = vi
      .fn()
      .mockRejectedValueOnce(lost())
      .mockRejectedValueOnce(refusedAs("submission.id_reused"))
      .mockRejectedValueOnce(pin);
    await expect(change.send({ changeCustomer }, renamed("A SL"), options)).rejects.toThrow();
    await expect(change.send({ changeCustomer }, renamed("B SL"), options)).rejects.toBe(pin);
  });
});
