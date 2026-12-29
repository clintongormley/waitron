import { collectionKeys, selectedCollection } from "./collection-page.js";
import { basketKey } from "./customer-menu-basket.js";
import { forgetChangedOrder } from "./guest-table-send.js";
import { TableCheckout } from "./table-checkout.js";
import { customerOrderPath, type MenuUnavailable } from "@waitron/shared";
import { collectionValue, saveCollectionValue } from "./collection-send.js";
import type { CollectionAvailability } from "./customer-menu-place.js";
import { focusOrder, followTable, type DishRequest } from "./guest-table.js";
import { tableRefusal } from "./customer-menu-page-basket.js";
import { guestVisit, linkRefusal } from "./guest-visit.js";
import { addMenuFont } from "./customer-menu-page.js";
import type { CustomerMenuSnapshot } from "./customer-menu-snapshot.js";

type MenuPage = HTMLElementTagNameMap["customer-menu-page"];

export function focusMenuTitle(page: MenuPage, outcome?: string) {
  if (outcome !== "orderNotSent" && outcome !== "table.declined") return;
  if (page.checkout?.active || page.renderRoot?.querySelector("search:focus-within")) return;
  void page.updateComplete.then(() => {
    page.renderRoot.querySelector<HTMLElement>("header .menu-title")?.focus();
  });
}

export function endWaiting(page: MenuPage, body: string, reason?: string) {
  page.checkout?.closeOrderForm();
  page.awaitingPayment = false;
  page.waitingOrder = undefined;
  page.withdrawAction = undefined;
  page.waitingRefusal = reason;
  if (reason === "allergy") page.recoveredBody = body;
}

export function moveOrderDraft(page: MenuPage, draftKey: string) {
  const edition = page.menu?.ordering?.edition;
  const key = edition && basketKey(edition);
  if (!key || key === draftKey) return;
  const draft = collectionValue(draftKey);
  if (draft && saveCollectionValue(key, draft)) sessionStorage.removeItem(draftKey);
}

export function applyMenuAppearance(
  doc: Document,
  { appearance, fontUrls }: Pick<CustomerMenuSnapshot, "appearance" | "fontUrls">,
) {
  const prepared =
    appearance?.scheme === "light" || appearance?.scheme === "dark" ? appearance : undefined;
  doc.documentElement.style.colorScheme = prepared?.scheme ?? "light";
  for (const hash of prepared?.fontHashes ?? []) {
    const url = fontUrls?.[hash];
    if (url) addMenuFont(doc, hash, url);
  }

  return prepared;
}

export function applySnapshot(
  page: HTMLElementTagNameMap["customer-menu-page"],
  snapshot: CustomerMenuSnapshot,
) {
  const doc = page.ownerDocument;
  const { defaultLanguage, photos, photoUrls, logoUrl } = snapshot;
  const name = snapshot.order?.venueName;
  const menu = name ? { ...snapshot.menu, name } : snapshot.menu;
  page.menu = menu;
  doc.documentElement.lang = menu.language;
  doc.title = menu.name;
  const prepared = applyMenuAppearance(doc, snapshot);
  page.defaultLanguage = defaultLanguage;
  page.photos = photos;
  page.appearance = prepared;
  page.photoSource = (reference, use) => (use === "logo" ? logoUrl : photoUrls[reference]?.[use]);
}

