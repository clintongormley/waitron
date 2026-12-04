// The connection, role, connect, mode and admin screens, the old-box question and server-fields.ts.

export const startEn = {
  "admin.password.held_hint": "Leave blank to keep your password.",
  "admin.pin.held_hint": "Leave blank to keep your PIN.",
  "admin.cloud_expired":
    "The box stopped holding your administrator credentials. Enter your password and PIN again to continue.",
  "cloud_sign_in.heading": "Connect to Waitron Cloud",
  "cloud_sign_in.copy":
    "Sign in or create an account. Waitron will connect this box when you save the venue.",
  "cloud_sign_in.sign_in": "Sign in to Waitron Cloud",
  "cloud_sign_in.skip": "Skip",
  "cloud_sign_in.error":
    "Cloud sign-in didn’t finish. Try again or choose Skip to finish setup manually.",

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
    "Your role does not allow you to start the venue on another machine. Sign in as someone else, or use the owner’s Cloud account.",
  "emergency.expired": "Your sign-in has expired. Nothing was started. Sign in again.",
  "emergency.throttled": "Too many sign-in attempts. Wait a minute, then try again.",
  "emergency.unavailable":
    "This copy could not be reached. Try again, or open the owner’s Cloud account.",
  "emergency.account": "Sign in to the owner’s Cloud account",
  "emergency.not_started":
    "The venue has not been started here. Declaration and activation are not available yet.",
  "emergency.actor": "Signed in as {name}.",
  "emergency.stops": "This copy stops by",
  "emergency.sign_out": "Sign out",
  "emergency.fix_fields": "Correct the highlighted fields to sign in.",
  "emergency.required": "Enter this value.",
  "emergency.loading": "Reading this copy…",
  "emergency.retry": "Try again",
  "emergency.source_contact": "Cloud last heard from the old box at",
  "emergency.source_contact_unknown": "Cloud does not know when it last heard from the old box.",
  "emergency.status_unavailable": "Cloud status is unavailable.",
  "emergency.status_source_recent":
    "Cloud reported recent contact with the old box. Reload this page to check again.",
  "emergency.status_setting_off":
    "Emergency start is switched off. Open the owner’s Cloud account to turn it on.",
  "emergency.status_level_inactive":
    "Emergency start needs an active Connected plan. Check the plan in the Cloud account.",
  "emergency.status_no_payment_method":
    "Emergency start needs a payment method. Open the owner’s Cloud account to add one.",
  "emergency.status_not_provisioned":
    "Cloud cannot start this venue yet. Check availability in the Cloud account.",
  "emergency.status_state_not_ready": "Cloud could not check whether emergency start is available.",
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
  "role.intro":
    "Restore a backup onto this box when no other box is still running with newer restaurant data, or rebuild from the continuous copy in your own storage when the old box is gone. A mirror can take over only after it has joined a running primary.",
  "role.mirror.heading": "Add a mirror node",
  "role.mirror.copy":
    "This box joins the primary and keeps a copy of the restaurant's data. Once it has joined, it can take over: by a handover from the primary's Servers page, or by an emergency switch if the primary fails. A new box cannot join a primary that is already gone: to recover then, choose Restore from backup or Restore from my backup location.",
  "role.restore.heading": "Restore from backup",
  "role.restore.copy":
    "Recover onto this fresh box from an encrypted Waitron backup when no other box is still running with newer restaurant data.",
  "role.bucket.heading": "Restore from my backup location",
  "role.bucket.copy":
    "Rebuild onto this fresh box from the continuous copy in your own storage, when the old box is gone. You need its details, access keys and master key.",
  "role.back": "Back",

  "connect.heading": "Join the main box",
  "connect.intro":
    "This box joins the main box as a spare. It keeps an up-to-date copy of the venue's data, so it can take over if the main box fails, or when you choose a planned handover.",
  "connect.primary_url.label": "Main box address",
  "connect.primary_url.error": "Enter the main box's address.",
  "connect.primary_url.refused":
    "This address can't be used. Enter the main box's name, starting with https://, for example https://waitron.local. An IP address on the venue's network, such as https://192.168.1.10, is not accepted.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.fix_fields": "Correct the highlighted fields to continue.",
  "connect.back": "Back",
  "connect.join": "Join",
  "connect.start_again": "Start again",
  "connect.no": "No",
  "connect.try_again": "Try again",
  "connect.finish.bundle_fetch_failed":
    "This box could not get a copy from the main box that checks out, so nothing was installed. On the main box's Servers page, choose Remove from venue in this box's row, then Clear from list. Then choose Start again here for a new code.",
  "connect.confirm.bundle_fetch_failed":
    "This box got no usable answer from the main box to its Join. Check that the main box is switched on, then choose Join again.",
  "connect.reading": "Checking this box's join…",
  "connect.waiting.open_link": "Open the Servers page on the main box",
  "connect.waiting.open_after": " and choose Check beside this box's request.",
  "connect.waiting.lead": "Does the main box show this code?",
  "connect.waiting.confirmed": "Now choose Add as spare on the main box.",
  "connect.waiting.time_left": "Time left: {minutes} min",
  "connect.approved": "The main box added this box.",
  "connect.approved.finishing": "This box is finishing joining…",
  "connect.elsewhere":
    "A join was started from another page or device. This page cannot show its code. Choose Start again to start one here; the other page's join then ends.",
  "connect.replaced":
    "This page's join was ended from another page or device, so its code no longer counts. Choose Start again for a new code.",
  "connect.ended.dismissed":
    "On the main box, this request was dismissed or answered No. Choose Start again to ask again.",
  "connect.ended.cancelled":
    "This request was cancelled, so its code no longer counts and nothing was sent. Choose Start again for a new code.",
  "connect.ended.stopped":
    "The main box stopped partway through approving this box, so nothing was installed. On the main box's Servers page, choose Remove from venue in this box's row, then Clear from list. Then choose Start again here.",
  "connect.ended.membership_full": "The main box's list of boxes is full.",
  "connect.ended.membership_full_after_link":
    " and sign in. If a box is already removed, choose Clear from list on it. Otherwise, choose Remove from venue on a box you no longer use, then Clear from list. Then choose Start again here.",
  "connect.ended.unknown":
    "The main box ended this request, so its code no longer counts and nothing was sent. Choose Start again for a new code.",
  "connect.ended.code_taken": "The main box needs this box to ask again. Choose Start again.",
  "connect.ended.invalid":
    "The main box could not read this box's request. Choose Start again. If it happens again, check that both boxes run the same Waitron version.",
  "connect.failed":
    "This join stopped, so its code no longer counts and nothing was sent. Choose Start again for a new code.",
  "connect.failed.not_found":
    "The main box no longer has this request: it ran out of time or the main box restarted. Choose Start again.",
  "connect.failed.copy_invalid":
    "The main box approved this box, but the copy it sent did not check out, so nothing was installed. On the main box's Servers page, choose Remove from venue in this box's row, then Clear from list. Then choose Start again here.",
  "connect.refusal.join_invalid":
    "The main box could not read this box's request. Choose Join again. If it happens again, check that both boxes run the same Waitron version.",
  "connect.refusal.join_not_found":
    "The main box no longer has this request: it ran out of time or the main box restarted. Choose Join again.",
  "connect.refusal.join_address_mismatch":
    "The main box received this box's request from a network address this box does not have, so something on the network may be passing it on. Choose Join again. If it happens again, check what is connected between the two boxes.",
  "connect.refusal.join_code_taken": "The main box needs this box to ask again. Choose Join again.",
  "connect.refusal.join_full_address":
    "The main box has had too many requests from this box's address in the last minute. Wait a minute, then choose Join again.",
  "connect.refusal.join_full_network":
    "The main box has had too many requests to join from the network in the last minute. Wait a minute, then choose Join again. If this keeps happening, something on the network is sending them.",
  "connect.refusal.join_full_listed":
    "The main box already has {max} other boxes asking to join. On its Servers page, dismiss any you do not recognise, then choose Join again here.",
  "connect.refusal.join_full_recent":
    "The main box has had {max} requests to join in the last {minutes} minutes, counting ones ended by No or Start again, which its Servers page no longer lists. Wait until {retryAt}, then choose Join again. Dismissing a request on its Servers page frees a place sooner.",
  "connect.refusal.join_waiting":
    "This box is already waiting to join, or is still ending its last request. Choose Start again to cancel that request and make a new one.",
  "connect.refusal.join_approving":
    "The main box is already adding this box, so the request cannot be ended from here. Wait a moment: this box then finishes joining, or this page says what went wrong.",
  "connect.refusal.join_in_use":
    "This box's join is open on another page or device right now. Carry on there. If that page is closed, wait 15 seconds and choose Start again here.",
  "connect.refusal.join_handle_invalid":
    "This join was started on another page or device, so this page cannot finish it. Carry on there, or choose Start again.",
  "connect.refusal.unreachable":
    "This box got no usable answer from the main box at that address. Check the address and that the main box is switched on, then choose Join again.",
  "connect.refusal.clocks_apart":
    "The two boxes' clocks are more than 10 minutes apart (the main box reads {primaryAt}, this box {standbyAt}). If this box's time is wrong, connect it to the internet for a minute so it sets its clock, then choose Join again.",
  "connect.refusal.name_taken":
    "This box picked a name another box of the venue already uses. Nothing was changed. Choose Join again: it picks a new name.",
  "connect.refusal.insecure":
    "This page is not using a secure connection, so this box will not join from it. Open this box's setup page at an address starting with https://, then try again.",
  "connect.refusal.adopt_incomplete":
    "An earlier join of this box stopped partway. Reload this page to see how to clear it.",
  "connect.refusal.generic":
    "This box could not do that just now. Check the address and that the main box is switched on, then try again.",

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
    "Enter your real menus, staff and layouts, then practise with test payments. Nothing is sent to the tax agency.",
  "mode.live.heading": "Start a new restaurant",
  "mode.live.copy": "Every sale is sent to the tax agency (AEAT). You can't change this later.",
  "mode.existing.heading": "Join or recover a restaurant",
  "mode.existing.copy":
    "Add this box as a spare for a restaurant that's already running, or bring one back from a backup.",
  "mode.recover.heading": "Recover a restaurant",
  "mode.recover.copy": "Bring a restaurant back from a backup.",
  "mode.confirm.heading": "This is permanent",
  "mode.confirm.warning":
    "A new restaurant sends every sale to the tax agency (AEAT) and can NEVER become a demo — this is permanent.",
  "mode.confirm.understand": "I understand this cannot be undone",
  "mode.confirm.back": "Back",
  "mode.confirm.button": "Start a new restaurant",

  "admin.heading": "Your account",
  "admin.intro": "Create the account that manages this box. You can add more people later.",
  "admin.first_names.label": "First name(s)",
  "admin.first_names.error": "Enter your first name(s).",
  "admin.first_names.hint": "As on your ID",
  "admin.last_names.label": "Last name(s)",
  "admin.last_names.error": "Enter your last name(s).",
  "admin.last_names.hint": "As on your ID",
  "admin.display_name.label": "Display name",
  "admin.display_name.error": "Enter your display name.",
  "admin.display_name.hint": "The name colleagues see",
  "admin.email.label": "Email",
  "admin.email.error": "Enter your email.",
  "admin.email.hint": "To sign in and recover your account",
  "admin.password.label": "Password",
  "admin.password.error": "Enter your password.",
  "admin.password.hint": "To sign in to the dashboard",
  "admin.pin.label": "PIN",
  "admin.pin.error": "Enter your pin.",
  "admin.pin.hint": "Digits, to sign in at the till",
  "admin.show_password": "Show password",
  "admin.hide_password": "Hide password",
  "admin.password_shown": "Password shown",
  "admin.password_hidden": "Password hidden",
  "admin.show_pin": "Show PIN",
  "admin.hide_pin": "Hide PIN",
  "admin.fix_fields": "Correct the highlighted fields to continue.",
  "admin.back": "Back",
  "admin.next": "Next",

  "old_box.problem": "Confirm that the old box is switched off for good.",
  "old_box.wrote_at": "The old box wrote to its backup location at",
  "old_box.unchecked":
    "Whether the old box is still writing to its backup location could not be checked.",
  "old_box.consequence":
    "If it is still running, two boxes would sell from the same records, and that cannot be undone. Switch it off for good before you go on.",
  "old_box.gone": "The old box is switched off for good.",

  // The message's 120 is `NOMBRE_RAZON_MAX` (`packages/fiscal-verifactu/src/venue-fields.ts`).
  "server_fields.legal_name":
    "Keep the name to 120 characters or fewer, and remove any hidden characters the tax agency's records cannot carry — typing the name out instead of pasting it usually clears them.",
  "server_fields.tax_id": "Check the tax ID. A new business needs its own.",
  "server_fields.taxpayer_domicile": "Enter the full registered business address.",
  "server_fields.day_cutover":
    "That is not a time of day. Enter one from 00:00 to 23:59, such as 04:00.",
  "server_fields.series_code":
    "Use letters, numbers, and the characters / _ . and - only, up to 21 characters.",
} as const;

