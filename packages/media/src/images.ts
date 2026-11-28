import {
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
  recordActivity,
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
  contentLanguageCode,
  FALLBACK_LOCALE,
  foldForSearch,
  resolveContentText,
  textSearch,
  type SearchRank,
} from "@waitron/shared";
import { and, asc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { IMAGE_LIST_COLUMNS, datedImagePageQuery } from "./image-page-query.js";
import { isLowResolution } from "./image-quality.js";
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
    const language = contentLanguageCode(key);
    if (typeof text !== "string" || text.length > maxLength || Object.hasOwn(result, language)) {
      throw new AppError("image.invalid_metadata", {});
    }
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

async function listImageUsagesForFilename(
  tx: Transaction,
  filename: string,
): Promise<ImageUsage[]> {
  // A variant is a `products` row with a `parent_id`, so one column covers both. A variant with no
  // photo of its own shows its parent's and holds no use of it.
  const productRows = await tx
    .select({
      id: products.id,
      parentId: products.parentId,
      name: products.name,
      parentName: parentProducts.name,
      active: products.active,
      parentActive: parentProducts.active,
    })
    .from(products)
    .leftJoin(parentProducts, parentJoin)
    .where(eq(products.image, filename))
    // Products before variants, each in id order.
    .orderBy(isNotNull(products.parentId), products.id);
  const sectionRows = await tx
    .select({
      id: sections.id,
      internalName: SECTION_NAME,
      ownerMenuId: sections.ownerMenuId,
    })
    .from(sections)
    .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
    .where(eq(sections.image, filename))
    .orderBy(sections.id);
  const includeRows = await tx
    .select({
      id: sectionMembers.id,
      menuId: sections.ownerMenuId,
      menuName: menus.name,
      // Left-joined so a member that names no section is still listed, as `countUsages` and the
      // delete trigger still see it, under its own missing name.
      includedMenuName: sql<string>`coalesce(${includedRoots.internalName}, ${includedMenus.name}, ${sectionMembers.missingName}, '')`,
    })
    .from(sectionMembers)
    .innerJoin(sections, eq(sections.id, sectionMembers.sectionId))
    .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
    .leftJoin(includedRoots, eq(includedRoots.id, sectionMembers.childSectionId))
    .leftJoin(includedMenus, eq(includedMenus.id, includedRoots.ownerMenuId))
    .where(eq(folderImage, filename))
    .orderBy(menus.name, sectionMembers.id);
  const versionRows = await tx
    .select({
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
        eq(menuVersionImages.filename, filename),
        inArray(menuReleases.state, ["live", "queued"]),
      ),
    )
    .orderBy(menus.name, menuVersions.menuId, menuVersions.number);
  const departmentRows = await tx
    .select({ id: departments.id, name: departments.name, active: departments.active })
    .from(departments)
    .innerJoin(mediaImages, eq(mediaImages.id, departments.receiptLogoImageId))
    .where(eq(mediaImages.filename, filename))
    .orderBy(departments.name, departments.id);
  const themeRows = await tx
    .select({ id: customThemes.id, name: customThemes.name })
    .from(customThemes)
    .where(or(eq(customThemes.logoLightImage, filename), eq(customThemes.logoDarkImage, filename)))
    .orderBy(customThemes.nameKey, customThemes.id);
  const customerStyles = await tx
    .select({ id: customerMenuStyles.id, name: customerMenuStyles.name })
    .from(customerMenuStyles)
    .where(eq(customerMenuStyles.logoImage, filename))
    .orderBy(customerMenuStyles.nameKey, customerMenuStyles.id);
  const usage = ({
    parentId,
    parentName,
    parentActive,
    name,
    active,
    ...row
  }: (typeof productRows)[number]): ImageUsage =>
    parentId === null
      ? { kind: "product", ...row, name, active }
      : {
          kind: "variant",
          ...row,
          productId: parentId,
          name: staffPresentationName({ name: parentName!, variantName: name }),
          active: active && parentActive === true,
          productActive: parentActive === true,
        };
  return [
    ...productRows.map(usage),
    ...sectionRows.map((row): ImageUsage => ({ kind: "section", ...row })),
    ...includeRows.map((row): ImageUsage => ({ kind: "menu_include", ...row })),
    ...versionRows.map(({ state, activatesAt, ...row }): ImageUsage =>
      state === "live"
        ? { kind: "menu_version", ...row }
        : { kind: "scheduled_menu_version", ...row, activatesAt: activatesAt.toISOString() },
    ),
    ...departmentRows.map((row): ImageUsage => ({ kind: "department_receipt", ...row })),
    ...themeRows.map((row): ImageUsage => ({ kind: "theme_logo", ...row })),
    ...customerStyles.map((row): ImageUsage => ({ kind: "customer_menu_style", ...row })),
  ];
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

export async function listImageTranslationGaps(
  tx: Transaction,
  language: string,
): Promise<{ kind: "image"; id: string }[]> {
  const code = contentLanguageCode(language);
  const rows = await tx.select({ id: mediaImages.id, names: mediaImages.names }).from(mediaImages);
  return rows
    .filter((row) => resolveContentText(row.names, code, code) === "")
    .map((row) => ({ kind: "image", id: row.id }));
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
  personId: string | null,
): Promise<{ deleted: boolean; uses: ImageUsage[] }> {
  // No attach can slip between the usage check and the delete: one write transaction runs on the
  // venue file at a time (the pattern is on `assertExtraListForWrite`,
  // `packages/menu/src/extras.ts`).
  const [image] = await tx
    .select({
      id: mediaImages.id,
      originalHash: mediaImages.originalHash,
      sourceHash: mediaImages.sourceHash,
      filename: mediaImages.filename,
      names: mediaImages.names,
    })
    .from(mediaImages)
    .where(eq(mediaImages.id, imageId));
  if (!image) throw new AppError("image.not_found", { imageId });
  const uses = await listImageUsages(tx, imageId);
  if (uses.length > 0) return { deleted: false, uses };
  await tx.delete(mediaImages).where(eq(mediaImages.id, imageId));
  await pruneBlobs(tx, [image.originalHash, image.sourceHash]);
  await recordActivity(tx, {
    kind: "photo.deleted",
    subjectId: imageId,
    personId,
    data: { filename: image.filename, names: image.names },
  });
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
  const requestedLanguage = contentLanguageCode(options.language ?? config.defaultLanguage);
  const language = config.languages.includes(requestedLanguage)
    ? requestedLanguage
    : config.defaultLanguage;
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

  const matched: { row: (typeof rows)[number]; rank: SearchRank | undefined }[] = [];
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
    matched.push({ row, rank: best });
  }

  // An empty or whitespace-only translation is not a name: it falls through to the site default.
  const collator = new Intl.Collator();
  const displayName = (names: Record<string, string>): string =>
    (names[language]?.trim() !== undefined && names[language]!.trim() !== ""
      ? names[language]!.trim()
      : (names[config.defaultLanguage] ?? "")
    ).toLowerCase();
  const sign = direction === "asc" ? 1 : -1;
  matched.sort((left, right) => {
    if (effectiveSort === "relevance") {
      const order = compareSearchRanks(left.rank!, right.rank!);
      if (order !== 0) return order;
    } else if (effectiveSort === "name") {
      const order = collator.compare(displayName(left.row.names), displayName(right.row.names));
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

/**
 * The reads count the sources `listImageUsages` lists, and a source added there is added here too
 * — or the library shows a free photo that then refuses to delete. They are separate statements on
 * one transaction and are awaited in turn, never `Promise.all` (`CLAUDE.md` §3).
 */
async function countUsages(tx: Transaction): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const tally = (image: string | null): void => {
    if (image !== null) counts.set(image, (counts.get(image) ?? 0) + 1);
  };
  for (const row of await tx
    .select({ image: products.image })
    .from(products)
    .where(isNotNull(products.image))) {
    tally(row.image);
  }
  for (const row of await tx
    .select({ image: sections.image })
    .from(sections)
    .where(isNotNull(sections.image))) {
    tally(row.image);
  }
  for (const row of await tx
    .select({ image: folderImage })
    .from(sectionMembers)
    .where(isNotNull(folderImage))) {
    tally(row.image);
  }
  for (const row of await tx
    .select({ image: menuVersionImages.filename })
    .from(menuVersionImages)
    .innerJoin(menuReleases, eq(menuReleases.versionId, menuVersionImages.versionId))
    .where(inArray(menuReleases.state, ["live", "queued"]))) {
    tally(row.image);
  }
  for (const row of await tx
    .select({ image: mediaImages.filename })
    .from(departments)
    .innerJoin(mediaImages, eq(mediaImages.id, departments.receiptLogoImageId))) {
    tally(row.image);
  }
  for (const row of await tx
    .select({ light: customThemes.logoLightImage, dark: customThemes.logoDarkImage })
    .from(customThemes)
    .where(or(isNotNull(customThemes.logoLightImage), isNotNull(customThemes.logoDarkImage)))) {
    tally(row.light);
    if (row.dark !== row.light) tally(row.dark);
  }
  for (const row of await tx
    .select({ image: customerMenuStyles.logoImage })
    .from(customerMenuStyles)
    .where(isNotNull(customerMenuStyles.logoImage))) {
    tally(row.image);
  }
  return counts;
}
