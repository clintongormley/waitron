import { html, nothing, type TemplateResult } from "lit";
import {
  allowsChangeAfterSending,
  conjunctionList,
  type Decimal,
  type PlacedDish,
} from "@waitron/shared";
import type { TabLine, LineNutrition } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { OrderLine } from "../state/working-order.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { tabLineGross } from "../state/adjust-target.js";
import { pickGroups, type PickGroups } from "../state/portion-selection.js";
import { isListed } from "../state/sent-panel.js";
import { unsentNutrition } from "../widgets/unsent-nutrition.js";
import { nutritionIcons } from "../widgets/nutrition-icons.js";
import { nutritionDietLabels } from "../diet-labels.js";
import { optionAnswers } from "../widgets/option-snapshot.js";
import { lineProductName, productName } from "../widgets/product-name.js";
import { draftDishText, orderExtraLabel, trimQuantity } from "../widgets/dish-format.js";
import { apartInSetMenus } from "../state/portion-groups.js";
import { type DishSources, fallbackPortionKeys, sameSources } from "./table-order-sources.js";

export interface LinesIndex {
  lines: readonly TabLine[];
  byNo: Map<number, TabLine>;
  children: Map<number, TabLine[]>;
  /** The dishes an extra's station keeps from changing. */
  extraForbidsChange: Set<number>;
}

export function stationAllowsChange(row: TabLine): boolean {
  return (
    row.changesAfterSending === null ||
    allowsChangeAfterSending(row.changesAfterSending, row.firedAt !== null)
  );
}

export function shownName(product: TillProduct): string {
  return lineProductName(product) || t("basket.not_offered");
}

interface LineOptions {
  lines(): readonly TabLine[];
  products(): readonly TillProduct[];
  draftAllergyMark(line: OrderLine): TemplateResult | typeof nothing;
}

export class TableOrderLines {
  constructor(private readonly options: LineOptions) {}

  /** Memoised so a render triggered by a draft change does not recompute every line's gross. */
  #lineGrossByLineNo = new Map<number, Decimal>();

