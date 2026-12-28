import { scrollSource } from "@waitron/ui/src/menu-jump.js";
import type { WtDisclosure } from "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { choiceCaution, type extraCaution } from "./customer-menu-filters.js";
import { html as staticHtml, type StaticValue } from "lit/static-html.js";
import {
  ALLERGEN_CODES,
  DIETARY_LABELS,
  type GuestDeclarations,
  type guestMenuWords,
} from "@waitron/shared";
import { css, html, nothing, type TemplateResult } from "lit";
import { allergenLabels, declarationLabels } from "./customer-menu-dish.js";
type Words = ReturnType<typeof guestMenuWords>;
export function icon(name: string, label: string) {
  return html`<wt-icon name=${name} role="img" aria-label=${label} title=${label}></wt-icon>`;
}

export function declarations(
  { allergens, dietary }: GuestDeclarations,
  { language, text }: Words,
  id: string,
) {
  return html`<span class="declarations" lang=${language} id=${id}>
    ${allergenLabels(allergens, { language, text }).map(
      ({ code, kinds, label }) =>
        html`<span>
          ${icon(`allergen-${code}`, label)}
          ${kinds ? html`<span aria-hidden="true">${kinds}</span>` : nothing}
        </span>`,
    )}
    ${dietary.map((diet) => icon(`diet-${diet}`, text[diet]!))}
  </span>`;
}

export function dishWarning(
  words: ReturnType<typeof guestMenuWords>,
  soldOut?: boolean,
  measured?: boolean,
) {
  return soldOut || measured
    ? html`<strong class="choice-caution" lang=${words.language}
        >${soldOut ? words.text.soldOut : words.text.measuredUnavailable}</strong
      >`
    : nothing;
}

export function choiceRow(
  name: string,
  price: string,
  value: GuestDeclarations,
  words: Words,
  excluded: readonly string[],
  showAllergenIcons = false,
  control?: TemplateResult,
  soldOut = false,
  extraWarning?: ReturnType<typeof extraCaution>,
) {
  const { allergens, diets } = declarationLabels(value, words);
  const labels = (showAllergenIcons ? diets : [...allergens, ...diets]).map(({ label }) => label);
  const caution = choiceCaution(value, excluded) ?? extraWarning;
  const caption = html`<span>
    ${name}
    ${
      showAllergenIcons && allergens.length
        ? html`<span class="declarations" lang=${words.language}>
            ${allergens.map(({ icon: glyph, label }) => icon(glyph, label))}
          </span>`
        : nothing
    }
  </span>`;
  const cost = price ? html`<span class="choice-price">${price}</span>` : nothing;
  return html`<li ?data-sold-out=${soldOut} role=${control ? "none" : nothing}>
    ${control ? html`<label>${control}${caption}${cost}</label>` : html`${caption}${cost}`}
    ${
      labels.length
        ? html`<span class="description" lang=${words.language}>${labels.join(", ")}</span>`
        : nothing
    }
    ${soldOut ? html`<strong class="choice-caution" lang=${words.language}>${words.text.soldOut}</strong>` : nothing}
    ${caution ? html`<strong class="choice-caution" lang=${words.language}>${words.text[caution]}</strong>` : nothing}
  </li>`;
}

export function subheading(
  tag: StaticValue,
  text: string | ReturnType<typeof html>,
  language?: string,
) {
  return staticHtml`<${tag} class="subheading" lang=${language ?? nothing}>${text}</${tag}>`;
}

export function detailDeclarations(
  tag: StaticValue,
  heading: string,
  labels: { icon: string; label: string; category?: string }[],
  language: string,
) {
  return labels.length
    ? html`<div lang=${language}>
        ${subheading(tag, heading)}
        <div class="declarations">
          ${labels.map(
            ({ icon: glyph, label, category }) =>
              html`<span>
                ${category ? icon(glyph, category) : html`<wt-icon name=${glyph} aria-hidden="true"></wt-icon>`}
                ${label}
              </span>`,
          )}
        </div>
      </div>`
    : nothing;
}

async function showKey(event: Event) {
  const fold = event.currentTarget as WtDisclosure;
  if (!fold.open) return;
  const root = fold.getRootNode() as ShadowRoot;
  const height = (selector: string) =>
    Math.max(
      0,
      ...Array.from(root.querySelectorAll<HTMLElement>(selector), (bar) => bar.offsetHeight),
    );
  const strip = height("nav");
  const foot = height(".table-foot, .table-foot > *");
  const source = scrollSource(fold);
  const area = source instanceof Document ? source.scrollingElement! : source;
  let previous = area.scrollTop;
  let opening = true;
  const follow = () => {
    // A guest scrolling during the animation takes control of the page.
    if (!fold.open || area.scrollTop !== previous) return;
    const rect = fold.getBoundingClientRect();
    const top = source instanceof Document ? 0 : area.getBoundingClientRect().top + area.clientTop;
    const overflow = rect.bottom - top - area.clientHeight + foot;
    area.scrollTop += Math.max(0, Math.min(overflow, rect.top - top - strip));
    previous = area.scrollTop;
    if (opening) requestAnimationFrame(follow);
  };
  follow();
  await fold.whenSettled();
  opening = false;
  follow();
}

export function legend(tag: StaticValue, { language, text }: Words) {
  const key = (codes: readonly string[], prefix: string) =>
    html` <ul class="key">
      ${codes.map((code) => html`<li><wt-icon name=${`${prefix}-${code}`}></wt-icon>${text[code]}</li>`)}
    </ul>`;
  return html`<footer lang=${language}>
    <wt-disclosure heading=${text.declarationKey!} @wt-toggle=${showKey}>
      ${subheading(tag, text.allergens!)} ${key(ALLERGEN_CODES, "allergen")}
      ${subheading(tag, text.diet!)} ${key(DIETARY_LABELS, "diet")}
    </wt-disclosure>
  </footer>`;
}

export const declarationIconStyles = css`
  .declarations,
  .declarations > span,
  .key li {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--wt-space-1);
  }
`;

export const keyStyles = css`
  footer {
    border-block-start: 1px solid var(--wt-color-border);
    margin-block-start: var(--wt-space-5);
  }
  footer wt-disclosure {
    /* The row's own inner space lines its words up with the dishes. */
    margin-inline: calc(-1 * var(--wt-space-4));
  }
  footer wt-disclosure::part(heading) {
    font-family: var(--wt-menu-heading-font);
    font-size: var(--wt-font-size-lg);
    font-size-adjust: var(--wt-menu-heading-font-adjust);
    font-weight: var(--wt-menu-heading-weight, var(--wt-font-weight-bold));
  }
  footer .subheading {
    margin: var(--wt-space-4) 0 var(--wt-space-2);
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
  }
  footer .key li {
    flex-wrap: nowrap;
  }
  footer .subheading:first-child {
    margin-block-start: var(--wt-space-1);
  }
  .key {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2) var(--wt-space-4);
    margin: 0;
    padding: 0;
  }
`;
