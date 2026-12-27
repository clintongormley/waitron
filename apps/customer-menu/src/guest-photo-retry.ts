const attempts = new WeakMap<HTMLImageElement, { url: string; count: number }>();

export function retryPhoto(event: Event) {
  const image = event.currentTarget as HTMLImageElement;
  const url = image.src;
  const previous = attempts.get(image);
  const count = previous?.url === url ? previous.count : 0;
  if (count >= 4) return;
  attempts.set(image, { url, count: count + 1 });
  // Image errors hide Retry-After. Start at the box's one second and spread simultaneous retries.
  setTimeout(
    () => {
      if (!image.isConnected || image.src !== url) return;
      // WebKit can repeat the cached failure without requesting the same URL again.
      image.removeAttribute("src");
      image.src = url;
    },
    1000 * (2 ** count + Math.random()),
  );
}
