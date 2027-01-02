// The connection, role, connect, mode and admin screens, the old-box question and server-fields.ts.

export const startEn = {
  "admin.password.held_hint": "Leave blank to keep your password.",
  "admin.pin.held_hint": "Leave blank to keep your PIN.",
  "admin.cloud_expired":
    "This box no longer has the administrator details you entered. Enter them again.",
  "cloud_sign_in.heading": "Connect to Waitron Cloud",
  "cloud_sign_in.copy": "Sign in or create an account to connect this box when you save the venue.",
  "cloud_sign_in.box": "Box",
  "cloud_sign_in.sign_in": "Sign in to Waitron Cloud",
  "cloud_sign_in.skip": "Skip",
  "cloud_sign_in.error":
    "Signing in to Waitron Cloud didn't finish. Press Sign in to Waitron Cloud to try again, or Skip to continue without it.",
  "cloud_sign_in.expired":
    "Your Waitron Cloud sign-in has expired. Press Sign in to Waitron Cloud to sign in again.",

  "emergency.heading": "Start the venue in the cloud",
  "emergency.authenticator":
    "You need an authenticator app, set up in Waitron before the box failed. You cannot set one up here.",
  "emergency.no_passkeys": "Passkeys are not offered here.",
  "emergency.email": "Email",
  "emergency.email_invalid": "Enter a valid email address.",
  "emergency.password": "Password",
  "emergency.code": "Authenticator code",
  "emergency.recovery_code": "Recovery code",
  "emergency.use_recovery": "Use a recovery code",
  "emergency.use_authenticator": "Use an authenticator code",
  "emergency.sign_in": "Sign in",
  "emergency.invalid": "The email, password or code is incorrect.",
  "emergency.permission":
    "Your account isn't allowed to start the venue on another machine. Sign in with another account.",
  "emergency.expired":
    "Your sign-in has expired, and the venue hasn't been started. Sign in again.",
  "emergency.throttled": "Too many sign-in attempts. Wait one minute, then try again.",
  "emergency.copy_failed": "This copy could not be loaded.",
  "emergency.session_failed":
    "This page couldn't check whether you're already signed in. Try again, or sign in below.",
  "emergency.waiting": "Still waiting for Waitron Cloud…",
  "emergency.unavailable": "Request unsuccessful, please try again.",
  "emergency.account": "Sign in to the owner’s Cloud account",
  "emergency.not_started":
    "The venue hasn't been started in Waitron Cloud. Starting it from this page isn't available yet.",
  "emergency.actor": "Signed in as {name}.",
  "emergency.stops": "This copy stops by",
  "emergency.sign_out": "Sign out",
  "emergency.source_contact": "Cloud last heard from the old box at",
  "emergency.source_contact_unknown": "Cloud does not know when it last heard from the old box.",
  "emergency.status_unavailable":
    "This page couldn't check whether Waitron Cloud can start this venue. Try again.",
  "emergency.status_source_recent":
    "Waitron Cloud heard from the old box recently, so it can't start this venue yet. Check whether the old box is still working.",
  "emergency.status_setting_off":
    "Emergency start is switched off for this venue, so Waitron Cloud can't start it.",
  "emergency.status_level_inactive":
    "Waitron Cloud can't start this venue, because emergency start needs an active Connected plan.",
  "emergency.status_no_payment_method":
    "Waitron Cloud can't start this venue, because emergency start needs a payment method in the owner's Cloud account.",
  "emergency.status_not_provisioned": "Cloud cannot start this venue yet.",
  "emergency.status_state_not_ready":
    "Waitron Cloud couldn't check whether emergency start is available for this venue. Press Check again.",
  "emergency.check_status": "Check again",

  "connection.heading": "Is this page secure?",
  "connection.check_address_bar": "Look at your browser's address bar. If it says",
  "connection.warning_words": "Not secure",
  "connection.install_before_continuing": ", install this box's certificate before you continue.",
  "connection.install_certificate": "Install certificate",
  "connection.checking": "Checking connection…",
  "connection.continue": "Continue to setup",
  "connection.join": "Join or recover",
  "connection.join_hint": "Joining or recovering doesn't need the certificate.",

  "role.heading": "Join or recover an existing restaurant",
  "role.mirror.heading": "Add a spare box",
  "role.mirror.copy": "For a restaurant whose main box is still working.",
  "role.restore.heading": "Restore from backup",
  "role.restore.copy": "A backup file, or a copy in Waitron Cloud.",
  "role.bucket.heading": "Restore from my backup location",
  "role.bucket.copy": "The backups in your own storage.",
  "role.back": "Back",

  "connect.heading": "Join the main box",
  "connect.intro":
    "This box joins the main box as a spare. It keeps an up-to-date copy of the restaurant's data and can take over if the main box fails.",
  "connect.primary_url.label": "Main box address",
  "connect.primary_url.refused":
    "This address can't be used. The main box's address needs its name and https://, for example https://waitron.local. A local network IP address such as https://192.168.1.10 is not accepted.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.back": "Back",
  "connect.join": "Join",
  "connect.start_again": "Start again",
  "connect.no": "No",
  "connect.try_again": "Try again",
  "connect.finish.bundle_fetch_failed":
    "This box couldn't get a copy of the venue's data from the main box that passed its checks, so nothing was installed. Ensure that both boxes are online and can talk to each other, then press Try again.",
  "connect.confirm.bundle_fetch_failed":
    "This box didn't get a usable reply from the main box after you pressed Join. Ensure that both boxes are online and can talk to each other, then press Join again.",
  "connect.waiting.open_link": "Open the Servers page on the main box",
  "connect.waiting.open_after": " and choose Check beside this box's request.",
  "connect.waiting.lead": "Does the main box show this code?",
  "connect.waiting.confirmed": "Now choose Add as spare on the main box.",
  "connect.waiting.time_left": "Time left: {minutes} min",
  "connect.approved": "The main box added this box.",
  "connect.approved.finishing": "This box is finishing joining…",
  "connect.elsewhere":
    "This box started joining from another page or device, so this page can't show the join code. Continue there, or press Start again to begin here.",
  "connect.replaced":
    "This page no longer has this join. It may have been ended or replaced from another page or device, or this box may have restarted. Press Start again to get a new join code.",
  "connect.ended.dismissed":
    "This join was refused on the main box: someone dismissed the request or pressed No. Press Start again to ask again.",
  "connect.ended.cancelled":
    "This join was cancelled, so this join code no longer works and no data was sent. Press Start again to get a new one.",
  "connect.ended.stopped":
    "The main box couldn't finish adding this box, so nothing was installed. On the main box's Servers page, choose Remove from venue if this box appears there, then press Start again here.",
  "connect.ended.membership_full":
    "The main box's list of boxes is full, so this box couldn't join. On the main box's Servers page, choose Clear from list for a box that was removed, then press Start again here.",
  "connect.ended.unknown":
    "The main box ended this join, so this join code no longer works and no data was sent. Press Start again to get a new one.",
  "connect.ended.code_taken":
    "Another box is already using this join code. Press Start again to get a new one.",
  "connect.ended.invalid":
    "The main box didn't accept a message from this box, so the main box ended this join. Press Start again to begin a new one.",
  "connect.failed":
    "This join stopped, so this join code no longer works and no data was sent. Press Start again to get a new one.",
  "connect.failed.not_found":
    "The main box no longer has this box's request, because it expired or ended, or the main box restarted. Press Start again to send a new one.",
  "connect.failed.copy_invalid":
    "The main box approved this box, but this box couldn't use the main box's reply, so nothing was installed. Press Start again to try again.",
  "connect.refusal.join_invalid":
    "This join couldn't continue, because one box didn't accept a message from the other box. Try again.",
  "connect.refusal.join_not_found":
    "The main box no longer has this box's request, because it expired or ended, or the main box restarted. Start the join again.",
  "connect.refusal.join_address_mismatch":
    "The main box received this box's request from a network address that isn't this box's, so another device may be passing on its traffic. Connect both boxes directly to the venue's network, then try again.",
  "connect.refusal.join_code_taken":
    "Another box is already using this join code. Try again to get a new one.",
  "connect.refusal.join_full_address":
    "The main box has had too many requests from this box in the last minute. Wait a minute, then try again.",
  "connect.refusal.join_full_network":
    "The main box has had too many requests to join from this network in the last minute. Wait a minute, then try again.",
  "connect.refusal.join_full_listed":
    "{max} other boxes are already asking to join the main box, which is the limit. Answer or dismiss them on the main box's Servers page, then try again.",
  "connect.refusal.join_full_recent":
    "The main box has had {max} requests to join in the last {minutes} minutes, which is the limit. That includes requests that have already ended. Try again after {retryAt}.",
  "connect.refusal.join_waiting":
    "This box is already asking to join, or is still ending its last request. Press Start again to end it and begin a new one.",
  "connect.refusal.join_approving":
    "The main box has already started adding this box, so this join can't be cancelled here now. Wait for this page to show the result. If this box then appears on the main box's Servers page, choose Remove from venue there.",
  "connect.refusal.join_in_use":
    "This box is already joining from another page or device. Continue there, or press Start again to begin here.",
  "connect.refusal.join_handle_invalid":
    "This page no longer has this join, so this page can't finish it. If you continued on another page or device, finish there. Otherwise, start the join again.",
  "connect.refusal.unreachable":
    "This box didn't get a usable reply from the main box at this address. Check the address, and ensure that both boxes are online and can talk to each other, then try again.",
  "connect.refusal.clocks_apart":
    "This box couldn't join, because its clock and the main box's are 10 minutes or more apart (the main box reads {primaryAt}, this box {standbyAt}). Correct the clock that is wrong, then try again.",
  "connect.refusal.name_taken":
    "This box chose a name that another box in this venue already uses, so nothing was changed. Start the join again: this box will choose another name.",
  "connect.refusal.insecure":
    "This page isn't using a secure connection, so this box can't join from it. Open this page at an address that starts with https://, then try again.",
  "connect.refusal.adopt_incomplete":
    "An earlier join of this box stopped partway, so this box can't join until it's reset. Reload this page to reset it.",
  "connect.refusal.generic": "Request unsuccessful, please try again.",

  "mode.heading": "Set up this box",
  "mode.other_box": "Another Waitron box is already running a restaurant on this network.",
  "mode.join_spare.heading": "Join it as a spare",
  "mode.join_spare.copy":
    "Add this box as a spare for the restaurant that's already running. It can take over if the main box fails.",
  "mode.others.heading": "Other choices",
  "mode.demo.heading": "Demo",
  "mode.demo.copy":
    "A practice box. Nothing is sent to the tax agency, so it is safe to explore and throw away.",
  "mode.prepare.heading": "Prepare your restaurant",
  "mode.prepare.copy":
    "Enter your real menus, staff and layouts, then practise with test payments. Practice sales are never sent to the tax agency.",
  "mode.live.heading": "Start a new restaurant",
  "mode.live.copy": "Every sale is sent to the tax agency (AEAT). You can't change this later.",
  "mode.existing.heading": "Join or recover a restaurant",
  "mode.recover.heading": "Recover a restaurant",
  "mode.confirm.heading": "This is permanent",
  "mode.confirm.warning":
    "A new restaurant sends every sale to the tax agency (AEAT) and can NEVER become a demo — this is permanent.",
  "mode.confirm.understand": "I understand this cannot be undone",
  "mode.confirm.back": "Back",
  "mode.confirm.button": "Start a new restaurant",

  "admin.heading": "Your account",
  "admin.first_names.label": "First name(s)",
  "admin.first_names.hint": "As on your ID",
  "admin.last_names.label": "Last name(s)",
  "admin.last_names.hint": "As on your ID",
  "admin.display_name.label": "Display name",
  "admin.display_name.hint": "The name colleagues see",
  "admin.email.label": "Email",
  "admin.email.hint": "To sign in and recover your account",
  "admin.password.label": "Password",
  "admin.password.hint": "To sign in to the dashboard",
  "admin.pin.label": "PIN",
  "admin.pin.hint": "Digits, to sign in at the till",
  "admin.show_password": "Show password",
  "admin.hide_password": "Hide password",
  "admin.password_shown": "Password shown",
  "admin.password_hidden": "Password hidden",
  "admin.show_pin": "Show PIN",
  "admin.hide_pin": "Hide PIN",
  "admin.back": "Back",
  "admin.next": "Next",

  "successor.heading": "Another box may have taken over",
  "successor.unknown": "If there is a replacement box, it is switched off for good.",
  "successor.gone": "The replacement box{id} is switched off for good.",
  "old_box.wrote_at": "A box of this restaurant was still running on {time}.",
  "old_box.still_running":
    "The other box may still be running, because the time of its last activity has changed since this page last checked. Ensure that the other box is switched off before you restore this box as the main box.",
  "old_box.consequence": "If two boxes sell, it cannot be undone.",

  // The message's 120 is `NOMBRE_RAZON_MAX` (`packages/fiscal-verifactu/src/venue-fields.ts`).
  "server_fields.legal_name":
    "Keep the name to 120 characters or fewer, and remove any hidden characters the tax agency's records cannot carry — typing the name out instead of pasting it usually clears them.",
  "server_fields.tax_id": "Check the tax ID. A new business needs its own.",
  "server_fields.taxpayer_domicile": "Enter the full registered business address.",
  "server_fields.day_cutover":
    "That is not a time of day. Enter one from 00:00 to 23:59, such as 04:00.",
} as const;

