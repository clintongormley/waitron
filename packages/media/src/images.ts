import type { ContentTranslationContribution } from "@waitron/module";
import {
  contentTranslationGap,
  menuReleases,
  menuVersionImages,
  menuVersions,
  parentJoin,
  parentProducts,
  readContentLanguages,
  sectionMembers,
  sections,
  SECTION_NAME,
  staffPresentationName,
  validateContentTranslations,
} from "@waitron/menu";
import {
  menus,
  customThemes,
  customerMenuStyles,
  products,
  type Transaction,
  mediaBlobs,
  mediaImages,
} from "@waitron/db";
import { departments } from "@waitron/venue-service";
import {
  AppError,
  compareSearchRanks,
  contentLanguageTag,
  FALLBACK_LOCALE,
  foldForSearch,
  resolveEnabledContentText,
  textSearch,
  type SearchRank,
} from "@waitron/shared";
import { and, asc, eq, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import { IMAGE_LIST_COLUMNS, datedImagePageQuery } from "./image-page-query.js";
import { isLowResolution } from "./image-quality.js";
import { PHOTO_HOLDER_TABLES, type PhotoHolderTable } from "./photo-holders.js";
import type { PreparedImage } from "./prepare.js";
import type { ImageFraming } from "./framing.js";
import { normalizeUploadFilename, saveImage } from "./image-edits.js";
import "./errors.js";

export interface ImageMetadataInput {
  names: Record<string, string>;
}
export interface ImageRecord extends ImageMetadataInput {
  id: string;
  filename: string;
  createdAt: Date;
  updatedAt: Date;
  framing: ImageFraming;
  revision: number;
  sourceFilename: string;
  originalFilename: string | null;
  width: number;
  height: number;
  usageCount: number;
}
export type ImageUsage =
  /** Any section, a list a menu owns included; `internalName` is the staff-facing name. */
  | { kind: "section"; id: string; internalName: string; ownerMenuId: string }
  | {
      kind: "product";
      id: string;
      /** The staff-facing product name (`products.name`) — plain text, not per-language. */
      name: string;
      active: boolean;
    }
  | {
      kind: "variant";
      /** The variant's own `products` row id; `productId` is its parent's. */
      id: string;
      productId: string;
      /** The product and relative variant staff names. */
      name: string;
      /** The variant AND its product are Active. */
      active: boolean;
      /** The parent product is Active. */
      productActive: boolean;
    }
  /**
   * An include's folder photo, held whether or not the include shows as a folder. `id` is the
   * member; `menuId` owns the list it sits in; `includedMenuName` is the included root's staff name,
   * or the member's missing name when it includes no section.
   */
  | {
      kind: "menu_include";
      id: string;
      menuId: string;
      menuName: string;
      includedMenuName: string;
    }
  /** A menu's LIVE version; a version another has replaced holds no use. */
  | { kind: "menu_version"; id: string; menuId: string; menuName: string; number: number }
  /**
   * A menu edition whose schedule row is still queued to go live at `activatesAt`; it may already
   * be due, until `settleDue` marks it activated.
   */
  | {
      kind: "scheduled_menu_version";
      id: string;
      menuId: string;
      menuName: string;
      number: number;
      activatesAt: string;
    }
  | { kind: "department_receipt"; id: string; name: string; active: boolean }
  /** A theme naming the photo as its light or dark logo, or both: one use per theme. */
  | { kind: "theme_logo"; id: string; name: string }
  | { kind: "customer_menu_style"; id: string; name: string };
const folderImage = sectionMembers.folderImage;
const includedRoots = alias(sections, "included_roots");
const includedMenus = alias(menus, "included_menus");

export interface UploadImageOptions {
  fallbackLanguage?: string;
}

function normalizeTranslations(
  value: Record<string, string>,
  maxLength: number,
): Record<string, string> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length > 200
  ) {
    throw new AppError("image.invalid_metadata", {});
  }
  const result: Record<string, string> = {};
  for (const [key, text] of Object.entries(value)) {
    const language = contentLanguageTag(key);
    if (typeof text !== "string" || Object.hasOwn(result, language)) {
      throw new AppError("image.invalid_metadata", {});
    }
    if (text.length > maxLength) throw new AppError("image.invalid_metadata", { language });
    result[language] = text.trim();
  }
  return result;
}

export function normalizeImageMetadata(input: ImageMetadataInput): ImageMetadataInput {
  return { names: normalizeTranslations(input.names, 200) };
}

