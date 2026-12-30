import type { Database } from "@waitron/db";
import { checkChain } from "@waitron/verifactu";
import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { decodeRegistroRow, fromRegistroRow } from "../src/registro-row.js";

export function expectRepeatedSales(db: Database, count: number): void {
  const records = db
    .all<Record<string, unknown>>(sql`select * from verifactu_records order by secuencia`)
    .map((row) => fromRegistroRow(decodeRegistroRow(row)));
  expect(records).toHaveLength(count);
  expect(checkChain(records)).toEqual({ scope: "complete", issues: [] });
  for (const [index, record] of records.entries()) {
    expect(record).toEqual({
      ...records[0],
      IDFactura: { ...records[0]!.IDFactura, NumSerieFactura: `A/${index + 1}` },
      FechaHoraHusoGenRegistro: record.FechaHoraHusoGenRegistro,
      Encadenamiento: record.Encadenamiento,
      Huella: record.Huella,
    });
  }
}
