import {
  backupReferencesValid,
  hasBackupTable,
  compareBackupTables,
  type BackupTablePolicy,
} from "@waitron/db";
import type { BackupModuleStatus, BackupVerificationContribution } from "@waitron/module";
import type { BackupQuery } from "@waitron/store";
import { MENU_TABLES } from "./classification.js";
import { documentImages, menuDocumentHash, MENU_DOCUMENT_FORMAT } from "./menu-document.js";
import type { MenuDocument } from "@waitron/shared";
import * as schema from "@waitron/db/schema/menu.js";

const immutableTables = ["menu_versions", "menu_version_images"];
export const MENU_BACKUP_VERIFICATION: BackupVerificationContribution = {
  version: 1,
  publicEvidenceDigest: null,
  data: {
    kind: "custom",
    tables: [...MENU_TABLES],
    immutableTables,
    checks: ["data"],
  },
  secrets: [],
  entries: [],
  effects: [],
  zeroSchema: "absent_tables_and_entries",
  targetOnly: "empty_after_migration",
  async verifyRestoredData(context) {
    const equal = await compareBackupTables({
      before: context.before,
      after: context.after,
      policies: MENU_TABLES.map((table): BackupTablePolicy => ({
        table,
        immutable: immutableTables.includes(table),
        addedColumns:
          table === "content_suggestion_jobs" ? { collect_cursor: null, collected_refs: "[]" } : {},
      })),
    });
    const before = await checkMenu(context.before);
    const after = await checkMenu(context.after);
    const status =
      before === "unsupported" || after === "unsupported"
        ? "unsupported"
        : !equal || before === "invalid" || after === "invalid"
          ? "invalid"
          : "passed";
    return { status, checks: [{ code: "data", status }] };
  },
};

async function checkMenu(query: BackupQuery): Promise<BackupModuleStatus> {
  let status: BackupModuleStatus = (await backupReferencesValid(query, schema))
    ? "passed"
    : "invalid";
  if (!(await hasBackupTable(query, "menu_versions"))) return status;
  const hasImages = await hasBackupTable(query, "menu_version_images");
  for await (const row of query.rows("select * from menu_versions")) {
    if (typeof row.document !== "string") {
      status = "invalid";
      continue;
    }
    let document: MenuDocument;
    try {
      document = JSON.parse(row.document) as MenuDocument;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      status = "invalid";
      continue;
    }
    if (document === null || typeof document !== "object" || Array.isArray(document)) {
      status = "invalid";
      continue;
    }
    if (document.format !== MENU_DOCUMENT_FORMAT) {
      if (typeof document.format === "number") return "unsupported";
      status = "invalid";
      continue;
    }
    let images: string[];
    try {
      images = documentImages(document);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      status = "invalid";
      continue;
    }
    if (
      document.menuId !== row.menu_id ||
      menuDocumentHash(document) !== row.content_hash ||
      images.some((image) => typeof image !== "string")
    )
      status = "invalid";
    const stored: string[] = [];
    if (hasImages)
      for await (const image of query.rows(
        "select filename from menu_version_images where version_id=? order by filename",
        [row.id!],
      )) {
        if (typeof image.filename !== "string") {
          status = "invalid";
          continue;
        }
        stored.push(image.filename);
      }
    if (images.length !== stored.length || images.some((image, i) => image !== stored[i]))
      status = "invalid";
  }
  return status;
}
