import type { startEn } from "./start.js";

export const startGl: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Déixao en branco para conservar o teu contrasinal.",
  "admin.pin.held_hint": "Déixao en branco para conservar o teu PIN.",
  "admin.cloud_expired":
    "Este servidor xa non ten os datos de administración que introduciches. Volve introducilos.",
  "cloud_sign_in.heading": "Conecta con Waitron Cloud",
  "cloud_sign_in.copy":
    "Inicia sesión ou crea unha conta para conectar este servidor cando gardes o local.",
  "cloud_sign_in.box": "Servidor",
  "cloud_sign_in.sign_in": "Inicia sesión en Waitron Cloud",
  "cloud_sign_in.skip": "Omite",
  "cloud_sign_in.error":
    "Non se completou o inicio de sesión en Waitron Cloud. Preme «Inicia sesión en Waitron Cloud» para volver tentalo ou «Omite» para continuar sen iniciar sesión.",
  "cloud_sign_in.expired":
    "A túa sesión en Waitron Cloud caducou. Preme «Inicia sesión en Waitron Cloud» para volver entrar.",
  "emergency.heading": "Inicia o local na nube",
  "emergency.authenticator":
    "Necesitas unha aplicación de autenticación configurada en Waitron antes de que fallase o servidor. Non podes configurala aquí.",
  "emergency.no_passkeys": "Aquí non se ofrecen claves de acceso.",
  "emergency.email": "Correo electrónico",
  "emergency.email_invalid": "Introduce un correo electrónico válido.",
  "emergency.password": "Contrasinal",
  "emergency.code": "Código do autenticador",
  "emergency.recovery_code": "Código de recuperación",
  "emergency.use_recovery": "Usa un código de recuperación",
  "emergency.use_authenticator": "Usa un código do autenticador",
  "emergency.sign_in": "Inicia sesión",
  "emergency.invalid": "O correo, o contrasinal ou o código son incorrectos.",
  "emergency.permission":
    "A túa conta non ten permiso para iniciar o local noutra máquina. Inicia sesión con outra conta.",
  "emergency.expired": "A túa sesión caducou e non se iniciou o local. Volve iniciar sesión.",
  "emergency.throttled":
    "Demasiados intentos de inicio de sesión. Agarda un minuto e téntao de novo.",
  "emergency.copy_failed": "Non se puido cargar esta copia.",
  "emergency.session_failed":
    "Esta páxina non puido comprobar se xa iniciaches sesión. Téntao de novo ou inicia sesión abaixo.",
  "emergency.waiting": "Aínda agardando por Waitron Cloud…",
  "emergency.unavailable": "Non se puido completar a solicitude. Téntao de novo.",
  "emergency.account": "Entra na conta do propietario en Cloud",
  "emergency.not_started":
    "Non se iniciou o local en Waitron Cloud. Aínda non se pode iniciar desde esta páxina.",
  "emergency.actor": "Sesión iniciada como {name}.",
  "emergency.stops": "Esta copia detense como máximo o",
  "emergency.sign_out": "Pecha sesión",
  "emergency.source_contact": "Último contacto de Cloud co servidor anterior:",
  "emergency.source_contact_unknown": "Descoñécese o último contacto co servidor anterior.",
  "emergency.status_unavailable":
    "Esta páxina non puido comprobar se Waitron Cloud pode iniciar este local. Téntao de novo.",
  "emergency.status_source_recent":
    "Waitron Cloud tivo contacto co servidor anterior hai pouco, polo que aínda non pode iniciar este local. Comproba se o servidor anterior segue funcionando.",
  "emergency.status_setting_off":
    "O arranque de emerxencia está desactivado neste local, polo que Waitron Cloud non pode inicialo.",
  "emergency.status_level_inactive":
    "Waitron Cloud non pode iniciar este local porque o arranque de emerxencia precisa dun plan Conectado activo.",
  "emergency.status_no_payment_method":
    "Waitron Cloud non pode iniciar este local porque o arranque de emerxencia precisa dun método de pagamento na conta de Cloud do propietario.",
  "emergency.status_not_provisioned": "Cloud aínda non pode iniciar este local.",
  "emergency.status_state_not_ready":
    "Waitron Cloud non puido comprobar se o arranque de emerxencia está dispoñible neste local. Preme «Volve comprobar».",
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
  "role.mirror.heading": "Engade un servidor de reserva",
  "role.mirror.copy": "Para un restaurante co servidor principal aínda en marcha.",
  "role.restore.heading": "Restaura desde unha copia de seguridade",
  "role.restore.copy": "Un ficheiro de copia de seguridade ou unha copia de Waitron Cloud.",
  "role.bucket.heading": "Restaura desde a miña localización das copias de seguridade",
  "role.bucket.copy": "As copias de seguridade do teu propio almacenamento.",
  "role.back": "Volve",
  "connect.heading": "Incorpórate ao servidor principal",
  "connect.intro":
    "Este servidor únese ao principal como servidor de reserva. Garda unha copia ao día dos datos do restaurante e pode tomar o relevo se falla o principal.",
  "connect.primary_url.label": "Enderezo do servidor principal",
  "connect.primary_url.refused":
    "Non se pode usar este enderezo. O enderezo do servidor principal necesita o seu nome e https://, por exemplo https://waitron.local. Non se acepta un enderezo IP da rede do local, como https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.back": "Volve",
  "connect.join": "Incorpórate",
  "connect.start_again": "Comeza de novo",
  "connect.no": "Non",
  "connect.try_again": "Téntao de novo",
  "connect.finish.bundle_fetch_failed":
    "Este servidor non puido obter do servidor principal unha copia dos datos do local que superase as comprobacións, polo que non se instalou nada. Asegúrate de que os dous servidores estean conectados e poidan comunicarse e preme «Téntao de novo».",
  "connect.confirm.bundle_fetch_failed":
    "Este servidor non recibiu unha resposta válida do servidor principal despois de premeres «Incorpórate». Asegúrate de que os dous servidores estean conectados e poidan comunicarse e volve premer «Incorpórate».",
  "connect.waiting.open_link": "Abre a páxina Servidores do servidor principal",
  "connect.waiting.open_after": " e escolle «Comproba» xunto á solicitude deste servidor.",
  "connect.waiting.lead": "O servidor principal amosa este código?",
  "connect.waiting.confirmed": "Agora escolle «Engade como reserva» no servidor principal.",
  "connect.waiting.time_left": "Tempo restante: {minutes} min",
  "connect.approved": "O servidor principal engadiu este servidor.",
  "connect.approved.finishing": "Este servidor está rematando a súa incorporación…",
  "connect.elsewhere":
    "A incorporación deste servidor comezou noutra páxina ou dispositivo, polo que esta páxina non pode amosar o código de incorporación. Continúa alí ou preme «Comeza de novo» para comezar aquí.",
  "connect.replaced":
    "Esta páxina xa non ten acceso á incorporación. Pode que rematase ou se substituíse desde outra páxina ou dispositivo, ou que este servidor se reiniciase. Preme «Comeza de novo» para obter outro código de incorporación.",
  "connect.ended.dismissed":
    "Rexeitouse a incorporación no servidor principal porque alguén descartou a solicitude ou premeu «Non». Preme «Comeza de novo» para volver solicitala.",
  "connect.ended.cancelled":
    "Cancelouse a incorporación, polo que este código xa non funciona e non se enviaron datos. Preme «Comeza de novo» para obter outro código.",
  "connect.ended.stopped":
    "O servidor principal non puido rematar de engadir este servidor, polo que non se instalou nada. Se este servidor aparece na páxina Servidores do servidor principal, escolle alí «Retira do local». Despois preme aquí «Comeza de novo».",
  "connect.ended.membership_full":
    "A lista de servidores do servidor principal está chea, polo que este servidor non se puido incorporar. Na páxina Servidores do servidor principal, escolle «Quita da lista» nun servidor retirado e despois preme aquí «Comeza de novo».",
  "connect.ended.unknown":
    "O servidor principal deu por rematada a incorporación, polo que este código xa non funciona e non se enviaron datos. Preme «Comeza de novo» para obter outro código.",
  "connect.ended.code_taken":
    "Outro servidor xa usa este código de incorporación. Preme «Comeza de novo» para obter outro.",
  "connect.ended.invalid":
    "O servidor principal non aceptou unha mensaxe deste servidor e deu por rematada a incorporación. Preme «Comeza de novo» para iniciar outra.",
  "connect.failed":
    "Interrompeuse a incorporación, polo que este código xa non funciona e non se enviaron datos. Preme «Comeza de novo» para obter outro código.",
  "connect.failed.not_found":
    "O servidor principal xa non ten a solicitude deste servidor porque caducou ou rematou, ou porque o servidor principal se reiniciou. Preme «Comeza de novo» para enviar outra.",
  "connect.failed.copy_invalid":
    "O servidor principal aprobou a incorporación, pero este servidor non puido usar a resposta e non se instalou nada. Preme «Comeza de novo» para volver tentalo.",
  "connect.refusal.join_invalid":
    "A incorporación non puido continuar porque un servidor non aceptou unha mensaxe do outro. Téntao de novo.",
  "connect.refusal.join_not_found":
    "O servidor principal xa non ten a solicitude deste servidor porque caducou ou rematou, ou porque o servidor principal se reiniciou. Volve iniciar a incorporación.",
  "connect.refusal.join_address_mismatch":
    "O servidor principal recibiu a solicitude desde un enderezo de rede distinto do deste servidor. Pode que outro dispositivo estea a retransmitir o tráfico. Conecta os dous servidores directamente á rede do local e téntao de novo.",
  "connect.refusal.join_code_taken":
    "Outro servidor xa usa este código de incorporación. Téntao de novo para obter outro.",
  "connect.refusal.join_full_address":
    "O servidor principal recibiu demasiadas solicitudes deste servidor no último minuto. Agarda un minuto e téntao de novo.",
  "connect.refusal.join_full_network":
    "O servidor principal recibiu demasiadas solicitudes de incorporación desta rede no último minuto. Agarda un minuto e téntao de novo.",
  "connect.refusal.join_full_listed":
    "Xa hai outros {max} servidores que solicitan incorporarse ao servidor principal, o máximo permitido. Responde ás solicitudes ou descártaas na páxina Servidores do servidor principal e téntao de novo.",
  "connect.refusal.join_full_recent":
    "O servidor principal recibiu {max} solicitudes de incorporación nos últimos {minutes} minutos, o máximo permitido. Tamén contan as solicitudes que xa remataron. Téntao de novo despois das {retryAt}.",
  "connect.refusal.join_waiting":
    "Este servidor xa solicitou a incorporación ou aínda está a rematar a solicitude anterior. Preme «Comeza de novo» para rematala e iniciar outra.",
  "connect.refusal.join_approving":
    "O servidor principal xa comezou a engadir este servidor, polo que xa non podes cancelar a incorporación aquí. Agarda a que esta páxina amose o resultado. Se despois este servidor aparece na páxina Servidores do servidor principal, escolle alí «Retira do local».",
  "connect.refusal.join_in_use":
    "Este servidor xa se está a incorporar desde outra páxina ou dispositivo. Continúa alí ou preme «Comeza de novo» para comezar aquí.",
  "connect.refusal.join_handle_invalid":
    "Esta páxina xa non ten acceso á incorporación e non pode rematala. Se continuaches noutra páxina ou dispositivo, remata alí. En caso contrario, volve iniciar a incorporación.",
  "connect.refusal.unreachable":
    "Este servidor non recibiu unha resposta válida do servidor principal neste enderezo. Comproba o enderezo, asegúrate de que os dous servidores estean conectados e poidan comunicarse e téntao de novo.",
  "connect.refusal.clocks_apart":
    "Este servidor non se puido incorporar porque hai polo menos 10 minutos de diferenza entre os reloxos dos servidores (o principal marca {primaryAt} e este, {standbyAt}). Corrixe o reloxo que estea mal e téntao de novo.",
  "connect.refusal.name_taken":
    "Este servidor escolleu un nome que xa usa outro servidor do local, polo que non se cambiou nada. Volve iniciar a incorporación e este servidor escollerá outro nome.",
  "connect.refusal.insecure":
    "Esta páxina non usa unha conexión segura, polo que este servidor non se pode incorporar desde aquí. Abre esta páxina nun enderezo que comece por https:// e téntao de novo.",
  "connect.refusal.adopt_incomplete":
    "Unha incorporación anterior deste servidor quedou a medias, polo que non se pode incorporar ata que o restablezas. Recarga esta páxina para restablecelo.",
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
    "Introduce as túas cartas, o teu persoal e os teus planos reais, e practica con pagamentos de proba. As vendas de práctica nunca se envían á AEAT.",
  "mode.live.heading": "Comeza un restaurante novo",
  "mode.live.copy":
    "Cada venda envíase á Axencia Tributaria (AEAT). Despois non poderás cambiar esta opción.",
  "mode.existing.heading": "Incorpórate a un restaurante ou recupérao",
  "mode.recover.heading": "Recupera un restaurante",
  "mode.confirm.heading": "Isto é permanente",
  "mode.confirm.warning":
    "Un restaurante novo envía cada venda á AEAT e NUNCA pode converterse nun de demostración: é permanente.",
  "mode.confirm.understand": "Entendo que non se pode desfacer",
  "mode.confirm.back": "Volve",
  "mode.confirm.button": "Comeza un restaurante novo",
  "admin.heading": "A túa conta",
  "admin.first_names.label": "Nome(s)",
  "admin.first_names.hint": "Como no teu documento",
  "admin.last_names.label": "Apelido(s)",
  "admin.last_names.hint": "Como no teu documento",
  "admin.display_name.label": "Nome visible",
  "admin.display_name.hint": "O nome que ven os teus compañeiros",
  "admin.email.label": "Correo electrónico",
  "admin.email.hint": "Para entrar e recuperar a túa conta",
  "admin.password.label": "Contrasinal",
  "admin.password.hint": "Para entrar no panel",
  "admin.pin.label": "PIN",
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
  "successor.unknown": "Se hai un servidor de substitución, está apagado permanentemente.",
  "successor.gone": "O servidor de substitución {id} está apagado permanentemente.",
  "old_box.wrote_at": "Un servidor deste restaurante seguía en marcha o {time}.",
  "old_box.still_running":
    "Pode que o outro servidor siga funcionando porque a hora da súa última actividade cambiou desde a última comprobación desta páxina. Asegúrate de que o outro servidor estea apagado antes de restaurar este como servidor principal.",
  "old_box.consequence": "Se os dous servidores rexistran vendas, non se pode desfacer.",
  "server_fields.legal_name":
    "Usa como máximo 120 caracteres e quita os caracteres ocultos que os rexistros da Axencia Tributaria non admiten. Adoita bastar con escribir o nome en lugar de pegalo.",
  "server_fields.tax_id": "Revisa o NIF. Un negocio novo necesita o seu.",
  "server_fields.taxpayer_domicile": "Introduce o domicilio fiscal completo do negocio.",
  "server_fields.day_cutover":
    "Iso non é unha hora do día. Introduce unha entre as 00:00 e as 23:59, por exemplo as 04:00.",
};
