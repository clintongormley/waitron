// The provisioning, reset and done screens, and the mode pill they share with the review screen.

export const finishEn = {
  "mode_pill.demo": "Demo",
  "mode_pill.prepare": "Preparation",
  "mode_pill.live": "Live",

  "provisioning.heading": "Provisioning this box",
  "provisioning.setting_up": "Setting up {legalName}",
  "provisioning.keep_open": "Keep this page open.",
  "provisioning.busy": "Provisioning…",
  "provisioning.failed_heading": "Provisioning",
  "provisioning.trust_help_before":
    "If the browser shows a certificate warning, or this page will not connect,",
  "provisioning.trust_help_link": "open certificate and connection help",
  "provisioning.trust_help_after":
    "in a new tab. Your entries stay in this tab until you close or reload it.",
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
  "done.cloud_staff_email_unavailable":
    "Waitron Cloud staff email could not be confirmed. Once the box is ready, choose Set up mail server. To try Cloud again, choose Enable Cloud staff email, then Check Cloud staff email.",
  "done.cloud_staff_email_link": "Open System → Email",
  "done.heading_rebuilt": "Rebuilt from your backup",
  "done.heading_restored": "Restored from your backup",
  "done.restarting":
    "The box is restarting. This page is checking for it and will show Dashboard and Point of Sale here when it is back. Keep it open.",
  "done.slow_restart":
    "This is taking longer than usual. Restoring a large backup can take several minutes. Keep this page open so it can keep checking.",
  "done.extended_restart":
    "The box has not come back yet. Check that the box is switched on and connected to the network. Then open {address} in a new tab. This page will keep checking.",
  "done.needs_attention":
    "The box is back but cannot take sales yet. Open its page below to see why and what to do. This page keeps checking and will show Dashboard and Point of Sale once it can.",
  "done.ready": "The box is ready. Open it here:",
  "done.start_failed": "The box did not start. Open it to see what went wrong and what you can do:",
  "done.waiting_for_clock":
    "Before it creates the new invoice series, the box needs you to confirm its time again. Check that both times below are right, then press Confirm the time. If the box's time is wrong, press This device to set it from this device's time.",
  "done.clock_confirmed": "Time confirmed. This page shows when the box is ready.",
  "done.clock.server_time": "The box's time:",
  "done.clock.device_time": "This device's time:",
  "done.clock.confirm": "Confirm the time",
  "done.clock.this_device": "This device",
  "done.clock.on_box":
    "This screen is on the box itself, so its time does not count. Open this page on a phone, computer or till on the venue's network.",
  "done.clock.set_refused":
    "The box could not set its clock from this device. Check this device's date and time, then press This device again.",
  "done.clock.key_refused":
    "The box did not accept the master key this page holds. Open any of the box's pages on a phone, computer or till on the venue's network and enter the selected backup's master key there.",
  "done.clock.unanswered":
    "This page could not get the two times from the box, so Confirm the time and This device stay off. Keep this page open: it asks the box again by itself.",
  "done.description.dashboard":
    "Set up your menu, staff, devices and settings, and see your sales.",
  "done.description.till": "Take orders and payments.",
  "done.description.email": "Read Demo account emails, such as invitations and password resets.",
  "done.description.server": "Its page has a button to try starting it again.",
  "done.link.till": "Point of Sale",
  "done.link.dashboard": "Dashboard",
  "done.link.server": "Box",
  "done.link.email": "Email inbox",
  "done.devices.intro": "How to reconnect your devices:",
  "done.devices.local":
    "POS devices and station screens that were opened at https://waitron.local reconnect by themselves.",
  "done.devices.ip":
    "Any that were opened at an IP address (for example by scanning a QR code) must be opened again: go to {trust} on this box, scan its QR code, and set the device up again.",
  "done.devices.trust_new_tab": "{address} (opens in a new tab)",
  "done.devices.print_agent":
    "A print agent on this box reconnects by itself. If you gave an agent on another computer an IP address, change the box address on the agent’s page at port 9110 on that computer.",
  "done.pack.heading": "Recovery pack",
  "done.pack.lead":
    "Download, print or copy the master key, then keep it somewhere safe, away from this box.",
  "done.pack.warning": "This is the only time the master key is shown.",
  "done.pack.key_name": "Master key · {name}",
  "done.pack.download": "Download",
  "done.pack.print": "Print",
  "done.pack.copy": "Copy",
  "done.pack.copied": "Copied.",
  "done.pack.copy_failed": "Copy did not work. Use Download or Print, or write the key down.",
  "done.pack.print_failed": "Your browser blocked printing. Use Download instead.",
  "done.pack.continue": "Continue",
  "done.joining.heading": "This box is joining",
  "done.joined.heading": "This box has joined",
  "done.joining.status": "Joining. This can take a few minutes.",
  "done.joining.copy_waiting":
    "Joining. Waiting for the main box to send its copy of the restaurant's data.",
  "done.joining.copy_restoring":
    "Joining. Copying the restaurant's data from the main box. The main box keeps selling.",
  "done.joining.copy_ready": "Joining. The copy is complete and this box is restarting.",
  "done.joining.ended_heading": "The main box removed this box",
  "done.joining.ended_status": `Someone chose "Remove from venue" on the main box before the first copy of the restaurant's data arrived. This box has stopped waiting and will not become the spare.`,
  "done.joining.ended_help": "Open the Servers page on the main box.",
  "done.joining.lost_before":
    "This page can no longer reach this box. This usually happens after it restarts to join: it then uses the restaurant's own security certificate, which this browser has not accepted. To check, open the main box's",
  "done.joining.lost_link": "Servers page",
  "done.joining.lost_after": "and look at this box's row.",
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
  "mode_pill.demo": "Demostración",
  "mode_pill.prepare": "Preparación",
  "mode_pill.live": "En vivo",

  "provisioning.heading": "Configurando este servidor",
  "provisioning.setting_up": "Configurando {legalName}",
  "provisioning.keep_open": "Mantén esta página abierta.",
  "provisioning.busy": "Configurando…",
  "provisioning.failed_heading": "Configuración",
  "provisioning.trust_help_before":
    "Si el navegador muestra un aviso de certificado, o esta página no conecta,",
  "provisioning.trust_help_link": "abre la ayuda sobre el certificado y la conexión",
  "provisioning.trust_help_after":
    "en una pestaña nueva. Lo que has introducido se queda en esta pestaña hasta que la cierres o la recargues.",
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
  "done.cloud_staff_email_unavailable":
    "No se ha podido confirmar el correo del personal de Waitron Cloud. Cuando el servidor esté listo, elige Configurar servidor de correo. Para volver a probar Cloud, elige Activar el correo del personal en Cloud y luego Comprobar el correo del personal en Cloud.",
  "done.cloud_staff_email_link": "Abrir Sistema → Correo",
  "done.heading_rebuilt": "Reconstruido desde tu copia de seguridad",
  "done.heading_restored": "Restaurado desde tu copia de seguridad",
  "done.restarting":
    "El servidor se está reiniciando. Esta página lo está comprobando y mostrará aquí Panel y Punto de venta cuando vuelva. Mantenla abierta.",
  "done.slow_restart":
    "Está tardando más de lo habitual. Restaurar una copia de seguridad grande puede llevar varios minutos. Mantén esta página abierta para que siga comprobándolo.",
  "done.extended_restart":
    "El servidor todavía no ha vuelto. Comprueba que el servidor esté encendido y conectado a la red. Luego abre {address} en otra pestaña. Esta página seguirá comprobándolo.",
  "done.needs_attention":
    "El servidor vuelve a estar disponible, pero todavía no puede cobrar. Abre su página aquí abajo para ver por qué y qué hacer. Esta página sigue comprobándolo y mostrará Panel y Punto de venta cuando pueda.",
  "done.ready": "El servidor está listo. Ábrelo desde aquí:",
  "done.start_failed":
    "El servidor no ha arrancado. Ábrelo para ver qué ha fallado y qué puedes hacer:",
  "done.waiting_for_clock":
    "Antes de crear las series de facturas nuevas, el servidor necesita que vuelvas a confirmar su hora. Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora. Si la hora del servidor está mal, pulsa Este dispositivo para ponerla con la hora de este dispositivo.",
  "done.clock_confirmed": "Hora confirmada. Esta página te avisa cuando el servidor esté listo.",
  "done.clock.server_time": "Hora del servidor:",
  "done.clock.device_time": "Hora de este dispositivo:",
  "done.clock.confirm": "Confirmar la hora",
  "done.clock.this_device": "Este dispositivo",
  "done.clock.on_box":
    "Esta pantalla está en el propio servidor, así que su hora no cuenta. Abre esta página en un móvil, ordenador o caja de la red del local.",
  "done.clock.set_refused":
    "El servidor no ha podido ponerse en hora con este dispositivo. Comprueba la fecha y la hora de este dispositivo y vuelve a pulsar Este dispositivo.",
  "done.clock.key_refused":
    "El servidor no ha aceptado la clave maestra que guarda esta página. Abre cualquier página del servidor en un móvil, ordenador o caja de la red del local e introduce allí la clave maestra de la copia elegida.",
  "done.clock.unanswered":
    "Esta página no ha podido obtener las dos horas del servidor, así que Confirmar la hora y Este dispositivo siguen desactivados. Mantén esta página abierta: vuelve a preguntar al servidor por sí sola.",
  "done.description.dashboard":
    "Configura la carta, el personal, los dispositivos y los ajustes, y consulta tus ventas.",
  "done.description.till": "Toma pedidos y cobra.",
  "done.description.email":
    "Lee los correos de cuentas de demostración, como invitaciones y restablecimientos de contraseña.",
  "done.description.server": "Su página tiene un botón para intentar arrancarlo de nuevo.",
  "done.link.till": "Punto de venta",
  "done.link.dashboard": "Panel",
  "done.link.server": "Servidor",
  "done.link.email": "Bandeja de correo",
  "done.devices.intro": "Cómo volver a conectar tus dispositivos:",
  "done.devices.local":
    "Los dispositivos TPV y las pantallas de estación que se abrieron en https://waitron.local se vuelven a conectar solos.",
  "done.devices.ip":
    "Los que se abrieron en una dirección IP (por ejemplo, escaneando un código QR) hay que volver a abrirlos: ve a {trust} en este servidor, escanea su código QR y vuelve a configurar el dispositivo.",
  "done.devices.trust_new_tab": "{address} (se abre en una pestaña nueva)",
  "done.devices.print_agent":
    "Un agente de impresión en este servidor se vuelve a conectar solo. Si está en otro ordenador y se le dio una dirección IP, cambia la dirección del servidor en la página del agente, en el puerto 9110 de ese ordenador.",
  "done.pack.heading": "Paquete de recuperación",
  "done.pack.lead":
    "Descarga, imprime o copia la clave maestra y guárdala en un lugar seguro, lejos de este servidor.",
  "done.pack.warning": "Esta es la única vez que se muestra la clave maestra.",
  "done.pack.key_name": "Clave maestra · {name}",
  "done.pack.download": "Descargar",
  "done.pack.print": "Imprimir",
  "done.pack.copy": "Copiar",
  "done.pack.copied": "Copiada.",
  "done.pack.copy_failed": "No se ha podido copiar. Usa Descargar o Imprimir, o apunta la clave.",
  "done.pack.print_failed": "El navegador ha bloqueado la impresión. Usa Descargar.",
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
  "done.joining.ended_heading": "El servidor principal ha retirado este servidor",
  "done.joining.ended_status":
    "Alguien eligió «Retirar del local» en el servidor principal antes de que llegara la primera copia de los datos del restaurante. Este servidor ha dejado de esperar y no será el servidor de reserva.",
  "done.joining.ended_help": "Abre la página Servidores del servidor principal.",
  "done.joining.lost_before":
    "Esta página ya no puede comunicarse con este servidor. Suele pasar después de que se reinicie para unirse: entonces usa el certificado de seguridad propio del restaurante, que este navegador no ha aceptado. Para comprobarlo, abre la",
  "done.joining.lost_link": "página Servidores",
  "done.joining.lost_after": "del servidor principal y mira la fila de este servidor.",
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
  "mode_pill.demo": "Demostració",
  "mode_pill.prepare": "Preparació",
  "mode_pill.live": "Real",

  "provisioning.heading": "S’està configurant aquest servidor",
  "provisioning.setting_up": "S’està configurant {legalName}",
  "provisioning.keep_open": "Mantén aquesta pàgina oberta.",
  "provisioning.busy": "S’està configurant…",
  "provisioning.failed_heading": "Configuració",
  "provisioning.trust_help_before":
    "Si el navegador mostra un avís de certificat o aquesta pàgina no es connecta,",
  "provisioning.trust_help_link": "obre l’ajuda sobre el certificat i la connexió",
  "provisioning.trust_help_after":
    "en una pestanya nova. Les dades que has introduït es mantenen en aquesta pestanya fins que la tanquis o la tornis a carregar.",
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
  "done.cloud_staff_email_unavailable":
    "No s’ha pogut confirmar el correu del personal de Waitron Cloud. Quan el servidor estigui a punt, tria Configura el servidor de correu. Per tornar a provar Cloud, tria Activa el correu del personal de Cloud i després Comprova el correu del personal de Cloud.",
  "done.cloud_staff_email_link": "Obre Sistema → Correu",
  "done.heading_rebuilt": "Reconstruït des de la còpia de seguretat",
  "done.heading_restored": "Restaurat des de la còpia de seguretat",
  "done.restarting":
    "El servidor es reinicia. Aquesta pàgina ho està comprovant i mostrarà aquí Tauler i Punt de venda quan torni a estar disponible. Mantén-la oberta.",
  "done.slow_restart":
    "Està trigant més del que és habitual. Restaurar una còpia de seguretat gran pot trigar uns quants minuts. Mantén aquesta pàgina oberta perquè ho continuï comprovant.",
  "done.extended_restart":
    "El servidor encara no ha tornat. Comprova que el servidor estigui encès i connectat a la xarxa. Després obre {address} en una altra pestanya. Aquesta pàgina ho continuarà comprovant.",
  "done.needs_attention":
    "El servidor torna a estar disponible, però encara no pot cobrar. Obre’n la pàgina de sota per veure per què i què pots fer. Aquesta pàgina ho continua comprovant i mostrarà Tauler i Punt de venda quan es pugui cobrar.",
  "done.ready": "El servidor està a punt. Obre’l aquí:",
  "done.start_failed":
    "El servidor no s’ha iniciat. Obre’l per veure què ha passat i què pots fer:",
  "done.waiting_for_clock":
    "Abans de crear les noves sèries de facturació, el servidor necessita que tornis a confirmar l’hora. Comprova que totes dues hores siguin correctes i prem Confirma l’hora. Si l’hora del servidor és incorrecta, prem Aquest dispositiu per ajustar-la amb l’hora d’aquest dispositiu.",
  "done.clock_confirmed":
    "Hora confirmada. Aquesta pàgina t’indicarà quan el servidor estigui a punt.",
  "done.clock.server_time": "Hora del servidor:",
  "done.clock.device_time": "Hora d’aquest dispositiu:",
  "done.clock.confirm": "Confirma l’hora",
  "done.clock.this_device": "Aquest dispositiu",
  "done.clock.on_box":
    "Aquesta pantalla és al mateix servidor i la seva hora no compta. Obre la pàgina en un mòbil, ordinador o caixa de la xarxa del local.",
  "done.clock.set_refused":
    "El servidor no ha pogut ajustar el rellotge amb l’hora d’aquest dispositiu. Comprova’n la data i l’hora i torna a prémer Aquest dispositiu.",
  "done.clock.key_refused":
    "El servidor no ha acceptat la clau mestra que conserva aquesta pàgina. Obre qualsevol pàgina del servidor en un mòbil, ordinador o caixa de la xarxa del local i introdueix-hi la clau mestra de la còpia seleccionada.",
  "done.clock.unanswered":
    "La pàgina no ha pogut obtenir les dues hores del servidor. Els botons Confirma l’hora i Aquest dispositiu continuen desactivats. Mantén la pàgina oberta. Ho tornarà a demanar automàticament.",
  "done.description.dashboard":
    "Configura el menú, el personal, els dispositius i els ajustos. Consulta les vendes.",
  "done.description.till": "Pren comandes i cobra.",
  "done.description.email":
    "Consulta els correus dels comptes de demostració, com ara invitacions i canvis de contrasenya.",
  "done.description.server": "La pàgina del servidor té un botó per tornar-lo a iniciar.",
  "done.link.till": "Punt de venda",
  "done.link.dashboard": "Tauler",
  "done.link.server": "Servidor",
  "done.link.email": "Safata d’entrada",
  "done.devices.intro": "Com tornar a connectar els dispositius:",
  "done.devices.local":
    "Els dispositius TPV i les pantalles de les estacions que es van obrir a https://waitron.local es reconnecten automàticament.",
  "done.devices.ip":
    "Els dispositius que es van obrir amb una adreça IP, per exemple amb un codi QR, s’han de tornar a obrir. Ves a {trust} en aquest servidor, escaneja el codi QR i torna a configurar el dispositiu.",
  "done.devices.trust_new_tab": "{address} (s’obre en una pestanya nova)",
  "done.devices.print_agent":
    "L’agent d’impressió d’aquest servidor es reconnecta automàticament. Si un agent d’un altre ordinador es va configurar amb una adreça IP, canvia l’adreça del servidor a la pàgina de l’agent, al port 9110 d’aquell ordinador.",
  "done.pack.heading": "Paquet de recuperació",
  "done.pack.lead":
    "Descarrega, imprimeix o copia la clau mestra i guarda-la en un lloc segur, lluny d’aquest servidor.",
  "done.pack.warning": "La clau mestra només es mostra aquesta vegada.",
  "done.pack.key_name": "Clau mestra · {name}",
  "done.pack.download": "Descarrega",
  "done.pack.print": "Imprimeix",
  "done.pack.copy": "Copia",
  "done.pack.copied": "S’ha copiat.",
  "done.pack.copy_failed":
    "No s’ha pogut copiar la clau. Tria Descarrega o Imprimeix, o apunta-la.",
  "done.pack.print_failed": "El navegador ha bloquejat la impressió. Tria Descarrega.",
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
  "done.joining.ended_heading": "El servidor principal ha retirat aquest servidor",
  "done.joining.ended_status":
    "Algú ha triat «Treu del local» al servidor principal abans que arribés la primera còpia de les dades del restaurant. Aquest servidor ha deixat d’esperar i no serà el servidor de reserva.",
  "done.joining.ended_help": "Obre la pàgina Servidors del servidor principal.",
  "done.joining.lost_before":
    "Aquesta pàgina ja no pot connectar-se al servidor. Sol passar quan es reinicia per incorporar-se, perquè aleshores fa servir el certificat de seguretat del restaurant i el navegador encara no l’ha acceptat. Per comprovar-ho, obre la",
  "done.joining.lost_link": "pàgina Servidors",
  "done.joining.lost_after": "del servidor principal i consulta la fila d’aquest servidor.",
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
  "provisioning.heading": "S’està configurant este servidor",
  "provisioning.keep_open": "Mantín esta pàgina oberta.",
  "provisioning.trust_help_before":
    "Si el navegador mostra un avís de certificat o esta pàgina no es connecta,",
  "provisioning.trust_help_link": "obri l’ajuda sobre el certificat i la connexió",
  "provisioning.trust_help_after":
    "en una pestanya nova. Les dades que has introduït es mantenen en esta pestanya fins que la tanques o la tornes a carregar.",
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
  "done.cloud_staff_email_unavailable":
    "No s’ha pogut confirmar el correu del personal de Waitron Cloud. Quan el servidor estiga a punt, tria Configura el servidor de correu. Per a tornar a provar Cloud, tria Activa el correu del personal de Cloud i després Comprova el correu del personal de Cloud.",
  "done.cloud_staff_email_link": "Obri Sistema → Correu",
  "done.restarting":
    "El servidor es reinicia. Esta pàgina ho està comprovant i mostrarà ací Tauler i Punt de venda quan torne a estar disponible. Mantín-la oberta.",
  "done.slow_restart":
    "Està tardant més del que és habitual. Restaurar una còpia de seguretat gran pot tardar uns quants minuts. Mantín esta pàgina oberta perquè ho continue comprovant.",
  "done.extended_restart":
    "El servidor encara no ha tornat. Comprova que el servidor estiga encés i connectat a la xarxa. Després obri {address} en una altra pestanya. Esta pàgina ho continuarà comprovant.",
  "done.needs_attention":
    "El servidor torna a estar disponible, però encara no pot cobrar. Obri’n la pàgina de baix per a vore per què i què pots fer. Esta pàgina ho continua comprovant i mostrarà Tauler i Punt de venda quan es puga cobrar.",
  "done.ready": "El servidor està a punt. Obri’l ací:",
  "done.start_failed":
    "El servidor no s’ha iniciat. Obri’l per a vore què ha passat i què pots fer:",
  "done.waiting_for_clock":
    "Abans de crear les noves sèries de facturació, el servidor necessita que tornes a confirmar l’hora. Comprova que les dos hores siguen correctes i prem Confirma l’hora. Si l’hora del servidor és incorrecta, prem Este dispositiu per a ajustar-la amb l’hora d’este dispositiu.",
  "done.clock_confirmed": "Hora confirmada. Esta pàgina t’indicarà quan el servidor estiga a punt.",
  "done.clock.device_time": "Hora d’este dispositiu:",
  "done.clock.this_device": "Este dispositiu",
  "done.clock.on_box":
    "Esta pantalla està en el mateix servidor i la seua hora no compta. Obri la pàgina en un mòbil, ordinador o caixa de la xarxa del local.",
  "done.clock.set_refused":
    "El servidor no ha pogut ajustar el rellotge amb l’hora d’este dispositiu. Comprova’n la data i l’hora i torna a prémer Este dispositiu.",
  "done.clock.key_refused":
    "El servidor no ha acceptat la clau mestra que conserva esta pàgina. Obri qualsevol pàgina del servidor en un mòbil, ordinador o caixa de la xarxa del local i introduïx-hi la clau mestra de la còpia seleccionada.",
  "done.clock.unanswered":
    "La pàgina no ha pogut obtindre les dos hores del servidor. Els botons Confirma l’hora i Este dispositiu continuen desactivats. Mantín la pàgina oberta. Ho tornarà a demanar automàticament.",
  "done.description.server": "La pàgina del servidor té un botó per a tornar-lo a iniciar.",
  "done.devices.intro": "Com tornar a connectar els dispositius:",
  "done.devices.ip":
    "Els dispositius que es van obrir amb una adreça IP, per exemple amb un codi QR, s’han de tornar a obrir. Ves a {trust} en este servidor, escaneja el codi QR i torna a configurar el dispositiu.",
  "done.devices.trust_new_tab": "{address} (s’obri en una pestanya nova)",
  "done.devices.print_agent":
    "L’agent d’impressió d’este servidor es reconnecta automàticament. Si un agent d’un altre ordinador es va configurar amb una adreça IP, canvia l’adreça del servidor en la pàgina de l’agent, en el port 9110 d’aquell ordinador.",
  "done.pack.lead":
    "Descarrega, imprimix o copia la clau mestra i guarda-la en un lloc segur, lluny d’este servidor.",
  "done.pack.warning": "La clau mestra només es mostra esta vegada.",
  "done.pack.print": "Imprimix",
  "done.pack.copy_failed": "No s’ha pogut copiar la clau. Tria Descarrega o Imprimix, o apunta-la.",
  "done.joining.copy_waiting":
    "El servidor s’està incorporant. Espera que el servidor principal envie la còpia de les dades del restaurant.",
  "done.joining.ended_heading": "El servidor principal ha retirat este servidor",
  "done.joining.ended_status":
    "Algú ha triat «Trau del local» en el servidor principal abans que arribara la primera còpia de les dades del restaurant. Este servidor ha deixat d’esperar i no serà el servidor de reserva.",
  "done.joining.ended_help": "Obri la pàgina Servidors del servidor principal.",
  "done.joining.lost_before":
    "Esta pàgina ja no pot connectar-se al servidor. Sol passar quan es reinicia per a incorporar-se, perquè llavors fa servir el certificat de seguretat del restaurant i el navegador encara no l’ha acceptat. Per a comprovar-ho, obri la",
  "done.joining.lost_after": "del servidor principal i consulta la fila d’este servidor.",
  "done.task.label": "Imprimix el codi QR d’este servidor",
  "done.task.label_why":
    "Imprimix el codi QR i apega’l al servidor. Si falla el servidor principal, pots escanejar el codi amb una caixa o un mòbil de la xarxa del local perquè este servidor de reserva prenga el relleu.",
  "done.label.why":
    "Imprimix el codi QR i apega’l al servidor. Cada servidor del restaurant en té un. Si el principal falla, escaneja el codi d’un servidor de reserva amb una caixa o un mòbil de la xarxa del local per a passar a fer servir el de reserva.",
  "done.label.print": "Imprimix el codi QR",
  "done.label.qr_alt": "Codi QR que obri la pàgina per a passar a fer servir este servidor",
} satisfies Partial<typeof finishCa>;
