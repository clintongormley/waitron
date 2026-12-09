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

export function lastOtherCardMachine(nif: string | undefined): string | undefined {
  if (!nif) return;
  try {
    return localStorageOrNull()?.getItem(`waitron.otherCardMachine.${nif}`) ?? undefined;
  } catch {
    return undefined;
  }
}

export function rememberOtherCardMachine(nif: string | undefined, id: string | undefined): void {
  if (!nif || !id) return;
  try {
    localStorageOrNull()?.setItem(`waitron.otherCardMachine.${nif}`, id);
  } catch {
    // A storage failure cannot change the payment's result.
  }
}
