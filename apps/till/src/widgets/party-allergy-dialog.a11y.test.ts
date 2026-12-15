import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { AllergyDish, PartyAllergyRead } from "@waitron/module";
import { cleanupWidgets, expectNoA11yViolations, mountWidget, measured } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { TillPartyAllergyDialog } from "./party-allergy-dialog.js";
async function capture(el: TillPartyAllergyDialog, name: string) {
  await measured();
  const shared = el.shadowRoot!.querySelector("wt-delete-dialog");
  await shared?.updateComplete;
  const sheet = el.shadowRoot!.querySelector("wt-step-sheet")!;
  await sheet.updateComplete;
  const dialog =
    shared?.shadowRoot?.querySelector("wt-modal") ??
    (el.shadowRoot!.querySelector("wt-dialog") ?? sheet.shadowRoot!.querySelector("wt-dialog"))!;
  await dialog.updateComplete;
  const box = dialog.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.right).toBeLessThanOrEqual(window.innerWidth + 1);
  await page.screenshot({ path: `../../__screenshots__/a669-dialog/${name}.png` });
}
const original = currentLocale();
afterEach(async () => {
  cleanupWidgets();
  setLocale(original);
  await page.viewport(1280, 768);
});
async function click(el: TillPartyAllergyDialog, selector: string) {
  const root = el.shadowRoot!.querySelector("wt-delete-dialog")?.shadowRoot ?? el.shadowRoot!;
  await userEvent.click(page.elementLocator(root.querySelector<HTMLElement>(selector)!));
  await el.updateComplete;
}
async function enterGuest(el: TillPartyAllergyDialog, name: string) {
  const field = el.shadowRoot!.querySelector("wt-input")!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), name);
}
function dish(
  id: string,
  name: string,
  allergens: AllergyDish["allergens"],
  quantity = "1",
): AllergyDish {
  return {
    line: { kind: "draft", id },
    billId: "b",
    name,
    quantity,
    allergens,
    extras: [],
    sentAt: null,
    offeredBefore: false,
  };
}
for (const width of [390, 1024])
  for (const theme of ["light", "dark"] as const)
    for (const locale of ["en", "es"] as const) {
      it(`allergy question, guests, kinds, error and ticking accessible in ${locale}/${theme}/${width}`, async () => {
        await page.viewport(width, 900);
        setLocale(locale);
        const gluten = { kinds: ["wheat" as const] };
        const view: PartyAllergyRead = {
          partyId: "p",
          snapshot: {
            answer: null,
            revision: 0,
            guests: [],
            ticks: [],
            changedAt: null,
            changedBy: null,
          },
          dishes: [
            dish(
              "croquettes",
              locale === "en" ? "Croquettes" : "Croquetas",
              { gluten, eggs: {}, milk: {} },
              "2",
            ),
            dish("steak", locale === "en" ? "Steak" : "Entrecot", { milk: {} }),
            dish("salad", locale === "en" ? "Salad" : "Ensalada", { mustard: {} }),
            dish("burger", locale === "en" ? "Burger" : "Hamburguesa", {
              gluten,
              eggs: {},
              sesame: {},
            }),
          ],
        };
        const { el, host } = await mountWidget<TillPartyAllergyDialog>(
          "till-party-allergy-dialog",
          { view, scopeKey: "a" },
          theme,
        );
        await expectNoA11yViolations(host);
        await capture(el, `question-${locale}-${theme}-${width}`);
        await click(el, "[data-allergies]");
        await expectNoA11yViolations(host);
        await enterGuest(el, "May");
        await click(el, '[data-code="gluten"]');
        await expectNoA11yViolations(host);
        await click(el, "[data-primary]");
        await expectNoA11yViolations(host);
        await capture(el, `guest-error-${locale}-${theme}-${width}`);
        await click(el, '[data-code="gluten"]');
        await click(el, '[data-code="milk"]');
        await capture(el, `guests-${locale}-${theme}-${width}`);
        await click(el, "[data-add]");
        await enterGuest(el, "Tom");
        await click(el, '[data-code="eggs"]');
        await click(el, '[data-code="nuts"]');
        await click(el, '[data-kind="almonds"]');
        await expectNoA11yViolations(host);
        await capture(el, `previous-guest-${locale}-${theme}-${width}`);
        await click(el, "[data-primary]");
        await click(el, '[data-tick="0:1"]');
        await click(el, '[data-tick="0:2"]');
        await expectNoA11yViolations(host);
        await capture(el, `first-dishes-${locale}-${theme}-${width}`);
        await click(el, "[data-primary]");
        await click(el, '[data-tick="1:3"]');
        await expectNoA11yViolations(host);
        await capture(el, `second-dishes-${locale}-${theme}-${width}`);
        await click(el, "[data-primary]");
        expect(el.shadowRoot!.querySelector("[data-primary]")!.textContent).toContain(
          t("allergy.anyway"),
        );
        const send = el.shadowRoot!.querySelector<HTMLElement>("[data-primary]")!;
        expect(send.getAttribute("variant")).toBe("primary");
        const actions = send.closest("wt-foot-button-bar")!;
        await measured();
        expect(send.getBoundingClientRect().top).toBeCloseTo(
          actions.querySelector("[data-back]")!.getBoundingClientRect().top,
        );
        const label = document.createRange();
        label.selectNodeContents(send);
        expect(label.getClientRects()).toHaveLength(1);
        await expectNoA11yViolations(host);
        await capture(el, `alert-${locale}-${theme}-${width}`);
        el.fieldRefusal = { guestIndex: 0, field: "who", message: t("allergy.who_invalid") };
        await el.updateComplete;
        await expectNoA11yViolations(host);
        await capture(el, `refusal-${locale}-${theme}-${width}`);
        el.fieldRefusal = null;
        el.scopeKey = "later";
        el.view = {
          ...view,
          snapshot: {
            answer: "allergies",
            revision: 1,
            guests: [
              { id: "may", position: 0, who: "May", allergens: { milk: {} }, note: null },
              {
                id: "tom",
                position: 1,
                who: "Tom",
                allergens: { eggs: {}, nuts: { kinds: ["almonds"] } },
                note: null,
              },
            ],
            ticks: [],
            changedAt: null,
            changedBy: null,
          },
          dishes: [
            ...view.dishes.map((row) => ({ ...row, offeredBefore: true })),
            dish("cake", locale === "en" ? "Cheesecake" : "Tarta de queso", {
              gluten,
              eggs: {},
              milk: {},
            }),
            dish("sorbet", locale === "en" ? "Lemon sorbet" : "Sorbete de limón", {}),
          ],
        };
        await el.updateComplete;
        expect(el.shadowRoot!.querySelectorAll("[data-dish]")).toHaveLength(2);
        await click(el, '[data-tick="0:1"]');
        await expectNoA11yViolations(host);
        await capture(el, `later-send-${locale}-${theme}-${width}`);
      });
      it(`allergy editor, deletion confirmation and empty answer accessible in ${locale}/${theme}/${width}`, async () => {
        await page.viewport(width, 900);
        setLocale(locale);
        const view: PartyAllergyRead = {
          partyId: "p",
          snapshot: {
            answer: "allergies",
            revision: 1,
            guests: [
              {
                id: "g",
                position: 0,
                who: "May",
                allergens: { milk: {} },
                note: locale === "en" ? "Keep separate" : "Por separado",
              },
            ],
            ticks: [{ guestId: "g", draftLineId: null, workingLineId: "w" }],
            changedAt: null,
            changedBy: null,
          },
          dishes: [
            {
              line: { kind: "working", id: "w" },
              billId: "b",
              name: locale === "en" ? "Steak" : "Entrecot",
              quantity: "1",
              allergens: { milk: {} },
              extras: [],
              sentAt: "2026-10-19T13:24:00Z",
              offeredBefore: true,
            },
          ],
        };
        const { el, host } = await mountWidget<TillPartyAllergyDialog>(
          "till-party-allergy-dialog",
          { view, mode: "edit", scopeKey: "a" },
          theme,
        );
        await expectNoA11yViolations(host);
        await capture(el, `editor-${locale}-${theme}-${width}`);
        await click(el, '[data-edit="0"]');
        await capture(el, `saved-guest-${locale}-${theme}-${width}`);
        await click(el, "[data-primary]");
        await expectNoA11yViolations(host);
        await capture(el, `edit-clash-${locale}-${theme}-${width}`);
        const back = page.getByRole("button", { name: t("allergy.back"), exact: true });
        await back.click();
        await back.click();
        await click(el, '[data-delete="0"]');
        await expectNoA11yViolations(host);
        await capture(el, `delete-${locale}-${theme}-${width}`);
        await click(el, '[data-test="delete-cancel"]');
        await click(el, "[data-none]");
        await expectNoA11yViolations(host);
        await capture(el, `none-${locale}-${theme}-${width}`);
        await click(el, "[data-confirm-cancel]");
        await click(el, '[data-delete="0"]');
        await click(el, '[data-test="delete-confirm"]');
        expect(el.shadowRoot!.textContent).toContain(t("allergy.empty"));
        await expectNoA11yViolations(host);
        await capture(el, `empty-${locale}-${theme}-${width}`);
      });
    }
