import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { eq } from "drizzle-orm";
import type { Database, DeploymentEnvironment, Transaction } from "@waitron/db";
import type { KeyRing } from "@waitron/credentials";
import type { CertificateAccepted, FiscalCertificateSeat } from "@waitron/fiscal";
import { authorizeManager, persons, requireFreshManagementSignIn } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import "./errors.js";

/** The tax agency's answer to a failed Go live's test with the certificate `certificateRevision`. */
export interface GoLiveCertificateRefusal {
  certificateRevision: string | null | undefined;
  taxId: string;
  at: string;
  rejectionCodes: (string | null)[];
}

export interface FiscalCertificateApiDeps {
  db: Database;
  ring: KeyRing;
  seat: Pick<FiscalCertificateSeat, "read" | "readFile" | "install" | "validate">;
  nodeId: string;
  environment: DeploymentEnvironment;
  filing(): boolean;
  /** Whether this box may use a certificate though its sales are never sent. */
  practice(): boolean;
  goLiveRefusal?(): GoLiveCertificateRefusal | undefined;
  accepted?: CertificateAccepted;
  now(): Date;
}

const path = "/management-api/fiscal-certificate";

export async function nameOf(tx: Transaction, personId: string): Promise<string | null> {
  const [person] = await tx
    .select({ name: persons.displayName })
    .from(persons)
    .where(eq(persons.id, personId));
  return person?.name ?? null;
}

/** Opens no transaction of its own: the seat opens each one and calls `authorize` first inside it. */
export function mountFiscalCertificateApi(
  app: Hono,
  deps: FiscalCertificateApiDeps,
  log: Logger,
): void {
  const run = createErrorBoundary(
    {
      "management_session.required": 401,
      "management_session.expired": 401,
      "person.suspended": 403,
      "authorization.not_permitted": 403,
      "fiscal.certificate_not_used": 409,
      "fiscal.certificate_changed": 409,
      "fiscal.certificate_request_invalid": 400,
      "credentials.missing": 409,
    },
    "fiscal_certificate.failed",
  );
  const mayUseCertificate = () => deps.filing() || deps.practice();
  app.get(path, (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const card = await deps.seat.read(
        {
          db: deps.db,
          ring: deps.ring,
          nodeId: deps.nodeId,
          authorize: async (tx) => {
            await authorizeManager(tx, { managementSessionId, permission: "fiscal.view" });
          },
          nameOf,
        },
        deps.now(),
      );
      const { certificateRevision, ...goLiveRefusal } = deps.goLiveRefusal?.() ?? {};
      const refused = certificateRevision && certificateRevision === card.revision;
      return c.json({
        filing: mayUseCertificate(),
        ...(deps.practice() ? { practice: true, ...(refused && { goLiveRefusal }) } : {}),
        ...card,
      });
    }),
  );
  app.post(
    path,
    bodyLimit({
      maxSize: 200_000,
      onError: (c) => c.json({ error: { code: "fiscal.certificate_too_large", params: {} } }, 413),
    }),
    (c) =>
      run(c, log, async () => {
        const managementSessionId = requireManagementSession(c);
        const body = await readJsonBody<unknown>(c);
        const answer = await deps.seat.install(
          {
            db: deps.db,
            ring: deps.ring,
            nodeId: deps.nodeId,
            environment: deps.environment,
            authorize: async (tx) => {
              const session = await authorizeManager(tx, {
                managementSessionId,
                permission: "system.manage",
              });
              if (!mayUseCertificate()) throw new AppError("fiscal.certificate_not_used", {});
              await requireFreshManagementSignIn(tx, managementSessionId);
              return { personId: session.authorizedBy };
            },
            log,
            clock: deps.now,
            accepted: deps.accepted,
          },
          body,
          deps.now(),
        );
        return c.json(answer);
      }),
  );

  const readFile = deps.seat.readFile;
  if (readFile !== undefined)
    app.post(
      `${path}/read`,
      bodyLimit({
        maxSize: 200_000,
        onError: (c) =>
          c.json({ error: { code: "fiscal.certificate_too_large", params: {} } }, 413),
      }),
      (c) =>
        run(c, log, async () => {
          const { signal } = c.req.raw;
          try {
            const managementSessionId = requireManagementSession(c);
            const body = await readJsonBody<unknown>(c);
            const answer = await readFile(
              {
                db: deps.db,
                nodeId: deps.nodeId,
                environment: deps.environment,
                signal,
                authorize: async (tx) => {
                  await authorizeManager(tx, {
                    managementSessionId,
                    permission: "system.manage",
                    touch: false,
                  });
                  if (!mayUseCertificate()) throw new AppError("fiscal.certificate_not_used", {});
                  await requireFreshManagementSignIn(tx, managementSessionId);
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

  const validate = deps.seat.validate;
  if (validate !== undefined)
    app.post(`${path}/validate`, bodyLimit({ maxSize: 1024 }), (c) =>
      run(c, log, async () => {
        const { signal } = c.req.raw;
        try {
          const managementSessionId = requireManagementSession(c);
          const body = await readJsonBody<unknown>(c);
          const answer = await validate(
            {
              db: deps.db,
              ring: deps.ring,
              nodeId: deps.nodeId,
              environment: deps.environment,
              signal,
              clock: deps.now,
              accepted: deps.accepted,
              authorize: async (tx) => {
                await authorizeManager(tx, {
                  managementSessionId,
                  permission: "system.manage",
                  touch: false,
                });
                if (!mayUseCertificate()) throw new AppError("fiscal.certificate_not_used", {});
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
