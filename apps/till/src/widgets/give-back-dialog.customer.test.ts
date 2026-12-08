import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import type { CorrectiveChoice, GiveBackPreview, GiveBackRequest } from "../api/give-back-types.js";
import { GiveBackSession } from "../state/give-back.js";
import {
  SCOPE,
  fakeGiveBackApi,
  openRefundMethod,
  previewFor,
  refundBackButton,
  refundsOn,
} from "./give-back-dialog.test-helpers.js";
import type { InvoiceRecipient } from "./invoice-details-fields.js";
import "./give-back-dialog.js";
import type { TillGiveBackDialog } from "./give-back-dialog.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
  localStorage.clear();
});

const A4: CorrectiveChoice = {
  default: { medium: "a4", printerId: "office", printerName: "Office" },
  printers: [{ id: "office", name: "Office", kind: "a4" }],
  emailAvailable: false,
  emailNeedsReceiptContact: false,
};
const ACME: InvoiceRecipient = {
  taxId: "B12345674",
  legalName: "Acme SL",
  address: "Calle Mayor 1, 28013 Madrid, Madrid",
  countryCode: "ES",
};
/** A valid tax number other than {@link ACME}'s. */
const OTHER_TAX_ID = "B87654323";

/** Previews answer {@link A4}, and `customerFix` while `fix()` gives one. */
function answering(fix: () => InvoiceRecipient | undefined = () => ACME) {
  const api = fakeGiveBackApi();
  api.previewGiveBack.mockImplementation(
    async (_saleId: string, request: GiveBackRequest): Promise<GiveBackPreview> => {
      const customerFix = fix();
      return {
        ...previewFor(request),
        corrective: A4,
        ...(customerFix === undefined ? {} : { customerFix }),
      };
    },
  );
  return api;
}

const root = (el: TillGiveBackDialog) => el.shadowRoot!;
const text = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const customerRoot = (el: TillGiveBackDialog) =>
  root(el).querySelector("till-corrective-customer")?.shadowRoot ?? null;
const row = (el: TillGiveBackDialog) =>
  customerRoot(el)?.querySelector("[data-corrective-customer]") ?? null;
const sheet = (el: TillGiveBackDialog) =>
  customerRoot(el)?.querySelector("till-corrective-customer-sheet") ?? null;
const inSheet = <T extends Element = HTMLElement>(el: TillGiveBackDialog, selector: string) =>
  sheet(el)!.shadowRoot!.querySelector<T>(selector);
const field = (el: TillGiveBackDialog, name: string) =>
  inSheet<HTMLElementTagNameMap["wt-input"]>(el, `:is(wt-input,wt-address-lookup)[name=${name}]`)!;
const done = (el: TillGiveBackDialog) =>
  inSheet<HTMLElement & { disabled: boolean }>(el, "[data-customer-done]")!;
const asked = (api: ReturnType<typeof fakeGiveBackApi>) =>
  api.giveBack.mock.calls.map(([, body]) => body.request);
const bottom = (el: TillGiveBackDialog) => root(el).querySelector("wt-form-actions")!.error;

async function typeAmount(el: TillGiveBackDialog, value: string) {
  const amount = root(el).querySelector("wt-price-input[name=amount]")!;
  await (amount as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  await userEvent.fill(page.elementLocator(amount.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}

/** Opens the goodwill form for €5.00 with a reason, and waits for Refund to be ready. */
async function mount(api = answering()) {
  const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
    api,
    session: new GiveBackSession(SCOPE, api),
    refunds: refundsOn(api),
    capabilities: ["take-cash", "integrated-card-payment"],
    saleId: "sale-1",
    invoiceNumber: "A/1042",
    namesLocale: "en",
    fullInvoice: true,
  });
  await vi.waitFor(() => expect(root(el).querySelector("[data-loading]")).toBeNull());
  root(el).querySelector<HTMLElement>("[data-choice=goodwill]")!.click();
  await el.updateComplete;
  await typeAmount(el, "5");
  root(el)
    .querySelector("wt-combobox[name=reason]")!
    .dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "complaint" },
        bubbles: true,
        composed: true,
      }),
    );
  await openRefundMethod(el);
  await vi.waitFor(() =>
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!.variant,
    ).toBe("primary"),
  );
  await el.updateComplete;
  return { el, api };
}

