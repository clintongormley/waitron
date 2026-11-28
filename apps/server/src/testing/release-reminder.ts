import { eq } from "drizzle-orm";
import { kitchenCourses, type Transaction } from "@waitron/db";

export async function setCourseWarningMinutes(
  tx: Transaction,
  minutes: number | null,
): Promise<void> {
  await tx
    .update(kitchenCourses)
    .set({ warnMinutes: minutes })
    .where(eq(kitchenCourses.active, true));
}
