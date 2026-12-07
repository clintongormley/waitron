import "./errors.js";
import type { Context, Hono } from "hono";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getCountryPack } from "@waitron/country-packs";
import {
  receiptRollColumns,
  devices,
  printPaperWidth,
  isReceiptPrinter,
  printers,
  readTaxpayer,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { departments } from "@waitron/venue-service";
import { authorizeManager } from "@waitron/identity";
import { resolveDevicePrinterIds, type ReceiptConfig } from "@waitron/layouts";
import { readCurrentImageMetadata } from "@waitron/media";
import { textGrid, type EscSetting, type MonoRaster, type PaperWidth } from "@waitron/printing";
import {
  createErrorBoundary,
  requireEnum,
  requireManagementSession,
  requireUuidParam,
} from "@waitron/server-kit";
import type { ReceiptQrText } from "@waitron/fiscal";
import { AppError, resolveReceiptTrim } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import type { Logger } from "./logger.js";
import {
  previewPrintJob,
  type PrintJobPreview,
  type PrintPreviewBlock,
} from "./print-job-preview.js";
import type { ReceiptPart } from "./receipt-document.js";
import { drawReceipt } from "./receipt-ticket.js";
import { createLogoCache, drawLibraryLogo, type LogoCache } from "./receipt-logo.js";
import { sampleSale } from "./sample-receipt.js";
import type { TradingContext } from "./trading-context.js";
import { readReceiptAddress } from "./venue-address.js";
import { checkedDepartmentReceiptWrite } from "./department-receipt-draft.js";
import { readVenueLogo, venueLogoMayPrint } from "./receipt-venue-logo.js";
import { DEFAULT_PRINTER } from "./receipt-print.js";
import { departmentReceiptLanguages } from "./department-receipt-languages.js";

const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "management.request_invalid": 400,
    "receipt.invalid": 400,
    "shared.invalid_id": 400,
    "department.not_found": 400,
  },
  "management.failed",
);

/** Blocks `[start, end)` of the preview. */
export interface BlockRange {
  start: number;
  end: number;
}

export interface ReceiptPreviewResponse {
  preview: PrintJobPreview;
  /** The width drawn at. */
  paperWidth: PaperWidth;
  /** The widths of the active devices' active receipt printers, narrowest first. */
  paperWidths: PaperWidth[];
  /** The blocks each part of the trim adds; `null` for one that prints nothing. */
  marks: Record<ReceiptPart, BlockRange | null>;
  /** True when the logo drawn is the venue's, because the draft names none of its own. */
  venueLogo: boolean;
}

type Marks = ReceiptPreviewResponse["marks"];

/**
 * Where each part of the trim shows in `preview`, a drawing of `drawn`, less any rules at either
 * end, which belong to the section a part opens or closes. While the line after a mark draws the
 * same as the mark's first line, the mark moves down a line, so a part whose lines draw the same
 * as the lines after it is marked on the last such place.
 * Holds while the receipt sends no native `qr()` and the preview drops no picture
 * (`omittedGraphics`), so picture n is the preview's nth image.
 */
export function previewMarks(
  preview: PrintJobPreview,
  drawn: Pick<ReturnType<typeof drawReceipt>, "rules" | "parts">,
): Marks {
  const { blocks } = preview;
  const imageBlocks = blocks.flatMap((block, index) => (block.kind === "image" ? [index] : []));
  const rules = new Set(drawn.rules.map((picture) => imageBlocks[picture]!));
  const same = (a: PrintPreviewBlock | undefined, b: PrintPreviewBlock | undefined) =>
    JSON.stringify(a) === JSON.stringify(b);
  const mark = (part: keyof Marks): BlockRange | null => {
    const pictures = drawn.parts[part];
    if (pictures === undefined) return null;
    let start = imageBlocks[pictures.start]!;
    let end = imageBlocks[pictures.end - 1]! + 1;
    while (end < blocks.length && same(blocks[start], blocks[end])) {
      start++;
      end++;
    }
    while (start < end && rules.has(start)) start++;
    while (end > start && rules.has(end - 1)) end--;
    return { start, end };
  };
  return {
    headerSubtitle: mark("headerSubtitle"),
    footerMessage: mark("footerMessage"),
    phone: mark("phone"),
    email: mark("email"),
    address: mark("address"),
    logo: mark("logo"),
  };
}

