import { css, html, type TemplateResult } from "lit";
import {
  ALLERGEN_CODES,
  CEREAL_KINDS,
  NUT_KINDS,
  type AllergenCode,
  type Kind,
} from "@waitron/shared";
import { togglePill, type TogglePillOptions } from "./toggle-pill.js";
import { menuSheetHeadingStyles } from "./components/menu-sheet-styles.js";

type AllergenWithKinds = "gluten" | "nuts";

export const allergenGridStyles = css`
  .allergen-fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .allergen-fieldset > legend {
    ${menuSheetHeadingStyles}
    margin-block-end: var(--wt-space-2);
    padding: 0;
  }
  .allergen-grid,
  .allergen-measure {
    --allergen-start-space: max(var(--wt-space-2), calc(0.625 * var(--wt-font-size-md)));
    --allergen-end-space: calc(2 * var(--wt-space-4));
  }
  .allergen-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
  }
  .allergen-grid[data-single-column] {
    grid-template-columns: minmax(0, 1fr);
  }
  .allergen-fieldset[data-phone] .allergen-grid {
    margin-inline: calc(-1 * var(--wt-space-3));
  }
  .allergen-grid > .toggle-pill {
    position: relative;
    justify-content: flex-start;
    padding-inline: var(--allergen-start-space) var(--allergen-end-space);
  }
  .allergen-grid .toggle-pill {
    overflow-wrap: normal;
  }
  .allergen-grid > .toggle-pill > wt-icon {
    width: var(--wt-font-size-xl);
    height: var(--wt-font-size-xl);
  }
  .allergen-grid > .toggle-pill > .toggle-pill-tick {
    position: absolute;
    inset-inline-end: calc(var(--wt-space-3) + var(--wt-field-line-width));
    inset-block-start: 50%;
    transform: translateY(-50%);
  }
  .allergen-measure {
    position: absolute;
    visibility: hidden;
    inline-size: min-content;
    padding-inline: calc(var(--allergen-start-space) + var(--wt-font-size-xl) + var(--wt-space-1))
      var(--allergen-end-space);
    border: var(--wt-field-line-width) solid transparent;
    font-weight: var(--wt-font-weight-bold);
  }
  .allergen-measure > span {
    display: block;
  }
  .allergen-grid .toggle-pill[aria-pressed="false"] {
    background: var(--wt-color-allergen-off);
    border-color: transparent;
  }
  .allergen-grid > .allergen-kinds {
    grid-column: 1 / -1;
    padding-inline-start: var(--wt-space-3);
  }
`;

export function allergenChoices(
  choice: (code: AllergenCode) => TogglePillOptions,
  {
    columns = 1,
    renderKinds,
  }: { columns?: 1 | 2; renderKinds?: (code: AllergenWithKinds) => TemplateResult } = {},
): TemplateResult[] {
  const kindsInRow: TemplateResult[] = [];
  return ALLERGEN_CODES.map((code, index) => {
    const options = choice(code);
    if (renderKinds && options.pressed && (code === "gluten" || code === "nuts")) {
      kindsInRow.push(renderKinds(code));
    }
    const kinds = (index + 1) % columns === 0 ? kindsInRow.splice(0) : [];
    return html`${togglePill({ ...options, icon: options.icon ?? `allergen-${code}` })}${kinds}`;
  });
}

export function allergenKindChoices(
  code: AllergenWithKinds,
  choice: (kind: Kind) => TogglePillOptions,
): TemplateResult[] {
  return (code === "gluten" ? CEREAL_KINDS : NUT_KINDS).map((kind) => togglePill(choice(kind)));
}