export async function validateImageMetadata(
  tx: Transaction,
  input: ImageMetadataInput,
  fallbackLanguage: string,
): Promise<ImageMetadataInput> {
  const value = normalizeImageMetadata(input);
  try {
    await validateContentTranslations(tx, value.names, fallbackLanguage);
  } catch (error) {
    if (error instanceof AppError && error.code === "content.translation_required") {
      const config = await readContentLanguages(tx, fallbackLanguage);
      throw new AppError("image.translation_required", {
        field: "names",
        language: config.defaultLanguage,
      });
    }
    throw error;
  }
  return value;
}

export async function listImageUsages(tx: Transaction, imageId: string): Promise<ImageUsage[]> {
  const image = await tx
    .select({ filename: mediaImages.filename })
    .from(mediaImages)
    .where(eq(mediaImages.id, imageId));
  if (!image[0]) throw new AppError("image.not_found", { imageId });
  return listImageUsagesForFilename(tx, image[0].filename);
}

interface PhotoUse {
  filename: string;
  usage: ImageUsage;
}
type PhotoUseReader = (tx: Transaction, filename: string | undefined) => Promise<PhotoUse[]>;

/** `undefined` reads every photo the column names. */
function names(column: SQLiteColumn, filename: string | undefined): SQL {
  return filename === undefined ? isNotNull(column) : eq(column, filename);
}

const PHOTO_USE_READERS: Record<PhotoHolderTable, PhotoUseReader> = {
  // A variant is a `products` row with a `parent_id`, so one column covers both. A variant with no
  // photo of its own shows its parent's and holds no use of it.
  async products(tx, filename) {
    const rows = await tx
      .select({
        filename: products.image,
        id: products.id,
        parentId: products.parentId,
        name: products.name,
        parentName: parentProducts.name,
        active: products.active,
        parentActive: parentProducts.active,
      })
      .from(products)
      .leftJoin(parentProducts, parentJoin)
      .where(names(products.image, filename))
      // Products before variants, each in id order.
      .orderBy(isNotNull(products.parentId), products.id);
    return rows.map(({ filename, parentId, parentName, parentActive, name, active, id }) => ({
      filename: filename!,
      usage:
        parentId === null
          ? { kind: "product", id, name, active }
          : {
              kind: "variant",
              id,
              productId: parentId,
              name: staffPresentationName({ name: parentName!, variantName: name }),
              active: active && parentActive === true,
              productActive: parentActive === true,
            },
    }));
  },
  async sections(tx, filename) {
    const rows = await tx
      .select({
        filename: sections.image,
        id: sections.id,
        internalName: SECTION_NAME,
        ownerMenuId: sections.ownerMenuId,
      })
      .from(sections)
      .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
      .where(names(sections.image, filename))
      .orderBy(sections.id);
    return rows.map(({ filename, ...row }) => ({
      filename: filename!,
      usage: { kind: "section", ...row },
    }));
  },
  async section_members(tx, filename) {
    const rows = await tx
      .select({
        filename: folderImage,
        id: sectionMembers.id,
        menuId: sections.ownerMenuId,
        menuName: menus.name,
        // Left-joined so a member that names no section is still listed, as the delete trigger
        // still sees it, under its own missing name.
        includedMenuName: sql<string>`coalesce(${includedRoots.internalName}, ${includedMenus.name}, ${sectionMembers.missingName}, '')`,
      })
      .from(sectionMembers)
      .innerJoin(sections, eq(sections.id, sectionMembers.sectionId))
      .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
      .leftJoin(includedRoots, eq(includedRoots.id, sectionMembers.childSectionId))
      .leftJoin(includedMenus, eq(includedMenus.id, includedRoots.ownerMenuId))
      .where(names(folderImage, filename))
      .orderBy(menus.name, sectionMembers.id);
    return rows.map(({ filename, ...row }) => ({
      filename: filename!,
      usage: { kind: "menu_include", ...row },
    }));
  },
  async menu_version_images(tx, filename) {
    const rows = await tx
      .select({
        filename: menuVersionImages.filename,
        id: menuVersions.id,
        menuId: menuVersions.menuId,
        menuName: menus.name,
        number: menuVersions.number,
        state: menuReleases.state,
        activatesAt: menuReleases.activatesAt,
      })
      .from(menuVersionImages)
      .innerJoin(menuVersions, eq(menuVersions.id, menuVersionImages.versionId))
      .innerJoin(menus, eq(menus.id, menuVersions.menuId))
      .innerJoin(menuReleases, eq(menuReleases.versionId, menuVersionImages.versionId))
      .where(
        and(
          names(menuVersionImages.filename, filename),
          inArray(menuReleases.state, ["live", "queued"]),
        ),
      )
      .orderBy(menus.name, menuVersions.menuId, menuVersions.number);
    return rows.map(({ filename, state, activatesAt, ...row }) => ({
      filename,
      usage:
        state === "live"
          ? { kind: "menu_version", ...row }
          : { kind: "scheduled_menu_version", ...row, activatesAt: activatesAt.toISOString() },
    }));
  },
  async departments(tx, filename) {
    const rows = await tx
      .select({
        filename: mediaImages.filename,
        id: departments.id,
        name: departments.name,
        active: departments.active,
      })
      .from(departments)
      .innerJoin(mediaImages, eq(mediaImages.id, departments.receiptLogoImageId))
      .where(filename === undefined ? undefined : eq(mediaImages.filename, filename))
      .orderBy(departments.name, departments.id);
    return rows.map(({ filename, ...row }) => ({
      filename,
      usage: { kind: "department_receipt", ...row },
    }));
  },
  // One use per theme, whether it names the photo as its light logo, its dark one or both.
  async custom_themes(tx, filename) {
    const rows = await tx
      .select({
        id: customThemes.id,
        name: customThemes.name,
        light: customThemes.logoLightImage,
        dark: customThemes.logoDarkImage,
      })
      .from(customThemes)
      .where(
        or(
          names(customThemes.logoLightImage, filename),
          names(customThemes.logoDarkImage, filename),
        ),
      )
      .orderBy(customThemes.nameKey, customThemes.id);
    return rows.flatMap(({ light, dark, ...row }) =>
      [...new Set([light, dark])]
        .filter((named): named is string => named !== null && (filename ?? named) === named)
        .map((named) => ({ filename: named, usage: { kind: "theme_logo", ...row } as const })),
    );
  },
  async customer_menu_styles(tx, filename) {
    const rows = await tx
      .select({
        filename: customerMenuStyles.logoImage,
        id: customerMenuStyles.id,
        name: customerMenuStyles.name,
      })
      .from(customerMenuStyles)
      .where(names(customerMenuStyles.logoImage, filename))
      .orderBy(customerMenuStyles.nameKey, customerMenuStyles.id);
    return rows.map(({ filename, ...row }) => ({
      filename: filename!,
      usage: { kind: "customer_menu_style", ...row },
    }));
  },
};

