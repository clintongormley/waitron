import { putCredential, type KeyRing } from "@waitron/credentials";
import { withTransaction, type Database } from "@waitron/db";
import { emptyDrainResult, type FiscalContribution } from "@waitron/fiscal";
import { rowsIn } from "./missing-ids.js";

/** What the tax agency's test answers and with which `code`, what happens `during` it, whether a
 * certificate is saved, and the series tested. */
export const agency = {
  ...{ accepts: true, saves: true, series: [] as string[] },
  code: null as string | null,
  during: async (): Promise<unknown> => undefined,
};
/** The one certificate that needs no real file. */
export const CERTIFICATE = { pfxBase64: "c3ludGhldGlj", passphrase: "synthetic" };
/** Saves it, or `value` in its place, where practice holds its certificate. */
export const saveCertificate = (db: Database, ring: KeyRing, value = CERTIFICATE) =>
  withTransaction(db, (tx) =>
    putCredential(tx, ring, {
      ...{ purpose: "fiscal.aeat", personId: null },
      value: { ...value, certKind: "sello" },
    }),
  );

/** `@waitron/composition` with `agency` in the tax agency's place, for a suite's `vi.mock`. */
export function withAgency(actual: typeof import("@waitron/composition")) {
  return {
    ...actual,
    ALL_MODULES: actual.ALL_MODULES.map((module) => {
      if (module.name !== "fiscal-verifactu") return module;
      const secret = module.fiscal!.provisioningSecret!;
      return {
        ...module,
        fiscal: {
          ...module.fiscal!,
          provisioningSecret: {
            ...secret,
            validate: async (raw: { passphrase?: string }, subject: { taxId: string }) =>
              raw.passphrase === "synthetic"
                ? { ...raw, certKind: "sello" }
                : secret.validate(raw, subject),
            seal: async (...[held, raw]: Parameters<typeof secret.seal>) => {
              if (agency.saves) await secret.seal(held, raw);
            },
          },
          readinessRejections: async (
            ...asked: Parameters<NonNullable<FiscalContribution["readinessRejections"]>>
          ) =>
            agency.code === null
              ? module.fiscal!.readinessRejections!(...asked)
              : [{ code: agency.code, message: null }],
          drain: async ({ db }: { db: Database }) => {
            const series = rowsIn(db, "invoice_series");
            agency.series.push(String(series.find((row) => row.purpose === "standard")?.code));
            await agency.during();
            const answer = agency.accepts ? { recordsAccepted: 1 } : { recordsHalted: 1 };
            return { ...emptyDrainResult(), ...answer };
          },
        },
      };
    }),
  };
}
