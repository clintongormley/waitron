import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { es } from "../i18n/strings.js";
import { fill, setLocale, t } from "../i18n/t.js";
import "./pay-invoice-line.js";
import type { PayInvoice, TillPayInvoiceLine } from "./pay-invoice-line.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const office: PayInvoice = {
  name: "Example Trading SL",
  delivery: { by: "print", printer: "Office" },
  receiptAllowed: true,
};

async function mount(invoice: PayInvoice | null, more: Partial<TillPayInvoiceLine> = {}) {
  const mounted = await mountWidget<TillPayInvoiceLine>("till-pay-invoice-line", {
    invoice,
    ...more,
  });
  const root = mounted.el.shadowRoot!;
  return {
    ...mounted,
    link: root.querySelector<HTMLElement>("[data-full-invoice-instead]"),
    line: root.querySelector<HTMLElement>("[data-pay-invoice-line]"),
    change: root.querySelector<HTMLElement>("[data-change-invoice]"),
    receipt: root.querySelector<HTMLElement>("[data-receipt-instead]"),
    text: () =>
      root.querySelector<HTMLElement>("[data-pay-invoice-text]")?.innerText.replace(/\s+/g, " "),
  };
}

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

describe("with no full invoice", () => {
  it("draws Full invoice instead alone, and a press asks for the choice", async () => {
    const { el, link, line, receipt } = await mount(null);
    const chosen = vi.fn();
    el.addEventListener("pay-choose-invoice", chosen);
    document.body.addEventListener("pay-choose-invoice", chosen);

    expect(link!.textContent!.trim()).toBe("Full invoice instead");
    expect(line).toBeNull();
    expect(receipt).toBeNull();
    await userEvent.click(link!);

    expect(chosen).toHaveBeenCalledTimes(2);
    document.body.removeEventListener("pay-choose-invoice", chosen);
  });

  it("says it in Spanish", async () => {
    setLocale("es");
    const { link } = await mount(null);
    expect(link!.textContent!.trim()).toBe(es["invoice.full_instead"]);
  });
});

describe("with a full invoice set up", () => {
  it("names the customer and the printer, with Change and Receipt instead", async () => {
    const { link, change, receipt, text } = await mount(office);

    expect(link).toBeNull();
    expect(text()?.trim()).toBe("Full invoice · Example Trading SL Printed on Office");
    expect(change!.textContent!.trim()).toBe("Change");
    expect(receipt!.textContent!.trim()).toBe("Receipt instead");
  });

  it("reads Printed on A4 for a printer it cannot name", async () => {
    const { text } = await mount({ ...office, delivery: { by: "print", printer: null } });
    expect(text()?.trim()).toBe("Full invoice · Example Trading SL Printed on A4");
  });

  it("says where an emailed invoice goes", async () => {
    const { text } = await mount({
      ...office,
      delivery: { by: "email", address: "ana@example.com" },
    });
    expect(text()?.trim()).toBe("Full invoice · Example Trading SL Emailed to ana@example.com");
  });

  it("draws no second line with no delivery", async () => {
    const { el, text } = await mount({ ...office, delivery: null });
    expect(text()?.trim()).toBe("Full invoice · Example Trading SL");
    expect(el.shadowRoot!.querySelector("[data-pay-invoice-delivery]")).toBeNull();
  });

  it("raises pay-choose-invoice from Change and pay-receipt-instead from Receipt instead, out of its root", async () => {
    const { change, receipt } = await mount(office);
    const chosen = vi.fn();
    const receiptInstead = vi.fn();
    document.body.addEventListener("pay-choose-invoice", chosen);
    document.body.addEventListener("pay-receipt-instead", receiptInstead);

    await userEvent.click(change!);
    expect(chosen).toHaveBeenCalledOnce();
    expect(receiptInstead).not.toHaveBeenCalled();
    await userEvent.click(receipt!);
    expect(receiptInstead).toHaveBeenCalledOnce();
    expect(chosen).toHaveBeenCalledOnce();

    document.body.removeEventListener("pay-choose-invoice", chosen);
    document.body.removeEventListener("pay-receipt-instead", receiptInstead);
  });

  it("hides Receipt instead when the caller does not allow it", async () => {
    const { receipt, change } = await mount({ ...office, receiptAllowed: false });
    expect(receipt).toBeNull();
    expect(change).not.toBeNull();
  });

  it("draws Change and Receipt instead unavailable, keeping focus, while it waits", async () => {
    const { el, change, receipt } = await mount(office, { waiting: true });
    for (const choice of [change, receipt]) {
      const button = choice!.shadowRoot!.querySelector("button")!;
      expect(button.getAttribute("aria-disabled")).toBe("true");
      choice!.focus();
      expect(el.shadowRoot!.activeElement).toBe(choice);
    }
  });

  it("says the line in Spanish", async () => {
    setLocale("es");
    const { text, change, receipt } = await mount(office);
    expect(text()?.trim()).toBe(
      `${es["invoice.full"]} · Example Trading SL ${es["invoice.pay_printed_on"].replace("{printer}", "Office")}`,
    );
    expect(change!.textContent!.trim()).toBe(es["invoice.pay_change"]);
    expect(receipt!.textContent!.trim()).toBe(es["invoice.choose_receipt"]);
  });

  it("shows the chosen invoice destination in Galician", async () => {
    setLocale("gl-ES");
    const address = "ana@example.com";
    const { text } = await mount({ ...office, delivery: { by: "email", address } });
    const destination = fill(t("invoice.pay_emailed_to"), { address });
    expect(text()?.trim()).toBe(`${t("invoice.full")} · ${office.name} ${destination}`);
  });

  it("passes focus to Change, and to the link with no invoice", async () => {
    const { el, change } = await mount(office);
    el.focus();
    expect(el.shadowRoot!.activeElement).toBe(change);
    el.invoice = null;
    await el.updateComplete;
    el.focus();
    expect(el.shadowRoot!.activeElement).toBe(
      el.shadowRoot!.querySelector("[data-full-invoice-instead]"),
    );
  });
});

