import { Hono } from "hono";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu/src/slot.js";
import {
  authority,
  material,
  NOW,
  parentFixture,
} from "@waitron/fiscal-verifactu/test/certificate-diagnosis-parent-fixtures.js";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountFiscalCertificateApi } from "./fiscal-certificate-api.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

it.each([
  ["expired", { notAfter: new Date("2026-10-15T22:30:00Z") }, { date: "2026-10-16" }],
  ["not_yet_valid", { notBefore: new Date("2026-11-02T23:30:00Z") }, { date: "2026-11-03" }],
  ["other_taxpayer", { organizationIdentifier: "VATES-B87654321" }, undefined],
] as const)(
  "answers %s over HTTP with only its date, if it has one",
  async (finding, options, details) => {
    const f = await parentFixture(suite.db);
    const logs: unknown[][] = [];
    const app = new Hono();
    mountFiscalCertificateApi(
      app,
      {
        db: suite.db,
        ring: f.deps.ring,
        seat: FISCAL_SLOT.certificate!,
        nodeId: f.deps.nodeId,
        environment: "preproduction",
        filing: () => true,
        practice: () => false,
        now: () => NOW,
        diagnosisRunner: {
          stop: async () => {},
          attempt: (work, signal) => work(f.deps.runChild, signal),
        },
      },
      (...args) => void logs.push(args),
    );
    const response = await app.request("/management-api/fiscal-certificate/diagnose", {
      method: "POST",
      headers: {
        cookie: `${MANAGEMENT_COOKIE}=${f.session.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        ...f.request,
        source: "candidate",
        ...material(authority.issue(options)),
      }),
    });
    expect(response.status).toBe(200);
    const answer = (await response.json()) as Record<string, unknown>;
    expect(answer).toMatchObject({ category: "local-finding", localFinding: finding });
    expect(answer.details).toEqual(details);
    expect(JSON.stringify([answer, logs])).not.toMatch(/B87654321|89890001K|passphrase|pfx/);
  },
);
