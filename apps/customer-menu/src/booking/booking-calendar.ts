function instant(value: string | Date) {
  return new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function field(value: string) {
  return value.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");
}

function fold(line: string) {
  const encoder = new TextEncoder();
  let bytes = 0;
  let result = "";
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += character;
    bytes += size;
  }
  return result;
}

export function bookingCalendar(
  {
    arrivesAt,
    untilAt,
    venue,
  }: {
    arrivesAt: string;
    untilAt: string | null;
    venue: { name: string; address: string };
  },
  id: string,
) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Waitron//Booking//EN",
    "BEGIN:VEVENT",
    "UID:" + id,
    "DTSTAMP:" + instant(new Date()),
    "DTSTART:" + instant(arrivesAt),
    ...(untilAt ? ["DTEND:" + instant(untilAt)] : []),
    "SUMMARY:" + field(venue.name),
    ...(venue.address ? ["LOCATION:" + field(venue.address)] : []),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
