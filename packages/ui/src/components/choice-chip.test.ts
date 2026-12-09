import { render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { choiceChip } from "./choice-chip.js";

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function draw(
  sheet: boolean,
  choices: readonly { key: string; label: string; lang?: string }[],
  chipText?: string,
) {
  const el = document.createElement("div");
  document.body.append(el);
  hosts.push(el);
  render(
    choiceChip({
      name: "language",
      label: "Language",
      heading: "Language",
      chosen: "es-ES",
      choices,
      choose: () => {},
      chipText,
      sheet,
    }),
    el,
  );
  const option = (key: string) => el.querySelector(`[data-choice="${key}"]`)!;
  return {
    trigger: el.querySelector('[slot="trigger"]')!,
    label: (key: string) =>
      sheet ? option(key).querySelector("wt-menu-row")! : option(key).querySelector("[lang]"),
    langs: () => [...el.querySelectorAll("[lang]")].map((node) => node.getAttribute("lang")),
  };
}

describe("choiceChip", () => {
  for (const sheet of [false, true]) {
    describe(sheet ? "in a sheet" : "as a menu", () => {
      it("marks the trigger text and each option's label with the choice's own language", () => {
        const chip = draw(sheet, [
          { key: "en-GB", label: "English", lang: "en-GB" },
          { key: "es-ES", label: "Spanish", lang: "es-ES" },
        ]);
        expect(chip.trigger.getAttribute("lang")).toBe("es-ES");
        expect(chip.label("en-GB")?.getAttribute("lang")).toBe("en-GB");
        expect(
          chip.label("en-GB")?.textContent?.trim() || chip.label("en-GB")?.getAttribute("label"),
        ).toBe("English");
        expect(chip.label("es-ES")?.getAttribute("lang")).toBe("es-ES");
      });

      it("leaves the trigger unmarked when chipText replaces the chosen label", () => {
        const chip = draw(sheet, [{ key: "es-ES", label: "Spanish", lang: "es-ES" }], "Any");
        expect(chip.trigger.hasAttribute("lang")).toBe(false);
        expect(chip.label("es-ES")?.getAttribute("lang")).toBe("es-ES");
      });

      it("adds no lang attribute when the choices carry none", () => {
        const chip = draw(sheet, [
          { key: "en-GB", label: "Any" },
          { key: "es-ES", label: "Some" },
        ]);
        expect(chip.langs()).toEqual([]);
      });
    });
  }
});
