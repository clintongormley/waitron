const stampKey = "venue-environment";

/** Drops a basket and collection order saved under the venue's other stamp, or under none. */
export function dropOtherEnvironment(
  environment: "production" | "preproduction" | undefined,
): void {
  if (!environment) return;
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
