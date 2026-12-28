import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget, resetPage } from "./test-helpers.js";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { invalidFieldsMessage, setLocale } from "../i18n/t.js";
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
  "The customer gets an updated invoice with these details. The amounts stay the same.";
const otherLine =
  "Another customer: this cancels the invoice to Acme SL and issues a new invoice to this customer.";

const wayLine = (screen: TillCustomerChangeScreen) =>
  screen
    .shadowRoot!.querySelector("till-corrective-choice")
    ?.shadowRoot!.querySelector("[data-corrective-way]")
    ?.textContent?.trim();

async function mount(view = changeView()) {
  const props = screenProps(view);
  const { el } = await mountWidget<TillCustomerChangeScreen>("till-customer-change-screen", props);
  return { screen: el, ...props };
}

const LIMITED = { signal: expect.any(AbortSignal) };

describe("Change customer screen", () => {
  it("opens filled with the latest customer, under Change customer with Back to the invoice", async () => {
    const { screen } = await mount();
    expect(field(screen, "taxId").value).toBe("B12345674");
    expect(field(screen, "legalName").value).toBe("Acme SL");
    const bar = screen.shadowRoot!.querySelector("wt-top-bar")!;
    expect(bar.heading).toBe("Change customer");
    expect(bar.backLabel).toBe("F/7");
  });

  it("keeps the printer's name with the dot before it when the way's line wraps", async () => {
    const { screen } = await mount(
      changeView({
        delivery: {
          default: { medium: "a4", printerId: "office", printerName: "Office" },
          printers: [{ id: "office", name: "Office", kind: "a4" }],
          emailAvailable: false,
          emailNeedsReceiptContact: false,
        },
      }),
    );
    expect(wayLine(screen)).toBe("Invoice correction: printed on A4 · Office");
    const way = screen
      .shadowRoot!.querySelector("till-corrective-choice")!
      .shadowRoot!.querySelector("[data-corrective-way]")!;
    const kept = [...way.querySelectorAll("*")].find((part) => part.textContent === "· Office");
    expect(kept).toBeDefined();
    expect(getComputedStyle(kept!).display).toBe("inline-block");
  });

  it("opens with the caret at the end of the tax number, nothing selected", async () => {
    const { screen } = await mount();
    const input = field(screen, "taxId").shadowRoot!.querySelector("input")!;
    await vi.waitFor(() => expect(field(screen, "taxId").shadowRoot!.activeElement).toBe(input));
    expect([input.selectionStart, input.selectionEnd]).toEqual([
      ACME.taxId.length,
      ACME.taxId.length,
    ]);
  });

  it("centres its column and keeps the foot's button to it on a wide display", async () => {
    await page.viewport(1280, 800);
    try {
      const { screen } = await mount();
      const dialog = screen
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!
        .getBoundingClientRect();
      const fields = screen
        .shadowRoot!.querySelector("wt-invoice-recipient-fields")!
        .getBoundingClientRect();
      const button = confirmButton(screen).getBoundingClientRect();
      expect(dialog.width).toBe(1280);
      expect(fields.width).toBeLessThan(1000);
      expect(Math.abs(fields.left - dialog.left - (dialog.right - fields.right))).toBeLessThan(1);
      expect([button.left, button.width]).toEqual([fields.left, fields.width]);
    } finally {
      await resetPage();
    }
  });

  it("switches the line and the button with the tax number as typed", async () => {
    const { screen } = await mount();
    expect(changeLine(screen)).toBe(sameLine);
    expect(confirmButton(screen).textContent!.trim()).toBe("Issue updated invoice");
    await fill(screen, "taxId", OTHER_TAX_ID);
    expect(changeLine(screen)).toBe(otherLine);
    expect(confirmButton(screen).textContent!.trim()).toBe("Issue new invoice");
    await fill(screen, "taxId", "b12345674");
    expect(changeLine(screen)).toBe(sameLine);
    expect(confirmButton(screen).textContent!.trim()).toBe("Issue updated invoice");
  });

  it("on a reopened bill opens with who waits, and says neither that anything is issued", async () => {
    const waiting = { customer: { ...ACME, taxId: OTHER_TAX_ID, legalName: "Harbour Foods" } };
    const { screen } = await mount(changeView({ reopened: true, waiting }));
    expect(field(screen, "legalName").value).toBe("Harbour Foods");
    expect(confirmButton(screen).textContent!.trim()).toBe("Change customer");
    await fill(screen, "taxId", ACME.taxId);
    expect(confirmButton(screen).textContent!.trim()).toBe("Change customer");
    expect(changeLine(screen)).toBe("");
  });

  it("keeps the button quiet and disabled until a field changes", async () => {
    const { screen, api } = await mount();
    expect(confirmButton(screen).disabled).toBe(true);
    expect(confirmButton(screen).variant).not.toBe("primary");
    await fill(screen, "legalName", "Acme Catering SL");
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
    expect(invoiceMessage(screen)).toBe(invalidFieldsMessage(1));
    expect(api.changeCustomer).not.toHaveBeenCalled();
  });

  it("marks the issuing country and document number together on the first invalid passport submission", async () => {
    const { screen } = await mount();
    const type = screen.shadowRoot!.querySelector("[name=identifierType]")!;
    type.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "passport" },
        bubbles: true,
        composed: true,
      }),
    );
    await screen.updateComplete;
    await fill(screen, "taxId", "");
    confirmButton(screen).click();
    await screen.updateComplete;

    const country = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=identifierCountryCode]",
    )!;
    expect.soft(country.error).toBe(EMPTY_REQUIRED);
    expect.soft(field(screen, "taxId").error).toBe(EMPTY_REQUIRED);
    expect(invoiceMessage(screen)).toBe(invalidFieldsMessage(2));

    await fill(screen, "taxId", "X1");
    expect(country.error).toBe(EMPTY_REQUIRED);
    expect(invoiceMessage(screen)).toBe(invalidFieldsMessage(1));
  });

  it("sends the body the box expects and closes once it answers", async () => {
    const { screen, api, change } = await mount();
    const outcome = {
      kind: "details" as const,
      corrective: { saleId: "sale-r1", number: "R/1", customer: "x", sent: null },
    };
    api.changeCustomer.mockResolvedValue(outcome);
    const done: CustomEvent[] = [];
    screen.addEventListener("customer-change-done", (event) => done.push(event as CustomEvent));
    await fill(screen, "legalName", "Acme Catering SL");
    confirmButton(screen).click();
    await vi.waitFor(() => expect(done).toHaveLength(1));
    expect(api.changeCustomer).toHaveBeenCalledExactlyOnceWith(
      "sale-1",
      {
        submissionId: change.submissionId,
        recipient: {
          taxId: "B12345674",
          legalName: "Acme Catering SL",
          address: "Calle Mayor 1, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
      LIMITED,
    );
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
      kind: "details",
      corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme Catering SL", sent: null },
    });
    expect(screen.shadowRoot!.querySelector("till-corrective-choice")).not.toBeNull();
    await fill(screen, "legalName", "Acme Catering SL");
    confirmButton(screen).click();
    await vi.waitFor(() => expect(api.changeCustomer).toHaveBeenCalledOnce());
    expect(api.changeCustomer).toHaveBeenCalledWith(
      "sale-1",
      {
        submissionId: change.submissionId,
        recipient: { ...ACME, legalName: "Acme Catering SL" },
        correctiveDelivery: { medium: "print", printerId: "pp-1", byDefault: true },
      },
      LIMITED,
    );
  });

  it("names the new invoice's way on a move, never the old customer's address, and sends a kept one as none", async () => {
    const printers = [{ id: "rp-1", name: "Bar", kind: "receipt" as const }];
    const { screen, api, change } = await mount(
      changeView({
        delivery: {
          default: { medium: "email", recipient: "accounts@acme.test" },
          printers,
          emailAvailable: true,
          emailNeedsReceiptContact: false,
        },
        moveDelivery: {
          default: { medium: "receipt", printerId: "rp-1", printerName: "Bar" },
          printers,
          emailAvailable: true,
          emailNeedsReceiptContact: false,
        },
      }),
    );
    expect(wayLine(screen)).toBe("Invoice correction: emailed to accounts@acme.test");
    await fill(screen, "taxId", OTHER_TAX_ID);
    expect(wayLine(screen)).toBe("New invoice: printed on the receipt printer · Bar");
    await fill(screen, "legalName", "Other SL");
    api.changeCustomer.mockResolvedValue({
      kind: "reissued",
      corrective: { saleId: "sale-r1", number: "R/1", customer: "Acme SL", sent: null },
      invoice: { saleId: "sale-8", number: "F/8", customer: "Other SL", sent: null },
    });
    confirmButton(screen).click();
    await vi.waitFor(() => expect(api.changeCustomer).toHaveBeenCalledOnce());
    expect(api.changeCustomer).toHaveBeenCalledWith(
      "sale-1",
      {
        submissionId: change.submissionId,
        recipient: { ...ACME, taxId: OTHER_TAX_ID, legalName: "Other SL" },
      },
      LIMITED,
    );
  });

  describe("once staff open the way again and pick email", () => {
    const printers = [{ id: "rp-1", name: "Bar", kind: "receipt" as const }];
    const ways = { printers, emailAvailable: true, emailNeedsReceiptContact: false };
    const choice = (screen: TillCustomerChangeScreen) =>
      screen.shadowRoot!.querySelector("till-corrective-choice")!.shadowRoot!;
    const address = (screen: TillCustomerChangeScreen) =>
      choice(screen)
        .querySelector("till-corrective-sheet")!
        .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]");
    async function pickWay(screen: TillCustomerChangeScreen, way: string, typed?: string) {
      choice(screen).querySelector<HTMLElement>("[data-corrective-change]")!.click();
      await vi.waitFor(() =>
        expect(choice(screen).querySelector("till-corrective-sheet")).not.toBeNull(),
      );
      const sheet = choice(screen).querySelector("till-corrective-sheet")!;
      await sheet.updateComplete;
      await chooseOption(sheet.shadowRoot!.querySelector("wt-combobox")!, way);
      await sheet.updateComplete;
      if (typed !== undefined) {
        const input = address(screen)!.shadowRoot!.querySelector("input")!;
        await userEvent.fill(page.elementLocator(input), typed);
        await sheet.updateComplete;
      }
      sheet.shadowRoot!.querySelector<HTMLElement>("[data-corrective-done]")!.click();
      await vi.waitFor(() =>
        expect(choice(screen).querySelector("till-corrective-sheet")).toBeNull(),
      );
    }
    const open = () =>
      mount(
        changeView({
          delivery: { ...ways, default: { medium: "email", recipient: "accounts@acme.test" } },
          moveDelivery: {
            ...ways,
            default: { medium: "receipt", printerId: "rp-1", printerName: "Bar" },
          },
        }),
      );
    async function sentFor(taxId: string, { screen, api }: Awaited<ReturnType<typeof open>>) {
      await fill(screen, "taxId", taxId);
      await fill(screen, "legalName", "New name SL");
      api.changeCustomer.mockResolvedValue({ kind: "waiting" });
      confirmButton(screen).click();
      await vi.waitFor(() => expect(api.changeCustomer).toHaveBeenCalledOnce());
      return api.changeCustomer.mock.calls[0]![1].correctiveDelivery;
    }

    it("drops the old customer's address, filled in by the form, for another customer", async () => {
      const opened = await open();
      await pickWay(opened.screen, "print:rp-1");
      await pickWay(opened.screen, "email");
      expect(wayLine(opened.screen)).toBe("Invoice correction: emailed to accounts@acme.test");
      expect(await sentFor(OTHER_TAX_ID, opened)).toBeUndefined();
      expect(wayLine(opened.screen)).toBe("New invoice: printed on the receipt printer · Bar");
    });

    it("does not fill in the old customer's address once another customer is typed", async () => {
      const { screen } = await open();
      await pickWay(screen, "print:rp-1");
      await pickWay(screen, "email");
      await fill(screen, "taxId", OTHER_TAX_ID);
      choice(screen).querySelector<HTMLElement>("[data-corrective-change]")!.click();
      await vi.waitFor(() =>
        expect(choice(screen).querySelector("till-corrective-sheet")).not.toBeNull(),
      );
      const sheet = choice(screen).querySelector("till-corrective-sheet")!;
      await sheet.updateComplete;
      await chooseOption(sheet.shadowRoot!.querySelector("wt-combobox")!, "email");
      await sheet.updateComplete;
      expect(address(screen)!.value).toBe("");
    });

    it("keeps an address staff typed, also the old customer's own", async () => {
      for (const typed of ["guest@example.test", "accounts@acme.test"]) {
        const opened = await open();
        await pickWay(opened.screen, "print:rp-1");
        await pickWay(opened.screen, "email", typed);
        await pickWay(opened.screen, "print:rp-1");
        await pickWay(opened.screen, "email");
        expect(await sentFor(OTHER_TAX_ID, opened)).toEqual({ medium: "email", recipient: typed });
        cleanupWidgets();
      }
    });

    it("keeps the filled-in address for the same customer", async () => {
      const opened = await open();
      await pickWay(opened.screen, "print:rp-1");
      await pickWay(opened.screen, "email");
      expect(await sentFor(ACME.taxId, opened)).toMatchObject({ recipient: "accounts@acme.test" });
    });
  });

  it("shows a move when the box says a press keeping the customer moves the invoice", async () => {
    const { screen } = await mount(changeView({ alwaysMoves: true }));
    await fill(screen, "legalName", "Acme Catering SL");
    expect(changeLine(screen)).toBe(
      "This cancels the invoice to Acme SL and issues a new invoice with these details.",
    );
    expect(confirmButton(screen).textContent!.trim()).toBe("Issue new invoice");
    expect(wayLine(screen)).toBe("New invoice: not sent; available in Bills");
  });

  it("is not disabled by a refused press", async () => {
    const { screen, api } = await mount();
    api.changeCustomer.mockRejectedValue(
      Object.assign(new Error("refused"), { code: "customer_change.failed", status: 500 }),
    );
    await fill(screen, "legalName", "Acme Catering SL");
    confirmButton(screen).click();
    await vi.waitFor(() => expect(api.changeCustomer).toHaveBeenCalledOnce());
    await screen.updateComplete;
    expect(confirmButton(screen).disabled).toBe(false);
    expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
  });
});
