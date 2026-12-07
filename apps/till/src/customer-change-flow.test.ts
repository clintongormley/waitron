import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { CustomerChangeFlow, type CustomerChangeFlowDeps } from "./customer-change-flow.js";
import { changeView } from "../test/customer-change-screen.js";
import type { TillCustomerChangeScreen } from "./widgets/customer-change-screen.js";
import { setLocale } from "./i18n/t.js";

beforeEach(() => setLocale("en"));

let shownReceipt: object | null = null;

function flow() {
  const deps = {
    host: { requestUpdate: vi.fn() },
    api: () => ({ changeCustomer: vi.fn() }),
    lookupAddress: vi.fn(),
    invoiceNumber: () => "F/7",
    openInvoice: vi.fn().mockResolvedValue(true),
    focusTicket: vi.fn(),
    readOffer: vi.fn(),
    receipt: vi.fn(() => shownReceipt),
    printsReceipts: vi.fn(() => true),
  } as unknown as CustomerChangeFlowDeps & {
    openInvoice: ReturnType<typeof vi.fn>;
    focusTicket: ReturnType<typeof vi.fn>;
    readOffer: ReturnType<typeof vi.fn>;
    printsReceipts: ReturnType<typeof vi.fn>;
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
    const line = "Invoice F/8 for Other SL has been issued. Corrective invoice R/1 cancels F/7.";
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
      "Invoice F/8 for Other SL has been issued. Corrective invoice R/1 cancels F/7.",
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
  };

  /** The controls drawn under the end line on `receipt`, by their names. */
  const controlsOn = (opener: CustomerChangeFlow, receipt: object) => {
    const container = document.createElement("div");
    render(opener.partsFor(receipt).controls, container);
    return [...container.querySelectorAll("wt-button")].map((button) =>
      [...button.attributes].map((a) => a.name).find((name) => name.startsWith("data-end-line-")),
    );
  };

  it("offers to send and print a corrective that could not be sent", async () => {
    const { opener, screen } = flow();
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
    await vi.waitFor(() => expect(opener.partsFor(shown).failed).toBe(true));
    expect(controlsOn(opener, shown)).toEqual(["data-end-line-send-again", "data-end-line-print"]);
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
    await vi.waitFor(() => expect(opener.partsFor(shown).failed).toBe(true));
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
    await vi.waitFor(() => expect(opener.partsFor(opened).failed).toBe(true));
    expect(controlsOn(opener, opened)).toEqual([]);
  });

  it("offers to send and print a new invoice that could not be sent when it does not open", async () => {
    const { deps, opener, screen } = flow();
    deps.openInvoice.mockResolvedValue(false);
    const stayed = (shownReceipt = { saleId: "sale-1" });
    opener.start({ saleId: "sale-1", view: changeView() });
    screen()!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "reissued",
          corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
          invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: failedEmail },
        },
      }),
    );
    await vi.waitFor(() => expect(opener.partsFor(stayed).failed).toBe(true));
    expect(controlsOn(opener, stayed)).toEqual(["data-end-line-send-again", "data-end-line-print"]);
  });
});