export const startEs: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Déjala en blanco para conservar tu contraseña.",
  "admin.pin.held_hint": "Déjalo en blanco para conservar tu PIN.",
  "admin.cloud_expired":
    "El servidor ha dejado de guardar tus credenciales de administrador. Vuelve a introducir la contraseña y el PIN para continuar.",
  "cloud_sign_in.heading": "Conecta con Waitron Cloud",
  "cloud_sign_in.copy":
    "Inicia sesión o crea una cuenta. Waitron conectará este servidor cuando guardes el local.",
  "cloud_sign_in.sign_in": "Iniciar sesión en Waitron Cloud",
  "cloud_sign_in.skip": "Omitir",
  "cloud_sign_in.error":
    "No se ha completado el inicio de sesión en Cloud. Inténtalo de nuevo o elige Omitir para terminar la configuración manualmente.",

  "emergency.heading": "Iniciar el local en la nube",
  "emergency.authenticator":
    "Necesitas una aplicación de autenticación configurada en Waitron antes de que fallara el servidor. No puedes configurarla aquí.",
  "emergency.no_passkeys": "Aquí no se ofrecen claves de acceso.",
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
    "Tu rol no permite iniciar el local en otro servidor. Entra con otra cuenta o usa la cuenta del propietario en Cloud.",
  "emergency.expired": "Tu sesión ha caducado. No se ha iniciado nada. Vuelve a iniciar sesión.",
  "emergency.throttled": "Demasiados intentos de acceso. Espera un minuto y vuelve a intentarlo.",
  "emergency.unavailable":
    "No se ha podido contactar con esta copia. Inténtalo de nuevo o abre la cuenta del propietario en Cloud.",
  "emergency.account": "Entrar en la cuenta del propietario en Cloud",
  "emergency.not_started":
    "El local no se ha iniciado aquí. La declaración y la activación aún no están disponibles.",
  "emergency.actor": "Sesión iniciada como {name}.",
  "emergency.stops": "Esta copia se detiene como máximo el",
  "emergency.sign_out": "Cerrar sesión",
  "emergency.fix_fields": "Corrige los campos marcados para iniciar sesión.",
  "emergency.required": "Introduce este valor.",
  "emergency.loading": "Leyendo esta copia…",
  "emergency.retry": "Volver a intentar",
  "emergency.source_contact": "Último contacto de Cloud con el servidor anterior:",
  "emergency.source_contact_unknown": "Se desconoce el último contacto con el servidor anterior.",
  "emergency.status_unavailable": "No se pudo consultar el estado en Cloud.",
  "emergency.status_source_recent":
    "Cloud detectó contacto reciente con el servidor anterior. Recarga la página para volver a comprobarlo.",
  "emergency.status_setting_off":
    "El arranque de emergencia está desactivado. Entra en la cuenta del propietario en Cloud para activarlo.",
  "emergency.status_level_inactive":
    "El arranque de emergencia necesita un plan Conectado activo. Consulta el plan en la cuenta de Cloud.",
  "emergency.status_no_payment_method":
    "El arranque de emergencia necesita un método de pago. Añádelo en la cuenta del propietario en Cloud.",
  "emergency.status_not_provisioned":
    "Cloud aún no puede iniciar este local. Consulta la disponibilidad en la cuenta de Cloud.",
  "emergency.status_state_not_ready":
    "Cloud no pudo comprobar si el arranque de emergencia está disponible.",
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
  "role.intro":
    "Restaura una copia de seguridad en este servidor cuando no haya otro servidor funcionando con datos más recientes del restaurante, o reconstrúyelo desde la copia continua de tu propio almacenamiento cuando el servidor anterior ya no esté. Una réplica solo puede sustituir al principal después de unirse a un principal en marcha.",
  "role.mirror.heading": "Añadir un nodo réplica",
  "role.mirror.copy":
    "Este servidor se une al principal y guarda una copia de los datos del restaurante. Cuando termina de unirse, puede sustituirlo: con un traspaso desde la página Servidores del principal, o con un cambio de emergencia si el principal falla. Un servidor nuevo no puede unirse a un principal que ya no está: para recuperar el restaurante en ese caso, elige Restaurar desde una copia de seguridad o Restaurar desde mi ubicación de la copia de seguridad.",
  "role.restore.heading": "Restaurar desde una copia de seguridad",
  "role.restore.copy":
    "Recupera el restaurante en este servidor nuevo desde una copia de seguridad cifrada de Waitron cuando no haya ningún otro servidor funcionando con datos más recientes del restaurante.",
  "role.bucket.heading": "Restaurar desde mi ubicación de la copia de seguridad",
  "role.bucket.copy":
    "Reconstruye el restaurante en este servidor nuevo a partir de la copia continua de tu propio almacenamiento, cuando el servidor anterior ya no esté. Necesitas sus datos, las claves de acceso y la clave maestra.",
  "role.back": "Volver",

  "connect.heading": "Unirse al servidor principal",
  "connect.intro":
    "Este servidor se une al servidor principal como servidor de reserva. Guarda una copia al día de los datos del local, así que puede tomar el relevo si el servidor principal falla o cuando elijas un traspaso planificado.",
  "connect.primary_url.label": "Dirección del servidor principal",
  "connect.primary_url.error": "Escribe la dirección del servidor principal.",
  "connect.primary_url.refused":
    "No se puede usar esta dirección. Escribe el nombre del servidor principal, empezando por https://, por ejemplo https://waitron.local. No se acepta una dirección IP de la red del local, como https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.fix_fields": "Corrige los campos marcados para continuar.",
  "connect.back": "Volver",
  "connect.join": "Unirse",
  "connect.start_again": "Empezar de nuevo",
  "connect.no": "No",
  "connect.try_again": "Volver a intentar",
  "connect.finish.bundle_fetch_failed":
    "Este servidor no ha podido obtener del servidor principal una copia que supere la comprobación, así que no se ha instalado nada. En la página Servidores del servidor principal, elige Retirar del local en la fila de este servidor y después Quitar de la lista. Luego elige Empezar de nuevo aquí para obtener un código nuevo.",
  "connect.confirm.bundle_fetch_failed":
    "Este servidor no ha recibido una respuesta útil del servidor principal a su Unirse. Comprueba que el servidor principal está encendido y vuelve a elegir Unirse.",
  "connect.reading": "Comprobando la unión de este servidor…",
  "connect.waiting.open_link": "Abre la página Servidores del servidor principal",
  "connect.waiting.open_after": " y elige Comprobar junto a la solicitud de este servidor.",
  "connect.waiting.lead": "¿El servidor principal muestra este código?",
  "connect.waiting.confirmed": "Ahora elige Añadir como reserva en el servidor principal.",
  "connect.waiting.time_left": "Tiempo restante: {minutes} min",
  "connect.approved": "El servidor principal ha añadido este servidor.",
  "connect.approved.finishing": "Este servidor está terminando de unirse…",
  "connect.elsewhere":
    "Se empezó una unión desde otra página o dispositivo. Esta página no puede mostrar su código. Elige Empezar de nuevo para empezar una aquí; la unión de la otra página terminará.",
  "connect.replaced":
    "La unión de esta página se terminó desde otra página o dispositivo, así que su código ya no vale. Elige Empezar de nuevo para obtener un código nuevo.",
  "connect.ended.dismissed":
    "En el servidor principal se descartó esta solicitud o se respondió No. Elige Empezar de nuevo para volver a pedir la unión.",
  "connect.ended.cancelled":
    "Esta solicitud se canceló, así que su código ya no vale y no se ha enviado nada. Elige Empezar de nuevo para obtener un código nuevo.",
  "connect.ended.stopped":
    "El servidor principal se detuvo a medias al aprobar este servidor, así que no se ha instalado nada. En la página Servidores del servidor principal, elige Retirar del local en la fila de este servidor y después Quitar de la lista. Luego elige Empezar de nuevo aquí.",
  "connect.ended.membership_full": "La lista de servidores del servidor principal está llena.",
  "connect.ended.membership_full_after_link":
    " e inicia sesión. Si ya hay un servidor retirado, elige Quitar de la lista en ese servidor. Si no, elige Retirar del local en un servidor que ya no uses y después Quitar de la lista. Luego elige Empezar de nuevo aquí.",
  "connect.ended.unknown":
    "El servidor principal terminó esta solicitud, así que su código ya no vale y no se ha enviado nada. Elige Empezar de nuevo para obtener un código nuevo.",
  "connect.ended.code_taken":
    "El servidor principal necesita que este servidor vuelva a pedir la unión. Elige Empezar de nuevo.",
  "connect.ended.invalid":
    "El servidor principal no ha podido leer la solicitud de este servidor. Elige Empezar de nuevo. Si vuelve a pasar, comprueba que los dos servidores tienen la misma versión de Waitron.",
  "connect.failed":
    "Esta unión se detuvo, así que su código ya no vale y no se ha enviado nada. Elige Empezar de nuevo para obtener un código nuevo.",
  "connect.failed.not_found":
    "El servidor principal ya no tiene esta solicitud: se agotó el tiempo o se reinició. Elige Empezar de nuevo.",
  "connect.failed.copy_invalid":
    "El servidor principal aprobó este servidor, pero la copia que envió no ha superado la comprobación, así que no se ha instalado nada. En la página Servidores del servidor principal, elige Retirar del local en la fila de este servidor y después Quitar de la lista. Luego elige Empezar de nuevo aquí.",
  "connect.refusal.join_invalid":
    "El servidor principal no ha podido leer la solicitud de este servidor. Vuelve a elegir Unirse. Si pasa otra vez, comprueba que los dos servidores tienen la misma versión de Waitron.",
  "connect.refusal.join_not_found":
    "El servidor principal ya no tiene esta solicitud: se agotó el tiempo o se reinició. Vuelve a elegir Unirse.",
  "connect.refusal.join_address_mismatch":
    "El servidor principal recibió la solicitud de este servidor desde una dirección de red que este servidor no tiene, así que algo en la red podría estar reenviándola. Vuelve a elegir Unirse. Si pasa otra vez, comprueba qué hay conectado entre los dos servidores.",
  "connect.refusal.join_code_taken":
    "El servidor principal necesita que este servidor vuelva a pedir la unión. Vuelve a elegir Unirse.",
  "connect.refusal.join_full_address":
    "El servidor principal ha recibido demasiadas solicitudes desde la dirección de este servidor en el último minuto. Espera un minuto y vuelve a elegir Unirse.",
  "connect.refusal.join_full_network":
    "El servidor principal ha recibido demasiadas solicitudes para unirse desde la red en el último minuto. Espera un minuto y vuelve a elegir Unirse. Si sigue pasando, algo en la red las está enviando.",
  "connect.refusal.join_full_listed":
    "Ya hay otros {max} servidores pidiendo unirse al servidor principal. En su página Servidores, descarta los que no reconozcas y vuelve a elegir Unirse aquí.",
  "connect.refusal.join_full_recent":
    "El servidor principal ha recibido {max} solicitudes para unirse en los últimos {minutes} minutos, contando las terminadas con No o Empezar de nuevo, que su página Servidores ya no muestra. Espera hasta el {retryAt} y vuelve a elegir Unirse. Descartar una solicitud en su página Servidores libera un sitio antes.",
  "connect.refusal.join_waiting":
    "Este servidor ya está esperando para unirse, o todavía está terminando su última solicitud. Elige Empezar de nuevo para cancelar esa solicitud y hacer otra.",
  "connect.refusal.join_approving":
    "El servidor principal ya está añadiendo este servidor, así que la solicitud no se puede terminar desde aquí. Espera un momento: este servidor terminará de unirse, o esta página dirá qué ha fallado.",
  "connect.refusal.join_in_use":
    "La unión de este servidor está abierta ahora en otra página o dispositivo. Continúa allí. Si esa página está cerrada, espera 15 segundos y elige Empezar de nuevo aquí.",
  "connect.refusal.join_handle_invalid":
    "Esta unión se empezó en otra página o dispositivo, así que esta página no puede terminarla. Continúa allí o elige Empezar de nuevo.",
  "connect.refusal.unreachable":
    "Este servidor no ha recibido una respuesta útil del servidor principal en esa dirección. Comprueba la dirección y que el servidor principal está encendido, y vuelve a elegir Unirse.",
  "connect.refusal.clocks_apart":
    "Los relojes de los dos servidores tienen más de 10 minutos de diferencia (el principal marca {primaryAt}, este servidor {standbyAt}). Si la hora de este servidor es incorrecta, conéctalo a internet un minuto para que ajuste su reloj y vuelve a elegir Unirse.",
  "connect.refusal.name_taken":
    "Este servidor eligió un nombre que ya usa otro servidor del local. No se ha cambiado nada. Vuelve a elegir Unirse: tomará otro nombre.",
  "connect.refusal.insecure":
    "Esta página no usa una conexión segura, así que este servidor no se unirá desde ella. Abre la página de configuración de este servidor en una dirección que empiece por https:// e inténtalo de nuevo.",
  "connect.refusal.adopt_incomplete":
    "Una unión anterior de este servidor se detuvo a medias. Recarga esta página para ver cómo resolverlo.",
  "connect.refusal.generic":
    "Este servidor no ha podido hacerlo ahora. Comprueba la dirección y que el servidor principal está encendido, e inténtalo de nuevo.",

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
    "Introduce tus cartas, tu personal y tus planos reales, y practica con pagos de prueba. No se envía nada a la AEAT.",
  "mode.live.heading": "Empezar un restaurante nuevo",
  "mode.live.copy": "Cada venta se envía a la AEAT. No podrás cambiarlo después.",
  "mode.existing.heading": "Unirse a un restaurante o recuperarlo",
  "mode.existing.copy":
    "Añade este servidor como reserva de un restaurante que ya está en marcha, o recupera uno desde una copia de seguridad.",
  "mode.recover.heading": "Recuperar un restaurante",
  "mode.recover.copy": "Recupera un restaurante desde una copia de seguridad.",
  "mode.confirm.heading": "Esto es permanente",
  "mode.confirm.warning":
    "Un restaurante nuevo envía cada venta a la AEAT y NUNCA puede convertirse en uno de demostración: es permanente.",
  "mode.confirm.understand": "Entiendo que no se puede deshacer",
  "mode.confirm.back": "Volver",
  "mode.confirm.button": "Empezar un restaurante nuevo",

  "admin.heading": "Tu cuenta",
  "admin.intro":
    "Crea la cuenta que gestiona este servidor. Puedes añadir más personas más adelante.",
  "admin.first_names.label": "Nombre(s)",
  "admin.first_names.error": "Introduce tu nombre o nombres.",
  "admin.first_names.hint": "Como en tu documento",
  "admin.last_names.label": "Apellido(s)",
  "admin.last_names.error": "Introduce tus apellidos.",
  "admin.last_names.hint": "Como en tu documento",
  "admin.display_name.label": "Nombre visible",
  "admin.display_name.error": "Introduce tu nombre visible.",
  "admin.display_name.hint": "El nombre que ven tus compañeros",
  "admin.email.label": "Correo electrónico",
  "admin.email.error": "Introduce tu correo electrónico.",
  "admin.email.hint": "Para entrar y recuperar tu cuenta",
  "admin.password.label": "Contraseña",
  "admin.password.error": "Introduce tu contraseña.",
  "admin.password.hint": "Para entrar en el panel",
  "admin.pin.label": "PIN",
  "admin.pin.error": "Introduce tu PIN.",
  "admin.pin.hint": "Cifras, para entrar en la caja",
  "admin.show_password": "Mostrar contraseña",
  "admin.hide_password": "Ocultar contraseña",
  "admin.password_shown": "Contraseña visible",
  "admin.password_hidden": "Contraseña oculta",
  "admin.show_pin": "Mostrar PIN",
  "admin.hide_pin": "Ocultar PIN",
  "admin.fix_fields": "Corrige los campos marcados para continuar.",
  "admin.back": "Volver",
  "admin.next": "Siguiente",

  "old_box.problem": "Confirma que el servidor anterior está apagado para siempre.",
  "old_box.wrote_at": "El servidor anterior escribió en su ubicación de la copia de seguridad el",
  "old_box.unchecked":
    "No se ha podido comprobar si el servidor anterior sigue escribiendo en su ubicación de la copia de seguridad.",
  "old_box.consequence":
    "Si sigue funcionando, dos servidores venderían a partir de los mismos registros, y eso no se puede deshacer. Apágalo para siempre antes de continuar.",
  "old_box.gone": "El servidor anterior está apagado para siempre.",

  "server_fields.legal_name":
    "Usa 120 caracteres como máximo y quita los caracteres ocultos que los registros de la Agencia Tributaria no admiten; suele bastar con escribir el nombre en lugar de pegarlo.",
  "server_fields.tax_id": "Revisa el NIF. Un negocio nuevo necesita el suyo.",
  "server_fields.taxpayer_domicile": "Introduce el domicilio fiscal completo del negocio.",
  "server_fields.day_cutover":
    "Esa no es una hora del día. Introduce una entre las 00:00 y las 23:59, por ejemplo las 04:00.",
  "server_fields.series_code":
    "Usa solo letras, números y los caracteres / _ . y - (hasta 21 caracteres).",
};