export const startEs: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Déjala en blanco para conservar tu contraseña.",
  "admin.pin.held_hint": "Déjalo en blanco para conservar tu PIN.",
  "admin.cloud_expired":
    "Este servidor ya no tiene los datos de administrador que introdujiste. Vuelve a introducirlos.",
  "cloud_sign_in.heading": "Conecta con Waitron Cloud",
  "cloud_sign_in.copy":
    "Inicia sesión o crea una cuenta para conectar este servidor cuando guardes el local.",
  "cloud_sign_in.box": "Servidor",
  "cloud_sign_in.sign_in": "Iniciar sesión en Waitron Cloud",
  "cloud_sign_in.skip": "Omitir",
  "cloud_sign_in.error":
    "El inicio de sesión en Waitron Cloud no ha terminado. Pulsa «Iniciar sesión en Waitron Cloud» para volver a intentarlo u «Omitir» para continuar sin él.",
  "cloud_sign_in.expired":
    "Tu inicio de sesión en Waitron Cloud ha caducado. Pulsa «Iniciar sesión en Waitron Cloud» para volver a entrar.",

  "emergency.heading": "Iniciar el local en la nube",
  "emergency.authenticator":
    "Necesitas una aplicación de autenticación configurada en Waitron antes de que fallara el servidor. No puedes configurarla aquí.",
  "emergency.no_passkeys": "Aquí no se ofrecen llaves de acceso.",
  "emergency.email": "Correo electrónico",
  "emergency.email_invalid": "Introduce un correo electrónico válido.",
  "emergency.password": "Contraseña",
  "emergency.code": "Código del autenticador",
  "emergency.recovery_code": "Código de recuperación",
  "emergency.use_recovery": "Usar un código de recuperación",
  "emergency.use_authenticator": "Usar un código del autenticador",
  "emergency.sign_in": "Iniciar sesión",
  "emergency.invalid": "El correo, la contraseña o el código son incorrectos.",
  "emergency.permission":
    "Tu cuenta no tiene permiso para iniciar el local en otra máquina. Entra con otra cuenta.",
  "emergency.expired":
    "Tu sesión ha caducado y el local no se ha iniciado. Vuelve a iniciar sesión.",
  "emergency.throttled": "Demasiados intentos de acceso. Espera un minuto y vuelve a intentarlo.",
  "emergency.copy_failed": "No se pudo cargar esta copia.",
  "emergency.session_failed":
    "Esta página no ha podido comprobar si ya has iniciado sesión. Vuelve a intentarlo o inicia sesión abajo.",
  "emergency.waiting": "Esperando a Waitron Cloud…",
  "emergency.unavailable": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "emergency.account": "Entrar en la cuenta del propietario en Cloud",
  "emergency.not_started":
    "El local no se ha iniciado en Waitron Cloud. Todavía no se puede iniciar desde esta página.",
  "emergency.actor": "Sesión iniciada como {name}.",
  "emergency.stops": "Esta copia se detiene como máximo el",
  "emergency.sign_out": "Cerrar sesión",
  "emergency.source_contact": "Último contacto de Cloud con el servidor anterior:",
  "emergency.source_contact_unknown": "Se desconoce el último contacto con el servidor anterior.",
  "emergency.status_unavailable":
    "Esta página no ha podido comprobar si Waitron Cloud puede iniciar este local. Vuelve a intentarlo.",
  "emergency.status_source_recent":
    "Waitron Cloud ha recibido noticias del servidor anterior hace poco, así que todavía no puede iniciar este local. Comprueba si el servidor anterior sigue funcionando.",
  "emergency.status_setting_off":
    "El arranque de emergencia está desactivado para este local, así que Waitron Cloud no puede iniciarlo.",
  "emergency.status_level_inactive":
    "Waitron Cloud no puede iniciar este local, porque el arranque de emergencia necesita un plan Conectado activo.",
  "emergency.status_no_payment_method":
    "Waitron Cloud no puede iniciar este local, porque el arranque de emergencia necesita un método de pago en la cuenta del propietario en Cloud.",
  "emergency.status_not_provisioned": "Cloud aún no puede iniciar este local.",
  "emergency.status_state_not_ready":
    "Waitron Cloud no ha podido comprobar si el arranque de emergencia está disponible para este local. Pulsa «Volver a comprobar».",
  "emergency.check_status": "Volver a comprobar",

  "connection.heading": "¿Es segura esta página?",
  "connection.check_address_bar": "Mira la barra de direcciones de tu navegador. Si pone",
  "connection.warning_words": "No es seguro",
  "connection.install_before_continuing":
    ", instala el certificado de este servidor antes de continuar.",
  "connection.install_certificate": "Instalar el certificado",
  "connection.checking": "Comprobando la conexión…",
  "connection.continue": "Continuar con la configuración",
  "connection.join": "Unirse o recuperar",
  "connection.join_hint": "Para unirse o recuperar no hace falta el certificado.",

  "role.heading": "Unirse a un restaurante existente o recuperarlo",
  "role.mirror.heading": "Añadir un servidor de reserva",
  "role.mirror.copy": "Para un restaurante cuyo servidor principal sigue funcionando.",
  "role.restore.heading": "Restaurar desde una copia de seguridad",
  "role.restore.copy": "Un archivo de copia o una copia de Waitron Cloud.",
  "role.bucket.heading": "Restaurar desde mi ubicación de la copia de seguridad",
  "role.bucket.copy": "Las copias de seguridad de tu propio almacenamiento.",
  "role.back": "Volver",

  "connect.heading": "Unirse al servidor principal",
  "connect.intro":
    "Este servidor se une al principal como servidor de reserva. Guarda una copia al día de los datos del restaurante y puede tomar el relevo si el principal falla.",
  "connect.primary_url.label": "Dirección del servidor principal",
  "connect.primary_url.refused":
    "No se puede usar esta dirección. La dirección del servidor principal necesita su nombre y https://, por ejemplo https://waitron.local. No se acepta una dirección IP de la red del local, como https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.back": "Volver",
  "connect.join": "Unirse",
  "connect.start_again": "Empezar de nuevo",
  "connect.no": "No",
  "connect.try_again": "Volver a intentar",
  "connect.finish.bundle_fetch_failed":
    "Este servidor no ha podido obtener del servidor principal una copia de los datos del local que superara las comprobaciones, así que no se ha instalado nada. Asegúrate de que los dos servidores estén conectados y puedan comunicarse, y pulsa «Volver a intentar».",
  "connect.confirm.bundle_fetch_failed":
    "Este servidor no ha recibido una respuesta válida del servidor principal después de pulsar «Unirse». Asegúrate de que los dos servidores estén conectados y puedan comunicarse, y vuelve a pulsar «Unirse».",
  "connect.waiting.open_link": "Abre la página Servidores del servidor principal",
  "connect.waiting.open_after": " y elige Comprobar junto a la solicitud de este servidor.",
  "connect.waiting.lead": "¿El servidor principal muestra este código?",
  "connect.waiting.confirmed": "Ahora elige Añadir como reserva en el servidor principal.",
  "connect.waiting.time_left": "Tiempo restante: {minutes} min",
  "connect.approved": "El servidor principal ha añadido este servidor.",
  "connect.approved.finishing": "Este servidor está terminando de unirse…",
  "connect.elsewhere":
    "Este servidor empezó a unirse desde otra página o dispositivo, así que esta página no puede mostrar el código de unión. Continúa allí o pulsa «Empezar de nuevo» para hacerlo aquí.",
  "connect.replaced":
    "Esta página ya no tiene esta unión. Puede que se haya terminado o sustituido desde otra página o dispositivo, o que este servidor se haya reiniciado. Pulsa «Empezar de nuevo» para obtener otro código de unión.",
  "connect.ended.dismissed":
    "Esta unión se ha rechazado en el servidor principal: alguien descartó la solicitud o pulsó «No». Pulsa «Empezar de nuevo» para volver a pedirlo.",
  "connect.ended.cancelled":
    "Esta unión se ha cancelado, así que este código de unión ya no sirve y no se ha enviado ningún dato. Pulsa «Empezar de nuevo» para obtener otro.",
  "connect.ended.stopped":
    "El servidor principal no ha podido terminar de añadir este servidor, así que no se ha instalado nada. En la página Servidores del servidor principal, elige «Retirar del local» si aparece este servidor y pulsa aquí «Empezar de nuevo».",
  "connect.ended.membership_full":
    "La lista de servidores del servidor principal está llena, así que este servidor no ha podido unirse. En la página Servidores del servidor principal, elige «Quitar de la lista» en un servidor retirado y pulsa aquí «Empezar de nuevo».",
  "connect.ended.unknown":
    "El servidor principal ha terminado esta unión, así que este código de unión ya no sirve y no se ha enviado ningún dato. Pulsa «Empezar de nuevo» para obtener otro.",
  "connect.ended.code_taken":
    "Otro servidor ya está usando este código de unión. Pulsa «Empezar de nuevo» para obtener otro.",
  "connect.ended.invalid":
    "El servidor principal no ha aceptado un mensaje de este servidor, así que ha terminado esta unión. Pulsa «Empezar de nuevo» para empezar otra.",
  "connect.failed":
    "Esta unión se ha detenido, así que este código de unión ya no sirve y no se ha enviado ningún dato. Pulsa «Empezar de nuevo» para obtener otro.",
  "connect.failed.not_found":
    "El servidor principal ya no tiene la solicitud de este servidor, porque caducó o terminó, o porque el servidor principal se reinició. Pulsa «Empezar de nuevo» para enviar otra.",
  "connect.failed.copy_invalid":
    "El servidor principal aprobó este servidor, pero este servidor no ha podido usar la respuesta del principal, así que no se ha instalado nada. Pulsa «Empezar de nuevo» para volver a intentarlo.",
  "connect.refusal.join_invalid":
    "Esta unión no ha podido continuar, porque uno de los servidores no ha aceptado un mensaje del otro. Vuelve a intentarlo.",
  "connect.refusal.join_not_found":
    "El servidor principal ya no tiene la solicitud de este servidor, porque caducó o terminó, o porque el servidor principal se reinició. Empieza la unión de nuevo.",
  "connect.refusal.join_address_mismatch":
    "El servidor principal ha recibido la solicitud de este servidor desde una dirección de red que no es la suya, así que puede que otro dispositivo esté reenviando su tráfico. Conecta los dos servidores directamente a la red del local y vuelve a intentarlo.",
  "connect.refusal.join_code_taken":
    "Otro servidor ya está usando este código de unión. Vuelve a intentarlo para obtener otro.",
  "connect.refusal.join_full_address":
    "El servidor principal ha recibido demasiadas solicitudes de este servidor en el último minuto. Espera un minuto y vuelve a intentarlo.",
  "connect.refusal.join_full_network":
    "El servidor principal ha recibido demasiadas solicitudes de unión desde esta red en el último minuto. Espera un minuto y vuelve a intentarlo.",
  "connect.refusal.join_full_listed":
    "Ya hay otros {max} servidores pidiendo unirse al servidor principal, que es el límite. Respóndelos o descártalos en la página Servidores del servidor principal y vuelve a intentarlo.",
  "connect.refusal.join_full_recent":
    "El servidor principal ha recibido {max} solicitudes de unión en los últimos {minutes} minutos, que es el límite. Incluye las solicitudes que ya han terminado. Vuelve a intentarlo después del {retryAt}.",
  "connect.refusal.join_waiting":
    "Este servidor ya está pidiendo unirse o todavía está terminando su última solicitud. Pulsa «Empezar de nuevo» para terminarla y empezar otra.",
  "connect.refusal.join_approving":
    "El servidor principal ya ha empezado a añadir este servidor, así que ahora no se puede cancelar esta unión desde aquí. Espera a que esta página muestre el resultado. Si después este servidor aparece en la página Servidores del servidor principal, elige allí «Retirar del local».",
  "connect.refusal.join_in_use":
    "Este servidor ya se está uniendo desde otra página o dispositivo. Continúa allí o pulsa «Empezar de nuevo» para hacerlo aquí.",
  "connect.refusal.join_handle_invalid":
    "Esta página ya no tiene esta unión, así que no puede terminarla. Si continuaste en otra página o dispositivo, termínala allí. Si no, empieza la unión de nuevo.",
  "connect.refusal.unreachable":
    "Este servidor no ha recibido una respuesta válida del servidor principal en esta dirección. Comprueba la dirección, asegúrate de que los dos servidores estén conectados y puedan comunicarse, y vuelve a intentarlo.",
  "connect.refusal.clocks_apart":
    "Este servidor no ha podido unirse, porque su reloj y el del servidor principal tienen 10 minutos o más de diferencia (el principal marca {primaryAt}, este servidor {standbyAt}). Corrige el reloj que esté mal y vuelve a intentarlo.",
  "connect.refusal.name_taken":
    "Este servidor ha elegido un nombre que ya usa otro servidor de este local, así que no se ha cambiado nada. Empieza la unión de nuevo: este servidor elegirá otro nombre.",
  "connect.refusal.insecure":
    "Esta página no usa una conexión segura, así que este servidor no puede unirse desde ella. Abre esta página en una dirección que empiece por https:// y vuelve a intentarlo.",
  "connect.refusal.adopt_incomplete":
    "Una unión anterior de este servidor se detuvo a medias, así que este servidor no puede unirse hasta que se restablezca. Recarga esta página para restablecerlo.",
  "connect.refusal.generic": "No se pudo completar la solicitud. Inténtalo de nuevo.",

  "mode.heading": "Configura este servidor",
  "mode.other_box": "Ya hay otro servidor Waitron con un restaurante en marcha en esta red.",
  "mode.join_spare.heading": "Unirse como reserva",
  "mode.join_spare.copy":
    "Añade este servidor como reserva del restaurante que ya está en marcha. Puede tomar el relevo si el servidor principal falla.",
  "mode.others.heading": "Otras opciones",
  "mode.demo.heading": "Demostración",
  "mode.demo.copy":
    "Un servidor de práctica. No se envía nada a la AEAT, así que puedes explorarlo y descartarlo sin riesgo.",
  "mode.prepare.heading": "Prepara tu restaurante",
  "mode.prepare.copy":
    "Introduce tus cartas, tu personal y tus planos reales, y practica con pagos de prueba. Las ventas de práctica nunca se envían a la AEAT.",
  "mode.live.heading": "Empezar un restaurante nuevo",
  "mode.live.copy": "Cada venta se envía a la AEAT. No podrás cambiarlo después.",
  "mode.existing.heading": "Unirse a un restaurante o recuperarlo",
  "mode.recover.heading": "Recuperar un restaurante",
  "mode.confirm.heading": "Esto es permanente",
  "mode.confirm.warning":
    "Un restaurante nuevo envía cada venta a la AEAT y NUNCA puede convertirse en uno de demostración: es permanente.",
  "mode.confirm.understand": "Entiendo que no se puede deshacer",
  "mode.confirm.back": "Volver",
  "mode.confirm.button": "Empezar un restaurante nuevo",

  "admin.heading": "Tu cuenta",
  "admin.first_names.label": "Nombre(s)",
  "admin.first_names.hint": "Como en tu documento",
  "admin.last_names.label": "Apellido(s)",
  "admin.last_names.hint": "Como en tu documento",
  "admin.display_name.label": "Nombre visible",
  "admin.display_name.hint": "El nombre que ven tus compañeros",
  "admin.email.label": "Correo electrónico",
  "admin.email.hint": "Para entrar y recuperar tu cuenta",
  "admin.password.label": "Contraseña",
  "admin.password.hint": "Para entrar en el panel",
  "admin.pin.label": "PIN",
  "admin.pin.hint": "Cifras, para entrar en la caja",
  "admin.show_password": "Mostrar contraseña",
  "admin.hide_password": "Ocultar contraseña",
  "admin.password_shown": "Contraseña visible",
  "admin.password_hidden": "Contraseña oculta",
  "admin.show_pin": "Mostrar PIN",
  "admin.hide_pin": "Ocultar PIN",
  "admin.back": "Volver",
  "admin.next": "Siguiente",

  "successor.heading": "Puede que otro servidor haya tomado el relevo",
  "successor.unknown": "Si hay un servidor de sustitución, está apagado para siempre.",
  "successor.gone": "El servidor de sustitución{id} está apagado para siempre.",
  "old_box.wrote_at": "Un servidor de este restaurante seguía en marcha el {time}.",
  "old_box.still_running":
    "Puede que el otro servidor siga en marcha, porque la hora de su última actividad ha cambiado desde la última comprobación de esta página. Asegúrate de que el otro servidor esté apagado antes de restaurar este como servidor principal.",
  "old_box.consequence": "Si dos servidores venden a la vez, no se puede deshacer.",

  "server_fields.legal_name":
    "Usa 120 caracteres como máximo y quita los caracteres ocultos que los registros de la Agencia Tributaria no admiten; suele bastar con escribir el nombre en lugar de pegarlo.",
  "server_fields.tax_id": "Revisa el NIF. Un negocio nuevo necesita el suyo.",
  "server_fields.taxpayer_domicile": "Introduce el domicilio fiscal completo del negocio.",
  "server_fields.day_cutover":
    "Esa no es una hora del día. Introduce una entre las 00:00 y las 23:59, por ejemplo las 04:00.",
};

