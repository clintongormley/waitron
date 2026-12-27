import {
  hasOrphanedVenuePages,
  CLOUD_REPLACEMENT_FILE,
  TRADING_ENV_FILE,
  FIRST_SETUP_FILE,
  RESET_REQUEST_FILE,
  RESTORE_FLOW_DIR,
  SETUP_OPERATION_FILE,
  FIRST_FISCAL_DOCUMENTS_DIR,
  VENUE_FILE,
  VENUE_WAL_FILE,
} from "@waitron/store";
import "./errors.js";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AppError } from "@waitron/shared";
import { lockVenueDatabase } from "@waitron/db";
import { migrationSetsHolding, type WaitronModule } from "@waitron/module";
import { executeTarget } from "./read-only-database.js";
import { firstSetupDatabaseIsEmpty } from "./first-setup-empty-database.js";
import { canonicalFirstSetupDirectory } from "./first-setup-directories.js";
import { hasOperationalVenue, readTaxpayerIdentities } from "./taxpayer-guard.js";
import { type FirstSetupStore } from "./first-setup-state.js";
import { fingerprintFileHandle } from "./file-handle-fingerprint.js";
export interface FirstSetupRoots {
  stateDir: string;
  venueDir: string;
}
type Status = "missing" | "present" | "invalid" | "unreadable";
export interface FirstSetupArtifact {
  name: string;
  status: Status;
  digest?: string;
}
export interface FirstSetupInspection {
  version: 2;
  inspectionId: string;
  pair: "missing" | "partial" | "invalid" | "valid";
  database:
    "missing" | "unreadable" | "corrupt" | "partial" | "unknown" | "no-venue-rows" | "occupied";
  revision: number | null;
  ownerGeneration: number | null;
  emptyDatabase: boolean;
  setupRecordDamaged?: true;
  artifacts: FirstSetupArtifact[];
}
const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const missing = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
const DATABASE_SNAPSHOT_LIMIT = 128 * 1024 * 1024;
const DATABASE_ARTIFACTS = [VENUE_FILE, VENUE_WAL_FILE];

