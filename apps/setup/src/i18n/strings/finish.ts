import { NEW_TAB_LINK_LABELS } from "@waitron/shared";
import {
  PACK_DOWNLOADED,
  PACK_WARNING,
  PACK_KEY_LABEL,
  SETUP_PACK_LEAD,
  SETUP_PACK_MODE,
} from "@waitron/recovery-pack/src/i18n/pack-words.js";
// The provisioning, reset and done screens, and the mode pill they share with the review screen.

export const finishEn = {
  "mode_pill.demo": SETUP_PACK_MODE["en"].demo,
  "mode_pill.prepare": SETUP_PACK_MODE["en"].prepare,
  "mode_pill.live": SETUP_PACK_MODE["en"].live,
  "mode_pill.not_live": "Preparation or demo",

  "provisioning.heading": "Provisioning this box",
  "provisioning.setting_up": "Setting up {legalName}",
  "provisioning.keep_open": "Keep this page open.",
  "provisioning.busy": "Provisioning…",
  "provisioning.failed_heading": "Provisioning",
  "provisioning.trust_help_link": "Certificate and connection help",
  "provisioning.trust_help_after":
    "opens in a new tab. Your entries stay in this tab until you close or reload it.",
  "provisioning.reset": "Reset this box",
  "provisioning.retry": "Try again",

  "reset.heading": "Reset this box",
  "reset.heading_resetting": "Resetting this box",
  "reset.explanation":
    "This reset acts on this box alone, removing what the half-finished join left and restarting it at a fresh setup. The main box may still list this box.",
  "reset.remove_plain":
    "To take it off that list, open the main box's dashboard, then System, then Servers, open this box's row menu and choose Remove from venue, then open the row menu again and choose Clear from list. If its row already says Removed, only Clear from list is needed. Do this before you join this box again: otherwise the new join adds a second row that is hard to tell apart from this one, or is refused if the list is full.",
  "reset.remove_before": "To take it off that list, open the main box's",
  "reset.servers_link": "Servers page",
  "reset.remove_after":
    "and, in this box's row menu, choose Remove from venue, then Clear from list (only Clear from list if the row already says Removed). Do this before you join this box again, or the new join adds a second row that is hard to tell apart from this one, or is refused if the list is full.",
  "reset.find_address": "On the main box's Servers page, this box's row shows this address:",
  "reset.back": "Back",
  "reset.submit": "Reset this box",
  "reset.busy": "Resetting…",
  "reset.reload": "Reload",

  "done.heading": "Setup complete",
  "done.cloud_email_on": "Waitron Cloud sends your emails.",
  "done.cloud_email_off":
    "Waitron Cloud isn't sending this venue's emails. Set up your own mail server to send them.",
  "done.cloud_email_link": "Open System → Email",
  "done.cloud_connected.connecting": "Connecting to Waitron Cloud…",
  "done.cloud_connected.yes": "Connected to Waitron Cloud.",
  "done.cloud_connected.no":
    "This box couldn't connect to Waitron Cloud. This page checks again automatically.",
  "done.heading_rebuilt": "Rebuilt from your backup",
  "done.heading_restored": "Restored from your backup",
  "done.restored_open":
    "The box may be ready now. Open it here; your browser may warn you again. If it does not open, try again in a few minutes.",
  "done.restored_not_found":
    "This page still cannot find the box. Open it here. If it does not open, check that it is switched on and connected to the network.",
  "done.new_tab": NEW_TAB_LINK_LABELS.en,
  "done.restarting":
    "The box is restarting. This page is checking for it and will show Dashboard and Point of Sale here when it is back. Keep it open.",
  "provisioning.slow":
    "This is taking longer than usual. Keep this page open so it can keep checking.",
  "provisioning.attention":
    "The box has restarted, but it can't take sales yet. Keep this page open: it checks again automatically.",
  "done.slow_restart":
    "This is taking longer than usual. Restoring a large backup can take several minutes. Keep this page open so it can keep checking.",
  "done.extended_restart":
    "The box has not come back yet. Check that the box is switched on and connected to the network. Then open {address} in a new tab. This page will keep checking.",
  "done.needs_attention":
    "The box is back but cannot take sales yet. This page keeps checking and will show Dashboard and Point of Sale once it can.",
  "done.ready": "The box is ready. Open it here:",
  "done.start_failed": "The box didn't start. Open Box below to see why and what you can do.",
  "done.clock_needed": "The box is waiting for somebody to confirm its time before it carries on.",
  "done.waiting_for_clock":
    "The box needs you to confirm its time again. Check that both times below are right, then press Confirm the time. If the box's time is wrong, press This device to set it from this device's time.",
  "done.clock_confirmed": "Time confirmed. This page shows when the box is ready.",
  "done.clock.server_time": "The box's time:",
  "done.clock.device_time": "This device's time:",
  "done.clock.confirm": "Confirm the time",
  "done.clock.this_device": "This device",
  "done.clock.on_box":
    "This page is open on the box itself, so it can't check the box's time. Open this page on a phone, a tablet or another computer.",
  "done.clock.set_refused":
    "The box couldn't set its time from this device. Check both times, then try again.",
  "done.clock.key_refused":
    "The box didn't accept the master key saved in this page, so its time can't be confirmed here. Open the box's address in a new tab and confirm its time there.",
  "done.clock.unanswered":
    "This page couldn't get both times from the box, so you can't confirm the box's time yet. This page checks again automatically.",
  "done.link.till": "Point of Sale",
  "done.link.dashboard": "Dashboard",
  "done.link.server": "Box",
  "done.link.email": "Email inbox",
  "done.devices.intro": "How to reconnect your devices:",
  "done.devices.local":
    "POS devices and station screens that were opened at https://waitron.local reconnect by themselves.",
  "done.devices.ip":
    "Any that were opened at an IP address (for example by scanning a QR code) must be opened again: go to {trust} on this box, scan its QR code, and set the device up again.",
  "done.devices.print_agent":
    "A print agent on this box reconnects by itself. If you gave an agent on another computer an IP address, change the box address on the agent’s page at port 9110 on that computer.",
  "done.pack.replace":
    "Enter the password for {email} to generate a new master key and a new recovery pack.",
  "done.pack.make": "Generate recovery pack",
  "done.pack.invalid": "Incorrect password",
  "done.pack.sign_out_failed":
    "Signing out failed, so this browser may still be signed in. Press Sign out to try again.",
  "done.pack.expired":
    "Your sign-in has expired, so the recovery pack wasn't generated. Enter your password again.",
  "done.pack.permission": "This account doesn't have permission to generate a recovery pack.",
  "done.pack.heading": "Recovery pack",
  "done.pack.lead": SETUP_PACK_LEAD["en"],
  "done.pack.warning": PACK_WARNING["en"],
  "done.pack.downloaded": PACK_DOWNLOADED["en"],
  "done.pack.key_name": PACK_KEY_LABEL["en"],
  "done.pack.download": "Download",
  "done.pack.print": "Print",
  "done.pack.copy": "Copy",
  "done.pack.copied": "Copied.",
  "done.pack.copy_failed":
    "This master key wasn't copied. Select the master key on this page, then copy it yourself.",
  "done.pack.print_failed":
    "Your browser blocked printing this recovery pack. Press Download, then print the file.",
  "done.pack.continue": "Continue",
  "done.joining.heading": "This box is joining",
  "done.joined.heading": "This box has joined",
  "done.joining.status": "Joining. This can take a few minutes.",
  "done.joining.copy_waiting":
    "Joining. Waiting for the main box to send its copy of the restaurant's data.",
  "done.joining.copy_restoring":
    "Joining. Copying the restaurant's data from the main box. The main box keeps selling.",
  "done.joining.copy_ready": "Joining. The copy is complete and this box is restarting.",
  "done.joining.copy_older":
    "This box has an older version of Waitron than the main box, so it can't join. Install the main box's version of Waitron on this box, then join again.",
  "done.joining.older_heading": "This box cannot join",
  "done.joining.older_guide": "How to set up Waitron",
  "done.joining.ended_heading": "The main box removed this box",
  "done.joining.ended_status": `Someone chose "Remove from venue" on the main box before the first copy of the restaurant's data arrived. This box has stopped waiting and will not become the spare.`,
  "done.joining.ended_help": "Open the Servers page on the main box.",
  "done.joining.lost_before":
    "This page can no longer reach this box. This usually happens after it restarts to join: it then uses the restaurant's own security certificate, which this browser has not accepted. The",
  "done.joining.lost_link": "Servers page",
  "done.joining.lost_after": "on the main box shows this box's status if it is listed.",
  "done.task.done": "Done",
  "done.task.in_progress": "In progress",
  "done.task.ended": "Ended",
  "done.task.to_do": "To do",
  "done.task.join": "Join the restaurant",
  "done.task.label": "Print the QR code for this box",
  "done.task.label_why":
    "Print the QR code and attach it to this box. If the main box fails, you can scan the QR code with a till or phone on the venue's network to promote this box from spare to be the new main box.",
  "done.label.why":
    "Print the QR code and attach it to this box. Every box in the restaurant has one: if the main box fails, scan the QR code on a spare with a till or phone on the venue's network to switch to that spare.",
  "done.label.print": "Print QR code",
  "done.label.words":
    "If the main box fails, scan this with any till or phone on the venue's network",
  "done.label.qr_alt": "QR code that opens this box's switch page",
} as const;

