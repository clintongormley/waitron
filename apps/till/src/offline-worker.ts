import type { matchLocale as sharedMatchLocale } from "@waitron/shared";
import { offlinePagesWords, type OfflineWords } from "./i18n/offline-strings.js";
import { OFFLINE_LOCALE_CACHE, OFFLINE_LOCALE_KEY } from "./offline-locale.js";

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

const PAGE_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="162.1 655.9 244.2 30.5" width="208" height="26" aria-hidden="true"><g fill="currentColor"><path d="M187,662.9l-3.3,8.1-5.2-13.3c-.6-1.1-1.5-1.8-3.6-1.8h-12.8s0,1.6,0,1.6c0,0,4.1,0,5.4,3.1,1,2.5,10.1,25.7,10.1,25.7h9.3c2.2-.2,3.6-1.2,4.5-3.5l1.8-4.5c-2.4-6-6.1-15.5-6.1-15.5Z"/><polygon points="261.9 686 266 686 273.1 670.2 280.2 686 284.3 686 273.2 660.6 261.9 686"/><rect x="290.4" y="661.4" width="4.1" height="24.5"/><polygon points="301.4 665.2 310.2 665.2 310.2 686 314.3 686 314.3 665.2 323.9 665.2 323.9 661.5 301.4 661.5 301.4 665.2"/><path d="M350.1,671.2v-4.3c0-3.3-2.4-5.4-6.1-5.4h-13.2v24.5h4.1v-9.7s5.4,0,5.4,0l6,9.8h4.8l-6-9.8c2.9-.2,5-2.3,5-5ZM344.6,672.5c-1.5,0-9.7,0-9.7,0v-7.2h9.1c1.7,0,2,.7,2,1.7v4.3c0,.3-.1,1.3-1.4,1.3Z"/><path d="M372.9,661.4h-7.5c-3.5,0-5.8,2.4-5.8,6v12.6c0,4.5,3.5,6.1,6.5,6.1h6.5c3.5,0,6-2.4,6-5.9v-12.8c0-3.7-2.2-6-5.7-6ZM363.6,667.4c0-1.7,1.3-2.2,2.1-2.2h6.7c.7,0,2.1.4,2.1,2.2v12.8c0,.5-.3,2.2-2,2.2h-6.4c-2.5,0-2.5-1.6-2.5-2.3v-12.6Z"/><polygon points="402.2 661.4 402.2 676.3 387.8 661.2 387.8 686 391.9 686 391.9 671.4 406.3 686.3 406.3 661.4 402.2 661.4"/><polygon points="250.5 676.7 243.2 661.2 235.8 676.7 228.7 661.5 224.6 661.5 235.7 686.2 243.1 670.5 250.4 686.2 261.8 661.4 257.7 661.4 250.5 676.7"/></g><polygon class="wt-logo-sky" fill="#71cfeb" points="199.3 662.9 196.5 656 189.8 656 187 662.9 193.1 678.3 199.3 662.9"/><path class="wt-logo-teal" fill="#007392" d="M208.6,656l-6,15.2-3.3-8.2-6.1,15.4c.8,2.1,1.5,3.8,1.8,4.4.9,2.3,2.3,3.4,4.5,3.6h9.3s12.1-30.4,12.1-30.4h-12.2Z"/></svg>`;

function page(language: string, words: OfflineWords, styles: string): string {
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

export function buildOfflineWorker(
  styles: string,
  {
    offered,
    fallback,
    matchLocale,
  }: {
    offered: readonly string[];
    fallback: string;
    matchLocale: typeof sharedMatchLocale;
  },
): string {
  const pages = Object.fromEntries(
    Object.entries(offlinePagesWords)
      .filter(([code]) => code === fallback || offered.includes(code))
      .map(([code, words]) => [code, page(code, words, styles)]),
  );
  const languages = Object.keys(pages);
  const ranges = new Set([
    "ca-valencia",
    ...languages,
    ...languages.map((code) => code.split("-")[0]!),
  ]);
  const matches = Object.fromEntries(
    [...ranges].flatMap((range) => {
      const match = matchLocale([{ range, weight: 1, index: 0 }], languages, "");
      return match ? [[range, match]] : [];
    }),
  );
  return `${activateImmediately}
const pages = ${JSON.stringify(pages)};
const matches = ${JSON.stringify(matches)};
function browserLocale() {
  for (const preference of navigator.languages) {
    let tag;
    try { tag = new Intl.Locale(preference).baseName; } catch { continue; }
    while (tag) {
      if (Object.hasOwn(matches, tag)) return matches[tag];
      tag = tag.slice(0, Math.max(0, tag.lastIndexOf("-")));
    }
  }
  return ${JSON.stringify(fallback)};
}
async function offlineLocale() {
  try {
    const reply = await caches.match(${JSON.stringify(OFFLINE_LOCALE_KEY)}, { cacheName: ${JSON.stringify(OFFLINE_LOCALE_CACHE)} });
    const saved = await reply?.text();
    if (Object.hasOwn(pages, saved)) return saved;
  } catch {}
  return browserLocale();
}
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin ||
      !(pathname === "/pos/" || pathname === "/pos/tabs" || pathname.startsWith("/pos/tabs/"))) return;
  event.respondWith(fetch(request, { cache: "no-store" }).catch(async () => {
    return new Response(pages[await offlineLocale()], {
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
