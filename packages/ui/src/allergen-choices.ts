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
  .allergen-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
  }
  .allergen-grid > .toggle-pill {
    justify-content: flex-start;
    flex-wrap: wrap;
  }
  .allergen-grid .toggle-pill {
    overflow-wrap: normal;
  }
  .allergen-grid > .toggle-pill > span {
    flex: 1 1 min-content;
  }
  .allergen-grid > .toggle-pill > wt-icon {
    width: var(--wt-font-size-xl);
    height: var(--wt-font-size-xl);
  }
  .allergen-grid > .toggle-pill > .toggle-pill-tick {
    margin-inline-start: auto;
  }
  .allergen-grid .toggle-pill[aria-pressed="false"] {
    background: var(--wt-color-allergen-off);
    border-color: transparent;
  }
  .allergen-grid > .allergen-kinds {
    grid-column: 1 / -1;
    padding-inline-start: var(--wt-space-3);
  }
  .allergen-fieldset:not([data-compact]) .allergen-grid > .toggle-pill[aria-pressed="true"] {
    position: relative;
    padding-inline-end: calc(var(--wt-space-4) + var(--wt-space-1));
  }
  .allergen-fieldset:not([data-compact]) .allergen-grid > .toggle-pill > .toggle-pill-tick {
    position: absolute;
    inset-inline-end: var(--wt-space-1);
    inset-block-start: 50%;
    transform: translateY(-50%);
  }
  .allergen-fieldset[data-compact] > .allergen-grid {
    margin-inline: calc(-1 * var(--wt-space-2));
  }
  /* A word on its own row can use the full pill width while the marks keep their inset. */
  .allergen-fieldset[data-compact] > .allergen-grid > .toggle-pill {
    padding-block: var(--wt-space-2);
    padding-inline: 0;
  }
  .allergen-fieldset[data-compact] > .allergen-grid > .toggle-pill > wt-icon {
    margin-inline-start: var(--wt-space-2);
  }
  .allergen-fieldset[data-compact] > .allergen-grid > .toggle-pill > .toggle-pill-tick {
    margin-inline-end: var(--wt-space-2);
  }
  .allergen-fieldset[data-compact] > .allergen-grid > .toggle-pill > span {
    text-align: center;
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
