import { addDay } from "@waitron/shared";

export type Department = {
  name: string;
  address: string;
  today: string;
  nextForTwo: { date: string; time: string } | null;
};
export type Place = {
  languages: string[];
  venue: { phone: string | null; timeZone: string };
  state: "on" | "paused" | "off";
  message: string;
  privacyNoticeUrl?: string;
  zones: { id: string; name: string }[];
  largestParty: number;
  today: string;
  furthest: string;
  next: { at: string; from: string; to: string } | null;
};
export type Time = {
  businessDay: string;
  date: string;
  time: string;
  zoneIds: string[];
  until: string | null;
  sitting: boolean;
  asks: "always" | "partySize" | "notice" | null;
  asksLimit: number | null;
  part: "afternoon" | "evening";
  period: string;
};
export function bookingApi(address: string, language: string, changing?: string) {
  async function read<T>(kind: string, query?: Record<string, string>): Promise<T> {
    const response = await fetch(
      "/_book/api/" +
        kind +
        "/" +
        encodeURIComponent(address) +
        (query ? "?" + new URLSearchParams(query) : ""),
      {
        credentials: "omit",
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
        referrerPolicy: "no-referrer",
        headers: {
          "Accept-Language": language,
          ...(changing && (kind === "days" || kind === "times")
            ? { Authorization: "Bearer " + changing }
            : {}),
        },
      },
    );
    if (!response.ok) throw new Error(String(response.status));
    return response.json() as Promise<T>;
  }
  const daysPerRead = 31;
  return {
    place: () => read<Place>("place"),
    async days({ today, furthest }: Place, n: number, zone?: string) {
      const days: Record<string, "open" | "closed" | "full" | "too_many"> = {};
      for (let from = today; from <= furthest; from = addDay(from, daysPerRead)) {
        const end = addDay(from, daysPerRead - 1);
        Object.assign(
          days,
          await read<typeof days>("days", {
            party: String(n),
            from,
            to: end < furthest ? end : furthest,
            ...(zone ? { zone } : {}),
          }),
        );
      }
      return days;
    },
    times: (day: string, n: number) => read<Time[]>("times", { party: String(n), day }),
  };
}
