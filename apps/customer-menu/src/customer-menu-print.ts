import {
  formatMoney,
  formatQuantityName,
  guestMenuWords,
  printSectionsFor,
  type CustomerMenuPrintPreferences,
  type CustomerMenuStyleAppearance,
  type GuestDeclarations,
  type GuestChoice,
  type GuestMember,
  type PublicGuestMenu,
} from "@waitron/shared";
import { NUTRITION_ICONS } from "@waitron/ui-core/nutrition-icons";
import { contrastRatio, type WaitronDefaults } from "@waitron/ui-core/theme";
import { html, nothing, render } from "lit";
import { html as staticHtml, literal } from "lit/static-html.js";
import { allergenLabels, courseLabel, dishPrice, unitRate } from "./customer-menu-dish.js";
import {
  menuFontFamily,
  menuFontSource,
  prepareMenuAppearance,
  staffMenuFontUrl,
} from "./customer-menu-appearance.js";

const paperSize = { a3: [297, 420], a4: [210, 297], a5: [148, 210] } as const;
const headingsByDepth = [literal`h2`, literal`h3`, literal`h4`, literal`h5`] as const;
const priceColumnWidth = 26;
const priceListWidth = 200;
const fontUrl = new URL("./assets/menu-noto-sans.woff2", import.meta.url).href;
const printStyles = `
  @font-face { font-family: "Waitron Menu Noto Sans"; src: url("${fontUrl}") format("woff2"); font-weight: 100 900; }
  :root { --print-clearance: 15mm; --panel-start: 67%; }
  body { margin: 0; }
  main { display: flow-root; font-family: var(--wt-font-family); font-size: calc(11pt * var(--paper-type));
    line-height: 1.35; font-variant-ligatures: none; }
  .sheet { box-sizing: border-box; inline-size: calc(var(--paper-width) - 2mm);
    block-size: calc(var(--paper-height) - var(--print-clearance)); padding: 10mm calc(var(--paper-width) * .075);
    color: var(--wt-color-text); background: var(--wt-color-bg);
    display: flex; flex-direction: column; overflow-wrap: anywhere;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet + .sheet { break-before: page; }
  @media print {
    html, body { background: var(--paper-background, var(--paper-color)); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sheet { margin-inline: 1mm; position: relative; }
    /* Shadows paint the clearance without adding pages and overlap the sheet to cover rounding at the seam. */
    .sheet::before, .sheet[data-panel]::after {
      content: ""; position: absolute; inset-block-end: .5mm; inset-inline-start: -1mm;
      block-size: calc(var(--print-clearance) + .5mm); inline-size: calc(100% + 2mm);
      box-shadow: 0 var(--print-clearance) var(--paper-color);
    }
    .sheet[data-panel]::before { inline-size: calc(var(--panel-start) + 1mm); }
    .sheet[data-panel]::after {
      inset-inline-start: var(--panel-start); inline-size: calc(100% - var(--panel-start) + 1mm);
      box-shadow: 0 var(--print-clearance) var(--panel-fill);
    }
  }
  header { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4mm; margin-block-end: 6mm; text-align: center; }
  header img { inline-size: 24mm; block-size: 11mm; object-fit: contain; }
  header, h1, h2, h3, h4, h5, .supplement, .set-total {
    font-family: var(--wt-menu-heading-font);
    color: var(--wt-menu-heading-color, var(--wt-color-primary-text));
    font-weight: var(--wt-menu-heading-weight, var(--wt-font-weight-bold));
  }
  h1, h2, h3, h4, h5 { margin: 0; }
  h1 { font-size: calc(35pt * var(--paper-type)); line-height: 1.1; }
  h2 { font-size: calc(20pt * var(--paper-type)); margin-block-end: 4mm; line-height: 1.15; }
  h3 { font-size: calc(14pt * var(--paper-type)); margin-block-end: 3mm; }
  h2 + h3 { margin-block-start: 1mm; }
  h2.continued, .running, footer h2 { font-size: calc(10pt * var(--paper-type)); }
  .running { color: var(--wt-color-text-muted); margin-block-end: 3mm; }
  h2.continued { margin-block-end: 3mm; }
  .column { flex: 1; min-block-size: 0; text-align: center; }
  [data-layout="two-columns"] .sheet, .sheet[data-panel] {
    display: grid; grid-template-rows: auto minmax(0, 1fr);
  }
  [data-layout="two-columns"] .sheet { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 11mm; }
  [data-layout="two-columns"] header { grid-area: 1 / 1 / 2 / -1; }
  [data-layout="two-columns"] .column { grid-row: 2; }
  [data-layout="two-columns"] .column:first-of-type { grid-column: 1; }
  [data-layout="two-columns"] .column + .column { grid-column: 2; }
  [data-layout="two-columns"] .sheet > footer {
    grid-area: 2 / 1 / 3 / -1; align-self: end; padding-block-start: 4mm;
    display: flex; flex-wrap: wrap; align-items: center; gap: 0 2mm;
  }
  [data-layout="two-columns"] footer h2 { margin: 0; }
  [data-layout="two-columns"] .sheet:not(:has(.column > *)) > footer { align-self: start; }
  .sheet[data-panel] {
    grid-template-columns: var(--panel-start) minmax(0, 1fr);
    padding-inline: 0; background-image: var(--paper-background);
  }
  .sheet[data-panel] header, .sheet[data-panel] .column:not(.panel) {
    padding-inline: max(8mm, calc((100% - 128mm) / 2));
  }
  .sheet[data-panel] header { grid-area: 1 / 1; align-items: start; text-align: start; }
  .sheet[data-panel] .column:not(.panel), .sheet[data-panel] > footer { grid-area: 2 / 1; }
  .sheet[data-panel] > footer { align-self: end; margin-inline: 8mm; padding-block-start: 8mm; }
  .sheet[data-panel] .panel {
    grid-column: 2; grid-row: 1 / span 2; padding-inline: 5mm;
    --wt-color-text: var(--panel-ink);
    --wt-color-text-muted: var(--panel-ink);
    --wt-menu-heading-color: var(--panel-ink);
    --wt-menu-dish-line: var(--panel-ink);
    color: var(--panel-ink);
  }
  [data-layout="two-columns"] .column, [data-panel] .column { text-align: start; }
  :is([data-layout="two-columns"], [data-panel]) .dish > div {
    display: grid; grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline; column-gap: 2mm;
  }
  :is([data-layout="two-columns"], [data-panel]) .dish > div > .price {
    grid-column: 2; grid-row: 1; margin: 0; text-align: end;
  }
  :is([data-layout="two-columns"], [data-panel]) .dish :is(.description, .variant-prices) { grid-column: 1 / -1; }
  :is([data-layout="two-columns"], [data-panel]) .variant-prices { justify-content: start; }
  [data-layout="card"] .sheet { padding-inline: calc(var(--paper-width) * .14); padding-block-start: 15mm; }
  [data-layout="card"] .set-total {
    font-size: calc(28pt * var(--paper-type)); margin-block-start: 7mm;
  }

  [data-layout="price-list"] .column {
    text-align: start; inline-size: min(100%, ${priceListWidth}mm); align-self: center;
  }
  [data-layout="price-list"] .dish .price { white-space: normal; }
  .price-item { display: flex; gap: 3mm; align-items: start; }
  .price-item > div { min-inline-size: 0; }
  [data-layout="price-list"] .price-item .photo {
    inline-size: min(20mm, 36%); margin: 0; flex: none;
  }
  [data-layout="price-list"][data-photos="large"] .price-item .photo { inline-size: min(32mm, 45%); }
  .price-grid, .price-plain {
    display: grid; column-gap: 2mm; align-items: start;
  }
  .price-grid {
    grid-template-columns: minmax(33.333%, 1fr) repeat(var(--price-columns), minmax(0, ${priceColumnWidth - 2}mm));
  }
  .price-plain { grid-template-columns: minmax(33.333%, 1fr) minmax(0, max-content); }
  .price-labels { color: var(--wt-color-text-muted); font-size: calc(9pt * var(--paper-type));
    margin-block-end: 2mm; }
  [data-price-row] + .block .price-labels { display: none; }
  .price-cell { text-align: end; }
  .price-cell > span, .price-cell .price { display: block; }
  [data-layout="price-list"] .declarations > span { display: inline; }
  [data-layout="price-list"] .declarations svg { vertical-align: middle; }
  [data-layout="price-list"] .set-choice { justify-content: space-between; }
  [data-layout="price-list"] footer { text-align: center; }
  [data-layout="price-list"] .block + .block[data-opening="group"] { padding-block-start: 7mm; }
  [data-layout="price-list"] .block + .block[data-opening="section"] { padding-block-start: 5mm; }
  [data-layout="price-list"] .block + .block[data-opening="dish"] { padding-block-start: 2mm; }
  [data-layout="price-list"][data-lines] .block + .block[data-opening="group"]::before { content: none; }
  [data-layout="price-list"][data-lines] .dish {
    border-block-end: .2mm dotted var(--wt-menu-dish-line); padding-block-end: 1mm;
  }
  .block { break-inside: avoid; display: flow-root; position: relative; }
  .block + .block[data-opening="dish"] { padding-block-start: 4mm; }
  .block + .block[data-opening="section"],
  .block[data-set-end] + .block[data-opening="dish"] { padding-block-start: 10mm; }
  .block + .block[data-opening="group"] { padding-block-start: 14mm; }
  [data-lines] .block + .block[data-opening="group"]::before {
    content: ""; position: absolute; inset-block-start: 7mm; inset-inline: 0; margin-inline: auto;
    inline-size: 35mm; border-block-start: .2mm solid var(--wt-menu-dish-line);
  }
  [data-capitals] .dish strong { text-transform: uppercase; }
  .price { white-space: nowrap; }
  .dish > div > .price { display: block; margin-block-start: 1mm; }
  p { margin: .5mm 0 0; }
  .description, .declarations { color: var(--wt-color-text-muted); }
  .photo { display: block; inline-size: var(--photo-small); max-inline-size: 100%;
    aspect-ratio: 3 / 2; object-fit: cover; margin: 0 auto 2mm; }
  [data-photos="large"] .photo { inline-size: calc(2 * var(--photo-small)); }
  .choice, .variant-prices { display: flex; flex-wrap: wrap; justify-content: center; align-items: baseline; gap: 0 2mm; }
  .variant-prices { margin-block-start: 1mm; }
  .set-title { font-size: calc(20pt * var(--paper-type)); margin-block-end: 4mm; line-height: 1.15; }
  .set-course { font-size: calc(14pt * var(--paper-type)); margin-block: 3mm 1mm; }
  .set-choice { line-height: 1.6; }
  [data-standalone-set][data-layout="one-column"] .column { text-align: start; }
  [data-standalone-set]:not([data-layout="card"]) .set-choice { justify-content: space-between; }
  .set-total { font-size: calc(20pt * var(--paper-type)); margin-block-start: 4mm; }
  .declarations { font-size: calc(9pt * var(--paper-type)); }
  .declarations > span, .legend-row { display: inline-flex; gap: 1mm; align-items: center; }
  .declarations > span { margin-inline-start: 1.5mm; }
  .declarations > span:has(svg) { vertical-align: middle; }
  .block + footer { padding-block-start: 14mm; }
  [data-layout="card"] .block + footer { padding-block-start: 6mm; }
  footer h2 { margin-block-end: 2mm; }
  .legend-row { margin-inline: 1.5mm; }
  svg { inline-size: 6.5mm; block-size: 6.5mm; fill: currentColor; flex: none; }
  @media screen {
    .sheet { block-size: var(--paper-height); padding-block-end: calc(10mm + var(--print-clearance));
      box-shadow: inset 0 0 0 .2mm var(--wt-color-border); }
    .sheet + .sheet { margin-block-start: 5mm; }
  }
`;

