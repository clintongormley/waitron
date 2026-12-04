import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { IncludeFolderForm } from "./include-folder-form.js";
afterEach(cleanupWidgets);
describe.each(["light", "dark"] as const)("include folder (%s)", (theme) => {
  it.each(["on", "changed", "off", "busy", "refused"] as const)(
    "renders %s accessibly",
    async (state) => {
      const { el, host } = await mountWidget<IncludeFolderForm>(
        "dashboard-include-folder-form",
        {
          open: true,
          menuName: "Drinks list",
          own: { names: { en: "Drinks", es: "Bebidas" }, image: null, color: "orange" },
          value: {
            showAsFolder: state !== "off",
            overrides: { names: { en: "Bar" }, image: null, color: "orange" },
          },
          languages: { defaultLanguage: "en", languages: ["en", "es"] },
          busy: state === "busy",
          fieldErrors: state === "refused" ? { "names-es": "Check the Spanish name." } : {},
        },
        theme,
      );
      if (state === "changed") {
        el.shadowRoot!.querySelector("[name=names-es]")!.dispatchEvent(
          new CustomEvent("wt-change", {
            detail: { value: "Barra" },
            bubbles: true,
            composed: true,
          }),
        );
        await el.updateComplete;
        const save =
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;
        await save.updateComplete;
        expect([save.getAttribute("variant"), save.disabled]).toEqual(["primary", false]);
      }
      await expectNoA11yViolations(host);
      if (state === "on") {
        const chooser = el.shadowRoot!.querySelector("wt-colour-chooser")!;
        chooser.show();
        await chooser.updateComplete;
        await expectNoA11yViolations(host);
      }
    },
  );
});
