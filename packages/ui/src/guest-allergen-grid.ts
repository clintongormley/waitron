import { html, type LitElement, type ReactiveController } from "lit";
import {
  ALLERGEN_CODES,
  allergenKindName,
  allergenName,
  type AllergenCode,
  type AllergenMap,
  type Kind,
} from "@waitron/shared";
import { allergenChoices, allergenKindChoices } from "./allergen-choices.js";

export class GuestAllergenGrid implements ReactiveController {
  columns: 1 | 2 = 2;
  #grid: HTMLElement | null = null;
  #measure: HTMLElement | null = null;
  readonly #size = new ResizeObserver(() => {
    const grid = this.#grid;
    const measure = this.#measure;
    if (!grid || !measure || !grid.clientWidth) return;
    const gap = parseFloat(getComputedStyle(grid).columnGap);
    const columns =
      2 * measure.getBoundingClientRect().width + gap <= grid.getBoundingClientRect().width ? 2 : 1;
    if (this.columns === columns) return;
    this.columns = columns;
    this.host.requestUpdate();
  });

  constructor(
    private readonly host: LitElement,
    private readonly locale: () => string,
  ) {
    host.addController(this);
  }

  hostUpdated(): void {
    const grid = this.host.renderRoot.querySelector<HTMLElement>(".allergen-grid");
    if (grid === this.#grid) return;
    this.#size.disconnect();
    this.#grid = grid;
    this.#measure = this.host.renderRoot.querySelector<HTMLElement>(".allergen-measure");
    if (grid && this.#measure) {
      this.#size.observe(grid);
      this.#size.observe(this.#measure);
    }
  }

  hostDisconnected(): void {
    this.#size.disconnect();
    this.#grid = null;
    this.#measure = null;
  }

  // Measure bold so choosing an allergen cannot change the number of columns.
  measure() {
    const locale = this.locale();
    return html`<div class="allergen-measure" aria-hidden="true">
      ${ALLERGEN_CODES.map((code) => html`<span>${allergenName(code, locale)}</span>`)}
    </div>`;
  }

  choices(
    guest: { allergens: AllergenMap },
    index: number,
    required: boolean,
    toggleCode: (code: AllergenCode, pressed: boolean) => void,
    toggleKind?: (code: AllergenCode, kind: Kind, pressed: boolean) => void,
  ) {
    const locale = this.locale();
    return allergenChoices(
      (code) => {
        const pressed = Object.hasOwn(guest.allergens, code);
        return {
          label: allergenName(code, locale),
          name: `guest-${index}-allergen-${code}`,
          data: { code },
          pressed,
          tickAtEnd: true,
          onClick: (event) => {
            event.stopPropagation();
            toggleCode(code, !pressed);
          },
        };
      },
      {
        columns: this.columns,
        renderKinds:
          toggleKind &&
          ((code) =>
            html`<div
              class="allergen-kinds toggle-pills"
              role="group"
              tabindex="-1"
              aria-invalid=${required && !guest.allergens[code]?.kinds?.length ? "true" : "false"}
              aria-describedby="allergy-required"
              aria-label=${allergenName(code, locale)}
            >
              ${allergenKindChoices(code, (kind) => {
                const pressed = guest.allergens[code]?.kinds?.includes(kind) ?? false;
                return {
                  label: allergenKindName(kind, locale),
                  name: `guest-${index}-${code}-${kind}`,
                  data: { kind },
                  pressed,
                  onClick: (event) => {
                    event.stopPropagation();
                    toggleKind(code, kind, !pressed);
                  },
                };
              })}
            </div>`),
      },
    );
  }
}
