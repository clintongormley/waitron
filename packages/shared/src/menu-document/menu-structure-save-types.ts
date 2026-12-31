import type { IncludeFolder, Presentation } from "./section-types.js";

export type MenuStructureMemberInput = { id: string } & (
  | { kind: "product"; productId: string; folder?: never }
  | { kind: "set_menu"; menuId: string; folder?: never }
  | { kind: "include"; menuId: string; folder: IncludeFolder }
  | (Presentation & {
      kind: "section";
      sectionId: string;
      internalName: string;
      rows: MenuStructureMemberInput[];
      folder?: never;
    })
);

export interface MenuStructurePriceInput {
  productId: string;
  variantId?: string;
  price: string;
}

export interface MenuStructureSaveInput {
  rows: MenuStructureMemberInput[];
  prices: MenuStructurePriceInput[];
}

export interface MenuStructureSaveResult {
  dropped: (
    | { memberId: string; reason: "deleted" }
    | { productId: string; variantId?: string; reason: "deleted" | "has_variants" | "unreachable" }
  )[];
}
