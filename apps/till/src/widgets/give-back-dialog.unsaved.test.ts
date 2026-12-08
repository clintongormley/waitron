import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import {
  PORTION_LINES,
  SCOPE,
  UNDER_WAY,
  VIEW,
  fakeGiveBackApi,
  openRefundMethod,
  refundBackButton,
  previewFor,
} from "./give-back-dialog.test-helpers.js";
import type { CorrectiveChoice } from "../api/give-back-types.js";
import { GiveBackSession } from "../state/give-back.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import "./give-back-dialog.js";
import type { TillGiveBackDialog } from "./give-back-dialog.js";
import type { InvoiceRecipient } from "./invoice-details-fields.js";

class GiveBackLeaveApp extends LitElement {
  /** What the next app's window reads. */
  static view = VIEW;
  /** What the next app's window opens filled in with. */
  static fill: { cancellationIds: string[]; reasonId: string } | null = null;
  readonly fill = GiveBackLeaveApp.fill;
  readonly leave = new LeaveController(this);
  /** Where the next app's previews say a corrective full invoice goes; none when undefined. */
  static corrective: CorrectiveChoice | undefined = undefined;
  /** The customer fix the next app's previews offer beside the corrective; none when undefined. */
  static customerFix: InvoiceRecipient | undefined = undefined;
  readonly api = fakeGiveBackApi(GiveBackLeaveApp.view);
  constructor() {
    super();
    const { corrective, customerFix } = GiveBackLeaveApp;
    if (corrective !== undefined)
      this.api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
        ...previewFor(request),
        corrective,
        ...(customerFix === undefined ? {} : { customerFix }),
      }));
  }
  readonly session = new GiveBackSession(SCOPE, this.api);
  readonly corrections = new InvoiceCorrectionSession(SCOPE, this.api);
  closes = 0;
  override render() {
    return html`<till-give-back-dialog
        .api=${this.api}
        .session=${this.session}
        .corrections=${this.corrections}
        .capabilities=${["take-cash"]}
        .saleId=${"s1"}
        .invoiceNumber=${"A/1042"}
        .namesLocale=${"en"}
        .fill=${this.fill}
        @give-back-close=${() => this.closes++}
      ></till-give-back-dialog
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("give-back-leave-test-app", GiveBackLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  localStorage.clear();
  GiveBackLeaveApp.view = VIEW;
  GiveBackLeaveApp.fill = null;
  GiveBackLeaveApp.corrective = undefined;
  GiveBackLeaveApp.customerFix = undefined;
});

async function mount() {
  const { el: app } = await mountWidget<GiveBackLeaveApp>("give-back-leave-test-app", {});
  const form = app.shadowRoot!.querySelector("till-give-back-dialog")!;
  await vi.waitFor(() => expect(form.shadowRoot!.querySelector("[data-loading]")).toBeNull());
  await form.updateComplete;
  return { app, form };
}
async function choose(form: TillGiveBackDialog, purpose: string) {
  form.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${purpose}]`)!.click();
  await form.updateComplete;
}
const amount = (form: TillGiveBackDialog) =>
  form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    "wt-price-input[name=amount]",
  )!;
