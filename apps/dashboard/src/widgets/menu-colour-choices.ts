import { calendarColourName } from "@waitron/dashboard-kit";
import {
  CALENDAR_COLOUR_TOKENS,
  calendarColourChoices,
  type ColourChoice,
  type ColourUser,
} from "@waitron/ui";
import { isCalendarColour, type CalendarColour } from "@waitron/shared";
import { html } from "lit";
import "@waitron/ui/src/components/wt-colour-chooser.js";
import type { MenuStructure, MenuStructureNode } from "../api/menu-api.js";
import { fill, t } from "../i18n/t.js";

export function menuColourUsedByLabel(colour: string, names: string): string {
  return fill("editor.color_used_by", { colour, names });
}

export function menuColourChoices(users: readonly ColourUser[]): ColourChoice[] {
  return [
    { value: "", label: t("editor.color_none") },
    ...calendarColourChoices(calendarColourName, users),
  ];
}

export function menuColourField(options: {
  name: string;
  color: CalendarColour | null;
  inheritedColor?: CalendarColour | null;
  users: readonly ColourUser[];
  busy: boolean;
  error: string;
  change: (color: CalendarColour | null) => void;
}) {
  const { inheritedColor, users } = options;
  const choices = menuColourChoices(users);
  if (inheritedColor !== undefined)
    choices[0] = {
      value: "",
      label: t("inherit.label"),
      inherited: true,
      selectedLabel: inheritedColor
        ? `${calendarColourName(inheritedColor)} · ${t("inherit.suffix")}`
        : undefined,
      fill: inheritedColor ? CALENDAR_COLOUR_TOKENS[inheritedColor].fill : undefined,
    };
  return html`<wt-colour-chooser
    name=${options.name}
    label=${t("editor.color")}
    .value=${options.color ?? ""}
    .choices=${choices}
    .disabled=${options.busy}
    .error=${options.error}
    .usedByLabel=${menuColourUsedByLabel}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      const { value } = event.detail;
      options.change(isCalendarColour(value) ? value : null);
    }}
  ></wt-colour-chooser>`;
}

export function menuColourUsers(
  peers: readonly { id: string; name: string; color: CalendarColour | null }[],
  editingId?: string,
): ColourUser[] {
  return peers.flatMap(({ id, name, color }) =>
    color && id !== editingId ? [{ name, colour: color }] : [],
  );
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
