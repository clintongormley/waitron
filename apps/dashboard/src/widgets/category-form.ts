import type { CategoryNameDraft } from "./product-list.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type { DashboardApi, Product } from "../api/client.js";
import { categoryColor, compareLabels, type CalendarColour } from "@waitron/shared";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function renamedCategory(draft: CategoryNameDraft | null, categories: CategorySummary[]) {
  return draft?.kind === "rename"
    ? categories.find(({ id }) => id === draft.categoryId)
    : undefined;
}

export function saveCategoryName(
  api: DashboardApi,
  draft: CategoryNameDraft,
  name: string,
  color: CalendarColour | null | undefined,
  categories: CategorySummary[],
) {
  const current = renamedCategory(draft, categories)?.color ?? null;
  const colored = color !== undefined && color !== current ? { color } : {};
  return draft.kind === "create"
    ? api.createCategory({ name, parentId: draft.parentId, ...colored })
    : api.updateCategory(draft.categoryId, { name, ...colored });
}

/** Whose colour the chooser is open for: a category's row, the name box, or All products' row. */
export type ColorTarget =
  { kind: "row"; category: CategorySummary } | { kind: "box" } | { kind: "default" };

export function colorHeading(target: ColorTarget, renamed: CategorySummary | undefined): string {
  const name =
    target.kind === "row"
      ? target.category.name
      : target.kind === "default"
        ? t("folders.all_products")
        : renamed?.name;
  return name === undefined
    ? t("folders.new_color_heading")
    : fill("folders.color_heading", { name });
}

export function chooserInheritedColor(
  target: ColorTarget | null,
  draft: CategoryNameDraft | null,
  categories: CategorySummary[],
  defaultColor: CalendarColour | null,
): CalendarColour | null | undefined {
  if (!target || target.kind === "default") return undefined;
  const byId = new Map(categories.map((category) => [category.id, category]));
  const parent =
    target.kind === "row"
      ? (byId.get(target.category.id) ?? target.category).parentId
      : draft?.kind === "create"
        ? draft.parentId
        : (renamedCategory(draft, categories)?.parentId ?? null);
  return categoryColor(parent, byId, defaultColor);
}

export function byLabel(a: string, b: string): number {
  return compareLabels(a, b, currentLocale());
}

export const PATH_SEPARATOR = " › ";

/** The category, then each category above it, stopping at a parent the list lacks or a loop. */
export function categoryAncestors(
  category: CategorySummary,
  categories: readonly CategorySummary[],
): CategorySummary[] {
  const chain: CategorySummary[] = [];
  const seen = new Set<string>();
  let current: CategorySummary | undefined = category;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current = categories.find((item) => item.id === current!.parentId);
  }
  return chain;
}

export function categoryPath(
  category: CategorySummary,
  categories: readonly CategorySummary[],
): string {
  return categoryAncestors(category, categories)
    .map(({ name }) => name)
    .reverse()
    .join(PATH_SEPARATOR);
}

export function categoryWithDescendants(
  roots: string | readonly string[],
  categories: readonly CategorySummary[],
): Set<string> {
  const ids = new Set(typeof roots === "string" ? [roots] : roots);
  let grew = true;
  while (grew) {
    grew = false;
    for (const category of categories)
      if (category.parentId !== null && ids.has(category.parentId) && !ids.has(category.id)) {
        ids.add(category.id);
        grew = true;
      }
  }
  return ids;
}

export function activeProductIdsInCategories(
  categoryIds: readonly string[],
  products: readonly Product[],
  categories: readonly CategorySummary[],
): string[] {
  if (!categoryIds.length) return [];
  const subtree = categoryWithDescendants(categoryIds, categories);
  return products
    .filter(({ active, categoryId }) => active && categoryId !== null && subtree.has(categoryId))
    .map(({ id }) => id);
}

const FIELD_BY_CODE = new Map([
  ["category.invalid", "name"],
  ["category.name_taken", "name"],
  ["category.parent_cycle", "parent"],
]);
const FIELD_BY_REQUEST_FIELD = new Map([
  ["name", "name"],
  ["parentId", "parent"],
  ["color", "color"],
]);

/** A refused category write, keyed by the field it concerns (`name`, `parent` or `color`), or
 * `_form` when it concerns none. `parentId` is the parent the refused write named. */
export function categoryRefusalErrors(
  error: unknown,
  parentId: string | null = null,
): Record<string, string> {
  const code = codeOf(error);
  const message = codeMessage(code);
  const params = (error as { params?: { field?: unknown; categoryId?: unknown } }).params ?? {};
  let field = FIELD_BY_CODE.get(code);
  if (code === "category.not_found" && parentId !== null && params.categoryId === parentId)
    field = "parent";
  if (code === "category.invalid" && params.field === "color") field = "color";
  if (code === "management.request_invalid" && typeof params.field === "string")
    field = FIELD_BY_REQUEST_FIELD.get(params.field);
  return { [field ?? "_form"]: field === "color" ? t("editor.field_rejected") : message };
}