export const finishEs: Record<keyof typeof finishEn, string> = {
  "mode_pill.demo": SETUP_PACK_MODE["es"].demo,
  "mode_pill.prepare": SETUP_PACK_MODE["es"].prepare,
  "mode_pill.live": SETUP_PACK_MODE["es"].live,
  "mode_pill.not_live": "Preparación o demostración",

  "provisioning.heading": "Configurando este servidor",
  "provisioning.setting_up": "Configurando {legalName}",
  "provisioning.keep_open": "Mantén esta página abierta.",
  "provisioning.busy": "Configurando…",
  "provisioning.failed_heading": "Configuración",
  "provisioning.trust_help_link": "La ayuda sobre el certificado y la conexión",
  "provisioning.trust_help_after":
    "se abre en una pestaña nueva. Lo que has introducido se queda en esta pestaña hasta que la cierres o la recargues.",
  "provisioning.reset": "Restablecer este servidor",
  "provisioning.retry": "Volver a intentar",

  "reset.heading": "Restablecer este servidor",
  "reset.heading_resetting": "Restableciendo este servidor",
  "reset.explanation":
    "Esto elimina lo que la unión a medias dejó en este servidor y lo reinicia con una configuración desde cero. No se cambia nada en el servidor principal, así que puede que el principal siga mostrando este servidor en su lista.",
  "reset.remove_plain":
    "Para quitarlo de esa lista, abre el panel del servidor principal, luego Sistema y luego Servidores; abre el menú de la fila de este servidor y elige Retirar del local, y después vuelve a abrir el menú de la fila y elige Quitar de la lista. Si su fila ya dice Retirado, solo hace falta Quitar de la lista. Hazlo antes de volver a unir este servidor: si no, la nueva unión añade una segunda fila difícil de distinguir de esta, o se rechaza si la lista está llena.",
  "reset.remove_before": "Para quitarlo de esa lista, abre la",
  "reset.servers_link": "página Servidores",
  "reset.remove_after":
    "del principal y, en el menú de la fila de este servidor, elige Retirar del local y después Quitar de la lista (solo Quitar de la lista si la fila ya dice Retirado). Hazlo antes de volver a unir este servidor, o la nueva unión añade una segunda fila difícil de distinguir de esta, o se rechaza si la lista está llena.",
  "reset.find_address":
    "En la página Servidores del servidor principal, la fila de este servidor muestra esta dirección:",
  "reset.back": "Volver",
  "reset.submit": "Restablecer este servidor",
  "reset.busy": "Restableciendo…",
  "reset.reload": "Recargar",

  "done.heading": "Configuración completada",
  "done.cloud_email_on": "Waitron Cloud envía tus correos.",
  "done.cloud_email_off":
    "Waitron Cloud no está enviando los correos de este local. Configura tu propio servidor de correo para enviarlos.",
  "done.cloud_email_link": "Abrir Sistema → Correo",
  "done.cloud_connected.connecting": "Conectando con Waitron Cloud…",
  "done.cloud_connected.yes": "Conectado a Waitron Cloud.",
  "done.cloud_connected.no":
    "Este servidor no ha podido conectar con Waitron Cloud. Esta página vuelve a comprobarlo automáticamente.",
  "done.heading_rebuilt": "Reconstruido desde tu copia de seguridad",
  "done.heading_restored": "Restaurado desde tu copia de seguridad",
  "done.restored_open":
    "Puede que el servidor ya esté listo. Ábrelo desde aquí; el navegador puede volver a avisarte. Si no se abre, inténtalo de nuevo en unos minutos.",
  "done.restored_not_found":
    "Esta página sigue sin encontrar el servidor. Ábrelo desde aquí. Si no se abre, comprueba que esté encendido y conectado a la red.",
  "done.new_tab": NEW_TAB_LINK_LABELS.es,
  "done.restarting":
    "El servidor se está reiniciando. Esta página lo está comprobando y mostrará aquí Panel y Punto de venta cuando vuelva. Mantenla abierta.",
  "provisioning.slow":
    "Está tardando más de lo habitual. Mantén esta página abierta para que siga comprobándolo.",
  "provisioning.attention":
    "El servidor se ha reiniciado, pero todavía no puede cobrar. Mantén esta página abierta: vuelve a comprobarlo automáticamente.",
  "done.slow_restart":
    "Está tardando más de lo habitual. Restaurar una copia de seguridad grande puede llevar varios minutos. Mantén esta página abierta para que siga comprobándolo.",
  "done.extended_restart":
    "El servidor todavía no ha vuelto. Comprueba que el servidor esté encendido y conectado a la red. Luego abre {address} en otra pestaña. Esta página seguirá comprobándolo.",
  "done.needs_attention":
    "El servidor vuelve a estar disponible, pero todavía no puede cobrar. Esta página sigue comprobándolo y mostrará Panel y Punto de venta cuando pueda.",
  "done.ready": "El servidor está listo. Ábrelo desde aquí:",
  "done.start_failed":
    "El servidor no ha arrancado. Abre «Servidor» abajo para ver por qué y qué puedes hacer.",
  "done.clock_needed": "El servidor espera a que alguien confirme su hora para continuar.",
  "done.waiting_for_clock":
    "El servidor necesita que vuelvas a confirmar su hora. Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora. Si la hora del servidor está mal, pulsa Este dispositivo para ponerla con la hora de este dispositivo.",
  "done.clock_confirmed": "Hora confirmada. Esta página te avisa cuando el servidor esté listo.",
  "done.clock.server_time": "Hora del servidor:",
  "done.clock.device_time": "Hora de este dispositivo:",
  "done.clock.confirm": "Confirmar la hora",
  "done.clock.this_device": "Este dispositivo",
  "done.clock.on_box":
    "Esta página está abierta en el propio servidor, así que no puede comprobar la hora del servidor. Ábrela en un móvil, una tableta u otro ordenador.",
  "done.clock.set_refused":
    "El servidor no ha podido ponerse en hora con este dispositivo. Comprueba las dos horas y vuelve a intentarlo.",
  "done.clock.key_refused":
    "El servidor no ha aceptado la clave maestra guardada en esta página, así que su hora no se puede confirmar aquí. Abre la dirección del servidor en otra pestaña y confirma allí su hora.",
  "done.clock.unanswered":
    "Esta página no ha podido obtener las dos horas del servidor, así que todavía no puedes confirmar la hora. Esta página vuelve a comprobarlo automáticamente.",
  "done.link.till": "Punto de venta",
  "done.link.dashboard": "Panel",
  "done.link.server": "Servidor",
  "done.link.email": "Bandeja de correo",
  "done.devices.intro": "Cómo volver a conectar tus dispositivos:",
  "done.devices.local":
    "Los dispositivos TPV y las pantallas de estación que se abrieron en https://waitron.local se vuelven a conectar solos.",
  "done.devices.ip":
    "Los que se abrieron en una dirección IP (por ejemplo, escaneando un código QR) hay que volver a abrirlos: ve a {trust} en este servidor, escanea su código QR y vuelve a configurar el dispositivo.",
  "done.devices.print_agent":
    "Un agente de impresión en este servidor se vuelve a conectar solo. Si está en otro ordenador y se le dio una dirección IP, cambia la dirección del servidor en la página del agente, en el puerto 9110 de ese ordenador.",
  "done.pack.replace":
    "Introduce la contraseña de {email} para generar una clave maestra y un paquete de recuperación nuevos.",
  "done.pack.make": "Generar paquete de recuperación",
  "done.pack.invalid": "Contraseña incorrecta",
  "done.pack.sign_out_failed":
    "No se ha podido cerrar la sesión, así que puede que siga abierta en este navegador. Pulsa «Cerrar sesión» para volver a intentarlo.",
  "done.pack.expired":
    "Tu sesión ha caducado, así que el paquete de recuperación no se ha generado. Vuelve a introducir tu contraseña.",
  "done.pack.permission": "Esta cuenta no tiene permiso para generar un paquete de recuperación.",
  "done.pack.heading": "Paquete de recuperación",
  "done.pack.lead": SETUP_PACK_LEAD["es"],
  "done.pack.warning": PACK_WARNING["es"],
  "done.pack.downloaded": PACK_DOWNLOADED["es"],
  "done.pack.key_name": PACK_KEY_LABEL["es"],
  "done.pack.download": "Descargar",
  "done.pack.print": "Imprimir",
  "done.pack.copy": "Copiar",
  "done.pack.copied": "Copiada.",
  "done.pack.copy_failed":
    "Esta clave maestra no se ha copiado. Selecciona la clave maestra en esta página y cópiala tú.",
  "done.pack.print_failed":
    "El navegador ha bloqueado la impresión de este paquete de recuperación. Pulsa «Descargar» e imprime el archivo.",
  "done.pack.continue": "Continuar",
  "done.joining.heading": "Este servidor se está uniendo",
  "done.joined.heading": "Este servidor se ha unido",
  "done.joining.status": "Uniéndose. Puede tardar unos minutos.",
  "done.joining.copy_waiting":
    "Uniéndose. Esperando a que el servidor principal envíe su copia de los datos del restaurante.",
  "done.joining.copy_restoring":
    "Uniéndose. Copiando los datos del restaurante desde el servidor principal. El servidor principal sigue vendiendo.",
  "done.joining.copy_ready":
    "Uniéndose. La copia está completa y este servidor se está reiniciando.",
  "done.joining.copy_older":
    "Este servidor tiene una versión de Waitron más antigua que la del servidor principal, así que no se puede unir. Instala en este servidor la versión del servidor principal y vuelve a unirlo.",
  "done.joining.older_heading": "Este servidor no se puede unir",
  "done.joining.older_guide": "Cómo instalar Waitron",
  "done.joining.ended_heading": "El servidor principal ha retirado este servidor",
  "done.joining.ended_status":
    "Alguien eligió «Retirar del local» en el servidor principal antes de que llegara la primera copia de los datos del restaurante. Este servidor ha dejado de esperar y no será el servidor de reserva.",
  "done.joining.ended_help": "Abre la página Servidores del servidor principal.",
  "done.joining.lost_before":
    "Esta página ya no puede comunicarse con este servidor. Suele pasar después de que se reinicie para unirse: entonces usa el certificado de seguridad propio del restaurante, que este navegador no ha aceptado. La",
  "done.joining.lost_link": "página Servidores",
  "done.joining.lost_after":
    "del servidor principal muestra el estado de este servidor si figura en la lista.",
  "done.task.done": "Hecho",
  "done.task.in_progress": "En curso",
  "done.task.ended": "Terminado",
  "done.task.to_do": "Pendiente",
  "done.task.join": "Unirse al restaurante",
  "done.task.label": "Imprimir el código QR de este servidor",
  "done.task.label_why":
    "Imprime el código QR y pégalo en este servidor. Si el servidor principal falla, puedes escanear el código QR con una caja o un móvil de la red del local para convertir este servidor de reserva en el nuevo servidor principal.",
  "done.label.why":
    "Imprime el código QR y pégalo en este servidor. Cada servidor del restaurante tiene uno: si el servidor principal falla, escanea el código QR de un servidor de reserva con una caja o un móvil de la red del local para cambiar a ese servidor.",
  "done.label.print": "Imprimir código QR",
  "done.label.words":
    "Si el servidor principal falla, escanea esto con cualquier caja o móvil conectado a la red del local",
  "done.label.qr_alt": "Código QR que abre la página de cambio de este servidor",
};

