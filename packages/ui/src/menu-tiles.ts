import { css, html, nothing, type TemplateResult } from "lit";
import { arrangeHome, type HomeOrder } from "@waitron/shared";
import "./components/wt-button.js";
import "./components/wt-icon.js";
import { currentContentLanguages } from "./content-languages.js";

export const menuHomeStyles = css`
  .divider {
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
  }

  .divider::before,
  .divider::after {
    content: "";
    flex: 1;
    border-block-start: 1px solid var(--wt-color-border);
  }
`;

interface MenuDishFace {
  name: string;
  price: string;
  before?: TemplateResult | typeof nothing;
  nameStart?: TemplateResult | typeof nothing;
  after?: TemplateResult;
}

export function menuDishFace({
  name,
  price,
  before,
  nameStart,
  after,
}: MenuDishFace): TemplateResult {
  return html`<span class="label">
    ${before}
    <span class="name" lang=${currentContentLanguages().defaultLanguage}>${nameStart}${name}</span>
    <span class="price">${price}</span>
    ${after}
  </span>`;
}

/** The clock in a tile's top corner, drawn on a dish within ten minutes of its last orders or
 * past them, and on a section whose every dish has it. */
export function menuTileClock(): TemplateResult {
  return html`<wt-icon class="last-orders" name="clock" aria-hidden="true"></wt-icon>`;
}

export function menuSectionTile(
  name: string,
  kindLabel: string,
  open?: () => void,
  filterNotice?: string,
  clock = false,
): TemplateResult {
  const filtered = open === undefined;
  return html`<wt-button
    class="tile"
    data-kind="section"
    data-last-orders=${clock ? "clock" : nothing}
    ?data-filtered=${filtered}
    ?disabled=${filtered}
    @click=${open ?? nothing}
  >
    <span class="label">
      ${clock ? menuTileClock() : nothing}
      <wt-icon name="menu-section" aria-hidden="true"></wt-icon>
      <span class="name">${name}</span>
      <span class="section-kind">${kindLabel}</span>
      ${filterNotice === undefined ? nothing : html`<span class="kind">${filterNotice}</span>`}
    </span>
  </wt-button>`;
}

export function menuGrid(content: unknown, editing = false): TemplateResult {
  return html`<div class="grid" ?data-editing=${editing}>${content}</div>`;
}

type MenuCells = readonly (TemplateResult | typeof nothing)[];

export function menuHome(
  order: HomeOrder,
  labels: { shortcuts: string; menu: string },
  shortcuts: MenuCells,
  members: MenuCells,
  editableShortcuts?: TemplateResult,
): TemplateResult {
  const { blocks, divider } = arrangeHome(
    order,
    editableShortcuts !== undefined || shortcuts.some((cell) => cell !== nothing),
    members.some((cell) => cell !== nothing),
  );
  return html`${blocks.map((block, place) => {
    const label = labels[block];
    const editing = block === "shortcuts" && editableShortcuts !== undefined;
    const cells =
      block === "menu"
        ? members
        : (editableShortcuts ??
          shortcuts.map((cell) =>
            cell === nothing ? html`<span class="slot" aria-hidden="true"></span>` : cell,
          ));
    const region = block === "shortcuts" ? "shortcuts" : "structure";
    return place === 1 && divider
      ? html`<section data-region=${region} aria-labelledby=${`${region}-divider`}>
          <h2 class="divider" id=${`${region}-divider`}><span>${label}</span></h2>
          ${menuGrid(cells, editing)}
        </section>`
      : html`<section data-region=${region} aria-label=${label}>
          ${menuGrid(cells, editing)}
        </section>`;
  })}`;
}
