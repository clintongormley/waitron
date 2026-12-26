import { eq } from "drizzle-orm";
import {
  isRefusal,
  NOT_NULL_VIOLATION,
  refusalCode,
  UNIQUE_VIOLATION,
  type workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { recordIncidentOnce } from "@waitron/core";
import { AppError, saleId as brandSaleId, staffPresentationName } from "@waitron/shared";
import type { Logger } from "./logger.js";
import type { OrderOrigin } from "@waitron/shared";
import "./errors.js";

/** An order line's product, and the names the line saved for it. */
export type NamedDish = Pick<
  typeof workingOrderLines.$inferSelect,
  "productId" | "name" | "variantName"
>;

/** The dishes of a paid order, or of an open bill owing nothing, that the kitchen was not told to prepare. */
export interface DishesNotSent {
  /** In line order; a dish may appear more than once. */
  dishes: readonly NamedDish[];
  allergyUnanswered?: true;
  paidOnOldBox?: true;
}

/**
 * Record one alert for a paid sale's {@link DishesNotSent}, showing each staff name
 * once. Keyed by the sale, since the incidents table keeps one open incident per source, device,
 * code, sale and bill, not named here; so with no sale yet, a second bill's from the same device is left out while the
 * first is open. Called after a sale's order is settled, so it reads the label the sale froze. An
 * alert the database refuses is logged under its code instead.
 */
export async function raiseDishesNotSent(
  tx: Transaction,
  cfg: { origin: OrderOrigin },
  saleId: string | null,
  workingOrderId: string,
  notSent: DishesNotSent,
  now: Date,
  log: Logger | undefined,
): Promise<void> {
  try {
    await recordDishesNotSent(tx, cfg, saleId, workingOrderId, notSent, now);
  } catch (error) {
    if (!isAlertRefused(error)) throw error;
    // The alert's code: scripts/alert-codes.test.ts reads any dotted name here as an alert code.
    log?.("error", "route.dish_not_sent", {
      saleId,
      workingOrderId,
      productIds: [
        ...new Set(
          notSent.dishes.flatMap(({ productId }) => (productId === null ? [] : [productId])),
        ),
      ],
      error: String(error),
    });
  }
}

const ALERT_REFUSALS = [...UNIQUE_VIOLATION, ...NOT_NULL_VIOLATION];

/** Deliberately any trigger's refusal of an alert too, so what the alert is about still settles.
 * Statement-only refusals are required, as in clearBillRequestIfPaid. */
export const isAlertRefused = (error: unknown): boolean =>
  isRefusal(error, ALERT_REFUSALS) || refusalCode(error) === 1811;

async function recordDishesNotSent(
  tx: Transaction,
  cfg: { origin: OrderOrigin },
  saleId: string | null,
  workingOrderId: string,
  notSent: DishesNotSent,
  now: Date,
): Promise<void> {
  const [order] = await tx
    .select({ orderNumber: workingOrders.orderNumber, label: workingOrders.label })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  await recordIncidentOnce(tx, {
    origin: cfg.origin,
    ...(saleId === null ? {} : { saleId: brandSaleId(saleId) }),
    error: new AppError("route.dish_not_sent", {
      dishes: [...new Set(notSent.dishes.map(staffPresentationName))].join(", "),
      workingOrderId,
      orderNumber: order!.orderNumber,
      orderLabel: order!.label,
      ...(notSent.allergyUnanswered ? { allergyUnanswered: true } : {}),
      ...(notSent.paidOnOldBox ? { paidOnOldBox: true } : {}),
    }),
    severity: "error",
    detectedAt: now,
  });
}
