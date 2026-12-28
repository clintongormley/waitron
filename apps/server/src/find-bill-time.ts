import { formatClockTime } from "@waitron/shared";

export const isTimeSearch = (q: string) => /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(q);

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function timeSearch(q: string, timeZone: string) {
  if (!isTimeSearch(q)) return undefined;
  const target = minutes(q.padStart(5, "0"));
  const matches = new Map<string, boolean>();
  return (at: string) => {
    const key = at.slice(0, 16);
    const previous = matches.get(key);
    if (previous !== undefined) return previous;
    const distance = Math.abs(minutes(formatClockTime(at, timeZone)) - target);
    const close = distance <= 10 || distance >= 1440 - 10;
    matches.set(key, close);
    return close;
  };
}