export const finishCa: Record<keyof typeof finishEn, string> = {
  "mode_pill.demo": SETUP_PACK_MODE["ca-ES"].demo,
  "mode_pill.prepare": SETUP_PACK_MODE["ca-ES"].prepare,
  "mode_pill.live": SETUP_PACK_MODE["ca-ES"].live,
  "mode_pill.not_live": "Preparació o demostració",

  "provisioning.heading": "S’està configurant aquest servidor",
  "provisioning.setting_up": "S’està configurant {legalName}",
  "provisioning.keep_open": "Mantén aquesta pàgina oberta.",
  "provisioning.busy": "S’està configurant…",
  "provisioning.failed_heading": "Configuració",
  "provisioning.trust_help_link": "L’ajuda sobre el certificat i la connexió",
  "provisioning.trust_help_after":
    "s’obre en una pestanya nova. Les dades que has introduït es mantenen en aquesta pestanya fins que la tanquis o la tornis a carregar.",
  "provisioning.reset": "Restableix aquest servidor",
  "provisioning.retry": "Torna-ho a provar",

  "reset.heading": "Restableix aquest servidor",
  "reset.heading_resetting": "S’està restablint aquest servidor",
  "reset.explanation":
    "El restabliment només afecta aquest servidor. Esborra el que va deixar la incorporació a mig fer i el reinicia amb la configuració des de zero. El servidor principal pot continuar mostrant aquest servidor a la llista.",
  "reset.remove_plain":
    "Per treure’l de la llista, obre el tauler del servidor principal i ves a «Sistema → Servidors». Al menú de la fila d’aquest servidor, tria «Treu del local». Torna a obrir el menú i tria «Treu de la llista». Si la fila ja diu «Retirat», fes només el segon pas. Fes-ho abans de tornar a incorporar aquest servidor. Si no, la incorporació afegirà una segona fila difícil de distingir d’aquesta o es rebutjarà si la llista és plena.",
  "reset.remove_before": "Per treure’l de la llista, obre la",
  "reset.servers_link": "pàgina Servidors",
  "reset.remove_after":
    "del servidor principal. Al menú de la fila d’aquest servidor, tria «Treu del local». Torna a obrir el menú i tria «Treu de la llista». Si la fila ja diu «Retirat», fes només el segon pas. Fes-ho abans de tornar a incorporar aquest servidor. Si no, la incorporació afegirà una segona fila difícil de distingir d’aquesta o es rebutjarà si la llista és plena.",
  "reset.find_address":
    "A la pàgina Servidors del servidor principal, la fila d’aquest servidor mostra aquesta adreça:",
  "reset.back": "Enrere",
  "reset.submit": "Restableix aquest servidor",
  "reset.busy": "S’està restablint…",
  "reset.reload": "Torna a carregar",

  "done.heading": "Configuració completada",
  "done.cloud_email_on": "Waitron Cloud envia els teus correus.",
  "done.cloud_email_off":
    "Waitron Cloud no envia els correus d’aquest local. Configura el teu propi servidor de correu per enviar-los.",
  "done.cloud_email_link": "Obre Sistema → Correu electrònic",
  "done.cloud_connected.connecting": "S’està connectant amb Waitron Cloud…",
  "done.cloud_connected.yes": "Connectat a Waitron Cloud.",
  "done.cloud_connected.no":
    "Aquest servidor no s’ha pogut connectar a Waitron Cloud. Aquesta pàgina ho tornarà a comprovar automàticament.",
  "done.heading_rebuilt": "Reconstruït des de la còpia de seguretat",
  "done.heading_restored": "Restaurat des de la còpia de seguretat",
  "done.restored_open":
    "Potser el servidor ja està a punt. Obre’l aquí; el navegador et pot tornar a avisar. Si no s’obre, torna-ho a provar d’aquí a uns minuts.",
  "done.restored_not_found":
    "Aquesta pàgina encara no troba el servidor. Obre’l aquí. Si no s’obre, comprova que estigui encès i connectat a la xarxa.",
  "done.new_tab": NEW_TAB_LINK_LABELS.ca,
  "done.restarting":
    "El servidor es reinicia. Aquesta pàgina ho està comprovant i mostrarà aquí Tauler i Punt de venda quan torni a estar disponible. Mantén-la oberta.",
  "provisioning.slow":
    "Està trigant més del que és habitual. Mantén aquesta pàgina oberta perquè ho continuï comprovant.",
  "provisioning.attention":
    "El servidor s’ha reiniciat, però encara no pot cobrar. Mantén aquesta pàgina oberta. La comprovació es repeteix automàticament.",
  "done.slow_restart":
    "Està trigant més del que és habitual. Restaurar una còpia de seguretat gran pot trigar uns quants minuts. Mantén aquesta pàgina oberta perquè ho continuï comprovant.",
  "done.extended_restart":
    "El servidor encara no ha tornat. Comprova que el servidor estigui encès i connectat a la xarxa. Després obre {address} en una altra pestanya. Aquesta pàgina ho continuarà comprovant.",
  "done.needs_attention":
    "El servidor torna a estar disponible, però encara no pot cobrar. Aquesta pàgina ho continua comprovant i mostrarà Tauler i Punt de venda quan es pugui cobrar.",
  "done.ready": "El servidor està a punt. Obre’l aquí:",
  "done.start_failed":
    "El servidor no s’ha iniciat. Obre «Servidor» més avall per veure per què i què pots fer.",
  "done.clock_needed": "El servidor espera que algú en confirmi l’hora abans de continuar.",
  "done.waiting_for_clock":
    "El servidor necessita que tornis a confirmar l’hora. Comprova que totes dues hores siguin correctes i prem Confirma l’hora. Si l’hora del servidor és incorrecta, prem Aquest dispositiu per ajustar-la amb l’hora d’aquest dispositiu.",
  "done.clock_confirmed":
    "Hora confirmada. Aquesta pàgina t’indicarà quan el servidor estigui a punt.",
  "done.clock.server_time": "Hora del servidor:",
  "done.clock.device_time": "Hora d’aquest dispositiu:",
  "done.clock.confirm": "Confirma l’hora",
  "done.clock.this_device": "Aquest dispositiu",
  "done.clock.on_box":
    "Aquesta pàgina és oberta al mateix servidor i no pot comprovar-ne l’hora. Obre-la en un telèfon, una tauleta o un altre ordinador.",
  "done.clock.set_refused":
    "El servidor no ha pogut ajustar el rellotge amb l’hora d’aquest dispositiu. Comprova totes dues hores i torna-ho a provar.",
  "done.clock.key_refused":
    "El servidor no ha acceptat la clau mestra desada en aquesta pàgina i no se’n pot confirmar l’hora aquí. Obre l’adreça del servidor en una pestanya nova i confirma’n l’hora allà.",
  "done.clock.unanswered":
    "Aquesta pàgina no ha pogut obtenir totes dues hores del servidor i encara no en pots confirmar l’hora. La pàgina ho tornarà a comprovar automàticament.",
  "done.link.till": "Punt de venda",
  "done.link.dashboard": "Tauler",
  "done.link.server": "Servidor",
  "done.link.email": "Safata d’entrada",
  "done.devices.intro": "Com tornar a connectar els dispositius:",
  "done.devices.local":
    "Els dispositius TPV i les pantalles de les estacions que es van obrir a https://waitron.local es reconnecten automàticament.",
  "done.devices.ip":
    "Els dispositius que es van obrir amb una adreça IP, per exemple amb un codi QR, s’han de tornar a obrir. Ves a {trust} en aquest servidor, escaneja el codi QR i torna a configurar el dispositiu.",
  "done.devices.print_agent":
    "L’agent d’impressió d’aquest servidor es reconnecta automàticament. Si un agent d’un altre ordinador es va configurar amb una adreça IP, canvia l’adreça del servidor a la pàgina de l’agent, al port 9110 d’aquell ordinador.",
  "done.pack.replace":
    "Introdueix la contrasenya de {email} per generar una clau mestra nova i un paquet de recuperació nou.",
  "done.pack.make": "Genera el paquet de recuperació",
  "done.pack.invalid": "La contrasenya no és correcta.",
  "done.pack.sign_out_failed":
    "No s’ha pogut tancar la sessió i pot ser que continuï oberta en aquest navegador. Prem «Tanca la sessió» per tornar-ho a provar.",
  "done.pack.expired":
    "La sessió ha caducat i no s’ha generat el paquet de recuperació. Torna a introduir la contrasenya.",
  "done.pack.permission": "Aquest compte no té permís per generar un paquet de recuperació.",
  "done.pack.heading": "Paquet de recuperació",
  "done.pack.lead": SETUP_PACK_LEAD["ca-ES"],
  "done.pack.warning": PACK_WARNING["ca-ES"],
  "done.pack.downloaded": PACK_DOWNLOADED["ca-ES"],
  "done.pack.key_name": PACK_KEY_LABEL["ca-ES"],
  "done.pack.download": "Descarrega",
  "done.pack.print": "Imprimeix",
  "done.pack.copy": "Copia",
  "done.pack.copied": "S’ha copiat.",
  "done.pack.copy_failed":
    "No s’ha copiat aquesta clau mestra. Selecciona la clau mestra en aquesta pàgina i copia-la manualment.",
  "done.pack.print_failed":
    "El navegador ha bloquejat la impressió d’aquest paquet de recuperació. Prem «Descarrega» i imprimeix el fitxer.",
  "done.pack.continue": "Continua",
  "done.joining.heading": "El servidor s’està incorporant",
  "done.joined.heading": "El servidor s’ha incorporat",
  "done.joining.status": "El servidor s’està incorporant. Pot trigar uns minuts.",
  "done.joining.copy_waiting":
    "El servidor s’està incorporant. Espera que el servidor principal enviï la còpia de les dades del restaurant.",
  "done.joining.copy_restoring":
    "El servidor s’està incorporant. Es copien les dades del restaurant des del servidor principal, que continua fent vendes.",
  "done.joining.copy_ready":
    "El servidor s’està incorporant. La còpia s’ha completat i el servidor s’està reiniciant.",
  "done.joining.copy_older":
    "Aquest servidor té una versió de Waitron més antiga que la del servidor principal i no es pot incorporar. Instal·la la versió del servidor principal en aquest servidor i torna a incorporar-lo.",
  "done.joining.older_heading": "Aquest servidor no es pot incorporar",
  "done.joining.older_guide": "Com instal·lar Waitron",
  "done.joining.ended_heading": "El servidor principal ha retirat aquest servidor",
  "done.joining.ended_status":
    "Algú ha triat «Treu del local» al servidor principal abans que arribés la primera còpia de les dades del restaurant. Aquest servidor ha deixat d’esperar i no serà el servidor de reserva.",
  "done.joining.ended_help": "Obre la pàgina Servidors del servidor principal.",
  "done.joining.lost_before":
    "Aquesta pàgina ja no pot connectar-se al servidor. Sol passar quan es reinicia per incorporar-se, perquè aleshores fa servir el certificat de seguretat del restaurant i el navegador encara no l’ha acceptat. La",
  "done.joining.lost_link": "pàgina Servidors",
  "done.joining.lost_after":
    "del servidor principal mostra l’estat d’aquest servidor si figura a la llista.",
  "done.task.done": "Fet",
  "done.task.in_progress": "En curs",
  "done.task.ended": "Acabat",
  "done.task.to_do": "Pendent",
  "done.task.join": "Incorpora’t al restaurant",
  "done.task.label": "Imprimeix el codi QR d’aquest servidor",
  "done.task.label_why":
    "Imprimeix el codi QR i enganxa’l al servidor. Si falla el servidor principal, pots escanejar el codi amb una caixa o un mòbil de la xarxa del local perquè aquest servidor de reserva prengui el relleu.",
  "done.label.why":
    "Imprimeix el codi QR i enganxa’l al servidor. Cada servidor del restaurant en té un. Si el principal falla, escaneja el codi d’un servidor de reserva amb una caixa o un mòbil de la xarxa del local per passar a fer servir el de reserva.",
  "done.label.print": "Imprimeix el codi QR",
  "done.label.words":
    "Si el servidor principal falla, escaneja el codi amb una caixa o un mòbil de la xarxa del local",
  "done.label.qr_alt": "Codi QR que obre la pàgina per passar a fer servir aquest servidor",
};

