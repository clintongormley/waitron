import { BookingDetails, bookingChoice, bookingRefusal } from "./booking-details.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { watchFirstRead, type FirstReadStage } from "@waitron/ui/src/first-read.js";
import { formMessage, formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import {
  addDay,
  calendarDateKey,
  customerBookingPath,
  formatBusinessDate,
  formatClockTime,
  formatDateRange,
  formatMonthName,
  guestMenuWords,
} from "@waitron/shared";
import { html, render, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { applyTokens } from "@waitron/ui/src/tokens/index.js";
import { menuLanguages, type MenuFront } from "../customer-menu-front.js";
import { applyMenuAppearance } from "../customer-menu-live.js";
import { guestTiles } from "../guest-tiles.js";
import { callRestaurant } from "../call-restaurant.js";
import { bookingDays } from "./booking-month.js";
import { bookingApi, type Time, type Place } from "./booking-api.js";

type Change = {
  key: string;
  b: import("./booking-own.js").Own;
  back: () => void;
  save: (body: {
    date: string;
    time: string;
    party: number;
    zone?: string;
  }) => Promise<string | void>;
};
export function bookingPage(main: HTMLElement, front: MenuFront, address: string, own?: Change) {
  const { defaultLanguage } = front;
  let { text: t, language } = guestMenuWords(front.language, defaultLanguage);
  const doc = main.ownerDocument;
  if (!doc.documentElement.hasAttribute("data-wt-theme-root")) applyTokens(doc.documentElement);
  doc.documentElement.lang = language;
  doc.title = front.name;
  const appearance = applyMenuAppearance(doc, front);
  function chooser() {
    if (front.languages.length < 2) return nothing;
    const menu = menuLanguages(doc, { ...front, language }, defaultLanguage, (l) =>
      own
        ? "?lang=" + encodeURIComponent(l) + "#change"
        : customerBookingPath(defaultLanguage, l, address),
    );
    menu.addEventListener("click", (event) => {
      const link = (event.target as Element).closest("a");
      if (!link || !details.confirmed) return;
      event.preventDefault();
      ({ text: t, language } = guestMenuWords(link.hreflang, defaultLanguage));
      doc.documentElement.lang = language;
      languages = chooser();
      draw();
    });
    return menu;
  }
  let languages = chooser();
  const api = bookingApi(address, front.language, own?.key);
  const date = (day: string) => formatBusinessDate(day, language);
  let place: Place,
    party = own?.b.party ?? 2,
    day = own?.b.businessDay ?? "",
    zone = own?.b.zone?.id ?? "",
    month: string | undefined,
    selected: Time | undefined;
  let days: string[] = [],
    times: Time[] = [],
    areas: Place["zones"] = [],
    nearby: Time[][] = [];
  let failed = false,
    busy = false,
    tooMany = false;
  const wide = matchMedia("(min-width: 840px)");
  wide.onchange = () => {
    if (!main.isConnected) {
      wide.onchange = null;
      return;
    }
    month = undefined;
    draw();
  };
  const details = new BookingDetails(address, front.language);
  let editing = false;
  function change() {
    if (!editing || !details.canChange) return;
    details.resetErrors();
    showDetails(false);
    void load();
  }
  if (!own)
    window.addEventListener("popstate", () => {
      if (main.isConnected) change();
    });
  function enterDetails() {
    if (!history.state?.bookingDetails) history.pushState({ bookingDetails: true }, "");
    details.draft(selected!, party, zone);
    showDetails(true);
  }
  function showDetails(value: boolean) {
    editing = value;
    draw();
    main.querySelector("h2")?.focus();
  }
  let saving = false;
  let refusal = "";
  async function save() {
    if (!own || !selected || saving) return;
    saving = true;
    refusal = "";
    draw();
    const code = await own.save({
      date: selected.date,
      time: selected.time,
      party,
      ...(zone ? { zone } : {}),
    });
    saving = false;
    if (!code) return;
    refusal = code;
    if (code === "booking.full") {
      refusal = t.nowFull!.replace("{time}", selected.time);
      selected = undefined;
      await load();
    } else draw();
  }
  let revision = 0;
  let running: Promise<void> | undefined;
  let pending: FirstReadStage | undefined;
  let through = "";
  let turning: string | undefined;
  function monthEnd(m: string) {
    const next = addDay(m + "-01", 31).slice(0, 7);
    return addDay(next + "-01", -1);
  }
  function limit(end: string) {
    return end < place.furthest ? end : place.furthest;
  }
  function bookable(d: string) {
    return d !== place.today || place.state !== "paused";
  }
  async function load(refreshDays = true, areaOnly = false, turn?: string, retrying = false) {
    const version = ++revision;
    turning = turn;
    pending = undefined;
    const stop = watchFirstRead((stage) => {
      if (version === revision) {
        pending = stage;
        draw();
      }
    });
    failed = false;
    busy = true;
    if (!turn) {
      if (!areaOnly || !wide.matches) month = undefined;
      nearby = [];
    }
    draw();
    let finish: (() => void) | undefined;
    try {
      if (running) {
        await running;
        if (version !== revision) return;
      }
      running = new Promise<void>((resolve) => {
        finish = resolve;
      });
      if (refreshDays && !turn) {
        const current = await api.place();
        if (version !== revision) return;
        if (own?.b.zone && !current.zones.some(({ id }) => id === own.b.zone!.id)) {
          own.b.changeUntil = null;
          return own.back();
        }
        const saved =
          own || place || current.state === "off" ? undefined : details.restore(current);
        party =
          place || own
            ? Math.min(party, current.largestParty + 1)
            : Math.min(2, current.largestParty);
        place = current;
        if (day < place.today || day > place.furthest) day = "";
        if (saved && (!details.canChange || bookable(saved.slot.businessDay))) {
          selected = saved.slot;
          day = selected.businessDay;
          party = saved.party;
          zone = saved.zone ?? "";
          enterDetails();
          return;
        }
      }
      if (place.state === "off") return;
      if (refreshDays) {
        let end = limit(turn ? monthEnd(turn) : addDay(place.today, 30));
        const today = turn ? addDay(through, 1) : place.today;
        const states = await api.days({ ...place, today, furthest: end }, party);
        if (version !== revision) return;
        const availableDays = () =>
          Object.keys(states)
            .filter((d) => states[d] === "open" && bookable(d))
            .sort();
        if (!turn) {
          const first = availableDays()[0];
          const chosen = first ? day || first : day > end ? day : addDay(end, 1);
          const last = limit(monthEnd(chosen.slice(0, 7)));
          if (last > end) {
            Object.assign(
              states,
              await api.days({ ...place, today: addDay(end, 1), furthest: last }, party),
            );
            if (version !== revision) return;
            end = last;
          }
          day ||= availableDays()[0] ?? place.today;
        }
        const open = availableDays();
        through = end;
        if (turn) {
          days.push(...open.filter((d) => !days.includes(d)));
          month = turn;
          turning = undefined;
          return;
        }
        tooMany = party > place.largestParty || states[day] === "too_many";
        if (party <= place.largestParty) days = open;
        else days = days.filter((d) => d >= place.today && d <= place.furthest);
      }
      if (tooMany || !days.includes(day)) {
        times = [];
        areas = [];
        selected = undefined;
        return;
      }
      if (!areaOnly) {
        const slots = await api.times(day, party);
        if (version !== revision) return;
        const available: Place["zones"] = [];
        for (const area of place.zones) {
          if (
            area.id === zone ||
            slots.some((time) => time.zoneIds.includes(area.id)) ||
            (await api.days({ ...place, today: day, furthest: day }, party, area.id))[day] ===
              "full"
          )
            available.push(area);
          if (version !== revision) return;
        }
        times = slots;
        areas = available;
      }
      if (!areas.some((a) => a.id === zone)) zone = "";
      selected = matching().find((i) => i.date === selected?.date && i.time === selected.time);
      if (zone && !matching().length) {
        const start = addDay(day, -15);
        const today = start < place.today ? place.today : start;
        const free = await api.days(
          { ...place, today, furthest: limit(addDay(today, 30)) },
          party,
          zone,
        );
        if (version !== revision) return;
        const distance = (d: string) => Math.abs(Date.parse(d) - Date.parse(day));
        for (const d of Object.keys(free)
          .filter((d) => free[d] === "open" && d !== day && bookable(d))
          .sort((a, b) => distance(a) - distance(b))
          .slice(0, 2)) {
          const options = (await api.times(d, party)).filter((time) => time.zoneIds.includes(zone));
          if (version !== revision) return;
          if (options.length) nearby.push(options);
        }
      }
    } catch {
      if (version === revision) failed = true;
    } finally {
      if (finish) {
        running = undefined;
        finish();
      }
      stop();
      if (version === revision) {
        busy = false;
        draw();
        if (retrying && !failed) {
          if (turn) focusMonth();
          else
            main
              .querySelectorAll(".party-count wt-choice-tile")
              [party - 1]?.shadowRoot?.querySelector("button")
              ?.focus();
        }
        if (failed) {
          const retry =
            main.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button:not([href])");
          await retry?.updateComplete;
          if (version === revision) retry?.focus();
        }
      }
    }
  }
  const matching = () => times.filter((time) => !zone || time.zoneIds.includes(zone));
  function pick(d: string, z: string) {
    refusal = "";
    const areaOnly = day === d && !busy && !failed;
    day = d;
    zone = z;
    tooMany = party > place.largestParty;
    void load(!tooMany && (busy || failed || day > through), areaOnly);
  }
  function release({ from, to, at }: NonNullable<Place["next"]>) {
    const span =
      from.endsWith("-01") && addDay(to, 1).endsWith("-01") && from.slice(0, 7) === to.slice(0, 7)
        ? formatMonthName(Number(from.slice(5, 7)), language)
        : formatDateRange(from, to, language, false);
    return t
      .release!.replace("{days}", span)
      .replace("{date}", date(calendarDateKey(at, place.venue.timeZone)))
      .replace("{time}", formatClockTime(at, place.venue.timeZone, language));
  }
  function focusMonth() {
    main.querySelector<HTMLElement>(".booking-month strong")?.focus();
  }
  function notice() {
    return failed
      ? html`<style>
            ${formMessageStyles.cssText}</style
          >${formMessage(t.checkFailed!)}
          <div class="book-retry">
            <wt-button @click=${() => void load(true, false, turning, true)}
              >${t.tryAgain}</wt-button
            >${callRestaurant(place?.venue.phone, t.callRestaurant!, "secondary")}
          </div>`
      : turning
        ? pending === "waiting"
          ? html`<style>
                ${firstReadNoticeStyles.cssText}</style
              >${firstReadNotice(pending, readStateCopy(language), undefined, true)}`
          : nothing
        : pending
          ? html`<style>
                ${firstReadNoticeStyles.cssText}
              </style>
              <div class="book-loading">
                <wt-placeholder style="height: var(--wt-space-5); width: 40%"></wt-placeholder>
                <div class="book-times">
                  ${Array.from({ length: !own && wide.matches ? 6 : 4 }, () => html`<wt-placeholder style="height: calc(var(--wt-tap-min) + var(--wt-space-3))"></wt-placeholder>`)}
                </div>
                ${pending === "waiting" ? firstReadNotice(pending, readStateCopy(language)) : nothing}
              </div>`
          : nothing;
  }
  const back = () =>
    own
      ? html`<wt-button variant="secondary" ?disabled=${saving} @click=${own.back}
          >${t.backBooking}</wt-button
        >`
      : nothing;
  function choices() {
    const call =
      place.venue.phone || own
        ? html`<footer>
            <wt-foot-button-bar
              >${callRestaurant(place.venue.phone, t.callRestaurant!)}${back()}</wt-foot-button-bar
            >
          </footer>`
        : nothing;
    if (place.state === "off") return html`${t.bookOff}${call}`;
    const chosenMonth = day.slice(0, 7);
    const calendar = month ?? (!own && wide.matches ? chosenMonth : undefined);
    const overLimit = party > place.largestParty;
    const guests = (overLimit ? t.guestOrMore : party === 1 ? t.guestOne : t.guestCount)!.replace(
      "{n}",
      String(party),
    );
    const full =
      through >= place.furthest && (overLimit || !days.length)
        ? t.bookFull!.replace("{guests}", guests)
        : nothing;
    const area = areas.find((a) => a.id === zone);
    const unavailable = (area && !overLimit ? t.areaFull : t.dayLimit)!
      .replace("{guests}", guests)
      .replace("{date}", date(day))
      .replace(/\.\.$/, ".")
      .replace("{area}", area?.name ?? "");
    const staff = own && (selected?.asks || refusal === "booking.asks_staff");
    const same =
      own &&
      selected &&
      selected.date === own.b.date &&
      selected.time === own.b.time &&
      party === own.b.party &&
      zone === (own.b.zone?.id ?? "");
    const currentGuests = own
      ? html`${own.b.party === 1 ? t.guestOne : t.guestCount!.replace("{n}", String(own.b.party))}${own.b.zone ? " · " + own.b.zone.name : ""}`
      : nothing;
    const choice =
      selected && !same
        ? html`<div slot="message" class=${own ? "book-choice pair" : "book-choice"}>
            ${
              own
                ? html`<div class="was">
                      <span>${t.oldBooking}</span
                      ><span>${date(own.b.date)} ${own.b.time} · ${currentGuests}</span>
                    </div>
                    <span>${t.newTime}</span>`
                : nothing
            }
            ${bookingChoice(date(selected.date) + " " + selected.time, guests, area?.name)}
          </div>`
        : nothing;
    const reason =
      staff && !same
        ? t["booking.asks_staff"]
        : refusal
          ? bookingRefusal(refusal, t, unavailable)
          : "";
    const options = matching();
    function alternative(label: string, items: Time[], id: string) {
      return html`<wt-menu-row
        action
        label=${label}
        value=${
          items
            .slice(0, 2)
            .map((i) => i.time)
            .join(", ") + (items.length > 2 ? "…" : "")
        }
        chevron
        @click=${() => {
          pick(items[0]!.businessDay, id);
          main
            .querySelector(".book-areas [selected]")
            ?.shadowRoot?.querySelector("button")
            ?.focus();
        }}
      ></wt-menu-row>`;
    }
    const periods = new Map<string, Time[]>();
    for (const i of options) periods.set(i.period, [...(periods.get(i.period) ?? []), i]);
    const end = (i: Time) => (i.until ? t.tableUntil!.replace("{time}", i.until) : t[i.part]);
    return html`${
        own
          ? html`<div class="book-summary">
              <strong>${t.currentBooking} ${date(own.b.date)} ${own.b.time}</strong><br />
              <span style="color:var(--wt-color-text-muted)"
                >${currentGuests}. ${t.bookStands}</span
              >
            </div>`
          : nothing
      }
      ${
        own
          ? html`<style>
              ${formMessageStyles.cssText}
            </style>`
          : nothing
      }
      <div>${place.message}</div>
      <div class="book-columns">
        <section ?inert=${saving}>
          <h3 id="party-count">${t.partyCount}</h3>
          <div class="party-count" role="group" aria-labelledby="party-count">
            ${guestTiles(
              party,
              (n) => {
                refusal = "";
                party = n;
                void load();
              },
              place.largestParty + 1,
            )}
          </div>
          <h3 id="book-day">${t.whichDay}</h3>
          <div role="group" aria-labelledby="book-day">
            ${bookingDays({
              today: place.today,
              furthest: place.furthest,
              selected: day,
              available: days,
              locked: (busy || failed) && !turning,
              locale: language,
              month: calendar,
              words: { today: t.today!, previous: t.previous!, next: t.next!, more: t.more! },
              show: (m) => {
                if (limit(monthEnd(m)) > through) {
                  if (failed && !turning) return;
                  if (!busy) void load(true, false, m);
                  return;
                }
                if (turning) {
                  revision++;
                  turning = undefined;
                  busy = failed = false;
                }
                const opening = !calendar;
                month = m;
                draw();
                if (opening) focusMonth();
              },
              choose: (d) => {
                const returning = month && (own || !wide.matches);
                month = undefined;
                pick(d, zone);
                if (returning)
                  queueMicrotask(() =>
                    main
                      .querySelector(".booking-days [selected]")
                      ?.shadowRoot?.querySelector("button")
                      ?.focus(),
                  );
              },
            })}
          </div>
          ${turning ? notice() : nothing}
          ${calendar && place.next ? html`<p>${release(place.next)}</p>` : nothing}
          ${place.state === "paused" ? html`${t.bookPaused}${!tooMany && options.length && place.venue.phone ? html`<div class="paused-call">${callRestaurant(place.venue.phone, t.callRestaurant!, "secondary")}</div>` : nothing}` : nothing}
        </section>
        <section
          class=${month && options.length && !tooMany && (turning || (!busy && !failed)) ? "month-open" : ""}
        >
          ${
            areas.length > 1
              ? html`<h3 id="book-areas">${t.whereBook}</h3>
                  <div class="book-areas" role="group" aria-labelledby="book-areas">
                    ${[{ id: "", name: t.anywhere }, ...areas].map((a) => html`<wt-choice-tile ?inert=${saving} centered check-position="hidden" label=${a.name} ?selected=${zone === a.id} @click=${() => pick(day, a.id)}></wt-choice-tile>`)}
                  </div>`
              : nothing
          }
          ${
            !turning && (busy || failed)
              ? notice()
              : tooMany
                ? html`<span class="party-limit" role="status">${unavailable}</span>${full}${call}`
                : html`
                    ${
                      !days.length || !options.length
                        ? html`<h3 role="status">${unavailable}</h3>
                            ${full}
                            ${areas.map((a) => {
                              const items = times.filter((i) => i.zoneIds.includes(a.id));
                              return items.length ? alternative(a.name, items, a.id) : nothing;
                            })}
                            ${nearby.map((items) => alternative(date(items[0]!.businessDay) + " · " + area!.name, items, zone))}${call}`
                        : nothing
                    }
                    ${!selected && refusal ? formMessage(refusal) : nothing}
                    ${Array.from(
                      periods,
                      ([name, items], index) =>
                        html`<h3 id=${"period-" + index}>${name}</h3>
                          <div class="book-times" role="group" aria-labelledby=${"period-" + index}>
                            ${items.map(
                              (i) =>
                                html`<wt-choice-tile
                                  check-position="hidden"
                                  ?inert=${saving}
                                  ?centered=${!i.sitting}
                                  label=${i.time}
                                  hint=${i.sitting ? end(i) : ""}
                                  class=${i.sitting ? "sitting" : ""}
                                  ?selected=${selected === i}
                                  @click=${() => {
                                    refusal = "";
                                    selected = i;
                                    draw();
                                  }}
                                >
                                  ${i.date !== day ? html`<small slot="detail">${date(i.date)}</small>` : nothing}
                                </wt-choice-tile>`,
                            )}
                          </div>`,
                    )}
                    ${
                      selected
                        ? html`${!selected.sitting && selected.until ? html`<p>${t.yoursUntil!.replace("{time}", selected.until)}</p>` : nothing}
                            <footer>
                              <wt-foot-button-bar>
                                ${choice} ${reason ? formMessage(reason, "message") : nothing}
                                ${
                                  same
                                    ? nothing
                                    : staff
                                      ? callRestaurant(place.venue.phone, t.callRestaurant!)
                                      : html`<wt-button
                                          variant="primary"
                                          ?loading=${saving}
                                          @click=${() => (own ? void save() : enterDetails())}
                                          >${own ? t.saveBookingChange : t.continue}</wt-button
                                        >`
                                }
                                ${back()}</wt-foot-button-bar
                              >
                            </footer>`
                        : nothing
                    }
                  `
          }
        </section>
      </div>`;
  }
  function draw() {
    if (languages instanceof HTMLElement) languages.inert = saving;
    render(
      html`<article
        lang=${language}
        class=${own ? "menu-front booking booking-change" : "menu-front booking"}
        data-wt-theme-root
        data-theme=${appearance?.scheme ?? "light"}
        style=${styleMap(appearance?.tokens ?? {})}
      >
        <header>
          <h1>${front.name}</h1>
          ${languages}
        </header>
        ${editing ? nothing : html`<h2 tabindex="-1">${own ? t.changeBooking : t.bookTable}</h2>`}
        ${
          editing && selected
            ? details.form(
                address,
                (slot, id) => {
                  selected = slot;
                  zone = id;
                  enterDetails();
                },
                language,
                t,
                place,
                selected,
                party,
                zone,
                change,
                (focus) => (focus ? showDetails(true) : draw()),
              )
            : place && (day || place.state === "off")
              ? choices()
              : notice()
        }
        ${own && (!place || (!turning && (busy || failed)) || (place.state !== "off" && !tooMany && matching().length && (month || !selected))) ? html`<footer><wt-foot-button-bar>${back()}</wt-foot-button-bar></footer>` : nothing}
      </article>`,
      main,
    );
  }
  void load();
}
