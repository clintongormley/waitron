import type { StringKey } from "../strings.js";
import { catalanSignInAndShell } from "./sign-in-shell.js";

export const catalanCloudAndEmail = {
  "cloud.intro": "Després de restaurar una còpia, torna a connectar el local.",
  "cloud.replacement_intro":
    "Torna a connectar aquest servidor de prova restaurat al seu local de Cloud.",
  "cloud.replacement_request": "Sol·licita la reconnexió",
  "cloud.replacement_reissue": "Obtén una nova sol·licitud de reconnexió",
  "cloud.replacement_check": "Comprova la reconnexió",
  "cloud.replacement_waiting": "Esperant que el titular del compte de Cloud aprovi la substitució.",
  "cloud.replacement_pending": "S’ha desat la sol·licitud. Consulta’n el resultat a Cloud.",
  "cloud.replacement_approved":
    "El titular del compte de Cloud ha aprovat la substitució. Comprova la reconnexió per acabar el registre local.",
  "cloud.replacement_code": "Codi de recuperació original per a Cloud",
  "cloud.replacement_old": "Instal·lació anterior",
  "cloud.replacement_warning":
    "Mantén fora de servei el servidor anterior. Després de l’aprovació, cal comprovar per separat l’accés a Cloud i les còpies de seguretat.",
  "cloud.recovery_title": "Recupera un compte de titular de Cloud",
  "cloud.recovery_help":
    "Després de verificar el correu electrònic a Cloud, carrega aquí la sol·licitud de recuperació. Comprova el compte i el local abans de decidir.",
  "cloud.recovery_local":
    "Per aprovar o rebutjar la recuperació, obre el tauler a l’adreça del servidor del local. L’accés remot del personal no permet aprovar-la.",
  "cloud.recovery_load": "Carrega les sol·licituds de recuperació",
  "cloud.recovery_account": "Compte de Cloud",
  "cloud.recovery_venue": "Identificador del local",
  "cloud.recovery_expires": "La sol·licitud caduca",
  "cloud.recovery_approve": "Aprova la recuperació",
  "cloud.recovery_refuse": "Rebutja la recuperació",
  "cloud.recovery_approve_help":
    "Si ho aproves, aquest compte podrà recuperar l’accés a l’organització. Acaba el procés a la mateixa pàgina de recuperació de Cloud i torna a configurar l’inici de sessió. Si cancel·les, no s’envia cap decisió.",
  "cloud.recovery_refuse_help":
    "Si la rebutges, la sol·licitud de recuperació es tancarà definitivament. Si cancel·les, no s’envia cap decisió.",
  "cloud.recovery_approved":
    "Cloud ha registrat l’aprovació. Torna a la mateixa pàgina de recuperació de Cloud per acabar i tornar a configurar l’inici de sessió.",
  "cloud.recovery_refused":
    "Cloud ha registrat el rebuig. Aquesta sol·licitud ja no permet recuperar el compte.",
  "cloud.recovery_empty": "No hi ha cap sol·licitud de recuperació pendent per a aquest servidor.",
  "cloud.recovery_changed": "Aquesta sol·licitud de recuperació ja no està disponible.",
  "cloud.recovery_sign_in": "Inicia sessió com a administrador",
  "cloud.connect": "Connecta’t a Cloud",
  "cloud.sign_in": "Inicia sessió a Waitron Cloud",
  "cloud.sign_in_cancelled": "S’ha cancel·lat l’inici de sessió a Cloud.",
  "cloud.sign_in_retry": "No s’ha completat la connexió.",
  "cloud.open": "Obre Cloud",
  "cloud.code": "Si Cloud et demana un codi, introdueix aquest.",
  "cloud.check": "Comprova la connexió",
  "cloud.confirm": "Connecta aquest local",
  "cloud.confirm_help": "Comprova l’organització i l’empresa abans de connectar aquest local.",
  "cloud.switch_ends":
    "En connectar, el servidor de preparació es queda sense Cloud i els codis QR de la carta deixen de funcionar uns minuts.",
  "cloud.organisation": "Organització",
  "cloud.business": "Empresa",
  "cloud.connected": "Connectat",
  "cloud.menu_links_end":
    "{menu}: els enllaços i els codis QR impresos de /{address} deixaran de funcionar en connectar.",
  "cloud.skipped_menu": "El pas a les vendes reals no ha posat {menu} en línia.",
  "cloud.demo_expired": "La demostració de Cloud ha caducat.",
  "cloud.demo_ended": "S’ha acabat l’accés a Cloud d’aquesta demostració.",
  "cloud.went_live":
    "Aquest restaurant ja ven en un altre servidor. S’ha acabat l’accés a Cloud d’aquest servidor.",
  "cloud.ended":
    "S’ha acabat l’accés a Cloud d’aquest servidor. S’ha aturat aquí o a Waitron Cloud.",
  "cloud.replaced": "Un altre servidor ha substituït aquest a Waitron Cloud.",
  "cloud.connect_replaced": "Vols tornar a connectar aquest servidor?",
  "cloud.connect_replaced_help":
    "Si el propietari de Cloud ho aprova, l’altre servidor perdrà l’accés a Cloud i els codis QR impresos no obriran la carta fins que s’activi l’accés remot en aquest servidor.",
  "cloud.takeover_unconfirmed":
    "Cloud indica que un altre servidor ha assumit el control. Aquest servidor no ho ha pogut confirmar.",
  "cloud.ended_help": "Torna a connectar el local per afegir-lo a Waitron Cloud com a local nou.",
  "cloud.ended_help_live": "Torna a connectar per fer servir el mateix local de Waitron Cloud.",
  "cloud.other_business":
    "A Waitron Cloud, aquest local pertany a una empresa diferent de la triada.",
  "cloud.codes_lost": "Els codis QR ja impresos no obriran la carta del local nou.",
  "cloud.connect_new_venue": "Vols tornar a connectar com a local nou?",
  "cloud.connect_again": "Torna a connectar",
  "cloud.snapshots": "Còpies de seguretat diàries",
  "cloud.translation": "Tradueix-ho tot",
  "cloud.continuous": "Còpies de seguretat contínues",
  "cloud.access_pending": "Esperant el servidor",
  "cloud.access_active": "Accés a Cloud actiu",
  "cloud.access_unavailable":
    "L’estat de Cloud no està disponible. Es mostra l’última configuració coneguda.",
  "cloud.refresh": "Actualitza l’estat",
  "cloud.last_contact": "Últim contacte",
  "cloud.access_expires": "L’accés a Cloud caduca",
  "cloud.never_contacted": "Encara sense contacte",
  "cloud.stop": "Atura l’accés a Cloud",
  "cloud.confirm_stop": "Confirma l’aturada",
  "cloud.cancel_stop": "Mantén l’accés a Cloud",
  "cloud.demo_stop_help":
    "Això posa fi definitivament a l’accés a Cloud d’aquesta demostració. Pots continuar fent servir la demostració al servidor.",
  "cloud.stop_help":
    "S’acaba la connexió actual d’aquest servidor a Cloud, inclosos l’accés remot i les còpies noves. Les vendes locals continuen. Les còpies desades i les subscripcions es mantenen al local de Waitron Cloud i la facturació continua. Si tornes a connectar el servidor, s’afegirà a Waitron Cloud com a local nou.",
  "cloud.stop_help_live":
    "S’acaba la connexió actual d’aquest servidor a Cloud, inclosos l’accés remot i les còpies noves. Els codis QR impresos no obriran la carta. Les vendes locals continuen. Les còpies desades i les subscripcions es mantenen al local de Waitron Cloud i la facturació continua. Si tornes a connectar el servidor, farà servir el mateix local de Waitron Cloud.",
  "cloud.state_unconfigured": "Sense configurar",
  "cloud.state_provisioning": "En configuració",
  "cloud.state_ready": "Configurat",
  "cloud.state_failed": "Ha fallat la configuració",
  "cloud.health_unknown": "Estat desconegut",
  "cloud.health_healthy": "Funciona",
  "cloud.health_degraded": "Cal atenció",
  "cloud.health_failed": "No funciona",
  "cloud.remote": "Accés remot",
  "cloud.remote_local": "Accés remot en aquest servidor",
  "cloud.error_reports": "Informes d’errors automàtics",
  "cloud.error_reports_help":
    "Ajuda a millorar Waitron enviant els codis d’error, els orígens, la versió de Waitron, les hores i els recomptes. Els informes es vinculen al registre d’aquest servidor a Cloud.",
  "cloud.error_reports_example": "Exemple d’informe",
  "cloud.error_reports_no_example":
    "No hi ha cap informe d’exemple per a aquesta versió de Waitron.",
  "cloud.error_reports_on": "Enviament d’informes activat",
  "cloud.error_reports_off": "Enviament d’informes desactivat",
  "cloud.error_reports_turn_on": "Activa els informes d’errors",
  "cloud.error_reports_turn_off": "Desactiva els informes d’errors",
  "cloud.remote_on": "Activat a Serveis al núvol · connexió sense comprovar aquí",
  "cloud.remote_off": "Desactivat a Serveis al núvol · desconnexió sense comprovar aquí",
  "cloud.remote_help":
    "Si ho desactives, es desconnectarà el personal que hi accedeix a distància, inclosa la teva sessió si fas servir l’adreça del personal. Tingues a mà l’adreça local per tornar-ho a activar. L’ús local i els altres serveis de Cloud continuen. Mantén l’accés remot activat si comparteixes cartes públiques.",
  "cloud.remote_menu_help":
    "Si ho desactives, les cartes compartides deixaran d’estar en línia. L’ús local i els altres serveis de Cloud continuen. Per compartir les cartes també cal el certificat del servidor per a la carta dels clients.",
  "cloud.remote_off_menu_help":
    "Els codis QR impresos només obren la carta amb l’accés remot activat. Per compartir les cartes també cal el certificat del servidor per a la carta dels clients.",
  "cloud.remote_turn_on": "Activa l’accés remot",
  "cloud.remote_turn_off": "Desactiva l’accés remot",
  "cloud.expires": "El codi caduca",
  "cloud.retry_start": "Torna a enviar la sol·licitud",
  "cloud.restart": "Torna a començar",
  "cloud.not_configured": "Aquest servidor no està connectat a Waitron Cloud.",
  "cloud.not_primary": "Aquest servidor no és el servidor principal actiu del local.",
  "cloud.status_load_error": "No s’ha pogut carregar l’estat de Cloud.",
  "cloud.billing": "Pla i preus",
  "cloud.billing_plan": "Pla",
  "cloud.billing_status": "Estat",
  "cloud.billing_last_trial": "Últim dia de prova",
  "cloud.billing_last_paid": "Últim dia pagat",
  "cloud.billing_level_registered": "Registrat",
  "cloud.billing_level_connected": "Connectat",
  "cloud.billing_level_hosted": "Allotjat",
  "cloud.billing_state_trial": "Prova gratuïta",
  "cloud.billing_state_active": "Actiu",
  "cloud.billing_state_payment_failing": "El pagament falla",
  "cloud.billing_state_lapsed": "Caducat",
  "cloud.billing_unavailable":
    "Ara no es poden consultar els detalls del pla. La pàgina ho tornarà a provar automàticament.",
  "cloud.billing_prices_unpublished": "Encara no s’han publicat els preus.",
  "cloud.billing_free": "Gratuït",
  "cloud.billing_monthly": "{price} al mes + {vat} d’IVA",
  "cloud.billing_daily": "{price} cada 30 dies, amb cobrament diari + {vat} d’IVA",
  "cloud.account": "Obre el compte de Cloud",
  "cloud.emergency": "Inici d’emergència a Cloud",
  "cloud.emergency_first_step": "Per iniciar el local a Cloud, obre’n l’adreça de Cloud.",
  "cloud.emergency_address": "Adreça de Cloud",
  "cloud.emergency_people": "Usuaris autoritzats:",
  "cloud.emergency_needs_authenticator":
    "Aquests usuaris tenen permís, però encara han de configurar l’autorització de dos factors:",
  "cloud.emergency_nobody": "Ningú",
  "cloud.recovery_load_error": "No s’han pogut carregar les sol·licituds de recuperació.",
  "cloud.billing_load_error": "No s’han pogut carregar els detalls del teu pla.",
  "cloud.emergency_load_error": "No s’han pogut carregar els detalls de l’inici d’emergència.",
  "cloud.emergency_people_unavailable":
    "No s’ha pogut carregar la llista de persones que poden iniciar el local.",
  "cloud.menu_permission": "Per publicar aquestes cartes cal el permís Gestiona les cartes.",
  "cloud.emergency_permission":
    "Per veure qui pot iniciar aquest local cal el permís Gestiona els servidors.",
  "cloud.emergency_sign_in": "Inicia sessió com a administrador",
  "cloud.emergency_open": "Cloud indica que l’inici d’emergència està disponible.",
  "cloud.emergency_setting_off": "L’inici d’emergència està desactivat.",
  "cloud.emergency_level_inactive": "L’inici d’emergència requereix un pla Connectat actiu.",
  "cloud.emergency_no_payment_method": "L’inici d’emergència requereix un mètode de pagament.",
  "cloud.emergency_not_provisioned": "Cloud encara no pot iniciar aquest local.",
  "cloud.emergency_unavailable":
    "No es poden consultar els detalls de l’inici d’emergència. És possible que Cloud encara no ofereixi allotjament d’emergència per a aquest local.",
  "cloud.emergency_stale": "Aquestes dades poden haver canviat.",
  "cloud.emergency_checked": "Última comprovació",
  "cloud.emergency_daily": "Uns {amount} al dia, sense IVA ({vat})",
  "cloud.signup": "Crea un compte de Cloud",
  "email.title": catalanSignInAndShell["nav.email"],
  "email.local_capture":
    "Els missatges es desen en aquest servidor. No s’envia cap correu per Internet.",
  "email.smtp": "El servidor de correu està configurat per enviar els missatges dels comptes.",
  "email.cloud": "Waitron Cloud envia les invitacions i els correus per restablir la contrasenya.",
  "email.unconfigured":
    "El correu no està configurat. No es poden enviar invitacions ni correus per restablir la contrasenya.",
  "email.empty": "Encara no s’ha desat cap missatge.",
  "email.load_failed": "No s’ha pogut carregar el correu.",
  "email.daily_report.load_error": "No s’ha pogut carregar la configuració de l’informe diari.",
  "email.message_load_failed": "No s’ha pogut carregar el missatge.",
  "email.pause.notice":
    "Waitron Cloud ha suspès l’enviament de correus de pagament perquè últimament se n’han retornat massa o s’han marcat com a correu brossa. Durant la pausa no es poden enviar correus de pagament, com ara factures i informes diaris de vendes.",
  "email.pause.review":
    "Revisa els errors de lliurament de sota i tria «Reprèn l’enviament». Les adreces bloquejades continuaran bloquejades.",
  "email.pause.operator":
    "Cloud avisa el titular del local i Waitron. Com que la suspensió s’ha repetit, només Waitron pot aixecar-la després de revisar-la.",
  "email.pause.resume": "Reprèn l’enviament",
  "email.pause.resumed": "Waitron Cloud ha reprès l’enviament.",
  "email.pause.failed": "Waitron Cloud no ha pogut reprendre l’enviament.",
  "email.retry.paused":
    "Waitron Cloud ha suspès els correus de pagament. No s’ha enviat el correu.",
  "email.failures.title": "No s’ha pogut lliurar",
  "email.failures.no_address": "Adreça no disponible",
  "email.failures.empty": "Cap error de lliurament en els últims 31 dies.",
  "email.failures.load_failed": "No s’han pogut carregar els errors de lliurament.",
  "email.failures.more": "{count} més en els últims 31 dies.",
  "email.failures.invoice": "Factura",
  "email.failures.collection_ready": "Comanda a punt",
  "email.failures.daily_report": "Informe diari de vendes",
  "email.failures.attendance_question": "Falta el fitxatge d’entrada o de sortida",
  "email.failures.monthly_hours_reminder": "Recordatori mensual d’hores",
  "email.failures.box_alert": "Avís del servidor",
  "email.failures.hard_bounce": "El servidor de correu del destinatari ha rebutjat l’adreça",
  "email.failures.complaint": "El destinatari ha marcat el missatge com a correu brossa",
  "email.failures.provider_suppressed":
    "El proveïdor de correu ha bloquejat els enviaments a aquesta adreça",
  "email.retry.open": "Torna a enviar el correu",
  "email.retry.address": "Escriu l’adreça electrònica completa",
  "email.retry.send": "Torna a enviar",
  "email.retry.check_send": "Comprova i envia",
  "email.retry.sending": "Enviant…",
  "email.retry.invalid": "Cal l’adreça electrònica completa.",
  "email.retry.queued": "Waitron Cloud ha posat el correu a la cua.",
  "email.retry.already_queued": "Waitron Cloud ja havia posat el correu a la cua.",
  "email.retry.refused": "Waitron Cloud no ha posat el correu a la cua.",
  "email.retry.blocked":
    "Waitron Cloud ha mantingut bloquejada aquesta adreça. Aquest intent no ha consumit el desbloqueig dels 30 dies.",
  "email.retry.unknown":
    "Waitron Cloud no ha pogut confirmar si ha posat el correu a la cua. Sense confirmació, Waitron espera 24 hores des de l’intent anterior abans de poder enviar una altra còpia.",
  "email.retry.allowance_exhausted":
    "Aquest local ha esgotat la quota de correus de Waitron Cloud.",
  "email.retry.cooldown_until":
    "Waitron Cloud pot desbloquejar una adreça un cop cada 30 dies. El pròxim desbloqueig estarà disponible a partir de {date}.",
  "email.refresh": "Actualitza la safata d’entrada",
  "email.from": "De",
  "email.to": "Per a",
  "email.open_link": "Obre l’enllaç del compte",
  "email.settings.heading": "Servidor de correu",
  "email.settings.load_error": "No s’ha pogut carregar la configuració del servidor de correu.",
  "email.cloud.enable": "Activa el correu del personal a Cloud",
  "email.cloud.check": "Comprova el correu del personal a Cloud",
  "email.cloud.approve":
    "Aprova el correu del personal a Cloud, torna aquí i tria «Comprova el correu del personal a Cloud».",
  "email.cloud.on": "El correu del personal a Cloud està activat.",
  "email.cloud.last_on":
    "El correu del personal a Cloud estava activat en l’última confirmació. Comprova’n l’estat actual.",
  "email.cloud.admin_sign_out":
    "Si inicies la sessió com a administrador, es tancarà la sessió actual.",
  "email.cloud.smtp":
    "El correu del personal a Cloud està activat. Es fa servir el teu servidor de correu.",
  "email.cloud.off": "El correu del personal a Cloud encara no està activat.",
  "email.cloud.blocked": "El navegador no ha obert la pestanya de Waitron Cloud.",
  "email.cloud.unsupported": "Cloud no permet aprovar el correu del personal en aquest servidor.",
  "email.cloud.failed": "No s’ha pogut contactar amb Cloud o confirmar el correu del personal.",
  "email.guest.heading": "Correus als clients",
  "email.guest.ready": "Comanda a punt",
  "email.guest.receipt": "Tiquet de recollida",
  "email.guest.message": "Missatge",
  "email.guest.insert": "Insereix",
  "email.guest.order": "Número de comanda",
  "email.guest.venue": "Nom del local",
  "email.guest.invoice": "Número de tiquet",
  "email.guest.amount": "Total",
  "email.guest.duplicate": "{name} apareix més d’una vegada.",
  "email.guest.unknown": "No es reconeix {name}.",
  "email.guest.url": "El missatge conté una adreça web.",
  "email.guest.long": "El missatge supera els 300 caràcters.",
  "email.guest.control": "El missatge conté un caràcter de control.",
  "email.guest.line": "El missatge conté un salt de línia.",
  "email.guest.load": "No s’han pogut carregar els correus als clients.",
  "email.daily_report.heading": "Correu diari de Vendes i cobraments",
  "email.daily_report.hint":
    "Després del tancament automàtic, el correu mostra els totals del dia i un enllaç a l’informe complet de Vendes i cobraments.",
  "email.daily_report.enabled": "Envia l’informe diari per correu",
  "email.daily_report.recipients": "Destinataris (obligatoris)",
  "email.daily_report.pick_recipient": "Cal almenys una persona amb accés a Vendes i cobraments.",
  "email.daily_report.stale": "Aquests paràmetres han canviat en un altre lloc.",
  "email.settings.guide": "Ajuda sobre la configuració del correu",
  "email.settings.remove_help": "Què passa si treus el servidor de correu",
  "email.settings.remove": "Treu el servidor de correu",
  "email.settings.remove_question": "Vols treure el servidor de correu?",
  "email.settings.remove_confirm": "Treu",
  "email.settings.prepare_save":
    "Quan desis un servidor de correu, les invitacions i els correus per restablir la contrasenya s’enviaran a bústies reals.",
  "email.settings.remove_capture":
    "El correu es tornarà a desar a la safata de proves d’aquest servidor.",
  "email.settings.remove_live":
    "No es podran enviar correus dels comptes ni factures per correu fins que configuris un altre servidor de correu. Les vendes continuen.",
  "email.settings.change": "Canvia el servidor de correu",
  "email.settings.set_up": "Configura el servidor de correu",
  "email.settings.cloud_invoices": "Waitron Cloud està configurat per enviar factures.",
  "email.settings.unavailable":
    "No es poden enviar factures per correu sense un servidor de correu configurat.",
  "email.settings.invalid_sender": "L’adreça del remitent desada per a les factures no és vàlida.",
  "email.settings.captured":
    "Els correus amb factures es desen en aquest servidor i no s’envien a l’exterior.",
  "email.settings.gateway": "Les factures s’envien per aquest servidor de correu.",
  "email.settings.authentication": "Fes servir l’autenticació",
  "email.settings.server": "Servidor de correu",
  "email.settings.port": "Port",
  "email.settings.port_hint": "p. ex. {port}",
  "email.settings.encryption": "Xifratge",
  "email.settings.user": "Usuari",
  "email.settings.password": "Contrasenya",
  "email.settings.password_help_label": "Ajuda amb la contrasenya del correu",
  "email.settings.password_help":
    "Per a Google Workspace, activa la verificació en dos passos al compte de Google i crea una contrasenya d’aplicació. Activa «Fes servir l’autenticació» i enganxa la contrasenya d’aplicació a «Contrasenya». L’organització pot bloquejar les contrasenyes d’aplicació.",
  "email.settings.password_help_guide":
    "Fes servir una contrasenya d’aplicació de Google Workspace",
  "email.settings.from": "Adreça del remitent",
  "email.settings.server_error": "Cal el nom de l’amfitrió del servidor de correu.",
  "email.settings.port_error": "El port ha de ser un nombre enter entre 1 i 65535.",
  "email.settings.encryption_error": "Cal triar TLS o STARTTLS.",
  "email.settings.user_error": "Cal l’usuari del servidor de correu.",
  "email.settings.password_error": "Cal la contrasenya del servidor de correu.",
  "email.settings.from_error": "L’adreça electrònica del remitent no és vàlida.",
  "email.settings.fresh_authentication":
    "Per canviar aquest servidor de correu amb autenticació cal tornar a introduir l’usuari i la contrasenya.",
  "email.settings.test": "Envia una prova al teu correu",
  "email.settings.testing": "Enviant la prova…",
  "email.settings.test_help": "Ajuda sobre el resultat de la prova",
  "email.settings.accepted":
    "El servidor de correu ha acceptat el missatge de prova. Comprova la safata d’entrada.",
  "cloud.emergency_print_pack": "Imprimeix el paquet de recuperació",
} satisfies Partial<Record<StringKey, string>>;

