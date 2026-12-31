import { partyTablesName } from "./party-name.js";

export function bookingTableNames(tables: readonly { name: string }[]): string | null {
  return tables.length === 0 ? null : partyTablesName(tables.map((table) => table.name));
}
