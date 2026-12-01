// The venue, review and cert screens, and certificate-export-help.ts.

export const venueEn = {
  "email.required": "Send an accepted test message before completing setup.",
  "email.show_password": "Show password",
  "email.hide_password": "Hide password",
  "email.heading": "Set up email",
  "email.cloud_checking":
    "Checking Cloud staff email… If you continue now, setup uses your mail server.",
  "email.cloud_expired":
    "Your Cloud sign-in is no longer available here. Sign in to Waitron Cloud again or set up your mail server below. The Cloud sign-in step takes you back to the venue details.",
  "email.cloud_failed":
    "The box could not check Cloud staff email. Try again or set up your mail server below.",
  "email.cloud_imported":
    "Cloud staff email is unavailable when you import a configuration. Set up your mail server below.",
  "email.cloud_not_configured":
    "Cloud sign-in is unavailable on this box. Set up your mail server below.",
  "email.cloud_signed_out":
    "Sign in to Waitron Cloud to use it for staff email, or set up your mail server below. The Cloud sign-in step takes you back to the venue details.",
  "email.cloud_unavailable":
    "Cloud staff email is unavailable for this setup. Set up your mail server below. If you connect this box to Cloud after setup, check staff email in System → Email.",
  "email.cloud_retry": "Try again",
  "email.cloud_sign_in": "Sign in to Waitron Cloud",
  "email.cloud_staff_email": "Send staff email through Waitron Cloud",
  "email.cloud_staff_email_detail":
    "To use Cloud for staff invitations, password resets, email-change codes and selected notices, leave the mail server, sender email, username and password blank. If you set up your own mail server, Waitron uses it for those messages.",
  "email.intro":
    "Send a test message to {recipient} before continuing. Use your mail provider’s settings.",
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
  "email.fix_fields": "Correct the highlighted fields to continue.",
  "email.accepted": "The mail server accepted the test message. Check your inbox.",
  "email.test_host_not_found": "No mail server has this name. Check the spelling.",
  "email.test_connection_refused":
    "Check the port: nothing at this mail server accepts connections on it.",
  "email.test_starttls_refused":
    "This mail server would not start encryption on this port. Try TLS on port 465 or STARTTLS on port 587, or try again later.",
  "email.test_tls_refused": "This port does not start with TLS. Try STARTTLS on this port.",
  "email.test_certificate_untrusted":
    "This mail server's certificate is not trusted, so Waitron will not send it your password.",
  "email.test_login_refused":
    "The mail server refused this user and password. Check both, then send the test again.",
  "email.test_login_required":
    "This mail server does not offer a username-and-password login on this port. Check the port (usually 587 or 465). If it takes mail without a login, use another mail server for setup, then switch to this one later in System → Email on the dashboard.",
  "email.test_timeout":
    "The mail server did not answer in time. Check the port and the encryption.",
  "email.test_refused":
    "The mail server refused the test message. Check the settings and try again.",
  "email.failed": "The test could not be completed. Try again.",
  "email.back": "Back",
  "email.next": "Continue",
  "email.test": "Send test message",
  "email.testing": "Sending test…",
  "email.test_help": "Help with the test result",

  "venue.heading": "Your shop",
  "venue.intro": "Enter the business that issues your invoices and the address of this venue.",
  "venue.intro_demo":
    "Name your demo venue and enter its address. Waitron supplies a made-up business identity and invoice settings; you can review them before setup.",
  "venue.section.business": "Business",
  "venue.section.venue": "Venue",
  "venue.section.invoicing": "Invoicing",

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
    "The venue's address was not accepted as the registered business address. Check the venue's address below, or turn off “Same as the venue's address” and enter the registered address.",
  "venue.error.city_comma": "Write the city without a comma.",
  "venue.label.venue_name": "Venue name",
  "venue.label.invoice_locales": "Receipt language",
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
  "venue.label.series_code": "Series code for simplified invoices (tickets)",
  "venue.label.full_series_code": "Series code for full invoices",
  "venue.label.corrective_series_code": "Series code for corrective receipts",
  "venue.label.full_corrective_series_code": "Series code for corrective invoices",

  "venue.select_province": "Select province",
  "venue.combobox_search": "Search",
  "venue.combobox_no_results": "No results",
  "venue.fiscal_territory": "Fiscal territory: {territory}",
  "venue.time_zone": "Time zone: {zone}",
  "venue.invoice_locales_help_label": "Help with the receipt language",
  "venue.invoice_locales_help": "Choose the language receipts print in by default.",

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
  "venue.field.series_code": "series code for simplified invoices (tickets)",
  "venue.field.full_series_code": "series code for full invoices",
  "venue.field.corrective_series_code": "series code for corrective receipts",
  "venue.field.full_corrective_series_code": "series code for corrective invoices",
  "venue.enter_field": "Enter the {field}.",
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
  "venue.address_lookup.unavailable": "Could not fill that address. Enter it by hand.",
  "venue.address_lookup.other_country":
    "That address is not in {country}. Choose another or edit the street address.",
  "venue.hint.postal_code": "Used to suggest the province",
  "venue.hint.city": "Town or city",
  "venue.help.province":
    "The province must match the postal code. It determines the fiscal territory and time zone.",
  "venue.help.day_cutover":
    "Sales before this time belong to the previous business day. Choose a time when the venue is closed. Table bills still open then get their receipt, without printing.",
  "venue.help.series_codes": "Leave the defaults unless you have a good reason to change them.",

  "venue.error.invoice_locales": "Choose the receipt language.",
  "venue.error.tax_id": "Enter a valid tax ID for the selected country.",
  "venue.error.postal_code": "Enter a valid postal code that matches the province.",
  "venue.error.territory_unsupported": "Setup is not available for this fiscal territory yet.",
  "venue.error.province": "Choose the province that matches the postal code.",
  "venue.error.series_codes": "Use a different code for each invoice series.",
  "venue.fix_fields": "Correct the highlighted fields to continue.",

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
  "review.heading": "Review and provision",
  "review.intro": "Check the details below, then provision this box.",
  "review.demo_defaults":
    "The legal name and tax ID below are Waitron's fixed demo values. They are made up. Waitron also supplied the other business and invoice defaults below. Demo does not submit invoices to the tax agency.",
  "review.country": "Country",
  "review.tax_id": "Tax ID",
  "review.legal_name": "Legal name",
  "review.taxpayer_domicile": "Registered business address",
  "review.venue_name": "Venue",
  "review.address": "Address",
  "review.invoice_locales": "Receipt language",
  "review.day_cutover": "Business day cutover",
  "review.series_base": "Series base for simplified invoices (tickets)",
  "review.full_series_base": "Series base for full invoices",
  "review.corrective_series_base": "Series base for corrective receipts",
  "review.full_corrective_series_base": "Series base for corrective invoices",
  "review.series": "Series for simplified invoices (tickets)",
  "review.full_series": "Series for full invoices",
  "review.corrective_series": "Series for corrective receipts",
  "review.full_corrective_series": "Series for corrective invoices",
  "review.group.business": "Business",
  "review.group.venue": "Venue",
  "review.group.invoicing": "Invoicing",
  "review.group.account": "Your account",
  "review.edit": "Edit",
  "review.help.business": "These details identify the legal business on invoices and tax records.",
  "review.help.venue":
    "These details describe the place where sales are made and receipts are issued.",
  "review.help.invoicing":
    "These settings control invoice numbering and the details printed on invoices.",
  "review.help.account": "This account signs in to manage the venue after setup.",
  "review.operator": "Operator",
  "review.operator_display_name": "Operator display name",
  "review.operator_email": "Operator email",
  "review.cert": "AEAT certificate",
  "review.cert_attached": "attached",
  "review.cert_not_attached": "not attached",
  "review.back": "Back",
  "review.provision": "Provision this box",

  "cert.heading": "AEAT certificate",
  "cert.before_venue":
    "Choose your certificate and enter its passphrase. Waitron uses the certificate to fill your tax ID and legal name where available.",
  "cert.intro":
    "A live Spanish venue files invoices to AEAT with a certificate. Upload the certificate file and enter its passphrase.",
  "cert.file_label": "Certificate file (.pfx or .p12)",
  "cert.file_help_label": "Help with certificate file",
  "cert.file_help":
    "Choose the exported signing certificate, including its private key, so this box can sign fiscal records.",
  "cert.file_required": "Choose the certificate file.",
  "cert.loaded": "Certificate loaded.",
  "cert.loaded_named": "Certificate loaded — {name}.",
  "cert.passphrase_label": "Certificate passphrase",
  "cert.passphrase_required": "Enter the certificate passphrase.",
  "cert.passphrase_hint": "The passphrase set when exporting",
  "cert.show_passphrase": "Show certificate passphrase",
  "cert.hide_passphrase": "Hide certificate passphrase",
  "cert.fix_fields": "Correct the highlighted fields to continue.",
  "cert.file_unreadable": "We couldn't read that file. Please choose the certificate file again.",
  "cert.refusal.passphrase_wrong": "The certificate passphrase is incorrect.",
  "cert.refusal.unreadable": "Choose a valid .pfx or .p12 certificate file.",
  "cert.refusal.too_large": "This file is too large to be a certificate.",
  "cert.refusal.unavailable": "The box could not check this certificate. Try again.",
  "cert.refusal.busy": "The box is checking another certificate. Try again in a moment.",
  "cert.checking": "Checking the certificate…",
  "venue.hint.certificate_tax_id": "This tax ID comes from your certificate.",
  "cert.refusal.setup_stopped":
    "Setup stopped after the invoice series were made. No invoice was issued. Select Reconnect, then Start again. Start again clears this unfinished setup so you can enter it again.",
  "cert.refusal.old_encryption": "Export the certificate again with modern encryption.",
  "cert.refusal.no_private_key": "Export the certificate again, including its private key.",
  "cert.refusal.expired": "This certificate has expired. Choose its replacement.",
  "cert.refusal.invalid_tax_id":
    "This certificate contains an invalid tax ID. Choose another certificate.",
  "cert.refusal.not_yet_valid":
    "This certificate is not valid yet. Check the date or choose another file.",
  "cert.refusal.other_taxpayer":
    "This certificate is for tax ID {certificateTaxId}, not the venue's {taxId}. Choose the certificate for {taxId}, or, if the venue's tax ID is wrong, select Back to enter the setup details again.",
  "cert.guide": "Certificate help",
  "cert.back": "Back",
  "cert.next": "Next",

  "cert_help.aria_label": "Export your signing certificate",
  "cert_help.heading": "Get your certificate file",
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
  "email.required": "Envía un mensaje de prueba aceptado antes de completar la configuración.",
  "email.show_password": "Mostrar contraseña",
  "email.hide_password": "Ocultar contraseña",
  "email.heading": "Configura el correo electrónico",
  "email.cloud_checking":
    "Comprobando el correo del personal en Cloud… Si continúas ahora, la configuración usará tu servidor de correo.",
  "email.cloud_expired":
    "Tu sesión de Cloud ya no está disponible aquí. Vuelve a iniciar sesión en Waitron Cloud o configura tu servidor de correo abajo. El paso de inicio de sesión te devuelve a los datos del local.",
  "email.cloud_failed":
    "El servidor no ha podido comprobar el correo del personal en Cloud. Vuelve a intentarlo o configura tu servidor de correo abajo.",
  "email.cloud_imported":
    "El correo del personal en Cloud no está disponible al importar una configuración. Configura tu servidor de correo abajo.",
  "email.cloud_not_configured":
    "No se puede iniciar sesión en Cloud en este servidor. Configura tu servidor de correo abajo.",
  "email.cloud_signed_out":
    "Inicia sesión en Waitron Cloud para usar el correo del personal o configura tu servidor de correo abajo. El paso de inicio de sesión te devuelve a los datos del local.",
  "email.cloud_unavailable":
    "El correo del personal en Cloud no está disponible durante esta configuración. Configura tu servidor de correo abajo. Si conectas este servidor a Cloud después de configurarlo, comprueba el correo del personal en Sistema → Correo.",
  "email.cloud_retry": "Volver a intentar",
  "email.cloud_sign_in": "Iniciar sesión en Waitron Cloud",
  "email.cloud_staff_email": "Enviar el correo del personal a través de Waitron Cloud",
  "email.cloud_staff_email_detail":
    "Para usar Cloud para las invitaciones al personal, los enlaces para restablecer contraseñas, los códigos de cambio de correo y algunos avisos, deja en blanco el servidor, el correo del remitente, el nombre de usuario y la contraseña. Si configuras tu propio servidor de correo, Waitron lo usa para esos mensajes.",
  "email.intro":
    "Envía un mensaje de prueba a {recipient} antes de continuar. Usa los ajustes de tu proveedor de correo.",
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
  "email.fix_fields": "Corrige los campos marcados para continuar.",
  "email.accepted": "El servidor de correo ha aceptado la prueba. Revisa tu bandeja.",
  "email.test_host_not_found":
    "No hay ningún servidor de correo con este nombre. Revisa cómo está escrito.",
  "email.test_connection_refused":
    "Revisa el puerto: el servidor de correo no acepta conexiones en él.",
  "email.test_starttls_refused":
    "El servidor de correo no ha iniciado el cifrado en este puerto. Prueba TLS en el puerto 465 o STARTTLS en el puerto 587, o inténtalo más tarde.",
  "email.test_tls_refused":
    "Este puerto no inicia la conexión con TLS. Prueba STARTTLS en este puerto.",
  "email.test_certificate_untrusted":
    "El certificado de este servidor de correo no es de confianza, por lo que Waitron no le enviará tu contraseña.",
  "email.test_login_refused":
    "El servidor de correo ha rechazado este usuario y contraseña. Revisa ambos y vuelve a enviar la prueba.",
  "email.test_login_required":
    "Este servidor de correo no ofrece inicio de sesión con usuario y contraseña en este puerto. Revisa el puerto (normalmente 587 o 465). Si acepta correo sin iniciar sesión, usa otro servidor de correo para la configuración y cambia a este más adelante en Sistema → Correo, en el panel.",
  "email.test_timeout":
    "El servidor de correo no ha respondido a tiempo. Revisa el puerto y el cifrado.",
  "email.test_refused":
    "El servidor de correo ha rechazado la prueba. Revisa la configuración y vuelve a intentarlo.",
  "email.failed": "No se ha podido completar la prueba. Vuelve a intentarlo.",
  "email.back": "Atrás",
  "email.next": "Continuar",
  "email.test": "Enviar mensaje de prueba",
  "email.testing": "Enviando la prueba…",
  "email.test_help": "Ayuda con el resultado de la prueba",

  "venue.heading": "Tu tienda",
  "venue.intro":
    "Introduce los datos del negocio que emite tus facturas y la dirección de este local.",
  "venue.intro_demo":
    "Pon nombre a tu local de demostración e introduce su dirección. Waitron aporta una identidad de negocio inventada y los ajustes de factura; puedes revisarlos antes de la configuración.",
  "venue.section.business": "Negocio",
  "venue.section.venue": "Local",
  "venue.section.invoicing": "Facturación",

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
    "La dirección del local no se aceptó como domicilio fiscal del negocio. Revisa la dirección del local más abajo o desactiva «Igual que la dirección del local» e introduce el domicilio fiscal.",
  "venue.error.city_comma": "Escribe la ciudad sin comas.",
  "venue.label.venue_name": "Nombre del local",
  "venue.label.invoice_locales": "Idioma del recibo",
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
  "venue.label.series_code": "Código de la serie de facturas simplificadas (tickets)",
  "venue.label.full_series_code": "Código de la serie de facturas completas",
  "venue.label.corrective_series_code": "Código de la serie de tickets rectificativos",
  "venue.label.full_corrective_series_code": "Código de la serie de facturas rectificativas",

  "venue.select_province": "Elige la provincia",
  "venue.combobox_search": "Buscar",
  "venue.combobox_no_results": "Sin resultados",
  "venue.fiscal_territory": "Territorio fiscal: {territory}",
  "venue.time_zone": "Zona horaria: {zone}",
  "venue.invoice_locales_help_label": "Ayuda sobre el idioma del recibo",
  "venue.invoice_locales_help": "Elige el idioma en que se imprimen los recibos por defecto.",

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
  "venue.field.series_code": "el código de la serie de facturas simplificadas (tickets)",
  "venue.field.full_series_code": "el código de la serie de facturas completas",
  "venue.field.corrective_series_code": "el código de la serie de tickets rectificativos",
  "venue.field.full_corrective_series_code": "el código de la serie de facturas rectificativas",
  "venue.enter_field": "Introduce {field}.",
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
  "venue.address_lookup.unavailable": "No se pudo rellenar esa dirección. Escríbela a mano.",
  "venue.address_lookup.other_country":
    "Esa dirección no está en {country}. Elige otra o edita la calle.",
  "venue.hint.postal_code": "Sirve para proponer la provincia",
  "venue.hint.city": "Pueblo o ciudad",
  "venue.help.province":
    "La provincia debe corresponder al código postal. Determina el territorio fiscal y la zona horaria.",
  "venue.help.day_cutover":
    "Las ventas anteriores a esta hora pertenecen al día comercial anterior. Elige una hora en que el local esté cerrado. Las cuentas de mesa que sigan abiertas entonces reciben su ticket, sin imprimirlo.",
  "venue.help.series_codes":
    "Deja los valores predeterminados salvo que tengas un buen motivo para cambiarlos.",

  "venue.error.invoice_locales": "Elige el idioma del recibo.",
  "venue.error.tax_id": "Introduce un número de identificación fiscal válido para el país elegido.",
  "venue.error.postal_code": "Introduce un código postal válido que corresponda a la provincia.",
  "venue.error.territory_unsupported":
    "La configuración aún no está disponible para este territorio fiscal.",
  "venue.error.province": "Elige la provincia que corresponde al código postal.",
  "venue.error.series_codes": "Usa un código distinto para cada serie de facturas.",
  "venue.fix_fields": "Corrige los campos marcados para continuar.",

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
  "review.heading": "Revisar y configurar",
  "review.intro": "Comprueba los datos de abajo y configura este servidor.",
  "review.demo_defaults":
    "La razón social y el número de identificación fiscal de abajo son los valores fijos de demostración de Waitron. Son inventados. Waitron también ha puesto los demás valores del negocio y de factura de abajo. La demostración no envía facturas a la Agencia Tributaria.",
  "review.country": "País",
  "review.tax_id": "Número de identificación fiscal",
  "review.legal_name": "Razón social",
  "review.taxpayer_domicile": "Domicilio fiscal del negocio",
  "review.venue_name": "Local",
  "review.address": "Dirección",
  "review.invoice_locales": "Idioma del recibo",
  "review.day_cutover": "Cambio de día comercial",
  "review.series_base": "Base de la serie de facturas simplificadas (tickets)",
  "review.full_series_base": "Base de la serie de facturas completas",
  "review.corrective_series_base": "Base de la serie de tickets rectificativos",
  "review.full_corrective_series_base": "Base de la serie de facturas rectificativas",
  "review.series": "Serie de facturas simplificadas (tickets)",
  "review.full_series": "Serie de facturas completas",
  "review.corrective_series": "Serie de tickets rectificativos",
  "review.full_corrective_series": "Serie de facturas rectificativas",
  "review.group.business": "Negocio",
  "review.group.venue": "Local",
  "review.group.invoicing": "Facturación",
  "review.group.account": "Tu cuenta",
  "review.edit": "Editar",
  "review.help.business":
    "Estos datos identifican al negocio en las facturas y los registros fiscales.",
  "review.help.venue":
    "Estos datos describen el lugar donde se hacen las ventas y se emiten los recibos.",
  "review.help.invoicing":
    "Estos ajustes controlan la numeración y los datos que aparecen en las facturas.",
  "review.help.account":
    "Con esta cuenta iniciarás sesión para gestionar el local después de configurarlo.",
  "review.operator": "Operador",
  "review.operator_display_name": "Nombre visible del operador",
  "review.operator_email": "Correo del operador",
  "review.cert": "Certificado de la AEAT",
  "review.cert_attached": "adjunto",
  "review.cert_not_attached": "no adjunto",
  "review.back": "Volver",
  "review.provision": "Configurar este servidor",

  "cert.heading": "Certificado de la AEAT",
  "cert.before_venue":
    "Elige tu certificado e introduce su contraseña. Waitron rellena el NIF y el nombre legal si figuran en el certificado.",
  "cert.intro":
    "Un local real en España envía sus facturas a la AEAT con un certificado. Sube el archivo del certificado e introduce su contraseña.",
  "cert.file_label": "Archivo del certificado (.pfx o .p12)",
  "cert.file_help_label": "Ayuda sobre el archivo del certificado",
  "cert.file_help":
    "Elige el certificado de firma exportado, con su clave privada, para que este servidor pueda firmar los registros fiscales.",
  "cert.file_required": "Elige el archivo del certificado.",
  "cert.loaded": "Certificado cargado.",
  "cert.loaded_named": "Certificado cargado — {name}.",
  "cert.passphrase_label": "Contraseña del certificado",
  "cert.passphrase_required": "Introduce la contraseña del certificado.",
  "cert.passphrase_hint": "La contraseña que elegiste al exportar",
  "cert.show_passphrase": "Mostrar la contraseña del certificado",
  "cert.hide_passphrase": "Ocultar la contraseña del certificado",
  "cert.fix_fields": "Corrige los campos marcados para continuar.",
  "cert.refusal.passphrase_wrong": "La contraseña del certificado es incorrecta.",
  "cert.refusal.unreadable": "Elige un archivo de certificado .pfx o .p12 válido.",
  "cert.refusal.too_large": "Este archivo es demasiado grande para ser un certificado.",
  "cert.refusal.unavailable": "El servidor no pudo comprobar este certificado. Inténtalo de nuevo.",
  "cert.refusal.busy":
    "El servidor está comprobando otro certificado. Inténtalo de nuevo en un momento.",
  "cert.checking": "Comprobando el certificado…",
  "venue.hint.certificate_tax_id": "Este NIF procede de tu certificado.",
  "cert.refusal.setup_stopped":
    "La configuración se detuvo después de crear las series de facturas. No se emitió ninguna factura. Pulsa Reconectar y después Empezar de nuevo. Empezar de nuevo borra esta configuración incompleta para que puedas introducirla otra vez.",
  "cert.refusal.old_encryption": "Exporta el certificado de nuevo con un cifrado moderno.",
  "cert.refusal.no_private_key": "Exporta el certificado de nuevo, incluida su clave privada.",
  "cert.refusal.expired": "Este certificado ha caducado. Elige su sustituto.",
  "cert.refusal.invalid_tax_id":
    "Este certificado contiene un NIF no válido. Elige otro certificado.",
  "cert.refusal.not_yet_valid":
    "Este certificado aún no es válido. Revisa la fecha o elige otro archivo.",
  "cert.refusal.other_taxpayer":
    "Este certificado es del NIF {certificateTaxId}, no del {taxId} del local. Elige el certificado del {taxId} o, si el NIF del local es incorrecto, pulsa Volver para introducir de nuevo los datos.",
  "cert.guide": "Ayuda con el certificado",
  "cert.file_unreadable":
    "No hemos podido leer ese archivo. Vuelve a elegir el archivo del certificado.",
  "cert.back": "Volver",
  "cert.next": "Siguiente",

  "cert_help.aria_label": "Exporta tu certificado de firma",
  "cert_help.heading": "Consigue el archivo de tu certificado",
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
    "Abans d’acabar la configuració, envia un missatge de prova que el servidor de correu accepti.",
  "email.show_password": "Mostra la contrasenya",
  "email.hide_password": "Amaga la contrasenya",
  "email.heading": "Configura el correu electrònic",
  "email.cloud_checking":
    "S’està comprovant el correu del personal a Cloud… Si continues ara, es farà servir el teu servidor de correu.",
  "email.cloud_expired":
    "La sessió de Cloud ja no està disponible aquí. Torna a iniciar sessió a Waitron Cloud o configura el teu servidor de correu més avall. Si tornes a iniciar sessió, tornaràs a les dades del local.",
  "email.cloud_failed":
    "El servidor no ha pogut comprovar el correu del personal a Cloud. Torna-ho a provar o configura el teu servidor de correu més avall.",
  "email.cloud_imported":
    "El correu del personal a Cloud no està disponible quan importes una configuració. Configura el teu servidor de correu més avall.",
  "email.cloud_not_configured":
    "En aquest servidor no pots iniciar sessió a Cloud. Configura el teu servidor de correu més avall.",
  "email.cloud_signed_out":
    "Inicia sessió a Waitron Cloud per enviar el correu del personal o configura el teu servidor de correu més avall. Si inicies sessió, tornaràs a les dades del local.",
  "email.cloud_unavailable":
    "El correu del personal a Cloud no està disponible durant aquesta configuració. Configura el teu servidor de correu més avall. Si després connectes aquest servidor a Cloud, comprova el correu del personal a Sistema → Correu.",
  "email.cloud_retry": "Torna-ho a provar",
  "email.cloud_sign_in": "Inicia sessió a Waitron Cloud",
  "email.cloud_staff_email": "Envia el correu del personal a través de Waitron Cloud",
  "email.cloud_staff_email_detail":
    "Per enviar a través de Cloud les invitacions al personal, els missatges per restablir contrasenyes, els codis de canvi d’adreça electrònica i alguns avisos, deixa en blanc el servidor de correu, l’adreça del remitent, el nom d’usuari i la contrasenya. Si configures el teu servidor de correu, Waitron el farà servir per a aquests missatges.",
  "email.intro":
    "Envia un missatge de prova a {recipient} abans de continuar. Fes servir els paràmetres del teu proveïdor de correu.",
  "email.intro_optional":
    "Per afegir el teu servidor de correu, indica’n els paràmetres i envia un missatge de prova a {recipient}.",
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
  "email.fix_fields": "Corregeix els camps marcats per continuar.",
  "email.accepted":
    "El servidor de correu ha acceptat el missatge de prova. Revisa la bústia d’entrada.",
  "email.test_host_not_found":
    "No s’ha trobat cap servidor de correu amb aquest nom. Comprova com està escrit.",
  "email.test_connection_refused":
    "Comprova el port. El servidor de correu no hi accepta connexions.",
  "email.test_starttls_refused":
    "El servidor de correu no ha iniciat el xifratge en aquest port. Prova TLS al port 465 o STARTTLS al port 587, o torna-ho a provar més tard.",
  "email.test_tls_refused": "La connexió en aquest port no comença amb TLS. Prova-hi STARTTLS.",
  "email.test_certificate_untrusted":
    "El certificat d’aquest servidor de correu no és de confiança i Waitron no li enviarà la teva contrasenya.",
  "email.test_login_refused":
    "El servidor de correu ha rebutjat el nom d’usuari i la contrasenya. Comprova’ls i torna a enviar el missatge de prova.",
  "email.test_login_required":
    "Aquest servidor de correu no permet iniciar sessió amb nom d’usuari i contrasenya en aquest port. Comprova el port (normalment el 587 o el 465). Si accepta correu sense iniciar sessió, fes servir un altre servidor de correu per a la configuració. Després podràs tornar a aquest a Sistema → Correu, al tauler.",
  "email.test_timeout":
    "El servidor de correu no ha respost a temps. Comprova el port i el xifratge.",
  "email.test_refused":
    "El servidor de correu ha rebutjat el missatge de prova. Revisa els paràmetres i torna-ho a provar.",
  "email.failed": "No s’ha pogut completar la prova. Torna-ho a provar.",
  "email.back": "Enrere",
  "email.next": "Continua",
  "email.test": "Envia un missatge de prova",
  "email.testing": "S’està enviant el missatge de prova…",
  "email.test_help": "Ajuda sobre el resultat de la prova",

  "venue.heading": "La teva botiga",
  "venue.intro": "Indica les dades del negoci que emet les factures i l’adreça del local.",
  "venue.intro_demo":
    "Posa un nom al local de demostració i indica’n l’adreça. Waitron hi posa unes dades fictícies del negoci i uns paràmetres de facturació. Els pots revisar abans d’acabar la configuració.",
  "venue.section.business": "Negoci",
  "venue.section.venue": "Local",
  "venue.section.invoicing": "Facturació",

  "venue.label.country": "País",
  "venue.label.tax_id": "Número d’identificació fiscal",
  "venue.label.legal_name": "Nom legal",
  "venue.label.taxpayer_domicile": "Domicili fiscal del negoci",
  "venue.label.registered_same": "Igual que l’adreça del local",
  "venue.hint.registered_same": "Indica l’adreça del local més avall, a l’apartat Local.",
  "venue.label.registered_province": "Província (opcional)",
  "venue.hint.registered_province": "Província o regió",
  "venue.error.registered_postal_code": "Indica un codi postal vàlid.",
  "venue.error.registered_same_refused":
    "L’adreça del local no s’ha acceptat com a domicili fiscal del negoci. Revisa l’adreça més avall o desmarca «Igual que l’adreça del local» i indica el domicili fiscal.",
  "venue.error.city_comma": "Escriu el municipi sense comes.",
  "venue.label.venue_name": "Nom del local",
  "venue.label.invoice_locales": "Llengua dels tiquets",
  "venue.label.staff_language": "Llengua de treball",
  "venue.field.staff_language": "la llengua de treball",
  "venue.staff_language.en": "Anglès",
  "venue.staff_language.es": "Castellà",
  "venue.staff_language.ca": "Català",
  "venue.staff_language.ca-ES-valencia": "Valencià",
  "venue.staff_language.gl": "Gallec",
  "venue.staff_language.eu": "Basc",
  "venue.staff_language.help":
    "Waitron crea en aquesta llengua la carta inicial, els noms dels grups de plats i la resta de noms inicials. La demostració també hi posa nom als plats de mostra i a les estacions de preparació. Tria per separat la llengua de la pantalla i la dels tiquets.",
  "venue.error.staff_language": "Tria una de les llengües de treball disponibles.",
  "review.staff_language": "Llengua de treball",
  "venue.label.address_line1": "Adreça (línia 1)",
  "venue.label.address_line2": "Adreça (línia 2, opcional)",
  "venue.label.postal_code": "Codi postal",
  "venue.label.city": "Municipi",
  "venue.label.province": "Província",
  "venue.label.province_region": "Província / regió",
  "venue.label.day_cutover": "Hora de canvi de dia comercial",
  "venue.label.series_code": "Sèrie de factures simplificades (tiquets)",
  "venue.label.full_series_code": "Sèrie de factures completes",
  "venue.label.corrective_series_code": "Sèrie de tiquets rectificatius",
  "venue.label.full_corrective_series_code": "Sèrie de factures rectificatives",

  "venue.select_province": "Tria la província",
  "venue.combobox_search": "Cerca",
  "venue.combobox_no_results": "Cap resultat",
  "venue.fiscal_territory": "Territori fiscal: {territory}",
  "venue.time_zone": "Fus horari: {zone}",
  "venue.invoice_locales_help_label": "Ajuda sobre la llengua dels tiquets",
  "venue.invoice_locales_help": "Tria en quina llengua s’imprimeixen els tiquets per defecte.",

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
  "venue.field.series_code": "el codi de la sèrie de factures simplificades (tiquets)",
  "venue.field.full_series_code": "el codi de la sèrie de factures completes",
  "venue.field.corrective_series_code": "el codi de la sèrie de tiquets rectificatius",
  "venue.field.full_corrective_series_code": "el codi de la sèrie de factures rectificatives",
  "venue.enter_field": "Indica {field}.",
  "venue.check_field": "Revisa {field}.",
  "venue.help_with_field": "Ajuda sobre {field}",

  "venue.help.country":
    "Tria el país on està registrat el negoci. El país determina els paràmetres d’adreça i d’impostos disponibles.",
  "venue.hint.tax_id": "Del negoci que emet les factures",
  "venue.hint.legal_name": "Tal com figura als documents fiscals",
  "venue.hint.name": "El nom que fas servir per al local",
  "venue.help.name":
    "El nom que fas servir per al local. Pots mantenir el nom proposat o canviar-lo.",
  "venue.hint.address_line1": "Carrer i número",
  "venue.hint.address_line2": "Pis, porta o altres detalls",
  "venue.address_lookup.unavailable": "No s’ha pogut emplenar l’adreça. Escriu-la a mà.",
  "venue.address_lookup.other_country":
    "L’adreça no és a {country}. Tria’n una altra o edita el carrer i el número.",
  "venue.hint.postal_code": "Serveix per suggerir la província",
  "venue.hint.city": "Poble o ciutat",
  "venue.help.province":
    "La província ha de correspondre al codi postal. Determina el territori fiscal i el fus horari.",
  "venue.help.day_cutover":
    "Les vendes fetes abans d’aquesta hora compten per al dia comercial anterior. Tria una hora en què el local estigui tancat. Quan arriba aquesta hora, Waitron emet el tiquet dels comptes de taula que encara estan oberts sense imprimir-lo.",
  "venue.help.series_codes":
    "Mantén els valors predeterminats si no tens cap motiu per canviar-los.",

  "venue.error.invoice_locales": "Tria la llengua dels tiquets.",
  "venue.error.tax_id": "Indica un número d’identificació fiscal vàlid per al país triat.",
  "venue.error.postal_code": "Indica un codi postal vàlid que correspongui a la província.",
  "venue.error.territory_unsupported":
    "La configuració encara no està disponible per a aquest territori fiscal.",
  "venue.error.province": "Tria la província que correspon al codi postal.",
  "venue.error.series_codes": "Fes servir un codi diferent per a cada sèrie de factures.",
  "venue.fix_fields": "Corregeix els camps marcats per continuar.",

  "venue.locale.es_es": "Castellà (Espanya)",
  "venue.locale.ca_es": "Català",
  "venue.locale.ca_es_valencia": "Valencià",
  "venue.locale.gl_es": "Gallec (Galego)",
  "venue.locale.eu_es": "Basc (Euskara)",

  "venue.back": "Enrere",
  "venue.next": "Següent",

  "review.error_reports": "Envia informes d’errors automàticament a Waitron Cloud",
  "review.error_reports_detail":
    "Ajuda a corregir errors de Waitron enviant-ne els codis, els orígens, la versió de Waitron, els moments en què s’han produït i el nombre de vegades. Els informes queden vinculats al registre del servidor a Cloud. Pots canviar aquesta opció a Serveis Cloud.",
  "review.heading": "Revisa i activa el servidor",
  "review.intro": "Revisa les dades de més avall i activa aquest servidor.",
  "review.demo_defaults":
    "El nom legal i el número d’identificació fiscal són dades fictícies que Waitron fa servir en totes les demostracions. Waitron també ha emplenat la resta de dades del negoci i de la facturació. La demostració no envia factures a l’Agència Tributària.",
  "review.country": "País",
  "review.tax_id": "Número d’identificació fiscal",
  "review.legal_name": "Nom legal",
  "review.taxpayer_domicile": "Domicili fiscal del negoci",
  "review.venue_name": "Local",
  "review.address": "Adreça",
  "review.invoice_locales": "Llengua dels tiquets",
  "review.day_cutover": "Hora de canvi de dia comercial",
  "review.series_base": "Base de la sèrie de factures simplificades (tiquets)",
  "review.full_series_base": "Base de la sèrie de factures completes",
  "review.corrective_series_base": "Base de la sèrie de tiquets rectificatius",
  "review.full_corrective_series_base": "Base de la sèrie de factures rectificatives",
  "review.series": "Sèrie de factures simplificades (tiquets)",
  "review.full_series": "Sèrie de factures completes",
  "review.corrective_series": "Sèrie de tiquets rectificatius",
  "review.full_corrective_series": "Sèrie de factures rectificatives",
  "review.group.business": "Negoci",
  "review.group.venue": "Local",
  "review.group.invoicing": "Facturació",
  "review.group.account": "El teu compte",
  "review.edit": "Edita",
  "review.help.business":
    "Aquestes dades identifiquen el negoci a les factures i als registres fiscals.",
  "review.help.venue":
    "Aquestes dades descriuen el local on es fan les vendes i s’emeten els tiquets.",
  "review.help.invoicing":
    "Aquests paràmetres determinen la numeració i les dades que s’imprimeixen a les factures.",
  "review.help.account":
    "Amb aquest compte podràs iniciar sessió per gestionar el local un cop configurat.",
  "review.operator": "Operador",
  "review.operator_display_name": "Nom visible de l’operador",
  "review.operator_email": "Correu electrònic de l’operador",
  "review.cert": "Certificat de l’AEAT",
  "review.cert_attached": "adjunt",
  "review.cert_not_attached": "sense adjuntar",
  "review.back": "Enrere",
  "review.provision": "Activa aquest servidor",

  "cert.heading": "Certificat de l’AEAT",
  "cert.before_venue":
    "Tria el certificat i indica’n la contrasenya. Waitron emplena el NIF i el nom legal si consten al certificat.",
  "cert.intro":
    "Un local en funcionament a Espanya fa servir un certificat per enviar els registres de facturació a l’AEAT. Carrega el fitxer del certificat i indica’n la contrasenya.",
  "cert.file_label": "Fitxer del certificat (.pfx o .p12)",
  "cert.file_help_label": "Ajuda sobre el fitxer del certificat",
  "cert.file_help":
    "Tria el certificat de signatura que has exportat amb la clau privada perquè el servidor pugui signar els registres fiscals.",
  "cert.file_required": "Tria el fitxer del certificat.",
  "cert.loaded": "S’ha carregat el certificat.",
  "cert.loaded_named": "S’ha carregat el certificat — {name}.",
  "cert.passphrase_label": "Contrasenya del certificat",
  "cert.passphrase_required": "Indica la contrasenya del certificat.",
  "cert.passphrase_hint": "La contrasenya que vas triar en exportar-lo",
  "cert.show_passphrase": "Mostra la contrasenya del certificat",
  "cert.hide_passphrase": "Amaga la contrasenya del certificat",
  "cert.fix_fields": "Corregeix els camps marcats per continuar.",
  "cert.file_unreadable": "No s’ha pogut llegir el fitxer. Torna a triar el fitxer del certificat.",
  "cert.refusal.passphrase_wrong": "La contrasenya del certificat és incorrecta.",
  "cert.refusal.unreadable": "Tria un fitxer de certificat .pfx o .p12 vàlid.",
  "cert.refusal.too_large": "El fitxer és massa gran per ser un certificat.",
  "cert.refusal.unavailable": "El servidor no ha pogut comprovar el certificat. Torna-ho a provar.",
  "cert.refusal.busy":
    "El servidor està comprovant un altre certificat. Espera un moment i torna-ho a provar.",
  "cert.checking": "S’està comprovant el certificat…",
  "venue.hint.certificate_tax_id": "El NIF prové del certificat.",
  "cert.refusal.setup_stopped":
    "La configuració s’ha aturat després de crear les sèries de facturació. No s’ha emès cap factura. Tria «Torna a connectar» i després «Torna a començar». Aquesta opció esborra la configuració incompleta perquè puguis tornar a introduir les dades.",
  "cert.refusal.old_encryption": "Torna a exportar el certificat amb un xifratge modern.",
  "cert.refusal.no_private_key": "Torna a exportar el certificat amb la seva clau privada.",
  "cert.refusal.expired": "El certificat ha caducat. Tria el certificat que el substitueix.",
  "cert.refusal.invalid_tax_id":
    "El certificat conté un NIF que no és vàlid. Tria un altre certificat.",
  "cert.refusal.not_yet_valid":
    "El certificat encara no és vàlid. Comprova la data o tria un altre fitxer.",
  "cert.refusal.other_taxpayer":
    "El certificat correspon al NIF {certificateTaxId} però el NIF del local és {taxId}. Tria el certificat corresponent al NIF {taxId}. Si el NIF del local és incorrecte, prem «Enrere» i torna a indicar les dades de configuració.",
  "cert.guide": "Ajuda amb el certificat",
  "cert.back": "Enrere",
  "cert.next": "Següent",

  "cert_help.aria_label": "Exporta el certificat de signatura",
  "cert_help.heading": "Obtén el fitxer del certificat",
  "cert_help.intro": "Exporta el certificat de signatura a l’ordinador on està instal·lat.",
  "cert_help.choose": "Tria les instruccions que corresponen a l’ordinador o al navegador.",
  "cert_help.transfer":
    "Si tens el certificat en un altre ordinador, exporta’l allà i passa el fitxer al dispositiu que fas servir ara.",
  "cert_help.other_guides": "L’exportes des d’un altre ordinador o navegador?",
  "cert_help.fnmt_link": "Instruccions d’exportació de la FNMT",
  "cert_help.windows.title": "Windows (Chrome)",
  "cert_help.windows.step1":
    "A la configuració de Chrome, ves a «Privadesa i seguretat», «Seguretat» i «Gestiona els certificats». Obre l’opció per gestionar els certificats importats des de Windows.",
  "cert_help.windows.step2":
    "Selecciona el certificat de signatura i tria l’opció d’exportació. A l’assistent de Windows, tria exportar la clau privada i mantén el format d’exportació predeterminat.",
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
    "Obre la configuració de Firefox i cerca «Certificats». Al gestor de certificats, obre la pestanya «Els vostres certificats».",
  "cert_help.firefox.step2":
    "Selecciona el certificat de signatura i tria «Fes-ne còpia de seguretat…». Tria una carpeta i un nom de fitxer que acabi en .p12.",
  "cert_help.firefox.step3":
    "Si Firefox et demana la contrasenya principal, escriu-la. Després, escriu i confirma una contrasenya per a la còpia exportada. Tria més avall el fitxer .p12 i escriu la contrasenya d’exportació.",
};

