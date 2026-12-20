import type { CalendarColour } from "@waitron/shared";
import type { CategoryNameDraft } from "./product-list.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type { DashboardApi, Product } from "../api/client.js";
import { compareLabels } from "@waitron/shared";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";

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
    .filter(
      ({ active, primaryCategoryId }) =>
        active && primaryCategoryId !== null && subtree.has(primaryCategoryId),
    )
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