async function type(form: TillGiveBackDialog, value: string) {
  const field = amount(form);
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await form.updateComplete;
}
async function question(app: GiveBackLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}
const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
function unload() {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

it("Escape with a typed amount asks first, keeps it on Keep and gives nothing back on Discard", async () => {
  const { app, form } = await mount();
  await choose(form, "goodwill");
  await type(form, "12.50");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  expect(app.closes).toBe(0);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(amount(form).value).toBe("12.50");
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  const closed = new Promise<void>((resolve) =>
    form.addEventListener("give-back-close", () => resolve(), { once: true }),
  );
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await closed;
  expect(app.closes).toBe(1);
  expect(app.api.giveBack).not.toHaveBeenCalled();
  expect(unload()).toBe(false);
});

it("a choice made with nothing typed closes without asking", async () => {
  const { app, form } = await mount();
  await choose(form, "extra");
  expect(unload()).toBe(false);
  const closed = new Promise<void>((resolve) =>
    form.addEventListener("give-back-close", () => resolve(), { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  expect((await question(app)).open).toBe(false);
});

it("keeps a partial count, another selection and an edited amount when staff keep their draft", async () => {
  GiveBackLeaveApp.view = { ...VIEW, lines: PORTION_LINES };
  const { app, form } = await mount();
  await choose(form, "dishes");
  const row = form.shadowRoot!.querySelector('wt-dish-pick-row[data-line="croquetas"]')!;
  row.shadowRoot!.querySelector("input")!.click();
  await form.updateComplete;
  const stepper = row.querySelector("wt-stepper");
  expect(stepper).not.toBeNull();
  await userEvent.click(page.elementLocator(stepper!.shadowRoot!.querySelector("button")!));
  const other = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(
    'wt-dish-pick-row[data-line="paella"]',
  )!;
  await userEvent.click(page.elementLocator(other.shadowRoot!.querySelector("input")!));
  await type(form, "5");
  await userEvent.keyboard("{Escape}");
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(app.closes).toBe(0);
  expect(row.querySelector("wt-stepper")!.value).toBe(2);
  expect(other.checked).toBe(true);
  expect(amount(form).value).toBe("5");
});

it("a ticked dish asks first", async () => {
  const { app, form } = await mount();
  await choose(form, "dishes");
  form
    .shadowRoot!.querySelector('wt-dish-pick-row[data-line="croquetas"]')!
    .shadowRoot!.querySelector("input")!
    .click();
  await form.updateComplete;
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  expect(app.closes).toBe(0);
});

it("a dish ticked and unticked again, with nothing typed, closes without asking", async () => {
  const { app, form } = await mount();
  await choose(form, "dishes");
  const toggle = async () => {
    form
      .shadowRoot!.querySelector('wt-dish-pick-row[data-line="croquetas"]')!
      .shadowRoot!.querySelector("input")!
      .click();
    await form.updateComplete;
  };
  await toggle();
  expect(unload()).toBe(true);
  await toggle();
  expect(unload()).toBe(false);
  const closed = new Promise<void>((resolve) =>
    form.addEventListener("give-back-close", () => resolve(), { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  expect((await question(app)).open).toBe(false);
});

it("the choice's Back closes at once", async () => {
  const { app, form } = await mount();
  const closed = new Promise<void>((resolve) =>
    form.addEventListener("give-back-close", () => resolve(), { once: true }),
  );
  refundBackButton(form).click();
  await closed;
  expect(app.closes).toBe(1);
});

it("Back with a ticked dish asks first, keeps it on Keep and goes back on Discard", async () => {
  const { app, form } = await mount();
  await choose(form, "dishes");
  form
    .shadowRoot!.querySelector('wt-dish-pick-row[data-line="croquetas"]')!
    .shadowRoot!.querySelector("input")!
    .click();
  await form.updateComplete;
  refundBackButton(form).click();
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(amount(form).value).toBe("8.00");
  refundBackButton(form).click();
  expect((await question(app)).open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect
    .poll(() => form.shadowRoot!.querySelector("wt-choice-tile[data-choice=dishes]"))
    .not.toBeNull();
  expect(app.closes).toBe(0);
  expect(unload()).toBe(false);
});

it("Done after the money went back closes without asking", async () => {
  const { app, form } = await mount();
  await choose(form, "goodwill");
  await type(form, "5");
  form.shadowRoot!.querySelector("wt-combobox[name=reason]")!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "complaint" },
      bubbles: true,
      composed: true,
    }),
  );
  await openRefundMethod(form);
  await vi.waitFor(() =>
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!.variant,
    ).toBe("primary"),
  );
  form.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
  await vi.waitFor(() => expect(form.shadowRoot!.querySelector("[data-outcome]")).not.toBeNull());
  expect(unload()).toBe(false);
  form.shadowRoot!.querySelector<HTMLElement>("[data-close]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
});

it("closing the under-way view closes the window at once and ends nothing", async () => {
  GiveBackLeaveApp.view = { ...VIEW, underWay: UNDER_WAY };
  const { app, form } = await mount();
  const view = form.shadowRoot!.querySelector("till-give-back-under-way")!;
  await vi.waitFor(() => expect(view.shadowRoot!.querySelector("[data-close]")).not.toBeNull());

  view.shadowRoot!.querySelector<HTMLElement>("[data-close]")!.click();
  await vi.waitFor(() => expect(app.closes).toBe(1));
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
  expect(app.api.closeInvoiceCorrection).not.toHaveBeenCalled();
  expect(app.api.fileInvoiceCorrection).not.toHaveBeenCalled();
});

it("a window filled in after a cancel closes without asking, and asks once a dish is unticked", async () => {
  GiveBackLeaveApp.fill = { cancellationIds: ["cancel-1"], reasonId: "complaint" };
  const { app, form } = await mount();
  await vi.waitFor(() =>
    expect(form.shadowRoot!.querySelector("wt-price-input[name=amount]")).not.toBeNull(),
  );
  expect(unload()).toBe(false);
  form
    .shadowRoot!.querySelector('wt-dish-pick-row[data-line="paella"]')!
    .shadowRoot!.querySelector("input")!
    .click();
  await form.updateComplete;
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  expect(app.closes).toBe(0);
});

describe("the corrective invoice's way, in a window filled in after a cancel", () => {
  const choice = (form: TillGiveBackDialog) =>
    form.shadowRoot!.querySelector("till-corrective-choice")!;
  async function chooseWay(form: TillGiveBackDialog, value: string) {
    await openRefundMethod(form);
    await vi.waitFor(() =>
      expect(choice(form)?.shadowRoot?.querySelector("[data-corrective-change]")).toBeTruthy(),
    );
    choice(form).shadowRoot!.querySelector<HTMLElement>("[data-corrective-change]")!.click();
    await vi.waitFor(() =>
      expect(choice(form).shadowRoot!.querySelector("till-corrective-sheet")).not.toBeNull(),
    );
    const sheet = choice(form).shadowRoot!.querySelector("till-corrective-sheet")!;
    await sheet.updateComplete;
    sheet
      .shadowRoot!.querySelector("wt-combobox[name=delivery]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    await sheet.updateComplete;
    sheet.shadowRoot!.querySelector<HTMLElement>("[data-corrective-done]")!.click();
    await vi.waitFor(() =>
      expect(choice(form).shadowRoot!.querySelector("till-corrective-sheet")).toBeNull(),
    );
    await form.updateComplete;
  }
  beforeEach(() => {
    GiveBackLeaveApp.fill = { cancellationIds: ["cancel-1"], reasonId: "complaint" };
    GiveBackLeaveApp.corrective = {
      default: { medium: "a4", printerId: "office", printerName: "Office" },
      printers: [
        { id: "office", name: "Office", kind: "a4" },
        { id: "bar", name: "Bar", kind: "receipt" },
      ],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
  });

  it("asks first once only the way was changed", async () => {
    const { app, form } = await mount();
    await chooseWay(form, "print:bar");
    expect(unload()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect((await question(app)).open).toBe(true);
    expect(app.closes).toBe(0);
  });

  async function sheetWithAddress(form: TillGiveBackDialog) {
    await openRefundMethod(form);
    await vi.waitFor(() =>
      expect(choice(form)?.shadowRoot?.querySelector("[data-corrective-change]")).toBeTruthy(),
    );
    choice(form).shadowRoot!.querySelector<HTMLElement>("[data-corrective-change]")!.click();
    await vi.waitFor(() =>
      expect(choice(form).shadowRoot!.querySelector("till-corrective-sheet")).not.toBeNull(),
    );
    const sheet = choice(form).shadowRoot!.querySelector("till-corrective-sheet")!;
    await sheet.updateComplete;
    sheet
      .shadowRoot!.querySelector("wt-combobox[name=delivery]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "email" }, bubbles: true, composed: true }),
      );
    await sheet.updateComplete;
    const field =
      sheet.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]")!;
    await field.updateComplete;
    await userEvent.fill(
      page.elementLocator(field.shadowRoot!.querySelector("input")!),
      "luis@example.com",
    );
    await sheet.updateComplete;
    return sheet;
  }

  it("Escape in the sheet with an address typed asks first, and Keep keeps the address", async () => {
    GiveBackLeaveApp.corrective = { ...GiveBackLeaveApp.corrective!, emailAvailable: true };
    const { app, form } = await mount();
    const sheet = await sheetWithAddress(form);
    await userEvent.keyboard("{Escape}");
    const asked = await question(app);
    expect(asked.open).toBe(true);
    expect(choice(form).shadowRoot!.querySelector("till-corrective-sheet")).toBe(sheet);
    asked.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await vi.waitFor(() => expect(asked.open).toBe(false));
    expect(choice(form).shadowRoot!.querySelector("till-corrective-sheet")).toBe(sheet);
    expect(
      sheet.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]")!
        .value,
    ).toBe("luis@example.com");
    expect(app.closes).toBe(0);
  });

  it("the sheet taken out and put back keeps the typed address, and Escape still asks first", async () => {
    GiveBackLeaveApp.corrective = { ...GiveBackLeaveApp.corrective!, emailAvailable: true };
    const { app, form } = await mount();
    const sheet = await sheetWithAddress(form);
    const parent = sheet.parentNode!;
    const next = sheet.nextSibling;
    sheet.remove();
    expect(unload()).toBe(false);
    parent.insertBefore(sheet, next);
    await sheet.updateComplete;
    expect(unload()).toBe(true);
    expect(
      sheet.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]")!
        .value,
    ).toBe("luis@example.com");
    await userEvent.keyboard("{Escape}");
    expect((await question(app)).open).toBe(true);
  });

  it("Cancel in the sheet with an address typed closes only the sheet, as Cancel does elsewhere", async () => {
    GiveBackLeaveApp.corrective = { ...GiveBackLeaveApp.corrective!, emailAvailable: true };
    const { app, form } = await mount();
    const sheet = await sheetWithAddress(form);
    sheet.shadowRoot!.querySelector<HTMLElement>("[data-corrective-cancel]")!.click();
    await vi.waitFor(() =>
      expect(choice(form).shadowRoot!.querySelector("till-corrective-sheet")).toBeNull(),
    );
    expect((await question(app)).open).toBe(false);
    expect(text(choice(form).shadowRoot!.querySelector("[data-corrective-way]"))).toBe(
      "Corrective invoice: printed on A4 · Office",
    );
    expect(app.closes).toBe(0);
    expect(form.shadowRoot!.querySelector("wt-button[data-submit]")).not.toBeNull();
  });

  it("closes without asking once the way is changed back", async () => {
    const { app, form } = await mount();
    await chooseWay(form, "print:bar");
    await chooseWay(form, "print:office");
    expect(unload()).toBe(false);
    const closed = new Promise<void>((resolve) =>
      form.addEventListener("give-back-close", () => resolve(), { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    expect((await question(app)).open).toBe(false);
  });
});

describe("the Customer line, in a window filled in after a cancel", () => {
  const customer = (form: TillGiveBackDialog) =>
    form.shadowRoot!.querySelector("till-corrective-customer")!;
  const sheetOf = (form: TillGiveBackDialog) =>
    customer(form).shadowRoot!.querySelector("till-corrective-customer-sheet");
  const nameIn = (sheet: Element) =>
    sheet.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=legalName]")!;
  /** Opens the Customer sheet and types `name` as the customer's name. */
  async function sheetWithName(form: TillGiveBackDialog, name: string) {
    await openRefundMethod(form);
    await vi.waitFor(() =>
      expect(
        customer(form)?.shadowRoot?.querySelector("[data-corrective-customer-change]"),
      ).toBeTruthy(),
    );
    customer(form)
      .shadowRoot!.querySelector<HTMLElement>("[data-corrective-customer-change]")!
      .click();
    await vi.waitFor(() => expect(sheetOf(form)).not.toBeNull());
    const sheet = sheetOf(form)!;
    await sheet.updateComplete;
    const field = nameIn(sheet);
    await field.updateComplete;
    await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), name);
    await sheet.updateComplete;
    return sheet;
  }
  beforeEach(() => {
    GiveBackLeaveApp.fill = { cancellationIds: ["cancel-1"], reasonId: "complaint" };
    GiveBackLeaveApp.corrective = {
      default: { medium: "a4", printerId: "office", printerName: "Office" },
      printers: [{ id: "office", name: "Office", kind: "a4" }],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    };
    GiveBackLeaveApp.customerFix = {
      taxId: "B12345674",
      legalName: "Acme SL",
      address: "Calle Mayor 1, 28013 Madrid, Madrid",
      countryCode: "ES",
    };
  });

  it("asks first once only the customer was corrected", async () => {
    const { app, form } = await mount();
    const sheet = await sheetWithName(form, "Acme Catering SL");
    sheet.shadowRoot!.querySelector<HTMLElement>("[data-customer-done]")!.click();
    await vi.waitFor(() => expect(sheetOf(form)).toBeNull());
    await form.updateComplete;
    expect(unload()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect((await question(app)).open).toBe(true);
    expect(app.closes).toBe(0);
  });

  it("Escape in the sheet with a name typed asks first, and Keep keeps the name", async () => {
    const { app, form } = await mount();
    const sheet = await sheetWithName(form, "Acme Catering SL");
    await userEvent.keyboard("{Escape}");
    const asked = await question(app);
    expect(asked.open).toBe(true);
    expect(sheetOf(form)).toBe(sheet);
    asked.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await vi.waitFor(() => expect(asked.open).toBe(false));
    expect(sheetOf(form)).toBe(sheet);
    expect(nameIn(sheet).value).toBe("Acme Catering SL");
    expect(app.closes).toBe(0);
  });

  it("Escape in the sheet with a name typed and Discard closes only the sheet", async () => {
    const { app, form } = await mount();
    await sheetWithName(form, "Acme Catering SL");
    await userEvent.keyboard("{Escape}");
    const asked = await question(app);
    expect(asked.open).toBe(true);
    asked.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await vi.waitFor(() => expect(sheetOf(form)).toBeNull());
    expect(text(customer(form).shadowRoot!.querySelector("[data-corrective-customer]"))).toBe(
      "Customer: Acme SL",
    );
    expect(app.closes).toBe(0);
  });
});

it("Escape and Cancel cannot close the window while Give back is sending, and the outcome then shows", async () => {
  const { app, form } = await mount();
  let release!: () => void;
  const answer = app.api.giveBack.getMockImplementation()!;
  app.api.giveBack.mockImplementationOnce(
    (...args) => new Promise((resolve) => (release = () => resolve(answer(...args)))),
  );
  await choose(form, "goodwill");
  await type(form, "5");
  form.shadowRoot!.querySelector("wt-combobox[name=reason]")!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "complaint" },
      bubbles: true,
      composed: true,
    }),
  );
  await openRefundMethod(form);
  await vi.waitFor(() =>
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!.variant,
    ).toBe("primary"),
  );
  form.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
  await vi.waitFor(() => expect(app.api.giveBack).toHaveBeenCalledOnce());

  const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
  expect(await dialog.requestClose("escape")).toBe(false);
  expect(await dialog.requestClose("cancel")).toBe(false);
  await userEvent.keyboard("{Escape}");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
  expect(app.closes).toBe(0);

  release();
  await vi.waitFor(() => expect(form.shadowRoot!.querySelector("[data-outcome]")).not.toBeNull());
  expect(await dialog.requestClose("escape")).toBe(true);
  await expect.poll(() => app.closes).toBe(1);
});

