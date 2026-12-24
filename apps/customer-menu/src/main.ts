import { TableCheckout } from "./table-checkout.js";
import { type MenuUnavailable, contentLanguageDisplayName, guestMenuWords } from "@waitron/shared";
import { followTable, type DishRequest } from "./guest-table.js";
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

function showMenu(doc: Document, main: HTMLElement, snapshot: CustomerMenuSnapshot) {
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
    watchAvailability(page, order, main);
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
) {
  const doc = page.ownerDocument;
  const { place, label } = order;
  page.place = order.visit ? undefined : label;
  if (order.visit && order.tablePay)
    page.checkout = new TableCheckout(guestVisit(main), () => page.requestUpdate());
  const refreshTable = order.visit
    ? followTable(
        guestVisit(main),
        page.menu!.language,
        (view, selected) => {
          page.checkout?.billChanged(view?.bill);
          page.table = view;
          if (selected || !view || view.movedAlone) page.chooseBill = false;
          page.place = view?.table.name;
          page.area = view?.table.area;
        },
        (result) => page.dishResult(result),
      )
    : undefined;
  if (refreshTable)
    page.sendDish = (dish) => {
      page.dishResult("pending");
      void refresh(undefined, undefined, dish);
    };
  page.orderState = "pending";
  let timer: number | undefined;
  let request: AbortController | undefined;
  let issued = 0;
  let applied = 0;
  async function refresh(selection?: string, what?: string, dish?: DishRequest, poll = false) {
    const sequence = ++issued;
    request ??= new AbortController();
    const { signal } = request;
    if (poll) void page.checkout?.refresh(signal);
    void refreshTable?.(signal, selection, what, dish);
    try {
      const response = await fetch("/_order/api/live/" + encodeURIComponent(place), {
        signal,
        cache: "no-store",
      });
      if (!response.ok) return;
      const live = (await response.json()) as {
        menuVersionId: string | null;
        ordering: { state: string };
        soldOut: MenuUnavailable;
      };
      const edition = live.menuVersionId;
      if (signal.aborted || sequence <= applied) return;
      if (edition && edition !== page.menu?.ordering?.edition) {
        const response = await fetch(
          "/_order/api/menu/" + edition + "/" + encodeURIComponent(page.menu!.language),
          { signal, cache: "no-store" },
        );
        const next = response.ok ? ((await response.json()) as CustomerMenuSnapshot) : undefined;
        if (signal.aborted || sequence <= applied) return;
        if (next?.menu.ordering?.edition !== edition) {
          page.orderState = "pending";
          applied = sequence;
          return;
        }
        applySnapshot(page, next);
        page.menuChanged = true;
        doc.getElementById("customer-menu-data")!.textContent = JSON.stringify({
          ...next,
          order,
        });
      }
      const menu = page.menu;
      if (menu?.ordering) {
        applied = sequence;
        page.orderState = live.ordering.state === "open" && edition ? "open" : "closed";
        page.menu = {
          ...menu,
          ordering: {
            ...menu.ordering,
            soldOut: live.soldOut.products,
            soldOutLabels: live.soldOut.optionLabels,
          },
        };
      }
    } catch {
      // Keep the last availability until the next successful read.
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
      const poll = () => void refresh(undefined, undefined, undefined, true);
      poll();
      timer = window.setInterval(poll, 10_000);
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
}

mountCustomerMenu(document);
