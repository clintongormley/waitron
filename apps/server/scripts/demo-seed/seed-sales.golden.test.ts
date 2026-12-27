// The host's offset is stamped on each sale and hashed into each record, so the zone is pinned
// before the seed runs.
process.env.TZ = "Europe/Madrid";

/**
 * Compare Spanish invoices, lines, records and submissions exactly with the captured copy.
 * Derive tenders from each captured invoice's payment, checking the generated link against
 * its bill, method and amount. Stop on a mismatch. Never re-record to make it pass.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { products } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedSales } from "./seed-sales.js";
import type { SeedSalesProduct } from "./seed-sales.js";
import { createDemoVenueProvisioner } from "./testing/provision-venue.js";

const FIXTURE = fileURLToPath(
  new URL("./testing/spanish-practice-sales.golden.json", import.meta.url),
);

const SALES_COLUMNS = [
  "source",
  "device_id",
  "invoice_number",
  "issued_at",
  "issued_offset_minutes",
  "total",
  "vat_breakdown",
  "locale",
  "invoice_locales",
  "fiscal_backend",
  "fiscal_state",
  "corrects_sale_id",
  "counterparty_tax_id",
  "counterparty_legal_name",
  "counterparty_country_code",
  "authorized_by",
  "operator_id",
  "counterparty_address",
  "taxpayer_domicile",
];

const SALE_LINES_COLUMNS = [
  "line_no",
  "name",
  "descriptions",
  "variant_name",
  "variant_descriptions",
  "variant_kitchen_name",
  "kitchen_name",
  "option_snapshots",
  "unit_name",
  "unit_precision",
  "quantity",
  "price_quantity",
  "unit_price",
  "vat_rate",
  "line_total",
  "category",
  "parent_line_id",
  "product_id",
  "parent_product_id",
  "menu_id",
  "menu_version_id",
  "line_gross",
  "classification",
  "corrects_line_id",
  "list_gross",
];

const TENDERS_COLUMNS = ["method", "amount", "cash_tendered", "tip_amount", "settled_at"];

const RECORD_COLUMNS = [
  "source",
  "device_id",
  "secuencia",
  "tipo_registro",
  "id_emisor_factura",
  "num_serie_factura",
  "fecha_expedicion_factura",
  "nombre_razon_emisor",
  "tipo_factura",
  "tipo_rectificativa",
  "facturas_rectificadas",
  "facturas_sustituidas",
  "importe_rectificacion",
  "destinatarios",
  "descripcion_operacion",
  "desglose",
  "cuota_total",
  "importe_total",
  "primer_registro",
  "anterior_id_emisor_factura",
  "anterior_num_serie_factura",
  "anterior_fecha_expedicion_factura",
  "anterior_huella",
  "sistema_informatico",
  "fecha_hora_huso_gen_registro",
  "offset_minutos",
  "tipo_huella",
  "huella",
  "entorno",
  "creado_en",
];

const SUBMISSION_COLUMNS = [
  "estado",
  "intentos",
  "proximo_intento_en",
  "incidencia",
  "csv",
  "codigo_error",
  "mensaje_error",
  "enviado_en",
  "confirmado_en",
  "reconciled_resubmit_at",
];

// One product with no customer-facing name.
const PRODUCTS: SeedSalesProduct[] = [
  {
    id: "p-general",
    name: "Solomillo",
    customerName: { es: "Solomillo de ternera", en: "Beef tenderloin" },
    unitPrice: "18.50",
  },
  {
    id: "p-reduced",
    name: "Pan",
    customerName: { es: "Pan de la casa", en: "House bread" },
    unitPrice: "2.40",
  },
  {
    id: "p-super",
    name: "Leche",
    customerName: { es: "Leche entera", en: "Whole milk" },
    unitPrice: "1.30",
  },
  {
    id: "p-zero",
    name: "Agua",
    customerName: { es: "Agua mineral", en: "Mineral water" },
    unitPrice: "1.00",
  },
  {
    id: "p-unnamed",
    name: "Croquetas",
    customerName: null,
    unitPrice: "7.25",
  },
];

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const provisionVenue = createDemoVenueProvisioner(() => suite.db, {
  nifBase: 81_000_000,
  nifFormat: "calculated",
  invoiceLocale: "es-ES",
});

function columns(alias: string, names: readonly string[]): SQL {
  return sql.join(
    names.map((name) => sql`${sql.identifier(alias)}.${sql.identifier(name)}`),
    sql`, `,
  );
}

async function readPracticeSales() {
  const db = suite.db;
  const { rows: saleRows } = await db.execute(
    sql`select ${columns("s", SALES_COLUMNS)},
          s.working_order_id is not null as has_working_order
        from sales s order by s.invoice_number`,
  );
  const { rows: lineRows } = await db.execute(
    sql`select ${columns("l", SALE_LINES_COLUMNS)} from sale_lines l
        join sales s on s.id = l.sale_id
        order by s.invoice_number, l.line_no`,
  );
  const { rows: tenderRows } = await db.execute(
    sql`select ${columns("t", TENDERS_COLUMNS)}, s.invoice_number,
          p.id is not null as linked
        from tenders t
        join sales s on s.id = t.sale_id
        left join bill_payments p on p.id = t.bill_payment_id
          and p.working_order_id = s.working_order_id and p.method = t.method and p.applied = t.amount
        order by s.invoice_number, t.method`,
  );
  const { rows: recordRows } = await db.execute(
    sql`select ${columns("r", RECORD_COLUMNS)} from verifactu_records r
        order by r.secuencia`,
  );
  const { rows: submissionRows } = await db.execute(
    sql`select ${columns("e", SUBMISSION_COLUMNS)} from verifactu_submissions e
        join verifactu_records r on r.id = e.registro_id
        order by r.secuencia`,
  );
  return {
    sales: saleRows,
    sale_lines: lineRows,
    tenders: tenderRows,
    verifactu_records: recordRows,
    verifactu_submissions: submissionRows,
  };
}

describe("seedSales on a Spanish venue", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("records the same practice sales, row for row, as the captured copy", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-01T09:30:00.000Z") });
    const venue = await provisionVenue();
    await suite.db
      .insert(products)
      .values(PRODUCTS.map(({ id, name }) => ({ id, name, unitPrice: 100 })));
    await seedSales(suite.db, {
      venue: {
        nodeId: venue.nodeId,
        seriesId: venue.seriesId,
        operationDescription: venue.operationDescription,
      },
      invoiceLocale: "es-ES",
      days: 3,
      products: PRODUCTS,
    });
    vi.useRealTimers();

    const actual = await readPracticeSales();
    if (process.env["WAITRON_WRITE_GOLDEN"] === "1") {
      writeFileSync(FIXTURE, `${JSON.stringify(actual, null, 2)}\n`);
    }
    const golden = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
      sales: { invoice_number: string }[];
      tenders: { method: string; amount: number; bill_payment_id: null }[];
    };
    const tenders = golden.tenders.flatMap(({ bill_payment_id, ...row }, index) => {
      expect(bill_payment_id).toBeNull();
      const tender = (method: string, amount: number) => ({
        ...row,
        invoice_number: golden.sales[index]!.invoice_number,
        linked: 1,
        method,
        amount,
        cash_tendered: method === "cash" ? amount : null,
      });
      if (index === golden.tenders.length - 1) {
        const cash = Math.floor(row.amount / 2);
        return [tender("card", row.amount - cash), tender("cash", cash)];
      }
      if (index === golden.tenders.length - 2) return [tender("card", row.amount)];
      return [tender(row.method, row.amount)];
    });

    expect(actual.verifactu_records.length).toBeGreaterThan(0);
    expect(actual).toEqual({ ...golden, tenders });
  });
});
