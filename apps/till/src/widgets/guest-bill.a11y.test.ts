import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WtLanguageChooser } from "@waitron/ui";
import { currentLocale, setLocale } from "../i18n/t.js";
import { guestBillView } from "../state/guest-bill.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./guest-bill.js";
import type { TillGuestBill } from "./guest-bill.js";

const originalLocale = currentLocale();

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const view = guestBillView({
  lines: [
    {
      customerName: "Beef burger",
      name: "Burg. beef",
      id: "b1",
      lineNo: 1,
      stationId: null,
      changesAfterSending: null,
      movable: true,
      productId: "burger",
      parentProductId: null,
      parentLineNo: null,
      quantity: "1.000",
      unitPrecision: 0,
      unitPriceGross: "14.50",
      servedAt: null,
      courseId: null,
      sentAt: null,
      firedAt: null,
      state: null,
      groupId: null,
      note: null,
      listId: null,
      menuItemId: null,
      portion: true,
    },
  ],
  discounts: [
    {
      id: "d1",
      target: { kind: "line", lineId: "b1" },
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      takes: "1.45",
      holds: "yes",
      origin: "given",
      reasonName: "Regular",
    },
  ],
  receiptTradingName: "Casa Delgado",
  legalName: "Delgado e Hijos SL",
  table: "4",
  openedAt: "2026-11-26T20:58:00.000Z",
  languages: ["es-ES", "en-GB"],
  language: "es-ES",
  balance: null,
});

describe.each(["light", "dark"] as const)("till-guest-bill a11y (%s theme)", (theme) => {
  it("has no violations, and marks the guest's part with the guest's language", async () => {
    const { el, host } = await mountWidget<TillGuestBill>("till-guest-bill", { view }, theme);
    await expectNoA11yViolations(host);
    const guest = [...el.shadowRoot!.querySelectorAll("[lang]")].map((node) =>
      node.getAttribute("lang"),
    );
    expect(guest.length).toBeGreaterThanOrEqual(3);
    expect(new Set(guest)).toEqual(new Set(["es-ES"]));
  });
});

it("gives the pill and Skip tap boxes at least 44 px tall", async () => {
  const { el } = await mountWidget<TillGuestBill>("till-guest-bill", { view });
  const chooser = el.shadowRoot!.querySelector<WtLanguageChooser>("wt-language-chooser")!;
  await chooser.updateComplete;
  const pill = chooser.shadowRoot!.querySelector<HTMLElement>('[data-test="lang-trigger"]')!;
  const skip = el.shadowRoot!.querySelector<HTMLElement>("[data-guest-skip]")!;
  for (const target of [pill, skip]) {
    const button = target.shadowRoot!.querySelector("button")!;
    expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  }
});
