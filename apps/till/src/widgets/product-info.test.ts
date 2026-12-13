import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import type { TillProduct } from "../api/menu-api.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import type { TillProductInfo } from "./product-info.js";
import "./product-info.js";

afterEach(cleanupWidgets);

const product: TillProduct = {
  id: "soup",
  name: "Staff soup",
  customerName: { en: "Customer soup" },
  kitchenName: "Kitchen soup",
  unitPrice: "4.00",
  category: null,
  allergens: null,
};

it.each([390, 1024])(
  "puts Close at the window's left and Add at its right on the shared row, in Spanish, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const { el } = await mountWidget<TillProductInfo>("till-product-info", { product });
    sizeActionsAsTheTill(el);
    const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(
      () => expectActionsSideBySide(row, [es["equipment.close"], es["product_info.add"]]),
      5_000,
    );
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-close]"));
  },
);
