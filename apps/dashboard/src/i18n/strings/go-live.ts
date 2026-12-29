import type { StringKey } from "../strings.js";

/** A label `go_live.at_table` reads well with: it begins with a word for table. */
export const TABLE_LABEL = /^(table|mesa|taula)(?![\p{L}\p{N}])/iu;

export const englishGoLive = {
  "go_live.time_wrong": "The two times do not match.",
  "go_live.time_intro":
    "The box could not check its time over the internet. If both times are right, confirm them to carry on.",
  "go_live.box_time": "Time on the box",
  "go_live.device_time": "Time on this device",
  "go_live.time_needed":
    "Going live cannot start until the time is confirmed. Nothing has changed.",
  "go_live.confirm_time": "Confirm the time",
  "go_live.title": "Go live",
  "go_live.lead":
    "Once you go live, every sale is real and is sent to the tax agency under this name:",
  "go_live.lead_no_agency": "Once you go live, every sale is real, under this name:",
  "go_live.change": "Change in Venue settings",
  "go_live.changes": "What changes",
  "go_live.deleted":
    "All sales, bookings, hours worked and purchases from the preparation installation are deleted, including future bookings.",
  "go_live.stays": "Your products, tables, tills and staff stay. PINs and passwords do not change.",
  "go_live.stripe": "Your card readers stop working until you connect Stripe again.",
  "go_live.understand": "I understand this cannot be undone",
  "go_live.not_started": "Going live did not start. Nothing has changed.",
  "go_live.cannot_start": "Going live cannot start. {cause} Nothing has changed.",
  "go_live.failed": "Going live failed because {cause}",
  "go_live.details_changed":
    "Going live did not start. The restaurant's details changed in the meantime.",
  "go_live.cancelled": "it was cancelled.",
  "go_live.changed_address": "somebody changed the restaurant's address.",
  "go_live.changed_legal_name": "somebody changed the legal name.",
  "go_live.changed_tax_id": "somebody changed the tax ID.",
  "go_live.changed_details": "somebody changed the restaurant's details.",
  "go_live.payment_open": "the card payment of {amount} {place} has not finished.",
  "go_live.refund_open": "the refund of {amount} {place} has not finished.",
  "go_live.payments_open": "{count} card payments have not finished.",
  "go_live.refunds_open": "{count} refunds have not finished.",
  "go_live.at_table": "at {place}",
  "go_live.space_low": "the box does not have enough free space.",
  "go_live.business_day_waiting": "a new start of the business day has not begun yet.",
  "go_live.reader_test": "a card reader is being tested.",
  "go_live.clock_unchecked": "the box could not check its time.",
  "go_live.another_box": "this restaurant has another box.",
  "go_live.change_unfinished": "the box is finishing another change.",
  "go_live.admin_only": "only an administrator can go live.",
  "go_live.no_email": "your account has no email address.",
  "go_live.test_version": "this box runs a test version of Waitron.",
  "go_live.cloud_unreached": "the box could not reach Waitron Cloud.",
  "go_live.cloud_refused": "Waitron Cloud refused the change.",
  "go_live.free_space": "Free up space",
  "go_live.see_space": "See what takes up space",
  "go_live.open_venue_settings": "Open Venue settings",
  "go_live.sign_in_administrator": "Sign in as an administrator to go live",
};

