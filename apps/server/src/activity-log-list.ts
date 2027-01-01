import { readVenueClock, readActivityInRange, type Transaction } from "@waitron/db";
import {
  businessDayAt,
  businessDayBounds,
  foldForSearch,
  textSearch,
  type SupportedLocale,
} from "@waitron/shared";
import { activityNames } from "./activity-log-names.js";
import { activityText } from "./activity-log-text.js";
import { activityWords } from "./i18n/activity-log.js";

export async function listActivity(
  tx: Transaction,
  query: {
    dates: "today" | { from: string; to: string } | null;
    locale: SupportedLocale;
    page: number;
    group: string | null;
    who: string | null;
    search: string;
  },
) {
  const now = Date.now();
  let start = now - 30 * 86400000;
  let end = now + 1;
  const clock = await readVenueClock(tx);
  if (query.dates) {
    const today = businessDayAt(clock, new Date(now));
    const { from, to } = query.dates === "today" ? { from: today, to: today } : query.dates;
    start = Math.max(start, Date.parse(businessDayBounds(clock, from).startAt));
    end = Math.min(end, Date.parse(businessDayBounds(clock, to).endAt));
  }
  const entries = await readActivityInRange(tx, new Date(start), new Date(end));
  const names = await activityNames(tx, entries);
  const words = activityWords[query.locale];
  const search = textSearch(query.search);
  const people = new Map<string, string>();
  const rows = [];
  for (const entry of entries) {
    const text = activityText(entry, query.locale, clock.timeZone, names);
    if (!text) continue;
    const guest = entry.kind === "party.allergy_answered" && entry.data.customer;
    const unknown = entry.kind === "discount.written_as_it_stood";
    const actor = unknown ? null : guest ? "guest" : (entry.personId ?? "box");
    const who = unknown ? "" : guest ? words.guest : (entry.personName ?? words.box);
    if (actor !== null) people.set(actor, who);
    if (query.who !== null && actor !== query.who) continue;
    if (query.group !== null && query.group !== text.group) continue;
    const { sentence, detail } = text;
    if (search && search.rank([who, sentence, detail ?? ""].map(foldForSearch)) === undefined)
      continue;
    rows.push({ id: entry.id, at: entry.at, who, sentence, detail });
  }
  const offset = query.page * 50;
  return {
    people: Array.from(people, ([id, name]) => ({ id, name })),
    total: rows.length,
    rows: rows.slice(offset, offset + 50),
  };
}
