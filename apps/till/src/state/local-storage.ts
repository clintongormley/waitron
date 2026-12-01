/** The page's storage, or null where the browser refuses its getter: the caller's choices then last
 * only as long as this app instance. */
export function localStorageOrNull(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