type Dish = Exclude<GuestMember, { kind: "section" }>;
type Words = ReturnType<typeof guestMenuWords>;
export interface PrintMenuOptions {
  menu: PublicGuestMenu;
  menuId: string;
  defaults: WaitronDefaults;
  preferences: CustomerMenuPrintPreferences;
  standaloneSet?: boolean;
  appearance?: CustomerMenuStyleAppearance;
  defaultLanguage: string;
  fontSource?: (hash: string) => string;
  photoSource?: (filename: string, size: "small" | "large" | "logo") => string | undefined;
}

type Section = Extract<GuestMember, { kind: "section" }>;

function hasNamedPrice(dish: Dish, columns: readonly string[]) {
  return dish.kind === "product" && dish.variants.some(({ name }) => columns.includes(name));
}

function* ordinaryPricesFirst(members: GuestMember[], columns: readonly string[]) {
  let named: Dish[] = [];
  for (const member of members) {
    if (member.kind === "section") {
      yield* named;
      named = [];
      yield member;
    } else if (hasNamedPrice(member, columns)) named.push(member);
    else yield member;
  }
  yield* named;
}

function* placedDishes(
  members: GuestMember[],
  path: Section[] = [],
  firstColumns?: readonly string[],
): Generator<{ dish: Dish; path: Section[] }> {
  for (const member of firstColumns ? ordinaryPricesFirst(members, firstColumns) : members) {
    if (member.kind === "section")
      yield* placedDishes(member.members, [...path, member], firstColumns);
    else yield { dish: member, path };
  }
}

