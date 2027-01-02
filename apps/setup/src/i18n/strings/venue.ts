// The venue, review and cert screens, and certificate-export-help.ts.

export const venueEn = {
  "email.required":
    "Setup can't finish until your mail server accepts a test message. Press Send test message.",
  "email.heading": "Set up email",
  "email.cloud_checking": "Checking Cloud email… If you continue now, setup uses your mail server.",
  "email.cloud_expired":
    "This page no longer has your Waitron Cloud sign-in. Sign in again to check whether Waitron Cloud can send your emails.",
  "email.cloud_failed":
    "This box couldn't check whether Waitron Cloud can send your emails. Try again, or set up your mail server below.",
  "email.cloud_imported":
    "Waitron Cloud can't send your emails when you import a configuration export. Set up your mail server below.",
  "email.cloud_not_configured":
    "This box can't sign in to Waitron Cloud, so Waitron Cloud can't send your emails. Set up your mail server below.",
  "email.cloud_signed_out":
    "Sign in to see if Waitron Cloud can send your emails, or set up your mail server below. The Cloud sign-in step takes you back to the venue details.",
  "email.cloud_unavailable":
    "Waitron Cloud can't send your emails for this setup. Set up your mail server below.",
  "email.cloud_wrong_address":
    "You can only sign in to Waitron Cloud when this box is open at {address}. Open this page there, or set up your mail server below.",
  "email.cloud_sign_in": "Sign in to Waitron Cloud",
  "email.cloud_blank": "Leave the mail server blank to send your emails through Waitron Cloud.",
  "email.intro": "Send a test message to {recipient} before continuing.",
  "email.intro_optional":
    "To add your own mail server, enter its settings and send a test message to {recipient}.",
  "email.server.label": "Mail server",
  "email.server.hint": "smtp.example.com",
  "email.server.error": "Enter a mail server hostname.",
  "email.port.label": "Port",
  "email.port.hint": "e.g. {port}",
  "email.port.error": "Enter a whole port number from 1 to 65535.",
  "email.encryption.label": "Encryption",
  "email.encryption.error": "Choose STARTTLS or TLS.",
  "email.user.label": "Username",
  "email.user.hint": "Your mail server username",
  "email.user.error": "Enter your mail server's username.",
  "email.password.label": "Password",
  "email.password.hint": "Your mail server password",
  "email.password.error": "Enter your mail server's password.",
  "email.from.label": "Sender email",
  "email.from.hint": "invoices@example.com",
  "email.from.error": "Enter a valid sender email address.",
  "email.accepted": "The mail server accepted the test message. Check your inbox.",
  "email.test_host_not_found":
    "No mail server was found with this name. Check the spelling and this box's internet connection.",
  "email.test_connection_refused":
    "This mail server refused the connection on this port. Check the port.",
  "email.test_starttls_refused":
    "This mail server doesn't accept STARTTLS on this port. Choose TLS or try another port.",
  "email.test_tls_refused":
    "This mail server doesn't accept TLS on this port. Choose STARTTLS or try another port.",
  "email.test_certificate_untrusted":
    "This mail server's certificate isn't trusted, so Waitron didn't send your password to it. Check that the mail server name is correct.",
  "email.test_login_refused":
    "This mail server refused this username and password. Check both, then send the test message again.",
  "email.test_login_required":
    "This mail server doesn't accept a username and password on this port. Try another port.",
  "email.test_timeout":
    "Timed out contacting this mail server. Check the mail server name and port, and that this box is connected to the internet.",
  "email.test_refused":
    "This mail server didn't confirm that it accepted the test message. Check these settings and this box's internet connection, then send the test message again.",
  "email.failed": "Request unsuccessful, please try again.",
  "email.back": "Back",
  "email.next": "Continue",
  "email.test": "Send test message",
  "email.testing": "Sending test…",
  "email.test_help": "Help with the test result",

  "venue.heading": "Your venue",
  "venue.cloud_account": "Signed in to Waitron Cloud as {email}.",
  "venue.other_cloud_account": "Use another account",
  "venue.intro_demo":
    "Waitron supplies a made-up business identity and invoice settings; you can review them before setup.",
  "venue.section.business": "Business",
  "venue.section.venue": "Venue",

  "venue.label.country": "Country",
  "venue.label.tax_id": "Tax ID",
  "venue.label.legal_name": "Legal name",
  "venue.label.taxpayer_domicile": "Registered business address",
  "venue.label.registered_same": "Same as the venue's address",
  "venue.hint.registered_same": "The venue's address is asked for below, under Venue.",
  "venue.label.registered_province": "Province (optional)",
  "venue.hint.registered_province": "Province or region",
  "venue.error.registered_postal_code": "Enter a valid postal code.",
  "venue.error.registered_same_refused":
    "This box didn't accept the venue's address as the registered business address. Enter the registered address separately.",
  "venue.error.city_comma": "Write the city without a comma.",
  "venue.label.venue_name": "Venue name",
  "venue.label.invoice_locales": "Default receipt language",
  "venue.label.staff_language": "Working language",
  "venue.field.staff_language": "working language",
  "venue.staff_language.en": "English",
  "venue.staff_language.es": "Spanish",
  "venue.staff_language.ca": "Catalan",
  "venue.staff_language.ca-ES-valencia": "Valencian",
  "venue.staff_language.gl": "Galician",
  "venue.staff_language.eu": "Basque",
  "venue.staff_language.help":
    "Your initial menu, courses and other starter names are created in this language. Demo also uses it to name sample dishes and prep stations. Choose your screen and receipt languages separately.",
  "venue.error.staff_language": "Choose an available working language.",
  "review.staff_language": "Working language",
  "venue.label.address_line1": "Address line 1",
  "venue.label.address_line2": "Address line 2 (optional)",
  "venue.label.postal_code": "Postal code",
  "venue.label.city": "City",
  "venue.label.province": "Province",
  "venue.label.province_region": "Province / region",
  "venue.label.day_cutover": "Business day cutover",

  "venue.select_province": "Select province",
  "venue.combobox_search": "Search",
  "venue.combobox_no_results": "No results",
  "venue.fiscal_territory": "Fiscal territory: {territory}",
  "venue.time_zone": "Time zone: {zone}",
  "venue.invoice_locales_help_label": "Help with the default receipt language",
  "venue.invoice_locales_help":
    "Choose the language receipts print in by default. Staff can choose another available language at the till.",

  // Each `venue.field.*` fills `{field}` in the three sentences after it. Spanish carries the
  // article in the field, so the sentences read correctly whatever the noun's gender.
  "venue.field.country": "country",
  "venue.field.tax_id": "tax ID",
  "venue.field.legal_name": "legal name",
  "venue.field.name": "venue name",
  "venue.field.address_line1": "street address",
  "venue.field.address_line2": "address detail",
  "venue.field.postal_code": "postal code",
  "venue.field.city": "city",
  "venue.field.province": "province",
  "venue.field.day_cutover": "business day cutover",
  "venue.check_field": "Check the {field}.",
  "venue.help_with_field": "Help with {field}",

  "venue.help.country":
    "Choose the country where your business is registered. It determines the available address and tax settings.",
  "venue.hint.tax_id": "Of the business that issues the invoices",
  "venue.hint.legal_name": "As on the business's tax documents",
  "venue.hint.name": "The name you use for this venue",
  "venue.help.name":
    "The name you use for this venue. You can keep the suggested name or change it.",
  "venue.hint.address_line1": "Street and building number",
  "venue.hint.address_line2": "Floor, unit or other detail",
  "venue.address_lookup.unavailable":
    "This address couldn't be filled in automatically. Type it yourself.",
  "venue.address_lookup.other_country": "This address isn't in {country}. Choose another address.",
  "venue.hint.postal_code": "Used to suggest the province",
  "venue.hint.city": "Town or city",
  "venue.help.province":
    "The province must match the postal code. It determines the fiscal territory and time zone.",
  "venue.hint.imported_day_start": "You can change this time in Venue settings after setup.",
  "venue.help.day_cutover":
    "Sales before this time belong to the previous business day. The venue should be closed at this time. Table bills still open then get their receipt, without printing.",

  "venue.error.invoice_locales": "Choose the default receipt language.",
  "venue.error.tax_id": "Enter a valid tax ID for the selected country.",
  "venue.error.postal_code": "Enter a valid postal code that matches the province.",
  "venue.error.territory_unsupported": "Setup is not available for this fiscal territory yet.",
  "venue.error.province": "Choose the province that matches the postal code.",

  "venue.locale.es_es": "Spanish (España)",
  "venue.locale.ca_es": "Catalan (Català)",
  "venue.locale.ca_es_valencia": "Valencian (Valencià)",
  "venue.locale.gl_es": "Galician (Galego)",
  "venue.locale.eu_es": "Basque (Euskara)",

  "venue.back": "Back",
  "venue.next": "Next",

  "review.error_reports": "Send automatic error reports to Waitron Cloud",
  "review.error_reports_detail":
    "Help fix Waitron by sending error codes, sources, the Waitron version, times and counts. Reports are linked to this box’s Cloud registration. You can change this choice in Cloud services.",
  "review.error_reports_example": "Example report",
  "review.error_reports_no_example": "There is no example report for this version of Waitron.",
  "review.heading": "Review and provision",
  "review.demo_defaults":
    "The legal name and tax ID below are Waitron's fixed demo values. They are made up. Waitron also supplied the other business and invoice defaults below. Demo does not submit invoices to the tax agency.",
  "review.country": "Country",
  "review.tax_id": "Tax ID",
  "review.legal_name": "Legal name",
  "review.taxpayer_domicile": "Registered business address",
  "review.venue_name": "Venue",
  "review.address": "Address",
  "review.invoice_locales": "Default receipt language",
  "review.day_cutover": "Business day cutover",
  "review.group.business": "Business",
  "review.group.venue": "Venue",
  "review.group.account": "Your account",
  "review.edit": "Edit",
  "review.operator": "Operator",
  "review.operator_display_name": "Operator display name",
  "review.operator_email": "Operator email",
  "review.cert": "AEAT certificate",
  "review.cert_attached": "attached",
  "review.cert_not_attached": "not attached",
  "review.back": "Back",
  "review.aeat_unreachable":
    "This box couldn't confirm whether AEAT accepted the test invoice. AEAT may be unavailable, or this box may not be connected to the internet. Check this box's internet connection, then press Provision this box again.",
  "review.aeat_unreadable":
    "AEAT replied, but the reply shown on this page doesn't confirm whether AEAT accepted the test invoice. Press Provision this box to try again.",
  "review.aeat_reply": "AEAT's reply",
  "review.provision": "Provision this box",

  "cert.heading": "AEAT certificate",
  "cert.before_venue":
    "Waitron uses the certificate to fill your tax ID and legal name where available.",
  "cert.intro": "A live Spanish venue files invoices to AEAT with a certificate.",
  "cert.file_label": "Certificate file (.pfx or .p12)",
  "cert.file_help_label": "Help with certificate file",
  "cert.file_help":
    "Choose the exported signing certificate, including its private key, so this box can send invoices to AEAT.",
  "cert.loaded": "Certificate loaded.",
  "cert.loaded_named": "Certificate loaded — {name}.",
  "cert.passphrase_label": "Certificate password",
  "cert.passphrase_hint": "The password set when exporting",
  "cert.show_passphrase": "Show certificate password",
  "cert.hide_passphrase": "Hide certificate password",
  "cert.file_unreadable": "This certificate file couldn't be read. Choose it again.",
  "cert.refusal.passphrase_wrong": "The certificate password is incorrect.",
  "cert.refusal.unreadable": "Choose a valid .pfx or .p12 certificate file.",
  "cert.refusal.too_large":
    "This file is too large to be a certificate. Choose a .pfx or .p12 file.",
  "cert.refusal.unavailable": "This box couldn't check this certificate. Try again.",
  "cert.refusal.busy":
    "This box is still checking another certificate. Wait a moment, then try again.",
  "cert.checking": "Checking the certificate…",
  "venue.hint.certificate_tax_id": "This tax ID comes from your certificate.",
  "cert.refusal.setup_stopped": "Setup stopped. No invoice was issued.",
  "cert.refusal.old_encryption":
    "This certificate file uses an old encryption that this box can't open. Export the certificate again from a newer browser or computer, then choose the new file.",
  "cert.refusal.no_private_key":
    "This certificate file doesn't include a usable private key, so this box can't send invoices to AEAT with it. Export the certificate again with its private key, then choose the new file.",
  "cert.refusal.expired": "This certificate has expired. Choose a current certificate.",
  "cert.refusal.invalid_tax_id":
    "The tax ID in this certificate isn't valid. Choose another certificate.",
  "cert.refusal.not_yet_valid":
    "This certificate isn't valid yet, according to this box's clock. Check this box's date and time, or choose another certificate.",
  "cert.refusal.other_taxpayer":
    "This certificate is for tax ID {certificateTaxId}, but the venue's tax ID is {taxId}. Choose the venue's certificate or correct its tax ID.",
  "cert.guide": "Certificate help",
  "cert.back": "Back",
  "cert.next": "Next",

  "cert_help.aria_label": "Export your signing certificate",
  "cert_help.heading": "Where to find your certificate",
  "cert_help.intro": "Export the signing certificate on the computer where it is installed.",
  "cert_help.choose": "Choose the instructions for that computer or browser below.",
  "cert_help.transfer":
    "If your certificate is on another computer, export it there and transfer the file to this device.",
  "cert_help.other_guides": "Exporting from a different computer or browser?",
  "cert_help.fnmt_link": "FNMT export instructions",
  "cert_help.windows.title": "Windows (Chrome)",
  "cert_help.windows.step1":
    "In Chrome Settings, open Privacy and security, then Security, Manage certificates and Manage imported certificates from Windows.",
  "cert_help.windows.step2":
    "Select your signing certificate and choose Export. In the Windows wizard, choose to export the private key and keep the default export format.",
  "cert_help.windows.step3":
    "Set and confirm an export password, choose where to save the file, then finish the wizard. Choose the resulting .pfx or .p12 file below and enter that export password.",
  "cert_help.mac.title": "macOS (Keychain Access)",
  "cert_help.mac.step1":
    "Open Keychain Access from Applications, Utilities. Under My Certificates, select your signing certificate.",
  "cert_help.mac.step2": "Choose File, Export Items. Choose a name and folder for the .p12 file.",
  "cert_help.mac.step3":
    "Set and confirm an export password. Choose the saved .p12 file below and enter that password.",
  "cert_help.firefox.title": "Firefox",
  "cert_help.firefox.step1":
    "Open Firefox Settings and find Certificates. Open the certificate manager and its Your Certificates tab.",
  "cert_help.firefox.step2":
    "Select your signing certificate and choose Backup. Choose a folder and a filename ending in .p12.",
  "cert_help.firefox.step3":
    "Enter Firefox's primary password if requested, then set and confirm a password for the exported copy. Choose that .p12 file below and enter the export password.",
} as const;

