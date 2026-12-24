import { and, eq } from "drizzle-orm";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  previewCorrectionAmounts,
  recordCorrection,
  type CorrectionPreview,
  type RecordSaleLine,
} from "@waitron/core";
import { seedReceiptCorrectionByDifferences } from "@waitron/core/test/seeded-corrections.js";
import { invoiceSeries, withTransaction } from "@waitron/db";
import {
  createPinThrottle,
  hashSessionToken,
  loginWithPin,
  tillSessions,
  type Override,
} from "@waitron/identity";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  deviceId as brandDeviceId,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  type SaleId,
} from "@waitron/shared";
import { recordAttendanceFact } from "../attendance-capture.js";
import { AS_ADMITTED } from "../invoice-correction-legs.js";
import { withCorrectionAuthorization } from "../invoice-correction-authorization.js";
import { giveCorrectionCash, parseCorrectionCash } from "../invoice-correction-cash.js";
import {
  expectedSplitOf,
  moneyOf,
  openInvoiceCorrection,
  previewInvoiceCorrection,
  type InvoiceCorrectionAsk,
  type InvoiceCorrectionView,
  type SplitLine,
} from "../invoice-corrections.js";
import { splitOf } from "../partial-corrective.js";
import { requestCfg } from "../request-config.js";
import { overridePinAttempts } from "../till-request-fields.js";
import { SESSION_COOKIE } from "../till-session.js";
import { requireEconomicWrite } from "../trading-admission.js";
import type { BillVenue } from "./bill-venue.js";
import type { PartyVenue } from "./party-venue.js";
import { testTradingAdmission } from "./trading-admission.js";

export interface InvoiceCorrectionRequest {
  submissionId: string;
  /** The money back, VAT included. */
  gross: string;
  lineIds?: string[];
  reasonId: string;
  note?: string | null;
  /** The split the preview answered, positive. */
  expectedSplit: SplitLine[];
}

export function parseInvoiceCorrection(request: InvoiceCorrectionRequest): InvoiceCorrectionAsk {
  const { submissionId, gross, lineIds, reasonId, note, expectedSplit } = request;
  return {
    submissionId,
    gross: moneyOf(gross, "gross"),
    ...(lineIds === undefined ? {} : { lineIds }),
    reasonId,
    note: note?.trim() || null,
    expectedSplit: expectedSplitOf(expectedSplit),
  };
}

type CorrectionVenue = Pick<BillVenue, "db" | "backend" | "clock" | "cfg">;

/** What `ask` answers, as a till would read it, or its refusal's code and params. */
async function answerOf(ask: () => Promise<object>): Promise<{ json: Record<string, unknown> }> {
  try {
    return { json: JSON.parse(JSON.stringify(await ask())) as Record<string, unknown> };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return { json: { code: error.code, params: { ...error.params } } };
  }
}

/** The split a correction of `selection` would file, worked out as the Give back press does before
 * it opens one. */
export function previewCorrection(
  venue: CorrectionVenue,
  saleId: string,
  selection: { gross: string; lineIds?: readonly string[] },
) {
  return answerOf(() =>
    withTransaction(venue.db, (tx) =>
      previewInvoiceCorrection(
        tx,
        venue.backend,
        venue.cfg,
        venue.clock.now(),
        brandSaleId(saleId),
        selection,
      ),
    ),
  );
}

/** The split Open compares for {@link previewCorrection}'s answer (`splitOf`); throws when it is
 * refused. */
export async function previewedSplit(
  ...args: Parameters<typeof previewCorrection>
): Promise<SplitLine[]> {
  const { json } = await previewCorrection(...args);
  if (json.vatBreakdown === undefined) throw new Error(`no split: ${JSON.stringify(json)}`);
  return splitOf(json as unknown as CorrectionPreview);
}

/** Opens a correction for the person whose till session `cookie` carries: `sale.rectify` is theirs or
 * the supervisor's whose PIN `body.override` is, and no money moves, unlike a Give back press. */
