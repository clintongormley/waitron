const stampKey = "venue-environment";
// Once per served page: a tab opened in practice must not clear what a live tab saved since.
const checked = new WeakSet<Element>();

/**
 * Drops the basket and everything saved for collection orders, the last order's name and email
 * included, when the stamp this browser last saved is not the page's, or is missing.
 */
export function dropOtherEnvironment(
  served: Element,
  environment: "production" | "preproduction" | undefined,
): void {
  if (!environment || checked.has(served)) return;
  checked.add(served);
  // Each tab has its own sessionStorage, so localStorage's stamp cannot speak for it.
  for (const read of [() => localStorage, () => sessionStorage]) {
    try {
      const storage = read();
      if (storage.getItem(stampKey) === environment) continue;
      for (const key of Object.keys(storage))
        if (key.startsWith("collection-") || key.startsWith('["guest-basket"'))
          storage.removeItem(key);
      storage.setItem(stampKey, environment);
    } catch {
      // A guest whose browser refuses storage still gets the menu.
    }
  }
}
