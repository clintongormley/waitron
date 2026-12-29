import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { CustomerChangeFlow, type CustomerChangeFlowDeps } from "./customer-change-flow.js";
import { changeView } from "../test/customer-change-screen.js";
import type { TillCustomerChangeScreen } from "./widgets/customer-change-screen.js";
import { setLocale } from "./i18n/t.js";

beforeEach(() => setLocale("en"));

let shownReceipt: object | null = null;

function flow(api: Record<string, unknown> = {}) {
  const shared = { changeCustomer: vi.fn(), ...api };
  const deps = {
    host: { requestUpdate: vi.fn() },
    api: () => shared,
    lookupAddress: vi.fn(),
    invoiceNumber: () => "F/7",
    openInvoice: vi.fn().mockResolvedValue(true),
    focusTicket: vi.fn(),
    readOffer: vi.fn(),
    receipt: vi.fn(() => shownReceipt),
    printsReceipts: vi.fn(() => true),
    ticketDeliveries: vi.fn(() => null),
  } as unknown as CustomerChangeFlowDeps & {
    openInvoice: ReturnType<typeof vi.fn>;
    focusTicket: ReturnType<typeof vi.fn>;
    readOffer: ReturnType<typeof vi.fn>;
    printsReceipts: ReturnType<typeof vi.fn>;
    ticketDeliveries: ReturnType<typeof vi.fn>;
  };
  const opener = new CustomerChangeFlow(deps);
  /** Drawn outside the document, so the screen reads and focuses nothing. */
  const screen = () => {
    const container = document.createElement("div");
    render(opener.render(), container);
    return container.querySelector<TillCustomerChangeScreen>("till-customer-change-screen");
  };
  return { deps, opener, screen };
}

