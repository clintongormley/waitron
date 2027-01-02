import type { shellEn } from "./shell.js";

export const shellGl: Record<keyof typeof shellEn, string> = {
  "shell.problem_report.title": "Informa dun problema",
  "shell.problem_report.cancel": "Cancela",
  "shell.problem_report.description": "Que pasou?",
  "shell.problem_report.scope":
    "Garda só a actividade deste navegador nun ficheiro que conservas; non se garda nada no servidor nin se envía a ningún sitio.",
  "shell.problem_report.warning":
    "A túa descrición pode identificar a alguén. Non inclúas contrasinais, datos de pagamento nin información persoal.",
  "shell.problem_report.preview": "Vista previa do informe",
  "shell.problem_report.description_invalid":
    "Usa ata 2000 caracteres e elimina os caracteres non admitidos.",
  "shell.problem_report.download": "Descarga o informe",
  "shell.problem_report.download_failed":
    "Non se descargou este informe. Preme «Descarga o informe» para tentalo de novo.",
  "shell.first_setup.owner_required":
    "Esta páxina xa non controla a configuración e non pode continuala. Pode que se continuase ou se detivese desde outra páxina ou dispositivo.",
  "shell.first_setup.attempt_conflict":
    "Non se fixo o que pediches. Pode que a configuración cambiase desde a última consulta desta páxina. Volve cargar a páxina para ver como está agora.",
  "shell.first_setup.attempt_uncertain":
    "Este servidor ten unha primeira configuración sen rematar. Volve cargar a páxina para ver como continuar.",
  "shell.connection_insecure":
    "Esta páxina non usa unha conexión segura, polo que o servidor rexeitou a petición. Abre a páxina nun enderezo que comece por https:// e téntao de novo.",
  "shell.configuration.parts_differ":
    "Este servidor e o que creou a exportación teñen instalados distintos compoñentes de Waitron. Escolle unha exportación compatible.",
  "shell.setup_not_accepted":
    "Este servidor rexeitou a petición porque non chegou da súa propia páxina por unha conexión segura. Abre o enderezo deste servidor que comeza por https:// e téntao de novo.",
  "shell.setup_conflict":
    "Non se fixo o que pediches. Pode que a configuración cambiase desde a última consulta desta páxina. Volve cargar a páxina para ver como está agora.",
  "shell.provisioning.first_setup_held":
    "Este servidor ten unha primeira configuración sen rematar e aínda non se pode iniciar outra. Volve cargar a páxina para ver as opcións da configuración sen rematar.",
  "shell.restore.first_setup_held":
    "Este servidor ten unha primeira configuración sen rematar e non se restaurou esta copia de seguridade. Volve cargar a páxina para ver as opcións da configuración sen rematar.",
  "shell.reset.first_setup_held":
    "Este servidor ten unha primeira configuración sen rematar e non se restableceu. Volve cargar a páxina para ver as opcións da configuración sen rematar.",
  "shell.first_setup.attempt_invalid":
    "Este servidor non puido ler ou gardar o rexistro desta configuración e detívose este paso. Volve cargar esta páxina. Se aparece de novo esta mensaxe, abre esta páxina nunha pestana nova.",
  "shell.first_setup.start_again_incomplete":
    "Este servidor non rematou de borrar a configuración anterior. Volve cargar a páxina para ver como continuar.",
  "shell.first_setup.disk_full":
    "O disco deste servidor está cheo e Waitron non pode gardar nada. Reinicia o servidor para que poida borrar rexistros antigos e informes de fallos e téntao de novo. Se o disco segue cheo, Waitron non pode liberar máis espazo por si só. Reinstalalo borra os datos deste servidor, incluídas as vendas, e só se poden restaurar os datos dunha copia de seguridade.",
  "shell.first_setup.disk_full_restart_unknown":
    "O disco do servidor está cheo, polo que Waitron non pode gardar nada. Reinstalar Waitron borra os datos do servidor, incluídas as vendas. Despois, só se poden restaurar os datos gardados nunha copia de seguridade.",
  "shell.first_setup.series_minute_taken":
    "Non se puido rematar a configuración porque o nome que escolleu Waitron para esta instalación xa está en uso. É un fallo de Waitron. Volve cargar a páxina para ver como continuar.",
  "shell.first_setup.configuration_unreadable":
    "Este servidor xa non pode ler a exportación de configuración que importaches e a configuración non pode continuar. Volve cargar a páxina para ver como continuar.",
  "shell.first_setup.clock_step_unsaved":
    "Axustouse a hora do servidor desde este dispositivo, pero non se puido gardar o rexistro do cambio e a configuración non rematou. Téntao de novo.",
  "shell.clock_step_unsaved":
    "Axustouse a hora do servidor desde este dispositivo, pero non se puido gardar o rexistro do cambio e este paso non rematou. Téntao de novo.",
  "shell.document_title": "Waitron — configura o teu servidor",
  "shell.reload": "Recarga",
  "shell.reload_open_till": "Recarga para abrir Punto de venda",
  "shell.theme.label": "Tema",
  "shell.theme.light": "Claro",
  "shell.theme.dark": "Escuro",
  "shell.theme.device": "Segundo o dispositivo",
  "shell.about.title": "Sobre Waitron",
  "shell.about.close": "Pecha",
  "shell.connection.setup_unavailable":
    "A configuración non está dispoñible neste enderezo. Pode que este servidor xa estea configurado ou que o enderezo sexa doutro sitio web. Comproba o enderezo e volve cargar a páxina.",
  "shell.connection.server_problem": "Non se puido completar a solicitude. Téntao de novo.",
  "shell.connection.provision_secure":
    "Esta páxina non usa unha conexión segura, polo que o servidor non pode amosarche aquí a chave mestra. Configura a conexión segura e volve intentalo.",
  "shell.not_ready":
    "Este servidor aínda non está listo para este paso. Agarda un minuto e téntao de novo.",
  "shell.operation_conflict":
    "Este servidor non pode usar a configuración que ten gardada. Volve cargar esta páxina.",
  "shell.already_provisioning":
    "Este servidor está ocupado con outro paso da configuración e non atendeu a petición. Agarda a que remate e volve cargar a páxina.",
  "shell.already_provisioned": "Este servidor xa está configurado.",
  "shell.venue_error.territory_country_mismatch": "O país debe coincidir co territorio fiscal.",
  "shell.venue_error.invalid_locales": "Escolle o idioma predeterminado do recibo.",
  "shell.venue_error.regime_not_implemented": "Ese territorio fiscal aínda non está dispoñible.",
  "shell.venue_error.other":
    "Este servidor non aceptou estes datos do local ({code}). Revísaos e volve tentalo.",
  "shell.review.request_invalid":
    "Este servidor non aceptou estes datos. Revísaos e volve intentalo.",
  "shell.review.request_invalid_field":
    "Este servidor non aceptou un destes datos ({field}). Corríxeo con «Edita» e volve premer «Configura este servidor».",
  "shell.review.email_invalid":
    "Este servidor non aceptou o correo do operador. Corríxeo con «Edita» e volve premer «Configura este servidor».",
  "shell.fiscal_test.required":
    "Este servidor aínda non pode rexistrar vendas reais porque non puido confirmar que a AEAT aceptase unha factura de proba para esta configuración. Volve cargar a páxina para ver como continuar.",
  "shell.provision.usb_demo_refused":
    "Demostración non está dispoñible nun servidor instalado desde a memoria USB de Waitron. Volve cargar a páxina e escolle outra opción.",
  "shell.provision.throwaway_refused":
    "Este servidor está preparado para vendas reais, polo que Demostración e Prepara o teu local non están dispoñibles. Volve cargar a páxina e escolle outra opción.",
  "shell.disk_master_key.unavailable":
    "Este servidor non puido preparar o disco para a chave mestra porque o servizo de disco non estaba dispoñible. Téntao de novo dentro dun minuto.",
  "shell.disk_master_key.retry":
    "Este servidor non puido preparar o disco para a chave mestra. Téntao de novo dentro dun minuto.",
  "shell.provision.failed": "Non se puido completar a solicitude. Téntao de novo.",
  "shell.provision.no_reply":
    "O servidor non respondeu e esta páxina non pode saber se rematou este paso. Comproba que o servidor está acendido e conectado á rede e téntao de novo.",
  "shell.adopt.vault_not_empty":
    "Este servidor non se incorporou porque garda chaves doutros servizos que xa non se poderían ler despois da incorporación. Non se cambiou nada.",
  "shell.adopt.vault_key_differs":
    "Este servidor non se incorporou porque o valor de WAITRON_CREDENTIALS_KEY é distinto do do servidor principal. Ponlle o mesmo valor que no servidor principal, reinicia este servidor e volve incorporalo.",
  "shell.adopt.setting_missing":
    "Este servidor non se incorporou porque falta o axuste {variable}, necesario para ser a reserva deste servidor principal. Engade o axuste, reinicia este servidor e volve incorporalo.",
  "shell.adopt.setting_unusable":
    "Este servidor non se incorporou porque non podería reiniciarse co valor actual de {variable}. Corrixe o axuste, reinicia este servidor e volve incorporalo.",
  "shell.adopt.unreleased_build":
    "Este servidor non se incorporou porque usa unha versión de Waitron sen publicar e o servidor principal rexistra vendas reais. Instala neste servidor unha versión publicada de Waitron e volve incorporalo.",
  "shell.adopt.environment_mismatch":
    "Este servidor non se incorporou porque un servidor está configurado para vendas reais e o outro para probas. Pon en WAITRON_ENV o mesmo valor que no servidor principal, reinicia este servidor e volve incorporalo.",
  "shell.adopt.incomplete":
    "Un intento anterior de incorporar este servidor a un local quedou a medias e non se pode completar. Preme «Restablece este servidor» e volve incorporalo.",
  "shell.reset.resetting":
    "Este servidor estase a restablecer e reiniciarase. Agarda un minuto e preme «Recarga» para volver comezar a configuración. Se aínda aparece o aviso de que unha incorporación anterior quedou a medias, o servidor non se restableceu. Volve premer «Restablece este servidor».",
  "shell.reset.unavailable":
    "Este servidor non ten ningunha incorporación a medias, polo que non se restableceu nada. Preme «Recarga» para ver o estado actual do servidor.",
  "shell.restore.connection_interrupted":
    "Perdeuse a conexión co servidor antes de rematar este paso. Comproba que o servidor estea acendido e conectado á rede e téntao de novo.",
  "shell.restore.space":
    "O servidor non ten espazo libre suficiente para restaurar esta copia, ou non puido medir o espazo libre.",
  "shell.restore.archive_resource_limit":
    "Esta copia de seguridade é demasiado grande para abrila neste servidor ou o servidor non puido medir o espazo libre. Téntao de novo ou escolle outra copia.",
  "shell.restore.copy_changed":
    "Este ficheiro de copia de seguridade non é o que revisaches ou cambiou despois da revisión, polo que non se restaurou nada. Volve revisar os datos da copia antes de restaurala.",
  "shell.restore.successor_unconfirmed":
    "Non se restaurou nada porque pode que outro servidor substituíse este. Confirma que o servidor que o substituíu estea apagado definitivamente e téntao de novo.",
  "shell.restore.drive_file_unreadable":
    "Este servidor non puido ler este ficheiro de copia de seguridade. Comproba que a unidade USB siga conectada ao servidor e volve escoller o ficheiro.",
  "shell.restore.administrator_password_missing":
    "Esta copia de seguridade non ten ningún administrador activo con contrasinal, polo que ninguén podería iniciar sesión despois de restaurala. Escolle outra copia.",
  "shell.restore.manifest_invalid":
    "A lista de contidos desta copia de seguridade está danada ou incompleta, polo que non se pode restaurar a copia. Escolle outra copia.",
  "shell.restore.manifest_unsupported":
    "Esta versión de Waitron non pode restaurar copias de seguridade neste formato. Escolle outra copia.",
  "shell.restore.other_version":
    "Esta versión de Waitron non pode restaurar este ficheiro de copia de seguridade. Instala neste servidor a última versión de Waitron e téntao de novo, ou escolle outra copia.",
  "shell.bucket.no_answer":
    "Este servidor non confirmou que restaurase esta copia de seguridade. Téntao de novo. Se aínda hai unha restauración anterior gardada neste servidor, executarase a próxima vez que arranque o servidor.",
  "shell.bucket.refused_code":
    "Non se restaurou esta copia de seguridade ({code}). Se aínda hai unha restauración anterior gardada neste servidor, executarase a próxima vez que arranque o servidor.",
  "shell.bucket.unopenable":
    "Non se puido abrir esta copia en directo porque está danada ou porque esta non é a súa chave mestra. Comproba a chave mestra e téntao de novo.",
  "shell.bucket.other_version":
    "Esta versión de Waitron non pode restaurar a copia desta localización das copias de seguridade. Instala neste servidor a última versión de Waitron e téntao de novo, ou escolle outra copia.",
  "shell.remote.copy_changed":
    "Esta copia de seguridade cambiou despois da revisión, polo que non se restaurou nada. Volve revisar os datos da copia antes de restaurala.",
  "shell.bucket.key_or_access":
    "Este servidor non puido descargar esta copia da localización das copias de seguridade. Comproba as chaves de acceso e a chave mestra, asegúrate de que o servidor estea conectado a internet e téntao de novo.",
  "shell.bucket.pointer_missing":
    "Non se atopou ningunha copia de seguridade nesta localización. Comproba os datos da localización e téntao de novo.",
  "shell.bucket.pointer_unverified":
    "Este servidor non puido verificar a sinatura desta copia de seguridade, polo que non se restaurou nada. Escolle outra copia.",
  "shell.bucket.venue_unconfirmed":
    "Esta copia de seguridade non inclúe o NIF do negocio, polo que este servidor non pode confirmar de quen é nin restaurala. Escolle outra copia.",
  "shell.bucket.pointer_invalid":
    "O ficheiro que identifica a copia de seguridade máis recente desta localización está danado, polo que non se restaurou nada. Escolle outra copia.",
  "shell.bucket.integrity_failed":
    "Esta copia de seguridade non superou as comprobacións despois da descarga, polo que non se restaurou nada. Téntao de novo ou escolle outra copia.",
  "shell.bucket.state_missing":
    "Esta copia de seguridade non inclúe a configuración cifrada do servidor anterior, polo que non se pode restaurar. Escolle outra copia.",
  "shell.bucket.identity_unknown":
    "Esta copia de seguridade non indica a que negocio pertence, polo que non se restaurou nada. Escolle outra copia.",
  "shell.bucket.restore_failed":
    "Este servidor non puido obter esta copia da localización das copias de seguridade. Comproba que o servidor estea conectado a internet e téntao de novo.",
  "shell.bucket.request_failed":
    "Este servidor non recibiu unha resposta válida da localización das copias de seguridade. Comproba os datos e as chaves da localización, asegúrate de que o servidor estea conectado a internet e téntao de novo.",
  "shell.bucket.disk_full":
    "O disco deste servidor encheuse mentres se descargaba a copia. Non se cambiou nada neste servidor.",
  "shell.bucket.already_provisioning":
    "Este servidor está ocupado con outro paso da configuración e non atendeu a petición. Agarda a que remate e téntao de novo.",
  "shell.bucket.request_invalid":
    "Este servidor non aceptou estes datos. Compróbaos e téntao de novo.",
  "shell.cloud.other_version":
    "Esta versión de Waitron non pode restaurar esta copia de seguridade de Waitron Cloud. Instala neste servidor a última versión de Waitron e téntao de novo, ou escolle outra copia.",
  "shell.cloud.unopenable":
    "Non se puido abrir esta copia de seguridade porque está danada ou porque a chave que Waitron Cloud garda para ela é incorrecta. Escolle outra copia.",
  "shell.cloud.environment_mismatch":
    "Esta copia de seguridade e este servidor non coinciden: un deles é para vendas reais e o outro, para probas. Escolle unha copia que coincida con este servidor.",
  "shell.cloud.unavailable":
    "Este servidor non puido completar esta solicitude a Waitron Cloud. Comproba que o servidor estea conectado a internet e téntao de novo.",
  "shell.cloud.restore_unavailable":
    "Non se puido restaurar esta copia de seguridade desde Waitron Cloud. Téntao de novo. Se aínda hai unha restauración anterior gardada neste servidor, executarase a próxima vez que arranque o servidor.",
  "shell.cloud.request_invalid":
    "Este servidor non aceptou estes datos. Compróbaos e téntao de novo.",
  "shell.configuration.outdated":
    "Esta exportación de configuración usa un formato anterior que este servidor non pode importar. Actualiza Waitron no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.newer":
    "Esta exportación vén dunha versión máis recente de Waitron. Actualiza o software deste servidor e volve cargar a exportación.",
  "shell.configuration.passphrase_invalid": "Esta frase de contrasinal non abre a exportación.",
  "shell.configuration.counter_tables":
    "Non se importou esta exportación de configuración porque asigna mesas a un mostrador. Move esas mesas no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.failed": "Non se puido completar a solicitude. Téntao de novo.",
  "shell.configuration.request_invalid":
    "Este servidor non aceptou o contido da exportación de configuración e non a importou. Descarga unha nova exportación de configuración do servidor orixinal e téntao de novo.",
  "shell.configuration.department_deleted":
    "Non se importou esta exportación de configuración porque fai referencia a un departamento ou unha zona de servizo eliminados. Corríxeo no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.contract_overlaps":
    "Non se importou esta exportación de configuración porque unha persoa ten dous contratos con datas que se solapan. Corrixe as datas no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.zone_deleted":
    "Non se importou esta exportación de configuración porque contén unha zona de servizo eliminada. Corríxeo no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.file_rejected":
    "Este servidor non aceptou esta exportación de configuración. Volve escoller o ficheiro ou descarga unha nova exportación de configuración do servidor orixinal.",
  "shell.configuration.language_invalid":
    "Non se importou esta exportación de configuración porque Waitron non acepta un dos axustes de idioma. Corríxeo no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.image_invalid":
    "Non se importou esta exportación de configuración porque Waitron non acepta os datos dunha das imaxes. Substitúe esa imaxe no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.venue_invalid":
    "Non se importou esta exportación de configuración porque Waitron non acepta algúns datos do local. Corríxeos no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.duplicate_names":
    "Non se importou esta exportación de configuración porque contén nomes duplicados. Cámbiaos no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.disk_full": "O disco do servidor está cheo.",
  "shell.configuration.import_limit":
    "Non se importou esta exportación de configuración porque é demasiado grande para este servidor.",
  "shell.configuration.unreadable":
    "Este ficheiro non é unha exportación de configuración que Waitron poida ler. Escolle o ficheiro que gardaches con «Descarga a configuración».",
  "shell.configuration.category_name_taken":
    "Non se importou esta exportación de configuración porque hai dúas categorías co nome «{name}» no mesmo lugar. Cambia o nome dunha no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.product_name_taken":
    "Non se importou esta exportación de configuración porque hai dous produtos ou variantes activos co nome «{name}». Cambia o nome dun no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.privacy_notice_url_invalid":
    "Non se importou esta exportación de configuración porque Waitron non acepta o enderezo da páxina web do aviso de privacidade. Corrixe o enderezo no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.privacy_notice_url_too_long":
    "Non se importou esta exportación de configuración porque o enderezo da páxina web do aviso de privacidade é demasiado longo. Acúrtao no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.privacy_email_invalid":
    "Non se importou esta exportación de configuración porque Waitron non acepta o enderezo de correo de privacidade. Corrixe o enderezo no servidor orixinal e descarga unha nova exportación de configuración.",
  "shell.configuration.privacy_email_too_long":
    "Non se importou esta exportación de configuración porque o enderezo de correo de privacidade é demasiado longo. Acúrtao no servidor orixinal e descarga unha nova exportación de configuración.",
};