describe("the receipt language", () => {
  const language = (el: TillPayInvoiceLine) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-pay-receipt-language]");
  const words = (el: TillPayInvoiceLine) => language(el)!.innerText.replace(/\s+/g, " ").trim();
  const change = (el: TillPayInvoiceLine) =>
    language(el)!.querySelector<HTMLElement>("[data-change-receipt-language]")!;

  it("is absent while only one language is offered", async () => {
    const { el } = await mount(null);
    expect(language(el)).toBeNull();
    el.invoice = office;
    await el.updateComplete;
    expect(language(el)).toBeNull();
  });

  it("directly under Full invoice instead, names the language the receipt prints in, and Change asks for the choice", async () => {
    const { el, link } = await mount(null, { receiptLanguage: "ca" });
    const asked = vi.fn();
    const invoice = vi.fn();
    document.body.addEventListener("pay-choose-receipt-language", asked);
    document.body.addEventListener("pay-choose-invoice", invoice);

    expect(words(el)).toBe("Receipt in Catalan · Change");
    expect(change(el).textContent!.trim()).toBe("Change");
    expect(language(el)!.getBoundingClientRect().top).toBe(link!.getBoundingClientRect().bottom);
    await userEvent.click(change(el));

    expect(asked).toHaveBeenCalledOnce();
    expect(invoice).not.toHaveBeenCalled();
    document.body.removeEventListener("pay-choose-receipt-language", asked);
    document.body.removeEventListener("pay-choose-invoice", invoice);
  });

  it("sits inside the saved invoice's box, as the invoice's language", async () => {
    const { el, line, receipt } = await mount(office, { receiptLanguage: "ca" });
    const asked = vi.fn();
    document.body.addEventListener("pay-choose-receipt-language", asked);
    expect(line!.contains(language(el))).toBe(true);
    expect(words(el)).toBe("Invoice in Catalan · Change");
    expect(receipt!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      language(el)!.getBoundingClientRect().bottom,
    );
    await userEvent.click(change(el));
    expect(asked).toHaveBeenCalledOnce();
    document.body.removeEventListener("pay-choose-receipt-language", asked);
  });

  it("names what its Change changes, apart from the customer's Change in the invoice box", async () => {
    const named = (button: Element | null) =>
      button!.shadowRoot!.querySelector("button")!.getAttribute("aria-label");
    const { el, line } = await mount(office, { receiptLanguage: "ca" });
    expect(named(change(el))).toBe("Change · Invoice in Catalan");
    const changes = named(line!.querySelector("[data-change-invoice]"));
    expect(changes).toBe("Change · Full invoice · Example Trading SL");
    el.invoice = null;
    await el.updateComplete;
    expect(named(change(el))).toBe("Change · Receipt in Catalan");
  });

  it("takes focus on its Change in either place, or on the line's first choice with none drawn", async () => {
    const { el } = await mount(null, { receiptLanguage: "ca" });
    el.focusReceiptLanguage();
    expect(el.shadowRoot!.activeElement).toBe(change(el));
    el.invoice = office;
    await el.updateComplete;
    el.focusReceiptLanguage();
    expect(el.shadowRoot!.activeElement).toBe(change(el));
    el.receiptLanguage = null;
    await el.updateComplete;
    el.focusReceiptLanguage();
    expect(el.shadowRoot!.activeElement).toBe(
      el.shadowRoot!.querySelector("[data-change-invoice]"),
    );
  });

  it("shows alone where Full invoice is not offered", async () => {
    const { el, link } = await mount(null, { receiptLanguage: "ca", invoiceOffered: false });
    expect(link).toBeNull();
    expect(words(el)).toBe("Receipt in Catalan · Change");
  });

  it("says it in Spanish, the language's name in lower case", async () => {
    setLocale("es");
    const name = new Intl.DisplayNames("es", { type: "language" }).of("ca")!;
    expect(name).toBe(name.toLowerCase());
    const { el } = await mount(null, { receiptLanguage: "ca" });
    const change = es["invoice.pay_change"];
    expect(words(el)).toBe(
      `${es["invoice.pay_receipt_language"].replace("{language}", name)} · ${change}`,
    );
    el.invoice = office;
    await el.updateComplete;
    expect(words(el)).toBe(
      `${es["invoice.pay_invoice_language"].replace("{language}", name)} · ${change}`,
    );
  });

  it.each([
    ["under Full invoice instead", null],
    ["in the saved invoice's box", office],
  ] as const)("spaces the dot evenly between the words and Change, %s", async (_, invoice) => {
    const { el } = await mount(invoice, { receiptLanguage: "ca" });
    const texts = [...language(el)!.querySelectorAll("span")].flatMap((span) =>
      [...span.childNodes].filter((node): node is Text => node instanceof Text),
    );
    const at = (node: Text, from: number, to: number) => {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      return range.getBoundingClientRect();
    };
    const dotNode = texts.find((node) => node.data.includes("·"))!;
    const dotAt = dotNode.data.indexOf("·");
    const dot = at(dotNode, dotAt, dotAt + 1);
    const wordsNode = texts.find((node) => /\p{L}/u.test(node.data))!;
    const wordsEnd = wordsNode.data.replace(/[\s·]+$/u, "").length;
    const words = at(wordsNode, 0, wordsEnd);
    const label = [...change(el).childNodes].find(
      (node): node is Text => node instanceof Text && node.data.trim() !== "",
    )!;
    const changeText = at(label, 0, label.data.length);
    const before = dot.left - words.right;
    const after = changeText.left - dot.right;
    expect(before).toBeGreaterThan(0);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(1);
  });

  it("is small muted words with only Change in the primary text colour, a tap high", async () => {
    for (const invoice of [null, office]) {
      const { el, host } = await mount(invoice, { receiptLanguage: "ca" });
      host.style.setProperty("--wt-color-primary-text", "rgb(13, 14, 15)");
      host.style.setProperty("--wt-color-text-muted", "rgb(10, 11, 12)");
      host.style.setProperty("--wt-font-size-sm", "11px");
      await el.updateComplete;
      const text = getComputedStyle(language(el)!.querySelector("span")!);
      expect(text.color).toBe("rgb(10, 11, 12)");
      expect(text.fontSize).toBe("11px");
      const inner = getComputedStyle(change(el).shadowRoot!.querySelector("button")!);
      expect(inner.color).toBe("rgb(13, 14, 15)");
      expect(inner.fontSize).toBe("11px");
      const tap = document.createElement("div");
      tap.style.height = "var(--wt-tap-min)";
      host.appendChild(tap);
      const tapMin = tap.getBoundingClientRect().height;
      expect(tapMin).toBeGreaterThan(0);
      expect(change(el).getBoundingClientRect().height).toBeGreaterThanOrEqual(tapMin);
      cleanupWidgets();
    }
  });
});

