import {
  codeMessage as registeredCodeMessage,
  codeOf,
  registerCodeMessages,
  type NameTable,
} from "@waitron/dashboard-kit";
import { formatBytes, type RegionalStaffText } from "@waitron/shared";
import { formatRecentMinute } from "../date-utils.js";
import { t, currentLocale, pickLocale } from "./t.js";
import { en, es } from "./strings.js";
import { vatRateText } from "./domain.js";

// Add new codes with BOTH columns.
export const CODE_MESSAGES: Readonly<
  Record<string, { en: string; es: string } & RegionalStaffText>
> = {
  "customer_menu.address_invalid": {
    en: "Use 1 to 63 lowercase letters, digits or hyphens. Start and end with a letter or digit.",
    es: "Usa de 1 a 63 letras minúsculas, dígitos o guiones. Empieza y termina con una letra o un dígito.",
  },
  "customer_menu.address_taken": {
    en: "Another menu already uses this address.",
    es: "Otra carta ya usa esta dirección.",
  },
  "customer_menu.style_is_default": {
    en: "Make another style the venue default before deleting this one.",
    es: "Elige otro estilo predeterminado para el local antes de eliminar este.",
  },
  "customer_menu.style_in_use": {
    en: "Save another style for the menus using this one before deleting it.",
    es: "Guarda otro estilo para las cartas que usan este antes de eliminarlo.",
  },
  "customer_menu.style_name_taken": {
    en: "Another style already uses this name.",
    es: "Otro estilo ya usa este nombre.",
  },
  "customer_menu.not_published": {
    en: "Publish the menu from Preview before switching it on.",
    es: "Publica la carta desde Vista previa antes de activarla.",
  },
  "diet.invalid_contains_tag": {
    en: "Choose a valid dietary contains tag",
    es: "Elige una etiqueta dietética válida",
  },
  "box_network.not_saved": {
    en: "The box no longer has this network saved. Stop and check the latest network display before trying again.",
    es: "El servidor ya no tiene guardada esta red. Pulsa Parar y consulta la información de red actual antes de reintentar.",
  },
  "box_network.no_wifi": {
    en: "No Wi-Fi adapter is available. Connect an adapter and scan again.",
    es: "No hay adaptador Wi-Fi disponible. Conecta uno y busca de nuevo.",
  },
  "box_network.password_invalid": {
    en: "Check the password format and try Join again.",
    es: "Revisa el formato de la contraseña y pulsa Conectar de nuevo.",
  },
  "box_network.busy": {
    en: "A network change is already running. Wait for Last change before trying again.",
    es: "Ya hay un cambio de red en curso. Espera a Último cambio antes de reintentar.",
  },
  "box_host.busy": {
    en: "The box is busy. Try again shortly.",
    es: "El servidor está ocupado. Inténtalo de nuevo en breve.",
  },
  "box_host.unavailable": {
    en: "The box cannot change its network here. Use its local screen.",
    es: "El servidor no puede cambiar su red desde aquí. Usa su pantalla local.",
  },
  "box_network.join_connection_insecure": {
    en: "Open this dashboard over HTTPS at the box’s own address before entering a Wi-Fi password.",
    es: "Abre este panel por HTTPS en la dirección del servidor antes de introducir una contraseña Wi-Fi.",
  },
  "payment.test_providers_prepare_only": {
    en: "You can use test accounts on a Prepare box only. Your changes were not saved.",
    es: "Solo puedes usar cuentas de prueba en un servidor configurado para Preparar. No se han guardado tus cambios.",
  },
  "module.providers_enabled": {
    en: "Payments can't be turned off while a card provider is on.",
    es: "No se puede desactivar Pagos mientras haya un proveedor de tarjeta activado.",
  },
  "module.disabled": {
    en: "Payments is off or waiting for restart. Open Modules, turn Payments on and restart the box before adding readers or turning a provider on.",
    es: "Pagos está desactivado o pendiente de reinicio. Abre Módulos, activa Pagos y reinicia el servidor antes de añadir lectores o activar un proveedor.",
  },
  "module.not_prepared": {
    en: "This box is not prepared to turn this module on. The change was not saved. Install the current Waitron version, restart the box and try again.",
    es: "Este servidor no está preparado para activar este módulo. No se ha guardado el cambio. Instala la versión actual de Waitron, reinicia el servidor e inténtalo de nuevo.",
  },
  "person.job_roles_changed": {
    en: "Someone changed this person's job roles while you were editing. Reload to see them; your changes are kept until you do.",
    es: "Alguien cambió los puestos de esta persona mientras editabas. Recarga para verlos; tus cambios se conservan hasta entonces.",
    "ca-ES":
      "Algú ha canviat els rols de feina d’aquesta persona mentre els editaves. Torna a carregar per veure’ls. Els teus canvis es conservaran fins aleshores.",
    "ca-ES-valencia":
      "Algú ha canviat els rols de feina d’esta persona mentre els editaves. Torna a carregar per a vore’ls. Els teus canvis es conservaran fins aleshores.",
  },
  "management_session.proof_required": {
    en: "Confirm it is you to continue. The action has not been carried out.",
    es: "Confirma que eres tú para continuar. La acción no se ha realizado.",
    "ca-ES": "Confirma la teva identitat per continuar. L’acció no s’ha dut a terme.",
    "ca-ES-valencia": "Confirma la teua identitat per a continuar. L’acció no s’ha dut a terme.",
  },
  "node.spare": {
    en: "This box is the spare. Open the main box's address for restaurant screens and data.",
    es: "Este es el servidor de reserva. Abre la dirección del servidor principal para acceder a las pantallas y los datos del local.",
  },
  "connection.cancelled": {
    en: "The request was stopped. Its result is unavailable.",
    es: "Se ha parado la solicitud. Su resultado no está disponible.",
    "ca-ES": "S’ha aturat la sol·licitud. El resultat no està disponible.",
    "ca-ES-valencia": "S’ha parat la sol·licitud. El resultat no està disponible.",
  },
  "fiscal.fingerprint_mismatch": {
    en: "A check failed and the new invoice record was not saved. This is a fault in Waitron.",
    es: "Una comprobación ha fallado y no se ha guardado el nuevo registro de facturación. Es un fallo de Waitron.",
  },
  "fiscal.chain_handed_over": {
    en: "This box is no longer the main box, so it cannot add new records for the tax agency. Open this page on the main box.",
    es: "Este servidor ya no es el servidor principal, así que no puede añadir registros nuevos para Hacienda. Abre esta página en el servidor principal.",
  },
  "tax_office.export_running": {
    en: "Invoices for a month are already being prepared on the box. Try again once that file is ready.",
    es: "Ya se están preparando las facturas de un mes en el servidor. Vuelve a intentarlo cuando ese archivo esté listo.",
  },
  "tax_office.space_low": {
    en: "The box's disk is nearly full: it has {free} free, and preparing this file needs {needed}. Keeping fewer backups on the box, under Backups, frees space; then try again.",
    es: "El disco del servidor está casi lleno: tiene {free} libres y preparar este archivo necesita {needed}. Guardar menos copias de seguridad en el servidor, en Copias de seguridad, libera espacio; después vuelve a intentarlo.",
  },
  "tax_office.space_ran_out": {
    en: "The box ran short of disk space while preparing this file, so it stopped and deleted it. The file had already reached {written}; free more space than that on the box, for example by keeping fewer backups under Backups, then try again.",
    es: "El servidor se quedó sin espacio en disco mientras preparaba este archivo, así que lo detuvo y lo borró. El archivo ya ocupaba {written}; libera más espacio que eso en el servidor, por ejemplo guardando menos copias de seguridad en Copias de seguridad, y vuelve a intentarlo.",
  },
  "tax_office.download_missing": {
    en: "This file is no longer on the box. Choose Download again to prepare it.",
    es: "Este archivo ya no está en el servidor. Elige Descargar para prepararlo de nuevo.",
    "ca-ES": "Aquest fitxer ja no és al servidor. Torna a triar «Descarrega» per preparar-lo.",
    "ca-ES-valencia":
      "Este fitxer ja no està en el servidor. Torna a triar «Descarrega» per a preparar-lo.",
  },
  "invoice_customer.not_found": {
    en: "No full invoice names that tax number.",
    es: "Ninguna factura completa lleva ese NIF.",
  },
  "vat_rate.area_unsupported": {
    en: `Waitron has no VAT rates for this venue's country and fiscal territory, which were fixed when the box was set up, so trying again will not help. This is a fault in Waitron; choose ${en["problem_report.title"]} at the top of the page to report it.`,
    es: `Waitron no tiene tipos de IVA para el país y el territorio fiscal de este local, que quedaron fijados al configurar el servidor, así que reintentarlo no servirá. Es un fallo de Waitron; elige ${es["problem_report.title"]} en la parte superior de la página para comunicarlo.`,
  },
  "venue.time_zone_invalid": {
    en: en["zone_repair.invalid_zone"],
    es: es["zone_repair.invalid_zone"],
  },
  "venue.time_zone_conversion_failed": {
    en: en["zone_repair.conversion_failed"],
    es: es["zone_repair.conversion_failed"],
  },
  "venue.time_zone_repair_not_needed": {
    en: en["zone_repair.not_needed"],
    es: es["zone_repair.not_needed"],
  },
  "attendance.state_changed": {
    en: "The attendance record changed. Read its latest history before responding.",
    es: "El registro de horas ha cambiado. Consulta el historial actual antes de responder.",
  },
  "correction.not_pending": {
    en: "This request has changed. Read its latest history before responding.",
    es: "Esta solicitud ha cambiado. Consulta el historial actual antes de responder.",
  },
  "correction.not_permitted": {
    en: "You cannot authorise this change. Ask another eligible manager.",
    es: "No puedes autorizar este cambio. Pide ayuda a otro responsable autorizado.",
  },
  "correction.invalid": {
    en: "These times cannot be applied to the current attendance record. Check the day and times.",
    es: "Estas horas no se pueden aplicar al registro actual. Revisa la jornada y las horas.",
  },
  "correction.target_not_found": {
    en: "This time entry could not be found. Read the day again.",
    es: "No se ha encontrado este fichaje. Vuelve a consultar la jornada.",
  },
  "attendance.not_pending": {
    en: "This question no longer needs an answer. Read the day again.",
    es: "Esta pregunta ya no necesita respuesta. Vuelve a consultar la jornada.",
  },

  "ticket.extra_not_movable": {
    en: "Extras cannot be moved separately",
    es: "Los extras no se pueden pasar por separado",
  },
  "cloud.owner_recovery_admin_required": {
    en: "Loading or deciding a recovery request requires a signed-in box administrator.",
    es: "Solo un administrador del servidor con sesión iniciada puede cargar o decidir una solicitud de recuperación.",
  },
  "cloud.owner_recovery_not_available": {
    en: "Owner recovery is not available in Cloud yet.",
    es: "La recuperación de propietarios aún no está disponible en Cloud.",
  },
  "cloud.unavailable": {
    en: "Waitron could not reach Cloud or verify its reply.",
    es: "Waitron no pudo conectar con Cloud o verificar su respuesta.",
  },
  "cloud.tunnel_unavailable": {
    en: "The staff tunnel could not be configured on this box.",
    es: "No se pudo configurar el túnel del personal en este servidor.",
  },
  "cloud.tunnel_conflict": {
    en: "This tunnel setup conflicts with a connection already saved in Cloud. Automatic attempts have stopped. Local trading continues.",
    es: "Esta configuración del túnel entra en conflicto con una conexión ya guardada en Cloud. Los intentos automáticos se han detenido. Las ventas locales siguen funcionando.",
  },
  "cloud.tunnel_plan_required": {
    en: "Remote access needs a Cloud plan that includes it.",
    es: "El acceso remoto requiere un plan de Cloud que lo incluya.",
  },
  "cloud.tunnel_refused": {
    en: "Waitron Cloud refused remote access for this box.",
    es: "Waitron Cloud rechazó el acceso remoto para este servidor.",
  },
  "cloud.request_unavailable": {
    en: "This request is unavailable.",
    es: "Esta solicitud no está disponible.",
  },
  "cloud.state_invalid": {
    en: "The saved Cloud connection cannot be read.",
    es: "No se puede leer la conexión Cloud guardada.",
    "ca-ES": "No s’ha pogut llegir la connexió desada a Waitron Cloud.",
    "ca-ES-valencia": "No s’ha pogut llegir la connexió guardada a Waitron Cloud.",
  },
  "cloud.binding_conflict": {
    en: "The connection details changed or the previous request is still active.",
    es: "Los datos de conexión han cambiado o la solicitud anterior sigue activa.",
  },
  "cloud.busy": {
    en: "A connection operation is in progress.",
    es: "Hay una operación de conexión en curso.",
  },
  "cloud.not_primary": {
    en: "This box is not the venue’s active main box.",
    es: "Este servidor no es el servidor principal activo del local.",
    "ca-ES": "Aquest servidor no és el servidor principal actiu del local.",
    "ca-ES-valencia": "Este servidor no és el servidor principal actiu del local.",
  },
  "cloud.not_configured": {
    en: "This box is not connected to Waitron Cloud",
    es: "Este servidor no está conectado a Waitron Cloud",
    "ca-ES": "Aquest servidor no està connectat a Waitron Cloud.",
    "ca-ES-valencia": "Este servidor no està connectat a Waitron Cloud.",
  },
  "cloud.request_invalid": {
    en: "The Cloud request was not valid.",
    es: "La solicitud a Cloud no era válida.",
  },
  "cloud.request_not_found": {
    en: "This box has no Cloud connection request waiting to finish.",
    es: "Este servidor no tiene ninguna solicitud de conexión con Cloud pendiente de terminar.",
  },
  "cloud.replacement_not_restored": {
    en: "This box has not finished restoring and reporting the approved Cloud snapshot.",
    es: "Este servidor no ha terminado de restaurar la instantánea aprobada de Cloud ni de informar de la restauración.",
  },
  "cloud.replacement_state_invalid": {
    en: "The saved Cloud reconnection request on this box cannot be read.",
    es: "No se puede leer la solicitud guardada de reconexión con Cloud de este servidor.",
  },
  "cloud.replacement_refused": {
    en: "Cloud refused the replacement request.",
    es: "Cloud rechazó la solicitud de sustitución.",
  },

  "business_day.clock_invalid": {
    en: "The venue’s business-day clock cannot be read.",
    es: "No se puede leer el reloj del día del local.",
    "ca-ES": "No s’ha pogut llegir el rellotge que marca l’inici de la jornada.",
  },
  "venue.business_day_invalid": {
    en: "The start time is not valid.",
    es: "La hora de inicio no es válida.",
    "ca-ES": "L’hora d’inici no és vàlida.",
  },
  "venue.business_day_changed": {
    en: "The business-day start has changed.",
    es: "El inicio del día de trabajo ha cambiado.",
    "ca-ES": "L’hora d’inici de la jornada ha canviat.",
  },
  "venue.business_day_locked": {
    en: "This change is locked.",
    es: "Este cambio está bloqueado.",
    "ca-ES": "L’inici de la jornada està bloquejat.",
  },
  "venue.business_day_hours_conflict": {
    en: "The opening hours do not fit the new business-day start.",
    es: "Los horarios de apertura no son compatibles con el nuevo inicio del día de trabajo.",
    "ca-ES": "Els horaris d’obertura no són compatibles amb el nou inici de jornada.",
  },
  "connection.failed": {
    en: "This browser could not connect to Waitron.",
    es: "Este navegador no pudo conectar con Waitron.",
    "ca-ES": "El navegador no s’ha pogut connectar a Waitron.",
  },
  "connection.timed_out": {
    en: "Waitron is taking too long to answer.",
    es: "Waitron está tardando demasiado en responder.",
    "ca-ES": "Waitron triga massa a respondre.",
    "ca-ES-valencia": "Waitron tarda massa a respondre.",
  },
  "category.not_found": {
    en: "This category no longer exists.",
    es: "Esta categoría ya no existe.",
    "ca-ES": "Aquesta categoria ja no existeix.",
    "ca-ES-valencia": "Esta categoria ja no existix.",
  },
  "category.invalid": {
    en: "Enter a name for the category.",
    es: "Introduce un nombre para la categoría.",
    "ca-ES": "Cal un nom per a la categoria.",
  },
  "category.parent_cycle": {
    en: "Choose a parent outside this category and its descendants.",
    es: "Elige una categoría superior fuera de esta categoría y sus descendientes.",
    "ca-ES":
      "La categoria superior no pot ser aquesta categoria ni una de les seves subcategories.",
    "ca-ES-valencia":
      "La categoria superior no pot ser esta categoria ni una de les seues subcategories.",
  },
  "category.name_taken": {
    en: "Another category in the same place already has this name.",
    es: "Otra categoría en el mismo lugar ya tiene este nombre.",
    "ca-ES": "Ja hi ha una altra categoria amb aquest nom al mateix lloc.",
    "ca-ES-valencia": "Ja hi ha una altra categoria amb este nom al mateix lloc.",
  },
  "category.contents_changed": {
    en: "What these categories hold has changed, so nothing was deleted.",
    es: "Lo que contienen estas categorías ha cambiado, así que no se ha eliminado nada.",
    "ca-ES": "El contingut de les categories ha canviat i no s’ha eliminat res.",
  },
  "menu_section.not_found": {
    en: "This section, or the item in it, no longer exists.",
    es: "Esta sección, o el elemento que contiene, ya no existe.",
    "ca-ES": "Aquesta secció o l’element que conté ja no existeix.",
    "ca-ES-valencia": "Esta secció o l’element que conté ja no existix.",
  },
  "menu_section.invalid": {
    en: "The section details or its position could not be saved.",
    es: "No se pudieron guardar los datos de la sección o su posición.",
    "ca-ES": "No s’han pogut desar les dades de la secció o la seva posició.",
    "ca-ES-valencia": "No s’han pogut guardar les dades de la secció o la seua posició.",
  },
  "menu_section.translation_required": {
    en: "Add the section's customer-facing name in the main language, or remove the customer-facing names.",
    es: "Añade el nombre de la sección para el cliente en el idioma principal, o quita los nombres para el cliente.",
    "ca-ES": "Falta el nom de la secció per als clients en l’idioma principal.",
  },
  "menu_section.member_cycle": {
    en: "A section cannot contain itself, directly or through another section.",
    es: "Una sección no puede contenerse a sí misma, ni directamente ni a través de otra sección.",
    "ca-ES":
      "Una secció no es pot contenir a si mateixa, ni directament ni a través d’una altra secció.",
  },
  "menu_section.member_duplicate": {
    en: "This list already contains that item.",
    es: "Esta lista ya contiene ese elemento.",
    "ca-ES": "Aquesta llista ja conté l’element.",
    "ca-ES-valencia": "Esta llista ja conté l’element.",
  },
  "menu_section.wrong_role": {
    en: "A menu's own list cannot be used this way.",
    es: "La lista propia de una carta no se puede usar de esta forma.",
    "ca-ES": "La llista pròpia d’una carta no es pot fer servir així.",
    "ca-ES-valencia": "La llista pròpia d’una carta no es pot usar així.",
  },
  "menu_section.membership_invalid": {
    en: "Some of the chosen items cannot be used.",
    es: "Algunos de los elementos elegidos no se pueden usar.",
    "ca-ES": "Alguns dels elements triats no es poden incloure.",
  },
  "menu.reset_required": {
    en: "This venue has a menu in an unsupported format.",
    es: "Este local tiene una carta en un formato no compatible.",
    "ca-ES": "Aquest local té una carta en un format incompatible.",
    "ca-ES-valencia": "Este local té una carta en un format incompatible.",
  },
  "menu.shortcut_unreachable": {
    en: "Only products and sections that are on this menu can be shortcuts on its Device Home Page.",
    es: "Solo los productos y secciones que están en esta carta pueden ser accesos directos en su pantalla inicial.",
    "ca-ES": "La pantalla inicial només admet dreceres a productes i seccions d’aquesta carta.",
    "ca-ES-valencia":
      "La pantalla inicial només admet dreceres a productes i seccions d’esta carta.",
  },
  "menu.clashes_unresolved": {
    en: "The menu cannot be published with conflicting prices.",
    es: "La carta no se puede publicar con precios en conflicto.",
    "ca-ES": "La carta no es pot publicar mentre hi hagi preus en conflicte.",
    "ca-ES-valencia": "La carta no es pot publicar mentres hi haja preus en conflicte.",
  },
  "menu.changed_since_preview": {
    en: "This menu changed after the preview was shown, so it was not published.",
    es: "Esta carta ha cambiado después de mostrar la vista previa, así que no se ha publicado.",
    "ca-ES": "La carta ha canviat després de la previsualització i no s’ha publicat.",
  },
  "menu_patch.base_changed": {
    en: "Another version went live while you were patching. Changes that still fit can be kept.",
    es: "Otra versión se ha publicado mientras corregías la carta. Las correcciones que todavía encajan se pueden conservar.",
  },
  "menu_patch.declarations_changed": {
    en: "Allergens, diets or scheduled versions changed while you were reviewing. Nothing was put live.",
    es: "Los alérgenos, las dietas o las versiones programadas han cambiado mientras revisabas. No se ha publicado nada.",
  },
  "menu_patch.unchanged": {
    en: "These values are already live. Nothing was saved.",
    es: "Estos valores ya están publicados. No se ha guardado nada.",
  },
  "menu_patch.not_published": {
    en: "This menu has never been published, so there is nothing live to patch.",
    es: "Esta carta no se ha publicado nunca, así que no hay nada publicado que corregir.",
  },
  "menu_patch.invalid": {
    en: "Check this value.",
    es: "Revisa este valor.",
  },
  "menu_publication.overtakes_queued": {
    en: "A version that is already scheduled would go live in the wrong order.",
    es: "Una versión ya programada se publicaría en el orden equivocado.",
  },
  "menu_publication.not_found": {
    en: "That scheduled version no longer exists.",
    es: "Esa versión programada ya no existe.",
  },
  "menu_publication.not_queued": {
    en: "That version is no longer scheduled: it has already gone live or been cancelled.",
    es: "Esa versión ya no está programada: ya se ha publicado o se ha cancelado.",
  },
  "menu_publication.time_past": {
    en: "Choose a time later than now.",
    es: "Elige una hora posterior a la actual.",
  },
  "menu_publication.unchanged": {
    en: "Nothing to schedule: this menu is the same as the version it would follow.",
    es: "No hay nada que programar: esta carta es igual que la versión a la que seguiría.",
  },
  "menu_publication.time_skipped": {
    en: "The venue's clock never shows that time, because the clocks go forward past it.",
    es: "El reloj del local nunca marca esa hora, porque se adelanta al cambiar la hora.",
  },
  "menu_publication.time_repeated": {
    en: "The venue's clock shows that time twice, because the clocks go back.",
    es: "El reloj del local marca esa hora dos veces, porque se atrasa al cambiar la hora.",
  },
  "time_zone.unreadable": {
    en: "The venue's time zone or day cutover cannot be read.",
    es: "No se puede leer la zona horaria o el corte del día del local.",
  },
  "sale_classification.invalid": {
    en: "Today's categories could not be read: a product's category setup is inconsistent. The report at time of sale still works.",
    es: "No se pudieron leer las categorías actuales: la configuración de categorías de un producto no es coherente. El informe en el momento de la venta sigue funcionando.",
  },

  "printer.probe_busy": {
    en: "Several addresses are being checked.",
    es: "Se están comprobando varias direcciones.",
    "ca-ES": "Ja s’estan comprovant diverses adreces.",
  },
  "printer.bluetooth_command_busy": {
    en: "A Bluetooth request is already running.",
    es: "Ya hay una solicitud Bluetooth en curso.",
    "ca-ES": "Ja hi ha una sol·licitud Bluetooth en curs.",
  },
  "printer.bluetooth_not_discovered": {
    en: "This print agent has not found that Bluetooth device recently.",
    es: "Este agente de impresión no ha encontrado ese dispositivo Bluetooth recientemente.",
    "ca-ES": "L’agent d’impressió no ha trobat aquest dispositiu Bluetooth fa poc.",
    "ca-ES-valencia": "L’agent d’impressió no ha trobat este dispositiu Bluetooth fa poc.",
  },
  "printer.not_visible": {
    en: "No print agent currently sees this printer.",
    es: "Ningún agente de impresión ve esta impresora ahora.",
    "ca-ES": "Ara mateix cap agent d’impressió detecta aquesta impressora.",
    "ca-ES-valencia": "Ara mateix cap agent d’impressió detecta esta impressora.",
  },
  "print_job.could_not_connect": {
    en: "Couldn't reach the printer",
    es: "No se pudo conectar con la impresora",
    "ca-ES": "No s’ha pogut connectar amb la impressora",
  },
  "print_job.connection_refused": {
    en: "The printer refused the connection",
    es: "La impresora rechazó la conexión",
    "ca-ES": "La impressora ha rebutjat la connexió",
  },
  "print_job.stopped_answering": {
    en: "The printer stopped answering",
    es: "La impresora dejó de responder",
    "ca-ES": "La impressora ha deixat de respondre",
  },
  "print_job.delivery_failed": {
    en: "Printing failed",
    es: "No se ha podido imprimir",
    "ca-ES": "No s’ha pogut imprimir",
  },
  "print_job.drawer_expired": {
    en: "The drawer command expired before it was sent.",
    es: "La orden del cajón caducó antes de enviarse.",
    "ca-ES": "L’ordre d’obrir el calaix ha caducat abans d’enviar-se.",
  },
  "print_job.drawer_outcome_unknown": {
    en: "No result was reported. The drawer may have opened. This command will not be retried.",
    es: "No se recibió el resultado. El cajón puede haberse abierto. Esta orden no se volverá a intentar.",
    "ca-ES":
      "No s’ha rebut cap resultat. Pot ser que el calaix s’hagi obert. L’ordre no es repetirà.",
    "ca-ES-valencia":
      "No s’ha rebut cap resultat. Pot ser que el calaix s’haja obert. L’ordre no es repetirà.",
  },
  "printer.deleted": {
    en: "The printer was deleted, so this job will not be retried.",
    es: "La impresora se eliminó, así que este trabajo no se volverá a intentar.",
    "ca-ES": "S’ha eliminat la impressora. El treball d’impressió no es tornarà a enviar.",
  },
  "print_job.moved": {
    en: "Reprinted on another printer, so this job will not be retried.",
    es: "Se reimprimió en otra impresora, así que este trabajo no se volverá a intentar.",
    "ca-ES": "S’ha tornat a imprimir en una altra impressora. El treball no es tornarà a enviar.",
  },
  "receipt.out_of_date": {
    en: "A later payment could not be added to this receipt, so it was not printed. Reprint it to list every payment.",
    es: "No se pudo añadir un pago posterior a este recibo, así que no se imprimió. Reimprímelo para que muestre todos los pagos.",
    "ca-ES": "No s’ha pogut afegir un pagament posterior al rebut i el rebut no s’ha imprès.",
    "ca-ES-valencia":
      "No s’ha pogut afegir un pagament posterior al rebut i el rebut no s’ha imprés.",
  },
  "content.language_invalid": {
    en: "Choose a recognised language.",
    es: "Elige un idioma reconocido.",
    "ca-ES": "No es reconeix l’idioma indicat.",
  },
  "content.languages_invalid": {
    en: "Choose a main language from your languages and remove any duplicates.",
    es: "Elige un idioma principal entre tus idiomas y elimina los duplicados.",
    "ca-ES": "La selecció d’idiomes no és vàlida.",
  },
  "content.suggestion_job_running": {
    en: "Translate all is already running.",
    es: "Traducir todo ya está en marcha.",
    "ca-ES": "«Tradueix-ho tot» ja està en marxa.",
    "ca-ES-valencia": "«Traduïx-ho tot» ja està en marxa.",
  },
  "content.suggestion_consent_required": {
    en: "Your Waitron Cloud account must first agree to menu names going to its translation providers.",
    es: "Tu cuenta de Waitron Cloud debe aceptar primero que los nombres de la carta se envíen a sus proveedores de traducción.",
    "ca-ES":
      "El compte de Waitron Cloud encara no ha autoritzat l’enviament dels noms de la carta als seus proveïdors de traducció.",
  },
  "content.suggestion_languages_limit": {
    en: "Translate all supports up to 20 languages.",
    es: "Traducir todo admite hasta 20 idiomas.",
    "ca-ES": "«Tradueix-ho tot» admet com a màxim 20 idiomes.",
    "ca-ES-valencia": "«Traduïx-ho tot» admet com a màxim 20 idiomes.",
  },
  "content.suggestion_limit_reached": {
    en: "This month's translation limit is reached.",
    es: "Se ha alcanzado el límite de traducción de este mes.",
    "ca-ES": "S’ha arribat al límit de traduccions d’aquest mes.",
    "ca-ES-valencia": "S’ha arribat al límit de traduccions d’este mes.",
  },
  "content.suggestion_service_unavailable": {
    en: "The translation service failed.",
    es: "El servicio de traducción ha fallado.",
    "ca-ES": "El servei de traducció ha fallat.",
  },
  "content.suggestion_expired": {
    en: "The results were deleted before Waitron collected them. Press Translate all again.",
    es: "Los resultados se borraron antes de que Waitron los recogiera. Pulsa Traducir todo de nuevo.",
    "ca-ES": "Els resultats es van esborrar abans que Waitron els recollís.",
    "ca-ES-valencia": "Els resultats es van esborrar abans que Waitron els arreplegara.",
  },
  "content.suggestion_not_found": {
    en: "That suggestion is no longer there.",
    es: "Esa sugerencia ya no existe.",
    "ca-ES": "El suggeriment ja no està disponible.",
  },
  "content.translation_stale": {
    en: "These names or their language settings changed. Review the latest values before saving again.",
    es: "Estos nombres o su configuración de idiomas han cambiado. Revisa los valores actuales antes de volver a guardar.",
    "ca-ES": "Aquests noms o els ajustos dels idiomes han canviat.",
    "ca-ES-valencia": "Estos noms o els ajustos dels idiomes han canviat.",
  },
  "content.translation_unavailable": {
    en: "An edited item is no longer available here. Review the latest items before saving again.",
    es: "Un elemento editado ya no está disponible aquí. Revisa los elementos actuales antes de volver a guardar.",
    "ca-ES": "Un dels elements editats ja no està disponible aquí.",
    "ca-ES-valencia": "Un dels elements editats ja no està disponible ací.",
  },
  "content.translation_batch_invalid": {
    en: "Check the edited names and save up to 100 items at a time. Each name can use up to 4 KiB and the whole request up to 256 KiB.",
    es: "Revisa los nombres editados y guarda hasta 100 elementos cada vez. Cada nombre puede ocupar hasta 4 KiB y la solicitud completa hasta 256 KiB.",
    "ca-ES": "El conjunt de canvis té un format o una mida no vàlids.",
  },
  "content.translation_refused": {
    en: "The translation could not be saved.",
    es: "No se pudo guardar la traducción.",
    "ca-ES": "No s’ha pogut desar la traducció.",
    "ca-ES-valencia": "No s’ha pogut guardar la traducció.",
  },
  "content.translation_invalid": {
    en: "Enter text for each translation.",
    es: "Introduce texto para cada traducción.",
    "ca-ES": "Hi ha una traducció no vàlida.",
  },
  "content.translation_required": {
    en: "Enter the required text in the main language.",
    es: "Introduce el texto obligatorio en el idioma principal.",
    "ca-ES": "Falta el text en l’idioma principal.",
  },
  "content.language_required": {
    en: "Waitron keeps this language enabled for venues in this region, so it cannot be removed.",
    es: "Waitron mantiene este idioma activado en los locales de esta región, así que no se puede quitar.",
    "ca-ES":
      "No es pot treure aquest idioma perquè Waitron el manté disponible als locals d’aquesta regió.",
    "ca-ES-valencia":
      "No es pot traure este idioma perquè Waitron el manté disponible als locals d’esta regió.",
  },
  "unit.invalid": {
    en: "Enter the unit's staff name and abbreviation.",
    es: "Introduce el nombre y la abreviatura de la unidad para el personal.",
  },
  "unit.precision_invalid": {
    en: "Choose between 0 and 3 decimal places.",
    es: "Elige entre 0 y 3 decimales.",
  },
  "unit.not_found": {
    en: "That unit could not be found.",
    es: "No se ha encontrado esa unidad.",
    "ca-ES": "No s’ha trobat aquesta unitat.",
    "ca-ES-valencia": "No s’ha trobat esta unitat.",
  },
  "unit.target_not_found": {
    en: "The unit you chose no longer exists.",
    es: "La unidad que elegiste ya no existe.",
  },
  "unit.name_taken": {
    en: "Another unit already uses that name.",
    es: "Ya hay otra unidad con ese nombre.",
  },
  "unit.in_use": {
    en: "That unit can't be deleted because products are still using it.",
    es: "Esa unidad no se puede eliminar porque todavía la usan algunos productos.",
  },
  "unit.translation_required": {
    en: "Enter the unit's name and abbreviation in the main language.",
    es: "Introduce el nombre y la abreviatura de la unidad en el idioma principal.",
  },
  "management_session.required": {
    en: "Please log in to continue",
    es: "Inicia sesión para continuar",
    "ca-ES": "Inicia la sessió per continuar",
    "ca-ES-valencia": "Inicia la sessió per a continuar",
  },
  "management_session.expired": {
    en: "Your session has expired.",
    es: "Tu sesión ha caducado.",
    "ca-ES": "La sessió ha caducat.",
  },
  "node.reset": {
    en: "This box was reset.",
    es: "Este servidor se ha restablecido.",
    "ca-ES": "S’ha restablert aquest servidor.",
    "ca-ES-valencia": "S’ha restablit este servidor.",
  },
  "password.invalid": {
    en: "Incorrect password",
    es: "Contraseña incorrecta",
    "ca-ES": "La contrasenya no és correcta.",
  },
  "password.throttled": {
    en: "Too many incorrect attempts. More attempts are temporarily blocked.",
    es: "Demasiados intentos incorrectos. Los nuevos intentos están bloqueados temporalmente.",
    "ca-ES":
      "Hi ha hagut massa intents incorrectes. Els nous intents estan bloquejats temporalment.",
  },
  "password.reset_complete": {
    en: "Your password has been changed. Log in with it to continue.",
    es: "Tu contraseña se ha cambiado. Inicia sesión con ella para continuar.",
    "ca-ES": "S’ha canviat la contrasenya. Inicia la sessió amb la nova contrasenya per continuar.",
    "ca-ES-valencia":
      "S’ha canviat la contrasenya. Inicia la sessió amb la nova contrasenya per a continuar.",
  },
  "profile.invalid": {
    en: "A required name is missing.",
    es: "Falta un nombre o apellido obligatorio.",
  },
  "totp.invalid": {
    en: "Incorrect code",
    es: "Código incorrecto",
    "ca-ES": "El codi no és correcte.",
  },
  "totp.required": {
    en: "Enter your authenticator or recovery code",
    es: "Introduce el código del autenticador o un código de recuperación",
    "ca-ES": "Introdueix el codi de l’autenticador o un codi de recuperació",
    "ca-ES-valencia": "Introduïx el codi de l’autenticador o un codi de recuperació",
  },
  "passkey.not_registered": {
    en: "This passkey is no longer registered with Waitron",
    es: "Esta passkey ya no está registrada en Waitron",
    "ca-ES": "Aquesta clau d’accés ja no està registrada a Waitron",
    "ca-ES-valencia": "Esta clau d’accés ja no està registrada en Waitron",
  },
  "passkey.verification_failed": {
    en: "Could not verify the passkey.",
    es: "No se pudo verificar la passkey.",
    "ca-ES": "No s’ha pogut verificar la clau d’accés.",
  },
  "passkey.wrong_address": {
    en: "Passkeys for the box at {address} cannot be used at this address.",
    es: "Las passkeys del servidor en {address} no se pueden usar en esta dirección.",
    "ca-ES": "Les claus d’accés del servidor a {address} no es poden fer servir en aquesta adreça.",
    "ca-ES-valencia":
      "Les claus d’accés del servidor en {address} no es poden usar en esta adreça.",
  },
  "passkey.challenge_expired": {
    en: "The passkey request expired.",
    es: "La solicitud de passkey ha caducado.",
    "ca-ES": "La sol·licitud de clau d’accés ha caducat.",
  },
  "passkey.registered": {
    en: "Passkey added",
    es: "Passkey añadida",
    "ca-ES": "S’ha afegit la clau d’accés",
  },
  "passkey.already_registered": {
    en: "This device already holds a passkey for your account.",
    es: "Este dispositivo ya tiene una passkey para tu cuenta.",
    "ca-ES": "Aquest dispositiu ja té una clau d’accés per al teu compte.",
    "ca-ES-valencia": "Este dispositiu ja té una clau d’accés per al teu compte.",
  },
  "google.invalid": {
    en: "Google could not complete the login.",
    es: "Google no pudo completar el inicio de sesión.",
    "ca-ES": "Google no ha pogut completar l’inici de sessió.",
  },
  "google.already_linked": {
    en: "That Google account is already linked to another user.",
    es: "Esa cuenta de Google ya está vinculada a otro usuario.",
    "ca-ES": "Aquest compte de Google ja està vinculat a un altre usuari.",
    "ca-ES-valencia": "Este compte de Google ja està vinculat a un altre usuari.",
  },
  "google.second_factor_required": {
    en: "This account also requires an authenticator code.",
    es: "Esta cuenta también requiere un código de autenticación.",
    "ca-ES": "Aquest compte també necessita un codi de l’autenticador.",
    "ca-ES-valencia": "Este compte també necessita un codi de l’autenticador.",
  },
  "person.self_deactivation": {
    en: "You cannot disable the account you are signed in with.",
    es: "No puedes deshabilitar la cuenta con la que has iniciado sesión.",
    "ca-ES": "No pots desactivar el compte amb què has iniciat la sessió.",
    "ca-ES-valencia": "No pots desactivar el compte amb què has iniciat la sessió.",
  },
  "person.suspended": {
    en: "The account you were signed in with is disabled.",
    es: "La cuenta con la que habías iniciado sesión está deshabilitada.",
    "ca-ES": "El compte amb què havies iniciat la sessió està desactivat.",
    "ca-ES-valencia": "El compte amb què havies iniciat la sessió està desactivat.",
  },
  "person.not_found": {
    en: "That person could not be found",
    es: "No se ha encontrado a esa persona",
    "ca-ES": "No s’ha trobat aquesta persona",
    "ca-ES-valencia": "No s’ha trobat esta persona",
  },
  "menu.deleted": {
    en: "This menu was deleted.",
    es: "Se ha eliminado esta carta o este menú.",
    "ca-ES": "S’ha eliminat aquesta carta o aquest menú tancat.",
    "ca-ES-valencia": "S’ha eliminat esta carta o este menú tancat.",
  },
  "menu.delete_default": {
    en: "The venue default menu changed or its replacement is no longer available.",
    es: "La carta predeterminada del local cambió o su sustituta ya no está disponible.",
    "ca-ES":
      "La carta per defecte del local ha canviat o la seva substituta ja no està disponible.",
    "ca-ES-valencia":
      "La carta per defecte del local ha canviat o la seua substituta ja no està disponible.",
  },
  "menu_period.delete_replacement": {
    en: "The period or the available menus changed.",
    es: "El periodo o las cartas disponibles han cambiado.",
    "ca-ES": "El període o les cartes disponibles han canviat.",
  },
  "menu.not_found": {
    en: "That menu could not be found",
    es: "No se ha encontrado esa carta",
    "ca-ES": "No s’ha trobat aquesta carta",
    "ca-ES-valencia": "No s’ha trobat esta carta",
  },
  "menu_item.not_found": {
    en: "This item is no longer on the menu.",
    es: "Este artículo ya no está en la carta.",
    "ca-ES": "Aquest element ja no és a la carta.",
    "ca-ES-valencia": "Este element ja no està en la carta.",
  },
  "menu_item.has_variants": {
    en: "A product with variants is priced on its variants.",
    es: "Un producto con variantes se cobra por sus variantes.",
    "ca-ES": "Un producte amb variants es cobra al preu de la variant.",
  },
  "set_menu.not_found": {
    en: "That set menu could not be found.",
    es: "No se ha encontrado ese menú.",
  },
  "set_menu.invalid": {
    en: "The set-menu details were not accepted.",
    es: "No se han aceptado los datos del menú.",
  },
  "set_menu.dishes_only": {
    en: "A set menu lists dishes only.",
    es: "Un menú solo admite platos.",
  },
  "set_menu.not_publishable": {
    en: "The menu could not be published because a set menu has problems.",
    es: "No se pudo publicar la carta porque hay problemas en un menú.",
  },
  "set_menu.wrong_place": {
    en: "A set menu can only be sold as part of a menu.",
    es: "Un menú solo se puede vender como parte de una carta.",
  },
  "node.operation_page_required": {
    en: "This operation needs an encrypted connection from this box's own page. Open the box's HTTPS address, then try again.",
    es: "Esta operación necesita una conexión cifrada desde la página del propio servidor. Abre la dirección HTTPS del servidor y vuelve a intentarlo.",
    "ca-ES":
      "Aquesta operació necessita una connexió xifrada des de la pàgina del mateix servidor. Obre l’adreça HTTPS del servidor i torna-ho a provar.",
    "ca-ES-valencia":
      "Esta operació necessita una connexió xifrada des de la pàgina del mateix servidor. Obri l’adreça HTTPS del servidor i torna-ho a provar.",
  },
  "authorization.not_permitted": {
    en: "You don't have permission to do that",
    es: "No tienes permiso para hacer eso",
    "ca-ES": "No tens permís per fer-ho",
    "ca-ES-valencia": "No tens permís per a fer-ho",
  },
  "authorization.inspection_only": {
    en: "This sign-in can only see Invoices for the tax office.",
    es: "Esta sesión solo puede ver Facturas para Hacienda.",
    "ca-ES": "Amb aquesta sessió només pots veure Factures per a Hisenda.",
    "ca-ES-valencia": "Amb esta sessió només pots veure Factures per a Hisenda.",
  },
  "pin.too_short": {
    en: "The PIN is too short",
    es: "El PIN es demasiado corto",
    "ca-ES": "El PIN és massa curt",
  },
  "pin.invalid": {
    en: "Incorrect PIN",
    es: "PIN incorrecto",
  },
  "pin.throttled": {
    en: "Too many incorrect PINs. More attempts are temporarily blocked.",
    es: "Demasiados PIN incorrectos. Los nuevos intentos están bloqueados temporalmente.",
  },
  "person.email_invalid": {
    en: "That email address isn't valid",
    es: "Esa dirección de correo no es válida",
    "ca-ES": "L’adreça electrònica no és vàlida",
  },
  "person.email_taken": {
    en: "That email is already in use",
    es: "Ese correo ya está en uso",
    "ca-ES": "Aquesta adreça electrònica ja es fa servir",
    "ca-ES-valencia": "Esta adreça electrònica ja s’usa",
  },
  "person.email_missing": {
    en: "This user has no email address, so no invitation can be sent and nothing was changed. Choose Cancel, add their email address, and their first and last names if missing, with Edit…, then try again.",
    es: "Este usuario no tiene correo electrónico, así que no se le puede enviar una invitación y no se ha cambiado nada. Elige Cancelar, añade su correo, y su nombre y apellidos si faltan, con Editar… y vuelve a intentarlo.",
    "ca-ES":
      "Aquest usuari no té adreça electrònica. No s’ha enviat cap invitació ni s’ha canviat res. Tria Cancel·la. Amb Edita…, afegeix-hi el correu i, si hi falten, el nom i els cognoms. Després prova-ho de nou.",
    "ca-ES-valencia":
      "Este usuari no té adreça electrònica. No s’ha enviat cap invitació ni s’ha canviat res. Tria Cancel·la. Amb Edita…, afig el correu i, si falten, el nom i els cognoms. Després prova-ho de nou.",
  },
  "person.telephone_invalid": {
    en: "Enter a valid telephone number or leave it blank. Start foreign numbers with + and the country code.",
    es: "Introduce un teléfono válido o déjalo en blanco. Empieza los números extranjeros con + y el prefijo del país.",
    "ca-ES":
      "Introdueix un telèfon vàlid o deixa el camp en blanc. Per als números estrangers, comença amb + i el prefix del país.",
    "ca-ES-valencia":
      "Introduïx un telèfon vàlid o deixa el camp en blanc. Per als números estrangers, comença amb + i el prefix del país.",
  },
  "person.display_name_taken": {
    en: "That display name is already in use. Add a surname or nickname.",
    es: "Ese nombre visible ya está en uso. Añade un apellido o apodo.",
    "ca-ES": "Aquest nom visible ja es fa servir. Afegeix-hi un cognom o un sobrenom.",
    "ca-ES-valencia": "Este nom visible ja s’usa. Afig un cognom o un malnom.",
  },
  "role.name_required": {
    en: "Enter a name for this access role.",
    es: "Introduce un nombre para este rol de acceso.",
    "ca-ES": "Introdueix un nom per a aquest rol d’accés.",
    "ca-ES-valencia": "Introduïx un nom per a este rol d’accés.",
  },
  "role.name_taken": {
    en: "That access role name is already in use. Choose another name.",
    es: "Ese nombre de rol de acceso ya está en uso. Elige otro nombre.",
    "ca-ES": "Aquest nom de rol d’accés ja es fa servir. Tria’n un altre.",
    "ca-ES-valencia": "Este nom de rol d’accés ja s’usa. Tria’n un altre.",
  },
  "role.permission_unknown": {
    en: "This permission is no longer available. Reload to see the current permissions.",
    es: "Este permiso ya no está disponible. Recarga para ver los permisos actuales.",
    "ca-ES":
      "Aquest permís ja no està disponible. Torna a carregar per veure els permisos actuals.",
    "ca-ES-valencia":
      "Este permís ja no està disponible. Torna a carregar per a veure els permisos actuals.",
  },
  "role.changed": {
    en: "Someone changed this access role while you were editing. Reload to see the current role.",
    es: "Alguien cambió este rol de acceso mientras editabas. Recarga para ver el rol actual.",
    "ca-ES":
      "Algú ha canviat aquest rol d’accés mentre l’editaves. Torna a carregar per veure el rol actual.",
    "ca-ES-valencia":
      "Algú ha canviat este rol d’accés mentre l’editaves. Torna a carregar per a vore el rol actual.",
  },
  "role.built_in": {
    en: "Built-in role names cannot change and built-in roles cannot be deleted. Admin's permissions are fixed.",
    es: "Los roles integrados no se pueden renombrar ni eliminar. Los permisos de Admin son fijos.",
    "ca-ES":
      "Els rols integrats no es poden reanomenar ni eliminar. Els permisos del rol Administrador són fixos.",
  },
  "role.not_found": {
    en: "This access role is no longer available. Reload to choose from the current roles.",
    es: "Este rol de acceso ya no está disponible. Recarga para elegir entre los roles actuales.",
    "ca-ES":
      "Aquest rol d’accés ja no està disponible. Torna a carregar per triar entre els rols actuals.",
    "ca-ES-valencia":
      "Este rol d’accés ja no està disponible. Torna a carregar per a triar entre els rols actuals.",
  },
  "role.not_permitted": {
    en: "You can only create, change, give or take away a role if you hold all of its permissions.",
    es: "Solo puedes crear, cambiar, dar o quitar un rol si tienes todos sus permisos.",
    "ca-ES": "Només pots crear, canviar, assignar o retirar un rol si tens tots els seus permisos.",
  },
  "person.roles_changed": {
    en: "Someone changed this person's access roles while you were editing. Reload to see them; your changes are kept until you do.",
    es: "Alguien cambió los roles de acceso de esta persona mientras editabas. Recarga para verlos; tus cambios se conservan hasta entonces.",
    "ca-ES":
      "Algú ha canviat els rols d’accés d’aquesta persona mentre els editaves. Torna a carregar per veure’ls. Els teus canvis es conservaran fins aleshores.",
    "ca-ES-valencia":
      "Algú ha canviat els rols d’accés d’esta persona mentre els editaves. Torna a carregar per a vore’ls. Els teus canvis es conservaran fins aleshores.",
  },
  "person.holds_more": {
    en: "This person can do things you can't, so only someone who can do everything they can may change their sign-in.",
    es: "Esta persona puede hacer cosas que tú no, así que solo alguien que pueda hacer todo lo que ella hace puede cambiar su acceso.",
    "ca-ES":
      "Aquesta persona té permisos que tu no tens. Només algú amb tots els seus permisos pot canviar-li l’accés.",
    "ca-ES-valencia":
      "Esta persona té permisos que tu no tens. Només algú amb tots els seus permisos pot canviar-li l’accés.",
  },
  "person.last_admin": {
    en: "Keep at least one active Admin who can sign in to the dashboard.",
    es: "Mantén al menos un administrador activo que pueda entrar al panel.",
    "ca-ES": "Mantén com a mínim un administrador actiu que pugui iniciar la sessió al tauler.",
    "ca-ES-valencia":
      "Mantín com a mínim un administrador actiu que puga iniciar la sessió al tauler.",
  },
  "person.transition_invalid": {
    en: "Use the account action provided for that status change.",
    es: "Usa la acción de cuenta indicada para ese cambio de estado.",
    "ca-ES": "Fes servir l’acció del compte que correspon a aquest canvi d’estat.",
    "ca-ES-valencia": "Usa l’acció del compte que correspon a este canvi d’estat.",
  },
  "password.too_short": {
    en: "The password is too short",
    es: "La contraseña es demasiado corta",
    "ca-ES": "La contrasenya és massa curta",
  },
  "locale.unsupported": {
    en: "That language isn't available. Choose another.",
    es: "Ese idioma no está disponible. Elige otro.",
    "ca-ES": "Aquest idioma no està disponible. Tria’n un altre.",
    "ca-ES-valencia": "Este idioma no està disponible. Tria’n un altre.",
  },
  "account_action.invalid": {
    en: "This link is invalid or has expired.",
    es: "Este enlace no es válido o ha caducado.",
    "ca-ES": "L’enllaç no és vàlid o ha caducat.",
  },
  "account_action.rate_limited": {
    en: "Too many attempts. More attempts are temporarily blocked.",
    es: "Demasiados intentos. Los nuevos intentos están bloqueados temporalmente.",
    "ca-ES": "Hi ha hagut massa intents. Els nous intents estan bloquejats temporalment.",
  },
  "email.test_host_not_found": {
    en: "No mail server has this name. Check the spelling.",
    es: "No hay ningún servidor de correo con este nombre. Revisa cómo está escrito.",
  },
  "email.test_connection_refused": {
    en: "Check the port: nothing at this mail server accepts connections on it.",
    es: "Revisa el puerto: el servidor de correo no acepta conexiones en él.",
  },
  "email.test_starttls_refused": {
    en: "This mail server would not start encryption on this port. Try TLS on port 465 or STARTTLS on port 587, or try again later.",
    es: "El servidor de correo no ha iniciado el cifrado en este puerto. Prueba TLS en el puerto 465 o STARTTLS en el puerto 587, o inténtalo más tarde.",
  },
  "email.test_tls_refused": {
    en: "This port does not start with TLS. Try STARTTLS on this port.",
    es: "Este puerto no inicia la conexión con TLS. Prueba STARTTLS en este puerto.",
  },
  "email.test_certificate_untrusted": {
    en: "This mail server's certificate is not trusted, so Waitron will not send it your password.",
    es: "El certificado de este servidor de correo no es de confianza, por lo que Waitron no le enviará tu contraseña.",
  },
  "email.test_login_refused": {
    en: "The mail server refused this user and password. Check both, then send the test again.",
    es: "El servidor de correo ha rechazado este usuario y contraseña. Revisa ambos y vuelve a enviar la prueba.",
  },
  "email.test_login_required": {
    en: "This mail server needs a user and password. Turn on Use authentication.",
    es: "Este servidor de correo necesita un usuario y una contraseña. Activa Usar autenticación.",
  },
  "email.test_timeout": {
    en: "The mail server did not answer in time. Check the port and the encryption.",
    es: "El servidor de correo no ha respondido a tiempo. Revisa el puerto y el cifrado.",
  },
  "email.test_refused": {
    en: "The mail server refused the test message. Check the settings and try again.",
    es: "El servidor de correo ha rechazado la prueba. Revisa la configuración y vuelve a intentarlo.",
  },
  "mail.relay_refused": {
    en: "Waitron Cloud could not accept this email. Check that Cloud email is enabled, then request a new email.",
    es: "Waitron Cloud no ha podido aceptar este correo. Comprueba que el correo de Cloud esté activado y solicita un correo nuevo.",
  },
  "mail.relay_unknown": {
    en: "Waitron Cloud could not confirm whether this email was sent. It may still arrive. Request a new email if you need another link or code.",
    es: "Waitron Cloud no ha podido confirmar si se ha enviado este correo. Aún puede llegar. Solicita un correo nuevo si necesitas otro enlace o código.",
  },
  "email.settings_invalid": {
    en: "Check the mail server settings, then try again.",
    es: "Revisa la configuración de correo y vuelve a intentarlo.",
  },
  "email.test_recipient_missing": {
    en: "Your own account has no email address to send the test to. Add one to your account, then send the test again.",
    es: "Tu cuenta no tiene una dirección de correo a la que enviar la prueba. Añade una a tu cuenta y vuelve a enviar la prueba.",
  },
  "email.settings_not_allowed": {
    en: "You cannot change mail settings in Demo or Prepare mode.",
    es: "No puedes cambiar el correo en modo Demo o Preparación.",
  },
  "email.test_inbox_unavailable": {
    en: "The email inbox is unavailable because account email is not using local capture",
    es: "La bandeja de correo no está disponible porque el correo de cuentas no usa la captura local",
  },
  "email.message_not_found": {
    en: "That email is no longer in the test inbox",
    es: "Ese correo ya no está en el buzón de prueba",
  },
  "email.retry_address_mismatch": {
    en: "Type the same address shown on this delivery failure.",
    es: "Escribe la misma dirección que aparece en este fallo de entrega.",
  },
  "email.retry_unavailable": {
    en: "The box could not retry this email. Nothing was sent. Reload this page to check whether this email is still available to retry.",
    es: "El servidor no ha podido reintentar este envío y no ha enviado nada. Vuelve a cargar esta página para ver si aún puedes reintentar el envío.",
  },
  "management.request_invalid": {
    en: "Check the form and try again",
    es: "Revisa el formulario e inténtalo de nuevo",
    "ca-ES": "Revisa el formulari i torna-ho a provar.",
  },

  "device_profile.not_found": {
    en: "That device profile no longer exists",
    es: "Ese perfil de dispositivo ya no existe",
    "ca-ES": "Aquest perfil de dispositiu ja no existeix",
    "ca-ES-valencia": "Este perfil de dispositiu ja no existix",
  },
  "device_profile.name_taken": {
    en: "A device profile with that name already exists",
    es: "Ya existe un perfil de dispositivo con ese nombre",
    "ca-ES": "Ja hi ha un perfil de dispositiu amb aquest nom",
    "ca-ES-valencia": "Ja hi ha un perfil de dispositiu amb este nom",
  },
  "device_profile.in_use": {
    en: "This profile is still assigned to a device.",
    es: "Este perfil todavía está asignado a un dispositivo.",
    "ca-ES": "Aquest perfil encara està assignat a un dispositiu.",
    "ca-ES-valencia": "Este perfil encara està assignat a un dispositiu.",
  },
  "device_profile.invalid": {
    en: "The device profile isn't valid",
    es: "El perfil de dispositivo no es válido",
    "ca-ES": "El perfil de dispositiu no és vàlid",
  },
  // Client-side pseudo-codes live here, not in `t()`, so one editor banner resolves them and the
  // server's codes through the same `codeMessage` call.

  "receipt.invalid": {
    en: "The receipt settings aren't valid",
    es: "Los ajustes del recibo no son válidos",
  },
  "receipt.language_fixed": {
    en: "This venue's region fixes the receipt language, so another one cannot be chosen.",
    es: "La región del local fija el idioma del recibo, así que no se puede elegir otro.",
    "ca-ES": "La llengua triada no és la que el territori fixa per als tiquets.",
  },
  "receipt.language_orders_open": {
    en: "Some orders at this venue are still in progress in the current receipt language, so it cannot be changed yet.",
    es: "Algunos pedidos de este local siguen en curso en el idioma actual del tique, así que todavía no se puede cambiar.",
    "ca-ES": "No es pot canviar la llengua dels tiquets mentre hi ha comandes obertes.",
  },
  "department.name_taken": {
    en: "A department with that name already exists",
    es: "Ya existe un departamento con ese nombre",
  },
  "zone.name_taken": {
    en: "A zone with that name already exists",
    es: "Ya existe una zona con ese nombre",
  },
  "service_zone.not_found": {
    en: "That zone no longer exists",
    es: "Esa zona ya no existe",
  },
  "department.not_found": {
    en: "That department no longer exists",
    es: "Ese departamento ya no existe",
  },
  "department.last_active": {
    en: "Keep at least one department. Create another before deleting this one.",
    es: "Mantén al menos un departamento. Crea otro antes de eliminar este.",
  },
  "zone.order_in_progress": {
    en: "Finish the open orders in this zone before deleting it.",
    es: "Termina los pedidos abiertos de esta zona antes de eliminarla.",
  },
  "zone.transfer_pending": {
    en: "Resolve the pending transfers to this zone before deleting it.",
    es: "Resuelve los traslados pendientes a esta zona antes de eliminarla.",
  },
  "zone.profile_in_use": {
    en: "Choose another service zone for the device profile before deleting this zone.",
    es: "Elige otra zona de servicio para el perfil de dispositivo antes de eliminar esta zona.",
  },
  "department.order_in_progress": {
    en: "Finish the open orders in this department before deleting it.",
    es: "Termina los pedidos abiertos de este departamento antes de eliminarlo.",
  },
  "department.transfer_pending": {
    en: "Resolve the pending transfers involving this department before deleting it.",
    es: "Resuelve los traslados pendientes de este departamento antes de eliminarlo.",
  },
  "department.profile_in_use": {
    en: "Move the device profile to another department before deleting this one.",
    es: "Asigna el perfil de dispositivo a otro departamento antes de eliminar este.",
  },
  "zone.table_in_use": {
    en: "Finish the visits at this zone’s tables before deleting it.",
    es: "Termina las visitas en las mesas de esta zona antes de eliminarla.",
  },
  "table.delivery_in_progress": {
    en: "Finish the delivery to this table before deleting it.",
    es: "Termina la entrega a esta mesa antes de eliminarla.",
  },
  "table.booked": {
    en: "Move or cancel this table’s bookings before deleting it.",
    es: "Cambia de mesa o cancela las reservas de esta mesa antes de eliminarla.",
  },
  "zone.not_found": {
    en: "That zone no longer exists",
    es: "Esa zona ya no existe",
  },
  "table.label_taken": {
    en: "A table with that name already exists",
    es: "Ya existe una mesa con ese nombre",
  },
  "table.short_name_taken": {
    en: "Another table already uses that short name",
    es: "Otra mesa ya usa ese nombre corto",
  },
  "table.not_found": {
    en: "That table no longer exists",
    es: "Esa mesa ya no existe",
  },
  "table.fixed": {
    en: "That table is fixed in place",
    es: "Esa mesa está fija",
  },
  "table.merged": {
    en: "That table is joined to another. Split it first",
    es: "Esa mesa está unida a otra. Sepárala primero",
  },
  "table.taken_off": {
    en: "That table is off today's plan. Put it back from the till, then try again",
    es: "Esa mesa está quitada hoy. Vuelve a ponerla desde la caja e inténtalo de nuevo",
  },
  "merge.seats_required": {
    en: "Enter the seats for this merge",
    es: "Indica las plazas de esta unión",
  },
  "table.not_on_today_plan": {
    en: "That table is not on today's plan",
    es: "Esa mesa no está en el plano de hoy",
  },
  "table.delivery_pending": {
    en: "Food is on its way to that table",
    es: "Hay comida en camino a esa mesa",
  },
  "floor_plan.out_of_date": {
    en: "Someone else changed this floor plan. Reload it and try again",
    es: "Otra persona ha cambiado este plano de sala. Vuelve a cargarlo e inténtalo de nuevo",
  },
  "floor_plan.invalid": {
    en: "Check the floor plan's tables and try again",
    es: "Revisa las mesas del plano de sala y vuelve a intentarlo",
  },
  "tab.already_open": {
    en: "Another party is already seated at this table. Check the floor and try again",
    es: "Ya hay clientes sentados en esta mesa. Revisa la sala e inténtalo de nuevo",
  },
  "table.needs_clearing": {
    en: "That table needs clearing first. Mark it cleared on the till, then try again",
    es: "Esa mesa está por recoger. Márcala como recogida en la caja e inténtalo de nuevo",
  },
  "table.needs_moving": {
    en: "That table needs moving first. Mark it moved on the till, then try again",
    es: "Esa mesa está por mover. Márcala como movida en la caja e inténtalo de nuevo",
  },
  "service_zone.mode_incompatible": {
    en: "That table's area has no table service. Edit the booking and choose a table in an area with table service",
    es: "La zona de esa mesa no tiene servicio de mesa. Edita la reserva y elige una mesa de una zona con servicio de mesa",
  },
  "station.name_taken": {
    en: "A station with that name already exists",
    es: "Ya existe una estación con ese nombre",
  },
  "station.not_found": {
    en: "That station no longer exists",
    es: "Esa estación ya no existe",
  },
  "course.name_taken": {
    en: "A course with that name already exists",
    es: "Ya existe un orden de plato con ese nombre",
  },
  "course.not_found": {
    en: "That course no longer exists",
    es: "Ese orden de plato ya no existe",
    "ca-ES": "Aquest ordre de plat ja no existeix",
    "ca-ES-valencia": "Este ordre de plat ja no existix",
  },
  "device.not_found": {
    en: "That device no longer exists",
    es: "Ese dispositivo ya no existe",
    "ca-ES": "Aquest dispositiu ja no existeix",
    "ca-ES-valencia": "Este dispositiu ja no existix",
  },
  // `device.join_mismatch` is terminal: the server has already deleted the request, so the copy
  // sends the operator back to the device rather than inviting a second tap.
  "device.join_mismatch": {
    en: "That number did not match, so the request was refused — the device has to ask again",
    es: "Ese número no coincide, así que se rechazó la solicitud. El dispositivo debe solicitarlo de nuevo",
    "ca-ES":
      "El número no coincideix i s’ha rebutjat la sol·licitud. El dispositiu ho ha de tornar a demanar",
    "ca-ES-valencia":
      "El número no coincidix i s’ha rebutjat la sol·licitud. El dispositiu ho ha de tornar a demanar",
  },
  "join_request.not_found": {
    en: "That request is no longer waiting",
    es: "Esa solicitud ya no está esperando",
    "ca-ES": "Aquesta sol·licitud ja no està pendent",
    "ca-ES-valencia": "Esta sol·licitud ja no està pendent",
  },
  "device.pairing_hold_lapsed": {
    en: "Devices can no longer ask to join from this dialog, and any that were waiting may have to ask again.",
    es: "Este diálogo ya no acepta dispositivos, y los que esperaban pueden tener que solicitarlo de nuevo.",
    "ca-ES":
      "Aquest diàleg ja no admet sol·licituds. Pot ser que els dispositius en espera ho hagin de tornar a demanar.",
    "ca-ES-valencia":
      "Este diàleg ja no admet sol·licituds. Pot ser que els dispositius en espera ho hagen de tornar a demanar.",
  },
  "join_request.claimed": {
    en: "Another manager is pairing this device",
    es: "Otro responsable está emparejando este dispositivo",
    "ca-ES": "Un altre responsable està aparellant aquest dispositiu",
    "ca-ES-valencia": "Un altre responsable està aparellant este dispositiu",
  },
  // Also the answer for an id that is gone or already approved, such as a repeated submit after success.
  "join_request.unclaimed": {
    en: "This request is no longer waiting for your approval.",
    es: "Esta solicitud ya no espera tu aprobación.",
    "ca-ES": "Aquesta sol·licitud ja no espera que l’aprovis.",
    "ca-ES-valencia": "Esta sol·licitud ja no espera que l’aproves.",
  },
  "kitchen_screen.not_allowed": {
    en: "This device's profile does not offer that screen.",
    es: "El perfil de este dispositivo no ofrece esa pantalla.",
    "ca-ES": "El perfil d’aquest dispositiu no inclou aquesta pantalla.",
    "ca-ES-valencia": "El perfil d’este dispositiu no inclou esta pantalla.",
  },
  "kitchen_screen.zone_not_allowed": {
    en: "This device's profile does not list that zone.",
    es: "El perfil de este dispositivo no incluye esa zona.",
    "ca-ES": "El perfil d’aquest dispositiu no inclou aquesta zona.",
    "ca-ES-valencia": "El perfil d’este dispositiu no inclou esta zona.",
  },
  "kitchen_screen.invalid": {
    en: "Something this device's station screens name is no longer available.",
    es: "Algo que nombran las pantallas de estación de este dispositivo ya no está disponible.",
    "ca-ES": "Alguna opció de les pantalles d’estació d’aquest dispositiu ja no està disponible.",
    "ca-ES-valencia":
      "Alguna opció de les pantalles d’estació d’este dispositiu ja no està disponible.",
  },
  "device.name_taken": {
    en: "An active device here already has that name.",
    es: "Ya hay un dispositivo activo con ese nombre aquí.",
    "ca-ES": "Ja hi ha un dispositiu actiu amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha un dispositiu actiu amb este nom.",
  },
  "device.payment_in_progress": {
    en: "A payment on this device is still in progress.",
    es: "Hay un pago en curso en este dispositivo.",
    "ca-ES": "Hi ha un pagament en curs en aquest dispositiu.",
    "ca-ES-valencia": "Hi ha un pagament en curs en este dispositiu.",
  },
  "device_profile.incompatible": {
    en: "That profile is for another kind of device.",
    es: "Ese perfil es para otro tipo de dispositivo.",
    "ca-ES": "Aquest perfil és per a un altre tipus de dispositiu.",
    "ca-ES-valencia": "Este perfil és per a un altre tipus de dispositiu.",
  },
  "station.not_allowed": {
    en: "This device's profile does not list that station.",
    es: "El perfil de este dispositivo no incluye esa estación.",
    "ca-ES": "El perfil d’aquest dispositiu no inclou aquesta estació.",
    "ca-ES-valencia": "El perfil d’este dispositiu no inclou esta estació.",
  },
  "device_profile.access_invalid": {
    en: "Something this profile uses is no longer available.",
    es: "Algo que usa este perfil ya no está disponible.",
    "ca-ES": "Alguna opció d’aquest perfil ja no està disponible.",
    "ca-ES-valencia": "Alguna opció d’este perfil ja no està disponible.",
  },
  "device_profile.admission_invalid": {
    en: "The sign-in choices for this profile could not be saved.",
    es: "No se pudieron guardar las opciones de inicio de sesión de este perfil.",
    "ca-ES": "No s’han pogut desar les opcions d’inici de sessió d’aquest perfil.",
    "ca-ES-valencia": "No s’han pogut guardar les opcions d’inici de sessió d’este perfil.",
  },
  "device.equipment_held": {
    en: "Another device has that equipment now.",
    es: "Otro dispositivo tiene ahora ese equipo.",
    "ca-ES": "Un altre dispositiu està fent servir aquest equip.",
    "ca-ES-valencia": "Un altre dispositiu està usant este equip.",
  },
  "reader.payment_in_progress": {
    en: "A payment is in progress on that card reader.",
    es: "Hay un cobro en curso en ese lector de tarjetas.",
    "ca-ES": "Hi ha un pagament en curs en aquest lector de targetes.",
    "ca-ES-valencia": "Hi ha un pagament en curs en este lector de targetes.",
  },
  "reader.not_held": {
    en: "This device does not have that card reader.",
    es: "Este dispositivo no tiene ese lector de tarjetas.",
    "ca-ES": "Aquest dispositiu no té aquest lector de targetes.",
    "ca-ES-valencia": "Este dispositiu no té este lector de targetes.",
  },
  "device.binding_invalid": {
    en: "This profile cannot use that printer or card reader, or it has been disabled.",
    es: "Este perfil no puede usar esa impresora o lector de tarjetas, o se ha deshabilitado.",
    "ca-ES":
      "Aquest perfil no pot fer servir la impressora o el lector de targetes triat, o bé s’ha desactivat.",
    "ca-ES-valencia":
      "Este perfil no pot usar la impressora o el lector de targetes triat, o bé s’ha desactivat.",
  },
  "shared.invalid_id": {
    en: "That identifier isn't valid",
    es: "Ese identificador no es válido",
  },
  "printer.invalid_config": {
    en: "The printer's connection settings are invalid.",
    es: "Los ajustes de conexión de la impresora no son válidos.",
    "ca-ES": "La configuració de connexió de la impressora no és vàlida.",
  },
  "printer.not_found": {
    en: "That printer no longer exists",
    es: "Esa impresora ya no existe",
    "ca-ES": "Aquesta impressora ja no existeix",
    "ca-ES-valencia": "Esta impressora ja no existix",
  },
  "drawer.close_not_found": {
    en: "This drawer close is unavailable. Choose another close.",
    es: "Este cierre de caja no está disponible. Elige otro cierre.",
  },
  "working_order.not_found": {
    en: "That bill was not found",
    es: "No se encontró esa cuenta",
  },
  "device.forbidden_action": {
    en: "This device's profile does not allow that.",
    es: "El perfil de este dispositivo no lo permite.",
    "ca-ES": "El perfil d’aquest dispositiu no permet aquesta acció.",
    "ca-ES-valencia": "El perfil d’este dispositiu no permet esta acció.",
  },
  "invoice_delivery.active": {
    en: "This invoice is already waiting for delivery.",
    es: "Esta factura ya está pendiente de entrega.",
  },
  "invoice_delivery.printer_invalid": {
    en: "That printer is unavailable.",
    es: "Esa impresora no está disponible.",
  },
  "invoice_delivery.email_unavailable": {
    en: "Invoice email is unavailable.",
    es: "No se puede enviar la factura por correo.",
  },
  "invoice_delivery.full_invoice_required": {
    en: "Only a full invoice can be sent this way.",
    es: "Solo una factura completa se puede enviar así.",
  },
  "invoice_delivery.not_found": {
    en: "That invoice was not found.",
    es: "No se encontró esa factura.",
  },
  "deferred_close.ineligible": {
    en: "This bill can't be closed as a deferred payment: it has already been paid, changed or cancelled, or its total is zero",
    es: "Esta cuenta no se puede cerrar como pago aplazado: ya se ha pagado, modificado o anulado, o su total es cero",
  },
  "deferred_close.conflict": {
    en: "This bill's total or invoice details have changed since you opened it.",
    es: "El total o los datos de factura de esta cuenta han cambiado desde que la abriste.",
  },
  "submission.id_reused": {
    en: "This request could not be matched to what was sent before.",
    es: "Esta petición no coincide con la que se envió antes.",
  },
  "printer.already_registered": {
    en: "That device is already registered as a printer",
    es: "Ese dispositivo ya está dado de alta como impresora",
    "ca-ES": "Aquest dispositiu ja està donat d’alta com a impressora",
    "ca-ES-valencia": "Este dispositiu ja està donat d’alta com a impressora",
  },
  "printer.office_printer": {
    en: "That is an office printer, not a receipt printer",
    es: "Es una impresora de oficina, no una impresora de tickets",
    "ca-ES": "Aquesta és una impressora d’oficina, no de tiquets",
    "ca-ES-valencia": "Esta és una impressora d’oficina, no de tiquets",
  },
  "page_printer.not_found": {
    en: "That office printer wasn't found.",
    es: "No se encontró esa impresora de oficina.",
    "ca-ES": "No s’ha trobat la impressora d’oficina",
  },
  "page_printer.not_printable": {
    en: "That printer can't print Waitron's invoices",
    es: "Esa impresora no puede imprimir las facturas de Waitron",
    "ca-ES": "Aquesta impressora no pot imprimir les factures de Waitron",
    "ca-ES-valencia": "Esta impressora no pot imprimir les factures de Waitron",
  },
  "page_printer.no_agent": {
    en: "That printer has no print agent.",
    es: "Esa impresora no tiene agente de impresión.",
    "ca-ES": "Aquesta impressora no té cap agent d’impressió",
    "ca-ES-valencia": "Esta impressora no té cap agent d’impressió",
  },
  "print_job.sale_payload_expired": {
    en: "Saved print data is removed after a week. This receipt or invoice can no longer be reprinted here.",
    es: "Los datos de impresión guardados se eliminan al cabo de una semana. Este recibo o factura ya no se puede reimprimir desde aquí.",
    "ca-ES":
      "Les dades d’impressió s’han esborrat al cap d’una setmana. El document ja no es pot tornar a imprimir des d’aquí.",
    "ca-ES-valencia":
      "Les dades d’impressió s’han esborrat al cap d’una setmana. El document ja no es pot tornar a imprimir des d’ací.",
  },
  "print_job.payload_expired": {
    en: "Saved print data is removed after a week. This printout can no longer be reprinted, including station tickets, refund receipts, payment slips and reports.",
    es: "Los datos de impresión guardados se eliminan al cabo de una semana. Ya no se puede reimprimir este documento, incluidos los comandas de estación, recibos de devolución, comprobantes de pago e informes.",
    "ca-ES":
      "Les dades d’impressió s’han esborrat al cap d’una setmana. Aquest document ja no es pot tornar a imprimir.",
    "ca-ES-valencia":
      "Les dades d’impressió s’han esborrat al cap d’una setmana. Este document ja no es pot tornar a imprimir.",
  },
  "print_job.not_resendable": {
    en: "That job is still waiting to print or retry automatically",
    es: "Ese trabajo sigue pendiente de impresión o reintento automático",
    "ca-ES": "Aquest treball encara està pendent d’impressió o de reintent automàtic",
    "ca-ES-valencia": "Este treball encara està pendent d’impressió o de reintent automàtic",
  },
  "print_job.own_printer_only": {
    en: "This printout can only be reprinted on its own printer.",
    es: "Esta impresión solo se puede reimprimir en su propia impresora.",
    "ca-ES": "Aquest document només es pot tornar a imprimir a la impressora original.",
    "ca-ES-valencia": "Este document només es pot tornar a imprimir a la impressora original.",
  },
  "print_job.printer_unsuitable": {
    en: "That printer is disabled, deleted or narrower than this printout.",
    es: "Esa impresora está deshabilitada, eliminada o es más estrecha que esta impresión.",
    "ca-ES":
      "Aquesta impressora està desactivada, s’ha eliminat o és massa estreta per al document.",
    "ca-ES-valencia":
      "Esta impressora està desactivada, s’ha eliminat o és massa estreta per al document.",
  },
  "print_job.not_found": {
    en: "That print job no longer exists",
    es: "Ese trabajo de impresión ya no existe",
    "ca-ES": "Aquest treball d’impressió ja no existeix",
    "ca-ES-valencia": "Este treball d’impressió ja no existix",
  },
  "agent.not_found": {
    en: "That print agent no longer exists.",
    es: "Ese agente de impresión ya no existe.",
    "ca-ES": "Aquest agent d’impressió ja no existeix.",
    "ca-ES-valencia": "Este agent d’impressió ja no existix.",
  },
  "allergen.kinds_required": {
    en: "Choose which cereals",
    es: "Elige los cereales",
    "ca-ES": "Cal indicar quins cereals conté.",
  },
  "allergen.invalid_kind": {
    en: "Choose a valid cereal or nut",
    es: "Elige un cereal o fruto de cáscara válido",
    "ca-ES": "El cereal o la fruita de closca no és vàlid.",
  },
  "allergen.invalid_code": {
    en: "That allergen isn't valid",
    es: "Ese alérgeno no es válido",
    "ca-ES": "Aquest al·lergen no és vàlid.",
    "ca-ES-valencia": "Este al·lergen no és vàlid.",
  },
  // `options.label_required` and `extras.limit_exceeded` are deliberately absent: only the order
  // path's selection validators throw them, never a management route.
  "options.invalid": {
    en: "Check the options list's names, its options and which one is the default.",
    es: "Revisa los nombres de la lista de opciones, sus opciones y cuál es la predeterminada.",
  },
  "options.not_found": {
    en: "This options list no longer exists.",
    es: "Esta lista de opciones ya no existe.",
  },
  "options.translation_required": {
    en: "Enter the customer-facing name in the main language.",
    es: "Introduce el nombre para el cliente en el idioma principal.",
  },
  "extras.invalid": {
    en: "Check the extras list's name, its products, the selection limits and the prices.",
    es: "Revisa el nombre de la lista de extras, sus productos, los límites de selección y los precios.",
  },
  "extras.not_found": {
    en: "This extras list no longer exists.",
    es: "Esta lista de extras ya no existe.",
  },
  "extras.translation_required": {
    en: "Enter the customer-facing name in the main language.",
    es: "Introduce el nombre para el cliente en el idioma principal.",
  },
  "extras.product_has_variants": {
    en: "This product has active variants, so it can't be offered as an extra.",
    es: "Este producto tiene variantes activas, así que no se puede ofrecer como extra.",
  },
  "product.deleted": {
    en: "This product was deleted and can no longer be changed.",
    es: "Este producto se eliminó y ya no se puede modificar.",
    "ca-ES": "Aquest producte s’ha eliminat i ja no es pot canviar.",
    "ca-ES-valencia": "Este producte s’ha eliminat i ja no es pot canviar.",
  },
  "product.on_live_menu": {
    en: "It is on a live or scheduled menu.",
    es: "Está en una carta publicada o programada.",
    "ca-ES": "És en una carta publicada o programada.",
    "ca-ES-valencia": "Està en una carta publicada o programada.",
  },
  "product.name_taken": {
    en: "Another active product or variant already has this name.",
    es: "Ya hay otro producto o variante activo con este nombre.",
    "ca-ES": "Ja hi ha un altre producte o variant actius amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha un altre producte o variant actius amb este nom.",
  },
  "product.not_found": {
    en: "This product no longer exists.",
    es: "Este producto ya no existe.",
    "ca-ES": "Aquest producte ja no existeix.",
    "ca-ES-valencia": "Este producte ja no existix.",
  },
  "product.variant_not_found": {
    en: "This variant can no longer be used here.",
    es: "Esta variante ya no se puede usar aquí.",
    "ca-ES": "Aquesta variant ja no es pot fer servir aquí.",
    "ca-ES-valencia": "Esta variant ja no es pot usar ací.",
  },
  // `codeMessage` names the rate when the refusal carries one.
  "product.takeaway_vat_changed": {
    en: "Its takeaway VAT changed while you were editing.",
    es: "Su IVA para llevar cambió mientras lo editabas.",
    "ca-ES": "L’IVA per emportar ha canviat mentre editaves el producte.",
    "ca-ES-valencia": "L’IVA per a emportar ha canviat mentres editaves el producte.",
  },
  // `codeMessage` words the `started` reason.
  "product.takeaway_vat_change_gone": {
    en: "The takeaway VAT for that day changed meanwhile.",
    es: "El IVA para llevar de ese día ha cambiado mientras tanto.",
    "ca-ES": "L’IVA per emportar d’aquell dia ha canviat mentrestant.",
    "ca-ES-valencia": "L’IVA per a emportar d’aquell dia ha canviat mentrestant.",
  },
  // `codeMessage` words each reason the refusal carries.
  "product.takeaway_vat_history": {
    en: "This variant keeps a takeaway VAT rate of its own.",
    es: "Esta variante conserva un IVA para llevar propio.",
    "ca-ES": "Aquesta variant conserva un IVA per emportar propi.",
    "ca-ES-valencia": "Esta variant conserva un IVA per a emportar propi.",
  },
  // The screen shows the names of the lists after this sentence.
  "product.offered_as_extra": {
    en: "A product offered as an extra can't have active variants. It appears on these extras lists:",
    es: "Un producto que se ofrece como extra no puede tener variantes activas. Aparece en estas listas de extras:",
    "ca-ES":
      "Un producte que s’ofereix com a extra no pot tenir variants actives. Llistes d’extres on apareix:",
    "ca-ES-valencia":
      "Un producte que s’oferix com a extra no pot tindre variants actives. Llistes d’extres on apareix:",
  },
  "media.read_failed": {
    en: "The image couldn't be read",
    es: "No se pudo leer la imagen",
    "ca-ES": "No s’ha pogut llegir la imatge",
  },
  "media.unsupported_type": {
    en: "That image type isn't supported",
    es: "Ese tipo de imagen no es compatible",
    "ca-ES": "El tipus d’imatge no és compatible",
  },
  "roster.draft_exists": {
    en: "A draft already exists for that week",
    es: "Ya existe un borrador para esa semana",
  },
  "roster.not_draft": {
    en: "That week is already published",
    es: "Esa semana ya está publicada",
  },
  "roster.not_found": {
    en: "That roster could not be found",
    es: "No se ha encontrado ese cuadrante",
  },
  "roster.already_published": {
    en: "That roster is already published",
    es: "Ese cuadrante ya está publicado",
  },
  "roster.period_already_published": {
    en: "Another version of that week was just published",
    es: "Se acaba de publicar otra versión de esa semana",
  },
  "shift.not_found": {
    en: "That shift could not be found",
    es: "No se ha encontrado ese turno",
  },
  "shift.invalid": {
    en: "Check the shift times",
    es: "Revisa las horas del turno",
  },
  "convenio.not_found": {
    en: "Configure the venue's working-time rules first",
    es: "Configura primero las reglas de jornada del local",
  },
  "swap.not_found": {
    en: "That swap could not be found",
    es: "No se ha encontrado ese cambio de turno",
  },
  "swap.not_decidable": {
    en: "That swap can no longer be decided",
    es: "Ese cambio de turno ya no se puede decidir",
  },
  "swap.not_permitted": {
    en: "You can only offer your own shifts, and accept only swaps offered to you",
    es: "Solo puedes ofrecer tus propios turnos y aceptar los cambios que te ofrezcan",
  },
  "swap.return_shift_not_owned": {
    en: "The shift offered in return is not that colleague's. Choose one of their shifts",
    es: "El turno ofrecido a cambio no es de ese compañero. Elige uno de sus turnos",
  },
  "swap.not_acceptable": {
    en: "That swap can no longer be accepted",
    es: "Ese cambio de turno ya no se puede aceptar",
  },
  "absence.not_found": {
    en: "That absence could not be found",
    es: "No se ha encontrado esa ausencia",
  },
  "absence.overlaps": {
    en: "That time off overlaps time off you already have",
    es: "Esa ausencia se solapa con otra que ya tienes",
  },
  "absence.invalid": {
    en: "Check the time-off dates",
    es: "Revisa las fechas de la ausencia",
  },
  "purchase.not_found": {
    en: "That purchase invoice could not be found",
    es: "No se ha encontrado esa factura recibida",
  },
  "purchase.duplicate": {
    en: "That supplier invoice is already recorded",
    es: "Esa factura del proveedor ya está registrada",
  },
  "purchase.invalid": {
    en: "Check the amounts and VAT breakdown",
    es: "Revisa los importes y el desglose de IVA",
  },
  // `shared.invalid_decimal` fires on anything `decimal()` does not accept, not only a comma: a blank,
  // whitespace, letters, `.5` and `01.00` all reach it. The hint names the SHAPE that is accepted, so
  // it is also true of a product price write, which answers the same code.
  "shared.invalid_decimal": {
    en: "Check the amounts: digits with a dot only (21.00, not 21,00 or 021.00)",
    es: "Revisa los importes: solo cifras con punto decimal (21.00, no 21,00 ni 021.00)",
  },
  "shared.decimal_overflow": {
    en: "That amount is too large",
    es: "Ese importe es demasiado grande",
  },
  "purchase.lines_required": {
    en: "Add at least one VAT line",
    es: "Añade al menos una línea de IVA",
  },
  "backup.not_primary": {
    en: "Only the venue’s main box can manage backups.",
    es: "Solo el servidor principal del local puede gestionar las copias de seguridad.",
    "ca-ES": "Només el servidor principal del local pot gestionar les còpies de seguretat.",
    "ca-ES-valencia":
      "Només el servidor principal del local pot gestionar les còpies de seguretat.",
  },
  "backup.recovery_key_too_short": {
    en: "The backup key this box holds is too short.",
    es: "La clave de las copias que tiene este servidor es demasiado corta.",
    "ca-ES": "La clau de les còpies d’aquest servidor és massa curta.",
    "ca-ES-valencia": "La clau de les còpies d’este servidor és massa curta.",
  },
  "backup.recovery_key_missing": {
    en: "This box holds no backup key.",
    es: "Este servidor no tiene clave de las copias.",
    "ca-ES": "El servidor no té cap clau de les còpies.",
    "ca-ES-valencia": "El servidor no té cap clau de les còpies.",
  },
  "backup.key_number_unknown": {
    en: "This box cannot read the number of its backup key. Changing it could make a key that a removed box still holds, so nothing was changed.",
    es: "Este servidor no puede leer el número de la clave de las copias. Cambiarla podría crear una clave que aún tiene un servidor retirado, así que no se ha cambiado nada.",
    "ca-ES":
      "Aquest servidor no pot llegir el número de la clau de les còpies. Canviar-la podria crear una clau que encara té un servidor retirat, de manera que no s’ha canviat res.",
    "ca-ES-valencia":
      "Este servidor no pot llegir el número de la clau de les còpies. Canviar-la podria crear una clau que encara té un servidor retirat, de manera que no s’ha canviat res.",
  },
  "promotion.break_glass_invalid": {
    en: "That is not the current master key.",
    es: "Esa no es la clave maestra actual.",
  },
  "backup.destinations_invalid": {
    en: "The backup destination is invalid.",
    es: "El destino de la copia de seguridad no es válido.",
    "ca-ES": "La destinació de les còpies de seguretat no és vàlida.",
  },
  "backup.cloud_needs_daily": {
    en: "Waitron Cloud keeps one copy a day, so it needs a backup every day.",
    es: "Waitron Cloud guarda una copia al día, así que necesita una copia de seguridad cada día.",
    "ca-ES": "Waitron Cloud conserva una còpia al dia i necessita una còpia de seguretat cada dia.",
  },
  "backup.cloud_unavailable": {
    en: "Waitron Cloud backups are not available on this box yet.",
    es: "Las copias en Waitron Cloud aún no están disponibles en este servidor.",
    "ca-ES":
      "Les còpies de seguretat a Waitron Cloud encara no estan disponibles en aquest servidor.",
    "ca-ES-valencia":
      "Les còpies de seguretat en Waitron Cloud encara no estan disponibles en este servidor.",
  },
  "backup.request_invalid": {
    en: "The backup settings are invalid.",
    es: "Los ajustes de la copia de seguridad no son válidos.",
    "ca-ES": "Els ajustos de les còpies de seguretat no són vàlids.",
  },
  "backup.effective_mismatch": {
    en: "The box could not confirm which backup key its backups use. The key it loaded differs from the one it has saved.",
    es: "El servidor no ha podido confirmar qué clave usan sus copias. La clave que ha cargado es distinta de la que tiene guardada.",
    "ca-ES":
      "El servidor no ha pogut confirmar quina clau fan servir les còpies. La clau que ha carregat és diferent de la que té desada.",
    "ca-ES-valencia":
      "El servidor no ha pogut confirmar quina clau fan servir les còpies. La clau que ha carregat és diferent de la que té guardada.",
  },
  "backup.not_enabled": {
    en: "A backup could not start in the box’s current state.",
    es: "No se ha podido iniciar una copia con el estado actual del servidor.",
    "ca-ES": "No s’ha pogut iniciar una còpia amb l’estat actual del servidor.",
  },
  "backup.run_in_progress": {
    en: "A backup was already running.",
    es: "Ya había una copia de seguridad en curso.",
    "ca-ES": "Ja hi havia una còpia en curs.",
    "ca-ES-valencia": "Ja hi havia una còpia en curs.",
  },
  "backup.reload_in_progress": {
    en: "The box is still applying an earlier change.",
    es: "El servidor todavía está aplicando un cambio anterior.",
    "ca-ES": "El servidor encara està aplicant un canvi anterior.",
  },
  "backup.stream_held_by_another_box": {
    en: "Another box may be writing the copy, so this box refused to try again. Check Box status for the current reason. Use “Change backup location” in Backups only if you know this box is serving the venue. If another box replaced this one, switch this box off.",
    es: "Puede que otro servidor esté guardando la copia, así que este servidor no ha vuelto a intentarlo. Consulta Estado del servidor para ver el motivo. Usa «Cambiar la ubicación de la copia de seguridad» en Copias de seguridad solo si sabes que este servidor atiende al local. Si otro servidor sustituyó a este, apaga este servidor.",
    "ca-ES":
      "Pot ser que un altre servidor estigui escrivint la còpia. Per això, aquest servidor no ho ha tornat a provar. Consulta el motiu a «Estat del servidor». Fes servir «Canvia la ubicació de la còpia de seguretat» a «Còpies de seguretat» només si saps que aquest servidor té el local en marxa. Si un altre servidor l’ha substituït, apaga aquest servidor.",
    "ca-ES-valencia":
      "Pot ser que un altre servidor estiga escrivint la còpia. Per això, este servidor no ho ha tornat a provar. Consulta el motiu en «Estat del servidor». Fes servir «Canvia la ubicació de la còpia de seguretat» en «Còpies de seguretat» només si saps que este servidor té el local en marxa. Si un altre servidor l’ha substituït, apaga este servidor.",
  },
  "backup.spare_stream_active": {
    en: "This venue already has a spare box for its continuous copy. The venue can copy its data to only one place at a time, so nothing was saved.",
    es: "Este local ya tiene un servidor de reserva para su copia continua. Solo se pueden copiar los datos a un sitio a la vez, así que no se ha guardado nada.",
    "ca-ES":
      "Aquest local ja té un servidor de reserva per a la còpia contínua. Com que només es poden copiar les dades a un lloc alhora, no s’ha desat res.",
    "ca-ES-valencia":
      "Este local ja té un servidor de reserva per a la còpia contínua. Com que només es poden copiar les dades en un lloc alhora, no s’ha guardat res.",
  },
  "backup.stream_config_unsafe": {
    en: "The continuous copy cannot use one of these settings as written.",
    es: "La copia continua no puede usar uno de estos ajustes tal como está escrito.",
    "ca-ES": "La còpia contínua no pot fer servir un d’aquests ajustos tal com està escrit.",
    "ca-ES-valencia": "La còpia contínua no pot fer servir un d’estos ajustos tal com està escrit.",
  },
  "backup.stream_test_failed": {
    en: "Your backup location failed the test.",
    es: "La ubicación de la copia de seguridad no ha superado la prueba.",
    "ca-ES": "La ubicació de la còpia de seguretat no ha superat la prova.",
  },
  "backup.not_configured": {
    en: "This box has no backup settings yet.",
    es: "Este servidor aún no tiene ajustes de copia de seguridad.",
    "ca-ES": "Aquest servidor encara no té ajustos de còpies.",
    "ca-ES-valencia": "Este servidor encara no té ajustos de còpies.",
  },
  "backup.stream_not_configured": {
    en: "The continuous copy is not set up.",
    es: "La copia continua no está configurada.",
    "ca-ES": "La còpia contínua no està configurada.",
  },
  "backup.archive_namespace_overlap": {
    en: "The continuous copy and the scheduled backups would write into each other’s folder in this storage.",
    es: "La copia continua y las copias programadas escribirían una en la carpeta de la otra en este almacenamiento.",
    "ca-ES":
      "La còpia contínua i les còpies programades escriurien cadascuna a la carpeta de l’altra en aquest emmagatzematge.",
    "ca-ES-valencia":
      "La còpia contínua i les còpies programades escriurien cada una en la carpeta de l’altra en este emmagatzematge.",
  },
  "backup.archive_test_failed": {
    en: "The storage failed the test, so nothing was saved.",
    es: "El almacenamiento no ha superado la prueba, así que no se ha guardado nada.",
    "ca-ES": "L’emmagatzematge no ha superat la prova. No s’ha desat res.",
    "ca-ES-valencia": "L’emmagatzematge no ha superat la prova. No s’ha guardat res.",
  },
  "backup.archive_invalid": {
    en: "Waitron could not verify the saved backup.",
    es: "Waitron no pudo verificar la copia de seguridad guardada.",
    "ca-ES": "Waitron no ha pogut verificar la còpia de seguretat desada.",
    "ca-ES-valencia": "Waitron no ha pogut verificar la còpia de seguretat guardada.",
  },
  "restore.archive_resource_limit": {
    en: "Waitron reached a limit on backup size or disk space while checking the copy.",
    es: "Waitron alcanzó un límite de tamaño o espacio en disco al comprobar la copia.",
  },
  "backup.staging_space_low": {
    en: "The box needs more free disk space for the backup.",
    es: "El servidor necesita más espacio libre en disco para la copia de seguridad.",
    "ca-ES": "El servidor necessita més espai lliure al disc per fer la còpia de seguretat.",
    "ca-ES-valencia":
      "El servidor necessita més espai lliure en el disc per a fer la còpia de seguretat.",
  },
  "backup.destination_timed_out": {
    en: "The backup destination took too long to answer, so the box stopped waiting for it.",
    es: "El destino de las copias ha tardado demasiado en responder, así que el servidor ha dejado de esperarlo.",
    "ca-ES":
      "La destinació de les còpies ha trigat massa a respondre. El servidor ha deixat d’esperar-la.",
    "ca-ES-valencia":
      "La destinació de les còpies ha tardat massa a respondre. El servidor ha deixat d’esperar-la.",
  },
  "backup.destination_cancelled": {
    en: "The backup was stopped part-way because backups were restarting or switching off.",
    es: "La copia se ha detenido a medias porque las copias se estaban reiniciando o apagando.",
    "ca-ES": "La còpia s’ha aturat a mig fer perquè les còpies s’estaven reiniciant o desactivant.",
    "ca-ES-valencia":
      "La còpia s’ha parat a mitjan procés perquè les còpies s’estaven reiniciant o desactivant.",
  },
  "backup.destination_key_invalid": {
    en: "A file or folder name at the backup destination is not one the box can safely use.",
    es: "Un nombre de archivo o de carpeta en el destino de las copias no es uno que el servidor pueda usar con seguridad.",
    "ca-ES":
      "El servidor no pot fer servir amb seguretat un nom de fitxer o de carpeta a la destinació de les còpies.",
    "ca-ES-valencia":
      "El servidor no pot fer servir amb seguretat un nom de fitxer o de carpeta en la destinació de les còpies.",
  },
  "backup.destination_object_too_large": {
    en: "A file sent to or read from the backup destination was larger than the box allows.",
    es: "Un archivo enviado al destino de las copias o leído de él superaba el tamaño que admite el servidor.",
    "ca-ES":
      "Un fitxer enviat a la destinació de les còpies o llegit des d’allà superava la mida que admet el servidor.",
    "ca-ES-valencia":
      "Un fitxer enviat a la destinació de les còpies o llegit des d’allí superava la mida que admet el servidor.",
  },
  "backup.rotation_metadata_failed": {
    en: "The new backup key is in use, but the box could not record the change in the backup settings.",
    es: "La nueva clave de las copias ya está en uso, pero el servidor no ha podido anotar el cambio en los ajustes de las copias.",
    "ca-ES":
      "La clau nova de les còpies ja es fa servir, però el servidor no ha pogut anotar el canvi als ajustos.",
    "ca-ES-valencia":
      "La clau nova de les còpies ja es fa servir, però el servidor no ha pogut anotar el canvi en els ajustos.",
  },
  "backup.archive_settings_invalid": {
    en: "The saved settings for scheduled backups are not valid.",
    es: "Los ajustes guardados de las copias programadas no son válidos.",
    "ca-ES": "Els ajustos desats de les còpies programades no són vàlids.",
    "ca-ES-valencia": "Els ajustos guardats de les còpies programades no són vàlids.",
  },
  "backup.archive_settings_unusable": {
    en: "Scheduled backups are off because their saved settings could not be used. Sales continue.",
    es: "Las copias programadas están desactivadas porque no se han podido usar sus ajustes guardados. Las ventas continúan.",
    "ca-ES":
      "Les còpies programades estan desactivades perquè no s’han pogut fer servir els ajustos desats. Les vendes continuen.",
    "ca-ES-valencia":
      "Les còpies programades estan desactivades perquè no s’han pogut fer servir els ajustos guardats. Les vendes continuen.",
  },
  "backup.archive_settings_unreadable": {
    en: "The saved settings for scheduled backups can't be read.",
    es: "No se pueden leer los ajustes guardados de las copias programadas.",
    "ca-ES": "No s’han pogut llegir els ajustos desats de les còpies programades.",
    "ca-ES-valencia": "No s’han pogut llegir els ajustos guardats de les còpies programades.",
  },
  "recovery.pack_connection_insecure": {
    en: "The box refused the recovery request because the connection was not secure.",
    es: "El servidor ha rechazado la solicitud de recuperación porque la conexión no era segura.",
    "ca-ES":
      "El servidor ha rebutjat la sol·licitud de recuperació perquè la connexió no era segura.",
    "ca-ES-valencia":
      "El servidor ha rebutjat la sol·licitud de recuperació perquè la connexió no era segura.",
  },
  // A fault in Waitron: `makeRecoveryPack` sends the make route's exact JSON, and no screen shows
  // the received route's answer.
  "recovery.pack_invalid": {
    en: "The box could not read the request for a recovery pack. This is a fault in Waitron.",
    es: "El servidor no pudo leer la solicitud de un paquete de recuperación. Es un fallo de Waitron.",
    "ca-ES":
      "El servidor no ha pogut llegir la sol·licitud d’un paquet de recuperació. És un error de Waitron.",
  },
  "management.origin_refused": {
    en: "The box did not make this change because this page's address is not one it trusts. Open the dashboard at the box's own address and make the change again.",
    es: "El servidor no ha hecho este cambio porque no confía en la dirección de esta página. Abre el panel en la propia dirección del servidor y vuelve a hacer el cambio.",
    "ca-ES":
      "El servidor no ha fet el canvi perquè no confia en l’adreça d’aquesta pàgina. Obre el tauler a l’adreça pròpia del servidor i torna a fer el canvi.",
    "ca-ES-valencia":
      "El servidor no ha fet el canvi perquè no confia en l’adreça d’esta pàgina. Obri el tauler en l’adreça pròpia del servidor i torna a fer el canvi.",
  },
  "recovery.pack_origin_refused": {
    en: "The box refused the recovery request because it did not come from its own dashboard page.",
    es: "El servidor ha rechazado la solicitud de recuperación porque no venía de su propia página del panel.",
    "ca-ES":
      "El servidor ha rebutjat la sol·licitud de recuperació perquè no venia de la pàgina del seu tauler.",
    "ca-ES-valencia":
      "El servidor ha rebutjat la sol·licitud de recuperació perquè no venia de la pàgina del seu tauler.",
  },
  "backup.stream_settings_unreadable": {
    en: "The saved settings for the continuous copy can't be read.",
    es: "No se pueden leer los ajustes guardados de la copia continua.",
    "ca-ES": "No s’han pogut llegir els ajustos desats de la còpia contínua.",
    "ca-ES-valencia": "No s’han pogut llegir els ajustos guardats de la còpia contínua.",
  },
  "backup.stream_request_failed": {
    en: "The request to your backup location failed.",
    es: "Ha fallado la solicitud a la ubicación de la copia de seguridad.",
    "ca-ES": "Ha fallat la sol·licitud a la ubicació de la còpia de seguretat.",
    "ca-ES-valencia": "Ha fallat la sol·licitud a la ubicació de la còpia de seguretat.",
  },
  "reader.not_listed": {
    en: "This reader is no longer listed by the payment provider.",
    es: "Este lector ya no aparece en la lista del proveedor de pagos.",
  },
  "reader.not_found": {
    en: "That card reader no longer exists",
    es: "Ese lector de tarjetas ya no existe",
  },
  "reader.reference_unknown": {
    en: "The payment provider has no reader with this ID",
    es: "El proveedor de pagos no tiene ningún lector con este ID",
  },
  "reader.provider_disconnected": {
    en: "This payment provider isn't connected.",
    es: "Este proveedor de pagos no está conectado.",
  },
  "reader.unpair_failed": {
    en: "The card provider didn't confirm the removal, so the card reader is switched off.",
    es: "El proveedor de pagos no confirmó la eliminación, así que el lector de tarjetas está desactivado.",
  },
  "reader.unpair_in_progress": {
    en: "That card reader is already being removed.",
    es: "Ese lector de tarjetas ya se está eliminando.",
  },
  "reader.removed_while_adding": {
    en: "That card reader was being removed while it was being added.",
    es: "Ese lector de tarjetas se estaba eliminando mientras se añadía.",
  },
  "payment.provider_disabled": {
    en: "This payment provider is switched off.",
    es: "Este proveedor de pagos está desactivado.",
  },
  "payment.provider_in_use": {
    en: "This provider still has card readers switched on.",
    es: "Este proveedor todavía tiene lectores de tarjetas activados.",
  },
  "payment.provider_credential_rejected": {
    en: "The payment provider rejected those details.",
    es: "El proveedor de pagos rechazó esos datos.",
  },
  "payment.provider_merchant_ambiguous": {
    en: "That key covers more than one merchant.",
    es: "Esa clave cubre más de un comercio.",
  },
  "payment.provider_unknown": {
    en: "That payment provider is not available",
    es: "Ese proveedor de pagos no está disponible",
  },
  "payment.provider_duplicate": {
    en: "There is a problem with the payment provider setup",
    es: "Hay un problema con la configuración del proveedor de pagos",
  },
  "payment.pairing_expired": {
    en: "The reader did not pair in time.",
    es: "El lector no se emparejó a tiempo.",
  },
  "payment.pairing_refused": {
    en: "The reader refused to pair.",
    es: "El lector rechazó el emparejamiento.",
  },
  "payment.credential_environment_mismatch": {
    en: "Those credentials are for a different environment (test vs live) than this venue",
    es: "Esas credenciales son de un entorno distinto (prueba o real) al de este local",
  },
  "payment.not_stuck": {
    en: "This payment is no longer stuck.",
    es: "Este cobro ya no está pendiente.",
  },
  "payment.hold_not_found": {
    en: "That payment is no longer held.",
    es: "Ese pago ya no está retenido.",
  },
  "payment.hold_already_recorded": {
    en: "Someone has already recorded what was done with that payment.",
    es: "Alguien ya ha registrado qué se hizo con ese pago.",
  },
  "payment.resolve_unsupported": {
    en: "Waitron cannot ask this card provider about a stuck payment, so the order stays locked.",
    es: "Waitron no puede consultar un cobro pendiente con este proveedor de pagos, así que el pedido sigue bloqueado.",
  },
  "payment.outcome_unknown": {
    en: "The card provider could not say what happened to this payment. The order stays locked.",
    es: "El proveedor de pagos no pudo confirmar qué pasó con este cobro. El pedido sigue bloqueado.",
  },
  "bill.allocation_changed": {
    en: "The amounts changed.",
    es: "Los importes han cambiado.",
  },
  "bill.tip_not_allowed": {
    en: "The extra amount could not be kept as a tip because tips are off.",
    es: "No se pudo conservar el importe sobrante como propina porque las propinas están desactivadas.",
  },
  "bill.nothing_outstanding": {
    en: "This bill has nothing left to pay.",
    es: "Esta cuenta no tiene nada pendiente de pago.",
  },
  "order.payment_in_flight": {
    en: "Another card payment is still unresolved.",
    es: "Otro pago con tarjeta sigue sin resolverse.",
  },
  "bill.refund_in_progress": {
    en: "A refund is still unresolved.",
    es: "Una devolución sigue sin resolverse.",
  },
  "bill.payment_not_found": {
    en: "That bill payment no longer exists.",
    es: "Ese pago de la cuenta ya no existe.",
  },
  "bill.payment_not_stuck": {
    en: "This card payment is no longer waiting, or it is being handled right now.",
    es: "Este pago con tarjeta ya no está pendiente, o se está gestionando ahora mismo.",
  },
  "bill.payment_outcome_unconfirmed": {
    en: "Waitron could not confirm what happened to this card payment, so nothing was recorded and the bill stays locked.",
    es: "Waitron no ha podido confirmar qué pasó con este pago con tarjeta, así que no se ha registrado nada y la cuenta sigue bloqueada.",
  },
  "bill.refund_not_found": {
    en: "That refund no longer exists.",
    es: "Esa devolución ya no existe.",
  },
  "tender.refund_not_found": {
    en: "That refund could not be found.",
    es: "No se ha encontrado esa devolución.",
  },
  "tender.refund_not_stuck": {
    en: "This refund is no longer waiting, or it is being checked right now.",
    es: "Esta devolución ya no está pendiente, o se está comprobando ahora mismo.",
  },
  "tender.refund_outcome_unconfirmed": {
    en: "The provider has not confirmed this refund's outcome. It stays pending and the original invoice is unchanged.",
    es: "El proveedor no ha confirmado el resultado de esta devolución. Sigue pendiente y la factura original no cambia.",
  },
  "tender.attestation_contradicted": {
    en: "Waitron's records show this refund was never sent, so it cannot be recorded as completed.",
    es: "Los registros de Waitron muestran que esta devolución nunca se envió, así que no se puede registrar como completada.",
  },
  "bill.refund_not_stuck": {
    en: "This refund is no longer waiting, or it is being checked right now.",
    es: "Esta devolución ya no está pendiente, o se está comprobando ahora mismo.",
  },
  "bill.refund_outcome_unconfirmed": {
    en: "The card provider does not show what happened to this refund, so nothing was recorded and the bill stays locked.",
    es: "El proveedor de pagos no muestra qué pasó con esta devolución, así que no se ha registrado nada y la cuenta sigue bloqueada.",
  },
  "payment.not_refundable": {
    en: "This card payment can no longer be refunded.",
    es: "Este pago con tarjeta ya no se puede devolver.",
  },
  "payment.refund_exceeds_capture": {
    en: "That is more than is left to refund on this card payment.",
    es: "Es más de lo que queda por devolver de este pago con tarjeta.",
  },
  "bill.attestation_contradicted": {
    en: "Waitron's own records contradict that outcome, so it was not recorded.",
    es: "Los registros de Waitron contradicen ese resultado, así que no se ha registrado.",
  },
  "membership.node_not_found": {
    en: "That box is not on this venue's list of boxes.",
    es: "Ese servidor no está en la lista de servidores del local.",
    "ca-ES": "Aquest servidor no és a la llista de servidors del local.",
    "ca-ES-valencia": "Este servidor no està en la llista de servidors del local.",
  },
  "membership.not_primary": {
    en: "Only the main box can remove a box or clear it from the list.",
    es: "Solo el servidor principal puede retirar un servidor o quitarlo de la lista.",
    "ca-ES":
      "Només el servidor principal pot treure un servidor del local o treure’l de la llista.",
    "ca-ES-valencia":
      "Només el servidor principal pot traure un servidor del local o traure’l de la llista.",
  },
  "membership.node_is_primary": {
    en: "The main box cannot be removed or cleared from the list.",
    es: "El servidor principal no se puede retirar ni quitar de la lista.",
    "ca-ES": "No es pot treure el servidor principal del local ni de la llista.",
    "ca-ES-valencia": "No es pot traure el servidor principal del local ni de la llista.",
  },
  "membership.reset_statement_required": {
    en: "This box was the main box before and has not returned its invoice records and working hours, so it was not removed. There is no confirmation that it has been wiped or will stay off permanently. If switched on with its data, it could sell beside the main box.",
    es: "Este servidor fue el servidor principal y no ha devuelto sus registros de facturación y horas trabajadas, así que no se ha retirado. No se ha confirmado que se haya borrado o que vaya a permanecer apagado. Si se enciende con sus datos, podría vender a la vez que el servidor principal.",
    "ca-ES":
      "Aquest servidor era el principal i no ha retornat els registres de facturació ni les hores treballades, per això no s’ha retirat. No s’ha confirmat que s’hagi esborrat o que es mantingui apagat definitivament. Si es torna a encendre amb les seves dades, podria vendre alhora que el servidor principal.",
    "ca-ES-valencia":
      "Este servidor era el principal i no ha retornat els registres de facturació ni les hores treballades, per això no s’ha retirat. No s’ha confirmat que s’haja esborrat o que es mantinga apagat definitivament. Si es torna a encendre amb les seues dades, podria vendre alhora que el servidor principal.",
  },
  "membership.standby_joined": {
    en: "The spare was not removed. There is no confirmation that it is off and that no restore or switch to another box is in progress.",
    es: "No se ha retirado el servidor de reserva. No se ha confirmado que esté apagado y que no haya una restauración o un cambio a otro servidor en curso.",
    "ca-ES":
      "No s’ha tret el servidor de reserva del local. No s’ha confirmat que estigui apagat i que no hi hagi cap restauració o canvi a un altre servidor en curs.",
    "ca-ES-valencia":
      "No s’ha tret el servidor de reserva del local. No s’ha confirmat que estiga apagat i que no hi haja cap restauració o canvi a un altre servidor en curs.",
  },
  "membership.node_not_removed": {
    en: "This box has not been removed, so it cannot be cleared from the list.",
    es: "Este servidor no está retirado, así que no se puede quitar de la lista.",
    "ca-ES":
      "Aquest servidor encara no s’ha retirat del local, així que no es pot treure de la llista.",
    "ca-ES-valencia":
      "Este servidor encara no s’ha retirat del local, així que no es pot traure de la llista.",
  },
  "membership.chart_too_large": {
    en: "The list of boxes has reached its size limit, so this change cannot be made.",
    es: "La lista de servidores ha llegado a su tamaño máximo, así que no se puede hacer este cambio.",
    "ca-ES":
      "La llista de servidors ha arribat a la mida màxima, així que no es pot fer aquest canvi.",
    "ca-ES-valencia":
      "La llista de servidors ha arribat a la mida màxima, així que no es pot fer este canvi.",
  },
  "membership.cleared_list_full": {
    en: "The list of cleared boxes has reached its size limit, so this box cannot be cleared.",
    es: "La lista de servidores que se han quitado ha llegado a su tamaño máximo, así que este servidor no se puede quitar.",
    "ca-ES":
      "La llista de servidors que s’han tret ha arribat a la mida màxima, així que no es pot treure aquest servidor de la llista.",
    "ca-ES-valencia":
      "La llista de servidors que s’han tret ha arribat a la mida màxima, així que no es pot traure este servidor de la llista.",
  },
  "membership.revoked_duplicate": {
    en: "The list of boxes this box holds is not valid, so it cannot be changed here.",
    es: "La lista de servidores que tiene este servidor no es válida, así que no se puede cambiar aquí.",
    "ca-ES":
      "La llista de servidors que té aquest servidor no és vàlida, així que no es pot canviar aquí.",
    "ca-ES-valencia":
      "La llista de servidors que té este servidor no és vàlida, així que no es pot canviar ací.",
  },
  "membership.revoked_node_listed": {
    en: "The list of boxes this box holds is not valid, so it cannot be changed here.",
    es: "La lista de servidores que tiene este servidor no es válida, así que no se puede cambiar aquí.",
    "ca-ES":
      "La llista de servidors que té aquest servidor no és vàlida, així que no es pot canviar aquí.",
    "ca-ES-valencia":
      "La llista de servidors que té este servidor no és vàlida, així que no es pot canviar ací.",
  },
  "membership.held_untrusted": {
    en: "This box cannot check its own list of boxes, so it cannot add a box. Nothing was changed.",
    es: "Este servidor no puede comprobar su propia lista de servidores, así que no puede añadir otro. No se ha cambiado nada.",
    "ca-ES":
      "Aquest servidor no pot comprovar la seva llista de servidors i no en pot afegir cap. No s’ha canviat res.",
    "ca-ES-valencia":
      "Este servidor no pot comprovar la seua llista de servidors i no en pot afegir cap. No s’ha canviat res.",
  },
  "mirror.join_not_found": {
    en: "This box is no longer asking to join: it was added from another page, it ran out of time, or someone chose No or Start again.",
    es: "Este servidor ya no está pidiendo unirse: se añadió desde otra página, se agotó el tiempo o alguien eligió No o Empezar de nuevo.",
    "ca-ES":
      "Aquest servidor ja no demana incorporar-se: s’ha afegit des d’una altra pàgina, s’ha esgotat el temps o algú ha triat «No» o «Torna a començar».",
    "ca-ES-valencia":
      "Este servidor ja no demana incorporar-se: s’ha afegit des d’una altra pàgina, s’ha esgotat el temps o algú ha triat «No» o «Torna a començar».",
  },
  "mirror.join_not_confirmed": {
    en: "The new box has not chosen Join yet.",
    es: "Aún no se ha elegido Unirse en el servidor nuevo.",
    "ca-ES": "Encara no s’ha triat «Uneix-te» al servidor nou.",
    "ca-ES-valencia": "Encara no s’ha triat «Unix-te» en el servidor nou.",
  },
  "mirror.join_in_progress": {
    en: "This box's copy is already being prepared.",
    es: "Ya se está preparando la copia para este servidor.",
    "ca-ES": "Ja s’està preparant la còpia per a aquest servidor.",
    "ca-ES-valencia": "Ja s’està preparant la còpia per a este servidor.",
  },
  "mirror.join_other_approved": {
    en: "Another box is being added as a spare, or was added a moment ago.",
    es: "Se está añadiendo otro servidor como reserva, o se añadió hace un momento.",
    "ca-ES": "S’està afegint un altre servidor de reserva o se n’ha afegit un fa un moment.",
    "ca-ES-valencia":
      "S’està afegint un altre servidor de reserva o se n’ha afegit un fa un moment.",
  },
  "mirror.join_stopped_after_listing": {
    en: "This join stopped while the new box's copy was being prepared. Nothing was sent, but the new box is on the list.",
    es: "Esta unión se detuvo mientras se preparaba la copia del servidor nuevo. No se ha enviado nada, pero el servidor nuevo está en la lista.",
    "ca-ES":
      "La incorporació s’ha aturat mentre es preparava la còpia del servidor nou. No s’ha enviat res, però el servidor nou ja surt a la llista.",
    "ca-ES-valencia":
      "La incorporació s’ha parat mentre es preparava la còpia del servidor nou. No s’ha enviat res, però el servidor nou ja apareix en la llista.",
  },
  "mirror.spare_already_joined": {
    en: "This venue already has a spare box.",
    es: "Este local ya tiene un servidor de reserva.",
    "ca-ES": "Aquest local ja té un servidor de reserva.",
    "ca-ES-valencia": "Este local ja té un servidor de reserva.",
  },
  "mirror.bucket_stream_active": {
    en: "A spare cannot be added while continuous copy to your backup location is on.",
    es: "No se puede añadir un servidor de reserva mientras la copia continua a la ubicación de la copia de seguridad esté activada.",
    "ca-ES":
      "No es pot afegir un servidor de reserva mentre la còpia contínua a la ubicació de la còpia de seguretat estigui activada.",
    "ca-ES-valencia":
      "No es pot afegir un servidor de reserva mentre la còpia contínua a la ubicació de la còpia de seguretat estiga activada.",
  },
  "mirror.clocks_apart": {
    en: "The two boxes' clocks are at least 10 minutes apart (this box {primaryAt}, the new box {standbyAt}).",
    es: "Hay al menos 10 minutos de diferencia entre los relojes de los dos servidores (este {primaryAt}, el nuevo {standbyAt}).",
    "ca-ES":
      "Hi ha almenys 10 minuts de diferència entre els rellotges dels dos servidors (aquest marca {primaryAt} i el nou, {standbyAt}).",
    "ca-ES-valencia":
      "Hi ha almenys 10 minuts de diferència entre els rellotges dels dos servidors (este marca {primaryAt} i el nou, {standbyAt}).",
  },
  "mirror.standby_name_taken": {
    en: "Another box here has the same short name as the new box.",
    es: "Otro servidor de este local tiene el mismo nombre corto que el nuevo.",
    "ca-ES": "Un altre servidor d’aquest local té el mateix nom curt que el servidor nou.",
    "ca-ES-valencia": "Un altre servidor d’este local té el mateix nom curt que el servidor nou.",
  },
  "mirror.membership_full": {
    en: "This venue's list of boxes is full ({limit} boxes).",
    es: "La lista de servidores de este local está llena ({limit} servidores).",
    "ca-ES": "La llista de servidors d’aquest local és plena ({limit} servidors).",
    "ca-ES-valencia": "La llista de servidors d’este local està plena ({limit} servidors).",
  },
  "mirror.standby_removed": {
    en: "The new box asked under the name of a box removed from this venue.",
    es: "El servidor nuevo lo pidió con el nombre de un servidor retirado de este local.",
    "ca-ES": "El servidor nou ha demanat incorporar-se amb el nom d’un servidor retirat del local.",
    "ca-ES-valencia":
      "El servidor nou ha demanat incorporar-se amb el nom d’un servidor retirat del local.",
  },
  "mirror.standby_invalid": {
    en: "The new box's request could not be read, so nothing was sent.",
    es: "No se ha podido leer la solicitud del servidor nuevo, así que no se ha enviado nada.",
    "ca-ES": "No s’ha pogut llegir la sol·licitud del servidor nou i no s’ha enviat res.",
    "ca-ES-valencia": "No s’ha pogut llegir la sol·licitud del servidor nou i no s’ha enviat res.",
  },
  // Setting up a venue (`apps/server/src/provision.ts`) and joining as a spare
  // (`apps/server/src/adopt.ts`) both record whether it is a preparation or the real venue; the
  // development demo seed (`apps/server/scripts/dev-setup.ts`) does not.
  "mirror.not_provisioned": {
    en: "This box does not record whether this venue is a preparation venue or the real one, so it cannot be copied to a spare. Nothing was changed. This is a fault in Waitron.",
    es: "Este servidor no tiene registrado si este local es de preparación o el real, así que no se puede copiar a un servidor de reserva. No se ha cambiado nada. Es un fallo de Waitron.",
    "ca-ES":
      "Aquest servidor no té registrat si el local és de preparació o és el real, i no el pot copiar a un servidor de reserva. No s’ha canviat res. És un error de Waitron.",
    "ca-ES-valencia":
      "Este servidor no té registrat si el local és de preparació o és el real, i no el pot copiar a un servidor de reserva. No s’ha canviat res. És un error de Waitron.",
  },
  "module.config_invalid": {
    en: "A module's settings on this box could not be read, so this could not be done. Nothing was changed.",
    es: "No se han podido leer los ajustes de un módulo en este servidor, así que no se ha podido hacer. No se ha cambiado nada.",
  },
  "membership.write_contended": {
    en: "This change was not saved because the list of boxes changed at the same time.",
    es: "El cambio no se ha guardado porque la lista de servidores ha cambiado al mismo tiempo.",
    "ca-ES": "El canvi no s’ha desat perquè la llista de servidors ha canviat al mateix temps.",
  },
  "handover.request_invalid": {
    en: "The request to hand the work over to another box was not valid, so nothing was changed.",
    es: "La solicitud para pasar el trabajo a otro servidor no era válida, así que no se ha cambiado nada.",
    "ca-ES": "La sol·licitud de traspàs a un altre servidor no era vàlida i no s’ha canviat res.",
  },
  "handover.step_out_of_order": {
    en: "The handover is at a different stage, so this step cannot be taken now.",
    es: "El traspaso está en otra fase, así que este paso no se puede dar ahora.",
    "ca-ES": "El traspàs és en una altra fase i ara no es pot fer aquest pas.",
    "ca-ES-valencia": "El traspàs està en una altra fase i ara no es pot fer este pas.",
  },
  "handover.operation_conflict": {
    en: "This handover was already started with different details, so nothing was changed.",
    es: "Este traspaso ya se empezó con otros datos, así que no se ha cambiado nada.",
    "ca-ES": "Aquest traspàs ja s’havia iniciat amb altres dades i no s’ha canviat res.",
    "ca-ES-valencia": "Este traspàs ja s’havia iniciat amb altres dades i no s’ha canviat res.",
  },
  "handover.operation_in_progress": {
    en: "This request was refused because a handover is already in progress.",
    es: "La solicitud se ha rechazado porque ya hay un traspaso en curso.",
    "ca-ES": "S’ha rebutjat la sol·licitud perquè ja hi ha un traspàs en curs.",
    "ca-ES-valencia": "S’ha rebutjat la sol·licitud perquè ja hi ha un traspàs en curs.",
  },
  "handover.return_outstanding": {
    en: "The last handover is still waiting for the old main box to return its invoice records and working hours. Invoice records and working hours recorded after the copy used to start this main box stay only on the old box until returned.",
    es: "El último traspaso sigue esperando a que el servidor principal anterior devuelva sus registros de facturación y horas trabajadas. Los registros y las horas posteriores a la copia con la que empezó este servidor principal solo están en el servidor anterior hasta que se devuelvan.",
    "ca-ES":
      "L’últim traspàs encara espera que el servidor principal anterior retorni els registres de facturació i les hores treballades. Els registres i les hores posteriors a la còpia amb què es va iniciar aquest servidor principal només són al servidor anterior fins que es retornin.",
    "ca-ES-valencia":
      "L’últim traspàs encara espera que el servidor principal anterior retorne els registres de facturació i les hores treballades. Els registres i les hores posteriors a la còpia amb què es va iniciar este servidor principal només estan en el servidor anterior fins que es retornen.",
  },
  "handover.reset_loss_unaccepted": {
    en: "The old main box has not returned all its invoice records and working hours, so it was not asked to wipe itself.",
    es: "El servidor principal anterior no ha devuelto todos sus registros de facturación y horas trabajadas, así que no se le ha pedido que se borre.",
    "ca-ES":
      "El servidor principal anterior encara no ha retornat tots els registres de facturació i totes les hores treballades, i no se li ha demanat que s’esborri.",
    "ca-ES-valencia":
      "El servidor principal anterior encara no ha retornat tots els registres de facturació i totes les hores treballades, i no se li ha demanat que s’esborre.",
  },
  "handover.reset_not_previous_main": {
    en: "This main box did not take over directly from that old main box, so it cannot send it the wipe, and it was not asked to wipe itself.",
    es: "Este servidor principal no sustituyó directamente a ese servidor principal anterior, así que no puede enviarle el borrado y no se le ha pedido que se borre.",
    "ca-ES":
      "Aquest servidor principal no va substituir directament el servidor principal anterior, així que no li pot enviar l’ordre d’esborrament i no se li ha demanat que s’esborri.",
    "ca-ES-valencia":
      "Este servidor principal no va substituir directament el servidor principal anterior, així que no li pot enviar l’orde d’esborrament i no se li ha demanat que s’esborre.",
  },
  "handover.old_box_data_unavailable": {
    en: "That box is not listed as the old main box any more, so nothing was downloaded.",
    es: "Ese servidor ya no figura como el servidor principal anterior, así que no se ha descargado nada.",
    "ca-ES":
      "Aquest servidor ja no figura com a servidor principal anterior i no s’ha descarregat res.",
    "ca-ES-valencia":
      "Este servidor ja no figura com a servidor principal anterior i no s’ha descarregat res.",
  },
  "handover.old_box_data_wipe_ordered": {
    en: "The old main box has already been asked to wipe itself, so its data can no longer be downloaded from here.",
    es: "Ya se ha pedido al servidor principal anterior que se borre, así que sus datos ya no se pueden descargar desde aquí.",
    "ca-ES":
      "Ja s’ha demanat al servidor principal anterior que s’esborri. Les seves dades ja no es poden descarregar des d’aquí.",
    "ca-ES-valencia":
      "Ja s’ha demanat al servidor principal anterior que s’esborre. Les seues dades ja no es poden descarregar des d’ací.",
  },
  "handover.old_box_unreachable": {
    en: "This box could not reach the old main box, so nothing was downloaded.",
    es: "Este servidor no ha podido comunicarse con el servidor principal anterior, así que no se ha descargado nada.",
    "ca-ES":
      "Aquest servidor no s’ha pogut comunicar amb el servidor principal anterior i no s’ha descarregat res.",
    "ca-ES-valencia":
      "Este servidor no s’ha pogut comunicar amb el servidor principal anterior i no s’ha descarregat res.",
  },
  "handover.old_box_data_refused": {
    en: "The old main box did not send a file this box could check, so nothing was downloaded.",
    es: "El servidor principal anterior no ha enviado un archivo que este servidor pueda comprobar, así que no se ha descargado nada.",
    "ca-ES":
      "El servidor principal anterior no ha enviat cap fitxer que aquest servidor pugui comprovar i no s’ha descarregat res.",
    "ca-ES-valencia":
      "El servidor principal anterior no ha enviat cap fitxer que este servidor puga comprovar i no s’ha descarregat res.",
  },
  "handover.old_box_data_busy": {
    en: "Another download of the old main box's data is running, so nothing was downloaded this time.",
    es: "Ya hay otra descarga de los datos del servidor principal anterior en curso, así que esta vez no se ha descargado nada.",
    "ca-ES":
      "Ja hi ha una altra descàrrega de les dades del servidor principal anterior en curs. Aquesta vegada no s’ha descarregat res.",
    "ca-ES-valencia":
      "Ja hi ha una altra descàrrega de les dades del servidor principal anterior en curs. Esta vegada no s’ha descarregat res.",
  },
  "handover.old_box_data_too_large": {
    en: "The old main box's file is too large to pass on through this box, so nothing was downloaded.",
    es: "El archivo del servidor principal anterior es demasiado grande para pasarlo por este servidor, así que no se ha descargado nada.",
    "ca-ES":
      "El fitxer del servidor principal anterior és massa gran per enviar-lo a través d’aquest servidor i no s’ha descarregat res.",
    "ca-ES-valencia":
      "El fitxer del servidor principal anterior és massa gran per a enviar-lo a través d’este servidor i no s’ha descarregat res.",
  },
  "membership.node_not_replaced": {
    en: "That box is not listed as a replaced main box any more, so it was not asked to wipe itself.",
    es: "Ese servidor ya no figura como un servidor principal sustituido, así que no se le ha pedido que se borre.",
    "ca-ES":
      "Aquest servidor ja no figura com a servidor principal substituït. No se li ha demanat que s’esborri.",
    "ca-ES-valencia":
      "Este servidor ja no figura com a servidor principal substituït. No se li ha demanat que s’esborre.",
  },
  "handover.return_not_outstanding": {
    en: "No handover here is waiting for that box to return its invoice records and working hours, so nothing was changed.",
    es: "Ningún traspaso de este servidor está esperando a que ese servidor devuelva sus registros de facturación y horas trabajadas, así que no se ha cambiado nada.",
    "ca-ES":
      "Cap traspàs d’aquest servidor espera que aquell servidor retorni els registres de facturació i les hores treballades. No s’ha canviat res.",
    "ca-ES-valencia":
      "Cap traspàs d’este servidor espera que aquell servidor retorne els registres de facturació i les hores treballades. No s’ha canviat res.",
  },
  // A fault in Waitron: a box records one restriction, a repeat carries the same values, and nothing
  // rewrites one.
  "handover.restriction_conflict": {
    en: "This box has already recorded that it handed over its work, with different details, so the record was not changed. This is a fault in Waitron.",
    es: "Este servidor ya registró que pasó su trabajo a otro, con otros datos, así que el registro no se ha cambiado. Es un fallo de Waitron.",
    "ca-ES":
      "Aquest servidor ja ha registrat que ha traspassat el local, però amb altres dades. No s’ha modificat el registre. És un error de Waitron.",
    "ca-ES-valencia":
      "Este servidor ja ha registrat que ha traspassat el local, però amb altres dades. No s’ha modificat el registre. És un error de Waitron.",
  },
  "provisioning.database_ahead": {
    en: "The database contains changes this version of Waitron does not recognise.",
    es: "La base de datos contiene cambios que esta versión de Waitron no reconoce.",
  },
  "box.shutdown_in_progress": {
    en: "This box is paused for shutdown.",
    es: "Este servidor está en pausa para apagarse.",
  },
  "box.shutdown_spare_unchecked": {
    en: "Waitron could not confirm that the spare box received the final update.",
    es: "Waitron no pudo confirmar que el servidor de reserva recibió la última actualización.",
  },
  "box.shutdown_bucket_unchecked": {
    en: "Waitron could not confirm that your backup location received the final update.",
    es: "Waitron no pudo confirmar que la ubicación de la copia de seguridad recibió la última actualización.",
  },
  "box.shutdown_unavailable": {
    en: "Checked shutdown is unavailable. It requires the main box with Cloud off. It needs saved backups switched on with at least one destination, or a numbered backup key when there are no saved backup settings. If the venue has other boxes, there can only be one, and it must be a joined spare this box can reach. Checked shutdown cannot check a spare and a direct continuous copy together.",
    es: "El apagado con comprobación no está disponible. Requiere el servidor principal con Cloud desactivado. Necesita que las copias guardadas estén activadas y tengan al menos un destino, o una clave de copia numerada si no hay ajustes de copia guardados. Si el local tiene otros servidores, solo puede haber uno y tiene que ser un servidor de reserva vinculado y accesible desde este servidor. El apagado con comprobación no puede verificar a la vez un servidor de reserva y una copia continua directa.",
  },
  "handover.stepping_down": {
    en: "This box is handing over or has handed over the venue, so it refused this action.",
    es: "Este servidor está traspasando el local o ya lo ha traspasado, así que ha rechazado esta acción.",
    "ca-ES":
      "Aquest servidor està traspassant el servei del local o ja l’ha traspassat. Per això ha rebutjat l’acció.",
    "ca-ES-valencia":
      "Este servidor està traspassant el servici del local o ja l’ha traspassat. Per això ha rebutjat l’acció.",
  },
  "handover.known_handover": {
    en: "This box has already handed over the venue.",
    es: "Este servidor ya ha traspasado el local.",
    "ca-ES": "Aquest servidor ja ha traspassat el local.",
    "ca-ES-valencia": "Este servidor ja ha traspassat el local.",
  },
  "handover.peer_unknown": {
    en: "The sending box is not trusted for this request.",
    es: "El servidor que envía la solicitud no está autorizado para hacerla.",
    "ca-ES": "El servidor que ha enviat la sol·licitud no està autoritzat a fer-la.",
    "ca-ES-valencia": "El servidor que ha enviat la sol·licitud no està autoritzat a fer-la.",
  },
  "handover.not_stepped_down": {
    en: "The old box has not confirmed that it stopped for this handover.",
    es: "El servidor antiguo no ha confirmado que se haya detenido para este traspaso.",
  },
  "handover.operation_unknown": {
    en: "That box has no record of this handover.",
    es: "Ese servidor no tiene constancia de este traspaso.",
    "ca-ES": "Aquest servidor no té constància del traspàs.",
    "ca-ES-valencia": "Este servidor no té constància del traspàs.",
  },
  "handover.final_copy_changed": {
    en: "The old box’s venue data changed after its final copy was made. Another copy is being requested.",
    es: "Los datos del local en el servidor antiguo han cambiado después de hacer su copia final. Se está solicitando otra copia.",
  },
  "handover.source_unreachable": {
    en: "This box could not complete this handover step. It retries by itself.",
    es: "Este servidor no ha podido completar este paso del traspaso. Lo reintenta solo.",
  },
  "handover.not_a_spare": {
    en: "This box is not a spare and cannot accept this handover.",
    es: "Este servidor no es de reserva y no puede aceptar este traspaso.",
    "ca-ES": "Aquest servidor no és de reserva i no pot acceptar el traspàs.",
    "ca-ES-valencia": "Este servidor no és de reserva i no pot acceptar el traspàs.",
  },
  "handover.promotion_running": {
    en: "This box is being made the main box right now, so it did not accept this handover. Nothing was changed.",
    es: "Este servidor está pasando a ser el servidor principal en este momento, así que no ha aceptado el traspaso. No se ha cambiado nada.",
    "ca-ES":
      "Aquest servidor està passant a ser el servidor principal i no ha acceptat el traspàs. No s’ha canviat res.",
    "ca-ES-valencia":
      "Este servidor està passant a ser el servidor principal i no ha acceptat el traspàs. No s’ha canviat res.",
  },
  "handover.membership_mismatch": {
    en: "The boxes disagree about the venue or its list of boxes, or the sender is not listed as main.",
    es: "Los servidores no coinciden en el local o en su lista de servidores, o el remitente no figura como principal.",
    "ca-ES":
      "Els servidors no coincideixen sobre quin és el local o quins servidors hi ha a la llista, o bé el servidor que ha enviat la sol·licitud no hi figura com a principal.",
    "ca-ES-valencia":
      "Els servidors no coincidixen sobre quin és el local o quins servidors hi ha en la llista, o bé el servidor que ha enviat la sol·licitud no hi figura com a principal.",
  },
  "handover.not_main_box": {
    en: "This box is not the main box.",
    es: "Este servidor no es el principal.",
    "ca-ES": "Aquest servidor no és el principal.",
    "ca-ES-valencia": "Este servidor no és el principal.",
  },
  "handover.venue_not_supported": {
    en: "This venue’s way of filing invoices does not support handover yet.",
    es: "La forma de presentar facturas de este local aún no admite el traspaso.",
    "ca-ES": "La manera com aquest local presenta les factures encara no admet el traspàs.",
    "ca-ES-valencia": "La manera com este local presenta les factures encara no admet el traspàs.",
  },
  "handover.destination_not_spare": {
    en: "That box is not listed as a spare.",
    es: "Ese servidor no figura como reserva.",
    "ca-ES": "El servidor triat no figura com a servidor de reserva.",
    "ca-ES-valencia": "El servidor triat no figura com a servidor de reserva.",
  },
  "handover.destination_not_joined": {
    en: "That spare has not finished joining this venue.",
    es: "Ese servidor de reserva no ha terminado de unirse a este local.",
    "ca-ES": "Aquest servidor de reserva encara no s’ha acabat d’incorporar al local.",
    "ca-ES-valencia": "Este servidor de reserva encara no s’ha acabat d’incorporar al local.",
  },
  "handover.destination_unaddressable": {
    en: "The spare has no separate address on this box’s list.",
    es: "El servidor de reserva no tiene una dirección propia en la lista de este servidor.",
    "ca-ES": "El servidor de reserva no té cap adreça pròpia a la llista d’aquest servidor.",
    "ca-ES-valencia":
      "El servidor de reserva no té cap adreça pròpia en la llista d’este servidor.",
  },
  "handover.destination_unreachable": {
    en: "The spare did not give a verifiable answer.",
    es: "El servidor de reserva no ha dado una respuesta verificable.",
    "ca-ES": "El servidor de reserva no ha donat cap resposta que es pugui verificar.",
    "ca-ES-valencia": "El servidor de reserva no ha donat cap resposta que es puga verificar.",
  },
  "handover.restarted_before_stepdown": {
    en: "This handover was cancelled before this box handed over.",
    es: "Este traspaso se canceló antes de que este servidor cediera el local.",
    "ca-ES": "El traspàs s’ha cancel·lat abans que aquest servidor traspassés el local.",
    "ca-ES-valencia": "El traspàs s’ha cancel·lat abans que este servidor traspassara el local.",
  },
  "handover.superseded_during_start": {
    en: "Another box took over or the venue’s list of boxes changed.",
    es: "Otro servidor ha pasado a llevar el local o ha cambiado la lista de servidores.",
    "ca-ES": "Un altre servidor ha pres el relleu o la llista de servidors ha canviat.",
    "ca-ES-valencia": "Un altre servidor ha pres el relleu o la llista de servidors ha canviat.",
  },
  "handover.membership_changed": {
    en: "The venue’s details or its list of boxes changed during this handover.",
    es: "Los datos del local o su lista de servidores han cambiado durante el traspaso.",
    "ca-ES": "Durant el traspàs han canviat les dades del local o la llista de servidors.",
    "ca-ES-valencia": "Durant el traspàs han canviat les dades del local o la llista de servidors.",
  },
  "handover.backup_settings_differ": {
    en: "The spare does not hold this box's backup settings, so it did not accept the handover. This box keeps selling, and sends the spare its settings by itself.",
    es: "El servidor de reserva no tiene los ajustes de copia de seguridad de este servidor, así que no ha aceptado el traspaso. Este servidor sigue vendiendo y le envía sus ajustes solo.",
    "ca-ES":
      "El servidor de reserva no té els ajustos de les còpies de seguretat d’aquest servidor i no ha acceptat el traspàs. Aquest servidor continua fent vendes i li envia els ajustos automàticament.",
    "ca-ES-valencia":
      "El servidor de reserva no té els ajustos de les còpies de seguretat d’este servidor i no ha acceptat el traspàs. Este servidor continua fent vendes i li envia els ajustos automàticament.",
  },
  "handover.modules_differ": {
    en: "The two boxes have different software or enabled modules.",
    es: "Los dos servidores tienen programas o módulos activados distintos.",
    "ca-ES": "Els dos servidors tenen programari o mòduls activats diferents.",
    "ca-ES-valencia": "Els dos servidors tenen programari o mòduls activats diferents.",
  },
  "handover.key_ring_mismatch": {
    en: "The spare has a missing or different encryption key needed for this venue.",
    es: "Al servidor de reserva le falta una clave de cifrado necesaria para este local o tiene una distinta.",
    "ca-ES":
      "Al servidor de reserva li falta una clau de xifratge necessària per a aquest local o en té una de diferent.",
    "ca-ES-valencia":
      "Al servidor de reserva li falta una clau de xifratge necessària per a este local o en té una de diferent.",
  },
  "handover.source_check_failed": {
    en: "This box could not verify the venue data for handover. Sales continue here.",
    es: "Este servidor no ha podido verificar los datos del local para el traspaso. Las ventas continúan aquí.",
    "ca-ES":
      "Aquest servidor no ha pogut verificar les dades del local per al traspàs. Les vendes continuen aquí.",
    "ca-ES-valencia":
      "Este servidor no ha pogut verificar les dades del local per al traspàs. Les vendes continuen ací.",
  },
  "handover.settings_unreadable": {
    en: "This box could not read the settings needed for handover.",
    es: "Este servidor no ha podido leer los ajustes necesarios para el traspaso.",
    "ca-ES": "Aquest servidor no ha pogut llegir els ajustos necessaris per al traspàs.",
    "ca-ES-valencia": "Este servidor no ha pogut llegir els ajustos necessaris per al traspàs.",
  },
  "handover.destination_settings_unreadable": {
    en: "The spare could not read the settings needed for handover.",
    es: "El servidor de reserva no ha podido leer los ajustes necesarios para el traspaso.",
    "ca-ES": "El servidor de reserva no ha pogut llegir els ajustos necessaris per al traspàs.",
    "ca-ES-valencia":
      "El servidor de reserva no ha pogut llegir els ajustos necessaris per al traspàs.",
  },
  "handover.settings_changed": {
    en: "This box’s settings changed during the handover.",
    es: "Los ajustes de este servidor han cambiado durante el traspaso.",
    "ca-ES": "Els ajustos d’aquest servidor han canviat durant el traspàs.",
    "ca-ES-valencia": "Els ajustos d’este servidor han canviat durant el traspàs.",
  },
  "handover.indicator_untrusted": {
    en: "The final copy’s description could not be verified as coming from the old box.",
    es: "No se ha podido verificar que la descripción de la copia final venga del servidor antiguo.",
  },
  "handover.copy_mismatch": {
    en: "This copy has not been confirmed for this handover. A controlled handover fetches it again. After an emergency restart, the switch page checks the copy again; a changed copy cannot start a saved switch.",
    es: "Esta copia no está confirmada para este traspaso. Un traspaso controlado vuelve a pedirla. Tras reiniciar durante una emergencia, la página de cambio vuelve a comprobar la copia; una copia que haya cambiado no puede iniciar un cambio guardado.",
  },
  "handover.copy_damaged": {
    en: "This copy failed its database check. A controlled handover requests another copy, but that cannot repair invalid data on the old box.",
    es: "Esta copia no ha superado la comprobación de su base de datos. Un traspaso controlado pide otra copia, pero eso no repara datos inválidos en el servidor antiguo.",
  },
  "handover.chain_broken": {
    en: "The records in this copy failed their check, so this box has not taken over.",
    es: "Los registros de esta copia no han superado su comprobación, así que este servidor no ha tomado el relevo.",
  },
  "handover.preparation_state_too_large": {
    en: "The saved module preparations leave too little room to accept this handover. This is a fault in Waitron; retrying the same copy will not make that file smaller.",
    es: "Los preparativos de módulos guardados dejan demasiado poco espacio para aceptar este traspaso. Es un fallo de Waitron; reintentar con la misma copia no reduce ese archivo.",
  },
  "handover.summary_mismatch": {
    en: "The copy’s contents do not match the old box’s description. Repeating the check does not repair that copy.",
    es: "El contenido de la copia no coincide con la descripción del servidor antiguo. Repetir la comprobación no repara esa copia.",
  },
  "handover.summary_unreadable": {
    en: "This box could not read the copy’s contents to check them.",
    es: "Este servidor no ha podido leer el contenido de la copia para comprobarlo.",
  },
  "handover.copy_lacks_destination": {
    en: "This copy has no usable record of this spare. A controlled handover needs a spare that has finished joining.",
    es: "Esta copia no tiene un registro válido de este servidor de reserva. Un traspaso controlado requiere un servidor de reserva que haya terminado de unirse.",
  },
  "handover.authoriser_not_permitted": {
    en: "The person who authorised this handover lacks Manage boxes permission in this copy.",
    es: "La persona que autorizó este traspaso no tiene permiso de Gestionar servidores en esta copia.",
  },
  "handover.preparation_state_unusable": {
    en: "This box cannot read or add to its module preparation file, so it has not placed the accepted copy. This is a fault in Waitron or this box’s disk.",
    es: "Este servidor no puede leer o ampliar su archivo de preparación de módulos, así que no ha colocado la copia aceptada. Es un fallo de Waitron o del disco de este servidor.",
  },
  "handover.placement_failed": {
    en: "This box could not put the copy of the venue it accepted in place. The copy is kept.",
    es: "Este servidor no pudo poner en su sitio la copia del local que aceptó. La copia se conserva.",
  },
  "handover.placement_no_room": {
    en: "This box's disk has no room for the copy of the venue it accepted: it needs room for one more whole copy. The copy is kept.",
    es: "El disco de este servidor no tiene sitio para la copia del local que aceptó: necesita sitio para otra copia entera. La copia se conserva.",
  },
  "handover.no_room_at_offer": {
    en: "The spare could not confirm room for two whole copies of the venue plus space kept free so the box can start. This attempt has ended while the main box keeps selling.",
    es: "El servidor de reserva no ha podido confirmar sitio para dos copias enteras del local y el espacio que se mantiene libre para que el servidor pueda arrancar. Este intento ha terminado y el servidor principal sigue vendiendo.",
    "ca-ES":
      "El servidor de reserva no ha pogut confirmar que hi caben dues còpies senceres del local, a més de l’espai que ha de quedar lliure perquè pugui arrencar. Aquest intent s’ha acabat i el servidor principal continua fent vendes.",
    "ca-ES-valencia":
      "El servidor de reserva no ha pogut confirmar que hi caben dues còpies senceres del local, a més de l’espai que ha de quedar lliure perquè puga arrancar. Este intent s’ha acabat i el servidor principal continua fent vendes.",
  },
  "handover.no_room_to_place": {
    en: "This box's disk has no room to put the accepted copy of the venue in place. It asks the old box to give up filing once there is room. The old box stays stopped.",
    es: "El disco de este servidor no tiene sitio para poner en su sitio la copia aceptada del local. Pedirá al servidor antiguo que ceda el envío de registros cuando haya sitio. El servidor antiguo sigue detenido.",
  },
  "handover.accepted_copy_missing": {
    en: "The accepted copy is no longer on this box’s disk. This is a fault in Waitron or this box’s disk.",
    es: "La copia aceptada ya no está en el disco de este servidor. Es un fallo de Waitron o del disco de este servidor.",
  },
  "handover.source_no_longer_main": {
    en: "This box's list of boxes no longer has the old box as the main box, so this box has not taken over from it.",
    es: "La lista de servidores de este servidor ya no tiene al servidor antiguo como servidor principal, así que este servidor no ha asumido sus funciones.",
  },
  "handover.relinquishment_invalid": {
    en: "The old box's answer did not hand filing to this box for the copy it accepted, so this box has not taken over. It keeps asking the old box.",
    es: "La respuesta del servidor antiguo no le cede a este servidor el envío de registros de la copia que aceptó, así que este servidor no ha asumido el envío. Sigue preguntando al servidor antiguo.",
  },
  "handover.summary_failed": {
    en: "The old box could not read part of the venue's data from its final copy, so it sent neither the copy nor its description. Its venue data is unchanged. Asking again makes it take a new copy and read that.",
    es: "El servidor antiguo no ha podido leer parte de los datos del local en su copia final, así que no ha enviado ni la copia ni su descripción. Sus datos del local no han cambiado. Si se vuelve a pedir, hará una copia nueva y la leerá.",
  },
  "handover.indicator_mismatch": {
    en: "The final copy’s description cannot be read or does not match this handover.",
    es: "La descripción de la copia final no se puede leer o no corresponde a este traspaso.",
  },
  "handover.copy_check_failed": {
    en: "This box could not finish checking the copy, so it has not taken over. A controlled handover retries by itself.",
    es: "Este servidor no ha podido terminar de comprobar la copia, así que no ha tomado el relevo. Un traspaso controlado lo reintenta solo.",
  },
  "handover.source_still_answering": {
    en: "The old box still answers. Before activation, it must be off or confirm that this box replaces it.",
    es: "El servidor antiguo sigue respondiendo. Antes de activar, debe estar apagado o confirmar que este servidor lo sustituye.",
  },
  "handover.source_not_established": {
    en: "The old box's status could not be established.",
    es: "No se ha podido determinar el estado del servidor antiguo.",
  },
  "handover.controlled_unresolved": {
    en: "This box has an unfinished handover that an emergency switch cannot replace.",
    es: "Este servidor tiene un traspaso sin terminar que un cambio de emergencia no puede sustituir.",
  },
  "alert.not_found": {
    en: "This alert no longer exists.",
    es: "Este aviso ya no existe.",
  },
  "fiscal.not_filing": {
    en: "This box does not send records to the tax agency.",
    es: "Este servidor no envía registros a Hacienda.",
  },
  "fiscal.awaiting_certificate": {
    en: "No record can be sent until the tax agency's certificate is installed. Install it in Venue settings.",
    es: "No se puede enviar ningún registro hasta que se instale el certificado de la AEAT. Instálalo en Ajustes del local.",
  },
  "storage.disk_full": {
    en: "Not saved: the box is out of disk space.",
    es: "No se ha guardado: el servidor no tiene espacio en disco.",
  },
  "clock.unusable": {
    en: "Not recorded: the box's clock is wrong.",
    es: "No se ha registrado: la hora del servidor es incorrecta.",
  },
  "clock.unconfirmed": {
    en: "Not recorded: the box is waiting for its time to be confirmed.",
    es: "No se ha registrado: el servidor espera a que se confirme su hora.",
    "ca-ES": "No s’ha registrat: el servidor espera que es confirmi l’hora.",
    "ca-ES-valencia": "No s’ha registrat: el servidor espera que es confirme l’hora.",
  },
  "clock.check_expired": {
    en: "The check took too long.",
    es: "La comprobación ha tardado demasiado.",
  },
  "clock.set_refused": {
    en: "The box's clock was not set.",
    es: "No se ha puesto en hora el servidor.",
  },
  "clock.set_failed": {
    en: "The box could not set its clock.",
    es: "El servidor no ha podido poner su reloj en hora.",
  },
  "theme.name_taken": {
    en: "A theme with this name already exists.",
    es: "Ya existe un tema con este nombre.",
    "ca-ES": "Ja hi ha un tema amb aquest nom.",
    "ca-ES-valencia": "Ja hi ha un tema amb este nom.",
  },
  "theme.not_found": {
    en: "This theme no longer exists.",
    es: "Este tema ya no existe.",
    "ca-ES": "Aquest tema ja no existeix.",
    "ca-ES-valencia": "Este tema ja no existix.",
  },
  "server.internal": {
    en: "Request unsuccessful, please try again.",
    es: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    "ca-ES": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  },
};

