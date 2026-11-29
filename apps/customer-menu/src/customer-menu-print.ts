import {
  formatMoney,
  guestMenuWords,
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
import { allergenLabels, courseLabel, dishPrice, unitRate } from "./customer-menu-dish.js";
import { prepareMenuAppearance } from "./customer-menu-appearance.js";

const paperSize = { a3: [297, 420], a4: [210, 297], a5: [148, 210] } as const;
const fontUrl = new URL("./assets/menu-noto-sans.woff2", import.meta.url).href;
const printStyles = `
  @font-face { font-family: "Waitron Menu Noto Sans"; src: url("${fontUrl}") format("woff2"); font-weight: 100 900; }
  body { margin: 0; }
  main { display: flow-root; font-family: var(--wt-font-family); font-size: 11pt; line-height: 1.35; font-variant-ligatures: none; }
  .sheet { box-sizing: border-box; inline-size: calc(var(--paper-width) - 2mm);
    block-size: calc(var(--paper-height) - 15mm); padding: 10mm;
    color: var(--wt-color-text); background: var(--wt-color-bg);
    display: flex; flex-direction: column; overflow-wrap: anywhere;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet + .sheet { break-before: page; }
  @media print {
    html, body { background: var(--paper-color); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
  header { display: flex; align-items: center; justify-content: center; gap: 4mm; margin-block-end: 4mm; }
  header img { inline-size: 24mm; block-size: 11mm; object-fit: contain; }
  h1, h2, h3 { font-family: var(--wt-menu-heading-font); color: var(--wt-menu-heading-color, var(--wt-color-text)); margin: 0; }
  h1 { font-size: 20pt; }
  h2, h3 { margin-block: 2mm 1mm; text-align: center; }
  h2 { font-size: 14pt; } h3 { font-size: 12pt; }
  .column { flex: 1; min-block-size: 0; inline-size: min(100%, 140mm); margin-inline: auto; }
  .block { break-inside: avoid; }
  .dish { padding-block: 2mm; }
  [data-lines] .block[data-dish-end] { border-block-end: .2mm solid var(--wt-menu-dish-line); }
  .set-choice { padding-inline-start: 4mm; }
  .entry { display: flex; justify-content: space-between; gap: 3mm; }
  [data-capitals] .entry strong { text-transform: uppercase; }
  .price { white-space: nowrap; }
  p, ul { margin: 1mm 0 0; }
  .photo { display: block; float: inline-end; inline-size: 22mm; block-size: 18mm; object-fit: cover; margin: 2mm 0 0 3mm; }
  [data-photos="large"] .photo { inline-size: 38mm; block-size: 28mm; }
  .dish { display: flow-root; }
  .declarations { display: flex; flex-wrap: wrap; align-items: center; gap: 1mm 3mm; }
  .declarations span, .legend-row { display: inline-flex; gap: 1mm; align-items: center; }
  svg { inline-size: 4mm; block-size: 4mm; fill: currentColor; flex: none; }
  @media screen {
    .sheet { margin: 0 auto 19mm; box-shadow: 0 15mm var(--wt-color-bg); }
    .sheet:last-child { margin-block-end: 15mm; }
  }
`;

type Dish = Exclude<GuestMember, { kind: "section" }>;
type Words = ReturnType<typeof guestMenuWords>;
export interface PrintMenuOptions {
  menu: PublicGuestMenu;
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
    yield { dish, headings };
    previous = path;
  }
}

function glyph(key: string, label: string) {
  return html`<svg viewBox="0 0 16 16" role="img" aria-label=${label}>
    <path d=${NUTRITION_ICONS[key]}></path>
  </svg>`;
}

function declarations(value: GuestDeclarations, words: Words, icons: boolean, key: Set<string>) {
  const allergens = allergenLabels(value.allergens, words);
  if (allergens.length === 0 && value.dietary.length === 0) return nothing;
  return html`<p class="declarations" lang=${words.language}>
    ${allergens.map(({ code, label, kinds }) => {
      key.add(code);
      return icons
        ? html`<span>${glyph(`allergen-${code}`, label)}${kinds || nothing}</span>`
        : html`<span>${label}</span>`;
    })}
    ${value.dietary.map((diet) => html`<span>${words.text[diet]}</span>`)}
  </p>`;
}

