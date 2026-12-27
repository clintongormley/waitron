import { withIssuanceTransaction } from "@waitron/core";
// Back-fills the last N days with sales through `recordSale`, so the report screens are non-blank
// when the demo is first opened. Each sale goes through the backend the composition's fiscal seat
// gives the venue's node, as a till sale does; it writes fiscal records ONLY through `recordSale`
// and never drains, so whatever the backend queues for submission stays pending.
//
// The environment a backend stamps comes from `deploymentEnvironment(process.env)`, which is
// `preproduction` when `WAITRON_ENV` is unset; `demoSeedEnvironment` refuses `production` before
// any write, because a wrong stamp on a production chain is unrecoverable (CLAUDE.md §5).
//
// A settable clock files each sale — its `issued_at` and its fiscal record's timestamp — into
// the past.

import { listAdminHolders } from "@waitron/identity";
import {
  linkBillCardPaymentsToSale,
  storeBillPayment,
  readHeld,
  partPaymentTenders,
} from "../../src/bill-payment-rows.js";
import { insertRefundReservation } from "../../src/tender-refund-reservation.js";
import { completeRefundReservation } from "../../src/tender-refund-completion.js";
import { OLD_BOX_DATA_WORDS } from "../../src/i18n/old-box-data.js";
import { recordManualCardPayment } from "@waitron/payments";
import { billPaymentFingerprint } from "../../src/bill-payment-fingerprint.js";
import { fingerprint } from "../../src/parties.js";
import { eq } from "drizzle-orm";
import { recordSale } from "@waitron/core";
import type { RecordSaleInput } from "@waitron/core";
import { prepareIssueClock, type FiscalBackend, type TrustedClock } from "@waitron/fiscal";
import {
  allocateOrderNumber,
  insertInChunks,
  readVenue,
  nodes,
  withTransaction,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { enabledModules, fiscalSlot, parseModuleConfig } from "@waitron/module";
import type { Database } from "@waitron/db";
import { newRowId } from "@waitron/shared";
import {
  classifyLine,
  customerPresentationText,
  loadClassification,
  localCalendarDate,
  rateLines,
  readContentLanguages,
  readVenueVatRates,
  toInvoiceLineDescriptions,
} from "@waitron/menu";
import type { GrossLine } from "@waitron/menu";
import {
  AppError,
  decimal,
  decimalToCents,
  centsToDecimal,
  stringToThousandths,
  sumDecimals,
  toScale,
  MONEY_SCALE,
  nodeId as brandNodeId,
  seriesId as brandSeriesId,
  jobOrigin,
  outputLanguage,
  workingOrderId as brandWorkingOrderId,
  type DatedRate,
} from "@waitron/shared";
import { deploymentEnvironment } from "../../src/config.js";
import type { DeploymentEnvironment } from "../../src/config.js";
import { ALL_MODULES } from "../../src/modules.js";
import { venueModuleConfig } from "../../src/provision.js";
import "../../src/errors.js";

/** `seriesId` is the standard series, the first of `applyVenue`'s `seriesIds`. */
export interface SeedSalesVenue {
  nodeId: string;
  seriesId: string;
  operationDescription: string;
}

/** `id` names a product row: each line records it and that product's classification. */
export interface SeedSalesProduct {
  id: string;
  name: string;
  /** `null` or all blank falls back to `name`. */
  customerName: Record<string, string> | null;
  /** GROSS (VAT-inclusive). */
  unitPrice: string;
}

/** A deli product always names the takeaway rate its lines file at. */
export type SeedSalesDeliProduct = SeedSalesProduct & { takeawayVatRate: string };

export interface BackDatingClock {
  clock: TrustedClock;
  set: (instant: Date, offsetMinutes: number) => void;
}

export interface SeedSalesInput {
  venue: SeedSalesVenue;
  /**
   * The full receipt-language tag (`ca-ES`) each line's description is stored under; a dish with no
   * text in it falls back to the content default.
   */
  invoiceLocale: string;
  /** How many trailing days to fill. `0` writes nothing and returns `{ count: 0 }`. */
  days: number;
  /** The pool of items sales are drawn from — must be non-empty when `days > 0`. */
  products: readonly SeedSalesProduct[];
  /** The deli's pool; when non-empty, a share of sales are deli takeaway sales drawn from it. */
  deliProducts?: readonly SeedSalesDeliProduct[];
  clock?: BackDatingClock;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DELI_SHARE = 0.2;

/** `anchor`/`currentAnchor` are never called by `recordSale`, so they throw / return null. */
function backDatingClock(): BackDatingClock {
  let instant = new Date();
  let offsetMinutes = 0;
  const clock: TrustedClock = {
    now: () => ({
      instant,
      offsetMinutes,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
    }),
    anchor: () => {
      throw new Error("seed-sales: anchor() is not used by recordSale");
    },
    currentAnchor: () => null,
  };
  return {
    clock,
    set: (i, o) => {
      instant = i;
      offsetMinutes = o;
    },
  };
}

/** A deterministic LCG yielding `[0, 1)`, never `Math.random()`, so the demo's shape is
 *  reproducible. */
function makeLcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/** Inclusive integer in `[min, max]`. */
function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export async function nodeBackend(
  db: Database,
  tx: Transaction,
  nodeId: string,
  clock: TrustedClock,
  environment: DeploymentEnvironment,
): Promise<FiscalBackend> {
  const [node] = await tx
    .select({ filingModule: nodes.filingModule })
    .from(nodes)
    .where(eq(nodes.id, nodeId));
  if (node === undefined) throw new Error(`seedSales: no node ${nodeId}`);
  const modules = enabledModules(
    ALL_MODULES,
    venueModuleConfig(parseModuleConfig({}, ALL_MODULES), (await readVenue(tx)).fiscalTerritory),
  );
  return fiscalSlot(modules, node.filingModule).makeBackend({ db, clock, environment });
}

/** The environment demo data may be written under. Production is refused before any write. */
export function demoSeedEnvironment(env: NodeJS.ProcessEnv): DeploymentEnvironment {
  const environment = deploymentEnvironment(env);
  if (environment === "production") {
    throw new AppError("deployment.demo_data_refused", { environment });
  }
  return environment;
}

/** Returns how many sales were recorded. */
export async function seedSales(
  db: Database,
  { venue, invoiceLocale, days, products, deliProducts = [], clock }: SeedSalesInput,
): Promise<{ count: number }> {
  const environment = demoSeedEnvironment(process.env);
  if (days <= 0) {
    return { count: 0 };
  }
  if (products.length === 0) {
    throw new Error("seedSales: products must be non-empty when days > 0");
  }

  // Falls back to the content default, as a till sale does (`working-order-pricing.ts`): the demo writes its
  // text in every content language, and the receipt language may not be one of them.
  const { defaultLanguage, dineIn, classification } = await withTransaction(db, async (tx) => ({
    defaultLanguage: (await readContentLanguages(tx, invoiceLocale)).defaultLanguage,
    dineIn: (await readVenueVatRates(tx)).dineIn,
    classification: await loadClassification(
      tx,
      [...products, ...deliProducts].map((product) => product.id),
    ),
  }));

  const backDating = clock ?? backDatingClock();

  const nodeId = brandNodeId(venue.nodeId);
  const seriesId = brandSeriesId(venue.seriesId);

  const rng = makeLcg(0x9e3779b9);
  const now = Date.now();
  const inputs: {
    instant: Date;
    chosen: { product: SeedSalesProduct; vatRates: readonly DatedRate[] }[];
    method: "cash" | "card";
    takeaway: boolean;
  }[] = [];

  for (let dayIndex = 0; dayIndex < days; dayIndex += 1) {
    // The calendar date `dayIndex` days ago (UTC). Sales are placed at UTC hours safely inside the
    // Madrid business day (after the 05:00 cutover, before the next), so the civil date the reports
    // bucket on equals this UTC date.
    const dayDate = new Date(now - dayIndex * DAY_MS);
    const year = dayDate.getUTCFullYear();
    const month = dayDate.getUTCMonth();
    const date = dayDate.getUTCDate();
    const dow = dayDate.getUTCDay();
    const weekend = dow === 0 || dow === 6;

    // The minimum is positive so every day, including yesterday, which the test reports on, is
    // populated.
    const perDay = (weekend ? 16 : 9) + randInt(rng, 0, 8);

    for (let s = 0; s < perDay; s += 1) {
      // Sale hours in UTC: 11:00-13:59 and 18:00-20:59, both inside one Madrid business day.
      const dinner = rng() < 0.55;
      const hour = dinner ? randInt(rng, 18, 20) : randInt(rng, 11, 13);
      const instant = new Date(
        Date.UTC(year, month, date, hour, randInt(rng, 0, 59), randInt(rng, 0, 59)),
      );
      // Today's later slots may fall after `now`; never file a future sale.
      if (instant.getTime() >= now) {
        continue;
      }

      const takeaway = deliProducts.length > 0 && rng() < DELI_SHARE;
      const lineCount = randInt(rng, 1, 4);
      const chosen: { product: SeedSalesProduct; vatRates: readonly DatedRate[] }[] = [];
      for (let l = 0; l < lineCount; l += 1) {
        if (takeaway) {
          const product = deliProducts[randInt(rng, 0, deliProducts.length - 1)]!;
          chosen.push({ product, vatRates: [{ from: null, rate: product.takeawayVatRate }] });
        } else {
          const product = products[randInt(rng, 0, products.length - 1)]!;
          chosen.push({ product, vatRates: dineIn });
        }
      }
      const method = rng() < 0.6 ? "cash" : "card";
      inputs.push({ instant, chosen, method, takeaway });
    }
  }

  inputs.sort((a, b) => a.instant.getTime() - b.instant.getTime());
  const [admin] = await withTransaction(db, listAdminHolders);
  for (const [index, { instant, chosen, method, takeaway }] of inputs.entries()) {
    await withIssuanceTransaction(db, async (tx) => {
      backDating.set(instant, 0);
      const clock = await prepareIssueClock(tx, { nodeId }, backDating.clock);
      const backend = await nodeBackend(db, tx, venue.nodeId, clock, environment);
      const on = localCalendarDate(instant, clock.now().offsetMinutes);
      const grossLines: GrossLine[] = [];
      for (const { product, vatRates } of chosen) {
        const price = toScale(decimal(product.unitPrice), MONEY_SCALE);
        grossLines.push({
          lineNo: grossLines.length + 1,
          productId: product.id,
          classification: classifyLine(classification, product.id),
          name: product.name,
          descriptions: toInvoiceLineDescriptions(
            customerPresentationText(
              {
                name: product.name,
                customerName: product.customerName,
                kitchenName: null,
                variantName: null,
                variantCustomerName: null,
                variantKitchenName: null,
              },
              defaultLanguage,
            ).product,
            [invoiceLocale],
            defaultLanguage,
          ),
          quantity: "1",
          vatRates,
          grossUnitPrice: price,
          lineGross: price,
        });
      }
      const { lines, total, vatBreakdown } = rateLines(
        { lines: grossLines, total: sumDecimals(grossLines.map((line) => line.lineGross)) },
        on,
      );

      const origin = jobOrigin("demo_seed");
      // Bills closed counts a sale on the day its bill was settled, and the Orders screen shows a
      // bill's dishes from its lines, so each sale gets a bill with its lines, settled at its
      // instant. Written directly: `createOpenOrder` re-prices from the live menu.
      const workingOrderId = newRowId();
      await tx.insert(workingOrders).values({
        id: workingOrderId,
        source: origin.source,
        deviceId: origin.deviceId,
        nodeId,
        orderNumber: await allocateOrderNumber(tx),
        status: "open",
        invoiceType: "F2",
        openedAt: instant.toISOString(),
        trustedOpenedAt: instant.toISOString(),
        dining: takeaway ? "takeaway" : "eat_in",
      });
      await insertInChunks(
        tx,
        workingOrderLines,
        grossLines.map((line) => ({
          workingOrderId,
          lineNo: line.lineNo,
          productId: line.productId,
          classification: line.classification,
          name: line.name,
          descriptions: line.descriptions,
          quantity: stringToThousandths(line.quantity),
          unitPriceGross: decimalToCents(line.grossUnitPrice),
          aLaCarteUnitPrice: decimalToCents(line.grossUnitPrice),
          lineTotal: decimalToCents(line.lineGross),
        })),
      );

      const createdAt = instant.toISOString();
      const requestedBy = admin!.id;
      const pay = async (method: "cash" | "card", cents: number) => {
        const applied = centsToDecimal(cents);
        const req = {
          kind: "contribution" as const,
          method,
          submissionId: newRowId(),
          amount: applied,
          expectedEdit: null,
          tendered: method === "cash" ? applied : undefined,
        };
        const allocation = { applied, tip: decimal("0.00") };
        const payment = await storeBillPayment(tx, req, allocation, {
          ...origin,
          workingOrderId,
          requestedBy,
          createdAt,
          receivedAt: createdAt,
          state: "received",
          fingerprint: billPaymentFingerprint({ ...req, ...allocation }),
        });
        if (method === "card") {
          await recordManualCardPayment(tx, {
            origin,
            workingOrderId,
            requestedBy,
            nodeId,
            amount: applied,
            settledAt: instant,
            billPaymentId: payment.id,
          });
        }
        return payment;
      };
      const cents = decimalToCents(total);
      const half = Math.floor(cents / 2);
      if (half > 0 && index === inputs.length - 1) {
        await pay("cash", half);
        await pay("card", cents - half);
      } else if (half > 0 && index === inputs.length - 2) {
        const payment = await pay("cash", half);
        const fields = {
          billPaymentId: payment.id,
          method: "cash" as const,
          submissionId: newRowId(),
          appliedAmount: half,
          reason: OLD_BOX_DATA_WORDS[outputLanguage(invoiceLocale)].paymentKinds.refund,
          requestedBy,
          authorizedBy: requestedBy,
          createdAt,
        };
        const refund = await insertRefundReservation(
          tx,
          { origin, nodeId, locale: invoiceLocale, simplifiedInvoiceLimit: null },
          { ...fields, fingerprint: fingerprint(fields) },
        );
        await completeRefundReservation(tx, {}, clock.now(), refund);
        await pay("card", cents);
      } else await pay(method, cents);

      const input: RecordSaleInput = {
        operationDescription: venue.operationDescription,
        origin,
        nodeId,
        workingOrderId: brandWorkingOrderId(workingOrderId),
        seriesId,
        locale: invoiceLocale,
        invoiceLocales: [invoiceLocale],
        total,
        lines,
        vatBreakdown,
        settlement: {
          kind: "immediate",
          tenders: partPaymentTenders(await readHeld(tx, [workingOrderId])),
        },
        clock,
      };

      const { saleId } = await recordSale(tx, backend, input);
      await linkBillCardPaymentsToSale(tx, workingOrderId, saleId);
      await tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: instant.toISOString() })
        .where(eq(workingOrders.id, workingOrderId));
    });
  }

  return { count: inputs.length };
}
