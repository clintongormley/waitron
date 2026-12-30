import { readSettings, withTransaction, type Transaction } from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import type { ModuleRoutes } from "@waitron/module";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { setBreakRule, WORKFORCE_SETTINGS } from "./pay-periods.js";
import "./errors.js";

const profiles = "/management-api/rule-profiles";
const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "rule_profile.changed": 409,
  },
  "contracts.failed",
);

export const WORKFORCE_ROUTES: ModuleRoutes = {
  mount(app, ctx, log) {
    const manage = <T>(
      managementSessionId: string,
      action: (tx: Transaction, personId: string) => Promise<T>,
    ) =>
      withTransaction(ctx.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId,
          permission: "schedule.manage",
        });
        return action(tx, authorizedBy);
      });

    app.put(profiles + "/venue-rules", (c) =>
      run(c, log, async () => {
        const session = requireManagementSession(c);
        const body = await readJsonBody<Record<string, unknown>>(c);
        return c.json(
          await manage(session, async (tx, personId) => {
            const { doc, revision } = await readSettings(tx, WORKFORCE_SETTINGS);
            if (body.revision !== revision) throw new AppError("rule_profile.changed", {});
            const parsed = WORKFORCE_SETTINGS.parse({ ...doc, break: body.break });
            if (!parsed.ok || parsed.doc.break === null)
              throw new AppError("work_rules.invalid", { field: "break" });
            await setBreakRule(tx, parsed.doc.break, personId);
            return { revision: revision + 1 };
          }),
        );
      }),
    );
  },
};
