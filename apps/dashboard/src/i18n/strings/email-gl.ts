import { galicianSignInAndShell } from "./sign-in-shell-gl.js";

export const galicianEmail = {
  "email.title": galicianSignInAndShell["nav.email"],
  "email.local_capture":
    "As mensaxes quedan gardadas neste servidor. Non se envía correo a través da internet pública.",
  "email.smtp":
    "Os correos das contas envíanse ás caixas de entrada dos destinatarios a través do servidor de correo configurado.",
  "email.cloud": "Waitron Cloud envía as invitacións e os correos para restablecer contrasinais.",
  "email.unconfigured":
    "O correo electrónico non está configurado. Non se poden entregar as invitacións nin os correos para restablecer contrasinais.",
  "email.empty": "Aínda non hai mensaxes capturadas.",
  "email.load_failed": "Non se puido cargar o correo.",
  "email.daily_report.load_error": "Non se puido cargar a configuración do informe diario.",
  "email.message_load_failed": "Non se puido cargar a mensaxe.",
  "email.pause.notice":
    "Waitron Cloud puxo en pausa o correo de pago porque se devolveron demasiadas mensaxes recentes ou se marcaron como correo lixo. Durante a pausa non pode enviar correos de pago, como facturas e informes diarios de vendas.",
  "email.pause.review":
    "Revisa os fallos de entrega de abaixo e escolle «Retoma o envío». Os enderezos bloqueados seguirán bloqueados.",
  "email.pause.operator":
    "Cloud avisa a persoa propietaria do local e avisa tamén a Waitron. Só Waitron pode levantar esta nova pausa tras revisala.",
  "email.pause.resume": "Retoma o envío",
  "email.pause.resumed": "Waitron Cloud retomou o envío.",
  "email.pause.failed": "Waitron Cloud non puido retomar o envío.",
  "email.retry.paused": "Waitron Cloud puxo en pausa o correo de pago. O correo non se enviou.",
  "email.failures.title": "Non se puido entregar",
  "email.failures.no_address": "Enderezo non dispoñible",
  "email.failures.empty": "Non houbo fallos de entrega nos últimos 31 días.",
  "email.failures.load_failed": "Non se puideron cargar os fallos de entrega.",
  "email.failures.more": "{count} máis nos últimos 31 días.",
  "email.failures.invoice": "Factura",
  "email.failures.collection_ready": "Pedido listo",
  "email.failures.daily_report": "Informe diario de vendas",
  "email.failures.attendance_question": "Falta a fichaxe de entrada ou de saída",
  "email.failures.monthly_hours_reminder": "Recordatorio mensual de horas",
  "email.failures.box_alert": "Aviso do servidor",
  "email.failures.hard_bounce": "O servidor de correo do destinatario rexeitou o enderezo",
  "email.failures.complaint": "O destinatario marcou a mensaxe como correo lixo",
  "email.failures.provider_suppressed": "O provedor de correo bloqueou o envío a este enderezo",
  "email.retry.open": "Volve tentar o envío",
  "email.retry.address": "Escribe o enderezo de correo completo",
  "email.retry.send": "Volve enviar",
  "email.retry.check_send": "Comproba e envía",
  "email.retry.sending": "Enviando…",
  "email.retry.invalid": "Escribe o enderezo de correo completo.",
  "email.retry.queued": "Waitron Cloud puxo o correo na cola de envío.",
  "email.retry.already_queued": "Waitron Cloud xa puxera o correo na cola de envío.",
  "email.retry.refused": "Waitron Cloud non puxo o correo na cola de envío.",
  "email.retry.blocked":
    "Waitron Cloud mantivo bloqueado este enderezo. Este intento non consumiu o desbloqueo dispoñible cada 30 días.",
  "email.retry.unknown":
    "Waitron Cloud non puido confirmar se puxo este correo en cola. Sen confirmación, Waitron espera 24 horas desde o intento anterior antes de poder enviar outra copia.",
  "email.retry.allowance_exhausted": "O local esgotou a súa cota de correo en Waitron Cloud.",
  "email.retry.cooldown_until":
    "Waitron Cloud pode desbloquear un enderezo unha vez cada 30 días. O seguinte desbloqueo estará dispoñible a partir de {date}.",
  "email.refresh": "Actualiza a caixa de entrada",
  "email.from": "De",
  "email.to": "Para",
  "email.open_link": "Abre a ligazón da conta",
  "email.settings.heading": "Servidor de correo",
  "email.settings.load_error": "Non se puido cargar a configuración do servidor de correo.",
  "email.cloud.enable": "Activa o correo do persoal en Cloud",
  "email.cloud.check": "Comproba o correo do persoal en Cloud",
  "email.cloud.approve":
    "Aproba o correo do persoal en Cloud. Volve aquí e escolle Comproba o correo do persoal en Cloud.",
  "email.cloud.on": "O correo do persoal en Cloud está activo.",
  "email.cloud.last_on":
    "O correo do persoal en Cloud estaba activo na última confirmación. Comproba o estado actual.",
  "email.cloud.admin_sign_out": "Se inicias sesión como administrador, pecharase a sesión actual.",
  "email.cloud.smtp":
    "O correo do persoal en Cloud está activo. Está en uso o teu servidor de correo.",
  "email.cloud.off": "O correo do persoal en Cloud aínda está desactivado.",
  "email.cloud.blocked": "O navegador non abriu a lapela de Waitron Cloud.",
  "email.cloud.unsupported":
    "Cloud non ofrece a aprobación do correo do persoal para este servidor.",
  "email.cloud.failed": "Non se puido contactar con Cloud ou confirmar o correo do persoal.",
  "email.daily_report.heading": `Correo diario de ${galicianSignInAndShell["nav.sales"]}`,
  "email.daily_report.hint": `Tras o peche automático, o correo mostra os totais do día e unha ligazón ao informe completo en ${galicianSignInAndShell["nav.sales"]}.`,
  "email.daily_report.enabled": "Envía o informe diario por correo",
  "email.daily_report.recipients": "Destinatarios (obrigatorio)",
  "email.daily_report.pick_recipient":
    "Escolle polo menos unha persoa con acceso a Vendas e cobramentos.",
  "email.daily_report.stale": "Esta configuración cambiou noutro lugar.",
  "email.settings.guide": "Axuda coa configuración do correo",
  "email.settings.remove_help": "Que pasa ao retirar o servidor de correo",
  "email.settings.remove": "Retira o servidor de correo",
  "email.settings.remove_question": "Queres retirar o servidor de correo?",
  "email.settings.remove_confirm": "Retira",
  "email.settings.prepare_save":
    "Ao gardar un servidor de correo, as invitacións e os correos para restablecer contrasinais enviaranse ás caixas de entrada dos destinatarios.",
  "email.settings.remove_capture":
    "O correo volverá quedar gardado na caixa de entrada de probas deste servidor.",
  "email.settings.remove_live":
    "Non se poderán enviar correos das contas nin facturas ata que configures outro servidor de correo. O local seguirá funcionando.",
  "email.settings.change": "Cambia o servidor de correo",
  "email.settings.set_up": "Configura o servidor de correo",
  "email.settings.cloud_invoices": "Waitron Cloud está configurado para enviar facturas.",
  "email.settings.unavailable":
    "Non se poden enviar facturas por correo mentres non haxa un servidor de correo configurado.",
  "email.settings.invalid_sender": "O enderezo de remitente gardado para as facturas non é válido.",
  "email.settings.captured":
    "Os correos das facturas quedan gardados neste servidor. Non se envían fóra del.",
  "email.settings.gateway": "As facturas por correo envíanse por este servidor de correo.",
  "email.settings.authentication": "Usa autenticación",
  "email.settings.server": "Servidor de correo",
  "email.settings.port": "Porto",
  "email.settings.port_hint": "p. ex., {port}",
  "email.settings.encryption": "Cifrado",
  "email.settings.user": "Usuario",
  "email.settings.password": "Contrasinal",
  "email.settings.password_help_label": "Axuda co contrasinal do correo",
  "email.settings.password_help":
    "Para Google Workspace, activa a verificación en dous pasos na túa conta de Google e crea un contrasinal de aplicación. Activa «Usa autenticación» e pega o contrasinal de aplicación no campo «Contrasinal». É posible que a configuración da túa organización bloquee os contrasinais de aplicación.",
  "email.settings.password_help_guide": "Usa un contrasinal de aplicación de Google Workspace",
  "email.settings.from": "Enderezo do remitente",
  "email.settings.server_error": "Escribe o nome do servidor de correo.",
  "email.settings.port_error": "Escribe un número de porto enteiro entre 1 e 65535.",
  "email.settings.encryption_error": "Escolle TLS ou STARTTLS.",
  "email.settings.user_error": "Escribe o usuario do servidor de correo.",
  "email.settings.password_error": "Escribe o contrasinal do servidor de correo.",
  "email.settings.from_error": "Escribe un enderezo de correo válido para o remitente.",
  "email.settings.fresh_authentication":
    "Volve escribir o usuario e o contrasinal para cambiar este servidor de correo autenticado.",
  "email.settings.test": "Envía unha proba ao teu correo",
  "email.settings.testing": "Enviando a proba…",
  "email.settings.test_help": "Axuda co resultado da proba",
  "email.settings.accepted":
    "O servidor de correo aceptou a mensaxe de proba. Comproba a túa caixa de entrada.",
};
