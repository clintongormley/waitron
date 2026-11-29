import {
  formatMoney,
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
import { prepareMenuAppearance } from "./customer-menu-appearance.js";

const paperSize = { a3: [297, 420], a4: [210, 297], a5: [148, 210] } as const;
const headingsByDepth = [literal`h2`, literal`h3`, literal`h4`, literal`h5`] as const;
const fontUrl = new URL("./assets/menu-noto-sans.woff2", import.meta.url).href;
const printStyles = `
  @font-face { font-family: "Waitron Menu Noto Sans"; src: url("${fontUrl}") format("woff2"); font-weight: 100 900; }
  body { margin: 0; }
  main { display: flow-root; font-family: var(--wt-font-family); font-size: calc(11pt * var(--paper-type));
    line-height: 1.35; font-variant-ligatures: none; }
  .sheet { box-sizing: border-box; inline-size: calc(var(--paper-width) - 2mm);
    block-size: calc(var(--paper-height) - 15mm); padding: 10mm calc(var(--paper-width) * .075);
    color: var(--wt-color-text); background: var(--wt-color-bg);
    display: flex; flex-direction: column; overflow-wrap: anywhere;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet + .sheet { break-before: page; }
  @media print {
    html, body { background: var(--paper-color); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sheet { margin-inline: 1mm; }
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
  .set-total { font-size: calc(20pt * var(--paper-type)); margin-block-start: 4mm; }
  .declarations { font-size: calc(9pt * var(--paper-type)); }
  .declarations > span, .legend-row { display: inline-flex; gap: 1mm; align-items: center; }
  .declarations > span { margin-inline-start: 1.5mm; }
  .declarations > span:has(svg) { vertical-align: middle; }
  .block + footer { padding-block-start: 14mm; }
  footer h2 { margin-block-end: 2mm; }
  .legend-row { margin-inline: 1.5mm; }
  svg { inline-size: 6.5mm; block-size: 6.5mm; fill: currentColor; flex: none; }
  @media screen {
    .sheet { block-size: var(--paper-height); padding-block-end: 25mm;
      box-shadow: inset 0 0 0 .2mm var(--wt-color-border); }
    .sheet + .sheet { margin-block-start: 5mm; }
  }
`;

type Dish = Exclude<GuestMember, { kind: "section" }>;
type Words = ReturnType<typeof guestMenuWords>;
export interface PrintMenuOptions {
  menu: PublicGuestMenu;
  menuId?: string;
  defaults: WaitronDefaults;
  preferences: CustomerMenuPrintPreferences;
  appearance?: CustomerMenuStyleAppearance;
  defaultLanguage: string;
  photoSource?: (filename: string, size: "small" | "large" | "logo") => string | undefined;
}

type Section = Extract<GuestMember, { kind: "section" }>;

function* placedDishes(
  members: GuestMember[],
  path: Section[] = [],
): Generator<{ dish: Dish; path: Section[] }> {
  for (const member of members) {
    if (member.kind === "section") yield* placedDishes(member.members, [...path, member]);
    else yield { dish: member, path };
  }
}

function* dishBlocks(members: GuestMember[]) {
  let previous: Section[] = [];
  for (const { dish, path } of placedDishes(members)) {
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
    const courseTag = headingsByDepth[level + 1]!;
    const courses = dish.lines.flatMap((line) => {
      const course = staticHtml`<${courseTag} class="set-course">${courseLabel(line, language)}</${courseTag}>`;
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
    const heading = staticHtml`${title}<${titleTag} class="set-title">${dish.name}</${titleTag}>`;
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
                    ({ choice, allergens, dietary }, index) =>
                      html`<span>
                        ${index ? html`<span aria-hidden="true">·&nbsp;</span>` : nothing}${choice.name}
                        <span class="price">${amount(choice)}</span>
                        ${labels({
                          allergens: allergens.filter(
                            ({ label }) => !common.allergens.some((item) => item.label === label),
                          ),
                          dietary: dietary.filter((diet) => !common.dietary.includes(diet)),
                        })}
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
    headingColor: onWhite(appearance?.headingColor),
  })!;
}

export async function renderPrintMenu(
  doc: Document,
  options: PrintMenuOptions,
): Promise<number | null> {
  const { menu, menuId, preferences } = options;
  const { tokens, logoImage, uppercaseNames, dishLines } = printAppearance(options);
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
  style.textContent = `@page { size: ${width}mm ${height}mm; margin: 0; } ${printStyles}`;
  root.style.setProperty("--paper-width", `${width}mm`);
  root.style.setProperty("--paper-height", `${height}mm`);
  root.style.setProperty("--paper-type", String(Math.min(1.28, Math.max(0.92, width / 210))));
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  root.toggleAttribute("data-capitals", uppercaseNames === true);
  root.toggleAttribute("data-lines", dishLines === true);
  root.dataset.photos = preferences.photos;
  root.style.setProperty("--photo-small", preferences.paper === "a3" ? "40mm" : "30mm");
  const logo = logoImage ? options.photoSource?.(logoImage, "logo") : undefined;
  const header = doc.createElement("header");
  render(
    html`${logo ? html`<img src=${logo} alt="" />` : nothing}
      <h1>${menu.name}</h1>`,
    header,
  );
  function addSheet() {
    const page = doc.createElement("section");
    page.className = "sheet";
    const column = doc.createElement("div");
    column.className = "column";
    const title = header.cloneNode(true) as HTMLElement;
    if (root.childElementCount) {
      title.className = "running";
      title.textContent = menu.name;
    }
    page.append(title, column);
    root.append(page);
    return column;
  }
  const words = guestMenuWords(menu.language, options.defaultLanguage);
  const key = new Set<string>();
  const continuation = new Map<HTMLElement, string>();
  const selectable = new Map<string, Section>();
  const loose: GuestMember[] = [];
  for (const member of menu.members) {
    if (member.kind === "section" && member.printSectionId !== undefined)
      selectable.set(member.printSectionId, member);
    else loose.push(member);
  }
  const sections = printSectionsFor(
    [...selectable].map(([id, { name }]) => ({ id, name })),
    preferences,
    menuId,
  );
  const setMenus = new Map<HTMLElement, HTMLElement[]>();
  const blocksFor = (members: GuestMember[]): HTMLElement[] =>
    [...dishBlocks(members)].flatMap((item) => {
      const parts = dishContent(item, options, words, key);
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
        const name = index === 0 ? item.section : item.dish.name;
        if (name) continuation.set(block, name);
        return block;
      });
      if (item.dish.kind === "set_menu" && group.length > 1) setMenus.set(group[0]!, group);
      return group;
    });
  const blocks = blocksFor(loose);
  const pageBreaks = new Set<HTMLElement>();
  for (const section of sections) {
    if (!section.included) continue;
    const member = selectable.get(section.id)!;
    const group = blocksFor(section.id === menuId ? member.members : [member]);
    if (section.newPage && group[0]) pageBreaks.add(group[0]);
    blocks.push(...group);
  }
  if (preferences.allergens === "icons" && key.size > 0) {
    const legend = doc.createElement("footer");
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
    blocks.push(legend);
  }
  let column = addSheet();
  column.append(...blocks);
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
  function continueOnSheet(block: HTMLElement) {
    const column = addSheet();
    const name = continuation.get(block);
    if (name) {
      const heading = doc.createElement("h2");
      heading.className = "continued";
      heading.textContent = `${name} (${words.text.continued})`;
      column.append(heading);
    }
    return column;
  }
  column.replaceChildren();
  for (const block of blocks) {
    if (block.parentElement === column) continue;
    if (pageBreaks.has(block) && column.childElementCount > 0) column = addSheet();
    const setMenu = setMenus.get(block);
    if (setMenu && column.childElementCount) {
      const last = setMenu.at(-1)!;
      column.append(...setMenu);
      if (last.getBoundingClientRect().bottom <= column.getBoundingClientRect().bottom) continue;
      const next = continueOnSheet(block);
      next.append(...setMenu);
      if (last.getBoundingClientRect().bottom <= next.getBoundingClientRect().bottom) {
        column = next;
        continue;
      }
      next.parentElement!.remove();
    }
    column.append(block);
    if (block.getBoundingClientRect().bottom <= column.getBoundingClientRect().bottom) continue;
    if (column.childElementCount === 1) return null;
    column = continueOnSheet(block);
    column.append(block);
    if (block.getBoundingClientRect().bottom > column.getBoundingClientRect().bottom) return null;
  }
  return root.childElementCount;
}