  rebuildGross(): void {
    this.#lineGrossByLineNo = new Map(
      this.options.lines().map((line) => [line.lineNo, tabLineGross(line)]),
    );
  }

  lineGross(line: TabLine): Decimal {
    return this.#lineGrossByLineNo.get(line.lineNo)!;
  }

  /** The STAFF label the server froze onto the line, falling back to the live menu, then to the raw
   * id for a product deactivated since the line was added. */
  nameForLine(line: TabLine): string {
    return line.name ?? this.#nameFor(line.productId);
  }

  /** `productId` cannot tell a child extras row from a dish, because a child carries the PICKED
   * product. */
  isChild(line: TabLine): boolean {
    return (line.parentLineNo ?? null) !== null;
  }

  #nameFor(productId: string | null): string {
    if (productId === null) return "";
    const product = this.options.products().find((candidate) => candidate.id === productId);
    return product ? productName(product) : productId;
  }

  displayQty(quantity: string): string {
    return trimQuantity(quantity);
  }

  /** Built from the current lines as they are when read, not at the last redraw: a press can land
   * between a new `lines` and the redraw that shows it. */
  #linesIndexed?: LinesIndex;

  linesIndex(): LinesIndex {
    const lines = this.options.lines();
    if (this.#linesIndexed?.lines !== lines) {
      const extraForbidsChange = new Set<number>();
      const children = new Map<number, TabLine[]>();
      for (const row of lines) {
        if (row.parentLineNo == null) continue;
        if (!stationAllowsChange(row)) extraForbidsChange.add(row.parentLineNo);
        const kept = children.get(row.parentLineNo);
        if (kept === undefined) children.set(row.parentLineNo, [row]);
        else kept.push(row);
      }
      this.#linesIndexed = {
        lines,
        byNo: new Map(lines.map((line) => [line.lineNo, line])),
        children,
        extraForbidsChange,
      };
    }
    return this.#linesIndexed;
  }

  #productIndex?: {
    products: readonly TillProduct[];
    byOffer: Map<string, TillProduct>;
    byId: Map<string, TillProduct>;
  };

  liveProduct(line: TabLine): TillProduct | undefined {
    const products = this.options.products();
    if (this.#productIndex?.products !== products) {
      const byOffer = new Map<string, TillProduct>();
      const byId = new Map<string, TillProduct>();
      for (const product of products) {
        if (product.menuItemId !== undefined && !byOffer.has(product.menuItemId))
          byOffer.set(product.menuItemId, product);
        if (!byId.has(product.id)) byId.set(product.id, product);
      }
      this.#productIndex = { products, byOffer, byId };
    }
    const { byOffer, byId } = this.#productIndex;
    const productId = line.parentProductId ?? line.productId;
    return (
      (line.menuItemId === null ? undefined : byOffer.get(line.menuItemId)) ??
      (productId === null ? undefined : byId.get(productId))
    );
  }

  /** A dish's name, and an extra's with its dish's, so two extras of one name can be told apart. */
  adjustName(line: TabLine): string {
    const dish = this.isChild(line) ? this.linesIndex().byNo.get(line.parentLineNo!) : undefined;
    return dish === undefined
      ? this.nameForLine(line)
      : fill(t("table.extra_of"), {
          extra: this.nameForLine(line),
          dish: this.nameForLine(dish),
        });
  }

  lineSummary(line: OrderLine, nameClass: string): TemplateResult {
    const name = shownName(line.product);
    const mark = this.options.draftAllergyMark(line);
    return html`<span class=${nameClass}
        >${draftDishText(name, line)}${this.nutrition(line)}${mark}</span
      >
      ${optionAnswers(line.optionSnapshots, { reads: "staff" }).map(
        (answer) => html`<span class="modifier-answer">${answer}</span>`,
      )}
      ${(line.extras ?? []).map(
        (extra) =>
          html`<span class="modifier-answer"
            >${orderExtraLabel(line, { ...extra, name: extra.name || t("basket.not_offered") })}</span
          >`,
      )}
      ${
        line.note === undefined
          ? nothing
          : html`<span class="line-note">${t("line.note.kitchen")}: ${line.note}</span>`
      }`;
  }

  nutrition(line: OrderLine | { nutrition?: LineNutrition }) {
    if ("product" in line) {
      const own = unsentNutrition(line);
      return nutritionIcons(own.allergens, own.dietaryDeclarations);
    }
    return nutritionIcons(
      line.nutrition?.allergens,
      nutritionDietLabels(undefined, line.nutrition?.dietaryDeclarations),
    );
  }

  waitingMark(line: TabLine): string {
    if (line.waitsInHeldGroup !== true) return "";
    const held = t("table.group_held");
    return line.course === undefined ? held : `${held} · ${line.course.name}`;
  }

  #dishGroups?: { sources: DishSources; groups: PickGroups };

  dishGroupsFor(sources: DishSources): PickGroups {
    const grouped = this.#dishGroups;
    if (grouped !== undefined && sameSources(grouped.sources, sources)) return grouped.groups;
    const keyOf = apartInSetMenus(sources.setMenus, fallbackPortionKeys(sources));
    const picked = pickGroups(sources.lines, keyOf, sources.balance);
    const inSetMenu = new Set(sources.setMenus?.dishes.map(({ lineId }) => lineId));
    // One member stands for all: the key holds price, cancelled quantity and extras, and each
    // set-menu dish stands alone.
    const groups = sources.freedLeftOut
      ? {
          ...picked,
          groups: picked.groups.filter(({ members, each }) =>
            isListed(members[0]!, each, inSetMenu),
          ),
        }
      : picked;
    this.#dishGroups = { sources, groups };
    return groups;
  }

  pickContents(line: TabLine, dishes: readonly PlacedDish[], lines: readonly TabLine[]): string {
    const names = dishes
      .filter(({ setMenuLineId }) => setMenuLineId === line.id)
      .flatMap(({ lineId }) => {
        const dish = lines.find(({ id }) => id === lineId);
        return dish === undefined ? [] : [this.nameForLine(dish)];
      });
    return names.length > 0
      ? fill(t("table.move_dishes_includes"), { dishes: conjunctionList(names, currentLocale()) })
      : "";
  }
}
