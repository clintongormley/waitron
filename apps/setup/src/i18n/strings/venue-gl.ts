import type { venueEn } from "./venue.js";

export const venueGl: Record<keyof typeof venueEn, string> = {
  "email.required":
    "A configuración non pode rematar ata que o teu servidor de correo acepte unha mensaxe de proba. Preme «Envía unha mensaxe de proba».",
  "email.heading": "Configura o correo electrónico",
  "email.cloud_checking":
    "Comprobando o correo de Cloud… Se continúas agora, a configuración usará o teu servidor de correo.",
  "email.cloud_expired":
    "Esta páxina xa non ten a túa sesión de Waitron Cloud. Volve iniciar sesión para comprobar se Waitron Cloud pode enviar os teus correos.",
  "email.cloud_failed":
    "Este servidor non puido comprobar se Waitron Cloud pode enviar os teus correos. Volve intentalo ou configura o teu servidor de correo máis abaixo.",
  "email.cloud_imported":
    "Waitron Cloud non pode enviar os teus correos cando importas unha configuración exportada. Configura o teu servidor de correo máis abaixo.",
  "email.cloud_not_configured":
    "Este servidor non pode iniciar sesión en Waitron Cloud, polo que Waitron Cloud non pode enviar os teus correos. Configura o teu servidor de correo máis abaixo.",
  "email.cloud_signed_out":
    "Inicia sesión en Waitron Cloud para ver se pode enviar os teus correos ou configura o teu servidor de correo abaixo. O paso de inicio de sesión devólvete aos datos do local.",
  "email.cloud_unavailable":
    "Waitron Cloud non pode enviar os teus correos con esta configuración. Configura o teu servidor de correo máis abaixo.",
  "email.cloud_wrong_address":
    "Só podes iniciar sesión en Waitron Cloud se tes este servidor aberto en {address}. Abre esta páxina nese enderezo ou configura o teu servidor de correo máis abaixo.",
  "email.cloud_sign_in": "Inicia sesión en Waitron Cloud",
  "email.cloud_blank":
    "Deixa en branco o servidor de correo para enviar os teus correos a través de Waitron Cloud.",
  "email.intro": "Envía unha mensaxe de proba a {recipient} antes de continuar.",
  "email.intro_optional":
    "Para engadir o teu propio servidor de correo, introduce os seus axustes e envía unha mensaxe de proba a {recipient}.",
  "email.server.label": "Servidor de correo",
  "email.server.hint": "smtp.example.com",
  "email.server.error": "Introduce o nome do servidor de correo.",
  "email.port.label": "Porto",
  "email.port.hint": "ex. {port}",
  "email.port.error": "Introduce un número de porto enteiro entre 1 e 65535.",
  "email.encryption.label": "Cifrado",
  "email.encryption.error": "Escolle STARTTLS ou TLS.",
  "email.user.label": "Nome de usuario",
  "email.user.hint": "O nome de usuario do servidor de correo",
  "email.user.error": "Introduce o nome de usuario do teu servidor de correo.",
  "email.password.label": "Contrasinal",
  "email.password.hint": "O contrasinal do servidor de correo",
  "email.password.error": "Introduce o contrasinal do teu servidor de correo.",
  "email.from.label": "Correo do remitente",
  "email.from.hint": "facturas@example.com",
  "email.from.error": "Introduce un enderezo válido para o remitente.",
  "email.accepted": "O servidor de correo aceptou a proba. Revisa a túa bandexa.",
  "email.test_host_not_found":
    "Non se atopou ningún servidor de correo con este nome. Comproba o nome e a conexión a internet deste servidor de Waitron.",
  "email.test_connection_refused":
    "Este servidor de correo rexeitou a conexión neste porto. Comproba o porto.",
  "email.test_starttls_refused":
    "Este servidor de correo non acepta STARTTLS neste porto. Escolle TLS ou proba outro porto.",
  "email.test_tls_refused":
    "Este servidor de correo non acepta TLS neste porto. Escolle STARTTLS ou proba outro porto.",
  "email.test_certificate_untrusted":
    "O certificado deste servidor de correo non é de confianza, polo que Waitron non lle enviou o teu contrasinal. Comproba que o nome do servidor sexa correcto.",
  "email.test_login_refused":
    "Este servidor de correo rexeitou este nome de usuario e este contrasinal. Comproba os dous e volve enviar a mensaxe de proba.",
  "email.test_login_required":
    "Este servidor de correo non acepta un nome de usuario e un contrasinal neste porto. Proba outro porto.",
  "email.test_timeout":
    "Esgotouse o tempo de espera ao contactar con este servidor de correo. Comproba o nome do servidor, o porto e que este servidor de Waitron teña conexión a internet.",
  "email.test_refused":
    "Este servidor de correo non confirmou que aceptase a mensaxe de proba. Comproba estes axustes e a conexión a internet deste servidor de Waitron, e volve enviar a mensaxe de proba.",
  "email.failed": "Non se puido completar a solicitude. Téntao de novo.",
  "email.back": "Atrás",
  "email.next": "Continúa",
  "email.test": "Envía unha mensaxe de proba",
  "email.testing": "Enviando a proba…",
  "email.test_help": "Axuda co resultado da proba",
  "venue.heading": "O teu local",
  "venue.cloud_account": "Sesión iniciada en Waitron Cloud como {email}.",
  "venue.other_cloud_account": "Usa outra conta",
  "venue.intro_demo":
    "Waitron aporta unha identidade de negocio inventada e os axustes de factura; podes revisalos antes da configuración.",
  "venue.section.business": "Negocio",
  "venue.section.venue": "Local",
  "venue.label.country": "País",
  "venue.label.tax_id": "Número de identificación fiscal",
  "venue.label.legal_name": "Razón social",
  "venue.label.taxpayer_domicile": "Domicilio fiscal do negocio",
  "venue.label.registered_same": "Usa o enderezo do local",
  "venue.hint.registered_same": "O enderezo do local pídese máis abaixo, en Local.",
  "venue.label.registered_province": "Provincia (opcional)",
  "venue.hint.registered_province": "Provincia ou rexión",
  "venue.error.registered_postal_code": "Introduce un código postal válido.",
  "venue.error.registered_same_refused":
    "Este servidor non aceptou o enderezo do local como domicilio fiscal do negocio. Introduce o domicilio fiscal por separado.",
  "venue.error.city_comma": "Escribe a cidade sen comas.",
  "venue.label.venue_name": "Nome do local",
  "venue.label.invoice_locales": "Idioma predeterminado do recibo",
  "venue.label.staff_language": "Idioma de traballo",
  "venue.field.staff_language": "o idioma de traballo",
  "venue.staff_language.en": "Inglés",
  "venue.staff_language.es": "Castelán",
  "venue.staff_language.ca": "Catalán",
  "venue.staff_language.ca-ES-valencia": "Valenciano",
  "venue.staff_language.gl": "Galego",
  "venue.staff_language.eu": "Éuscaro",
  "venue.staff_language.help":
    "Os nomes da carta inicial, as ordes de prato e os demais elementos iniciais créanse neste idioma. A demostración tamén usa este idioma para nomear os seus pratos e estacións de preparación. Escolle por separado o idioma da pantalla e o dos recibos.",
  "venue.error.staff_language": "Escolle un idioma de traballo dispoñible.",
  "review.staff_language": "Idioma de traballo",
  "venue.label.address_line1": "Enderezo (liña 1)",
  "venue.label.address_line2": "Enderezo (liña 2, opcional)",
  "venue.label.postal_code": "Código postal",
  "venue.label.city": "Cidade",
  "venue.label.province": "Provincia",
  "venue.label.province_region": "Provincia / rexión",
  "venue.label.day_cutover": "Cambio de día comercial",
  "venue.select_province": "Escolle a provincia",
  "venue.combobox_search": "Busca",
  "venue.combobox_no_results": "Sen resultados",
  "venue.fiscal_territory": "Territorio fiscal: {territory}",
  "venue.time_zone": "Fuso horario: {zone}",
  "venue.invoice_locales_help_label": "Axuda sobre o idioma predeterminado do recibo",
  "venue.invoice_locales_help":
    "Escolle o idioma predeterminado dos recibos. O persoal pode escoller outro idioma dispoñible na caixa.",
  "venue.field.country": "o país",
  "venue.field.tax_id": "o NIF",
  "venue.field.legal_name": "a razón social",
  "venue.field.name": "o nome do local",
  "venue.field.address_line1": "a rúa e o número",
  "venue.field.address_line2": "o detalle do enderezo",
  "venue.field.postal_code": "o código postal",
  "venue.field.city": "a cidade",
  "venue.field.province": "a provincia",
  "venue.field.day_cutover": "a hora de cambio de día comercial",
  "venue.check_field": "Revisa {field}.",
  "venue.help_with_field": "Axuda sobre {field}",
  "venue.help.country":
    "Escolle o país onde está rexistrado o teu negocio. Determina os axustes de enderezo e impostos dispoñibles.",
  "venue.hint.tax_id": "Do negocio que emite as facturas",
  "venue.hint.legal_name": "Como nos seus documentos fiscais",
  "venue.hint.name": "O nome que usas para este local",
  "venue.help.name": "O nome que usas para este local. Podes manter o nome proposto ou cambialo.",
  "venue.hint.address_line1": "Rúa e número",
  "venue.hint.address_line2": "Piso, porta ou outro detalle",
  "venue.address_lookup.unavailable":
    "Non se puido completar este enderezo automaticamente. Escríbeo á man.",
  "venue.address_lookup.other_country":
    "Este enderezo non está en {country}. Escolle outro enderezo.",
  "venue.hint.postal_code": "Serve para propoñer a provincia",
  "venue.hint.city": "Poboa ou cidade",
  "venue.help.province":
    "A provincia debe corresponder ao código postal. Determina o territorio fiscal e o fuso horario.",
  "venue.hint.imported_day_start":
    "Podes cambiar esta hora en Axustes do local despois da configuración.",
  "venue.help.day_cutover":
    "As vendas anteriores a esta hora pertencen ao día comercial anterior. O local debería estar pechado a esa hora. As contas de mesa que sigan abertas entón reciben o seu tícket, sen imprimilo.",
  "venue.error.invoice_locales": "Escolle o idioma predeterminado do recibo.",
  "venue.error.tax_id":
    "Introduce un número de identificación fiscal válido para o país escollido.",
  "venue.error.postal_code": "Introduce un código postal válido que corresponda á provincia.",
  "venue.error.territory_unsupported":
    "A configuración aínda non está dispoñible para este territorio fiscal.",
  "venue.error.province": "Escolle a provincia que corresponda ao código postal.",
  "venue.locale.es_es": "Castelán (España)",
  "venue.locale.ca_es": "Catalán (Català)",
  "venue.locale.ca_es_valencia": "Valenciano (Valencià)",
  "venue.locale.gl_es": "Galego (Galego)",
  "venue.locale.eu_es": "Éuscaro (Euskara)",
  "venue.back": "Volve",
  "venue.next": "Seguinte",
  "review.error_reports": "Envía informes automáticos de erros a Waitron Cloud",
  "review.error_reports_detail":
    "Axuda a corrixir Waitron enviando códigos de erro, orixes, a versión de Waitron, datas e recontos. Os informes vincúlanse ao rexistro deste servidor en Cloud. Podes cambiar esta opción en Servizos na nube.",
  "review.error_reports_example": "Exemplo de informe",
  "review.error_reports_no_example":
    "Non hai ningún exemplo de informe para esta versión de Waitron.",
  "review.heading": "Revisa e configura",
  "review.demo_defaults":
    "A razón social e o número de identificación fiscal de abaixo son os valores fixos de demostración de Waitron. Son inventados. Waitron tamén puxo os demais valores do negocio e da factura de abaixo. A demostración non envía facturas á Axencia Tributaria.",
  "review.country": "País",
  "review.tax_id": "Número de identificación fiscal",
  "review.legal_name": "Razón social",
  "review.taxpayer_domicile": "Domicilio fiscal do negocio",
  "review.venue_name": "Local",
  "review.address": "Enderezo",
  "review.invoice_locales": "Idioma predeterminado do recibo",
  "review.day_cutover": "Cambio de día comercial",
  "review.group.business": "Negocio",
  "review.group.venue": "Local",
  "review.group.account": "A túa conta",
  "review.edit": "Edita",
  "review.operator": "Operador",
  "review.operator_display_name": "Nome visible do operador",
  "review.operator_email": "Correo electrónico do operador",
  "review.cert": "Certificado da AEAT",
  "review.cert_attached": "anexo",
  "review.cert_not_attached": "non anexo",
  "review.back": "Volve",
  "review.aeat_unreachable":
    "Este servidor non puido confirmar se a AEAT aceptou a factura de proba. Pode que a AEAT non estea dispoñible ou que este servidor non teña conexión a internet. Comproba a conexión a internet deste servidor e volve premer «Configura este servidor».",
  "review.aeat_unreadable":
    "A AEAT respondeu, pero a resposta que aparece nesta páxina non confirma se aceptou a factura de proba. Preme «Configura este servidor» para volver intentalo.",
  "review.aeat_reply": "Resposta da AEAT",
  "review.provision": "Configura este servidor",
  "cert.heading": "Certificado da AEAT",
  "cert.before_venue": "Waitron completa o NIF e o nome legal se figuran no certificado.",
  "cert.intro": "Un local real en España envía as súas facturas á AEAT cun certificado.",
  "cert.file_label": "Ficheiro do certificado (.pfx ou .p12)",
  "cert.file_help_label": "Axuda sobre o ficheiro do certificado",
  "cert.file_help":
    "Escolle o certificado de sinatura exportado, coa súa chave privada, para que este servidor poida enviar facturas á AEAT.",
  "cert.loaded": "Certificado cargado.",
  "cert.loaded_named": "Certificado cargado — {name}.",
  "cert.passphrase_label": "Contrasinal do certificado",
  "cert.passphrase_hint": "O contrasinal que escolliches ao exportar",
  "cert.show_passphrase": "Amosa o contrasinal do certificado",
  "cert.hide_passphrase": "Oculta o contrasinal do certificado",
  "cert.file_unreadable": "Non se puido ler este ficheiro de certificado. Volve escollelo.",
  "cert.refusal.passphrase_wrong": "O contrasinal do certificado é incorrecto.",
  "cert.refusal.unreadable": "Escolle un ficheiro de certificado .pfx ou .p12 válido.",
  "cert.refusal.too_large":
    "Este ficheiro é demasiado grande para ser un certificado. Escolle un ficheiro .pfx ou .p12.",
  "cert.refusal.unavailable":
    "Este servidor non puido comprobar este certificado. Volve intentalo.",
  "cert.refusal.busy":
    "Este servidor aínda está a comprobar outro certificado. Agarda un momento e volve intentalo.",
  "cert.checking": "Comprobando o certificado…",
  "venue.hint.certificate_tax_id": "Este NIF procede do teu certificado.",
  "cert.refusal.setup_stopped": "A configuración detívose. Non se emitiu ningunha factura.",
  "cert.refusal.old_encryption":
    "Este ficheiro de certificado usa un cifrado antigo que este servidor non pode abrir. Volve exportar o certificado desde un navegador ou ordenador máis recente e escolle o ficheiro novo.",
  "cert.refusal.no_private_key":
    "Este ficheiro de certificado non inclúe unha chave privada utilizable, polo que este servidor non pode enviar facturas á AEAT con el. Volve exportar o certificado coa súa chave privada e escolle o ficheiro novo.",
  "cert.refusal.expired": "Este certificado caducou. Escolle un vixente.",
  "cert.refusal.invalid_tax_id": "O NIF deste certificado non é válido. Escolle outro certificado.",
  "cert.refusal.not_yet_valid":
    "Segundo o reloxo deste servidor, este certificado aínda non é válido. Comproba a data e a hora deste servidor ou escolle outro certificado.",
  "cert.refusal.other_taxpayer":
    "Este certificado é do NIF {certificateTaxId}, pero o NIF do local é {taxId}. Escolle o certificado do local ou corrixe o seu NIF.",
  "cert.guide": "Axuda co certificado",
  "cert.back": "Volve",
  "cert.next": "Seguinte",
  "cert_help.aria_label": "Exporta o teu certificado de sinatura",
  "cert_help.heading": "Onde atopar o teu certificado",
  "cert_help.intro": "Exporta o certificado de sinatura no ordenador onde está instalado.",
  "cert_help.choose": "Escolle abaixo as instrucións para ese ordenador ou navegador.",
  "cert_help.transfer":
    "Se o teu certificado está noutro ordenador, expórtao alí e pasa o ficheiro a este dispositivo.",
  "cert_help.other_guides": "Exportas desde outro ordenador ou navegador?",
  "cert_help.fnmt_link": "Instrucións de exportación da FNMT",
  "cert_help.windows.title": "Windows (Chrome)",
  "cert_help.windows.step1":
    "Na configuración de Chrome, abre Privacidade e seguridade, despois Seguridade, Xestionar certificados e Xestionar certificados importados de Windows.",
  "cert_help.windows.step2":
    "Selecciona o teu certificado de sinatura e escolle Exportar. No asistente de Windows, escolle exportar a chave privada e deixa o formato de exportación predeterminado.",
  "cert_help.windows.step3":
    "Escribe e confirma un contrasinal de exportación, escolle onde gardar o ficheiro e remata o asistente. Escolle abaixo o ficheiro .pfx ou .p12 resultante e introduce ese contrasinal de exportación.",
  "cert_help.mac.title": "macOS (Keychain Access)",
  "cert_help.mac.step1":
    "Abre Keychain Access en Applications → Utilities. En «My Certificates», selecciona o certificado de sinatura.",
  "cert_help.mac.step2":
    "Escolle File → Export Items. Escolle un nome e un cartafol para o ficheiro .p12.",
  "cert_help.mac.step3":
    "Escribe e confirma un contrasinal de exportación. Escolle abaixo o ficheiro .p12 gardado e introduce ese contrasinal.",
  "cert_help.firefox.title": "Firefox",
  "cert_help.firefox.step1":
    "Abre os Axustes de Firefox e busca Certificados. Abre o administrador de certificados e a súa pestana Os seus certificados.",
  "cert_help.firefox.step2":
    "Selecciona o teu certificado de sinatura e escolle Facer copia de seguridade. Escolle un cartafol e un nome de ficheiro que remate en .p12.",
  "cert_help.firefox.step3":
    "Introduce o contrasinal principal de Firefox se cho pide e, despois, escribe e confirma un contrasinal para a copia de seguridade exportada. Escolle abaixo ese ficheiro .p12 e introduce o contrasinal de exportación.",
};