export const venueValencia = {
  "email.required":
    "Abans d’acabar la configuració, envia un missatge de prova que el servidor de correu accepte.",
  "email.cloud_not_configured":
    "En este servidor no pots iniciar sessió a Cloud. Configura el teu servidor de correu més avall.",
  "email.cloud_unavailable":
    "El correu del personal a Cloud no està disponible durant esta configuració. Configura el teu servidor de correu més avall. Si després connectes este servidor a Cloud, comprova el correu del personal a Sistema → Correu.",
  "email.cloud_staff_email_detail":
    "Per a enviar a través de Cloud les invitacions al personal, els missatges per a restablir contrasenyes, els codis de canvi d’adreça electrònica i alguns avisos, deixa en blanc el servidor de correu, l’adreça del remitent, el nom d’usuari i la contrasenya. Si configures el teu servidor de correu, Waitron el farà servir per a estos missatges.",
  "email.fix_fields": "Corregix els camps marcats per a continuar.",
  "email.test_host_not_found":
    "No s’ha trobat cap servidor de correu amb este nom. Comprova com està escrit.",
  "email.test_starttls_refused":
    "El servidor de correu no ha iniciat el xifratge en este port. Prova TLS al port 465 o STARTTLS al port 587, o torna-ho a provar més tard.",
  "email.test_tls_refused": "La connexió en este port no comença amb TLS. Prova-hi STARTTLS.",
  "email.test_certificate_untrusted":
    "El certificat d’este servidor de correu no és de confiança i Waitron no li enviarà la teua contrasenya.",
  "email.test_login_required":
    "Este servidor de correu no permet iniciar sessió amb nom d’usuari i contrasenya en este port. Comprova el port (normalment el 587 o el 465). Si accepta correu sense iniciar sessió, fes servir un altre servidor de correu per a la configuració. Després podràs tornar a este a Sistema → Correu, al tauler.",
  "venue.heading": "La teua botiga",
  "venue.staff_language.en": "Anglés",
  "venue.staff_language.help":
    "Waitron crea en esta llengua la carta inicial, els noms dels grups de plats i la resta de noms inicials. La demostració també hi posa nom als plats de mostra i a les estacions de preparació. Tria per separat la llengua de la pantalla i la dels tiquets.",
  "venue.help.name":
    "El nom que fas servir per al local. Pots mantindre el nom proposat o canviar-lo.",
  "venue.help.day_cutover":
    "Les vendes fetes abans d’esta hora compten per al dia comercial anterior. Tria una hora en què el local estiga tancat. Quan arriba esta hora, Waitron emet el tiquet dels comptes de taula que encara estan oberts sense imprimir-lo.",
  "venue.error.postal_code": "Indica un codi postal vàlid que corresponga a la província.",
  "venue.error.territory_unsupported":
    "La configuració encara no està disponible per a este territori fiscal.",
  "venue.fix_fields": "Corregix els camps marcats per a continuar.",
  "review.error_reports_detail":
    "Ajuda a corregir errors de Waitron enviant-ne els codis, els orígens, la versió de Waitron, els moments en què s’han produït i el nombre de vegades. Els informes queden vinculats al registre del servidor a Cloud. Pots canviar esta opció a Serveis Cloud.",
  "review.intro": "Revisa les dades de més avall i activa este servidor.",
  "review.help.business":
    "Estes dades identifiquen el negoci a les factures i als registres fiscals.",
  "review.help.venue":
    "Estes dades descriuen el local on es fan les vendes i s’emeten els tiquets.",
  "review.help.invoicing":
    "Estos paràmetres determinen la numeració i les dades que s’imprimixen a les factures.",
  "review.help.account":
    "Amb este compte podràs iniciar sessió per a gestionar el local una volta configurat.",
  "review.provision": "Activa este servidor",
  "cert.file_help":
    "Tria el certificat de signatura que has exportat amb la clau privada perquè el servidor puga firmar els registres fiscals.",
  "cert.fix_fields": "Corregix els camps marcats per a continuar.",
  "cert.refusal.setup_stopped":
    "La configuració s’ha parat després de crear les sèries de facturació. No s’ha emés cap factura. Tria «Torna a connectar» i després «Torna a començar». Esta opció esborra la configuració incompleta perquè pugues tornar a introduir les dades.",
  "cert.refusal.no_private_key": "Torna a exportar el certificat amb la seua clau privada.",
  "cert.refusal.expired": "El certificat ha caducat. Tria el certificat que el substituïx.",
  "cert_help.windows.step1":
    "A la configuració de Chrome, ves a «Privadesa i seguretat», «Seguretat» i «Gestiona els certificats». Obri l’opció per a gestionar els certificats importats des de Windows.",
  "cert_help.mac.step1":
    "Obri l’app Accés a Clauers des d’Aplicacions, a Utilitats. Selecciona el certificat de signatura a l’apartat «Els meus certificats».",
  "cert_help.firefox.step1":
    "Obri la configuració de Firefox i cerca «Certificats». Al gestor de certificats, obri la pestanya «Els vostres certificats».",
  "cert_help.firefox.step2":
    "Selecciona el certificat de signatura i tria «Fes-ne còpia de seguretat…». Tria una carpeta i un nom de fitxer que acabe en .p12.",
} satisfies Partial<typeof venueCa>;
