import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { invoiceMessage } from "../../test/invoice-screen.js";
import {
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

const refused = (code: string, more: Record<string, unknown> = {}) =>
  Object.assign(new Error(code), { code, status: 409, ...more });

const approvers = [{ personId: "boss", displayName: "Marta" }];

async function mount(view = changeView()) {
  const props = screenProps(view);
  props.api.listApprovers.mockResolvedValue(approvers);
  const { el } = await mountWidget<TillCustomerChangeScreen>("till-customer-change-screen", props);
  return { screen: el, ...props };
}

const pinDialog = (screen: TillCustomerChangeScreen) =>
  screen.shadowRoot!.querySelector("till-supervisor-override-dialog");

async function press(
  screen: TillCustomerChangeScreen,
  api: { changeCustomer: { mock: { settledResults: unknown[] } } },
) {
  const before = api.changeCustomer.mock.settledResults.length;
  confirmButton(screen).click();
  await vi.waitFor(() => expect(api.changeCustomer.mock.settledResults.length).toBe(before + 1));
  await vi.waitFor(() => expect(confirmButton(screen).loading).toBe(false));
  await screen.updateComplete;
}

describe("Change customer's refusals", () => {
  it("shows the read's reason at the bottom on opening", async () => {
    const { screen } = await mount(
      changeView({ refusal: { code: "customer_change.give_back_open" } }),
    );
    expect(invoiceMessage(screen)).toBe("A refund on this invoice is still under way.");
  });

  it("shows a press's refusal at the bottom, and keeps the screen open", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(refused("sale.customer_unchanged"));
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    expect(invoiceMessage(screen)).toBe("These details match the invoice, so nothing was issued.");
    expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
  });

  it("shows a refused detail under its field, and the bottom asks to fix it", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(
      refused("invoice.recipient_invalid", { field: "legalName" }),
    );
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    expect(field(screen, "legalName").error).not.toBe("");
    expect(invoiceMessage(screen)).toBe(t("form.fix_fields"));
  });

  it("shows a refused way under the corrective invoice's line", async () => {
    const { screen, api } = await mount(
      changeView({
        delivery: {
          default: { medium: "a4", printerId: "pp-1", printerName: "Office" },
          printers: [{ id: "pp-1", name: "Office", kind: "a4" }],
          emailAvailable: false,
          emailNeedsReceiptContact: false,
        },
      }),
    );
    api.changeCustomer.mockRejectedValue(
      refused("invoice_delivery.printer_invalid", { field: "correctiveDelivery.printerId" }),
    );
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    const line = screen.shadowRoot!.querySelector("till-corrective-choice")!;
    expect(line.error).toBe(t("give_back.corrective_printer_invalid"));
    expect(invoiceMessage(screen)).toBe("");
  });

  it("drops a refused way once another way is chosen", async () => {
    const { screen, api } = await mount(
      changeView({
        delivery: {
          default: { medium: "a4", printerId: "pp-1", printerName: "Office" },
          printers: [
            { id: "pp-1", name: "Office", kind: "a4" },
            { id: "pp-2", name: "Bar", kind: "a4" },
          ],
          emailAvailable: false,
          emailNeedsReceiptContact: false,
        },
      }),
    );
    api.changeCustomer.mockRejectedValue(
      refused("invoice_delivery.printer_invalid", { field: "correctiveDelivery.printerId" }),
    );
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    const line = () => screen.shadowRoot!.querySelector("till-corrective-choice")!;
    expect(line().error).toBe(t("give_back.corrective_printer_invalid"));
    line().dispatchEvent(
      new CustomEvent("corrective-choice", {
        detail: { delivery: { medium: "print", printerId: "pp-2" } },
      }),
    );
    await screen.updateComplete;
    expect(line().error).toBe("");
  });

  it("reads the generic sentence when the box gives no known cause", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(refused("customer_change.failed", { status: 500 }));
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    expect(invoiceMessage(screen)).toBe("Request unsuccessful, please try again.");
  });
});

describe("Change customer's PIN step", () => {
  it("asks for someone who may correct invoices, and sends again under their PIN", async () => {
    const { screen, api, change } = await mount();
    api.changeCustomer
      .mockRejectedValueOnce(
        refused("authorization.not_permitted", { status: 403, permission: "sale.rectify" }),
      )
      .mockResolvedValueOnce({
        kind: "details",
        corrective: { number: "R/1", customer: "Acme Catering SL", sent: null },
      });
    const done = vi.fn();
    screen.addEventListener("customer-change-done", done);
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    await vi.waitFor(() => expect(pinDialog(screen)).not.toBeNull());
    expect(api.listApprovers).toHaveBeenCalledWith("sale.rectify", expect.anything());
    expect(pinDialog(screen)!.authorizers).toEqual(approvers);
    expect(invoiceMessage(screen)).toBe("");
    pinDialog(screen)!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "boss", pin: "1234" } }),
    );
    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
    const [first, second] = api.changeCustomer.mock.calls;
    expect(first![1]).not.toHaveProperty("override");
    expect(second![1]).toEqual({
      ...first![1],
      submissionId: change.submissionId,
      override: { personId: "boss", pin: "1234" },
    });
  });

  it("keeps the PIN step open on a wrong PIN, and Cancel leaves it", async () => {
    const { screen, api } = await mount();
    api.changeCustomer
      .mockRejectedValueOnce(refused("authorization.not_permitted", { status: 403 }))
      .mockRejectedValueOnce(refused("pin.invalid", { status: 401 }));
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    await vi.waitFor(() => expect(pinDialog(screen)).not.toBeNull());
    pinDialog(screen)!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "boss", pin: "9999" } }),
    );
    await vi.waitFor(() => expect(pinDialog(screen)!.error?.code).toBe("pin.invalid"));
    expect(pinDialog(screen)!.error!.personId).toBe("boss");
    pinDialog(screen)!.dispatchEvent(new CustomEvent("override-cancel"));
    await screen.updateComplete;
    expect(pinDialog(screen)).toBeNull();
    expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
  });

  it("closes the PIN step and shows a refusal that is not about the PIN", async () => {
    const { screen, api } = await mount();
    api.changeCustomer
      .mockRejectedValueOnce(refused("authorization.not_permitted", { status: 403 }))
      .mockRejectedValueOnce(refused("customer_change.give_back_open"));
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    await vi.waitFor(() => expect(pinDialog(screen)).not.toBeNull());
    pinDialog(screen)!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "boss", pin: "1234" } }),
    );
    await vi.waitFor(() =>
      expect(invoiceMessage(screen)).toBe("A refund on this invoice is still under way."),
    );
    expect(pinDialog(screen)).toBeNull();
  });
});
