import { offlineEnglish, offlineSpanish } from "./i18n/offline-strings.js";

const activateImmediately = 'self.addEventListener("install", () => self.skipWaiting());';

const retryScript = `
document.querySelector("a").href = "http://" + location.hostname + "/setup/trust?app=pos";
async function retry() {
  try {
    const reply = await fetch(location.href, {
      headers: { Accept: "text/html" },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(4000)
    });
    const boxWaitPage = reply.status === 503 &&
      (reply.headers.get("X-Waitron-Waiting") === "1" ||
        reply.headers.get("X-Waitron-Standing-Down") === "1");
    if (reply.type === "opaqueredirect" || reply.ok || boxWaitPage) {
      location.reload();
      return;
    }
  } catch {}
  setTimeout(retry, 5000);
}
setTimeout(retry, 5000);
`;

const PAGE_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="74.7 372.5 416.8 52.1" width="208" height="26" aria-hidden="true"><g fill="currentColor"><path d="M117.3,384.4l-5.6,13.9-8.9-22.7c-1-1.9-2.6-3-6.2-3.1h-21.9s0,2.8,0,2.8c0,0,7.1,0,9.1,5.2,1.8,4.3,17.3,44,17.3,44h15.8c3.8-.3,6.1-2.1,7.7-6l3.1-7.7c-4-10.2-10.4-26.4-10.4-26.4Z"/><polygon points="245.1 424.1 252.2 424.1 264.3 397.1 276.4 424.1 283.4 424.1 264.5 380.7 245.1 424.1"/><rect x="293.9" y="382.2" width="6.9" height="41.9"/><polygon points="312.5 388.6 327.6 388.6 327.6 424.1 334.6 424.1 334.6 388.6 350.9 388.6 350.9 382.2 312.5 382.2 312.5 388.6"/><path d="M395.7,398.8v-7.4c0-5.6-4.1-9.3-10.4-9.3h-22.5v41.9h7v-16.6c0,0,9.3,0,9.3,0l10.2,16.7h8.2l-10.3-16.7c4.9-.4,8.5-3.9,8.5-8.6ZM386.3,401c-2.6,0-16.6,0-16.6,0v-12.4h15.6c2.9,0,3.5,1.1,3.5,2.8v7.4c0,.5-.2,2.2-2.5,2.2Z"/><path d="M434.5,382.1h-12.9c-6,0-9.9,4-9.9,10.2v21.5c0,7.7,6,10.4,11.1,10.4h11.1c6,0,10.2-4.2,10.2-10.1v-21.8c0-6.3-3.7-10.2-9.7-10.2ZM418.7,392.3c0-3.4,1.7-3.8,2.9-3.8h12.9c1.2,0,2.8,0,2.8,3.7v21.8c0,.9-.2,3.7-3.2,3.7h-11.1c-4.2,0-4.2-2.8-4.2-4v-21.5Z"/><polygon points="484.6 382.2 484.6 407.5 460 381.7 460.1 424.1 467 424.1 467 399.2 491.5 424.6 491.5 382.2 484.6 382.2"/><polygon points="225.7 408.2 213.2 381.7 200.6 408.2 188.5 382.2 181.4 382.2 200.4 424.5 213.1 397.7 225.6 424.5 245 382.2 237.9 382.2 225.7 408.2"/></g><polygon class="wt-logo-sky" fill="#71cfeb" points="138.1 384.5 133.4 372.6 121.9 372.6 117.3 384.4 127.7 410.8 138.1 384.5"/><path class="wt-logo-teal" fill="#007392" d="M154,372.6l-10.3,26-5.6-14.1-10.5,26.3c1.4,3.6,2.5,6.4,3,7.6,1.6,4,3.9,5.9,7.7,6.2h15.9s20.6-51.9,20.6-51.9h-20.9Z"/></svg>`;

function page(language: "en" | "es", words: typeof offlineSpanish, styles: string): string {
  return `<!doctype html>
<html lang="${language}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${words["offline.title"]}</title>
<style>${styles}</style>
<main>
  <header class="box-page-header">${PAGE_LOGO}</header>
  <h1>${words["offline.title"]}</h1>
  <p>${words["offline.network"]}</p>
  <p>${words["offline.already_connected"]}</p>
  <p><a target="_blank" rel="noopener">${words["trust.open_setup"]}</a></p>
  <p>${words["offline.opens_itself"]}</p>
</main>
<script>${retryScript}</script>
</html>`;
}

export function buildOfflineWorker(styles: string): string {
  return `${activateImmediately}
const pages = ${JSON.stringify({ en: page("en", offlineEnglish, styles), es: page("es", offlineSpanish, styles) })};
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin ||
      !(pathname === "/pos/" || pathname === "/pos/tabs" || pathname.startsWith("/pos/tabs/"))) return;
  event.respondWith(fetch(request, { cache: "no-store" }).catch(() => {
    const language = navigator.languages
      .map((value) => value.split("-")[0].toLowerCase())
      .find((value) => value === "en" || value === "es") ?? "en";
    return new Response(pages[language], {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
    });
  }));
});
`;
}

export function buildRetiredOfflineWorker(): string {
  return `${activateImmediately}
self.addEventListener("activate", (event) => event.waitUntil(self.registration.unregister()));
`;
}
