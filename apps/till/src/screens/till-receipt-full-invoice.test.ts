import { afterEach, describe, expect, it, vi } from "vitest";
import { CODE_TABLES, codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { TillReceiptFullInvoice } from "./till-receipt-full-invoice.js";

const preview = { number: "T-7", total: "12.50", lines: [], operationDay: "2026-11-30" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const mount = (previewFullInvoice: (saleId: string) => Promise<unknown>, saleId = "sale-1") =>
  mountWidget<TillReceiptFullInvoice>("till-receipt-full-invoice", {
    api: { previewFullInvoice } as TillReceiptFullInvoice["api"],
    saleId,
  });

const settle = async (el: TillReceiptFullInvoice) => {
  await new Promise((resolve) => setTimeout(resolve));
  await el.updateComplete;
};

const root = (el: TillReceiptFullInvoice) => el.shadowRoot!;
/** An offer's label and hint as one line, or the refusal's words. */
const text = (el: TillReceiptFullInvoice) => {
  const row = root(el).querySelector<HTMLElement & { label: string; hint: string }>(
    "wt-choice-tile",
  );
  return row === null
    ? root(el).textContent!.replace(/\s+/g, " ").trim()
    : [row.label, row.hint].filter(Boolean).join(" ");
};

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

describe("till-receipt-full-invoice", () => {
  it("offers Make it a full invoice, for a company, once the preview answers, and sends full-invoice-open", async () => {
    const read = vi.fn().mockResolvedValue(preview);
    const { el } = await mount(read);
    await settle(el);
    expect(read).toHaveBeenCalledWith("sale-1");
    const button = root(el).querySelector("wt-choice-tile[data-full-invoice-make]")!;
    expect(button.getAttribute("size")).toBe("row");
    expect(button.hasAttribute("chevron")).toBe(true);
    expect(text(el)).toBe("Make it a full invoice for a company");
    const sent = vi.fn();
    el.addEventListener("full-invoice-open", sent);
    (button as HTMLElement).click();
    expect(sent).toHaveBeenCalledOnce();
    const event = sent.mock.calls[0]![0] as CustomEvent;
    expect(event.detail).toEqual({ saleId: "sale-1" });
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
  });

  it("speaks Spanish in a Spanish till", async () => {
    setLocale("es");
    const { el } = await mount(vi.fn().mockResolvedValue(preview));
    await settle(el);
    expect(text(el)).toBe(`${es["full_invoice.make"]} ${es["full_invoice.make_hint"]}`);
  });

  it.each(["ca-ES", "ca-ES-valencia"])(
    "explains an unsupported full invoice in %s",
    async (locale) => {
      const messages = CODE_TABLES.CREDIT_NOT_ADMITTED as Record<string, Record<string, string>>;
      setLocale(locale);
      const { el } = await mount(
        vi.fn().mockRejectedValue({ code: "fiscal.credit_not_admitted", reason: "unsupported" }),
      );
      await settle(el);
      expect(root(el).querySelector("[data-full-invoice-refused]")?.textContent?.trim()).toBe(
        messages.unsupported![locale],
      );
    },
  );

  it("draws nothing while it reads", async () => {
    const pending = deferred<unknown>();
    const { el } = await mount(() => pending.promise);
    await settle(el);
    expect(text(el)).toBe("");
    expect(root(el).querySelector("wt-choice-tile")).toBeNull();
  });

  it("draws nothing when the read fails without a refusal", async () => {
    const { el } = await mount(vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await settle(el);
    expect(text(el)).toBe("");
    const failed = await mount(vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }));
    await settle(failed.el);
    expect(text(failed.el)).toBe("");
  });

  it.each([
    ["sale.reissue_not_admitted", "correction_open"],
    ["sale.reissue_not_admitted", "advance_taken_off"],
    ["fiscal.credit_not_admitted", "unsupported"],
  ])("on %s (%s) draws its own reason's words and no button", async (code, reason) => {
    const { el } = await mount(
      vi.fn().mockRejectedValue({ saleId: "sale-1", reason, code, status: 409 }),
    );
    await settle(el);
    expect(root(el).querySelector("wt-choice-tile")).toBeNull();
    const line = root(el).querySelector("[data-full-invoice-refused]")!;
    expect(line.textContent!.trim()).toBe(codeMessage(code, "en-GB", { reason }));
    expect(line.textContent!.trim()).not.toBe(codeMessage(code, "en-GB"));
  });

  it.each([
    ["draft.taken_over", {}],
    ["bill.unsent_dishes", {}],
    ["order.payment_in_flight", {}],
    ["bill.refund_in_progress", {}],
  ])(
    "on %s, closing its reopened bill first, draws the till's words for it and no button",
    async (code, more) => {
      const { el } = await mount(vi.fn().mockRejectedValue({ code, status: 409, ...more }));
      await settle(el);
      expect(root(el).querySelector("wt-choice-tile")).toBeNull();
      const line = root(el).querySelector("[data-full-invoice-refused]")!;
      expect(line.textContent!.trim()).toBe(codeMessage(code, "en-GB"));
      expect(line.textContent!.trim()).not.toBe(codeMessage("server.internal", "en-GB"));
    },
  );

  it.each([
    ["device.forbidden_action", { status: 403, action: "receipt" }],
    ["receipt.no_printer", { status: 409 }],
  ])(
    "on %s says the corrected receipt can be neither printed nor emailed, in English and Spanish",
    async (code, more) => {
      const { el } = await mount(vi.fn().mockRejectedValue({ code, ...more }));
      await settle(el);
      expect(root(el).querySelector("wt-choice-tile")).toBeNull();
      expect(root(el).querySelector("[data-full-invoice-refused]")!.textContent!.trim()).toBe(
        "This device cannot print the corrected receipt, and it cannot be emailed.",
      );
      cleanupWidgets();
      setLocale("es");
      const spanish = await mount(vi.fn().mockRejectedValue({ code, ...more }));
      await settle(spanish.el);
      expect(
        root(spanish.el).querySelector("[data-full-invoice-refused]")!.textContent!.trim(),
      ).toBe(
        "Este dispositivo no puede imprimir el ticket corregido y no se puede enviar por correo.",
      );
    },
  );

  it("offers Open the full invoice when the receipt already is one, naming that invoice", async () => {
    const { el } = await mount(
      vi.fn().mockRejectedValue({
        saleId: "sale-1",
        reason: "already_reissued",
        invoiceSaleId: "invoice-9",
        code: "sale.reissue_not_admitted",
        status: 409,
      }),
    );
    await settle(el);
    expect(root(el).querySelector("[data-full-invoice-make]")).toBeNull();
    const button = root(el).querySelector<HTMLElement>("wt-choice-tile[data-full-invoice-show]")!;
    expect(button.getAttribute("size")).toBe("row");
    expect(button.hasAttribute("chevron")).toBe(true);
    expect(text(el)).toBe("Open the full invoice");
    const shown = vi.fn();
    el.addEventListener("full-invoice-show", shown);
    button.click();
    const event = shown.mock.calls[0]![0] as CustomEvent;
    expect(event.detail).toEqual({ saleId: "invoice-9" });
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
  });

  it("reads again for a new sale id and drops the earlier sale's late answer", async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const read = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { el } = await mount(read, "sale-1");
    el.saleId = "sale-2";
    await el.updateComplete;
    expect(read.mock.calls).toEqual([["sale-1"], ["sale-2"]]);
    first.resolve(preview);
    await settle(el);
    expect(root(el).querySelector("wt-choice-tile")).toBeNull();
    second.reject({ code: "sale.reissue_not_admitted", reason: "voided", status: 409 });
    await settle(el);
    expect(root(el).querySelector("wt-choice-tile")).toBeNull();
    expect(root(el).querySelector("[data-full-invoice-refused]")!.textContent!.trim()).toBe(
      codeMessage("sale.reissue_not_admitted", "en-GB", { reason: "voided" }),
    );
  });

  it("keeps the newer sale's answer when the earlier sale's refusal arrives late", async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const read = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { el } = await mount(read, "sale-1");
    el.saleId = "sale-2";
    await el.updateComplete;
    second.resolve(preview);
    await settle(el);
    expect(root(el).querySelector("[data-full-invoice-make]")).not.toBeNull();
    first.reject({
      code: "sale.reissue_not_admitted",
      reason: "already_reissued",
      invoiceSaleId: "invoice-9",
      status: 409,
    });
    await settle(el);
    expect(root(el).querySelector("[data-full-invoice-make]")).not.toBeNull();
    expect(root(el).querySelector("[data-full-invoice-show]")).toBeNull();
  });

  it("reads again when asked, drawing the new answer in place of the old", async () => {
    const read = vi.fn().mockResolvedValueOnce(preview).mockRejectedValueOnce({
      code: "sale.reissue_not_admitted",
      reason: "nothing_left",
      status: 409,
    });
    const { el } = await mount(read);
    await settle(el);
    expect(root(el).querySelector("[data-full-invoice-make]")).not.toBeNull();
    el.read();
    await el.updateComplete;
    expect(root(el).querySelector("wt-choice-tile")).toBeNull();
    await settle(el);
    expect(read).toHaveBeenCalledTimes(2);
    expect(root(el).querySelector("[data-full-invoice-refused]")!.textContent!.trim()).toBe(
      codeMessage("sale.reissue_not_admitted", "en-GB", { reason: "nothing_left" }),
    );
  });

  for (const [name, answer] of [
    ["answers", () => Promise.resolve(preview)],
    ["fails", () => Promise.reject(new TypeError("Failed to fetch"))],
  ] as const) {
    it(`offers Open the full invoice it is told was made, whatever the preview (${name})`, async () => {
      const { el } = await mount(answer);
      el.made = "invoice-9";
      await settle(el);
      expect(root(el).querySelector("[data-full-invoice-make]")).toBeNull();
      const shown = vi.fn();
      el.addEventListener("full-invoice-show", shown);
      root(el).querySelector<HTMLElement>("wt-choice-tile[data-full-invoice-show]")!.click();
      expect((shown.mock.calls[0]![0] as CustomEvent).detail).toEqual({ saleId: "invoice-9" });
    });
  }
});
