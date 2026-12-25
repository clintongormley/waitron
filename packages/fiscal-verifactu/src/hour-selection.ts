import { WAITRON_ID_SISTEMA } from "./software.js";
import {
  readOperationAuthority,
  type OperationAuthority,
  type OperationBinding,
  type ModuleOperationHost,
  type OperationOperator,
} from "@waitron/module";
import { AppError } from "@waitron/shared";
import "./errors.js";
import { canSelectHour, clockRefusal, STEP_MS, type HourClockDecision } from "./hour-clock.js";
import { projectHourHistory, type HourHistorySource, type HourScope } from "./hour-history.js";
import {
  decodeMinuteIdentity,
  encodeMinuteIdentity,
  isMinuteSeriesBases,
  isMinuteIdentity,
} from "./hour-identity.js";

export interface HourSelectionFacts {
  readonly scope: HourScope;
  readonly bases: readonly { readonly code: string; readonly purpose: string }[];
  readonly contextKey: string;
  readonly waitKey?: string;
  readonly clock: HourClockDecision;
  readonly history: readonly HourHistorySource[];
}
export type HourSelectionStore = NonNullable<ModuleOperationHost["withPreparationState"]>;
interface SelectionRequest {
  binding: OperationBinding;
  authority: OperationAuthority;
  comparisonId: string;
  /** The person proved on the page confirmed the time the clock check admitted. */
  confirmed?: true;
}
type BareRequest = Omit<SelectionRequest, "comparisonId" | "confirmed">;
interface EntryBase {
  softwareId: string;
  operatorId: OperationOperator;
  binding: OperationBinding;
  scope: HourScope;
  bases: HourSelectionFacts["bases"];
  contextKey: string;
  continuationKey?: string;
}
interface Intent extends EntryBase {
  references: readonly string[];
  kind: "intent";
  identity: string;
  issuedAt: string;
  /**
   * The boot id and uptime read just after the box clock reading the select admitted, which
   * `wallMs` holds.
   */
  boot?: SelectBoot;
}
export interface SelectBoot {
  bootId: string;
  uptimeMs: number;
  wallMs: number;
  /** The person confirmed the time of the reading `wallMs` came from. */
  confirmed?: true;
}
/** The box's time `kept` carries forward to `boot`'s uptime: none after a restart, or once the
 * wall clock has moved against the uptime as a step does. */
