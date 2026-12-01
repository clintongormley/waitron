import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { FiledFigures, FiledVersionFigures, VatBreakdownLine } from "@waitron/fiscal";
import { decimal, decimalToBasisPoints, decimalToCents } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import { decodeRegistroRow } from "./registro-row.js";
import type { RegistroRow } from "./registro-row.js";

type Version = Pick<
  RegistroRow,
  "id" | "sale_id" | "desglose" | "cuota_total" | "importe_total"
> & {
  corrects_registro_id: string | null;
  estado: string | null;
};

/** Each id binds one value, so a run stays under the engine's bound-value ceiling. */
const IDS_PER_QUERY = 1000;

const ANSWERED = new Set(["aceptado", "aceptado_con_errores"]);

/** The keys `toDetalleDesglose` (./detalle-desglose.ts) writes, and no other. */
const DETAIL_KEYS = new Set([
  "ClaveRegimen",
  "CalificacionOperacion",
  "BaseImponibleOimporteNoSujeto",
  "TipoImpositivo",
  "CuotaRepercutida",
]);

/**
 * Each sale's newest alta version (the one no other alta of it fixes, as admission judges) and the
 * newest version of that line of fixes whose submission was accepted, with or without errors.
 */
export async function filedFiguresFor(
  tx: Transaction,
  saleIds: readonly SaleId[],
): Promise<ReadonlyMap<SaleId, FiledFigures>> {
  const answer = new Map<SaleId, FiledFigures>();
  for (const [saleId, versions] of await versionsOf(tx, saleIds)) {
    answer.set(saleId as SaleId, figuresOf(versions));
  }
  return answer;
}

/**
 * The figures the sale's newest alta version files, whatever AEAT has answered of it and of the
 * versions before it; undefined unless the sale has exactly one newest alta whose figures are a
 * split this backend files.
 */
export async function newestFiguresFor(
  tx: Transaction,
  saleId: SaleId,
): Promise<FiledVersionFigures | undefined> {
  const newest = newestOf((await versionsOf(tx, [saleId])).get(saleId) ?? []);
  return newest === undefined ? undefined : versionFigures(newest);
}

async function versionsOf(
  tx: Transaction,
  saleIds: readonly SaleId[],
): Promise<Map<string, Version[]>> {
  // A sale named in two runs would bring its versions twice, which reads as two newest versions.
  const distinct = [...new Set(saleIds)];
  const bySale = new Map<string, Version[]>();
  for (let start = 0; start < distinct.length; start += IDS_PER_QUERY) {
    const { rows } = await tx.execute<Record<string, unknown>>(sql`
      select r.id, r.sale_id, r.corrects_registro_id, r.desglose, r.cuota_total, r.importe_total,
        e.estado
      from verifactu_records as r indexed by verifactu_records_sale_idx
      left join verifactu_submissions as e on e.registro_id = r.id
      where r.sale_id in (${sql.join(
        distinct.slice(start, start + IDS_PER_QUERY).map((id) => sql`${id}`),
        sql`, `,
      )}) and r.tipo_registro = 'alta'
    `);
    for (const raw of rows) {
      const version = decodeRegistroRow(raw) as unknown as Version;
      bySale.set(version.sale_id, [...(bySale.get(version.sale_id) ?? []), version]);
    }
  }
  return bySale;
}

/** The one version no other fixes, or undefined when there is not exactly one. */
function newestOf(versions: readonly Version[]): Version | undefined {
  const fixed = new Set(versions.map((version) => version.corrects_registro_id));
  const latest = versions.filter((version) => !fixed.has(version.id));
  return latest.length === 1 ? latest[0] : undefined;
}

function figuresOf(versions: readonly Version[]): FiledFigures {
  const latest = newestOf(versions);
  if (latest === undefined) return { readable: false };
  const byId = new Map(versions.map((version) => [version.id, version]));
  let answered: Version | undefined = latest;
  while (answered !== undefined && !ANSWERED.has(answered.estado ?? "")) {
    answered = byId.get(answered.corrects_registro_id ?? "");
  }
  const newest = versionFigures(latest);
  const newestAnswered = answered === undefined ? null : versionFigures(answered);
  if (newest === undefined || newestAnswered === undefined) return { readable: false };
  return { readable: true, newest, newestAnswered };
}

/** The version's figures, or undefined when they are not the shape this backend files. */
function versionFigures(version: Version): FiledVersionFigures | undefined {
  const details = version.desglose as unknown as Record<string, unknown>[];
  const vatBreakdown: VatBreakdownLine[] = [];
  const rates = new Set<number>();
  let gross = 0;
  let vat = 0;
  for (const detail of details) {
    if (
      Object.keys(detail).some((key) => !DETAIL_KEYS.has(key)) ||
      detail["ClaveRegimen"] !== "01" ||
      detail["CalificacionOperacion"] !== "S1" ||
      typeof detail["TipoImpositivo"] !== "string" ||
      typeof detail["CuotaRepercutida"] !== "string"
    ) {
      return undefined;
    }
    const line = {
      rate: decimal(detail["TipoImpositivo"] as string),
      base: decimal(detail["BaseImponibleOimporteNoSujeto"] as string),
      tax: decimal(detail["CuotaRepercutida"] as string),
    };
    const rate = decimalToBasisPoints(line.rate);
    if (rates.has(rate)) return undefined;
    rates.add(rate);
    gross += decimalToCents(line.base) + decimalToCents(line.tax);
    vat += decimalToCents(line.tax);
    vatBreakdown.push(line);
  }
  const total = decimal(version.importe_total!);
  if (gross !== decimalToCents(total) || vat !== decimalToCents(decimal(version.cuota_total!))) {
    return undefined;
  }
  return { total, vatBreakdown };
}
