import type { StringKey } from "../strings.js";

export const catalanBackups = {
  "backup.title": "Còpies de seguretat",
  "backup.page.scheduled": "Còpia programada",
  "backup.page.keys": "Claus i comprovació",
  "backup.guide": "Guia de còpies de seguretat",
  "backup.status_load_error": "No s’ha pogut carregar l’estat de les còpies de seguretat.",
  "backup.configuration.title": "Exportació de la configuració",
  "backup.configuration.explanation": "Les vendes no s’inclouen.",
  "backup.configuration.passphrase": "Contrasenya d’exportació",
  "backup.configuration.confirm": "Confirma la contrasenya",
  "backup.configuration.download": "Descarrega la configuració",
  "backup.configuration.passphrase_error": "Fes servir almenys 12 caràcters.",
  "backup.configuration.match_error": "Les contrasenyes han de coincidir.",
  "backup.configuration.menu_changed": "L’esborrany de {menu} és diferent de la carta publicada.",
  "backup.configuration.price_changed":
    "A {menu}, {dish} costa {draft} a l’esborrany i {live} a la carta publicada.",
  "backup.configuration.request_error": "No s’ha pogut crear l’exportació de la configuració.",
  "backup.configuration.too_large": "L’exportació de la configuració ocupa més de 64 MB.",
  "backup.status.state": "Còpies de seguretat",
  "backup.run_now": "Fes una còpia ara",
  "backup.download.preparing": "Preparant el fitxer…",
  "backup.download.leave":
    "El fitxer es descarregarà automàticament quan estigui a punt si el tauler continua obert.",
  "backup.download.notice_ready": "Encara no s’ha descarregat el fitxer de la còpia de seguretat.",
  "backup.download.notice_failed": "No s’ha pogut preparar el fitxer de la còpia de seguretat.",
  "backup.download.ready": "El servidor conserva el fitxer fins a les {time}.",
  "backup.download.delete": "Elimina el fitxer",
  "backup.download.delete_question": "Vols eliminar el fitxer?",
  "backup.download.refused.over_limit":
    "La còpia supera els 4\u00a0GB, el màxim que es pot descarregar.",
  "backup.download.refused.no_room":
    "El servidor no té prou espai lliure per preparar el fitxer de la còpia.",
  "backup.download.refused.no_room_figures":
    "El servidor no té prou espai lliure per preparar el fitxer de la còpia: necessita {needed} i en té {free} lliures.",
  "backup.download.refused.no_key":
    "El fitxer no s’ha preparat perquè el servidor no té cap clau de les còpies.",
  "backup.download.refused.older_key":
    "El fitxer no s’ha preparat perquè les còpies del servidor encara fan servir la clau anterior.",
  "backup.download.refused.settings_changed":
    "El fitxer no s’ha preparat perquè han canviat els ajustos de les còpies.",
  "backup.download.refused.box_restarted":
    "El servidor s’ha reiniciat abans que el fitxer de la còpia de seguretat estigués a punt.",
  "backup.status.on": "Activades",
  "backup.status.off": "Desactivades",
  "backup.status.last": "Última còpia",
  "backup.status.never": "Encara no s’ha fet cap còpia",
  "backup.status.stale": "desactualitzada",
  "backup.status.fresh": "al dia",
  "backup.status.fingerprint": "Empremta de la clau de les còpies",
  "backup.status.rotated": "Últim canvi de la clau",
  "backup.status.archive_current": "Còpia amb la clau actual",
  "backup.status.archive_yes": "sí",
  "backup.status.archive_no": "encara no",
  "backup.status.not_primary":
    "Els ajustos de les còpies de seguretat només es poden canviar des del servidor principal.",
  "backup.status.stored_off": "Desactivades. Es conserva la destinació desada.",
  "backup.status.load_failed":
    "Les còpies estan desactivades perquè no es poden fer servir els ajustos desats.",
  "backup.reload_failed_after_save":
    "S’han desat els ajustos nous, però el servidor no els ha pogut carregar.",
  "backup.reload_failed_retry":
    "El servidor ho torna a provar el pròxim cop que s’iniciï i cada cop que s’activin, es canviïn o es desactivin les còpies programades.",
  "backup.destination.local": "En aquest servidor",
  "backup.destination.off_box": "Fora del servidor",
  "backup.destination.stored": "S’hi ha desat una còpia amb la clau actual",
  "backup.destination.failed": "L’última còpia en aquesta destinació ha fallat",
  "backup.destination.unreadable": "No s’ha pogut comprovar aquesta destinació",
  "backup.destination.prune_failed":
    "No s’han pogut esborrar les còpies antigues d’aquesta destinació",
  "backup.destination.title": "On desar les còpies de seguretat",
  "backup.destination.label": "Carpeta de còpies de seguretat",
  "backup.destination.folder_help":
    "Escriu una ruta completa. Si falla el disc d’aquest servidor, es perdran les còpies que hi hagis desat.",
  "backup.destination.bucket": "Emmagatzematge fora del servidor",
  "backup.destination.bucket_none": "Cap",
  "backup.destination.nothing_chosen": "Tria una destinació per a les còpies de seguretat.",
  "backup.destination.choice_local": "Una carpeta d’aquest servidor",
  "backup.destination.remove_cloud": "Treu Waitron Cloud",
  "backup.destination.choice_cloud": "Waitron Cloud",
  "backup.destination.choice_custom": "Emmagatzematge compatible amb S3",
  "backup.destination.prefix_hint":
    "Després de restaurar, tria una altra carpeta per conservar les còpies antigues.",
  "backup.destination.secret_keep": "Deixa el camp buit per conservar la clau desada.",
  "backup.destination.secret_needed":
    "L’emmagatzematge o la clau d’accés han canviat. Escriu la clau d’accés secreta.",
  "backup.destination.secret_characters":
    "Fes servir només lletres sense accent, xifres, espais i símbols bàsics del teclat, sense cap espai al principi ni al final. No es pot fer servir la cometa simple (').",
  "backup.destination.stream_location": "Les còpies es desaran a",
  "backup.destination.folder_required": "Escriu la carpeta on vols desar les còpies.",
  "backup.destination.folder_scratch_refused":
    "Aquesta carpeta és dins de {folder}, que el servidor buida en arrencar.",
  "backup.destination.folder_unreadable": "El servidor no ha pogut llegir aquesta carpeta.",
  "backup.destination.folder_relative":
    "Aquesta carpeta no és una ruta completa que comenci per /.",
  "backup.destination.folder_refused":
    "La ruta de la carpeta no pot contenir tabuladors, salts de línia ni altres caràcters de control.",
  "backup.archive_test.timed_out": "L’emmagatzematge ha trigat massa a respondre.",
  "backup.archive_test.read_mismatch":
    "El fitxer de prova que s’ha llegit no és el que s’ha escrit.",
  "backup.archive_test.not_listed":
    "S’ha escrit el fitxer de prova, però l’emmagatzematge no l’ha inclòs a la llista.",
  "backup.front.copy_on_spare": "Còpia al servidor de reserva",
  "backup.front.not_configured": "Sense configurar",
  "backup.front.not_yet": "Encara no",
  "backup.front.off": "Desactivada",
  "backup.front.failed": "Ha fallat",
  "backup.front.overdue": "Amb retard",
  "backup.front.stopped": "Aturada",
  "backup.front.paused": "En pausa",
  "backup.front.behind": "Amb retard",
  "backup.front.unchecked": "Sense comprovar",
  "backup.front.not_connected": "Sense connexió",
  "backup.front.change_destination": "Canvia la destinació",
  "backup.front.change_location": "Canvia la ubicació",
  "backup.front.running": "S’està fent la còpia…",
  "backup.front.started": "Inici: {time}",
  "backup.front.print": "Imprimeix",
  "backup.front.pack_made": "Fet el {date}",
  "backup.front.pack_not_made": "Encara no n’hi ha",
  "backup.front.pack_out_of_date": "No està al dia",
  "backup.front.pack_keep":
    "Les còpies més antigues només s’obren amb els paquets anteriors al {date}.",
  "backup.front.more": "Més",
  "backup.fault.up_to_date.first": "Còpies al dia",
  "backup.fault.only_on_box.first": "Còpies només en aquest servidor",
  "backup.fault.none_yet.first": "Encara no hi ha còpies",
  "backup.fault.off.first": "Còpies desactivades",
  "backup.fault.not_main_box.first": "Les còpies les fa el servidor principal",
  "backup.fault.failed.first": "Ha fallat l’última còpia de seguretat {place}",
  "backup.fault.overdue.first": "Les còpies de seguretat {place} van amb retard",
  "backup.fault.not_checked.first": "No s’han pogut comprovar les còpies de seguretat {place}",
  "backup.fault.none_yet_place.first": "Encara no hi ha còpies de seguretat {place}",
  "backup.fault.cloud_disconnected.first": "Aquest servidor ja no està connectat a Waitron Cloud",
  "backup.fault.settings_unusable.first":
    "Les còpies programades estan desactivades perquè no s’han pogut fer servir els ajustos desats",
  "backup.fault.timed_out.reason": "L’emmagatzematge no ha respost a temps.",
  "backup.fault.key_refused.reason": "L’emmagatzematge ha rebutjat la clau d’accés.",
  "backup.fault.disk_low.first": "Còpia no feta",
  "backup.fault.disk_low.reason": "Calen {needed} lliures i el disc en té {available}.",
  "backup.fault.run_stopped.first":
    "L’última còpia de seguretat es va aturar abans d’arribar a cap destinació",
  "backup.fault.run_stopped.reason": "No s’ha desat cap còpia nova. {cause}",
  "backup.fault.stream_starting.first": "La còpia contínua s’està iniciant",
  "backup.fault.stream_starting_spare.first": "La còpia al servidor de reserva s’està iniciant",
  "backup.fault.stream_stopped.first": "La còpia contínua està aturada",
  "backup.fault.stream_stopped.reason": "Els canvis nous no hi arriben.{cause}",
  "backup.fault.stream_stopped_spare.first": "La còpia al servidor de reserva no funciona",
  "backup.fault.stream_stopped_spare.reason": "Els canvis nous no hi arriben.{cause}",
  "backup.fault.stream_new_key.first": "La còpia contínua necessita una clau nova de les còpies",
  "backup.fault.stream_refused.first": "S’ha rebutjat la còpia contínua",
  "backup.fault.stream_refused.reason":
    "Un altre servidor pot estar desant la còpia d’aquest local a la mateixa ubicació de la còpia de seguretat.",
  "backup.fault.stream_refused_spare.first": "S’ha rebutjat la còpia al servidor de reserva",
  "backup.fault.stream_settings.first": "La còpia contínua no s’ha iniciat",
  "backup.fault.stream_settings.reason":
    "No s’han pogut fer servir els seus ajustos amb seguretat.",
  "backup.fault.stream_settings_folder.reason":
    "La carpeta de la ubicació de la còpia de seguretat conté una còpia que Waitron no pot fer servir.",
  "backup.fault.stream_settings_spare.first": "La còpia al servidor de reserva no s’ha iniciat",
  "backup.fault.stream_settings_spare.reason":
    "No s’ha pogut fer servir amb seguretat la configuració d’aquest servidor. És una fallada de Waitron o de la instal·lació d’aquest servidor. Reiniciar-lo no ho resol.",
  "backup.fault.location_refused.first":
    "La ubicació de la còpia de seguretat rebutja aquest servidor",
  "backup.fault.location_refused.reason":
    "Pot ser que la clau d’accés ja no funcioni o que la ubicació ja no admeti la comprovació amb què Waitron evita que dos servidors sobreescriguin la còpia de l’altre.",
  "backup.fault.location_refused_spare.first":
    "El servidor de reserva no rep les dades del restaurant",
  "backup.fault.location_refused_spare.reason":
    "Aquest servidor no hi pot contactar o el servidor de reserva el rebutja.",
  "backup.fault.stream_paused.first": "La còpia contínua està en pausa",
  "backup.fault.stream_paused.reason":
    "Ha passat tant de temps sense poder accedir a la ubicació de la còpia de seguretat que el servidor ha deixat de copiar per protegir el disc.",
  "backup.fault.stream_paused_spare.first": "La còpia al servidor de reserva està en pausa",
  "backup.fault.stream_paused_spare.reason":
    "Ha passat tant de temps sense que aquest servidor hi pogués contactar que ha deixat de copiar per protegir el disc.",
  "backup.fault.stream_behind.first": "La còpia contínua porta {minutes} minuts de retard",
  "backup.fault.stream_behind.reason": "Encara no inclou les vendes més recents.",
  "backup.fault.stream_behind_spare.first":
    "La còpia al servidor de reserva porta {seconds} segons de retard",
  "backup.fault.older_key.first":
    "Les còpies del servidor encara fan servir la clau de les còpies anterior a l’últim canvi",
  "backup.fault.no_master_key.first": "No hi ha clau mestra",
  "backup.fault.pack_none.first": "Falta el paquet de recuperació",
  "backup.fault.pack_old.first": "El paquet de recuperació no està al dia",
  "backup.fault.pack_copies.reason": "No diu on són ara les teves còpies.",
  "backup.fault.pack_cloud.reason": "No té el codi QR de Waitron Cloud.",
  "backup.fault.pack_unreadable.reason": "El servidor no pot llegir on són ara les teves còpies.",
  "backup.fault.sealed_state.first":
    "El servidor no ha pogut actualitzar la còpia xifrada de les seves claus i ajustos que desa amb les teves dades",
  "backup.fault.old_copies_kept.first":
    "No s’esborren les còpies antigues de la ubicació de la còpia de seguretat",
  "backup.fault.old_copies_kept_spare.first":
    "No s’esborren les còpies antigues del servidor de reserva",
  "backup.fault.first_start_failed.first":
    "Aquest servidor no s’ha pogut acabar de configurar després de la restauració",
  "backup.schedule.title": "Quan fer còpies de seguretat",
  "backup.schedule.days": "Dies",
  "backup.schedule.days_daily": "Cada dia",
  "backup.schedule.use_daily": "Fes una còpia cada dia",
  "backup.schedule.days_pick": "Tria els dies",
  "backup.schedule.time": "Hora",
  "backup.schedule.time_auto":
    "Deixa que ho decideixi el servidor (després del tancament i dels informes del dia)",
  "backup.schedule.time_fixed": "A una hora fixa",
  "backup.schedule.at": "Hora del dia",
  "backup.schedule.at_required": "Escriu una hora del dia.",
  "backup.retention.count": "Desa com a màxim (còpies)",
  "backup.retention.days": "Esborra les còpies de més de (dies)",
  "backup.retention_invalid": "Escriu un nombre enter d’1 o més.",
  "backup.apply": "Activa les còpies",
  "backup.edit.button": "Canvia la destinació o la programació",
  "backup.edit.title": "Canvia els ajustos de les còpies",
  "backup.edit.save": "Desa els canvis",
  "backup.edit.cancel": "Cancel·la",
  "backup.turn_off.button": "Desactiva les còpies programades",
  "backup.turn_off.confirm": "Vols desactivar les còpies programades?",
  "backup.turn_off.explain":
    "Les còpies programades s’aturen. Es conserven la destinació desada i la clau de xifratge de les còpies, i no s’esborra res del que ja s’havia desat.",
  "backup.turn_off.cancel": "Cancel·la",
  "backup.weekday.mon": "dl.",
  "backup.weekday.tue": "dt.",
  "backup.weekday.wed": "dc.",
  "backup.weekday.thu": "dj.",
  "backup.weekday.fri": "dv.",
  "backup.weekday.sat": "ds.",
  "backup.weekday.sun": "dg.",
  "stream.settings_load_error":
    "No s’ha pogut carregar la configuració de la ubicació de la còpia de seguretat.",
  "stream.explanation":
    "En qüestió de segons, el servidor envia cada canvi a la teva ubicació de la còpia de seguretat, un emmagatzematge teu compatible amb S3. Si perds el servidor, pots fer servir aquesta còpia i el paquet de recuperació per reconstruir-ne un de nou.",
  "stream.not_primary":
    "Només el servidor principal envia la còpia a la teva ubicació de la còpia de seguretat.",
  "stream.settings_incomplete":
    "Els ajustos desats de la ubicació de la còpia de seguretat són incomplets.",
  "stream.status.state": "Còpia contínua",
  "stream.state.opening": "S’està iniciant",
  "stream.state.streaming": "Activada",
  "stream.state.paused": "En pausa. No es pot accedir a la ubicació de la còpia de seguretat.",
  "stream.state.not_running": "No està en marxa",
  "stream.status.lag": "Canvis que encara no són a la ubicació de la còpia de seguretat",
  "stream.status.lag_none": "Cap",
  "stream.status.lag_under_minute": "Menys d’un minut d’espera",
  "stream.status.lag_minutes": "{minutes} min d’espera",
  "stream.status.last": "Última còpia confirmada",
  "stream.status.never": "Encara cap",
  "stream.status.bucket_check": "Comprovació de la ubicació de la còpia de seguretat",
  "stream.form.endpoint": "Adreça (deixa-la en blanc per a Amazon S3)",
  "stream.form.region": "Regió",
  "stream.form.bucket": "Nom del contenidor",
  "stream.form.prefix": "Carpeta (opcional)",
  "stream.form.access_key_id": "Identificador de la clau d’accés",
  "stream.form.secret_access_key": "Clau d’accés secreta",
  "stream.form.region_required": "Escriu la regió.",
  "stream.form.bucket_required": "Omple el camp «Nom del contenidor».",
  "stream.form.access_key_id_required": "Escriu l’identificador de la clau d’accés.",
  "stream.form.secret_access_key_required": "Escriu la clau d’accés secreta.",
  "stream.form.show_secret": "Mostra la clau d’accés secreta",
  "stream.form.hide_secret": "Amaga la clau d’accés secreta",
  "stream.form.endpoint_invalid":
    "Escriu l’adreça completa, començant per https:// o http://, sense nom d’usuari, contrasenya, ? ni #.",
  "stream.form.test": "Prova",
  "stream.form.save": "Desa i activa",
  "stream.form.encryption_setting":
    "En desar, es pot activar l’ús de claus de xifratge proporcionades pel client als ajustos de la ubicació de la còpia de seguretat. Aquest canvi es manté si falla una comprovació posterior.",
  "stream.form.cancel": "Cancel·la",
  "stream.form.test_passed":
    "La ubicació de la còpia de seguretat ha superat les comprovacions d’accés, escriptura segura i xifratge.",
  "stream.field.bucket_characters":
    "Fes servir només lletres minúscules, xifres, punts i guionets.",
  "stream.field.prefix_folders":
    "No es poden fer servir dues barres seguides ni una carpeta que es digui «.» o «..».",
  "stream.field.key_characters":
    "Fes servir només lletres sense accent, xifres, espais i símbols bàsics del teclat. No es pot fer servir la cometa simple (').",
  "stream.field.check": "Comprova aquest valor.",
  "stream.error.recovery_key_too_short":
    "La clau de les còpies d’aquest servidor és massa curta i la còpia contínua no la pot fer servir.",
  "stream.change": "Canvia la ubicació de la còpia de seguretat",
  "stream.turn_off": "Desactiva",
  "stream.restart": "Torna a iniciar la còpia",
  "stream.turn_off_confirm": "Vols desactivar aquesta còpia?",
  "stream.probe.encryption_blocked":
    "Els seus ajustos bloquegen les claus de xifratge proporcionades pel client.",
  "stream.probe.encryption_unavailable":
    "La ubicació de la còpia de seguretat ha rebutjat la comprovació del xifratge.",
  "stream.probe.encryption_ignored":
    "Aquest proveïdor permet llegir un fitxer sense la seva clau de xifratge.",
  "stream.probe.access_denied":
    "La ubicació de la còpia de seguretat ha rebutjat aquesta clau d’accés.",
  "stream.probe.conditional_write_unsupported":
    "Aquest emmagatzematge no admet la comprovació d’escriptura segura que necessita Waitron.",
  "stream.probe.write_failed":
    "No s’ha pogut escriure un fitxer de prova a la ubicació de la còpia de seguretat.",
  "stream.probe.read_mismatch":
    "El fitxer de prova que s’ha llegit a la ubicació de la còpia de seguretat no és el que s’hi ha escrit.",
  "stream.probe.list_failed":
    "No s’ha pogut obtenir la llista del contingut de la ubicació de la còpia de seguretat. La clau necessita permís per obtenir aquesta llista.",
  "stream.probe.create_only_ignored":
    "La ubicació de la còpia de seguretat ha substituït un fitxer que hauria d’haver deixat intacte. Per això, no pot impedir que dos servidors hi escriguin alhora.",
  "stream.probe.fresh_version_refused":
    "La ubicació de la còpia de seguretat ha rebutjat una escriptura segura que hauria d’haver acceptat.",
  "stream.probe.if_match_ignored":
    "La ubicació de la còpia de seguretat ha permès sobreescriure un fitxer que havia canviat. Per això, no pot impedir que dos servidors hi escriguin alhora.",
  "stream.probe.delete_failed":
    "No s’ha pogut esborrar el fitxer de prova de la ubicació de la còpia de seguretat.",
  "stream.probe.batch_delete_refused":
    "No s’ha pogut esborrar el fitxer de prova com ho fa la neteja diària amb les còpies antigues, que n’esborra diverses en una mateixa sol·licitud.",
  "recovery_pack.title": "Paquet de recuperació",
  "recovery_pack.intro": "Guarda el paquet de recuperació en un lloc segur, lluny del servidor.",
  "recovery_pack.none": "Encara no s’ha fet cap paquet de recuperació.",
  "recovery_pack.up_to_date":
    "El paquet de recuperació {number}, fet el {date} per {name}, està al dia.",
  "recovery_pack.up_to_date_unnamed":
    "El paquet de recuperació {number}, fet el {date}, està al dia.",
  "recovery_pack.keep":
    "Guarda el paquet amb la clau mestra {name} i tots els paquets anteriors mentre conservis alguna còpia de seguretat que pugui necessitar alguna d’aquestes claus.",
  "recovery_pack.out_of_date_cloud":
    "El paquet de recuperació {number}, fet el {date}, no està al dia: no té el codi QR de Waitron Cloud.",
  "recovery_pack.out_of_date_copies":
    "El paquet de recuperació {number}, fet el {date}, no està al dia: no diu on són ara les teves còpies.",
  "recovery_pack.out_of_date_cloud_copies":
    "El paquet de recuperació {number}, fet el {date}, no està al dia: no té el codi QR de Waitron Cloud ni diu on són ara les teves còpies.",
  "recovery_pack.copies_unreadable":
    "Paquet de recuperació {number}, fet el {date}: el servidor no pot llegir on són ara les teves còpies.",
  "recovery_pack.make_new": "Imprimeix el paquet de recuperació.",
  "recovery_pack.make_new_master_key": "Crea una clau mestra nova.",
  "recovery_pack.older_key":
    "Les còpies del servidor encara fan servir la clau de les còpies anterior a l’últim canvi, perquè el servidor no ha pogut carregar els ajustos nous.",
  "recovery_pack.row.last": "Últim paquet",
  "recovery_pack.row.backup_key": "Clau de les còpies",
  "recovery_pack.last_none": "Encara cap",
  "recovery_pack.last_value": "Paquet {number}, fet el {date} per {name}",
  "recovery_pack.last_value_unnamed": "Paquet {number}, fet el {date}",
  "recovery_pack.backup_key_changed":
    "Número {number}, canviada el {date} · empremta {fingerprint}",
  "recovery_pack.backup_key_unchanged": "Número {number} · empremta {fingerprint}",
  "recovery_pack.backup_key_none": "Encara cap",
  "recovery_pack.backup_key_old_master_key":
    "Les còpies encara fan servir una clau de còpia generada amb la clau mestra anterior.",
  "recovery_pack.change_backup_key": "Canvia la clau de les còpies",
  "recovery_pack.make": "Imprimeix el paquet de recuperació",
  "recovery_pack.ready":
    "El paquet de recuperació {number}, fet el {date}, està a punt. Imprimeix-lo dues vegades i guarda cada un sota clau en un lloc diferent, lluny del servidor.",
  "recovery_pack.download": "Descarrega el PDF",
  "recovery_pack.print": "Obre per imprimir",
  "recovery_pack.load_failed": "No s’ha pogut carregar el paquet de recuperació.",
  "recovery_pack.row.master_key": "Clau mestra",
  "recovery_pack.master_key_in": "{name}, al paquet {number}",
  "recovery_pack.master_key_none": "Encara cap",
  "recovery_pack.make_master_key": "Crea una clau mestra nova",
} satisfies Partial<Record<StringKey, string>>;

