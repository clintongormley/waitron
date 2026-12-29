import { starterName, type StarterStaffLanguage } from "@waitron/country-packs";
import { tableTypes, type Transaction } from "@waitron/db";
import { STARTER_TABLE_NAMES } from "./starter-content.js";

export async function seedTableTypes(
  tx: Transaction,
  departmentId: string,
  language: StarterStaffLanguage,
) {
  const pattern = starterName(STARTER_TABLE_NAMES, "Table for N", language);
  await tx.insert(tableTypes).values(
    [2, 4, 6].map((seats) => ({
      departmentId,
      name: pattern.replace("N", String(seats)),
      seats,
      lostPerSide: seats === 2 ? 0 : 1,
    })),
  );
}