export const startCa: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Si deixes el camp en blanc, conservaràs la contrasenya.",
  "admin.pin.held_hint": "Si deixes el camp en blanc, conservaràs el PIN.",
  "admin.cloud_expired":
    "Aquest servidor ja no té les dades d’administració que has introduït. Torna-les a introduir.",
  "cloud_sign_in.heading": "Connecta’t a Waitron Cloud",
  "cloud_sign_in.copy":
    "Inicia sessió o crea un compte per connectar el servidor quan guardis el local.",
  "cloud_sign_in.box": "Servidor",
  "cloud_sign_in.sign_in": "Inicia sessió a Waitron Cloud",
  "cloud_sign_in.skip": "Omet",
  "cloud_sign_in.error":
    "No s’ha completat l’inici de sessió a Waitron Cloud. Prem «Inicia sessió a Waitron Cloud» per tornar-ho a provar o «Omet» per continuar sense iniciar sessió.",
  "cloud_sign_in.expired":
    "La sessió a Waitron Cloud ha caducat. Prem «Inicia sessió a Waitron Cloud» per tornar-hi a entrar.",

  "emergency.heading": "Inicia el local al núvol",
  "emergency.authenticator":
    "Necessites una aplicació d’autenticació configurada a Waitron abans de l’avaria del servidor. Aquí no la pots configurar.",
  "emergency.no_passkeys": "Aquí no pots fer servir claus d’accés.",
  "emergency.email": "Correu electrònic",
  "emergency.email_invalid": "Introdueix una adreça electrònica vàlida.",
  "emergency.password": "Contrasenya",
  "emergency.code": "Codi de l’autenticador",
  "emergency.recovery_code": "Codi de recuperació",
  "emergency.use_recovery": "Fes servir un codi de recuperació",
  "emergency.use_authenticator": "Fes servir un codi de l’autenticador",
  "emergency.sign_in": "Inicia sessió",
  "emergency.invalid": "El correu electrònic, la contrasenya o el codi són incorrectes.",
  "emergency.permission":
    "El teu compte no té permís per iniciar el local en una altra màquina. Inicia sessió amb un altre compte.",
  "emergency.expired": "La sessió ha caducat i el local no s’ha iniciat. Torna a iniciar sessió.",
  "emergency.throttled":
    "Hi ha hagut massa intents d’iniciar sessió. Espera un minut i torna-ho a provar.",
  "emergency.copy_failed": "No s’ha pogut carregar aquesta còpia.",
  "emergency.session_failed":
    "Aquesta pàgina no ha pogut comprovar si ja has iniciat sessió. Torna-ho a provar o inicia sessió a continuació.",
  "emergency.waiting": "Esperant Waitron Cloud…",
  "emergency.unavailable": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "emergency.account": "Inicia sessió al compte del propietari al Cloud",
  "emergency.not_started":
    "El local no s’ha iniciat a Waitron Cloud. Encara no es pot iniciar des d’aquesta pàgina.",
  "emergency.actor": "Sessió iniciada com a {name}.",
  "emergency.stops": "Data i hora límit de funcionament de la còpia:",
  "emergency.sign_out": "Tanca la sessió",
  "emergency.source_contact": "Últim contacte del Cloud amb el servidor anterior:",
  "emergency.source_contact_unknown":
    "El Cloud no sap quan va ser l’últim contacte amb el servidor anterior.",
  "emergency.status_unavailable":
    "Aquesta pàgina no ha pogut comprovar si Waitron Cloud pot iniciar aquest local. Torna-ho a provar.",
  "emergency.status_source_recent":
    "Waitron Cloud ha rebut una comunicació del servidor anterior fa poc i encara no pot iniciar aquest local. Comprova si el servidor anterior continua funcionant.",
  "emergency.status_setting_off":
    "L’arrencada d’emergència està desactivada per a aquest local i Waitron Cloud no el pot iniciar.",
  "emergency.status_level_inactive":
    "Waitron Cloud no pot iniciar aquest local perquè l’arrencada d’emergència necessita un pla Connectat actiu.",
  "emergency.status_no_payment_method":
    "Waitron Cloud no pot iniciar aquest local perquè l’arrencada d’emergència necessita un mètode de pagament al compte de Cloud del propietari.",
  "emergency.status_not_provisioned": "El Cloud encara no pot iniciar el local.",
  "emergency.status_state_not_ready":
    "Waitron Cloud no ha pogut comprovar si l’arrencada d’emergència està disponible per a aquest local. Prem «Torna-ho a comprovar».",
  "emergency.check_status": "Torna-ho a comprovar",

  "connection.heading": "És segura aquesta pàgina?",
  "connection.check_address_bar": "Mira la barra d’adreces del navegador. Si hi diu",
  "connection.warning_words": "No segur",
  "connection.install_before_continuing":
    ", instal·la el certificat d’aquest servidor abans de continuar.",
  "connection.install_certificate": "Instal·la el certificat",
  "connection.checking": "S’està comprovant la connexió…",
  "connection.continue": "Continua amb la configuració",
  "connection.join": "Uneix-te o recupera",
  "connection.join_hint": "No et cal el certificat si vols unir-te a un restaurant o recuperar-lo.",

  "role.heading": "Uneix-te a un restaurant existent o recupera’l",
  "role.mirror.heading": "Afegeix un servidor de reserva",
  "role.mirror.copy": "Per a un restaurant amb el servidor principal encara en funcionament.",
  "role.restore.heading": "Restaura des d’una còpia de seguretat",
  "role.restore.copy": "Un fitxer de còpia de seguretat o una còpia de Waitron Cloud.",
  "role.bucket.heading": "Restaura des de la meva ubicació de la còpia de seguretat",
  "role.bucket.copy": "Les còpies de seguretat del teu emmagatzematge.",
  "role.back": "Enrere",

  "connect.heading": "Uneix-te al servidor principal",
  "connect.intro":
    "Aquest servidor s’uneix al principal com a servidor de reserva. Desa una còpia al dia de les dades del restaurant i pot prendre el relleu si el principal falla.",
  "connect.primary_url.label": "Adreça del servidor principal",
  "connect.primary_url.refused":
    "L’adreça indicada no es pot fer servir. L’adreça del servidor principal necessita el seu nom i https://, per exemple https://waitron.local. No s’accepten adreces IP de la xarxa del local com ara https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.back": "Enrere",
  "connect.join": "Uneix-te",
  "connect.start_again": "Torna a començar",
  "connect.no": "No",
  "connect.try_again": "Torna-ho a provar",
  "connect.finish.bundle_fetch_failed":
    "Aquest servidor no ha pogut obtenir del servidor principal una còpia de les dades del local que superés les comprovacions. No s’ha instal·lat res. Comprova que tots dos servidors estiguin connectats i es puguin comunicar i prem «Torna-ho a provar».",
  "connect.confirm.bundle_fetch_failed":
    "Aquest servidor no ha rebut cap resposta vàlida del servidor principal després de prémer «Uneix-te». Comprova que tots dos servidors estiguin connectats i es puguin comunicar i torna a prémer «Uneix-te».",
  "connect.waiting.open_link": "Obre la pàgina Servidors del servidor principal",
  "connect.waiting.open_after":
    " i tria Comprova al costat de la sol·licitud del servidor de reserva.",
  "connect.waiting.lead": "El servidor principal mostra aquest codi?",
  "connect.waiting.confirmed": "Ara tria Afegeix com a servidor de reserva al servidor principal.",
  "connect.waiting.time_left": "Temps restant: {minutes} min",
  "connect.approved": "El servidor principal ha afegit el servidor de reserva.",
  "connect.approved.finishing": "El servidor de reserva s’està acabant d’incorporar…",
  "connect.elsewhere":
    "La incorporació d’aquest servidor ha començat en una altra pàgina o dispositiu i aquesta pàgina no pot mostrar el codi. Continua allà o prem «Torna a començar» per començar aquí.",
  "connect.replaced":
    "Aquesta pàgina ja no té la sol·licitud d’incorporació. Pot ser que s’hagi acabat o substituït des d’una altra pàgina o dispositiu, o que aquest servidor s’hagi reiniciat. Prem «Torna a començar» per obtenir un codi nou.",
  "connect.ended.dismissed":
    "El servidor principal ha rebutjat la incorporació perquè algú ha descartat la sol·licitud o ha premut «No». Prem «Torna a començar» per tornar a sol·licitar-la.",
  "connect.ended.cancelled":
    "S’ha cancel·lat la incorporació. El codi ja no és vàlid i no s’ha enviat cap dada. Prem «Torna a començar» per obtenir un codi nou.",
  "connect.ended.stopped":
    "El servidor principal no ha pogut acabar d’afegir aquest servidor i no s’ha instal·lat res. Si aquest servidor apareix a la pàgina Servidors del servidor principal, tria «Treu del local». Després prem «Torna a començar» aquí.",
  "connect.ended.membership_full":
    "Aquest servidor no s’ha pogut incorporar perquè la llista del servidor principal és plena. A la pàgina Servidors del servidor principal, tria «Treu de la llista» en un servidor retirat. Després prem «Torna a començar» aquí.",
  "connect.ended.unknown":
    "El servidor principal ha donat per acabada la incorporació. El codi ja no és vàlid i no s’ha enviat cap dada. Prem «Torna a començar» per obtenir un codi nou.",
  "connect.ended.code_taken":
    "Un altre servidor ja fa servir aquest codi d’incorporació. Prem «Torna a començar» per obtenir-ne un de nou.",
  "connect.ended.invalid":
    "El servidor principal no ha acceptat un missatge d’aquest servidor i ha donat per acabada la incorporació. Prem «Torna a començar» per iniciar-ne una de nova.",
  "connect.failed":
    "La incorporació s’ha aturat. El codi ja no és vàlid i no s’ha enviat cap dada. Prem «Torna a començar» per obtenir un codi nou.",
  "connect.failed.not_found":
    "El servidor principal ja no té la sol·licitud d’aquest servidor perquè ha caducat, s’ha acabat o el servidor principal s’ha reiniciat. Prem «Torna a començar» per enviar-ne una de nova.",
  "connect.failed.copy_invalid":
    "El servidor principal ha aprovat la incorporació, però aquest servidor no ha pogut utilitzar la resposta i no s’ha instal·lat res. Prem «Torna a començar» per tornar-ho a provar.",
  "connect.refusal.join_invalid":
    "La incorporació no ha pogut continuar perquè un dels servidors no ha acceptat un missatge de l’altre. Torna-ho a provar.",
  "connect.refusal.join_not_found":
    "El servidor principal ja no té la sol·licitud d’aquest servidor perquè ha caducat, s’ha acabat o el servidor principal s’ha reiniciat. Torna a iniciar la incorporació.",
  "connect.refusal.join_address_mismatch":
    "El servidor principal ha rebut la sol·licitud des d’una adreça de xarxa que no és la d’aquest servidor. Pot ser que un altre dispositiu en reenviï el trànsit. Connecta tots dos servidors directament a la xarxa del local i torna-ho a provar.",
  "connect.refusal.join_code_taken":
    "Un altre servidor ja fa servir aquest codi d’incorporació. Torna-ho a provar per obtenir-ne un de nou.",
  "connect.refusal.join_full_address":
    "El servidor principal ha rebut massa sol·licituds d’aquest servidor durant l’últim minut. Espera un minut i torna-ho a provar.",
  "connect.refusal.join_full_network":
    "El servidor principal ha rebut massa sol·licituds d’incorporació d’aquesta xarxa durant l’últim minut. Espera un minut i torna-ho a provar.",
  "connect.refusal.join_full_listed":
    "Ja hi ha {max} servidors més que demanen incorporar-se al servidor principal i s’ha arribat al límit. Respon a les sol·licituds o descarta-les a la pàgina Servidors del servidor principal i torna-ho a provar.",
  "connect.refusal.join_full_recent":
    "El servidor principal ha rebut {max} sol·licituds d’incorporació en els últims {minutes} minuts i ha arribat al límit. També compten les sol·licituds que ja han acabat. Torna-ho a provar a partir del {retryAt}.",
  "connect.refusal.join_waiting":
    "Aquest servidor ja ha sol·licitat la incorporació o encara està tancant l’última sol·licitud. Prem «Torna a començar» per acabar-la i iniciar-ne una de nova.",
  "connect.refusal.join_approving":
    "El servidor principal ja ha començat a afegir aquest servidor i ara no es pot cancel·lar la incorporació des d’aquí. Espera que aquesta pàgina mostri el resultat. Si aquest servidor apareix a la pàgina Servidors del servidor principal, tria «Treu del local» allà.",
  "connect.refusal.join_in_use":
    "Aquest servidor ja s’està incorporant des d’una altra pàgina o dispositiu. Continua allà o prem «Torna a començar» per començar aquí.",
  "connect.refusal.join_handle_invalid":
    "Aquesta pàgina ja no té la sol·licitud i no pot acabar la incorporació. Si has continuat en una altra pàgina o dispositiu, acaba-la allà. Si no, torna a iniciar la incorporació.",
  "connect.refusal.unreachable":
    "Aquest servidor no ha rebut cap resposta vàlida del servidor principal en aquesta adreça. Comprova l’adreça i assegura’t que tots dos servidors estiguin connectats i es puguin comunicar. Torna-ho a provar.",
  "connect.refusal.clocks_apart":
    "Aquest servidor no s’ha pogut incorporar perquè els rellotges dels dos servidors difereixen en 10 minuts o més (el servidor principal marca {primaryAt} i aquest, {standbyAt}). Corregeix el rellotge que va malament i torna-ho a provar.",
  "connect.refusal.name_taken":
    "Aquest servidor ha triat un nom que ja fa servir un altre servidor del local i no s’ha canviat res. Torna a iniciar la incorporació i aquest servidor triarà un altre nom.",
  "connect.refusal.insecure":
    "Aquesta pàgina no fa servir una connexió segura i el servidor no es pot incorporar des d’aquí. Obre aquesta pàgina en una adreça que comenci per https:// i torna-ho a provar.",
  "connect.refusal.adopt_incomplete":
    "Una incorporació anterior s’ha aturat a mig fer. Cal restablir aquest servidor abans de poder-lo incorporar. Torna a carregar aquesta pàgina per restablir-lo.",
  "connect.refusal.generic": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",

  "mode.heading": "Configura aquest servidor",
  "mode.other_box":
    "En aquesta xarxa ja hi ha un altre servidor Waitron amb un restaurant en funcionament.",
  "mode.join_spare.heading": "Uneix-te com a servidor de reserva",
  "mode.join_spare.copy":
    "Incorpora el servidor nou com a reserva del restaurant que ja està en funcionament. Pot prendre el relleu si el servidor principal falla.",
  "mode.others.heading": "Altres opcions",
  "mode.demo.heading": "Demostració",
  "mode.demo.copy":
    "Un servidor de pràctiques. No s’envia res a l’Agència Tributària. Pots provar-lo i descartar-lo amb tranquil·litat.",
  "mode.prepare.heading": "Prepara el teu restaurant",
  "mode.prepare.copy":
    "Configura les cartes, el personal i els plànols del teu restaurant i practica amb pagaments de prova. Les vendes de pràctica no s’envien mai a l’Agència Tributària.",
  "mode.live.heading": "Inicia un restaurant nou",
  "mode.live.copy":
    "Cada venda s’envia a l’Agència Tributària (AEAT). Més endavant no ho podràs canviar.",
  "mode.existing.heading": "Uneix-te a un restaurant o recupera’l",
  "mode.recover.heading": "Recupera un restaurant",
  "mode.confirm.heading": "Aquesta decisió és permanent",
  "mode.confirm.warning":
    "Un restaurant nou envia cada venda a l’Agència Tributària (AEAT) i MAI es pot convertir en un restaurant de demostració. És una decisió permanent.",
  "mode.confirm.understand": "Entenc que no es pot desfer",
  "mode.confirm.back": "Enrere",
  "mode.confirm.button": "Inicia un restaurant nou",

  "admin.heading": "El teu compte",
  "admin.first_names.label": "Nom o noms",
  "admin.first_names.hint": "Tal com consta al document d’identitat",
  "admin.last_names.label": "Cognom o cognoms",
  "admin.last_names.hint": "Tal com consta al document d’identitat",
  "admin.display_name.label": "Nom visible",
  "admin.display_name.hint": "El nom que veu la resta del personal",
  "admin.email.label": "Correu electrònic",
  "admin.email.hint": "Adreça d’accés i de recuperació del compte",
  "admin.password.label": "Contrasenya",
  "admin.password.hint": "Accés al tauler",
  "admin.pin.label": "PIN",
  "admin.pin.hint": "Xifres d’accés a la caixa",
  "admin.show_password": "Mostra la contrasenya",
  "admin.hide_password": "Amaga la contrasenya",
  "admin.password_shown": "Contrasenya visible",
  "admin.password_hidden": "Contrasenya amagada",
  "admin.show_pin": "Mostra el PIN",
  "admin.hide_pin": "Amaga el PIN",
  "admin.back": "Enrere",
  "admin.next": "Següent",

  "successor.heading": "Pot ser que un altre servidor hagi pres el relleu",
  "successor.unknown": "Si hi ha un servidor de substitució, està apagat definitivament.",
  "successor.gone": "El servidor de substitució{id} està apagat definitivament.",
  "old_box.wrote_at": "Un servidor d’aquest restaurant encara funcionava el {time}.",
  "old_box.still_running":
    "Pot ser que l’altre servidor encara funcioni perquè l’hora de l’última activitat ha canviat des de l’última comprovació d’aquesta pàgina. Assegura’t que l’altre servidor estigui apagat abans de restaurar aquest servidor com a principal.",
  "old_box.consequence": "Si dos servidors registren vendes alhora, no es pot desfer.",

  "server_fields.legal_name":
    "El nom pot tenir com a màxim 120 caràcters. Elimina els caràcters ocults que els registres de l’Agència Tributària no admeten. Normalment n’hi ha prou d’escriure el nom en lloc d’enganxar-lo.",
  "server_fields.tax_id": "Comprova el NIF. Cada negoci nou ha de tenir el seu.",
  "server_fields.taxpayer_domicile": "Introdueix el domicili fiscal complet del negoci.",
  "server_fields.day_cutover":
    "L’hora indicada no és vàlida. Introdueix una hora entre les 00:00 i les 23:59, per exemple 04:00.",
};

