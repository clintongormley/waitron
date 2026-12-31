import { html, nothing } from "lit";
import type { DeclarationMenu } from "@waitron/menu";
import "@waitron/ui/src/components/wt-banner.js";
import { conjunctionList } from "../i18n/list.js";
import { fill, t } from "../i18n/t.js";
import { sameValue, type ProductEditorDraft } from "./product-editor-model.js";
import { nutritionAllergensForComparison } from "./product-nutrition.js";

export interface ProductDeclarations {
  menus: DeclarationMenu[];
  refreshing: boolean;
  error: string;
  update: () => void;
}

export function comparableDeclarations(value: ProductEditorDraft) {
  return {
    allergens: nutritionAllergensForComparison(value.allergens),
    dietaryDeclarations:
      value.dietaryDeclarations === null ? null : [...value.dietaryDeclarations].sort(),
  };
}

export function declarationWarning(
  info: ProductDeclarations | undefined,
  saved: ProductEditorDraft | null,
  draft: ProductEditorDraft,
  suspended: boolean,
) {
  if (!info || !saved || saved.parentId) return nothing;
  const live = info.menus.filter((menu) => menu.live);
  const [first, second] = live;
  if (!first) return nothing;
  const message = !second
    ? fill("live_declarations.old_one", { name: first.name })
    : live.length === 2
      ? fill("live_declarations.old_two", { names: conjunctionList([first.name, second.name]) })
      : fill("live_declarations.old_many", { count: String(live.length) });
  return html`<wt-banner
    class="unpublished-menus"
    tone="warning"
    action-variant="secondary"
    .actionLabel=${t("live_declarations.update")}
    .actionLoading=${info.refreshing}
    .actionDisabled=${(suspended && !info.refreshing) || !sameValue(comparableDeclarations(saved), comparableDeclarations(draft))}
    @wt-banner-action=${info.update}
    ><span slot="message">${message}</span></wt-banner
  >`;
}