it("Escape cannot close the window while Money back under way gives cash back, and the cash to hand over then shows", async () => {
  GiveBackLeaveApp.view = { ...VIEW, underWay: UNDER_WAY };
  const { app, form } = await mount();
  let release!: () => void;
  app.api.giveInvoiceCorrectionCash.mockImplementationOnce(
    async () =>
      new Promise((resolve) => {
        release = () =>
          resolve({
            correction: { ...UNDER_WAY, state: "open", moneyBack: "6.00", left: "0.00" },
            refunds: [],
            replayed: false,
          });
      }),
  );
  const view = form.shadowRoot!.querySelector("till-give-back-under-way")!;
  await vi.waitFor(() =>
    expect(view.shadowRoot!.querySelector("[data-choice=cash]")).not.toBeNull(),
  );
  view.shadowRoot!.querySelector<HTMLElement>("[data-choice=cash]")!.click();
  await vi.waitFor(() => expect(app.api.giveInvoiceCorrectionCash).toHaveBeenCalledOnce());

  const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
  expect(await dialog.requestClose("escape")).toBe(false);
  expect(await dialog.requestClose("backdrop")).toBe(false);
  await userEvent.keyboard("{Escape}");
  expect(app.closes).toBe(0);

  release();
  await vi.waitFor(() =>
    expect(view.shadowRoot!.querySelector("[data-cash-given]")?.textContent).toContain(
      t("give_back.uw_cash_given").replace("{amount}", "€4.00"),
    ),
  );
  expect(await dialog.requestClose("escape")).toBe(true);
  await expect.poll(() => app.closes).toBe(1);
});

