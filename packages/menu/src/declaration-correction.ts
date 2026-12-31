import { and, asc, eq, gt } from "drizzle-orm";
import { menuReleases, menus, menuVersions, now, type Transaction } from "@waitron/db";
import { AppError, type LocalTime, type MenuDocument } from "@waitron/shared";
import type { DeclarationValues } from "./declaration-values.js";
import { canonicalJson } from "./menu-document.js";

import {
  declarationCopies,
  declarationsFor,
  liveDeclarations,
  type DeclarationCopy,
} from "./menu-patch-declarations.js";
import { storeCorrectedMenu, liveVersions, readRecordedDocuments } from "./menu-publication.js";
import { readProductDeclarationValues } from "./product-declarations.js";
import { declarationsInDocument, type PublishedLine } from "./published-declarations.js";
import { listProductVariants } from "./variants.js";
import "./errors.js";

interface WaitingVersion {
  versionId: string;
  activatesAt: string;
  /** On save, differing copies match the previous value. On opening, all copies match live. */
  stillOld: boolean;
}

interface WaitingDeclarationMenu {
  menuId: string;
  name: string;
  /** The live version disagrees, so the correction route corrects it. */
  live: boolean;
  queued: WaitingVersion[];
}

export interface DeclarationMenu extends WaitingDeclarationMenu {
  queued: (WaitingVersion & { local: LocalTime & { utcFallback?: true } })[];
}

const holds = (copy: DeclarationCopy, values: DeclarationValues | undefined): boolean =>
  values !== undefined &&
  canonicalJson(copy.values) === canonicalJson(declarationsFor(copy.target.kind, values));

/** The copies of `productIds` whose declarations are not `current`'s. */
function differingCopies(
  copies: DeclarationCopy[],
  productIds: ReadonlySet<string>,
  current: ReadonlyMap<string, DeclarationValues>,
): DeclarationCopy[] {
  return copies.filter(
    (copy) =>
      productIds.has(copy.productId) &&
      current.has(copy.productId) &&
      !holds(copy, current.get(copy.productId)),
  );
}

interface DocumentedDrift extends WaitingDeclarationMenu {
  liveVersionId: string | null;
  document?: MenuDocument | null;
  queued: (WaitingVersion & { document: MenuDocument })[];
}

async function driftFrom(
  tx: Transaction,
  productIds: readonly string[],
  before: ReadonlyMap<string, DeclarationValues> | undefined,
  current: ReadonlyMap<string, DeclarationValues>,
  at: Date,
): Promise<DocumentedDrift[]> {
  const ids = new Set(productIds);
  const live = await liveVersions(tx, undefined, "document", at);
  const queuedRows = await tx
    .select({
      menuId: menuReleases.menuId,
      versionId: menuReleases.versionId,
      activatesAt: menuReleases.activatesAt,
      document: menuVersions.document,
    })
    .from(menuReleases)
    .innerJoin(menuVersions, eq(menuVersions.id, menuReleases.versionId))
    .where(and(eq(menuReleases.state, "queued"), gt(menuReleases.activatesAt, at)))
    .orderBy(asc(menuReleases.activatesAt));
  const queued = new Map<string, DocumentedDrift["queued"]>();
  for (const { menuId, versionId, activatesAt, document } of queuedRows) {
    const all = declarationCopies(document);
    const copies = differingCopies(all, ids, current);
    if (copies.length === 0) continue;
    const documentLive = before ? undefined : live.get(menuId)?.document;
    const from = documentLive && liveDeclarations(documentLive);
    const stillOld = before
      ? copies.every((copy) => holds(copy, before.get(copy.productId)))
      : all.every(
          (copy) =>
            !ids.has(copy.productId) || from?.get(copy.subject) === canonicalJson(copy.values),
        );
    const entry = {
      versionId,
      activatesAt: activatesAt.toISOString(),
      stillOld,
      document,
    };
    queued.set(menuId, [...(queued.get(menuId) ?? []), entry]);
  }
  const named = await tx
    .select({ id: menus.id, name: menus.name })
    .from(menus)
    .orderBy(asc(menus.name), asc(menus.id));
  return named.flatMap(({ id, name }): DocumentedDrift[] => {
    const version = live.get(id);
    const differs =
      !!version && differingCopies(declarationCopies(version.document!), ids, current).length > 0;
    const waiting = queued.get(id) ?? [];
    if (!differs && waiting.length === 0) return [];
    return [
      {
        menuId: id,
        name,
        liveVersionId: version?.versionId ?? null,
        document: version?.document,
        live: differs,
        queued: waiting,
      },
    ];
  });
}

/** Only Save supplies a previous value. Opening must also find differences left by earlier saves. */
export async function waitingDeclarationMenus(
  tx: Transaction,
  productIds: readonly string[],
  before?: ReadonlyMap<string, DeclarationValues>,
): Promise<WaitingDeclarationMenu[]> {
  const after = await readProductDeclarationValues(tx, productIds);
  const unchanged =
    before &&
    productIds.every(
      (id) => canonicalJson(after.get(id) ?? null) === canonicalJson(before.get(id) ?? null),
    );
  if (unchanged) return [];
  return (await driftFrom(tx, productIds, before, after, now())).map(
    ({ menuId, name, live, queued }) => ({
      menuId,
      name,
      live,
      queued: queued.map(({ versionId, activatesAt, stillOld }) => ({
        versionId,
        activatesAt,
        stillOld,
      })),
    }),
  );
}

