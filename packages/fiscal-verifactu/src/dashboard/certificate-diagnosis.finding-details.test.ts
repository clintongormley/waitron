import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { AeatCertificateClient, type CertificateCardView } from "./client.js";
import { AeatCertificateDiagnosis } from "./certificate-diagnosis.js";
import { t } from "./strings.js";
import { evidence, permission, savedCard } from "../../test/diagnosis-browser-fixtures.js";
import type {
  CertificateDiagnosisRequest,
  CertificateDiagnosisResult,
} from "../certificate-diagnosis-contract.js";

let locale = "";
beforeEach(() => {
  locale = currentLocale();
});
afterEach(() => {
  document.body.replaceChildren();
  setLocale(locale);
});

const installed: NonNullable<CertificateCardView["installed"]> = {
  kind: "representante",
  organisation: "BAR SYNTHETIC S.L.",
  taxId: "B12345678",
  taxIdMatches: true,
  issuer: null,
  validFrom: "2026-01-01T00:00:00.000Z",
  validUntil: "2027-10-03T00:00:00.000Z",
  daysLeft: 300,
  stage: null,
  installedAt: "2026-01-02T00:00:00.000Z",
  source: "setup",
  installedByName: null,
  lastAcceptedAt: null,
};

async function observed(
  language: string,
  over: Partial<CertificateDiagnosisResult>,
  onCard: CertificateCardView["installed"] = null,
) {
  setLocale(language);
  const request = vi.fn(async (_path: string, _method: string, body: unknown) =>
    evidence(body as CertificateDiagnosisRequest, {
      category: "local-finding",
      stage: "local",
      ...over,
    }),
  );
  const panel = new AeatCertificateDiagnosis();
  Object.assign(panel, {
    client: new AeatCertificateClient(request as DashboardRequest),
    savedCard: { ...savedCard, revision: null, installed: onCard },
    permissionContinuation: permission().hook,
    candidate: {
      file: new File([new Uint8Array([1, 2, 3])], "first.p12"),
      passphrase: "synthetic pass",
      sourceGeneration: 0,
    },
  });
  document.body.append(panel);
  await panel.updateComplete;
  const root = panel.shadowRoot!;
  for (const name of ["diagnosis-confirm", "diagnosis-inspect"]) {
    await userEvent.click(root.querySelector(`[data-test=${name}]`)!);
    await panel.updateComplete;
  }
  await vi.waitFor(() => expect(root.querySelector("#diagnosis-observed")).not.toBeNull());
  expect(root.textContent).not.toContain("{");
  return [...root.querySelectorAll("section[aria-labelledby=diagnosis-observed] p")].map((line) =>
    line.textContent?.trim(),
  );
}

const shown = () => document.querySelector("dashboard-aeat-certificate-diagnosis")!.shadowRoot!;

/** The Cause heading and its sentence are drawn together or not at all. */
function causeShown(): boolean {
  const heading = shown().querySelector("#diagnosis-cause") !== null;
  expect(shown().textContent!.includes(t("aeat_certificate.diagnosis.cause_unknown"))).toBe(
    heading,
  );
  return heading;
}

const FOUND = {
  en: "The local checks found a problem with the chosen certificate file.",
  es: "Las comprobaciones locales han encontrado un problema con el archivo del certificado elegido.",
} as const;

it.each([
  ["en", "expired", "2026-10-01", "This certificate expired on 1 Oct 2026."],
  ["es", "expired", "2026-10-01", "Este certificado caducó el 1 oct 2026."],
  ["en", "not_yet_valid", "2026-11-03", "This certificate is valid only from 3 Nov 2026."],
  ["es", "not_yet_valid", "2026-11-03", "Este certificado solo es válido desde el 3 nov 2026."],
] as const)(
  "in %s says when an %s file's dates end or start",
  async (language, finding, date, line) => {
    expect(await observed(language, { localFinding: finding, details: { date } })).toEqual([
      FOUND[language],
      line,
    ]);
    expect(causeShown()).toBe(false);
  },
);

it.each([
  ["en", "This certificate is for another tax ID."],
  ["es", "Este certificado es de otro NIF."],
  ["ca-ES", "Aquest certificat correspon a un altre NIF."],
  ["ca-ES-valencia", "Este certificat correspon a un altre NIF."],
  ["gl-ES", "Este certificado corresponde a outro NIF."],
  ["eu-ES", "Ziurtagiri hau beste IFZ batena da."],
] as const)(
  "in %s says a file is for another tax ID, showing no tax ID and no Cause",
  async (language, line) => {
    const lines = await observed(language, { localFinding: "other_taxpayer" }, installed);
    expect(lines).toEqual([expect.any(String), line]);
    if (language === "en" || language === "es") expect(lines[0]).toBe(FOUND[language]);
    expect(shown().textContent).not.toMatch(/\d{7}/);
    expect(causeShown()).toBe(false);
  },
);

it.each([
  ["en", "expired"],
  ["es", "expired"],
  ["en", "not_yet_valid"],
  ["es", "not_yet_valid"],
] as const)(
  "in %s says only that a problem was found when %s has no details",
  async (language, finding) => {
    expect(await observed(language, { localFinding: finding })).toEqual([FOUND[language]]);
    expect(causeShown()).toBe(true);
  },
);