export function openCorrection(
  venue: CorrectionVenue,
  saleId: string,
  body: InvoiceCorrectionRequest & { override?: Override },
  cookie: string,
) {
  return answerOf(async () => {
    const ask = parseInvoiceCorrection(body);
    const token = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(cookie)![1]!;
    const [session] = await venue.db
      .select()
      .from(tillSessions)
      .where(eq(tillSessions.tokenHash, hashSessionToken(token)));
    const { id: sessionId, personId } = session!;
    const deviceId = brandDeviceId(session!.deviceId);
    const cfg = requestCfg(venue.cfg, { deviceId });
    return withCorrectionAuthorization(
      venue.db,
      saleId,
      body.override,
      {
        personId,
        sessionId,
        deviceId,
        attempts: overridePinAttempts(createPinThrottle(), deviceId),
      },
      async (tx, authorization) => {
        await requireEconomicWrite(tx, cfg, testTradingAdmission());
        return openInvoiceCorrection(
          tx,
          { backend: venue.backend, clock: venue.clock },
          cfg,
          brandSaleId(saleId),
          ask,
          { personId, authorization },
        );
      },
    );
  });
}

/** The id of the correction {@link openCorrection} opened; throws when it was refused. */
export async function openedCorrection(
  ...args: Parameters<typeof openCorrection>
): Promise<string> {
  const { json } = await openCorrection(...args);
  if (json.correction === undefined) throw new Error(`not opened: ${JSON.stringify(json)}`);
  return (json.correction as InvoiceCorrectionView).id;
}

type CorrectingVenue = CorrectionVenue & Pick<PartyVenue, "operator">;

/** The venue's operator correcting a sale, holding `sale.rectify`. */
const correctionActor = (venue: CorrectingVenue) => ({
  personId: venue.operator.personId,
  authz: { sessionId: venue.operator.sessionId },
  authorization: {
    authorizedBy: venue.operator.personId,
    permission: "sale.rectify",
    viaOverride: false,
  },
});

/** Gives `gross` back in cash off the sale's lines `lineIds`, or off the whole sale without them,
 * as the venue's operator; answers what giving the cash answered. */
export async function giveBackCash(
  venue: CorrectingVenue,
  saleId: SaleId,
  gross: string,
  lineIds?: string[],
): Promise<Awaited<ReturnType<typeof giveCorrectionCash>>> {
  const chosen = lineIds === undefined ? {} : { lineIds };
  const split = await previewedSplit(venue, saleId, { gross, ...chosen });
  const deps = {
    db: venue.db,
    admission: testTradingAdmission(),
    backend: venue.backend,
    clock: venue.clock,
    attendance: recordAttendanceFact,
  };
  const actor = correctionActor(venue);
  return withTransaction(venue.db, async (tx) => {
    const { correction } = await openInvoiceCorrection(
      tx,
      deps,
      venue.cfg,
      saleId,
      parseInvoiceCorrection({
        submissionId: crypto.randomUUID(),
        gross,
        ...chosen,
        reasonId: (await listAdjustmentReasons(tx))[0]!.id,
        note: "Goodwill",
        expectedSplit: split.map(({ rate, base, tax }) => ({ rate, base, tax })),
      }),
      actor,
    );
    return giveCorrectionCash(
      tx,
      deps,
      venue.cfg,
      correction.id,
      parseCorrectionCash({ submissionId: crypto.randomUUID(), amount: gross }),
      { ...actor, authorization: { ...actor.authorization, permission: "sale.refund" } },
    );
  });
}

/** The id of a till session the bill venue's administrator, who holds `sale.rectify`, signs in
 * with their PIN. */
export async function adminSessionOf(
  venue: Pick<BillVenue, "db" | "deviceId" | "adminId">,
): Promise<string> {
  const session = await withTransaction(venue.db, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
  );
  return session.id;
}

