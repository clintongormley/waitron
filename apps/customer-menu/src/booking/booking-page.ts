import {
  addDay,
  calendarDateKey,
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

export function bookingPath(language: string, address: string) {
  return (
    "/" +
    encodeURIComponent(language) +
    "/" +
    (guestMenuWords(language, "en").language === "en" ? "book" : "reservar") +
    "/" +
    encodeURIComponent(address)
  );
}

export function bookingPage(main: HTMLElement, front: MenuFront, address: string) {
  const { language, defaultLanguage } = front;
  const { text: t } = guestMenuWords(language, defaultLanguage);
  const doc = main.ownerDocument;
  if (!doc.documentElement.hasAttribute("data-wt-theme-root")) applyTokens(doc.documentElement);
  doc.documentElement.lang = language;
  doc.title = front.name;
  const appearance = applyMenuAppearance(doc, front);
  const languages =
    front.languages.length > 1
      ? menuLanguages(doc, front, defaultLanguage, (l) => bookingPath(l, address))
      : nothing;
  const api = bookingApi(address, language);
  const date = (day: string) => formatBusinessDate(day, language);
  let place: Place,
    party = 2,
    day = "",
    zone = "",
    month: string | undefined,
    selected: Time | undefined;
  let days: string[] = [],
    times: Time[] = [],
    areas: Place["zones"] = [],
    nearby: Time[][] = [];
  let failed = false,
    busy = false,
    tooMany = false;
  async function load(refreshDays = true) {
    failed = false;
    busy = true;
    selected = undefined;
    month = undefined;
    nearby = [];
    times = [];
    areas = [];
    draw();
    try {
      place ??= await api.place();
      if (place.state === "off") return;
      if (refreshDays) {
        const states = await api.days(place, party);
        const open = Object.keys(states)
          .filter((d) => states[d] === "open" && !(d === place.today && place.state === "paused"))
          .sort();
        day ||= open[0] ?? place.today;
        tooMany = party > place.largestParty || states[day] === "too_many";
        if (open.length || !tooMany) days = open;
        if (!tooMany && !days.includes(day)) day = days[0] ?? place.today;
      }
      if (tooMany || !days.length) return;
      times = await api.times(day, party);
      areas = [];
      for (const area of place.zones) {
        if (
          times.some((time) => time.zoneIds.includes(area.id)) ||
          (await api.days({ ...place, today: day, furthest: day }, party, area.id))[day] === "full"
        )
          areas.push(area);
      }
      if (!areas.some((a) => a.id === zone)) zone = "";
      if (zone && !matching().length) {
        const free = await api.days(place, party, zone);
        const distance = (d: string) => Math.abs(Date.parse(d) - Date.parse(day));
        for (const d of days
          .filter((d) => free[d] === "open" && d !== day)
          .sort((a, b) => distance(a) - distance(b))
          .slice(0, 2)) {
          const options = (await api.times(d, party)).filter((time) => time.zoneIds.includes(zone));
          if (options.length) nearby.push(options);
        }
      }
    } catch {
      failed = true;
    } finally {
      busy = false;
      draw();
    }
  }
  const matching = () => times.filter((time) => !zone || time.zoneIds.includes(zone));
  function pick(d: string, z: string) {
    day = d;
    zone = z;
    if (party > place.largestParty) {
      month = undefined;
      draw();
      return;
    }
    tooMany = false;
    void load(false);
  }
  function release() {
    const { from, to, at } = place.next;
    const span =
      from.endsWith("-01") && addDay(to, 1).endsWith("-01") && from.slice(0, 7) === to.slice(0, 7)
        ? formatMonthName(Number(from.slice(5, 7)), language)
        : formatDateRange(from, to, language, false);
    return t
      .release!.replace("{days}", span)
      .replace("{date}", date(calendarDateKey(at, place.venue.timeZone)))
      .replace("{time}", formatClockTime(at, place.venue.timeZone, language));
  }
  function choices() {
    const call = html`<footer>${callRestaurant(place.venue.phone, t.callRestaurant!)}</footer>`;
    if (place.state === "off") return html`${t.bookOff}${call}`;
    const area = areas.find((a) => a.id === zone);
    const options = matching();
    function alternative(label: string, items: Time[], id: string) {
      return html`<wt-menu-row
        label=${label}
        description=${items.map((i) => i.time).join(", ")}
        chevron
        @click=${() => pick(items[0]!.businessDay, id)}
      ></wt-menu-row>`;
    }
    const periods = new Map<string, Time[]>();
    for (const i of options) periods.set(i.period, [...(periods.get(i.period) ?? []), i]);
    const end = (i: Time) => (i.until ? t.tableUntil!.replace("{time}", i.until) : t[i.part]);
    return html`<div>${place.message}</div>
      <div class="book-columns">
        <section>
          <h3>${t.partyCount}</h3>
          <div class="party-count">
            ${guestTiles(
              party,
              (n) => {
                party = n;
                void load();
              },
              place.largestParty + 1,
            )}
          </div>
          <h3>${t.whichDay}</h3>
          ${bookingDays({
            today: place.today,
            selected: day,
            available: days,
            locale: language,
            month,
            words: { today: t.today!, previous: t.previous!, next: t.next!, more: t.more! },
            show: (m) => {
              month = m;
              draw();
            },
            choose: (d) => pick(d, zone),
          })}
          ${month ? html`<p>${release()}</p>` : nothing}
          ${place.state === "paused" ? t.bookPaused : nothing}
        </section>
        <section class=${month ? "month-open" : ""}>
          ${
            tooMany
              ? html`${(party > place.largestParty ? t.tooMany : t.dayLimit)!.replace("{n}", String(party)).replace("{date}", date(day))}${call}`
              : html`
                  ${
                    areas.length > 1
                      ? html`<h3>${t.whereBook}</h3>
                          <div class="book-areas">
                            ${[{ id: "", name: t.anywhere }, ...areas].map((a) => html`<button aria-pressed=${zone === a.id} @click=${() => pick(day, a.id)}>${a.name}</button>`)}
                          </div>`
                      : nothing
                  }
                  ${
                    !days.length || !options.length
                      ? html`<h3>
                            ${t
                              .areaFull!.replace("{area}", area?.name ?? t.anywhere!)
                              .replace("{n}", String(party))
                              .replace("{date}", date(day))}
                          </h3>
                          ${areas.map((a) => {
                            const items = times.filter((i) => i.zoneIds.includes(a.id));
                            return items.length ? alternative(a.name, items, a.id) : nothing;
                          })}
                          ${nearby.map((items) => alternative(date(items[0]!.businessDay) + " · " + area!.name, items, zone))}${call}`
                      : nothing
                  }
                  ${Array.from(
                    periods,
                    ([name, items]) =>
                      html`<h3>${name}</h3>
                        <div class="book-times">
                          ${items.map(
                            (i) =>
                              html`<button
                                class=${i.sitting ? "sitting" : ""}
                                aria-pressed=${selected === i}
                                @click=${() => {
                                  selected = i;
                                  draw();
                                }}
                              >
                                ${i.time}${i.date !== day ? html`<small>${date(i.date)}</small>` : nothing}${i.sitting ? html`<small>${end(i)}</small>` : nothing}
                              </button>`,
                          )}
                        </div>`,
                  )}
                  ${
                    selected
                      ? html`${!selected.sitting && selected.until ? html`<p>${t.yoursUntil!.replace("{time}", selected.until)}</p>` : nothing}
                          <footer>
                            ${date(selected.date)} ${selected.time} ·
                            ${party === 1 ? t.guestOne : t.guestCount!.replace("{n}", String(party))}${area ? " · " + area.name : ""}<wt-button
                              variant="primary"
                              disabled
                              >${t.continue}</wt-button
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
    render(
      html`<article class="menu-front booking" style=${styleMap(appearance?.tokens ?? {})}>
        <header>
          <h1>${front.name}</h1>
          ${languages}
        </header>
        <h2>${t.bookTable}</h2>
        ${
          failed
            ? html`<div role="alert">${t.checkFailed}</div>
                <wt-button @click=${() => void load()}>${t.tryAgain}</wt-button>`
            : busy
              ? html`<progress></progress>`
              : choices()
        }
      </article>`,
      main,
    );
  }
  void load();
}
