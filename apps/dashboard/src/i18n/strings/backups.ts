import type { StringKey } from "../strings.js";

export const catalanBackups = {
  "backup.title": "Còpies de seguretat",
  "backup.page.scheduled": "Còpia programada",
  "backup.page.keys": "Claus i comprovació",
  "backup.guide": "Guia de còpies de seguretat",
  "backup.status_load_error": "No s’ha pogut carregar l’estat de les còpies de seguretat.",
  "backup.configuration.title": "Exportació de la configuració",
  "backup.configuration.explanation": "Les vendes no s’inclouen.",
  "backup.configuration.no_pay":
    "L’exportació de la configuració no inclou els salaris perquè no tens permís per veure’ls.",
  "backup.configuration.passphrase": "Contrasenya d’exportació",
  "backup.configuration.confirm": "Confirma la contrasenya",
  "backup.configuration.download": "Descarrega la configuració",
  "backup.configuration.passphrase_error": "Fes servir almenys 12 caràcters.",
  "backup.configuration.match_error": "Les contrasenyes han de coincidir.",
  "backup.configuration.menu_changed":
    "No s’ha generat l’exportació de la configuració perquè {menu} té canvis pendents que encara no s’han publicat.",
  "backup.configuration.price_changed":
    "No s’ha generat l’exportació de la configuració perquè {dish} costa {draft} a l’esborrany de {menu}, però {live} a la carta publicada.",
  "backup.configuration.request_error":
    "No s’ha pogut generar l’exportació de la configuració. No s’ha canviat res en aquest servidor. Prem «Descarrega la configuració» per tornar-ho a provar.",
  "backup.configuration.too_large":
    "No es pot descarregar aquesta exportació de la configuració perquè el fitxer supera els 64 MB, el màxim que pot carregar un servidor.",
  "backup.run_now": "Fes una còpia ara",
  "backup.download.leave":
    "El fitxer es descarregarà automàticament quan estigui a punt si el tauler continua obert.",
  "backup.download.preparing": "Generant el fitxer de la còpia…",
  "backup.download.page.leave":
    "El fitxer de la còpia es descarregarà automàticament quan estigui a punt si el tauler continua obert.",
  "backup.download.notice_ready":
    "El fitxer de la còpia de seguretat està a punt, però encara no s’ha descarregat.",
  "backup.download.ready": "Aquest servidor conserva el fitxer de la còpia fins a les {time}.",
  "backup.download.delete": "Elimina el fitxer de la còpia",
  "backup.download.delete_question": "Vols eliminar el fitxer de la còpia?",
  "backup.download.page.unknown":
    "No s’ha pogut generar el fitxer de la còpia de seguretat. Les còpies que ja tens no es veuen afectades.",
  "backup.download.page.over_limit":
    "No es pot descarregar el fitxer de la còpia de seguretat perquè superaria els 4 GB, el màxim. Les còpies que ja tens no es veuen afectades.",
  "backup.download.page.no_room":
    "No s’ha pogut generar el fitxer de la còpia perquè aquest servidor no té prou espai lliure al disc. Allibera espai al disc d’aquest servidor.",
  "backup.download.page.no_room_figures":
    "El fitxer de la còpia necessita {needed} lliures al disc, però només n’hi ha {free}. Allibera espai al disc d’aquest servidor.",
  "backup.download.page.no_key":
    "No s’ha pogut generar el fitxer de la còpia perquè aquest servidor no té cap clau de les còpies que pugui fer servir. Configura les claus a «Claus i comprovació».",
  "backup.download.page.older_key":
    "No s’ha pogut generar el fitxer de la còpia perquè les còpies d’aquest servidor encara fan servir la clau anterior. Actualitza la clau de les còpies a «Claus i comprovació».",
  "backup.download.page.settings_changed":
    "No s’ha generat el fitxer de la còpia perquè s’han canviat els ajustos o les claus de les còpies.",
  "backup.download.page.box_restarted":
    "No s’ha generat el fitxer de la còpia perquè aquest servidor s’ha reiniciat.",
  "backup.download.page.retry": "Prem «{button}».",
  "backup.download.page.go": "Prem «{button}» per tornar-ho a provar.",
  "backup.status.not_primary":
    "Els ajustos de les còpies de seguretat només es poden canviar des del servidor principal.",
  "backup.reload_failed_after_save":
    "S’han desat els canvis, però aquest servidor no els ha pogut carregar. Pot ser que les còpies programades estiguin desactivades fins que es carreguin els ajustos nous.",
  "backup.reload_failed_retry":
    "Aquest servidor ho tornarà a provar quan es reiniciï o quan es tornin a desar els ajustos de les còpies programades.",
  "backup.destination.local": "En aquest servidor",
  "backup.destination.prune_failed":
    "No s’han pogut esborrar les còpies antigues d’aquesta destinació",
  "backup.destination.title": "On",
  "backup.destination.label": "Carpeta de còpies de seguretat",
  "backup.destination.bucket": "Emmagatzematge fora del servidor",
  "backup.destination.bucket_none": "Cap",
  "backup.destination.choice_local": "Una carpeta d’aquest servidor",
  "backup.destination.remove_cloud": "Treu Waitron Cloud",
  "backup.destination.stop_cloud_copy":
    "En desar aquests ajustos, també s’atura la còpia en directe a Waitron Cloud.",
  "backup.front.next_backup": "Pròxima còpia",
  "backup.destination.weekly": "setmanal",
  "backup.destination.choice_cloud": "Waitron Cloud",
  "backup.destination.choice_custom": "Emmagatzematge compatible amb S3",
  "backup.destination.secret_keep":
    "Deixa el camp buit per conservar la clau d’accés secreta desada.",
  "backup.destination.secret_refused":
    "La clau d’accés secreta desada és d’un altre emmagatzematge o d’un altre ID de clau d’accés, i per això no s’han desat aquests ajustos. Introdueix la clau d’accés secreta.",
  "backup.destination.secret_characters":
    "Fes servir només lletres sense accent, xifres, espais i símbols bàsics del teclat, sense cap espai al principi ni al final. No es pot fer servir la cometa simple (').",
  "backup.destination.folder_scratch_refused":
    "Aquesta carpeta és dins de {folder}, que es buida cada vegada que s’engega aquest servidor, i per això s’esborrarien les còpies desades allà. Tria una altra carpeta.",
  "backup.destination.folder_unreadable":
    "Aquest servidor no ha pogut llegir aquesta carpeta i per això no s’han desat aquests ajustos. Comprova la ruta i el disc.",
  "backup.destination.folder_relative":
    "Introdueix la ruta completa de la carpeta, començant per /.",
  "backup.destination.folder_refused":
    "La ruta de la carpeta no pot contenir tabuladors, salts de línia ni altres caràcters de control.",
  "backup.archive_test.timed_out":
    "La prova ha esgotat el temps després de 30 segons. Comprova que tant aquest servidor com l’emmagatzematge estiguin en línia i es puguin comunicar, i torna a desar els ajustos.",
  "backup.archive_test.read_mismatch":
    "S’ha desat el fitxer de prova, però l’emmagatzematge ha retornat un contingut diferent. Revisa els ajustos de l’emmagatzematge o configura’n un altre.",
  "backup.archive_test.not_listed":
    "S’ha desat el fitxer de prova, però l’emmagatzematge no l’ha inclòs a la llista de fitxers. Revisa els ajustos de l’emmagatzematge o configura’n un altre.",
  "backup.front.last_backup": "Última còpia",
  "backup.front.not_configured": "Sense configurar",
  "backup.front.not_yet": "Encara no",
  "backup.front.off": "Desactivada",
  "backup.front.failed": "Ha fallat",
  "backup.front.overdue": "Amb retard",
  "backup.front.unchecked": "Sense comprovar",
  "backup.front.not_connected": "Sense connexió",
  "backup.front.change_destination": "Canvia la destinació",
  "backup.front.change_location": "Canvia la ubicació",
  "backup.front.running": "S’està fent la còpia…",
  "backup.front.started": "Inici: {time}",
  "backup.front.print": "Imprimeix",
  "backup.front.pack_made": "Generat el {date}",
  "backup.front.pack_not_made": "Encara no s’ha generat",
  "backup.front.pack_out_of_date": "No està al dia",
  "backup.front.pack_keep":
    "Les còpies desades abans del {date} només s’obren amb un paquet de recuperació anterior a aquesta data.",
  "backup.front.more": "Més",
  "backup.fault.up_to_date.first": "Còpies al dia",
  "backup.fault.copy_up_to_date.first": "Còpia en directe al dia",
  "backup.fault.copy_up_to_date_spare.first": "Còpia al servidor de reserva al dia",
  "backup.fault.copy_not_configured.first": "Còpia en directe sense configurar",
  "backup.fault.copy_off.first": "Còpia en directe desactivada",
  "backup.fault.only_on_box.first": "Còpies només en aquest servidor",
  "backup.fault.none_yet.first": "Encara no hi ha còpies",
  "backup.fault.off.first": "Còpies desactivades",
  "backup.fault.scheduled_off.first": "Còpies programades desactivades",
  "backup.fault.not_main_box.first": "Les còpies es fan al servidor principal",
  "backup.fault.failed.first": "Ha fallat l’última còpia de seguretat {place}",
  "backup.fault.overdue.first": "Les còpies de seguretat {place} van amb retard",
  "backup.fault.not_checked.first": "No s’han pogut comprovar les còpies de seguretat {place}",
  "backup.fault.none_yet_place.first": "Encara no hi ha còpies de seguretat {place}",
  "backup.fault.cloud_not_reached.first": "Les còpies no arriben a Waitron Cloud",
  "backup.fault.cloud_disconnected.first": "Aquest servidor ja no està connectat a Waitron Cloud",
  "backup.fault.cloud_disconnected.reason":
    "Els canvis i les còpies noves d'aquest servidor no s'estan desant a Waitron Cloud, però pots continuar venent.",
  "backup.fault.cloud_reconnect.reason": "Prem «Torna a connectar» per reprendre'ls.",
  "backup.fault.cloud_demo.reason": "Tria una altra destinació amb «Canvia la destinació».",
  "backup.fault.cloud_elsewhere.reason":
    "Aquest local s'ha posat en marxa en un altre servidor i per això aquest no pot desar còpies a Waitron Cloud.",
  "backup.fault.cloud_elsewhere_action.reason":
    "Configura una altra ubicació o destinació per a aquest servidor.",
  "backup.fault.settings_unusable.first":
    "Les còpies programades estan desactivades perquè aquest servidor no ha pogut fer servir els ajustos desats",
  "backup.fault.settings_unusable.reason":
    "Les còpies que ja tens no es veuen afectades. Revisa els ajustos i prem «Activa les còpies» per reprendre les còpies programades.",
  "backup.fault.key_refused.reason":
    "L’emmagatzematge fora del servidor ha rebutjat la clau d’accés d’aquest servidor i no s’hi ha desat aquesta còpia. Les còpies que ja tens no es veuen afectades.",
  "backup.fault.key_retry.reason": "Prem «Fes una còpia ara» per provar els ajustos desats.",
  "backup.fault.key_change.reason": "Configura una clau d’accés nova amb «Canvia la destinació».",
  "backup.fault.timed_out_saving.reason":
    "S’ha esgotat el temps per desar aquesta còpia a l’emmagatzematge fora del servidor. Comprova que tant aquest servidor com l’emmagatzematge estiguin en línia i es puguin comunicar. Les còpies es reprendran automàticament a la pròxima hora programada.",
  "backup.fault.timed_out_saving_folder.reason":
    "S’ha esgotat el temps per desar aquesta còpia a la carpeta d’aquest servidor. Comprova el disc on és la carpeta. Les còpies es reprendran automàticament a la pròxima hora programada.",
  "backup.fault.timed_out_listing.reason":
    "S’ha esgotat el temps per llegir la llista de còpies que hi ha allà i aquest servidor no sap si estan al dia. Les còpies que ja tens no es veuen afectades. Comprova que tant aquest servidor com l’emmagatzematge estiguin en línia i torna a obrir aquesta pàgina.",
  "backup.fault.timed_out_deleting.reason":
    "S’ha esgotat el temps per esborrar les còpies antigues. La còpia nova s’ha desat. Aquest servidor esborrarà les antigues després de la pròxima còpia.",
  "backup.fault.timed_out_listing_folder.reason":
    "S’ha esgotat el temps per llegir la llista de còpies d’aquesta carpeta i el servidor no sap si estan al dia. Les còpies existents no es veuen afectades. Comprova que es pugui accedir a la carpeta i torna a obrir aquesta pàgina.",
  "backup.fault.disk_low.first":
    "L’última còpia de seguretat no s’ha desat perquè el disc d’aquest servidor és massa ple",
  "backup.fault.disk_low.reason":
    "A la còpia li calien {needed} lliures al disc, però només n’hi havia {available}. Allibera espai al disc d’aquest servidor. Les còpies es reprendran automàticament a la pròxima hora programada.",
  "backup.fault.run_stopped.first": "L’última còpia de seguretat ha fallat abans de desar-se",
  "backup.fault.run_stopped.reason":
    "Aquesta còpia no s’ha desat en cap destinació. Les còpies que ja tens no es veuen afectades. {cause}",
  "backup.fault.stream_starting.first": "La còpia en directe s’està iniciant",
  "backup.fault.stream_starting_spare.first": "La còpia al servidor de reserva s’està iniciant",
  "backup.fault.stream_stopped_cloud.reason":
    "Els canvis nous no s’estan desant a Waitron Cloud.{cause}",
  "backup.fault.stream_stopped.first": "La còpia en directe està aturada",
  "backup.fault.stream_stopped.reason":
    "Els canvis nous no s’estan desant a la ubicació de la còpia de seguretat.{cause}",
  "backup.fault.stream_stopped_spare.first": "La còpia al servidor de reserva no funciona",
  "backup.fault.stream_stopped_spare.reason":
    "Els canvis nous no s’estan desant al servidor de reserva.{cause}",
  "backup.fault.stream_new_key.first":
    "Les còpies en directe s’han aturat perquè la clau de les còpies d’aquest servidor és d’un tipus antic",
  "backup.fault.stream_new_key.reason":
    "Pots continuar venent. Canvia la clau de les còpies a «Claus i comprovació» per reprendre les còpies en directe. Si encara no tens cap clau mestra, crea’n una primer.",
  "backup.fault.stream_refused.first": "Aquest servidor ha aturat la còpia en directe",
  "backup.fault.stream_refused_spare.first":
    "Aquest servidor ha deixat de copiar al servidor de reserva",
  "backup.fault.stream_settings.first": "La còpia en directe no s’ha iniciat",
  "backup.fault.stream_settings.reason":
    "Aquest servidor no ha pogut fer servir els ajustos desats de la còpia en directe, de manera que els canvis nous no s’hi estan desant. Pots continuar venent. Torna a introduir els ajustos amb «Canvia la ubicació» a Còpia en directe per iniciar les còpies en directe.",
  "backup.fault.stream_settings_folder.reason":
    "La carpeta de la ubicació de la còpia de seguretat conté una còpia d’un altre local o una còpia que aquesta versió de Waitron no pot fer servir. Aquesta còpia no s’ha modificat. Configura una carpeta sense usar amb «Canvia la ubicació» a Còpia en directe per iniciar les còpies en directe.",
  "backup.fault.stream_settings_spare.first": "La còpia al servidor de reserva no s’ha iniciat",
  "backup.fault.stream_settings_cloud.reason":
    "Aquest servidor no ha pogut fer servir els ajustos de la còpia en directe que ha rebut de Waitron Cloud, de manera que els canvis nous no s’hi estan desant. Pots continuar venent.",
  "backup.fault.stream_settings_spare.reason":
    "Aquest servidor no ha pogut fer servir els seus propis ajustos per copiar al servidor de reserva. Pots continuar venent, però els canvis nous no s’estan desant al servidor de reserva. Reiniciar aquest servidor no ho solucionarà.",
  "backup.fault.location_refused_cloud.first": "Waitron Cloud està rebutjant aquest servidor",
  "backup.fault.location_refused_cloud.reason":
    "Pot ser que els canvis nous no es desin a Waitron Cloud, però pots continuar venent. Aquest servidor ho continuarà intentant automàticament.",
  "backup.fault.stream_refused_cloud.reason":
    "Pot ser que un altre servidor hagi desat un fitxer a la còpia en directe d’aquest local a Waitron Cloud. Les còpies en directe d’aquest servidor s’han posat en pausa per no sobreescriure els fitxers de l’altre. Si aquest servidor encara dona servei al local, configura una altra ubicació amb «Canvia la ubicació» a Còpia en directe.",
  "backup.fault.location_refused.first":
    "La ubicació de la còpia de seguretat rebutja aquest servidor",
  "backup.fault.location_refused.reason":
    "Pot ser que la clau d’accés ja no sigui vàlida o que la ubicació de la còpia de seguretat no hagi superat una comprovació de seguretat. Pots continuar venent, però pot ser que els canvis nous no s’hi desin. Aquest servidor ho continuarà intentant automàticament. Si el missatge persisteix, configura una clau d’accés o una ubicació nova amb «Canvia la ubicació» a Còpia en directe.",
  "backup.fault.location_refused_spare.first":
    "El servidor de reserva no rep les dades d’aquest local",
  "backup.fault.location_refused_spare.reason":
    "Aquest servidor no pot contactar amb el servidor de reserva o el servidor de reserva el rebutja. Pots continuar venent. Comprova que tots dos servidors estiguin encesos i connectats a la xarxa. La còpia es reprendrà automàticament.",
  "backup.fault.stream_paused.first": "La còpia en directe està en pausa",
  "backup.fault.stream_paused.reason":
    "Les còpies en directe s’han posat en pausa per evitar que s’ompli el disc d’aquest servidor. Comprova que tant aquest servidor com la ubicació de la còpia de seguretat estiguin en línia. Les còpies en directe es reprendran automàticament.",
  "backup.fault.stream_paused_cloud.reason":
    "Les còpies en directe a Waitron Cloud s’han posat en pausa per evitar que s’ompli el disc d’aquest servidor. Comprova que aquest servidor estigui en línia. Les còpies en directe es reprendran automàticament.",
  "backup.fault.stream_paused_spare.first": "La còpia al servidor de reserva està en pausa",
  "backup.fault.stream_paused_spare.reason":
    "La còpia s’ha posat en pausa per evitar que s’ompli el disc d’aquest servidor. Comprova que tots dos servidors estiguin encesos i connectats a la xarxa. La còpia es reprendrà automàticament.",
  "backup.fault.stream_behind.first": "La còpia en directe porta {minutes} minuts de retard",
  "backup.fault.stream_behind.reason":
    "Pot ser que els últims canvis d’aquest servidor, incloses les vendes, encara no siguin a la còpia en directe. La còpia en directe es posarà al dia automàticament. Si el retard continua augmentant, comprova la connexió a internet d’aquest servidor.",
  "backup.fault.stream_behind_spare.first":
    "La còpia al servidor de reserva porta {seconds} segons de retard",
  "backup.fault.older_key.first":
    "Les còpies encara fan servir la clau anterior perquè aquest servidor no ha pogut carregar la nova",
  "backup.fault.no_master_key.first": "No hi ha clau mestra",
  "backup.fault.pack_copies.reason":
    "Les ubicacions de les còpies han canviat des que es va generar aquest paquet de recuperació. Aquest paquet encara obre les teves còpies, però pot ser que no indiqui les ubicacions actuals. Imprimeix un paquet de recuperació actualitzat.",
  "backup.fault.pack_cloud.reason":
    "Aquest paquet de recuperació no conté el codi QR per posar en marxa el local a Waitron Cloud. Imprimeix un paquet de recuperació actualitzat.",
  "backup.fault.pack_unreadable.reason":
    "Aquest servidor no ha pogut llegir els ajustos desats de les còpies i no pot comprovar si aquest paquet de recuperació indica les ubicacions correctes. Aquest paquet encara obre les teves còpies. Torna a desar els ajustos de les còpies per solucionar-ho.",
  "backup.fault.older_key.reason":
    "Les còpies es continuen desant. Reinicia aquest servidor o torna a desar els ajustos de les còpies programades per carregar la clau nova.",
  "backup.fault.pack_not_received.reason":
    "Necessites el paquet de recuperació per obrir les còpies en un altre servidor. Descarrega un paquet de recuperació nou des de Visió general.",
  "backup.go_live.pack_not_received":
    "El paquet de recuperació no s’ha descarregat, imprès ni copiat. Necessites el paquet de recuperació per obrir les còpies en un altre servidor.",
  "backup.fault.pack_not_received.first":
    "El paquet de recuperació no s’ha descarregat, imprès ni copiat",
  "backup.schedule.title": "Quan",
  "backup.schedule.days": "Dies",
  "backup.schedule.days_daily": "Cada dia",
  "backup.schedule.use_daily": "Fes una còpia cada dia",
  "backup.schedule.days_pick": "Tria els dies",
  "backup.schedule.time": "Hora",
  "backup.schedule.time_auto": "Després del tancament",
  "backup.schedule.time_fixed": "A una hora fixa",
  "backup.schedule.invalid_time": "Introdueix una hora vàlida.",
  "backup.schedule.at": "Hora del dia",
  "backup.retention.count": "Desa com a màxim (còpies)",
  "backup.retention.days": "Esborra les còpies de més de (dies)",
  "backup.retention_invalid": "Escriu un nombre enter d’1 o més.",
  "backup.apply": "Activa les còpies",
  "backup.edit.save": "Desa els canvis",
  "backup.edit.cancel": "Cancel·la",
  "backup.turn_off.button": "Desactiva",
  "backup.turn_off.confirm": "Vols desactivar les còpies programades?",
  "backup.turn_off.explain":
    "Les còpies programades s’aturaran. Les còpies que ja tens no s’esborraran.",
  "backup.turn_off.explain_cloud":
    "Les còpies programades i les còpies en directe a Waitron Cloud s’aturaran i no es copiarà cap canvi nou. Les còpies que ja tens no s’esborraran.",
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
  "stream.not_primary":
    "Només el servidor principal envia la còpia a la teva ubicació de la còpia de seguretat.",
  "stream.settings_incomplete":
    "Els ajustos desats de la ubicació de la còpia de seguretat són incomplets.",
  "stream.status.state": "Còpia en directe",
  "stream.state.opening": "S’està iniciant",
  "stream.state.streaming": "Activada",
  "stream.paused": "En pausa",
  "stream.behind": "Amb retard",
  "stream.state.not_running": "No està en marxa",
  "stream.status.lag": "Canvis pendents de copiar",
  "stream.status.lag_none": "Cap",
  "stream.status.lag_under_minute": "Menys d’un minut d’espera",
  "stream.status.lag_minutes": "{minutes} min d’espera",
  "stream.status.last": "Última còpia confirmada",
  "stream.form.endpoint": "Adreça (en blanc per a Amazon S3)",
  "stream.form.region": "Regió",
  "stream.form.bucket": "Nom del contenidor",
  "stream.form.prefix": "Carpeta (opcional)",
  "stream.form.access_key_id": "Identificador de la clau d’accés",
  "stream.form.secret_access_key": "Clau d’accés secreta",
  "stream.form.show_secret": "Mostra la clau d’accés secreta",
  "stream.form.hide_secret": "Amaga la clau d’accés secreta",
  "stream.form.endpoint_invalid":
    "Escriu l’adreça completa, començant per https:// o http://, sense nom d’usuari, contrasenya, ? ni #.",
  "stream.form.test": "Prova",
  "stream.form.save": "Desa i activa",
  "stream.form.encryption_setting":
    "Desar pot canviar els ajustos del teu emmagatzematge, encara que després falli la comprovació.",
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
    "La clau de les còpies d’aquest servidor és massa curta i la còpia en directe no la pot fer servir.",
  "stream.location": "Ubicació de la còpia de seguretat",
  "stream.stopped": "Aturada",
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
  "recovery_pack.older_key":
    "Les còpies del servidor encara fan servir la clau de les còpies anterior a l’últim canvi, perquè el servidor no ha pogut carregar els ajustos nous.",
  "recovery_pack.row.made": "Fet",
  "recovery_pack.row.maker": "Fet per",
  "recovery_pack.row.number": "Número del paquet",
  "recovery_pack.row.backup_key": "Clau de les còpies",
  "recovery_pack.backup_key_changed":
    "Número {number}, canviada el {date} · empremta {fingerprint}",
  "recovery_pack.backup_key_unchanged": "Número {number} · empremta {fingerprint}",
  "recovery_pack.backup_key_none": "Encara cap",
  "recovery_pack.backup_key_old_master_key":
    "Les còpies encara fan servir una clau de còpia generada amb la clau mestra anterior.",
  "recovery_pack.change_backup_key": "Canvia la clau de les còpies",
  "recovery_pack.make": "Imprimeix el paquet de recuperació",
  "recovery_pack.ready":
    "Imprimeix-lo dues vegades i guarda cada un sota clau en un lloc diferent, lluny del servidor.",
  "recovery_pack.download": "Descarrega el PDF",
  "recovery_pack.print": "Obre per imprimir",
  "recovery_pack.load_failed": "No s’ha pogut carregar el paquet de recuperació.",
  "recovery_pack.row.master_key": "Clau mestra",
  "recovery_pack.master_key_in": "{name}, al paquet {number}",
  "recovery_pack.master_key_none": "Encara cap",
  "recovery_pack.make_master_key": "Crea una clau mestra nova",
} satisfies Partial<Record<StringKey, string>>;

