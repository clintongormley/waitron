import type { StringKey } from "../strings.js";

export const catalanBackups = {
  "backup.title": "Còpies de seguretat",
  "backup.guide": "Guia de còpies de seguretat",
  "backup.configuration.title": "Exportació de la configuració",
  "backup.configuration.explanation":
    "Descarrega una còpia xifrada de les cartes, els plànols, els perfils del personal i els ajustos per configurar un local nou. Les vendes, els registres de facturació i les credencials no es copien.",
  "backup.configuration.passphrase": "Contrasenya d’exportació (obligatòria)",
  "backup.configuration.confirm": "Confirma la contrasenya d’exportació (obligatòria)",
  "backup.configuration.download": "Descarrega la configuració",
  "backup.configuration.passphrase_error": "Fes servir almenys 12 caràcters.",
  "backup.configuration.match_error": "Les contrasenyes han de coincidir.",
  "backup.configuration.request_error": "No s’ha pogut crear l’exportació de la configuració.",
  "backup.status.state": "Còpies de seguretat",
  "backup.run_now": "Fes una còpia ara",
  "backup.status.manual_running": "Còpia manual en curs (inici: {time})",
  "backup.status.scheduled_running": "Còpia programada en curs (inici: {time})",
  "backup.status.stopped_space_low":
    "L’última còpia s’ha aturat perquè queda poc espai al disc del servidor. Allibera espai a Estat del servidor i torna-ho a provar.",
  "backup.status.stopped_settings_changed":
    "Els ajustos de les còpies de seguretat han canviat mentre es feia la còpia. Revisa l’última còpia de cada destinació abans de tornar-ho a provar.",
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
    "Aquest servidor no és el principal del local. Canvia els ajustos de les còpies de seguretat des del servidor principal.",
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
  "backup.destination.bucket_help":
    "Guarda una còpia fora del servidor. Omple «Nom del contenidor», «Regió», «Identificador de la clau d’accés» i «Clau d’accés secreta» amb les dades del teu proveïdor S3. Si cal, afegeix-hi una adreça d’emmagatzematge o una carpeta.",
  "backup.destination.cloud_help": "Fa servir la connexió d’aquest servidor amb Waitron Cloud.",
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
    "Aquesta carpeta és dins de {folder}, que el servidor buida en arrencar. Tria una carpeta de còpies que en quedi fora.",
  "backup.destination.folder_unreadable":
    "El servidor no ha pogut llegir aquesta carpeta. Tria una carpeta a la qual pugui accedir.",
  "backup.destination.folder_relative":
    "Aquesta carpeta no és una ruta completa. Escriu la ruta completa, començant per /.",
  "backup.destination.folder_refused":
    "El servidor no pot fer servir aquesta carpeta. Treu-ne els tabuladors, els salts de línia i els altres caràcters de control.",
  "backup.archive_test.timed_out": "L’emmagatzematge ha trigat massa a respondre.",
  "backup.archive_test.read_mismatch":
    "El fitxer de prova que s’ha llegit no és el que s’ha escrit.",
  "backup.archive_test.not_listed":
    "S’ha escrit el fitxer de prova, però l’emmagatzematge no l’ha inclòs a la llista.",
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
  "stream.title": "Còpia contínua a la teva ubicació de la còpia de seguretat",
  "stream.explanation":
    "En qüestió de segons, el servidor envia cada canvi a la teva ubicació de la còpia de seguretat, un emmagatzematge teu compatible amb S3. Si perds el servidor, pots fer servir aquesta còpia i el paquet de recuperació per reconstruir-ne un de nou.",
  "stream.not_primary":
    "Només el servidor principal envia la còpia a la teva ubicació de la còpia de seguretat.",
  "stream.demo":
    "Un local en mode Demostració no ofereix la còpia a la teva ubicació de la còpia de seguretat.",
  "stream.settings_incomplete":
    "Els ajustos desats de la ubicació de la còpia de seguretat són incomplets. Fes servir «Canvia la ubicació de la còpia de seguretat» per tornar-los a introduir o desactiva la còpia.",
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
  "stream.form.endpoint": "Adreça d’emmagatzematge (deixa-la en blanc per a Amazon S3)",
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
    "La ubicació de la còpia de seguretat ha superat les comprovacions d’accés i d’escriptura segura. En desar es comprova també el xifratge.",
  "stream.field.bucket_characters":
    "Fes servir només lletres minúscules, xifres, punts i guionets.",
  "stream.field.prefix_folders":
    "No es poden fer servir dues barres seguides ni una carpeta que es digui «.» o «..».",
  "stream.field.key_characters":
    "Fes servir només lletres sense accent, xifres, espais i símbols bàsics del teclat. No es pot fer servir la cometa simple (').",
  "stream.field.check": "Comprova aquest valor.",
  "stream.error.recovery_key_too_short":
    "La clau de les còpies d’aquest servidor és massa curta i la còpia contínua no la pot fer servir. Fes servir «Canvia la clau de les còpies» a la targeta «Paquet de recuperació» de més amunt. La clau nova substitueix la curta. Si la targeta només ofereix «Crea una clau mestra nova», tria aquesta opció.",
  "stream.change": "Canvia la ubicació de la còpia de seguretat",
  "stream.turn_off": "Desactiva",
  "stream.restart": "Torna a iniciar la còpia",
  "stream.turn_off_confirm": "Vols desactivar aquesta còpia?",
  "stream.probe.encryption_unavailable":
    "La ubicació de la còpia de seguretat ha rebutjat la comprovació del xifratge. Permet l’ús de claus de xifratge proporcionades pel client als ajustos d’aquesta ubicació o fes servir una clau d’accés amb permís per canviar aquest ajust. Després, torna a desar.",
  "stream.probe.encryption_ignored":
    "Aquest proveïdor permet llegir un fitxer sense la seva clau de xifratge. Tria un proveïdor que admeti claus de xifratge proporcionades pel client i torna a desar.",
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
    "No s’ha pogut esborrar el fitxer de prova com ho fa la neteja diària amb les còpies antigues, que n’esborra diverses en una mateixa sol·licitud. Comprova que la clau tingui permís per esborrar fitxers o tria un altre proveïdor.",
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
    "Les còpies encara fan servir una clau de còpia generada amb la clau mestra anterior. Canvia la clau de les còpies.",
  "recovery_pack.change_backup_key": "Canvia la clau de les còpies",
  "recovery_pack.make": "Imprimeix el paquet de recuperació",
  "recovery_pack.ready":
    "El paquet de recuperació {number}, fet el {date}, està a punt. Imprimeix-lo o desa’l i guarda’l sota clau, lluny del servidor.",
  "recovery_pack.download": "Descarrega el PDF",
  "recovery_pack.print": "Obre per imprimir",
  "recovery_pack.load_failed":
    "No s’ha pogut llegir l’estat del paquet de recuperació. «Torna-ho a provar» el torna a llegir.",
  "recovery_pack.retry": "Torna-ho a provar",
  "recovery_pack.row.master_key": "Clau mestra",
  "recovery_pack.master_key_in": "{name}, al paquet {number}",
  "recovery_pack.master_key_none": "Encara cap",
  "recovery_pack.make_master_key": "Crea una clau mestra nova",
} satisfies Partial<Record<StringKey, string>>;

