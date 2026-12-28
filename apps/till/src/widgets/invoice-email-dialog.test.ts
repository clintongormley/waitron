import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { LitElement } from "lit";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import {
  renderCloseEmailDialog,
  renderInvoiceEmailDialog,
  type InvoiceEmailRefusal,
  type InvoiceEmailSendDetail,
} from "./invoice-email-dialog.js";

class InvoiceEmailFixture extends LitElement {
  static override properties = { copy: {}, busy: {}, refusal: {} };
  declare copy: boolean;
  declare busy: boolean;
  declare refusal?: InvoiceEmailRefusal;

  get form() {
    return this.shadowRoot!.querySelector("wt-invoice-email-dialog")!;
  }

  override async getUpdateComplete(): Promise<boolean> {
    const complete = await super.getUpdateComplete();
    await this.form.updateComplete;
    return complete;
  }

  override render(): unknown {
    return renderInvoiceEmailDialog(this, this.copy, this.busy, this.refusal);
  }
}
customElements.define("invoice-email-fixture", InvoiceEmailFixture);

class CloseEmailFixture extends InvoiceEmailFixture {
  static override properties = { ...InvoiceEmailFixture.properties, step: {} };
  declare step: Parameters<typeof renderCloseEmailDialog>[1];

  override render() {
    return renderCloseEmailDialog(this, this.step);
  }
}
customElements.define("close-email-fixture", CloseEmailFixture);

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

async function mount(props: Partial<InvoiceEmailFixture> = {}) {
  const { el } = await mountWidget<InvoiceEmailFixture>("invoice-email-fixture", {
    copy: false,
    busy: false,
    ...props,
  });
  await el.form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return el;
}
const field = (el: InvoiceEmailFixture) => el.form.shadowRoot!.querySelector("wt-input")!;
const send = (el: InvoiceEmailFixture) =>
  el.form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-email-send]")!;
const bottom = (el: InvoiceEmailFixture) =>
  el.form.shadowRoot!.querySelector("wt-form-actions")!.error;
