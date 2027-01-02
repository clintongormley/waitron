import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { watchFirstRead, type FirstReadStage } from "@waitron/ui/src/first-read.js";
import { customerBookingPath, guestMenuWords } from "@waitron/shared";
import { applyTokens } from "@waitron/ui/src/tokens/index.js";
import { formMessage, formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import { html, nothing, render } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { callRestaurant } from "../call-restaurant.js";
import { menuLanguages, type MenuFront } from "../customer-menu-front.js";
import { applyMenuAppearance } from "../customer-menu-live.js";
import { bookingRows, type Confirmation } from "./booking-done.js";
import { bookingPage } from "./booking-page.js";

export type Own = Omit<Confirmation["booking"], "status" | "zone"> & {
  status: string;
  zone: { name: string; id: string } | null;
  address: string;
  department: string;
  hasPayment: boolean;
};

export function bookingOwn(main: HTMLElement, front: MenuFront, key: string) {
  const doc = main.ownerDocument;
  const params = new URLSearchParams(location.search);
  const chosen = params.get("lang");
  const locale = chosen && front.languages.includes(chosen) ? chosen : front.language;
  const { text: t, language } = guestMenuWords(locale, front.defaultLanguage);
  if (!doc.documentElement.hasAttribute("data-wt-theme-root")) applyTokens(doc.documentElement);
  doc.documentElement.lang = language;
  doc.title = front.name;
  const appearance = applyMenuAppearance(doc, front);
  const languages =
    front.languages.length > 1
      ? menuLanguages(
          doc,
          { ...front, language: locale },
          front.defaultLanguage,
          (l) => "?lang=" + encodeURIComponent(l),
        )
      : nothing;
  let booking: Own | undefined;
  let asking = location.hash === "#cancel";
  let startChange = location.hash === "#change";
  if (asking || startChange) history.replaceState(null, "", location.pathname + location.search);
  let changed = false;
  let uncertain = false;
  let stage: FirstReadStage | undefined;
  let expired = false;
  function edit(b: Own) {
    changed = false;
    const panel = doc.createElement("div");
    render(panel, main);
    bookingPage(panel, { ...front, language: locale }, b.address, {
      key,
      b,
      back: () => ask(false),
      save: (body) => send("/change", body),
    });
    panel.querySelector("h2")?.focus();
  }
  let pending = false;
  let error = "";
  function ask(value: boolean) {
    asking = value;
    if (uncertain) {
      booking = undefined;
      return void send();
    }
    error = "";
    draw();
    main.querySelector<HTMLElement>("footer wt-button")?.focus();
  }
  async function request(action: string, body?: object) {
    const response = await fetch("/_book/api/booking" + action, {
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        Authorization: "Bearer " + key,
        "Accept-Language": locale,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    if (response.status >= 500) throw new Error(String(response.status));
    const result = (await response.json()) as Own & { error?: { code: string } };
    if (response.ok) return result;
    if (response.status === 410 || response.status === 401) return "expired";
    return result.error?.code ?? "checkFailed";
  }
  async function send(
    action = "",
    body?: { time?: string; date?: string; party?: number; zone?: string },
  ) {
    if (pending) return;
    pending = true;
    error = "";
    const stop = !action
      ? watchFirstRead((value) => {
          stage = value;
          draw();
        })
      : undefined;
    const change = action === "/change";
    if (!change) draw();
    let result: Own | string;
    try {
      result = await request(action, body);
    } catch {
      result = action ? "checkFailed" : "bookingOffline";
      if (action) {
        const current = await request("").catch(() => undefined);
        uncertain = !current || typeof current === "string";
        if (current === "expired") result = current;
        else if (current && typeof current !== "string") {
          booking = current;
          if (
            (current.status !== "booked" && current.status !== "requested") ||
            (change &&
              current.status === "booked" &&
              current.time === body?.time &&
              current.date === body.date &&
              current.party === body.party &&
              current.zone?.id === body.zone)
          )
            result = current;
        }
      }
    }
    const refused = result === "booking.not_changeable" || result === "booking.not_cancellable";
    if (refused) {
      booking = undefined;
      result = await request("").catch(() => "bookingOffline");
    }
    stop?.();
    stage = undefined;
    pending = false;
    changed = false;
    if (typeof result !== "string") {
      uncertain = false;
      booking = result;
      if (action) asking = false;
      changed = change && !refused && booking.status === "booked";
      if (refused && !change && (booking.status === "booked" || booking.status === "requested"))
        error = t["booking.not_cancellable"]!;
    } else if (result === "expired") {
      expired = true;
      booking = undefined;
      error = t["pay.pass.invalid"]!;
    } else if (change && !refused) return result;
    else error = t[result] ?? t.checkFailed!;
    if (startChange && booking?.changeUntil && booking.status === "booked") {
      startChange = false;
      edit(booking);
      return;
    }
    draw();
    main.querySelector("h2")?.focus();
  }
  function summary(b: Own) {
    const {
      row,
      rows,
      location: map,
      deadline,
      hold,
      declined,
      missed,
    } = bookingRows(b, language, t);
    const request = b.status === "requested";
    const cancelled = b.status === "cancelled" || b.status === "withdrawn";
    const refused = b.status === "declined" ? declined : b.status === "missed" ? missed : "";
    const finished = !request && b.status !== "booked";
    const locked = b.status === "booked" && !b.changeUntil;
    const call = (variant: string) => callRestaurant(b.venue.phone, t.callRestaurant!, variant);
    const confirm = asking && b.canCancel;
    return html`<h2 tabindex="-1">
        ${refused || (cancelled ? (b.status === "withdrawn" ? t.requestWithdrawn : t.bookingCancelled) : changed ? t.bookingChanged : t.yourBooking)}
      </h2>
      ${front.bookingDepartments?.length === 1 && front.bookingDepartments[0]!.name === b.department ? nothing : row(t.bookWhere, b.department)}
      ${rows()}
      ${
        b.status === "cancelled"
          ? html`<p class="book-message">${t.bookingEmailNotice}</p>`
          : cancelled || refused
            ? nothing
            : html`${changed ? html`<p class="book-message">${t.bookingEmailNotice} ${hold}</p>` : nothing}
                <p class=${request || locked || finished ? "book-message" : "book-deadline"}>
                  ${request ? t.waitStaff : locked || finished ? t.bookLocked : deadline}
                </p>
                ${map}${locked && !confirm ? nothing : call("link")}`
      }
      ${
        !cancelled && !refused && !b.canCancel && !b.changeUntil && !(locked && b.venue.phone)
          ? formMessage(error)
          : html`<footer>
              <wt-foot-button-bar>
                ${
                  cancelled || refused
                    ? html`<wt-button
                        variant="secondary"
                        href=${customerBookingPath(front.defaultLanguage, locale, b.address)}
                        >${t.newBooking}</wt-button
                      >`
                    : confirm
                      ? html` <div slot="message">
                            <strong>${request ? t.askWithdraw : t.askCancelBooking}</strong
                            >${b.hasPayment ? html`<div>${t.paymentWarning}</div>` : nothing}
                          </div>
                          <wt-button
                            variant="secondary"
                            ?disabled=${pending}
                            @click=${() => ask(false)}
                            >${request ? t.keepRequest : t.keepBooking}</wt-button
                          >
                          <wt-button
                            variant="secondary"
                            ?loading=${pending}
                            @click=${() => void send("/cancel", {})}
                            >${request ? t.yesWithdraw : t.yesCancelBooking}</wt-button
                          >`
                      : html`${locked ? call("primary") : nothing}
                        ${b.changeUntil && b.status === "booked" ? html`<wt-button variant="secondary" icon="pencil" ?disabled=${pending} @click=${() => edit(b)}>${t.changeBooking}</wt-button>` : nothing}
                        ${b.canCancel ? html`<wt-button variant="secondary" ?disabled=${pending} @click=${() => ask(true)}>${request ? t.withdrawBooking : t.cancelBooking}</wt-button>` : nothing}`
                }
                ${error ? html`<div slot="message">${formMessage(error)}</div>` : nothing}
              </wt-foot-button-bar>
            </footer>`
      }`;
  }
  function draw() {
    if (languages instanceof HTMLElement) languages.inert = pending && !!booking;
    render(
      html`<article
        class="menu-front booking"
        data-wt-theme-root
        data-theme=${appearance?.scheme ?? "light"}
        lang=${language}
        style=${styleMap(appearance?.tokens ?? {})}
      >
        <style>
          ${formMessageStyles.cssText}
        </style>
        <header>
          <h1>${front.name}</h1>
          ${languages}
        </header>
        ${
          booking
            ? summary(booking)
            : html`<h2 tabindex="-1">${t.yourBooking}</h2>
                ${error ? formMessage(error) : nothing}
                ${
                  stage
                    ? html`<style>
                          ${firstReadNoticeStyles.cssText}
                        </style>
                        ${Array.from({ length: 4 }, () => html`<wt-placeholder style="height:3rem;margin-block:var(--wt-space-2)"></wt-placeholder>`)}
                        ${stage === "waiting" ? firstReadNotice(stage, readStateCopy(language)) : nothing}`
                    : nothing
                }
                ${expired ? front.bookingDepartments?.map((d) => html`<wt-button href=${customerBookingPath(front.defaultLanguage, locale, d.address)}>${t.bookTable}${front.bookingDepartments!.length > 1 ? " · " + d.name : ""}</wt-button>`) : error ? html`<wt-button @click=${() => void send()}>${t.tryAgain}</wt-button>` : nothing}`
        }
      </article>`,
      main,
    );
  }
  void send();
}
