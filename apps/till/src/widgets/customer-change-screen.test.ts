import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { invoiceMessage } from "../../test/invoice-screen.js";
import {
  ACME,
  OTHER_TAX_ID,
  changeLine,
  changeView,
  confirmButton,
  field,
  fill,
  screenProps,
} from "../../test/customer-change-screen.js";
import "./customer-change-screen.js";
import type { TillCustomerChangeScreen } from "./customer-change-screen.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const sameLine =
  "The customer gets a corrective invoice with these details. The amounts stay the same.";
const otherLine =
  "Another customer: the invoice to Acme SL is cancelled with a corrective invoice, and a new invoice is issued to this customer.";

async function mount(view = changeView()) {
  const props = screenProps(view);
  const { el } = await mountWidget<TillCustomerChangeScreen>("till-customer-change-screen", props);
  return { screen: el, ...props };
}

describe("Change customer screen", () => {
  it("opens filled with the latest customer, under Change customer with Back to the invoice", async () => {
    const { screen } = await mount();
    expect(field(screen, "taxId").value).toBe("B12345674");
    expect(field(screen, "legalName").value).toBe("Acme SL");
    const bar = screen.shadowRoot!.querySelector("wt-top-bar")!;
    expect(bar.heading).toBe("Change customer");
    expect(bar.backLabel).toBe("F/7");
  });

  it("switches the line and the button with the tax number as typed", async () => {
    const { screen } = await mount();
    expect(changeLine(screen)).toBe(sameLine);
    expect(confirmButton(screen).textContent!.trim()).toBe("Issue corrective invoice");
    await fill(screen, "taxId", OTHER_TAX_ID);
    expect(changeLine(screen)).toBe(otherLine);
    expect(confirmButton(screen).textContent!.trim()).toBe("Issue new invoice");
    await fill(screen, "taxId", "b12345674");
    expect(changeLine(screen)).toBe(sameLine);
    expect(confirmButton(screen).textContent!.trim()).toBe("Issue corrective invoice");
  });

  it("keeps the button quiet and disabled until a field changes", async () => {
    const { screen, api } = await mount();
    expect(confirmButton(screen).disabled).toBe(true);
    expect(confirmButton(screen).variant).not.toBe("primary");
    await fill(screen, "legalName", "Acme Restauración SL");
    expect(confirmButton(screen).disabled).toBe(false);
    expect(confirmButton(screen).variant).toBe("primary");
    expect(api.changeCustomer).not.toHaveBeenCalled();
  });

  it("shows errors only after the first press, under the field and once at the bottom", async () => {
    const { screen, api } = await mount();
    await fill(screen, "legalName", "");
    expect(field(screen, "legalName").error).toBe("");
    expect(invoiceMessage(screen)).toBe("");
    confirmButton(screen).click();
    await screen.updateComplete;
    expect(field(screen, "legalName").error).not.toBe("");
    expect(invoiceMessage(screen)).toBe(t("form.fix_fields"));
    expect(api.changeCustomer).not.toHaveBeenCalled();
  });

  it("sends the body the box expects and closes once it answers", async () => {
    const { screen, api, change } = await mount();
    const outcome = {
      kind: "details" as const,
      corrective: { number: "R/1", customer: "x", sent: null },
    };
    api.changeCustomer.mockResolvedValue(outcome);
    const done: CustomEvent[] = [];
    screen.addEventListener("customer-change-done", (event) => done.push(event as CustomEvent));
    await fill(screen, "legalName", "Acme Restauración SL");
    confirmButton(screen).click();
    await vi.waitFor(() => expect(done).toHaveLength(1));
    expect(api.changeCustomer).toHaveBeenCalledExactlyOnceWith("sale-1", {
      submissionId: change.submissionId,
      recipient: {
        taxId: "B12345674",
        legalName: "Acme Restauración SL",
        address: "Calle Mayor 1, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(done[0]!.detail).toEqual(outcome);
    await vi.waitFor(() => expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false));
  });

  it("sends the corrective invoice's way with the press", async () => {
    const { screen, api, change } = await mount(
      changeView({
        delivery: {
          default: { medium: "a4", printerId: "pp-1", printerName: "Office" },
          printers: [{ id: "pp-1", name: "Office", kind: "a4" }],
          emailAvailable: false,
          emailNeedsReceiptContact: false,
        },
      }),
    );
    api.changeCustomer.mockResolvedValue({
      kind: "reissued",
      corrective: { number: "R/1", customer: "Acme SL", sent: null },
      invoice: { number: "F/8", customer: "Other SL", sent: null },
    });
    expect(screen.shadowRoot!.querySelector("till-corrective-choice")).not.toBeNull();
    await fill(screen, "taxId", OTHER_TAX_ID);
    await fill(screen, "legalName", "Other SL");
    confirmButton(screen).click();
    await vi.waitFor(() => expect(api.changeCustomer).toHaveBeenCalledOnce());
    expect(api.changeCustomer).toHaveBeenCalledWith("sale-1", {
      submissionId: change.submissionId,
      recipient: { ...ACME, taxId: OTHER_TAX_ID, legalName: "Other SL" },
      correctiveDelivery: { medium: "print", printerId: "pp-1", byDefault: true },
    });
  });

  it("is not disabled by a refused press", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(
      Object.assign(new Error("refused"), { code: "customer_change.failed", status: 500 }),
    );
    await fill(screen, "legalName", "Acme Restauración SL");
    confirmButton(screen).click();
    await vi.waitFor(() => expect(api.changeCustomer).toHaveBeenCalledOnce());
    await screen.updateComplete;
    expect(confirmButton(screen).disabled).toBe(false);
    expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
  });
});
