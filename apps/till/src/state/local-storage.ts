/** The page's storage, or null where the browser refuses its getter: the caller's choices then last
 * only as long as this app instance. */
export function localStorageOrNull(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** As {@link localStorageOrNull}, for the tab's own `sessionStorage`. */
export function sessionStorageOrNull(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

export function readSetting(key: string | null): string | null {
  try {
    return key === null ? null : (localStorageOrNull()?.getItem(key) ?? null);
  } catch {
    return null;
  }
}

export function writeSetting(key: string | null, value: string): void {
  if (key === null) return;
  try {
    localStorageOrNull()?.setItem(key, value);
  } catch {
    // The current screen still holds the choice.
  }
}

export function lastOtherCardMachine(nif: string | undefined): string | undefined {
  if (!nif) return;
  return readSetting(`waitron.otherCardMachine.${nif}`) ?? undefined;
}

export function rememberOtherCardMachine(nif: string | undefined, id: string | undefined): void {
  if (nif && id) writeSetting(`waitron.otherCardMachine.${nif}`, id);
}