/**
 * Every use of `filename`, or of every photo when it is `undefined`, in `PHOTO_HOLDERS` order. The
 * reads are separate statements on one transaction and are awaited in turn, never `Promise.all`
 * (`.claude/rules/data.md`).
 */
async function readPhotoUses(tx: Transaction, filename?: string): Promise<PhotoUse[]> {
  const uses: PhotoUse[] = [];
  for (const table of PHOTO_HOLDER_TABLES)
    for (const use of await PHOTO_USE_READERS[table](tx, filename)) uses.push(use);
  return uses;
}

async function listImageUsagesForFilename(
  tx: Transaction,
  filename: string,
): Promise<ImageUsage[]> {
  return (await readPhotoUses(tx, filename)).map(({ usage }) => usage);
}

export async function readImage(tx: Transaction, imageId: string): Promise<ImageRecord> {
  const [row] = await tx
    .select(IMAGE_LIST_COLUMNS)
    .from(mediaImages)
    .where(eq(mediaImages.id, imageId));
  if (!row) throw new AppError("image.not_found", { imageId });
  return {
    ...row,
    usageCount: (await listImageUsagesForFilename(tx, row.filename)).length,
  };
}

export async function uploadImage(
  tx: Transaction,
  input: ImageMetadataInput & { image: PreparedImage; originalFilename?: string | null },
  options: UploadImageOptions = {},
): Promise<{ created: boolean; image: ImageRecord }> {
  const { filename, bytes, width, height } = input.image;
  const values = await validateImageMetadata(
    tx,
    input,
    options.fallbackLanguage ?? FALLBACK_LOCALE,
  );
  const originalFilename = normalizeUploadFilename(input.originalFilename);
  const immutable = await readImageBytes(tx, filename);
  if (immutable && !Buffer.from(immutable.bytes).equals(bytes))
    throw new AppError("image.hash_conflict", { filename });
  const [current] = await tx
    .select({ id: mediaImages.id })
    .from(mediaImages)
    .where(eq(IMAGE_LIST_COLUMNS.sourceFilename, filename))
    .orderBy(asc(mediaImages.createdAt), asc(mediaImages.id))
    .limit(1);
  if (current) return { created: false, image: await readImage(tx, current.id) };
  const [occupied] = await tx
    .select({ id: mediaImages.id })
    .from(mediaImages)
    .where(eq(mediaImages.filename, filename));
  if (occupied) throw new AppError("image.reference_conflict", { imageId: occupied.id });
  const hash = filename.slice(0, 64);
  const [blob] = await tx
    .select({ bytes: mediaBlobs.bytes })
    .from(mediaBlobs)
    .where(eq(mediaBlobs.hash, hash));
  if (blob && !Buffer.from(blob.bytes).equals(bytes))
    throw new AppError("image.hash_conflict", { filename });
  if (!blob)
    await tx
      .insert(mediaBlobs)
      .values({ hash, bytes, format: filename.slice(65) as "jpg" | "png" | "webp" });
  const [row] = await tx
    .insert(mediaImages)
    .values({
      filename,
      ...values,
      originalHash: filename.slice(0, 64),
      originalFilename,
      width,
      height,
    })
    .returning({ id: mediaImages.id });
  return { created: true, image: await readImage(tx, row!.id) };
}

