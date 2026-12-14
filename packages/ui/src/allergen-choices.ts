import { css, html, type TemplateResult } from "lit";
import {
  ALLERGEN_CODES,
  CEREAL_KINDS,
  NUT_KINDS,
  type AllergenCode,
  type Kind,
} from "@waitron/shared";
import { togglePill, type TogglePillOptions } from "./toggle-pill.js";

type AllergenWithKinds = "gluten" | "nuts";

export const allergenGridStyles = css`
  .allergen-fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .allergen-fieldset > legend {
    margin-block-end: var(--wt-space-2);
    padding: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    letter-spacing: var(--wt-letter-spacing-caps);
    text-transform: uppercase;
  }
  .allergen-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
  }
  .allergen-grid > .toggle-pill {
    justify-content: flex-start;
    column-gap: calc(var(--wt-space-1) / 2);
  }
  .allergen-grid > .toggle-pill > wt-icon {
    width: var(--wt-font-size-xl);
    height: var(--wt-font-size-xl);
  }
  .allergen-grid > .toggle-pill > .toggle-pill-tick {
    margin-inline-start: auto;
  }
  .allergen-grid .toggle-pill[aria-pressed="false"] {
    background: color-mix(in srgb, var(--wt-color-text) 8%, var(--wt-color-surface));
    border-color: transparent;
  }
  .allergen-grid > .allergen-kinds {
    grid-column: 1 / -1;
    padding-inline-start: var(--wt-space-3);
  }
  @media (max-width: 360px) {
    .allergen-grid > .toggle-pill {
      padding-inline: var(--wt-space-1);
    }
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
