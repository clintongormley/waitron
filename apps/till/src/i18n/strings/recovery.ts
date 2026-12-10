import { offlineCatalan, offlineValencian } from "../offline-strings.js";
import type { StringKey } from "../strings.js";

export const catalanRecovery = {
  ...offlineCatalan,
  "trust.title": "Connecta aquest dispositiu de manera segura",
  "trust.explanation": "Instal·la el certificat del servidor i torna a obrir la caixa.",
  "recovery.open": "Obre la recuperació",
  "recovery.issuance_stopped": "L’emissió de factures noves està aturada.",
  "recovery.charged": "La targeta ja s’ha cobrat.",
  "recovery.manual_card": "Si ja s’ha fet un cobrament al datàfon, continua vigent.",
  "bill_pay.card_recovery_open": "Comprova els pagaments amb targeta o inicia la sessió",
  "sale.unconfirmed": "El servidor no ha respost. Pot ser que la venda s’hagi fet.",
  "server.waiting_sales": "Ara mateix cap servidor no accepta vendes.",
  "server.checking_backup":
    "El servidor està comprovant la còpia de seguretat abans d’acceptar vendes.",
  "server.cover.waiting.heading": "Cap servidor no accepta vendes",
  "server.cover.bucket.heading": "El servidor s’està iniciant",
  "server.cover.bucket.description": "La caixa continuarà quan el servidor estigui a punt.",
  "server.cover.checking": "S’està comprovant…",
  "server.cover.countdown": "Es tornarà a comprovar d’aquí a {n} s",
  "server.cover.check_now": "Comprova-ho ara",
  "server.switched": "La caixa ha canviat de servidor. Introdueix el teu PIN.",
  "server.main_silent": "El servidor principal no respon.",
  "server.last_contact_ago": "Últim contacte: {ago}.",
  "server.carries_on": "Si el servidor principal torna a respondre, la caixa continuarà sola.",
  "server.none_answering": "No s’ha pogut connectar al servidor.",
  "server.try_again": "Torna-ho a provar",
  "server.switch_to_spare": "Canvia al servidor de reserva",
  "server.main_still_answering":
    "El servidor principal encara respon i la caixa no pot canviar al de reserva.",
  "cloud_emergency.start": "Inicia el local al núvol",
  "cloud_emergency.main_answering": "El servidor principal torna a respondre.",
  "cloud_emergency.master_key": "Cal una còpia de la clau mestra actual.",
  "cloud_emergency.qr": "Escaneja el codi per obrir l’adreça del Cloud",
  "cloud_emergency.open": "Obre aquí",
  "cloud_emergency.close": "Tanca",
  "update.message": "Waitron s’ha actualitzat.",
  "update.reload": "Torna a carregar",
  "disk_stop.heading": "Disc ple",
  "disk_stop.description": "Waitron no pot funcionar.",
  "staff_notice.storage.disk_full": "No es pot desar res perquè no queda espai al servidor",
  "staff_notice.clock.unusable":
    "No es poden registrar vendes perquè l’hora del servidor és incorrecta",
  "staff_notice.storage.space_low": "Queda poc espai al servidor",
  "staff_notice.clock.check_time": "Cal comprovar l’hora del servidor",
  "staff_notice.clock.device_wrong": "L’hora d’aquest dispositiu és incorrecta",
  "staff_notice.clock.unconfirmed":
    "Els cobraments estan en pausa. El servidor espera que els dispositius es connectin i confirmin que tenen la mateixa hora ({agreed} de 2 fins ara)",
  "staff_notice.clock.unconfirmed_jumped":
    "Els cobraments estan en pausa. L’hora del servidor ha canviat de cop i no es pot comprovar per internet. Esperant que els dispositius coincideixin amb la seva hora ({agreed} de 2 fins ara)",
  "staff_notice.clock.unconfirmed_future_date":
    "Hisenda ha rebutjat una venda perquè la data del servidor anava avançada. Els cobraments estan en pausa fins que es comprovi l’hora.",
  "staff_notice.clock.unconfirmed_identity_change":
    "Els cobraments estan en pausa fins que el servidor iniciï una numeració de factures nova, quan es confirmi la seva hora",
  "staff_notice.fiscal.records_unsent": "{n} vendes pendents d’enviar a Hisenda",
  "staff_notice.fiscal.records_unsent_one": "1 venda pendent d’enviar a Hisenda",
  "staff_notice.printer.jobs_waiting": "La impressora «{printer}» no imprimeix",
  "staff_notice.printer.ticket_failed": "La impressora «{printer}» no ha pogut imprimir un tiquet",
  "staff_notice.since": "des de les {time}",
  "staff_notice.unknown": "El servidor necessita atenció",
  "staff_notice.tell_manager": "Avisa un responsable",
  "staff_notice.check_fiscal_filing": "Pot ser que hi hagi registres retinguts per revisar",
  "staff_notice.check_time": "Comprova l’hora",
  "staff_notice.retried": "Es torna a provar automàticament",
  "staff_notice.more": "+{n}",
  "staff_notice.more_label": "{n} avisos més",
  "staff_notice.more_label_one": "1 avís més",
  "staff_notice.list": "Avisos",
  "staff_notice.hide": "Amaga",
  "staff_notice.hide_label": "Amaga els altres avisos",
  "action.open_drawer": "Obre el calaix",
  "staff_notice.print_job.drawer_expired": "El calaix no s’ha obert",
  "staff_notice.invoice_delivery.office_print": "Hi ha una factura pendent d’imprimir a {printer}.",
  "staff_notice.invoice_delivery.office_held": "Hi ha una factura completa pendent d’imprimir.",
  "staff_notice.invoice_delivery.office_failed": "No s’ha pogut imprimir una factura a {printer}.",
  "staff_notice.invoice_delivery.office_uncertain":
    "Pot ser que s’hagi imprès una factura a {printer}.",
  "invoice.delivery_held_no_reason": "En espera a la impressora d’oficina.",
  "invoice.office_paper_out": "La impressora «{printer}» s’ha quedat sense paper.",
  "invoice.office_hold": "En espera a {printer} ({reason}). S’imprimirà quan estigui a punt.",
  "invoice.delivery_hold_paper_out": "sense paper",
  "invoice.delivery_hold_paper_jam": "paper encallat",
  "invoice.delivery_hold_cover_open": "tapa oberta",
  "invoice.delivery_hold_tray_missing": "falta una safata",
  "invoice.delivery_hold_ink_or_toner_out": "sense tinta o tòner",
  "invoice.delivery_hold_output_full": "safata de sortida plena",
  "invoice.delivery_hold_paused": "en pausa",
  "invoice.delivery_hold_stopped": "aturada",
  "payments_paused.title": "Els cobraments estan en pausa",
  "payments_paused.order_open": "La comanda continua oberta.",
  "payments_paused.close": "Tanca",
  "box_time.title": "Comprova l’hora",
  "box_time.loading": "S’està llegint l’hora del servidor…",
  "box_time.important": "És molt important que l’hora del servidor sigui correcta.",
  "box_time.server_says": "Data i hora del servidor:",
  "box_time.device_says": "Data i hora d’aquest dispositiu:",
  "box_time.which_correct": "Quina hora és la correcta?",
  "box_time.server": "El servidor",
  "box_time.device": "Aquest dispositiu",
  "box_time.both_wrong": "Cap de les dues hores és correcta",
  "box_time.is_correct": "És correcta aquesta hora?",
  "box_time.no": "No",
  "box_time.yes": "Sí",
  "box_time.correct_device":
    "Corregeix l’hora d’aquest dispositiu i torna’t a connectar al servidor.",
  "box_time.set_to": "El rellotge del servidor ara marca {after}.",
  "box_time.confirmed": "S’ha confirmat l’hora del servidor.",
  "box_time.close": "Tanca",
  "box_time.check_again": "Torna a comprovar l’hora",
  "box_time.admin": "Inicia la sessió com a administrador",
  "box_time.admin_refused.pin_invalid": "El PIN és incorrecte.",
  "box_time.admin_refused.pin_throttled": "Hi ha hagut massa intents amb un PIN incorrecte.",
  "box_time.admin_refused.not_permitted":
    "La persona que ha iniciat la sessió ja no és administradora i no pot posar en hora el servidor.",
  "box_time.refused.not_stopped": "Ja no cal comprovar l’hora del servidor.",
  "box_time.refused.not_start_up":
    "El servidor ha estat en funcionament des de l’última vegada que el rellotge era correcte, de manera que el personal ja no el pot posar en hora des d’un dispositiu.",
  "box_time.refused.target_invalid":
    "El rellotge d’aquest dispositiu marca {till}, una hora que no pot ser correcta.",
  "box_time.refused.synchronised":
    "El servidor sincronitza el rellotge per internet i no adopta l’hora d’un dispositiu.",
  "box_time.refused.host_unavailable":
    "Aquest servidor no pot llegir ni ajustar el seu rellotge perquè el servei que ho fa no respon. Si té connexió a internet, pot ser que el servei d’hora encara corregeixi el rellotge tot sol.",
  "box_time.refused.stale": "El rellotge del servidor ha canviat durant la comprovació.",
  "box_time.refused.moved": "L’hora del servidor ha canviat des que s’ha mostrat aquí.",
  "box_time.refused.check_expired": "La comprovació ha trigat massa.",
  "box_time.refused.same_machine":
    "Aquesta pantalla és del mateix servidor i mostra l’hora del seu propi rellotge.",
  "box_time.refused.not_admitted":
    "El perfil d’aquest dispositiu ja no et permet treballar-hi, i per això no pots comprovar l’hora.",
  "box_time.refused.set_failed_refused":
    "El servidor no ha pogut posar el rellotge en hora i no ha canviat res.",
  "box_time.refused.set_failed_unverified":
    "El servidor ha demanat que s’ajusti el seu rellotge, però no ha pogut confirmar el canvi.",
  "box_time.refused.stopped":
    "No es pot confirmar l’hora del servidor perquè el seu rellotge ha aturat els cobraments.",
  "box_time.refused.pending_step": "El servidor encara no ha acabat de desar l’últim canvi d’hora.",
  "box_time.refused.other": "No s’ha pogut comprovar l’hora del servidor.",
} satisfies Partial<Record<StringKey, string>>;