export const valencianBackups = {
  "backup.fault.stream_new_key.first":
    "Les còpies en directe s’han parat perquè la clau de les còpies d’este servidor és d’un tipus antic",
  "backup.fault.stream_new_key.reason":
    "Pots continuar venent. Canvia la clau de les còpies en «Claus i comprovació» per a reprendre les còpies en directe. Si encara no tens cap clau mestra, crea’n una primer.",
  "backup.fault.stream_paused_cloud.reason":
    "Les còpies en directe en Waitron Cloud s’han posat en pausa per a evitar que s’òmpliga el disc d’este servidor. Comprova que este servidor estiga en línia. Les còpies en directe es reprendran automàticament.",
  "backup.fault.stream_paused.reason":
    "Les còpies en directe s’han posat en pausa per a evitar que s’òmpliga el disc d’este servidor. Comprova que tant este servidor com la ubicació de la còpia de seguretat estiguen en línia. Les còpies en directe es reprendran automàticament.",
  "backup.fault.stream_behind.reason":
    "Pot ser que els últims canvis d’este servidor, incloses les vendes, encara no estiguen en la còpia en directe. La còpia en directe es posarà al dia automàticament. Si el retard continua augmentant, comprova la connexió a internet d’este servidor.",
  "backup.configuration.too_large":
    "No es pot descarregar esta exportació de la configuració perquè el fitxer supera els 64 MB, el màxim que pot carregar un servidor.",
  "backup.configuration.request_error":
    "No s’ha pogut generar l’exportació de la configuració. No s’ha canviat res en este servidor. Prem «Descarrega la configuració» per a tornar-ho a provar.",
  "backup.configuration.no_pay":
    "L’exportació de la configuració no inclou els salaris perquè no tens permís per a vore’ls.",
  "backup.download.leave":
    "El fitxer es descarregarà automàticament quan estiga a punt si el tauler continua obert.",
  "backup.download.page.leave":
    "El fitxer de la còpia es descarregarà automàticament quan estiga a punt si el tauler continua obert.",
  "backup.download.ready": "Este servidor conserva el fitxer de la còpia fins a les {time}.",
  "backup.download.page.no_room":
    "No s’ha pogut generar el fitxer de la còpia perquè este servidor no té prou espai lliure al disc. Allibera espai al disc d’este servidor.",
  "backup.download.page.no_room_figures":
    "El fitxer de la còpia necessita {needed} lliures al disc, però només n’hi ha {free}. Allibera espai al disc d’este servidor.",
  "backup.download.page.no_key":
    "No s’ha pogut generar el fitxer de la còpia perquè este servidor no té cap clau de les còpies que puga usar. Configura les claus a «Claus i comprovació».",
  "backup.download.page.older_key":
    "No s’ha pogut generar el fitxer de la còpia perquè les còpies d’este servidor encara usen la clau anterior. Actualitza la clau de les còpies a «Claus i comprovació».",
  "backup.download.page.box_restarted":
    "No s’ha generat el fitxer de la còpia perquè este servidor s’ha reiniciat.",
  "backup.download.page.go": "Prem «{button}» per a tornar-ho a provar.",
  "backup.status.not_primary":
    "Els ajustos de les còpies de seguretat només es poden canviar des del servidor principal.",
  "backup.reload_failed_after_save":
    "S’han guardat els canvis, però este servidor no els ha pogut carregar. Pot ser que les còpies programades estiguen desactivades fins que es carreguen els ajustos nous.",
  "backup.reload_failed_retry":
    "Este servidor ho tornarà a provar quan es reinicie o quan es tornen a guardar els ajustos de les còpies programades.",
  "backup.destination.local": "En este servidor",
  "backup.destination.prune_failed":
    "No s’han pogut esborrar les còpies antigues d’esta destinació",
  "backup.destination.title": "On",
  "backup.destination.choice_local": "Una carpeta d’este servidor",
  "backup.destination.remove_cloud": "Trau Waitron Cloud",
  "backup.destination.stop_cloud_copy":
    "En guardar estos ajustos, també es para la còpia en directe a Waitron Cloud.",
  "backup.destination.secret_keep":
    "Deixa el camp buit per a conservar la clau d’accés secreta guardada.",
  "backup.destination.secret_refused":
    "La clau d’accés secreta guardada és d’un altre emmagatzematge o d’un altre ID de clau d’accés, i per això no s’han guardat estos ajustos. Introduïx la clau d’accés secreta.",
  "backup.destination.folder_scratch_refused":
    "Esta carpeta està dins de {folder}, que es buida cada vegada que arranca este servidor, i per això s’esborrarien les còpies guardades allí. Tria una altra carpeta.",
  "backup.destination.folder_unreadable":
    "Este servidor no ha pogut llegir esta carpeta i per això no s’han guardat estos ajustos. Comprova la ruta i el disc.",
  "backup.destination.folder_relative":
    "Introduïx la ruta completa de la carpeta, començant per /.",
  "backup.destination.folder_refused":
    "La ruta de la carpeta no pot contindre tabuladors, salts de línia ni altres caràcters de control.",
  "backup.archive_test.timed_out":
    "La prova ha esgotat el temps després de 30 segons. Comprova que tant este servidor com l’emmagatzematge estiguen en línia i es puguen comunicar, i torna a guardar els ajustos.",
  "backup.archive_test.read_mismatch":
    "S’ha guardat el fitxer de prova, però l’emmagatzematge ha tornat un contingut diferent. Revisa els ajustos de l’emmagatzematge o configura’n un altre.",
  "backup.archive_test.not_listed":
    "S’ha guardat el fitxer de prova, però l’emmagatzematge no l’ha inclòs en la llista de fitxers. Revisa els ajustos de l’emmagatzematge o configura’n un altre.",
  "backup.front.print": "Imprimix",
  "backup.fault.only_on_box.first": "Còpies només en este servidor",
  "backup.fault.cloud_disconnected.first": "Este servidor ja no està connectat a Waitron Cloud",
  "backup.fault.cloud_disconnected.reason":
    "Els canvis i les còpies noves d'este servidor no s'estan guardant a Waitron Cloud, però pots continuar venent.",
  "backup.fault.cloud_reconnect.reason": "Prem «Torna a connectar» per a reprendre'ls.",
  "backup.fault.cloud_demo.reason": "Tria una altra destinació amb «Canvia la destinació».",
  "backup.fault.cloud_elsewhere.reason":
    "Este local s'ha posat en marxa en un altre servidor i per això este no pot guardar còpies a Waitron Cloud.",
  "backup.fault.cloud_elsewhere_action.reason":
    "Configura una altra ubicació o destinació per a este servidor.",
  "backup.fault.timed_out_saving.reason":
    "S’ha esgotat el temps per a guardar esta còpia a l’emmagatzematge fora del servidor. Comprova que tant este servidor com l’emmagatzematge estiguen en línia i es puguen comunicar. Les còpies es reprendran automàticament a la pròxima hora programada.",
  "backup.fault.timed_out_saving_folder.reason":
    "S’ha esgotat el temps per a guardar esta còpia a la carpeta d’este servidor. Comprova el disc on està la carpeta. Les còpies es reprendran automàticament a la pròxima hora programada.",
  "backup.fault.timed_out_listing.reason":
    "S’ha esgotat el temps per a llegir la llista de còpies que hi ha allà i este servidor no sap si estan al dia. Les còpies que ja tens no es veuen afectades. Comprova que tant este servidor com l’emmagatzematge estiguen en línia i torna a obrir esta pàgina.",
  "backup.fault.timed_out_deleting.reason":
    "S’ha esgotat el temps per a esborrar les còpies antigues. La còpia nova s’ha guardat. Este servidor esborrarà les antigues després de la pròxima còpia.",
  "backup.fault.timed_out_listing_folder.reason":
    "S’ha esgotat el temps per a llegir la llista de còpies d’esta carpeta i el servidor no sap si estan al dia. Les còpies existents no es veuen afectades. Comprova que es puga accedir a la carpeta i torna a obrir esta pàgina.",
  "backup.fault.settings_unusable.first":
    "Les còpies programades estan desactivades perquè este servidor no ha pogut utilitzar els ajustos guardats",
  "backup.fault.settings_unusable.reason":
    "Les còpies que ja tens no es veuen afectades. Revisa els ajustos i prem «Activa les còpies» per a reprendre les còpies programades.",
  "backup.fault.key_refused.reason":
    "L’emmagatzematge fora del servidor ha rebutjat la clau d’accés d’este servidor i no s’hi ha guardat esta còpia. Les còpies que ja tens no es veuen afectades.",
  "backup.fault.key_retry.reason": "Prem «Fes una còpia ara» per a provar els ajustos guardats.",
  "backup.fault.disk_low.first":
    "L’última còpia de seguretat no s’ha guardat perquè el disc d’este servidor està massa ple",
  "backup.fault.disk_low.reason":
    "A la còpia li calien {needed} lliures al disc, però només n’hi havia {available}. Allibera espai al disc d’este servidor. Les còpies es reprendran automàticament a la pròxima hora programada.",
  "backup.fault.run_stopped.first": "L’última còpia de seguretat ha fallat abans de guardar-se",
  "backup.fault.run_stopped.reason":
    "Esta còpia no s’ha guardat en cap destinació. Les còpies que ja tens no es veuen afectades. {cause}",
  "backup.fault.stream_stopped_cloud.reason":
    "Els canvis nous no s’estan guardant a Waitron Cloud.{cause}",
  "backup.fault.stream_stopped_spare.reason":
    "Els canvis nous no s’estan guardant al servidor de reserva.{cause}",
  "backup.fault.stream_stopped.reason":
    "Els canvis nous no s’estan guardant a la ubicació de la còpia de seguretat.{cause}",
  "backup.fault.location_refused_spare.first":
    "El servidor de reserva no rep les dades d’este local",
  "backup.fault.stream_stopped.first": "La còpia en directe està parada",
  "backup.fault.stream_refused_spare.first":
    "Este servidor ha deixat de copiar al servidor de reserva",
  "backup.fault.stream_refused.first": "Este servidor ha aturat la còpia en directe",
  "backup.fault.stream_settings.reason":
    "Este servidor no ha pogut usar els ajustos guardats de la còpia en directe, de manera que els canvis nous no s’hi estan guardant. Pots continuar venent. Torna a introduir els ajustos amb «Canvia la ubicació» a Còpia en directe per a iniciar les còpies en directe.",
  "backup.fault.stream_settings_folder.reason":
    "La carpeta de la ubicació de la còpia de seguretat conté una còpia d’un altre local o una còpia que esta versió de Waitron no pot usar. Esta còpia no s’ha modificat. Configura una carpeta sense usar amb «Canvia la ubicació» a Còpia en directe per a iniciar les còpies en directe.",
  "backup.fault.stream_settings_cloud.reason":
    "Este servidor no ha pogut usar els ajustos de la còpia en directe que ha rebut de Waitron Cloud, de manera que els canvis nous no s’hi estan guardant. Pots continuar venent.",
  "backup.fault.stream_settings_spare.reason":
    "Este servidor no ha pogut usar els seus propis ajustos per a copiar al servidor de reserva. Pots continuar venent, però els canvis nous no s’estan guardant al servidor de reserva. Reiniciar este servidor no ho solucionarà.",
  "backup.fault.location_refused_cloud.first": "Waitron Cloud està rebutjant este servidor",
  "backup.fault.location_refused_cloud.reason":
    "Pot ser que els canvis nous no es guarden a Waitron Cloud, però pots continuar venent. Este servidor ho continuarà intentant automàticament.",
  "backup.fault.stream_refused_cloud.reason":
    "Pot ser que un altre servidor haja guardat un fitxer a la còpia en directe d’este local a Waitron Cloud. Les còpies en directe d’este servidor s’han posat en pausa per no sobreescriure els fitxers de l’altre. Si este servidor encara dona servei al local, configura una altra ubicació amb «Canvia la ubicació» a Còpia en directe.",
  "backup.fault.location_refused.first":
    "La ubicació de la còpia de seguretat rebutja este servidor",
  "backup.fault.location_refused.reason":
    "Pot ser que la clau d’accés ja no siga vàlida o que la ubicació de la còpia de seguretat no haja superat una comprovació de seguretat. Pots continuar venent, però pot ser que els canvis nous no s’hi guarden. Este servidor ho continuarà intentant automàticament. Si el missatge persistix, configura una clau d’accés o una ubicació nova amb «Canvia la ubicació» a Còpia en directe.",
  "backup.fault.location_refused_spare.reason":
    "Este servidor no pot contactar amb el servidor de reserva o el servidor de reserva el rebutja. Pots continuar venent. Comprova que els dos servidors estiguen encesos i connectats a la xarxa. La còpia es reprendrà automàticament.",
  "backup.fault.stream_paused_spare.reason":
    "La còpia s’ha posat en pausa per a evitar que s’òmpliga el disc d’este servidor. Comprova que els dos servidors estiguen encesos i connectats a la xarxa. La còpia es reprendrà automàticament.",
  "backup.fault.pack_copies.reason":
    "Les ubicacions de les còpies han canviat des que es va generar este paquet de recuperació. Este paquet encara obre les teues còpies, però pot ser que no indique les ubicacions actuals. Imprimix un paquet de recuperació actualitzat.",
  "backup.fault.pack_unreadable.reason":
    "Este servidor no ha pogut llegir els ajustos guardats de les còpies i no pot comprovar si este paquet de recuperació indica les ubicacions correctes. Este paquet encara obre les teues còpies. Torna a guardar els ajustos de les còpies per a solucionar-ho.",
  "backup.front.pack_keep":
    "Les còpies guardades abans del {date} només s’obren amb un paquet de recuperació anterior a esta data.",
  "backup.fault.pack_cloud.reason":
    "Este paquet de recuperació no conté el codi QR per a posar en marxa el local a Waitron Cloud. Imprimix un paquet de recuperació actualitzat.",
  "backup.fault.older_key.first":
    "Les còpies encara fan servir la clau anterior perquè este servidor no ha pogut carregar la nova",
  "backup.fault.older_key.reason":
    "Les còpies es continuen guardant. Reinicia este servidor o torna a guardar els ajustos de les còpies programades per a carregar la clau nova.",
  "backup.fault.pack_not_received.reason":
    "Necessites el paquet de recuperació per a obrir les còpies en un altre servidor. Descarrega un paquet de recuperació nou des de Visió general.",
  "backup.go_live.pack_not_received":
    "El paquet de recuperació no s’ha descarregat, imprés ni copiat. Necessites el paquet de recuperació per a obrir les còpies en un altre servidor.",
  "backup.fault.pack_not_received.first":
    "El paquet de recuperació no s’ha descarregat, imprés ni copiat",
  "backup.schedule.time_auto": "Després del tancament",
  "backup.schedule.invalid_time": "Introduïx una hora vàlida.",
  "backup.retention.count": "Guarda com a màxim (còpies)",
  "backup.edit.save": "Guarda els canvis",
  "backup.turn_off.explain":
    "Les còpies programades es pararan. Les còpies que ja tens no s’esborraran.",
  "backup.turn_off.explain_cloud":
    "Les còpies programades i les còpies en directe a Waitron Cloud es pararan i no es copiarà cap canvi nou. Les còpies que ja tens no s’esborraran.",
  "stream.not_primary":
    "Només el servidor principal envia la còpia a la teua ubicació de la còpia de seguretat.",
  "stream.settings_incomplete":
    "Els ajustos guardats de la ubicació de la còpia de seguretat són incomplets.",
  "stream.stopped": "Parada",
  "stream.form.save": "Guarda i activa",
  "stream.form.encryption_setting":
    "Guardar pot canviar els ajustos del teu emmagatzematge, encara que després falle la comprovació.",
  "stream.form.test_passed":
    "La ubicació de la còpia de seguretat ha superat les comprovacions d’accés, escriptura segura i xifratge.",
  "stream.field.prefix_folders":
    "No es poden fer servir dos barres seguides ni una carpeta que es diga «.» o «..».",
  "stream.field.check": "Comprova este valor.",
  "stream.error.recovery_key_too_short":
    "La clau de les còpies d’este servidor és massa curta i la còpia en directe no la pot fer servir.",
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
  "recovery_pack.make": "Imprimix el paquet de recuperació",
  "recovery_pack.ready":
    "Imprimix-lo dos vegades i guarda cada un tancat amb clau en un lloc diferent, lluny del servidor.",
  "recovery_pack.print": "Obri per a imprimir",
  "recovery_pack.master_key_in": "{name}, en el paquet {number}",
} satisfies Partial<Record<StringKey, string>>;