export const SET_MENU_FIELDS: Record<string, { en: string; es: string }> = {
  setPrice: {
    en: "Enter a set-menu price from 0.00 to 10,000.00.",
    es: "Indica un precio entre 0,00 y 10.000,00 para el menú.",
  },
  surcharge: {
    en: "Enter a surcharge from 0.00 to 10,000.00.",
    es: "Indica un suplemento de 0,00 a 10.000,00.",
  },
  lines: {
    en: "A set menu can have up to 20 inclusion lines. Combine courses in one line or remove a line.",
    es: "Un menú puede tener hasta 20 líneas. Combina varios órdenes de plato en una línea o elimina una.",
  },
  count: {
    en: "Enter a whole number from 1 to 99.",
    es: "Indica un número entero del 1 al 99.",
  },
  courseId: {
    en: "Choose a course that is still available.",
    es: "Elige un orden de plato que siga disponible.",
  },
  courseIds: {
    en: "Choose at least one available course and select each course only once per line.",
    es: "Elige al menos un orden de plato disponible. Selecciona cada uno solo una vez por línea.",
  },
  variants: {
    en: "Reload the dish and review the choices for its current variants.",
    es: "Vuelve a cargar el plato y revisa las opciones de sus variantes actuales.",
  },
};

registerCodeMessages(CODE_MESSAGES);