export function keptInstantMs(
  kept: { bootId: string | null; uptimeMs: number; wallMs: number } | undefined,
  boot: Omit<SelectBoot, "wallMs">,
  wallMs: number,
): number | undefined {
  if (
    kept === undefined ||
    kept.bootId !== boot.bootId ||
    !(Number.isFinite(kept.uptimeMs) && kept.uptimeMs >= 0)
  )
    return undefined;
  const instantMs = kept.wallMs + boot.uptimeMs - kept.uptimeMs;
  return Math.abs(wallMs - instantMs) <= STEP_MS ? instantMs : undefined;
}
interface Wait extends EntryBase {
  kind: "wait";
  targetMs: number;
}
interface Resumption extends Omit<Intent, "kind"> {
  kind: "resume";
  fromContextKey: string;
  documentBinding: string;
}
type Entry = Intent | Wait | Resumption;
const MINUTE_MS = 60_000;
export const WAIT_BOUND_MS = 150_000;
const SETTLE_MS = 90_000;
const WAIT_REUSE_MS = 60_000;
const EPOCH_MS = Date.parse("2026-01-01T00:00:00Z");
const END_MS = EPOCH_MS + 32 ** 5 * MINUTE_MS;
function refuse(
  reason: string,
  wait?: { allowedFromMs: number; remainingMs: number; recheckInMs: number },
): never {
  throw new AppError("sif.allocation_invalid", { reason, ...wait });
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
function validBinding(value: unknown): value is OperationBinding {
  return (
    record(value) &&
    ["module", "action", "eventId", "sourceId", "targetNodeId"].every((key) => text(value[key]))
  );
}
function ordered(bases: HourSelectionFacts["bases"]) {
  return bases
    .map(({ code, purpose }) => ({ code, purpose }))
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}
function validBases(value: unknown): value is HourSelectionFacts["bases"] {
  return (
    Array.isArray(value) &&
    value.every(
      (base) => record(base) && typeof base.code === "string" && typeof base.purpose === "string",
    ) &&
    isMinuteSeriesBases(value)
  );
}
function validScope(value: unknown): value is HourScope {
  return (
    record(value) &&
    text(value.taxpayerNif) &&
    (value.environment === "production" || value.environment === "preproduction")
  );
}
function parseState(value: unknown): Entry[] {
  if (value === null) return [];
  if (!record(value) || value.version !== 1 || !Array.isArray(value.entries))
    return refuse("history_invalid");
  const keys = new Set<string>();
  for (const entry of value.entries) {
    if (
      !record(entry) ||
      !validBinding(entry.binding) ||
      !(
        text(entry.operatorId) ||
        (record(entry.operatorId) &&
          entry.operatorId.kind === "recovery-key" &&
          Object.keys(entry.operatorId).length === 3 &&
          entry.operatorId.nodeId === entry.binding.targetNodeId &&
          entry.operatorId.eventId === entry.binding.eventId)
      ) ||
      !validScope(entry.scope) ||
      !validBases(entry.bases) ||
      !text(entry.contextKey) ||
      (entry.continuationKey !== undefined && !text(entry.continuationKey)) ||
      !text(entry.softwareId)
    )
      return refuse("history_invalid");
    if (entry.kind === "intent" || entry.kind === "resume") {
      if (
        !Array.isArray(entry.references) ||
        !entry.references.every(text) ||
        !isMinuteIdentity(entry.identity) ||
        typeof entry.issuedAt !== "string" ||
        !Number.isFinite(Date.parse(entry.issuedAt)) ||
        Date.parse(entry.issuedAt) < EPOCH_MS ||
        Date.parse(entry.issuedAt) >= END_MS ||
        encodeMinuteIdentity(Date.parse(entry.issuedAt)) !== entry.identity ||
        (entry.boot !== undefined &&
          !(
            record(entry.boot) &&
            text(entry.boot.bootId) &&
            Number.isFinite(entry.boot.uptimeMs) &&
            (entry.boot.uptimeMs as number) >= 0 &&
            Number.isFinite(entry.boot.wallMs) &&
            (entry.boot.confirmed === undefined || entry.boot.confirmed === true)
          ))
      )
        return refuse("history_invalid");
      if (
        entry.kind === "resume" &&
        (!text(entry.fromContextKey) ||
          entry.fromContextKey === entry.contextKey ||
          !text(entry.continuationKey) ||
          typeof entry.documentBinding !== "string" ||
          !/^[a-f0-9]{64}$/.test(entry.documentBinding))
      )
        return refuse("history_invalid");
    } else if (entry.kind === "wait") {
      if (
        !Number.isSafeInteger(entry.targetMs) ||
        (entry.targetMs as number) < EPOCH_MS ||
        (entry.targetMs as number) > END_MS ||
        (entry.targetMs as number) % MINUTE_MS !== 0
      )
        return refuse("history_invalid");
    } else return refuse("history_invalid");
    const key = entryKey(entry as unknown as Entry);
    if (keys.has(key)) return refuse("history_invalid");
    keys.add(key);
  }
  return structuredClone(value.entries) as Entry[];
}
function entryKey(entry: Entry) {
  return JSON.stringify([
    entry.binding.module,
    entry.binding.eventId,
    entry.kind,
    ...(entry.kind === "resume" ? [entry.contextKey] : []),
    ...(entry.kind === "wait" ? [entry.targetMs] : []),
  ]);
}
export function conflictPreparationStatus(
  values: readonly unknown[],
  binding: OperationBinding,
): { kind: "none" | "restart-required" } {
  let selected = false;
  for (const value of values)
    for (const entry of parseState(value)) {
      if (entry.binding.module !== binding.module || entry.binding.eventId !== binding.eventId)
        continue;
      if (
        entry.binding.action !== binding.action ||
        entry.binding.sourceId !== binding.sourceId ||
        entry.binding.targetNodeId !== binding.targetNodeId
      )
        return refuse("event_mismatch");
      if (entry.kind !== "wait") selected = true;
    }
  return { kind: selected ? "restart-required" : "none" };
}
export function publicHourSelectionHistory(values: readonly unknown[]): HourHistorySource {
  return {
    reference: "prepared-hours",
    complete: true,
    records: [
      ...values.flatMap((value) =>
        parseState(value)
          .filter((entry): entry is Intent => entry.kind === "intent")
          .map((entry) => ({
            taxpayerNif: entry.scope.taxpayerNif,
            environment: entry.scope.environment,
            reference: `intent/${entry.binding.module}/${entry.binding.eventId}`,
            kind: "intent",
            softwareId: entry.softwareId,
            nodeId: entry.binding.targetNodeId,
            identity: entry.identity,
            recordedAtMs: Date.parse(entry.issuedAt),
          })),
      ),
    ],
  };
}
function fingerprint(entry: EntryBase): string {
  return JSON.stringify([
    entry.binding.module,
    entry.binding.action,
    entry.binding.eventId,
    entry.binding.sourceId,
    entry.binding.targetNodeId,
    entry.scope.taxpayerNif,
    entry.scope.environment,
    ordered(entry.bases),
    entry.contextKey,
    entry.continuationKey ?? null,
    entry.softwareId,
    typeof entry.operatorId === "string"
      ? entry.operatorId
      : [entry.operatorId.kind, entry.operatorId.nodeId, entry.operatorId.eventId],
  ]);
}
function material(intent: Intent) {
  const selected = { status: "selected" as const, ...structuredClone(intent) };
  delete selected.boot;
  return selected;
}

function resumedIntent(entries: readonly Entry[]) {
  const original = entries.find((entry): entry is Intent => entry.kind === "intent");
  const resumptions = entries.filter((entry): entry is Resumption => entry.kind === "resume");
  let intent = original;
  for (const resumed of resumptions) {
    if (
      intent === undefined ||
      resumed.fromContextKey !== intent.contextKey ||
      fingerprint({ ...resumed, contextKey: intent.contextKey }) !== fingerprint(intent) ||
      resumed.documentBinding !== resumptions[0]!.documentBinding ||
      resumed.identity !== intent.identity ||
      resumed.issuedAt !== intent.issuedAt ||
      JSON.stringify([...resumed.references].sort()) !==
        JSON.stringify([...intent.references].sort())
    )
      return refuse("history_invalid");
    intent = { ...intent, contextKey: resumed.contextKey };
  }
  return intent;
}

/** Every recorded entry once, refusing `history_invalid` where two copies of one disagree or an
 * event's resumptions do not follow from its intent. */
function retainedEntries(state: { readonly value: unknown; readonly history: unknown }): Entry[] {
  if (!Array.isArray(state.history)) return refuse("history_invalid");
  const retained = new Map<string, Entry>();
  for (const value of [state.value, ...state.history]) {
    for (const entry of parseState(value)) {
      const key = entryKey(entry);
      const prior = retained.get(key);
      const detail = (value: Entry) =>
        JSON.stringify([
          fingerprint(value),
          value.kind !== "wait"
            ? [value.identity, value.issuedAt, [...value.references].sort()]
            : value.targetMs,
          ...(value.kind === "resume" ? [value.fromContextKey, value.documentBinding] : []),
        ]);
      if (prior !== undefined && detail(prior) !== detail(entry)) return refuse("history_invalid");
      retained.set(key, entry);
    }
  }
  const entries = [...retained.values()];
  const events = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.binding.module, entry.binding.eventId]);
    const group = events.get(key) ?? [];
    group.push(entry);
    events.set(key, group);
  }
  for (const group of events.values()) resumedIntent(group);
  return entries;
}

