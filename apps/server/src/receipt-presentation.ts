import { getCountryPack } from "@waitron/country-packs";
import { readTaxpayer, tenders, tableExists, type Taxpayer, type Transaction } from "@waitron/db";
import { sql } from "drizzle-orm";
import { payments } from "@waitron/payments";
import { readReceiptLanguage } from "@waitron/menu";
import { resolveReceiptTrim, type ReceiptPresentation } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import {
  readSaleLetterhead,
  type SaleLetterhead,
  type SaleLetterheadRow,
} from "./sale-letterhead.js";
import { readVenueAddressAndLine } from "./venue-address.js";
import { readPresentations } from "@waitron/media";
import { readVenueLogoName } from "./receipt-venue-logo.js";
import { originalsOf } from "./sale-originals.js";

export async function readSimulatedCardPayment(
  tx: Transaction,
  saleId: string,
  practiceMode: boolean,
): Promise<boolean> {
  if (!practiceMode) return false;
  if (!(await tableExists(tx, "payments"))) return false;
  const charge = await tx.execute(sql`
    ${originalsOf(saleId)}
    select distinct p.provider from ${payments} p join originals o on p.sale_id = o.id
    where p.state in ('captured', 'refunded', 'partially_refunded')
      and not exists (select 1 from ${tenders} t join originals o on t.sale_id = o.id where t.method <> 'card')
  `);
  return charge.rows.length === 1 && charge.rows[0]!.provider === "simulator";
}

/** `sale` is the sale's id, or its row when the caller has read it already; `taxpayer` is read here
 *  unless the caller passes the row it has read (`null`: none saved). */
export async function readReceiptPresentation(
  tx: Transaction,
  sale: string | (SaleLetterheadRow & { id: string }),
  printedLanguage: string,
  practiceMode: boolean,
  taxpayer?: Pick<Taxpayer, "country"> | null,
): Promise<
  ReceiptPresentation & {
    simulatedCardPayment: boolean;
    receiptHeader?: SaleLetterhead & { departmentId: string };
    venueAddressLine: string;
  }
> {
  const saleId = typeof sale === "string" ? sale : sale.id;
  const header = await readSaleLetterhead(tx, sale);
  const current = await readReceiptLanguage(tx);
  const diagnostic = (event: { operation: string; code: string; departmentId?: string }) =>
    console.warn("receipt.optional_read_failed", event);
  const department =
    header?.departmentId == null
      ? null
      : await VENUE_SERVICE.readPrintedDepartmentReceipt(
          tx,
          {
            receiptLanguages: [...new Set([printedLanguage, current.locale])],
            receiptDiagnostic: diagnostic,
          },
          header.departmentId,
          "80mm",
        );
  let address = { venueAddress: [] as string[], venueAddressLine: "" };
  try {
    const country = (taxpayer === undefined ? await readTaxpayer(tx) : taxpayer)?.country;
    address = await readVenueAddressAndLine(tx, getCountryPack(country ?? ""));
  } catch {
    diagnostic({ operation: "readVenueAddress", code: "receipt.read_failed" });
  }
  const receiptTrim = resolveReceiptTrim(
    department?.receipt ?? null,
    await readVenueLogoName(tx, department, diagnostic),
    printedLanguage,
    current.locale,
  );
  if (receiptTrim.logo) {
    try {
      const image = (await readPresentations(tx, [receiptTrim.logo]))[receiptTrim.logo];
      if (image) receiptTrim.logoUrl = image.display;
    } catch {
      diagnostic({ operation: "readReceiptLogoPresentation", code: "receipt.read_failed" });
    }
  }
  return {
    simulatedCardPayment: await readSimulatedCardPayment(tx, saleId, practiceMode),
    receiptHeader:
      header?.departmentId == null ? undefined : { ...header, departmentId: header.departmentId },
    receiptTrim,
    ...address,
    receiptSettings: { printAddress: department?.receipt.printAddress === true },
  };
}
