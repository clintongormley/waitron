import { readVenueClock, type Transaction } from "@waitron/db";
import { businessDayAt } from "@waitron/shared";
import { tipMembers, tipRules } from "./schema/tip-sharing.js";

export const WORKFORCE_CONFIGURATION_TRANSFER = {
  kind: "tables",
  tables: [
    {
      name: "tip_rules",
      onlyWhere:
        "(department_id, starts_on) in (select department_id, max(starts_on) from tip_rules group by department_id)",
    },
    { name: "tip_members", onlyWhere: "ends_before is null" },
    { name: "employments" },
    { name: "availability" },
    { name: "pay_period_settings" },
    { name: "shift_templates" },
  ],
  async afterImport(tx: Transaction, now: Date) {
    const from = businessDayAt(await readVenueClock(tx), now);
    await tx.update(tipRules).set({ from });
    await tx.update(tipMembers).set({ from });
  },
} as const;
