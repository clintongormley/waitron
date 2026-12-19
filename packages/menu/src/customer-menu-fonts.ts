import { createHash } from "node:crypto";
import { customThemes, customerMenuStyles, mediaFonts, type Transaction } from "@waitron/db";
import {
  CUSTOMER_MENU_FONT_MAX_BYTES,
  isCustomerMenuFontFile,
  type CustomerMenuFontReference,
} from "@waitron/shared";
import { and, eq, inArray, notExists, or, sql } from "drizzle-orm";

export type PreparedCustomerMenuFont = CustomerMenuFontReference & { bytes: Uint8Array };

export function customerMenuFontHash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isCustomerMenuFontName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length <= 255 &&
    name.trim() !== "" &&
    !/[\0\r\n/\\]/.test(name)
  );
}

export function prepareCustomerMenuFont(
  value: unknown,
  refuse: () => never,
): PreparedCustomerMenuFont | null | undefined {
  if (value === null || value === undefined) return value;
  if (typeof value !== "object" || Array.isArray(value)) return refuse();
  const { name, base64 } = value as Record<string, unknown>;
  if (
    !isCustomerMenuFontName(name) ||
    typeof base64 !== "string" ||
    base64.length > Math.ceil(CUSTOMER_MENU_FONT_MAX_BYTES / 3) * 4
  )
    return refuse();
  const bytes = Buffer.from(base64, "base64");
  if (!isCustomerMenuFontFile(bytes) || bytes.toString("base64") !== base64) return refuse();
  return { hash: customerMenuFontHash(bytes), name, bytes };
}

export async function saveCustomerMenuFont(
  tx: Transaction,
  font: PreparedCustomerMenuFont,
): Promise<CustomerMenuFontReference> {
  const [created] = await tx
    .insert(mediaFonts)
    .values(font)
    .onConflictDoNothing({ target: mediaFonts.hash })
    .returning({ name: mediaFonts.name });
  if (created) return { hash: font.hash, name: created.name };
  return { hash: font.hash, name: (await customerMenuFontNames(tx, [font.hash])).get(font.hash)! };
}

export async function customerMenuFontNames(tx: Transaction, hashes: string[]) {
  const names = new Map<string, string>();
  if (!hashes.length) return names;
  const rows = await tx
    .select({ hash: mediaFonts.hash, name: mediaFonts.name })
    .from(mediaFonts)
    .where(inArray(mediaFonts.hash, hashes));
  for (const row of rows) names.set(row.hash, row.name);
  return names;
}

export async function readCustomerMenuFont(db: Transaction, hash: string) {
  const row = await db
    .select({ bytes: mediaFonts.bytes })
    .from(mediaFonts)
    .where(eq(mediaFonts.hash, hash))
    .get();
  return row?.bytes;
}

export async function removeUnusedCustomerMenuFonts(
  tx: Transaction,
  candidates: (string | null)[],
) {
  const hashes = candidates.filter((hash) => hash !== null);
  if (hashes.length === 0) return;
  await tx.delete(mediaFonts).where(
    and(
      inArray(mediaFonts.hash, hashes),
      notExists(
        tx
          .select({ id: customThemes.id })
          .from(customThemes)
          .where(
            sql`case when json_valid(${customThemes.theme}) then json_extract(${customThemes.theme}, '$.text.family') end = 'font-' || ${mediaFonts.hash}`,
          ),
      ),
      notExists(
        tx
          .select({ id: customerMenuStyles.id })
          .from(customerMenuStyles)
          .where(
            or(
              eq(customerMenuStyles.headingFontHash, mediaFonts.hash),
              eq(customerMenuStyles.textFontHash, mediaFonts.hash),
            ),
          ),
      ),
    ),
  );
}
