import { orderLinks, rememberOrder } from "./collection-navigation.js";
import { visuallyHiddenStyles } from "@waitron/ui/src/base-styles.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { watchFirstRead } from "@waitron/ui/src/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { menuLanguages, showFront, type MenuFront } from "./customer-menu-front.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { html, render } from "lit";
import { formMessage, formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import {
  type ChangedOrder,
  prepareChange,
  orderActions,
  focusCancel,
  cancelledOrder,
  cancelCollection,
  receivedOrder,
  type OrderView,
} from "./collection-received.js";
import { collectionValue, saveCollectionValue, sendCollection } from "./collection-send.js";
import {
  checkoutFor,
  checkOtherPayment,
  hasOtherPayment,
  PaymentPending,
  LinkWait,
  payCollection,
  readPayment,
  releaseUnanswered,
  rememberPaidCollection,
  stopPayment,
  paymentMessage,
  paymentSummary,
  type PaymentStatus,
} from "./collection-checkout.js";
import type { CollectionAvailability } from "./customer-menu-place.js";
import {
  customerMenuPath,
  parseCustomerMenuPath,
  formatMoney,
  guestMenuWords,
} from "@waitron/shared";
import { tableRefusal } from "./customer-menu-page-basket.js";
import {
  orderAnnouncement,
  pendingTableOrder,
  sendTableOrder,
  tableDecision,
} from "./guest-table-send.js";
import * as liveMenu from "./customer-menu-live.js";
import { guestVisit } from "./guest-visit.js";
import { dropOtherEnvironment } from "./saved-environment.js";
import type { CustomerMenuSnapshot } from "./customer-menu-snapshot.js";

function paymentReturn(
  main: HTMLElement,
  payment: PaymentStatus & { paymentId: string },
  fresh = false,
  venue?: CustomerMenuSnapshot,
) {
  const id = payment.paymentId;
  const table = !fresh && sessionStorage.getItem("guest-payment:" + id);
  if (table && /^\/_order\/[ot]\//.test(table)) {
    location.replace(table);
    return;
  }
  const key = !fresh && sessionStorage.getItem("collection-payment:" + id);
  if (key) {
    sessionStorage.setItem("collection-order-key", key);
    sessionStorage.setItem("collection-return", id);
    const selected = sessionStorage.getItem("collection-language:" + id);
    location.replace("/_order/collect" + (selected ? "#" + encodeURIComponent(selected) : ""));
    return;
  }
  const { language, text } = guestMenuWords(navigator.languages, "en");
  const panel = main.ownerDocument.createElement("section");
  const paragraph = main.ownerDocument.createElement("p");
  paragraph.lang = language;
  panel.className = "collection-status payment-return";
  paragraph.role = "status";
  panel.append(paragraph);
  if (venue) {
    const page = main.ownerDocument.createElement("customer-menu-page");
    page.standalone = true;
    liveMenu.applySnapshot(page, venue);
    page.append(panel);
    main.replaceChildren(page);
  } else main.replaceChildren(panel);
  function show(status?: PaymentStatus) {
    paragraph.textContent = paymentSummary(status, text);
    if (venue && (status?.state === "stopped" || status?.state === "refunded")) {
      const back = main.ownerDocument.createElement("wt-button");
      back.textContent = text.backToMenu!;
      back.onclick = () => location.replace("/_order/collect");
      const foot = main.ownerDocument.createElement("wt-foot-button-bar");
      foot.append(back);
      panel.append(foot);
    }
  }
  if (fresh) show(payment);
  else paragraph.textContent = paymentSummary(payment, text);
  async function refresh() {
    if (!paragraph.isConnected) return;
    const latest = await readPayment(id, AbortSignal.timeout(10000)).catch(() => undefined);
    show(latest);
    if (!latest || latest.state === "starting" || latest.state === "waiting")
      window.setTimeout(() => void refresh(), 10000);
  }
  if (fresh) window.setTimeout(() => void refresh(), 10000);
  else void refresh();
}

export function mountCustomerMenu(doc: Document, previousOrder?: string): void {
  const served = doc.getElementById("customer-menu-data");
  const data = served?.textContent;
  const main = doc.getElementById("customer-menu");
  if (!data || !main) return;
  const snapshot = JSON.parse(data) as
    | CustomerMenuSnapshot
    | { front: MenuFront }
    | { venue?: CustomerMenuSnapshot; payment: PaymentStatus & { paymentId: string } };
  if ("front" in snapshot) return showFront(main, snapshot.front);
  if ("payment" in snapshot) return paymentReturn(main, snapshot.payment, false, snapshot.venue);
  const { order, menu } = snapshot;
  dropOtherEnvironment(served, order?.environment);
  // Basket storage is keyed by pathname, including on return from payment.
  const entry = order?.place === "collect" && parseCustomerMenuPath(location.pathname);
  if (entry && entry.ordering) {
    history.replaceState(
      null,
      "",
      "/_order/collect" + (entry.language ? "#" + encodeURIComponent(entry.language) : ""),
    );
  }
  if (order?.place === "collect" && location.pathname.startsWith("/_order/o/")) {
    const key = location.pathname.slice("/_order/o/".length);
    history.replaceState(null, "", "/_order/collect" + location.hash);
    sessionStorage.setItem("collection-order-key", key);
  }
  if (order?.visit) void guestVisit(main, pendingTableOrder()?.pass);
  const language = location.hash.slice(1).split("/")[0];
  if (
    order &&
    menu.ordering &&
    language &&
    language !== menu.language &&
    menu.languages.includes(language)
  ) {
    if (order.place === "collect" && !menu.ordering.edition) {
      // The empty week has no translated items or edition to fetch.
      showMenu(
        doc,
        main,
        { ...snapshot, menu: { ...menu, language } },
        false,
        undefined,
        previousOrder,
      );
      return;
    }
    const hash = location.hash;
    void fetch("/_order/api/menu/" + menu.ordering.edition + "/" + encodeURIComponent(language))
      .then(async (reply) => {
        if (!reply.ok) return snapshot;
        return { ...((await reply.json()) as CustomerMenuSnapshot), order };
      })
      .catch(() => snapshot)
      .then((selected) => {
        if (!main.isConnected) return;
        if (hash !== location.hash) mountCustomerMenu(doc, previousOrder);
        else {
          const previous = main.querySelector("customer-menu-page");
          showMenu(
            doc,
            main,
            selected,
            false,
            previous?.waitingRefusal,
            previousOrder,
            previous?.showOrder,
            undefined,
            previous?.orderOutcome,
          );
        }
      });
    return;
  }
  showMenu(doc, main, snapshot, false, undefined, previousOrder);
}

function showMenu(
  doc: Document,
  main: HTMLElement,
  snapshot: CustomerMenuSnapshot,
  unanswered = false,
  refusal?: Response | string | import("./customer-menu-basket.js").CollectionLines,
  previousOrder?: string,
  sent = false,
  recoveredBody?: string,
  outcome?: string,
) {
  const { address, order, menu, defaultLanguage, cloudOrigin } = snapshot;
  const page = doc.createElement("customer-menu-page");
  page.standalone = true;
  const languagePath = (language: string) =>
    order
      ? location.pathname + "#" + encodeURIComponent(language)
      : customerMenuPath(defaultLanguage, address, language);
  page.publicMenuPath = languagePath(menu.language);
  page.cloudOrigin = cloudOrigin;
  liveMenu.applySnapshot(page, snapshot);
  const pending = order?.visit && pendingTableOrder();
  if (order && menu.ordering && location.pathname.startsWith("/_order/")) {
    let refreshOrder: ReturnType<typeof liveMenu.watchAvailability> | undefined;
    page.showOrder = sent || !!(pending && pending.waiting);
    page.orderOutcome = outcome;
    page.recoveredBody = recoveredBody;
    if (pending) page.waitingOrder = pending.summary;
    if (order.visit) page.onCollectionSent = () => showMenu(doc, main, snapshot, true);
    if (pending || order.place === "collect") {
      const { text, language } = guestMenuWords(menu.language, defaultLanguage);
      const panel = doc.createElement("section");
      panel.lang = language;
      const currentOrder = Array.isArray(refusal) ? null : collectionValue("collection-order-key");
      const key = pending ? null : (previousOrder ?? currentOrder);
      const loading = () =>
        watchFirstRead((stage) => {
          if (!panel.isConnected) return;
          render(
            html`<style>
                ${firstReadNoticeStyles.cssText}
              </style>
              <wt-placeholder style="height: 2rem; width: 70%"></wt-placeholder>
              ${stage === "waiting" ? firstReadNotice(stage, readStateCopy(language)) : ""}`,
            panel,
          );
        });
      const savedOrder = collectionValue("collection-menu-order");
      if (!pending && !key && hasOtherPayment(savedOrder)) {
        const stopLoading = loading();
        panel.className = "collection-status payment-return";
        page.append(panel);
        main.replaceChildren(page);
        async function check() {
          if (!panel.isConnected) return;
          try {
            const other = await checkOtherPayment();
            if (!panel.isConnected) return;
            if (other) paymentReturn(main, other, true, snapshot);
            else showMenu(doc, main, snapshot, unanswered, refusal);
          } catch (error) {
            if (!panel.isConnected) return;
            render(
              html`<p role="status">
                ${error instanceof PaymentPending ? text.waitingForPayment : text.statusUnavailable}
              </p>`,
              panel,
            );
            window.setTimeout(() => void check(), 2000);
          } finally {
            stopLoading();
          }
        }
        void check();
        return;
      }
      const links = () =>
        orderLinks(page, text.yourOrder!, key, currentOrder ?? savedOrder, (earlier) =>
          showMenu(doc, main, snapshot, false, undefined, earlier),
        );
      if (!pending && !key && !collectionValue("collection-pending")) links();
      const orderSummary = (
        saved: { name: string; email: string; summary?: string; dishes?: string[] },
        total?: string,
        menuButton?: ReturnType<typeof html>,
      ) =>
        html`<style>
            ${formMessageStyles.cssText}
          </style>
          ${menuButton}
          <h2 tabindex="-1">${text.yourOrder}</h2>
          <strong class="retry-time">${saved.summary}</strong>
          ${saved.dishes?.map((dish) => html`<div>${dish}</div>`)}
          <div>${text.orderTotal}<span>${total}</span></div>
          <wt-input readonly label=${text.collectionName!} .value=${saved.name}></wt-input>
          <wt-input readonly label=${text.receiptEmail!} .value=${saved.email}></wt-input> `;
      if (key) {
        if (!previousOrder) sessionStorage.removeItem("collection-menu-order");
        panel.className = "collection-status";
        const stopLoading = loading();
        page.append(panel);
        let zone: string | undefined;
        const back = (recoverable: boolean) => {
          if (!recoverable) rememberOrder(key, null);
          if (previousOrder) {
            if (currentOrder) {
              sessionStorage.setItem("collection-menu-order", currentOrder);
              sessionStorage.removeItem("collection-order-key");
            }
            return showMenu(doc, main, snapshot);
          }
          const checkout = checkoutFor(key);
          if (checkout?.entries) {
            const { name, email, time } = checkout;
            saveCollectionValue("collection-contact", JSON.stringify({ name, email }));
            if (time) saveCollectionValue("collection-time", time);
          }
          if (recoverable) sessionStorage.setItem("collection-menu-order", key);
          sessionStorage.removeItem("collection-order-key");
          showMenu(doc, main, snapshot);
        };
        let linked = false;
        let issued = 0;
        let applied = 0;
        let confirmed = false;
        let failures = 0;
        let attempted = !!checkoutFor(key)?.paymentId;
        let paying = false;
        let opening = false;
        let linkDelay = 1000;
        let retryLinkAt = 0;
        let navigating = false;
        const leftPage = () => {
          if (navigating) navigating = opening = false;
        };
        page.addController({
          hostConnected: () => window.addEventListener("pagehide", leftPage),
          hostDisconnected: () => window.removeEventListener("pagehide", leftPage),
        });
        let retrying = false;
        let refused: string[] | undefined;
        let failed = false;
        let waiting = false;
        let payment: PaymentStatus | undefined;
        let changed: { toBill: string; owed: string } | undefined;
        let refusalMessage: string | undefined;
        const showPayment = () => {
          stopLoading();
          const stopped = payment?.state === "stopped";
          const pending = payment?.state === "waiting" || payment?.state === "starting";
          const checkout = checkoutFor(key);
          if (
            checkout &&
            !checkout.stopping &&
            (!checkout.statusOnly || stopped) &&
            waiting &&
            ((opening && !retrying) ||
              failed ||
              changed ||
              stopped ||
              (pending && payment?.declined))
          ) {
            const total = formatMoney(changed?.owed ?? checkout.expectedTotal, language);
            const entering = !panel.querySelector(".retry-time");
            const menuButton = html`<wt-button
              variant="ghost"
              icon="chevron-left"
              ?disabled=${(opening && paying) || (!refused && !changed && !stopped && !checkout.paymentId)}
              ?loading=${paying && !opening}
              @click=${() => (refused ? back(false) : changed && !checkout.paymentId ? back(true) : act(true))}
              >${text.menu}</wt-button
            >`;
            render(
              html`${orderSummary(checkout, total, menuButton)}
                <wt-foot-button-bar>
                  ${failed ? (refused ?? [text.checkFailed!]).map((line) => formMessage(line, "message")) : opening || (stopped && !changed) ? "" : formMessage(changed ? text.priceChanged!.replace("{price}", formatMoney(changed.toBill, language)) : text.cardDeclined!, "message")}
                  ${
                    refused
                      ? ""
                      : html`<wt-button
                          variant="primary"
                          ?disabled=${paying && !opening}
                          ?loading=${opening}
                          @click=${() => act(false)}
                          >${failed && !stopped ? text.tryAgain : text.payTotal!.replace("{price}", total)}</wt-button
                        >`
                  }
                </wt-foot-button-bar>`,
              panel,
            );
            if (entering) panel.querySelector("h2")?.focus();
            return;
          }
          const message =
            refusalMessage ??
            paymentMessage(payment ?? { state: "starting", declined: false }, text);
          render(
            html`<style>
                ${formMessageStyles.cssText}
              </style>
              <p role="status">${message}</p>
              ${payment?.declined && !checkout?.stopping ? formMessage(text.cardDeclined!, "message") : ""}
              ${failed ? formMessage(text.checkFailed!, "message") : ""}
              ${
                waiting &&
                checkout &&
                !checkout.stopping &&
                !refusalMessage &&
                (stopped || (!checkout.statusOnly && (!payment || pending)))
                  ? html`<wt-button
                      variant="primary"
                      ?loading=${retrying}
                      ?disabled=${paying && !opening}
                      @click=${() => act(false, true)}
                    >
                      ${stopped ? text.payTotal!.replace("{price}", formatMoney(checkout.expectedTotal, language)) : text.tryAgain}
                    </wt-button>`
                  : ""
              }
              ${
                pending && !checkout?.statusOnly
                  ? html`<wt-button
                      ?loading=${paying && !opening}
                      ?disabled=${retrying}
                      @click=${() => act(true)}
                      icon="chevron-left"
                      >${text.menu}</wt-button
                    >`
                  : ""
              }
              ${stopped ? html`<wt-button ?disabled=${paying} @click=${() => back(true)}>${text.backToMenu}</wt-button>` : ""}`,
            panel,
          );
        };
        let remainingWait = 60;
        function waitForLink(delay: number) {
          opening = true;
          retryLinkAt = Date.now() + delay;
          window.setTimeout(() => {
            if (panel.isConnected && opening && doc.visibilityState === "visible") void refresh();
          }, delay);
        }
        async function act(stop: boolean, retry = false) {
          if (paying || (!stop && !waiting)) return;
          applied = ++issued;
          attempted = paying = true;
          retrying = retry;
          opening = !stop;
          navigating = false;
          const confirmed = changed?.owed;
          changed = undefined;
          refused = undefined;
          failed = false;
          showPayment();
          try {
            const result = stop
              ? await stopPayment(key!, checkoutFor(key!)!.paymentId!, payment?.state === "stopped")
              : await payCollection(key!, payment?.state === "stopped", confirmed);
            opening = false;
            if ("other" in result) return paymentReturn(main, result.other, true, snapshot);
            if ("code" in result) {
              if (result.code !== "payment.amount_changed") payment = undefined;
              switch (result.code) {
                case "payment.amount_changed":
                  changed = result.params;
                  break;
                case "order.not_payable":
                  refusalMessage = {
                    paid: text.paymentReceived,
                    expired: text.orderExpired,
                    cancelled: text.orderCancelled,
                  }[result.params.state];
                  break;
                case "copied_bill.unanswered":
                  refusalMessage = text.paymentUnconfirmed;
                  break;
                case "payment.in_progress":
                  paying = false;
                  await refresh();
                  break;
                case "invoice_delivery.email_unavailable":
                case "submission.id_reused":
                  refused =
                    result.code === "invoice_delivery.email_unavailable"
                      ? [text.cardDeclined!, text.receiptUnavailable!]
                      : [text.checkFailed!];
                  failed = true;
                  break;
                default:
                  failed = true;
              }
              return;
            }
            payment = result;
            if (!panel.isConnected) return;
            if (
              !stop &&
              (result.state === "starting" || (result.state === "waiting" && !result.payUrl)) &&
              !result.declined
            ) {
              waitForLink(linkDelay);
              linkDelay = Math.min(8000, linkDelay * 2);
            }
            if (!stop && result.state === "waiting" && result.payUrl) {
              sessionStorage.setItem("collection-language:" + result.paymentId, menu.language);
              location.assign(result.payUrl);
              navigating = opening = true;
            }
            if (stop || payment.state === "stopped") {
              waiting = false;
              paying = false;
              await refresh();
              return;
            }
          } catch (error) {
            if (error instanceof LinkWait && error.seconds <= remainingWait) {
              remainingWait -= error.seconds;
              waitForLink(error.seconds * 1000);
              return;
            }
            opening = false;
            failed = true;
            if (!stop || payment?.state !== "stopped") payment = undefined;
          } finally {
            retrying = false;
            paying = false;
            if (panel.isConnected && waiting) showPayment();
          }
        }
        let cutoff: number | undefined;
        let asking = false;
        let change = false;
        const pendingChange = "collection-change:" + key;
        const savedChange = () =>
          JSON.parse(collectionValue(pendingChange) ?? "null") as ChangedOrder | null;
        const restore = async (result: ChangedOrder, view: OrderView) => {
          const live = await fetch("/_order/api/live/collect", {
            signal: AbortSignal.timeout(10000),
            cache: "no-store",
          })
            .then(async (r) => (r.ok ? ((await r.json()) as CollectionAvailability) : undefined))
            .catch(() => undefined);
          if (!panel.isConnected || savedChange()?.id !== result.id) return;
          if (live?.ordering.state !== "open") return showCancelled(view);
          prepareChange(key, result, view.number);
          showMenu(doc, main, snapshot, false, result.basket.lines);
        };
        let cancelling = false;
        let cancelError = "";
        let cancelPhone: string | null | undefined;
        let progress: OrderView["progress"];
        let refusalRead = 0;
        let submissionId: string | undefined;
        const showCancelled = (view: OrderView) => {
          stopLoading();
          window.clearTimeout(cutoff);
          const previous = panel.querySelector("h2");
          const recoverable =
            view.number != null &&
            (!!savedChange() || !!view.refundDeclined || (!view.refunded && !view.refundedCash));
          rememberOrder(key, recoverable ? view.number : null);
          render(
            cancelledOrder(view, language, text, () => back(recoverable)),
            panel,
          );
          const heading = panel.querySelector("h2");
          if (heading !== previous) heading?.focus();
        };
        function showReceived(view: OrderView) {
          if (progress !== view.progress && applied !== refusalRead) cancelError = "";
          progress = view.progress;
          if (cancelError === "paused" && view.basket && applied !== refusalRead) cancelError = "";
          const canCancel =
            !!view.cancelUntil &&
            Date.parse(view.at) < Date.parse(view.cancelUntil) &&
            cancelError !== "cannotCancel" &&
            cancelError !== "cannotChange";
          const canChange =
            canCancel &&
            !!view.basket &&
            cancelError !== "paused" &&
            cancelError !== "cancelFailed";
          const closed = asking && !(change ? canChange : canCancel);
          if (closed || (cancelError === "checkFailed" && !canCancel)) {
            asking = false;
            cancelError = canCancel ? "paused" : change ? "cannotChange" : "cannotCancel";
          }
          const ask = (value: boolean, changing = false) => {
            if (value) change = changing;
            asking = value;
            cancelError = "";
            showReceived(view);
            if (value) panel.querySelector<HTMLElement>(".cancel-question")?.focus();
            else void focusCancel(panel, change);
          };
          const send = async () => {
            if (cancelling) return;
            applied = ++issued;
            cancelling = true;
            showReceived(view);
            const saved =
              change && view.basket
                ? (savedChange() ?? {
                    id: crypto.randomUUID(),
                    basket: view.basket,
                    paid: view.paid,
                  })
                : null;
            const failed = { message: "checkFailed", phone: null };
            const result =
              saved && !saveCollectionValue(pendingChange, JSON.stringify(saved))
                ? failed
                : await cancelCollection(
                    key!,
                    saved?.id ?? (submissionId ??= crypto.randomUUID()),
                    change,
                  ).catch(() => failed);
            cancelling = asking = false;
            if (!panel.isConnected) return;
            if ("state" in result) return saved ? restore(saved, result) : showCancelled(result);
            if (result.message !== "checkFailed") sessionStorage.removeItem(pendingChange);
            cancelError = result.message;
            cancelPhone = result.phone;
            showReceived(view);
            if (!canCancel || cancelError === "cannotCancel" || cancelError === "cannotChange")
              panel.querySelector("h2")?.focus();
            else void focusCancel(panel);
            refusalRead = issued + 1;
            void refresh();
          };
          render(
            html`${receivedOrder(view, zone!, language, text)}
            ${orderActions({ change, asking, cancelling, cancelError, cancelPhone, canChange, canCancel, view, language, text, ask, send, back })}`,
            panel,
          );
          if (closed) panel.querySelector("h2")?.focus();
        }
        const refresh = liveMenu.watchPage(page, async (lifetime) => {
          if (paying || cancelling) return;
          const sequence = ++issued;
          const signal = AbortSignal.any([lifetime, AbortSignal.timeout(10000)]);
          const current = () => {
            if (lifetime.aborted || sequence < applied) return false;
            applied = sequence;
            return true;
          };
          const unavailable = (
            message = text.statusUnavailable,
            reason: "retry" | "ended" | "unknown" = "unknown",
          ) => {
            if (!current()) return;
            stopLoading();
            waiting = false;
            window.clearTimeout(cutoff);
            render(
              html`<p role="status">${message}</p>
                ${reason === "retry" && ++failures === 1 ? null : html`<wt-button @click=${() => back(reason !== "ended")}>${text.backToMenu}</wt-button>`}`,
              panel,
            );
          };
          try {
            const returned = sessionStorage.getItem("collection-return");
            const id =
              checkoutFor(key)?.paymentId ??
              (returned && sessionStorage.getItem("collection-payment:" + returned) === key
                ? returned
                : null);
            const latest = id ? await readPayment(id, signal).catch(() => undefined) : undefined;
            if (lifetime.aborted || sequence < applied) return;
            const response = await fetch("/_order/api/order", {
              headers: { Authorization: "Bearer " + key, "Accept-Language": menu.language },
              cache: "no-store",
              signal,
            });
            if (!confirmed && (response.status === 401 || response.status === 410)) {
              const refusal = (await response.json().catch(() => null)) as {
                error?: { code: string };
              } | null;
              const code = refusal?.error?.code;
              const ended = code === "pass.invalid" || code === "order.closed";
              if (latest || ended)
                return unavailable(
                  latest ? paymentSummary(latest, text) : text.statusUnavailable,
                  ended ? "ended" : "unknown",
                );
            }
            if (!response.ok) throw new Error("Order unavailable");
            const view = (await response.json()) as OrderView;
            if (!current()) return;
            if (
              !location.hash &&
              view.language &&
              view.language !== menu.language &&
              menu.languages.includes(view.language)
            ) {
              history.replaceState(null, "", languagePath(view.language));
              mountCustomerMenu(doc, previousOrder);
              return;
            }
            failures = 0;
            if (view.state === "cancelled" || view.state === "expired") confirmed = true;
            waiting = false;
            if (view.state === "expired" || view.state === "cancelled" || view.state === "received")
              void releaseUnanswered(key);
            if (
              view.state === "cancelled" &&
              checkoutFor(key)?.stopping &&
              latest?.state === "stopped"
            )
              return back(false);
            if (
              (view.state === "received" || view.state === "cancelled") &&
              view.venue?.name &&
              page.collectionVenue !== view.venue.name
            ) {
              page.collectionVenue = view.venue.name;
              page.requestUpdate();
            }
            if (!linked && (view.state === "received" || view.state === "cancelled")) {
              links();
              linked = true;
            }
            if (view.state === "cancelled") {
              const saved = savedChange();
              if (saved) {
                const result = await cancelCollection(key, saved.id, true);
                if (!current() || savedChange()?.id !== saved.id) return;
                if ("state" in result) return restore(saved, view);
                if (result.message !== "checkFailed") sessionStorage.removeItem(pendingChange);
              }
              return showCancelled(view);
            }
            if (view.state === "expired") return unavailable(text.orderExpired, "ended");
            if (view.state === "waiting_for_payment") {
              waiting = !!view.payBy && Date.parse(view.at) < Date.parse(view.payBy);
              if ((!waiting && !latest) || !checkoutFor(key)) {
                stopLoading();
                if (latest) unavailable(paymentSummary(latest, text));
                else render(html`<p role="status">${text.waitingForPayment}</p>`, panel);
                return;
              }
              if (latest?.state === "stopped" && checkoutFor(key)?.stopping) {
                if (payment?.state === "stopped") return back(false);
                return act(true);
              }
              payment = latest;
              if (
                !waiting ||
                (latest?.declined && !navigating) ||
                (latest && latest.state !== "starting" && latest.state !== "waiting")
              )
                opening = false;
              if ((!attempted || (opening && !navigating && Date.now() >= retryLinkAt)) && waiting)
                void act(false);
              else showPayment();
              return;
            }
            if (view.state !== "received") return unavailable();
            rememberPaidCollection(key);
            rememberOrder(key, view.progress === "collected" ? null : view.number);
            if (!zone) {
              const live = await fetch("/_order/api/live/collect", { signal, cache: "no-store" });
              if (!live.ok) return unavailable();
              zone = ((await live.json()) as CollectionAvailability).timeZone;
            }
            if (!zone) return unavailable();
            if (!current()) return;
            stopLoading();
            window.clearTimeout(cutoff);
            if (view.cancelUntil && Date.parse(view.at) < Date.parse(view.cancelUntil)) {
              cutoff = window.setTimeout(
                () => {
                  view.cancelUntil = null;
                  if (panel.isConnected && !cancelling) showReceived(view);
                },
                Date.parse(view.cancelUntil) - Date.parse(view.at),
              );
            }
            showReceived(view);
            if (!confirmed) panel.querySelector("h2")?.focus();
            confirmed = true;
          } catch {
            if (!confirmed) unavailable(text.statusUnavailable, "retry");
          }
        });
      }
      if (!pending)
        page.onCollectionSent = (state) => showMenu(doc, main, snapshot, state === "unanswered");
      if (pending || (!key && collectionValue("collection-pending"))) {
        panel.className = pending ? "collection-status table-retry" : "collection-status";
        if (!(pending && pending.waiting)) page.append(panel);
        const saved = (
          pending ? pending.summary : JSON.parse(collectionValue("collection-contact") ?? "{}")
        ) as {
          draftKey: string;
          more?: boolean;
          name: string;
          email: string;
          until: number;
          summary?: string;
          dishes?: string[];
          total?: string;
        };
        const retryLabel = !pending
          ? text.tryAgain
          : pending.summary?.needsWaiter === undefined
            ? text.sendKitchen
            : pending.summary.needsWaiter
              ? text.sendOrder
              : text.payTotal!.replace("{price}", formatMoney(pending.summary.total, language));
        const show = (sending: boolean) =>
          render(
            html`${pending ? "" : orderSummary(saved, saved.total)}
              <wt-foot-button-bar>
                ${sending ? "" : formMessage(text.checkFailed!, "message")}
                <wt-button variant="primary" ?loading=${sending} @click=${() => retry(true)}
                  >${retryLabel}</wt-button
                >
              </wt-foot-button-bar>`,
            panel,
          );
        const unansweredOrder = () => {
          show(false);
          if (pending) requestAnimationFrame(() => panel.querySelector("wt-button")?.focus());
        };
        const retry = (manual = false) => {
          show(true);
          if (pending) {
            void sendTableOrder(manual ? "retry" : undefined).then(
              (accepted) => {
                if (pendingTableOrder()?.waiting) return showMenu(doc, main, snapshot);
                if (!accepted) return unansweredOrder();
                if (saved.more) liveMenu.moveOrderDraft(page, saved.draftKey);
                else sessionStorage.removeItem(saved.draftKey);
                showMenu(doc, main, snapshot, false, undefined, undefined, true);
              },
              async (error: unknown) => {
                const refusal =
                  error instanceof Response
                    ? new Response(await error.text(), { status: error.status })
                    : undefined;
                const reason = await tableRefusal(refusal?.clone(), saved.more);
                if (saved.more) liveMenu.moveOrderDraft(page, saved.draftKey);
                const showOrder = saved.more || reason === "showTableOrder";
                showMenu(
                  doc,
                  main,
                  snapshot,
                  false,
                  showOrder && reason !== "visitEnded" ? undefined : refusal,
                  undefined,
                  showOrder,
                  saved.more ? undefined : pending.body,
                  saved.more && reason !== "showTableOrder" ? reason : undefined,
                );
              },
            );
            return;
          }
          void sendCollection(undefined, saved.until).then(
            () => showMenu(doc, main, snapshot),
            (error: unknown) => {
              if (collectionValue("collection-pending")) show(false);
              else
                showMenu(doc, main, snapshot, false, error instanceof Response ? error : undefined);
            },
          );
        };
        if (pending && pending.waiting) {
          let withdrawing = false;
          let ended = false;
          const withdraw = () => decide("withdraw");
          const { waiting, summary } = pending;
          const pay = () =>
            page.checkout?.payOrder(waiting, summary!, (back) => decide("withdraw", back));
          page.awaitingPayment = !!pending.payable;
          if (pending.payable && summary?.needsWaiter === false) queueMicrotask(pay);
          const display = (failed = false) => {
            page.withdrawAction = html`${failed ? formMessage(text.checkFailed!, "message") : ""}
              <wt-button variant="secondary" ?loading=${withdrawing} @click=${withdraw}
                >${text.changeOrder}</wt-button
              >${page.awaitingPayment && summary ? html`<wt-button variant="primary" @click=${pay}>${text.payTotal!.replace("{price}", formatMoney(summary.total, language))}</wt-button>` : ""}`;
          };
          page.resolveOrder = (message, reason) => {
            ended = true;
            if (saved.more && reason) {
              message = reason;
              reason = undefined;
            }
            liveMenu.endWaiting(page, pending.body, reason);
            page.orderOutcome = message;
            if (page.orderAnnouncement)
              page.orderAnnouncement.textContent =
                message === "dish.sent" || message === "orderNotSent" ? text[message]! : "";
            if (message === "pay.visit.ended") {
              page.orderRefusal = message;
              page.onVisitEnded?.();
              return;
            }
            liveMenu.moveOrderDraft(page, saved.draftKey);
            if (!saved.more && (reason || message === "orderNotSent")) page.showOrder = false;
            refreshOrder?.(reason);
            liveMenu.focusMenuTitle(page, message);
          };
          const current = () => main.querySelector("customer-menu-page");
          const decide = async (action?: "withdraw", back = false) => {
            if (ended || withdrawing) return;
            if (action) {
              withdrawing = true;
              display();
            }
            try {
              const decision = await tableDecision(action, page.awaitingPayment);
              if (decision.state === "waiting" || decision.state === "pay") {
                if (!page.isConnected) return;
                const payable = decision.state === "pay";
                if (!payable || decision.updated) page.checkout?.closeOrderForm();
                if (page.awaitingPayment === payable && !decision.updated) return;
                if (decision.updated) Object.assign(summary!, decision.updated);
                if (payable && summary?.needsWaiter === false) pay();
                page.awaitingPayment = pending.payable = payable;
                if (page.orderAnnouncement)
                  page.orderAnnouncement.textContent = orderAnnouncement(pending, text, language);
                display();
                return;
              }
              if (back && decision.state === "withdrawn") {
                page.resolveOrder?.();
                page.showOrder = false;
                page.showBasket();
                return;
              }
              const completed = ["sent", "paid", "bill"].includes(decision.state);
              if (decision.state === "refused") {
                current()?.resolveOrder?.(undefined, decision.reason ?? "orderRejected");
                return;
              }
              current()?.checkout?.recordChanges(decision);
              if (completed && !saved.more) sessionStorage.removeItem(saved.draftKey);
              const message =
                decision.state === "sent"
                  ? "dish.sent"
                  : decision.state !== "declined"
                    ? "orderNotSent"
                    : "table.declined";
              const announce = !completed || decision.state === "sent";
              current()?.resolveOrder?.(announce ? message : undefined);
            } catch (error) {
              if (error instanceof Response && (error.status === 401 || error.status === 410)) {
                ended = true;
                current()?.resolveOrder?.("pay.visit.ended");
              }
            } finally {
              if (action) {
                withdrawing = false;
                if (!ended && page.isConnected) {
                  if (back) page.checkout?.withdrawalFailed();
                  else display(true);
                }
              }
            }
          };
          display();
          liveMenu.watchPage(page, async (_, event) => {
            if (!event) await decide();
          });
        } else if (unanswered || (!pending && !(Date.now() < saved.until))) unansweredOrder();
        else retry();
      }
    }
    if (outcome === "pay.visit.ended") page.orderRefusal = outcome;
    else if (!page.querySelector(".collection-status"))
      refreshOrder = liveMenu.watchAvailability(page, order, main, refusal);
    const changeLanguage = () => {
      const language = location.hash.slice(1).split("/")[0] || defaultLanguage;
      if (language !== menu.language) mountCustomerMenu(doc, previousOrder);
    };
    page.addController({
      hostConnected: () => window.addEventListener("hashchange", changeLanguage),
      hostDisconnected: () => window.removeEventListener("hashchange", changeLanguage),
    });
  }
  if (menu.languages.length > 1 && (!pending || pending.waiting)) {
    const languages = menuLanguages(doc, menu, defaultLanguage, languagePath);
    const chooser = languages.querySelector("nav")!;
    page.onDishChange = (dishId) => {
      languages.open = false;
      const suffix = dishId === undefined ? "" : `/dish/${dishId}`;
      for (const link of chooser.querySelectorAll("a")) {
        link.href = languagePath(link.hreflang) + suffix;
      }
    };
    page.append(languages);
  }
  if (order?.visit) {
    const { text, language } = guestMenuWords(menu.language, defaultLanguage);
    const line =
      main.querySelector<HTMLElement>(':scope > [role="status"]') ?? doc.createElement("span");
    if (!line.isConnected || !main.querySelector("customer-menu-page")) {
      line.setAttribute("role", "status");
      line.style.cssText = visuallyHiddenStyles.cssText;
      main.replaceChildren(page, line);
    } else main.querySelector("customer-menu-page")!.replaceWith(page);
    page.orderAnnouncement = line;
    line.lang = language;
    line.textContent =
      pending && pending.waiting
        ? orderAnnouncement(pending, text, language)
        : outcome === "dish.sent" || outcome === "orderNotSent"
          ? text[outcome]!
          : "";
  } else main.replaceChildren(page);
  liveMenu.focusMenuTitle(page, outcome);
}

mountCustomerMenu(document);
