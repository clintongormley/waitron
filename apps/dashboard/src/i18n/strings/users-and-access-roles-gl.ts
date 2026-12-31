import { NO_ACCESS_ROLE_NAMES } from "@waitron/shared";
import { galicianProfile } from "./profile-gl.js";
import { galicianSignInAndShell } from "./sign-in-shell-gl.js";

export const galicianUsersAndAccessRoles = {
  "action.delete": "Elimina",
  "action.delete_dialog": "Elimina…",
  "action.edit_dialog": "Edita…",
  "permission.payments.providers.manage.help":
    "Activa ou desactiva un provedor de pagamentos con tarxeta en «Módulos». Para abrir «Módulos» tamén precisas «Xestiona dispositivos e impresoras», que permite conectar e desconectar provedores.",
  "permission.payment.take.help":
    "Cobra e devolve pagamentos á tarxeta, cobra contas no punto de venda, reabre unha conta impresa ou pagada, ou pecha unha conta para cobrala máis tarde. O dispositivo tamén debe admitir a forma de pagamento.",
  "permission.sale.void.help":
    "Anula unha venda rexistrada ou o tícket dunha conta impresa na que non se serviu nada. Tamén autoriza rexistrar que un grupo marchou sen pagar. O resto do persoal pode pedirche que o aprobes co teu PIN.",
  "permission.sale.refund.help":
    "Devolve en efectivo un pagamento con tarxeta ou dun día anterior e rexistra devolucións noutro datáfono. Tamén permite rexistrar unha devolución feita fóra de Waitron, devolver o pagamento dunha reserva e comprobar ou rexistrar unha devolución pendente do provedor en «Comproba os pagamentos con tarxeta».",
  "permission.sale.rectify.help":
    "Autoriza emitir un tícket ou unha factura rectificativa. Unha devolución por pratos ou cortesía pode precisalo se supera o importe debido polos pratos cancelados ou se hai unha factura completa a nome do cliente. Devolver o pagamento require outro permiso.",
  "permission.order.custom_item.help":
    "Cobra no punto de venda algo que non está na carta, co nome e prezo que introduzas. Quen careza do permiso pode pedir a aprobación co PIN de quen o teña.",
  "permission.cash.drawer.help":
    "Abre un caixón manualmente desde o punto de venda ou «Impresoras». Queda rexistrado quen o pediu e quen o autorizou. Para usar «Impresoras» tamén precisas «Xestiona dispositivos e impresoras».",
  "permission.adjustment.apply.help":
    "Aplica descontos a artigos ou contas dentro dos límites do motivo e da conta. Para superalos, pide o PIN de quen teña «Aproba descontos».",
  "permission.adjustment.approve.help":
    "Aplica descontos por riba dos límites do motivo ou da conta e retira o cargo dun prato que a cociña xa comezou ou serviu. Tamén o podes autorizar co teu PIN para outras persoas. O motivo segue a determinar as accións dispoñibles.",
  "permission.report.view.help":
    "Consulta os informes de vendas, axustes e diferenzas de pagamento tras un traspaso no panel. En «Pedidos» e en «Busca un cliente», consulta todo o historial.",
  "permission.report.export.help":
    "Descarga as exportacións para a asesoría, as diferenzas de pagamento, as facturas e os rexistros da xornada doutras persoas. En «Pedidos», envía facturas por correo. Alí e en «Busca un cliente», consulta os enderezos usados. Tamén abre a declaración do IVE e «Envío á AEAT».",
  "permission.fiscal.view.help":
    "Consulta os datos do certificado fiscal e os avisos fiscais. Para instalar ou substituír un certificado precisas «Xestiona as copias de seguridade, as actualizacións e os certificados» e «Cambia a configuración do local».",
  "permission.invoice.inspect.help":
    "Busca, abre, descarga e imprime todas as facturas que emitiu o local para a Axencia Tributaria. Con este único permiso só se amosan «Facturas» e a configuración da propia conta.",
  "permission.fiscal.remedy.help":
    "Autoriza as correccións que ofrece «Envío á AEAT». Para abrir a páxina tamén precisas «Exporta informes». Tamén permite aceptar rexistros fiscais devoltos durante un traspaso entre servidores.",
  "permission.personal_data.export.help":
    "Descarga unha copia dos datos persoais doutra persoa en «Usuarios» ou os datos dun cliente en «Busca un cliente».",
  "permission.person.manage.help":
    "Edita nomes e datos de contacto en «Usuarios». Para cambiar PIN, accesos, invitacións ou estados de conta doutras persoas tamén precisas «Xestiona os permisos do persoal» e todos os permisos que teñan. Para cambiar o enderezo de correo tamén precisas «Cambia enderezos de correo doutras persoas».",
  "permission.person.admin.help":
    "Crea e edita roles de acceso, asígnaos ou retíraos en «Usuarios». Só podes cambiar ou asignar un rol se tes todos os permisos que concede.",
  "permission.person.email.help":
    "Cambia o enderezo de correo doutra persoa en «Usuarios». Tamén fan falta «Xestiona os datos do persoal», «Xestiona os permisos do persoal» e todos os permisos da persoa. Envíase un aviso ao enderezo anterior.",
  "permission.schedule.manage.help":
    "Planifica e publica o cadro de quendas. Xestiona os contratos, os perfís de regras, os roles do persoal, as persoas que os teñen, os cambios de quenda e as ausencias. Tamén podes cambiar os datos do horario do persoal en «Usuarios». Consulta as horas e os días de vacacións pendentes de cada persoa.",
  "permission.workforce.correct.help":
    "Revisa as preguntas sobre as fichaxes, propón cambios ou responde a eles e aproba as xornadas rematadas. Para aprobar as túas tamén precisas «Aproba a túa propia xornada».",
  "permission.workforce.self_approve.help":
    "Aproba as túas xornadas rematadas e os cambios nas túas horas. Tamén precisas «Corrixe as horas de traballo».",
  "permission.menu.manage.help":
    "Edita produtos, cartas, extras, opcións e imaxes de produtos. Publica cartas.",
  "permission.venue.view.help":
    "Consulta a configuración do local, as secuencias de pratos, o aspecto, os roles do persoal e os calendarios de persoal. Para cambialos precisas o permiso de edición correspondente.",
  "permission.venue.configure.help":
    "Cambia a configuración do local, os departamentos, os períodos de servizo, os planos, os perfís de dispositivo e o aspecto. Autoriza prolongar o servizo ou enviar pratos despois de rematar o seu período.",
  "permission.hardware.manage.help":
    "Rexistra dispositivos e axentes de impresión e xestiona impresoras e lectores de tarxetas. Conecta ou desconecta provedores de tarxetas e consulta os módulos do local en «Módulos».",
  "permission.purchase.manage.help":
    "Rexistra e revisa facturas de provedores en «Compras». Elimina alí unha factura que se introduciu por erro.",
  "permission.adjustment.manage.help":
    "Define os motivos de cancelación e os motivos e límites dos descontos en «Cancelacións e descontos». Aplicar ou aprobar descontos require permisos distintos.",
  "permission.booking.manage.help":
    "Crea reservas en «Reservas» e cámbiaas alí, en «Busca un cliente» ou en «Contas» nun punto de venda. En «Pedidos», consulta quen reservou a mesa. Senta os comensais, cancela unha reserva ou marca que se completou ou que non se presentaron. Se marcar que non se presentaron, cancelala ou devolver o seu pagamento corrixe o pagamento da reserva, necesita o permiso «Emite tíckets e facturas rectificativas».",
  "permission.system.manage.help":
    "Xestiona as copias de seguridade, as actualizacións, a conexión á nube e a wifi do servidor. Descarga os ficheiros de recuperación, reinicia o servidor, consulta os diagnósticos, xestiona os informes de problemas e exporta a configuración. Instala certificados fiscais (tamén precisas «Cambia a configuración do local») e volve probar os envíos fiscais. Define cantos días laborables pasan antes do peche mensual das horas. Para cambiar o reloxo ou o servidor de correo precisas «Xestiona servidores».",
  "permission.node.manage.help":
    "Prepara un servidor de reserva ou unha réplica, traspasa o servizo, asúmeo desde un servidor de reserva ou retira, borra ou restablece un servidor. Confirma ou corrixe o reloxo e cambia o servidor de correo. Para abrir «Estado do servidor» precisas «Xestiona as copias de seguridade, as actualizacións e os certificados». Para abrir «Correo electrónico» precisas «Xestiona os datos do persoal». A sección do servidor de correo tamén require «Xestiona as copias de seguridade, as actualizacións e os certificados».",
  "access_roles.reload": "Volve cargar",
  "access_roles.delete_message_one":
    "Unha persoa ten o rol {role}. Se o eliminas, deixará de telo.",
  "permission.payments.providers.manage": "Xestiona provedores de pagamento",
  "access_roles.title": galicianSignInAndShell["nav.access_roles"],
  "access_roles.add": "Engade un rol de acceso",
  "access_roles.name": "Nome",
  "access_roles.people": "Persoas",
  "access_roles.permissions": "Permisos",
  "access_roles.sales": "Vendas",
  "access_roles.reports": "Informes e impostos",
  "access_roles.people_area": "Persoas e quendas",
  "access_roles.needs": "Necesita {permissions}",
  "access_roles.on_count": "{count} de {total} activados",
  "access_roles.venue": "Local e sistema",
  "access_roles.admin_fixed": "O rol de administración sempre ten todos os permisos.",
  "access_roles.copy": "Copia o rol",
  "access_roles.copy_dialog": "Copia o rol…",
  "access_roles.copy_name": "Nome do novo rol",
  "access_roles.delete": "Elimina o rol",
  "access_roles.delete_question": "Queres eliminar {role}?",
  "access_roles.delete_message":
    "{count} persoas teñen o rol {role}. Se o eliminas, deixarán de telo.",
  "access_roles.load_error": "Non se puideron cargar os roles de acceso.",
  "access_roles.empty": "Non hai roles de acceso.",
  "access_roles.limited": "Só podes cambiar ou copiar un rol se tes todos os permisos que concede.",
  "access_roles.actions": "Accións do rol",
  "permission.payment.take": "Cobra pagamentos",
  "permission.sale.void": "Anula vendas",
  "permission.sale.refund": "Fai devolucións en efectivo",
  "permission.sale.rectify": "Emite tíckets e facturas rectificativas",
  "permission.order.custom_item": "Engade artigos fóra da carta",
  "permission.cash.drawer": "Abre caixóns",
  "permission.adjustment.apply": "Aplica descontos",
  "permission.adjustment.approve": "Aproba descontos",
  "permission.report.view": "Consulta informes",
  "permission.report.export": "Exporta informes",
  "permission.fiscal.view": "Consulta rexistros fiscais",
  "permission.invoice.inspect": "Consulta facturas para a Axencia Tributaria",
  "permission.fiscal.remedy": "Corrixe os envíos á AEAT",
  "permission.personal_data.export": "Exporta datos persoais",
  "permission.person.manage": "Xestiona os datos do persoal",
  "permission.person.admin": "Xestiona os permisos do persoal",
  "permission.person.email": "Cambia enderezos de correo doutras persoas",
  "permission.schedule.manage": "Xestiona o cadro de quendas",
  "permission.workforce.correct": "Corrixe as horas de traballo",
  "permission.staff_pay.manage": "Consulta e cambia os salarios e o custo de persoal",
  "permission.staff_pay.manage.help":
    "Consulta e cambia os salarios nos contratos. Tamén precisas «Xestiona o cadro de quendas».",
  "permission.workforce.self_approve": "Aproba a túa propia xornada",
  "permission.menu.manage": "Xestiona as cartas",
  "permission.venue.view": "Consulta a configuración do local",
  "permission.venue.configure": "Cambia a configuración do local",
  "permission.hardware.manage": "Xestiona dispositivos e impresoras",
  "permission.purchase.manage": "Xestiona compras",
  "permission.adjustment.manage": "Xestiona descontos",
  "permission.booking.manage": "Xestiona reservas",
  "permission.system.manage":
    "Xestiona as copias de seguridade, as actualizacións e os certificados",
  "permission.node.manage": "Xestiona servidores",
  "staff.invitation_captured": "A invitación vai camiño da caixa de entrada do servidor.",
  "staff.invitation_unconfigured":
    "Non se enviou a invitación porque o correo non está configurado.",
  "staff.invitation_reset_throttled":
    "Restableceuse o acceso e as invitacións anteriores xa non funcionan. Waitron non puido enviar outra invitación porque se solicitou unha no último minuto.",
  "staff.invitation_throttled":
    "Waitron non puido enviar outra invitación porque se solicitou unha no último minuto.",
  "staff.address_unavailable": "Esta persoa xa non está dispoñible.",
  "staff.title": galicianSignInAndShell["nav.staff"],
  "staff.add_user": "Engade un usuario",
  "staff.field_display_name": galicianProfile["person.display_name"],
  "staff.field_legal_name": "Apelidos, nome",
  "staff.field_role": "Roles de acceso",
  "staff.field_email": "Correo electrónico",
  "staff.field_status": "Estado",
  "staff.field_telephone": "Teléfono",
  "staff.credentials": "Formas de iniciar sesión",
  "staff.actions": "Accións",
  "staff.empty": "Aínda non hai usuarios.",
  "staff.search": "Busca usuarios",
  "staff.filter_role": "Roles de acceso",
  "staff.filter_status": "Estado",
  "staff.filter_all_roles": "Todos os roles",
  "staff.filter_current": "Actuais",
  "staff.loading": "Cargando os usuarios…",
  "staff.load_error": "Non se puideron cargar os usuarios.",
  "staff.filter_current_help_label": "Sobre os usuarios actuais",
  "staff.filter_current_help":
    "Os usuarios actuais inclúen as contas activas e as pendentes das persoas invitadas que aínda non remataron a configuración.",
  "staff.filter_all_statuses": "Calquera estado",
  "staff.badge_password": "Contrasinal",
  "staff.badge_totp": "TOTP",
  "staff.invitation_sent": "A invitación xa vai camiño da caixa de entrada da persoa.",
  "staff.data_copy_busy": "Preparando unha copia dos datos de {name}…",
  "staff.data_copy_not_permitted":
    "Esta conta xa non ten permiso de administración para descargar os datos de {name}. Ao iniciar sesión como administrador, péchase primeiro a sesión actual.",
  "staff.data_copy_not_found":
    "{name} figura nesta lista, pero non consta nos rexistros do servidor. É un fallo de Waitron. A lista volveuse cargar.",
  "staff.data_copy_not_found_unreloaded":
    "{name} figura nesta lista, pero non consta nos rexistros do servidor. É un fallo de Waitron.",
  "staff.reactivate_name_taken":
    "Non se puido reactivar a conta porque outra xa usa este nome. A exportación da xornada inclúe as horas de ambas as contas.",
  "staff.email_missing_needs_admin":
    "Non se enviou a invitación nin se gardou ningún cambio. Esta conta carece dun enderezo de correo e a túa conta non ten permiso para engadilo.",
  "person.new": "Engade un usuario",
  "person.name": "Nome",
  "person.no_access_role": NO_ACCESS_ROLE_NAMES["gl-ES"],
  "person.reload_job_roles": "Volve cargar",
  "person.job_roles": "Roles do persoal",
  "person.job_roles_hint":
    "Permiten asignar a persoa ao cadro de quendas e aos dispositivos que admiten eses roles.",
  "person.tips": "Participa nas propinas",
  "person.tip_departments": "Participa nas propinas de",
  "person.no_department": "Ningún departamento",
  "person.access_roles": "Roles de acceso — que pode facer",
  "person.email_help":
    "Neste enderezo recibirá a invitación e os correos para restablecer o contrasinal.",
  "person.email_help_label": "Sobre o enderezo de correo",
  "person.edit": "Edita o usuario",
  "person.save_role": "Garda o rol",
  "staff.email_settings": "Configuración do correo",
  "person.question_disable": "Desactivar a {name}?",
  "person.question_reset-pin": "Restablecer o PIN de {name}?",
  "person.question_reset-login": "Restablecer o acceso de {name}?",
  "person.question_reactivate": "Activar a {name} e enviarlle unha invitación?",
  "person.question_resend-invitation": "Enviar unha invitación nova a {name}?",
  "person.reset_pin": "Restablece o PIN",
  "person.open_contract": "Abre o contrato…",
  "person.reset_login": "Restablece o acceso",
  "person.disable": "Desactiva",
  "person.enable_and_invite": "Activa e envía unha invitación",
  "person.confirm_reset_login":
    "Isto elimina as formas actuais de iniciar sesión, pecha a sesión da persoa e envíalle unha nova invitación.",
  "person.confirm_reset_pin":
    "Isto elimina o PIN actual. A persoa non poderá usar o punto de venda ata que configure un novo.",
  "staff.disabled_email": "Este correo pertence a {name}, que ten a conta desactivada.",
  "person.confirm_disable":
    "Isto pecha a sesión da persoa, elimina todas as súas formas de iniciar sesión e retíraa de todas as listas de propinas.",
  "person.confirm_enable": "Isto deixa a conta como pendente e envía unha nova invitación.",
  "person.password": "Contrasinal",
  "person.set_password": "Define o contrasinal",
  "person.save_email": "Garda o enderezo",
  "person.resend_invitation": "Envía unha nova invitación",
  "person.download_data": "Descarga os seus datos",
};
