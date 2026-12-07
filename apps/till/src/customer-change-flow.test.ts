import { describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { CustomerChangeFlow, type CustomerChangeFlowDeps } from "./customer-change-flow.js";
import { changeView } from "../test/customer-change-screen.js";
import type { TillCustomerChangeScreen } from "./widgets/customer-change-screen.js";

function flow() {
  const deps = {
    host: { requestUpdate: vi.fn() },
    api: () => ({ changeCustomer: vi.fn() }),
    lookupAddress: vi.fn(),
    invoiceNumber: () => "F/7",
    openInvoice: vi.fn().mockResolvedValue(undefined),
    focusTicket: vi.fn(),
  } as unknown as CustomerChangeFlowDeps & {
    openInvoice: ReturnType<typeof vi.fn>;
    focusTicket: ReturnType<typeof vi.fn>;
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
    screen()!.dispatchEvent(new CustomEvent("customer-change-done"));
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
});
