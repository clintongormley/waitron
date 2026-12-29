import { compareBackupTables } from "@waitron/db";
import {
  BackupCheckUnavailable,
  type BackupVerificationContext,
  type BackupModuleStatus,
} from "@waitron/module";
import type { BackupQuery, BackupValue } from "@waitron/store";
import { normaliseTaxId } from "./certificate-file.js";

const TABLE = "verifactu_certificates";

async function first(query: BackupQuery, sql: string, values?: readonly BackupValue[]) {
  for await (const row of query.rows(sql, values)) return row;
  return undefined;
}
async function exists(query: BackupQuery, table: string) {
  return (
    (await first(query, "select name from sqlite_schema where type='table' and name=?", [
      table,
    ])) !== undefined
  );
}
/** The file's own reading of `readHistoryNodes` (`@waitron/db`): the source, then every box it took
 * over from, however many handovers back. */
async function historyNodes(query: BackupQuery, nodeId: string): Promise<string[]> {
  const history = [nodeId];
  if (!(await exists(query, "handover_activations"))) return history;
  for (const destination of history) {
    for await (const row of query.rows(
      "select source_node_id from handover_activations where destination_node_id=?",
      [destination],
    )) {
      const source = String(row.source_node_id);
      if (!history.includes(source)) history.push(source);
    }
  }
  return history;
}
async function check(
  query: BackupQuery,
  context: BackupVerificationContext,
): Promise<BackupModuleStatus> {
  const credential = (await exists(query, "venue_credentials"))
    ? await first(query, "select 1 from venue_credentials where purpose=?", ["fiscal.aeat"])
    : undefined;
  if (credential === undefined) {
    if (
      context.sourceSchema === null ||
      context.sourceSchema === 0 ||
      context.source.environment === "preproduction"
    ) {
      if (
        !(await exists(query, TABLE)) ||
        (await first(query, "select 1 from verifactu_certificates limit 1")) === undefined
      )
        return "passed";
    }
    throw new BackupCheckUnavailable("secret_unavailable");
  }
  const node = await first(query, "select id from nodes where id=?", [context.source.nodeId]);
  const taxpayer = await first(query, "select tax_id from taxpayer where id=1");
  if (node === undefined || typeof taxpayer?.tax_id !== "string") return "invalid";
  if (!(await exists(query, TABLE))) return "invalid";
  let latest: Awaited<ReturnType<typeof first>>;
  let ambiguous = false;
  const history = await historyNodes(query, context.source.nodeId);
  for await (const row of query.rows(
    `select * from verifactu_certificates where node_id in (${history.map(() => "?").join(",")}) order by installed_at desc`,
    history,
  )) {
    if (latest === undefined) latest = row;
    else if (row.installed_at === latest.installed_at) ambiguous = true;
    else break;
  }
  return latest === undefined ||
    ambiguous ||
    (context.source.environment !== "preproduction" &&
      latest.tax_id !== null &&
      latest.tax_id !== normaliseTaxId(taxpayer.tax_id))
    ? "invalid"
    : "passed";
}

export async function verifyBackupFiscalCertificates(
  context: BackupVerificationContext,
): Promise<BackupModuleStatus> {
  const before = await check(context.before, context);
  const after = await check(context.after, context);
  const preserved = await compareBackupTables({
    before: context.before,
    after: context.after,
    policies: [{ table: TABLE, immutable: true, addedColumns: {} }],
  });
  return !preserved || before === "invalid" || after === "invalid" ? "invalid" : "passed";
}
