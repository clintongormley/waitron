import { readSettings, withTransaction, type Transaction } from "@waitron/db";
import { authorizeManager, holds, withManagementRead } from "@waitron/identity";
import type { ModuleRoutes } from "@waitron/module";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import {
  addPersonLimit,
  readContracts,
  readPersonContracts,
  savePersonContracts,
} from "./contracts.js";
import { setBreakRule, WORKFORCE_SETTINGS } from "./pay-periods.js";
import {
  createRuleProfile,
  deleteRuleProfile,
  readRuleProfiles,
  saveRuleProfile,
} from "./rule-profiles.js";
import "./errors.js";

const profiles = "/management-api/rule-profiles";
const profilePath = "/management-api/rule-profiles/:id";
const contracts = "/management-api/contracts";
const contractPath = "/management-api/contracts/:personId";
const limitsPath = "/management-api/contracts/:personId/limits";
const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "person.not_found": 404,
    "contract.changed": 409,
    "contract.overlaps": 409,
    "contract.pay_change": 409,
    "contract.started": 409,
    "contract.start_closed": 409,
    "rule_profile.changed": 409,
    "rule_profile.in_use": 409,
    "rule_profile.name_taken": 409,
    "rule_profile.not_found": 404,
  },
  "contracts.failed",
);

export const WORKFORCE_ROUTES: ModuleRoutes = {
  mount(app, ctx, log) {
    const manageIn =
      (transact: typeof withManagementRead) =>
      <T>(
        managementSessionId: string,
        action: (tx: Transaction, personId: string, canManagePay: boolean) => Promise<T>,
      ): Promise<T> =>
        transact(ctx.db, async (tx) => {
          const { authorizedBy, authority } = await authorizeManager(tx, {
            managementSessionId,
            permission: "schedule.manage",
          });
          return action(tx, authorizedBy, holds(authority, "staff_pay.manage"));
        });
    const manage = manageIn(withTransaction);
    const read = manageIn(withManagementRead);

    app.get(contracts, (c) =>
      run(c, log, async () =>
        c.json(
          await read(requireManagementSession(c), (tx, _, canManagePay) =>
            readContracts(tx, canManagePay),
          ),
        ),
      ),
    );
    app.get(contractPath, (c) =>
      run(c, log, async () =>
        c.json(
          await read(requireManagementSession(c), (tx, _, canManagePay) =>
            readPersonContracts(tx, c.req.param("personId"), canManagePay),
          ),
        ),
      ),
    );
    app.put(contractPath, (c) =>
      run(c, log, async () => {
        const session = requireManagementSession(c);
        const body = await readJsonBody<Record<string, unknown>>(c);
        return c.json(
          await manage(session, (tx, managerId, canManagePay) =>
            savePersonContracts(tx, managerId, c.req.param("personId"), body, canManagePay),
          ),
        );
      }),
    );
    app.post(limitsPath, (c) =>
      run(c, log, async () => {
        const session = requireManagementSession(c);
        const body = await readJsonBody<Record<string, unknown>>(c);
        return c.json(
          await manage(session, (tx, managerId) =>
            addPersonLimit(tx, managerId, c.req.param("personId"), body),
          ),
        );
      }),
    );
    app.get(profiles, (c) =>
      run(c, log, async () =>
        c.json(
          await read(requireManagementSession(c), (tx, _, canManagePay) =>
            readRuleProfiles(tx, canManagePay),
          ),
        ),
      ),
    );
    app.post(profiles, (c) =>
      run(c, log, async () => {
        const session = requireManagementSession(c);
        const body = await readJsonBody<Record<string, unknown>>(c);
        return c.json(
          await manage(session, (tx, personId) => createRuleProfile(tx, personId, body)),
        );
      }),
    );
    app.put(profiles + "/venue-rules", (c) =>
      run(c, log, async () => {
        const session = requireManagementSession(c);
        const body = await readJsonBody<Record<string, unknown>>(c);
        return c.json(
          await manage(session, async (tx, personId, canManagePay) => {
            const hasRate = Object.hasOwn(body, "socialSecurityBasisPoints");
            if (hasRate && !canManagePay)
              throw new AppError("authorization.not_permitted", { permission: "staff_pay.manage" });
            const { doc, revision } = await readSettings(tx, WORKFORCE_SETTINGS);
            if (body.revision !== revision) throw new AppError("rule_profile.changed", {});
            const parsed = WORKFORCE_SETTINGS.parse({
              ...doc,
              ...(hasRate ? { socialSecurityBasisPoints: body.socialSecurityBasisPoints } : {}),
              ...(!hasRate || Object.hasOwn(body, "break") ? { break: body.break } : {}),
            });
            if (!parsed.ok) throw new AppError("work_rules.invalid", { field: parsed.field });
            if (body.break === null) throw new AppError("work_rules.invalid", { field: "break" });
            await setBreakRule(
              tx,
              parsed.doc.break,
              personId,
              parsed.doc.socialSecurityBasisPoints,
            );
            return { revision: revision + 1 };
          }),
        );
      }),
    );
    app.put(profilePath, (c) =>
      run(c, log, async () => {
        const session = requireManagementSession(c);
        const body = await readJsonBody<Record<string, unknown>>(c);
        return c.json(
          await manage(session, (tx, personId) =>
            saveRuleProfile(tx, personId, c.req.param("id"), body),
          ),
        );
      }),
    );
    app.delete(profilePath, (c) =>
      run(c, log, async () => {
        await manage(requireManagementSession(c), (tx) => deleteRuleProfile(tx, c.req.param("id")));
        return c.json({ ok: true });
      }),
    );
  },
};