export const venueEs: Record<keyof typeof venueEn, string> = {
  "email.required":
    "La configuración no puede terminar hasta que tu servidor de correo acepte un mensaje de prueba. Pulsa «Enviar mensaje de prueba».",
  "email.heading": "Configura el correo electrónico",
  "email.cloud_checking":
    "Comprobando el correo de Cloud… Si continúas ahora, la configuración usará tu servidor de correo.",
  "email.cloud_expired":
    "Esta página ya no tiene tu inicio de sesión en Waitron Cloud. Vuelve a iniciar sesión para comprobar si Waitron Cloud puede enviar tus correos.",
  "email.cloud_failed":
    "Este servidor no ha podido comprobar si Waitron Cloud puede enviar tus correos. Vuelve a intentarlo o configura tu servidor de correo abajo.",
  "email.cloud_imported":
    "Waitron Cloud no puede enviar tus correos cuando importas una exportación de configuración. Configura tu servidor de correo abajo.",
  "email.cloud_not_configured":
    "Este servidor no puede iniciar sesión en Waitron Cloud, así que Waitron Cloud no puede enviar tus correos. Configura tu servidor de correo abajo.",
  "email.cloud_signed_out":
    "Inicia sesión en Waitron Cloud para ver si puede enviar tus correos o configura tu servidor de correo abajo. El paso de inicio de sesión te devuelve a los datos del local.",
  "email.cloud_unavailable":
    "Waitron Cloud no puede enviar tus correos en esta configuración. Configura tu servidor de correo abajo.",
  "email.cloud_wrong_address":
    "Solo puedes iniciar sesión en Waitron Cloud cuando este servidor está abierto en {address}. Abre esta página allí o configura tu servidor de correo abajo.",
  "email.cloud_sign_in": "Iniciar sesión en Waitron Cloud",
  "email.cloud_blank":
    "Deja en blanco el servidor de correo para enviar tus correos a través de Waitron Cloud.",
  "email.intro": "Envía un mensaje de prueba a {recipient} antes de continuar.",
  "email.intro_optional":
    "Para añadir tu propio servidor de correo, introduce sus ajustes y envía un mensaje de prueba a {recipient}.",
  "email.server.label": "Servidor de correo",
  "email.server.hint": "smtp.example.com",
  "email.server.error": "Introduce el nombre del servidor de correo.",
  "email.port.label": "Puerto",
  "email.port.hint": "p. ej. {port}",
  "email.port.error": "Introduce un número de puerto entero entre 1 y 65535.",
  "email.encryption.label": "Cifrado",
  "email.encryption.error": "Elige STARTTLS o TLS.",
  "email.user.label": "Nombre de usuario",
  "email.user.hint": "El nombre de usuario del servidor de correo",
  "email.user.error": "Introduce el nombre de usuario de tu servidor de correo.",
  "email.password.label": "Contraseña",
  "email.password.hint": "La contraseña del servidor de correo",
  "email.password.error": "Introduce la contraseña de tu servidor de correo.",
  "email.from.label": "Correo del remitente",
  "email.from.hint": "facturas@example.com",
  "email.from.error": "Introduce una dirección válida para el remitente.",
  "email.accepted": "El servidor de correo ha aceptado la prueba. Revisa tu bandeja.",
  "email.test_host_not_found":
    "No se ha encontrado ningún servidor de correo con este nombre. Comprueba el nombre y la conexión a internet de este servidor Waitron.",
  "email.test_connection_refused":
    "Este servidor de correo ha rechazado la conexión en este puerto. Comprueba el puerto.",
  "email.test_starttls_refused":
    "Este servidor de correo no acepta STARTTLS en este puerto. Elige TLS o prueba otro puerto.",
  "email.test_tls_refused":
    "Este servidor de correo no acepta TLS en este puerto. Elige STARTTLS o prueba otro puerto.",
  "email.test_certificate_untrusted":
    "El certificado de este servidor de correo no es de confianza, así que Waitron no le ha enviado tu contraseña. Comprueba que el nombre del servidor sea correcto.",
  "email.test_login_refused":
    "Este servidor de correo ha rechazado este nombre de usuario y esta contraseña. Comprueba los dos y vuelve a enviar el mensaje de prueba.",
  "email.test_login_required":
    "Este servidor de correo no acepta un nombre de usuario y una contraseña en este puerto. Prueba otro puerto.",
  "email.test_timeout":
    "Se ha agotado el tiempo de espera al contactar con este servidor de correo. Comprueba el nombre del servidor, el puerto y que este servidor Waitron tenga conexión a internet.",
  "email.test_refused":
    "Este servidor de correo no ha confirmado que haya aceptado el mensaje de prueba. Comprueba estos ajustes y la conexión a internet de este servidor Waitron, y vuelve a enviar el mensaje de prueba.",
  "email.failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
  "email.back": "Atrás",
  "email.next": "Continuar",
  "email.test": "Enviar mensaje de prueba",
  "email.testing": "Enviando la prueba…",
  "email.test_help": "Ayuda con el resultado de la prueba",

  "venue.heading": "Tu local",
  "venue.cloud_account": "Sesión iniciada en Waitron Cloud como {email}.",
  "venue.other_cloud_account": "Usar otra cuenta",
  "venue.intro_demo":
    "Waitron aporta una identidad de negocio inventada y los ajustes de factura; puedes revisarlos antes de la configuración.",
  "venue.section.business": "Negocio",
  "venue.section.venue": "Local",

  "venue.label.country": "País",
  "venue.label.tax_id": "Número de identificación fiscal",
  "venue.label.legal_name": "Razón social",
  "venue.label.taxpayer_domicile": "Domicilio fiscal del negocio",
  "venue.label.registered_same": "Igual que la dirección del local",
  "venue.hint.registered_same": "La dirección del local se pide más abajo, en Local.",
  "venue.label.registered_province": "Provincia (opcional)",
  "venue.hint.registered_province": "Provincia o región",
  "venue.error.registered_postal_code": "Introduce un código postal válido.",
  "venue.error.registered_same_refused":
    "Este servidor no ha aceptado la dirección del local como domicilio fiscal del negocio. Introduce el domicilio fiscal por separado.",
  "venue.error.city_comma": "Escribe la ciudad sin comas.",
  "venue.label.venue_name": "Nombre del local",
  "venue.label.invoice_locales": "Idioma predeterminado del recibo",
  "venue.label.staff_language": "Idioma de trabajo",
  "venue.field.staff_language": "el idioma de trabajo",
  "venue.staff_language.en": "Inglés",
  "venue.staff_language.es": "Español",
  "venue.staff_language.ca": "Catalán",
  "venue.staff_language.ca-ES-valencia": "Valenciano",
  "venue.staff_language.gl": "Gallego",
  "venue.staff_language.eu": "Euskera",
  "venue.staff_language.help":
    "Los nombres de la carta inicial, los órdenes de plato y los demás elementos iniciales se crean en este idioma. La demostración también usa este idioma para nombrar sus platos y estaciones de preparación. Elige por separado el idioma de la pantalla y el de los recibos.",
  "venue.error.staff_language": "Elige un idioma de trabajo disponible.",
  "review.staff_language": "Idioma de trabajo",
  "venue.label.address_line1": "Dirección (línea 1)",
  "venue.label.address_line2": "Dirección (línea 2, opcional)",
  "venue.label.postal_code": "Código postal",
  "venue.label.city": "Ciudad",
  "venue.label.province": "Provincia",
  "venue.label.province_region": "Provincia / región",
  "venue.label.day_cutover": "Cambio de día comercial",

  "venue.select_province": "Elige la provincia",
  "venue.combobox_search": "Buscar",
  "venue.combobox_no_results": "Sin resultados",
  "venue.fiscal_territory": "Territorio fiscal: {territory}",
  "venue.time_zone": "Zona horaria: {zone}",
  "venue.invoice_locales_help_label": "Ayuda sobre el idioma predeterminado del recibo",
  "venue.invoice_locales_help":
    "Elige el idioma predeterminado de los recibos. El personal puede elegir otro idioma disponible en la caja.",

  "venue.field.country": "el país",
  "venue.field.tax_id": "el número de identificación fiscal",
  "venue.field.legal_name": "la razón social",
  "venue.field.name": "el nombre del local",
  "venue.field.address_line1": "la calle y el número",
  "venue.field.address_line2": "el detalle de la dirección",
  "venue.field.postal_code": "el código postal",
  "venue.field.city": "la ciudad",
  "venue.field.province": "la provincia",
  "venue.field.day_cutover": "la hora de cambio de día comercial",
  "venue.check_field": "Revisa {field}.",
  "venue.help_with_field": "Ayuda sobre {field}",

  "venue.help.country":
    "Elige el país donde está registrado tu negocio. Determina los ajustes de dirección e impuestos disponibles.",
  "venue.hint.tax_id": "Del negocio que emite las facturas",
  "venue.hint.legal_name": "Como en sus documentos fiscales",
  "venue.hint.name": "El nombre que usas para este local",
  "venue.help.name":
    "El nombre que usas para este local. Puedes mantener el nombre propuesto o cambiarlo.",
  "venue.hint.address_line1": "Calle y número",
  "venue.hint.address_line2": "Piso, puerta u otro detalle",
  "venue.address_lookup.unavailable":
    "Esta dirección no se ha podido rellenar automáticamente. Escríbela tú.",
  "venue.address_lookup.other_country":
    "Esta dirección no está en {country}. Elige otra dirección.",
  "venue.hint.postal_code": "Sirve para proponer la provincia",
  "venue.hint.city": "Pueblo o ciudad",
  "venue.help.province":
    "La provincia debe corresponder al código postal. Determina el territorio fiscal y la zona horaria.",
  "venue.hint.imported_day_start":
    "Puedes cambiar esta hora en Ajustes del local después de la configuración.",
  "venue.help.day_cutover":
    "Las ventas anteriores a esta hora pertenecen al día comercial anterior. El local debería estar cerrado a esa hora. Las cuentas de mesa que sigan abiertas entonces reciben su ticket, sin imprimirlo.",

  "venue.error.invoice_locales": "Elige el idioma predeterminado del recibo.",
  "venue.error.tax_id": "Introduce un número de identificación fiscal válido para el país elegido.",
  "venue.error.postal_code": "Introduce un código postal válido que corresponda a la provincia.",
  "venue.error.territory_unsupported":
    "La configuración aún no está disponible para este territorio fiscal.",
  "venue.error.province": "Elige la provincia que corresponde al código postal.",

  "venue.locale.es_es": "Español (España)",
  "venue.locale.ca_es": "Catalán (Català)",
  "venue.locale.ca_es_valencia": "Valenciano (Valencià)",
  "venue.locale.gl_es": "Gallego (Galego)",
  "venue.locale.eu_es": "Vasco (Euskara)",

  "venue.back": "Volver",
  "venue.next": "Siguiente",

  "review.error_reports": "Enviar informes automáticos de errores a Waitron Cloud",
  "review.error_reports_detail":
    "Ayuda a corregir Waitron enviando códigos de error, orígenes, la versión de Waitron, fechas y recuentos. Los informes se vinculan al registro de este servidor en Cloud. Puedes cambiar esta opción en Servicios Cloud.",
  "review.error_reports_example": "Ejemplo de informe",
  "review.error_reports_no_example":
    "No hay ningún ejemplo de informe para esta versión de Waitron.",
  "review.heading": "Revisar y configurar",
  "review.demo_defaults":
    "La razón social y el número de identificación fiscal de abajo son los valores fijos de demostración de Waitron. Son inventados. Waitron también ha puesto los demás valores del negocio y de factura de abajo. La demostración no envía facturas a la Agencia Tributaria.",
  "review.country": "País",
  "review.tax_id": "Número de identificación fiscal",
  "review.legal_name": "Razón social",
  "review.taxpayer_domicile": "Domicilio fiscal del negocio",
  "review.venue_name": "Local",
  "review.address": "Dirección",
  "review.invoice_locales": "Idioma predeterminado del recibo",
  "review.day_cutover": "Cambio de día comercial",
  "review.group.business": "Negocio",
  "review.group.venue": "Local",
  "review.group.account": "Tu cuenta",
  "review.edit": "Editar",
  "review.operator": "Operador",
  "review.operator_display_name": "Nombre visible del operador",
  "review.operator_email": "Correo del operador",
  "review.cert": "Certificado de la AEAT",
  "review.cert_attached": "adjunto",
  "review.cert_not_attached": "no adjunto",
  "review.back": "Volver",
  "review.aeat_unreachable":
    "Este servidor no ha podido confirmar si la AEAT ha aceptado la factura de prueba. Puede que la AEAT no esté disponible o que este servidor no tenga conexión a internet. Comprueba la conexión a internet de este servidor y vuelve a pulsar «Configurar este servidor».",
  "review.aeat_unreadable":
    "La AEAT ha respondido, pero la respuesta que aparece en esta página no confirma si ha aceptado la factura de prueba. Pulsa «Configurar este servidor» para volver a intentarlo.",
  "review.aeat_reply": "Respuesta de la AEAT",
  "review.provision": "Configurar este servidor",

  "cert.heading": "Certificado de la AEAT",
  "cert.before_venue": "Waitron rellena el NIF y el nombre legal si figuran en el certificado.",
  "cert.intro": "Un local real en España envía sus facturas a la AEAT con un certificado.",
  "cert.file_label": "Archivo del certificado (.pfx o .p12)",
  "cert.file_help_label": "Ayuda sobre el archivo del certificado",
  "cert.file_help":
    "Elige el certificado de firma exportado, con su clave privada, para que este servidor pueda enviar facturas a la AEAT.",
  "cert.loaded": "Certificado cargado.",
  "cert.loaded_named": "Certificado cargado — {name}.",
  "cert.passphrase_label": "Contraseña del certificado",
  "cert.passphrase_hint": "La contraseña que elegiste al exportar",
  "cert.show_passphrase": "Mostrar la contraseña del certificado",
  "cert.hide_passphrase": "Ocultar la contraseña del certificado",
  "cert.refusal.passphrase_wrong": "La contraseña del certificado es incorrecta.",
  "cert.refusal.unreadable": "Elige un archivo de certificado .pfx o .p12 válido.",
  "cert.refusal.too_large":
    "Este archivo es demasiado grande para ser un certificado. Elige un archivo .pfx o .p12.",
  "cert.refusal.unavailable":
    "Este servidor no ha podido comprobar este certificado. Vuelve a intentarlo.",
  "cert.refusal.busy":
    "Este servidor todavía está comprobando otro certificado. Espera un momento y vuelve a intentarlo.",
  "cert.checking": "Comprobando el certificado…",
  "venue.hint.certificate_tax_id": "Este NIF procede de tu certificado.",
  "cert.refusal.setup_stopped": "La configuración se detuvo. No se emitió ninguna factura.",
  "cert.refusal.old_encryption":
    "Este archivo del certificado usa un cifrado antiguo que este servidor no puede abrir. Exporta el certificado otra vez desde un navegador u ordenador más reciente y elige el archivo nuevo.",
  "cert.refusal.no_private_key":
    "Este archivo del certificado no incluye una clave privada utilizable, así que este servidor no puede enviar facturas a la AEAT con él. Exporta el certificado otra vez con su clave privada y elige el archivo nuevo.",
  "cert.refusal.expired": "Este certificado ha caducado. Elige uno vigente.",
  "cert.refusal.invalid_tax_id": "El NIF de este certificado no es válido. Elige otro certificado.",
  "cert.refusal.not_yet_valid":
    "Este certificado todavía no es válido, según el reloj de este servidor. Comprueba la fecha y la hora de este servidor o elige otro certificado.",
  "cert.refusal.other_taxpayer":
    "Este certificado es del NIF {certificateTaxId}, pero el NIF del local es {taxId}. Elige el certificado del local o corrige su NIF.",
  "cert.guide": "Ayuda con el certificado",
  "cert.file_unreadable": "Este archivo del certificado no se ha podido leer. Vuelve a elegirlo.",
  "cert.back": "Volver",
  "cert.next": "Siguiente",

  "cert_help.aria_label": "Exporta tu certificado de firma",
  "cert_help.heading": "Dónde encontrar tu certificado",
  "cert_help.intro": "Exporta el certificado de firma en el ordenador donde está instalado.",
  "cert_help.choose": "Elige abajo las instrucciones para ese ordenador o navegador.",
  "cert_help.transfer":
    "Si tu certificado está en otro ordenador, expórtalo allí y pasa el archivo a este dispositivo.",
  "cert_help.other_guides": "¿Lo exportas desde otro ordenador o navegador?",
  "cert_help.fnmt_link": "Instrucciones de exportación de la FNMT",
  "cert_help.windows.title": "Windows (Chrome)",
  "cert_help.windows.step1":
    "En la configuración de Chrome, abre Privacidad y seguridad, después Seguridad, Gestionar certificados y Gestionar certificados importados de Windows.",
  "cert_help.windows.step2":
    "Selecciona tu certificado de firma y elige Exportar. En el asistente de Windows, elige exportar la clave privada y deja el formato de exportación predeterminado.",
  "cert_help.windows.step3":
    "Escribe y confirma una contraseña de exportación, elige dónde guardar el archivo y termina el asistente. Elige abajo el archivo .pfx o .p12 resultante e introduce esa contraseña de exportación.",
  "cert_help.mac.title": "macOS (Acceso a Llaveros)",
  "cert_help.mac.step1":
    "Abre Acceso a Llaveros desde Aplicaciones, Utilidades. En Mis certificados, selecciona tu certificado de firma.",
  "cert_help.mac.step2":
    "Elige Archivo, Exportar ítems. Elige un nombre y una carpeta para el archivo .p12.",
  "cert_help.mac.step3":
    "Escribe y confirma una contraseña de exportación. Elige abajo el archivo .p12 guardado e introduce esa contraseña.",
  "cert_help.firefox.title": "Firefox",
  "cert_help.firefox.step1":
    "Abre los Ajustes de Firefox y busca Certificados. Abre el administrador de certificados y su pestaña Sus certificados.",
  "cert_help.firefox.step2":
    "Selecciona tu certificado de firma y elige Hacer copia. Elige una carpeta y un nombre de archivo que termine en .p12.",
  "cert_help.firefox.step3":
    "Introduce la contraseña principal de Firefox si te la pide y, después, escribe y confirma una contraseña para la copia exportada. Elige abajo ese archivo .p12 e introduce la contraseña de exportación.",
};