export const startCa: Record<keyof typeof startEn, string> = {
  "admin.password.held_hint": "Si deixes el camp en blanc, conservaràs la contrasenya.",
  "admin.pin.held_hint": "Si deixes el camp en blanc, conservaràs el PIN.",
  "admin.cloud_expired":
    "El servidor ja no conserva les credencials d’administració. Torna a introduir la contrasenya i el PIN per continuar.",
  "cloud_sign_in.heading": "Connecta’t a Waitron Cloud",
  "cloud_sign_in.copy":
    "Inicia sessió o crea un compte. Waitron connectarà el servidor quan guardis el local.",
  "cloud_sign_in.sign_in": "Inicia sessió a Waitron Cloud",
  "cloud_sign_in.skip": "Omet",
  "cloud_sign_in.error":
    "No s’ha completat l’inici de sessió al Cloud. Torna-ho a provar o tria Omet si vols acabar la configuració manualment.",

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
    "El teu rol no et permet iniciar el local en un altre servidor. Inicia sessió amb un altre compte o fes servir el compte del propietari al Cloud.",
  "emergency.expired": "La sessió ha caducat. No s’ha iniciat res. Torna a iniciar sessió.",
  "emergency.throttled": "Massa intents d’iniciar sessió. Espera un minut i torna-ho a provar.",
  "emergency.unavailable":
    "No s’ha pogut contactar amb la còpia. Torna-ho a provar o obre el compte del propietari al Cloud.",
  "emergency.account": "Inicia sessió al compte del propietari al Cloud",
  "emergency.not_started":
    "El local encara no s’ha iniciat aquí. La declaració i l’activació no estan disponibles de moment.",
  "emergency.actor": "Sessió iniciada com a {name}.",
  "emergency.stops": "Data i hora límit de funcionament de la còpia:",
  "emergency.sign_out": "Tanca la sessió",
  "emergency.fix_fields": "Cal corregir els camps marcats abans d’iniciar sessió.",
  "emergency.required": "El camp és obligatori.",
  "emergency.loading": "S’està llegint la còpia…",
  "emergency.retry": "Torna-ho a provar",
  "emergency.source_contact": "Últim contacte del Cloud amb el servidor anterior:",
  "emergency.source_contact_unknown":
    "El Cloud no sap quan va ser l’últim contacte amb el servidor anterior.",
  "emergency.status_unavailable": "No s’ha pogut consultar l’estat al Cloud.",
  "emergency.status_source_recent":
    "El Cloud ha detectat un contacte recent amb el servidor anterior. Torna a carregar la pàgina i comprova-ho.",
  "emergency.status_setting_off":
    "L’arrencada d’emergència està desactivada. Activa-la des del compte del propietari al Cloud.",
  "emergency.status_level_inactive":
    "L’arrencada d’emergència necessita un pla Connectat actiu. Consulta el pla al compte del Cloud.",
  "emergency.status_no_payment_method":
    "L’arrencada d’emergència necessita un mètode de pagament. El pots afegir des del compte del propietari al Cloud.",
  "emergency.status_not_provisioned":
    "El Cloud encara no pot iniciar el local. Consulta’n la disponibilitat al compte del Cloud.",
  "emergency.status_state_not_ready":
    "El Cloud no ha pogut comprovar si l’arrencada d’emergència està disponible.",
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
  "role.intro":
    "Si no hi ha cap altre servidor en funcionament amb dades més recents del restaurant, restaura una còpia de seguretat al servidor nou. Si el servidor anterior ja no hi és, pots reconstruir el restaurant a partir de la còpia contínua del teu emmagatzematge. Una rèplica només pot prendre el relleu després d’incorporar-se a un servidor principal en funcionament.",
  "role.mirror.heading": "Afegeix un node rèplica",
  "role.mirror.copy":
    "El servidor nou s’incorpora al servidor principal i conserva una còpia de les dades del restaurant. Un cop incorporat, pot prendre el relleu mitjançant un traspàs des de la pàgina Servidors del servidor principal o amb un canvi d’emergència si el servidor principal falla. Si el servidor principal ja no hi és, cap servidor nou s’hi pot incorporar. Si cal recuperar el restaurant, tria Restaura des d’una còpia de seguretat o Restaura des de la meva ubicació de la còpia de seguretat.",
  "role.restore.heading": "Restaura des d’una còpia de seguretat",
  "role.restore.copy":
    "Si no hi ha cap altre servidor en funcionament amb dades més recents del restaurant, recupera el restaurant al servidor nou des d’una còpia de seguretat xifrada de Waitron.",
  "role.bucket.heading": "Restaura des de la meva ubicació de la còpia de seguretat",
  "role.bucket.copy":
    "Si el servidor anterior ja no hi és, recupera el restaurant al servidor nou a partir de la còpia contínua del teu emmagatzematge. Necessites les seves dades, les claus d’accés i la clau mestra.",
  "role.back": "Enrere",

  "connect.heading": "Uneix-te al servidor principal",
  "connect.intro":
    "El servidor nou s’incorpora al servidor principal com a servidor de reserva. Manté al dia una còpia de les dades del local. Pot prendre el relleu si el servidor principal falla o si tries fer un traspàs planificat.",
  "connect.primary_url.label": "Adreça del servidor principal",
  "connect.primary_url.error": "Introdueix l’adreça del servidor principal.",
  "connect.primary_url.refused":
    "L’adreça indicada no es pot fer servir. Escriu el nom del servidor principal començant per https://, per exemple https://waitron.local. No s’accepten adreces IP de la xarxa del local com ara https://192.168.1.10.",
  "connect.primary_url.hint": "https://waitron.local",
  "connect.fix_fields": "Cal corregir els camps marcats abans de continuar.",
  "connect.back": "Enrere",
  "connect.join": "Uneix-te",
  "connect.start_again": "Torna a començar",
  "connect.no": "No",
  "connect.try_again": "Torna-ho a provar",
  "connect.finish.bundle_fetch_failed":
    "El servidor de reserva no ha pogut obtenir una còpia vàlida del servidor principal. No s’ha instal·lat res. A la pàgina Servidors del servidor principal, tria Treu del local a la fila del servidor de reserva i després Treu de la llista. Torna a la pàgina d’incorporació i tria Torna a començar. Obtindràs un codi nou.",
  "connect.confirm.bundle_fetch_failed":
    "El servidor de reserva no ha rebut una resposta vàlida del servidor principal a la sol·licitud d’incorporació. Comprova si el servidor principal està encès i torna a triar Uneix-te.",
  "connect.reading": "S’està comprovant la incorporació del servidor de reserva…",
  "connect.waiting.open_link": "Obre la pàgina Servidors del servidor principal",
  "connect.waiting.open_after":
    " i tria Comprova al costat de la sol·licitud del servidor de reserva.",
  "connect.waiting.lead": "El servidor principal mostra aquest codi?",
  "connect.waiting.confirmed": "Ara tria Afegeix com a servidor de reserva al servidor principal.",
  "connect.waiting.time_left": "Temps restant: {minutes} min",
  "connect.approved": "El servidor principal ha afegit el servidor de reserva.",
  "connect.approved.finishing": "El servidor de reserva s’està acabant d’incorporar…",
  "connect.elsewhere":
    "La incorporació s’ha iniciat des d’una altra pàgina o dispositiu. El codi només es pot mostrar a la pàgina d’origen. Tria Torna a començar si vols iniciar la incorporació des d’aquí. Es tancarà la de l’altra pàgina.",
  "connect.replaced":
    "La incorporació s’ha tancat des d’una altra pàgina o dispositiu. El codi ja no és vàlid. Tria Torna a començar i obtindràs un codi nou.",
  "connect.ended.dismissed":
    "Al servidor principal s’ha descartat la sol·licitud o s’ha respost No. Tria Torna a començar i es tornarà a enviar la sol·licitud.",
  "connect.ended.cancelled":
    "S’ha cancel·lat la sol·licitud. El codi ja no és vàlid i no s’ha enviat res. Tria Torna a començar i obtindràs un codi nou.",
  "connect.ended.stopped":
    "El servidor principal s’ha aturat mentre aprovava el servidor de reserva. No s’ha instal·lat res. A la pàgina Servidors del servidor principal, tria Treu del local a la fila del servidor de reserva i després Treu de la llista. Torna a la pàgina d’incorporació i tria Torna a començar.",
  "connect.ended.membership_full": "La llista de servidors del servidor principal és plena.",
  "connect.ended.membership_full_after_link":
    " i inicia sessió. Si ja hi ha un servidor retirat, tria Treu de la llista a la fila corresponent. Si no, tria Treu del local en un servidor que ja no facis servir i després Treu de la llista. Torna a la pàgina d’incorporació i tria Torna a començar.",
  "connect.ended.unknown":
    "El servidor principal ha tancat la sol·licitud. El codi ja no és vàlid i no s’ha enviat res. Tria Torna a començar i obtindràs un codi nou.",
  "connect.ended.code_taken":
    "El servidor principal demana una nova sol·licitud d’incorporació. Tria Torna a començar.",
  "connect.ended.invalid":
    "El servidor principal no ha pogut llegir la sol·licitud del servidor de reserva. Tria Torna a començar. Si torna a passar, comprova la versió de Waitron dels dos servidors. Ha de ser la mateixa.",
  "connect.failed":
    "La incorporació s’ha interromput. El codi ja no és vàlid i no s’ha enviat res. Tria Torna a començar i obtindràs un codi nou.",
  "connect.failed.not_found":
    "El servidor principal ja no té la sol·licitud. El termini s’ha esgotat o el servidor principal s’ha reiniciat. Tria Torna a començar.",
  "connect.failed.copy_invalid":
    "El servidor principal ha aprovat el servidor de reserva, però la còpia que ha enviat no ha superat les comprovacions. No s’ha instal·lat res. A la pàgina Servidors del servidor principal, tria Treu del local a la fila del servidor de reserva i després Treu de la llista. Torna a la pàgina d’incorporació i tria Torna a començar.",
  "connect.refusal.join_invalid":
    "El servidor principal no ha pogut llegir la sol·licitud del servidor de reserva. Torna a triar Uneix-te. Si torna a passar, comprova la versió de Waitron dels dos servidors. Ha de ser la mateixa.",
  "connect.refusal.join_not_found":
    "El servidor principal ja no té la sol·licitud. El termini s’ha esgotat o el servidor principal s’ha reiniciat. Torna a triar Uneix-te.",
  "connect.refusal.join_address_mismatch":
    "El servidor principal ha rebut la sol·licitud des d’una adreça de xarxa que no pertany al servidor de reserva. La xarxa pot estar reenviant la sol·licitud. Torna a triar Uneix-te. Si torna a passar, comprova què hi ha connectat entre els dos servidors.",
  "connect.refusal.join_code_taken":
    "El servidor principal demana una nova sol·licitud d’incorporació. Torna a triar Uneix-te.",
  "connect.refusal.join_full_address":
    "El servidor principal ha rebut massa sol·licituds des de l’adreça del servidor de reserva en l’últim minut. Espera un minut i torna a triar Uneix-te.",
  "connect.refusal.join_full_network":
    "El servidor principal ha rebut massa sol·licituds d’incorporació des de la xarxa en l’últim minut. Espera un minut i torna a triar Uneix-te. Si continua passant, algun element de la xarxa les està enviant.",
  "connect.refusal.join_full_listed":
    "Ja hi ha {max} servidors més que han demanat incorporar-se al servidor principal. A la pàgina Servidors del servidor principal, descarta les sol·licituds desconegudes. Torna a la pàgina d’incorporació i tria Uneix-te.",
  "connect.refusal.join_full_recent":
    "El servidor principal ha rebut {max} sol·licituds d’incorporació en els últims {minutes} minuts. S’hi compten les que s’han tancat amb No o Torna a començar, que ja no apareixen a la pàgina Servidors. Espera fins al {retryAt} i torna a triar Uneix-te. Si descartes una sol·licitud a la pàgina Servidors, alliberaràs un lloc abans.",
  "connect.refusal.join_waiting":
    "El servidor de reserva ja està esperant la incorporació o encara està tancant l’última sol·licitud. Tria Torna a començar. Es cancel·larà la sol·licitud i se’n farà una de nova.",
  "connect.refusal.join_approving":
    "El servidor principal ja està afegint el servidor de reserva. La sol·licitud no es pot tancar des de la pàgina d’incorporació. Espera un moment. El servidor de reserva s’acabarà d’incorporar o la pàgina et dirà què ha fallat.",
  "connect.refusal.join_in_use":
    "La incorporació del servidor de reserva està oberta en una altra pàgina o dispositiu. Continua a la pàgina d’origen. Si la pàgina està tancada, espera 15 segons i tria Torna a començar.",
  "connect.refusal.join_handle_invalid":
    "La incorporació s’ha iniciat en una altra pàgina o dispositiu. Acaba-la a la pàgina d’origen o tria Torna a començar.",
  "connect.refusal.unreachable":
    "El servidor de reserva no ha rebut cap resposta vàlida del servidor principal a l’adreça indicada. Revisa l’adreça i comprova si el servidor principal està encès. Després, torna a triar Uneix-te.",
  "connect.refusal.clocks_apart":
    "Hi ha més de 10 minuts de diferència entre els rellotges dels dos servidors. El principal marca {primaryAt} i el de reserva marca {standbyAt}. Si l’hora del servidor de reserva és incorrecta, connecta’l a internet durant un minut. El rellotge s’ajustarà. Torna a triar Uneix-te.",
  "connect.refusal.name_taken":
    "El servidor de reserva ha triat un nom que ja fa servir un altre servidor del local. No s’ha canviat res. Torna a triar Uneix-te i el servidor triarà un nom nou.",
  "connect.refusal.insecure":
    "Sense una connexió segura, el servidor de reserva no es pot incorporar. Obre la pàgina de configuració del servidor de reserva des d’una adreça HTTPS (https://) i torna-ho a provar.",
  "connect.refusal.adopt_incomplete":
    "Un intent anterior d’incorporar el servidor de reserva es va interrompre. Torna a carregar la pàgina i consulta les instruccions que hi trobaràs.",
  "connect.refusal.generic":
    "El servidor no ha pogut completar l’acció ara mateix. Revisa l’adreça i comprova si el servidor principal està encès. Després, torna-ho a provar.",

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
    "Configura les cartes, el personal i els plànols del teu restaurant i practica amb pagaments de prova. No s’envia res a l’Agència Tributària.",
  "mode.live.heading": "Inicia un restaurant nou",
  "mode.live.copy":
    "Cada venda s’envia a l’Agència Tributària (AEAT). Més endavant no ho podràs canviar.",
  "mode.existing.heading": "Uneix-te a un restaurant o recupera’l",
  "mode.existing.copy":
    "Incorpora el servidor nou com a reserva d’un restaurant que ja està en funcionament o recupera’n un des d’una còpia de seguretat.",
  "mode.recover.heading": "Recupera un restaurant",
  "mode.recover.copy": "Recupera un restaurant des d’una còpia de seguretat.",
  "mode.confirm.heading": "Aquesta decisió és permanent",
  "mode.confirm.warning":
    "Un restaurant nou envia cada venda a l’Agència Tributària (AEAT) i MAI es pot convertir en un restaurant de demostració. És una decisió permanent.",
  "mode.confirm.understand": "Entenc que no es pot desfer",
  "mode.confirm.back": "Enrere",
  "mode.confirm.button": "Inicia un restaurant nou",

  "admin.heading": "El teu compte",
  "admin.intro":
    "Crea el compte d’administració del servidor. Més endavant hi podràs afegir més persones.",
  "admin.first_names.label": "Nom o noms",
  "admin.first_names.error": "Introdueix el teu nom o noms.",
  "admin.first_names.hint": "Tal com consta al document d’identitat",
  "admin.last_names.label": "Cognom o cognoms",
  "admin.last_names.error": "Introdueix el teu cognom o cognoms.",
  "admin.last_names.hint": "Tal com consta al document d’identitat",
  "admin.display_name.label": "Nom visible",
  "admin.display_name.error": "Introdueix el teu nom visible.",
  "admin.display_name.hint": "El nom que veu la resta del personal",
  "admin.email.label": "Correu electrònic",
  "admin.email.error": "Introdueix el teu correu electrònic.",
  "admin.email.hint": "Adreça d’accés i de recuperació del compte",
  "admin.password.label": "Contrasenya",
  "admin.password.error": "Introdueix la contrasenya.",
  "admin.password.hint": "Accés al tauler",
  "admin.pin.label": "PIN",
  "admin.pin.error": "Introdueix el teu PIN.",
  "admin.pin.hint": "Xifres d’accés a la caixa",
  "admin.show_password": "Mostra la contrasenya",
  "admin.hide_password": "Amaga la contrasenya",
  "admin.password_shown": "Contrasenya visible",
  "admin.password_hidden": "Contrasenya amagada",
  "admin.show_pin": "Mostra el PIN",
  "admin.hide_pin": "Amaga el PIN",
  "admin.fix_fields": "Cal corregir els camps marcats abans de continuar.",
  "admin.back": "Enrere",
  "admin.next": "Següent",

  "old_box.problem": "Confirma que el servidor anterior està apagat definitivament.",
  "old_box.wrote_at":
    "Data i hora en què el servidor anterior va escriure dades a la seva ubicació de la còpia de seguretat:",
  "old_box.unchecked":
    "No s’ha pogut comprovar si el servidor anterior continua escrivint a la seva ubicació de la còpia de seguretat.",
  "old_box.consequence":
    "Si encara funciona, dos servidors farien vendes a partir dels mateixos registres, i això no es pot desfer. Apaga’l definitivament abans de continuar.",
  "old_box.gone": "El servidor anterior està apagat definitivament.",

  "server_fields.legal_name":
    "El nom pot tenir com a màxim 120 caràcters. Elimina els caràcters ocults que els registres de l’Agència Tributària no admeten. Normalment n’hi ha prou d’escriure el nom en lloc d’enganxar-lo.",
  "server_fields.tax_id": "Comprova el NIF. Cada negoci nou ha de tenir el seu.",
  "server_fields.taxpayer_domicile": "Introdueix el domicili fiscal complet del negoci.",
  "server_fields.day_cutover":
    "L’hora indicada no és vàlida. Introdueix una hora entre les 00:00 i les 23:59, per exemple 04:00.",
  "server_fields.series_code":
    "Fes servir només lletres, números i els caràcters / _ . i -, fins a un màxim de 21 caràcters.",
};

