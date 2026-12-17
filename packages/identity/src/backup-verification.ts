import { CALENDAR_COLOURS } from "@waitron/shared";
import { createPublicKey } from "node:crypto";
import { decodeCredentialPublicKey } from "@simplewebauthn/server/helpers";
import { compareBackupTables } from "@waitron/db";
import type { BackupModuleStatus, BackupVerificationContribution } from "@waitron/module";
import type { BackupQuery, BackupRow, BackupValue } from "@waitron/store";
import { IDENTITY_TABLES } from "./classification.js";

export const IDENTITY_BACKUP_VERIFICATION: BackupVerificationContribution = {
  version: 1,
  publicEvidenceDigest: null,
  data: {
    kind: "custom",
    tables: [...IDENTITY_TABLES],
    immutableTables: [],
    checks: ["data"],
  },
  secrets: ["account:totp", "authenticator:representations"],
  entries: [],
  effects: [],
  zeroSchema: "absent_tables_and_entries",
  targetOnly: "empty_after_migration",
  async verifyRestoredData(context) {
    const equal = await compareBackupTables({
      before: context.before,
      after: context.after,
      policies: IDENTITY_TABLES.map((table) => ({
        table,
        immutable: false,
        addedColumns: {},
      })),
    });
    const before = await checkIdentity(context.before);
    const after = await checkIdentity(context.after);
    const status = merge(equal ? "passed" : "invalid", before, after);
    return { status, checks: [{ code: "data", status }] };
  },
};

function merge(...statuses: BackupModuleStatus[]): BackupModuleStatus {
  if (statuses.includes("unsupported")) return "unsupported";
  return statuses.includes("invalid") ? "invalid" : "passed";
}