export const venueCa: Record<keyof typeof venueEn, string> = {
  "email.required":
    "La configuració no pot acabar fins que el teu servidor de correu accepti un missatge de prova. Prem «Envia un missatge de prova».",
  "email.heading": "Configura el correu electrònic",
  "email.cloud_checking":
    "S’està comprovant el correu de Cloud… Si continues ara, es farà servir el teu servidor de correu.",
  "email.cloud_expired":
    "Aquesta pàgina ja no té la teva sessió de Waitron Cloud. Torna a iniciar sessió per comprovar si Waitron Cloud pot enviar els teus correus.",
  "email.cloud_failed":
    "Aquest servidor no ha pogut comprovar si Waitron Cloud pot enviar els teus correus. Torna-ho a provar o configura el teu servidor de correu més avall.",
  "email.cloud_imported":
    "Waitron Cloud no pot enviar els teus correus quan importes una configuració exportada. Configura el teu servidor de correu més avall.",
  "email.cloud_not_configured":
    "Aquest servidor no pot iniciar sessió a Waitron Cloud i, per tant, Waitron Cloud no pot enviar els teus correus. Configura el teu servidor de correu més avall.",
  "email.cloud_signed_out":
    "Inicia sessió a Waitron Cloud per veure si pot enviar els teus correus. En fer-ho tornaràs a les dades del local. També pots configurar el teu servidor de correu més avall.",
  "email.cloud_unavailable":
    "Waitron Cloud no pot enviar els teus correus amb aquesta configuració. Configura el teu servidor de correu més avall.",
  "email.cloud_wrong_address":
    "Només pots iniciar sessió a Waitron Cloud si tens obert aquest servidor a {address}. Obre aquesta pàgina en aquella adreça o configura el teu servidor de correu més avall.",
  "email.cloud_sign_in": "Inicia sessió a Waitron Cloud",
  "email.cloud_blank":
    "Deixa en blanc el servidor de correu per enviar els teus correus a través de Waitron Cloud.",
  "email.intro": "Envia un missatge de prova a {recipient} abans de continuar.",
  "email.intro_optional":
    "Si vols afegir el teu servidor de correu, indica’n els paràmetres i envia un missatge de prova a {recipient}.",
  "email.server.label": "Servidor de correu",
  "email.server.hint": "smtp.example.com",
  "email.server.error": "Indica el nom del servidor de correu.",
  "email.port.label": "Port",
  "email.port.hint": "p. ex. {port}",
  "email.port.error": "Indica un número de port enter entre 1 i 65535.",
  "email.encryption.label": "Xifratge",
  "email.encryption.error": "Tria STARTTLS o TLS.",
  "email.user.label": "Nom d’usuari",
  "email.user.hint": "El nom d’usuari del servidor de correu",
  "email.user.error": "Indica el nom d’usuari del teu servidor de correu.",
  "email.password.label": "Contrasenya",
  "email.password.hint": "La contrasenya del servidor de correu",
  "email.password.error": "Indica la contrasenya del teu servidor de correu.",
  "email.from.label": "Adreça electrònica del remitent",
  "email.from.hint": "invoices@example.com",
  "email.from.error": "Indica una adreça electrònica vàlida per al remitent.",
  "email.accepted":
    "El servidor de correu ha acceptat el missatge de prova. Revisa la bústia d’entrada.",
  "email.test_host_not_found":
    "No s’ha trobat cap servidor de correu amb aquest nom. Comprova el nom i la connexió a internet d’aquest servidor de Waitron.",
  "email.test_connection_refused":
    "Aquest servidor de correu ha rebutjat la connexió en aquest port. Comprova el port.",
  "email.test_starttls_refused":
    "Aquest servidor de correu no accepta STARTTLS en aquest port. Tria TLS o prova un altre port.",
  "email.test_tls_refused":
    "Aquest servidor de correu no accepta TLS en aquest port. Tria STARTTLS o prova un altre port.",
  "email.test_certificate_untrusted":
    "El certificat d’aquest servidor de correu no és de confiança i Waitron no li ha enviat la teva contrasenya. Comprova que el nom del servidor sigui correcte.",
  "email.test_login_refused":
    "Aquest servidor de correu ha rebutjat aquest nom d’usuari i aquesta contrasenya. Comprova’ls tots dos i torna a enviar el missatge de prova.",
  "email.test_login_required":
    "Aquest servidor de correu no accepta un nom d’usuari i una contrasenya en aquest port. Prova un altre port.",
  "email.test_timeout":
    "S’ha esgotat el temps d’espera per connectar amb aquest servidor de correu. Comprova el nom del servidor, el port i que aquest servidor de Waitron tingui connexió a internet.",
  "email.test_refused":
    "Aquest servidor de correu no ha confirmat que hagi acceptat el missatge de prova. Comprova aquests paràmetres i la connexió a internet d’aquest servidor de Waitron, i torna a enviar el missatge de prova.",
  "email.failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "email.back": "Enrere",
  "email.next": "Continua",
  "email.test": "Envia un missatge de prova",
  "email.testing": "S’està enviant el missatge de prova…",
  "email.test_help": "Ajuda sobre el resultat de la prova",

  "venue.heading": "El teu local",
  "venue.cloud_account": "Sessió iniciada a Waitron Cloud com a {email}.",
  "venue.other_cloud_account": "Utilitza un altre compte",
  "venue.intro_demo":
    "Waitron posa unes dades fictícies del negoci i uns paràmetres de facturació. Els pots revisar abans d’acabar la configuració.",
  "venue.section.business": "Negoci",
  "venue.section.venue": "Local",

  "venue.label.country": "País",
  "venue.label.tax_id": "Número d’identificació fiscal",
  "venue.label.legal_name": "Nom legal",
  "venue.label.taxpayer_domicile": "Domicili fiscal del negoci",
  "venue.label.registered_same": "Fes servir l’adreça del local",
  "venue.hint.registered_same": "Indica l’adreça del local més avall, a l’apartat Local.",
  "venue.label.registered_province": "Província (opcional)",
  "venue.hint.registered_province": "Província o regió",
  "venue.error.registered_postal_code": "Indica un codi postal vàlid.",
  "venue.error.registered_same_refused":
    "Aquest servidor no ha acceptat l’adreça del local com a domicili fiscal del negoci. Introdueix el domicili fiscal per separat.",
  "venue.error.city_comma": "Escriu el municipi sense comes.",
  "venue.label.venue_name": "Nom del local",
  "venue.label.invoice_locales": "Llengua predeterminada dels tiquets",
  "venue.label.staff_language": "Llengua de treball",
  "venue.field.staff_language": "la llengua de treball",
  "venue.staff_language.en": "Anglès",
  "venue.staff_language.es": "Castellà",
  "venue.staff_language.ca": "Català",
  "venue.staff_language.ca-ES-valencia": "Valencià",
  "venue.staff_language.gl": "Gallec",
  "venue.staff_language.eu": "Basc",
  "venue.staff_language.help":
    "Waitron fa servir la llengua de treball en els noms de la carta inicial, dels grups de plats i de la resta d’elements inicials. La demostració també la fa servir per als noms dels plats de mostra i de les estacions de preparació. Tria per separat la llengua de la pantalla i la dels tiquets.",
  "venue.error.staff_language": "Tria una de les llengües de treball disponibles.",
  "review.staff_language": "Llengua de treball",
  "venue.label.address_line1": "Adreça (línia 1)",
  "venue.label.address_line2": "Adreça (línia 2, opcional)",
  "venue.label.postal_code": "Codi postal",
  "venue.label.city": "Municipi",
  "venue.label.province": "Província",
  "venue.label.province_region": "Província / regió",
  "venue.label.day_cutover": "Hora de canvi de dia comercial",

  "venue.select_province": "Tria la província",
  "venue.combobox_search": "Cerca",
  "venue.combobox_no_results": "Cap resultat",
  "venue.fiscal_territory": "Territori fiscal: {territory}",
  "venue.time_zone": "Fus horari: {zone}",
  "venue.invoice_locales_help_label": "Ajuda sobre la llengua predeterminada dels tiquets",
  "venue.invoice_locales_help":
    "Tria la llengua predeterminada per als tiquets impresos. El personal pot triar una altra llengua disponible a la caixa.",

  "venue.field.country": "el país",
  "venue.field.tax_id": "el número d’identificació fiscal",
  "venue.field.legal_name": "el nom legal",
  "venue.field.name": "el nom del local",
  "venue.field.address_line1": "el carrer i el número",
  "venue.field.address_line2": "el detall de l’adreça",
  "venue.field.postal_code": "el codi postal",
  "venue.field.city": "el municipi",
  "venue.field.province": "la província",
  "venue.field.day_cutover": "l’hora de canvi de dia comercial",
  "venue.check_field": "Revisa {field}.",
  "venue.help_with_field": "Ajuda sobre {field}",

  "venue.help.country":
    "Tria el país on està registrat el negoci. El país determina els paràmetres d’adreça i d’impostos disponibles.",
  "venue.hint.tax_id": "Del negoci que emet les factures",
  "venue.hint.legal_name": "Tal com figura als documents fiscals",
  "venue.hint.name": "El nom que fas servir per al local",
  "venue.help.name":
    "El nom que fas servir per al local. Pots deixar el nom proposat o canviar-lo.",
  "venue.hint.address_line1": "Carrer i número",
  "venue.hint.address_line2": "Pis, porta o altres detalls",
  "venue.address_lookup.unavailable":
    "No s’ha pogut emplenar aquesta adreça automàticament. Escriu-la a mà.",
  "venue.address_lookup.other_country": "Aquesta adreça no és a {country}. Tria una altra adreça.",
  "venue.hint.postal_code": "Waitron proposa la província a partir del codi postal",
  "venue.hint.city": "Poble o ciutat",
  "venue.help.province":
    "La província ha de correspondre al codi postal. Determina el territori fiscal i el fus horari.",
  "venue.hint.imported_day_start":
    "Pots canviar aquesta hora a Ajustos del local després de la configuració.",
  "venue.help.day_cutover":
    "Les vendes fetes abans d’aquesta hora compten per al dia comercial anterior. El local hauria d’estar tancat a aquesta hora. Quan arriba aquesta hora, Waitron emet el tiquet dels comptes de taula que encara estan oberts sense imprimir-lo.",

  "venue.error.invoice_locales": "Tria la llengua predeterminada dels tiquets.",
  "venue.error.tax_id": "Indica un número d’identificació fiscal vàlid per al país triat.",
  "venue.error.postal_code": "Indica un codi postal vàlid que correspongui a la província.",
  "venue.error.territory_unsupported": "El territori fiscal triat encara no admet la configuració.",
  "venue.error.province": "Tria la província que correspon al codi postal.",

  "venue.locale.es_es": "Castellà (España)",
  "venue.locale.ca_es": "Català",
  "venue.locale.ca_es_valencia": "Valencià",
  "venue.locale.gl_es": "Gallec (Galego)",
  "venue.locale.eu_es": "Basc (Euskara)",

  "venue.back": "Enrere",
  "venue.next": "Següent",

  "review.error_reports": "Envia informes d’errors automàticament a Waitron Cloud",
  "review.error_reports_detail":
    "Ajuda a corregir errors de Waitron enviant-ne els codis, els orígens, la versió de Waitron, els moments en què s’han produït i el nombre de vegades. Els informes queden vinculats al registre del servidor a Cloud. Pots canviar l’opció a Serveis al núvol.",
  "review.error_reports_example": "Exemple d’informe",
  "review.error_reports_no_example":
    "No hi ha cap exemple d’informe per a aquesta versió de Waitron.",
  "review.heading": "Revisa i activa el servidor",
  "review.demo_defaults":
    "El nom legal i el número d’identificació fiscal són dades fictícies que Waitron fa servir en totes les demostracions. Waitron també ha emplenat la resta de dades del negoci i de la facturació. La demostració no envia factures a l’Agència Tributària.",
  "review.country": "País",
  "review.tax_id": "Número d’identificació fiscal",
  "review.legal_name": "Nom legal",
  "review.taxpayer_domicile": "Domicili fiscal del negoci",
  "review.venue_name": "Local",
  "review.address": "Adreça",
  "review.invoice_locales": "Llengua predeterminada dels tiquets",
  "review.day_cutover": "Hora de canvi de dia comercial",
  "review.group.business": "Negoci",
  "review.group.venue": "Local",
  "review.group.account": "El teu compte",
  "review.edit": "Edita",
  "review.operator": "Operador",
  "review.operator_display_name": "Nom visible de l’operador",
  "review.operator_email": "Correu electrònic de l’operador",
  "review.cert": "Certificat de l’AEAT",
  "review.cert_attached": "adjunt",
  "review.cert_not_attached": "sense adjuntar",
  "review.back": "Enrere",
  "review.aeat_unreachable":
    "Aquest servidor no ha pogut confirmar si l’AEAT ha acceptat la factura de prova. Pot ser que l’AEAT no estigui disponible o que aquest servidor no tingui connexió a internet. Comprova la connexió a internet d’aquest servidor i torna a prémer «Activa aquest servidor».",
  "review.aeat_unreadable":
    "L’AEAT ha respost, però la resposta que es mostra en aquesta pàgina no confirma si ha acceptat la factura de prova. Prem «Activa aquest servidor» per tornar-ho a provar.",
  "review.aeat_reply": "Resposta de l’AEAT",
  "review.provision": "Activa aquest servidor",

  "cert.heading": "Certificat de l’AEAT",
  "cert.before_venue": "Waitron emplena el NIF i el nom legal si consten al certificat.",
  "cert.intro":
    "A Espanya, els locals en funcionament envien els registres de facturació a l’AEAT amb un certificat.",
  "cert.file_label": "Fitxer del certificat (.pfx o .p12)",
  "cert.file_help_label": "Ajuda sobre el fitxer del certificat",
  "cert.file_help":
    "Tria el certificat de signatura que has exportat amb la clau privada. El servidor el necessita per a enviar factures a l’AEAT.",
  "cert.loaded": "S’ha carregat el certificat.",
  "cert.loaded_named": "S’ha carregat el certificat — {name}.",
  "cert.passphrase_label": "Contrasenya del certificat",
  "cert.passphrase_hint": "La contrasenya que vas triar en exportar-lo",
  "cert.show_passphrase": "Mostra la contrasenya del certificat",
  "cert.hide_passphrase": "Amaga la contrasenya del certificat",
  "cert.file_unreadable": "No s’ha pogut llegir aquest fitxer de certificat. Torna’l a triar.",
  "cert.refusal.passphrase_wrong": "La contrasenya del certificat és incorrecta.",
  "cert.refusal.unreadable": "Tria un fitxer de certificat .pfx o .p12 vàlid.",
  "cert.refusal.too_large":
    "Aquest fitxer és massa gran per ser un certificat. Tria un fitxer .pfx o .p12.",
  "cert.refusal.unavailable":
    "Aquest servidor no ha pogut comprovar aquest certificat. Torna-ho a provar.",
  "cert.refusal.busy":
    "Aquest servidor encara està comprovant un altre certificat. Espera un moment i torna-ho a provar.",
  "cert.checking": "S’està comprovant el certificat…",
  "venue.hint.certificate_tax_id": "El NIF prové del certificat.",
  "cert.refusal.setup_stopped": "La configuració s’ha aturat. No s’ha emès cap factura.",
  "cert.refusal.old_encryption":
    "Aquest fitxer de certificat fa servir un xifratge antic que aquest servidor no pot obrir. Torna a exportar el certificat des d’un navegador o ordinador més recent i tria el fitxer nou.",
  "cert.refusal.no_private_key":
    "Aquest fitxer de certificat no inclou cap clau privada utilitzable, de manera que aquest servidor no pot enviar factures a l’AEAT amb el certificat. Torna a exportar el certificat amb la clau privada i tria el fitxer nou.",
  "cert.refusal.expired": "Aquest certificat ha caducat. Tria’n un de vigent.",
  "cert.refusal.invalid_tax_id":
    "El NIF d’aquest certificat no és vàlid. Tria un altre certificat.",
  "cert.refusal.not_yet_valid":
    "Segons el rellotge d’aquest servidor, aquest certificat encara no és vàlid. Comprova la data i l’hora d’aquest servidor o tria un altre certificat.",
  "cert.refusal.other_taxpayer":
    "Aquest certificat és del NIF {certificateTaxId}, però el NIF del local és {taxId}. Tria el certificat del local o corregeix-ne el NIF.",
  "cert.guide": "Ajuda amb el certificat",
  "cert.back": "Enrere",
  "cert.next": "Següent",

  "cert_help.aria_label": "Exporta el certificat de signatura",
  "cert_help.heading": "On trobar el teu certificat",
  "cert_help.intro": "Exporta el certificat de signatura a l’ordinador on està instal·lat.",
  "cert_help.choose": "Tria les instruccions que corresponen a l’ordinador o al navegador.",
  "cert_help.transfer":
    "Si tens el certificat en un altre ordinador, exporta’l allà i passa el fitxer al dispositiu que fas servir ara.",
  "cert_help.other_guides": "L’exportes des d’un altre ordinador o navegador?",
  "cert_help.fnmt_link": "Instruccions d’exportació de la FNMT",
  "cert_help.windows.title": "Windows (Chrome)",
  "cert_help.windows.step1":
    "A la configuració de Chrome, ves a «Privadesa i seguretat», «Seguretat» i «Gestiona els certificats». Obre «Gestiona els certificats importats de Windows».",
  "cert_help.windows.step2":
    "Selecciona el certificat de signatura i tria l’opció d’exportació. A l’assistent de Windows, tria exportar la clau privada i deixa el format d’exportació predeterminat.",
  "cert_help.windows.step3":
    "Escriu i confirma una contrasenya d’exportació, tria on desar el fitxer i acaba l’assistent. Tria més avall el fitxer .pfx o .p12 que has desat i escriu la contrasenya d’exportació.",
  "cert_help.mac.title": "macOS (Accés a Clauers)",
  "cert_help.mac.step1":
    "Obre l’app Accés a Clauers des d’Aplicacions, a Utilitats. Selecciona el certificat de signatura a l’apartat «Els meus certificats».",
  "cert_help.mac.step2":
    "Al menú Arxiu, tria l’opció d’exportació. Tria un nom i una carpeta per al fitxer .p12.",
  "cert_help.mac.step3":
    "Escriu i confirma una contrasenya d’exportació. Tria més avall el fitxer .p12 que has desat i escriu la contrasenya.",
  "cert_help.firefox.title": "Firefox",
  "cert_help.firefox.step1":
    "Obre els «Paràmetres» de Firefox i cerca «Certificats». Al gestor de certificats, obre la pestanya «Els vostres certificats».",
  "cert_help.firefox.step2":
    "Selecciona el certificat de signatura i tria «Fes-ne còpia de seguretat…». Tria una carpeta i un nom de fitxer que acabi en .p12.",
  "cert_help.firefox.step3":
    "Si Firefox et demana la contrasenya principal, escriu-la. Després, escriu i confirma una contrasenya per a la còpia exportada. Tria més avall el fitxer .p12 i escriu la contrasenya d’exportació.",
};

