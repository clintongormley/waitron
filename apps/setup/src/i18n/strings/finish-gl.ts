import { NEW_TAB_LINK_LABELS } from "@waitron/shared";
import {
  PACK_DOWNLOADED,
  PACK_WARNING,
  PACK_KEY_LABEL,
  SETUP_PACK_LEAD,
  SETUP_PACK_MODE,
} from "@waitron/recovery-pack/src/i18n/pack-words.js";
import type { finishEn } from "./finish.js";

export const finishGl: Record<keyof typeof finishEn, string> = {
  "mode_pill.demo": SETUP_PACK_MODE["gl-ES"].demo,
  "mode_pill.prepare": SETUP_PACK_MODE["gl-ES"].prepare,
  "mode_pill.live": SETUP_PACK_MODE["gl-ES"].live,
  "mode_pill.not_live": "Preparación ou demostración",
  "provisioning.heading": "Configurando este servidor",
  "provisioning.setting_up": "Configurando {legalName}",
  "provisioning.keep_open": "Mantén esta páxina aberta.",
  "provisioning.busy": "Configurando…",
  "provisioning.failed_heading": "Configuración",
  "provisioning.trust_help_link": "A axuda sobre o certificado e a conexión",
  "provisioning.trust_help_after":
    "ábrese nunha pestana nova. O que introduciches queda nesta pestana ata que a peches ou a recargues.",
  "provisioning.reset": "Restablece este servidor",
  "provisioning.retry": "Téntao de novo",
  "reset.heading": "Restablece este servidor",
  "reset.heading_resetting": "Restablecendo este servidor",
  "reset.explanation":
    "Borrarase deste servidor o que quedou da incorporación incompleta e reiniciarase para configuralo desde cero. O servidor principal non cambia e pode seguir amosándoo na lista.",
  "reset.remove_plain":
    "Para quitalo da lista, abre o panel do servidor principal e vai a Sistema → Servidores. No menú da fila deste servidor escolle «Retira do local». Abre de novo o menú e escolle «Quita da lista». Se a fila xa indica «Retirado», abonda con «Quita da lista». Faino antes de volver incorporar este servidor. Se non, engadirase unha segunda fila difícil de distinguir da primeira ou rexeitarase a incorporación se a lista está chea.",
  "reset.remove_before": "Para quitalo desa lista, abre a",
  "reset.servers_link": "páxina Servidores",
  "reset.remove_after":
    "do servidor principal e, no menú da fila deste servidor, escolle «Retira do local» e despois «Quita da lista» (só «Quita da lista» se a fila xa indica «Retirado»). Faino antes de volver incorporar este servidor. Se non, engadirase unha segunda fila difícil de distinguir da primeira ou rexeitarase a incorporación se a lista está chea.",
  "reset.find_address":
    "Na páxina Servidores do servidor principal, a fila deste servidor amosa este enderezo:",
  "reset.back": "Volve",
  "reset.submit": "Restablece este servidor",
  "reset.busy": "Restablecendo…",
  "reset.reload": "Volve cargar",
  "done.heading": "Configuración completada",
  "done.cloud_email_on": "Waitron Cloud envía os teus correos.",
  "done.cloud_email_off":
    "Waitron Cloud non está a enviar os correos deste local. Configura o teu propio servidor de correo para envialos.",
  "done.cloud_email_link": "Abre Sistema → Correo electrónico",
  "done.cloud_connected.connecting": "Conectando con Waitron Cloud…",
  "done.cloud_connected.yes": "Conectado a Waitron Cloud.",
  "done.cloud_connected.no":
    "Este servidor non puido conectar con Waitron Cloud. Esta páxina volverá comprobalo automaticamente.",
  "done.heading_rebuilt": "Reconstruído desde a túa copia de seguridade",
  "done.heading_restored": "Restaurado desde a túa copia de seguridade",
  "done.restored_open":
    "Quizais o servidor xa estea listo. Ábreo desde aquí; o navegador pode volver avisarte. Se non se abre, téntao de novo nuns minutos.",
  "done.restored_not_found":
    "Esta páxina segue sen atopar o servidor. Ábreo desde aquí. Se non se abre, comproba que estea acendido e conectado á rede.",
  "done.new_tab": NEW_TAB_LINK_LABELS.gl,
  "done.restarting":
    "O servidor estase a reiniciar. Esta páxina comproba se xa está dispoñible e amosará o Panel e o Punto de venda cando volva. Mantena aberta.",
  "provisioning.slow":
    "Está tardando máis do habitual. Mantén esta páxina aberta para que siga comprobándoo.",
  "provisioning.attention":
    "O servidor reiniciouse, pero aínda non pode cobrar. Mantén esta páxina aberta. A comprobación repítese automaticamente.",
  "done.slow_restart":
    "Está tardando máis do habitual. Restaurar unha copia de seguridade grande pode levar varios minutos. Mantén esta páxina aberta para que siga comprobándoo.",
  "done.extended_restart":
    "O servidor aínda non volveu. Comproba que o servidor estea acendido e conectado á rede. Despois abre {address} noutra pestana. Esta páxina seguirá comprobándoo.",
  "done.needs_attention":
    "O servidor volve estar dispoñible, pero aínda non pode cobrar. Esta páxina segue comprobándoo e amosará Panel e Punto de venda cando sexa posible.",
  "done.ready": "O servidor está listo. Ábreo desde aquí:",
  "done.start_failed":
    "O servidor non arrancou. Abre «Servidor» abaixo para ver por que e que podes facer.",
  "done.clock_needed": "O servidor está a agardar a que alguén confirme a súa hora para continuar.",
  "done.waiting_for_clock":
    "O servidor necesita que volvas confirmar a súa hora. Comproba que as dúas horas de abaixo son correctas e preme Confirma a hora. Se a hora do servidor está mal, preme Este dispositivo para poñela coa hora deste dispositivo.",
  "done.clock_confirmed": "Hora confirmada. Esta páxina avísache cando o servidor estea listo.",
  "done.clock.server_time": "Hora do servidor:",
  "done.clock.device_time": "Hora deste dispositivo:",
  "done.clock.confirm": "Confirma a hora",
  "done.clock.this_device": "Este dispositivo",
  "done.clock.on_box":
    "Esta páxina está aberta no propio servidor, polo que non pode comprobar a hora do servidor. Abre esta páxina nun teléfono, nunha tableta ou noutro ordenador.",
  "done.clock.set_refused":
    "O servidor non puido axustar a hora coa deste dispositivo. Comproba as dúas horas e téntao de novo.",
  "done.clock.key_refused":
    "O servidor non aceptou a chave mestra gardada nesta páxina, polo que non podes confirmar a hora aquí. Abre o enderezo do servidor nunha lapela nova e confirma a hora alí.",
  "done.clock.unanswered":
    "Esta páxina non puido obter as dúas horas do servidor, polo que aínda non podes confirmar a hora do servidor. Esta páxina volverá comprobalo automaticamente.",
  "done.link.till": "Punto de venda",
  "done.link.dashboard": "Panel",
  "done.link.server": "Servidor",
  "done.link.email": "Bandexa de correo",
  "done.devices.intro": "Como conectar de novo os dispositivos:",
  "done.devices.local":
    "Os dispositivos TPV e as pantallas de estación que se abriron en https://waitron.local volven conectarse automaticamente.",
  "done.devices.ip":
    "Os que se abriron nun enderezo IP (por exemplo, escaneando un código QR) hai que volver abrilos: vai a {trust} neste servidor, escanea o seu código QR e volve configurar o dispositivo.",
  "done.devices.print_agent":
    "Un axente de impresión neste servidor volve conectarse automaticamente. Se está noutro ordenador e se lle deu un enderezo IP, cambia o enderezo do servidor na páxina do axente, no porto 9110 dese ordenador.",
  "done.pack.replace":
    "Introduce o contrasinal de {email} para xerar unha chave mestra nova e un paquete de recuperación novo.",
  "done.pack.make": "Xera o paquete de recuperación",
  "done.pack.invalid": "Contrasinal incorrecto.",
  "done.pack.sign_out_failed":
    "Non se puido pechar a sesión e pode que siga aberta neste navegador. Preme «Pecha sesión» para volver tentalo.",
  "done.pack.expired":
    "A túa sesión caducou, polo que non se xerou o paquete de recuperación. Volve introducir o contrasinal.",
  "done.pack.permission": "Esta conta non ten permiso para xerar un paquete de recuperación.",
  "done.pack.heading": "Paquete de recuperación",
  "done.pack.lead": SETUP_PACK_LEAD["gl-ES"],
  "done.pack.warning": PACK_WARNING["gl-ES"],
  "done.pack.downloaded": PACK_DOWNLOADED["gl-ES"],
  "done.pack.key_name": PACK_KEY_LABEL["gl-ES"],
  "done.pack.download": "Descarga",
  "done.pack.print": "Imprime",
  "done.pack.copy": "Copia",
  "done.pack.copied": "Copiada.",
  "done.pack.copy_failed":
    "Non se copiou esta chave mestra. Selecciona a chave mestra nesta páxina e cópiaa ti.",
  "done.pack.print_failed":
    "O navegador bloqueou a impresión deste paquete de recuperación. Preme «Descarga» e despois imprime o ficheiro.",
  "done.pack.continue": "Continúa",
  "done.joining.heading": "Este servidor estase a incorporar",
  "done.joined.heading": "Este servidor xa se incorporou",
  "done.joining.status": "Incorporación en curso. Pode tardar uns minutos.",
  "done.joining.copy_waiting":
    "Incorporación en curso. Esperando a que o servidor principal envíe a súa copia dos datos do restaurante.",
  "done.joining.copy_restoring":
    "Incorporación en curso. Copiando os datos do restaurante desde o servidor principal. O servidor principal segue vendendo.",
  "done.joining.copy_ready":
    "Incorporación en curso. A copia está completa e este servidor estase a reiniciar.",
  "done.joining.copy_older":
    "Este servidor ten unha versión de Waitron máis antiga que a do servidor principal, polo que non se pode incorporar. Instala neste servidor a versión do servidor principal e volve incorporalo.",
  "done.joining.older_heading": "Este servidor non se pode incorporar",
  "done.joining.older_guide": "Como instalar Waitron",
  "done.joining.ended_heading": "O servidor principal retirou este servidor",
  "done.joining.ended_status":
    "Alguén escolleu «Retira do local» no servidor principal antes de que chegase a primeira copia dos datos do restaurante. Este servidor deixou de esperar e non será o servidor de reserva.",
  "done.joining.ended_help": "Abre a páxina Servidores do servidor principal.",
  "done.joining.lost_before":
    "Esta páxina xa non pode comunicarse con este servidor. Adoita ocorrer cando se reinicia para incorporarse ao local e pasa a usar o certificado de seguridade do restaurante, que este navegador non aceptou. A",
  "done.joining.lost_link": "páxina Servidores",
  "done.joining.lost_after":
    "do servidor principal amosa o estado deste servidor se figura na lista.",
  "done.task.done": "Feito",
  "done.task.in_progress": "En curso",
  "done.task.ended": "Terminado",
  "done.task.to_do": "Pendente",
  "done.task.join": "Incorpórate ao restaurante",
  "done.task.label": "Imprime o código QR deste servidor",
  "done.task.label_why":
    "Imprime o código QR e pégao neste servidor. Se o servidor principal falla, podes escanear o código QR cun punto de venda ou un móbil da rede do local para converter este servidor de reserva no novo servidor principal.",
  "done.label.why":
    "Imprime o código QR e pégao neste servidor. Cada servidor do restaurante ten un: se o servidor principal falla, escanea o código QR dun servidor de reserva cun punto de venda ou un móbil da rede do local para cambiar a ese servidor.",
  "done.label.print": "Imprime o código QR",
  "done.label.words":
    "Se o servidor principal falla, escanea isto cun punto de venda ou un móbil da rede do local",
  "done.label.qr_alt": "Código QR que abre a páxina de cambio deste servidor",
};