function base64url(value: BackupValue | undefined): Buffer | null {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const bytes = Buffer.from(value, "base64url");
  return bytes.toString("base64url") === value ? bytes : null;
}
function digest(value: BackupValue | undefined): boolean {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
function password(value: BackupValue | undefined): BackupModuleStatus {
  if (value === null) return "passed";
  if (typeof value !== "string") return "invalid";
  if (!value.startsWith("scrypt$") && value.includes("$")) return "unsupported";
  return /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(value) ? "passed" : "invalid";
}
function pin(value: BackupValue | undefined): BackupModuleStatus {
  const imported =
    /^disabled-import:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  return typeof value === "string" && imported.test(value) ? "passed" : password(value);
}
function totpEnvelope(value: BackupValue | undefined): BackupModuleStatus {
  if (value === null) return "passed";
  if (typeof value !== "string") return "invalid";
  const [format, version, iv, tag, ciphertext, ...extra] = value.split(".");
  if (format !== "v2") return "unsupported";
  if (
    !/^[1-9]\d*$/.test(version ?? "") ||
    !Number.isSafeInteger(Number(version)) ||
    extra.length !== 0 ||
    base64url(iv)?.length !== 12 ||
    base64url(tag)?.length !== 16 ||
    base64url(ciphertext) === null
  )
    return "invalid";
  return "passed";
}
function passkey(row: BackupRow): BackupModuleStatus {
  if (
    base64url(row.credential_id) === null ||
    (typeof row.counter !== "number" && typeof row.counter !== "bigint") ||
    !Number.isSafeInteger(Number(row.counter)) ||
    Number(row.counter) < 0
  )
    return "invalid";
  if (row.transports !== null) {
    if (typeof row.transports !== "string") return "invalid";
    try {
      const transports: unknown = JSON.parse(row.transports);
      if (!Array.isArray(transports) || transports.some((t) => typeof t !== "string" || t === ""))
        return "invalid";
    } catch {
      return "invalid";
    }
  }
  const bytes = base64url(row.public_key);
  if (bytes === null) return "invalid";
  try {
    const key: unknown = decodeCredentialPublicKey(new Uint8Array(bytes));
    if (!(key instanceof Map)) return "invalid";
    const algorithm: unknown = key.get(3);
    const type: unknown = key.get(1);
    const curve: unknown = key.get(-1);
    const encoded = (index: number) => {
      const field: unknown = key.get(index);
      if (!(field instanceof Uint8Array) || field.length === 0)
        throw new Error("Invalid public key field");
      return Buffer.from(field).toString("base64url");
    };
    if (algorithm === -8 && type === 1 && curve === 6) {
      createPublicKey({ format: "jwk", key: { kty: "OKP", crv: "Ed25519", x: encoded(-2) } });
    } else if (algorithm === -7 && type === 2 && curve === 1) {
      createPublicKey({
        format: "jwk",
        key: { kty: "EC", crv: "P-256", x: encoded(-2), y: encoded(-3) },
      });
    } else if (algorithm === -257 && type === 3) {
      createPublicKey({ format: "jwk", key: { kty: "RSA", n: encoded(-1), e: encoded(-2) } });
    } else if (![-8, -7, -257].includes(algorithm as number)) {
      return typeof algorithm === "number" ? "unsupported" : "invalid";
    } else return "invalid";
  } catch {
    return "invalid";
  }
  return "passed";
}

function knownIds(value: BackupValue | undefined, known: ReadonlySet<string>): boolean {
  if (typeof value !== "string") return false;
  try {
    const ids: unknown = JSON.parse(value);
    return Array.isArray(ids) && ids.every((id) => typeof id === "string" && known.has(id));
  } catch {
    return false;
  }
}

async function checkIdentity(query: BackupQuery) {
  const tables = new Set<string>();
  for await (const row of query.rows("select name from sqlite_schema where type='table'"))
    tables.add(String(row.name));
  const persons = new Set<string>();
  let data: BackupModuleStatus = "passed";
  if (tables.has("persons")) {
    for await (const row of query.rows("select * from persons")) {
      persons.add(String(row.id));
      data = merge(
        data,
        password(row.password_hash),
        pin(row.pin_hash),
        totpEnvelope(row.totp_secret),
      );
    }
  }
  const staffRoles = new Set<string>();
  const departments = new Set<string>();
  const stations = new Set<string>();
  if (tables.has("departments"))
    for await (const row of query.rows("select id from departments"))
      departments.add(String(row.id));
  if (tables.has("kitchen_stations"))
    for await (const row of query.rows("select id from kitchen_stations"))
      stations.add(String(row.id));
  if (tables.has("staff_roles")) {
    for await (const row of query.rows("select * from staff_roles")) staffRoles.add(String(row.id));
  }
  for (const table of IDENTITY_TABLES) {
    if (table === "persons" || !tables.has(table)) continue;
    const identifier = '"' + table.replaceAll('"', '""') + '"';
    for await (const row of query.rows(`select * from ${identifier}`)) {
      if (
        Object.hasOwn(row, "person_id") &&
        row.person_id !== null &&
        !persons.has(String(row.person_id))
      )
        data = merge(data, "invalid");
      switch (table) {
        case "staff_roles":
          if (
            typeof row.name !== "string" ||
            row.name.trim().length === 0 ||
            typeof row.colour !== "string" ||
            !(CALENDAR_COLOURS as readonly string[]).includes(row.colour) ||
            (!(row.works_in_department_ids === null && row.works_in_station_ids === null) &&
              !(
                knownIds(row.works_in_department_ids, departments) &&
                knownIds(row.works_in_station_ids, stations)
              )) ||
            (row.hidden_at !== null && typeof row.hidden_at !== "string")
          )
            data = merge(data, "invalid");
          break;
        case "person_staff_roles":
          if (!staffRoles.has(String(row.staff_role_id))) data = merge(data, "invalid");
          break;
        case "webauthn_credentials":
          data = merge(data, passkey(row));
          break;
        case "till_sessions":
        case "dashboard_sessions":
          if (!digest(row.token_hash)) data = merge(data, "invalid");
          break;
        case "recovery_codes":
          if (!digest(row.code_hash)) data = merge(data, "invalid");
          break;
        case "account_actions":
          if (!digest(row.token_hash) || (row.code_hash !== null && !digest(row.code_hash)))
            data = merge(data, "invalid");
          break;
        case "sign_in_challenges":
          switch (row.kind) {
            case "passkey_registration":
            case "passkey_login":
            case "passkey_check":
              if (
                base64url(row.challenge) === null ||
                (row.kind === "passkey_login" ? row.person_id !== null : row.person_id === null)
              )
                data = merge(data, "invalid");
              break;
            case "google_login":
            case "google_link":
              if (
                !digest(row.state_hash) ||
                base64url(row.nonce)?.length !== 32 ||
                base64url(row.verifier)?.length !== 48 ||
                (row.kind === "google_link" ? row.person_id === null : row.person_id !== null)
              )
                data = merge(data, "invalid");
              break;
            case "totp_enrolment":
              data = merge(data, totpEnvelope(row.encrypted_secret));
              break;
            default:
              data = merge(data, "invalid");
          }
          break;
      }
    }
  }
  return data;
}
