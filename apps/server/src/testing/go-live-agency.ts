import type { Database } from "@waitron/db";
import { emptyDrainResult } from "@waitron/fiscal";
import { rowsIn } from "./missing-ids.js";

/** What the tax agency's test answers, whether a certificate is saved, and the series tested. */
export const agency = { accepts: true, saves: true, series: [] as string[] };
/** The one certificate that needs no real file. */
export const CERTIFICATE = { pfxBase64: "c3ludGhldGlj", passphrase: "synthetic" };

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
          drain: async ({ db }: { db: Database }) => {
            const series = rowsIn(db, "invoice_series");
            agency.series.push(String(series.find((row) => row.purpose === "standard")?.code));
            const answer = agency.accepts ? { recordsAccepted: 1 } : { recordsHalted: 1 };
            return { ...emptyDrainResult(), ...answer };
          },
        },
      };
    }),
  };
}