export const spanishGoLive = {
  "go_live.time_wrong": "Las dos horas no coinciden.",
  "go_live.time_intro":
    "El servidor no ha podido comprobar su hora por internet. Si las dos horas son correctas, confírmalas para continuar.",
  "go_live.box_time": "Hora del servidor",
  "go_live.device_time": "Hora de este dispositivo",
  "go_live.time_needed":
    "No se puede pasar a En vivo hasta que se confirme la hora. No ha cambiado nada.",
  "go_live.confirm_time": "Confirmar la hora",
  "go_live.title": "Pasar a En vivo",
  "go_live.lead": "En vivo, todas las ventas son reales y se envían a Hacienda a nombre de:",
  "go_live.lead_no_agency": "En vivo, todas las ventas son reales, a nombre de:",
  "go_live.change": "Cambiar en Ajustes del local",
  "go_live.changes": "Qué cambia",
  "go_live.deleted":
    "Se borran todas las ventas, reservas, horas trabajadas y compras de la instalación de preparación, incluidas las reservas futuras.",
  "go_live.stays":
    "Tus productos, mesas, cajas y personal se quedan. Los PIN y las contraseñas no cambian.",
  "go_live.stripe":
    "Tus lectores de tarjetas dejan de funcionar hasta que vuelvas a conectar Stripe.",
  "go_live.understand": "Entiendo que no se puede deshacer",
  "go_live.not_started": "El paso a En vivo no ha empezado. No ha cambiado nada.",
  "go_live.cannot_start": "No se puede pasar a En vivo. {cause} No ha cambiado nada.",
  "go_live.failed": "El paso a En vivo ha fallado porque {cause}",
  "go_live.details_changed":
    "El paso a En vivo no ha empezado. Los datos del restaurante han cambiado entretanto.",
  "go_live.cancelled": "se ha cancelado.",
  "go_live.changed_address": "alguien ha cambiado la dirección del restaurante.",
  "go_live.changed_legal_name": "alguien ha cambiado la razón social.",
  "go_live.changed_tax_id": "alguien ha cambiado el NIF.",
  "go_live.changed_details": "alguien ha cambiado los datos del restaurante.",
  "go_live.payment_open": "el pago con tarjeta de {amount} {place} no ha terminado.",
  "go_live.refund_open": "la devolución de {amount} {place} no ha terminado.",
  "go_live.payments_open": "{count} pagos con tarjeta no han terminado.",
  "go_live.refunds_open": "{count} devoluciones no han terminado.",
  "go_live.at_table": "de la {place}",
  "go_live.space_low": "el servidor no tiene espacio suficiente.",
  "go_live.business_day_waiting": "todavía no ha empezado el nuevo inicio del día de trabajo.",
  "go_live.reader_test": "se está probando un lector de tarjetas.",
  "go_live.clock_unchecked": "el servidor no ha podido comprobar su hora.",
  "go_live.another_box": "este restaurante tiene otro servidor.",
  "go_live.change_unfinished": "el servidor está terminando otro cambio.",
  "go_live.admin_only": "solo un administrador puede pasar a En vivo.",
  "go_live.no_email": "tu cuenta no tiene correo electrónico.",
  "go_live.test_version": "este servidor usa una versión de prueba de Waitron.",
  "go_live.cloud_unreached": "el servidor no ha podido conectar con Waitron Cloud.",
  "go_live.cloud_refused": "Waitron Cloud ha rechazado el cambio.",
  "go_live.free_space": "Liberar espacio",
  "go_live.see_space": "Ver qué ocupa espacio",
  "go_live.open_venue_settings": "Abrir Ajustes del local",
  "go_live.sign_in_administrator": "Inicia sesión como administrador para pasar a En vivo",
};