/** The paper setting of each active device's resolved, switched-on receipt printer, by device name. */
async function activeReceiptSettings(tx: Transaction): Promise<EscSetting[]> {
  const active = await tx
    .select({ id: devices.id })
    .from(devices)
    .where(eq(devices.active, true))
    .orderBy(asc(devices.label), asc(devices.id));
  const resolvedBy = await resolveDevicePrinterIds(
    tx,
    active.map((device) => device.id),
    "receipt",
  );
  const resolved = active
    .map((device) => resolvedBy.get(device.id) ?? null)
    .filter((id): id is string => id !== null);
  if (resolved.length === 0) return [];
  const rows = await tx
    .select({ id: printers.id, ...receiptRollColumns })
    .from(printers)
    .where(and(isReceiptPrinter(), inArray(printers.id, resolved), eq(printers.active, true)));
  const byId = new Map(rows.map(({ id, ...setting }) => [id, setting]));
  return resolved.flatMap((id) => {
    const setting = byId.get(id);
    return setting === undefined ? [] : [setting];
  });
}

/** The widths `settings` offers, narrowest first. */
function offeredWidths(settings: EscSetting[]): PaperWidth[] {
  return printPaperWidth.enumValues.filter((width) =>
    settings.some((setting) => setting.paperWidth === width),
  );
}

/**
 * The setting to draw at: the asked-for width when a receipt printer has it, else the width most
 * devices print on, a tie going to the device first by name. A width's resolution is that of the
 * device first by name with it. `settings` holds one entry per device, ordered by name.
 */
function chooseSetting(settings: EscSetting[], asked: PaperWidth | undefined): EscSetting {
  const devicesUsing = new Map<PaperWidth, number>();
  for (const { paperWidth } of settings)
    devicesUsing.set(paperWidth, (devicesUsing.get(paperWidth) ?? 0) + 1);
  let width = asked;
  if (width === undefined || !devicesUsing.has(width)) {
    width = undefined;
    // A map iterates in insertion order, the order of the first device with each width.
    for (const [each, count] of devicesUsing)
      if (width === undefined || count > devicesUsing.get(width)!) width = each;
  }
  return settings.find((setting) => setting.paperWidth === width) ?? DEFAULT_PRINTER;
}