type PriceGroup = { columns: string[]; earlier: ReadonlySet<string> };

function belongsToPriceGroup(dish: Dish, group: PriceGroup) {
  const firstGroup = group.earlier.size === 0;
  if (dish.kind === "set_menu" || dish.variants.length === 0) return firstGroup;
  return dish.variants.some(({ name }) => (name ? group.columns.includes(name) : firstGroup));
}

function* dishBlocks(members: GuestMember[], priceGroup?: PriceGroup) {
  let previous: Section[] = [];
  const firstColumns = priceGroup?.earlier.size === 0 ? priceGroup.columns : undefined;
  for (const { dish, path } of placedDishes(members, [], firstColumns)) {
    if (priceGroup && !belongsToPriceGroup(dish, priceGroup)) continue;
    const diverged = path.findIndex((section, index) => section !== previous[index]);
    const first =
      diverged >= 0 ? diverged : path.length < previous.length ? path.length - 1 : path.length;
    const headings = path
      .slice(first)
      .map(({ name }, index) => ({ name, nested: first + index > 0 }));
    yield {
      dish,
      headings,
      depth: path.length,
      section: headings.length ? undefined : path.at(-1)?.name,
    };
    previous = path;
  }
}

function glyph(key: string, label: string) {
  return html`<svg viewBox="0 0 16 16" role="img" aria-label=${label}>
    <path d=${NUTRITION_ICONS[key]}></path>
  </svg>`;
}

