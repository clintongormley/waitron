import type { AeatCertDraft, ProvisionBody, SetupApi, EmailSettingsDraft } from "./api/client.js";
import type {
  FirstSetupOwner,
  FirstSetupOwnership,
  FirstSetupProvisionBody,
  FirstSetupState,
  StartAgainRefusalCause,
} from "./api/first-setup-types.js";

export const FIRST_SETUP_SESSION_KEY = "waitron:first-setup:v1";
type SessionStorage = Pick<Storage, "getItem" | "setItem">;
interface SavedOwner {
  version: 1;
  tabLockId: string;
  claimPending: boolean;
  reviewing?: true;
  owner?: FirstSetupOwner;
  errorReportsEnabled?: true;
}
const token = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
const positive = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
function publicState(value: unknown): value is FirstSetupState {
  return (
    object(value) &&
    uuid(value.attemptId) &&
    uuid(value.nodeId) &&
    uuid(value.administratorId) &&
    typeof value.consumptionIntent === "boolean" &&
    positive(value.revision) &&
    positive(value.ownerGeneration) &&
    [
      "claimed",
      "consumption-intent",
      "activation-started",
      "committed",
      "publication",
      "complete",
      "abandoned",
      "uncertain",
    ].includes(String(value.status)) &&
    ["production", "preproduction"].includes(String(value.environment)) &&
    object(value.venue) &&
    object(value.venue.admin) &&
    Array.isArray(value.modules) &&
    value.modules.every(
      (entry) =>
        object(entry) &&
        typeof entry.module === "string" &&
        entry.module.length > 0 &&
        typeof entry.version === "string" &&
        entry.version.length > 0,
    ) &&
    new Set(value.modules.map((entry: { module: string }) => entry.module)).size ===
      value.modules.length
  );
}
const REFUSAL_CAUSES: readonly string[] = [
  "setup-finished",
  "kept-records",
] satisfies StartAgainRefusalCause[];
/**
 * The cause a `setup.start_again_refused` answer names, or `undefined` for any other error and for
 * a cause this page has no words for, which it shows as a generic refusal.
 */
