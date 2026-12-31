import { randomUUID } from "node:crypto";
import { asc } from "drizzle-orm";
import {
  contentSuggestionJobs,
  contentSuggestions,
  CORE_MIGRATIONS,
  products,
  withTransaction,
  type Database,
  type SuggestionJobRow,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTakeawayVatRate, seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { contentLanguageChoices } from "@waitron/shared";
import { createMenu, createProduct } from "../src/operations.js";
import { writeContentLanguages } from "../src/content-languages.js";
import {
  readActiveSuggestionJob,
  recordSuggestionJobSubmitted,
  startSuggestionRun,
} from "../src/content-suggestion-jobs.js";
import type { SuggestionResult } from "../src/content-suggestion-types.js";
import { resolveTranslationCells } from "../src/content-translation-cells.js";
import type { TranslationCell } from "../src/content-translation-types.js";
import type { TranslationContext } from "../src/content-translation-targets.js";

export const context: TranslationContext = { fallbackLanguage: "ca", required: [] };

export async function productEvidence(tx: Transaction, id: string, language: string) {
  const { cells } = await resolveTranslationCells(
    tx,
    [{ kind: "product", id, language, field: "name" }],
    context,
  );
  return suggestionEvidence(cells[0]!, "ca");
}

export function suggestionEvidence(cell: TranslationCell, sourceLanguage: string) {
  return JSON.stringify({
    staffName: cell.staffText,
    sourceLanguage,
    ...(JSON.parse(cell.expected) as Record<string, unknown>),
  });
}

export function suggestionSuite() {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  const app = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(suite.db, fn);
  return { suite, app };
}

export const ref = (productId: string): string => `product:${productId}`;

export async function addProduct(
  tx: Transaction,
  label: string,
  customerName: Record<string, string> | null,
): Promise<string> {
  const product = await createProduct(tx, {
    categoryId: null,
    unitId: null,
    name: `STAFF ${label}`,
    kitchenName: `KITCHEN ${label}`,
    customerName,
    unitPrice: "3.00",
  });
  return product.id;
}

export interface SuggestionVenue {
  menuId: string;
  /** Named in ca only: missing es and en. */
  bread: string;
  /** No customer-facing name at all: missing ca, es and en. */
  wine: string;
  /** Named in ca and es: missing en. */
  cheese: string;
  /** Named in every language: never sent. */
  water: string;
}

/** A venue in ca (the default), es and en, whose menu is named in all three. */
export async function seedSuggestionVenue(
  db: Database,
  breadCustomerName: Record<string, string> = { ca: "CLIENT-CA Pa" },
): Promise<SuggestionVenue> {
  await seedTaxpayer(db);
  await seedVenueSettings(db);
  return withTransaction(db, async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "ca", languages: ["ca", "es", "en"] });
    const menu = await createMenu(tx, {
      name: "STAFF Carta",
      names: { ca: "CLIENT-CA Carta", es: "CLIENT-ES Carta", en: "CLIENT-EN Menu" },
    });
    const bread = await addProduct(tx, "Bread", breadCustomerName);
    const wine = await addProduct(tx, "Wine", null);
    const cheese = await addProduct(tx, "Cheese", {
      ca: "CLIENT-CA Formatge",
      es: "CLIENT-ES Queso",
    });
    const water = await addProduct(tx, "Water", {
      ca: "CLIENT-CA Aigua",
      es: "CLIENT-ES Agua",
      en: "CLIENT-EN Water",
    });
    return { menuId: menu.id, bread, wine, cheese, water };
  });
}

export async function allJobs(tx: Transaction): Promise<SuggestionJobRow[]> {
  return await tx.select().from(contentSuggestionJobs).orderBy(asc(contentSuggestionJobs.position));
}

export function missingSent(sent: SuggestionJobRow["sent"]): Record<string, string[]> {
  return Object.fromEntries(Object.entries(sent).map(([key, { missing }]) => [key, missing]));
}

export function sortedSent(sent: SuggestionJobRow["sent"]): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(sent).map(([key, { missing }]) => [key, [...missing].sort()]),
  );
}

