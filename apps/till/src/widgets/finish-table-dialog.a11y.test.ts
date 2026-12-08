import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  panelBackButton,
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  segmentedButton,
} from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import type { UnservedDish } from "../api/finish-table-types.js";
import "./finish-table-dialog.js";
import type { TillFinishTableDialog } from "./finish-table-dialog.js";

const originalWidth = innerWidth,
  originalHeight = innerHeight;
afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(originalWidth, originalHeight);
});
for (const locale of ["en-GB", "es-ES"]) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      it(`Finish table is accessible and fits ${locale}/${theme}/${width}`, async () => {
        setLocale(locale);
        await page.viewport(width, 844);
        expect(innerWidth).toBe(width);
        const names =
          locale === "en-GB"
            ? [
                "Flan with cream",
                "Croquettes with roasted vegetables and homemade mushroom sauce",
                "Coffee",
              ]
            : [
                "Flan con nata",
                "Croquetas con verduras asadas y salsa de champiñones casera",
                "Café",
              ];
        const dishes: UnservedDish[] = ["held", "started", "fired"].map((stage, index) => ({
          lineId: `line-${index}`,
          billId: "bill",
          billRevision: 7,
          name: names[index]!,
          quantity: index === 1 ? "2.000" : "1.000",
          context: {
            billStatus: "settled",
            stage: stage === "started" ? "started" : "not_started",
            components: [
              {
                id: `ticket-${index}`,
                lineId: `line-${index}`,
                state: stage === "started" ? "preparing" : "queued",
                firedAt: stage === "held" ? null : "2026-10-19T12:00:00Z",
                requestedAt: null,
                stationId: "station-1",
                quantity: "2.000",
                kitchenQuantity: "2.000",
                servedQuantity: "0.000",
                cancelledQuantity: "0.000",
              },
            ],
          },
        }));
        const { el, host } = await mountWidget<TillFinishTableDialog>(
          "till-finish-table-dialog",
          {
            dishes,
            refunds: { "line-0": "5.50", "line-1": "15.00", "line-2": "1.50" },
            reasons: [
              {
                id: "other",
                name: locale === "en-GB" ? "Other" : "Otro motivo",
                actions: ["cancel"],
                noteRequired: true,
                maxPercentBp: null,
                maxAmount: null,
                kind: "void",
              },
            ],
          },
          theme,
        );
        const root = el.shadowRoot!;
        const dialog = root.querySelector("wt-dialog")!;
        await dialog.updateComplete;
        expect(root.querySelector("wt-top-bar")!.subtitle).toBe(
          locale === "en-GB" ? "4 dishes not served" : "4 platos sin servir",
        );
        await expectNoA11yViolations(host);
        const confirm = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-confirm]")!;
        await userEvent.keyboard("{Tab}");
        confirm.click();
        await el.updateComplete;
        expect(root.querySelector("wt-form-actions")!.error).toBe("");
        await expectNoA11yViolations(host);
        const preparation = root.querySelector("wt-segmented-control")!;
        const question = page.getByRole("radiogroup", { name: t("cancel_item.preparation") });
        expect(
          page.getByRole("group", { name: t("cancel_item.preparation") }).elements(),
        ).toHaveLength(0);
        await expect.element(question).toHaveAttribute("aria-required", "true");
        await expect.element(question).toHaveAttribute("aria-invalid", "true");
        const yes = segmentedButton(root, "wt-segmented-control", "yes")!;
        await expect.poll(() => preparation.shadowRoot!.activeElement).toBe(yes);
        expect(yes.matches(":focus-visible")).toBe(true);
        const groupBounds = preparation
          .shadowRoot!.querySelector('[role="radiogroup"]')!
          .getBoundingClientRect();
        const message = preparation.shadowRoot!.querySelector("[data-error]")!;
        expect(groupBounds.width).toBeCloseTo(preparation.getBoundingClientRect().width);
        expect(message.getBoundingClientRect().top).toBeGreaterThanOrEqual(groupBounds.bottom);
        const labelBottom = root.querySelector("legend")!.getBoundingClientRect().bottom;
        const { outlineOffset, outlineWidth } = getComputedStyle(yes);
        expect(groupBounds.top - labelBottom).toBeGreaterThan(
          parseFloat(outlineOffset) + parseFloat(outlineWidth),
        );
        expect(message.textContent).toBe(
          locale === "en-GB" ? "Not answered" : es["finish_table.preparation_unanswered"],
        );
        await userEvent.click(
          page.elementLocator(segmentedButton(root, "wt-segmented-control", "no")!),
        );
        await expect.element(question).not.toHaveAttribute("aria-invalid");
        root.querySelector("wt-combobox")!.dispatchEvent(
          new CustomEvent("wt-change", {
            detail: { value: "other" },
            bubbles: true,
            composed: true,
          }),
        );
        await el.updateComplete;
        const note = root.querySelector("wt-input")!;
        await note.updateComplete;
        await userEvent.fill(
          page.elementLocator(note.shadowRoot!.querySelector("input")!),
          locale === "en-GB" ? "Guests left" : "Los clientes se han ido",
        );
        await el.updateComplete;
        expect(confirm.disabled).toBe(false);
        await expectNoA11yViolations(host);
        for (const selector of ["[data-close]", "[data-confirm]", "[data-collect]"]) {
          const button = root.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;
          await button.updateComplete;
          const bounds = (
            selector === "[data-close]"
              ? panelBackButton(button)
              : button.shadowRoot!.querySelector("button")!
          ).getBoundingClientRect();
          expect(bounds.width).toBeGreaterThan(40);
          expect(bounds.height).toBeGreaterThan(30);
          expect(bounds.left).toBeGreaterThanOrEqual(0);
          expect(bounds.right).toBeLessThanOrEqual(width);
          expect(bounds.top).toBeGreaterThanOrEqual(0);
          expect(bounds.bottom).toBeLessThanOrEqual(844);
        }
        const nativeDialog = dialog.shadowRoot!.querySelector("dialog")!;
        expect(nativeDialog.scrollWidth).toBeLessThanOrEqual(nativeDialog.clientWidth + 1);
        await page.screenshot({
          path: `__screenshots__/a773-finish/finish-${locale}-${theme}-${width}.png`,
        });
        el.busy = true;
        await el.updateComplete;
        await expect.element(page.elementLocator(yes)).toBeDisabled();
        await expectNoA11yViolations(host);
        el.busy = false;
        el.collectPending = true;
        el.confirmationLocked = true;
        await el.updateComplete;
        await expect.element(page.elementLocator(yes)).toBeDisabled();
        expect(confirm.disabled).toBe(true);
        expect(
          root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-collect]")!.disabled,
        ).toBe(false);
        await expectNoA11yViolations(host);
        el.collectPending = false;
        el.confirmationLocked = false;
        el.refusal = locale === "en-GB" ? "Try again" : "Vuelve a intentarlo";
        el.refunds = {};
        el.refundAtTill = true;
        await el.updateComplete;
        expect(root.querySelector('input[name="refund"]')).toBeNull();
        await expectNoA11yViolations(host);
      });
    }
  }
}

