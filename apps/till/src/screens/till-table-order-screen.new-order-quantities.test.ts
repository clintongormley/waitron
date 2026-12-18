import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, pressTick } from "../widgets/test-helpers.js";
import type { TillBasket } from "../widgets/basket.js";
import type { SubmitDraftDetail } from "./till-table-order-screen.js";
import {
  ham,
  menuOf,
  mount,
  resized,
  showView,
  store,
} from "./till-table-order-screen.test-helpers.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe("New order quantities keep display separate from submission", () => {
  for (const locale of ["en", "es"] as const)
    for (const width of [390, 1280])
      for (const locked of [false, true]) {
        it(`${locale} at ${width}px shows the weighed row ${locked ? "read-only" : "editable"}`, async () => {
          setLocale(locale);
          await page.viewport(width, 900);
          const product = { ...ham, name: "Jamón 1.5, 2 small" };
          const { el, host } = await mount({ products: [product], menus: menuOf([product]) });
          host.style.width = "100%";
          await resized(el);
          const draft = store(el);
          draft.addProduct(product, "0.375", { note: "Cut 1.5, 2 small" });
          if (locked) draft.lockEdits();
          el.requestUpdate();
          await el.updateComplete;
          await showView(el, "order", { ifShown: true });
          const basket = el.shadowRoot!.querySelector<TillBasket>(
            "[data-draft-sections] till-basket",
          )!;
          await basket.updateComplete;
          const lead = basket.shadowRoot!.querySelector<HTMLElement>(".row-name .product-name")!;
          const quantity = basket.shadowRoot!.querySelector<HTMLElement>(".row-qty")!;
          expect(lead.checkVisibility()).toBe(true);
          expect(quantity.checkVisibility()).toBe(true);
          expect(lead.textContent).toBe("Jamón 1.5, 2 small");
          expect(lead.parentElement!.textContent!.trim()).toBe(
            locale === "es"
              ? "Jamón 1.5, 2 small\u00a00,375\u00a0kg"
              : "Jamón 1.5, 2 small\u00a00.375\u00a0kg",
          );
          expect(basket.shadowRoot!.textContent).toContain("Cut 1.5, 2 small");
          expect(draft.lines[0]!.quantity).toBe("0.375");
          expect(basket.shadowRoot!.querySelector(".stepper")).toBeNull();
          const submits: SubmitDraftDetail[] = [];
          el.addEventListener("submit-draft", (event) =>
            submits.push((event as CustomEvent<SubmitDraftDetail>).detail),
          );
          const send = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!;
          if (locked) {
            expect(send.hasAttribute("disabled")).toBe(true);
            expect(el.shadowRoot!.querySelector("[data-draft-select]")).toBeNull();
            expect(submits).toEqual([]);
          } else {
            await pressTick(el.shadowRoot!.querySelector<HTMLElement>("[data-draft-select]")!);
            await el.updateComplete;
            await userEvent.click(
              el.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="fire-selected"]')!,
            );
            expect(submits).toHaveLength(1);
            expect(submits[0]!.lines).toEqual([
              { menuItemId: "offer-jamon", quantity: "0.375", note: "Cut 1.5, 2 small" },
            ]);
            expect(submits[0]!.sent).toEqual([draft.lines[0]]);
            expect(draft.lines[0]!.quantity).toBe("0.375");
          }
        });
      }

  for (const locale of ["en", "es"] as const)
    for (const abbreviation of ["kg1.5, 2", ""]) {
      it(`${locale} drops trailing zeros from the text and keeps unit punctuation ${JSON.stringify(abbreviation)}`, async () => {
        setLocale(locale);
        const product = {
          ...ham,
          unit: {
            id: "fractional-unit",
            staffName: "Staff unit",
            staffAbbreviation: "su",
            name: { en: abbreviation, es: abbreviation },
            abbreviation: { en: abbreviation, es: abbreviation },
            precision: 3,
            hardwareUnit: null,
          },
        };
        const { el } = await mount({ products: [product], menus: menuOf([product]) });
        store(el).addProduct(product, "0.350");
        await el.updateComplete;
        const basket = el.shadowRoot!.querySelector<TillBasket>(
          "[data-draft-sections] till-basket",
        )!;
        await basket.updateComplete;
        expect(
          basket
            .shadowRoot!.querySelector(".row-qty")!
            .textContent!.trim()
            .replaceAll("\u00a0", " "),
        ).toBe(
          (locale === "es" ? "0,35" : "0.35") + (abbreviation === "" ? " su" : ` ${abbreviation}`),
        );
        expect(store(el).lines[0]!.quantity).toBe("0.350");
      });
    }

  it("at 390px a long unit wraps its quantity and leaves the dish's name room", async () => {
    await page.viewport(390, 900);
    const long = "millilitres of a prepared drink";
    const product = {
      ...ham,
      unit: {
        id: "long-unit",
        staffName: long,
        staffAbbreviation: long,
        name: { en: long, es: long },
        abbreviation: { en: long, es: long },
        precision: 3,
        hardwareUnit: null,
      },
    };
    const { el, host } = await mount({ products: [product], menus: menuOf([product]) });
    host.style.width = "100%";
    await resized(el);
    store(el).addProduct(product, "0.250");
    el.requestUpdate();
    await el.updateComplete;
    await showView(el, "order", { ifShown: true });
    const basket = el.shadowRoot!.querySelector<TillBasket>("[data-draft-sections] till-basket")!;
    await basket.updateComplete;
    const open = basket.shadowRoot!.querySelector(".draft-row-open")!.getBoundingClientRect();
    const quantity = document.createRange();
    quantity.selectNodeContents(basket.shadowRoot!.querySelector(".row-qty")!);
    const name = basket.shadowRoot!.querySelector(".row-text")!.getBoundingClientRect();
    const price = basket.shadowRoot!.querySelector(".row-price")!.getBoundingClientRect();
    expect(name.width).toBeGreaterThanOrEqual((price.left - open.left) / 2);
    expect(quantity.getClientRects().length).toBeGreaterThan(1);
    expect(quantity.getBoundingClientRect().right).toBeLessThanOrEqual(price.left);
  });
});
