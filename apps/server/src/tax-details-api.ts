import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { KeyRing } from "@waitron/credentials";
import { readTaxpayer, type Database, type DeploymentEnvironment } from "@waitron/db";
import type { FiscalContribution } from "@waitron/fiscal";
import { authorizeManager, requireFreshManagementSignIn } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { checkedTaxId, legalNameRefusal } from "./tax-details-checks.js";
import { normalizeVenueText } from "./venue-details.js";
import "./errors.js";

export interface TaxDetailsApiDeps {
  db: Database;
  ring: KeyRing;
  fiscal: Pick<FiscalContribution, "certificate" | "venueFields">;
  nodeId: string;
  environment: DeploymentEnvironment;
  /** Whether this box files, or may use a certificate though its sales are never sent. */
  mayUseCertificate(): boolean;
  now(): Date;
}

function nameAndTaxId(body: unknown): { legalName: string; taxId: string } {
  const invalid = (field: string) => new AppError("fiscal.certificate_request_invalid", { field });
  if (typeof body !== "object" || Array.isArray(body)) throw invalid("body");
  const { legalName, taxId } = body as Record<string, unknown>;
  if (typeof legalName !== "string") throw invalid("legalName");
  if (typeof taxId !== "string") throw invalid("taxId");
  return { legalName: normalizeVenueText(legalName), taxId: normalizeVenueText(taxId) };
}

export function mountTaxDetailsApi(app: Hono, deps: TaxDetailsApiDeps, log: Logger): void {
  const run = createErrorBoundary(
    {
      "management_session.required": 401,
      "management_session.expired": 401,
      "person.suspended": 403,
      "authorization.not_permitted": 403,
      "fiscal.certificate_not_used": 409,
      "fiscal.certificate_request_invalid": 400,
      "credentials.missing": 409,
      "sif.identity_change_waiting": 409,
      "venue.detail_invalid": 400,
      "venue.not_found": 409,
    },
    "tax_details.failed",
  );
  const check = deps.fiscal.certificate?.check;
  if (check === undefined) return;
  app.post(
    "/management-api/fiscal-certificate/check",
    bodyLimit({
      maxSize: 200_000,
      onError: (c) => c.json({ error: { code: "fiscal.certificate_too_large", params: {} } }, 413),
    }),
    (c) =>
      run(c, log, async () => {
        const { signal } = c.req.raw;
        try {
          const managementSessionId = requireManagementSession(c);
          const body = await readJsonBody<unknown>(c);
          const typed = nameAndTaxId(body);
          const answer = await check(
            {
              db: deps.db,
              ring: deps.ring,
              nodeId: deps.nodeId,
              environment: deps.environment,
              signal,
              clock: deps.now,
              authorize: async (tx) => {
                const { authorizedBy } = await authorizeManager(tx, {
                  managementSessionId,
                  permission: "system.manage",
                  touch: false,
                });
                if (!deps.mayUseCertificate())
                  throw new AppError("fiscal.certificate_not_used", {});
                await requireFreshManagementSignIn(tx, managementSessionId);
                const { legalName } = typed;
                const reason =
                  legalName === "" ? "required" : legalNameRefusal(deps.fiscal, legalName);
                if (reason !== undefined)
                  throw new AppError("venue.detail_invalid", { field: "legalName", reason });
                const saved = await readTaxpayer(tx);
                if (saved === null) throw new AppError("venue.not_found", {});
                const taxId = checkedTaxId(typed.taxId, saved.country);
                return { personId: authorizedBy, legalName, taxId };
              },
            },
            body,
            deps.now(),
          );
          return c.json(answer);
        } catch (error) {
          if (signal.aborted) return new Response(null, { status: 499 });
          throw error;
        }
      }),
  );
}
