import { afterEach, describe, expect, it } from "vitest";
import { customerChangeEnd, customerChangeRefusal } from "./customer-change-words.js";
import { fill, setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { es, type StringKey } from "../i18n/strings.js";
import type { InvoiceDeliveryAttempt } from "../api/invoice-delivery-api.js";

afterEach(() => setLocale("en"));

const refused = (code: string, more: Record<string, unknown> = {}) =>
  Object.assign(new Error(code), { code, status: 409, ...more });

const generic = "Request unsuccessful, please try again.";

function attempt(over: Partial<InvoiceDeliveryAttempt>): InvoiceDeliveryAttempt {
  return {
    id: "d-1",
    medium: "a4",
    designation: "original",
    status: "queued",
    failureCode: null,
    requestedAt: "2026-12-07T10:00:00.000Z",
    at: null,
    personId: null,
    printerHold: null,
    lateSuccess: false,
    ...over,
  };
}

describe("customerChangeRefusal", () => {
  it("says the invoice correction can be neither printed nor emailed when the reopened bill cannot close first", () => {
    const unsendable = [
      refused("device.forbidden_action", { status: 403, action: "receipt" }),
      refused("receipt.no_printer"),
    ];
    for (const error of unsendable)
      expect(customerChangeRefusal(error)).toEqual({
        message: "This device cannot print the invoice correction, and it cannot be emailed.",
        field: "",
      });
    setLocale("es");
    for (const error of unsendable)
      expect(customerChangeRefusal(error).message).toBe(
        es["customer_change.correction_unsendable"],
      );
    expect(es["customer_change.correction_unsendable"]).not.toBe(
      "This device cannot print the invoice correction, and it cannot be emailed.",
    );
  });

  it("keeps the profile's own sentence for another forbidden action", () => {
    expect(
      customerChangeRefusal(refused("device.forbidden_action", { action: "take-orders" })),
    ).toEqual({ message: codeMessage("device.forbidden_action"), field: "" });
  });

  it("words each refusal the box can give a press, at the bottom", () => {
    const cases: [Error, string][] = [
      [refused("customer_change.give_back_open"), "A refund on this invoice is still under way."],
      [
        refused("sale.customer_unchanged"),
        "These details match the invoice, so nothing was issued.",
      ],
      [
        refused("sale.reissue_not_admitted", { reason: "advance_taken_off" }),
        "This invoice took off a payment on account invoiced to a customer, so it cannot go to another customer.",
      ],
      [
        refused("sale.reissue_not_admitted", { reason: "is_advance" }),
        "This invoice is a payment on account, so it cannot go to another customer.",
      ],
      [
        refused("sale.reissue_not_admitted", { reason: "already_moved" }),
        "This invoice already replaces another invoice, or was replaced by one, so it cannot go to another customer.",
      ],
      [
        refused("sale.reissue_not_admitted", { reason: "correction_open" }),
        "A refund on this invoice is still under way.",
      ],
      [
        refused("invoice_correction.refund_pending"),
        "A card refund of this bill is still waiting for the card company's answer.",
      ],
      [
        refused("sale.reissue_not_admitted", { reason: "refund_pending" }),
        "A card refund of this bill is still waiting for the card company's answer.",
      ],
    ];
    for (const [error, message] of cases)
      expect(customerChangeRefusal(error), (error as unknown as { code: string }).code).toEqual({
        message,
        field: "",
      });
  });

  it("reads the generic sentence for a code with no known cause, or none", () => {
    expect(customerChangeRefusal(refused("customer_change.failed")).message).toBe(generic);
    expect(customerChangeRefusal(new TypeError("Failed to fetch")).message).toBe(generic);
    expect(customerChangeRefusal(null).message).toBe(generic);
  });

  it("never words a move's refusal as a receipt's", () => {
    for (const reason of ["voided", "nothing_left", "is_corrective"])
      expect(customerChangeRefusal(refused("sale.reissue_not_admitted", { reason })).message).toBe(
        generic,
      );
  });

  it("words the payment-on-account refusals in Spanish", () => {
    setLocale("es");
    expect(
      customerChangeRefusal(refused("sale.reissue_not_admitted", { reason: "advance_taken_off" }))
        .message,
    ).toBe(es["customer_change.advance_taken_off"]);
    expect(
      customerChangeRefusal(refused("sale.reissue_not_admitted", { reason: "is_advance" })).message,
    ).toBe(es["customer_change.is_advance"]);
  });

  it("puts a refused detail under its field", () => {
    expect(
      customerChangeRefusal(refused("invoice.recipient_invalid", { field: "legalName" })),
    ).toEqual({ message: expect.any(String), field: "legalName" });
  });

  it("words them in Spanish", () => {
    setLocale("es");
    for (const code of ["sale.customer_unchanged", "customer_change.give_back_open"]) {
      expect(customerChangeRefusal(refused(code)).message).toBe(codeMessage(code, "es"));
      expect(codeMessage(code, "es")).not.toBe(codeMessage(code, "en"));
    }
    const reasons = [
      ["advance_taken_off", "customer_change.advance_taken_off"],
      ["is_advance", "customer_change.is_advance"],
      ["already_moved", "customer_change.already_moved"],
    ] as const;
    for (const [reason, key] of reasons)
      expect(customerChangeRefusal(refused("sale.reissue_not_admitted", { reason })).message).toBe(
        es[key],
      );
    expect(new Set(reasons.map(([, key]) => es[key])).size).toBe(3);
  });
});

describe("customerChangeEnd", () => {
  const corrective = (sent: InvoiceDeliveryAttempt | null) => ({
    saleId: "sale-r1",
    number: "R/1",
    customer: "Acme Catering SL",
    sent,
  });

  it("says where a corrected customer's corrective invoice went", () => {
    const details = (sent: InvoiceDeliveryAttempt | null) => {
      const end = customerChangeEnd({ kind: "details", corrective: corrective(sent) });
      expect(end.failure).toBe("");
      return end.line;
    };
    expect(details(attempt({}))).toBe("Updated invoice R/1 for Acme Catering SL is printing.");
    expect(details(attempt({ status: "sent" }))).toBe(
      "Updated invoice R/1 for Acme Catering SL has been printed.",
    );
    expect(details(attempt({ printerHold: "paused", printerName: "Office" }))).toBe(
      "Updated invoice R/1 for Acme Catering SL is waiting at the office printer. Waiting at Office (paused). It will print when ready.",
    );
    expect(details(attempt({ printerHold: "paused" }))).toBe(
      "Updated invoice R/1 for Acme Catering SL is waiting at the office printer.",
    );
    expect(details(attempt({ medium: "email", invoiceRecipientEmail: "a@acme.test" }))).toBe(
      "Updated invoice R/1 for Acme Catering SL is being emailed to a@acme.test.",
    );
    expect(
      details(attempt({ medium: "email", status: "sent", invoiceRecipientEmail: "a@acme.test" })),
    ).toBe("Updated invoice R/1 for Acme Catering SL has been emailed to a@acme.test.");
    expect(details(null)).toBe("Updated invoice R/1 for Acme Catering SL has been issued.");
    expect(details(attempt({ status: "unknown" }))).toBe(
      "Updated invoice R/1 for Acme Catering SL has been issued.",
    );
    expect(details(attempt({ medium: "email" }))).toBe(
      "Updated invoice R/1 for Acme Catering SL has been issued.",
    );
  });

  it("says a print that failed as the red line, and an email that failed with no known cause as the generic sentence", () => {
    const printFailed = corrective(attempt({ status: "failed" }));
    expect(customerChangeEnd({ kind: "details", corrective: printFailed })).toEqual({
      line: "",
      failure: "Updated invoice R/1 for Acme Catering SL has been issued but could not be sent.",
    });
    const failed = corrective(attempt({ medium: "email", status: "failed" }));
    expect(customerChangeEnd({ kind: "details", corrective: failed })).toEqual({
      line: "Updated invoice R/1 for Acme Catering SL has been issued.",
      failure: generic,
    });
    expect(customerChangeEnd({ kind: "details", corrective: failed }, "F/7", "No.")).toEqual({
      line: "Updated invoice R/1 for Acme Catering SL has been issued.",
      failure: "No.",
    });
  });

  /** Every cause the box can give for an email that failed, with its sentence. */
  const EMAIL_FAILURES: [string, string, StringKey][] = [
    [
      "mail.not_set_up",
      "The email could not be sent: this box has no email set up.",
      "customer_change.email_failed_not_set_up",
    ],
    [
      "mail.no_receipt_contact",
      "The email could not be sent: this bill's receipt has no contact email.",
      "customer_change.email_failed_no_receipt_contact",
    ],
    [
      "email.test_host_not_found",
      "The email could not be sent: the mail server could not be found.",
      "customer_change.email_failed_host_not_found",
    ],
    [
      "email.test_connection_refused",
      "The email could not be sent: the mail server refused the connection.",
      "customer_change.email_failed_connection_refused",
    ],
    [
      "email.test_starttls_refused",
      "The email could not be sent: the mail server would not make an encrypted connection.",
      "customer_change.email_failed_encryption",
    ],
    [
      "email.test_tls_refused",
      "The email could not be sent: the mail server would not make an encrypted connection.",
      "customer_change.email_failed_encryption",
    ],
    [
      "email.test_certificate_untrusted",
      "The email could not be sent: the mail server's certificate is not trusted.",
      "customer_change.email_failed_certificate",
    ],
    [
      "email.test_login_refused",
      "The email could not be sent: the mail server refused the user and password.",
      "customer_change.email_failed_login_refused",
    ],
    [
      "email.test_login_required",
      "The email could not be sent: the mail server needs a user and password.",
      "customer_change.email_failed_login_required",
    ],
    [
      "email.test_timeout",
      "The email could not be sent: the mail server did not answer in time.",
      "customer_change.email_failed_timeout",
    ],
    [
      "email.test_refused",
      "The email could not be sent: the mail server refused it.",
      "customer_change.email_failed_server_refused",
    ],
    [
      "mail.relay_refused",
      "The email could not be sent: Waitron Cloud did not accept it.",
      "customer_change.email_failed_cloud_refused",
    ],
    [
      "mail.address_refused",
      "The email could not be sent: the mail server refused the address.",
      "customer_change.email_failed_address_refused_unnamed",
    ],
    [
      "mail.relay_allowance_exhausted",
      "The email could not be sent: this venue has used its email allowance in Waitron Cloud.",
      "customer_change.email_failed_allowance",
    ],
  ];

  it("says why an email failed as the red line, the document as issued, in English and Spanish", () => {
    const failedWith = (emailFailure: string) =>
      customerChangeEnd({
        kind: "details",
        corrective: corrective(attempt({ medium: "email", status: "failed", emailFailure })),
      });
    for (const [cause, sentence, key] of EMAIL_FAILURES) {
      setLocale("en");
      expect(failedWith(cause), cause).toEqual({
        line: "Updated invoice R/1 for Acme Catering SL has been issued.",
        failure: sentence,
      });
      setLocale("es");
      expect(failedWith(cause).failure, cause).toBe(es[key]);
      expect(es[key], cause).not.toBe(sentence);
    }
    for (const unknown of [
      "mail.compose_failed",
      "mail.claim_failed",
      "mail.claim_abandoned",
      "mail.relay_unknown",
      "toString",
    ]) {
      setLocale("en");
      expect(failedWith(unknown).failure, unknown).toBe(generic);
      setLocale("es");
      expect(failedWith(unknown).failure, unknown).toBe(codeMessage("server.internal", "es"));
    }
  });

  it("names the address the mail server refused", () => {
    const failed = customerChangeEnd({
      kind: "details",
      corrective: corrective(
        attempt({
          medium: "email",
          status: "failed",
          emailFailure: "mail.address_refused",
          invoiceRecipientEmail: "ana@exmple.com",
        }),
      ),
    });
    expect(failed).toEqual({
      line: "Updated invoice R/1 for Acme Catering SL has been issued.",
      failure: "The email could not be sent: the mail server refused the address ana@exmple.com.",
    });
  });

  it("says a refusal of sending again in place of the email's cause", () => {
    const failed = corrective(
      attempt({ medium: "email", status: "failed", emailFailure: "email.test_timeout" }),
    );
    expect(customerChangeEnd({ kind: "details", corrective: failed }, "", "No.")).toEqual({
      line: "Updated invoice R/1 for Acme Catering SL has been issued.",
      failure: "No.",
    });
  });

  it("says the new invoice and the corrective invoice cancelling the old one", () => {
    expect(
      customerChangeEnd(
        {
          kind: "reissued",
          corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
          invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: attempt({}) },
        },
        "F/7",
      ),
    ).toEqual({
      line: "Invoice F/8 for Other SL is printing. Invoice R/1 cancels F/7.",
      failure: "",
    });
    const moved = {
      kind: "reissued" as const,
      corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
      invoice: {
        saleId: "sale-8",
        number: "F/8",
        customer: "Other SL",
        sent: attempt({ medium: "email", status: "failed" }),
      },
    };
    expect(customerChangeEnd(moved, "F/7")).toEqual({
      line: "Invoice F/8 for Other SL has been issued. Invoice R/1 cancels F/7.",
      failure: generic,
    });
    expect(customerChangeEnd(moved, "F/7", "No.")).toEqual({
      line: "Invoice F/8 for Other SL has been issued. Invoice R/1 cancels F/7.",
      failure: "No.",
    });
  });

  it("says a failed send and a held print in Spanish", () => {
    setLocale("es");
    const details = (sent: InvoiceDeliveryAttempt) => {
      const end = customerChangeEnd({ kind: "details", corrective: corrective(sent) });
      return end.line + end.failure;
    };
    expect(details(attempt({ status: "failed" }))).toBe(
      fill(es["customer_change.done_same"], {
        number: "R/1",
        customer: "Acme Catering SL",
        sent: es["customer_change.sent_failed"],
      }),
    );
    expect(details(attempt({ printerHold: "paper_out", printerName: "Office" }))).toBe(
      `${fill(es["customer_change.done_same"], {
        number: "R/1",
        customer: "Acme Catering SL",
        sent: es["customer_change.sent_held"],
      })} ${fill(es["invoice.office_paper_out"], { printer: "Office" })}`,
    );
  });

  it("says them in Spanish", () => {
    setLocale("es");
    expect(customerChangeEnd({ kind: "details", corrective: corrective(attempt({})) }).line).toBe(
      fill(es["customer_change.done_same"], {
        number: "R/1",
        customer: "Acme Catering SL",
        sent: es["customer_change.sent_printing"],
      }),
    );
    const moved = {
      kind: "reissued" as const,
      corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
      invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: null },
    };
    const cancels = fill(es["customer_change.done_cancels"], { corrective: "R/1", old: "F/7" });
    expect(customerChangeEnd(moved, "F/7").line).toBe(
      `${fill(es["customer_change.done_moved"], {
        number: "F/8",
        customer: "Other SL",
        sent: es["customer_change.sent_issued"],
      })} ${cancels}`,
    );
    expect(
      customerChangeEnd(
        { ...moved, invoice: { ...moved.invoice, sent: attempt({ status: "failed" }) } },
        "F/7",
      ),
    ).toEqual({
      line: cancels,
      failure: fill(es["customer_change.done_moved"], {
        number: "F/8",
        customer: "Other SL",
        sent: es["customer_change.sent_failed"],
      }),
    });
  });
});