function dishContent(
  { dish, headings }: { dish: Dish; headings: { name: string; nested: boolean }[] },
  options: PrintMenuOptions,
  words: Words,
  key: Set<string>,
) {
  const { language } = options.menu;
  const { photos, allergens } = options.preferences;
  const labels = (value: GuestDeclarations) =>
    declarations(value, words, allergens === "icons", key);
  const price =
    dish.kind === "product" ? dishPrice(dish, language) : formatMoney(dish.price, language);
  const nameAndPrice = html`<div class="entry">
    <strong>${dish.name}</strong><span class="price">${price}</span>
  </div>`;
  const title = headings.map(({ name, nested }) =>
    nested ? html`<h3>${name}</h3>` : html`<h2>${name}</h2>`,
  );
  const choiceRow = (choice: GuestChoice, price: string) => html`
    <div class="entry"><span>${choice.name}</span><span class="price">${price}</span></div>
    ${labels(choice)}
  `;
  const amount = (choice: GuestChoice) =>
    formatMoney(choice.price, language) + unitRate(choice.unit);
  if (dish.kind === "set_menu") {
    const courses = dish.lines.flatMap((line) => {
      const course = html`<p>${courseLabel(line, language)}</p>`;
      if (line.choices.length === 0) return [course];
      return line.choices.map(
        (choice, index) => html`
          ${index === 0 ? course : nothing}
          <div class="set-choice">
            ${choiceRow(choice, choice.price === "0.00" ? "" : `+${amount(choice)}`)}
          </div>
        `,
      );
    });
    const [first, ...rest] = courses;
    return [
      html`${title}
        <div class="dish">${nameAndPrice}</div>
        ${first ?? nothing}`,
      ...rest,
    ];
  }
  const photo =
    dish.image && photos !== "none" ? options.photoSource?.(dish.image, photos) : undefined;
  return [
    html`${title}
      <div class="dish">
        ${nameAndPrice} ${photo ? html`<img class="photo" src=${photo} alt="" />` : nothing}
        ${dish.description ? html`<p>${dish.description}</p>` : nothing} ${labels(dish)}
        ${
          dish.variants.length
            ? html`<ul>
                ${dish.variants.map((choice) => html`<li>${choiceRow(choice, amount(choice))}</li>`)}
              </ul>`
            : nothing
        }
      </div>`,
  ];
}

function printAppearance({ defaults, appearance, preferences }: PrintMenuOptions) {
  if (preferences.pageColor === "style") return prepareMenuAppearance(defaults, appearance ?? {})!;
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
  const { menu, preferences } = options;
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
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  root.toggleAttribute("data-capitals", uppercaseNames === true);
  root.toggleAttribute("data-lines", dishLines === true);
  root.dataset.photos = preferences.photos;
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
    page.append(header.cloneNode(true), column);
    root.append(page);
    return column;
  }
  const words = guestMenuWords(menu.language, options.defaultLanguage);
  const key = new Set<string>();
  const blocks: HTMLElement[] = [...dishBlocks(menu.members)].flatMap((item) =>
    dishContent(item, options, words, key).map((content, index, parts) => {
      const block = doc.createElement("div");
      block.className = "block";
      block.toggleAttribute("data-dish-end", index === parts.length - 1);
      render(content, block);
      return block;
    }),
  );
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
  column.replaceChildren();
  for (const block of blocks) {
    column.append(block);
    if (block.getBoundingClientRect().bottom <= column.getBoundingClientRect().bottom) continue;
    if (column.childElementCount === 1) return null;
    column = addSheet();
    column.append(block);
    if (block.getBoundingClientRect().bottom > column.getBoundingClientRect().bottom) return null;
  }
  return root.childElementCount;
}
