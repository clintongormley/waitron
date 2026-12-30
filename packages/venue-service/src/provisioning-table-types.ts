import { starterName, type StarterStaffLanguage } from "@waitron/country-packs";
import { tableTypes, type Transaction } from "@waitron/db";
import { STARTER_TABLE_NAMES } from "./starter-content.js";

export async function seedTableTypes(
  tx: Transaction,
  departmentId: string,
  language: StarterStaffLanguage,
  capacities: readonly number[] = [2, 4, 6],
) {
  const pattern = starterName(STARTER_TABLE_NAMES, "Table for N", language);
  return tx
    .insert(tableTypes)
    .values(
      capacities.map((seats) => ({
        departmentId,
        name: pattern.replace("N", String(seats)),
        seats,
        lostPerSide: seats <= 2 ? 0 : 1,
      })),
    )
    .returning({ id: tableTypes.id, seats: tableTypes.seats });
}