describe("paints from its tokens", () => {
  const tokens = {
    "--wt-color-border": "rgb(1, 2, 3)",
    "--wt-color-surface": "rgb(4, 5, 6)",
    "--wt-color-text": "rgb(7, 8, 9)",
    "--wt-color-text-muted": "rgb(10, 11, 12)",
    "--wt-color-primary-text": "rgb(13, 14, 15)",
    "--wt-radius-md": "7px",
    "--wt-font-size-md": "13px",
    "--wt-font-weight-bold": "800",
    "--wt-space-3": "11px",
  };

  async function painted(invoice: PayInvoice | null) {
    const mounted = await mount(invoice);
    for (const [token, value] of Object.entries(tokens))
      mounted.host.style.setProperty(token, value);
    await mounted.el.updateComplete;
    return mounted;
  }

  const inner = (button: HTMLElement) =>
    getComputedStyle(button.shadowRoot!.querySelector("button")!);

  it("the link: primary text, bold, md", async () => {
    const { link } = await painted(null);
    const style = inner(link!);
    expect(style.color).toBe(tokens["--wt-color-primary-text"]);
    expect(style.fontWeight).toBe(tokens["--wt-font-weight-bold"]);
    expect(style.fontSize).toBe(tokens["--wt-font-size-md"]);
  });

  it("the line's box, words and links", async () => {
    const { el, line, change, receipt, host } = await painted(office);
    const box = getComputedStyle(line!);
    expect(box.borderTopColor).toBe(tokens["--wt-color-border"]);
    expect(box.borderTopWidth).toBe("1px");
    expect(box.borderTopStyle).toBe("solid");
    expect(box.borderTopLeftRadius).toBe(tokens["--wt-radius-md"]);
    expect(box.backgroundColor).toBe(tokens["--wt-color-surface"]);
    expect(box.fontSize).toBe(tokens["--wt-font-size-md"]);
    expect(box.marginTop).toBe(tokens["--wt-space-3"]);
    const root = el.shadowRoot!;
    const full = getComputedStyle(root.querySelector("[data-pay-invoice-text] b")!);
    expect(full.color).toBe(tokens["--wt-color-text"]);
    expect(full.fontWeight).toBe(tokens["--wt-font-weight-bold"]);
    expect(getComputedStyle(root.querySelector("[data-pay-invoice-text]")!).color).toBe(
      tokens["--wt-color-text-muted"],
    );
    for (const button of [change!, receipt!]) {
      const style = inner(button);
      expect(style.color).toBe(tokens["--wt-color-primary-text"]);
      expect(style.fontWeight).toBe(tokens["--wt-font-weight-bold"]);
      expect(style.fontSize).toBe(tokens["--wt-font-size-md"]);
    }
    expect(getComputedStyle(root.querySelector("[data-pay-invoice-text]")!).lineHeight).toBe(
      `${parseFloat(tokens["--wt-font-size-md"]) * 1.35}px`,
    );
    expect(inner(change!).borderLeftWidth).toBe("0px");
    expect(inner(change!).borderRightWidth).toBe("0px");
    const tap = document.createElement("div");
    tap.style.height = "var(--wt-tap-min)";
    host.appendChild(tap);
    const tapMin = tap.getBoundingClientRect().height;
    expect(tapMin).toBeGreaterThan(0);
    for (const button of [change!, receipt!])
      expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(tapMin);
    expect(receipt!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      line!.getBoundingClientRect().bottom,
    );
  });
});