async function reason(form: TillGiveBackDialog, id: string) {
  form
    .shadowRoot!.querySelector("wt-combobox[name=reason]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: id }, bubbles: true, composed: true }),
    );
  await form.updateComplete;
}

it("a reason chosen with nothing else typed asks first", async () => {
  const { app, form } = await mount();
  await choose(form, "goodwill");
  await reason(form, "complaint");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  expect(app.closes).toBe(0);
});

it("the extra's filled-in amount typed again the same closes without asking", async () => {
  const { app, form } = await mount();
  await choose(form, "extra");
  expect(amount(form).value).toBe("3.00");
  await type(form, "3");
  expect(unload()).toBe(false);
  const closed = new Promise<void>((resolve) =>
    form.addEventListener("give-back-close", () => resolve(), { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  expect((await question(app)).open).toBe(false);
});

it("a give-back discarded while its preview is asked again gives nothing back", async () => {
  const { app, form } = await mount();
  await choose(form, "goodwill");
  await reason(form, "complaint");
  let release!: () => void;
  app.api.previewGiveBack.mockImplementation(
    (_saleId, request) =>
      new Promise(
        (resolve) =>
          (release = () =>
            resolve({
              parts: [{ kind: "refund", amount: request.amount, way: request.way }],
              leftUnderWay: "0.00",
              needs: [],
              manual: false,
            })),
      ),
  );
  await type(form, "5");
  await openRefundMethod(form);
  form.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
  await vi.waitFor(() => expect(app.api.previewGiveBack).toHaveBeenCalledTimes(2));
  await userEvent.keyboard("{Escape}");
  const closed = new Promise<void>((resolve) =>
    form.addEventListener("give-back-close", () => resolve(), { once: true }),
  );
  (await question(app)).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await closed;
  release();
  await vi.waitFor(() =>
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")?.loading,
    ).not.toBe(true),
  );
  expect(app.closes).toBe(1);
  expect(app.api.giveBack).not.toHaveBeenCalled();
});