function declarationParts(value: GuestDeclarations, words: Words) {
  return { allergens: allergenLabels(value.allergens, words), dietary: value.dietary };
}

type Declarations = ReturnType<typeof declarationParts>;

function declarations(
  { allergens, dietary }: Declarations,
  words: Words,
  icons: boolean,
  key: Set<string>,
) {
  if (allergens.length === 0 && dietary.length === 0) return nothing;
  return html`<span class="declarations" lang=${words.language}>
    ${allergens.map(({ code, label, kinds }) => {
      key.add(code);
      return icons
        ? html`<span>${glyph(`allergen-${code}`, label)}${kinds || nothing}</span>`
        : html`<span>${label}</span>`;
    })}
    ${dietary.map((diet) => html`<span>${words.text[diet]}</span>`)}
  </span>`;
}

function dishContent(
  {
    dish,
    headings,
    depth,
  }: {
    dish: Dish;
    headings: { name: string; nested: boolean }[];
    depth: number;
  },
  options: PrintMenuOptions,
  words: Words,
  key: Set<string>,
  priceGroup?: PriceGroup,
) {
  const { language } = options.menu;
  const { photos, allergens } = options.preferences;
  const labels = (value: Declarations) => declarations(value, words, allergens === "icons", key);
  const title = headings.map(({ name, nested }) =>
    nested ? html`<h3>${name}</h3>` : html`<h2>${name}</h2>`,
  );
  const amount = (choice: GuestChoice) =>
    formatMoney(choice.price, language) + unitRate(choice.unit);
  if (dish.kind === "set_menu") {
    const level = Math.min(depth, 2);
    const titleTag = headingsByDepth[level]!;
    const courseTag = headingsByDepth[options.standaloneSet ? 0 : level + 1]!;
    const courses = dish.lines.flatMap((line) => {
      const course = staticHtml`<${courseTag} class="set-course">${courseLabel(line, language, formatQuantityName)}</${courseTag}>`;
      if (line.choices.length === 0) return [course];
      return line.choices.map(
        (choice, index) => html`
          ${index === 0 ? course : nothing}
          <div class="choice set-choice">
            <span>${choice.name}${labels(declarationParts(choice, words))}</span>
            ${choice.price === "0.00" ? nothing : html`<span class="price supplement">+${amount(choice)}</span>`}
          </div>
        `,
      );
    });
    const price = html`<div class="price set-total">${formatMoney(dish.price, language)}</div>`;
    const heading = options.standaloneSet
      ? nothing
      : staticHtml`${title}<${titleTag} class="set-title">${dish.name}</${titleTag}>`;
    if (courses.length <= 1) return [html`${heading} ${courses[0] ?? nothing} ${price}`];
    return courses.map((course, index) => {
      if (index === 0) return html`${heading} ${course}`;
      if (index === courses.length - 1) return html`${course} ${price}`;
      return course;
    });
  }
  const photo =
    dish.image && photos !== "none" ? options.photoSource?.(dish.image, photos) : undefined;
  const choices = dish.variants.map((choice) => ({ choice, ...declarationParts(choice, words) }));
  const dishLabels = declarationParts(dish, words);
  // A declaration beside the name must apply to every offered variant.
  const common = {
    allergens: dishLabels.allergens.filter(({ label }) =>
      choices.every((choice) => choice.allergens.some((item) => item.label === label)),
    ),
    dietary: dishLabels.dietary.filter((diet) =>
      choices.every((choice) => choice.dietary.includes(diet)),
    ),
  };
  const name = html`<span><strong>${dish.name}</strong>${labels(common)}</span>`;
  const price = choices.length
    ? nothing
    : html`<span class="price">${dishPrice(dish, language)}</span>`;
  const description = dish.description
    ? html`<p class="description">${dish.description}</p>`
    : nothing;
  const variantPrice = ({ choice, allergens, dietary }: (typeof choices)[number]) =>
    html`<span class="price">${amount(choice)}</span>${labels({
        allergens: allergens.filter(
          ({ label }) => !common.allergens.some((item) => item.label === label),
        ),
        dietary: dietary.filter((diet) => !common.dietary.includes(diet)),
      })}`;
  if (priceGroup) {
    const { columns, earlier } = priceGroup;
    const repeated =
      earlier.size > 0 && choices.some(({ choice }) => !choice.name || earlier.has(choice.name));
    const tracks = columns.length ? `--price-columns: ${columns.length}` : nothing;
    const named = hasNamedPrice(dish, columns);
    const unnamed = repeated
      ? nothing
      : choices
          .filter(({ choice }) => !choice.name)
          .map((choice) => html`<div>${variantPrice(choice)}</div>`);
    return [
      html`${title}
        ${
          named
            ? html`<div class="price-grid price-labels" style=${tracks}>
                <span></span>
                ${columns.map((column) => html`<span class="price-cell">${column}</span>`)}
              </div>`
            : nothing
        }
        <div class=${named ? "dish price-grid" : "dish price-plain"} style=${tracks}>
          <div class="price-item">
            ${!repeated && photo ? html`<img class="photo" src=${photo} alt="" />` : nothing}
            <div>${name} ${named ? unnamed : nothing} ${repeated ? nothing : description}</div>
          </div>
          ${
            named
              ? columns.map((column) => {
                  const prices = choices.filter(({ choice }) => choice.name === column);
                  return html`<div class="price-cell">
                    ${prices.length ? prices.map((choice) => html`<span>${variantPrice(choice)}</span>`) : "–"}
                  </div>`;
                })
              : html`<div class="price-cell">${price} ${unnamed}</div>`
          }
        </div>`,
    ];
  }
  return [
    html`${title}
      <div class="dish">
        ${photo ? html`<img class="photo" src=${photo} alt="" />` : nothing}
        <div>
          ${name} ${description} ${price}
          ${
            choices.length
              ? html`<div class="variant-prices">
                  ${choices.map(
                    (choice, index) =>
                      html`<span>
                        ${index ? html`<span aria-hidden="true">·&nbsp;</span>` : nothing}${choice.choice.name}
                        ${variantPrice(choice)}
                      </span>`,
                  )}
                </div>`
              : nothing
          }
        </div>
      </div>`,
  ];
}

