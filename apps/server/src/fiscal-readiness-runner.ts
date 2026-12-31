import { randomBytes } from "node:crypto";
import { submitFiscalReadiness as submit } from "@waitron/provisioning";
import { systemClock } from "./till-backend.js";

export { fiscalReadinessDatabaseKey, fiscalReadinessInput } from "@waitron/provisioning";

/** Two samples made in the same minute would otherwise repeat an invoice number. */
export const sampleSeriesCode = () => `T${randomBytes(6).toString("hex")}`;

export function submitFiscalReadiness(args: Omit<Parameters<typeof submit>[0], "clock">) {
  return submit({ ...args, clock: systemClock });
}