export const TAKEAWAY_VAT_WORDS: Readonly<NameTable> = {
  changed_to: {
    en: "Its takeaway VAT changed to {rate} while you were editing.",
    es: "Su IVA para llevar cambió a {rate} mientras lo editabas.",
    "ca-ES": "L’IVA per emportar ha canviat a {rate} mentre l’editaves.",
    "ca-ES-valencia": "L’IVA per a emportar ha canviat a {rate} mentres l’editaves.",
  },
  changed_to_product: {
    en: "Its takeaway VAT changed to its product's rate while you were editing.",
    es: "Su IVA para llevar pasó a ser el de su producto mientras lo editabas.",
    "ca-ES": "L’IVA per emportar ha passat a ser el del producte mentre l’editaves.",
    "ca-ES-valencia": "L’IVA per a emportar ha passat a ser el del producte mentres l’editaves.",
  },
  own_rate_before_today: {
    en: "This variant had a takeaway VAT rate of its own before today, so it keeps one. Its product's current rate is {rate}.",
    es: "Esta variante tenía un IVA para llevar propio antes de hoy, así que lo conserva. El tipo actual de su producto es del {rate}.",
    "ca-ES":
      "La variant conserva l’IVA per emportar propi perquè ja el tenia abans d’avui. L’IVA actual del seu producte és {rate}.",
    "ca-ES-valencia":
      "La variant conserva l’IVA per a emportar propi perquè ja el tenia abans de hui. L’IVA actual del seu producte és {rate}.",
  },
  change_started: {
    en: "That change has already started, so it can no longer be removed.",
    es: "Ese cambio ya ha empezado, así que ya no se puede quitar.",
    "ca-ES": "El canvi ja ha començat i no es pot treure.",
    "ca-ES-valencia": "El canvi ja ha començat i no es pot traure.",
  },
  scheduled_changes: {
    en: "This variant has takeaway VAT changes scheduled, so it keeps a rate of its own.",
    es: "Esta variante tiene cambios de IVA para llevar programados, así que conserva un IVA propio.",
    "ca-ES": "La variant conserva un IVA per emportar propi perquè té canvis programats.",
    "ca-ES-valencia":
      "La variant conserva un IVA per a emportar propi perquè té canvis programats.",
  },
};