async function type(el: InvoiceEmailFixture, value: string) {
  await field(el).updateComplete;
  await userEvent.fill(page.elementLocator(field(el).shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}
async function sendState(el: InvoiceEmailFixture) {
  await el.updateComplete;
  await send(el).updateComplete;
  return {
    variant: send(el).variant,
    disabled: send(el).disabled,
    innerDisabled: send(el).shadowRoot!.querySelector("button")!.disabled,
  };
}
const ready = { variant: "primary", disabled: false, innerDisabled: false };
const held = { variant: "primary", disabled: true, innerDisabled: true };
function sends(el: InvoiceEmailFixture) {
  const sent: InvoiceEmailSendDetail[] = [];
  el.addEventListener("invoice-email-send", (event) =>
    sent.push((event as CustomEvent<InvoiceEmailSendDetail>).detail),
  );
  return sent;
}

describe("the till invoice email dialog", () => {
  it("asks for the customer's address in a required email field, with no address filled in", async () => {
    const el = await mount();
    const input = field(el);
    expect(input.name).toBe("email");
    expect(input.type).toBe("email");
    expect(input.required).toBe(true);
    expect(input.label).toBe(t("invoice.email"));
    expect(input.value).toBe("");
    // A shared till must not offer earlier customers' addresses.
    await input.updateComplete;
    expect(input.shadowRoot!.querySelector("input")!.autocomplete).toBe("off");
    const dialog = el.form.shadowRoot!.querySelector("wt-dialog")!;
    expect(dialog.heading).toBe(t("invoice.email_send"));
    const footer = dialog.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="footer"]')!;
    expect(footer.assignedElements()).toContain(
      el.form.shadowRoot!.querySelector("wt-form-actions"),
    );
  });

  it("is headed as a copy when the invoice was already delivered", async () => {
    const el = await mount({ copy: true });
    expect(el.form.shadowRoot!.querySelector("wt-dialog")!.heading).toBe(t("invoice.email_copy"));
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(el.form.shadowRoot!.querySelector("wt-dialog")!.heading).toBe(
      "Enviar una copia por correo electrónico",
    );
  });

  it("sends the address without pasted padding", async () => {
    const el = await mount();
    const sent = sends(el);
    await type(el, "\u00a0ana@example.com\u00a0");
    send(el).click();
    expect(sent).toEqual([{ recipient: "ana@example.com" }]);
  });

  it("shows the invoice copy heading and delivery refusal in Galician", async () => {
    setLocale("gl-ES");
    const el = await mount({ copy: true });
    await type(el, "ana@example.com");
    el.refusal = { code: "invoice_delivery.email_unavailable" };
    await el.updateComplete;
    expect
      .soft(el.form.shadowRoot!.querySelector("wt-dialog")!.heading)
      .toBe("Envía unha copia por correo electrónico");
    expect(bottom(el)).toBe("Non se pode enviar por correo.");
  });

  it("holds Send while the request is out, still drawn primary", async () => {
    const el = await mount();
    await type(el, "ana@example.com");
    el.busy = true;
    expect(await sendState(el)).toEqual(held);
    const sent = sends(el);
    send(el).click();
    expect(sent).toEqual([]);
  });

  it("shows Send working while the request is out", async () => {
    const el = await mount();
    await type(el, "ana@example.com");
    el.busy = true;
    await el.updateComplete;
    expect(send(el).loading).toBe(true);
    el.busy = false;
    await el.updateComplete;
    expect(send(el).loading).toBe(false);
  });

  it.each([1280, 390])(
    "at %ipx shows a long address whole, and keeps its width when a message appears",
    async (width) => {
      await page.viewport(width, 900);
      try {
        const el = await mount();
        const native = () =>
          el.form.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
        await type(el, "ana.garcia@restaurantesgarcia.es");
        const input = field(el).shadowRoot!.querySelector("input")!;
        expect(input.scrollWidth).toBeLessThanOrEqual(input.clientWidth);
        const body = native().querySelector<HTMLElement>(".body")!;
        // A body wider than its box scrolls sideways and takes the dialog's first focus.
        expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
        const before = native().getBoundingClientRect();
        expect(before.right).toBeLessThanOrEqual(width);
        await type(el, "ana@ejemplo");
        send(el).click();
        await el.updateComplete;
        expect(field(el).error).not.toBe("");
        expect(native().getBoundingClientRect().width).toBe(before.width);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it("holds the field and Cancel while the request is out, and frees them once it answers", async () => {
    const el = await mount();
    await type(el, "ana@example.com");
    let cancelled = 0;
    el.addEventListener("invoice-email-cancel", () => cancelled++);
    const cancel =
      el.form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-email-cancel]")!;
    el.busy = true;
    await el.updateComplete;
    await cancel.updateComplete;
    expect(field(el).disabled).toBe(true);
    expect(cancel.variant).toBe("secondary");
    expect(cancel.disabled).toBe(true);
    expect(cancel.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    expect(el.form.shadowRoot!.querySelector("wt-dialog")!.dismissible).toBe(false);
    cancel.click();
    expect(cancelled).toBe(0);
    el.busy = false;
    await el.updateComplete;
    await cancel.updateComplete;
    expect(field(el).disabled).toBe(false);
    expect(cancel.disabled).toBe(false);
    expect(el.form.shadowRoot!.querySelector("wt-dialog")!.dismissible).toBe(true);
  });

  it("puts a refused address under the field, until the address changes", async () => {
    const el = await mount();
    await type(el, "ana@example.com");
    el.refusal = { code: "management.request_invalid", field: "recipient" };
    await el.updateComplete;
    expect(field(el).error).toBe(t("invoice.email_invalid"));
    expect(bottom(el)).toBe("");
    expect(await sendState(el)).toEqual(ready);
    await type(el, "ana@example.org");
    expect(field(el).error).toBe("");
    expect(bottom(el)).toBe("");
  });

  it("leaves the owner's refusal as given once typed over, and shows the next one", async () => {
    const el = await mount();
    await type(el, "ana@example.com");
    const refusal = { code: "management.request_invalid", field: "requestKey" };
    el.refusal = refusal;
    await el.updateComplete;
    await type(el, "ana@example.org");
    expect(el.refusal).toBe(refusal);
    setLocale("es-ES");
    // The owner's binding setting the same refusal again does not bring it back.
    el.refusal = refusal;
    el.requestUpdate("refusal");
    await el.updateComplete;
    expect(field(el).error).toBe("");
    expect(bottom(el)).toBe("");
    el.refusal = { ...refusal };
    await el.updateComplete;
    expect(bottom(el)).toBe(codeMessage("management.request_invalid"));
  });

  it("puts a refusal that names no field at the bottom, with Send still enabled", async () => {
    const el = await mount();
    await type(el, "ana@example.com");
    el.refusal = { code: "invoice_delivery.email_unavailable" };
    await el.updateComplete;
    expect(field(el).error).toBe("");
    expect(bottom(el)).toBe(codeMessage("invoice_delivery.email_unavailable"));
    expect(await sendState(el)).toEqual(ready);
    setLocale("es-ES");
    await type(el, "ana@example.org");
    expect(bottom(el)).toBe(codeMessage("invoice_delivery.email_unavailable"));
    el.refusal = {};
    await el.updateComplete;
    expect(bottom(el)).toBe(t("invoice.delivery_error"));
  });

  it("Cancel on an untouched form reports the close", async () => {
    const el = await mount();
    let cancelled = 0;
    el.addEventListener("invoice-email-cancel", () => cancelled++);
    el.form.shadowRoot!.querySelector<HTMLElement>("[data-email-cancel]")!.click();
    await expect.poll(() => cancelled).toBe(1);
  });
});

describe("the email window that closes a paid bill", () => {
  const step = (
    over: Partial<Omit<NonNullable<CloseEmailFixture["step"]>, "send" | "cancel">> = {},
  ) => ({
    busy: false,
    full: false,
    refusal: undefined,
    send: vi.fn(),
    cancel: vi.fn(),
    ...over,
  });
  async function mountClose(over: Parameters<typeof step>[0] = {}) {
    const asked = step(over);
    const { el } = await mountWidget<CloseEmailFixture>("close-email-fixture", { step: asked });
    await el.form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
    return { el, asked };
  }

  it.each([
    ["en", false, "Email receipt"],
    ["es-ES", false, "Enviar por correo"],
    ["en", true, "Email invoice"],
  ])(
    "names its button after what it emails (%s, full invoice: %s)",
    async (locale, full, button) => {
      setLocale(locale);
      const { el } = await mountClose({ full });
      expect(el.form.shadowRoot!.querySelector("wt-dialog")!.heading).toBe(t("invoice.email_send"));
      expect(send(el).textContent!.trim()).toBe(button);
      expect(field(el).helpText).toBe("");
    },
  );

  it.each([
    [false, "Email corrected receipt"],
    [true, "Email corrected invoice"],
  ])("asks to email a correction, its last address filled in (invoice: %s)", async (full, word) => {
    const correction = full ? "invoice" : "receipt";
    const { el, asked } = await mountClose({ full, correction, address: "ana@example.com" });
    expect(send(el).textContent!.trim()).toBe(word);
    send(el).click();
    expect(asked.send.mock.calls).toEqual([["ana@example.com"]]);
  });

  it("hands over the address and Cancel, and tells no other listener", async () => {
    const { el, asked } = await mountClose();
    const heard = vi.fn();
    for (const name of ["invoice-email-send", "invoice-email-cancel", "wt-invoice-email-cancel"])
      el.addEventListener(name, heard);
    await type(el, "ana@example.com");
    send(el).click();
    expect(asked.send.mock.calls).toEqual([["ana@example.com"]]);
    await type(el, "");
    el.form.shadowRoot!.querySelector<HTMLElement>("[data-email-cancel]")!.click();
    await expect.poll(() => asked.cancel.mock.calls.length).toBe(1);
    expect(heard).not.toHaveBeenCalled();
  });

  it("keeps the address and shows the refusal in the till's words, and can send again", async () => {
    const { el } = await mountClose();
    await type(el, "ana@example.com");
    el.step = step({ refusal: { code: "x", text: "The box did not answer." } });
    await el.updateComplete;
    expect(bottom(el)).toBe("The box did not answer.");
    expect(field(el).value).toBe("ana@example.com");
    expect(await sendState(el)).toEqual(ready);
  });

  it("stacks its buttons on an upright phone, which the ordinary email window does not", async () => {
    onTestFinished(() => page.viewport(414, 896));
    await page.viewport(390, 844);
    const stacked = (el: Pick<CloseEmailFixture, "form">) =>
      el.form.shadowRoot!.querySelector("wt-form-actions")!.hasAttribute("stacked");
    expect(stacked((await mountClose()).el)).toBe(true);
    cleanupWidgets();
    expect(stacked(await mount())).toBe(false);
  });

  it("is not drawn without a step", async () => {
    const { el } = await mountClose();
    el.step = null;
    await expect.poll(() => el.form).toBeNull();
  });
});