export function startAgainRefusalCause(error: unknown): StartAgainRefusalCause | undefined {
  if (!object(error) || error.code !== "setup.start_again_refused" || !object(error.params))
    return undefined;
  const cause = Object.hasOwn(error.params, "cause") ? error.params.cause : undefined;
  return typeof cause === "string" && REFUSAL_CAUSES.includes(cause)
    ? (cause as StartAgainRefusalCause)
    : undefined;
}
function failure(
  code:
    | "setup.owner_required"
    | "setup.attempt_conflict"
    | "setup.attempt_invalid"
    | "setup.attempt_uncertain",
): never {
  throw { code };
}
function readSaved(text: string): SavedOwner {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    failure("setup.attempt_invalid");
  }
  if (
    !object(value) ||
    value.version !== 1 ||
    !token(value.tabLockId) ||
    typeof value.claimPending !== "boolean" ||
    Object.keys(value).some(
      (key) =>
        ![
          "version",
          "tabLockId",
          "claimPending",
          "owner",
          "errorReportsEnabled",
          "reviewing",
        ].includes(key),
    )
  )
    failure("setup.attempt_invalid");
  const owner = value.owner;
  if (value.reviewing !== undefined && (value.reviewing !== true || !owner))
    failure("setup.attempt_invalid");
  if (value.errorReportsEnabled !== undefined && (value.errorReportsEnabled !== true || !owner))
    failure("setup.attempt_invalid");
  if (
    owner !== undefined &&
    (!object(owner) ||
      Object.keys(owner).length !== 4 ||
      typeof owner.attemptId !== "string" ||
      owner.attemptId.length === 0 ||
      !positive(owner.revision) ||
      !positive(owner.ownerGeneration) ||
      !token(owner.capability))
  )
    failure("setup.attempt_invalid");
  return value as unknown as SavedOwner;
}
function randomId(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export class FirstSetupSession {
  readonly #api: SetupApi;
  readonly #storage: SessionStorage;
  readonly #locks: LockManager;
  #saved?: SavedOwner;
  #state?: FirstSetupState;
  #opened = false;
  #disposed = false;
  #busy = false;
  #generation = 0;
  #needsRefresh = false;
  #keyRefused = false;
  #repairPage = false;
  #releases = new Set<() => void>();
  #lockTasks: Promise<void>[] = [];
  #attemptLock?: string;
  readonly #waitGrants = new Map<string, string>();

  constructor(api: SetupApi, options: { storage?: SessionStorage; locks?: LockManager } = {}) {
    this.#api = api;
    this.#storage = options.storage ?? sessionStorage;
    this.#locks = options.locks ?? navigator.locks;
  }
  get state(): FirstSetupState | undefined {
    return this.#state === undefined ? undefined : structuredClone(this.#state);
  }
  get reviewing(): boolean {
    return (
      this.#saved?.reviewing === true &&
      this.#state?.status === "claimed" &&
      !this.#state.consumptionIntent &&
      !this.recoveryRequired
    );
  }
  set reviewing(value: boolean) {
    if (value) this.#saved!.reviewing = true;
    else delete this.#saved!.reviewing;
    this.#save();
  }
  get errorReportsEnabled(): true | undefined {
    return this.#saved?.errorReportsEnabled;
  }
  /** Whether the last refresh found the box refusing this tab's saved key; the key is then dropped. */
  get keyRefused(): boolean {
    return this.#keyRefused;
  }
  /** Whether the last status read came from the box's repair page, which alone deletes a setup. */
  get repairPage(): boolean {
    return this.#repairPage;
  }
  get recoveryRequired(): boolean {
    return this.#needsRefresh || this.#saved?.claimPending === true;
  }
  async open(): Promise<void> {
    if (this.#disposed || this.#opened || this.#busy) failure("setup.attempt_conflict");
    this.#busy = true;
    const generation = this.#generation;
    try {
      const text = this.#storage.getItem(FIRST_SETUP_SESSION_KEY);
      this.#saved =
        text === null
          ? { version: 1, tabLockId: randomId(), claimPending: false }
          : readSaved(text);
      this.#storage.setItem(FIRST_SETUP_SESSION_KEY, JSON.stringify(this.#saved));
      if (!this.#locks) failure("setup.owner_required");
      await this.#takeLock(`waitron:first-setup:tab:${this.#saved.tabLockId}`, generation);
      if (this.#saved.owner) await this.#holdAttempt(this.#saved.owner.attemptId, generation);
      this.#opened = true;
    } catch (error) {
      await this.#releaseLocks();
      throw error;
    } finally {
      this.#busy = false;
    }
  }
  #takeLock(name: string, generation: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const task = this.#locks
        .request(name, { mode: "exclusive", ifAvailable: true }, async (lock) => {
          if (!lock || this.#disposed || generation !== this.#generation) {
            reject({ code: "setup.attempt_conflict" });
            return;
          }
          await new Promise<void>((release) => {
            this.#releases.add(release);
            resolve();
          });
        })
        .catch(reject);
      this.#lockTasks.push(task);
    });
  }
  async #holdAttempt(attemptId: string, generation = this.#generation): Promise<void> {
    if (this.#attemptLock === attemptId) return;
    if (this.#attemptLock !== undefined) failure("setup.attempt_conflict");
    await this.#takeLock(`waitron:first-setup:attempt:${attemptId}`, generation);
    this.#attemptLock = attemptId;
  }
  async #releaseLocks(): Promise<void> {
    for (const release of this.#releases) release();
    this.#releases.clear();
    await Promise.all(this.#lockTasks.splice(0));
    this.#attemptLock = undefined;
  }
  dispose(): Promise<void> {
    this.#disposed = true;
    this.#opened = false;
    ++this.#generation;
    this.#state = undefined;
    this.#waitGrants.clear();
    return this.#releaseLocks();
  }
  async #run<T>(body: (current: () => void) => Promise<T>): Promise<T> {
    if (!this.#opened || this.#disposed || this.#busy) failure("setup.attempt_conflict");
    this.#busy = true;
    const generation = this.#generation;
    const current = () => {
      if (this.#disposed || generation !== this.#generation) failure("setup.attempt_conflict");
    };
    try {
      return await body(current);
    } finally {
      this.#busy = false;
    }
  }
  #save(): void {
    this.#storage.setItem(FIRST_SETUP_SESSION_KEY, JSON.stringify(this.#saved));
  }
  #owner(mutation = true, allowUncertain = false): FirstSetupOwner {
    const owner = this.#saved?.owner;
    if (!owner) failure("setup.owner_required");
    if (
      mutation &&
      (this.#state?.status === "complete" ||
        this.#state?.status === "abandoned" ||
        (this.#state?.status === "uncertain" && !allowUncertain))
    )
      failure("setup.attempt_conflict");
    if (mutation && this.recoveryRequired) failure("setup.owner_required");
    return { ...owner };
  }
  #module(module: string): void {
    if (!this.#state?.modules.some((entry) => entry.module === module))
      failure("setup.attempt_conflict");
  }
  #acceptState(state: FirstSetupState, generation = this.#saved?.owner?.ownerGeneration): void {
    const old = this.#state;
    if (
      !publicState(state) ||
      (generation !== undefined && state.ownerGeneration !== generation) ||
      (this.#saved?.owner && state.attemptId !== this.#saved.owner.attemptId) ||
      (old &&
        (state.revision < old.revision ||
          state.nodeId !== old.nodeId ||
          state.administratorId !== old.administratorId ||
          state.environment !== old.environment))
    )
      failure("setup.attempt_conflict");
    this.#state = structuredClone(state);
    if (this.#saved?.owner) {
      this.#saved.owner.revision = state.revision;
      this.#saved.owner.ownerGeneration = state.ownerGeneration;
      this.#save();
    }
  }
  #acceptOwnership(result: FirstSetupOwnership): void {
    if (!token(result.capability) || result.ownerGeneration !== result.state.ownerGeneration)
      failure("setup.attempt_conflict");
    this.#acceptState(result.state, result.ownerGeneration);
    this.#saved = {
      ...this.#saved!,
      claimPending: false,
      owner: {
        attemptId: result.state.attemptId,
        revision: result.state.revision,
        ownerGeneration: result.ownerGeneration,
        capability: result.capability,
      },
    };
    this.#save();
    this.#needsRefresh = false;
  }
  async #claim(
    venue: ProvisionBody["venue"],
    current: () => void,
    locale?: string,
    intent?: Pick<ProvisionBody, "configurationImport" | "newTaxpayer">,
    cloudAdminTab?: string,
  ): Promise<void> {
    this.#saved!.claimPending = true;
    this.#save();
    const result = await this.#api.claimFirstSetup(venue, locale, intent, cloudAdminTab);
    current();
    if (!publicState(result.state)) failure("setup.attempt_conflict");
    await this.#holdAttempt(result.state.attemptId);
    current();
    this.#acceptOwnership(result);
  }
  claim(
    venue: ProvisionBody["venue"],
    locale?: string,
    intent?: Pick<ProvisionBody, "configurationImport" | "newTaxpayer">,
    cloudAdminTab?: string,
  ): Promise<void> {
    return this.#run(async (current) => {
      if (this.#saved!.owner || this.recoveryRequired) failure("setup.owner_required");
      await this.#claim(venue, current, locale, intent, cloudAdminTab);
    });
  }
  inspectCertificate(cert: AeatCertDraft) {
    return this.#run(async (current) => {
      const identity = await this.#api.inspectCertificate("ES-common", cert, this.#owner());
      current();
      return identity;
    });
  }
  edit(venue: ProvisionBody["venue"], locale?: string): Promise<void> {
    return this.#change(undefined, (owner) =>
      this.#api.claimFirstSetup(
        venue,
        locale,
        this.#state?.configurationImport
          ? { configurationImport: true, newTaxpayer: this.#state.newTaxpayer }
          : undefined,
        undefined,
        owner,
      ),
    );
  }
  replaceAbandoned(
    venue: ProvisionBody["venue"],
    locale?: string,
    intent?: Pick<ProvisionBody, "configurationImport" | "newTaxpayer">,
  ): Promise<void> {
    return this.#run(async (current) => {
      if (this.#state?.consumptionIntent) failure("setup.attempt_uncertain");
      if (this.#state?.status !== "abandoned") failure("setup.attempt_conflict");
      this.#saved = {
        version: 1,
        tabLockId: this.#saved!.tabLockId,
        claimPending: false,
      };
      this.#state = undefined;
      this.#needsRefresh = false;
      this.#save();
      this.#attemptLock = undefined;
      await this.#claim(venue, current, locale, intent);
    });
  }
  #forgetOwner(): void {
    this.#saved = {
      version: 1,
      tabLockId: this.#saved!.tabLockId,
      claimPending: true,
    };
    this.#state = undefined;
    this.#attemptLock = undefined;
    this.#save();
  }
  refresh(): Promise<void> {
    return this.#run(async (current) => {
      this.#keyRefused = false;
      if (this.#saved!.owner !== undefined) {
        const result = await this.#api
          .firstSetupStatus(this.#owner(false))
          .catch((error: unknown) => {
            const code = (error as { code?: unknown } | null)?.code;
            // The box can no longer read this attempt, so the state held here describes nothing.
            if (code === "setup.attempt_invalid") this.#state = undefined;
            if (code !== "setup.owner_required") throw error;
            return undefined;
          });
        current();
        this.#repairPage = result?.resolution === true;
        if (result?.claimed && result.resolution === true && result.state === undefined) {
          this.#forgetOwner();
          return;
        }
        if (result !== undefined) {
          if (!result.claimed || !result.state) failure("setup.attempt_conflict");
          this.#acceptState(result.state);
          this.#needsRefresh = false;
          return;
        }
        this.#keyRefused = true;
        this.#forgetOwner();
      }
      const result = await this.#api.firstSetupStatus();
      current();
      this.#repairPage = result.resolution === true;
      if (typeof result.claimed !== "boolean" || result.conflict || result.state !== undefined)
        failure("setup.attempt_conflict");
      this.#saved!.claimPending = result.claimed;
      if (!result.claimed) {
        this.#needsRefresh = false;
      }
      this.#save();
    });
  }
  #change(
    module: string | undefined,
    body: (owner: FirstSetupOwner) => Promise<{ state: FirstSetupState }>,
    allowUncertain = false,
  ): Promise<void> {
    return this.#run(async (current) => {
      if (module !== undefined) this.#module(module);
      const owner = this.#owner(true, allowUncertain);
      try {
        const result = await body(owner);
        current();
        this.#acceptState(result.state);
      } catch (error) {
        this.#needsRefresh = true;
        throw error;
      }
    });
  }
  preparation(module: string, proposal: unknown): Promise<unknown> {
    return this.#run(async (current) => {
      this.#module(module);
      const result = await this.#api.firstSetupPreparation(this.#owner(), module, proposal);
      current();
      this.#acceptState(result.state);
      return result.preparation;
    });
  }
  stageNodeKey(module: string, password: string) {
    return this.#run(async (current) => {
      this.#module(module);
      const owner = this.#owner();
      const { reconfirmation } = await this.#api.reconfirmFirstSetup(owner, password, "block-use");
      current();
      const result = await this.#api.firstSetupNodeKey(owner, reconfirmation);
      current();
      if (result.stage.nodeId !== this.#state!.nodeId) failure("setup.attempt_conflict");
      return result;
    });
  }
  reissueNodeKey(module: string, password: string) {
    return this.#run(async (current) => {
      this.#module(module);
      const result = await this.#api.reissueFirstSetupNodeKey(this.#owner(), password);
      current();
      if (result.stage.nodeId !== this.#state!.nodeId) failure("setup.attempt_conflict");
      return result;
    });
  }
  registerRecoveryDocument(
    module: string,
    value: import("@waitron/module/src/setup-contract.js").InitialSetupRecoveryReference & {
      statement: unknown;
    },
  ): Promise<void> {
    return this.#run(async (current) => {
      this.#module(module);
      const result = await this.#api.firstSetupRecoveryDocument(this.#owner(), module, value);
      current();
      if (result.accepted !== true) failure("setup.attempt_conflict");
    });
  }
  confirmRecoveryDocument(
    module: string,
    value: import("@waitron/module/src/setup-contract.js").InitialSetupRecoveryReference,
    password: string,
  ): Promise<void> {
    return this.#run(async (current) => {
      this.#module(module);
      const owner = this.#owner();
      const { reconfirmation } = await this.#api.reconfirmFirstSetup(owner, password, "activation");
      current();
      const result = await this.#api.firstSetupRecoveryDocumentKept(
        owner,
        module,
        value,
        reconfirmation,
      );
      current();
      if (result.accepted !== true) failure("setup.attempt_conflict");
    });
  }
  /**
   * A waiting answer leaves the password grant unspent, so it is kept in memory for the next call;
   * `password` is asked only when no grant is held, or once more when the server refuses a held one.
   */
  candidates(
    module: string,
    proposal: unknown,
    password: "browser-owner" | (() => Promise<string>),
  ): Promise<unknown> {
    return this.#run(async (current) => {
      this.#module(module);
      const owner = this.#owner();
      if (password === "browser-owner") {
        try {
          const result = await this.#api.firstSetupCandidates(owner, module, proposal);
          current();
          this.#acceptState(result.state);
          return result.preparation;
        } catch (error) {
          this.#needsRefresh = true;
          throw error;
        }
      }
      const reconfirm = async () => {
        const typed = await password();
        current();
        const { reconfirmation } = await this.#api.reconfirmFirstSetup(owner, typed, "block-use");
        current();
        return reconfirmation;
      };
      const held = this.#waitGrants.get(module);
      this.#waitGrants.delete(module);
      let reconfirmation = held ?? (await reconfirm());
      const send = () => this.#api.firstSetupCandidates(owner, module, proposal, reconfirmation);
      try {
        let result: Awaited<ReturnType<typeof send>>;
        try {
          result = await send();
        } catch (error) {
          if ((error as { code?: unknown }).code !== "setup.owner_required") {
            this.#waitGrants.set(module, reconfirmation);
            throw error;
          }
          if (held === undefined) throw error;
          current();
          reconfirmation = await reconfirm();
          result = await send();
        }
        current();
        this.#acceptState(result.state);
        if ((result.preparation as { status?: unknown } | undefined)?.status === "waiting")
          this.#waitGrants.set(module, reconfirmation);
        return result.preparation;
      } catch (error) {
        this.#needsRefresh = true;
        throw error;
      }
    });
  }
  importInput(module: string, input: unknown): Promise<void> {
    return this.#change(module, (owner) => this.#api.firstSetupImport(owner, module, input));
  }
  enrol(module: string, publicKey: unknown, comparison: unknown): Promise<void> {
    return this.#change(module, (owner) =>
      this.#api.firstSetupEnrol(owner, module, publicKey, comparison),
    );
  }
  confirm(module: string, statement: unknown, password: string): Promise<void> {
    return this.#change(module, async (owner) => {
      const { reconfirmation } = await this.#api.reconfirmFirstSetup(owner, password, "activation");
      if (this.#disposed) failure("setup.attempt_conflict");
      return this.#api.firstSetupConfirm(owner, module, statement, reconfirmation);
    });
  }
  abandon(): Promise<void> {
    return this.#change(undefined, (owner) => this.#api.abandonFirstSetup(owner), true);
  }
  request() {
    return this.#run(async (current) => {
      const owner = this.#owner(false);
      const result = await this.#api.firstSetupRequest(owner);
      current();
      if (result.attemptId !== owner.attemptId) failure("setup.attempt_conflict");
      return result;
    });
  }
  runEmailTest(email: EmailSettingsDraft) {
    return this.#run(async (current) => {
      const result = await this.#api.runFirstSetupEmailTest(this.#owner(), email);
      current();
      return result;
    });
  }
  runFiscalTest(settings: Omit<FirstSetupProvisionBody, "firstSetup">) {
    return this.#run(async (current) => {
      const owner = this.#owner();
      const result = await this.#api.runFirstSetupFiscalTest(
        owner,
        this.#publicationBody(owner, settings),
      );
      current();
      return result;
    });
  }
  async canRetryPublication(error: unknown): Promise<boolean> {
    if (!(error as { status?: number } | null)?.status) return false;
    try {
      await this.refresh();
      return (
        !this.repairPage &&
        (this.#state?.status === "committed" || this.#state?.status === "publication")
      );
    } catch {
      return false;
    }
  }
  provision(
    settings: Omit<FirstSetupProvisionBody, "firstSetup">,
    locale?: string,
    ...cloudSignInArgs: [cloudSignInTab?: string]
  ) {
    return this.#run(async (current) => {
      const owner = this.#owner();
      if (settings.errorReportsEnabled !== undefined) {
        this.#saved!.errorReportsEnabled = settings.errorReportsEnabled ? true : undefined;
        this.#save();
      }
      try {
        const result = await this.#api.provisionFirstSetup(
          owner,
          this.#publicationBody(owner, {
            ...settings,
            errorReportsEnabled: this.errorReportsEnabled,
          }),
          locale,
          ...cloudSignInArgs,
        );
        current();
        this.#needsRefresh = true;
        return result;
      } catch (error) {
        this.#needsRefresh = true;
        throw error;
      }
    });
  }
  #publicationBody(
    owner: FirstSetupOwner,
    settings: Omit<FirstSetupProvisionBody, "firstSetup">,
  ): FirstSetupProvisionBody {
    return {
      mode: "live",
      firstSetup: { attemptId: owner.attemptId, revision: owner.revision },
      ...(settings.aeatCert === undefined ? {} : { aeatCert: settings.aeatCert }),
      ...(settings.email === undefined ? {} : { email: settings.email }),
      ...(settings.errorReportsEnabled === true ? { errorReportsEnabled: true } : {}),
    };
  }
}

export const pastActivation = (state: FirstSetupState | undefined) =>
  state !== undefined && ["activation-started", "committed", "publication"].includes(state.status);
export const notCarriedOn = (state: FirstSetupState | undefined) =>
  state?.status === "abandoned" || state?.status === "uncertain";
export const carriesOn = (session: FirstSetupSession | undefined) =>
  session?.state !== undefined &&
  !session.recoveryRequired &&
  (session.state.status === "claimed" || session.state.status === "consumption-intent");
export const statusReadUnusable = (error: unknown) => {
  const code = (error as { code?: string } | null)?.code;
  return code === "setup.attempt_conflict" || code === "setup.attempt_invalid";
};
export const inspectsAttempt = (session: FirstSetupSession, statusRefused: boolean) =>
  ((statusRefused || session.recoveryRequired) && !session.state) ||
  pastActivation(session.state) ||
  notCarriedOn(session.state);
