import { handoverActivations } from "@waitron/db";
import { jsonFile, type ModulePersonalData } from "@waitron/module";
import { asc, eq } from "drizzle-orm";

const FILE = "handover-activations.json";

export const HANDOVER_PERSONAL_DATA: ModulePersonalData = {
  files: [FILE],
  async prepare(tx, { personId }) {
    const rows = await tx
      .select({
        scenario: handoverActivations.scenario,
        activatedAt: handoverActivations.activatedAt,
      })
      .from(handoverActivations)
      .where(eq(handoverActivations.personId, personId))
      .orderBy(asc(handoverActivations.activatedAt), asc(handoverActivations.operationId));

    return async () => (rows.length === 0 ? [] : [jsonFile(FILE, rows)]);
  },
};
