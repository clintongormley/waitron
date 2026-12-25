import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { invalidFieldsMessage, setLocale, t } from "../i18n/t.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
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

  it("shows the read's refusal of a bill copied at a restore and not yet answered", async () => {
    const { screen } = await mount(changeView({ refusal: { code: "copied_bill.unanswered" } }));
    expect(invoiceMessage(screen)).toBe(
      "This bill came from the copy this box started from, and “Has this table paid?” has not been answered yet.",
    );
  });

  it("shows a press's refusal at the bottom, and keeps the screen open", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(refused("sale.customer_unchanged"));
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    expect(invoiceMessage(screen)).toBe("These details match the invoice, so nothing was issued.");
    expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
  });

  it("stops promising the move while the box's refusal to move stands", async () => {
    const choice = {
      default: { medium: "a4" as const, printerId: "office", printerName: "Office" },
      printers: [{ id: "office", name: "Office", kind: "a4" as const }],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
    const { screen, api } = await mount(changeView({ delivery: choice }));
    api.changeCustomer.mockRejectedValue(
      refused("sale.reissue_not_admitted", { reason: "already_moved" }),
    );
    await fill(screen, "taxId", OTHER_TAX_ID);
    await fill(screen, "legalName", "Other Catering SL");
    const way = () =>
      screen.shadowRoot!.querySelector("till-corrective-choice")?.shadowRoot?.textContent ?? "";
    expect(changeLine(screen)).toContain("issues a new invoice to this customer");
    expect(way()).toContain("New invoice: printed on A4");
    await press(screen, api);
    expect(invoiceMessage(screen)).toBe(t("customer_change.already_moved"));
    expect(changeLine(screen)).toBe("");
    expect(way()).toBe("");
    await fill(screen, "taxId", ACME.taxId);
    expect(changeLine(screen)).toBe(t("customer_change.same"));
    expect(way()).toContain("Invoice correction: printed on A4");
  });

  it("keeps the move unpromised, and the refusal standing, when the details are edited to another new customer", async () => {
    const choice = {
      default: { medium: "a4" as const, printerId: "office", printerName: "Office" },
      printers: [{ id: "office", name: "Office", kind: "a4" as const }],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
    const { screen, api } = await mount(changeView({ delivery: choice }));
    api.changeCustomer.mockRejectedValue(
      refused("sale.reissue_not_admitted", { reason: "already_moved" }),
    );
    await fill(screen, "taxId", OTHER_TAX_ID);
    await fill(screen, "legalName", "Other Catering SL");
    const way = () =>
      screen.shadowRoot!.querySelector("till-corrective-choice")?.shadowRoot?.textContent ?? "";
    await press(screen, api);
    expect(changeLine(screen)).toBe("");

    await fill(screen, "legalName", "Third Catering SL");

    expect(invoiceMessage(screen)).toBe(t("customer_change.already_moved"));
    expect(changeLine(screen)).toBe("");
    expect(way()).toBe("");
  });

  it("shows a refused detail under its field and counts it at the bottom", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(
      refused("invoice.recipient_invalid", { field: "legalName" }),
    );
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    expect(field(screen, "legalName").error).not.toBe("");
    expect(invoiceMessage(screen)).toBe(invalidFieldsMessage(1));
  });

  it("keeps the box's refusal in the footer when its document country field is hidden", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(
      refused("invoice.recipient_invalid", { field: "identifierCountryCode" }),
    );
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);

    expect(screen.shadowRoot!.querySelector("[name=identifierCountryCode]")).toBeNull();
    expect(invoiceMessage(screen)).toBe(codeMessage("invoice.recipient_invalid"));
    expect(confirmButton(screen).disabled).toBe(false);
  });

  it("clears a refused detail's error and the bottom line once that field is edited", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(
      refused("invoice.recipient_invalid", { field: "legalName" }),
    );
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    expect(invoiceMessage(screen)).toBe(invalidFieldsMessage(1));

    await fill(screen, "legalName", "Acme Events SL");

    expect(field(screen, "legalName").error).toBe("");
    expect(invoiceMessage(screen)).toBe("");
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
    const message = line.shadowRoot!.querySelector("[data-corrective-error]")!;
    const change = line.shadowRoot!.querySelector("[data-corrective-change]")!;
    expect
      .soft(message.getBoundingClientRect().top - change.getBoundingClientRect().bottom)
      .toBe(4);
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
        corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme Catering SL", sent: null },
      });
    const done = vi.fn();
    screen.addEventListener("customer-change-done", done);
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    await vi.waitFor(() => expect(pinDialog(screen)).not.toBeNull());
    expect(api.listApprovers).toHaveBeenCalledWith("sale.rectify", expect.anything());
    expect(pinDialog(screen)!.authorizers).toEqual(approvers);
    expect(pinDialog(screen)!.reason).toBe("Change customer");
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

  it("shows the generic sentence, and no PIN step, when the list of who may approve cannot be read", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(refused("authorization.not_permitted", { status: 403 }));
    api.listApprovers.mockRejectedValue(refused("server.internal", { status: 500 }));
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    await vi.waitFor(() =>
      expect(invoiceMessage(screen)).toBe("Request unsuccessful, please try again."),
    );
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

describe("Change customer with no answer", () => {
  const filed = {
    kind: "details" as const,
    corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme Catering SL", sent: null },
  };

  it("says the box did not answer once a press goes unanswered past the limit, and keeps the screen", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockImplementationOnce(
      (_saleId, _body, options = {}) =>
        new Promise((_resolve, reject) =>
          options.signal?.addEventListener("abort", () => reject(options.signal!.reason)),
        ),
    );
    await fill(screen, "legalName", "Acme Catering SL");
    const timers = vi.spyOn(window, "setTimeout");
    confirmButton(screen).click();
    await vi.waitFor(() => expect(api.changeCustomer).toHaveBeenCalledOnce());
    const limits = timers.mock.calls.filter(([, delay]) => delay === TABLE_REQUEST_LIMIT_MS);
    timers.mockRestore();
    expect(limits).toHaveLength(1);
    expect(invoiceMessage(screen)).toBe("");
    (limits[0]![0] as () => void)();
    await vi.waitFor(() => expect(invoiceMessage(screen)).toBe(t("bill_pay.invoice_unanswered")));
    expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
  });

  for (const lost of [
    new TypeError("Failed to fetch"),
    Object.assign(new Error("server.internal"), { code: "server.internal", status: 500 }),
  ])
    it(`says the box did not answer, not a refusal's words (${lost.message})`, async () => {
      const { screen, api } = await mount();
      api.changeCustomer.mockRejectedValue(lost);
      await fill(screen, "legalName", "Acme Catering SL");
      await press(screen, api);
      expect(invoiceMessage(screen)).toBe(
        "The box did not answer, so the invoice change could not be confirmed.",
      );
    });

  it("finishes with the unanswered press the box filed when an edited press follows it", async () => {
    const { screen, api, change } = await mount();
    api.changeCustomer.mockImplementation((_saleId, body) => {
      if (api.changeCustomer.mock.calls.length === 1)
        return Promise.reject(new TypeError("Failed to fetch"));
      return body.recipient.legalName === "Acme Catering SL"
        ? Promise.resolve(filed)
        : Promise.reject(refused("submission.id_reused"));
    });
    const done: CustomEvent[] = [];
    screen.addEventListener("customer-change-done", (event) => done.push(event as CustomEvent));
    await fill(screen, "legalName", "Acme Catering SL");
    await press(screen, api);
    await fill(screen, "legalName", "Acme Events SL");
    confirmButton(screen).click();
    await vi.waitFor(() => expect(done).toHaveLength(1));
    expect(done[0]!.detail).toBe(filed);
    expect(api.changeCustomer.mock.calls.map(([, body]) => body.recipient.legalName)).toEqual([
      "Acme Catering SL",
      "Acme Events SL",
      "Acme Catering SL",
    ]);
    expect(new Set(api.changeCustomer.mock.calls.map(([, body]) => body.submissionId))).toEqual(
      new Set([change.submissionId]),
    );
  });
});
