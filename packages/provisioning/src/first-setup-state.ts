import { lstat, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { AppError, isStarterStaffLanguage, isUuid } from "@waitron/shared";
import type { DeploymentEnvironment } from "@waitron/db";
import { VENUE_FIELDS, type VenueRequest } from "./venue-plan.js";
import { readSetupFlowRecord, updateSetupFlowSection } from "./setup-flow-record.js";
import { assertNoStartAgainDeletion } from "./first-setup-start-again-deletion.js";
import { FLOWS_DIR, RECORDS_DIR } from "@waitron/store";
import "./errors.js";

export interface FirstSetupHold {
  readonly token: symbol;
}
export interface FirstSetupCoordinator {
  busy(): boolean;
  run<T>(body: (hold: FirstSetupHold) => Promise<T>): Promise<T>;
  held<T>(hold: FirstSetupHold, body: () => Promise<T>): Promise<T>;
}
export function createFirstSetupCoordinator(): FirstSetupCoordinator {
  let tail: Promise<unknown> = Promise.resolve();
  const active = new Set<FirstSetupHold>();
  return {
    busy: () => active.size > 0,
    run(body) {
      const next = tail.then(async () => {
        const hold = Object.freeze({ token: Symbol() });
        active.add(hold);
        try {
          return await body(hold);
        } finally {
          active.delete(hold);
        }
      });
      tail = next.catch(() => undefined);
      return next;
    },
    async held(hold, body) {
      if (!active.has(hold)) throw new AppError("setup.attempt_conflict", {});
      return body();
    },
  };
}
export interface FirstSetupFrozen {
  attemptId: string;
  nodeId: string;
  administratorId: string;
  sourceId: string;
  environment: DeploymentEnvironment;
  request: VenueRequest;
  configurationImport?: { digest: string; newTaxpayer: boolean };
  modules: { module: string; version: string; eventId: string; request: unknown }[];
}
export type FirstSetupStatus =
  | "claimed"
  | "consumption-intent"
  | "activation-started"
  | "committed"
  | "publication"
  | "complete"
  | "abandoned"
  | "uncertain";
export type FirstSetupChange =
  | { kind: "edit"; request: VenueRequest }
  | { kind: "input"; module: string; input: unknown }
  | { kind: "import"; module: string; input: unknown }
  | { kind: "candidates"; module: string; request: unknown }
  | { kind: "publication-binding"; digest: string }
  | { kind: "checked"; module: string }
  | { kind: "committed"; result: unknown }
  | {
      kind:
        | "consumption-intent"
        | "activation-started"
        | "publication"
        | "complete"
        | "abandoned"
        | "uncertain";
    };
interface Attempt {
  frozen: FirstSetupFrozen;
  frozenDigest: string;
  revision: number;
  ownerGeneration: number;
  ownerVerifier: string;
  capabilityHash: string;
  status: FirstSetupStatus;
  consumptionIntent: boolean;
  inputs: Record<string, unknown>;
  result: unknown;
  history: { kind: string; revision: number; ownerGeneration: number }[];
}
export interface FirstSetupState extends Attempt {
  version: 1;
  venueDir: string;
  stateDir: string;
  previous: Attempt[];
}
export interface FirstSetupMarker {
  version: 1;
  attemptId: string;
  venueDir: string;
  stateDir: string;
  status: "claiming" | "active" | "complete" | "abandoned";
}
export interface FirstSetupStore {
  read(): Promise<FirstSetupState | null>;
  readResumable(): Promise<{ state: FirstSetupState; publicationComplete: boolean } | null>;
  claim(
    frozen: FirstSetupFrozen,
    ownerVerifier: string,
    capabilityHash: string,
    hold?: FirstSetupHold,
  ): Promise<FirstSetupState>;
  update(
    attemptId: string,
    revision: number,
    change: FirstSetupChange,
    hold?: FirstSetupHold,
  ): Promise<FirstSetupState>;
}
export const FIRST_SETUP_HOST_FILES = [
  FLOWS_DIR,
  RECORDS_DIR,
  "first-setup-deleting.json",
] as const;
export function isFirstSetupHostPath(path: string): boolean {
  return FIRST_SETUP_HOST_FILES.some((name) => path === name || path.startsWith(`${name}/`));
}
const STATE_LIMIT = 1024 * 1024;
const HASH = /^[a-f0-9]{64}$/;
const VERIFIER = /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}$/;
function invalid(): never {
  throw new AppError("setup.attempt_invalid", {});
}
function conflict(): never {
  throw new AppError("setup.attempt_conflict", {});
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function keys(
  value: unknown,
  allowed: readonly string[],
  required = allowed,
): value is Record<string, unknown> {
  return (
    record(value) &&
    Object.keys(value).every((key) => allowed.includes(key)) &&
    required.every((key) => Object.hasOwn(value, key))
  );
}
function publicValue(value: unknown, depth = 0): void {
  if (depth > 30) invalid();
  if (value === null || typeof value === "boolean" || typeof value === "string") return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (Array.isArray(value)) {
    for (const item of value) publicValue(item, depth + 1);
    return;
  }
  if (!record(value)) invalid();
  for (const [key, item] of Object.entries(value)) {
    if (
      /password|passphrase|private|pkcs8|secret|credential|capability|nonceHash|^trust$|^current$|^pin$|^seed$|^__proto__$|^constructor$|^prototype$/i.test(
        key,
      )
    )
      invalid();
    publicValue(item, depth + 1);
  }
}
function validateFrozen(value: unknown): asserts value is FirstSetupFrozen {
  if (
    !keys(
      value,
      [
        "configurationImport",
        "attemptId",
        "nodeId",
        "administratorId",
        "sourceId",
        "environment",
        "request",
        "modules",
      ],
      ["attemptId", "nodeId", "administratorId", "sourceId", "environment", "request", "modules"],
    ) ||
    ![value.attemptId, value.nodeId, value.administratorId].every(
      (id) => typeof id === "string" && isUuid(id),
    ) ||
    value.sourceId !== `first-setup:${String(value.attemptId)}` ||
    !["production", "preproduction"].includes(String(value.environment)) ||
    !Array.isArray(value.modules) ||
    value.modules.length > 100
  )
    invalid();
  if (
    value.configurationImport !== undefined &&
    (!keys(value.configurationImport, ["digest", "newTaxpayer"]) ||
      typeof value.configurationImport.digest !== "string" ||
      !HASH.test(value.configurationImport.digest) ||
      typeof value.configurationImport.newTaxpayer !== "boolean")
  )
    invalid();
  const request = value.request;
  if (
    !keys(
      request,
      [
        "country",
        "taxId",
        "legalName",
        "taxpayerDomicile",
        ...VENUE_FIELDS,
        "seriesCode",
        "fullSeriesCode",
        "staffLanguage",
        "correctiveSeriesCode",
        "fullCorrectiveSeriesCode",
        "admin",
      ],
      [
        "country",
        "taxId",
        "legalName",
        ...VENUE_FIELDS,
        "seriesCode",
        "correctiveSeriesCode",
        "admin",
      ],
    ) ||
    !keys(
      request.admin,
      ["displayName", "email", "pinHash", "passwordHash", "firstNames", "lastNames", "locale"],
      ["displayName", "email", "pinHash", "passwordHash"],
    ) ||
    !VERIFIER.test(String(request.admin.pinHash)) ||
    !VERIFIER.test(String(request.admin.passwordHash))
  )
    invalid();
  if (request.staffLanguage !== undefined && !isStarterStaffLanguage(request.staffLanguage))
    invalid();
  const admin = { ...request.admin };
  delete admin.pinHash;
  delete admin.passwordHash;
  publicValue({ ...request, admin });
  if (
    !Array.isArray(request.invoiceLocales) ||
    !request.invoiceLocales.length ||
    [
      request.country,
      request.taxId,
      request.legalName,
      request.seriesCode,
      request.correctiveSeriesCode,
      admin.displayName,
      admin.email,
    ].some((text) => typeof text !== "string" || text.trim() === "")
  )
    invalid();
  const names = new Set<string>();
  const events = new Set<string>();
  for (const module of value.modules) {
    if (
      !keys(module, ["module", "version", "eventId", "request"]) ||
      typeof module.module !== "string" ||
      !/^[a-z][a-z0-9-]*$/.test(module.module) ||
      typeof module.version !== "string" ||
      !module.version ||
      module.version.length > 128 ||
      /\s/.test(module.version) ||
      typeof module.eventId !== "string" ||
      !isUuid(module.eventId) ||
      names.has(module.module) ||
      events.has(module.eventId)
    )
      invalid();
    names.add(module.module);
    events.add(module.eventId);
    publicValue(module.request);
  }
}
function frozenDigest(frozen: FirstSetupFrozen): string {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : record(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, sorted(value[key])]),
          )
        : value;
  return createHash("sha256")
    .update(JSON.stringify(sorted(frozen)))
    .digest("hex");
}
const ATTEMPT_KEYS = [
  "frozen",
  "frozenDigest",
  "revision",
  "ownerGeneration",
  "ownerVerifier",
  "capabilityHash",
  "status",
  "consumptionIntent",
  "inputs",
  "result",
  "history",
];
function validateAttempt(value: unknown): asserts value is Attempt {
  if (
    !keys(value, ATTEMPT_KEYS) ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 ||
    !Number.isSafeInteger(value.ownerGeneration) ||
    Number(value.ownerGeneration) < 1 ||
    !HASH.test(String(value.capabilityHash)) ||
    !VERIFIER.test(String(value.ownerVerifier)) ||
    ![
      "claimed",
      "consumption-intent",
      "activation-started",
      "committed",
      "publication",
      "complete",
      "abandoned",
      "uncertain",
    ].includes(String(value.status)) ||
    typeof value.consumptionIntent !== "boolean" ||
    !Array.isArray(value.history) ||
    value.history.length !== value.revision ||
    !record(value.inputs)
  )
    invalid();
  validateFrozen(value.frozen);
  if (value.frozenDigest !== frozenDigest(value.frozen)) invalid();
  if (value.ownerVerifier !== value.frozen.request.admin.passwordHash) invalid();
  for (const [index, event] of value.history.entries()) {
    if (
      !keys(event, ["kind", "revision", "ownerGeneration"]) ||
      event.revision !== index + 1 ||
      !Number.isSafeInteger(event.ownerGeneration) ||
      Number(event.ownerGeneration) < 1 ||
      Number(event.ownerGeneration) > Number(value.ownerGeneration) ||
      ![
        "claim",
        "edit",
        "input",
        "import",
        "candidates",
        "publication-binding",
        "checked",
        "consumption-intent",
        "activation-started",
        "committed",
        "publication",
        "complete",
        "abandoned",
        "uncertain",
      ].includes(String(event.kind))
    )
      invalid();
  }
  if (
    value.history[0]?.kind !== "claim" ||
    value.consumptionIntent !== value.history.some((event) => event.kind === "consumption-intent")
  )
    invalid();
  publicValue(value.inputs);
  publicValue(value.result);
}
/** The state folder's setup record, parsed; null when there is none. One that cannot be read or parsed throws. */
export async function readFirstSetupRecord(
  venueDir: string,
  stateDir: string,
): Promise<FirstSetupState | null> {
  const value = await readSetupFlowRecord(stateDir);
  return value === null ? null : parseState(value.attempt, venueDir, stateDir);
}