export const valencianRecovery = {
  ...offlineValencian,
  "action.open_drawer": "Obri el calaix",
  "trust.title": "Connecta este dispositiu de manera segura",
  "sale.unconfirmed": "El servidor no ha respost. Pot ser que la venda s’haja fet.",
  "server.cover.bucket.description": "La caixa continuarà quan el servidor estiga a punt.",
  "server.cover.countdown": "Es tornarà a comprovar d’ací a {n} s",
  "server.switched": "La caixa ha canviat de servidor. Introduïx el teu PIN.",
  "cloud_emergency.qr": "Escaneja el codi per a obrir l’adreça del Cloud",
  "cloud_emergency.open": "Obri ací",
  "recovery.open": "Obri la recuperació",
  "recovery.issuance_stopped": "L’emissió de factures noves està parada.",
  "recovery.manual_card": "Si ja s’ha fet un cobrament en el datàfon, continua vigent.",
  "staff_notice.storage.disk_full": "No es pot guardar res perquè no queda espai en el servidor",
  "staff_notice.storage.space_low": "Queda poc espai en el servidor",
  "staff_notice.clock.device_wrong": "L’hora d’este dispositiu és incorrecta",
  "staff_notice.clock.unconfirmed":
    "Els cobraments estan en pausa. El servidor espera que els dispositius es connecten i confirmen que tenen la mateixa hora ({agreed} de 2 fins ara)",
  "staff_notice.clock.unconfirmed_jumped":
    "Els cobraments estan en pausa. L’hora del servidor ha canviat de colp i no es pot comprovar per internet. Esperant que els dispositius coincidisquen amb la seua hora ({agreed} de 2 fins ara)",
  "staff_notice.clock.unconfirmed_future_date":
    "Hisenda ha rebutjat una venda perquè la data del servidor anava avançada. Els cobraments estan en pausa fins que es comprove l’hora.",
  "staff_notice.clock.unconfirmed_identity_change":
    "Els cobraments estan en pausa fins que el servidor inicie una numeració de factures nova, quan es confirme la seua hora",
  "staff_notice.printer.jobs_waiting": "La impressora «{printer}» no imprimix",
  "staff_notice.check_fiscal_filing": "Pot ser que hi haja registres retinguts per a revisar",
  "staff_notice.invoice_delivery.office_print":
    "Hi ha una factura pendent d’imprimir en {printer}.",
  "staff_notice.invoice_delivery.office_failed": "No s’ha pogut imprimir una factura en {printer}.",
  "staff_notice.invoice_delivery.office_uncertain":
    "Pot ser que s’haja imprés una factura en {printer}.",
  "invoice.delivery_held_no_reason": "En espera en la impressora d’oficina.",
  "invoice.office_hold": "En espera en {printer} ({reason}). S’imprimirà quan estiga a punt.",
  "invoice.delivery_hold_output_full": "safata d’eixida plena",
  "invoice.delivery_hold_stopped": "parada",
  "box_time.important": "És molt important que l’hora del servidor siga correcta.",
  "box_time.device_says": "Data i hora d’este dispositiu:",
  "box_time.device": "Este dispositiu",
  "box_time.is_correct": "És correcta esta hora?",
  "box_time.correct_device": "Corregix l’hora d’este dispositiu i torna’t a connectar al servidor.",
  "box_time.refused.target_invalid":
    "El rellotge d’este dispositiu marca {till}, una hora que no pot ser correcta.",
  "box_time.refused.host_unavailable":
    "Este servidor no pot llegir ni ajustar el seu rellotge perquè el servici que ho fa no respon. Si té connexió a internet, pot ser que el servici d’hora encara corregisca el rellotge tot sol.",
  "box_time.refused.moved": "L’hora del servidor ha canviat des que s’ha mostrat ací.",
  "box_time.refused.check_expired": "La comprovació ha tardat massa.",
  "box_time.refused.same_machine":
    "Esta pantalla és del mateix servidor i mostra l’hora del seu propi rellotge.",
  "box_time.refused.not_admitted":
    "El perfil d’este dispositiu ja no et permet treballar-hi, i per això no pots comprovar l’hora.",
  "box_time.refused.set_failed_unverified":
    "El servidor ha demanat que s’ajuste el seu rellotge, però no ha pogut confirmar el canvi.",
  "box_time.refused.stopped":
    "No es pot confirmar l’hora del servidor perquè el seu rellotge ha parat els cobraments.",
  "box_time.refused.pending_step":
    "El servidor encara no ha acabat de guardar l’últim canvi d’hora.",
} satisfies Partial<Record<StringKey, string>>;
