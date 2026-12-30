import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp } from "node:fs/promises";
import { basename, join } from "node:path";
import { loadKeyRing } from "@waitron/credentials";
import { readTaxpayer, readVenue, type Database } from "@waitron/db";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { enabledModules } from "@waitron/module";
import { venueFiscalSelection, type VenueRequest } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import { DEFAULT_SERIES_CODES } from "@waitron/shared";
import { SCRATCH_DIR } from "@waitron/store";
import {
  fiscalReadinessInput,
  sampleSeriesCode,
  submitFiscalReadiness,
} from "./fiscal-readiness-runner.js";
import type { Logger } from "./logger.js";
import { readModuleConfig } from "./module-config.js";
import { ALL_MODULES } from "./modules.js";
import { deleteScratchEntries } from "./scratch.js";

export type CertificateSample = NonNullable<
  Parameters<NonNullable<FiscalCertificateSeat["check"]>>[0]["sample"]
>;

/** From the first step, so with the opening of the file the answer comes inside the window's 90
 * seconds. */
const TIME_LIMIT_MS = 60_000;

/** Sends one invoice to the authority's test service from a database of its own, which is then
 * deleted, after the answer when time ran out. It never rejects, and what the authority wrote
 * stays here except in `failure` and `rejectionCode`. */
export function certificateSample(deps: {
  db: Database;
  config: { stateDir: string; migrationsRoot?: string };
  log: Logger;
}): CertificateSample {
  const { db, config, log } = deps;
  const { stateDir, migrationsRoot } = config;
  const failed = (errorCode: string | null) => {
    log("warn", "fiscal.certificate_sample_failed", { errorCode });
    return { status: "uncertain" } as const;
  };
  const send = async (
    { legalName, taxId, secret }: Parameters<CertificateSample>[0],
    signal: AbortSignal,
  ): ReturnType<CertificateSample> => {
    let folder: string | undefined;
    try {
      const { country, saved, moduleConfig } = await db.withReadTransaction(async (tx) => ({
        country: (await readTaxpayer(tx))!.country,
        saved: await readVenue(tx),
        moduleConfig: await readModuleConfig(tx),
      }));
      const venue = {
        ...saved,
        ...{ country, taxId, legalName },
        seriesCode: sampleSeriesCode(),
        correctiveSeriesCode: DEFAULT_SERIES_CODES.correctiveSeriesCode,
        admin: {
          displayName: "Sample",
          email: "sample@example.invalid",
          pinHash: randomUUID(),
          passwordHash: randomUUID(),
        },
      } as VenueRequest;
      const selected = venueFiscalSelection(ALL_MODULES, saved.fiscalTerritory, moduleConfig);
      const contribution = selected.contribution!;
      const scratch = join(stateDir, SCRATCH_DIR);
      await mkdir(scratch, { recursive: true, mode: 0o700 });
      // Its own key: a folder that cannot be deleted holds nothing the box's key opens.
      const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64") });
      folder = await mkdtemp(join(scratch, "certificate-sample-"));
      const { status, rejections, failure } = await submitFiscalReadiness({
        ...{ venue, contribution, secret, ring },
        stateDir: folder,
        migrationsRoot,
        modules: enabledModules(ALL_MODULES, selected.config),
        captureReply: true,
        check: { signal },
        readinessInput: fiscalReadinessInput({
          ...{ venue, contribution, secret },
          moduleVersions: {},
          applicationVersion: "",
        }),
      });
      if (status === "uncertain" && !failure) return failed(null);
      return { status, failure, rejectionCode: rejections?.[0]?.code };
    } catch (error) {
      return failed(codeOf(error));
    } finally {
      if (folder) await deleteScratchEntries(stateDir, [basename(folder)], log);
    }
  };
  return (asked) => {
    const signal = AbortSignal.timeout(TIME_LIMIT_MS);
    const timeUp = new Promise<Awaited<ReturnType<CertificateSample>>>((resolve) => {
      const answer = { status: "uncertain", failure: { reason: "unreachable" } } as const;
      signal.addEventListener("abort", () => resolve(answer), { once: true });
    });
    return Promise.race([timeUp, send(asked, signal)]);
  };
}
