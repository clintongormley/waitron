import type { StringKey } from "../strings.js";

export const catalanDevices = {
  "action.add": "Afegeix",
  "action.delete_blocked": "Per què no es pot eliminar",
  "action.reordered": "{item} s’ha mogut a la posició {index} de {total}",
  "search.clear": "Esborra la cerca",
  "form.name_required": "Introdueix un nom",
  "devices.title": "Dispositius",
  "devices.no_devices": "Encara no hi ha cap dispositiu.",
  "devices.last_seen_never": "Mai",
  "devices.edit_title": "Edita {name}",
  "devices.linked_device_missing": "No s’ha trobat aquest dispositiu",
  "devices.column_last_seen": "Última connexió",
  "devices.column_battery": "Bateria",
  "devices.battery_not_reported": "Sense dades",
  "devices.battery_charging": "Carregant-se",
  "devices.battery_updated": "actualitzat {time}",
  "devices.empty_station_selection": "No hi ha cap estació seleccionada. Tria’n una o tria Totes.",
  "devices.device_profile": "Perfil de dispositiu",
  "devices.profile_deleted": "Perfil eliminat",
  "devices.receipt_printer_now": "Impressora de tiquets",
  "devices.slip_printer_now": "Impressora de comprovants de pagament",
  "devices.invoice_printer_now": "Impressora de factures",
  "devices.printer_not_on_profile_mark": "fora d’aquest perfil",
  "devices.default_reader": "Lector de targetes",
  "devices.approved_profiles": "Perfils que el personal pot triar",
  "devices.approved_profiles_hint":
    "Qui hagi iniciat la sessió en aquest dispositiu pot canviar a un perfil marcat que li permeti iniciar sessió. El perfil de dispositiu de dalt sempre està permès.",
  "devices.made_here": "On és aquest dispositiu",
  "devices.nowhere": "Enlloc",
  "devices.made_here_hint":
    "Aquí es preparen els plats d’aquesta estació. No se n’imprimeix cap tiquet ni es mostren a les pantalles de cuina.",
  "devices.add": "Afegeix un dispositiu",
  "devices.add_title": "Afegeix un dispositiu",
  "devices.add_hint":
    "Escaneja el codi amb la càmera del dispositiu, o obre {address} al seu navegador i demana l’aparellament.",
  "devices.qr_alt": "Codi QR amb l’adreça per aparellar un dispositiu",
  "devices.window_open":
    "Els dispositius poden demanar l’aparellament mentre aquesta finestra estigui oberta.",
  "devices.waiting": "Esperant dispositius…",
  "devices.waiting_more": "Esperant més dispositius…",
  "devices.search": "Cerca dispositius",
  "devices.filter_profile_all": "Qualsevol perfil de dispositiu",
  "devices.waiting_title": "Sol·licituds d’aparellament",
  "devices.actions": "Accions",
  "devices.pair": "Aparella",
  "devices.pair_title": "Aparella {name}",
  "devices.being_paired_by": "{name} l’està aparellant",
  "devices.added": "S’ha afegit {name}.",
  "devices.add_another_question": "Vols afegir un altre dispositiu?",
  "devices.add_another": "Afegeix un altre dispositiu",
  "devices.returning_hint":
    "Dispositiu eliminat. Torna’l a afegir per recuperar-ne la configuració.",
  "devices.returning_hint_profile_deleted":
    "Dispositiu eliminat. El seu perfil també s’ha eliminat. Tria’n un per tornar-lo a afegir.",
  "devices.requested_as": "Sol·licitud a nom de {name}",
  "devices.asked_again": "{name} ho ha tornat a demanar amb números nous.",
  "devices.name": "Nom",
  "devices.join_loading": "Carregant els números…",
  "devices.join_pick_profile": "Tria un perfil",
  "devices.join_match_prompt": "Toca el número que mostra {name}.",
  "devices.join_one_try":
    "Només tens un intent. Si {name} no mostra cap d’aquests números, prem {deny}: pot ser que no sigui el teu dispositiu.",
  "devices.join_choice_label": "Número {number}",
  "devices.delete_heading": "Vols eliminar el dispositiu?",
  "devices.delete_refusals": "Per què no es pot eliminar",
  "devices.delete_ends": "Què s’acaba",
  "devices.delete_removes": "Configuració que es treu",
  "devices.delete_irreversible":
    "Es conserven l’historial i la configuració. Per tornar a fer servir aquest dispositiu, tria «Afegeix un dispositiu». Les sessions tancades continuen tancades.",
  "devices.delete_retry": "Torna-ho a provar",
  "devices.delete_loading": "Comprovant què canvia…",
  "devices.delete_payment": "Pagament en curs: {names}",
  "devices.delete_sessions": "Tanca la sessió de {count} persones",
  "devices.delete_sessions_one": "Tanca la sessió d’1 persona",
  "devices.delete_held": "Deixa de portar {names}",
  "devices.delete_join_request": "La sol·licitud per tornar-hi",
  "devices.delete_unknown": "{names} ({count})",
  "devices.from_profile": "del perfil",
  "devices.section.identity": "Nom i perfil",
  "devices.section.station": "Es prepara aquí",
  "devices.cash_drawer_now": "Calaix de caixa",
  "devices.err_equipment_held":
    "{device} l’està fent servir. Tria’n un altre o agafa’l des del mateix dispositiu",
  "devices.err_reader_busy":
    "Hi ha un pagament en curs en aquest lector de targetes. Tria’n un altre o espera que acabi",
  "devices.err_reader_not_allowed":
    "Aquest perfil no pot fer servir aquest lector de targetes o el lector està desactivat. Tria’n un altre",
  "device_profiles.title": "Perfils de dispositiu",
  "device_profiles.create": "Afegeix un perfil",
  "device_profiles.add_title": "Afegeix un perfil",
  "device_profiles.purpose_lead":
    "Per a què es faran servir els dispositius amb aquest perfil? Activarem les funcions habituals. Podràs canviar-les al pas següent.",
  "device_profiles.purpose.counter": "Caixa de taulell",
  "device_profiles.purpose.waiter": "Telèfon o tauleta de cambrer",
  "device_profiles.purpose.station": "Pantalla d’estació de cuina",
  "device_profiles.purpose.pass": "Pantalla del passe",
  "device_profiles.purpose_detail.counter":
    "Una caixa fixa a la barra o al taulell. Pren comandes, cobra en efectiu i amb targeta, imprimeix rebuts i obre el calaix.",
  "device_profiles.purpose_detail.waiter":
    "Per dur per la sala. Pren comandes a taula i cobra amb targeta.",
  "device_profiles.purpose_detail.station":
    "Una pantalla en una estació de cuina. Mostra els plats de l’estació per marcar-los com a llestos.",
  "device_profiles.purpose_detail.pass":
    "Una pantalla al passe. Mostra els plats de totes les estacions per enviar-los a preparar i donar-los sortida.",
  "device_profiles.purpose_note":
    "No podràs canviar el tipus més endavant. Per passar d’un perfil de caixa a un de cuina, afegeix un perfil nou.",
  "device_profiles.purpose_next": "Següent",
  "device_profiles.kind": "Tipus de dispositiu",
  "device_profiles.kind.pos": "Caixa, telèfon o tauleta",
  "device_profiles.kind.kds": "Pantalla de cuina",
  "device_profiles.kind_fixed": "El tipus es fixa quan afegeixes el perfil.",
  "device_profiles.empty": "Encara no hi ha cap perfil de dispositiu",
  "device_profiles.duplicate": "Duplica",
  "device_profiles.copy_suffix": " (còpia)",
  "device_profiles.delete_title": "Vols eliminar {name}?",
  "device_profiles.name": "Nom",
  "device_profiles.where_serves": "On dona servei",
  "device_profiles.setting_unavailable":
    "Aquest perfil no té aquesta pestanya. Tria «Cancel·la» per tornar a la llista de perfils.",
  "device_profiles.tab.general": "General",
  "device_profiles.tab.kitchen": "Pantalles d’estació",
  "device_profiles.tab.capabilities": "Què pot fer",
  "device_profiles.tab.equipment": "Impressores i lectors de targetes",
  "device_profiles.all_zones": "Totes les zones",
  "device_profiles.scope_unavailable": "No disponible",
  "device_profiles.scope_loading": "Carregant…",
  "device_profiles.no_zones": "Cap zona",
  "device_profiles.department_unavailable": "Departament no disponible",
  "device_profiles.scope_kitchen": "Pantalles d’estació",
  "device_profiles.more_capabilities": "+{count} més",
  "device_profiles.row_actions": "Accions",
  "device_profiles.search": "Cerca perfils",
  "device_profiles.capabilities": "Funcions",
  "device_profiles.no_capabilities": "Cap funció",
  "device_profiles.save": "Desa",
  "device_profiles.cancel": "Cancel·la",
  "device_profiles.capability.integrated-card-payment": "Cobra amb el lector de targetes integrat",
  "device_profiles.capability.open-cash-drawer": "Obre el calaix de caixa",
  "device_profiles.capability.clock-in": "Fitxa",
  "device_profiles.capability.act-as-kds": "Funciona com a pantalla d’estació",
  "device_profiles.capability.print-receipt": "Imprimeix tiquets i comprovants de pagament",
  "device_profiles.capability.show-station": "Botó Estacions",
  "device_profiles.capability.show-expo": "Botó Passaplats",
  "device_profiles.capability.show-schedule": "Botó El meu horari",
  "device_profiles.capability.take-cash": "Cobra en efectiu",
  "device_profiles.capability.take-orders": "Pren comandes",
  "device_profiles.capability.hand-keyed-card-payment": "Cobra amb targeta en un terminal separat",
  "device_profiles.capability.prepare-orders": "Prepara comandes",
  "device_profiles.capability.hand-over-orders": "Lliura comandes",
  "device_profiles.capability.run-the-pass": "Gestiona el passaplats",
  "device_profiles.capability.close-deferred": "Tanca comptes per cobrar-los més endavant",
  "device_profiles.receipt_printers": "Impressores de tiquets",
  "device_profiles.payment_slip_printers": "Impressores de comprovants de pagament",
  "device_profiles.no_printers": "Primer afegeix una impressora.",
  "device_profiles.printers_loading": "Carregant les impressores…",
  "device_profiles.kitchen_screens": "Pantalla",
  "device_profiles.kitchen_screen.none": "Cap pantalla",
  "device_profiles.kitchen_screen.station": "Pantalla d’estació",
  "device_profiles.kitchen_screen.pass": "Passaplats",
  "device_profiles.kitchen_screen.pass_monitor": "Pantalla del passaplats (només consulta)",
  "device_profiles.kitchen_stations": "Estacions",
  "device_profiles.kitchen_zones": "Zones",
  "device_profiles.every_station": "Totes les estacions",
  "device_profiles.every_zone_venue": "Totes les zones",
  "device_profiles.show_other_stations": "Mostra al passaplats els plats de les altres estacions",
  "device_profiles.zone_disabled_mark": "Eliminada",
  "device_profiles.err_list_empty": "No hi ha cap opció seleccionada en aquesta llista.",
  "device_profiles.saved": "S’ha desat.",
  "device_profiles.narrowed_device": "{device} ja no mostra {lost}.",
  "device_profiles.move_up": "Mou amunt",
  "device_profiles.move_down": "Mou avall",
  "device_profiles.inactivity_timeout_label": "Tancament automàtic de la sessió (minuts)",
  "device_profiles.err_inactivity": "El valor en minuts no té un format numèric vàlid.",
  "device_profiles.where_heading": "On dona servei",
  "device_profiles.department": "Departament",
  "device_profiles.department_hint":
    "Les comandes que es prenen amb aquest perfil pertanyen a aquest departament",
  "device_profiles.every_zone": "Totes les zones d’aquest departament",
  "device_profiles.every_zone_hint":
    "Dona servei a totes les zones de {department}, també a les que s’hi afegeixin més endavant.",
  "device_profiles.zones": "Zones on dona servei",
  "device_profiles.starting_zone": "Zona inicial",
  "device_profiles.starting_zone_hint":
    "Zona que s’obre a cada persona quan inicia sessió al dispositiu",
  "device_profiles.who_heading": "Qui hi pot iniciar sessió",
  "device_profiles.roles": "Rols de feina que hi poden iniciar sessió",
  "device_profiles.admitted_nobody":
    "Ningú no pot iniciar sessió als dispositius amb aquest perfil.",
  "device_profiles.actions": "Què pot fer",
  "device_profiles.shared_display_actions_hint":
    "En una pantalla d’estació no hi ha ningú amb la sessió iniciada. Només s’hi poden preparar comandes, recollir-les i lliurar-les des del passaplats, i moure plats entre estacions.",
  "device_profiles.screens": "Pantalles que mostra",
  "device_profiles.till.orders_and_payment": "Comandes i cobraments",
  "device_profiles.till.staff": "Personal",
  "device_profiles.till.kitchen": "Cuina",
  "device_profiles.till.on_every_screen": "A totes les pantalles",
  "device_profiles.till.connected_card": "Cobra amb targeta en un lector connectat",
  "device_profiles.till.pay_later": "Permet deixar un compte per cobrar-lo més endavant",
  "device_profiles.till.prints_receipts": "Imprimeix tiquets i comprovants de pagament",
  "device_profiles.till.opens_drawer": "Obre el calaix de caixa",
  "device_profiles.till.lets_clock_in": "Permet al personal fitxar",
  "device_profiles.till.shows_schedule": "Mostra al personal el seu horari",
  "device_profiles.till.marks_ready": "Marca els plats com a preparats",
  "device_profiles.till.pass_actions":
    "Permet donar sortida a les comandes i marcar-les com a preparades",
  "device_profiles.till.pass_requires_ready": "També cal «Marca els plats com a preparats».",
  "device_profiles.till.kitchen_question":
    "Quina pantalla de cuina pot obrir aquest punt de venda?",
  "device_profiles.till.kitchen_none": "Cap",
  "device_profiles.till.kitchen_hint.none": "Aquest punt de venda no té cap pantalla de cuina.",
  "device_profiles.till.kitchen_hint.station":
    "Mostra els plats de les seves estacions. Durant el servei, s’obre en un dispositiu de mà.",
  "device_profiles.till.kitchen_hint.pass":
    "Mostra els plats de totes les estacions de les seves zones per donar-los sortida i servir-los.",
  "device_profiles.till.kitchen_hint.pass_monitor":
    "Mostra el passaplats sense les accions de donar sortida ni de marcar com a preparat.",
  "device_profiles.till.stored_pass_actions":
    "Les accions del passaplats continuen activades. Torna a seleccionar l’opció de cuina actual per desactivar-les.",
  "device_profiles.till.stored_opening":
    "La pantalla inicial desada no està disponible. Tria on s’ha d’obrir aquest punt de venda.",
  "device_profiles.starting_screen": "Pantalla inicial",
  "device_profiles.starting_screen_first_tab": "La primera pestanya del disseny",
  "device_profiles.screen.show-schedule": "El meu horari",
  "device_profiles.department_disabled_mark": "Eliminat",
  "device_profiles.department_help_label": "Ajuda sobre el departament",
  "device_profiles.starting_zone_help_label": "Ajuda sobre la zona inicial",
  "device_profiles.kitchen_screens_hint":
    "Tots els dispositius amb aquest perfil fan servir aquesta pantalla.",
  "device_profiles.err_department_required":
    "Aquest perfil no té cap departament per prendre comandes.",
  "device_profiles.err_department":
    "A aquest perfil li falta el departament o el departament no està disponible.",
  "device_profiles.err_zones_required": "Aquest perfil no té cap zona de servei seleccionada.",
  "device_profiles.err_department_no_zones": "Aquest departament no té zones.",
  "device_profiles.err_zones":
    "Falta una zona de servei, està desactivada o pertany a un altre departament.",
  "device_profiles.err_starting_zone_required":
    "Aquest perfil no té cap zona inicial seleccionada.",
  "device_profiles.err_starting_zone":
    "La zona inicial ha de ser una de les zones on dona servei aquest perfil.",
  "device_profiles.err_roles": "Un dels rols de feina seleccionats ja no està disponible.",
  "device_profiles.err_shared_display_action":
    "En una pantalla d’estació només es poden prendre, preparar i lliurar comandes.",
  "device_profiles.err_starting_screen": "La pantalla inicial no està disponible en aquest perfil.",
  "device_profiles.cash_drawer_printers": "Calaixos de caixa",
  "device_profiles.invoice_printers": "Impressores de factures",
  "device_profiles.receipt_default": "Impressora de tiquets predeterminada",
  "device_profiles.payment_slip_default": "Impressora de comprovants de pagament predeterminada",
  "device_profiles.cash_drawer_default": "Calaix de caixa predeterminat",
  "device_profiles.invoice_default": "Impressora de factures predeterminada",
  "device_profiles.a4_choice": "{name} · A4",
  "device_profiles.default_none": "Sense predeterminat",
  "device_profiles.no_drawer_attached": "sense calaix connectat",
  "device_profiles.err_default_not_listed":
    "El valor predeterminat no és entre les opcions permeses.",
  "device_profiles.err_no_cash_drawer":
    "Una impressora que has afegit no té cap calaix de caixa connectat.",
  "device_profiles.card_readers": "Lectors de targetes",
  "device_profiles.reader_default": "Lector de targetes predeterminat",
  "equipment.none": "Cap",
  "equipment.none_printer": "Cap",
  "equipment.carried_by": "el porta {device}",
  "equipment.busy": "pagament en curs",
  "inherit.value": "Hereta: {value}",
  "inherit.suffix": "heretat",
  "members.reorder": "Reordena",
  "pairing.hold_lapsed": "Ja no s’accepten dispositius",
  "pairing.hold_restart": "Torna a començar",
  "payments.reader_unavailable": "No disponible",
  "payments.linked_reader_missing": "No s’ha trobat aquest lector de targetes",
  "payments.reader_unpaired": "Desaparellat",
  "printers.list_title": "Impressores",
  "printers.refresh_failed": "No s’han pogut actualitzar les dades de la impressora.",
  "printers.status_disabled": "Desactivada",
} satisfies Partial<Record<StringKey, string>>;