export function watchAvailability(
  page: HTMLElementTagNameMap["customer-menu-page"],
  order: NonNullable<CustomerMenuSnapshot["order"]>,
  main: HTMLElement,
  refusal?: Response | string | import("./customer-menu-basket.js").CollectionLines,
) {
  const doc = page.ownerDocument;
  const { place, label } = order;
  page.place = order.visit ? undefined : label;
  const visit = order.visit ? guestVisit(main) : undefined;
  if (visit)
    void visit.then((pass) => {
      page.orderPass = pass ?? undefined;
      if (!pass && page.isConnected) page.orderRefusal = linkRefusal(main);
    });
  let acceptedBill: string | undefined;
  let sawDecline = false;
  page.addEventListener(
    "click",
    () => {
      sawDecline = page.orderOutcome === "table.declined";
      if (sawDecline && page.table?.ordering.state === "open") page.orderOutcome = undefined;
    },
    true,
  );
  const table = visit
    ? followTable(
        visit,
        page.menu!.language,
        (view, selected) => {
          if (page.inert) return;
          if (
            page.showOrder &&
            (page.withdrawAction ? !page.table && view : !page.table?.bill && view?.bill)
          )
            requestAnimationFrame(() => focusOrder(page.renderRoot));
          if (page.seatingRefused && !page.table?.bills.length && view?.bills.length)
            requestAnimationFrame(() => {
              const heading = page.renderRoot.querySelector<HTMLElement>(".bill-question");
              heading?.focus({ preventScroll: true });
            });
          page.checkout?.billChanged(view);
          if (
            sawDecline &&
            page.orderOutcome === "table.declined" &&
            view?.ordering.state === "open"
          )
            page.orderOutcome = undefined;
          if (page.orderOutcome === "dish.sent") {
            const bill = JSON.stringify(view?.bill);
            acceptedBill ??= bill;
            const mine = view?.bill?.courses
              .flatMap((course) => course.dishes)
              .filter((dish) => dish.mine);
            const served = mine?.length && mine.every((dish) => dish.state === "served");
            const paid = view?.bills.some((item) => item.billId === view.bill?.billId && item.paid);
            if ((acceptedBill !== bill || served || paid) && !page.checkout?.active)
              clearOutcome(page);
          }
          page.table = view;
          if (selected || !view || view.movedAlone) page.chooseBill = false;
          page.place = view?.table.name;
          page.area = view?.table.area;
        },
        () => page.inert,
        (result) => page.dishResult(result),
        (request) => page.dishResult("pending", request),
      )
    : undefined;
  if (table)
    page.sendDish = (dish) => {
      void refresh(undefined, undefined, dish);
    };
  page.orderState = "pending";
  if (visit && order.tablePay)
    page.checkout = new TableCheckout(
      visit,
      (resumed) => {
        if (resumed !== undefined) page.showOrder = resumed;
        page.requestUpdate();
      },
      (view) => (view ? table?.take(view) : void refresh()),
      (id, reason) => {
        if (forgetChangedOrder(id)) page.resolveOrder?.(undefined, reason);
      },
    );
  const refresh = watchPage(page, read);
  page.onVisitEnded = table?.end;
  page.onTableChange = (showOrder, startOwn) => {
    if (startOwn) table?.startOwn();
    page.showOrder = showOrder;
    void refresh();
  };
  let issued = 0;
  let applied = 0;
  const collecting = place === "collect" && !page.orderPass;
  const keys = collectionKeys(order.departmentId);
  if (collecting) page.collectionKeys = keys;
  const [saved, savedEdition] = collecting ? (collectionValue(keys.time)?.split("|") ?? []) : [];
  let chosen: string | null | undefined = saved === "now" ? null : saved;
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
  return (reason?: string) => {
    if (page.orderOutcome === "dish.sent") table?.orderAccepted();
    refusal = reason;
    void refresh();
  };

  async function read(signal: AbortSignal, selection?: string, what?: string, dish?: DishRequest) {
    const tableRead = table?.refresh(signal, selection, what, dish);
    const sequence = ++issued;
    const response = await fetch("/_order/api/live/" + encodeURIComponent(place), {
      signal,
      cache: "no-store",
    });
    if (!response.ok) return;
    type Live = CollectionAvailability & {
      menuVersionId: string | null;
      soldOut: MenuUnavailable;
    };
    const choices = (await response.json()) as Live | Live[];
    if (signal.aborted || page.inert || page.sendingCollection || sequence <= applied) return;
    if (
      collecting &&
      !order.departmentId &&
      Array.isArray(choices) &&
      choices.some((item) => item.departmentId)
    ) {
      location.replace(customerOrderPath(page.defaultLanguage, page.menu!.language));
      return;
    }
    const live = selectedCollection(choices, order.departmentId);
    if (!live) {
      applied = sequence;
      chosen = undefined;
      if (page.collection) {
        page.collection = {
          ...page.collection,
          ordering: { state: "closed" },
          times: [],
          now: null,
        };
        page.requestUpdate();
      }
      page.collectionAt = undefined;
      page.lostTime = undefined;
      page.choosingTime = false;
      page.orderState = "closed";
      if (collectionValue(keys.time)) sessionStorage.removeItem(keys.time);
      return;
    }
    const at =
      collecting && chosen === undefined ? (live.now ? null : live.times?.[0]?.at) : chosen;
    const slot =
      collecting && (at === null ? live.now : live.times?.find((time) => time.at === at));
    const lost = collecting && !slot && at !== undefined && live.ordering.state === "open";
    const restoring = collecting && !!saved && (!page.collection || Array.isArray(refusal));
    const edition = lost
      ? (restoring &&
          live.menus?.find((menu) => menu.menuVersionId === savedEdition)?.menuVersionId) ||
        (Array.isArray(refusal) && live.menuVersionId) ||
        page.menu?.ordering?.edition
      : slot
        ? slot.menuVersionId
        : live.menuVersionId;
    if (edition && edition !== page.menu?.ordering?.edition) {
      const response = await fetch(
        "/_order/api/menu/" + edition + "/" + encodeURIComponent(page.menu!.language),
        { signal, cache: "no-store" },
      );
      const next = response.ok ? ((await response.json()) as CustomerMenuSnapshot) : undefined;
      if (signal.aborted || page.inert || page.sendingCollection || sequence <= applied) return;
      if (next?.menu.ordering?.edition !== edition) {
        page.orderState = "pending";
        applied = sequence;
        return;
      }
      const changed = !restoring && !!page.menu?.ordering?.edition;
      applySnapshot(page, { ...next, order });
      page.menuChanged = changed;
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
          saveCollectionValue(keys.time, [at ?? "now", slot.menuVersionId].join("|"));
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
        await tableRead;
        if (signal.aborted || !refusal) return;
        if (typeof refusal === "string") {
          if (!page.table) return;
        } else if (visit && !Array.isArray(refusal)) {
          const reason = await tableRefusal(refusal.clone());
          if (signal.aborted || !refusal) return;
          if (reason === "visitEnded") {
            refusal = undefined;
            page.orderRefusal = "orderRejected";
            page.onVisitEnded?.();
            return;
          }
          if (reason.startsWith("bill.") || reason === "ordersClosed") page.orderRefusal = reason;
          if (reason === "table.seated") page.seatingRefused = true;
          if (reason === "refreshTable") page.orderRefusal = "orderRejected";
          if (!page.table) return;
        }
        if (Array.isArray(refusal) && page.orderState !== "open") return;
        const response = refusal;
        refusal = undefined;
        await page.updateComplete;
        if (signal.aborted) return;
        if (page.orderState === "closed" && typeof response === "string")
          page.orderRefusal = "orderNotSent";
        else page.showBasket(response);
      }
    }
  }
}

function clearOutcome(page: MenuPage) {
  page.orderOutcome = undefined;
  if (page.orderAnnouncement) page.orderAnnouncement.textContent = "";
}

export function watchPage(
  page: HTMLElementTagNameMap["customer-menu-page"],
  read: (
    signal: AbortSignal,
    selection?: string,
    what?: string,
    dish?: DishRequest,
  ) => Promise<void>,
) {
  const doc = page.ownerDocument;
  let timer: number | undefined;
  let request: AbortController | undefined;
  async function refresh(selection?: string, what?: string, dish?: DishRequest, poll = false) {
    request ??= new AbortController();
    try {
      if (poll) void page.checkout?.refresh(request.signal);
      await read(request.signal, selection, what, dish);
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
      const poll = () => void refresh(undefined, undefined, undefined, true);
      poll();
      timer = window.setInterval(poll, 10_000);
    }
  }
  function pressed(event: Event) {
    if (page.orderOutcome && !["table.declined", "pay.visit.ended"].includes(page.orderOutcome)) {
      clearOutcome(page);
    }
    page.waitingRefusal = undefined;
    page.orderRefusal = undefined;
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
