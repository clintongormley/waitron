import { html, nothing, type TemplateResult } from "lit";
import { pressLinkOnSpace } from "@waitron/ui";
import { foldForSearch, type MenuDocument, type TextSearch } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-notice.js";
import type { DashboardApi, MenuPatchTarget } from "../api/client.js";
import { guideHref } from "../help-guide.js";
import { t } from "../i18n/t.js";
import { menuPatchPath, openHere } from "../navigation.js";
import type { MenuPatchDialog } from "./menu-patch-dialog.js";
import { targetKey, type PatchTreeNode } from "./menu-patch-draft.js";
import "./status-dot.js";

export function matching(nodes: readonly PatchTreeNode[], search: TextSearch): PatchTreeNode[] {
  return nodes.flatMap((node) => {
    if (search.rank(foldForSearch(node.label)) !== undefined) return [node];
    const children = matching(node.children, search);
    return children.length === 0 ? [] : [{ ...node, children }];
  });
}

export function findNode(nodes: readonly PatchTreeNode[], key: string): PatchTreeNode | undefined {
  for (const node of nodes) {
    if (node.target !== null && targetKey(node.target) === key) return node;
    const found = findNode(node.children, key);
    if (found !== undefined) return found;
  }
  return undefined;
}

interface PatchLinkState {
  menuId: string;
  pick(target: MenuPatchTarget): Promise<void>;
}

function patchLink(
  target: MenuPatchTarget,
  state: PatchLinkState,
  look: { className: "node" | "link"; test?: string; current?: boolean },
  content: unknown,
): TemplateResult {
  return html`<a
    class=${look.className}
    href=${menuPatchPath(state.menuId, targetKey(target))}
    data-own-click
    data-test=${look.test ?? nothing}
    aria-current=${look.current ? "true" : nothing}
    @click=${openHere(() => void state.pick(target))}
    @keydown=${pressLinkOnSpace}
    >${content}</a
  >`;
}

interface PatchTreeState extends PatchLinkState {
  picked: string | null;
  marked: ReadonlySet<string>;
  changed(target: MenuPatchTarget): boolean;
}

export function renderPatchTree(
  nodes: readonly PatchTreeNode[],
  state: PatchTreeState,
): TemplateResult {
  return html`<ul>
    ${nodes.map(
      (node) =>
        html`<li>
          ${
            node.target === null
              ? html`<span class="group" data-test="label">${node.label}</span>`
              : renderNode(node.target, node.label, state)
          }
          ${node.children.length === 0 ? nothing : renderPatchTree(node.children, state)}
        </li>`,
    )}
  </ul>`;
}

function renderNode(target: MenuPatchTarget, label: string, state: PatchTreeState): TemplateResult {
  const current = targetKey(target) === state.picked;
  const content = html`<span data-test="label">${label}</span> ${
      state.changed(target)
        ? html`<dashboard-status-dot tone="primary" data-test="changed"></dashboard-status-dot
            ><span class="hidden">${t("menu_patch.changed")}</span>`
        : nothing
    }
    ${
      state.marked.has(targetKey(target))
        ? html`<span class="flag" data-test="needs-correcting"
            ><span aria-hidden="true">!</span
            ><span class="hidden">${t("menu_patch.needs_correcting")}</span></span
          >`
        : nothing
    }`;
  return patchLink(target, state, { className: "node", current }, content);
}

/** The variants under a product's fields, each with its price. */
export function renderVariants(
  offer: MenuDocument["offers"][string] | null,
  state: PatchLinkState & { values(target: MenuPatchTarget): string },
): TemplateResult | typeof nothing {
  if (offer === null || offer.variants.length === 0) return nothing;
  return html`<p class="note" data-test="variants-note">${t("menu_patch.variants_note")}</p>
    <h4>${t("menu_patch.variants")}</h4>
    <ul>
      ${offer.variants.map((variant) => {
        const target: MenuPatchTarget = {
          kind: "variant",
          menuItemId: offer.id,
          variantId: variant.id,
        };
        return html`<li class="variant" data-test="variant">
          ${patchLink(target, state, { className: "link", test: "variant-link" }, variant.name)}
          <span class="variant-values" data-test="variant-values">${state.values(target)}</span>
        </li>`;
      })}
    </ul>`;
}

/** Patch live menu… in a menu's row actions. */
export function renderPatchAction(menuId: string, open: () => void): TemplateResult {
  return html`<wt-menu-row
    help=${t("menus.patch_live_help")}
    help-label=${t("menus.patch_live_help_label")}
    guide-href=${guideHref("products.patch-live-menu")}
    guide-label=${t("menus.patch_live_help_guide")}
    ><wt-button
      icon="menu-edit"
      data-test=${`patch-${menuId}`}
      href=${menuPatchPath(menuId)}
      data-own-click
      @click=${openHere(open)}
      >${t("menus.patch_live")}</wt-button
    ></wt-menu-row
  >`;
}

export function showNotice(root: ParentNode): void {
  // History restores the list's previous scroll position after popstate.
  requestAnimationFrame(() =>
    root.querySelector("[data-patch-notice]")?.scrollIntoView({ block: "nearest" }),
  );
}

/** The Menus list's live menu window. */
export function renderPatchDialog(
  api: DashboardApi,
  menu: { id: string; name: string } | null,
  notice: (() => string) | undefined,
  on: { closed(id: string): void; patched(notice?: () => string): void },
): TemplateResult {
  return html`${menu || notice ? html`<div class=${notice ? "header" : ""} data-patch-notice><wt-notice duration="0">${notice?.()}</wt-notice></div>` : nothing}<dashboard-menu-patch-dialog
      .api=${api}
      menuId=${menu?.id ?? ""}
      menuName=${menu?.name ?? ""}
      .open=${menu !== null}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (menu !== null && !(event.currentTarget as MenuPatchDialog).open) on.closed(menu.id);
      }}
      @wt-menu-patched=${(event: HTMLElementEventMap["wt-menu-patched"]) => {
        event.stopPropagation();
        on.patched(event.detail?.notice);
      }}
    ></dashboard-menu-patch-dialog>`;
}