export const valencianDevices = {
  "devices.linked_device_missing": "No s’ha trobat este dispositiu",
  "payments.linked_reader_missing": "No s’ha trobat este lector de targetes",
  "action.add": "Afig",
  "search.clear": "Esborra la busca",
  "form.name_required": "Introduïx un nom",
  "devices.printer_not_on_profile_mark": "fora d’este perfil",
  "devices.approved_profiles_hint":
    "Qui haja iniciat la sessió en este dispositiu pot canviar a un perfil marcat que li permeta iniciar sessió. El perfil de dispositiu de dalt sempre està permés.",
  "devices.made_here": "On és este dispositiu",
  "devices.made_here_hint":
    "Ací es preparen els plats d’esta estació. No se n’imprimix cap tiquet ni es mostren a les pantalles de cuina.",
  "devices.add": "Afig un dispositiu",
  "devices.add_title": "Afig un dispositiu",
  "devices.window_open":
    "Els dispositius poden demanar l’aparellament mentre esta finestra estiga oberta.",
  "devices.join_one_try":
    "Només tens un intent. Si {name} no mostra cap d’estos números, prem {deny}: pot ser que no siga el teu dispositiu.",
  "devices.add_hint":
    "Escaneja el codi amb la càmera del dispositiu, o obri {address} en el seu navegador i demana l’aparellament.",
  "devices.qr_alt": "Codi QR amb l’adreça per aparellar un dispositiu",
  "devices.search": "Busca dispositius",
  "devices.add_another": "Afig un altre dispositiu",
  "devices.returning_hint":
    "Dispositiu eliminat. Torna’l a afegir per a recuperar-ne la configuració.",
  "devices.returning_hint_profile_deleted":
    "Dispositiu eliminat. El seu perfil també s’ha eliminat. Tria’n un per a tornar-lo a afegir.",
  "devices.delete_join_request": "La sol·licitud per a tornar-hi",
  "devices.delete_removes": "Configuració que es trau",
  "devices.delete_irreversible":
    "Es conserven l’historial i la configuració. Per a tornar a usar este dispositiu, tria «Afig un dispositiu». Les sessions tancades continuen tancades.",
  "devices.section.station": "Es prepara ací",
  "devices.err_equipment_held":
    "{device} l’està usant. Tria’n un altre o agafa’l des del mateix dispositiu",
  "devices.err_reader_busy":
    "Hi ha un pagament en curs en este lector de targetes. Tria’n un altre o espera que acabe",
  "devices.err_reader_not_allowed":
    "Este perfil no pot usar este lector de targetes o el lector està desactivat. Tria’n un altre",
  "device_profiles.create": "Afig un perfil",
  "device_profiles.add_title": "Afig un perfil",
  "device_profiles.purpose_lead":
    "Per a què es faran servir els dispositius amb este perfil? Activarem les funcions habituals. Podràs canviar-les en el pas següent.",
  "device_profiles.purpose.counter": "Caixa de taulell",
  "device_profiles.purpose.waiter": "Telèfon o tauleta de cambrer",
  "device_profiles.purpose.station": "Pantalla d’estació de cuina",
  "device_profiles.purpose.pass": "Pantalla del passe",
  "device_profiles.purpose_detail.counter":
    "Una caixa fixa a la barra o al taulell. Pren comandes, cobra en efectiu i amb targeta, imprimix rebuts i obri el calaix.",
  "device_profiles.purpose_detail.waiter":
    "Per a portar per la sala. Pren comandes a taula i cobra amb targeta.",
  "device_profiles.purpose_detail.station":
    "Una pantalla en una estació de cuina. Mostra els plats de l’estació per a marcar-los com a llestos.",
  "device_profiles.purpose_detail.pass":
    "Una pantalla al passe. Mostra els plats de totes les estacions per a enviar-los a preparar i donar-los eixida.",
  "device_profiles.purpose_note":
    "No podràs canviar el tipus més avant. Per a passar d’un perfil de caixa a un de cuina, afig un perfil nou.",
  "device_profiles.purpose_next": "Següent",
  "device_profiles.kind": "Tipus de dispositiu",
  "device_profiles.kind.pos": "Caixa, telèfon o tauleta",
  "device_profiles.kind.kds": "Pantalla de cuina",
  "device_profiles.kind_fixed": "El tipus es fixa quan afiges el perfil.",
  "device_profiles.setting_unavailable":
    "Este perfil no té esta pestanya. Tria «Cancel·la» per a tornar a la llista de perfils.",
  "device_profiles.search": "Busca perfils",
  "device_profiles.save": "Guarda",
  "device_profiles.capability.close-deferred": "Tanca comptes per a cobrar-los més avant",
  "device_profiles.capability.open-cash-drawer": "Obri el calaix de caixa",
  "device_profiles.capability.print-receipt": "Imprimix tiquets i comprovants de pagament",
  "device_profiles.capability.hand-over-orders": "Entrega comandes",
  "device_profiles.no_printers": "Primer afig una impressora.",
  "device_profiles.err_list_empty": "No hi ha cap opció seleccionada en esta llista.",
  "device_profiles.saved": "S’ha guardat.",
  "device_profiles.err_inactivity": "El valor en minuts no té un format numèric vàlid.",
  "device_profiles.department_hint":
    "Les comandes que es prenen amb este perfil pertanyen a este departament",
  "device_profiles.every_zone": "Totes les zones d’este departament",
  "device_profiles.every_zone_hint":
    "Dona servici a totes les zones de {department}, també a les que s’hi afigen més avant.",
  "device_profiles.where_serves": "On dona servici",
  "device_profiles.where_heading": "On dona servici",
  "device_profiles.zones": "Zones on dona servici",
  "device_profiles.starting_zone_hint":
    "Zona que s’obri a cada persona quan inicia sessió en el dispositiu",
  "device_profiles.admitted_nobody": "Ningú pot iniciar sessió en els dispositius amb este perfil.",
  "device_profiles.shared_display_actions_hint":
    "En una pantalla d’estació no hi ha ningú amb la sessió iniciada. Només s’hi poden preparar comandes, arreplegar-les i entregar-les des del passaplats, i moure plats entre estacions.",
  "device_profiles.till.pay_later": "Permet deixar un compte per a cobrar-lo més avant",
  "device_profiles.till.prints_receipts": "Imprimix tiquets i comprovants de pagament",
  "device_profiles.till.opens_drawer": "Obri el calaix de caixa",
  "device_profiles.till.pass_actions":
    "Permet donar eixida a les comandes i marcar-les com a preparades",
  "device_profiles.till.kitchen_question": "Quina pantalla de cuina pot obrir este punt de venda?",
  "device_profiles.till.kitchen_hint.none": "Este punt de venda no té cap pantalla de cuina.",
  "device_profiles.till.kitchen_hint.station":
    "Mostra els plats de les seues estacions. Durant el servici, s’obri en un dispositiu de mà.",
  "device_profiles.till.kitchen_hint.pass":
    "Mostra els plats de totes les estacions de les seues zones per a donar-los eixida i servir-los.",
  "device_profiles.till.kitchen_hint.pass_monitor":
    "Mostra el passaplats sense les accions de donar eixida ni de marcar com a preparat.",
  "device_profiles.till.stored_pass_actions":
    "Les accions del passaplats continuen activades. Torna a seleccionar l’opció de cuina actual per a desactivar-les.",
  "device_profiles.till.stored_opening":
    "La pantalla inicial guardada no està disponible. Tria on s’ha d’obrir este punt de venda.",
  "device_profiles.kitchen_screens_hint":
    "Tots els dispositius amb este perfil usen esta pantalla.",
  "device_profiles.err_department_required":
    "Este perfil no té cap departament per a prendre comandes.",
  "device_profiles.err_department":
    "A este perfil li falta el departament o el departament no està disponible.",
  "device_profiles.err_zones_required": "Este perfil no té cap zona de servici seleccionada.",
  "device_profiles.err_department_no_zones": "Este departament no té zones.",
  "device_profiles.err_zones":
    "Falta una zona de servici, està desactivada o pertany a un altre departament.",
  "device_profiles.err_starting_zone_required": "Este perfil no té cap zona inicial seleccionada.",
  "device_profiles.err_starting_zone":
    "La zona inicial ha de ser una de les zones on dona servici este perfil.",
  "device_profiles.err_shared_display_action":
    "En una pantalla d’estació només es poden prendre, preparar i entregar comandes.",
  "device_profiles.err_starting_screen": "La pantalla inicial no està disponible en este perfil.",
} satisfies Partial<Record<keyof typeof catalanDevices, string>>;