export const startValencia = {
  "cloud_sign_in.copy":
    "Inicia sessió o crea un compte. Waitron connectarà el servidor quan guardes el local.",
  "admin.cloud_expired":
    "El servidor ja no conserva les credencials d’administració. Torna a introduir la contrasenya i el PIN per a continuar.",
  "emergency.authenticator":
    "Necessites una aplicació d’autenticació configurada a Waitron abans de l’avaria del servidor. Ací no la pots configurar.",
  "emergency.no_passkeys": "Ací no pots fer servir claus d’accés.",
  "emergency.email_invalid": "Introduïx una adreça electrònica vàlida.",
  "emergency.not_started":
    "El local encara no s’ha iniciat ací. La declaració i l’activació no estan disponibles de moment.",
  "connection.heading": "És segura esta pàgina?",
  "connection.install_before_continuing":
    ", instal·la el certificat d’este servidor abans de continuar.",
  "connection.join": "Unix-te o recupera",
  "role.heading": "Unix-te a un restaurant existent o recupera’l",
  "role.mirror.heading": "Afig un node rèplica",
  "role.mirror.copy":
    "El servidor nou s’incorpora al servidor principal i conserva una còpia de les dades del restaurant. Un cop incorporat, pot prendre el relleu mitjançant un traspàs des de la pàgina Servidors del servidor principal o amb un canvi d’emergència si el servidor principal falla. Si el servidor principal ja no hi és, cap servidor nou s’hi pot incorporar. Si cal recuperar el restaurant, tria Restaura des d’una còpia de seguretat o Restaura des de la meua ubicació de la còpia de seguretat.",
  "role.bucket.heading": "Restaura des de la meua ubicació de la còpia de seguretat",
  "role.bucket.copy":
    "Si el servidor anterior ja no hi és, recupera el restaurant al servidor nou a partir de la còpia contínua del teu emmagatzematge. Necessites les seues dades, les claus d’accés i la clau mestra.",
  "old_box.wrote_at":
    "Data i hora en què el servidor anterior va escriure dades a la seua ubicació de la còpia de seguretat:",
  "old_box.unchecked":
    "No s’ha pogut comprovar si el servidor anterior continua escrivint a la seua ubicació de la còpia de seguretat.",
  "connect.heading": "Unix-te al servidor principal",
  "connect.primary_url.error": "Introduïx l’adreça del servidor principal.",
  "connect.join": "Unix-te",
  "connect.finish.bundle_fetch_failed":
    "El servidor de reserva no ha pogut obtindre una còpia vàlida del servidor principal. No s’ha instal·lat res. En la pàgina Servidors del servidor principal, tria Trau del local en la fila del servidor de reserva i després Trau de la llista. Torna a la pàgina d’incorporació i tria Torna a començar. Obtindràs un codi nou.",
  "connect.confirm.bundle_fetch_failed":
    "El servidor de reserva no ha rebut una resposta vàlida del servidor principal a la sol·licitud d’incorporació. Comprova si el servidor principal està encès i torna a triar Unix-te.",
  "connect.waiting.lead": "El servidor principal mostra este codi?",
  "connect.waiting.confirmed": "Ara tria Afig com a servidor de reserva al servidor principal.",
  "connect.elsewhere":
    "La incorporació s’ha iniciat des d’una altra pàgina o dispositiu. El codi només es pot mostrar a la pàgina d’origen. Tria Torna a començar si vols iniciar la incorporació des d’ací. Es tancarà la de l’altra pàgina.",
  "connect.ended.stopped":
    "El servidor principal s’ha parat mentre aprovava el servidor de reserva. No s’ha instal·lat res. En la pàgina Servidors del servidor principal, tria Trau del local en la fila del servidor de reserva i després Trau de la llista. Torna a la pàgina d’incorporació i tria Torna a començar.",
  "connect.ended.membership_full_after_link":
    " i inicia sessió. Si ja hi ha un servidor retirat, tria Trau de la llista en la fila corresponent. Si no, tria Trau del local en un servidor que ja no faces servir i després Trau de la llista. Torna a la pàgina d’incorporació i tria Torna a començar.",
  "connect.failed.copy_invalid":
    "El servidor principal ha aprovat el servidor de reserva, però la còpia que ha enviat no ha superat les comprovacions. No s’ha instal·lat res. En la pàgina Servidors del servidor principal, tria Trau del local en la fila del servidor de reserva i després Trau de la llista. Torna a la pàgina d’incorporació i tria Torna a començar.",
  "connect.refusal.join_invalid":
    "El servidor principal no ha pogut llegir la sol·licitud del servidor de reserva. Torna a triar Unix-te. Si torna a passar, comprova la versió de Waitron dels dos servidors. Ha de ser la mateixa.",
  "connect.refusal.join_not_found":
    "El servidor principal ja no té la sol·licitud. El termini s’ha esgotat o el servidor principal s’ha reiniciat. Torna a triar Unix-te.",
  "connect.refusal.join_address_mismatch":
    "El servidor principal ha rebut la sol·licitud des d’una adreça de xarxa que no pertany al servidor de reserva. La xarxa pot estar reenviant la sol·licitud. Torna a triar Unix-te. Si torna a passar, comprova què hi ha connectat entre els dos servidors.",
  "connect.refusal.join_code_taken":
    "El servidor principal demana una nova sol·licitud d’incorporació. Torna a triar Unix-te.",
  "connect.refusal.join_full_address":
    "El servidor principal ha rebut massa sol·licituds des de l’adreça del servidor de reserva en l’últim minut. Espera un minut i torna a triar Unix-te.",
  "connect.refusal.join_full_network":
    "El servidor principal ha rebut massa sol·licituds d’incorporació des de la xarxa en l’últim minut. Espera un minut i torna a triar Unix-te. Si continua passant, algun element de la xarxa les està enviant.",
  "connect.refusal.join_full_listed":
    "Ja hi ha {max} servidors més que han demanat incorporar-se al servidor principal. A la pàgina Servidors del servidor principal, descarta les sol·licituds desconegudes. Torna a la pàgina d’incorporació i tria Unix-te.",
  "connect.refusal.join_full_recent":
    "El servidor principal ha rebut {max} sol·licituds d’incorporació en els últims {minutes} minuts. S’hi compten les que s’han tancat amb No o Torna a començar, que ja no apareixen a la pàgina Servidors. Espera fins al {retryAt} i torna a triar Unix-te. Si descartes una sol·licitud a la pàgina Servidors, alliberaràs un lloc abans.",
  "connect.refusal.unreachable":
    "El servidor de reserva no ha rebut cap resposta vàlida del servidor principal a l’adreça indicada. Revisa l’adreça i comprova si el servidor principal està encès. Després, torna a triar Unix-te.",
  "connect.refusal.clocks_apart":
    "Hi ha més de 10 minuts de diferència entre els rellotges dels dos servidors. El principal marca {primaryAt} i el de reserva marca {standbyAt}. Si l’hora del servidor de reserva és incorrecta, connecta’l a internet durant un minut. El rellotge s’ajustarà. Torna a triar Unix-te.",
  "connect.refusal.name_taken":
    "El servidor de reserva ha triat un nom que ja fa servir un altre servidor del local. No s’ha canviat res. Torna a triar Unix-te i el servidor triarà un nom nou.",
  "mode.heading": "Configura este servidor",
  "mode.other_box":
    "En esta xarxa ja hi ha un altre servidor Waitron amb un restaurant en funcionament.",
  "mode.join_spare.heading": "Unix-te com a servidor de reserva",
  "mode.existing.heading": "Unix-te a un restaurant o recupera’l",
  "mode.confirm.heading": "Esta decisió és permanent",
  "admin.first_names.error": "Introduïx el teu nom o noms.",
  "admin.last_names.error": "Introduïx el teu cognom o cognoms.",
  "admin.display_name.error": "Introduïx el teu nom visible.",
  "admin.email.error": "Introduïx el teu correu electrònic.",
  "admin.password.error": "Introduïx la contrasenya.",
  "admin.pin.error": "Introduïx el teu PIN.",
  "server_fields.taxpayer_domicile": "Introduïx el domicili fiscal complet del negoci.",
  "server_fields.day_cutover":
    "L’hora indicada no és vàlida. Introduïx una hora entre les 00:00 i les 23:59, per exemple 04:00.",
} satisfies Partial<typeof startCa>;
