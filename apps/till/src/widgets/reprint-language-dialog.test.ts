import { getCountryPack, resolveInstalledReceiptLanguageRules } from "@waitron/country-packs";
import { capitaliseFirst, contentLanguageCode } from "@waitron/shared";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { es } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import "./reprint-language-dialog.js";
import type {
  ReprintLanguageDetail,
  TillReprintLanguageDialog,
} from "./reprint-language-dialog.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const SPAIN = ["es-ES", "ca-ES", "gl-ES", "eu-ES"];

async function mountDialog(
  props: Partial<TillReprintLanguageDialog> = {},
): Promise<TillReprintLanguageDialog> {
  const { el } = await mountWidget<TillReprintLanguageDialog>("till-reprint-language-dialog", {
    languages: SPAIN,
    defaultLanguage: "ca-ES",
    ...props,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return el;
}

const radios = (el: TillReprintLanguageDialog) => [
  ...el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
];

const optionTexts = (el: TillReprintLanguageDialog) =>
  [...el.shadowRoot!.querySelectorAll("label")].map((label) => label.textContent!.trim());

const button = (el: TillReprintLanguageDialog, name: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-reprint-${name}]`)!;

function captured(el: TillReprintLanguageDialog) {
  const seen: { chose: ReprintLanguageDetail[]; cancelled: number } = { chose: [], cancelled: 0 };
  el.addEventListener("reprint-language-confirm", (event) =>
    seen.chose.push((event as CustomEvent<ReprintLanguageDetail>).detail),
  );
  el.addEventListener("reprint-language-cancel", () => (seen.cancelled += 1));
  return seen;
}

describe("till-reprint-language-dialog", () => {
  it.each([
    ["print", "table.bill_receipt", "refund_ack.print"],
    ["reprint", "reprint_language.title", "action.reprint"],
  ] as const)("offers each language by name to %s", async (purpose, title, act) => {
    const el = await mountDialog({ purpose });

    expect(el.shadowRoot!.querySelector("wt-dialog")!.heading).toBe(t(title));
    expect(button(el, "confirm").textContent!.trim()).toBe(t(act));
    expect(el.shadowRoot!.querySelector("legend")!.textContent!.trim()).toBe(
      t("reprint_language.legend"),
    );
    expect(optionTexts(el)).toEqual(["Spanish", "Catalan", "Galician", "Basque"]);
    expect(radios(el).map((radio) => [radio.name, radio.value])).toEqual(
      SPAIN.map((tag) => ["language", tag]),
    );
  });

  it("asks for the receipt's language, named by its heading alone, when choosing before a sale", async () => {
    setLocale("es-ES");
    const el = await mountDialog({ purpose: "receipt" });
    const seen = captured(el);

    expect(el.shadowRoot!.querySelector("wt-dialog")!.heading).toBe("Idioma del ticket");
    expect(el.shadowRoot!.querySelector("legend")).toBeNull();
    expect(el.shadowRoot!.querySelector("fieldset")!.getAttribute("aria-label")).toBe(
      "Idioma del ticket",
    );
    expect(button(el, "confirm").textContent!.trim()).toBe("Elegir");
    radios(el)[2]!.click();
    button(el, "confirm").click();

    expect(seen.chose).toEqual([{ language: "gl-ES" }]);
  });

  it("names the languages in the operator's language, capitalised to stand alone", async () => {
    setLocale("es-ES");
    const el = await mountDialog();

    expect(optionTexts(el)).toEqual(["Español", "Catalán", "Gallego", "Euskera"]);
  });

  it("starts on the language it is given", async () => {
    const el = await mountDialog({ defaultLanguage: "gl-ES" });

    expect(
      radios(el)
        .filter((radio) => radio.checked)
        .map((radio) => radio.value),
    ).toEqual(["gl-ES"]);
  });

  it("has the language it starts on focused", async () => {
    const el = await mountDialog({ defaultLanguage: "gl-ES" });

    expect(el.shadowRoot!.activeElement).toBe(radios(el).find((radio) => radio.value === "gl-ES"));
  });

  it("starts on the first language when the one it is given is not among them", async () => {
    const el = await mountDialog({ defaultLanguage: "en-GB" });

    expect(
      radios(el)
        .filter((radio) => radio.checked)
        .map((radio) => radio.value),
    ).toEqual(["es-ES"]);
  });

  it("reprints in the language chosen, and in the default when nothing else is chosen", async () => {
    const el = await mountDialog();
    const seen = captured(el);

    button(el, "confirm").click();
    radios(el)[0]!.click();
    button(el, "confirm").click();

    expect(seen.chose).toEqual([{ language: "ca-ES" }, { language: "es-ES" }]);
    expect(seen.cancelled).toBe(0);
  });

  it("keeps a radio's change to itself", async () => {
    const el = await mountDialog();
    const changes = vi.fn();
    el.shadowRoot!.addEventListener("change", changes);

    radios(el)[2]!.click();

    expect(radios(el)[2]!.checked).toBe(true);
    expect(changes).not.toHaveBeenCalled();
  });

  it("cancels from its button and on Escape without reprinting", async () => {
    const el = await mountDialog();
    const seen = captured(el);

    button(el, "cancel").click();
    const closed = new Promise((resolve) =>
      el
        .shadowRoot!.querySelector("wt-dialog")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;

    await vi.waitFor(() => expect(seen.cancelled).toBe(2));
    expect(seen.chose).toEqual([]);
  });

  it("keeps its choices and buttons inside the dialog on a 390px phone", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mountDialog();
      expect(window.innerWidth).toBe(390);
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!;
      const box = dialog.querySelector("dialog")!.getBoundingClientRect();
      expect(box.right).toBeLessThanOrEqual(390);
      for (const radio of radios(el))
        expect(radio.closest("label")!.getBoundingClientRect().right).toBeLessThanOrEqual(
          box.right,
        );
      for (const name of ["cancel", "confirm"])
        expect(button(el, name).getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
    } finally {
      await page.viewport(414, 896);
    }
  });
});

it.each([390, 1024])(
  "puts Cancelar at the window's left and Elegir at its right on the shared row, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const el = await mountDialog({ purpose: "receipt" });
    sizeActionsAsTheTill(el);
    const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(
      () => expectActionsSideBySide(row, [es["action.cancel"], es["action.choose"]]),
      5_000,
    );
    expect(row.querySelector('[slot="cancel"]')).toBe(button(el, "cancel"));
  },
);

it("names Valencian in the Spain pack's choices and confirms the exact tag", async () => {
  const { choices } = resolveInstalledReceiptLanguageRules({ country: "ES", area: "Valencia" });
  const el = await mountDialog({ languages: [...choices] });
  const seen = captured(el);
  expect(optionTexts(el)).toEqual(["Spanish", "Catalan", "Valencian", "Galician", "Basque"]);
  radios(el)
    .find((radio) => radio.value === "ca-ES-valencia")!
    .click();
  button(el, "confirm").click();
  expect(seen.chose).toEqual([{ language: "ca-ES-valencia" }]);
});

it.each(["receipt", "reprint"] as const)(
  "shows the pack's Galician names in the %s picker",
  async (purpose) => {
    const locale = "gl-ES";
    const { choices } = resolveInstalledReceiptLanguageRules({ country: "ES", area: "Valencia" });
    const names = getCountryPack("ES")!.contentLanguageNames!;
    setLocale(locale);
    const el = await mountDialog({ languages: [...choices], purpose });
    expect(optionTexts(el)).toEqual(
      choices.map((tag) => capitaliseFirst(names[contentLanguageCode(tag)]!.gl!, locale)),
    );
  },
);