/**
 * Files a correction of `gross` off the full invoice `saleId` (off its lines `lineIds`, or off the
 * whole sale without them) under the till session `sessionId`, with the lines and VAT split its
 * preview gives; the corrective's id. By differences, its row restates nothing, so the invoice's
 * later corrections file by differences too; `live` files it through core's `recordCorrection`.
 */
export async function seedFullInvoiceCorrection(
  venue: CorrectionVenue,
  saleId: SaleId,
  gross: string,
  {
    sessionId,
    lineIds,
    filing = "by differences",
  }: { sessionId: string; lineIds?: string[]; filing?: "by differences" | "live" },
): Promise<SaleId> {
  return withTransaction(venue.db, async (tx) => {
    const preview = await previewCorrectionAmounts(
      tx,
      venue.backend,
      saleId,
      venue.cfg.nodeId,
      { gross: decimal(gross), ...(lineIds === undefined ? {} : { lineIds }) },
      AS_ADMITTED,
    );
    const [series] = await tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(
          eq(invoiceSeries.nodeId, venue.cfg.nodeId),
          eq(invoiceSeries.purpose, "full_corrective"),
        ),
      );
    const file = filing === "live" ? recordCorrection : seedReceiptCorrectionByDifferences;
    const filed = await file(tx, venue.backend, {
      operationDescription: "Restaurant service",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      correctsSaleId: saleId,
      fullInvoice: true,
      total: negateDecimal(preview.gross),
      lines: preview.lines,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      clock: venue.clock,
      authz: { sessionId },
    });
    return filed.saleId;
  });
}

/** The split `lines` file: rate by rate, the sum of their bases and of their VAT. */
export function splitOfLines(lines: readonly RecordSaleLine[]) {
  const byRate = new Map<string, { base: number; gross: number }>();
  for (const line of lines) {
    const was = byRate.get(line.vatRate) ?? { base: 0, gross: 0 };
    byRate.set(line.vatRate, {
      base: was.base + decimalToCents(decimal(line.lineTotal)),
      gross: was.gross + decimalToCents(decimal(line.lineGross!)),
    });
  }
  return [...byRate].map(([rate, { base, gross }]) => ({
    rate: decimal(rate),
    base: centsToDecimal(base),
    tax: centsToDecimal(gross - base),
  }));
}

/**
 * Files through core's `recordCorrection` alone, under the till session `sessionId`, the corrective
 * of `gross` off the invoice `saleId` that backs its payments on account out, with the lines core's
 * backing-out preview gives; no money moves and no `invoice_corrections` row is written. The
 * corrective's id.
 */
export function fileBackOut(
  venue: CorrectionVenue,
  saleId: SaleId,
  gross: string,
  sessionId: string,
): Promise<SaleId> {
  return fileCorrectiveOf(venue, saleId, gross, sessionId, true);
}

/** {@link fileBackOut}, backing nothing out unless `backOut`. */
export async function fileCorrectiveOf(
  venue: CorrectionVenue,
  saleId: SaleId,
  gross: string,
  sessionId: string,
  backOut = false,
): Promise<SaleId> {
  return withTransaction(venue.db, async (tx) => {
    const preview = await previewCorrectionAmounts(
      tx,
      venue.backend,
      saleId,
      venue.cfg.nodeId,
      { gross: decimal(gross), ...(backOut && { backOut: true as const }) },
      AS_ADMITTED,
    );
    const [series] = await tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(
          eq(invoiceSeries.nodeId, venue.cfg.nodeId),
          eq(invoiceSeries.purpose, preview.fullInvoice ? "full_corrective" : "corrective"),
        ),
      );
    const filed = await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurant service",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      correctsSaleId: saleId,
      ...(preview.fullInvoice ? { fullInvoice: true as const } : {}),
      total: preview.total,
      lines: preview.lines,
      partialVatBreakdown: splitOfLines(preview.lines),
      clock: venue.clock,
      authz: { sessionId },
    });
    return filed.saleId;
  });
}
