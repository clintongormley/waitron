import { calendarColourName } from "@waitron/dashboard-kit";
import { calendarColourChoices, type ColourUser } from "@waitron/ui";
import type { MenuStructure, MenuStructureNode } from "../api/menu-api.js";
import { t } from "../i18n/t.js";

export function menuColourChoices(users: readonly ColourUser[]) {
  return [
    { value: "", label: t("editor.color_none") },
    ...calendarColourChoices(calendarColourName, users),
  ];
}

export function menuSectionColourUsers(
  structure: MenuStructure | null,
  menuId: string | null,
  editingSectionId?: string,
  editingFolderId?: string,
): ColourUser[] {
  if (!structure) return [];
  const users = new Map<string, ColourUser>();
  const root = structure.root;
  if (root?.color && root.id !== editingSectionId)
    users.set(root.id, { name: root.internalName, colour: root.color });
  const visit = (nodes: readonly MenuStructureNode[]) => {
    for (const node of nodes) {
      if (node.ref.kind !== "section") continue;
      const name = node.internalName ?? "";
      if (node.ownerMenuId === menuId && node.ref.sectionId !== editingSectionId && node.color)
        users.set(node.ref.sectionId, { name, colour: node.color });
      const folderColour = node.folder?.overrides.color;
      if (
        editingFolderId &&
        node.memberId !== editingFolderId &&
        node.folder?.showAsFolder &&
        folderColour
      )
        users.set(node.memberId, { name, colour: folderColour });
      visit(node.children ?? []);
    }
  };
  visit(structure.nodes);
  return [...users.values()];
}
