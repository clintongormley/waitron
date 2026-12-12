import { sessionStorageOrNull } from "./local-storage.js";
import type { DeviceSessionApi, StaffMember } from "../api/device-session-api.js";

/**
 * Who this tab believes is signed in, kept in `sessionStorage`. A reopened tab, or one this page
 * opens, can carry it over, so the restore reads it only on a page the browser reports as reloaded
 * ({@link reloaded}). Not a credential: the box's cookie is, and the box confirms the person first.
 */
export interface PageSignIn {
  personId: string;
  displayName: string;
  /** When the idle sign-out falls due, in `Date.now()` milliseconds; `null` for a device with none. */
  idleBy: number | null;
}

const KEY = "waitron.pageSignIn";
export const VISIT_KEY = "waitron.pageAccountVisit";

function isPageSignIn(value: unknown): value is PageSignIn {
  if (typeof value !== "object" || value === null) return false;
  const note = value as Record<string, unknown>;
  return (
    typeof note.personId === "string" &&
    note.personId !== "" &&
    typeof note.displayName === "string" &&
    (note.idleBy === null || (typeof note.idleBy === "number" && Number.isFinite(note.idleBy)))
  );
}

export function read(key = KEY): PageSignIn | undefined {
  try {
    const stored = sessionStorageOrNull()?.getItem(key);
    if (stored == null) return undefined;
    const value: unknown = JSON.parse(stored);
    if (!isPageSignIn(value)) return undefined;
    return { personId: value.personId, displayName: value.displayName, idleBy: value.idleBy };
  } catch {
    return undefined;
  }
}

/** Whether the browser reports this page's load as a reload. */
export function reloaded(): boolean {
  const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return load?.type === "reload";
}

export function save(note: PageSignIn, key = KEY): void {
  try {
    sessionStorageOrNull()?.setItem(key, JSON.stringify(note));
  } catch {
    // Without the note a reload asks for the PIN again.
  }
}

export function stampIdleBy(idleBy: number | null): void {
  const note = read();
  if (note !== undefined) save({ ...note, idleBy });
}

export function clear(key = KEY): void {
  try {
    sessionStorageOrNull()?.removeItem(key);
  } catch {
    // A note left behind still has to pass the box's check before it signs anyone in.
  }
}

export async function resumeAccountVisit(api: Pick<DeviceSessionApi, "resume">) {
  const note = read(VISIT_KEY);
  if (!note) return undefined;
  clear(VISIT_KEY);
  const { personId, idleBy } = note;
  if (!reloaded() || idleBy === null || idleBy <= Date.now()) return undefined;
  const answer = await api.resume(personId).catch(() => undefined);
  return answer?.visit && answer.personId === personId && idleBy > Date.now()
    ? { person: answer, idleBy }
    : undefined;
}

export const VISIT_IDLE_MS = 30_000;

export class AccountVisitIdle {
  #deadline = 0;
  #timer?: ReturnType<typeof setTimeout>;
  #renewal?: ReturnType<typeof setTimeout>;
  #nextReportAt = 0;

  constructor(
    private readonly api: Pick<DeviceSessionApi, "noteVisitActivity">,
    private readonly person: StaffMember,
    private readonly expire: () => void,
  ) {}

  arm(idleBy: number): void {
    clearTimeout(this.#timer);
    this.#deadline = idleBy;
    const { personId, displayName } = this.person;
    save({ personId, displayName, idleBy }, VISIT_KEY);
    this.#timer = setTimeout(this.expire, Math.max(0, idleBy - Date.now()));
  }

  stop(): void {
    clearTimeout(this.#timer);
    clearTimeout(this.#renewal);
    this.#timer = this.#renewal = undefined;
  }

  touch(): void {
    if (this.#timer === undefined) return;
    const now = Date.now();
    if (now >= this.#deadline) return this.expire();
    this.arm(now + VISIT_IDLE_MS);
    if (this.#renewal !== undefined) return;
    this.#renewal = setTimeout(
      () => {
        this.#renewal = undefined;
        this.#nextReportAt = Date.now() + 1000;
        void this.api.noteVisitActivity(this.person).catch((error: { status?: number }) => {
          if (this.#timer !== undefined && [401, 403, 409].includes(error.status ?? 0))
            this.expire();
        });
      },
      Math.max(0, this.#nextReportAt - now),
    );
  }
}