for (const [theme, refunded] of [
  ["light", true],
  ["light", false],
  ["dark", true],
  ["dark", false],
] as const) {
  it(`Finish table with a dish given free is accessible in ${theme}, refunded ${refunded}`, async () => {
    setLocale("es-ES");
    const dish = (lineId: string, name: string): UnservedDish => ({
      lineId,
      billId: "bill",
      billRevision: 7,
      name,
      quantity: "1.000",
      context: {
        billStatus: "settled",
        stage: "not_started",
        components: [
          {
            id: `ticket-${lineId}`,
            lineId,
            state: "queued",
            firedAt: null,
            requestedAt: null,
            stationId: "station-1",
            quantity: "1.000",
            kitchenQuantity: "1.000",
            servedQuantity: "0.000",
            cancelledQuantity: "0.000",
          },
        ],
      },
    });
    const { el, host } = await mountWidget<TillFinishTableDialog>(
      "till-finish-table-dialog",
      {
        dishes: [dish("salad", "Ensalada"), dish("water", "Agua mineral")],
        refunds: { salad: "8.33", water: "1.67" },
        freeItems: { water: refunded ? ["salad"] : [] },
        reasons: [],
      },
      theme,
    );
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll('input[name="refund"]')).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("[data-free]")!.textContent!.trim()).toBe(
      refunded
        ? "Por invitación: se devuelve con los platos pagados"
        : "Por invitación: no se devuelve dinero",
    );
    await expectNoA11yViolations(host);
  });
}
