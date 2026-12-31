import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bookingEmail, type BookingEmail } from "../../email.js";
import { WAITRON_DEFAULTS } from "../../theme/waitron.js";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-11T22:59:59Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

const facts = {
  businessDay: "2027-01-12",
  arrival: "2027-01-12T20:00:00Z",
  until: "2027-01-12T22:00:00Z",
  guestName: "Laura Vega",
  party: 4,
  area: "Terrace",
  venueAddress: "1 Main Street",
  venuePhone: "+34 910 000 000",
  holdMinutes: 15,
  changeUntil: "2027-01-12T18:00:00Z",
  bookingUrl: "https://venue.example/_book/b/private-booking-key",
  bookAgainUrl: "https://venue.example/_book/green",
};

const guestReads = {
  en: {
    messages: {
      booking_confirmed:
        "Your table is booked\nGreen House\nYour table is booked\n\nYou can change this booking until 19:00 on Tue 12 Jan. If you’re late, we hold your table for 15 minutes.\n\nWhen  Tue 12 Jan 2027 21:00\u2060–\u206023:00\nGuests  4\nArea  Terrace\nName  Laura Vega\nAddress  1 Main Street\nPhone  +34 910 000 000\n\nView booking:\nhttps://venue.example/_book/b/private-booking-key",
      booking_requested:
        "We have your request\nGreen House\nWe have your request\n\nIt has not been confirmed yet. We will get back to you as soon as possible.\n\nWhen  Tue 12 Jan 2027 21:00\u2060–\u206023:00\nGuests  4\nName  Laura Vega\nPhone  +34 910 000 000\n\nView request:\nhttps://venue.example/_book/b/private-booking-key",
      booking_declined:
        "We can’t take your booking\nGreen House\nWe can’t take your booking\n\nYou\u00a0asked\u00a0for  Tue 12 Jan 2027 21:00\u2060–\u206023:00\nGuests  4\nPhone  +34 910 000 000\n\nBook a table:\nhttps://venue.example/_book/green",
      booking_reminder:
        "See you tomorrow\nGreen House\nSee you tomorrow\n\nIf you can’t come, please cancel so somebody else can have the table.\n\nWhen  Tue 12 Jan 2027 21:00\u2060–\u206023:00\nGuests  4\nArea  Terrace\nName  Laura Vega\nAddress  1 Main Street\nPhone  +34 910 000 000\n\nView booking:\nhttps://venue.example/_book/b/private-booking-key",
    },
    subjects: {
      booking_changed: "Your booking has changed",
      booking_missed: "We couldn’t confirm your table",
      booking_cancelled: "Your booking is cancelled",
    },
    oneMinute: "If you’re late, we hold your table for 1 minute.",
    today: "See you today",
    night: "When  Saturday night, 00:15\u2060–\u206002:15 (Sun\u00a010\u00a0Jan)",
  },
  es: {
    messages: {
      booking_confirmed:
        "Tu mesa está reservada\nGreen House\nTu mesa está reservada\n\nPuedes cambiar esta reserva hasta las 19:00 del mar 12 ene. Si llegas tarde, te guardamos la mesa 15 minutos.\n\nCuándo  mar 12 ene 2027 21:00\u2060–\u206023:00\nComensales  4\nZona  Terrace\nNombre  Laura Vega\nDirección  1 Main Street\nTeléfono  +34 910 000 000\n\nVer reserva:\nhttps://venue.example/_book/b/private-booking-key",
      booking_requested:
        "Hemos recibido tu solicitud\nGreen House\nHemos recibido tu solicitud\n\nTodavía no está confirmada. Te responderemos lo antes posible.\n\nCuándo  mar 12 ene 2027 21:00\u2060–\u206023:00\nComensales  4\nNombre  Laura Vega\nTeléfono  +34 910 000 000\n\nVer solicitud:\nhttps://venue.example/_book/b/private-booking-key",
      booking_declined:
        "No podemos aceptar tu reserva\nGreen House\nNo podemos aceptar tu reserva\n\nPediste  mar 12 ene 2027 21:00\u2060–\u206023:00\nComensales  4\nTeléfono  +34 910 000 000\n\nReservar mesa:\nhttps://venue.example/_book/green",
      booking_reminder:
        "Nos vemos mañana\nGreen House\nNos vemos mañana\n\nSi no puedes venir, cancela la reserva para que otra persona pueda ocupar la mesa.\n\nCuándo  mar 12 ene 2027 21:00\u2060–\u206023:00\nComensales  4\nZona  Terrace\nNombre  Laura Vega\nDirección  1 Main Street\nTeléfono  +34 910 000 000\n\nVer reserva:\nhttps://venue.example/_book/b/private-booking-key",
    },
    subjects: {
      booking_changed: "Tu reserva ha cambiado",
      booking_missed: "No pudimos confirmar tu mesa",
      booking_cancelled: "Tu reserva se ha cancelado",
    },
    oneMinute: "Si llegas tarde, te guardamos la mesa 1 minuto.",
    today: "Nos vemos hoy",
    night: "Cuándo  sábado por la noche, 00:15\u2060–\u206002:15 (dom\u00a010\u00a0ene)",
  },
  "ca-ES": {
    messages: {
      booking_confirmed:
        "La teva taula està reservada\nGreen House\nLa teva taula està reservada\n\nPots modificar la reserva fins a les 19:00 del dt. 12 de gen. Si arribes tard, et guardem la taula durant 15 minuts.\n\nQuan  dt. 12 de gen. 2027 21:00\u2060–\u206023:00\nComensals  4\nZona  Terrace\nNom  Laura Vega\nAdreça  1 Main Street\nTelèfon  +34 910 000 000\n\nVeure reserva:\nhttps://venue.example/_book/b/private-booking-key",
      booking_requested:
        "Hem rebut la teva sol·licitud\nGreen House\nHem rebut la teva sol·licitud\n\nEncara no està confirmada. Et respondrem tan aviat com puguem.\n\nQuan  dt. 12 de gen. 2027 21:00\u2060–\u206023:00\nComensals  4\nNom  Laura Vega\nTelèfon  +34 910 000 000\n\nVeure sol·licitud:\nhttps://venue.example/_book/b/private-booking-key",
      booking_declined:
        "No podem acceptar la teva reserva\nGreen House\nNo podem acceptar la teva reserva\n\nHas\u00a0demanat  dt. 12 de gen. 2027 21:00\u2060–\u206023:00\nComensals  4\nTelèfon  +34 910 000 000\n\nReservar una taula:\nhttps://venue.example/_book/green",
      booking_reminder:
        "Fins demà\nGreen House\nFins demà\n\nSi no pots venir, cancel·la la reserva perquè algú altre pugui ocupar la taula.\n\nQuan  dt. 12 de gen. 2027 21:00\u2060–\u206023:00\nComensals  4\nZona  Terrace\nNom  Laura Vega\nAdreça  1 Main Street\nTelèfon  +34 910 000 000\n\nVeure reserva:\nhttps://venue.example/_book/b/private-booking-key",
    },
    subjects: {
      booking_changed: "La teva reserva ha canviat",
      booking_missed: "No hem pogut confirmar la teva taula",
      booking_cancelled: "La teva reserva s’ha cancel·lat",
    },
    oneMinute: "Si arribes tard, et guardem la taula durant 1 minut.",
    today: "Ens veiem avui",
    night: "Quan  dissabte a la nit, 00:15\u2060–\u206002:15 (dg.\u00a010\u00a0de\u00a0gen.)",
  },
  "ca-ES-valencia": {
    messages: {
      booking_confirmed:
        "La teua taula està reservada\nGreen House\nLa teua taula està reservada\n\nPots modificar la reserva fins a les 19:00 del dt. 12 de gen. Si arribes tard, et guardem la taula durant 15 minuts.\n\nQuan  dt. 12 de gen. 2027 21:00\u2060–\u206023:00\nComensals  4\nZona  Terrace\nNom  Laura Vega\nAdreça  1 Main Street\nTelèfon  +34 910 000 000\n\nVeure reserva:\nhttps://venue.example/_book/b/private-booking-key",
      booking_requested:
        "Hem rebut la teua sol·licitud\nGreen House\nHem rebut la teua sol·licitud\n\nEncara no està confirmada. Et respondrem tan prompte com puguem.\n\nQuan  dt. 12 de gen. 2027 21:00\u2060–\u206023:00\nComensals  4\nNom  Laura Vega\nTelèfon  +34 910 000 000\n\nVeure sol·licitud:\nhttps://venue.example/_book/b/private-booking-key",
      booking_declined:
        "No podem acceptar la teua reserva\nGreen House\nNo podem acceptar la teua reserva\n\nHas\u00a0demanat  dt. 12 de gen. 2027 21:00\u2060–\u206023:00\nComensals  4\nTelèfon  +34 910 000 000\n\nReservar una taula:\nhttps://venue.example/_book/green",
      booking_reminder:
        "Fins demà\nGreen House\nFins demà\n\nSi no pots vindre, cancel·la la reserva perquè una altra persona puga ocupar la taula.\n\nQuan  dt. 12 de gen. 2027 21:00\u2060–\u206023:00\nComensals  4\nZona  Terrace\nNom  Laura Vega\nAdreça  1 Main Street\nTelèfon  +34 910 000 000\n\nVeure reserva:\nhttps://venue.example/_book/b/private-booking-key",
    },
    subjects: {
      booking_changed: "La teua reserva ha canviat",
      booking_missed: "No hem pogut confirmar la teua taula",
      booking_cancelled: "La teua reserva s’ha cancel·lat",
    },
    oneMinute: "Si arribes tard, et guardem la taula durant 1 minut.",
    today: "Ens veiem hui",
    night: "Quan  dissabte a la nit, 00:15\u2060–\u206002:15 (dg.\u00a010\u00a0de\u00a0gen.)",
  },
  "gl-ES": {
    messages: {
      booking_confirmed:
        "A túa mesa está reservada\nGreen House\nA túa mesa está reservada\n\nPodes cambiar a reserva ata as 19:00 do mar. 12 xan. Se chegas tarde, gardámosche a mesa durante 15 minutos.\n\nCando  mar. 12 xan. 2027 21:00\u2060–\u206023:00\nComensais  4\nZona  Terrace\nNome  Laura Vega\nEnderezo  1 Main Street\nTeléfono  +34 910 000 000\n\nVer reserva:\nhttps://venue.example/_book/b/private-booking-key",
      booking_requested:
        "Recibimos a túa solicitude\nGreen House\nRecibimos a túa solicitude\n\nAínda non está confirmada. Responderémosche canto antes.\n\nCando  mar. 12 xan. 2027 21:00\u2060–\u206023:00\nComensais  4\nNome  Laura Vega\nTeléfono  +34 910 000 000\n\nVer solicitude:\nhttps://venue.example/_book/b/private-booking-key",
      booking_declined:
        "Non podemos aceptar a túa reserva\nGreen House\nNon podemos aceptar a túa reserva\n\nPediches  mar. 12 xan. 2027 21:00\u2060–\u206023:00\nComensais  4\nTeléfono  +34 910 000 000\n\nReservar unha mesa:\nhttps://venue.example/_book/green",
      booking_reminder:
        "Vémonos mañá\nGreen House\nVémonos mañá\n\nSe non podes vir, cancela a reserva para que outra persoa poida ocupar a mesa.\n\nCando  mar. 12 xan. 2027 21:00\u2060–\u206023:00\nComensais  4\nZona  Terrace\nNome  Laura Vega\nEnderezo  1 Main Street\nTeléfono  +34 910 000 000\n\nVer reserva:\nhttps://venue.example/_book/b/private-booking-key",
    },
    subjects: {
      booking_changed: "A túa reserva cambiou",
      booking_missed: "Non puidemos confirmar a túa mesa",
      booking_cancelled: "A túa reserva cancelouse",
    },
    oneMinute: "Se chegas tarde, gardámosche a mesa durante 1 minuto.",
    today: "Vémonos hoxe",
    night: "Cando  sábado pola noite, 00:15\u2060–\u206002:15 (dom.\u00a010\u00a0xan.)",
  },
} as const;

it.each(Object.entries(guestReads))(
  "uses the exact %s wording in booking emails",
  (locale, reads) => {
    const render = (kind: string, changed: Partial<BookingEmail["facts"]> = {}) =>
      bookingEmail(WAITRON_DEFAULTS, {
        displayName: "Green House",
        timeZone: "Europe/Madrid",
        locale,
        class: kind as BookingEmail["class"],
        facts: { ...facts, ...changed },
      });
    for (const [kind, words] of Object.entries(reads.messages)) {
      const { subject, text } = render(kind);
      expect(subject + "\n" + text, kind).toBe(words);
    }
    for (const [kind, subject] of Object.entries(reads.subjects))
      expect(render(kind).subject, kind).toBe(subject);
    expect(render("booking_confirmed", { holdMinutes: 1 }).text).toContain(reads.oneMinute);
    const afterMidnight = {
      businessDay: "2027-01-09",
      arrival: "2027-01-09T23:15:00Z",
      until: "2027-01-10T01:15:00Z",
    };
    expect(render("booking_confirmed", afterMidnight).text).toContain(reads.night);
    vi.setSystemTime(new Date("2027-01-12T12:00:00Z"));
    expect(render("booking_reminder").subject).toBe(reads.today);
  },
);