export const valencianBackups = {
  "backup.download.leave":
    "El fitxer es descarregarà automàticament quan estiga a punt si el tauler continua obert.",
  "backup.download.refused.no_room":
    "El servidor no té prou espai lliure per a preparar el fitxer de la còpia.",
  "backup.download.refused.no_room_figures":
    "El servidor no té prou espai lliure per a preparar el fitxer de la còpia: necessita {needed} i en té {free} lliures.",
  "backup.download.refused.box_restarted":
    "El servidor s’ha reiniciat abans que el fitxer de la còpia de seguretat estiguera a punt.",
  "backup.status.not_primary":
    "Els ajustos de les còpies de seguretat només es poden canviar des del servidor principal.",
  "backup.status.stored_off": "Desactivades. Es conserva la destinació guardada.",
  "backup.status.load_failed":
    "Les còpies estan desactivades perquè no es poden fer servir els ajustos guardats.",
  "backup.reload_failed_after_save":
    "S’han guardat els ajustos nous, però el servidor no els ha pogut carregar.",
  "backup.reload_failed_retry":
    "El servidor ho torna a provar la pròxima vegada que s’inicie i cada vegada que s’activen, es canvien o es desactiven les còpies programades.",
  "backup.destination.local": "En este servidor",
  "backup.destination.stored": "S’ha guardat una còpia amb la clau actual",
  "backup.destination.failed": "L’última còpia en esta destinació ha fallat",
  "backup.destination.unreadable": "No s’ha pogut comprovar esta destinació",
  "backup.destination.prune_failed":
    "No s’han pogut esborrar les còpies antigues d’esta destinació",
  "backup.destination.title": "On guardar les còpies de seguretat",
  "backup.destination.folder_help":
    "Escriu una ruta completa. Si falla el disc d’este servidor, es perdran les còpies que hages guardat allí.",
  "backup.destination.choice_local": "Una carpeta d’este servidor",
  "backup.destination.remove_cloud": "Trau Waitron Cloud",
  "backup.destination.prefix_hint":
    "Després de restaurar, tria una altra carpeta per a conservar les còpies antigues.",
  "backup.destination.secret_keep": "Deixa el camp buit per a conservar la clau guardada.",
  "backup.destination.stream_location": "Les còpies es guardaran en",
  "backup.destination.folder_required": "Escriu la carpeta on vols guardar les còpies.",
  "backup.destination.folder_scratch_refused":
    "Esta carpeta està dins de {folder}, que el servidor buida en arrancar.",
  "backup.destination.folder_unreadable": "El servidor no ha pogut llegir esta carpeta.",
  "backup.destination.folder_relative": "Esta carpeta no és una ruta completa que comence per /.",
  "backup.destination.folder_refused":
    "La ruta de la carpeta no pot contindre tabuladors, salts de línia ni altres caràcters de control.",
  "backup.archive_test.timed_out": "L’emmagatzematge ha tardat massa a respondre.",
  "backup.front.stopped": "Parada",
  "backup.front.print": "Imprimix",
  "backup.fault.only_on_box.first": "Còpies només en este servidor",
  "backup.fault.cloud_disconnected.first": "Este servidor ja no està connectat a Waitron Cloud",
  "backup.fault.settings_unusable.first":
    "Les còpies programades estan desactivades perquè no s’han pogut fer servir els ajustos guardats",
  "backup.fault.run_stopped.first":
    "L’última còpia de seguretat es va parar abans d’arribar a cap destinació",
  "backup.fault.run_stopped.reason": "No s’ha guardat cap còpia nova. {cause}",
  "backup.fault.stream_stopped.first": "La còpia contínua està parada",
  "backup.fault.stream_refused.reason":
    "Un altre servidor pot estar guardant la còpia d’este local a la mateixa ubicació de la còpia de seguretat.",
  "backup.fault.stream_settings_spare.reason":
    "No s’ha pogut fer servir amb seguretat la configuració d’este servidor. És una fallada de Waitron o de la instal·lació d’este servidor. Reiniciar-lo no ho resol.",
  "backup.fault.location_refused.first":
    "La ubicació de la còpia de seguretat rebutja este servidor",
  "backup.fault.location_refused.reason":
    "Pot ser que la clau d’accés ja no funcione o que la ubicació ja no admeta la comprovació amb què Waitron evita que dos servidors sobreescriguen la còpia de l’altre.",
  "backup.fault.location_refused_spare.reason":
    "Este servidor no hi pot contactar o el servidor de reserva el rebutja.",
  "backup.fault.stream_paused_spare.reason":
    "Ha passat tant de temps sense que este servidor hi poguera contactar que ha deixat de copiar per protegir el disc.",
  "backup.fault.pack_copies.reason": "No diu on estan ara les teues còpies.",
  "backup.fault.pack_unreadable.reason": "El servidor no pot llegir on estan ara les teues còpies.",
  "backup.fault.sealed_state.first":
    "El servidor no ha pogut actualitzar la còpia xifrada de les seues claus i ajustos que guarda amb les teues dades",
  "backup.fault.first_start_failed.first":
    "Este servidor no s’ha pogut acabar de configurar després de la restauració",
  "backup.schedule.time_auto":
    "Deixa que ho decidisca el servidor (després del tancament i dels informes del dia)",
  "backup.retention.count": "Guarda com a màxim (còpies)",
  "backup.edit.save": "Guarda els canvis",
  "backup.turn_off.explain":
    "Les còpies programades es paren. Es conserven la destinació guardada i la clau de xifratge de les còpies, i no s’esborra res del que ja s’havia guardat.",
  "stream.explanation":
    "En qüestió de segons, el servidor envia cada canvi a la teua ubicació de la còpia de seguretat, un emmagatzematge teu compatible amb S3. Si perds el servidor, pots fer servir esta còpia i el paquet de recuperació per a reconstruir-ne un de nou.",
  "stream.not_primary":
    "Només el servidor principal envia la còpia a la teua ubicació de la còpia de seguretat.",
  "stream.settings_incomplete":
    "Els ajustos guardats de la ubicació de la còpia de seguretat són incomplets.",
  "stream.status.lag": "Canvis que encara no estan en la ubicació de la còpia de seguretat",
  "stream.form.bucket_required": "Ompli el camp «Nom del contenidor».",
  "stream.form.save": "Guarda i activa",
  "stream.form.encryption_setting":
    "En guardar, es pot activar l’ús de claus de xifratge proporcionades pel client en els ajustos de la ubicació de la còpia de seguretat. Este canvi es manté si falla una comprovació posterior.",
  "stream.form.test_passed":
    "La ubicació de la còpia de seguretat ha superat les comprovacions d’accés, escriptura segura i xifratge.",
  "stream.field.prefix_folders":
    "No es poden fer servir dos barres seguides ni una carpeta que es diga «.» o «..».",
  "stream.field.check": "Comprova este valor.",
  "stream.error.recovery_key_too_short":
    "La clau de les còpies d’este servidor és massa curta i la còpia contínua no la pot fer servir.",
  "stream.turn_off_confirm": "Vols desactivar esta còpia?",
  "stream.probe.encryption_blocked":
    "Els seus ajustos bloquegen les claus de xifratge proporcionades pel client.",
  "stream.probe.encryption_unavailable":
    "La ubicació de la còpia de seguretat ha rebutjat la comprovació del xifratge.",
  "stream.probe.encryption_ignored":
    "Este proveïdor permet llegir un fitxer sense la seua clau de xifratge.",
  "stream.probe.access_denied":
    "La ubicació de la còpia de seguretat ha rebutjat esta clau d’accés.",
  "stream.probe.conditional_write_unsupported":
    "Este emmagatzematge no admet la comprovació d’escriptura segura que necessita Waitron.",
  "stream.probe.write_failed":
    "No s’ha pogut escriure un fitxer de prova en la ubicació de la còpia de seguretat.",
  "stream.probe.list_failed":
    "No s’ha pogut obtindre la llista del contingut de la ubicació de la còpia de seguretat. La clau necessita permís per a obtindre esta llista.",
  "stream.probe.create_only_ignored":
    "La ubicació de la còpia de seguretat ha substituït un fitxer que hauria d’haver deixat intacte. Per això, no pot impedir que dos servidors hi escriguen alhora.",
  "stream.probe.if_match_ignored":
    "La ubicació de la còpia de seguretat ha permés sobreescriure un fitxer que havia canviat. Per això, no pot impedir que dos servidors hi escriguen alhora.",
  "stream.probe.batch_delete_refused":
    "No s’ha pogut esborrar el fitxer de prova com ho fa la neteja diària amb les còpies antigues, que n’esborra diverses en una mateixa sol·licitud.",
  "recovery_pack.keep":
    "Guarda el paquet amb la clau mestra {name} i tots els paquets anteriors mentres conserves alguna còpia de seguretat que puga necessitar alguna d’estes claus.",
  "recovery_pack.out_of_date_copies":
    "El paquet de recuperació {number}, fet el {date}, no està al dia: no diu on estan ara les teues còpies.",
  "recovery_pack.out_of_date_cloud_copies":
    "El paquet de recuperació {number}, fet el {date}, no està al dia: no té el codi QR de Waitron Cloud ni diu on estan ara les teues còpies.",
  "recovery_pack.copies_unreadable":
    "Paquet de recuperació {number}, fet el {date}: el servidor no pot llegir on estan ara les teues còpies.",
  "recovery_pack.make_new": "Imprimix el paquet de recuperació.",
  "recovery_pack.make": "Imprimix el paquet de recuperació",
  "recovery_pack.ready":
    "El paquet de recuperació {number}, fet el {date}, està a punt. Imprimix-lo dos vegades i guarda cada un tancat amb clau en un lloc diferent, lluny del servidor.",
  "recovery_pack.print": "Obri per a imprimir",
  "recovery_pack.master_key_in": "{name}, en el paquet {number}",
} satisfies Partial<Record<StringKey, string>>;