export async function startedJob(db: Database, now?: Date): Promise<SuggestionJobRow> {
  return withTransaction(db, async (tx) => {
    await startSuggestionRun(tx, context, now);
    return (await readActiveSuggestionJob(tx))!;
  });
}

export async function submitJob(db: Database, job: SuggestionJobRow): Promise<SuggestionJobRow> {
  return withTransaction(db, async (tx) => {
    await recordSuggestionJobSubmitted(tx, job.id, {
      jobId: randomUUID(),
      total: Object.keys(job.sent).length,
    });
    return (await allJobs(tx)).find((row) => row.id === job.id)!;
  });
}

export async function runningJob(db: Database, now?: Date): Promise<SuggestionJobRow> {
  return submitJob(db, await startedJob(db, now));
}

export function result(
  ref: string,
  names: Record<string, string>,
  extra: Partial<Pick<SuggestionResult, "placeholder" | "corrections">> = {},
): SuggestionResult {
  return { ref, names, placeholder: false, corrections: [], ...extra };
}

/** A result naming every language the job asked for. */
export function translateAll(sent: SuggestionJobRow["sent"]): SuggestionResult[] {
  return Object.entries(sent).map(([key, { missing }]) =>
    result(
      key,
      Object.fromEntries(missing.map((language) => [language, `${language.toUpperCase()} ${key}`])),
    ),
  );
}

export function inOrder<T extends { itemId: string; language: string | null }>(
  rows: readonly T[],
): T[] {
  const key = (row: T) => `${row.itemId} ${row.language ?? ""}`;
  return [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

export async function suggestionRows(tx: Transaction) {
  const rows = await tx.select().from(contentSuggestions);
  return inOrder(
    rows.map(({ itemId, language, text, placeholder, fixField, fixWrong, fixRight }) => ({
      itemId,
      language,
      text,
      placeholder,
      fix: fixField === null ? null : { field: fixField, wrong: fixWrong, right: fixRight },
    })),
  );
}

/**
 * Saves 200 languages, the most the box accepts (`writeContentLanguages`), ca still the default,
 * and adds a product named in all of them and a variant named in all but ca. Every name is 500
 * characters JSON writes as six bytes, so the variant and its product as context pass 1 MiB
 * together and no job can hold the variant.
 */
export async function addOversizedFamily(
  tx: Transaction,
): Promise<{ productId: string; variantId: string }> {
  const others = contentLanguageChoices("en")
    .map((choice) => choice.code)
    .filter((code) => !["ca", "es", "en"].includes(code));
  const languages = ["ca", "es", "en", ...others].slice(0, 200);
  await writeContentLanguages(tx, { defaultLanguage: "ca", languages });
  const named = Object.fromEntries(languages.map((code) => [code, "\u0001".repeat(500)]));
  const productId = await addProduct(tx, "Wide", named);
  const [variant] = await tx
    .insert(products)
    .values({
      parentId: productId,
      name: "STAFF Wide glass",
      kitchenName: "KITCHEN Wide glass",
      customerName: { ...named, ca: "" },
    })
    .returning({ id: products.id });
  return { productId, variantId: variant!.id };
}

/** `count` products named in ca and es, so each is missing en; inserted directly for speed. */
export async function addPlainProducts(
  tx: Transaction,
  menuId: string,
  count: number,
): Promise<string[]> {
  const ids: string[] = [];
  for (let start = 0; start < count; start += 100) {
    const rows = Array.from({ length: Math.min(100, count - start) }, (_, offset) => {
      const n = start + offset;
      return {
        menuId: menuId,
        name: `STAFF Tapa ${n}`,
        kitchenName: `KITCHEN Tapa ${n}`,
        customerName: { ca: `CLIENT-CA Tapa ${n}`, es: `CLIENT-ES Tapa ${n}` },
        pricingUnit: "each" as const,
        unitPrice: 300,
      };
    });
    const inserted = await tx.insert(products).values(rows).returning({ id: products.id });
    await seedTakeawayVatRate(
      tx,
      inserted.map(({ id }) => id),
    );
    ids.push(...inserted.map((row) => row.id));
  }
  return ids;
}