export const valencianCloudAndEmail = {
  "email.guest.insert": "Inserix",
  "cloud.other_business":
    "A Waitron Cloud, este local pertany a una empresa diferent de la triada.",
  "cloud.intro": "Després de restaurar una còpia, torna a connectar el local.",
  "cloud.open": "Obri Cloud",
  "cloud.replacement_reissue": "Obtín una nova sol·licitud de reconnexió",
  "cloud.replacement_intro":
    "Torna a connectar este servidor de prova restaurat al seu local de Cloud.",
  "cloud.replacement_warning":
    "Mantín fora de servei el servidor anterior. Després de l’aprovació, cal comprovar per separat l’accés a Cloud i les còpies de seguretat.",
  "cloud.replacement_waiting": "Esperant que el titular del compte de Cloud aprove la substitució.",
  "cloud.replacement_pending": "S’ha guardat la sol·licitud. Consulta’n el resultat a Cloud.",
  "cloud.recovery_help":
    "Després de verificar el correu electrònic a Cloud, carrega ací la sol·licitud de recuperació. Comprova el compte i el local abans de decidir.",
  "cloud.recovery_approve_help":
    "Si ho aproves, este compte podrà recuperar l’accés a l’organització. Acaba el procés a la mateixa pàgina de recuperació de Cloud i torna a configurar l’inici de sessió. Si cancel·les, no s’envia cap decisió.",
  "cloud.recovery_refused":
    "Cloud ha registrat el rebuig. Esta sol·licitud ja no permet recuperar el compte.",
  "cloud.recovery_empty": "No hi ha cap sol·licitud de recuperació pendent per a este servidor.",
  "cloud.recovery_changed": "Esta sol·licitud de recuperació ja no està disponible.",
  "cloud.code": "Si Cloud et demana un codi, introduïx este.",
  "cloud.confirm": "Connecta este local",
  "cloud.confirm_help": "Comprova l’organització i l’empresa abans de connectar este local.",
  "cloud.cancel_stop": "Mantín l’accés a Cloud",
  "cloud.demo_ended": "S’ha acabat l’accés a Cloud d’esta demostració.",
  "cloud.went_live":
    "Este restaurant ja ven en un altre servidor. S’ha acabat l’accés a Cloud d’este servidor.",
  "cloud.ended": "S’ha acabat l’accés a Cloud d’este servidor. S’ha aturat ací o a Waitron Cloud.",
  "cloud.replaced": "Un altre servidor ha substituït este a Waitron Cloud.",
  "cloud.connect_replaced": "Vols tornar a connectar este servidor?",
  "cloud.connect_replaced_help":
    "Si el propietari de Cloud ho aprova, l’altre servidor perdrà l’accés a Cloud i els codis QR impresos no obriran la carta fins que s’active l’accés remot en este servidor.",
  "cloud.takeover_unconfirmed":
    "Cloud indica que un altre servidor ha assumit el control. Este servidor no ho ha pogut confirmar.",
  "cloud.ended_help_live": "Torna a connectar per a usar el mateix local de Waitron Cloud.",
  "cloud.translation": "Traduïx-ho tot",
  "cloud.demo_stop_help":
    "Això posa fi definitivament a l’accés a Cloud d’esta demostració. Pots continuar usant la demostració al servidor.",
  "cloud.stop_help":
    "S’acaba la connexió actual d’este servidor a Cloud, inclosos l’accés remot i les còpies noves. Les vendes locals continuen. Les còpies guardades i les subscripcions es mantenen al local de Waitron Cloud i la facturació continua. Si tornes a connectar el servidor, s’afegirà a Waitron Cloud com a local nou.",
  "cloud.stop_help_live":
    "S’acaba la connexió actual d’este servidor a Cloud, inclosos l’accés remot i les còpies noves. Els codis QR impresos no obriran la carta. Les vendes locals continuen. Les còpies guardades i les subscripcions es mantenen al local de Waitron Cloud i la facturació continua. Si tornes a connectar el servidor, usarà el mateix local de Waitron Cloud.",
  "cloud.remote_local": "Accés remot en este servidor",
  "cloud.error_reports_help":
    "Ajuda a millorar Waitron enviant els codis d’error, els orígens, la versió de Waitron, les hores i els recomptes. Els informes es vinculen al registre d’este servidor a Cloud.",
  "cloud.error_reports_no_example": "No hi ha cap informe d’exemple per a esta versió de Waitron.",
  "cloud.remote_on": "Activat a Serveis al núvol · connexió sense comprovar ací",
  "cloud.remote_off": "Desactivat a Serveis al núvol · desconnexió sense comprovar ací",
  "cloud.remote_help":
    "Si ho desactives, es desconnectarà el personal que hi accedix a distància, inclosa la teua sessió si uses l’adreça del personal. Tingues a mà l’adreça local per tornar-ho a activar. L’ús local i els altres serveis de Cloud continuen. Mantín l’accés remot activat si compartixes cartes públiques.",
  "cloud.remote_off_menu_help":
    "Els codis QR impresos només obrin la carta amb l’accés remot activat. Per compartir les cartes també cal el certificat del servidor per a la carta dels clients.",
  "cloud.not_configured": "Este servidor no està connectat a Waitron Cloud.",
  "cloud.not_primary": "Este servidor no és el servidor principal actiu del local.",
  "cloud.emergency_needs_authenticator":
    "Estos usuaris tenen permís, però encara han de configurar l’autorització de dos factors:",
  "cloud.menu_permission": "Per publicar estes cartes cal el permís Gestiona les cartes.",
  "cloud.emergency_permission":
    "Per veure qui pot iniciar este local cal el permís Gestiona els servidors.",
  "cloud.emergency_level_inactive": "L’inici d’emergència requerix un pla Connectat actiu.",
  "cloud.emergency_no_payment_method": "L’inici d’emergència requerix un mètode de pagament.",
  "cloud.emergency_not_provisioned": "Cloud encara no pot iniciar este local.",
  "cloud.emergency_unavailable":
    "No es poden consultar els detalls de l’inici d’emergència. És possible que Cloud encara no oferisca allotjament d’emergència per a este local.",
  "cloud.emergency_stale": "Estes dades poden haver canviat.",
  "email.smtp": "El servidor de correu està configurat per a enviar els missatges dels comptes.",
  "email.local_capture":
    "Els missatges es guarden en este servidor. No s’envia cap correu per Internet.",
  "email.empty": "Encara no s’ha guardat cap missatge.",
  "email.pause.notice":
    "Waitron Cloud ha suspés l’enviament de correus de pagament perquè últimament se n’han retornat massa o s’han marcat com a correu brossa. Durant la pausa no es poden enviar correus de pagament, com ara factures i informes diaris de vendes.",
  "email.pause.review":
    "Revisa els errors de lliurament de sota i tria «Reprén l’enviament». Les adreces bloquejades continuaran bloquejades.",
  "email.pause.resume": "Reprén l’enviament",
  "email.pause.resumed": "Waitron Cloud ha représ l’enviament.",
  "email.retry.paused":
    "Waitron Cloud ha suspés els correus de pagament. No s’ha enviat el correu.",
  "email.failures.attendance_question": "Falta el fitxatge d’entrada o d’eixida",
  "email.failures.provider_suppressed":
    "El proveïdor de correu ha bloquejat els enviaments a esta adreça",
  "email.retry.blocked":
    "Waitron Cloud ha mantingut bloquejada esta adreça. Este intent no ha consumit el desbloqueig dels 30 dies.",
  "email.retry.allowance_exhausted": "Este local ha esgotat la quota de correus de Waitron Cloud.",
  "email.retry.cooldown_until":
    "Waitron Cloud pot desbloquejar una adreça una vegada cada 30 dies. El pròxim desbloqueig estarà disponible a partir de {date}.",
  "email.cloud.approve":
    "Aprova el correu del personal a Cloud, torna ací i tria «Comprova el correu del personal a Cloud».",
  "email.cloud.admin_sign_out":
    "Si inicies la sessió com a administrador, es tancarà la sessió actual.",
  "email.cloud.smtp":
    "El correu del personal a Cloud està activat. S’usa el teu servidor de correu.",
  "email.cloud.unsupported": "Cloud no permet aprovar el correu del personal en este servidor.",
  "email.daily_report.stale": "Estos paràmetres han canviat en un altre lloc.",
  "email.settings.remove_help": "Què passa si traus el servidor de correu",
  "email.settings.remove": "Trau el servidor de correu",
  "email.settings.remove_question": "Vols traure el servidor de correu?",
  "email.settings.remove_confirm": "Trau",
  "email.settings.prepare_save":
    "Quan guardes un servidor de correu, les invitacions i els correus per restablir la contrasenya s’enviaran a bústies reals.",
  "email.settings.remove_capture":
    "El correu es tornarà a guardar a la safata de proves d’este servidor.",
  "email.settings.remove_live":
    "No es podran enviar correus dels comptes ni factures per correu fins que configures un altre servidor de correu. Les vendes continuen.",
  "email.settings.invalid_sender":
    "L’adreça del remitent guardada per a les factures no és vàlida.",
  "email.settings.captured":
    "Els correus amb factures es guarden en este servidor i no s’envien a l’exterior.",
  "email.settings.gateway": "Les factures s’envien per este servidor de correu.",
  "email.settings.authentication": "Usa l’autenticació",
  "email.settings.password_help":
    "Per a Google Workspace, activa la verificació en dos passos al compte de Google i crea una contrasenya d’aplicació. Activa «Usa l’autenticació» i enganxa la contrasenya d’aplicació a «Contrasenya». L’organització pot bloquejar les contrasenyes d’aplicació.",
  "email.settings.password_help_guide": "Usa una contrasenya d’aplicació de Google Workspace",
  "email.settings.fresh_authentication":
    "Per canviar este servidor de correu amb autenticació cal tornar a introduir l’usuari i la contrasenya.",
  "cloud.emergency_print_pack": "Imprimix el paquet de recuperació",
} satisfies Partial<Record<StringKey, string>>;