export const startValencia = {
  "cloud_sign_in.error":
    "No s’ha completat l’inici de sessió a Waitron Cloud. Prem «Inicia sessió a Waitron Cloud» per a tornar-ho a provar o «Omet» per a continuar sense iniciar sessió.",
  "cloud_sign_in.expired":
    "La sessió a Waitron Cloud ha caducat. Prem «Inicia sessió a Waitron Cloud» per a tornar-hi a entrar.",
  "connect.intro":
    "Este servidor s’unix al principal com a servidor de reserva. Guarda una còpia al dia de les dades del restaurant i pot prendre el relleu si el principal falla.",
  "successor.heading": "Pot ser que un altre servidor haja pres el relleu",
  "emergency.copy_failed": "No s’ha pogut carregar esta còpia.",
  "emergency.session_failed":
    "Esta pàgina no ha pogut comprovar si ja has iniciat sessió. Torna-ho a provar o inicia sessió a continuació.",
  "cloud_sign_in.copy":
    "Inicia sessió o crea un compte per connectar el servidor quan guardes el local.",
  "admin.cloud_expired":
    "Este servidor ja no té les dades d’administració que has introduït. Torna-les a introduir.",
  "emergency.authenticator":
    "Necessites una aplicació d’autenticació configurada a Waitron abans de l’avaria del servidor. Ací no la pots configurar.",
  "emergency.no_passkeys": "Ací no pots fer servir claus d’accés.",
  "emergency.email_invalid": "Introduïx una adreça electrònica vàlida.",
  "emergency.not_started":
    "El local no s’ha iniciat a Waitron Cloud. Encara no es pot iniciar des d’esta pàgina.",
  "connection.heading": "És segura esta pàgina?",
  "connection.install_before_continuing":
    ", instal·la el certificat d’este servidor abans de continuar.",
  "connection.join": "Unix-te o recupera",
  "role.heading": "Unix-te a un restaurant existent o recupera’l",
  "role.mirror.heading": "Afig un servidor de reserva",
  "role.bucket.heading": "Restaura des de la meua ubicació de la còpia de seguretat",
  "old_box.wrote_at": "Un servidor d’este restaurant encara funcionava el {time}.",
  "connect.heading": "Unix-te al servidor principal",
  "connect.join": "Unix-te",
  "connect.waiting.lead": "El servidor principal mostra este codi?",
  "connect.waiting.confirmed": "Ara tria Afig com a servidor de reserva al servidor principal.",
  "mode.heading": "Configura este servidor",
  "mode.other_box":
    "En esta xarxa ja hi ha un altre servidor Waitron amb un restaurant en funcionament.",
  "mode.join_spare.heading": "Unix-te com a servidor de reserva",
  "mode.existing.heading": "Unix-te a un restaurant o recupera’l",
  "mode.confirm.heading": "Esta decisió és permanent",
  "server_fields.taxpayer_domicile": "Introduïx el domicili fiscal complet del negoci.",
  "server_fields.day_cutover":
    "L’hora indicada no és vàlida. Introduïx una hora entre les 00:00 i les 23:59, per exemple 04:00.",
  "emergency.permission":
    "El teu compte no té permís per a iniciar el local en una altra màquina. Inicia sessió amb un altre compte.",
  "emergency.status_unavailable":
    "Esta pàgina no ha pogut comprovar si Waitron Cloud pot iniciar este local. Torna-ho a provar.",
  "emergency.status_source_recent":
    "Waitron Cloud ha rebut una comunicació del servidor anterior fa poc i encara no pot iniciar este local. Comprova si el servidor anterior continua funcionant.",
  "emergency.status_setting_off":
    "L’arrencada d’emergència està desactivada per a este local i Waitron Cloud no el pot iniciar.",
  "emergency.status_level_inactive":
    "Waitron Cloud no pot iniciar este local perquè l’arrencada d’emergència necessita un pla Connectat actiu.",
  "emergency.status_no_payment_method":
    "Waitron Cloud no pot iniciar este local perquè l’arrencada d’emergència necessita un mètode de pagament al compte de Cloud del propietari.",
  "emergency.status_state_not_ready":
    "Waitron Cloud no ha pogut comprovar si l’arrencada d’emergència està disponible per a este local. Prem «Torna-ho a comprovar».",
  "connect.finish.bundle_fetch_failed":
    "Este servidor no ha pogut obtindre del servidor principal una còpia de les dades del local que superara les comprovacions. No s’ha instal·lat res. Comprova que tots dos servidors estiguen connectats i es puguen comunicar i prem «Torna-ho a provar».",
  "connect.confirm.bundle_fetch_failed":
    "Este servidor no ha rebut cap resposta vàlida del servidor principal després de prémer «Unix-te». Comprova que tots dos servidors estiguen connectats i es puguen comunicar i torna a prémer «Unix-te».",
  "connect.elsewhere":
    "La incorporació d’este servidor ha començat en una altra pàgina o dispositiu i esta pàgina no pot mostrar el codi. Continua allí o prem «Torna a començar» per a començar ací.",
  "connect.replaced":
    "Esta pàgina ja no té la sol·licitud d’incorporació. Pot ser que s’haja acabat o substituït des d’una altra pàgina o dispositiu, o que este servidor s’haja reiniciat. Prem «Torna a començar» per a obtindre un codi nou.",
  "connect.ended.dismissed":
    "El servidor principal ha rebutjat la incorporació perquè algú ha descartat la sol·licitud o ha premut «No». Prem «Torna a començar» per a tornar a sol·licitar-la.",
  "connect.ended.cancelled":
    "S’ha cancel·lat la incorporació. El codi ja no és vàlid i no s’ha enviat cap dada. Prem «Torna a començar» per a obtindre un codi nou.",
  "connect.ended.stopped":
    "El servidor principal no ha pogut acabar d’afegir este servidor i no s’ha instal·lat res. Si este servidor apareix a la pàgina Servidors del servidor principal, tria «Trau del local». Després prem «Torna a començar» ací.",
  "connect.ended.membership_full":
    "Este servidor no s’ha pogut incorporar perquè la llista del servidor principal està plena. A la pàgina Servidors del servidor principal, tria «Trau de la llista» en un servidor retirat. Després prem «Torna a començar» ací.",
  "connect.ended.unknown":
    "El servidor principal ha donat per acabada la incorporació. El codi ja no és vàlid i no s’ha enviat cap dada. Prem «Torna a començar» per a obtindre un codi nou.",
  "connect.ended.code_taken":
    "Un altre servidor ja fa servir este codi d’incorporació. Prem «Torna a començar» per a obtindre-ne un de nou.",
  "connect.ended.invalid":
    "El servidor principal no ha acceptat un missatge d’este servidor i ha donat per acabada la incorporació. Prem «Torna a començar» per a iniciar-ne una de nova.",
  "connect.failed":
    "La incorporació s’ha aturat. El codi ja no és vàlid i no s’ha enviat cap dada. Prem «Torna a començar» per a obtindre un codi nou.",
  "connect.failed.not_found":
    "El servidor principal ja no té la sol·licitud d’este servidor perquè ha caducat, s’ha acabat o el servidor principal s’ha reiniciat. Prem «Torna a començar» per a enviar-ne una de nova.",
  "connect.failed.copy_invalid":
    "El servidor principal ha aprovat la incorporació, però este servidor no ha pogut utilitzar la resposta i no s’ha instal·lat res. Prem «Torna a començar» per a tornar-ho a provar.",
  "connect.refusal.join_not_found":
    "El servidor principal ja no té la sol·licitud d’este servidor perquè ha caducat, s’ha acabat o el servidor principal s’ha reiniciat. Torna a iniciar la incorporació.",
  "connect.refusal.join_address_mismatch":
    "El servidor principal ha rebut la sol·licitud des d’una adreça de xarxa que no és la d’este servidor. Pot ser que un altre dispositiu en reenvie el trànsit. Connecta tots dos servidors directament a la xarxa del local i torna-ho a provar.",
  "connect.refusal.join_code_taken":
    "Un altre servidor ja fa servir este codi d’incorporació. Torna-ho a provar per a obtindre-ne un de nou.",
  "connect.refusal.join_full_address":
    "El servidor principal ha rebut massa sol·licituds d’este servidor durant l’últim minut. Espera un minut i torna-ho a provar.",
  "connect.refusal.join_full_network":
    "El servidor principal ha rebut massa sol·licituds d’incorporació d’esta xarxa durant l’últim minut. Espera un minut i torna-ho a provar.",
  "connect.refusal.join_waiting":
    "Este servidor ja ha sol·licitat la incorporació o encara està tancant l’última sol·licitud. Prem «Torna a començar» per a acabar-la i iniciar-ne una de nova.",
  "connect.refusal.join_approving":
    "El servidor principal ja ha començat a afegir este servidor i ara no es pot cancel·lar la incorporació des d’ací. Espera que esta pàgina mostre el resultat. Si este servidor apareix a la pàgina Servidors del servidor principal, tria «Trau del local» allí.",
  "connect.refusal.join_in_use":
    "Este servidor ja s’està incorporant des d’una altra pàgina o dispositiu. Continua allí o prem «Torna a començar» per a començar ací.",
  "connect.refusal.join_handle_invalid":
    "Esta pàgina ja no té la sol·licitud i no pot acabar la incorporació. Si has continuat en una altra pàgina o dispositiu, acaba-la allí. Si no, torna a iniciar la incorporació.",
  "connect.refusal.unreachable":
    "Este servidor no ha rebut cap resposta vàlida del servidor principal en esta adreça. Comprova l’adreça i assegura’t que tots dos servidors estiguen connectats i es puguen comunicar. Torna-ho a provar.",
  "connect.refusal.clocks_apart":
    "Este servidor no s’ha pogut incorporar perquè els rellotges dels dos servidors diferixen en 10 minuts o més (el servidor principal marca {primaryAt} i este, {standbyAt}). Corregix el rellotge que va malament i torna-ho a provar.",
  "connect.refusal.name_taken":
    "Este servidor ha triat un nom que ja fa servir un altre servidor del local i no s’ha canviat res. Torna a iniciar la incorporació i este servidor triarà un altre nom.",
  "connect.refusal.insecure":
    "Esta pàgina no fa servir una connexió segura i el servidor no es pot incorporar des d’ací. Obri esta pàgina en una adreça que comence per https:// i torna-ho a provar.",
  "connect.refusal.adopt_incomplete":
    "Una incorporació anterior s’ha aturat a mig fer. Cal restablir este servidor abans de poder-lo incorporar. Torna a carregar esta pàgina per a restablir-lo.",
  "old_box.still_running":
    "Pot ser que l’altre servidor encara funcione perquè l’hora de l’última activitat ha canviat des de l’última comprovació d’esta pàgina. Assegura’t que l’altre servidor estiga apagat abans de restaurar este servidor com a principal.",
} satisfies Partial<typeof startCa>;