export const finishValencia = {
  "done.pack.replace":
    "Introduïx la contrasenya de {email} per a generar una clau mestra nova i un paquet de recuperació nou.",
  "done.pack.permission": "Este compte no té permís per a generar un paquet de recuperació.",
  "provisioning.heading": "S’està configurant este servidor",
  "provisioning.keep_open": "Mantín esta pàgina oberta.",
  "provisioning.trust_help_after":
    "s’obri en una pestanya nova. Les dades que has introduït es mantenen en esta pestanya fins que la tanques o la tornes a carregar.",
  "provisioning.reset": "Restablix este servidor",
  "reset.heading": "Restablix este servidor",
  "reset.heading_resetting": "S’està restablint este servidor",
  "reset.explanation":
    "El restabliment només afecta este servidor. Esborra el que va deixar la incorporació a mitjan procés i el reinicia amb la configuració des de zero. El servidor principal pot continuar mostrant este servidor en la llista.",
  "reset.remove_plain":
    "Per a traure’l de la llista, obri el tauler del servidor principal i ves a «Sistema → Servidors». En el menú de la fila d’este servidor, tria «Trau del local». Torna a obrir el menú i tria «Trau de la llista». Si la fila ja diu «Retirat», fes només el segon pas. Fes-ho abans de tornar a incorporar este servidor. Si no, la incorporació afegirà una segona fila difícil de distingir d’esta o es rebutjarà si la llista està plena.",
  "reset.remove_before": "Per a traure’l de la llista, obri la",
  "reset.remove_after":
    "del servidor principal. En el menú de la fila d’este servidor, tria «Trau del local». Torna a obrir el menú i tria «Trau de la llista». Si la fila ja diu «Retirat», fes només el segon pas. Fes-ho abans de tornar a incorporar este servidor. Si no, la incorporació afegirà una segona fila difícil de distingir d’esta o es rebutjarà si la llista està plena.",
  "reset.find_address":
    "En la pàgina Servidors del servidor principal, la fila d’este servidor mostra esta adreça:",
  "reset.submit": "Restablix este servidor",
  "done.cloud_email_link": "Obri Sistema → Correu electrònic",
  "done.restored_open":
    "Potser el servidor ja està a punt. Obri’l ací; el navegador et pot tornar a avisar. Si no s’obri, torna-ho a provar d’ací a uns minuts.",
  "done.restored_not_found":
    "Esta pàgina encara no troba el servidor. Obri’l ací. Si no s’obri, comprova que estiga encés i connectat a la xarxa.",
  "done.new_tab": NEW_TAB_LINK_LABELS.valencia,
  "done.restarting":
    "El servidor es reinicia. Esta pàgina ho està comprovant i mostrarà ací Tauler i Punt de venda quan torne a estar disponible. Mantín-la oberta.",
  "provisioning.slow":
    "Està tardant més del que és habitual. Mantín esta pàgina oberta perquè ho continue comprovant.",
  "provisioning.attention":
    "El servidor s’ha reiniciat, però encara no pot cobrar. Mantín esta pàgina oberta. La comprovació es repetix automàticament.",
  "done.slow_restart":
    "Està tardant més del que és habitual. Restaurar una còpia de seguretat gran pot tardar uns quants minuts. Mantín esta pàgina oberta perquè ho continue comprovant.",
  "done.extended_restart":
    "El servidor encara no ha tornat. Comprova que el servidor estiga encés i connectat a la xarxa. Després obri {address} en una altra pestanya. Esta pàgina ho continuarà comprovant.",
  "done.needs_attention":
    "El servidor torna a estar disponible, però encara no pot cobrar. Esta pàgina ho continua comprovant i mostrarà Tauler i Punt de venda quan es puga cobrar.",
  "done.ready": "El servidor està a punt. Obri’l ací:",
  "done.start_failed":
    "El servidor no s’ha iniciat. Obri «Servidor» més avall per a vore per què i què pots fer.",
  "done.clock_needed": "El servidor espera que algú en confirme l’hora abans de continuar.",
  "done.waiting_for_clock":
    "El servidor necessita que tornes a confirmar l’hora. Comprova que les dos hores siguen correctes i prem Confirma l’hora. Si l’hora del servidor és incorrecta, prem Este dispositiu per a ajustar-la amb l’hora d’este dispositiu.",
  "done.clock_confirmed": "Hora confirmada. Esta pàgina t’indicarà quan el servidor estiga a punt.",
  "done.clock.device_time": "Hora d’este dispositiu:",
  "done.clock.this_device": "Este dispositiu",
  "done.clock.on_box":
    "Esta pàgina és oberta al mateix servidor i no pot comprovar-ne l’hora. Obri-la en un telèfon, una tauleta o un altre ordinador.",
  "done.clock.set_refused":
    "El servidor no ha pogut ajustar el rellotge amb l’hora d’este dispositiu. Comprova totes dos hores i torna-ho a provar.",
  "done.clock.key_refused":
    "El servidor no ha acceptat la clau mestra guardada en esta pàgina i no se’n pot confirmar l’hora ací. Obri l’adreça del servidor en una pestanya nova i confirma’n l’hora allí.",
  "done.clock.unanswered":
    "Esta pàgina no ha pogut obtindre totes dos hores del servidor i encara no en pots confirmar l’hora. La pàgina ho tornarà a comprovar automàticament.",
  "done.devices.intro": "Com tornar a connectar els dispositius:",
  "done.devices.ip":
    "Els dispositius que es van obrir amb una adreça IP, per exemple amb un codi QR, s’han de tornar a obrir. Ves a {trust} en este servidor, escaneja el codi QR i torna a configurar el dispositiu.",
  "done.devices.print_agent":
    "L’agent d’impressió d’este servidor es reconnecta automàticament. Si un agent d’un altre ordinador es va configurar amb una adreça IP, canvia l’adreça del servidor en la pàgina de l’agent, en el port 9110 d’aquell ordinador.",
  "done.pack.lead": SETUP_PACK_LEAD["ca-ES-valencia"],
  "done.pack.warning": PACK_WARNING["ca-ES-valencia"],
  "done.pack.print": "Imprimix",
  "done.pack.copy_failed":
    "No s’ha copiat esta clau mestra. Selecciona la clau mestra en esta pàgina i copia-la manualment.",
  "done.joining.copy_waiting":
    "El servidor s’està incorporant. Espera que el servidor principal envie la còpia de les dades del restaurant.",
  "done.joining.copy_older":
    "Este servidor té una versió de Waitron més antiga que la del servidor principal i no es pot incorporar. Instal·la la versió del servidor principal en este servidor i torna a incorporar-lo.",
  "done.joining.older_heading": "Este servidor no es pot incorporar",
  "done.joining.ended_heading": "El servidor principal ha retirat este servidor",
  "done.joining.ended_status":
    "Algú ha triat «Trau del local» en el servidor principal abans que arribara la primera còpia de les dades del restaurant. Este servidor ha deixat d’esperar i no serà el servidor de reserva.",
  "done.joining.ended_help": "Obri la pàgina Servidors del servidor principal.",
  "done.joining.lost_before":
    "Esta pàgina ja no pot connectar-se al servidor. Sol passar quan es reinicia per a incorporar-se, perquè llavors fa servir el certificat de seguretat del restaurant i el navegador encara no l’ha acceptat. La",
  "done.joining.lost_after":
    "del servidor principal mostra l’estat d’este servidor si figura en la llista.",
  "done.task.label": "Imprimix el codi QR d’este servidor",
  "done.task.label_why":
    "Imprimix el codi QR i apega’l al servidor. Si falla el servidor principal, pots escanejar el codi amb una caixa o un mòbil de la xarxa del local perquè este servidor de reserva prenga el relleu.",
  "done.label.why":
    "Imprimix el codi QR i apega’l al servidor. Cada servidor del restaurant en té un. Si el principal falla, escaneja el codi d’un servidor de reserva amb una caixa o un mòbil de la xarxa del local per a passar a fer servir el de reserva.",
  "done.label.print": "Imprimix el codi QR",
  "done.label.qr_alt": "Codi QR que obri la pàgina per a passar a fer servir este servidor",
  "done.cloud_email_off":
    "Waitron Cloud no envia els correus d’este local. Configura el teu propi servidor de correu per a enviar-los.",
  "done.cloud_connected.no":
    "Este servidor no s’ha pogut connectar a Waitron Cloud. Esta pàgina ho tornarà a comprovar automàticament.",
  "done.pack.sign_out_failed":
    "No s’ha pogut tancar la sessió i pot ser que continue oberta en este navegador. Prem «Tanca la sessió» per a tornar-ho a provar.",
  "done.pack.print_failed":
    "El navegador ha bloquejat la impressió d’este paquet de recuperació. Prem «Descarrega» i imprimix el fitxer.",
} satisfies Partial<typeof finishCa>;
