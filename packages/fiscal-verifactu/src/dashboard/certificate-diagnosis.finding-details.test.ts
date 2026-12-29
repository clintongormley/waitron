import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { AeatCertificateClient } from "./client.js";
import { AeatCertificateDiagnosis } from "./certificate-diagnosis.js";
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

async function observed(language: string, over: Partial<CertificateDiagnosisResult>) {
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
    savedCard: { ...savedCard, revision: null },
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
  },
);

it.each([
  ["en", "other_taxpayer"],
  ["es", "other_taxpayer"],
  ["en", "expired"],
  ["es", "expired"],
  ["en", "not_yet_valid"],
  ["es", "not_yet_valid"],
] as const)(
  "in %s says only that a problem was found when %s has no details",
  async (language, finding) => {
    expect(await observed(language, { localFinding: finding })).toEqual([FOUND[language]]);
  },
);
