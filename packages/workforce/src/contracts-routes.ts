import { readSettings, withTransaction, type Transaction } from "@waitron/db";
import { authorizeManager, withManagementRead } from "@waitron/identity";
import type { ModuleRoutes } from "@waitron/module";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { readContracts, readPersonContracts, savePersonContracts } from "./contracts.js";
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
const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "person.not_found": 404,
    "contract.changed": 409,
    "contract.overlaps": 409,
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
        action: (tx: Transaction, personId: string) => Promise<T>,
      ): Promise<T> =>
        transact(ctx.db, async (tx) => {
          const { authorizedBy } = await authorizeManager(tx, {
            managementSessionId,
            permission: "schedule.manage",
          });
          return action(tx, authorizedBy);
        });
    const manage = manageIn(withTransaction);
    const read = manageIn(withManagementRead);

    app.get(contracts, (c) =>
      run(c, log, async () => c.json(await read(requireManagementSession(c), readContracts))),
    );
    app.get(contractPath, (c) =>
      run(c, log, async () =>
        c.json(
          await read(requireManagementSession(c), (tx) =>
            readPersonContracts(tx, c.req.param("personId")),
          ),
        ),
      ),
    );
    app.put(contractPath, (c) =>
      run(c, log, async () => {
        const session = requireManagementSession(c);
        const body = await readJsonBody<Record<string, unknown>>(c);
        return c.json(
          await manage(session, (tx, managerId) =>
            savePersonContracts(tx, managerId, c.req.param("personId"), body),
          ),
        );
      }),
    );
    app.get(profiles, (c) =>
      run(c, log, async () => c.json(await read(requireManagementSession(c), readRuleProfiles))),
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
