/**
 * Every column that holds a `media_images` photo, which the database keeps while it is named (a
 * menu version's, only while its release is live or queued). Plain data: the dashboard bundle reads
 * it. `transferredAfterPhotos` marks the tables a configuration import must load after
 * `media_images`; `alsoReads` names the further tables whose changes can alter a holder's use count,
 * which the image library's live list follows.
 */
export const PHOTO_HOLDERS = [
  { table: "products", column: "image", refersTo: "filename", transferredAfterPhotos: true },
  { table: "sections", column: "image", refersTo: "filename", transferredAfterPhotos: true },
  {
    table: "section_members",
    column: "folder_image",
    refersTo: "filename",
    transferredAfterPhotos: true,
  },
  {
    table: "menu_version_images",
    column: "filename",
    refersTo: "filename",
    transferredAfterPhotos: true,
    alsoReads: ["menu_releases"],
  },
  { table: "departments", column: "receipt_logo_image_id", refersTo: "id" },
  { table: "custom_themes", column: "logo_light_image", refersTo: "filename" },
  { table: "custom_themes", column: "logo_dark_image", refersTo: "filename" },
  { table: "customer_menu_styles", column: "logo_image", refersTo: "filename" },
] as const satisfies readonly {
  table: string;
  column: string;
  refersTo: "filename" | "id";
  alsoReads?: readonly string[];
  transferredAfterPhotos?: true;
}[];

export type PhotoHolderTable = (typeof PHOTO_HOLDERS)[number]["table"];

type KeyOf<H> = H extends { table: infer T extends string; column: infer C extends string }
  ? `${T}.${C}`
  : never;
/** `<table>.<column>` of one holder. */
export type PhotoHolderKey = KeyOf<(typeof PHOTO_HOLDERS)[number]>;

export const PHOTO_HOLDER_TABLES: readonly PhotoHolderTable[] = [
  ...new Set(PHOTO_HOLDERS.map((holder) => holder.table)),
];
