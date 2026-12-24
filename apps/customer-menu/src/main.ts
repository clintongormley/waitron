import { html, render } from "lit";
import { formMessage, formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import { receivedOrder, type OrderView } from "./collection-received.js";
import { collectionValue, saveCollectionValue, sendCollection } from "./collection-send.js";
import type { CollectionAvailability } from "./customer-menu-place.js";
import { type MenuUnavailable, contentLanguageDisplayName, guestMenuWords } from "@waitron/shared";
import { followTable } from "./guest-table.js";
import { guestVisit } from "./guest-visit.js";
import { addMenuFont } from "./customer-menu-page.js";
import type { CustomerMenuSnapshot } from "./customer-menu-snapshot.js";

export function mountCustomerMenu(doc: Document): void {
  const data = doc.getElementById("customer-menu-data")?.textContent;
  const main = doc.getElementById("customer-menu");
  if (!data || !main) return;
  const snapshot = JSON.parse(data) as CustomerMenuSnapshot;
  const { order, menu } = snapshot;
  if (order?.visit) void guestVisit(main);
  const language = location.hash.slice(1).split("/")[0];
  if (
    order &&
    menu.ordering &&
    language &&
    language !== menu.language &&
    menu.languages.includes(language)
  ) {
    const hash = location.hash;
    void fetch("/_order/api/menu/" + menu.ordering.edition + "/" + encodeURIComponent(language))
      .then(async (reply) => {
        if (!reply.ok) return snapshot;
        return { ...((await reply.json()) as CustomerMenuSnapshot), order };
      })
      .catch(() => snapshot)
      .then((selected) => {
        if (!main.isConnected) return;
        if (hash !== location.hash) mountCustomerMenu(doc);
        else showMenu(doc, main, selected);
      });
    return;
  }
  showMenu(doc, main, snapshot);
}

function showMenu(
  doc: Document,
  main: HTMLElement,
  snapshot: CustomerMenuSnapshot,
  unanswered = false,
  refusal?: Response,
) {
  const { address, order, menu, defaultLanguage, cloudOrigin } = snapshot;
  const page = doc.createElement("customer-menu-page");
  page.standalone = true;
  const languagePath = (language: string) =>
    order
      ? location.pathname + "#" + encodeURIComponent(language)
      : `/${encodeURIComponent(address)}/${encodeURIComponent(language)}`;
  page.publicMenuPath = languagePath(menu.language);
  page.cloudOrigin = cloudOrigin;
  applySnapshot(page, snapshot);
  if (order && menu.ordering && location.pathname.startsWith("/_order/")) {
    page.orderPass = order.pass;
    if (order.place === "collect" && !order.pass) {
      const { text, language } = guestMenuWords(menu.language, defaultLanguage);
      const panel = doc.createElement("section");
      panel.lang = language;
      const key = collectionValue("collection-order-key");
      if (key) {
        panel.className = "collection-status";
        render(html`<p role="status">${text.waitingForPayment}</p>`, panel);
        page.append(panel);
        let zone: string | undefined;
        const back = () => {
          sessionStorage.removeItem("collection-order-key");
          showMenu(doc, main, snapshot);
        };
        let issued = 0;
        let applied = 0;
        let confirmed = false;
        watchPage(page, async (lifetime) => {
          const sequence = ++issued;
          const signal = AbortSignal.any([lifetime, AbortSignal.timeout(10000)]);
          const current = () => {
            if (lifetime.aborted || sequence < applied) return false;
            applied = sequence;
            return true;
          };
          const unavailable = (message = text.statusUnavailable, ended = false) => {
            if (current())
              render(
                html`<p role="status">${message}</p>
                  ${
                    !ended ? null : html`<wt-button @click=${back}>${text.backToMenu}</wt-button>`
                  }`,
                panel,
              );
          };
          try {
            const response = await fetch("/_order/api/order", {
              headers: { Authorization: "Bearer " + key, "Accept-Language": menu.language },
              cache: "no-store",
              signal,
            });
            if (!confirmed && (response.status === 401 || response.status === 410)) {
              const { error } = (await response.json()) as { error: { code: string } };
              if (error.code === "pass.invalid" || error.code === "order.closed")
                return unavailable(text.statusUnavailable, true);
            }
            if (!response.ok) throw new Error("Order unavailable");
            const view = (await response.json()) as OrderView;
            if (!current()) return;
            if (view.state === "cancelled" || view.state === "expired") confirmed = true;
            if (view.state === "cancelled") return unavailable(text.orderCancelled, true);
            if (view.state === "expired") return unavailable(text.orderExpired, true);
            if (view.state === "waiting_for_payment") {
              render(html`<p role="status">${text.waitingForPayment}</p>`, panel);
              return;
            }
            if (view.state !== "received") return unavailable();
            if (!zone) {
              const live = await fetch("/_order/api/live/collect", { signal, cache: "no-store" });
              if (!live.ok) return unavailable();
              zone = ((await live.json()) as CollectionAvailability).timeZone;
            }
            if (!zone) return unavailable();
            if (!current()) return;
            if (page.collectionVenue !== view.venue.name) {
              page.collectionVenue = view.venue.name;
              page.requestUpdate();
            }
            render(receivedOrder(view, zone, language, text), panel);
            if (!confirmed) panel.querySelector("h2")?.focus();
            confirmed = true;
          } catch {
            if (!confirmed) unavailable();
          }
        });
      }
      page.onCollectionSent = (state) => showMenu(doc, main, snapshot, state === "unanswered");
      if (!key && collectionValue("collection-pending")) {
        panel.className = "collection-status";
        page.append(panel);
        const saved = JSON.parse(collectionValue("collection-contact") ?? "{}") as {
          name: string;
          email: string;
          until: number;
          summary?: string;
          dishes?: string[];
          total?: string;
        };
        const show = (sending: boolean) =>
          render(
            html`<style>
                ${formMessageStyles.cssText}
              </style>
              <h2>${text.yourOrder}</h2>
              <strong class="retry-time">${saved.summary}</strong>
              ${saved.dishes?.map((dish) => html`<div>${dish}</div>`)}
              <div>${text.orderTotal}<span>${saved.total}</span></div>
              <wt-input readonly label=${text.collectionName!} .value=${saved.name}></wt-input>
              <wt-input readonly label=${text.receiptEmail!} .value=${saved.email}></wt-input>
              <wt-foot-button-bar>
                ${sending ? "" : formMessage(text.checkFailed!, "message")}
                <wt-button variant="primary" ?loading=${sending} @click=${retry}
                  >${text.tryAgain}</wt-button
                >
              </wt-foot-button-bar>`,
            panel,
          );
        const retry = () => {
          show(true);
          void sendCollection(undefined, saved.until).then(
            () => showMenu(doc, main, snapshot),
            (error: unknown) => {
              if (collectionValue("collection-pending")) show(false);
              else
                showMenu(doc, main, snapshot, false, error instanceof Response ? error : undefined);
            },
          );
        };
        if (unanswered || !(Date.now() < saved.until)) show(false);
        else retry();
      }
    }
    if (!page.querySelector(".collection-status")) watchAvailability(page, order, main, refusal);
    const changeLanguage = () => {
      const language = location.hash.slice(1).split("/")[0] || defaultLanguage;
      if (language !== menu.language) mountCustomerMenu(doc);
    };
    page.addController({
      hostConnected: () => window.addEventListener("hashchange", changeLanguage),
      hostDisconnected: () => window.removeEventListener("hashchange", changeLanguage),
    });
  }
  if (menu.languages.length > 1) {
    const words = guestMenuWords(menu.language, defaultLanguage);
    const chooser = doc.createElement("nav");
    chooser.lang = words.language;
    chooser.setAttribute("aria-label", words.text.languages!);
    for (const language of menu.languages) {
      const link = doc.createElement("a");
      link.href = languagePath(language);
      link.hreflang = link.lang = language;
      link.textContent = contentLanguageDisplayName(language, language);
      if (language === menu.language) link.setAttribute("aria-current", "page");
      chooser.append(link);
    }
    const languages = doc.createElement("details");
    languages.slot = "header-actions";
    languages.className = "menu-languages";
    const summary = doc.createElement("summary");
    summary.lang = words.language;
    const label = menu.language.toUpperCase();
    summary.setAttribute("aria-label", `${words.text.languages!} · ${label}`);
    summary.textContent = label;
    languages.append(summary, chooser);
    page.onDishChange = (dishId) => {
      languages.open = false;
      const suffix = dishId === undefined ? "" : `/dish/${dishId}`;
      for (const link of chooser.querySelectorAll("a")) {
        link.href = languagePath(link.hreflang) + suffix;
      }
    };
    page.append(languages);
  }
  main.replaceChildren(page);
}

function applySnapshot(
  page: HTMLElementTagNameMap["customer-menu-page"],
  snapshot: CustomerMenuSnapshot,
) {
  const doc = page.ownerDocument;
  page.menu = snapshot.menu;
  const { defaultLanguage, photos, menu, photoUrls, logoUrl, fontUrls, appearance } = snapshot;
  doc.documentElement.lang = menu.language;
  doc.title = menu.name;
  const prepared =
    appearance?.scheme === "light" || appearance?.scheme === "dark" ? appearance : undefined;
  doc.documentElement.style.colorScheme = prepared?.scheme ?? "light";
  for (const hash of prepared?.fontHashes ?? []) {
    const url = fontUrls?.[hash];
    if (url) addMenuFont(doc, hash, url);
  }

  page.defaultLanguage = defaultLanguage;
  page.photos = photos;
  page.appearance = prepared;
  page.photoSource = (reference, use) => (use === "logo" ? logoUrl : photoUrls[reference]?.[use]);
}

function watchAvailability(
  page: HTMLElementTagNameMap["customer-menu-page"],
  order: NonNullable<CustomerMenuSnapshot["order"]>,
  main: HTMLElement,
  refusal?: Response,
) {
  const doc = page.ownerDocument;
  const { place, label } = order;
  page.place = order.visit ? undefined : label;
  const refreshTable = order.visit
    ? followTable(guestVisit(main), page.menu!.language, (view, selected) => {
        page.table = view;
        if (selected || !view || view.movedAlone) page.chooseBill = false;
        page.place = view?.table.name;
        page.area = view?.table.area;
      })
    : undefined;
  page.orderState = "pending";
  const refresh = watchPage(page, read);
  let issued = 0;
  let applied = 0;
  const collecting = place === "collect" && !page.orderPass;
  const [saved, savedEdition] = collecting
    ? (collectionValue("collection-time")?.split("|") ?? [])
    : [];
  let chosen = saved === "now" ? null : saved;
  if (collecting)
    page.chooseTime = (at) => {
      applied = issued;
      chosen = at;
      page.lostTime = undefined;
      page.orderState = "pending";
      const choice = refresh();
      const sequence = issued;
      void choice.then(() => {
        if (sequence === issued && page.orderState === "pending") page.orderState = "failed";
      });
    };
  async function read(signal: AbortSignal, selection?: string, what?: string) {
    void refreshTable?.(signal, selection, what);
    const sequence = ++issued;
    const response = await fetch("/_order/api/live/" + encodeURIComponent(place), {
      signal,
      cache: "no-store",
    });
    if (!response.ok) return;
    const live = (await response.json()) as CollectionAvailability & {
      menuVersionId: string | null;
      soldOut: MenuUnavailable;
    };
    const at =
      collecting && chosen === undefined ? (live.now ? null : live.times?.[0]?.at) : chosen;
    const slot =
      collecting && (at === null ? live.now : live.times?.find((time) => time.at === at));
    const lost = collecting && !slot && at !== undefined && live.ordering.state === "open";
    const restoring = collecting && !page.collection && !!saved;
    const edition = lost
      ? (restoring &&
          live.menus?.find((menu) => menu.menuVersionId === savedEdition)?.menuVersionId) ||
        page.menu?.ordering?.edition
      : slot
        ? slot.menuVersionId
        : live.menuVersionId;
    if (signal.aborted || page.sendingCollection || sequence <= applied) return;
    if (edition && edition !== page.menu?.ordering?.edition) {
      const response = await fetch(
        "/_order/api/menu/" + edition + "/" + encodeURIComponent(page.menu!.language),
        { signal, cache: "no-store" },
      );
      const next = response.ok ? ((await response.json()) as CustomerMenuSnapshot) : undefined;
      if (signal.aborted || page.sendingCollection || sequence <= applied) return;
      if (next?.menu.ordering?.edition !== edition) {
        page.orderState = "pending";
        applied = sequence;
        return;
      }
      applySnapshot(page, next);
      page.menuChanged = !restoring;
      doc.getElementById("customer-menu-data")!.textContent = JSON.stringify({
        ...next,
        order,
      });
    }
    const menu = page.menu;
    if (menu?.ordering) {
      applied = sequence;
      if (collecting) {
        page.collection = live;
        chosen = at;
        if (at !== undefined && slot)
          saveCollectionValue("collection-time", [at ?? "now", slot.menuVersionId].join("|"));
        if (lost) page.lostTime ??= "closed";
        page.collectionAt = at;
      }
      page.orderState = live.ordering.state === "open" && edition ? "open" : "closed";
      page.menu = {
        ...menu,
        ordering: {
          ...menu.ordering,
          soldOut: live.soldOut.products,
          soldOutLabels: live.soldOut.optionLabels,
        },
      };
      if (refusal) {
        const response = refusal;
        refusal = undefined;
        await page.updateComplete;
        if (!signal.aborted) page.showRefusal(response);
      }
    }
  }
}

function watchPage(
  page: HTMLElementTagNameMap["customer-menu-page"],
  read: (signal: AbortSignal, selection?: string, what?: string) => Promise<void>,
) {
  const doc = page.ownerDocument;
  let timer: number | undefined;
  let request: AbortController | undefined;
  async function refresh(selection?: string, what?: string) {
    request ??= new AbortController();
    try {
      await read(request.signal, selection, what);
    } catch {
      // Keep the last view until the next successful read.
    }
  }
  function stop() {
    window.clearInterval(timer);
    request?.abort();
    request = undefined;
  }
  function visibilityChanged() {
    stop();
    if (doc.visibilityState === "visible") {
      void refresh();
      timer = window.setInterval(() => void refresh(), 10_000);
    }
  }
  function pressed(event: Event) {
    page.menuChanged = false;
    const choice = event
      .composedPath()
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && node.matches("[data-bill-id],[data-call]"),
      );
    if (doc.visibilityState === "visible")
      void refresh(choice?.dataset.billId, choice?.dataset.call);
  }
  page.addController({
    hostConnected() {
      page.addEventListener("click", pressed, true);
      doc.addEventListener("visibilitychange", visibilityChanged);
      visibilityChanged();
    },
    hostDisconnected() {
      page.removeEventListener("click", pressed, true);
      doc.removeEventListener("visibilitychange", visibilityChanged);
      stop();
    },
  });
  return refresh;
}

mountCustomerMenu(document);
