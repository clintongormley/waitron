import type { startEn } from "./start.js";

export const startGl: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Déixao en branco para conservar o teu contrasinal.",
  "admin.pin.held_hint": "Déixao en branco para conservar o teu PIN.",
  "admin.cloud_expired": "O servidor xa non conserva as túas credenciais de administrador.",
  "cloud_sign_in.heading": "Conecta con Waitron Cloud",
  "cloud_sign_in.copy":
    "Inicia sesión ou crea unha conta. Waitron conectará este servidor cando gardes o local.",
  "cloud_sign_in.sign_in": "Inicia sesión en Waitron Cloud",
  "cloud_sign_in.skip": "Omite",
  "cloud_sign_in.error": "Non se completou o inicio de sesión en Cloud.",
  "emergency.heading": "Inicia o local na nube",
  "emergency.authenticator":
    "Necesitas unha aplicación de autenticación configurada en Waitron antes de que fallase o servidor. Non podes configurala aquí.",
  "emergency.no_passkeys": "Aquí non se ofrecen chaves de acceso.",
  "emergency.email": "Correo electrónico",
  "emergency.email_invalid": "Introduce un correo electrónico válido.",
  "emergency.password": "Contrasinal",
  "emergency.code": "Código do autenticador",
  "emergency.recovery_code": "Código de recuperación",
  "emergency.use_recovery": "Usa un código de recuperación",
  "emergency.use_authenticator": "Usa un código do autenticador",
  "emergency.sign_in": "Inicia sesión",
  "emergency.invalid": "O correo, o contrasinal ou o código son incorrectos.",
  "emergency.permission": "O teu rol non permite iniciar o local noutro servidor.",
  "emergency.expired": "A túa sesión caducou. Non se iniciou nada.",
  "emergency.throttled": "Demasiados intentos de acceso.",
  "emergency.unavailable": "Non se puido completar a solicitude. Téntao de novo.",
  "emergency.account": "Entra na conta do propietario en Cloud",
  "emergency.not_started":
    "O local non se iniciou aquí. A declaración e a activación aínda non están dispoñibles.",
  "emergency.actor": "Sesión iniciada como {name}.",
  "emergency.stops": "Esta copia detense como máximo o",
  "emergency.sign_out": "Pecha sesión",
  "emergency.required": "Introduce este valor.",
  "emergency.loading": "Lendo esta copia…",
  "emergency.retry": "Téntao de novo",
  "emergency.source_contact": "Último contacto de Cloud co servidor anterior:",
  "emergency.source_contact_unknown": "Descoñécese o último contacto co servidor anterior.",
  "emergency.status_unavailable": "Non se puido consultar o estado en Cloud.",
  "emergency.status_source_recent": "Cloud detectou contacto recente co servidor anterior.",
  "emergency.status_setting_off": "O arranque de emerxencia está desactivado.",
  "emergency.status_level_inactive": "O arranque de emerxencia precisa dun plan Conectado activo.",
  "emergency.status_no_payment_method": "O arranque de emerxencia precisa dun método de pagamento.",
  "emergency.status_not_provisioned": "Cloud aínda non pode iniciar este local.",
  "emergency.status_state_not_ready":
    "Cloud non puido comprobar se o arranque de emerxencia está dispoñible.",
  "emergency.check_status": "Volve comprobar",
  "connection.heading": "É segura esta páxina?",
  "connection.check_address_bar": "Mira a barra de enderezos do teu navegador. Se pon",
  "connection.warning_words": "Non é seguro",
  "connection.install_before_continuing":
    ", instala o certificado deste servidor antes de continuar.",
  "connection.install_certificate": "Instala o certificado",
  "connection.checking": "Comprobando a conexión…",
  "connection.continue": "Continúa coa configuración",
  "connection.join": "Incorpórate ou recupera",
  "connection.join_hint": "Para incorporarte ou recuperar non fai falta o certificado.",
  "role.heading": "Incorpórate a un restaurante existente ou recupérao",
  "role.intro":
    "Restaura unha copia de seguridade neste servidor cando non haxa outro servidor funcionando con datos máis recentes do restaurante, ou reconstrúeo desde a copia continua do teu propio almacenamento cando o servidor anterior xa non estea. Unha réplica só pode sustituír ao servidor principal despois de incorporarse a un servidor principal en marcha.",
  "role.mirror.heading": "Engade un nodo réplica",
  "role.mirror.copy":
    "Este servidor incorpórase ao principal e garda unha copia dos datos do restaurante. Cando remata de incorporarse, pode sustituilo: cun traspaso desde a páxina Servidores do principal, ou cun cambio de emerxencia se o principal falla. Un servidor novo non pode incorporarse a un principal que xa non está: para recuperar o restaurante nese caso, escolle Restaura desde unha copia de seguridade ou Restaura desde a miña localización das copias de seguridade.",
  "role.restore.heading": "Restaura desde unha copia de seguridade",
  "role.restore.copy":
    "Recupera o restaurante neste servidor novo desde unha copia de seguridade cifrada de Waitron cando non haxa ningún outro servidor funcionando con datos máis recentes do restaurante.",
  "role.bucket.heading": "Restaura desde a miña localización das copias de seguridade",
  "role.bucket.copy":
    "Reconstrúe o restaurante neste servidor novo a partir da copia continua do teu propio almacenamento, cando o servidor anterior xa non estea. Necesitas os seus datos, as chaves de acceso e a chave mestra.",
  "role.back": "Volve",
  "connect.heading": "Incorpórate ao servidor principal",
  "connect.intro":
    "Este servidor incorpórase ao principal como reserva. Mantén unha copia actualizada dos datos do local para poder tomar o relevo se falla o principal ou cando escollas facer un traspaso programado.",
  "connect.primary_url.label": "Enderezo do servidor principal",
  "connect.primary_url.error": "Escribe o enderezo do servidor principal.",
  "connect.primary_url.refused":
    "Non se pode usar este enderezo. O enderezo do servidor principal necesita o seu nome e https://, por exemplo https://waitron.local. Non se acepta un enderezo IP da rede do local, como https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.back": "Volve",
  "connect.join": "Incorpórate",
  "connect.start_again": "Comeza de novo",
  "connect.no": "Non",
  "connect.try_again": "Téntao de novo",
  "connect.finish.bundle_fetch_failed":
    "Este servidor non puido obter do servidor principal unha copia que supere a comprobación, polo que non se instalou nada.",
  "connect.confirm.bundle_fetch_failed":
    "Este servidor non recibiu unha resposta útil do servidor principal ao solicitar a súa incorporación.",
  "connect.reading": "Comprobando a incorporación deste servidor…",
  "connect.waiting.open_link": "Abre a páxina Servidores do servidor principal",
  "connect.waiting.open_after": " e escolle «Comproba» xunto á solicitude deste servidor.",
  "connect.waiting.lead": "O servidor principal amosa este código?",
  "connect.waiting.confirmed": "Agora escolle «Engade como reserva» no servidor principal.",
  "connect.waiting.time_left": "Tempo restante: {minutes} min",
  "connect.approved": "O servidor principal engadiu este servidor.",
  "connect.approved.finishing": "Este servidor está rematando a súa incorporación…",
  "connect.elsewhere":
    "Iniciouse unha incorporación desde outra páxina ou dispositivo. Esta páxina non pode amosar o seu código.",
  "connect.replaced":
    "A incorporación desta páxina rematouse desde outra páxina ou dispositivo, polo que o seu código xa non é válido.",
  "connect.ended.dismissed":
    "No servidor principal descartouse esta solicitude ou respondeuse que Non.",
  "connect.ended.cancelled":
    "Esta solicitude cancelouse, polo que o seu código xa non é válido e non se enviou nada.",
  "connect.ended.stopped":
    "O servidor principal detívose a medias ao aprobar este servidor, polo que non se instalou nada.",
  "connect.ended.membership_full": "A lista de servidores do servidor principal está chea.",
  "connect.ended.unknown":
    "O servidor principal rematou esta solicitude, polo que o seu código xa non é válido e non se enviou nada.",
  "connect.ended.code_taken": "O código de incorporación xa está en uso.",
  "connect.ended.invalid": "O servidor principal non puido ler a solicitude deste servidor.",
  "connect.failed":
    "Esta incorporación detívose, polo que o seu código xa non é válido e non se enviou nada.",
  "connect.failed.not_found":
    "O servidor principal xa non ten esta solicitude: esgotouse o tempo ou reiniciouse.",
  "connect.failed.copy_invalid":
    "O servidor principal aprobou este servidor, pero a copia que enviou non superou a comprobación, polo que non se instalou nada.",
  "connect.refusal.join_invalid": "O servidor principal non puido ler a solicitude deste servidor.",
  "connect.refusal.join_not_found":
    "O servidor principal xa non ten esta solicitude: esgotouse o tempo ou reiniciouse.",
  "connect.refusal.join_address_mismatch":
    "O servidor principal recibiu a solicitude deste servidor desde un enderezo de rede que este servidor non ten, polo que algo na rede podería estar a redirixila.",
  "connect.refusal.join_code_taken": "O código de incorporación xa está en uso.",
  "connect.refusal.join_full_address":
    "O servidor principal recibiu demasiadas solicitudes desde o enderezo deste servidor no último minuto.",
  "connect.refusal.join_full_network":
    "O servidor principal recibiu demasiadas solicitudes de incorporación desde a rede no último minuto.",
  "connect.refusal.join_full_listed":
    "Xa hai outros {max} servidores pedindo unirse ao servidor principal.",
  "connect.refusal.join_full_recent":
    "O servidor principal recibiu {max} solicitudes de incorporación nos últimos {minutes} minutos, contando as que remataron con Non ou Comeza de novo, que a súa páxina Servidores xa non amosa. O límite libérase como tarde o {retryAt}.",
  "connect.refusal.join_waiting":
    "Este servidor xa está agardando para unirse, ou aínda está rematando a súa última solicitude.",
  "connect.refusal.join_approving":
    "O servidor principal xa está engadindo este servidor, polo que a solicitude non se pode rematar desde aquí.",
  "connect.refusal.join_in_use":
    "A incorporación deste servidor está aberta agora noutra páxina ou dispositivo.",
  "connect.refusal.join_handle_invalid":
    "Esta incorporación empezouse noutra páxina ou dispositivo, polo que esta páxina non pode rematala.",
  "connect.refusal.unreachable":
    "Este servidor non recibiu unha resposta útil do servidor principal nese enderezo.",
  "connect.refusal.clocks_apart":
    "Os reloxes dos dous servidores teñen máis de 10 minutos de diferenza (o principal marca {primaryAt}, este servidor {standbyAt}).",
  "connect.refusal.name_taken":
    "Este servidor escolleu un nome que xa usa outro servidor do local. Non se cambiou nada.",
  "connect.refusal.insecure":
    "Esta páxina non usa unha conexión segura, polo que este servidor non se unirá desde ela.",
  "connect.refusal.adopt_incomplete":
    "Unha incorporación anterior deste servidor detívose a medias.",
  "connect.refusal.generic": "Non se puido completar a solicitude. Téntao de novo.",
  "mode.heading": "Configura este servidor",
  "mode.other_box": "Xa hai outro servidor Waitron cun restaurante en marcha nesta rede.",
  "mode.join_spare.heading": "Engade como reserva",
  "mode.join_spare.copy":
    "Engade este servidor como reserva do restaurante que xa está en marcha. Pode tomar o relevo se o servidor principal falla.",
  "mode.others.heading": "Outras opcións",
  "mode.demo.heading": "Demostración",
  "mode.demo.copy":
    "Un servidor de práctica. Non se envía nada á AEAT, polo que podes exploralo e descartalo sen risco.",
  "mode.prepare.heading": "Prepara o teu restaurante",
  "mode.prepare.copy":
    "Introduce as túas cartas, o teu persoal e os teus planos reais, e practica con pagamentos de proba. Non se envía nada á AEAT.",
  "mode.live.heading": "Comeza un restaurante novo",
  "mode.live.copy":
    "Cada venda envíase á Axencia Tributaria (AEAT). Despois non poderás cambiar esta opción.",
  "mode.existing.heading": "Incorpórate a un restaurante ou recupérao",
  "mode.existing.copy":
    "Engade este servidor como reserva dun restaurante que xa está en marcha, ou recupera un desde unha copia de seguridade.",
  "mode.recover.heading": "Recupera un restaurante",
  "mode.recover.copy": "Recupera un restaurante desde unha copia de seguridade.",
  "mode.confirm.heading": "Isto é permanente",
  "mode.confirm.warning":
    "Un restaurante novo envía cada venda á AEAT e NUNCA pode converterse nun de demostración: é permanente.",
  "mode.confirm.understand": "Entendo que non se pode desfacer",
  "mode.confirm.back": "Volve",
  "mode.confirm.button": "Comeza un restaurante novo",
  "admin.heading": "A túa conta",
  "admin.intro":
    "Crea a conta que xestiona este servidor. Podes engadir máis persoas máis adiante.",
  "admin.first_names.label": "Nome(s)",
  "admin.first_names.error": "Introduce o teu nome ou nomes.",
  "admin.first_names.hint": "Como no teu documento",
  "admin.last_names.label": "Apelido(s)",
  "admin.last_names.error": "Introduce os teus apelidos.",
  "admin.last_names.hint": "Como no teu documento",
  "admin.display_name.label": "Nome visible",
  "admin.display_name.error": "Introduce o teu nome visible.",
  "admin.display_name.hint": "O nome que ven os teus compañeiros",
  "admin.email.label": "Correo electrónico",
  "admin.email.error": "Introduce o teu correo electrónico.",
  "admin.email.hint": "Para entrar e recuperar a túa conta",
  "admin.password.label": "Contrasinal",
  "admin.password.error": "Introduce o teu contrasinal.",
  "admin.password.hint": "Para entrar no panel",
  "admin.pin.label": "PIN",
  "admin.pin.error": "Introduce o teu PIN.",
  "admin.pin.hint": "Díxitos de acceso ao punto de venda",
  "admin.show_password": "Amosa o contrasinal",
  "admin.hide_password": "Oculta o contrasinal",
  "admin.password_shown": "Contrasinal visible",
  "admin.password_hidden": "Contrasinal oculto",
  "admin.show_pin": "Amosa o PIN",
  "admin.hide_pin": "Oculta o PIN",
  "admin.back": "Volve",
  "admin.next": "Seguinte",
  "successor.heading": "É posible que outro servidor tomase o relevo",
  "successor.reason":
    "Este servidor rexistrou un traspaso. Ao restaurar esta copia pérdese todo o traballo posterior.",
  "successor.gone": "O servidor de substitución {id} está apagado permanentemente.",
  "successor.problem": "Confirma que o servidor de substitución está apagado permanentemente.",
  "old_box.heading": "É posible que o servidor anterior siga funcionando",
  "old_box.problem": "Confirma que o servidor anterior está apagado permanentemente.",
  "old_box.wrote_at":
    "O servidor anterior escribiu na súa localización das copias de seguridade o {time}.",
  "old_box.unchecked":
    "O servidor non puido comprobar se o anterior segue escribindo na súa localización das copias de seguridade.",
  "old_box.consequence": "Se os dous servidores rexistran vendas, non se pode desfacer.",
  "old_box.gone": "O servidor anterior está apagado permanentemente.",
  "server_fields.legal_name":
    "Usa como máximo 120 caracteres e quita os caracteres ocultos que os rexistros da Axencia Tributaria non admiten. Adoita bastar con escribir o nome en lugar de pegalo.",
  "server_fields.tax_id": "Revisa o NIF. Un negocio novo necesita o seu.",
  "server_fields.taxpayer_domicile": "Introduce o domicilio fiscal completo do negocio.",
  "server_fields.day_cutover":
    "Iso non é unha hora do día. Introduce unha entre as 00:00 e as 23:59, por exemplo as 04:00.",
  "server_fields.series_code":
    "Usa só letras, números e os caracteres / _ . e - (ata 21 caracteres).",
};