export async function imageExists(tx: Transaction, filename: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: mediaImages.id })
    .from(mediaImages)
    .where(eq(mediaImages.filename, filename));
  return row !== undefined;
}

export async function readImageBytes(
  tx: Transaction,
  filename: string,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (!/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(filename)) return null;
  const [row] = await tx
    .select({ bytes: mediaBlobs.bytes, format: mediaBlobs.format })
    .from(mediaBlobs)
    .where(eq(mediaBlobs.hash, filename.slice(0, 64)));
  if (!row || row.format !== filename.slice(65)) return null;
  return {
    bytes: row.bytes,
    contentType: row.format === "jpg" ? "image/jpeg" : `image/${row.format}`,
  };
}

export async function updateImage(
  tx: Transaction,
  imageId: string,
  input: ImageMetadataInput,
  fallbackLanguage: string = FALLBACK_LOCALE,
): Promise<ImageRecord> {
  const current = await readImage(tx, imageId);
  return saveImage(
    tx,
    imageId,
    { ...input, framing: current.framing, expectedRevision: current.revision },
    null,
    undefined,
    fallbackLanguage,
  );
}

export async function pruneBlobs(
  tx: Transaction,
  hashes: readonly (string | null)[],
): Promise<void> {
  for (const hash of new Set(hashes)) {
    if (hash === null) continue;
    await tx.delete(mediaBlobs).where(sql`${mediaBlobs.hash} = ${hash} and not exists (
      select 1 from ${mediaImages} where ${mediaImages.originalHash} = ${hash} or ${mediaImages.sourceHash} = ${hash}
    )`);
  }
}

export async function deleteImage(
  tx: Transaction,
  imageId: string,
): Promise<{ deleted: boolean; uses: ImageUsage[] }> {
  // No attach can slip between the usage check and the delete: one write transaction runs on the
  // venue file at a time (the pattern is on `assertExtraListForWrite`,
  // `packages/menu/src/extras.ts`).
  const [image] = await tx
    .select({
      id: mediaImages.id,
      originalHash: mediaImages.originalHash,
      sourceHash: mediaImages.sourceHash,
    })
    .from(mediaImages)
    .where(eq(mediaImages.id, imageId));
  if (!image) throw new AppError("image.not_found", { imageId });
  const uses = await listImageUsages(tx, imageId);
  if (uses.length > 0) return { deleted: false, uses };
  await tx.delete(mediaImages).where(eq(mediaImages.id, imageId));
  await pruneBlobs(tx, [image.originalHash, image.sourceHash]);
  return { deleted: true, uses: [] };
}

export interface ListImagesOptions {
  query?: string;
  sort?: "relevance" | "date" | "name";
  direction?: "asc" | "desc";
  show?: "all" | "unused" | "low_resolution";
  offset?: number;
  limit?: number;
  language?: string;
  fallbackLanguage?: string;
}

/**
 * The image library's list: search, ordering and one page.
 *
 * **The name ordering is JavaScript's collator:** SQLite ships `BINARY`, `NOCASE` and `RTRIM` and
 * nothing accent-aware.
 */
