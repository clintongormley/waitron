import "@waitron/ui/src/components/wt-placeholder.js";
import { watchFirstRead } from "@waitron/ui/src/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { html, render } from "lit";
import { formMessage, formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import {
  callRestaurant,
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
  type PaymentStatus,
} from "./collection-checkout.js";
import type { CollectionAvailability } from "./customer-menu-place.js";
import { followTable } from "./guest-table.js";
import {
  formatMoney,
  type MenuUnavailable,
  contentLanguageDisplayName,
  guestMenuWords,
} from "@waitron/shared";
import { guestVisit } from "./guest-visit.js";
import { addMenuFont } from "./customer-menu-page.js";
import type { CustomerMenuSnapshot } from "./customer-menu-snapshot.js";

function paymentMessage(payment: PaymentStatus | undefined, text: Record<string, string>) {
  switch (payment?.state) {
    case "paid":
      return text.paymentReceived;
    case "refunded":
      return text.paymentRefunded;
    case "stopped":
      return text.paymentStopped;
    case "waiting":
    case "starting":
      return text.waitingForPayment;
    default:
      return text.statusUnavailable;
  }
}

function paymentSummary(status: PaymentStatus | undefined, text: Record<string, string>) {
  return status?.state === "waiting" && status.declined
    ? text.cardDeclined
    : paymentMessage(status, text);
}

function paymentReturn(
  main: HTMLElement,
  payment: PaymentStatus & { paymentId: string },
  fresh = false,
  venue?: CustomerMenuSnapshot,
) {
  const id = payment.paymentId;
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
    applySnapshot(page, venue);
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
  const data = doc.getElementById("customer-menu-data")?.textContent;
  const main = doc.getElementById("customer-menu");
  if (!data || !main) return;
  const snapshot = JSON.parse(data) as
    | CustomerMenuSnapshot
    | { venue?: CustomerMenuSnapshot; payment: PaymentStatus & { paymentId: string } };
  if ("payment" in snapshot) return paymentReturn(main, snapshot.payment, false, snapshot.venue);
  const { order, menu } = snapshot;
  if (order?.place === "collect" && !order.pass && location.pathname.startsWith("/_order/o/")) {
    const key = location.pathname.slice("/_order/o/".length);
    history.replaceState(null, "", "/_order/collect" + location.hash);
    sessionStorage.setItem("collection-order-key", key);
  }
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
        if (hash !== location.hash) mountCustomerMenu(doc, previousOrder);
        else showMenu(doc, main, selected, false, undefined, previousOrder);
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
  refusal?: Response,
  previousOrder?: string,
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
      const currentOrder = collectionValue("collection-order-key");
      const key = previousOrder ?? currentOrder;
      const backLabel = previousOrder && currentOrder ? text.yourOrder : text.backToMenu;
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
      if (!key && hasOtherPayment(savedOrder)) {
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
      const reopenOrder = (label: string, open: () => void) => {
        const reopen = doc.createElement("wt-button");
        reopen.slot = "header-actions";
        reopen.textContent = label;
        reopen.addEventListener("click", open);
        page.append(reopen);
      };
      const owed = "collection-owed:";
      const earlierOrders = () => {
        try {
          for (const entry of Object.keys(sessionStorage)) {
            if (!entry.startsWith(owed)) continue;
            const earlier = entry.slice(owed.length);
            if (earlier === (key ?? savedOrder)) continue;
            reopenOrder(text.yourOrder + " " + sessionStorage.getItem(entry), () =>
              showMenu(doc, main, snapshot, false, undefined, earlier),
            );
          }
        } catch {
          // A browser blocking storage can still show the menu.
        }
      };
      if (!key && !collectionValue("collection-pending")) {
        if (savedOrder)
          reopenOrder(text.yourOrder!, () => {
            sessionStorage.setItem("collection-order-key", savedOrder);
            showMenu(doc, main, snapshot);
          });
        earlierOrders();
      }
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
          if (!recoverable) sessionStorage.removeItem(owed + key);
          if (previousOrder) return showMenu(doc, main, snapshot);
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
          const due =
            view.number != null &&
            (!!view.refundDeclined || (!view.refunded && !view.refundedCash));
          if (due) saveCollectionValue(owed + key, String(view.number));
          else sessionStorage.removeItem(owed + key);
          render(
            cancelledOrder(view, language, { ...text, backToMenu: backLabel! }, () => back(due)),
            panel,
          );
          const heading = panel.querySelector("h2");
          if (heading !== previous) heading?.focus();
        };
        function showReceived(view: OrderView) {
          if (progress !== view.progress && applied !== refusalRead) cancelError = "";
          progress = view.progress;
          const canCancel =
            view.cancelUntil &&
            Date.parse(view.at) < Date.parse(view.cancelUntil) &&
            cancelError !== "cannotCancel";
          const closed = asking && !canCancel;
          if (!canCancel) {
            asking = false;
            if (closed || cancelError === "checkFailed") cancelError = "cannotCancel";
          }
          const ask = (value: boolean) => {
            asking = value;
            cancelError = "";
            showReceived(view);
            if (value) panel.querySelector<HTMLElement>(".cancel-question")?.focus();
            else void focusCancel(panel);
          };
          const send = async () => {
            if (cancelling) return;
            applied = ++issued;
            cancelling = true;
            showReceived(view);
            const result = await cancelCollection(
              key!,
              (submissionId ??= crypto.randomUUID()),
            ).catch(() => ({ message: "checkFailed", phone: null }));
            cancelling = asking = false;
            if (!panel.isConnected) return;
            if ("state" in result) return showCancelled(result);
            cancelError = result.message;
            cancelPhone = result.phone;
            showReceived(view);
            void focusCancel(panel);
            refusalRead = issued + 1;
            void refresh();
          };
          render(
            html`${receivedOrder(view, zone!, language, text)}
            ${
              canCancel || cancelError
                ? html` <style>
                      ${formMessageStyles.cssText}
                    </style>
                    <wt-foot-button-bar class="cancel-actions">
                      ${cancelError ? formMessage(text[cancelError]!, "message") : ""}
                      ${cancelError === "cancelFailed" ? callRestaurant(cancelPhone, text.callRestaurant!) : ""}
                      ${
                        asking
                          ? html` <b class="cancel-question" tabindex="-1" slot="message"
                                >${text.cancelQuestion}</b
                              >
                              <wt-button ?disabled=${cancelling} @click=${() => ask(false)}
                                >${text.keepOrder}</wt-button
                              >
                              <wt-button ?loading=${cancelling} @click=${send}
                                >${text.confirmCancel}</wt-button
                              >`
                          : canCancel
                            ? html`<wt-button @click=${() => ask(true)}
                                >${text.cancelOrder}</wt-button
                              >`
                            : ""
                      }
                    </wt-foot-button-bar>`
                : ""
            }`,
            panel,
          );
          if (closed) panel.querySelector("h2")?.focus();
        }
        const refresh = watchPage(page, async (lifetime) => {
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
                ${reason === "retry" && ++failures === 1 ? null : html`<wt-button @click=${() => back(reason !== "ended")}>${backLabel}</wt-button>`}`,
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
            if (view.state === "cancelled") return showCancelled(view);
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
            if (!zone) {
              const live = await fetch("/_order/api/live/collect", { signal, cache: "no-store" });
              if (!live.ok) return unavailable();
              zone = ((await live.json()) as CollectionAvailability).timeZone;
              if (zone && current()) earlierOrders();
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
            html`${orderSummary(saved, saved.total)}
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
      if (language !== menu.language) mountCustomerMenu(doc, previousOrder);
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
