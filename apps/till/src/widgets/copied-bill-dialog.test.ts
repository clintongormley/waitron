import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import type { MouseDragOptions, TouchGesture } from "@waitron/ui/src/vitest-pointer-gestures.js";
import { catalogues, en, es, type StringKey } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import { askIfPaid, type CopiedBill, type TillCopiedBillDialog } from "./copied-bill-dialog.js";
import {
  cleanupWidgets,
  expectSlidesAway,
  mountWidget,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { dialogOpenUnder } from "./track-dialog.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    mouseDrag: (selectors: string[], options?: MouseDragOptions) => Promise<void>;
    touchGesture: (gesture: TouchGesture) => Promise<void>;
    parkTouch: () => Promise<void>;
  }
}

beforeEach(() => setLocale("en"));
afterEach(async () => {
  await commands.parkTouch();
  cleanupWidgets();
  setLocale("en");
  await page.viewport(414, 896);
});

type Button = HTMLElementTagNameMap["wt-button"];
type Input = HTMLElementTagNameMap["wt-input"];
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();

async function ask(bill: CopiedBill = { label: "Table 9" }, signal?: AbortSignal) {
  const { el: host } = await mountWidget<HTMLDivElement>("div", {});
  const reply = askIfPaid(host, bill, signal);
  const answer = reply.then((replied) => replied && replied.answer);
  const sheet = host.querySelector<TillCopiedBillDialog>("till-copied-bill-dialog")!;
  await sheet.updateComplete;
  await sheet.shadowRoot!.querySelector("wt-step-sheet")?.updateComplete;
  const one = <T extends HTMLElement = HTMLElement>(selector: string) =>
    sheet.shadowRoot!.querySelector<T>(selector)!;
  const press = async (selector: string) => {
    one<Button>(selector).click();
    await sheet.updateComplete;
  };
  return { host, sheet, reply, answer, one, press };
}

