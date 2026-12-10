export const OFFLINE_LOCALE_CACHE = "waitron-till-locale";
export const OFFLINE_LOCALE_KEY = "/pos/offline-locale";

let pending = Promise.resolve();

export function rememberOfflineLocale(locale: string): void {
  // An earlier choice must finish writing before a later choice replaces it.
  pending = pending
    .then(async () => {
      const cache = await caches.open(OFFLINE_LOCALE_CACHE);
      await cache.put(OFFLINE_LOCALE_KEY, new Response(locale));
    })
    .catch(() => {});
}