export async function listImages(
  tx: Transaction,
  options: ListImagesOptions = {},
): Promise<{ images: ImageRecord[]; total: number; unusedTotal: number }> {
  const typed = options.query ?? "";
  const query = typed.trim();
  const sort = options.sort ?? (query ? "relevance" : "date");
  const direction = options.direction ?? (sort === "name" ? "asc" : "desc");
  const show = options.show === undefined ? "all" : options.show;
  const offset = options.offset ?? 0;
  const limit = options.limit ?? 40;
  if (
    typed.length > 500 ||
    !["relevance", "date", "name"].includes(sort) ||
    !["asc", "desc"].includes(direction) ||
    !["all", "unused", "low_resolution"].includes(show) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new AppError("image.invalid_query", {});
  }
  const config = await readContentLanguages(tx, options.fallbackLanguage ?? FALLBACK_LOCALE);
  const language = contentLanguageTag(options.language ?? config.defaultLanguage);
  // Relevance ranking is meaningless without a search term — every row would score the same — so an
  // empty search falls back to the date ordering, which is the ordering an absent `sort` already
  // resolves to. The library's first load sends `sort=relevance` with no query.
  const effectiveSort = sort === "relevance" && !query ? "date" : sort;
  // Untrimmed, so a trailing space still finishes the last word.
  const search = textSearch(typed);

  if (!query && effectiveSort === "date" && show === "all") {
    const filenames = await tx.select({ filename: mediaImages.filename }).from(mediaImages);
    if (filenames.length === 0) return { images: [], total: 0, unusedTotal: 0 };
    const page = await datedImagePageQuery(tx, direction, offset, limit);
    const usage = await countUsages(tx);
    return {
      images: page.map((row) => ({ ...row, usageCount: usage.get(row.filename) ?? 0 })),
      total: filenames.length,
      unusedTotal: filenames.filter(({ filename }) => !usage.has(filename)).length,
    };
  }

  const rows = await tx.select(IMAGE_LIST_COLUMNS).from(mediaImages);
  if (rows.length === 0) return { images: [], total: 0, unusedTotal: 0 };
  const usage = await countUsages(tx);

  const matched: { row: (typeof rows)[number]; rank: SearchRank | undefined; name: string }[] = [];
  let unusedTotal = 0;
  for (const row of rows) {
    let best: SearchRank | undefined;
    if (search !== undefined) {
      // Each translation is searched alone, so every word must be in one language.
      for (const name of Object.values(row.names)) {
        const rank = search.rank(foldForSearch(name));
        if (rank !== undefined && (best === undefined || compareSearchRanks(rank, best) < 0))
          best = rank;
      }
      if (best === undefined) continue;
    }
    const unused = !usage.has(row.filename);
    if (unused) unusedTotal++;
    if (show === "unused" && !unused) continue;
    if (show === "low_resolution" && !isLowResolution(row)) continue;
    const name =
      effectiveSort === "name"
        ? resolveEnabledContentText(row.names, language, config).trim().toLowerCase()
        : "";
    matched.push({ row, rank: best, name });
  }

  const collator = new Intl.Collator();
  const sign = direction === "asc" ? 1 : -1;
  matched.sort((left, right) => {
    if (effectiveSort === "relevance") {
      const order = compareSearchRanks(left.rank!, right.rank!);
      if (order !== 0) return order;
    } else if (effectiveSort === "name") {
      const order = collator.compare(left.name, right.name);
      if (order !== 0) return sign * order;
    } else {
      const order = left.row.createdAt.getTime() - right.row.createdAt.getTime();
      if (order !== 0) return sign * order;
    }
    // The id breaks every tie ASCENDING whichever way the page is ordered, so two rows that compare
    // equal keep one order across pages.
    return left.row.id < right.row.id ? -1 : left.row.id > right.row.id ? 1 : 0;
  });

  const page = matched.slice(offset, offset + limit);
  return {
    images: page.map((entry) => ({ ...entry.row, usageCount: usage.get(entry.row.filename) ?? 0 })),
    total: matched.length,
    unusedTotal,
  };
}

async function countUsages(tx: Transaction): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const { filename } of await readPhotoUses(tx)) {
    counts.set(filename, (counts.get(filename) ?? 0) + 1);
  }
  return counts;
}

export const imageTranslations: ContentTranslationContribution = {
  kind: "image",
  permission: "menu.manage",
  href: "/images",
  candidates(mainLanguage) {
    const { id, names, originalFilename, filename } = mediaImages;
    const mainName = sql`json_extract(${names}, ${`$."${mainLanguage}"`})`;
    return sql`select ${id} as id,
        coalesce(nullif(trim(${mainName}), ''), ${originalFilename}, ${filename}) as name,
        ${names} as names from ${mediaImages}`;
  },
  async writeNames(tx, id, names, fallbackLanguage) {
    await updateImage(tx, id, { names }, fallbackLanguage);
  },
  acceptsSuggestion(names, config) {
    try {
      return !contentTranslationGap([normalizeImageMetadata({ names }).names], config);
    } catch {
      return false;
    }
  },
  suggestionSource(names, config) {
    return (
      [config.defaultLanguage, ...config.languages]
        .map((language) => names[language]?.trim())
        .find((text) => text) ?? ""
    );
  },
};