export const venueValencia = {
  "venue.error.registered_same_refused":
    "Este servidor no ha acceptat l’adreça del local com a domicili fiscal del negoci. Introduïx el domicili fiscal per separat.",
  "venue.address_lookup.unavailable":
    "No s’ha pogut emplenar esta adreça automàticament. Escriu-la a mà.",
  "venue.address_lookup.other_country": "Esta adreça no és a {country}. Tria una altra adreça.",
  "cert_help.transfer":
    "Si tens el certificat en un altre ordinador, exporta’l allí i passa el fitxer al dispositiu que fas servir ara.",
  "cert_help.windows.step3":
    "Escriu i confirma una contrasenya d’exportació, tria on guardar el fitxer i acaba l’assistent. Tria més avall el fitxer .pfx o .p12 que has guardat i escriu la contrasenya d’exportació.",
  "cert_help.mac.step3":
    "Escriu i confirma una contrasenya d’exportació. Tria més avall el fitxer .p12 que has guardat i escriu la contrasenya.",
  "email.cloud_blank":
    "Deixa en blanc el servidor de correu per a enviar els teus correus a través de Waitron Cloud.",
  "email.cloud_wrong_address":
    "Només pots iniciar sessió a Waitron Cloud si tens obert este servidor a {address}. Obri esta pàgina en aquella adreça o configura el teu servidor de correu més avall.",
  "email.required":
    "La configuració no pot acabar fins que el teu servidor de correu accepte un missatge de prova. Prem «Envia un missatge de prova».",
  "email.test_certificate_untrusted":
    "El certificat d’este servidor de correu no és de confiança i Waitron no li ha enviat la teua contrasenya. Comprova que el nom del servidor siga correcte.",
  "email.test_refused":
    "Este servidor de correu no ha confirmat que haja acceptat el missatge de prova. Comprova estos paràmetres i la connexió a internet d’este servidor de Waitron, i torna a enviar el missatge de prova.",
  "venue.staff_language.en": "Anglés",
  "venue.hint.postal_code": "Servix per a suggerir la província",
  "venue.hint.imported_day_start":
    "Pots canviar esta hora en Ajustos del local després de la configuració.",
  "venue.help.day_cutover":
    "Les vendes fetes abans d’esta hora compten per al dia comercial anterior. El local hauria d’estar tancat a esta hora. Quan arriba esta hora, Waitron emet el tiquet dels comptes de taula que encara estan oberts sense imprimir-lo.",
  "venue.error.postal_code": "Indica un codi postal vàlid que corresponga a la província.",
  "review.error_reports_no_example": "No hi ha cap exemple d’informe per a esta versió de Waitron.",
  "review.provision": "Activa este servidor",
  "cert.refusal.too_large":
    "Este fitxer és massa gran per a ser un certificat. Tria un fitxer .pfx o .p12.",
  "cert.refusal.setup_stopped": "La configuració s’ha parat. No s’ha emés cap factura.",
  "cert.refusal.expired": "Este certificat ha caducat. Tria’n un de vigent.",
  "cert_help.heading": "On trobar el teu certificat",
  "cert_help.windows.step1":
    "A la configuració de Chrome, ves a «Privadesa i seguretat», «Seguretat» i «Gestiona els certificats». Obri «Gestiona els certificats importats de Windows».",
  "cert_help.mac.step1":
    "Obri l’app Accés a Clauers des d’Aplicacions, a Utilitats. Selecciona el certificat de signatura a l’apartat «Els meus certificats».",
  "cert_help.firefox.step1":
    "Obri els «Paràmetres» de Firefox i busca «Certificats». Al gestor de certificats, obri la pestanya «Els vostres certificats».",
  "cert_help.firefox.step2":
    "Selecciona el certificat de signatura i tria «Fes-ne còpia de seguretat…». Tria una carpeta i un nom de fitxer que acabe en .p12.",
  "review.aeat_unreachable":
    "Este servidor no ha pogut confirmar si l’AEAT ha acceptat la factura de prova. Pot ser que l’AEAT no estiga disponible o que este servidor no tinga connexió a internet. Comprova la connexió a internet d’este servidor i torna a prémer «Activa este servidor».",
  "review.aeat_unreadable":
    "L’AEAT ha respost, però la resposta que es mostra en esta pàgina no confirma si ha acceptat la factura de prova. Prem «Activa este servidor» per a tornar-ho a provar.",
  "cert.file_unreadable": "No s’ha pogut llegir este fitxer de certificat. Torna’l a triar.",
  "cert.refusal.unavailable":
    "Este servidor no ha pogut comprovar este certificat. Torna-ho a provar.",
  "cert.refusal.busy":
    "Este servidor encara està comprovant un altre certificat. Espera un moment i torna-ho a provar.",
  "cert.refusal.old_encryption":
    "Este fitxer de certificat fa servir un xifratge antic que este servidor no pot obrir. Torna a exportar el certificat des d’un navegador o ordinador més recent i tria el fitxer nou.",
  "cert.refusal.no_private_key":
    "Este fitxer de certificat no inclou cap clau privada utilitzable, de manera que este servidor no pot enviar factures a l’AEAT amb el certificat. Torna a exportar el certificat amb la clau privada i tria el fitxer nou.",
  "cert.refusal.invalid_tax_id": "El NIF d’este certificat no és vàlid. Tria un altre certificat.",
  "cert.refusal.not_yet_valid":
    "Segons el rellotge d’este servidor, este certificat encara no és vàlid. Comprova la data i l’hora d’este servidor o tria un altre certificat.",
  "cert.refusal.other_taxpayer":
    "Este certificat és del NIF {certificateTaxId}, però el NIF del local és {taxId}. Tria el certificat del local o corregix-ne el NIF.",
  "email.cloud_expired":
    "Esta pàgina ja no té la teua sessió de Waitron Cloud. Torna a iniciar sessió per a comprovar si Waitron Cloud pot enviar els teus correus.",
  "email.cloud_failed":
    "Este servidor no ha pogut comprovar si Waitron Cloud pot enviar els teus correus. Torna-ho a provar o configura el teu servidor de correu més avall.",
  "email.cloud_not_configured":
    "Este servidor no pot iniciar sessió a Waitron Cloud i, per tant, Waitron Cloud no pot enviar els teus correus. Configura el teu servidor de correu més avall.",
  "email.cloud_unavailable":
    "Waitron Cloud no pot enviar els teus correus amb esta configuració. Configura el teu servidor de correu més avall.",
  "email.test_host_not_found":
    "No s’ha trobat cap servidor de correu amb este nom. Comprova el nom i la connexió a internet d’este servidor de Waitron.",
  "email.test_connection_refused":
    "Este servidor de correu ha rebutjat la connexió en este port. Comprova el port.",
  "email.test_starttls_refused":
    "Este servidor de correu no accepta STARTTLS en este port. Tria TLS o prova un altre port.",
  "email.test_tls_refused":
    "Este servidor de correu no accepta TLS en este port. Tria STARTTLS o prova un altre port.",
  "email.test_login_refused":
    "Este servidor de correu ha rebutjat este nom d’usuari i esta contrasenya. Comprova’ls tots dos i torna a enviar el missatge de prova.",
  "email.test_login_required":
    "Este servidor de correu no accepta un nom d’usuari i una contrasenya en este port. Prova un altre port.",
  "email.test_timeout":
    "S’ha esgotat el temps d’espera per a connectar amb este servidor de correu. Comprova el nom del servidor, el port i que este servidor de Waitron tinga connexió a internet.",
} satisfies Partial<typeof venueCa>;
