import { isDeepStrictEqual as equal } from "node:util";
import { AppError } from "@waitron/shared";
import { initialSetupFor, type WaitronModule } from "@waitron/module";
import type { Database } from "@waitron/db";
import {
  readSetupFlowRecord,
  updateSetupFlowSection,
  type SetupFlowRecord,
} from "./setup-flow-record.js";
import type {
  FirstSetupState,
  FirstSetupHold,
  FirstSetupStore,
  FirstSetupCoordinator,
} from "./first-setup-state.js";
import type { createFirstSetupOwner, FirstSetupOwnerAttempt } from "./first-setup-owner.js";
import { firstSetupModuleContext } from "./first-setup-module-context.js";
import { firstFiscalPublicDigest } from "./first-setup-public-digest.js";
import {
  firstSetupFrozenDigest,
  readFirstSetupStagedKey,
  type createFirstSetupNodeKeys,
  type StagedNodeKey,
} from "./first-setup-node-key.js";
import "./errors.js";

export interface RecoveryDeliveryReference {
  module: string;
  stageId: string;
  inputDigest: string;
  bindingDigest: string;
  documentDigest: string;
}
export interface RecoveryDeliveryInput extends RecoveryDeliveryReference {
  statement: unknown;
}
interface Manifest extends RecoveryDeliveryInput {
  version: 1;
  kind: "recovery-key-delivery";
  attemptId: string;
  revision: number;
  ownerGeneration: number;
  frozenDigest: string;
  stage: StagedNodeKey;
}
interface Options {
  stateDir: string;
  store: FirstSetupStore;
  coordinator: FirstSetupCoordinator;
  owner: ReturnType<typeof createFirstSetupOwner>;
  keys: ReturnType<typeof createFirstSetupNodeKeys>;
  modules: readonly WaitronModule[];
}
const limit = 16384;
function refuse(): never {
  throw new AppError("setup.not_ready", {});
}
function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
function reference(value: unknown): asserts value is RecoveryDeliveryInput {
  if (
    !exact(value, [
      "module",
      "stageId",
      "inputDigest",
      "bindingDigest",
      "documentDigest",
      "statement",
    ]) ||
    typeof value.module !== "string" ||
    !/^[a-z][a-z0-9-]{0,127}$/.test(value.module) ||
    typeof value.stageId !== "string" ||
    !/^[a-f0-9-]{36}$/.test(value.stageId) ||
    [value.inputDigest, value.bindingDigest, value.documentDigest].some(
      (digest) => typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest),
    )
  )
    refuse();
}
function seat(state: FirstSetupState, module: string, modules: readonly WaitronModule[]) {
  const frozen = state.frozen.modules.find((entry) => entry.module === module),
    installed = modules.find((entry) => entry.name === module),
    contribution = initialSetupFor(modules, module);
  if (
    frozen === undefined ||
    frozen.version !== installed?.version ||
    contribution?.recoveryDocument === undefined
  )
    refuse();
  return contribution;
}
function readManifest(
  value: unknown,
  state: FirstSetupState,
  module: string,
  modules: readonly WaitronModule[],
): Manifest | null {
  if (value === null) return null;
  if (
    !exact(value, [
      "version",
      "kind",
      "module",
      "stageId",
      "inputDigest",
      "bindingDigest",
      "documentDigest",
      "statement",
      "attemptId",
      "revision",
      "ownerGeneration",
      "frozenDigest",
      "stage",
    ]) ||
    value.version !== 1 ||
    value.kind !== "recovery-key-delivery" ||
    value.module !== module ||
    value.attemptId !== state.frozen.attemptId ||
    value.frozenDigest !== firstSetupFrozenDigest(state) ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 ||
    Number(value.revision) > state.revision ||
    !Number.isSafeInteger(value.ownerGeneration) ||
    Number(value.ownerGeneration) < 1 ||
    Number(value.ownerGeneration) > state.ownerGeneration
  )
    refuse();
  const input = Object.fromEntries(
    ["module", "stageId", "inputDigest", "bindingDigest", "documentDigest", "statement"].map(
      (key) => [key, value[key]],
    ),
  );
  reference(input);
  const manifest = value as unknown as Manifest;
  readFirstSetupStagedKey(manifest.stage, state);
  if (
    manifest.stage.stageId !== manifest.stageId ||
    manifest.stage.nodeId !== state.frozen.nodeId ||
    manifest.inputDigest !== firstFiscalPublicDigest(state.inputs[module]) ||
    manifest.bindingDigest !== firstFiscalPublicDigest(manifest.statement)
  )
    refuse();
  const contribution = seat(state, module, modules),
    context = firstSetupModuleContext(state, module);
  if (
    !equal(
      contribution.recoveryDocument!(context, contribution.inspect(context, state.inputs[module]), {
        ...manifest,
        stage: { nodeId: manifest.stage.nodeId, name: manifest.stage.masterKeyName },
        identity: {
          taxpayerName: state.frozen.request.legalName,
          venueName: state.frozen.request.name,
        },
      }),
      manifest.statement,
    )
  )
    refuse();
  return manifest;
}
export function readFirstSetupRecoveryDeliverySnapshot(
  module: string,
  state: FirstSetupState,
  originals: readonly { name: string; bytes: Uint8Array | null }[],
  modules: readonly WaitronModule[],
) {
  const bytes = originals.find((entry) => entry.name === "state/flows/setup/record.json")?.bytes;
  if (bytes == null) return null;
  if (bytes.length > 1024 * 1024) refuse();
  let value: unknown;
  try {
    value = (JSON.parse(Buffer.from(bytes).toString("utf8")) as SetupFlowRecord)
      .recoveryManifests?.[module];
  } catch {
    return refuse();
  }
  if (value === undefined) return null;
  if (Buffer.byteLength(JSON.stringify(value)) > limit) refuse();
  return readManifest(value, state, module, modules);
}
export function createFirstSetupRecoveryDelivery(options: Options) {
  const inside = <T>(
    hold: FirstSetupHold | undefined,
    run: (held: FirstSetupHold) => Promise<T>,
  ) =>
    hold === undefined
      ? options.coordinator.run(run)
      : options.coordinator.held(hold, () => run(hold));
  const read = async (state: FirstSetupState, module: string) => {
    const value = (await readSetupFlowRecord(options.stateDir))?.recoveryManifests?.[module];
    if (value !== undefined && Buffer.byteLength(JSON.stringify(value)) > limit)
      throw new AppError("setup.attempt_invalid", {});
    return readManifest(value === undefined ? null : value, state, module, options.modules);
  };
  return {
    registerRecoveryDocumentDelivery(
      owner: FirstSetupOwnerAttempt,
      supplied: RecoveryDeliveryInput,
      hold?: FirstSetupHold,
    ) {
      return inside(hold, async (held) => {
        const state = await options.owner.authorize(owner);
        reference(supplied);
        if (
          state.status !== "consumption-intent" ||
          !state.consumptionIntent ||
          !Object.hasOwn(state.inputs, supplied.module)
        )
          refuse();
        const stage = await options.keys.readStage(owner, held),
          contribution = seat(state, supplied.module, options.modules),
          context = firstSetupModuleContext(state, supplied.module);
        if (
          stage.stageId !== supplied.stageId ||
          supplied.inputDigest !== firstFiscalPublicDigest(state.inputs[supplied.module]) ||
          supplied.bindingDigest !== firstFiscalPublicDigest(supplied.statement)
        )
          refuse();
        const statement = contribution.recoveryDocument!(
          context,
          contribution.inspect(context, state.inputs[supplied.module]),
          {
            ...supplied,
            stage: { nodeId: stage.nodeId, name: stage.masterKeyName },
            identity: {
              taxpayerName: state.frozen.request.legalName,
              venueName: state.frozen.request.name,
            },
          },
        );
        if (!equal(statement, supplied.statement)) refuse();
        const manifest: Manifest = {
          ...structuredClone(supplied),
          statement: structuredClone(statement),
          version: 1,
          kind: "recovery-key-delivery",
          attemptId: state.frozen.attemptId,
          revision: state.revision,
          ownerGeneration: state.ownerGeneration,
          frozenDigest: firstSetupFrozenDigest(state),
          stage,
        };
        const prior = await read(state, supplied.module);
        if (
          prior !== null &&
          prior.stage.stageId === stage.stageId &&
          !equal(
            { ...prior, revision: manifest.revision, ownerGeneration: manifest.ownerGeneration },
            manifest,
          )
        )
          refuse();
        await updateSetupFlowSection(options.stateDir, "recoveryManifests", (current) => ({
          ...current,
          [supplied.module]: manifest,
        }));
      });
    },
    checkDelivery(owner: FirstSetupOwnerAttempt, module: string, hold?: FirstSetupHold) {
      return inside(hold, async (held) => {
        const state = await options.owner.authorize(owner);
        const manifest = await read(state, module);
        if (
          manifest === null ||
          manifest.revision !== state.revision ||
          manifest.ownerGeneration !== state.ownerGeneration ||
          !equal(manifest.stage, await options.keys.readStage(owner, held))
        )
          refuse();
      });
    },
    install(
      db: Database,
      state: FirstSetupState,
      owner: FirstSetupOwnerAttempt,
      module: string,
      hold: FirstSetupHold,
    ) {
      return inside(hold, async (held) => {
        await options.owner.authorize(owner);
        const manifest = await read(state, module);
        if (manifest === null) refuse();
        await options.keys.installStagedNodeKey(db, state, manifest.stage, held);
      });
    },
  };
}