async function databaseArtifact(
  root: string,
  name: string,
  strict: boolean,
): Promise<FirstSetupArtifact> {
  let handle;
  try {
    const parent = await lstat(root);
    if (!parent.isDirectory() || parent.isSymbolicLink())
      throw new AppError("setup.not_ready", { cause: "unexpected" });
    handle = await open(
      join(root, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const info = await handle.stat();
    if (!info.isFile()) throw new AppError("setup.not_ready", { cause: "unexpected" });
    if (info.size > DATABASE_SNAPSHOT_LIMIT)
      throw new AppError("setup.not_ready", { cause: "too-large" });
    // The stream's end is inclusive, so one extra byte detects growth after stat.
    const { size, sha256 } = await fingerprintFileHandle(handle, DATABASE_SNAPSHOT_LIMIT);
    if (size > DATABASE_SNAPSHOT_LIMIT)
      throw new AppError("setup.not_ready", { cause: "too-large" });
    return { name, status: "present", digest: sha256 };
  } catch (error) {
    if (missing(error)) return { name, status: "missing" };
    if (strict) throw error;
    return { name, status: "unreadable" };
  } finally {
    await handle?.close();
  }
}

async function artifact(
  root: string,
  name: string,
  limit = 1024 * 1024,
  json = true,
  fingerprint = true,
  syntaxFailure?: () => void,
): Promise<FirstSetupArtifact> {
  let handle;
  try {
    const parent = await lstat(root);
    if (!parent.isDirectory() || parent.isSymbolicLink()) return { name, status: "unreadable" };
    handle = await open(
      join(root, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) return { name, status: "unreadable" };
    if (!fingerprint) return { name, status: "present" };
    const bytes = await handle.readFile();
    if (bytes.length > limit) return { name, status: "unreadable" };
    const value = { name, digest: digest(bytes) };
    if (json) {
      try {
        const parsed: unknown = JSON.parse(bytes.toString("utf8"));
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
          return { ...value, status: "invalid" };
      } catch {
        syntaxFailure?.();
        return { ...value, status: "invalid" };
      }
    }
    return { ...value, status: "present" };
  } catch (error) {
    return { name, status: missing(error) ? "missing" : "unreadable" };
  } finally {
    await handle?.close();
  }
}
async function inspectDatabase(
  roots: FirstSetupRoots,
  file: FirstSetupArtifact,
  migrationsRoot: string | null,
  requiredSets: readonly string[],
): Promise<Pick<FirstSetupInspection, "database" | "emptyDatabase">> {
  if (hasOrphanedVenuePages(join(roots.venueDir, VENUE_FILE)))
    return { database: "unreadable", emptyDatabase: false };
  if (file.status === "missing") return { database: "missing", emptyDatabase: false };
  if (file.status !== "present") return { database: "unreadable", emptyDatabase: false };
  let connection: DatabaseSync | undefined;
  try {
    connection = new DatabaseSync(join(roots.venueDir, VENUE_FILE), { readOnly: true });
    connection.exec("begin");
    const target = executeTarget(connection);
    const taxpayer = await readTaxpayerIdentities(target);
    const venues = await hasOperationalVenue(target);
    const database = taxpayer.length === 0 && !venues ? "no-venue-rows" : "occupied";
    return {
      database,
      emptyDatabase:
        database === "no-venue-rows" &&
        (await firstSetupDatabaseIsEmpty(connection, migrationsRoot, requiredSets)),
    };
  } catch (error) {
    if (error instanceof Error && /no such table/.test(error.message))
      return { database: "partial", emptyDatabase: false };
    if (
      typeof error === "object" &&
      error !== null &&
      "errcode" in error &&
      [11, 26].includes(Number(error.errcode))
    )
      return { database: "corrupt", emptyDatabase: false };
    return { database: "unknown", emptyDatabase: false };
  } finally {
    connection?.close();
  }
}
export function createFirstSetupResolutionInspection(
  options: FirstSetupRoots & {
    store: FirstSetupStore;
    migrationsRoot?: string | null;
    expectedMigrationSets?: readonly string[];
    /** Maps an attempt's module names to the sets holding their tables. */
    modules: readonly WaitronModule[];
    publicEvidencePaths?: readonly string[];
    publicEvidenceDirectories?: readonly string[];
  },
) {
  const service = {
    async inspectFirstSetupDatabase(requiredSets: readonly string[] = []) {
      return inspectDatabase(
        options,
        await artifact(options.venueDir, VENUE_FILE, Infinity, false, false),
        options.migrationsRoot ?? null,
        [...(options.expectedMigrationSets ?? []), ...requiredSets],
      );
    },
    async captureFirstSetupOriginals() {
      const inspection = await service.inspectFirstSetupResolution();
      const originals: { name: string; bytes: Buffer | null }[] = [];
      const observed = (name: string) =>
        inspection.artifacts.find((artifact) => artifact.name === name);
      const capture = async (
        path: string,
        name: string,
        expected: FirstSetupArtifact | undefined,
        limit = 128 * 1024 * 1024,
      ) => {
        let file;
        try {
          file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
          const info = await file.stat();
          if (!info.isFile()) throw new AppError("setup.not_ready", { cause: "unexpected" });
          if (info.size > limit) throw new AppError("setup.not_ready", { cause: "too-large" });
          const bytes = await file.readFile();
          if (bytes.length > limit) throw new AppError("setup.not_ready", { cause: "too-large" });
          if (expected?.digest !== digest(bytes)) throw new AppError("setup.attempt_conflict", {});
          originals.push({ name, bytes });
        } catch (error) {
          if (!missing(error)) throw error;
          if (expected?.status !== "missing") throw new AppError("setup.attempt_conflict", {});
          originals.push({ name, bytes: null });
        } finally {
          await file?.close();
        }
      };
      for (const file of inspection.artifacts) {
        if (
          DATABASE_ARTIFACTS.includes(file.name) ||
          file.name.startsWith("outside-") ||
          file.name === "flows/setup/documents"
        )
          continue;
        await capture(join(options.stateDir, file.name), `state/${file.name}`, file);
      }
      const directory = async (
        path: string,
        name: string,
        prefix: string,
        fileName: (name: string) => string,
        artifactName: (name: string) => string,
      ) => {
        const entries = inspection.artifacts.filter((artifact) =>
          artifact.name.startsWith(`${prefix}/`),
        );
        try {
          const info = await lstat(path);
          if (!info.isDirectory() || info.isSymbolicLink())
            throw new AppError("setup.not_ready", { cause: "unexpected" });
          const names = (await readdir(path)).sort();
          if (names.length > 1024) throw new AppError("setup.not_ready", { cause: "too-large" });
          if (
            observed(prefix)?.status !== "present" ||
            names.length !== entries.length ||
            names.some((item) => !entries.some((entry) => entry.name === artifactName(item)))
          )
            throw new AppError("setup.attempt_conflict", {});
          originals.push({ name, bytes: Buffer.from(JSON.stringify(names)) });
          for (const item of names) {
            const label = fileName(item);
            if (!originals.some((original) => original.name === label))
              await capture(join(path, item), label, observed(artifactName(item)), 8 * 1024 * 1024);
          }
        } catch (error) {
          if (!missing(error)) throw error;
          const expected = observed(prefix);
          if ((expected !== undefined && expected.status !== "missing") || entries.length !== 0)
            throw new AppError("setup.attempt_conflict", {});
          originals.push({ name, bytes: null });
        }
      };
      await directory(
        join(options.stateDir, FIRST_FISCAL_DOCUMENTS_DIR),
        "directory:state/flows/setup/documents",
        FIRST_FISCAL_DOCUMENTS_DIR,
        (name) => `state/flows/setup/documents/${name}`,
        (name) => `flows/setup/documents/${name}`,
      );
      for (const [index, configured] of (options.publicEvidencePaths ?? []).entries()) {
        const path = join(
          await canonicalFirstSetupDirectory(dirname(resolve(configured))),
          basename(configured),
        );
        const name = `outside-file:${path}`;
        if (!originals.some((entry) => entry.name === name))
          await capture(path, name, observed(`outside-evidence-${index}`), 8 * 1024 * 1024);
      }
      for (const [index, configured] of (options.publicEvidenceDirectories ?? []).entries()) {
        const path = await canonicalFirstSetupDirectory(configured);
        const name = `directory:outside:${path}`;
        if (!originals.some((entry) => entry.name === name))
          await directory(
            path,
            name,
            `outside-receipts-${index}`,
            (item) => `outside-file:${join(path, item)}`,
            (item) => `outside-receipts-${index}/${digest(item)}`,
          );
      }
      if ((await resolution.inspect(true)).inspectionId !== inspection.inspectionId)
        throw new AppError("setup.attempt_conflict", {});
      return { inspection, originals };
    },
    async withVenueExclusion<T>(body: () => Promise<T>): Promise<T> {
      const hold = await lockVenueDatabase(options.venueDir);
      try {
        return await body();
      } finally {
        hold.release();
      }
    },
    inspectFirstSetupResolution: () => resolution.inspect(false),
  };
  const resolution = {
    async inspect(strictDatabase: boolean): Promise<FirstSetupInspection> {
      let repair: Awaited<ReturnType<FirstSetupStore["readResumable"]>> | undefined;
      try {
        repair = await options.store.readResumable();
      } catch {
        repair = undefined;
      }
      // SQLite can create an empty WAL while inspecting a closed WAL-mode database.
      // Fingerprint the files after that connection closes so its own read does not stale the ID.
      const { database, emptyDatabase } = await service.inspectFirstSetupDatabase(
        migrationSetsHolding(
          options.modules,
          repair?.state.frozen.modules.map((entry) => entry.module) ?? [],
        ),
      );
      const artifacts: FirstSetupArtifact[] = [];
      const damage = { syntax: false };
      const physicalSources: (string | null)[] = [];
      for (const name of [
        FIRST_SETUP_FILE,
        SETUP_OPERATION_FILE,
        join(RESTORE_FLOW_DIR, "record.json"),
        RESET_REQUEST_FILE,
        CLOUD_REPLACEMENT_FILE,
      ])
        artifacts.push(
          await artifact(
            options.stateDir,
            name,
            1024 * 1024,
            true,
            true,
            name === FIRST_SETUP_FILE
              ? () => {
                  damage.syntax = true;
                }
              : undefined,
          ),
        );
      artifacts.push(await artifact(options.stateDir, TRADING_ENV_FILE, 65536, false));
      for (const name of DATABASE_ARTIFACTS)
        artifacts.push(await databaseArtifact(options.venueDir, name, strictDatabase));
      const documents = join(options.stateDir, FIRST_FISCAL_DOCUMENTS_DIR);
      try {
        const directory = await lstat(documents);
        if (!directory.isDirectory() || directory.isSymbolicLink())
          artifacts.push({ name: "flows/setup/documents", status: "unreadable" });
        else {
          artifacts.push({ name: "flows/setup/documents", status: "present" });
          const names = await readdir(documents);
          if (names.length > 1024)
            artifacts.push({ name: "flows/setup/documents", status: "unreadable" });
          else
            for (const name of names.sort()) {
              const file = await artifact(documents, name, 48000);
              artifacts.push({ ...file, name: `flows/setup/documents/${name}` });
            }
        }
      } catch (error) {
        if (!missing(error))
          artifacts.push({ name: "flows/setup/documents", status: "unreadable" });
      }
      for (const [index, path] of (options.publicEvidencePaths ?? []).entries()) {
        try {
          const parent = await canonicalFirstSetupDirectory(dirname(resolve(path)));
          physicalSources.push(join(parent, basename(path)));
          const file = await artifact(parent, basename(path), 8 * 1024 * 1024);
          artifacts.push({ ...file, name: `outside-evidence-${index}` });
        } catch {
          physicalSources.push(null);
          artifacts.push({ name: `outside-evidence-${index}`, status: "unreadable" });
        }
      }
      for (const [index, configured] of (options.publicEvidenceDirectories ?? []).entries()) {
        const label = `outside-receipts-${index}`;
        let recorded = false;
        try {
          const directory = await canonicalFirstSetupDirectory(configured);
          physicalSources.push(directory);
          recorded = true;
          const info = await lstat(directory);
          if (!info.isDirectory() || info.isSymbolicLink())
            artifacts.push({ name: label, status: "unreadable" });
          else {
            const names = await readdir(directory);
            if (names.length > 1024) artifacts.push({ name: label, status: "unreadable" });
            else {
              artifacts.push({ name: label, status: "present" });
              for (const name of names.sort()) {
                const file = await artifact(directory, name, 8 * 1024 * 1024);
                artifacts.push({ ...file, name: `${label}/${digest(name)}` });
              }
            }
          }
        } catch (error) {
          if (!recorded) physicalSources.push(null);
          artifacts.push({ name: label, status: missing(error) ? "missing" : "unreadable" });
        }
      }
      const stateFile = artifacts.find((a) => a.name === "flows/setup/record.json")!;
      const pair: FirstSetupInspection["pair"] =
        repair === undefined
          ? stateFile.status === "missing"
            ? "partial"
            : "invalid"
          : repair === null
            ? "missing"
            : "valid";
      const result = {
        version: 2 as const,
        pair,
        ...(damage.syntax && { setupRecordDamaged: true as const }),
        database,
        emptyDatabase,
        revision: repair?.state.revision ?? null,
        ownerGeneration: repair?.state.ownerGeneration ?? null,
        artifacts,
      };
      return {
        ...result,
        inspectionId: digest(
          JSON.stringify([
            result,
            physicalSources,
            options.publicEvidencePaths ?? [],
            options.publicEvidenceDirectories ?? [],
          ]),
        ),
      };
    },
  };
  return service;
}