export const valencianBackups = {
  "backup.configuration.explanation":
    "Descarrega una còpia xifrada de les cartes, els plànols, els perfils del personal i els ajustos per a configurar un local nou. Les vendes, els registres de facturació i les credencials no es copien.",
  "backup.status.stopped_space_low":
    "L’última còpia s’ha parat perquè queda poc d’espai en el disc del servidor. Allibera espai en Estat del servidor i torna-ho a provar.",
  "backup.status.not_primary":
    "Este servidor no és el principal del local. Canvia els ajustos de les còpies de seguretat des del servidor principal.",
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
  "backup.destination.bucket_help":
    "Guarda una còpia fora del servidor. Ompli «Nom del contenidor», «Regió», «Identificador de la clau d’accés» i «Clau d’accés secreta» amb les dades del teu proveïdor S3. Si cal, afig una adreça d’emmagatzematge o una carpeta.",
  "backup.destination.cloud_help": "Fa servir la connexió d’este servidor amb Waitron Cloud.",
  "backup.destination.choice_local": "Una carpeta d’este servidor",
  "backup.destination.remove_cloud": "Trau Waitron Cloud",
  "backup.destination.prefix_hint":
    "Després de restaurar, tria una altra carpeta per a conservar les còpies antigues.",
  "backup.destination.secret_keep": "Deixa el camp buit per a conservar la clau guardada.",
  "backup.destination.stream_location": "Les còpies es guardaran en",
  "backup.destination.folder_required": "Escriu la carpeta on vols guardar les còpies.",
  "backup.destination.folder_scratch_refused":
    "Esta carpeta està dins de {folder}, que el servidor buida en arrancar. Tria una carpeta de còpies que quede fora.",
  "backup.destination.folder_unreadable":
    "El servidor no ha pogut llegir esta carpeta. Tria una carpeta a la qual puga accedir.",
  "backup.destination.folder_relative":
    "Esta carpeta no és una ruta completa. Escriu la ruta completa, començant per /.",
  "backup.destination.folder_refused":
    "El servidor no pot fer servir esta carpeta. Trau-ne els tabuladors, els salts de línia i els altres caràcters de control.",
  "backup.archive_test.timed_out": "L’emmagatzematge ha tardat massa a respondre.",
  "backup.schedule.time_auto":
    "Deixa que ho decidisca el servidor (després del tancament i dels informes del dia)",
  "backup.retention.count": "Guarda com a màxim (còpies)",
  "backup.edit.save": "Guarda els canvis",
  "backup.turn_off.explain":
    "Les còpies programades es paren. Es conserven la destinació guardada i la clau de xifratge de les còpies, i no s’esborra res del que ja s’havia guardat.",
  "stream.title": "Còpia contínua a la teua ubicació de la còpia de seguretat",
  "stream.explanation":
    "En qüestió de segons, el servidor envia cada canvi a la teua ubicació de la còpia de seguretat, un emmagatzematge teu compatible amb S3. Si perds el servidor, pots fer servir esta còpia i el paquet de recuperació per a reconstruir-ne un de nou.",
  "stream.not_primary":
    "Només el servidor principal envia la còpia a la teua ubicació de la còpia de seguretat.",
  "stream.demo":
    "Un local en mode Demostració no oferix la còpia a la teua ubicació de la còpia de seguretat.",
  "stream.settings_incomplete":
    "Els ajustos guardats de la ubicació de la còpia de seguretat són incomplets. Fes servir «Canvia la ubicació de la còpia de seguretat» per a tornar-los a introduir o desactiva la còpia.",
  "stream.status.lag": "Canvis que encara no estan en la ubicació de la còpia de seguretat",
  "stream.form.bucket_required": "Ompli el camp «Nom del contenidor».",
  "stream.form.save": "Guarda i activa",
  "stream.form.encryption_setting":
    "En guardar, es pot activar l’ús de claus de xifratge proporcionades pel client en els ajustos de la ubicació de la còpia de seguretat. Este canvi es manté si falla una comprovació posterior.",
  "stream.form.test_passed":
    "La ubicació de la còpia de seguretat ha superat les comprovacions d’accés i d’escriptura segura. En guardar es comprova també el xifratge.",
  "stream.field.prefix_folders":
    "No es poden fer servir dos barres seguides ni una carpeta que es diga «.» o «..».",
  "stream.field.check": "Comprova este valor.",
  "stream.error.recovery_key_too_short":
    "La clau de les còpies d’este servidor és massa curta i la còpia contínua no la pot fer servir. Fes servir «Canvia la clau de les còpies» en la targeta «Paquet de recuperació» de més amunt. La clau nova substituïx la curta. Si la targeta només oferix «Crea una clau mestra nova», tria esta opció.",
  "stream.turn_off_confirm": "Vols desactivar esta còpia?",
  "stream.probe.encryption_unavailable":
    "La ubicació de la còpia de seguretat ha rebutjat la comprovació del xifratge. Permet l’ús de claus de xifratge proporcionades pel client en els ajustos d’esta ubicació o fes servir una clau d’accés amb permís per a canviar este ajust. Després, torna a guardar.",
  "stream.probe.encryption_ignored":
    "Este proveïdor permet llegir un fitxer sense la seua clau de xifratge. Tria un proveïdor que admeta claus de xifratge proporcionades pel client i torna a guardar.",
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
    "No s’ha pogut esborrar el fitxer de prova com ho fa la neteja diària amb les còpies antigues, que n’esborra diverses en una mateixa sol·licitud. Comprova que la clau tinga permís per a esborrar fitxers o tria un altre proveïdor.",
  "recovery_pack.keep":
    "Guarda el paquet amb la clau mestra {name} i tots els paquets anteriors mentres conserves alguna còpia de seguretat que puga necessitar alguna d’estes claus.",
  "recovery_pack.make_new": "Imprimix el paquet de recuperació.",
  "recovery_pack.make": "Imprimix el paquet de recuperació",
  "recovery_pack.ready":
    "El paquet de recuperació {number}, fet el {date}, està a punt. Imprimix-lo o guarda’l i conserva’l tancat amb clau, lluny del servidor.",
  "recovery_pack.print": "Obri per a imprimir",
  "recovery_pack.master_key_in": "{name}, en el paquet {number}",
} satisfies Partial<Record<StringKey, string>>;
