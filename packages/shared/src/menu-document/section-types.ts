import type { CalendarColour } from "../calendar-colours.js";
import type { HomeOrder } from "./menu-document-types.js";

/** Every section belongs to one menu. */
export type SectionRole = "section" | "menu_root" | "home_layout";

export type ShortcutRef =
  { kind: "product"; productId: string } | { kind: "section"; sectionId: string };

export type MemberRef = ShortcutRef | { kind: "set_menu"; menuId: string };

export type TileRef = ShortcutRef | { kind: "missing"; name: string };

export interface SectionMember<Ref extends MemberRef | TileRef = MemberRef> {
  id: string;
  position: number;
  ref: Ref;
}

export interface SectionDetails {
  id: string;
  internalName: string;
  /** Customer-facing names by language; `{}` when the section has none. */
  names: Record<string, string>;
  image: string | null;
  color: CalendarColour | null;
  members: SectionMember[];
}

/** What one include fixes for its folder. A key that is absent follows the included menu. */
export interface IncludeFolderOverrides {
  /** Only the languages fixed here; a blank value fixes "no name in this language". */
  names?: Record<string, string>;
  image?: string | null;
  color?: CalendarColour | null;
}

/** How one include shows the menu it includes. */
export interface IncludeFolder {
  showAsFolder: boolean;
  overrides: IncludeFolderOverrides;
}

/** The body that sets one include's folder; the dashboard imports it, so it lives in this leaf. */
export interface IncludeFolderInput {
  showAsFolder: boolean;
  overrides?: IncludeFolderOverrides;
}

/** A section's customer-facing presentation. */
export interface Presentation {
  names: Record<string, string>;
  image: string | null;
  color: CalendarColour | null;
}

/** Details for creating or changing an owned section. */
export interface SectionInput {
  internalName: string;
  names?: Record<string, string>;
  image?: string | null;
  color?: CalendarColour | null;
}

/** One shortcut of a Device Home Page. */
export interface HomeTile {
  memberId: string;
  position: number;
  ref: TileRef;
  missingName: string | null;
  /** A product's staff name, or a section's internal name. */
  name: string;
  /** Whether the menu's working structure reaches the target, by membership alone. */
  reachable: boolean;
}

/** A menu's working Device Home Page: its shortcuts in order, and which block appears first. */
export interface MenuHome {
  homeSectionId: string;
  shortcuts: HomeTile[];
  order: HomeOrder;
}

export interface MenuHomeSaveInput {
  order: HomeOrder;
  shortcuts: { memberId: string; ref: ShortcutRef | { kind: "missing" } }[];
}

export interface MenuHomeSaveResult extends MenuHome {
  dropped: { memberId: string; reason: "deleted" }[];
}