function deepActive(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

const nativeDialog = (sheet: TillCopiedBillDialog) =>
  sheet
    .shadowRoot!.querySelector("wt-step-sheet")!
    .shadowRoot!.querySelector("wt-dialog")!
    .shadowRoot!.querySelector("dialog")!;

const accessibleName = (sheet: TillCopiedBillDialog) =>
  nativeDialog(sheet).getAttribute("aria-label");

async function type(field: Input, value: string) {
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
}

describe("askIfPaid", () => {
  it("draws the explanation just below an online order's few dishes, with every button on the screen", async () => {
    await page.viewport(390, 844);
    const dish = { quantity: "0.200", unitName: { en: "kg" }, hardwareUnit: "kg" as const };
    const items = ["Ham", "Cheese"].map((name) => ({ name, ...dish, note: null, extras: [] }));
    const collection = { items, payBy: null, timeZone: "Europe/Madrid" };
    const { sheet, one } = await ask({ label: "Lucy", collection, step: "number" });
    await slidIn(nativeDialog(sheet));
    const last = [...sheet.shadowRoot!.querySelectorAll("[data-preview-dish]")].at(-1)!;
    const gap =
      one("[data-copied-body]").getBoundingClientRect().top - last.getBoundingClientRect().bottom;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(24);
    expect(one("[data-copied-back]").getBoundingClientRect().bottom).toBeLessThanOrEqual(844);
  });

  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
    "fits the unpaid choice on one line on a phone in %s",
    async (locale) => {
      await page.viewport(390, 844);
      await usePhoneFont();
      setLocale(locale);
      const { host, one } = await ask();
      sizeActionsAsTheTill(host);
      const label = one("[data-copied-normal]");
      const translation = locale === "ca-ES-valencia" ? "ca-ES" : locale;
      expect(text(label)).toBe(catalogues[translation]!["copied_bill.normal"]);
      const range = document.createRange();
      range.selectNodeContents(label);
      expect(range.getClientRects()).toHaveLength(1);
    },
  );

  it("opens on the sheet and reaches the unpaid choice with Tab", async () => {
    const { sheet, one } = await ask();
    await slidIn(nativeDialog(sheet));
    expect(deepActive()).toBe(one("wt-step-sheet").shadowRoot!.querySelector('[part="sheet"]'));
    await userEvent.keyboard("{Tab}");
    expect(deepActive()).toBe(one("[data-copied-normal]").shadowRoot!.querySelector("button"));
  });

  it("asks whether the table has paid, and Not paid answers normal and takes the sheet away", async () => {
    const { host, one, press, answer } = await ask();

    expect(text(one("[data-copied-heading]"))).toBe("Has this table paid?");
    expect(text(one("[data-copied-body]"))).toBe(
      "This bill came from the copy this box started from. It may have been paid on the old box after that.",
    );
    expect(text(one("[data-copied-normal]"))).toBe("Not paid: treat as a normal bill");
    sizeActionsAsTheTill(host);
    expect(
      getComputedStyle(one<Button>("[data-copied-normal]").shadowRoot!.querySelector("button")!)
        .fontSize,
    ).toBe("16px");
    expect(one<Button>("[data-copied-normal]").variant).toBe("primary");
    expect(text(one("[data-copied-paid]"))).toBe("Paid on the old box");
    expect(one<Button>("[data-copied-paid]").variant).toBe("secondary");
    expect(text(one("[data-copied-back]"))).toBe("Back to the bill");
    expect(one<Button>("[data-copied-back]").variant).toBe("ghost");

    await press("[data-copied-normal]");
    await expect(answer).resolves.toEqual({ answer: "normal" });
    expect(host.querySelector("till-copied-bill-dialog")).toBeNull();
  });

  it("offers no Paid on the old box on a reopened bill, and Not paid still answers normal", async () => {
    const { one, press, answer } = await ask({ label: "Table 9", reopened: true });

    expect(one("[data-copied-paid]")).toBeNull();
    expect(text(one("[data-copied-back]"))).toBe("Back to the bill");
    await press("[data-copied-normal]");
    await expect(answer).resolves.toEqual({ answer: "normal" });
  });

  it("Paid on the old box asks for the invoice number, filled with the bill's, and sends it trimmed", async () => {
    const { one, press, answer } = await ask({ label: "Table 9", invoiceNumber: "T1-000415" });

    await press("[data-copied-paid]");
    expect(text(one("[data-copied-heading]"))).toBe("Paid on the old box");
    expect(text(one("[data-copied-body]"))).toBe(
      "The guests' receipt shows the old box's invoice number.",
    );
    const field = one<Input>("wt-input");
    expect(field.name).toBe("oldInvoiceNumber");
    expect(field.label).toBe("Invoice number");
    expect(field.value).toBe("T1-000415");
    expect(text(one("[data-copied-close]"))).toBe("Close as paid on the old box");
    expect(one<Button>("[data-copied-close]").variant).toBe("primary");
    expect(text(one("[data-copied-unknown]"))).toBe("Not known");
    expect(one<Button>("[data-copied-unknown]").variant).toBe("secondary");
    expect(text(one("[data-copied-back]"))).toBe("Back");

    await type(field, "  T1-000416 ");
    await press("[data-copied-close]");
    await expect(answer).resolves.toEqual({
      answer: "paid_on_old_box",
      oldInvoiceNumber: "T1-000416",
    });
  });

  it.each(["ca-ES", "ca-ES-valencia"])(
    "asks for the copied bill’s invoice number in %s",
    async (locale) => {
      setLocale(locale);
      const { one, press } = await ask();
      const heading = text(one("[data-copied-heading]"));
      const paid = text(one("[data-copied-paid]"));
      expect(heading).toBe(t("copied_bill.heading", locale));
      expect(heading).not.toBe(en["copied_bill.heading"]);
      expect(paid).toBe(t("copied_bill.paid", locale));
      expect(paid).not.toBe(en["copied_bill.paid"]);
      await press("[data-copied-paid]");
      const label = one<Input>("wt-input").label;
      expect(label).toBe(t("copied_bill.number_label", locale));
      expect(label).not.toBe(en["copied_bill.number_label"]);
    },
  );

  it("names the sheet by its heading and the bill, on both steps", async () => {
    const { sheet, press } = await ask({ label: "Bill 1" });
    expect(accessibleName(sheet)).toBe("Has this table paid? — Bill 1");
    await press("[data-copied-paid]");
    expect(accessibleName(sheet)).toBe("Paid on the old box — Bill 1");
  });

  it("names the sheet by its heading alone when the bill has no name", async () => {
    const { sheet } = await ask({ label: "" });
    expect(accessibleName(sheet)).toBe("Has this table paid?");
  });

  it("takes no more than the box keeps of an old invoice number", async () => {
    const { one, press } = await ask();
    await press("[data-copied-paid]");
    expect(one<Input>("wt-input").maxlength).toBe(60);
  });

  it("hands back the number typed, so a refused answer can open on it again", async () => {
    const first = await ask({ label: "Table 9", invoiceNumber: "T1-000415" });
    await first.press("[data-copied-paid]");
    await type(first.one<Input>("wt-input"), "T1-000499");
    await first.sheet.updateComplete;
    await first.press("[data-copied-unknown]");
    await expect(first.reply).resolves.toEqual({
      answer: { answer: "paid_on_old_box", oldInvoiceNumber: null },
      number: "T1-000499",
    });

    const again = await ask({
      label: "Table 9",
      invoiceNumber: "T1-000415",
      step: "number",
      number: "T1-000499",
      numberError: "Use at most 60 characters",
    });
    expect(text(again.one("[data-copied-heading]"))).toBe("Paid on the old box");
    expect(again.one<Input>("wt-input").value).toBe("T1-000499");
    expect(again.one<Input>("wt-input").error).toBe("Use at most 60 characters");
    expect(again.sheet.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
    expect(again.one<Button>("[data-copied-close]").disabled).toBe(false);

    await type(again.one<Input>("wt-input"), "T1-000500");
    await again.sheet.updateComplete;
    expect(again.one<Input>("wt-input").error).toBe("");
    expect(again.one<Button>("[data-copied-close]").disabled).toBe(false);
  });

  it.each([
    ["question", "[data-copied-normal]"],
    ["number", "[data-copied-close]"],
  ] as const)(
    "on the %s step, draws a refusal naming no field on its own line just above the buttons",
    async (step, first) => {
      const { sheet, one } = await ask({
        label: "Table 9",
        step,
        refusal: "This bill has received payments.",
      });
      const said = sheet.shadowRoot!.querySelector<HTMLElement>('[role="alert"]')!;
      expect(text(said)).toBe("This bill has received payments.");
      await slidIn(nativeDialog(sheet));
      const line = said.getBoundingClientRect();
      expect(line.top - said.previousElementSibling!.getBoundingClientRect().bottom).toBeCloseTo(
        16,
        0,
      );
      expect(one(first).getBoundingClientRect().top - line.bottom).toBeCloseTo(12, 0);
      expect(said.nextElementSibling).toBe(one(first));
      expect(said.compareDocumentPosition(one("[data-copied-body]"))).toBe(
        Node.DOCUMENT_POSITION_PRECEDING,
      );
      expect(said.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        one(first).getBoundingClientRect().top,
      );
      expect(said.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        one("[data-copied-body]").getBoundingClientRect().bottom,
      );
    },
  );

  it("hands back no number when the number step never opened", async () => {
    const { press, reply } = await ask();
    await press("[data-copied-normal]");
    await expect(reply).resolves.toEqual({ answer: { answer: "normal" } });
  });

  it("closes, answering nothing, when its signal is aborted", async () => {
    const stop = new AbortController();
    const { host, answer } = await ask({ label: "Table 9" }, stop.signal);
    stop.abort();
    await expect(answer).resolves.toBeNull();
    expect(host.querySelector("till-copied-bill-dialog")).toBeNull();
  });

  it("puts focus in the field when the number step opens", async () => {
    const { one, press } = await ask();
    await press("[data-copied-paid]");
    expect(deepActive()).toBe(one<Input>("wt-input").shadowRoot!.querySelector("input"));
  });

  it("Enter in the field sends the typed number, trimmed", async () => {
    const { one, press, answer } = await ask();
    await press("[data-copied-paid]");
    await type(one<Input>("wt-input"), "  T1-000416 ");
    await userEvent.keyboard("{Enter}");
    await expect(answer).resolves.toEqual({
      answer: "paid_on_old_box",
      oldInvoiceNumber: "T1-000416",
    });
  });

  it("Enter in an empty field, or one of spaces, sends nothing", async () => {
    const { sheet, one, press, answer } = await ask();
    const settled = vi.fn();
    void answer.then(settled);
    await press("[data-copied-paid]");
    await userEvent.keyboard("{Enter}");
    await type(one<Input>("wt-input"), "   ");
    await userEvent.keyboard("{Enter}");
    await sheet.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(settled).not.toHaveBeenCalled();
    expect(one("wt-input")).not.toBeNull();
  });

  it("keeps a typed number across Back and Paid on the old box again", async () => {
    const { sheet, one, press } = await ask({ label: "Table 9", invoiceNumber: "T1-000415" });
    await press("[data-copied-paid]");
    await type(one<Input>("wt-input"), "T1-000499");
    await sheet.updateComplete;
    await press("[data-copied-back]");
    await press("[data-copied-paid]");
    expect(one<Input>("wt-input").value).toBe("T1-000499");
  });

  it("Back from the number puts focus on Paid on the old box", async () => {
    const { one, press } = await ask();
    await press("[data-copied-paid]");
    await press("[data-copied-back]");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const paid = one<Button>("[data-copied-paid]");
    const active = deepActive();
    expect(active === paid || paid.shadowRoot!.contains(active)).toBe(true);
  });

  it("keeps Close as paid quiet until a number is typed, spaces not counting", async () => {
    const { sheet, one, press, answer } = await ask();
    await press("[data-copied-paid]");
    const field = one<Input>("wt-input");
    expect(field.value).toBe("");
    const close = () => one<Button>("[data-copied-close]");
    expect(close().variant).toBe("secondary");
    expect(close().disabled).toBe(true);

    await type(field, "   ");
    await sheet.updateComplete;
    expect(close().disabled).toBe(true);

    await type(field, "T1-000415");
    await sheet.updateComplete;
    expect(close().variant).toBe("primary");
    expect(close().disabled).toBe(false);
    await press("[data-copied-close]");
    await expect(answer).resolves.toEqual({
      answer: "paid_on_old_box",
      oldInvoiceNumber: "T1-000415",
    });
  });

  it("Not known sends no number", async () => {
    const { press, answer } = await ask({ label: "Table 9", invoiceNumber: "T1-000415" });
    await press("[data-copied-paid]");
    await press("[data-copied-unknown]");
    await expect(answer).resolves.toEqual({ answer: "paid_on_old_box", oldInvoiceNumber: null });
  });

  it("Back from the number returns to the question, and Back to the bill answers nothing", async () => {
    const { host, one, press, answer } = await ask();
    await press("[data-copied-paid]");
    await press("[data-copied-back]");
    expect(text(one("[data-copied-heading]"))).toBe("Has this table paid?");
    expect(one("wt-input")).toBeNull();

    await press("[data-copied-back]");
    await expect(answer).resolves.toBeNull();
    expect(host.querySelector("till-copied-bill-dialog")).toBeNull();
  });

  it("Escape answers nothing, on the question and on the number", async () => {
    const first = await ask();
    first.one<Button>("[data-copied-normal]").focus();
    await userEvent.keyboard("{Escape}");
    await expect(first.answer).resolves.toBeNull();

    const second = await ask();
    await second.press("[data-copied-paid]");
    second.one<Input>("wt-input").focus();
    await userEvent.keyboard("{Escape}");
    await expect(second.answer).resolves.toBeNull();
  });

  it.each([
    ["slides away", false],
    ["goes at once", true],
  ] as const)("Escape answers nothing at once, and the sheet %s", async (_, reduced) => {
    await commands.emulateReducedMotion(reduced);
    onTestFinished(() => commands.emulateReducedMotion(false));
    const { host, sheet, answer } = await ask();
    sheet.style.setProperty("--wt-duration-move", "9s");
    const native = nativeDialog(sheet);
    await slidIn(native);
    await userEvent.keyboard("{Escape}");
    await expect(answer).resolves.toBeNull();
    expect(native.matches(":modal")).toBe(false);
    if (reduced) {
      expect(host.querySelector("till-copied-bill-dialog")).toBeNull();
      return;
    }
    await expectSlidesAway(sheet);
  });

  it("speaks Spanish", async () => {
    setLocale("es");
    const { one, press } = await ask();
    const spanish = (key: StringKey) => {
      expect(es[key], key).not.toBe(en[key]);
      return es[key];
    };
    expect(text(one("[data-copied-heading]"))).toBe(spanish("copied_bill.heading"));
    expect(text(one("[data-copied-body]"))).toBe(spanish("copied_bill.body"));
    expect(text(one("[data-copied-normal]"))).toBe(spanish("copied_bill.normal"));
    expect(text(one("[data-copied-paid]"))).toBe(spanish("copied_bill.paid"));
    expect(text(one("[data-copied-back]"))).toBe(spanish("copied_bill.back"));

    await press("[data-copied-paid]");
    expect(text(one("[data-copied-heading]"))).toBe(spanish("copied_bill.paid"));
    expect(text(one("[data-copied-body]"))).toBe(spanish("copied_bill.number_body"));
    expect(one<Input>("wt-input").label).toBe(spanish("copied_bill.number_label"));
    expect(text(one("[data-copied-close]"))).toBe(spanish("copied_bill.close"));
    expect(text(one("[data-copied-unknown]"))).toBe(spanish("copied_bill.unknown"));
    expect(text(one("[data-copied-back]"))).toBe(spanish("action.back"));
  });

  describe("closing like Back by tapping outside", () => {
    const VEILED = "[data-test-veiled]";
    const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

    it("a tap on the veiled bill answers nothing; a tap on the sheet does not", async () => {
      await page.viewport(414, 1400);
      const { answer, host, sheet } = await ask();
      host.insertAdjacentHTML(
        "beforeend",
        '<div data-test-veiled style="position:fixed;inset:0 auto auto 0;width:40px;height:40px"></div>',
      );
      const settled = vi.fn();
      void answer.then(settled);

      await slidIn(nativeDialog(sheet));
      await commands.mouseDrag(["till-copied-bill-dialog [data-copied-body]"]);
      await settle();
      expect(settled, "a tap on the sheet").not.toHaveBeenCalled();
      await commands.mouseDrag([VEILED]);
      await expect(answer).resolves.toBeNull();
    });
  });

  it("swiping the shared handle backs out and hands focus to the bill", async () => {
    const { el: host } = await mountWidget<HTMLDivElement>("div", {});
    const opener = document.createElement("button");
    host.append(opener);
    opener.focus();
    const answer = askIfPaid(host, { label: "Table 9" });
    await host.querySelector("till-copied-bill-dialog")!.updateComplete;
    expect(dialogOpenUnder(host)).toBe(true);

    const shared = host
      .querySelector("till-copied-bill-dialog")!
      .shadowRoot!.querySelector("wt-step-sheet");
    expect(shared?.open).toBe(true);
    await shared!.updateComplete;
    await slidIn(nativeDialog(host.querySelector("till-copied-bill-dialog")!));
    const handle = 'till-copied-bill-dialog wt-step-sheet [part="handle"]';
    await commands.touchGesture({ at: handle, moveBy: { x: 0, y: 80 } });
    await expect(answer).resolves.toBeNull();
    expect(dialogOpenUnder(host)).toBe(false);
    expect(deepActive()).toBe(opener);
  });

  it("lets staff scroll a long refusal without dismissing the question", async () => {
    await page.viewport(390, 420);
    const { sheet, one, press, answer } = await ask({
      label: "Table 9",
      refusal: "This bill has received payments. ".repeat(12),
    });
    const rows = one("wt-step-sheet").shadowRoot!.querySelector<HTMLElement>('[part="rows"]')!;
    await slidIn(nativeDialog(sheet));
    await commands.touchGesture({
      at: "till-copied-bill-dialog [data-copied-body]",
      moveBy: { x: 0, y: -70 },
    });
    await expect.poll(() => rows.scrollTop).toBeGreaterThan(0);
    await commands.touchGesture({
      at: 'till-copied-bill-dialog [role="alert"]',
      moveBy: { x: 0, y: 70 },
    });
    await press("[data-copied-normal]");
    await expect(answer).resolves.toEqual({ answer: "normal" });
  });

  it("paints the sheet, its words and its Back link from their tokens", async () => {
    const { host, one, press } = await ask();
    const tokens = {
      "--wt-color-surface": "rgb(1, 2, 3)",
      "--wt-color-text": "rgb(4, 5, 6)",
      "--wt-color-primary-text": "rgb(10, 11, 12)",
      "--wt-font-size-lg": "19px",
      "--wt-font-size-md": "15px",
    };
    const themed = host.parentElement!;
    for (const [token, value] of Object.entries(tokens)) themed.style.setProperty(token, value);

    const surface = one("wt-step-sheet").shadowRoot!.querySelector('[part="sheet"]')!;
    expect(getComputedStyle(surface).backgroundColor).toBe(tokens["--wt-color-surface"]);
    expect(getComputedStyle(one("[data-copied-heading]")).fontSize).toBe(
      tokens["--wt-font-size-lg"],
    );
    const body = getComputedStyle(one("[data-copied-body]"));
    expect(body.color).toBe(tokens["--wt-color-text"]);
    expect(body.fontSize).toBe(tokens["--wt-font-size-md"]);
    const back = one<Button>("[data-copied-back]").shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(back).color).toBe(tokens["--wt-color-primary-text"]);

    await press("[data-copied-paid]");
    expect(getComputedStyle(one("[data-copied-heading]")).fontSize).toBe(
      tokens["--wt-font-size-lg"],
    );
    expect(getComputedStyle(one("[data-copied-body]")).fontSize).toBe(tokens["--wt-font-size-md"]);
  });
});