/** When the hour already chosen for `binding`'s event was issued, if one was. */
export function chosenHourIssuedAtMs(
  state: { readonly value: unknown; readonly history: unknown },
  binding: OperationBinding,
): number | undefined {
  const intent = chosenIntent(state, binding);
  return intent === undefined ? undefined : Date.parse(intent.issuedAt);
}
function chosenIntent(
  state: { readonly value: unknown; readonly history: unknown },
  binding: OperationBinding,
) {
  return resumedIntent(
    retainedEntries(state).filter(
      (entry) =>
        entry.binding.module === binding.module && entry.binding.eventId === binding.eventId,
    ),
  );
}

/** The boot reading the select stored with the hour chosen for `binding`'s event, if any. */
export function chosenHourBoot(
  state: { readonly value: unknown; readonly history: unknown },
  binding: OperationBinding,
): SelectBoot | undefined {
  return chosenIntent(state, binding)?.boot;
}

export function createHourSelection(options: {
  withState: HourSelectionStore;
  read(binding: OperationBinding, comparisonId?: string): Promise<HourSelectionFacts>;
  readCommitted?(binding: OperationBinding): Promise<Omit<HourSelectionFacts, "clock">>;
  monotonicNow(): number;
  /** Read right after the box clock reading this select admitted, which `wallMs` records. */
  readBoot?(): Omit<SelectBoot, "wallMs"> | undefined;
  /** Time since the setup page was last opened, on `monotonicNow`'s clock; undefined, no opening
   * is known. */
  setupWaitedMs?(): number | undefined;
  onNewIntent?(selection: ReturnType<typeof material>): void;
}) {
  // Monotonic readings are process-local; persisted waits carry only their original UTC target.
  // `counted`: every opening before that reading is already in the wait's target.
  const timers = new Map<string, { start: number; duration: number; counted?: number }>();
  const timerKey = (wait: Wait) => JSON.stringify([fingerprint(wait), wait.targetMs]);
  const perform = async (
    supplied: BareRequest & { comparisonId?: string; confirmed?: true },
    mode: "select" | "preview" | "selected" | "committed",
  ) => {
    const persist = mode === "select";
    const request = {
      ...supplied,
      binding: { ...supplied.binding },
    };
    const authorize = () => {
      const operator = readOperationAuthority(request.authority, request.binding);
      if (
        request.binding.module !== "fiscal-verifactu" ||
        !["setup", "restore", "promote", "conflict-switch"].includes(request.binding.action) ||
        operator === undefined
      )
        refuse("reauthentication_required");
      return operator!.operatorId;
    };
    const operatorId = authorize();
    if (mode === "select" && !text(request.comparisonId)) refuse("event_mismatch");
    return options.withState(request.binding, async (state) => {
      authorize();
      // Read before the box's clock is, so that an opening from here on counts as new.
      const counting = options.monotonicNow();
      const fresh: Omit<HourSelectionFacts, "clock"> & Partial<Pick<HourSelectionFacts, "clock">> =
        mode === "committed" && options.readCommitted !== undefined
          ? await options.readCommitted({ ...request.binding })
          : await options.read({ ...request.binding }, request.comparisonId);
      authorize();
      if (
        !validScope(fresh.scope) ||
        !validBases(fresh.bases) ||
        !text(fresh.contextKey) ||
        (fresh.waitKey !== undefined && !text(fresh.waitKey))
      )
        return refuse("event_mismatch");
      if (fresh.history.length === 0) return refuse("history_invalid");
      const facts = {
        ...fresh,
        scope: { ...fresh.scope },
        bases: ordered(fresh.bases),
        history: structuredClone(fresh.history),
      };
      const entries = retainedEntries(state);
      const sameEvent = entries.filter(
        (entry) =>
          entry.binding.module === request.binding.module &&
          entry.binding.eventId === request.binding.eventId,
      );
      const original = sameEvent.find((entry): entry is Intent => entry.kind === "intent");
      const intent = resumedIntent(sameEvent);
      if (["selected", "committed"].includes(mode) && intent === undefined)
        return refuse("reservation_missing");
      const base: EntryBase = {
        softwareId: WAITRON_ID_SISTEMA,
        operatorId,
        binding: request.binding,
        scope: facts.scope,
        bases: facts.bases,
        contextKey: facts.contextKey,
        ...(facts.waitKey === undefined ? {} : { continuationKey: facts.waitKey }),
      };
      if (
        sameEvent
          .filter((entry) => entry.kind !== "resume")
          .some(
            (entry) =>
              fingerprint(
                entry.kind === "intent" ? { ...entry, contextKey: intent!.contextKey } : entry,
              ) !==
              fingerprint({
                ...base,
                contextKey:
                  entry.kind === "wait" ? (facts.waitKey ?? facts.contextKey) : facts.contextKey,
              }),
          )
      )
        return refuse("event_mismatch");
      if (mode === "committed") {
        if (!["restore", "conflict-switch"].includes(request.binding.action))
          return refuse("event_mismatch");
        return material(intent!);
      }
      const waits = sameEvent.filter((entry): entry is Wait => entry.kind === "wait");
      const latestWait = waits.reduce<Wait | undefined>(
        (latest, entry) =>
          latest === undefined || entry.targetMs > latest.targetMs ? entry : latest,
        undefined,
      );
      if (facts.clock === undefined) return refuse("clock_unconfirmed");
      if (!canSelectHour(facts.clock)) return refuse(clockRefusal(facts.clock));
      // A device's time counts only once the person confirms it; the internet time service needs no one.
      const byDevice = !facts.clock.usable.some((sample) => sample.source === "internet");
      if (persist && request.confirmed !== true && byDevice) return refuse("confirmation_required");
      const now = facts.clock.usable.find((sample) => sample.source === "box")!.lowerMs;
      const history = projectHourHistory({
        scope: facts.scope,
        sources: [
          ...facts.history,
          {
            reference: "retained-intents",
            complete: true,
            records: [
              ...entries
                .filter((entry): entry is Intent => entry.kind === "intent" && entry !== original)
                .map((entry) => ({
                  ...entry.scope,
                  reference: `intent/${entry.binding.module}/${entry.binding.eventId}`,
                  kind: "intent",
                  softwareId: entry.softwareId,
                  nodeId: entry.binding.targetNodeId,
                  identity: entry.identity,
                  recordedAtMs: Date.parse(entry.issuedAt),
                })),
            ],
          },
        ],
      });
      if (history.contradictions.length > 0) return refuse("history_invalid");
      if (intent !== undefined) {
        if (history.usedMinutes.includes(decodeMinuteIdentity(intent.identity)))
          return refuse("minute_in_use");
        if (now < Date.parse(intent.issuedAt)) return refuse("minute_not_later");
      }
      const write = async (entry: Entry) => {
        authorize();
        await state.replace(
          { version: 1, entries: [structuredClone(entry)] },
          entry.kind === "wait" ? "wait" : "intent",
        );
        authorize();
      };
      const readBoot = (): SelectBoot | undefined => {
        const read = options.readBoot?.();
        return read === undefined
          ? undefined
          : {
              ...read,
              wallMs: now,
              ...(request.confirmed === true && byDevice ? { confirmed: true as const } : {}),
            };
      };
      if (intent !== undefined) {
        const boot = persist ? readBoot() : undefined;
        const kept = original!.boot;
        // A restart voids the stored reading. On the same boot a restore keeps it; a setup
        // replaces it once a clock step voids it, or with a confirmation it lacks.
        if (
          boot !== undefined &&
          (kept?.bootId !== boot.bootId ||
            (request.binding.action === "setup" &&
              (keptInstantMs(kept, boot, now) === undefined ||
                (boot.confirmed === true && kept!.confirmed !== true))))
        ) {
          const refreshed: Intent = { ...original!, boot };
          authorize();
          await state.replace({ version: 1, entries: [structuredClone(refreshed)] }, "intent");
          authorize();
        }
        return material(intent);
      }
      // A recorded wait stays current for a minute past its target; a later select gets its own.
      const currentWait =
        latestWait !== undefined && now <= latestWait.targetMs + WAIT_REUSE_MS
          ? latestWait
          : undefined;
      const settles = ["setup", "restore", "conflict-switch"].includes(request.binding.action);
      const waitedMs = request.binding.action === "setup" ? options.setupWaitedMs?.() : undefined;
      const counted =
        currentWait === undefined ? undefined : timers.get(timerKey(currentWait))?.counted;
      const openingCounted =
        request.binding.action !== "setup" ||
        options.setupWaitedMs === undefined ||
        (counted !== undefined &&
          (waitedMs === undefined || waitedMs > options.monotonicNow() - counted));
      const settled = (Math.floor((now + SETTLE_MS - (waitedMs ?? 0)) / MINUTE_MS) + 1) * MINUTE_MS;
      // Only an opening not yet counted moves a recorded end: the box's clock drifts against the
      // steady one, so working it out again for the same opening can land a minute later. A setup
      // countdown this process has not counted moves too: a restart forgets the openings since.
      const settleTarget = !settles
        ? -Infinity
        : currentWait !== undefined
          ? persist && !openingCounted
            ? Math.max(currentWait.targetMs, settled)
            : currentWait.targetMs
          : persist
            ? settled
            : -Infinity;
      let targetMs = Math.max(
        Math.ceil(settleTarget / MINUTE_MS) * MINUTE_MS,
        Math.floor(now / MINUTE_MS) * MINUTE_MS,
      );
      const used = new Set(history.usedMinutes);
      while (used.has((targetMs - EPOCH_MS) / MINUTE_MS)) targetMs += MINUTE_MS;
      if (targetMs >= END_MS) return refuse("minute_not_later");
      if (targetMs - now > WAIT_BOUND_MS && targetMs !== settleTarget)
        return refuse("minute_in_use", {
          allowedFromMs: targetMs,
          remainingMs: targetMs - now,
          recheckInMs: targetMs - now - WAIT_BOUND_MS,
        });
      const waiting = (wait: Wait) => {
        const key = timerKey(wait);
        const monotonic = options.monotonicNow();
        if (!Number.isFinite(monotonic) || monotonic < 0) return refuse("clock_unconfirmed");
        let timer = timers.get(key);
        if (timer === undefined) {
          timer = { start: monotonic, duration: Math.max(0, wait.targetMs - now) };
          timers.set(key, timer);
        }
        if (monotonic < timer.start) return refuse("clock_unconfirmed");
        if (persist) timer.counted = counting;
        const remainingMs = Math.max(
          timer.duration - (monotonic - timer.start),
          wait.targetMs - now,
        );
        return remainingMs > 0
          ? { status: "waiting" as const, targetMs: wait.targetMs, remainingMs }
          : undefined;
      };
      // A preview counts down only a wait already recorded, never a target it has not saved.
      if (!persist) {
        const recorded = currentWait === undefined ? undefined : waiting(currentWait);
        if (recorded !== undefined) return recorded;
      } else if (now < targetMs) {
        let wait = waits.find((entry) => entry.targetMs === targetMs);
        if (wait === undefined) {
          if (latestWait !== undefined && targetMs <= latestWait.targetMs)
            return refuse("history_invalid");
          wait = { ...base, contextKey: facts.waitKey ?? facts.contextKey, kind: "wait", targetMs };
          await write(wait);
        }
        return waiting(wait)!;
      } else if (currentWait !== undefined) {
        const recorded = waiting(currentWait);
        if (recorded !== undefined) return recorded;
      }
      const selected: Intent = {
        ...base,
        kind: "intent",
        references: [...history.references],
        identity: encodeMinuteIdentity(now),
        issuedAt: new Date(now).toISOString(),
      };
      if (!persist) return { ...material(selected), status: "preview" as const };
      const boot = readBoot();
      if (boot !== undefined) selected.boot = boot;
      await write(selected);
      options.onNewIntent?.(material(selected));
      return material(selected);
    });
  };
  return {
    async committed(request: BareRequest) {
      const result = await perform(request, "committed");
      if (result.status !== "selected") return refuse("event_mismatch");
      return result;
    },
    select: (request: SelectionRequest) => perform(request, "select"),
    preview: (request: BareRequest) => perform(request, "preview"),
    async selected(request: BareRequest) {
      const result = await perform(request, "selected");
      if (result.status !== "selected") return refuse("clock_unconfirmed");
      return result;
    },
  };
}
