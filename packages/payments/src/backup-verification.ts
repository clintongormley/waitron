import {
  backupReferencesValid,
  hasBackupTable,
  firstBackupRow,
  compareBackupTables,
} from "@waitron/db";
import type { BackupModuleStatus, BackupVerificationContribution } from "@waitron/module";
import type { BackupQuery } from "@waitron/store";
import { PAYMENTS_OWN_CLASSIFICATION } from "./classification.js";
import * as schema from "./schema/index.js";
import type { CardProviderContribution } from "./card-provider.js";

type BackupProvider = Pick<CardProviderContribution, "providerId" | "credentialPurpose">;

const tables = PAYMENTS_OWN_CLASSIFICATION.map((entry) => entry.table);
const immutableTables = PAYMENTS_OWN_CLASSIFICATION.filter(
  (entry) => entry.appendOnly === true,
).map((entry) => entry.table);
export function paymentsBackupVerification(
  providers: readonly BackupProvider[],
): BackupVerificationContribution {
  const checks = providers.map(({ providerId, credentialPurpose }) => ({
    providerId,
    credentialPurpose,
  }));
  return {
    version: 1,
    publicEvidenceDigest: null,
    data: { kind: "custom", tables, immutableTables, checks: ["data", "immutable"] },
    secrets: checks.map((provider) => `vault:${provider.credentialPurpose}`),
    entries: [],
    effects: [],
    zeroSchema: "absent_tables_and_entries",
    targetOnly: "empty_after_migration",
    async verifyRestoredData(context) {
      let data: BackupModuleStatus = "passed";
      for (const table of tables) {
        if (
          (await hasBackupTable(context.before, table)) !==
          (context.sourceSchema !== 0 && context.sourceSchema !== null)
        )
          data = "invalid";
      }
      const equal = async (names: readonly string[]) =>
        compareBackupTables({
          before: context.before,
          after: context.after,
          policies: names.map((table) => ({
            table,
            immutable: immutableTables.includes(table),
            addedColumns: {},
          })),
        });
      if (!(await equal(tables.filter((table) => !immutableTables.includes(table)))))
        data = "invalid";
      if (!(await referencesValid(context.before)) || !(await referencesValid(context.after)))
        data = "invalid";
      const immutable = (await equal(immutableTables)) ? "passed" : "invalid";
      for (const provider of checks) {
        const before = await providerCredentialPresent(context.before, provider);
        const after = await providerCredentialPresent(context.after, provider);
        if (
          before !== after ||
          (before && (context.sourceSchema === 0 || context.sourceSchema === null)) ||
          (!before &&
            ((await hasActiveReader(context.before, provider)) ||
              (await hasActiveReader(context.after, provider))))
        )
          data = "invalid";
      }
      return {
        status: data === "invalid" || immutable === "invalid" ? "invalid" : "passed",
        checks: [
          { code: "data", status: data },
          { code: "immutable", status: immutable },
        ],
      };
    },
  };
}

async function referencesValid(query: BackupQuery): Promise<boolean> {
  if (!(await backupReferencesValid(query, schema))) return false;
  if (await hasBackupTable(query, "card_readers")) {
    const readerIds = new Set<string>();
    for await (const row of query.rows("select id from card_readers"))
      readerIds.add(row.id as string);
    if (await hasBackupTable(query, "devices")) {
      for await (const row of query.rows(
        "select card_reader_id from devices where card_reader_id is not null",
      )) {
        if (!readerIds.has(row.card_reader_id as string)) return false;
      }
    }
    if (await hasBackupTable(query, "device_profiles")) {
      for await (const row of query.rows("select card_readers from device_profiles")) {
        const list = JSON.parse(row.card_readers as string) as {
          ids?: string[];
          defaultId?: string | null;
        };
        if (list.ids !== undefined && !Array.isArray(list.ids)) return false;
        if (
          (list.ids ?? []).some((id) => !readerIds.has(id)) ||
          (list.defaultId != null && !readerIds.has(list.defaultId))
        )
          return false;
      }
    }
  }
  return true;
}
async function providerCredentialPresent(
  query: BackupQuery,
  provider: BackupProvider,
): Promise<boolean> {
  return (
    (await hasBackupTable(query, "venue_credentials")) &&
    (await firstBackupRow(query, "select 1 from venue_credentials where purpose=? limit 1", [
      provider.credentialPurpose,
    ])) !== undefined
  );
}

async function hasActiveReader(query: BackupQuery, provider: BackupProvider): Promise<boolean> {
  return (
    (await hasBackupTable(query, "card_readers")) &&
    (await firstBackupRow(
      query,
      "select 1 from card_readers where provider=? and disabled_at is null and deleted_at is null limit 1",
      [provider.providerId],
    )) !== undefined
  );
}