describe("CustomerChangeFlow", () => {
  it("opens the screen on the answer the ticket read, Back naming the invoice", () => {
    const { opener, screen } = flow();
    expect(screen()).toBeNull();
    const view = changeView({ latestNumber: "R/1" });
    opener.start({ saleId: "sale-1", view });
    const shown = screen()!;
    expect(shown.change.saleId).toBe("sale-1");
    expect(shown.change.view).toBe(view);
    expect(shown.backLabel).toBe("F/7");
    expect(shown.panelInset).toBe(0);
  });

  it("opens the invoice again once the change is filed", async () => {
    const { deps, opener, screen } = flow();
    opener.start({ saleId: "sale-1", view: changeView() });
    screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "details",
          corrective: { number: "R/1", customer: "Acme Catering SL", sent: null },
        },
      }),
    );
    expect(screen()).toBeNull();
    expect(deps.openInvoice).toHaveBeenCalledExactlyOnceWith("sale-1");
    await vi.waitFor(() => expect(deps.focusTicket).toHaveBeenCalledOnce());
  });

  it("goes back to the ticket when left, and a sign-out drops it", () => {
    const { deps, opener, screen } = flow();
    opener.start({ saleId: "sale-1", view: changeView() });
    screen()!.dispatchEvent(new CustomEvent("customer-change-cancel"));
    expect(screen()).toBeNull();
    expect(deps.openInvoice).not.toHaveBeenCalled();
    expect(deps.focusTicket).toHaveBeenCalledOnce();
    expect(deps.readOffer).toHaveBeenCalledOnce();
    opener.start({ saleId: "sale-1", view: changeView() });
    opener.close();
    expect(screen()).toBeNull();
  });

  it("opens the new invoice after a move and puts the end line on it, and on no other", async () => {
    const { deps, opener, screen } = flow();
    opener.start({ saleId: "sale-1", view: changeView() });
    const opened = (shownReceipt = { saleId: "sale-8" });
    screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "reissued",
          corrective: { number: "R/1", customer: "Acme SL", sent: null },
          invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: null },
        },
      }),
    );
    expect(deps.openInvoice).toHaveBeenCalledExactlyOnceWith("sale-8");
    const line = "Invoice F/8 for Other SL has been issued. Invoice R/1 cancels F/7.";
    await vi.waitFor(() => expect(opener.lineFor(opened)).toBe(line));
    expect(opener.lineFor({ saleId: "sale-8" })).toBe("");
    opener.close();
    expect(opener.lineFor(opened)).toBe("");
  });

  it("puts the end line on the ticket still showing when the new invoice does not open, and reads its offer again", async () => {
    const { deps, opener, screen } = flow();
    deps.openInvoice.mockResolvedValue(false);
    const stayed = (shownReceipt = { saleId: "sale-1" });
    opener.start({ saleId: "sale-1", view: changeView() });
    screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "reissued",
          corrective: { number: "R/1", customer: "Acme SL", sent: null },
          invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: null },
        },
      }),
    );
    await vi.waitFor(() => expect(deps.focusTicket).toHaveBeenCalledOnce());
    expect(opener.lineFor(stayed)).toBe(
      "Invoice F/8 for Other SL has been issued. Invoice R/1 cancels F/7.",
    );
    expect(deps.readOffer).toHaveBeenCalledOnce();
  });

  it("puts the end line on no ticket when the new invoice does not open and another shows", async () => {
    const { deps, opener, screen } = flow();
    deps.openInvoice.mockResolvedValue(false);
    shownReceipt = { saleId: "sale-1" };
    opener.start({ saleId: "sale-1", view: changeView() });
    const other = (shownReceipt = { saleId: "sale-3" });
    screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "reissued",
          corrective: { number: "R/1", customer: "Acme SL", sent: null },
          invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: null },
        },
      }),
    );
    await vi.waitFor(() => expect(deps.focusTicket).toHaveBeenCalledOnce());
    expect(opener.lineFor(other)).toBe("");
    expect(deps.readOffer).not.toHaveBeenCalled();
  });

  it("drops the end line when another change opens", async () => {
    const { opener, screen } = flow();
    opener.start({ saleId: "sale-1", view: changeView() });
    const opened = (shownReceipt = { saleId: "sale-1" });
    screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "details",
          corrective: { number: "R/1", customer: "Acme Catering SL", sent: null },
        },
      }),
    );
    await vi.waitFor(() => expect(opener.lineFor(opened)).not.toBe(""));
    opener.start({ saleId: "sale-1", view: changeView() });
    expect(opener.lineFor(opened)).toBe("");
  });

  const failedEmail = {
    id: "delivery-1",
    medium: "email",
    designation: "original",
    status: "failed",
    invoiceRecipientEmail: "billing@acme.test",
    emailFailure: "email.test_timeout",
  };

  /** The controls drawn under the end line on `receipt`, by their names. */
  const controlsOn = (opener: CustomerChangeFlow, receipt: object) => {
    const container = document.createElement("div");
    render(opener.partsFor(receipt).controls, container);
    return [...container.querySelectorAll("wt-button")].map((button) =>
      [...button.attributes].map((a) => a.name).find((name) => name.startsWith("data-end-line-")),
    );
  };

  /**
   * The document's delivery status as Find a bill reads it: the box offers `printers`, and offers
   * the failed email again only when it can email the document (`emails`).
   */
  const deliveries = (printers: { id: string; name: string; kind: string }[], emails = true) => ({
    current: failedEmail,
    originalCompleted: false,
    originalPrinterId: null,
    actions: {
      retryOriginal: emails ? { medium: "email" } : null,
      print: printers.length === 0 ? null : { printers, designation: "original" },
      receiptInstead: null,
      email: emails ? { designation: "original" } : null,
    },
    history: [failedEmail],
  });

  for (const [emails, controls] of [
    [true, ["data-end-line-send-again", "data-end-line-print"]],
    [false, ["data-end-line-print"]],
  ] as const)
    it(`offers ${emails ? "to send and print" : "only to print"} a corrective that could not be sent on a box that ${emails ? "can" : "cannot"} email it`, async () => {
      const getTransactionDeliveries = vi.fn().mockResolvedValue(deliveries([], emails));
      const { opener, screen } = flow({ getTransactionDeliveries });
      opener.start({ saleId: "sale-1", view: changeView() });
      const shown = (shownReceipt = { saleId: "sale-1" });
      screen()!.dispatchEvent(
        new CustomEvent("customer-change-done", {
          detail: {
            kind: "details",
            corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme", sent: failedEmail },
          },
        }),
      );
      await vi.waitFor(() => expect(opener.partsFor(shown).failure).toMatch(/could not be sent/));
      await vi.waitFor(() =>
        expect(getTransactionDeliveries).toHaveBeenCalledExactlyOnceWith("sale-r1"),
      );
      await Promise.resolve();
      expect(controlsOn(opener, shown)).toEqual(controls);
    });

  for (const [emailFailure, controls] of [
    ["mail.not_set_up", ["data-end-line-print"]],
    ["mail.no_receipt_contact", ["data-end-line-print"]],
    ["email.test_login_refused", ["data-end-line-print"]],
    ["email.test_login_required", ["data-end-line-print"]],
    ["email.test_certificate_untrusted", ["data-end-line-print"]],
    ["email.test_tls_refused", ["data-end-line-print"]],
    ["email.test_starttls_refused", ["data-end-line-send-again", "data-end-line-print"]],
    ["email.test_connection_refused", ["data-end-line-send-again", "data-end-line-print"]],
    ["email.test_timeout", ["data-end-line-send-again", "data-end-line-print"]],
    ["mail.relay_refused", ["data-end-line-send-again", "data-end-line-print"]],
    ["mail.address_refused", ["data-end-line-print"]],
    ["mail.relay_allowance_exhausted", ["data-end-line-send-again", "data-end-line-print"]],
  ] as const)
    it(`offers ${controls.length === 1 ? "only to print" : "to send and print"} a corrective whose email failed with ${emailFailure}, under its cause`, async () => {
      const read = deliveries([], true);
      // The box itself stops offering the email again after this one (`invoice-delivery-status.ts`).
      if (emailFailure === "mail.address_refused") read.actions.retryOriginal = null;
      const getTransactionDeliveries = vi.fn().mockResolvedValue(read);
      const { opener, screen } = flow({ getTransactionDeliveries });
      opener.start({ saleId: "sale-1", view: changeView() });
      const shown = (shownReceipt = { saleId: "sale-1" });
      const sent = { ...failedEmail, emailFailure };
      screen()!.dispatchEvent(
        new CustomEvent("customer-change-done", {
          detail: {
            kind: "details",
            corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme", sent },
          },
        }),
      );
      await vi.waitFor(() =>
        expect(opener.partsFor(shown).failure).toMatch(/^The email could not be sent: /),
      );
      await vi.waitFor(() => expect(getTransactionDeliveries).toHaveBeenCalledOnce());
      await Promise.resolve();
      expect(controlsOn(opener, shown)).toEqual(controls);
    });

  it("offers neither on a till that does not print receipts", async () => {
    const { deps, opener, screen } = flow();
    deps.printsReceipts.mockReturnValue(false);
    opener.start({ saleId: "sale-1", view: changeView() });
    const shown = (shownReceipt = { saleId: "sale-1" });
    screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "details",
          corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme", sent: failedEmail },
        },
      }),
    );
    await vi.waitFor(() => expect(opener.partsFor(shown).failure).toMatch(/could not be sent/));
    expect(controlsOn(opener, shown)).toEqual([]);
  });

  it("leaves a new invoice that could not be sent to its own ticket's delivery, once it opens", async () => {
    const { opener, screen } = flow();
    opener.start({ saleId: "sale-1", view: changeView() });
    const opened = (shownReceipt = { saleId: "sale-8" });
    screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "reissued",
          corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
          invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: failedEmail },
        },
      }),
    );
    await vi.waitFor(() => expect(opener.partsFor(opened).failure).toMatch(/could not be sent/));
    expect(controlsOn(opener, opened)).toEqual([]);
  });

  /** A move whose new invoice F/8 could not be sent and did not open; the ticket left showing. */
  async function movedUnsent(api: Record<string, unknown>) {
    const made = flow(api);
    made.deps.openInvoice.mockResolvedValue(false);
    const stayed = (shownReceipt = { saleId: "sale-1" });
    made.opener.start({ saleId: "sale-1", view: changeView() });
    made.screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "reissued",
          corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
          invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: failedEmail },
        },
      }),
    );
    await vi.waitFor(() =>
      expect(made.opener.partsFor(stayed).failure).toMatch(/could not be sent/),
    );
    return { ...made, stayed };
  }

  it("offers to send and print a new invoice that could not be sent when it does not open, printing it as Find a bill does", async () => {
    const getTransactionDeliveries = vi
      .fn()
      .mockResolvedValue(deliveries([{ id: "bar", name: "Bar", kind: "receipt" }]));
    const printTransactionInvoice = vi.fn().mockResolvedValue({
      ...failedEmail,
      id: "delivery-2",
      medium: "receipt",
      status: "queued",
      printerHold: null,
    });
    const reprintTransaction = vi.fn();
    const { opener, stayed } = await movedUnsent({
      getTransactionDeliveries,
      printTransactionInvoice,
      reprintTransaction,
    });
    await vi.waitFor(() =>
      expect(controlsOn(opener, stayed)).toEqual([
        "data-end-line-send-again",
        "data-end-line-print",
      ]),
    );
    expect(getTransactionDeliveries).toHaveBeenCalledExactlyOnceWith("sale-8");

    const container = document.createElement("div");
    render(opener.partsFor(stayed).controls, container);
    container.querySelector<HTMLElement>("[data-end-line-print]")!.click();

    await vi.waitFor(() =>
      expect(opener.lineFor(stayed)).toBe(
        "Invoice F/8 for Other SL is printing. Invoice R/1 cancels F/7.",
      ),
    );
    expect(printTransactionInvoice).toHaveBeenCalledExactlyOnceWith(
      "sale-8",
      "bar",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    );
    expect(reprintTransaction).not.toHaveBeenCalled();
  });

  it("offers only to send again a new invoice the box offers no printer for", async () => {
    const getTransactionDeliveries = vi.fn().mockResolvedValue(deliveries([]));
    const { opener, stayed } = await movedUnsent({ getTransactionDeliveries });
    await vi.waitFor(() => expect(getTransactionDeliveries).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(controlsOn(opener, stayed)).toEqual(["data-end-line-send-again"]);
  });

  it("offers only to print a new invoice the box cannot email", async () => {
    const getTransactionDeliveries = vi
      .fn()
      .mockResolvedValue(deliveries([{ id: "bar", name: "Bar", kind: "receipt" }], false));
    const { opener, stayed } = await movedUnsent({ getTransactionDeliveries });
    await vi.waitFor(() => expect(getTransactionDeliveries).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(controlsOn(opener, stayed)).toEqual(["data-end-line-print"]);
  });

  describe("following an email still being sent", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const queuedEmail = {
      id: "delivery-1",
      medium: "email",
      designation: "original",
      status: "queued",
      invoiceRecipientEmail: "billing@acme.test",
    };
    const settled = (current: Record<string, unknown>, emails = true) => ({
      ...deliveries([], emails),
      current,
      history: [current],
    });

    /** A details change whose corrective R/1 the box answered as queued for email. */
    async function correctiveQueued(api: Record<string, unknown>) {
      const made = flow(api);
      made.opener.start({ saleId: "sale-1", view: changeView() });
      const shown = (shownReceipt = { saleId: "sale-1" });
      made.screen()!.dispatchEvent(
        new CustomEvent("customer-change-done", {
          detail: {
            kind: "details",
            corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme", sent: queuedEmail },
          },
        }),
      );
      await vi.waitFor(() =>
        expect(made.opener.lineFor(shown)).toMatch(/is being emailed to billing@acme\.test/),
      );
      return { ...made, shown };
    }

    for (const [emailFailure, failure, controls] of [
      [
        "mail.address_refused",
        "The email could not be sent: the mail server refused the address billing@acme.test.",
        ["data-end-line-print"],
      ],
      [
        "email.test_refused",
        /^The email could not be sent: /,
        ["data-end-line-send-again", "data-end-line-print"],
      ],
    ] as const)
      it(`redraws the end line once the email fails with ${emailFailure}`, async () => {
        const failedNow = { ...queuedEmail, status: "failed", emailFailure };
        const getTransactionDeliveries = vi
          .fn()
          .mockResolvedValueOnce(settled({ ...queuedEmail, status: "sending" }))
          .mockResolvedValue(settled(failedNow, emailFailure === "email.test_refused"));
        const { opener, shown } = await correctiveQueued({ getTransactionDeliveries });
        expect(opener.partsFor(shown).failure).toBe("");
        expect(getTransactionDeliveries).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(5_000);
        expect(getTransactionDeliveries).toHaveBeenCalledExactlyOnceWith("sale-r1");
        expect(opener.partsFor(shown).failure).toBe("");

        await vi.advanceTimersByTimeAsync(5_000);
        await vi.waitFor(() => expect(controlsOn(opener, shown)).toEqual(controls));
        if (typeof failure === "string") expect(opener.partsFor(shown).failure).toBe(failure);
        else expect(opener.partsFor(shown).failure).toMatch(failure);
        expect(opener.lineFor(shown)).toBe("Updated invoice R/1 for Acme has been issued.");
        const reads = getTransactionDeliveries.mock.calls.length;
        await vi.advanceTimersByTimeAsync(20_000);
        expect(getTransactionDeliveries).toHaveBeenCalledTimes(reads);
      });

    it("redraws the end line as emailed once the email is sent, with no red line", async () => {
      const getTransactionDeliveries = vi
        .fn()
        .mockResolvedValue(settled({ ...queuedEmail, status: "sent" }));
      const { opener, shown } = await correctiveQueued({ getTransactionDeliveries });
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.waitFor(() =>
        expect(opener.lineFor(shown)).toMatch(/has been emailed to billing@acme\.test/),
      );
      expect(opener.partsFor(shown).failure).toBe("");
      expect(controlsOn(opener, shown)).toEqual([]);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(getTransactionDeliveries).toHaveBeenCalledOnce();
    });

    it("keeps following through a failed read", async () => {
      const getTransactionDeliveries = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(settled({ ...queuedEmail, status: "sent" }));
      const { opener, shown } = await correctiveQueued({ getTransactionDeliveries });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(opener.lineFor(shown)).toMatch(/is being emailed/);
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.waitFor(() => expect(opener.lineFor(shown)).toMatch(/has been emailed/));
    });

    it("stops following, reading nothing more, once another ticket shows", async () => {
      const getTransactionDeliveries = vi
        .fn()
        .mockResolvedValue(settled({ ...queuedEmail, status: "sending" }));
      const { opener, shown } = await correctiveQueued({ getTransactionDeliveries });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(getTransactionDeliveries).toHaveBeenCalledOnce();
      shownReceipt = { saleId: "sale-3" };
      await vi.advanceTimersByTimeAsync(20_000);
      expect(getTransactionDeliveries).toHaveBeenCalledOnce();
      expect(opener.partsFor(shown).failure).toBe("");
    });

    it("draws nothing from a read that answers after the screen closed", async () => {
      let answer!: (value: unknown) => void;
      const getTransactionDeliveries = vi.fn(() => new Promise((resolve) => (answer = resolve)));
      const { opener, shown } = await correctiveQueued({ getTransactionDeliveries });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(getTransactionDeliveries).toHaveBeenCalledOnce();
      opener.close();
      answer(settled({ ...queuedEmail, status: "failed", emailFailure: "mail.address_refused" }));
      await vi.advanceTimersByTimeAsync(20_000);
      expect(opener.lineFor(shown)).toBe("");
      expect(opener.partsFor(shown).failure).toBeFalsy();
      expect(getTransactionDeliveries).toHaveBeenCalledOnce();
    });

    it("draws nothing from a read that answers after the line moved on to another change", async () => {
      let answer!: (value: unknown) => void;
      const getTransactionDeliveries = vi.fn(() => new Promise((resolve) => (answer = resolve)));
      const { opener, screen, shown } = await correctiveQueued({ getTransactionDeliveries });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(getTransactionDeliveries).toHaveBeenCalledOnce();
      opener.start({ saleId: "sale-1", view: changeView() });
      screen()!.dispatchEvent(
        new CustomEvent("customer-change-done", {
          detail: {
            kind: "details",
            corrective: { saleId: "sale-r2", number: "R/2", customer: "Acme", sent: null },
          },
        }),
      );
      const issued = "Updated invoice R/2 for Acme has been issued.";
      await vi.waitFor(() => expect(opener.lineFor(shown)).toBe(issued));
      answer(settled({ ...queuedEmail, status: "failed", emailFailure: "mail.address_refused" }));
      await vi.advanceTimersByTimeAsync(20_000);
      expect(opener.lineFor(shown)).toBe(issued);
      expect(opener.partsFor(shown).failure).toBe("");
    });

    /**
     * A move whose new invoice F/8 the box answered as `sent`, queued for email unless given,
     * opened on a ticket that reads F/8's deliveries itself; `read` hands the flow that ticket's
     * next read.
     */
    async function movedQueued(
      api: Record<string, unknown>,
      ticketStatus?: unknown,
      sent: Record<string, unknown> | null = queuedEmail,
    ) {
      const made = flow(api);
      let status = ticketStatus;
      made.deps.ticketDeliveries.mockImplementation((saleId: string) =>
        saleId === "sale-8" ? { status } : null,
      );
      made.opener.start({ saleId: "sale-1", view: changeView() });
      const opened = (shownReceipt = { saleId: "sale-8" });
      made.screen()!.dispatchEvent(
        new CustomEvent("customer-change-done", {
          detail: {
            kind: "reissued",
            corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
            invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent },
          },
        }),
      );
      await vi.waitFor(() => expect(made.opener.lineFor(opened)).not.toBe(""));
      const read = (next: unknown) => {
        status = next;
        made.opener.ticketDeliveriesRead();
      };
      return { ...made, opened, read };
    }
    const refused =
      "The email could not be sent: the mail server refused the address billing@acme.test.";

    it("reads nothing itself for a new invoice its ticket shows, and redraws from the ticket's reads", async () => {
      const getTransactionDeliveries = vi.fn();
      const { opener, opened, read } = await movedQueued({ getTransactionDeliveries });
      expect(opener.lineFor(opened)).toMatch(/is being emailed to billing@acme\.test/);
      read(settled({ ...queuedEmail, status: "sending" }));
      await vi.advanceTimersByTimeAsync(20_000);
      expect(getTransactionDeliveries).not.toHaveBeenCalled();
      expect(opener.lineFor(opened)).toMatch(/is being emailed/);
      read(settled({ ...queuedEmail, status: "failed", emailFailure: "mail.address_refused" }));
      expect(opener.partsFor(opened).failure).toBe(refused);
      expect(controlsOn(opener, opened)).toEqual([]);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(getTransactionDeliveries).not.toHaveBeenCalled();
    });

    const allowance =
      "The email could not be sent: this venue has used its email allowance in Waitron Cloud.";
    const usedUp = {
      ...queuedEmail,
      status: "failed",
      emailFailure: "mail.relay_allowance_exhausted",
    };
    const again = { ...queuedEmail, id: "delivery-2" };
    const movedLine = (sent: string) =>
      `Invoice F/8 for Other SL ${sent}. Invoice R/1 cancels F/7.`;

    const issued = movedLine("has been issued");
    const print = {
      id: "delivery-3",
      medium: "receipt",
      designation: "original",
      status: "queued",
      printerHold: null,
    };
    const copyFailed = {
      ...settled({ ...usedUp, id: "delivery-3", designation: "duplicate" }),
      originalCompleted: true,
      history: [
        { ...usedUp, id: "delivery-3", designation: "duplicate" },
        { ...again, status: "sent" },
        usedUp,
      ],
    };

    for (const [first, sent, reads] of [
      ["is being emailed", queuedEmail, []],
      ["could not be emailed", queuedEmail, [usedUp]],
      ["is printing", { ...print, id: "delivery-1", status: "sending" }, []],
    ] as const)
      for (const [newer, after] of [
        [
          "an email that is sent",
          [again, { ...again, status: "sending" }, { ...again, status: "sent" }].map((read) =>
            settled(read),
          ),
        ],
        [
          "an email that ends unknown, then one that is sent",
          [
            settled({ ...again, status: "unknown" }),
            settled({ ...again, id: "delivery-3", status: "sent" }),
          ],
        ],
        [
          "an email replaced by a print that comes out",
          [again, print, { ...print, status: "sending" }, { ...print, status: "sent" }].map(
            (read) => settled(read),
          ),
        ],
        ["a print that fails", [settled(print), settled({ ...print, status: "failed" })]],
        ["a failed copy of an invoice already delivered", [copyFailed]],
      ] as const)
        it(`says only that an invoice that ${first} was issued once the ticket reads ${newer}`, async () => {
          const getTransactionDeliveries = vi.fn();
          const { opener, opened, read } = await movedQueued(
            { getTransactionDeliveries },
            undefined,
            sent,
          );
          for (const status of reads) read(settled(status));
          expect(opener.lineFor(opened) + opener.partsFor(opened).failure).not.toBe(issued);
          for (const status of after) {
            read(status);
            expect(opener.lineFor(opened)).toBe(issued);
            expect(opener.partsFor(opened).failure).toBe("");
          }
          await vi.advanceTimersByTimeAsync(20_000);
          expect(getTransactionDeliveries).not.toHaveBeenCalled();
        });

    it("shows the cause each time a newer email fails, until the next attempt or the invoice is delivered", async () => {
      const { deps, opener, opened, read } = await movedQueued({});
      const shows = (failure: string) => {
        expect(opener.lineFor(opened)).toBe(issued);
        expect(opener.partsFor(opened).failure).toBe(failure);
      };
      read(settled(usedUp));
      shows(allowance);
      for (const [attempt, failure] of [
        [again, ""],
        [{ ...usedUp, id: "delivery-2" }, allowance],
        [{ ...again, id: "delivery-3", status: "unknown" }, ""],
        [{ ...usedUp, id: "delivery-4" }, allowance],
      ] as const) {
        read(settled(attempt));
        shows(failure);
      }
      const draws = vi.mocked(deps.host.requestUpdate).mock.calls.length;
      read(settled({ ...usedUp, id: "delivery-4" }));
      expect(deps.host.requestUpdate).toHaveBeenCalledTimes(draws);
      // An earlier email whose outcome was unknown can still be reported sent.
      read({ ...settled({ ...usedUp, id: "delivery-4" }), originalCompleted: true });
      shows("");
    });

    for (const [how, sent, reads] of [
      ["was answered unknown", { ...queuedEmail, status: "unknown" }, []],
      ["is read as unknown", queuedEmail, [{ ...queuedEmail, status: "unknown" }]],
    ] as const)
      it(`shows the cause of a newer email that fails when the change's own email ${how}`, async () => {
        const { opener, opened, read } = await movedQueued({}, undefined, sent);
        for (const status of reads) read(settled(status));
        expect(opener.lineFor(opened)).toBe(issued);
        expect(opener.partsFor(opened).failure).toBe("");
        read(settled({ ...usedUp, id: "delivery-2" }));
        expect(opener.lineFor(opened)).toBe(issued);
        expect(opener.partsFor(opened).failure).toBe(allowance);
      });

    const ownPrint = { ...print, id: "delivery-1" };
    for (const [end, line, failure] of [
      ["sent", movedLine("has been printed"), ""],
      [
        "failed",
        "Invoice R/1 cancels F/7.",
        "Invoice F/8 for Other SL has been issued but could not be sent.",
      ],
    ] as const)
      it(`follows the change's own print to ${end} through the ticket's reads`, async () => {
        const getTransactionDeliveries = vi.fn();
        const { deps, opener, opened, read } = await movedQueued(
          { getTransactionDeliveries },
          undefined,
          ownPrint,
        );
        expect(opener.lineFor(opened)).toBe(movedLine("is printing"));
        const draws = vi.mocked(deps.host.requestUpdate).mock.calls.length;
        read(settled({ ...ownPrint, status: "sending" }));
        expect(deps.host.requestUpdate).toHaveBeenCalledTimes(draws);
        expect(opener.lineFor(opened)).toBe(movedLine("is printing"));
        read(settled({ ...ownPrint, status: end }));
        expect(opener.lineFor(opened)).toBe(line);
        expect(opener.partsFor(opened).failure).toBe(failure);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(getTransactionDeliveries).not.toHaveBeenCalled();
      });

    it("follows the change's own print by its own reads while the ticket shows the bill it moved", async () => {
      const getTransactionDeliveries = vi
        .fn()
        .mockResolvedValueOnce(settled({ ...ownPrint, status: "sending" }))
        .mockResolvedValue(settled({ ...ownPrint, status: "sent" }));
      const { deps, opener, screen } = flow({ getTransactionDeliveries });
      deps.openInvoice.mockResolvedValue(false);
      const stayed = (shownReceipt = { saleId: "sale-1" });
      opener.start({ saleId: "sale-1", view: changeView() });
      screen()!.dispatchEvent(
        new CustomEvent("customer-change-done", {
          detail: {
            kind: "reissued",
            corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
            invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: ownPrint },
          },
        }),
      );
      await vi.waitFor(() => expect(opener.lineFor(stayed)).toBe(movedLine("is printing")));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(getTransactionDeliveries).toHaveBeenCalledExactlyOnceWith("sale-8");
      expect(opener.lineFor(stayed)).toBe(movedLine("is printing"));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(opener.lineFor(stayed)).toBe(movedLine("has been printed"));
      await vi.advanceTimersByTimeAsync(20_000);
      expect(getTransactionDeliveries).toHaveBeenCalledTimes(2);
    });

    it("keeps saying a corrective printed again from under the line is printing, reading no deliveries for it", async () => {
      const getTransactionDeliveries = vi.fn().mockResolvedValue(deliveries([]));
      const reprintTransaction = vi.fn().mockResolvedValue(undefined);
      const { opener, screen } = flow({ getTransactionDeliveries, reprintTransaction });
      opener.start({ saleId: "sale-1", view: changeView() });
      const shown = (shownReceipt = { saleId: "sale-1" });
      screen()!.dispatchEvent(
        new CustomEvent("customer-change-done", {
          detail: {
            kind: "details",
            corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme", sent: failedEmail },
          },
        }),
      );
      await vi.waitFor(() =>
        expect(controlsOn(opener, shown)).toEqual([
          "data-end-line-send-again",
          "data-end-line-print",
        ]),
      );
      const container = document.createElement("div");
      render(opener.partsFor(shown).controls, container);
      container.querySelector<HTMLElement>("[data-end-line-print]")!.click();
      const printing = "Updated invoice R/1 for Acme is printing.";
      await vi.waitFor(() => expect(opener.lineFor(shown)).toBe(printing));
      expect(reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-r1");
      await vi.advanceTimersByTimeAsync(20_000);
      expect(getTransactionDeliveries).toHaveBeenCalledOnce();
      expect(opener.lineFor(shown)).toBe(printing);
    });

    it("names no address for another attempt whose address the read withholds", async () => {
      const sent = { ...again, status: "sent", invoiceRecipientEmail: undefined };
      const { opener, shown } = await correctiveQueued({
        getTransactionDeliveries: vi.fn().mockResolvedValue(settled(sent)),
      });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(opener.lineFor(shown)).toBe("Updated invoice R/1 for Acme has been issued.");
    });

    it("keeps saying an invoice the change did not send was issued when the ticket's email of it fails", async () => {
      const { opener, opened, read } = await movedQueued({}, undefined, null);
      read(settled(usedUp));
      expect(opener.lineFor(opened)).toBe(issued);
      expect(opener.partsFor(opened).failure).toBe("");
    });

    it("redraws nothing and reads nothing when the ticket reads the same settled email again", async () => {
      const getTransactionDeliveries = vi.fn();
      const { deps, opener, opened, read } = await movedQueued({ getTransactionDeliveries });
      read(settled(usedUp));
      const parts = opener.partsFor(opened);
      const draws = vi.mocked(deps.host.requestUpdate).mock.calls.length;
      read(settled(usedUp));
      // Change customer's answer can say failed where the delivery read leaves the attempt unknown.
      read(settled({ ...queuedEmail, status: "unknown" }));
      await vi.advanceTimersByTimeAsync(20_000);
      expect(opener.partsFor(opened)).toBe(parts);
      expect(deps.host.requestUpdate).toHaveBeenCalledTimes(draws);
      expect(getTransactionDeliveries).not.toHaveBeenCalled();
    });

    it("keeps saying the invoice was emailed when a later copy fails", async () => {
      const { opener, opened, read } = await movedQueued({});
      read(settled({ ...queuedEmail, status: "sent" }));
      read(settled({ ...usedUp, id: "delivery-2", designation: "duplicate" }));
      expect(opener.partsFor(opened).failure).toBe("");
      expect(opener.lineFor(opened)).toBe(movedLine("has been emailed to billing@acme.test"));
    });

    it("draws the ticket's read that settled before the line showed", async () => {
      const failedNow = { ...queuedEmail, status: "failed", emailFailure: "mail.address_refused" };
      const { opener, opened } = await movedQueued({}, settled(failedNow));
      expect(opener.partsFor(opened).failure).toBe(refused);
    });

    it("takes no ticket read once another ticket shows", async () => {
      const { opener, opened, read } = await movedQueued({});
      shownReceipt = { saleId: "sale-3" };
      read(settled({ ...queuedEmail, status: "failed", emailFailure: "mail.address_refused" }));
      expect(opener.partsFor(opened).failure).toBe("");
    });

    it("stops following when the screen closes before the next read", async () => {
      const getTransactionDeliveries = vi.fn();
      const { opener } = await correctiveQueued({ getTransactionDeliveries });
      opener.close();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(getTransactionDeliveries).not.toHaveBeenCalled();
    });
  });

  it("offers nothing for a new invoice whose delivery cannot be read", async () => {
    const getTransactionDeliveries = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { opener, stayed } = await movedUnsent({ getTransactionDeliveries });
    await vi.waitFor(() => expect(getTransactionDeliveries).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(controlsOn(opener, stayed)).toEqual([]);
  });
});
