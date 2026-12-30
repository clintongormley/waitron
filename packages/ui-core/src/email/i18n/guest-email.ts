import { guestMenuWords } from "@waitron/shared/src/i18n/guest-menu.js";

export function invoiceOrderLabel(locale: string): string {
  return locale === "eu-ES" ? "Ikusi eskaera" : guestMenuWords(locale, "es").text.viewOrder!;
}

export function cancellationOpening(locale: string, number: number, price: string) {
  if (locale === "eu-ES")
    return {
      title: `Zure ${number}. eskaera bertan behera utzi da`,
      sentence: `${price} itzuli dira zure txartelera.`,
    };
  if (locale === "ca-ES-valencia")
    return {
      title: `La teua comanda ${number} s’ha cancel·lat`,
      sentence: `S’han retornat ${price} a la teua targeta.`,
    };
  const { language, text } = guestMenuWords(locale, "es");
  const titles: Record<string, string> = {
    en: `Your order ${number} was cancelled`,
    es: `Tu pedido ${number} se ha cancelado`,
    ca: `La teva comanda ${number} s’ha cancel·lat`,
    gl: `O teu pedido ${number} foi cancelado`,
  };
  return { title: titles[language]!, sentence: text.cardReturn!.replace("{price}", price) + "." };
}

export function collectionReadyEmail(
  language: string,
  fallback: string,
  orderNumber: number,
  sender: string,
  message?: string,
) {
  const words = guestMenuWords(language, fallback);
  const number = String(orderNumber);
  const valencian = language === "ca-ES-valencia";
  const subject =
    message ??
    (valencian
      ? `La teua comanda ${number} està a punt`
      : words.text.collectionReady!.replace("{number}", number));
  return {
    subject,
    text: subject + "\n" + sender,
    menuLanguage: words.language,
    mail: {
      sender,
      language: message || valencian ? language : words.language,
      title: message ?? (valencian ? "La teua comanda està a punt" : words.text.orderReady!),
      highlight: { label: words.text.yourNumber!, value: number },
    },
  };
}

const catalan = {
  booking_confirmed: "La teva taula està reservada",
  booking_changed: "La teva reserva ha canviat",
  booking_requested: "Hem rebut la teva sol·licitud",
  booking_declined: "No podem acceptar la teva reserva",
  booking_missed: "No hem pogut confirmar la teva taula",
  booking_cancelled: "La teva reserva s’ha cancel·lat",
  booking_reminder: "Fins demà",
  reminderToday: "Ens veiem avui",
  pending: "Encara no està confirmada. Et respondrem tan aviat com puguem.",
  reminder: "Si no pots venir, cancel·la la reserva perquè algú altre pugui ocupar la taula.",
  deadline: "Pots modificar la reserva fins a les {time} del {date}.",
  hold: "Si arribes tard, et guardem la taula durant {minutes} minuts.",
  one: "Si arribes tard, et guardem la taula durant 1 minut.",
  night: "{day} a la nit, {time} ({date})",
  when: "Quan",
  asked: "Has\u00a0demanat",
  area: "Zona",
  name: "Nom",
  address: "Adreça",
  phone: "Telèfon",
  view: "Veure reserva",
  request: "Veure sol·licitud",
  again: "Reservar una taula",
};

export const bookingWords = {
  en: {
    booking_confirmed: "Your table is booked",
    booking_changed: "Your booking has changed",
    booking_requested: "We have your request",
    booking_declined: "We can’t take your booking",
    booking_missed: "We couldn’t confirm your table",
    booking_cancelled: "Your booking is cancelled",
    booking_reminder: "See you tomorrow",
    reminderToday: "See you today",
    pending: "It has not been confirmed yet. We will get back to you as soon as possible.",
    reminder: "If you can’t come, please cancel so somebody else can have the table.",
    deadline: "You can change this booking until {time} on {date}.",
    hold: "If you’re late, we hold your table for {minutes} minutes.",
    one: "If you’re late, we hold your table for 1 minute.",
    night: "{day} night, {time} ({date})",
    when: "When",
    asked: "You\u00a0asked\u00a0for",
    area: "Area",
    name: "Name",
    address: "Address",
    phone: "Phone",
    view: "View booking",
    request: "View request",
    again: "Book a table",
  },
  es: {
    booking_confirmed: "Tu mesa está reservada",
    booking_changed: "Tu reserva ha cambiado",
    booking_requested: "Hemos recibido tu solicitud",
    booking_declined: "No podemos aceptar tu reserva",
    booking_missed: "No pudimos confirmar tu mesa",
    booking_cancelled: "Tu reserva se ha cancelado",
    booking_reminder: "Nos vemos mañana",
    reminderToday: "Nos vemos hoy",
    pending: "Todavía no está confirmada. Te responderemos lo antes posible.",
    reminder: "Si no puedes venir, cancela la reserva para que otra persona pueda ocupar la mesa.",
    deadline: "Puedes cambiar esta reserva hasta las {time} del {date}.",
    hold: "Si llegas tarde, te guardamos la mesa {minutes} minutos.",
    one: "Si llegas tarde, te guardamos la mesa 1 minuto.",
    night: "{day} por la noche, {time} ({date})",
    when: "Cuándo",
    asked: "Pediste",
    area: "Zona",
    name: "Nombre",
    address: "Dirección",
    phone: "Teléfono",
    view: "Ver reserva",
    request: "Ver solicitud",
    again: "Reservar mesa",
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    reminderToday: "Ens veiem hui",
    booking_confirmed: "La teua taula està reservada",
    booking_changed: "La teua reserva ha canviat",
    booking_requested: "Hem rebut la teua sol·licitud",
    booking_declined: "No podem acceptar la teua reserva",
    booking_missed: "No hem pogut confirmar la teua taula",
    booking_cancelled: "La teua reserva s’ha cancel·lat",
    pending: "Encara no està confirmada. Et respondrem tan prompte com puguem.",
    reminder:
      "Si no pots vindre, cancel·la la reserva perquè una altra persona puga ocupar la taula.",
  },
  "gl-ES": {
    booking_confirmed: "A túa mesa está reservada",
    booking_changed: "A túa reserva cambiou",
    booking_requested: "Recibimos a túa solicitude",
    booking_declined: "Non podemos aceptar a túa reserva",
    booking_missed: "Non puidemos confirmar a túa mesa",
    booking_cancelled: "A túa reserva cancelouse",
    booking_reminder: "Vémonos mañá",
    reminderToday: "Vémonos hoxe",
    pending: "Aínda non está confirmada. Responderémosche canto antes.",
    reminder: "Se non podes vir, cancela a reserva para que outra persoa poida ocupar a mesa.",
    deadline: "Podes cambiar a reserva ata as {time} do {date}.",
    hold: "Se chegas tarde, gardámosche a mesa durante {minutes} minutos.",
    one: "Se chegas tarde, gardámosche a mesa durante 1 minuto.",
    night: "{day} pola noite, {time} ({date})",
    when: "Cando",
    asked: "Pediches",
    area: "Zona",
    name: "Nome",
    address: "Enderezo",
    phone: "Teléfono",
    view: "Ver reserva",
    request: "Ver solicitude",
    again: "Reservar unha mesa",
  },
};
