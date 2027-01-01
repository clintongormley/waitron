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
    "Este servidor non puido ler ou gardar o rexistro desta configuración e detívose este paso. Volve cargar a páxina para comprobar de novo a configuración.",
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
    "Este servidor xa ten outra configuración gardada e non se aplicou esta. Volve cargar a páxina para ver como está a configuración gardada.",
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
    "Este servidor está preparado para vendas reais, polo que Demostración e Prepara o teu restaurante non están dispoñibles. Volve cargar a páxina e escolle outra opción.",
  "shell.disk_master_key.unavailable":
    "Este servidor non puido preparar o disco para a chave mestra porque o servizo de disco non estaba dispoñible. Téntao de novo dentro dun minuto.",
  "shell.disk_master_key.retry":
    "Este servidor non puido preparar o disco para a chave mestra. Téntao de novo dentro dun minuto.",
  "shell.provision.failed": "Non se puido completar a solicitude. Téntao de novo.",
  "shell.provision.no_reply":
    "O servidor non respondeu e esta páxina non pode saber se rematou este paso. Comproba que o servidor está acendido e conectado á rede e téntao de novo.",
  "shell.adopt.vault_not_empty":
    "Este servidor xa garda chaves de outros servizos e, ao unilo, deixarían de poder lerse para sempre. Non se cambiou nada.",
  "shell.adopt.vault_key_differs":
    "A configuración propia deste servidor asígnalle ao axuste WAITRON_CREDENTIALS_KEY un valor que non é o do servidor principal, polo que, tras unirse, non podería abrir as súas chaves gardadas. Non se cambiou nada.",
  "shell.adopt.setting_missing":
    "A configuración propia deste servidor non inclúe {variable}, que necesita para arrancar despois de unirse a este servidor principal. Non se cambiou nada.",
  "shell.adopt.setting_unusable":
    "O axuste {variable} deste servidor ten un valor co cal non podería arrancar despois de unirse a este servidor principal. Non se cambiou nada.",
  "shell.adopt.unreleased_build":
    "Esta copia de Waitron non é unha versión publicada, polo que non pode funcionar para vendas reais, e este servidor principal é para vendas reais. Non se cambiou nada.",
  "shell.adopt.environment_mismatch":
    "O axuste WAITRON_ENV deste servidor indica un modo distinto ao do servidor principal: un é para vendas reais e o outro para probas. Non se cambiou nada.",
  "shell.adopt.incomplete":
    "Un intento anterior de unir este servidor a un restaurante detívose e deixou a configuración incompleta. Non se pode finalizar.",
  "shell.reset.resetting":
    "O servidor estase a restablecer e reiniciarase. Espera un minuto e recarga esta páxina para volver comezar a configuración. Se ao unilo de novo indica que a incorporación anterior se detivo a medias, o restablecemento non se realizou: volve premer Restablece este servidor.",
  "shell.reset.unavailable":
    "Non hai ningunha incorporación incompleta que restablecer neste servidor.",
  "shell.restore.connection_interrupted": "Perdeuse a conexión co servidor antes de rematar.",
  "shell.restore.space":
    "O servidor non ten espazo libre suficiente para restaurar esta copia, ou non puido medir o espazo libre.",
  "shell.restore.archive_resource_limit":
    "O servidor non pode copiar ou abrir este ficheiro de copia dentro dos seus límites de tamaño e espazo libre, ou non puido medir o espazo libre.",
  "shell.restore.copy_changed": "O ficheiro de copia cambiou despois de revisalo.",
  "shell.restore.successor_unconfirmed":
    "Non se confirmou que o servidor de substitución estea apagado permanentemente.",
  "shell.restore.drive_file_unreadable": "Non se puido ler o ficheiro de copia.",
  "shell.restore.administrator_password_missing":
    "Esta copia non ten ningún administrador activo con contrasinal.",
  "shell.restore.manifest_invalid": "O manifesto da copia está danado ou incompleto.",
  "shell.restore.manifest_unsupported": "Esta copia usa un formato non compatible.",
  "shell.restore.other_version":
    "Este ficheiro de copia de seguridade creouse cunha versión diferente de Waitron. A versión deste servidor non pode restauralo.",
  "shell.bucket.no_answer":
    "Non se puido restaurar a copia. Se queda gardada unha restauración anterior, executarase cando arranque o servidor.",
  "shell.bucket.refused_code":
    "Non se puido restaurar a copia. ({code}) Se queda gardada unha restauración anterior, executarase cando arranque o servidor.",
  "shell.bucket.unopenable": "Non se puido abrir a copia en directo.",
  "shell.bucket.other_version":
    "A copia da localización das copias de seguridade creouse cunha versión diferente de Waitron. A versión deste servidor non pode restaurala.",
  "shell.remote.copy_changed": "A copia cambiou despois de revisala.",
  "shell.bucket.key_or_access":
    "A localización das copias de seguridade rexeitou o acceso a esta copia.",
  "shell.bucket.pointer_missing": "Non se atopou ningunha copia nesta localización.",
  "shell.bucket.pointer_unverified": "Non se puido verificar a firma da copia.",
  "shell.bucket.venue_unconfirmed":
    "A copia da localización das copias de seguridade non indica ningún NIF do negocio, polo que non se pode confirmar nin restaurar.",
  "shell.bucket.pointer_invalid":
    "O rexistro da copia máis recente da localización das copias de seguridade está danado, polo que non se pode reconstruír a partir del. Non se cambiou nada.",
  "shell.bucket.integrity_failed":
    "A copia descargada non superou as comprobacións. Non se cambiou nada neste servidor.",
  "shell.bucket.state_missing":
    "A copia da localización das copias de seguridade non garda os axustes cifrados do servidor anterior, polo que non se pode reconstruír a partir dela.",
  "shell.bucket.identity_unknown":
    "A copia da localización das copias de seguridade non indica a que negocio pertence, polo que non se pode restaurar. Non se cambiou nada neste servidor.",
  "shell.bucket.restore_failed":
    "Non se puido descargar a copia da localización das copias de seguridade.",
  "shell.bucket.request_failed":
    "A localización das copias de seguridade non respondeu ou rexeitou o acceso.",
  "shell.bucket.disk_full":
    "O disco deste servidor encheuse mentres se descargaba a copia. Non se cambiou nada neste servidor.",
  "shell.bucket.already_provisioning":
    "Este servidor está ocupado con outro paso da configuración e non atendeu a petición. Agarda a que remate e téntao de novo.",
  "shell.bucket.request_invalid": "O servidor rexeitou os datos.",
  "shell.cloud.other_version":
    "A copia creouse cunha versión diferente de Waitron. A versión deste servidor non pode restaurala.",
  "shell.cloud.unopenable":
    "Non se puido abrir esta copia. Está danada, ou a chave de cifrado de copias que Waitron Cloud garda para ela non a abre.",
  "shell.cloud.environment_mismatch": "Esta copia é dun local noutro modo.",
  "shell.cloud.unavailable": "A recuperación desde Cloud non está dispoñible.",
  "shell.cloud.restore_unavailable":
    "A recuperación desde Cloud non está dispoñible. Se aínda queda gardada unha restauración anterior, executarase cando arranque o servidor.",
  "shell.cloud.request_invalid": "O servidor rexeitou os datos.",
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