export function parseState(value: unknown, venueDir: string, stateDir: string): FirstSetupState {
  if (
    !keys(value, ["version", "venueDir", "stateDir", "previous", ...ATTEMPT_KEYS]) ||
    value.version !== 1 ||
    value.venueDir !== venueDir ||
    value.stateDir !== stateDir ||
    !Array.isArray(value.previous)
  )
    invalid();
  validateAttempt(Object.fromEntries(ATTEMPT_KEYS.map((key) => [key, value[key]])));
  for (const old of value.previous) validateAttempt(old);
  return value as unknown as FirstSetupState;
}
function markerStatus(state: FirstSetupState): FirstSetupMarker["status"] {
  return state.status === "complete"
    ? "complete"
    : state.status === "abandoned"
      ? "abandoned"
      : "active";
}
async function canonicalDirectory(path: string): Promise<string> {
  const absolute = resolve(path);
  try {
    if ((await lstat(absolute)).isSymbolicLink()) invalid();
    return await realpath(absolute);
  } catch (error) {
    if (!(
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      ["ENOENT", "ENOTDIR"].includes(String(error.code))
    ))
      throw error;
    return join(await canonicalDirectory(dirname(absolute)), basename(absolute));
  }
}
export async function inspectFirstSetupMarker(
  venueDir: string,
  stateDir: string,
): Promise<FirstSetupMarker | null> {
  const venue = await canonicalDirectory(venueDir);
  const stateRoot = await canonicalDirectory(stateDir);
  const state = await readFirstSetupRecord(venue, stateRoot);
  return state === null
    ? null
    : {
        version: 1,
        attemptId: state.frozen.attemptId,
        venueDir: venue,
        stateDir: stateRoot,
        status: markerStatus(state),
      };
}
export async function assertVenueFirstSetupAllowed(
  venueDir: string,
  stateDir: string,
): Promise<void> {
  await assertNoStartAgainDeletion(venueDir);
  const state = await readFirstSetupRecord(
    await canonicalDirectory(venueDir),
    await canonicalDirectory(stateDir),
  );
  assertOtherSetupAllowed(state);
}
/** The guard adopt and provision take before they write into the venue folder. */
export async function assertOtherFirstSetupAllowed(
  venueDir: string,
  store: Pick<FirstSetupStore, "read">,
): Promise<void> {
  await assertNoStartAgainDeletion(venueDir);
  assertOtherSetupAllowed(await store.read());
}
export function assertOtherSetupAllowed(state: FirstSetupState | null): void {
  if (
    state === null ||
    state.status === "complete" ||
    (state.status === "abandoned" && !state.consumptionIntent)
  )
    return;
  if (state.consumptionIntent) throw new AppError("setup.attempt_uncertain", {});
  conflict();
}
export function createFirstSetupStore(options: {
  venueDir: string;
  stateDir: string;
  coordinator: FirstSetupCoordinator;
}): FirstSetupStore {
  let venueDir = resolve(options.venueDir);
  let stateDir = resolve(options.stateDir);
  let roots: Promise<void> | undefined;
  const bindRoots = async () => {
    await (roots ??= (async () => {
      venueDir = await canonicalDirectory(options.venueDir);
      stateDir = await canonicalDirectory(options.stateDir);
    })());
  };
  const read = async () => {
    await bindRoots();
    return readFirstSetupRecord(
      await canonicalDirectory(venueDir),
      await canonicalDirectory(stateDir),
    );
  };
  const readResumable = async () => {
    const state = await read();
    return state === null
      ? null
      : { state, publicationComplete: markerStatus(state) === "complete" };
  };
  const inside = <T>(hold: FirstSetupHold | undefined, body: () => Promise<T>) =>
    hold === undefined ? options.coordinator.run(body) : options.coordinator.held(hold, body);
  const persist = async (state: FirstSetupState) => {
    await assertNoStartAgainDeletion(venueDir);
    parseState(state, venueDir, stateDir);
    await updateSetupFlowSection(stateDir, "attempt", () => state);
    return structuredClone(state);
  };
  return {
    read,
    readResumable,
    claim(frozen, ownerVerifier, capabilityHash, hold) {
      return inside(hold, async () => {
        await bindRoots();
        await assertNoStartAgainDeletion(venueDir);
        validateFrozen(frozen);
        if (ownerVerifier !== frozen.request.admin.passwordHash || !HASH.test(capabilityHash))
          invalid();
        const old = await read();
        assertOtherSetupAllowed(old);
        if (old?.status === "complete") conflict();
        const previous =
          old === null
            ? []
            : [
                ...old.previous,
                Object.fromEntries(
                  ATTEMPT_KEYS.map((key) => [key, old[key as keyof FirstSetupState]]),
                ) as unknown as Attempt,
              ];
        const allIds = new Set(
          previous.flatMap((attempt) => [
            attempt.frozen.attemptId,
            attempt.frozen.nodeId,
            attempt.frozen.administratorId,
            ...attempt.frozen.modules.map((module) => module.eventId),
          ]),
        );
        if (
          [
            frozen.attemptId,
            frozen.nodeId,
            frozen.administratorId,
            ...frozen.modules.map((module) => module.eventId),
          ].some((id) => allIds.has(id))
        )
          conflict();
        const state: FirstSetupState = {
          version: 1,
          venueDir,
          stateDir,
          frozen: structuredClone(frozen),
          frozenDigest: frozenDigest(frozen),
          revision: 1,
          ownerGeneration: 1,
          ownerVerifier,
          capabilityHash,
          status: "claimed",
          consumptionIntent: false,
          inputs: {},
          result: null,
          history: [{ kind: "claim", revision: 1, ownerGeneration: 1 }],
          previous,
        };
        if (Buffer.byteLength(JSON.stringify(state)) > STATE_LIMIT) invalid();
        return persist(state);
      });
    },
    update(attemptId, revision, change, hold) {
      return inside(hold, async () => {
        const state = (await readResumable())?.state ?? null;
        if (state === null || state.frozen.attemptId !== attemptId || state.revision !== revision)
          conflict();
        const allowed =
          change.kind === "edit"
            ? ["kind", "request"]
            : change.kind === "input" || change.kind === "import"
              ? ["kind", "module", "input"]
              : change.kind === "candidates"
                ? ["kind", "module", "request"]
                : change.kind === "publication-binding"
                  ? ["kind", "digest"]
                  : change.kind === "checked"
                    ? ["kind", "module"]
                    : change.kind === "committed"
                      ? ["kind", "result"]
                      : ["kind"];
        if (!keys(change, allowed)) invalid();
        if (state.status === "complete" || state.status === "abandoned") conflict();
        switch (change.kind) {
          case "edit":
            if (
              state.status !== "claimed" ||
              state.frozen.modules.some((module) => module.request !== null)
            )
              conflict();
            state.frozen.request = structuredClone(change.request);
            state.frozenDigest = frozenDigest(state.frozen);
            state.ownerVerifier = change.request.admin.passwordHash;
            state.inputs = {};
            break;
          case "publication-binding":
            if (
              state.status !== "consumption-intent" ||
              Object.hasOwn(state.inputs, "$publication")
            )
              conflict();
            if (!HASH.test(change.digest)) invalid();
            state.inputs["$publication"] = { digest: change.digest };
            break;
          case "candidates": {
            if (state.status !== "claimed") conflict();
            const selected = state.frozen.modules.find((module) => module.module === change.module);
            if (selected === undefined) invalid();
            if (selected.request !== null) conflict();
            publicValue(change.request);
            selected.request = structuredClone(change.request);
            state.frozenDigest = frozenDigest(state.frozen);
            break;
          }
          case "import":
            if (state.status !== "consumption-intent" || Object.hasOwn(state.inputs, change.module))
              conflict();
            if (
              !state.frozen.modules.some(
                (module) => module.module === change.module && module.request !== null,
              )
            )
              invalid();
            publicValue(change.input);
            state.inputs[change.module] = structuredClone(change.input);
            break;
          case "input":
          case "checked":
            if (state.status !== "claimed") conflict();
            if (!state.frozen.modules.some((module) => module.module === change.module)) invalid();
            if (change.kind === "input") {
              publicValue(change.input);
              state.inputs[change.module] = structuredClone(change.input);
            }
            break;
          case "consumption-intent":
            if (state.status !== "claimed") conflict();
            state.consumptionIntent = true;
            state.status = change.kind;
            break;
          case "activation-started":
            if (state.status !== "consumption-intent") conflict();
            state.status = change.kind;
            break;
          case "committed":
            if (state.status !== "activation-started") conflict();
            publicValue(change.result);
            state.result = structuredClone(change.result);
            state.status = change.kind;
            break;
          case "publication":
            if (state.status !== "committed") conflict();
            state.status = change.kind;
            break;
          case "complete":
            if (state.status !== "publication") throw new AppError("setup.attempt_uncertain", {});
            state.status = change.kind;
            break;
          case "abandoned":
          case "uncertain":
            state.status = change.kind;
            break;
          default:
            invalid();
        }
        state.revision++;
        state.history.push({
          kind: change.kind,
          revision: state.revision,
          ownerGeneration: state.ownerGeneration,
        });
        return persist(state);
      });
    },
  };
}
