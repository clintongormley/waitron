import { departments, type Database, type Transaction } from "@waitron/db";
import { eq } from "drizzle-orm";
import { usualStay } from "../stay.js";

export async function bookingSlot(
  db: Database | Transaction,
  bookingDate: string,
  bookingTime: string,
) {
  const [existing] = await db
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.isDefault, true));
  const department =
    existing ??
    (
      await db
        .insert(departments)
        .values({
          id: "booking-department",
          name: "Dining",
          tradingName: "Dining",
          isDefault: true,
        })
        .returning({ id: departments.id })
    )[0]!;
  return {
    departmentId: department.id,
    bookingDate,
    bookingTime,
    businessDay: bookingDate,
    ...usualStay(new Date(`${bookingDate}T${bookingTime}Z`)),
  };
}
