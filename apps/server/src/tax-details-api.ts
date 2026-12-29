import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { KeyRing } from "@waitron/credentials";
import {
  readTaxpayer,
  withTransaction,
  type Database,
  type DeploymentEnvironment,
  type Transaction,
} from "@waitron/db";
import type { FiscalContribution } from "@waitron/fiscal";
import { authorizeManager, requireFreshManagementSignIn } from "@waitron/identity";
import { renameTaxpayer, setPreparationTaxId } from "@waitron/provisioning";
import { AppError } from "@waitron/shared";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import {
  checkedTaxId,
  legalNameRefusal,
  refuseBusyOrSpare,
  type TaxIdChangeAccess,
} from "./tax-details-checks.js";
import { normalizeVenueText, readVenueDetails } from "./venue-details.js";
import "./errors.js";

export interface TaxDetailsApiDeps {
  db: Database;
  ring: KeyRing;
  fiscal: Pick<FiscalContribution, "certificate" | "venueFields" | "changePreparationTaxId">;
  nodeId: string;
  environment: DeploymentEnvironment;
  /** Whether this box files, or may use a certificate though its sales are never sent. */
  mayUseCertificate(): boolean;
  taxIdChange?: TaxIdChangeAccess;
  now(): Date;
}

function nameAndTaxId(body: unknown): { legalName: string; taxId: string } {
  const invalid = (field: string) => new AppError("fiscal.certificate_request_invalid", { field });
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw invalid("body");
  const { legalName, taxId } = body as Record<string, unknown>;
  if (typeof legalName !== "string") throw invalid("legalName");
  if (typeof taxId !== "string") throw invalid("taxId");
  return { legalName: normalizeVenueText(legalName), taxId: normalizeVenueText(taxId) };
}

function checkLegalName(fiscal: TaxDetailsApiDeps["fiscal"], legalName: string): void {
  const reason = legalName === "" ? "required" : legalNameRefusal(fiscal, legalName);
  if (reason !== undefined)
    throw new AppError("venue.detail_invalid", { field: "legalName", reason });
}

export function mountTaxDetailsApi(app: Hono, deps: TaxDetailsApiDeps, log: Logger): void {
  const run = createErrorBoundary(
    {
      "management_session.required": 401,
      "management_session.expired": 401,
      "person.suspended": 403,
      "authorization.not_permitted": 403,
      "fiscal.certificate_changed": 409,
      "fiscal.certificate_not_used": 409,
      "fiscal.certificate_not_validated": 409,
      "fiscal.certificate_request_invalid": 400,
      "credentials.missing": 409,
      "sif.identity_change_waiting": 409,
      "venue.detail_changed": 409,
      "venue.detail_invalid": 400,
      "venue.not_found": 409,
    },
    "tax_details.failed",
  );
  const limit = bodyLimit({
    maxSize: 200_000,
    onError: (c) => c.json({ error: { code: "fiscal.certificate_too_large", params: {} } }, 413),
  });
  app.put("/management-api/venue-details/tax-details", limit, (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const body = await readJsonBody<{ expected?: unknown; certificate?: unknown }>(c);
      const typed = nameAndTaxId(body);
      const shown = nameAndTaxId(body.expected);
      const { certificate } = body;
      const { taxIdChange } = deps;
      const { changePreparationTaxId } = deps.fiscal;
      const prepareSave = deps.fiscal.certificate?.prepareSave;
      // Asked before the file is opened and again in the write: either answer may have changed.
      const admit = async (tx: Transaction) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId,
          permission: "venue.configure",
        });
        if (certificate !== undefined) {
          await authorizeManager(tx, { managementSessionId, permission: "system.manage" });
          if (prepareSave === undefined || !deps.mayUseCertificate())
            throw new AppError("fiscal.certificate_not_used", {});
        }
        await requireFreshManagementSignIn(tx, managementSessionId);
        const saved = await readTaxpayer(tx);
        if (saved === null) throw new AppError("venue.not_found", {});
        for (const field of ["legalName", "taxId"] as const)
          if (normalizeVenueText(saved[field]) !== shown[field])
            throw new AppError("venue.detail_changed", { field });
        return { personId: authorizedBy, saved };
      };

      const { personId, saved } = await withTransaction(deps.db, admit);
      const { legalName } = typed;
      checkLegalName(deps.fiscal, legalName);
      // The saved tax ID typed again stands, also where no country rule knows it.
      const taxId =
        typed.taxId === shown.taxId ? saved.taxId : checkedTaxId(typed.taxId, saved.country);
      const newName = legalName !== shown.legalName;
      const newTaxId = taxId !== saved.taxId;
      if (!newName && !newTaxId && certificate === undefined)
        throw new AppError("venue.detail_invalid", { field: "legalName", reason: "unchanged" });

      if (newTaxId && !(taxIdChange && changePreparationTaxId))
        throw new AppError("sif.identity_change_waiting", { reason: "live" });

      const prepared =
        certificate === undefined && !newTaxId
          ? undefined
          : await prepareSave?.(
              { db: deps.db, ring: deps.ring, nodeId: deps.nodeId, clock: deps.now, log },
              { personId, legalName, taxId },
              certificate,
            );
      // Whatever does not hold here throws: a returned refusal would keep half of the change.
      const write = async (tx: Transaction) => {
        const { personId, saved } = await admit(tx);
        await prepared?.write(tx, personId);
        if (newName) {
          const change = { expected: saved.legalName, legalName, personId };
          if (!(await renameTaxpayer(tx, change)).renamed)
            throw new AppError("venue.detail_changed", { field: "legalName" });
        }
        if (newTaxId) await setPreparationTaxId(tx, taxId, personId);
      };
      if (newTaxId)
        await changePreparationTaxId!(deps.db, {
          nodeId: taxIdChange!.nodeId,
          operatorId: personId,
          taxId,
          expected: saved.taxId,
          readClock: taxIdChange!.readClock,
          check: async (tx) => {
            await admit(tx);
            await refuseBusyOrSpare(taxIdChange!, tx);
          },
          setTaxId: write,
        });
      else await withTransaction(deps.db, write);
      prepared?.committed();
      return c.json({
        model: await withTransaction(deps.db, (tx) => readVenueDetails(tx, deps.now())),
      });
    }),
  );

  const check = deps.fiscal.certificate?.check;
  if (check === undefined) return;
  app.post("/management-api/fiscal-certificate/check", limit, (c) =>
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
              if (!deps.mayUseCertificate()) throw new AppError("fiscal.certificate_not_used", {});
              await requireFreshManagementSignIn(tx, managementSessionId);
              const { legalName } = typed;
              checkLegalName(deps.fiscal, legalName);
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
