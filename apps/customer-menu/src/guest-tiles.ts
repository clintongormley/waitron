import { requiredMarker } from "@waitron/ui-core/field-styles";
import { html, nothing } from "lit";
export function guestTiles(selected: number | undefined, count: (n: number) => void, last = 10) {
  return Array.from(
    { length: last },
    (_, i) =>
      html`<wt-choice-tile
        centered
        check-position="hidden"
        variant="pill"
        .label=${i + 1 === last ? last + "+" : String(i + 1)}
        .selected=${Math.min(selected ?? 0, last) === i + 1}
        @click=${() => count(i + 1)}
      ></wt-choice-tile>`,
  );
}
import type { AllergenCode } from "@waitron/shared";
import { allergenChoices } from "@waitron/ui/src/allergen-choices.js";
import { guestAllergyQuestion } from "@waitron/ui/src/guest-allergy-question.js";

export class GuestAllergies {
  #answer?: "none" | "allergies";
  #codes = new Set<AllergenCode>();

  get answer() {
    return this.#answer;
  }
  restore(
    codes: AllergenCode[],
    answer: "none" | "allergies" = codes.length ? "allergies" : "none",
  ) {
    this.#answer = answer;
    this.#codes = new Set(codes);
  }

  get values() {
    return this.#answer === "none" ? [] : this.#codes.size ? [...this.#codes] : null;
  }

  questions(text: Record<string, string>, refresh: () => void, validate = false, required = false) {
    const answer = (value: "none" | "allergies") => {
      this.#answer = value;
      refresh();
    };
    return html` <h3 class="section-title" id="party-allergies">
        ${text.anyAllergies}${requiredMarker(required)}
      </h3>
      <div
        role="group"
        aria-invalid=${validate && !this.#answer ? "true" : nothing}
        aria-labelledby="party-allergies"
      >
        ${guestAllergyQuestion({
          none: text.partyNo!,
          allergies: text.partyYes!,
          answer: this.#answer,
          no: () => answer("none"),
          yes: () => answer("allergies"),
        })}
      </div>
      ${
        this.#answer === "allergies"
          ? html`<h3 class="section-title" id="allergic-to">
                ${text.allergicTo}${requiredMarker(required)}
              </h3>
              <div
                class="allergen-grid"
                role="group"
                aria-invalid=${validate && !this.#codes.size ? "true" : nothing}
                aria-labelledby="allergic-to"
              >
                ${allergenChoices((code) => ({
                  label: text[code]!,
                  pressed: this.#codes.has(code),
                  onClick: () => {
                    if (!this.#codes.delete(code)) this.#codes.add(code);
                    refresh();
                  },
                }))}
              </div>`
          : nothing
      }`;
  }
}
