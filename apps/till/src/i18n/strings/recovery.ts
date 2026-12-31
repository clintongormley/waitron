import {
  basqueBoxTimeWords,
  catalanBoxTimeWords,
  valencianBoxTimeWords,
  galicianBoxTimeWords,
} from "@waitron/ui/src/i18n/box-time.js";
import {
  offlineBasque,
  offlineCatalan,
  offlineGalician,
  offlineValencian,
} from "../offline-strings.js";
import type { StringKey } from "../strings.js";

export const catalanRecovery = {
  "venue.time_zone_wait": "S’estan iniciant les vendes.",
  "venue.time_zone_confirm":
    "Les vendes estan aturades fins que es confirmi la zona horària del local.",
  "venue.time_zone_restart":
    "S’ha desat la zona horària. Torna a carregar la pàgina després del reinici.",
  "problem_report.description": "Què ha passat?",
  "problem_report.local_scope": "«Informa d’un problema» desa aquest informe al servidor.",
  "problem_report.readers": "Els responsables i administradors el poden llegir.",
  "problem_report.saved": "Informe desat",
  "problem_report.details": "Detalls tècnics",
  "problem_report.close": "Tanca",
  "problem_report.scope":
    "Desa només l’activitat d’aquest navegador en un fitxer que et quedes tu. No es desa res al servidor ni s’envia enlloc.",
  "problem_report.warning":
    "La descripció pot identificar algú. No hi incloguis contrasenyes, dades de pagament ni informació personal.",
  "problem_report.preview": "Previsualització de l’informe",
  "problem_report.description_invalid":
    "La descripció supera els 2.000 caràcters o conté caràcters no admesos.",
  "problem_report.download": "Descarrega l’informe",
  "problem_report.download_failed": "No s’ha pogut preparar la descàrrega.",
  "problem_report.description_review":
    "Després de desar, pots enviar aquest resum a Waitron Cloud. Un administrador revisa la teva descripció abans d’enviar-la.",
  "problem_report.description_direct":
    "Després de desar, pots enviar aquest resum i la teva descripció a Waitron Cloud.",
  "problem_report.description_waiting":
    "La teva descripció està pendent que un administrador l’enviï.",
  "problem_report.description_queued": "La teva descripció és a la cua d’enviament.",
  "problem_report.cloud_preview": "Annex per a Waitron Cloud",
  "problem_report.send": "Envia a Waitron Cloud",
  "problem_report.sent": "S’ha enviat a Waitron Cloud.",
  "problem_report.queued": "L’informe s’ha desat en aquest servidor. Es tornarà a intentar enviar.",
  "problem_report.refused": "No s’ha pogut enviar l’informe.",
  "problem_report.description_refused": "No s’ha pogut enviar l’informe amb la descripció.",
  "pin_recovery.forgot": "Has oblidat el PIN?",
  "pin_recovery.prompt": "Escriu el codi del correu",
  "pin_recovery.invitation_prompt": "Escriu els sis dígits de la teva invitació",
  "pin_recovery.resend": "Envia un codi nou",
  "pin_recovery.resend_countdown": "Envia un codi nou d’aquí a {seconds} s",
  "pin_recovery.invalid": "El codi és incorrecte o ja no és vàlid.",
  "pin_recovery.mail_unavailable": "No s’ha pogut enviar el correu.",
  "pin_recovery.too_many": "Massa intents.",
  ...catalanBoxTimeWords,
  ...offlineCatalan,
  "trust.title": "Connecta aquest dispositiu de manera segura",
  "trust.explanation": "Instal·la el certificat del servidor i torna a obrir la caixa.",
  "recovery.open": "Obre la recuperació",
  "recovery.issuance_stopped": "L’emissió de factures noves està aturada.",
  "recovery.charged": "La targeta ja s’ha cobrat.",
  "recovery.manual_card": "Si ja s’ha fet un cobrament al datàfon, continua vigent.",
  "sale.unconfirmed": "El servidor no ha respost. Pot ser que la venda s’hagi fet.",
  "server.waiting_sales": "Ara mateix cap servidor no accepta vendes.",
  "server.checking_backup":
    "El servidor comprova si encara és el principal abans d’acceptar vendes.",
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
  "staff_notice.card.not_charged":
    "No s’ha cobrat el pagament amb targeta de {amount}. Queden {difference} per pagar.",
  "staff_notice.card.overpaid": "S’han pagat {difference} de més.",
  "staff_notice.card.shortfall": "Queden {difference} per pagar.",
  "staff_notice.clock.check_time": "Cal comprovar l’hora del servidor",
  "staff_notice.clock.device_wrong": "L’hora d’aquest dispositiu és incorrecta",
  "staff_notice.box.safe_mode": "Mode segur",
  "staff_notice.box.safe_mode_hint": "Sense {off}",
  "staff_notice.box.join": "ni",
  "staff_notice.box.without.payments": "lectors de targetes",
  "staff_notice.box.without.bookings": "reserves",
  "staff_notice.box.without.orders": "comandes en línia",
  "staff_notice.box.without.cloud": "Waitron Cloud",
  "staff_notice.venue.sells_elsewhere": "Aquest restaurant ja ven en un altre servidor",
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
  "staff_notice.station.no_output": "{station} no té cap impressora ni pantalla d’estació en ús",
  "staff_notice.printer.ticket_failed":
    "La impressora «{printer}» no ha pogut imprimir alguna cosa",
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
  "venue.time_zone_confirm":
    "Les vendes estan aturades fins que es confirme la zona horària del local.",
  "venue.time_zone_restart":
    "S’ha guardat la zona horària. Torna a carregar la pàgina després del reinici.",
  "problem_report.local_scope": "«Informa d’un problema» guarda este informe en el servidor.",
  "problem_report.readers": "Els responsables i administradors el poden llegir.",
  "problem_report.saved": "Informe guardat",
  "problem_report.details": "Detalls tècnics",
  "problem_report.close": "Tanca",
  "problem_report.scope":
    "Guarda només l’activitat d’este navegador en un fitxer que et quedes tu. No es guarda res en el servidor ni s’envia enlloc.",
  "problem_report.warning":
    "La descripció pot identificar algú. No hi inclogues contrasenyes, dades de pagament ni informació personal.",
  "problem_report.description_review":
    "Després de guardar, pots enviar este resum a Waitron Cloud. Un administrador revisa la teua descripció abans d’enviar-la.",
  "problem_report.description_waiting":
    "La teua descripció està pendent que un administrador l’envie.",
  "problem_report.description_queued": "La teua descripció està en la cua d’enviament.",
  "problem_report.queued": "L’informe s’ha guardat en este servidor. Es tornarà a intentar enviar.",
  "problem_report.description_direct":
    "Després de guardar, pots enviar este resum i la teua descripció a Waitron Cloud.",
  ...valencianBoxTimeWords,
  ...offlineValencian,
  "pin_recovery.invitation_prompt": "Escriu els sis dígits de la teua invitació",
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
  "staff_notice.venue.sells_elsewhere": "Este restaurant ja ven en un altre servidor",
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

export const galicianRecovery = {
  "problem_report.cloud_preview": "Informe adxunto para Cloud",
  "problem_report.description": "Que pasou?",
  "problem_report.description_direct":
    "Despois de gardar, podes enviar este resumo e a túa descrición a Waitron Cloud.",
  "problem_report.description_invalid":
    "A descrición supera os 2000 caracteres ou contén caracteres non admitidos.",
  "problem_report.description_queued": "A túa descrición está en cola para o envío.",
  "problem_report.description_refused": "Non se puido enviar o informe coa descrición.",
  "problem_report.description_review":
    "Despois de gardar, podes enviar este resumo a Waitron Cloud. Unha persoa administradora revisa a túa descrición antes de enviala.",
  "problem_report.description_waiting":
    "A túa descrición está pendente de que a envíe unha persoa administradora.",
  "problem_report.download": "Descarga o informe",
  "problem_report.download_failed": "Non se puido crear a descarga.",
  "problem_report.preview": "Vista previa do informe",
  "problem_report.queued": "Gardouse neste servidor. Volverá tentar envialo.",
  "problem_report.refused": "Non se puido enviar o informe.",
  "problem_report.local_scope": "«Comunica un problema» garda este informe no servidor.",
  "problem_report.readers": "Os responsables e administradores poden lelo.",
  "problem_report.saved": "Informe gardado",
  "problem_report.details": "Detalles técnicos",
  "problem_report.close": "Pecha",
  "problem_report.scope":
    "Garda só a actividade deste navegador nun ficheiro. Non se garda nada no servidor nin se envía a ningures.",
  "problem_report.send": "Envía a Waitron Cloud",
  "problem_report.sent": "Enviouse a Waitron Cloud.",
  "problem_report.warning":
    "A túa descrición pode identificar a alguén. Non inclúas contrasinais, datos de pagamento nin información persoal.",
  "venue.time_zone_confirm": "O servizo está parado ata que se confirme o fuso horario do local.",
  "venue.time_zone_restart": "Gardouse o fuso horario. O servidor está pendente de reiniciar.",
  "venue.time_zone_wait": "O servizo está a iniciarse.",
  "pin_recovery.forgot": "Esqueciches o PIN?",
  "pin_recovery.prompt": "Escribe o código do correo",
  "pin_recovery.invitation_prompt": "Escribe os seis díxitos da túa invitación",
  "pin_recovery.resend": "Envía un código novo",
  "pin_recovery.resend_countdown": "Envía un código novo en {seconds} s",
  "pin_recovery.invalid": "O código é incorrecto ou xa non é válido.",
  "pin_recovery.mail_unavailable": "Non se puido enviar o correo.",
  "pin_recovery.too_many": "Demasiados intentos.",
  ...galicianBoxTimeWords,
  ...offlineGalician,
  "trust.title": "Conecta este dispositivo de forma segura",
  "trust.explanation": "Instala o certificado do servidor e volve abrir o punto de venda.",
  "recovery.open": "Abre a recuperación",
  "recovery.issuance_stopped": "A emisión de novas facturas está detida.",
  "recovery.charged": "Xa se fixo o cobramento con tarxeta.",
  "recovery.manual_card": "Se xa se fixo un cobramento no datáfono, segue sendo válido.",
  "bill_pay.recheck_or_manager":
    "Comproba de novo ou pídelle a unha persoa responsable que finalice o pagamento no panel.",
  "bill_pay.manager_finalises":
    "Pídelle a unha persoa responsable que finalice o pagamento no panel.",
  "bill_pay.charged_not_recorded":
    "Fíxose o cobramento con tarxeta, pero non se rexistrou o pagamento.",
  "sale.unconfirmed": "O servidor non respondeu. Pode que a venda se completase.",
  "server.waiting_sales": "Agora mesmo ningún servidor acepta vendas.",
  "server.checking_backup":
    "O servidor está a comprobar se segue a ser o principal antes de aceptar vendas.",
  "server.cover.waiting.heading": "Ningún servidor acepta vendas",
  "server.cover.bucket.heading": "O servidor está a iniciarse",
  "server.cover.bucket.description": "O punto de venda continuará cando o servidor estea listo.",
  "server.cover.checking": "Comprobando…",
  "server.cover.countdown": "Nova comprobación dentro de {n} s",
  "server.cover.check_now": "Comproba agora",
  "server.switched": "O punto de venda cambiou de servidor. Introduce o teu PIN.",
  "server.main_silent": "O servidor principal non responde.",
  "server.last_contact_ago": "Último contacto: {ago}.",
  "server.carries_on":
    "Se o servidor principal volve responder, o punto de venda continuará automaticamente.",
  "server.none_answering": "Non se puido conectar ao servidor.",
  "server.try_again": "Téntao de novo",
  "server.switch_to_spare": "Cambia ao servidor de reserva",
  "server.main_still_answering":
    "O servidor principal aínda responde, polo que o punto de venda non pode cambiar ao servidor de reserva.",
  "cloud_emergency.start": "Inicia o local na nube",
  "cloud_emergency.main_answering": "O servidor principal volve responder.",
  "cloud_emergency.master_key": "Cómpre unha copia da chave mestra actual.",
  "cloud_emergency.qr": "Escanea o código para abrir o enderezo de Cloud",
  "cloud_emergency.open": "Abre aquí",
  "cloud_emergency.close": "Pecha",
  "update.message": "Waitron actualizouse.",
  "update.reload": "Volve cargar",
  "disk_stop.heading": "Disco cheo",
  "disk_stop.description": "Waitron non pode funcionar.",
  "staff_notice.storage.disk_full": "Non se pode gardar nada porque non queda espazo no servidor",
  "staff_notice.clock.unusable":
    "Non se poden rexistrar vendas porque a hora do servidor é incorrecta",
  "staff_notice.storage.space_low": "Queda pouco espazo no servidor",
  "staff_notice.card.not_charged":
    "Non se cobrou o pagamento con tarxeta de {amount}. Quedan {difference} por pagar.",
  "staff_notice.card.overpaid": "Pagáronse {difference} de máis.",
  "staff_notice.card.shortfall": "Quedan {difference} por pagar.",
  "staff_notice.clock.check_time": "Cómpre comprobar a hora do servidor",
  "staff_notice.clock.device_wrong": "A hora deste dispositivo é incorrecta",
  "staff_notice.box.safe_mode": "Modo seguro",
  "staff_notice.box.safe_mode_hint": "Sen {off}",
  "staff_notice.box.join": "nin",
  "staff_notice.box.without.payments": "lectores de tarxetas",
  "staff_notice.box.without.bookings": "reservas",
  "staff_notice.box.without.orders": "pedidos en liña",
  "staff_notice.box.without.cloud": "Waitron Cloud",
  "staff_notice.venue.sells_elsewhere": "Este restaurante xa vende noutro servidor",
  "staff_notice.clock.unconfirmed":
    "Os cobramentos están en pausa. O servidor agarda a que os dispositivos se conecten e confirmen que teñen a mesma hora ({agreed} de 2 polo de agora)",
  "staff_notice.clock.unconfirmed_jumped":
    "Os cobramentos están en pausa. A hora do servidor cambiou de golpe e non se pode comprobar por internet. O servidor agarda a que os dispositivos confirmen a hora ({agreed} de 2 polo de agora)",
  "staff_notice.clock.unconfirmed_future_date":
    "A Axencia Tributaria rexeitou unha venda porque a data do servidor estaba adiantada. Os cobramentos están en pausa ata que se comprobe a hora.",
  "staff_notice.clock.unconfirmed_identity_change":
    "Os cobramentos están en pausa ata que o servidor inicie unha nova numeración de facturas, cando se confirme a súa hora",
  "staff_notice.fiscal.records_unsent": "{n} vendas pendentes de enviar á Axencia Tributaria",
  "staff_notice.fiscal.records_unsent_one": "1 venda pendente de enviar á Axencia Tributaria",
  "staff_notice.printer.jobs_waiting": "A impresora «{printer}» non imprime",
  "staff_notice.station.no_output": "{station} non ten impresora nin pantalla de estación en uso",
  "staff_notice.printer.ticket_failed": "A impresora «{printer}» non puido imprimir algo",
  "staff_notice.since": "desde as {time}",
  "staff_notice.unknown": "O servidor necesita atención",
  "staff_notice.tell_manager": "Avisa unha persoa responsable",
  "staff_notice.check_fiscal_filing": "Pode haber rexistros retidos para revisión",
  "staff_notice.check_time": "Comproba a hora",
  "staff_notice.retried": "Téntase de novo automaticamente",
  "staff_notice.more": "+{n}",
  "staff_notice.more_label": "{n} avisos máis",
  "staff_notice.more_label_one": "1 aviso máis",
  "staff_notice.list": "Avisos",
  "staff_notice.hide": "Agocha",
  "staff_notice.hide_label": "Agocha os demais avisos",
  "action.open_drawer": "Abre o caixón",
  "staff_notice.print_job.drawer_expired": "O caixón non abriu",
  "staff_notice.invoice_delivery.office_print":
    "Hai unha factura pendente de imprimir en {printer}.",
  "staff_notice.invoice_delivery.office_held": "Hai unha factura completa pendente de imprimir.",
  "staff_notice.invoice_delivery.office_failed": "Non se puido imprimir unha factura en {printer}.",
  "staff_notice.invoice_delivery.office_uncertain":
    "Pode que se imprimise unha factura en {printer}.",
  "invoice.delivery_held_no_reason": "En espera na impresora de oficina.",
  "invoice.office_paper_out": "A impresora «{printer}» quedou sen papel.",
  "invoice.office_hold":
    "En espera en {printer} ({reason}). Imprimirase cando a impresora estea lista.",
  "invoice.delivery_hold_paper_out": "sen papel",
  "invoice.delivery_hold_paper_jam": "papel atrancado",
  "invoice.delivery_hold_cover_open": "tapa aberta",
  "invoice.delivery_hold_tray_missing": "falta unha bandexa",
  "invoice.delivery_hold_ink_or_toner_out": "sen tinta ou tóner",
  "invoice.delivery_hold_output_full": "bandexa de saída chea",
  "invoice.delivery_hold_paused": "en pausa",
  "invoice.delivery_hold_stopped": "detida",
  "payments_paused.title": "Os cobramentos están en pausa",
  "payments_paused.order_open": "O pedido segue aberto.",
  "payments_paused.close": "Pecha",
  "box_time.admin_refused.not_permitted":
    "A persoa que iniciou sesión xa non é administradora e non pode poñer en hora o reloxo do servidor.",
  "box_time.refused.not_stopped": "Xa non cómpre comprobar a hora do servidor.",
  "box_time.refused.not_start_up":
    "O servidor leva en funcionamento desde a última vez que o seu reloxo marcaba a hora correcta. O persoal xa non pode poñelo en hora desde un dispositivo.",
  "box_time.refused.target_invalid":
    "O reloxo deste dispositivo marca {till}, unha hora que non pode ser correcta.",
  "box_time.refused.synchronised":
    "O servidor sincroniza o seu reloxo por internet e non adopta a hora dun dispositivo.",
  "box_time.refused.host_unavailable":
    "Este servidor non pode ler nin axustar o seu reloxo porque o servizo de hora non responde. Se ten conexión a internet, é posible que o servizo aínda corrixa o reloxo por si só.",
  "box_time.refused.stale": "O reloxo do servidor cambiou durante a comprobación.",
  "box_time.refused.moved": "A hora do servidor cambiou desde que se amosou aquí.",
  "box_time.refused.check_expired": "A comprobación tardou demasiado.",
  "box_time.refused.same_machine":
    "Esta pantalla é do propio servidor e amosa a hora do seu reloxo.",
  "box_time.refused.not_admitted":
    "O perfil deste dispositivo xa non che permite traballar nel, polo que non podes comprobar a hora.",
  "box_time.refused.set_failed_refused":
    "O servidor non puido poñer en hora o seu reloxo. Non se fixo ningún cambio.",
  "box_time.refused.set_failed_unverified":
    "O servidor solicitou un axuste do seu reloxo, pero non puido confirmar o cambio.",
  "box_time.refused.stopped":
    "Non se pode confirmar a hora do servidor porque o seu reloxo detivo os cobramentos.",
  "box_time.refused.pending_step":
    "O servidor aínda non rematou de gardar o último cambio de hora.",
  "box_time.refused.other": "Non se puido comprobar a hora do servidor.",
} satisfies Partial<Record<StringKey, string>>;

export const basqueRecovery = {
  ...basqueBoxTimeWords,
  ...offlineBasque,
  "problem_report.cloud_preview": "Cloud-era bidaltzeko txosten erantsia",
  "problem_report.description": "Zer gertatu da?",
  "problem_report.description_direct":
    "Gorde ondoren, laburpen hau eta zure deskribapena Waitron Cloud-era bidal ditzakezu.",
  "problem_report.description_invalid":
    "Deskribapenak 2.000 karaktere baino gehiago edo onartzen ez diren karaktereak ditu.",
  "problem_report.description_queued": "Zure deskribapena bidaltzeko ilaran dago.",
  "problem_report.description_refused": "Ezin izan da txostena deskribapenarekin bidali.",
  "problem_report.description_review":
    "Gorde ondoren, laburpen hau Waitron Cloud-era bidal dezakezu. Administratzaile batek zure deskribapena berrikusiko du bidali aurretik.",
  "problem_report.description_waiting":
    "Zure deskribapena administratzaile batek bidaltzeko zain dago.",
  "problem_report.download": "Deskargatu txostena",
  "problem_report.download_failed": "Ezin izan da deskargatzeko fitxategia sortu.",
  "problem_report.preview": "Txostenaren aurrebista",
  "problem_report.queued": "Waitron zerbitzari honetan gorde da. Berriro saiatuko da bidaltzen.",
  "problem_report.refused": "Ezin izan da txostena bidali.",
  "problem_report.local_scope":
    "«Jakinarazi arazo bat» aukerak txosten hau Waitron zerbitzarian gordetzen du.",
  "problem_report.readers": "Arduradunek eta administratzaileek irakur dezakete.",
  "problem_report.saved": "Txostena gorde da",
  "problem_report.details": "Xehetasun teknikoak",
  "problem_report.close": "Itxi",
  "problem_report.scope":
    "Nabigatzaile honetako jarduera soilik gordetzen du fitxategi batean. Ez da ezer gordetzen Waitron zerbitzarian, eta ez da ezer inora bidaltzen.",
  "problem_report.send": "Bidali Waitron Cloud-era",
  "problem_report.sent": "Waitron Cloud-era bidali da.",
  "problem_report.warning":
    "Zure deskribapenak norbait identifikatzeko balio dezake. Ez sartu pasahitzik, ordainketa-daturik edo datu pertsonalik.",
  "venue.time_zone_confirm": "Zerbitzua etenda dago lokalaren ordu-eremua baieztatu arte.",
  "venue.time_zone_restart":
    "Ordu-eremua gorde da. Itxaron Waitron zerbitzaria berrabiarazi arte eta kargatu berriro.",
  "venue.time_zone_wait": "Zerbitzua abiarazten ari da.",
  "pin_recovery.prompt": "Idatzi mezu elektronikoan jaso duzun kodea",
  "pin_recovery.invitation_prompt": "Idatzi gonbidapeneko sei zifrak",
  "pin_recovery.resend": "Bidali beste kode bat",
  "pin_recovery.resend_countdown": "Bidali beste kode bat {seconds} s barru",
  "pin_recovery.invalid": "Kode hau okerra da edo ez du jada balio.",
  "pin_recovery.mail_unavailable": "Ezin izan da mezu elektronikoa bidali.",
  "pin_recovery.too_many": "Saiakera gehiegi.",
  "trust.title": "Konektatu gailu hau modu seguruan",
  "trust.explanation":
    "Instalatu Waitron zerbitzariaren ziurtagiria eta ireki berriro salmenta-puntuko terminala.",
  "recovery.open": "Ireki berreskuratzea",
  "recovery.issuance_stopped": "Faktura berrien jaulkipena etenda dago.",
  "recovery.charged": "Txartelean kobratu da.",
  "recovery.manual_card": "Datafonoan kobratu bada, kobrantza ez da baliogabetu.",
  "bill_pay.recheck_or_manager":
    "Egiaztatu berriro edo eskatu arduradun bati ordainketa kontrol-panelean amaitzeko.",
  "bill_pay.manager_finalises": "Eskatu arduradun bati ordainketa kontrol-panelean amaitzeko.",
  "bill_pay.charged_not_recorded": "Txartelean kobratu da, baina ordainketa ez da erregistratu.",
  "sale.unconfirmed": "Waitron zerbitzariak ez du erantzun. Baliteke salmenta burutu izana.",
  "server.waiting_sales": "Une honetan ez dago salmentak onartzen dituen Waitron zerbitzaririk.",
  "server.checking_backup":
    "Waitron zerbitzaria oraindik nagusia den egiaztatzen ari da, salmentak onartu aurretik.",
  "server.cover.waiting.heading": "Waitron zerbitzari batek ere ez du salmentarik onartzen",
  "server.cover.bucket.heading": "Waitron zerbitzaria abiarazten ari da",
  "server.cover.bucket.description":
    "Waitron zerbitzaria prest dagoenean jarraituko du salmenta-puntuko terminalak.",
  "server.cover.checking": "Egiaztatzen…",
  "server.cover.countdown": "Hurrengo egiaztapena {n} s barru",
  "server.cover.check_now": "Egiaztatu orain",
  "server.switched": "Beste Waitron zerbitzari batera aldatu da. Idatzi zure PINa.",
  "server.main_silent": "Waitron zerbitzari nagusiak ez du erantzuten.",
  "server.last_contact_ago": "Azken kontaktua: {ago}.",
  "server.carries_on":
    "Waitron zerbitzari nagusiak berriro erantzuten badu, salmenta-puntuko terminalak automatikoki jarraituko du.",
  "server.try_again": "Saiatu berriro",
  "server.switch_to_spare": "Aldatu ordezko Waitron zerbitzarira",
  "server.main_still_answering":
    "Waitron zerbitzari nagusiak oraindik erantzuten duenez, salmenta-puntuko terminala ezin da ordezko Waitron zerbitzarira aldatu.",
  "cloud_emergency.start": "Abiarazi lokala hodeian",
  "cloud_emergency.main_answering": "Waitron zerbitzari nagusiak berriro erantzuten du.",
  "cloud_emergency.master_key": "Uneko gako nagusiaren kopia bat beharko duzu.",
  "cloud_emergency.qr": "Eskaneatu kodea Cloud-eko helbidea irekitzeko",
  "cloud_emergency.open": "Ireki hemen",
  "cloud_emergency.close": "Itxi",
  "update.message": "Waitron eguneratu da.",
  "update.reload": "Kargatu berriro",
  "disk_stop.heading": "Diskoa beteta dago",
  "disk_stop.description": "Waitronek ezin du funtzionatu.",
  "staff_notice.storage.disk_full":
    "Ezin da ezer gorde, Waitron zerbitzarian ez baita lekurik geratzen",
  "staff_notice.clock.unusable":
    "Ezin da salmentarik erregistratu, Waitron zerbitzariaren ordua okerra baita",
  "staff_notice.storage.space_low": "Leku gutxi geratzen da Waitron zerbitzarian",
  "staff_notice.card.not_charged":
    "Ez da {amount} kobratu txartelean. Oraindik {difference} falta dira ordaintzeko.",
  "staff_notice.card.overpaid": "Behar baino {difference} gehiago ordaindu da.",
  "staff_notice.clock.check_time": "Waitron zerbitzariaren ordua egiaztatu behar da",
  "staff_notice.clock.device_wrong": "Gailu honen ordua okerra da",
  "staff_notice.box.safe_mode": "Modu segurua",
  "staff_notice.box.safe_mode_hint": "{off} gabe",
  "staff_notice.box.join": "eta",
  "staff_notice.box.without.payments": "txartel-irakurgailurik",
  "staff_notice.box.without.bookings": "erreserbarik",
  "staff_notice.box.without.orders": "lineako eskaerarik",
  "staff_notice.box.without.cloud": "Waitron Cloud zerbitzurik",
  "staff_notice.venue.sells_elsewhere":
    "Jatetxe honek beste Waitron zerbitzari batean saltzen du orain",
  "staff_notice.clock.unconfirmed":
    "Kobrantzak etenda daude. Waitron zerbitzaria gailuak konektatu eta bere orduarekin bat datozela baieztatzeko zain dago (oraingoz 2tik {agreed})",
  "staff_notice.clock.unconfirmed_jumped":
    "Kobrantzak etenda daude. Waitron zerbitzariaren ordua bat-batean aldatu da eta ezin da Internet bidez egiaztatu. Gailuen ordua Waitron zerbitzariarenarekin bat datorrela baieztatzeko zain dago (oraingoz 2tik {agreed})",
  "staff_notice.clock.unconfirmed_future_date":
    "Zerga Agentziak salmenta bat baztertu du Waitron zerbitzariaren data aurreratuta zegoelako. Kobrantzak etenda daude norbaitek ordua egiaztatu arte.",
  "staff_notice.clock.unconfirmed_identity_change":
    "Kobrantzak etenda daude. Ordua baieztatu ondoren, Waitron zerbitzariak fakturen zenbaketa berria hasi behar du lehenik",
  "staff_notice.fiscal.records_unsent": "{n} salmenta Zerga Agentziara bidaltzeko",
  "staff_notice.fiscal.records_unsent_one": "Salmenta bat Zerga Agentziara bidaltzeko",
  "staff_notice.printer.jobs_waiting": "«{printer}» inprimagailuak ez du inprimatzen",
  "staff_notice.station.no_output":
    "{station} partidak ez du inprimagailurik erabiltzen, ezta partidaren pantailarik ere",
  "staff_notice.printer.ticket_failed": "«{printer}» inprimagailuak ezin izan du zerbait inprimatu",
  "staff_notice.since": "{time} orduaz geroztik",
  "staff_notice.unknown": "Waitron zerbitzariak arreta behar du",
  "staff_notice.tell_manager": "Abisatu arduradun bati",
  "staff_notice.check_fiscal_filing": "Baliteke erregistro batzuk berrikusteko atxikita egotea",
  "staff_notice.check_time": "Egiaztatu ordua",
  "staff_notice.retried": "Automatikoki saiatzen da berriro",
  "staff_notice.more": "+{n}",
  "staff_notice.more_label": "Beste {n} abisu",
  "staff_notice.more_label_one": "Beste abisu bat",
  "staff_notice.list": "Abisuak",
  "staff_notice.hide": "Ezkutatu",
  "staff_notice.hide_label": "Ezkutatu gainerako abisuak",
  "action.open_drawer": "Ireki tiradera",
  "staff_notice.print_job.drawer_expired": "Tiradera ez da ireki",
  "staff_notice.invoice_delivery.office_print":
    "Faktura bat «{printer}» inprimagailuan inprimatzeko zain dago.",
  "staff_notice.invoice_delivery.office_held": "Faktura oso bat inprimatzeko zain dago.",
  "staff_notice.invoice_delivery.office_failed":
    "Ezin izan da faktura bat «{printer}» inprimagailuan inprimatu.",
  "staff_notice.invoice_delivery.office_uncertain":
    "Baliteke faktura bat «{printer}» inprimagailuan inprimatu izana.",
  "invoice.delivery_held_no_reason": "Bulegoko inprimagailuan zain.",
  "invoice.office_paper_out": "«{printer}» inprimagailua paperik gabe geratu da.",
  "invoice.office_hold":
    "«{printer}» inprimagailuan zain ({reason}). Prest dagoenean inprimatuko da.",
  "invoice.delivery_hold_paper_out": "paperik ez",
  "invoice.delivery_hold_paper_jam": "papera trabatuta",
  "invoice.delivery_hold_cover_open": "estalkia irekita",
  "invoice.delivery_hold_tray_missing": "erretilu bat falta da",
  "invoice.delivery_hold_ink_or_toner_out": "tintarik edo tonerrik ez",
  "invoice.delivery_hold_output_full": "irteerako erretilua beteta",
  "invoice.delivery_hold_paused": "pausatuta",
  "invoice.delivery_hold_stopped": "geldituta",
  "payments_paused.title": "Kobrantzak etenda daude",
  "payments_paused.order_open": "Eskaerak irekita jarraitzen du.",
  "payments_paused.close": "Itxi",
  "box_time.admin_refused.not_permitted":
    "Saioa hasi duen pertsona jada ez da administratzailea eta ezin du Waitron zerbitzariaren erlojua doitu.",
  "box_time.refused.not_stopped":
    "Jada ez da beharrezkoa Waitron zerbitzariaren erlojua egiaztatzea.",
  "box_time.refused.not_start_up":
    "Waitron zerbitzaria martxan dago erlojuak azken aldiz ordu zuzena erakutsi zuenetik. Langile batek jada ezin du erlojua gailu batetik doitu.",
  "box_time.refused.target_invalid":
    "Gailu honen erlojuak {till} erakusten du, eta ordu hori ezin da zuzena izan.",
  "box_time.refused.synchronised":
    "Waitron zerbitzariak Internet bidez sinkronizatzen du erlojua. Ez du gailu baten ordua hartzen.",
  "box_time.refused.host_unavailable":
    "Waitron zerbitzariak ezin du erlojua irakurri edo doitu, horretaz arduratzen den osagaiak ez baitu erantzuten. Interneteko konexioa badu, baliteke ordu-zerbitzuak berak erlojua zuzentzea.",
  "box_time.refused.stale": "Waitron zerbitzariaren ordua aldatu da egiaztapena egin bitartean.",
  "box_time.refused.moved": "Waitron zerbitzariaren ordua aldatu da hemen erakutsi zenetik.",
  "box_time.refused.check_expired": "Egiaztapenak denbora gehiegi behar izan du.",
  "box_time.refused.same_machine":
    "Pantaila hau Waitron zerbitzariarena da eta haren erlojuaren ordua erakusten du.",
  "box_time.refused.not_admitted":
    "Gailu honen profilak jada ez dizu bertan lan egiten uzten, eta ezin duzu ordua egiaztatu.",
  "box_time.refused.set_failed_refused":
    "Waitron zerbitzariak ezin izan du erlojua doitu. Ez da ezer aldatu.",
  "box_time.refused.set_failed_unverified":
    "Waitron zerbitzariak erlojua doitzeko eskatu du, baina ezin izan du aldaketa baieztatu.",
  "box_time.refused.stopped":
    "Ezin da Waitron zerbitzariaren ordua baieztatu, erlojuak kobrantzak eten dituelako.",
  "box_time.refused.pending_step":
    "Waitron zerbitzariak oraindik ez du amaitu azken ordu-aldaketa gordetzen.",
  "box_time.refused.other": "Ezin izan da Waitron zerbitzariaren ordua egiaztatu.",
} satisfies Partial<Record<StringKey, string>>;