/** A menu whose live version a request replaced with `versionId`, and the products whose copies in
 * it now hold other declarations. */
export interface LiveDeclarationChange {
  menuId: string;
  baseVersionId: string;
  versionId: string;
  productIds: string[];
}

/** Each place's copies' declarations, by the target a patch names it with. */
function valuesByPlace(document: MenuDocument): Map<string, { productId: string; values: string }> {
  const byPlace = new Map<string, { productId: string; values: string }>();
  for (const copy of declarationCopies(document)) {
    const place = canonicalJson(copy.target);
    const values = canonicalJson(copy.values);
    const seen = byPlace.get(place);
    byPlace.set(place, {
      productId: copy.productId,
      values: seen === undefined ? values : `${seen.values}\n${values}`,
    });
  }
  return byPlace;
}

/** The products with a copy in `after` whose place held other declarations in `before`, or none. */
function changedDeclarationProducts(before: MenuDocument, after: MenuDocument): string[] {
  const old = valuesByPlace(before);
  const changed = new Set<string>();
  for (const [place, { productId, values }] of valuesByPlace(after))
    if (old.get(place)?.values !== values) changed.add(productId);
  return [...changed];
}

/** `[]` when `versionId` is `baseVersionId` or no copy's declarations changed between them. */
export async function replacedLiveDeclarations(
  tx: Transaction,
  menuId: string,
  baseVersionId: string,
  versionId: string,
): Promise<LiveDeclarationChange[]> {
  if (versionId === baseVersionId) return [];
  const documents = await readRecordedDocuments(tx, [baseVersionId, versionId]);
  const productIds = changedDeclarationProducts(
    documents.get(baseVersionId)!,
    documents.get(versionId)!,
  );
  return productIds.length === 0 ? [] : [{ menuId, baseVersionId, versionId, productIds }];
}

/**
 * The ids of `lines`, each taken from a version of `change`'s menu, that read other declarations
 * since the change. `baseVersionId` and `versionId` are a patch apart, so they hold the same lines.
 * Its new version outnumbers every version of the menu ever live, so a line it holds reads it, and a
 * line it does not hold reads an older version the change left alone.
 */
export async function linesReadingChange(
  tx: Transaction,
  change: LiveDeclarationChange,
  lines: readonly PublishedLine[],
): Promise<string[]> {
  const documents = await readRecordedDocuments(tx, [change.baseVersionId, change.versionId]);
  const before = documents.get(change.baseVersionId)!;
  const after = documents.get(change.versionId)!;
  return lines.flatMap((line) => {
    const now = declarationsInDocument(after, line);
    return now !== undefined &&
      canonicalJson(now) !== canonicalJson(declarationsInDocument(before, line) ?? null)
      ? [line.id]
      : [];
  });
}

/**
 * Puts the product's and its variants' current declarations on every drifting live version, and on
 * each queued version named in `queued`, in the caller's transaction. A named queued version takes
 * the changes its own document needs, including at copies the live version lacks. Versions already
 * agreeing, and queued ones not named, keep their documents. `menus` lists only the menus it
 * changed; `liveChanges` only the live versions it replaced, since a queued version is not what a
 * kitchen reads until it starts. Refuses an id that is neither a product nor a variant.
 */
export async function correctMenuDeclarations(
  tx: Transaction,
  productId: string,
  personId: string,
  options: { at?: Date; queued?: readonly string[] } = {},
): Promise<{ menus: { menuId: string; name: string }[]; liveChanges: LiveDeclarationChange[] }> {
  const at = options.at ?? now();
  const family = [productId, ...(await listProductVariants(tx, productId)).map(({ id }) => id)];
  const current = await readProductDeclarationValues(tx, family);
  if (!current.has(productId)) throw new AppError("product.not_found", { productId });
  const drift = await driftFrom(tx, family, new Map(), current, at);
  const named = new Set(options.queued);
  const menus: { menuId: string; name: string }[] = [];
  const liveChanges: LiveDeclarationChange[] = [];
  function corrected(source: MenuDocument) {
    const document = structuredClone(source);
    for (const { holder, target, productId } of declarationCopies(document)) {
      const values = current.get(productId);
      if (values) Object.assign(holder, declarationsFor(target.kind, values));
    }
    return document;
  }
  for (const { menuId, name, liveVersionId, live, queued, document } of drift) {
    const own = queued.filter(({ versionId }) => named.has(versionId));
    if (!live && own.length === 0) continue;
    const result = await storeCorrectedMenu(
      tx,
      menuId,
      personId,
      at,
      live ? corrected(document!) : undefined,
      new Map(own.map((edition) => [edition.versionId, corrected(edition.document)])),
    );
    if (result)
      liveChanges.push(
        ...(await replacedLiveDeclarations(tx, menuId, liveVersionId!, result.versionId)),
      );
    menus.push({ menuId, name });
  }
  return { menus, liveChanges };
}