function takeawayVatWords(key: string, locale: string, rate = ""): string {
  const percent = rate ? vatRateText(rate, locale) : "";
  return pickLocale(TAKEAWAY_VAT_WORDS[key]!, locale).replace("{rate}", () => percent);
}

export { codeOf };

/** The field a refusal belongs beside, by what the error carries (packages/menu/src/errors.ts):
 * `menu_section.translation_required` names a language, `menu_section.invalid` a field. */
export function fieldOf(error: unknown): string {
  const params = (error as { params?: { field?: unknown; language?: unknown } }).params;
  if (codeOf(error) === "menu_section.translation_required" && typeof params?.language === "string")
    return `names-${params.language}`;
  return typeof params?.field === "string" ? params.field : "_form";
}

/** The words' values a refusal carries, for `codeMessage`. */
export const paramsOf = (error: unknown) =>
  (error as { params?: Parameters<typeof codeMessage>[2] } | null)?.params;

export function codeMessage(
  code: string,
  locale: string = currentLocale(),
  params?: {
    reason?: unknown;
    field?: unknown;
    name?: unknown;
    count?: unknown;
    seconds?: unknown;
    kind?: unknown;
    freeBytes?: unknown;
    neededBytes?: unknown;
    writtenBytes?: unknown;
    primaryAt?: unknown;
    standbyAt?: unknown;
    limit?: unknown;
    address?: unknown;
    rate?: unknown;
    productRate?: unknown;
  },
): string {
  if (code === "product.takeaway_vat_changed" && params && "rate" in params) {
    if (typeof params.rate === "string") return takeawayVatWords("changed_to", locale, params.rate);
    if (params.rate === null) return takeawayVatWords("changed_to_product", locale);
  }
  if (code === "product.takeaway_vat_history") {
    if (params?.reason === "own_rate_before_today" && typeof params.productRate === "string")
      return takeawayVatWords("own_rate_before_today", locale, params.productRate);
    if (params?.reason === "scheduled_changes")
      return takeawayVatWords("scheduled_changes", locale);
  }
  if (code === "product.takeaway_vat_change_gone" && params?.reason === "started")
    return takeawayVatWords("change_started", locale);
  if (
    code === "mirror.clocks_apart" &&
    typeof params?.primaryAt === "string" &&
    typeof params.standbyAt === "string"
  )
    return registeredCodeMessage(code, locale)
      .replace("{primaryAt}", formatRecentMinute(params.primaryAt))
      .replace("{standbyAt}", formatRecentMinute(params.standbyAt));
  if (code === "passkey.wrong_address" && typeof params?.address === "string")
    return registeredCodeMessage(code, locale).replace("{address}", () => params.address as string);
  if (code === "mirror.membership_full" && typeof params?.limit === "number")
    return registeredCodeMessage(code, locale).replace("{limit}", String(params.limit));
  if (
    code === "printer.bluetooth_command_busy" &&
    typeof params?.seconds === "number" &&
    (params.kind === "pair" || params.kind === "forget")
  ) {
    const operation = pickLocale(
      {
        en: params.kind === "pair" ? "Pairing" : "Unpairing",
        es: params.kind === "pair" ? "El emparejamiento" : "La desvinculación",
        "ca-ES": params.kind === "pair" ? "L’aparellament" : "El desemparellament",
      },
      locale,
    );
    return pickLocale(
      {
        en: "{operation} is still running. Its request expires in about {seconds} seconds.",
        es: "{operation} sigue en curso. La solicitud vence en unos {seconds} segundos.",
        "ca-ES":
          "{operation} encara està en curs i la sol·licitud caduca d’aquí a uns {seconds} segons.",
        "ca-ES-valencia":
          "{operation} encara està en curs i la sol·licitud caduca d’ací a uns {seconds} segons.",
      },
      locale,
    )
      .replace("{operation}", operation)
      .replace("{seconds}", String(params.seconds));
  }
  if (code === "tax_office.space_low")
    return registeredCodeMessage(code, locale)
      .replace("{free}", formatBytes(params?.freeBytes, locale))
      .replace("{needed}", formatBytes(params?.neededBytes, locale));
  if (code === "tax_office.space_ran_out")
    return registeredCodeMessage(code, locale).replace(
      "{written}",
      formatBytes(params?.writtenBytes, locale),
    );
  if (
    code === "set_menu.invalid" &&
    typeof params?.field === "string" &&
    Object.hasOwn(SET_MENU_FIELDS, params.field)
  )
    return pickLocale(SET_MENU_FIELDS[params.field]!, locale);
  if (
    code === "set_menu.not_publishable" &&
    typeof params?.name === "string" &&
    typeof params.count === "number"
  ) {
    const { name, count } = params;
    return pickLocale(
      {
        en: `${name} has ${count} ${count === 1 ? "problem" : "problems"}.`,
        es: `${name} tiene ${count} ${count === 1 ? "problema" : "problemas"}.`,
      },
      locale,
    );
  }
  if (code === "unit.name_taken" && typeof params?.name === "string") {
    const { name } = params;
    return pickLocale(
      { en: `Another unit is already called ${name}.`, es: `Ya hay otra unidad llamada ${name}.` },
      locale,
    );
  }
  if (code === "venue.time_zone_not_ready") return zoneAdmissionMessage(params?.reason, locale);
  if (code === "receipt.language_orders_open" && typeof params?.count === "number")
    return ordersOpenMessage(params.count, locale);
  return registeredCodeMessage(code, locale);
}

export function allergenRefusalText(error: unknown): string {
  const params = (error as { params?: { code?: unknown } }).params;
  return codeOf(error) === "allergen.kinds_required" && params?.code === "nuts"
    ? t("allergen.choose_nuts")
    : codeMessage(codeOf(error));
}

function zoneAdmissionMessage(reason: unknown, locale: string): string {
  const key =
    reason === "missing" || reason === "invalid"
      ? "venue.time_zone_confirm"
      : reason === "restart_required"
        ? "venue.time_zone_restart"
        : "venue.time_zone_wait";
  return pickLocale({ en: en[key], es: es[key] }, locale);
}

function ordersOpenMessage(count: number, locale: string): string {
  const key = count === 1 ? "receipts.language_orders_open_one" : "receipts.language_orders_open";
  return t(key, locale).replace("{count}", String(count));
}