export const catalanGoLive = {
  "go_live.time_wrong": "Les dues hores no coincideixen.",
  "go_live.time_intro":
    "El servidor no ha pogut comprovar l’hora per internet. Si totes dues hores són correctes, confirma-les per continuar.",
  "go_live.box_time": "Hora del servidor",
  "go_live.device_time": "Hora d’aquest dispositiu",
  "go_live.time_needed":
    "No es pot passar a En servei fins que es confirmi l’hora. No ha canviat res.",
  "go_live.confirm_time": "Confirma l’hora",
  "go_live.title": "Passa a En servei",
  "go_live.lead":
    "En servei, totes les vendes són reals i s’envien a l’Agència Tributària a nom de:",
  "go_live.lead_no_agency": "En servei, totes les vendes són reals, a nom de:",
  "go_live.change": "Canvia-ho a Ajustos del local",
  "go_live.changes": "Què canvia",
  "go_live.deleted":
    "S’esborren totes les vendes, reserves, hores treballades i compres de la instal·lació de preparació, incloses les reserves futures.",
  "go_live.stays":
    "Els teus productes, taules, caixes i personal es queden. Els PIN i les contrasenyes no canvien.",
  "go_live.stripe":
    "Els teus lectors de targetes deixen de funcionar fins que tornis a connectar Stripe.",
  "go_live.understand": "Entenc que no es pot desfer",
  "go_live.not_started": "El pas a En servei no ha començat. No ha canviat res.",
  "go_live.cannot_start": "No es pot passar a En servei. {cause} No ha canviat res.",
  "go_live.failed": "El pas a En servei ha fallat perquè {cause}",
  "go_live.details_changed":
    "El pas a En servei no ha començat. Les dades del restaurant han canviat mentrestant.",
  "go_live.cancelled": "s’ha cancel·lat.",
  "go_live.changed_address": "algú ha canviat l’adreça del restaurant.",
  "go_live.changed_legal_name": "algú ha canviat el nom o la raó social.",
  "go_live.changed_tax_id": "algú ha canviat el NIF.",
  "go_live.changed_details": "algú ha canviat les dades del restaurant.",
  "go_live.payment_open": "el pagament amb targeta de {amount} {place} no ha acabat.",
  "go_live.refund_open": "la devolució de {amount} {place} no ha acabat.",
  "go_live.payments_open": "{count} pagaments amb targeta no han acabat.",
  "go_live.refunds_open": "{count} devolucions no han acabat.",
  "go_live.at_table": "de la {place}",
  "go_live.space_low": "el servidor no té prou espai lliure.",
  "go_live.business_day_waiting": "el nou inici de la jornada encara no ha començat.",
  "go_live.reader_test": "s’està provant un lector de targetes.",
  "go_live.clock_unchecked": "el servidor no ha pogut comprovar l’hora.",
  "go_live.another_box": "aquest restaurant té un altre servidor.",
  "go_live.change_unfinished": "el servidor està acabant un altre canvi.",
  "go_live.admin_only": "només un administrador pot passar a En servei.",
  "go_live.no_email": "el teu compte no té adreça electrònica.",
  "go_live.test_version": "aquest servidor fa servir una versió de prova de Waitron.",
  "go_live.cloud_unreached": "el servidor no ha pogut connectar amb Waitron Cloud.",
  "go_live.cloud_refused": "Waitron Cloud ha rebutjat el canvi.",
  "go_live.free_space": "Allibera espai",
  "go_live.see_space": "Mostra què ocupa espai",
  "go_live.open_venue_settings": "Obre Ajustos del local",
  "go_live.sign_in_administrator": "Inicia la sessió com a administrador per passar a En servei",
};

export const valencianGoLive = {
  "go_live.time_wrong": "Les dos hores no coincideixen.",
  "go_live.time_intro":
    "El servidor no ha pogut comprovar l’hora per internet. Si les dos hores són correctes, confirma-les per a continuar.",
  "go_live.device_time": "Hora d’este dispositiu",
  "go_live.time_needed":
    "No es pot passar a En servei fins que es confirme l’hora. No ha canviat res.",
  "go_live.stripe":
    "Els teus lectors de targetes deixen de funcionar fins que tornes a connectar Stripe.",
  "go_live.another_box": "este restaurant té un altre servidor.",
  "go_live.test_version": "este servidor usa una versió de prova de Waitron.",
  "go_live.open_venue_settings": "Obri Ajustos del local",
  "go_live.sign_in_administrator": "Inicia la sessió com a administrador per a passar a En servei",
} satisfies Partial<Record<StringKey, string>>;