function printAppearance({ defaults, appearance, preferences }: PrintMenuOptions) {
  if (preferences.pageColor === "style") {
    return prepareMenuAppearance(defaults, {
      ...appearance,
      pageColor: appearance?.pageColor ?? "#ffffff",
    })!;
  }
  const onWhite = (color?: string) =>
    color && contrastRatio(color, "#ffffff") >= 4.5 ? color : undefined;
  return prepareMenuAppearance(defaults, {
    ...appearance,
    pageColor: "#ffffff",
    textColor: onWhite(appearance?.textColor),
    headingColor:
      onWhite(appearance?.headingColor) ??
      (preferences.layout === "side-panel"
        ? (onWhite(appearance?.textColor) ?? onWhite(appearance?.pageColor))
        : undefined),
  })!;
}

export async function renderPrintMenu(
  doc: Document,
  options: PrintMenuOptions,
): Promise<number | null> {
  const { menu, menuId, preferences, standaloneSet } = options;
  const twoColumns = preferences.layout === "two-columns";
  const { tokens, fontHashes, logoImage, uppercaseNames, dishLines } = printAppearance(options);
  const [short, long] = paperSize[preferences.paper];
  const [width, height] = preferences.orientation === "portrait" ? [short, long] : [long, short];
  const root = doc.createElement("main");
  doc.body.replaceChildren(root);
  doc.documentElement.lang = menu.language;
  doc.documentElement.style.setProperty("--paper-color", tokens["--wt-color-bg"]!);
  doc.title = menu.name;
  let style = doc.head.querySelector("style");
  if (!style) {
    style = doc.createElement("style");
    doc.head.append(style);
  }
  const fontUrl = options.fontSource ?? staffMenuFontUrl;
  const faces = (fontHashes ?? []).map(
    (hash) =>
      `@font-face { font-family: ${menuFontFamily(hash)}; src: ${menuFontSource(fontUrl(hash))}; font-weight: 400; }`,
  );
  style.textContent = `@page { size: ${width}mm ${height}mm; margin: 0; } ${printStyles} ${faces.join("\n")}`;
  root.style.setProperty("--paper-width", `${width}mm`);
  root.style.setProperty("--paper-height", `${height}mm`);
  root.style.setProperty("--paper-type", String(Math.min(1.28, Math.max(0.92, width / 210))));
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  root.toggleAttribute("data-capitals", uppercaseNames === true);
  root.toggleAttribute("data-lines", dishLines === true);
  root.dataset.photos = preferences.photos;
  root.dataset.layout = preferences.layout;
  root.toggleAttribute("data-standalone-set", standaloneSet === true);
  root.style.setProperty("--photo-small", preferences.paper === "a3" ? "40mm" : "30mm");
  const logo = logoImage ? options.photoSource?.(logoImage, "logo") : undefined;
  const header = doc.createElement("header");
  render(
    html`${logo ? html`<img src=${logo} alt="" />` : nothing}
      <h1>${menu.name}</h1>`,
    header,
  );
  const words = guestMenuWords(menu.language, options.defaultLanguage);
  const key = new Set<string>();
  const continuation = new Map<HTMLElement, string>();
  const selectable = new Map<string, Section>();
  const loose: GuestMember[] = [];
  for (const member of menu.members) {
    if (member.kind === "section" && member.printSectionId !== undefined) {
      if (standaloneSet) loose.push(...member.members);
      else selectable.set(member.printSectionId, member);
    } else loose.push(member);
  }
  const sections = printSectionsFor(
    [...selectable].map(([id, { name }]) => ({ id, name })),
    preferences,
    menuId,
  );
  const selected = sections
    .filter((section) => section.included)
    .map((section) => {
      const member = selectable.get(section.id)!;
      return { ...section, members: section.id === menuId ? member.members : [member] };
    });
  const groups = new Map<HTMLElement, HTMLElement[]>();
  const blocksFor = (members: GuestMember[], priceGroup?: PriceGroup): HTMLElement[] =>
    [...dishBlocks(members, priceGroup)].flatMap((item) => {
      const parts = dishContent(item, options, words, key, priceGroup);
      let course: HTMLElement[] | undefined;
      let courseName = "";
      const group = parts.map((content, index) => {
        const block = doc.createElement("div");
        block.className = "block";
        block.toggleAttribute(
          "data-set-end",
          item.dish.kind === "set_menu" && index === parts.length - 1,
        );
        if (index === 0) {
          block.dataset.opening =
            item.dish.kind === "set_menu" || item.headings.some(({ nested }) => !nested)
              ? "group"
              : item.headings.length
                ? "section"
                : "dish";
        }
        render(content, block);
        if (priceGroup && block.querySelector(".price-labels")) block.dataset.priceRow = "";
        if (standaloneSet) {
          const heading = block.querySelector(".set-course")?.textContent;
          if (heading) {
            courseName = heading;
            course = [];
            groups.set(block, course);
          } else if (courseName) continuation.set(block, courseName);
          course?.push(block);
        } else {
          const name = index === 0 ? item.section : item.dish.name;
          if (name) continuation.set(block, name);
        }
        return block;
      });
      if (!standaloneSet && item.dish.kind === "set_menu" && group.length > 1)
        groups.set(group[0]!, group);
      return group;
    });
  const panelIds = new Set(
    preferences.layout === "side-panel" ? preferences.sidePanelSections : [],
  );
  function bandsFor(priceGroup?: PriceGroup): [HTMLElement[], HTMLElement[]][] {
    let band: [HTMLElement[], HTMLElement[]] = [blocksFor(loose, priceGroup), []];
    const bands = [band];
    for (const section of selected) {
      const blocks = blocksFor(section.members, priceGroup);
      if (!blocks.length) continue;
      if (section.newPage && (band[0].length || band[1].length)) {
        band = [[], []];
        bands.push(band);
      }
      band[panelIds.has(section.id) ? 1 : 0].push(...blocks);
    }
    return bands;
  }

  let bands: ReturnType<typeof bandsFor>;
  if (preferences.layout === "price-list") {
    const names = new Set<string>();
    for (const members of [loose, ...selected.map((section) => section.members)]) {
      for (const { dish } of placedDishes(members)) {
        if (dish.kind !== "product") continue;
        for (const { name } of dish.variants) if (name) names.add(name);
      }
    }
    // Reserve a third of the area inside the sheet's insets for dish names.
    const available = Math.min(priceListWidth, width * 0.85 - 2) * (2 / 3);
    const perSheet = Math.max(1, Math.floor(available / priceColumnWidth));
    const columns = [...names];
    bands = [];
    const earlier = new Set<string>();
    for (let start = 0; start < Math.max(1, columns.length); start += perSheet) {
      const group = columns.slice(start, start + perSheet);
      bands.push(...bandsFor({ columns: group, earlier }));
      for (const column of group) earlier.add(column);
    }
  } else bands = bandsFor();
  const sidePanel = bands.some(([, panel]) => panel.length > 0);
  const fill = options.appearance?.headingColor ?? tokens["--wt-color-primary-text"]!;
  if (sidePanel) {
    root.style.setProperty(
      "--panel-ink",
      contrastRatio(fill, "#ffffff") >= 4.5 ? "#ffffff" : "#000000",
    );
    doc.documentElement.style.setProperty(
      "--paper-background",
      "linear-gradient(to right, var(--paper-color) var(--panel-start), var(--panel-fill) var(--panel-start))",
    );
    doc.documentElement.style.setProperty("--panel-fill", fill);
  } else {
    doc.documentElement.style.removeProperty("--paper-background");
    doc.documentElement.style.removeProperty("--panel-fill");
  }

  function addSheet(): [HTMLElement, HTMLElement] {
    const page = doc.createElement("section");
    page.className = "sheet";
    page.toggleAttribute("data-panel", sidePanel);
    const main = doc.createElement("div");
    const secondary = doc.createElement("div");
    main.className = secondary.className = "column";
    if (sidePanel) secondary.classList.add("panel");
    const title = header.cloneNode(true) as HTMLElement;
    if (root.childElementCount) {
      title.className = "running";
      title.textContent = standaloneSet ? `${menu.name} (${words.text.continued})` : menu.name;
    }
    page.append(title, main);
    if (twoColumns || sidePanel) page.append(secondary);
    root.append(page);
    return [main, secondary];
  }

  let legend: HTMLElement | undefined;
  if (preferences.allergens === "icons" && key.size > 0) {
    legend = doc.createElement("footer");
    render(
      html`<h2 lang=${words.language}>${words.text.key}</h2>
        ${[...key].map(
          (code) =>
            html`<div class="legend-row" lang=${words.language}>
              ${glyph(`allergen-${code}`, words.text[code]!)}${words.text[code]}
            </div>`,
        )}`,
      legend,
    );
  }
  const first = addSheet();
  for (const [main, panel] of bands) {
    first[0].append(...main);
    first[1].append(...panel);
  }
  if (legend) first[0].append(legend);
  await Promise.allSettled(
    [...root.querySelectorAll("img")].map(async (img) => {
      try {
        await img.decode();
      } catch {
        if (img.closest("header")) header.querySelector("img")?.remove();
        img.remove();
      }
    }),
  );
  // Resolve used fonts before measuring, including glyphs that only occur on later pages.
  root.getBoundingClientRect();
  await doc.fonts.ready;
  function continueIn(column: HTMLElement, block: HTMLElement) {
    const name = continuation.get(block);
    if (name) {
      const heading = doc.createElement("h2");
      heading.className = standaloneSet ? "set-course" : "continued";
      heading.textContent = `${name} (${words.text.continued})`;
      column.append(heading);
    }
  }
  const fits = (column: HTMLElement, block: Element) =>
    block.getBoundingClientRect().bottom <= column.getBoundingClientRect().bottom;
  const filledTo = (column: HTMLElement) =>
    column.lastElementChild?.getBoundingClientRect().bottom ?? column.getBoundingClientRect().top;
  function flow(blocks: HTMLElement[], columnAt: (index: number) => HTMLElement) {
    let index = 0;
    let column = columnAt(index);
    for (const block of blocks) {
      if (block.parentElement === column) continue;
      const group = groups.get(block);
      if (group && column.childElementCount) {
        const roomAlreadyUsed =
          standaloneSet &&
          filledTo(column) - column.getBoundingClientRect().top >= column.clientHeight / 3;
        const last = group.at(-1)!;
        column.append(...group);
        if (fits(column, last)) continue;
        const secondChoice = group[2];
        const beforeShortTail = group.at(-5); // Count the total with the choices it follows.
        if (
          !standaloneSet ||
          !secondChoice ||
          !fits(column, secondChoice) ||
          (roomAlreadyUsed && (!beforeShortTail || fits(column, beforeShortTail)))
        ) {
          const next = columnAt(index + 1);
          continueIn(next, block);
          next.append(...group);
          if (fits(next, last)) {
            index++;
            column = next;
            continue;
          }
          next.replaceChildren();
        } else {
          for (const part of group) part.remove();
        }
      }
      column.append(block);
      if (fits(column, block)) continue;
      if (column.childElementCount === 1) return false;
      column = columnAt(++index);
      continueIn(column, block);
      column.append(block);
      if (!fits(column, block)) return false;
    }
    return true;
  }
  function balance([left, right]: [HTMLElement, HTMLElement], keyTop?: number) {
    if (keyTop === undefined && right.childElementCount && !standaloneSet) return;
    const leftBlocks = [...left.querySelectorAll<HTMLElement>(":scope > .block")];
    const rightBlocks = [...right.querySelectorAll<HTMLElement>(":scope > .block")];
    const first = leftBlocks[0];
    if (!first) return;
    const blocks = [...leftBlocks, ...rightBlocks];
    const leftTop = first.getBoundingClientRect().top;
    const rightTop = rightBlocks[0]?.getBoundingClientRect().top ?? filledTo(right);
    const leftHeight = filledTo(left) - leftTop;
    const middle = (leftHeight + filledTo(right) - rightTop) / 2;
    const setMenuParts = new Set([...groups.values()].flatMap((group) => group.slice(1)));
    const distance = (block: HTMLElement) =>
      Math.abs(
        block.getBoundingClientRect().top +
          (block.parentElement === left ? -leftTop : leftHeight - rightTop) -
          middle,
      );
    const split = blocks
      .slice(1)
      .filter((block) => !setMenuParts.has(block))
      .sort((a, b) => distance(a) - distance(b))[0];
    if (!split) return;
    const oldLeft = [...left.childNodes];
    const oldRight = [...right.childNodes];
    const index = blocks.indexOf(split);
    left.replaceChildren(
      ...oldLeft.filter((node) => node === first.previousSibling),
      ...blocks.slice(0, index),
    );
    right.replaceChildren();
    continueIn(right, split);
    right.append(...blocks.slice(index));
    const bottom = keyTop ?? right.getBoundingClientRect().bottom;
    if (Math.max(filledTo(left), filledTo(right)) > bottom) {
      left.replaceChildren(...oldLeft);
      right.replaceChildren(...oldRight);
    }
  }

  first.forEach((column) => column.replaceChildren());
  let last = first;
  for (const [batch, [main, panel]] of bands.entries()) {
    const sheets = [batch === 0 ? first : addSheet()];
    const sheetAt = (index: number): [HTMLElement, HTMLElement] => (sheets[index] ??= addSheet());
    if (
      !flow(main, (index) =>
        twoColumns ? sheetAt(Math.floor(index / 2))[index % 2]! : sheetAt(index)[0],
      ) ||
      (sidePanel && !flow(panel, (index) => sheetAt(index)[1]))
    )
      return null;
    last = sheets.at(-1)!;
    if (twoColumns) balance(last);
  }
  if (legend && twoColumns) {
    const [left, right] = last;
    left.parentElement!.append(legend);
    const top = legend.getBoundingClientRect().top;
    if (top < Math.max(filledTo(left), filledTo(right))) balance(last, top);
    if (top < Math.max(filledTo(left), filledTo(right)) || !fits(left, legend)) {
      const [next] = addSheet();
      next.parentElement!.append(legend);
      if (!fits(next, legend)) return null;
    }
  } else if (legend) {
    const column = last[1].childElementCount ? last[1] : last[0];
    column.append(legend);
    if (!fits(column, legend)) {
      if (sidePanel && column === last[1]) {
        const main = last[0];
        main.parentElement!.append(legend);
        if (legend.getBoundingClientRect().top >= filledTo(main) && fits(main, legend))
          return root.childElementCount;
      }
      const [next] = addSheet();
      const lastBlock = column.querySelector<HTMLElement>(":scope > .block:last-of-type");
      if (preferences.layout === "card" && lastBlock?.previousElementSibling?.matches(".block")) {
        const course = standaloneSet
          ? [...groups.values()].find((parts) => parts.at(-1) === lastBlock)
          : undefined;
        const closing =
          course?.[0]?.parentElement === column &&
          course[0].previousElementSibling?.matches(".block")
            ? course
            : course?.at(-2)?.parentElement === column
              ? course.slice(-2)
              : [lastBlock];
        continueIn(next, closing[0]!);
        next.append(...closing, legend);
        if (fits(next, legend)) return root.childElementCount;
        column.append(...closing);
        next.replaceChildren();
      }
      next.append(legend);
      if (!fits(next, legend)) return null;
    }
  }
  return root.childElementCount;
}
