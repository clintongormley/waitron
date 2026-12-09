/**
 * Who this tab believes is signed in, kept in `sessionStorage`: a reload of the tab keeps it and a
 * new tab starts without it, though a browser that reopens or duplicates a tab can carry it over.
 * Not a credential: the box's cookie is, and the box confirms the person before a restore.
 */
export interface PageSignIn {
  personId: string;
  displayName: string;
  /** When the idle sign-out falls due, in `Date.now()` milliseconds; `null` for a device with none. */
  idleBy: number | null;
}

const KEY = "waitron.pageSignIn";

function storage(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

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

export function read(): PageSignIn | undefined {
  try {
    const stored = storage()?.getItem(KEY);
    if (stored == null) return undefined;
    const value: unknown = JSON.parse(stored);
    if (!isPageSignIn(value)) return undefined;
    return { personId: value.personId, displayName: value.displayName, idleBy: value.idleBy };
  } catch {
    return undefined;
  }
}

export function save(note: PageSignIn): void {
  try {
    storage()?.setItem(KEY, JSON.stringify(note));
  } catch {
    // Without the note a reload asks for the PIN again.
  }
}

export function stampIdleBy(idleBy: number | null): void {
  const note = read();
  if (note !== undefined) save({ ...note, idleBy });
}

export function clear(): void {
  try {
    storage()?.removeItem(KEY);
  } catch {
    // A note left behind still has to pass the box's check before it signs anyone in.
  }
}