/** Goes back to the amount, types `value` and follows Next again. */
async function amountAgain(el: TillGiveBackDialog, value: string) {
  refundBackButton(el).click();
  await el.updateComplete;
  await typeAmount(el, value);
  await openRefundMethod(el);
}
async function openSheet(el: TillGiveBackDialog) {
  customerRoot(el)!.querySelector<HTMLElement>("[data-corrective-customer-change]")!.click();
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  await sheet(el)!.updateComplete;
}
async function fill(el: TillGiveBackDialog, name: string, value: string) {
  const control = field(el, name);
  await control.updateComplete;
  await userEvent.fill(
    page.elementLocator(control.shadowRoot!.querySelector<HTMLInputElement>("input")!),
    value,
  );
  await sheet(el)!.updateComplete;
}
async function press(el: TillGiveBackDialog, api: ReturnType<typeof fakeGiveBackApi>) {
  root(el).querySelector<HTMLElement>("[data-submit]")!.click();
  await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalled());
}

describe("the Customer row of a give-back on a full invoice", () => {
  it("shows the customer's name with Change, which opens the fields filled with them", async () => {
    const { el } = await mount();
    expect(text(row(el))).toBe("Customer: Acme SL");
    await openSheet(el);
    expect(field(el, "taxId").value).toBe("B12345674");
    expect(field(el, "legalName").value).toBe("Acme SL");
    expect(done(el).disabled).toBe(true);
  });

  it("sends the corrected name with the same tax number and address", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    await fill(el, "legalName", "Acme Catering SL");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(text(row(el))).toBe("Customer: Acme Catering SL");
    await press(el, api);
    expect(asked(api)[0]!.customer).toEqual({ ...ACME, legalName: "Acme Catering SL" });
    expect(asked(api)[0]!.customerShown).toEqual(ACME);
  });

  it("gives focus back to Change after Done", async () => {
    const { el } = await mount();
    await openSheet(el);
    await fill(el, "legalName", "Acme Catering SL");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await vi.waitFor(() =>
      expect(customerRoot(el)!.activeElement?.hasAttribute("data-corrective-customer-change")).toBe(
        true,
      ),
    );
  });

  it("sends no customer when the name was corrected and then put back", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    await fill(el, "legalName", "Acme Catering SL");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await openSheet(el);
    await fill(el, "legalName", "Acme SL");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(text(row(el))).toBe("Customer: Acme SL");
    await press(el, api);
    expect(asked(api)[0]).not.toHaveProperty("customer");
  });

  it("sends no customer when the fields were never opened", async () => {
    const { el, api } = await mount();
    await press(el, api);
    expect(asked(api)[0]).not.toHaveProperty("customer");
  });

  it("sends no customer when the fields were opened and cancelled", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    inSheet<HTMLElement>(el, "[data-customer-cancel]")!.click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    expect(asked(api)[0]).not.toHaveProperty("customer");
  });

  it("Enter with Done greyed out does not press Give back", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    expect(done(el).disabled).toBe(true);
    const control = field(el, "legalName");
    await userEvent.click(
      page.elementLocator(control.shadowRoot!.querySelector<HTMLInputElement>("input")!),
    );
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    await sheet(el)?.updateComplete;
    expect(api.giveBack).not.toHaveBeenCalled();
    expect(sheet(el)).not.toBeNull();
  });

  it("shows no Customer row when the preview offers no fix", async () => {
    const { el } = await mount(answering(() => undefined));
    expect(root(el).querySelector("till-corrective-choice")).not.toBeNull();
    expect(row(el)).toBeNull();
  });

  /** Corrects the name to Acme Catering SL, then follows Next with €4.00, which `fix` answers. */
  async function correctedThenNoFix(fix: { now: InvoiceRecipient | undefined }) {
    const mounted = await mount(answering(() => fix.now));
    await openSheet(mounted.el);
    await fill(mounted.el, "legalName", "Acme Catering SL");
    done(mounted.el).click();
    await vi.waitFor(() => expect(sheet(mounted.el)).toBeNull());
    fix.now = undefined;
    await amountAgain(mounted.el, "4");
    await vi.waitFor(() => expect(row(mounted.el)).toBeNull());
    return mounted;
  }

  it("keeps a corrected customer while a later preview offers no fix, and shows it again", async () => {
    const fix: { now: InvoiceRecipient | undefined } = { now: ACME };
    const { el, api } = await correctedThenNoFix(fix);
    fix.now = ACME;
    await amountAgain(el, "5");
    await vi.waitFor(() => expect(text(row(el))).toBe("Customer: Acme Catering SL"));
    await press(el, api);
    expect(asked(api)[0]!.customer).toEqual({ ...ACME, legalName: "Acme Catering SL" });
  });

  it("sends no customer while the preview offers no fix", async () => {
    const { el, api } = await correctedThenNoFix({ now: ACME });
    await press(el, api);
    expect(asked(api)[0]).not.toHaveProperty("customer");
  });

  it("drops a corrected customer once a later preview offers another fix", async () => {
    const fix: { now: InvoiceRecipient | undefined } = { now: ACME };
    const { el, api } = await correctedThenNoFix(fix);
    const moved = { ...ACME, address: "Calle Real 2, 28013 Madrid, Madrid" };
    fix.now = moved;
    await amountAgain(el, "5");
    await vi.waitFor(() => expect(text(row(el))).toBe("Customer: Acme SL"));
    await openSheet(el);
    expect(field(el, "address").value).toBe("Calle Real 2");
    inSheet<HTMLElement>(el, "[data-customer-cancel]")!.click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    expect(asked(api)[0]).not.toHaveProperty("customer");
  });

  it("names each Change with the line it changes", async () => {
    const { el } = await mount();
    const label = (host: Element | null | undefined, selector: string) =>
      host!
        .shadowRoot!.querySelector(selector)!
        .shadowRoot!.querySelector("button")!
        .getAttribute("aria-label");
    expect(
      label(root(el).querySelector("till-corrective-choice"), "[data-corrective-change]"),
    ).toBe("Change · Corrective invoice: printed on A4 · Office");
    expect(
      label(
        root(el).querySelector("till-corrective-customer"),
        "[data-corrective-customer-change]",
      ),
    ).toBe("Change · Customer: Acme SL");
  });

  it("refuses another tax number on its field and keeps the fields open", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    await fill(el, "taxId", OTHER_TAX_ID);
    done(el).click();
    await vi.waitFor(() =>
      expect(field(el, "taxId").error).toBe("This is a different customer from the invoice's."),
    );
    expect(sheet(el)).not.toBeNull();
    expect(text(row(el))).toBe("Customer: Acme SL");
    inSheet<HTMLElement>(el, "[data-customer-cancel]")!.click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    expect(asked(api)[0]).not.toHaveProperty("customer");
  });

  it.each([
    ["sale.customer_different", "This is a different customer from the invoice's."],
    ["give_back.customer_not_correctable", "This refund cannot correct the customer's details."],
    [
      "sale.customer_fix_after_difference",
      "An earlier refund's corrective invoice lists only the money taken off, so this invoice's customer details cannot be corrected.",
    ],
    [
      "give_back.customer_changed",
      "This invoice's customer details changed since they were checked. Nothing has been refunded.",
    ],
  ])("shows the box's refusal %s of a press with a corrected customer", async (code, words) => {
    const api = answering();
    api.giveBack.mockRejectedValueOnce({ code, status: 409 });
    const { el } = await mount(api);
    await openSheet(el);
    await fill(el, "legalName", "Acme Catering SL");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    await vi.waitFor(() => expect(bottom(el)).toContain(words));
  });
});