async function draftBody(c: Context): Promise<Record<string, unknown>> {
  const invalid = () => new AppError("management.request_invalid", { field: "body" });
  const reader = c.req.raw.body?.getReader();
  if (!reader) throw invalid();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      // Enforce the bound on bytes received, including requests without Content-Length.
      if (size > 32768) {
        await reader.cancel();
        throw invalid();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch {
    throw invalid();
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw invalid();
  const result = body as Record<string, unknown>;
  if (
    !Object.hasOwn(result, "departmentId") ||
    !Object.hasOwn(result, "receipt") ||
    !Object.hasOwn(result, "policy")
  )
    throw invalid();
  if (
    Object.keys(result).some(
      (key) =>
        !["departmentId", "receipt", "policy", "language", "paperWidth", "passive"].includes(key),
    )
  )
    throw invalid();
  if (result.passive !== undefined && typeof result.passive !== "boolean")
    throw new AppError("management.request_invalid", { field: "passive" });
  return result;
}

interface ReceiptPreviewSnapshot {
  receipt: ReceiptConfig;
  printer: EscSetting;
  available: EscSetting[];
  locale: string;
  receiptHeader?: { tradingName: string | null; printTradingName: boolean };
  issuer: { venueName: string; nif: string };
  address: string[];
  savedLogo: MonoRaster | null;
  venueLogo: MonoRaster | null;
}
async function renderDraftPreview(
  deps: { db: Database; cfg: TradingContext },
  sample: ReturnType<typeof sampleSale>,
  logoCache: LogoCache,
  snapshot: ReceiptPreviewSnapshot,
): Promise<ReceiptPreviewResponse> {
  const {
    receipt,
    printer,
    available,
    locale,
    receiptHeader,
    issuer,
    address,
    savedLogo,
    venueLogo,
  } = snapshot;
  const filename = receipt.logo;
  const current =
    filename === undefined || savedLogo !== null
      ? null
      : await readCurrentImageMetadata(deps.db, filename);
  const logo =
    filename === undefined
      ? venueLogo
      : (savedLogo ??
        (current === null
          ? null
          : await drawLibraryLogo(deps.db, logoCache, filename, current, printer.paperWidth)));
  const drawn = drawReceipt({
    result: sample,
    receipt,
    printer,
    invoiceLocale: locale,
    receiptHeader,
    issuer,
    venueAddress: address,
    logo,
    simulated: deps.cfg.practiceMode,
  });
  const preview = previewPrintJob(drawn.bytes, {
    widthDots: textGrid(printer.paperWidth, printer.resolution).widthDots,
  });
  return {
    preview,
    paperWidth: printer.paperWidth,
    paperWidths: offeredWidths(available),
    marks: previewMarks(preview, drawn),
    venueLogo: filename === undefined && venueLogo !== null,
  };
}

export function mountReceiptPreviewApi(
  app: Hono,
  deps: {
    db: Database;
    cfg: TradingContext;
    receiptQrText?: ReceiptQrText;
    validateOperationDescription?: (description: string) => void;
  },
  log: Logger,
): void {
  const logoCache = createLogoCache();
  app.get("/management-api/receipt-preview/paper-widths", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const paperWidths = await withTransaction(deps.db, async (tx) => {
        await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: "venue.configure",
        });
        return offeredWidths(await activeReceiptSettings(tx));
      });
      return c.json({ paperWidths });
    }),
  );
  app.post("/management-api/receipt-preview", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      await withTransaction(deps.db, (tx) =>
        authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: "venue.configure",
          touch: false,
        }),
      );
      const body = await draftBody(c);
      if (typeof body.departmentId !== "string")
        throw new AppError("management.request_invalid", { field: "departmentId" });
      const id = requireUuidParam(body.departmentId, "departmentId");
      const askedWidth =
        body.paperWidth === undefined
          ? undefined
          : requireEnum(body.paperWidth, "paperWidth", printPaperWidth.enumValues);
      const snapshot = await withTransaction(deps.db, async (tx) => {
        const checked = await checkedDepartmentReceiptWrite(
          tx,
          id,
          sessionId,
          { receipt: body.receipt, policy: body.policy },
          deps.validateOperationDescription,
          { touch: body.passive !== true, allowEmptyDescription: true },
        );
        const languages = await departmentReceiptLanguages(tx);
        const locale =
          body.language === undefined
            ? languages.receiptLanguage
            : requireEnum(body.language, "language", languages.languages);
        const [department] = await tx
          .select({ tradingName: departments.tradingName })
          .from(departments)
          .where(eq(departments.id, id));
        const receipt = resolveReceiptTrim(
          checked.input.receipt,
          {},
          locale,
          languages.receiptLanguage,
        );
        const available = await activeReceiptSettings(tx);
        const printer =
          askedWidth === undefined
            ? chooseSetting(available, undefined)
            : (available.find((setting) => setting.paperWidth === askedWidth) ?? {
                ...DEFAULT_PRINTER,
                paperWidth: askedWidth,
              });
        const taxpayer = (await readTaxpayer(tx))!;
        let savedLogo: MonoRaster | null = null;
        let venueLogo: MonoRaster | null = null;
        const diagnostic = (event: { operation: string; code: string; departmentId?: string }) =>
          console.warn("receipt.optional_read_failed", event);
        if (receipt.logo === undefined) {
          const stored = await VENUE_SERVICE.readPrintedDepartmentReceipt(
            tx,
            { ...checked.scope, receiptDiagnostic: diagnostic },
            id,
            printer.paperWidth,
          );
          if (
            venueLogoMayPrint({
              receipt: checked.input.receipt,
              logo: null,
              ...(stored.unreadable ? { unreadable: true } : {}),
            })
          ) {
            venueLogo = (await readVenueLogo(tx, printer.paperWidth, diagnostic))?.picture ?? null;
          }
        } else {
          const stored = await VENUE_SERVICE.readDepartmentReceipt(tx, checked.scope, id);
          if (stored.logo === receipt.logo) {
            savedLogo = (
              await VENUE_SERVICE.readPrintedDepartmentReceipt(
                tx,
                { ...checked.scope, receiptDiagnostic: diagnostic },
                id,
                printer.paperWidth,
              )
            ).logo;
          }
        }
        return {
          receipt,
          printer,
          available,
          locale,
          receiptHeader: {
            tradingName: department!.tradingName,
            printTradingName: checked.input.policy.printTradingName,
          },
          issuer: { venueName: taxpayer.legalName, nif: taxpayer.taxId },
          address: await readReceiptAddress(
            tx,
            { printAddress: checked.input.receipt.printAddress === true },
            getCountryPack(taxpayer.country),
          ),
          savedLogo,
          venueLogo,
        };
      });
      return c.json(
        await renderDraftPreview(
          deps,
          sampleSale(deps.receiptQrText, snapshot.locale),
          logoCache,
          snapshot,
        ),
      );
    }),
  );
}
