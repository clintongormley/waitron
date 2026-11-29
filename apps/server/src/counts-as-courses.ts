import { inArray, sql } from "drizzle-orm";
import { products, type Transaction } from "@waitron/db";

/**
 * Each line's product course, a variant's own else its dish's: never the line's `courseId`, which is
 * the waiter's choice, nor a set-menu copy's course.
 */
export async function countsAsCourses(
  tx: Transaction,
  lines: readonly { offer: { productId: string }; variantId?: string | null }[],
): Promise<(string | null)[]> {
  const ids = [
    ...new Set(
      lines.flatMap(({ offer, variantId }) =>
        variantId == null ? [offer.productId] : [offer.productId, variantId],
      ),
    ),
  ];
  const rows =
    ids.length === 0
      ? []
      : await tx
          .select({ id: products.id, courseId: products.courseId })
          .from(products)
          .where(inArray(products.id, sql`(select value from json_each(${JSON.stringify(ids)}))`));
  const course = new Map(rows.map(({ id, courseId }) => [id, courseId]));
  return lines.map(
    ({ offer, variantId }) =>
      (variantId == null ? null : course.get(variantId)) ?? course.get(offer.productId) ?? null,
  );
}
