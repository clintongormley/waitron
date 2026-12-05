import {
  codeMessage as registeredCodeMessage,
  codeOf,
  registerCodeMessages,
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
    en: "Turn off all card providers before turning Payments off. Open Card providers and remove or unpair each provider's readers first.",
    es: "Desactiva todos los proveedores de tarjeta antes de desactivar Pagos. Abre Proveedores de tarjeta y elimina o desvincula sus lectores primero.",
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
    en: "A box administrator must sign in to load or decide a recovery request.",
    es: "Debe iniciar sesión un administrador del servidor para cargar o decidir una solicitud de recuperación.",
  },
  "cloud.owner_recovery_not_available": {
    en: "Owner recovery is not available in Cloud yet. Load requests again later.",
    es: "La recuperación de propietarios aún no está disponible en Cloud. Vuelve a cargar las solicitudes más tarde.",
  },
  "cloud.unavailable": {
    en: "Waitron could not reach Cloud or verify its reply. Try again.",
    es: "Waitron no pudo conectar con Cloud o verificar su respuesta. Vuelve a intentarlo.",
  },
  "cloud.tunnel_unavailable": {
    en: "The staff tunnel could not be configured on this box. Check its tunnel configuration and refresh status to try again.",
    es: "No se pudo configurar el túnel del personal en este servidor. Revisa su configuración del túnel y actualiza el estado para volver a intentarlo.",
  },
  "cloud.tunnel_conflict": {
    en: "This tunnel setup conflicts with a connection already saved in Cloud. Automatic attempts have stopped. You can stop Cloud access here; local trading continues.",
    es: "Esta configuración del túnel entra en conflicto con una conexión ya guardada en Cloud. Los intentos automáticos se han detenido. Puedes detener el acceso a Cloud aquí; las ventas locales siguen funcionando.",
  },
  "cloud.tunnel_plan_required": {
    en: "Remote access needs a Cloud plan that includes it. Start the venue’s free trial in Waitron Cloud Billing.",
    es: "El acceso remoto requiere un plan de Cloud que lo incluya. Inicia la prueba gratuita del local en Facturación de Waitron Cloud.",
  },
  "cloud.tunnel_refused": {
    en: "Waitron Cloud refused remote access for this box. Open Waitron Cloud to check the box’s connection.",
    es: "Waitron Cloud rechazó el acceso remoto para este servidor. Abre Waitron Cloud para revisar la conexión del servidor.",
  },
  "cloud.request_unavailable": {
    en: "This request is unavailable. Start again to get a new code.",
    es: "Esta solicitud no está disponible. Empieza de nuevo para obtener otro código.",
  },
  "cloud.state_invalid": {
    en: "The saved Cloud connection cannot be read. Check this box’s Cloud configuration.",
    es: "No se puede leer la conexión Cloud guardada. Revisa la configuración Cloud de este servidor.",
  },
  "cloud.binding_conflict": {
    en: "The connection details changed or the previous request is still active. Check the connection before trying again.",
    es: "Los datos de conexión han cambiado o la solicitud anterior sigue activa. Comprueba la conexión antes de volver a intentarlo.",
  },
  "cloud.busy": {
    en: "A connection operation is in progress. Wait a moment and try again.",
    es: "Hay una operación de conexión en curso. Espera un momento y vuelve a intentarlo.",
  },
  "cloud.not_primary": {
    en: "Open this page on your serving primary box to connect the venue.",
    es: "Abre esta página en el servidor principal activo para conectar el local.",
  },
  "cloud.not_configured": {
    en: "This box is not connected to Waitron Cloud",
    es: "Este servidor no está conectado a Waitron Cloud",
  },
  "cloud.request_invalid": {
    en: "Check the connection details and try again.",
    es: "Revisa los datos de conexión y vuelve a intentarlo.",
  },
  "cloud.request_not_found": {
    en: "This box has no Cloud connection request waiting to finish. Choose Connect to Cloud to start again.",
    es: "Este servidor no tiene ninguna solicitud de conexión con Cloud pendiente de terminar. Elige Conectar con Cloud para empezar de nuevo.",
  },
  "cloud.replacement_not_restored": {
    en: "Finish restoring and reporting the approved Cloud snapshot on this box, then request reconnection.",
    es: "Termina la restauración de la instantánea aprobada de Cloud en este servidor y comunícala antes de solicitar la reconexión.",
  },
  "cloud.replacement_state_invalid": {
    en: "The saved Cloud reconnection request on this box cannot be read. Choose “Get a fresh reconnection request” to set it aside and ask Cloud for a new one; the Cloud owner then approves it as before.",
    es: "No se puede leer la solicitud guardada de reconexión con Cloud de este servidor. Elige «Obtener una nueva solicitud de reconexión» para apartarla y pedir una nueva a Cloud; después, el propietario de Cloud la aprueba como antes.",
  },
  "cloud.replacement_refused": {
    en: "Cloud refused the replacement request. Check the approved recovery and old installation in Cloud, then check reconnection here.",
    es: "Cloud rechazó la solicitud de sustitución. Comprueba la recuperación aprobada y la instalación anterior en Cloud, y después comprueba la reconexión aquí.",
  },

  "business_day.clock_invalid": {
    en: "The venue’s business-day clock cannot be read.",
    es: "No se puede leer el reloj del día del local.",
  },
  "venue.business_day_invalid": {
    en: "Check the start time.",
    es: "Revisa la hora de inicio.",
  },
  "venue.business_day_changed": {
    en: "The business-day clock changed. Reopen the editor.",
    es: "El inicio del día ha cambiado. Vuelve a abrir el editor.",
  },
  "venue.business_day_locked": { en: "This change is locked.", es: "Este cambio está bloqueado." },
  "venue.business_day_hours_conflict": {
    en: "Review conflicting opening hours first.",
    es: "Revisa primero los horarios incompatibles.",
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
    en: "This category no longer exists. Refresh the list.",
    es: "Esta categoría ya no existe. Actualiza la lista.",
  },
  "category.invalid": {
    en: "Enter a name for the category.",
    es: "Introduce un nombre para la categoría.",
  },
  "category.parent_cycle": {
    en: "Choose a parent outside this category and its descendants.",
    es: "Elige una categoría superior fuera de esta categoría y sus descendientes.",
  },
  "category.name_taken": {
    en: "Another category in the same place already has this name.",
    es: "Otra categoría en el mismo lugar ya tiene este nombre.",
  },
  "category.contents_changed": {
    en: "What these categories hold has changed, so nothing was deleted. Check the new counts and try again.",
    es: "Lo que contienen estas categorías ha cambiado, así que no se ha eliminado nada. Revisa las nuevas cifras y vuelve a intentarlo.",
  },
  "menu_section.not_found": {
    en: "This section, or the item in it, no longer exists. Refresh the list.",
    es: "Esta sección, o el elemento que contiene, ya no existe. Actualiza la lista.",
  },
  "menu_section.invalid": {
    en: "Check the section's details or the position you chose, and try again.",
    es: "Revisa los datos de la sección o la posición elegida y vuelve a intentarlo.",
  },
  "menu_section.translation_required": {
    en: "Add the section's customer-facing name in the main language, or remove the customer-facing names.",
    es: "Añade el nombre de la sección para el cliente en el idioma principal, o quita los nombres para el cliente.",
  },
  "menu_section.member_cycle": {
    en: "A section cannot contain itself, directly or through another section.",
    es: "Una sección no puede contenerse a sí misma, ni directamente ni a través de otra sección.",
  },
  "menu_section.member_duplicate": {
    en: "This list already contains that item.",
    es: "Esta lista ya contiene ese elemento.",
  },
  "menu_section.wrong_role": {
    en: "A menu's own list cannot be used this way.",
    es: "La lista propia de una carta no se puede usar de esta forma.",
  },
  "menu_section.membership_invalid": {
    en: "Some of the chosen items cannot be used. Refresh the list and try again.",
    es: "Algunos de los elementos elegidos no se pueden usar. Actualiza la lista e inténtalo de nuevo.",
  },
  "menu.reset_required": {
    en: "This venue has a menu in an unsupported format. Reset the venue before using menus.",
    es: "Este local tiene una carta en un formato no compatible. Restablece el local antes de usar las cartas.",
  },
  "menu.shortcut_unreachable": {
    en: "Only products and sections that are on this menu can be shortcuts on its Device Home Page.",
    es: "Solo los productos y secciones que están en esta carta pueden ser accesos directos en su pantalla inicial.",
  },
  "menu.clashes_unresolved": {
    en: "Resolve the price clashes before publishing this menu.",
    es: "Resuelve los conflictos de precio antes de publicar esta carta.",
  },
  "menu.changed_since_preview": {
    en: "This menu changed after the preview was shown, so it was not published. Check the new preview and publish again.",
    es: "Esta carta ha cambiado después de mostrar la vista previa, así que no se ha publicado. Revisa la nueva vista previa y vuelve a publicarla.",
  },
  "menu_patch.base_changed": {
    en: "Another version went live while you were patching. Reload to patch it instead; changes that still fit are kept.",
    es: "Otra versión se ha publicado mientras corregías la carta. Vuelve a cargar para corregir esa versión; se conservan las correcciones que todavía encajan.",
  },
  "menu_patch.declarations_changed": {
    en: "Allergens, diets or scheduled versions changed while you were reviewing. Nothing was put live. Reload and review the changes again.",
    es: "Los alérgenos, las dietas o las versiones programadas han cambiado mientras revisabas. No se ha publicado nada. Vuelve a cargar y revisa las correcciones de nuevo.",
  },
  "menu_patch.unchanged": {
    en: "These values are already live. Nothing was saved.",
    es: "Estos valores ya están publicados. No se ha guardado nada.",
  },
  "menu_patch.not_published": {
    en: "This menu has never been published, so there is nothing live to patch. Publish it first.",
    es: "Esta carta no se ha publicado nunca, así que no hay nada publicado que corregir. Publícala primero.",
  },
  "menu_patch.invalid": {
    en: "Check this value.",
    es: "Revisa este valor.",
  },
  "menu_publication.overtakes_queued": {
    en: "A version that is already scheduled would go live in the wrong order. Cancel it or change its time, then try again.",
    es: "Una versión ya programada se publicaría en el orden equivocado. Cancélala o cambia su hora y vuelve a intentarlo.",
  },
  "menu_publication.not_found": {
    en: "That scheduled version no longer exists. Refresh the list and try again.",
    es: "Esa versión programada ya no existe. Actualiza la lista y vuelve a intentarlo.",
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
    en: "The venue's clock never shows that time, because the clocks go forward past it. Choose another time.",
    es: "El reloj del local nunca marca esa hora, porque se adelanta al cambiar la hora. Elige otra hora.",
  },
  "menu_publication.time_repeated": {
    en: "The venue's clock shows that time twice, because the clocks go back. Choose which one.",
    es: "El reloj del local marca esa hora dos veces, porque se atrasa al cambiar la hora. Elige cuál.",
  },
  "time_zone.unreadable": {
    en: "The venue's time zone or day cutover cannot be read. Check them in Venue settings → Venue.",
    es: "No se puede leer la zona horaria o el corte del día del local. Revísalos en Ajustes del local → Local.",
  },
  "sale_classification.invalid": {
    en: "Today's categories could not be read: a product's category setup is inconsistent. The report at time of sale still works.",
    es: "No se pudieron leer las categorías actuales: la configuración de categorías de un producto no es coherente. El informe en el momento de la venta sigue funcionando.",
  },

  "printer.probe_busy": {
    en: "Several addresses are being checked. Wait a moment and try again.",
    es: "Se están comprobando varias direcciones. Espera un momento e inténtalo de nuevo.",
    "ca-ES": "Ja s’estan comprovant diverses adreces.",
  },
  "printer.bluetooth_command_busy": {
    en: "A Bluetooth request is already running. Wait for its answer, then try again.",
    es: "Ya hay una solicitud Bluetooth en curso. Espera su respuesta e inténtalo de nuevo.",
    "ca-ES": "Ja hi ha una sol·licitud Bluetooth en curs.",
  },
  "printer.bluetooth_not_discovered": {
    en: "This print agent has not found that Bluetooth device recently. Scan for printers, then try again.",
    es: "Este agente de impresión no ha encontrado ese dispositivo Bluetooth recientemente. Pulsa Buscar impresoras e inténtalo de nuevo.",
    "ca-ES": "L’agent d’impressió no ha trobat aquest dispositiu Bluetooth fa poc.",
    "ca-ES-valencia": "L’agent d’impressió no ha trobat este dispositiu Bluetooth fa poc.",
  },
  "printer.not_visible": {
    en: "No print agent currently sees this printer. Check the printer connection and print agent.",
    es: "Ningún agente de impresión ve esta impresora ahora. Comprueba la conexión de la impresora y el agente.",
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
    en: "The drawer command expired before it was sent. Open the drawer again if needed.",
    es: "La orden del cajón caducó antes de enviarse. Vuelve a abrirlo si hace falta.",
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
  },
  "content.languages_invalid": {
    en: "Choose a main language from your languages and remove any duplicates.",
    es: "Elige un idioma principal entre tus idiomas y elimina los duplicados.",
  },
  "content.suggestion_job_running": {
    en: "Translate all is already running.",
    es: "Traducir todo ya está en marcha.",
  },
  "content.suggestion_consent_required": {
    en: "Your Waitron Cloud account must first agree to menu names going to its translation providers.",
    es: "Tu cuenta de Waitron Cloud debe aceptar primero que los nombres de la carta se envíen a sus proveedores de traducción.",
  },
  "content.suggestion_languages_limit": {
    en: "Translate all supports up to 20 languages. Reduce the languages customers can choose in Venue settings → Languages and try again.",
    es: "Traducir todo admite hasta 20 idiomas. Reduce los idiomas que pueden elegir los clientes en Ajustes del local → Idiomas e inténtalo de nuevo.",
  },
  "content.suggestion_limit_reached": {
    en: "This month's translation limit is reached.",
    es: "Se ha alcanzado el límite de traducción de este mes.",
  },
  "content.suggestion_service_unavailable": {
    en: "The translation service failed. Try again later.",
    es: "El servicio de traducción ha fallado. Vuelve a intentarlo más tarde.",
  },
  "content.suggestion_expired": {
    en: "The results were deleted before Waitron collected them. Press Translate all again.",
    es: "Los resultados se borraron antes de que Waitron los recogiera. Pulsa Traducir todo de nuevo.",
  },
  "content.suggestion_not_found": {
    en: "That suggestion is no longer there.",
    es: "Esa sugerencia ya no existe.",
  },
  "content.translation_stale": {
    en: "These names or their language settings changed. Review the latest values before saving again.",
    es: "Estos nombres o su configuración de idiomas han cambiado. Revisa los valores actuales antes de volver a guardar.",
  },
  "content.translation_unavailable": {
    en: "An edited item is no longer available here. Review the latest items before saving again.",
    es: "Un elemento editado ya no está disponible aquí. Revisa los elementos actuales antes de volver a guardar.",
  },
  "content.translation_batch_invalid": {
    en: "Check the edited names and save up to 100 items at a time. Each name can use up to 4 KiB and the whole request up to 256 KiB.",
    es: "Revisa los nombres editados y guarda hasta 100 elementos cada vez. Cada nombre puede ocupar hasta 4 KiB y la solicitud completa hasta 256 KiB.",
  },
  "content.translation_refused": {
    en: "Check the marked name before saving again.",
    es: "Revisa el nombre señalado antes de volver a guardar.",
  },
  "content.translation_invalid": {
    en: "Enter text for each translation.",
    es: "Introduce texto para cada traducción.",
  },
  "content.translation_required": {
    en: "Enter the required text in the main language.",
    es: "Introduce el texto obligatorio en el idioma principal.",
  },
  "content.language_required": {
    en: "Waitron keeps this language enabled for venues in this region, so it cannot be removed.",
    es: "Waitron mantiene este idioma activado en los locales de esta región, así que no se puede quitar.",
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
  },
  "unit.target_not_found": {
    en: "The unit you chose no longer exists. Choose another unit.",
    es: "La unidad que elegiste ya no existe. Elige otra unidad.",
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
    en: "Your session has expired — please log in again",
    es: "Tu sesión ha caducado. Vuelve a iniciar sesión",
    "ca-ES": "La sessió ha caducat. Torna a iniciar-la.",
  },
  "node.reset": {
    en: "This box was reset.",
    es: "Este servidor se ha restablecido.",
    "ca-ES": "S’ha restablert aquest servidor.",
    "ca-ES-valencia": "S’ha restablit este servidor.",
  },
  "password.invalid": {
    en: "Incorrect password, try again",
    es: "Contraseña incorrecta, inténtalo de nuevo",
    "ca-ES": "La contrasenya no és correcta. Torna-ho a provar.",
  },
  "password.throttled": {
    en: "Too many incorrect attempts. Wait a moment before trying again.",
    es: "Demasiados intentos incorrectos. Espera un momento antes de volver a intentarlo.",
    "ca-ES": "Hi ha hagut massa intents incorrectes. Espera un moment abans de tornar-ho a provar.",
  },
  "password.reset_complete": {
    en: "Your password has been changed. Log in with it to continue.",
    es: "Tu contraseña se ha cambiado. Inicia sesión con ella para continuar.",
    "ca-ES": "S’ha canviat la contrasenya. Inicia la sessió amb la nova contrasenya per continuar.",
    "ca-ES-valencia":
      "S’ha canviat la contrasenya. Inicia la sessió amb la nova contrasenya per a continuar.",
  },
  "profile.invalid": {
    en: "Check your profile details and try again.",
    es: "Revisa los datos de tu perfil y vuelve a intentarlo.",
  },
  "totp.invalid": {
    en: "Incorrect code, try again",
    es: "Código incorrecto, inténtalo de nuevo",
    "ca-ES": "El codi no és correcte. Torna-ho a provar.",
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
    en: "Could not verify the passkey. Try again.",
    es: "No se pudo verificar la passkey. Vuelve a intentarlo.",
    "ca-ES": "No s’ha pogut verificar la clau d’accés. Torna-ho a provar.",
  },
  "passkey.wrong_address": {
    en: "Passkeys cannot be used at this address. Open the box at {address} to use one.",
    es: "Las passkeys no se pueden usar en esta dirección. Abre el servidor en {address} para usarlas.",
    "ca-ES":
      "Les claus d’accés no es poden fer servir en aquesta adreça. Obre el servidor a {address} per fer-ne servir una.",
    "ca-ES-valencia":
      "Les claus d’accés no es poden usar en esta adreça. Obri el servidor en {address} per a usar-ne una.",
  },
  "passkey.challenge_expired": {
    en: "The passkey request expired, try again",
    es: "La solicitud de passkey ha caducado, inténtalo de nuevo",
    "ca-ES": "La sol·licitud de clau d’accés ha caducat. Torna-ho a provar.",
  },
  "passkey.registered": {
    en: "Passkey added",
    es: "Passkey añadida",
    "ca-ES": "S’ha afegit la clau d’accés",
  },
  "passkey.already_registered": {
    en: "This device already holds a passkey for your account. Remove it first, or add a passkey from a different device or password manager.",
    es: "Este dispositivo ya tiene una passkey para tu cuenta. Elimínala primero o añade una passkey desde otro dispositivo o gestor de contraseñas.",
    "ca-ES":
      "Aquest dispositiu ja té una clau d’accés per al teu compte. Elimina-la abans o afegeix-ne una des d’un altre dispositiu o gestor de contrasenyes.",
    "ca-ES-valencia":
      "Este dispositiu ja té una clau d’accés per al teu compte. Elimina-la abans o afig-ne una des d’un altre dispositiu o gestor de contrasenyes.",
  },
  "google.invalid": {
    en: "Google could not complete the login. Try again or use another login method.",
    es: "Google no pudo completar el inicio de sesión. Inténtalo de nuevo o usa otro método.",
    "ca-ES":
      "Google no ha pogut completar l’inici de sessió. Torna-ho a provar o inicia la sessió d’una altra manera.",
  },
  "google.already_linked": {
    en: "That Google account is already linked to another user.",
    es: "Esa cuenta de Google ya está vinculada a otro usuario.",
    "ca-ES": "Aquest compte de Google ja està vinculat a un altre usuari.",
    "ca-ES-valencia": "Este compte de Google ja està vinculat a un altre usuari.",
  },
  "google.second_factor_required": {
    en: "This account also requires an authenticator code. Log in with your password instead.",
    es: "Esta cuenta también requiere un código de autenticación. Inicia sesión con tu contraseña.",
    "ca-ES":
      "Aquest compte també necessita un codi de l’autenticador. Inicia la sessió amb la contrasenya.",
    "ca-ES-valencia":
      "Este compte també necessita un codi de l’autenticador. Inicia la sessió amb la contrasenya.",
  },
  "person.self_deactivation": {
    en: "You cannot disable the account you are signed in with. To disable it, sign out, then sign in with another account that can manage it.",
    es: "No puedes deshabilitar la cuenta con la que has iniciado sesión. Para deshabilitarla, cierra la sesión e inicia sesión con otra cuenta que pueda gestionarla.",
    "ca-ES":
      "No pots desactivar el compte amb què has iniciat la sessió. Per desactivar-lo, tanca la sessió i inicia-la amb un altre compte que el pugui gestionar.",
    "ca-ES-valencia":
      "No pots desactivar el compte amb què has iniciat la sessió. Per a desactivar-lo, tanca la sessió i inicia-la amb un altre compte que el puga gestionar.",
  },
  "person.suspended": {
    en: "The account you were signed in with is disabled. Log in with another account. An account that can manage it can enable it again under Users and send it a new invitation.",
    es: "La cuenta con la que habías iniciado sesión está deshabilitada. Inicia sesión con otra cuenta. Una cuenta con permiso para gestionarla puede volver a habilitarla en Usuarios y enviarle una nueva invitación.",
    "ca-ES":
      "El compte amb què havies iniciat la sessió està desactivat. Inicia la sessió amb un altre compte. Des d’Usuaris, un compte amb permís per gestionar-lo el pot reactivar i enviar-li una invitació nova.",
    "ca-ES-valencia":
      "El compte amb què havies iniciat la sessió està desactivat. Inicia la sessió amb un altre compte. Des d’Usuaris, un compte amb permís per a gestionar-lo el pot reactivar i enviar-li una invitació nova.",
  },
  "person.not_found": {
    en: "That person could not be found",
    es: "No se ha encontrado a esa persona",
    "ca-ES": "No s’ha trobat aquesta persona",
    "ca-ES-valencia": "No s’ha trobat esta persona",
  },
  "menu.deleted": {
    en: "This menu was deleted. Reload the menu list and choose another menu.",
    es: "Se ha eliminado esta carta o este menú. Vuelve a cargar la lista de cartas y elige otra opción.",
  },
  "menu.delete_default": {
    en: "The venue default menu changed or its replacement is no longer available. Close this window and open Delete again.",
    es: "La carta predeterminada del local cambió o su sustituta ya no está disponible. Cierra esta ventana y vuelve a pulsar Eliminar.",
  },
  "menu_period.delete_replacement": {
    en: "The period or the available menus changed. Close this window and open Delete again.",
    es: "El periodo o las cartas disponibles han cambiado. Cierra esta ventana y vuelve a pulsar Eliminar.",
  },
  "menu.not_found": {
    en: "That menu could not be found",
    es: "No se ha encontrado esa carta",
  },
  "menu_item.not_found": {
    en: "This item is no longer on the menu. Check the current menu before saving.",
    es: "Este artículo ya no está en la carta. Revisa la carta actual antes de guardar.",
  },
  "menu_item.has_variants": {
    en: "A product with variants is priced on its variants. Set the price on each variant instead.",
    es: "Un producto con variantes se cobra por sus variantes. Pon el precio en cada variante.",
  },
  "set_menu.not_found": {
    en: "That set menu could not be found. Reload the menu list and choose a set menu.",
    es: "No se ha encontrado ese menú. Recarga la lista y elige un menú.",
  },
  "set_menu.invalid": {
    en: "Check the set-menu details and try again.",
    es: "Revisa los datos del menú e inténtalo de nuevo.",
  },
  "set_menu.dishes_only": {
    en: "A set menu lists dishes only. Add products to it. To group them, set each product's course.",
    es: "Un menú solo admite platos. Añade productos y asigna un orden de plato a cada uno para agruparlos.",
  },
  "set_menu.not_publishable": {
    en: "Fix the problems in the set menu before publishing this menu.",
    es: "Corrige los problemas del menú antes de publicar esta carta.",
  },
  "set_menu.wrong_place": {
    en: "A set menu is sold by placing it in a menu. Open that menu's Structure and add the set menu there.",
    es: "Para vender un menú, abre la Estructura de la carta que quieres publicar y añádelo allí.",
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
    en: "Incorrect PIN, try again",
    es: "PIN incorrecto, inténtalo de nuevo",
  },
  "pin.throttled": {
    en: "Too many incorrect PINs. Wait a moment before trying again.",
    es: "Demasiados PIN incorrectos. Espera un momento antes de volver a intentarlo.",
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
    en: "This link is invalid or has expired. Request a new one.",
    es: "Este enlace no es válido o ha caducado. Solicita uno nuevo.",
    "ca-ES": "L’enllaç no és vàlid o ha caducat. Demana’n un de nou.",
  },
  "account_action.rate_limited": {
    en: "Too many attempts. Wait a minute and try again.",
    es: "Demasiados intentos. Espera un minuto e inténtalo de nuevo.",
    "ca-ES": "Hi ha hagut massa intents. Espera un minut i torna-ho a provar.",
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
    en: "This profile is still assigned to a device — give the device another profile first.",
    es: "Este perfil todavía está asignado a un dispositivo. Asigna otro perfil al dispositivo primero.",
    "ca-ES":
      "Aquest perfil encara està assignat a un dispositiu. Assigna-li primer un altre perfil.",
    "ca-ES-valencia":
      "Este perfil encara està assignat a un dispositiu. Assigna-li primer un altre perfil.",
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
  },
  "receipt.language_orders_open": {
    en: "Some orders at this venue are still in progress in the current receipt language, so it cannot be changed yet.",
    es: "Algunos pedidos de este local siguen en curso en el idioma actual del tique, así que todavía no se puede cambiar.",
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
    en: "Devices can no longer ask to join from this dialog, and any that were waiting may have to ask again. Start again to keep accepting them",
    es: "Este diálogo ya no acepta dispositivos, y los que esperaban pueden tener que solicitarlo de nuevo. Vuelve a empezar para seguir aceptándolos",
    "ca-ES":
      "Aquest diàleg ja no admet sol·licituds. Pot ser que els dispositius en espera ho hagin de tornar a demanar. Torna a començar per continuar acceptant-ne",
    "ca-ES-valencia":
      "Este diàleg ja no admet sol·licituds. Pot ser que els dispositius en espera ho hagen de tornar a demanar. Torna a començar per a continuar acceptant-ne",
  },
  "join_request.claimed": {
    en: "Another manager is pairing this device",
    es: "Otro responsable está emparejando este dispositivo",
    "ca-ES": "Un altre responsable està aparellant aquest dispositiu",
    "ca-ES-valencia": "Un altre responsable està aparellant este dispositiu",
  },
  // Also the answer for an id that is gone or already approved, such as a repeated submit after success.
  "join_request.unclaimed": {
    en: "This request is no longer waiting for your approval. If the device is not in the list, ask it to try again",
    es: "Esta solicitud ya no espera tu aprobación. Si el dispositivo no está en la lista, pídele que lo vuelva a intentar",
    "ca-ES":
      "Aquesta sol·licitud ja no espera que l’aprovis. Si el dispositiu no surt a la llista, torna a demanar l’alta des del dispositiu",
    "ca-ES-valencia":
      "Esta sol·licitud ja no espera que l’aproves. Si el dispositiu no ix en la llista, torna a demanar l’alta des del dispositiu",
  },
  "kitchen_screen.not_allowed": {
    en: "This device's profile does not offer that screen. Choose one it offers",
    es: "El perfil de este dispositivo no ofrece esa pantalla. Elige una de las que ofrece",
    "ca-ES":
      "El perfil d’aquest dispositiu no inclou aquesta pantalla. Tria’n una de les que inclou",
    "ca-ES-valencia":
      "El perfil d’este dispositiu no inclou esta pantalla. Tria’n una de les que inclou",
  },
  "kitchen_screen.zone_not_allowed": {
    en: "This device's profile does not list that zone. Choose one it lists",
    es: "El perfil de este dispositivo no incluye esa zona. Elige una de las que incluye",
    "ca-ES": "El perfil d’aquest dispositiu no inclou aquesta zona. Tria’n una de les que inclou",
    "ca-ES-valencia":
      "El perfil d’este dispositiu no inclou esta zona. Tria’n una de les que inclou",
  },
  "kitchen_screen.invalid": {
    en: "Something this device's station screens name is no longer available. Check them and save again",
    es: "Algo que nombran las pantallas de estación de este dispositivo ya no está disponible. Revísalas y vuelve a guardar",
    "ca-ES":
      "Alguna opció de les pantalles d’estació d’aquest dispositiu ja no està disponible. Revisa-les i torna a desar",
    "ca-ES-valencia":
      "Alguna opció de les pantalles d’estació d’este dispositiu ja no està disponible. Revisa-les i torna a guardar",
  },
  "device.name_taken": {
    en: "An active device here already has that name — choose another",
    es: "Ya hay un dispositivo activo con ese nombre aquí. Elige otro",
    "ca-ES": "Ja hi ha un dispositiu actiu amb aquest nom. Tria’n un altre",
    "ca-ES-valencia": "Ja hi ha un dispositiu actiu amb este nom. Tria’n un altre",
  },
  "device.payment_in_progress": {
    en: "A payment on this device is still in progress. Try again once it finishes or is cancelled",
    es: "Hay un pago en curso en este dispositivo. Vuelve a intentarlo cuando termine o se cancele",
    "ca-ES":
      "Hi ha un pagament en curs en aquest dispositiu. Torna-ho a provar quan acabi o es cancel·li",
    "ca-ES-valencia":
      "Hi ha un pagament en curs en este dispositiu. Torna-ho a provar quan acabe o es cancel·le",
  },
  "device_profile.incompatible": {
    en: "That profile is for another kind of device. Untick it",
    es: "Ese perfil es para otro tipo de dispositivo. Desmárcalo",
    "ca-ES": "Aquest perfil és per a un altre tipus de dispositiu. Desmarca’l",
    "ca-ES-valencia": "Este perfil és per a un altre tipus de dispositiu. Desmarca’l",
  },
  "station.not_allowed": {
    en: "This device's profile does not list that station. Choose one it lists",
    es: "El perfil de este dispositivo no incluye esa estación. Elige una de las que incluye",
    "ca-ES":
      "El perfil d’aquest dispositiu no inclou aquesta estació. Tria’n una de les que inclou",
    "ca-ES-valencia":
      "El perfil d’este dispositiu no inclou esta estació. Tria’n una de les que inclou",
  },
  "device_profile.access_invalid": {
    en: "Something this profile names is no longer available. Check its choices and save again",
    es: "Algo que nombra este perfil ya no está disponible. Revisa sus opciones y vuelve a guardar",
    "ca-ES": "Alguna opció d’aquest perfil ja no està disponible. Revisa-les i torna a desar",
    "ca-ES-valencia":
      "Alguna opció d’este perfil ja no està disponible. Revisa-les i torna a guardar",
  },
  "device_profile.admission_invalid": {
    en: "Check who can sign in on this profile and save again",
    es: "Revisa quién puede iniciar sesión con este perfil y vuelve a guardar",
    "ca-ES": "Revisa qui pot iniciar sessió amb aquest perfil i torna a desar",
    "ca-ES-valencia": "Revisa qui pot iniciar sessió amb este perfil i torna a guardar",
  },
  "device.equipment_held": {
    en: "Another device has that equipment now. Choose another",
    es: "Otro dispositivo tiene ahora ese equipo. Elige otro",
    "ca-ES": "Un altre dispositiu està fent servir aquest equip. Tria’n un altre",
    "ca-ES-valencia": "Un altre dispositiu està usant este equip. Tria’n un altre",
  },
  "reader.payment_in_progress": {
    en: "A payment is in progress on that card reader.",
    es: "Hay un cobro en curso en ese lector de tarjetas.",
    "ca-ES": "Hi ha un pagament en curs en aquest lector de targetes.",
    "ca-ES-valencia": "Hi ha un pagament en curs en este lector de targetes.",
  },
  "reader.not_held": {
    en: "This device does not have that card reader. Choose it on the device first",
    es: "Este dispositivo no tiene ese lector de tarjetas. Elígelo primero en el dispositivo",
    "ca-ES": "Aquest dispositiu no té aquest lector de targetes. Tria’l primer al dispositiu",
    "ca-ES-valencia":
      "Este dispositiu no té este lector de targetes. Tria’l primer en el dispositiu",
  },
  "device.binding_invalid": {
    en: "This profile cannot use that printer or card reader, or it has been disabled. Choose another",
    es: "Este perfil no puede usar esa impresora o lector de tarjetas, o se ha deshabilitado. Elige otro",
    "ca-ES":
      "Aquest perfil no pot fer servir la impressora o el lector de targetes triat, o bé s’ha desactivat. Fes una altra tria",
    "ca-ES-valencia":
      "Este perfil no pot usar la impressora o el lector de targetes triat, o bé s’ha desactivat. Fes una altra tria",
  },
  "shared.invalid_id": {
    en: "That identifier isn't valid",
    es: "Ese identificador no es válido",
  },
  "printer.invalid_config": {
    en: "Check the printer's connection settings",
    es: "Revisa los ajustes de conexión de la impresora",
    "ca-ES": "La configuració de connexió de la impressora no és vàlida",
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
    en: "This device's profile does not allow that. Ask a manager",
    es: "El perfil de este dispositivo no lo permite. Avisa a un responsable",
    "ca-ES":
      "El perfil d’aquest dispositiu no permet aquesta acció. Activa-la a «Perfils de dispositiu» o fes-la des d’un dispositiu amb un perfil que la permeti.",
    "ca-ES-valencia":
      "El perfil d’este dispositiu no permet esta acció. Activa-la a «Perfils de dispositiu» o fes-la des d’un dispositiu amb un perfil que la permeta.",
  },
  "invoice_delivery.active": {
    en: "This invoice is already waiting for delivery. Check its status before trying again.",
    es: "Esta factura ya está pendiente de entrega. Comprueba su estado antes de intentarlo de nuevo.",
  },
  "invoice_delivery.printer_invalid": {
    en: "That printer is unavailable. Choose another printer.",
    es: "Esa impresora no está disponible. Elige otra impresora.",
  },
  "invoice_delivery.email_unavailable": {
    en: "Invoice email is unavailable. Check the mail server in System → Email and the Email field on the department's Receipts tab in Departments and zones.",
    es: "No se puede enviar la factura por correo. Revisa el servidor de correo en Sistema → Correo y el campo Correo electrónico de la pestaña Recibos del departamento en Departamentos y zonas.",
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
    en: "This bill's total or invoice details have changed since you opened it. Reload the bill, check them and try again",
    es: "El total o los datos de factura de esta cuenta han cambiado desde que la abriste. Vuelve a cargarla, revísalos e inténtalo de nuevo",
  },
  "submission.id_reused": {
    en: "This request could not be matched to what was sent before. Reload and try again",
    es: "Esta petición no coincide con la que se envió antes. Vuelve a cargar e inténtalo de nuevo",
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
    en: "That office printer wasn't found. Scan again and retry",
    es: "No se encontró esa impresora de oficina. Vuelve a buscar e inténtalo de nuevo",
    "ca-ES": "No s’ha trobat la impressora d’oficina",
  },
  "page_printer.not_printable": {
    en: "That printer can't print Waitron's invoices",
    es: "Esa impresora no puede imprimir las facturas de Waitron",
    "ca-ES": "Aquesta impressora no pot imprimir les factures de Waitron",
    "ca-ES-valencia": "Esta impressora no pot imprimir les factures de Waitron",
  },
  "page_printer.no_agent": {
    en: "That printer has no print agent. Find it again in Add a printer",
    es: "Esa impresora no tiene agente de impresión. Búscala de nuevo en Añadir impresora",
    "ca-ES": "Aquesta impressora no té cap agent d’impressió",
    "ca-ES-valencia": "Esta impressora no té cap agent d’impressió",
  },
  "print_job.sale_payload_expired": {
    en: "Saved print data is removed after a week. Reprint this receipt or invoice from Orders in the dashboard.",
    es: "Los datos de impresión guardados se eliminan al cabo de una semana. Vuelve a imprimir este recibo o factura desde Pedidos en el panel.",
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
    en: "This printout can only be reprinted on its own printer. Choose that printer.",
    es: "Esta impresión solo se puede reimprimir en su propia impresora. Elige esa impresora.",
    "ca-ES": "Aquest document només es pot tornar a imprimir a la impressora original.",
    "ca-ES-valencia": "Este document només es pot tornar a imprimir a la impressora original.",
  },
  "print_job.printer_unsuitable": {
    en: "That printer is disabled, deleted or narrower than this printout. Choose another printer.",
    es: "Esa impresora está deshabilitada, eliminada o es más estrecha que esta impresión. Elige otra impresora.",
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
    en: "That print agent no longer exists",
    es: "Ese agente de impresión ya no existe",
    "ca-ES": "Aquest agent d’impressió ja no existeix",
    "ca-ES-valencia": "Este agent d’impressió ja no existix",
  },
  "allergen.kinds_required": {
    en: "Choose which cereals",
    es: "Elige los cereales",
  },
  "allergen.invalid_kind": {
    en: "Choose a valid cereal or nut",
    es: "Elige un cereal o fruto de cáscara válido",
  },
  "allergen.invalid_code": {
    en: "That allergen isn't valid",
    es: "Ese alérgeno no es válido",
  },
  // `options.label_required` and `extras.limit_exceeded` are deliberately absent: only the order
  // path's selection validators throw them, never a management route.
  "options.invalid": {
    en: "Check the options list's names, its options and which one is the default.",
    es: "Revisa los nombres de la lista de opciones, sus opciones y cuál es la predeterminada.",
  },
  "options.not_found": {
    en: "This options list no longer exists. Refresh the list and try again.",
    es: "Esta lista de opciones ya no existe. Actualiza la lista e inténtalo de nuevo.",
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
    en: "This extras list no longer exists. Refresh the list and try again.",
    es: "Esta lista de extras ya no existe. Actualiza la lista e inténtalo de nuevo.",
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
  },
  "product.on_live_menu": {
    en: "It is on a live or scheduled menu. Take it off the menu and publish, then delete it.",
    es: "Está en una carta publicada o programada. Quítalo de la carta y publica; después elimínalo.",
  },
  "product.name_taken": {
    en: "Another active product or variant already has this name.",
    es: "Ya hay otro producto o variante activo con este nombre.",
  },
  "product.not_found": {
    en: "This product no longer exists. Refresh the page and try again.",
    es: "Este producto ya no existe. Actualiza la página y vuelve a intentarlo.",
  },
  "product.variant_not_found": {
    en: "This variant can no longer be used here. Refresh the page and try again.",
    es: "Esta variante ya no se puede usar aquí. Actualiza la página y vuelve a intentarlo.",
  },
  // `codeMessage` names the rate when the refusal carries one.
  "product.takeaway_vat_changed": {
    en: "Its takeaway VAT changed while you were editing. Save again to use your choice from today.",
    es: "Su IVA para llevar cambió mientras lo editabas. Guarda de nuevo para aplicar tu elección desde hoy.",
  },
  // `codeMessage` words the `started` reason.
  "product.takeaway_vat_change_gone": {
    en: "The takeaway VAT for that day changed meanwhile.",
    es: "El IVA para llevar de ese día ha cambiado mientras tanto.",
  },
  // `codeMessage` words each reason the refusal carries.
  "product.takeaway_vat_history": {
    en: "This variant keeps a takeaway VAT rate of its own.",
    es: "Esta variante conserva un IVA para llevar propio.",
  },
  // The screen shows the names of the lists after this sentence.
  "product.offered_as_extra": {
    en: "A product offered as an extra can't have active variants. First remove it from these extras lists:",
    es: "Un producto que se ofrece como extra no puede tener variantes activas. Quítalo primero de estas listas de extras:",
  },
  "media.read_failed": {
    en: "The image couldn't be read, try again",
    es: "No se pudo leer la imagen, inténtalo de nuevo",
  },
  "media.unsupported_type": {
    en: "That image type isn't supported",
    es: "Ese tipo de imagen no es compatible",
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
    en: "This node isn't the venue's primary — change backups from the primary node",
    es: "Este nodo no es el principal del local; cambia las copias de seguridad desde el nodo principal",
    "ca-ES":
      "Aquest servidor no és el principal del local. Canvia els ajustos de les còpies de seguretat des del servidor principal.",
    "ca-ES-valencia":
      "Este servidor no és el principal del local. Canvia els ajustos de les còpies de seguretat des del servidor principal.",
  },
  "backup.recovery_key_too_short": {
    en: "The backup key this box holds is too short. Use “Change the backup key” on the Recovery pack card to replace it. If the card offers only “Make a new master key”, use that: it replaces the backup key too.",
    es: "La clave de las copias que tiene este servidor es demasiado corta. Usa «Cambiar la clave de las copias» en la tarjeta Paquete de recuperación para sustituirla. Si la tarjeta solo ofrece «Crear una clave maestra nueva», usa esa opción: también sustituye la clave de las copias.",
    "ca-ES":
      "La clau de les còpies d’aquest servidor és massa curta. Tria «Canvia la clau de les còpies» a la targeta «Paquet de recuperació» per substituir-la. Si la targeta només ofereix «Crea una clau mestra nova», tria aquesta opció. També substitueix la clau de les còpies.",
    "ca-ES-valencia":
      "La clau de les còpies d’este servidor és massa curta. Tria «Canvia la clau de les còpies» en la targeta «Paquet de recuperació» per a substituir-la. Si la targeta només oferix «Crea una clau mestra nova», tria esta opció. També substituïx la clau de les còpies.",
  },
  "backup.recovery_key_missing": {
    en: "This box holds no backup key. Use “Change the backup key” on the Recovery pack card to make one. If the card offers only “Make a new master key”, use that: it makes a backup key too.",
    es: "Este servidor no tiene clave de las copias. Usa «Cambiar la clave de las copias» en la tarjeta Paquete de recuperación para crearla. Si la tarjeta solo ofrece «Crear una clave maestra nueva», usa esa opción: también crea una clave de las copias.",
    "ca-ES":
      "El servidor no té cap clau de les còpies. Tria «Canvia la clau de les còpies» a la targeta «Paquet de recuperació» per crear-ne una. Si la targeta només ofereix «Crea una clau mestra nova», tria aquesta opció. També crea una clau de les còpies.",
    "ca-ES-valencia":
      "El servidor no té cap clau de les còpies. Tria «Canvia la clau de les còpies» en la targeta «Paquet de recuperació» per a crear-ne una. Si la targeta només oferix «Crea una clau mestra nova», tria esta opció. També crea una clau de les còpies.",
  },
  "backup.key_number_unknown": {
    en: "This box holds a backup key but cannot read its number, so changing it could make a key a removed box still has. Nothing was changed. Use “Make a new master key” on the Recovery pack card instead: it moves backups to a key no other box has.",
    es: "Este servidor tiene una clave de las copias pero no puede leer su número, así que cambiarla podría crear una clave que aún tiene un servidor retirado. No se ha cambiado nada. Usa «Crear una clave maestra nueva» en la tarjeta Paquete de recuperación: pasa las copias a una clave que ningún otro servidor tiene.",
    "ca-ES":
      "Aquest servidor té una clau de les còpies però no en pot llegir el número. Si la canvies, podries crear una clau que encara té un servidor retirat. No s’ha canviat res. Tria «Crea una clau mestra nova» a la targeta «Paquet de recuperació». Les còpies passaran a fer servir una clau que no té cap altre servidor.",
    "ca-ES-valencia":
      "Este servidor té una clau de les còpies però no en pot llegir el número. Si la canvies, podries crear una clau que encara té un servidor retirat. No s’ha canviat res. Tria «Crea una clau mestra nova» en la targeta «Paquet de recuperació». Les còpies passaran a fer servir una clau que no té cap altre servidor.",
  },
  "promotion.break_glass_invalid": {
    en: "That is not the current master key. Check the recovery pack and type it again.",
    es: "Esa no es la clave maestra actual. Revisa el paquete de recuperación y vuelve a escribirla.",
  },
  "backup.destinations_invalid": {
    en: "Check the backup destination",
    es: "Revisa el destino de la copia de seguridad",
    "ca-ES": "Revisa la destinació de les còpies de seguretat.",
  },
  "backup.cloud_needs_daily": {
    en: "Waitron Cloud keeps one copy a day, so it needs a backup every day.",
    es: "Waitron Cloud guarda una copia al día, así que necesita una copia de seguridad cada día.",
    "ca-ES": "Waitron Cloud conserva una còpia al dia. Programa una còpia de seguretat cada dia.",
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
    en: "Check the backup settings and try again",
    es: "Revisa los ajustes de la copia de seguridad e inténtalo de nuevo",
    "ca-ES": "Revisa els ajustos de les còpies i torna-ho a provar.",
  },
  "backup.effective_mismatch": {
    en: "The box could not confirm which backup key its backups use: the key it loaded is not the one it holds. Reload the page and try again. If this message comes back, stop changing backup settings here: this page cannot tell which key is right.",
    es: "El servidor no ha podido confirmar qué clave usan sus copias: la clave que ha cargado no es la que tiene guardada. Recarga la página y vuelve a intentarlo. Si este mensaje vuelve a salir, no sigas cambiando los ajustes de las copias aquí: esta página no puede saber qué clave es la correcta.",
    "ca-ES":
      "El servidor no ha pogut confirmar quina clau fan servir les còpies. La clau que ha carregat no és la que té desada. Torna a carregar la pàgina i prova-ho de nou. Si el missatge torna a sortir, deixa de canviar els ajustos de les còpies aquí. Aquesta pàgina no pot determinar quina clau és la correcta.",
    "ca-ES-valencia":
      "El servidor no ha pogut confirmar quina clau fan servir les còpies. La clau que ha carregat no és la que té guardada. Torna a carregar la pàgina i prova-ho de nou. Si el missatge torna a eixir, deixa de canviar els ajustos de les còpies ací. Esta pàgina no pot determinar quina clau és la correcta.",
  },
  "backup.not_enabled": {
    en: "Turn on scheduled backups before starting a backup.",
    es: "Activa las copias programadas antes de iniciar una copia.",
    "ca-ES": "Activa les còpies programades abans d’iniciar una còpia.",
  },
  "backup.run_in_progress": {
    en: "A backup was already running. Try again once it finishes.",
    es: "Ya había una copia de seguridad en curso. Vuelve a intentarlo cuando termine.",
    "ca-ES": "Ja hi havia una còpia en curs. Torna-ho a provar quan acabi.",
    "ca-ES-valencia": "Ja hi havia una còpia en curs. Torna-ho a provar quan acabe.",
  },
  "backup.reload_in_progress": {
    en: "The box is still applying an earlier change. Wait a moment and try again.",
    es: "El servidor todavía está aplicando un cambio anterior. Espera un momento y vuelve a intentarlo.",
    "ca-ES":
      "El servidor encara està aplicant un canvi anterior. Espera un moment i torna-ho a provar.",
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
    en: "This venue has a spare box, listed on the Servers page, that receives the venue's copy or is about to, and a venue copies its data to one place at a time. Nothing was saved. To save your backup location here, choose Remove from venue on its row on the Servers page, then save again.",
    es: "Este local tiene un servidor de reserva, en la lista de Servidores, que recibe la copia del local o la recibirá pronto, y un local copia sus datos en un solo sitio a la vez. No se ha guardado nada. Para guardar aquí la ubicación de la copia de seguridad, elige Retirar del local en su fila de Servidores y vuelve a guardar.",
    "ca-ES":
      "Aquest local té un servidor de reserva a la llista de «Servidors». Ja rep la còpia del local o està a punt de rebre-la. El local només envia les dades a un lloc alhora. No s’ha desat res. Tria «Treu del local» a la fila del servidor de reserva i torna a desar la ubicació de la còpia de seguretat.",
    "ca-ES-valencia":
      "Este local té un servidor de reserva en la llista de «Servidors». Ja rep la còpia del local o està a punt de rebre-la. El local només envia les dades a un lloc alhora. No s’ha guardat res. Tria «Trau del local» en la fila del servidor de reserva i torna a guardar la ubicació de la còpia de seguretat.",
  },
  "backup.stream_config_unsafe": {
    en: "The continuous copy cannot use one of these settings as written.",
    es: "La copia continua no puede usar uno de estos ajustes tal como está escrito.",
    "ca-ES": "La còpia contínua no pot fer servir un d’aquests ajustos tal com està escrit.",
    "ca-ES-valencia": "La còpia contínua no pot fer servir un d’estos ajustos tal com està escrit.",
  },
  "backup.stream_test_failed": {
    en: "Your backup location failed the test. Check the address, the key and its permissions.",
    es: "La ubicación de la copia de seguridad no ha superado la prueba. Revisa la dirección, la clave y sus permisos.",
    "ca-ES":
      "La ubicació de la còpia de seguretat no ha superat la prova. Revisa l’adreça, la clau i els permisos.",
  },
  "backup.not_configured": {
    en: "This box has no backup settings yet. Reload the page, then choose Turn on backups.",
    es: "Este servidor aún no tiene ajustes de copia de seguridad. Recarga la página y elige Activar las copias.",
    "ca-ES":
      "Aquest servidor encara no té ajustos de còpies. Torna a carregar la pàgina i tria «Activa les còpies».",
    "ca-ES-valencia":
      "Este servidor encara no té ajustos de còpies. Torna a carregar la pàgina i tria «Activa les còpies».",
  },
  "backup.stream_not_configured": {
    en: "Set up the continuous copy first.",
    es: "Configura primero la copia continua.",
    "ca-ES": "Configura primer la còpia contínua.",
  },
  "backup.archive_namespace_overlap": {
    en: "The continuous copy and the scheduled backups would write into each other's folder in this storage. Choose a different folder for one of them.",
    es: "La copia continua y las copias programadas escribirían una en la carpeta de la otra en este almacenamiento. Elige otra carpeta para una de ellas.",
    "ca-ES":
      "La còpia contínua i les còpies programades escriurien cadascuna a la carpeta de l’altra en aquest emmagatzematge. Tria una altra carpeta per a una de les dues.",
    "ca-ES-valencia":
      "La còpia contínua i les còpies programades escriurien cada una en la carpeta de l’altra en este emmagatzematge. Tria una altra carpeta per a una de les dos.",
  },
  "backup.archive_test_failed": {
    en: "The storage failed the test, so nothing was saved. Check the address, the key and its permissions.",
    es: "El almacenamiento no ha superado la prueba, así que no se ha guardado nada. Revisa la dirección, la clave y sus permisos.",
    "ca-ES":
      "L’emmagatzematge no ha superat la prova. No s’ha desat res. Revisa l’adreça, la clau i els permisos.",
    "ca-ES-valencia":
      "L’emmagatzematge no ha superat la prova. No s’ha guardat res. Revisa l’adreça, la clau i els permisos.",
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
    en: "The saved settings for scheduled backups are not valid. Choosing the destinations again and using “Turn on backups” replaces them.",
    es: "Los ajustes guardados de las copias programadas no son válidos. Elegir de nuevo los destinos y usar «Activar las copias» los sustituye.",
    "ca-ES":
      "Els ajustos desats de les còpies programades no són vàlids. Per substituir-los, torna a triar les destinacions i prem «Activa les còpies».",
    "ca-ES-valencia":
      "Els ajustos guardats de les còpies programades no són vàlids. Per a substituir-los, torna a triar les destinacions i prem «Activa les còpies».",
  },
  "backup.archive_settings_unusable": {
    en: "Scheduled backups are off because their saved settings could not be used. What the box recorded shows what the box found. Turn on backups replaces the saved choices; leave without applying to keep them. Sales continue.",
    es: "Las copias programadas están desactivadas porque no se han podido usar sus ajustes guardados. Lo que ha registrado el servidor muestra lo que encontró el servidor. Activar las copias sustituye los ajustes guardados; sal sin aplicarlos para conservarlos. Las ventas continúan.",
    "ca-ES":
      "Les còpies programades estan desactivades perquè no s’han pogut fer servir els ajustos desats. «Què ha registrat el servidor» mostra les dades que ha trobat el servidor. «Activa les còpies» substitueix els ajustos desats. Surt sense aplicar els canvis per conservar-los. Les vendes continuen.",
    "ca-ES-valencia":
      "Les còpies programades estan desactivades perquè no s’han pogut fer servir els ajustos guardats. «Què ha registrat el servidor» mostra les dades que ha trobat el servidor. «Activa les còpies» substituïx els ajustos guardats. Ix sense aplicar els canvis per a conservar-los. Les vendes continuen.",
  },
  "backup.archive_settings_unreadable": {
    en: "The saved settings for scheduled backups can't be read. Choosing the destinations again with “Change destination or schedule” and “Save changes”, or with “Turn on backups” while backups are off, replaces them.",
    es: "No se pueden leer los ajustes guardados de las copias programadas. Elegir de nuevo los destinos con «Cambiar el destino o la programación» y «Guardar cambios», o con «Activar las copias» si las copias están desactivadas, los sustituye.",
    "ca-ES":
      "No s’han pogut llegir els ajustos desats de les còpies programades. Per substituir-los, torna a triar les destinacions amb «Canvia la destinació o la programació» i «Desa els canvis». Si les còpies estan desactivades, fes servir «Activa les còpies».",
    "ca-ES-valencia":
      "No s’han pogut llegir els ajustos guardats de les còpies programades. Per a substituir-los, torna a triar les destinacions amb «Canvia la destinació o la programació» i «Guarda els canvis». Si les còpies estan desactivades, fes servir «Activa les còpies».",
  },
  "recovery.pack_connection_insecure": {
    en: "Open the dashboard at its secure address (https://…) to print the recovery pack or make a new master key.",
    es: "Abre el panel en su dirección segura (https://…) para imprimir el paquete de recuperación o crear una clave maestra nueva.",
    "ca-ES":
      "Obre el tauler a l’adreça segura (https://…) per imprimir el paquet de recuperació o crear una clau mestra nova.",
    "ca-ES-valencia":
      "Obri el tauler en l’adreça segura (https://…) per a imprimir el paquet de recuperació o crear una clau mestra nova.",
  },
  // A fault in Waitron: `makeRecoveryPack` sends the make route's exact JSON, and no screen shows
  // the received route's answer.
  "recovery.pack_invalid": {
    en: "The box could not read the request for a recovery pack. This is a fault in Waitron. Reload the page and try again.",
    es: "El servidor no pudo leer la solicitud de un paquete de recuperación. Es un fallo de Waitron. Recarga la página y vuelve a intentarlo.",
    "ca-ES":
      "El servidor no ha pogut llegir la sol·licitud d’un paquet de recuperació. És un error de Waitron. Torna a carregar la pàgina i prova-ho de nou.",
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
    en: "Print the recovery pack or make a new master key from the dashboard's own page, not from another site.",
    es: "Imprime el paquete de recuperación o crea una clave maestra nueva desde la propia página del panel, no desde otro sitio.",
    "ca-ES":
      "Imprimeix el paquet de recuperació o crea una clau mestra nova des de la pàgina del tauler mateix.",
    "ca-ES-valencia":
      "Imprimix el paquet de recuperació o crea una clau mestra nova des de la pàgina del tauler mateix.",
  },
  "backup.stream_settings_unreadable": {
    en: "The saved settings for the continuous copy can't be read.",
    es: "No se pueden leer los ajustes guardados de la copia continua.",
    "ca-ES": "No s’han pogut llegir els ajustos desats de la còpia contínua.",
    "ca-ES-valencia": "No s’han pogut llegir els ajustos guardats de la còpia contínua.",
  },
  "backup.stream_request_failed": {
    en: "Your backup location did not answer. Check this box's internet connection and the address of your backup location.",
    es: "La ubicación de la copia de seguridad no ha respondido. Revisa la conexión a internet de este servidor y la dirección de la ubicación de la copia de seguridad.",
    "ca-ES":
      "La ubicació de la còpia de seguretat no ha respost. Revisa la connexió a internet d’aquest servidor i l’adreça de la ubicació.",
    "ca-ES-valencia":
      "La ubicació de la còpia de seguretat no ha respost. Revisa la connexió a internet d’este servidor i l’adreça de la ubicació.",
  },
  "reader.not_listed": {
    en: "This reader is no longer listed by the payment provider. Check the list and try again.",
    es: "Este lector ya no aparece en la lista del proveedor de pagos. Revisa la lista e inténtalo de nuevo.",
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
    en: "The provider did not confirm the unpairing. The reader is unavailable; try again.",
    es: "El proveedor no confirmó la desvinculación. El lector no está disponible; inténtalo de nuevo.",
  },
  "reader.unpair_in_progress": {
    en: "That card reader is being unpaired or deleted. Try again when that finishes.",
    es: "Ese lector de tarjetas se está desvinculando o eliminando. Vuelve a intentarlo cuando termine.",
  },
  "reader.unpair_unsupported": {
    en: "This card provider cannot unpair readers from Waitron. Delete the reader here; it stays registered with the provider until you remove it there.",
    es: "Este proveedor de pagos no permite desvincular lectores desde Waitron. Elimina el lector aquí; seguirá registrado en el proveedor hasta que lo quites allí.",
  },
  "reader.removed_while_adding": {
    en: "That card reader was being unpaired or deleted while it was being added. Check the list and try again.",
    es: "Ese lector de tarjetas se estaba desvinculando o eliminando mientras se añadía. Revisa la lista e inténtalo de nuevo.",
  },
  "payment.provider_disabled": {
    en: "Turn on this provider in Modules before adding a reader",
    es: "Activa este proveedor en Módulos antes de añadir un lector",
  },
  "payment.provider_in_use": {
    en: "Delete or unpair this provider's card readers before disconnecting it",
    es: "Elimina o desvincula los lectores de tarjetas de este proveedor antes de desconectarlo",
  },
  "payment.provider_credential_rejected": {
    en: "The payment provider rejected those details — check them and try again",
    es: "El proveedor de pagos rechazó esos datos; revísalos e inténtalo de nuevo",
  },
  "payment.provider_merchant_ambiguous": {
    en: "That key covers more than one merchant — choose which one to connect",
    es: "Esa clave cubre más de un comercio; elige cuál conectar",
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
    en: "The reader did not pair in time — start the pairing again",
    es: "El lector no se emparejó a tiempo; vuelve a iniciar el emparejamiento",
  },
  "payment.pairing_refused": {
    en: "The reader refused to pair — check the code and try again",
    es: "El lector rechazó el emparejamiento; comprueba el código e inténtalo de nuevo",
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
    en: "Waitron cannot ask this card provider about a stuck payment, so the order stays locked. Check the payment in the provider's dashboard.",
    es: "Waitron no puede consultar un cobro pendiente con este proveedor de pagos, así que el pedido sigue bloqueado. Revisa el pago en el panel del proveedor.",
  },
  "payment.outcome_unknown": {
    en: "The card provider could not say what happened to this payment; the order stays locked. Try again in a minute.",
    es: "El proveedor de pagos no pudo confirmar qué pasó con este cobro; el pedido sigue bloqueado. Vuelve a intentarlo en un minuto.",
  },
  "bill.allocation_changed": {
    en: "The amounts changed. Check the refreshed amounts and confirm again.",
    es: "Los importes han cambiado. Revisa los importes actualizados y confirma de nuevo.",
  },
  "bill.tip_not_allowed": {
    en: "Tips are off. Refund the excess at the card provider, then check the remaining money again.",
    es: "Las propinas están desactivadas. Devuelve el exceso en el proveedor de tarjetas y vuelve a comprobar el dinero restante.",
  },
  "bill.nothing_outstanding": {
    en: "This bill has nothing left to pay. Refund the remaining money at the card provider, then confirm the full refund.",
    es: "Esta cuenta no tiene nada pendiente de pago. Devuelve el dinero restante en el proveedor de tarjetas y confirma la devolución completa.",
  },
  "order.payment_in_flight": {
    en: "Another card payment is still unresolved. Check its outcome before trying again.",
    es: "Otro pago con tarjeta sigue sin resolverse. Comprueba su resultado antes de intentarlo de nuevo.",
  },
  "bill.refund_in_progress": {
    en: "A refund is still unresolved. Check its outcome before trying again.",
    es: "Una devolución sigue sin resolverse. Comprueba su resultado antes de intentarlo de nuevo.",
  },
  "bill.payment_not_found": {
    en: "That payment towards a bill no longer exists. Refresh the list.",
    es: "Ese pago a cuenta de una cuenta ya no existe. Actualiza la lista.",
  },
  "bill.payment_not_stuck": {
    en: "This card payment is no longer waiting, or it is being handled right now. Refresh the list.",
    es: "Este pago con tarjeta ya no está pendiente, o se está gestionando ahora mismo. Actualiza la lista.",
  },
  "bill.payment_outcome_unconfirmed": {
    en: "Waitron could not confirm what happened to this card payment, so nothing was recorded and the bill stays locked. Ask the card provider about it again from this list; if it still cannot be confirmed, check the payment in the provider's own dashboard and record the outcome it confirms.",
    es: "Waitron no ha podido confirmar qué pasó con este pago con tarjeta, así que no se ha registrado nada y la cuenta sigue bloqueada. Vuelve a consultarlo con el proveedor de pagos desde esta lista; si sigue sin confirmarse, comprueba el pago en el panel del proveedor y registra el resultado que confirme.",
  },
  "bill.refund_not_found": {
    en: "That refund no longer exists. Refresh the list.",
    es: "Esa devolución ya no existe. Actualiza la lista.",
  },
  "tender.refund_not_found": {
    en: "That refund could not be found. Refresh the list.",
    es: "No se ha encontrado esa devolución. Actualiza la lista.",
  },
  "tender.refund_not_stuck": {
    en: "This refund is no longer waiting, or it is being checked right now. Refresh the list.",
    es: "Esta devolución ya no está pendiente, o se está comprobando ahora mismo. Actualiza la lista.",
  },
  "tender.refund_outcome_unconfirmed": {
    en: "The provider has not confirmed this refund's outcome. It stays pending and the original invoice is unchanged. Record an outcome only after the provider confirms it.",
    es: "El proveedor no ha confirmado el resultado de esta devolución. Sigue pendiente y la factura original no cambia. Registra un resultado solo cuando el proveedor lo confirme.",
  },
  "tender.attestation_contradicted": {
    en: "Waitron's records show this refund was never sent, so it cannot be recorded as completed.",
    es: "Los registros de Waitron muestran que esta devolución nunca se envió, así que no se puede registrar como completada.",
  },
  "bill.refund_not_stuck": {
    en: "This refund is no longer waiting, or it is being checked right now. Refresh the list.",
    es: "Esta devolución ya no está pendiente, o se está comprobando ahora mismo. Actualiza la lista.",
  },
  "bill.refund_outcome_unconfirmed": {
    en: "The card provider does not show what happened to this refund, so nothing was recorded and the bill stays locked. Check the refund in the provider's own dashboard, then record the outcome it confirms.",
    es: "El proveedor de pagos no muestra qué pasó con esta devolución, así que no se ha registrado nada y la cuenta sigue bloqueada. Comprueba la devolución en el panel del proveedor y registra el resultado que confirme.",
  },
  "payment.not_refundable": {
    en: "This card payment can no longer be refunded. Check the refund in the card provider's own dashboard, then refresh the list.",
    es: "Este pago con tarjeta ya no se puede devolver. Comprueba la devolución en el panel del proveedor de pagos y actualiza la lista.",
  },
  "payment.refund_exceeds_capture": {
    en: "That is more than is left to refund on this card payment. Check the refund in the card provider's own dashboard, then refresh the list.",
    es: "Es más de lo que queda por devolver de este pago con tarjeta. Comprueba la devolución en el panel del proveedor de pagos y actualiza la lista.",
  },
  "bill.attestation_contradicted": {
    en: "Waitron's own records contradict that outcome, so it was not recorded. Check what the card provider shows again.",
    es: "Los registros de Waitron contradicen ese resultado, así que no se ha registrado. Vuelve a comprobar lo que muestra el proveedor de pagos.",
  },
  "membership.self_reset_failed": {
    en: "The box couldn’t start the reset. Try again.",
    es: "El servidor no pudo iniciar el restablecimiento. Inténtalo de nuevo.",
    "ca-ES": "El servidor no ha pogut iniciar el restabliment. Torna-ho a provar.",
  },
  "membership.node_not_found": {
    en: "That box is not on this venue's list of boxes. Refresh the list.",
    es: "Ese servidor no está en la lista de servidores del local. Actualiza la lista.",
    "ca-ES": "Aquest servidor no és a la llista de servidors del local. Actualitza la llista.",
    "ca-ES-valencia":
      "Este servidor no està en la llista de servidors del local. Actualitza la llista.",
  },
  "membership.not_primary": {
    en: "Only the main box can remove a box or clear it from the list. Open this page on the main box.",
    es: "Solo el servidor principal puede retirar un servidor o quitarlo de la lista. Abre esta página en el servidor principal.",
    "ca-ES":
      "Només el servidor principal pot treure un servidor del local o treure’l de la llista. Obre aquesta pàgina al servidor principal.",
    "ca-ES-valencia":
      "Només el servidor principal pot traure un servidor del local o traure’l de la llista. Obri esta pàgina en el servidor principal.",
  },
  "membership.node_is_primary": {
    en: "The main box cannot be removed or cleared from the list.",
    es: "El servidor principal no se puede retirar ni quitar de la lista.",
    "ca-ES": "No es pot treure el servidor principal del local ni de la llista.",
    "ca-ES-valencia": "No es pot traure el servidor principal del local ni de la llista.",
  },
  "membership.reset_statement_required": {
    en: "This box was the main box before and has not returned its invoice records and working hours, so it was not removed. Confirm that it has been wiped or will never be switched on again: switched on with its data, it could sell beside the main box.",
    es: "Este servidor fue el servidor principal y no ha devuelto sus registros de facturación y horas trabajadas, así que no se ha retirado. Confirma que se ha borrado o que no se volverá a encender nunca: encendido con sus datos, podría vender a la vez que el servidor principal.",
    "ca-ES":
      "Aquest servidor era el principal i no ha retornat els registres de facturació ni les hores treballades, per això no s’ha retirat. Confirma que s’ha esborrat o que no es tornarà a encendre mai. Si es torna a encendre amb les seves dades, podria vendre alhora que el servidor principal.",
    "ca-ES-valencia":
      "Este servidor era el principal i no ha retornat els registres de facturació ni les hores treballades, per això no s’ha retirat. Confirma que s’ha esborrat o que no es tornarà a encendre mai. Si es torna a encendre amb les seues dades, podria vendre alhora que el servidor principal.",
  },
  "membership.standby_joined": {
    en: "Confirm that this spare is switched off, and that nobody is restoring this venue from a backup or switching it to another box right now.",
    es: "Confirma que este servidor de reserva está apagado y que nadie está restaurando este local desde una copia de seguridad ni pasándolo a otro servidor en este momento.",
    "ca-ES":
      "Confirma que aquest servidor de reserva està apagat i que ara mateix ningú no està restaurant el local des d’una còpia de seguretat ni passant-lo a un altre servidor.",
    "ca-ES-valencia":
      "Confirma que este servidor de reserva està apagat i que ara mateix ningú no està restaurant el local des d’una còpia de seguretat ni passant-lo a un altre servidor.",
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
    en: "The new box has not chosen Join yet. Choose Join on the new box, then Add as spare here.",
    es: "El servidor nuevo aún no ha elegido Unirse. Elige Unirse en el servidor nuevo y después Añadir como reserva aquí.",
    "ca-ES":
      "Encara no s’ha triat «Uneix-te» al servidor nou. Tria-hi «Uneix-te» i després tria «Afegeix com a servidor de reserva» aquí.",
    "ca-ES-valencia":
      "Encara no s’ha triat «Unix-te» en el servidor nou. Tria «Unix-te» allí i després tria «Afig com a servidor de reserva» ací.",
  },
  "mirror.join_in_progress": {
    en: "This box's copy is already being prepared. Wait a moment.",
    es: "Ya se está preparando la copia para este servidor. Espera un momento.",
    "ca-ES": "Ja s’està preparant la còpia per a aquest servidor. Espera un moment.",
    "ca-ES-valencia": "Ja s’està preparant la còpia per a este servidor. Espera un moment.",
  },
  "mirror.join_other_approved": {
    en: "Another box is being added as a spare, or was added a moment ago. Wait for it to finish joining, then try this one again in a few minutes.",
    es: "Se está añadiendo otro servidor como reserva, o se añadió hace un momento. Espera a que termine de unirse y vuelve a intentarlo con este dentro de unos minutos.",
    "ca-ES":
      "S’està afegint un altre servidor de reserva o se n’ha afegit un fa un moment. Espera que s’acabi d’incorporar i torna-ho a provar amb aquest d’aquí a uns minuts.",
    "ca-ES-valencia":
      "S’està afegint un altre servidor de reserva o se n’ha afegit un fa un moment. Espera que s’acabe d’incorporar i torna-ho a provar amb este d’ací a uns minuts.",
  },
  "mirror.join_stopped_after_listing": {
    en: "This join stopped while the new box's copy was being prepared, so nothing was sent, but this page now lists the new box. Choose Remove from venue in its row, then Clear from list, then choose Start again on the new box.",
    es: "Esta unión se detuvo mientras se preparaba la copia del servidor nuevo, así que no se ha enviado nada, pero esta página ya muestra el servidor nuevo. Elige Retirar del local en su fila y después Quitar de la lista; luego elige Empezar de nuevo en el servidor nuevo.",
    "ca-ES":
      "La incorporació s’ha aturat mentre es preparava la còpia del servidor nou. No s’ha enviat res, però el servidor nou ja surt a la llista. A la seva fila, tria «Treu del local» i després «Treu de la llista». Al servidor nou, tria «Torna a començar».",
    "ca-ES-valencia":
      "La incorporació s’ha parat mentre es preparava la còpia del servidor nou. No s’ha enviat res, però el servidor nou ja apareix en la llista. En la seua fila, tria «Trau del local» i després «Trau de la llista». En el servidor nou, tria «Torna a començar».",
  },
  "mirror.spare_already_joined": {
    en: "This venue already has a spare box. Remove it on this page before adding another.",
    es: "Este local ya tiene un servidor de reserva. Retíralo en esta página antes de añadir otro.",
    "ca-ES":
      "Aquest local ja té un servidor de reserva. Treu-lo del local en aquesta pàgina abans d’afegir-ne un altre.",
    "ca-ES-valencia":
      "Este local ja té un servidor de reserva. Trau-lo del local en esta pàgina abans d’afegir-ne un altre.",
  },
  "mirror.bucket_stream_active": {
    en: "Continuous copy to your backup location is on. Turn it off under Backups to add a spare; your backup location then stops receiving the venue's changes.",
    es: "La copia continua a tu ubicación de la copia de seguridad está activada. Desactívala en Copias de seguridad para añadir un servidor de reserva; tu ubicación de la copia de seguridad dejará de recibir los cambios del local.",
    "ca-ES":
      "La còpia contínua a la teva ubicació de la còpia de seguretat està activada. Desactiva-la a «Còpies de seguretat» per afegir un servidor de reserva. La teva ubicació de la còpia de seguretat deixarà de rebre els canvis del local.",
    "ca-ES-valencia":
      "La còpia contínua a la teua ubicació de la còpia de seguretat està activada. Desactiva-la en «Còpies de seguretat» per a afegir un servidor de reserva. La teua ubicació de la còpia de seguretat deixarà de rebre els canvis del local.",
  },
  "mirror.clocks_apart": {
    en: "The two boxes' clocks are more than 10 minutes apart (this box {primaryAt}, the new box {standbyAt}). If the new box's time is wrong, connect it to the internet for a minute so it sets its clock, then choose No on it and Join again.",
    es: "Los relojes de los dos servidores se separan más de 10 minutos (este {primaryAt}, el nuevo {standbyAt}). Si la hora del servidor nuevo es incorrecta, conéctalo a internet un minuto para que ajuste su reloj y elige No en él y después Unirse otra vez.",
    "ca-ES":
      "Hi ha més de 10 minuts de diferència entre els rellotges dels dos servidors (aquest marca {primaryAt} i el nou, {standbyAt}). Si l’hora del servidor nou és incorrecta, connecta’l a internet durant un minut perquè s’ajusti el rellotge. Després tria-hi «No» i torna a triar «Uneix-te».",
    "ca-ES-valencia":
      "Hi ha més de 10 minuts de diferència entre els rellotges dels dos servidors (este marca {primaryAt} i el nou, {standbyAt}). Si l’hora del servidor nou és incorrecta, connecta’l a internet durant un minut perquè s’ajuste el rellotge. Després tria «No» allí i torna a triar «Unix-te».",
  },
  "mirror.standby_name_taken": {
    en: "Another box here has the same short name as the new box. Choose No on the new box, then Join again; it picks a new name.",
    es: "Otro servidor de este local tiene el mismo nombre corto que el nuevo. Elige No en el servidor nuevo y después Unirse otra vez; tomará otro nombre.",
    "ca-ES":
      "Un altre servidor d’aquest local té el mateix nom curt que el servidor nou. Al servidor nou, tria «No» i torna a triar «Uneix-te». El servidor triarà un altre nom.",
    "ca-ES-valencia":
      "Un altre servidor d’este local té el mateix nom curt que el servidor nou. En el servidor nou, tria «No» i torna a triar «Unix-te». El servidor triarà un altre nom.",
  },
  "mirror.membership_full": {
    en: "This venue's list of boxes is full ({limit} boxes). If a box is already removed, choose Clear from list on it. Otherwise, choose Remove from venue on a box you no longer use, then Clear from list. Then choose Start again on the new box.",
    es: "La lista de servidores de este local está llena ({limit} servidores). Si ya hay un servidor retirado, elige Quitar de la lista en ese servidor. Si no, elige Retirar del local en un servidor que ya no uses y después Quitar de la lista. Luego elige Empezar de nuevo en el servidor nuevo.",
    "ca-ES":
      "La llista de servidors d’aquest local és plena ({limit} servidors). Si ja hi ha un servidor retirat, tria «Treu de la llista» a la seva fila. Si no, tria «Treu del local» en un servidor que ja no facis servir i després «Treu de la llista». Al servidor nou, tria «Torna a començar».",
    "ca-ES-valencia":
      "La llista de servidors d’este local està plena ({limit} servidors). Si ja hi ha un servidor retirat, tria «Trau de la llista» en la seua fila. Si no, tria «Trau del local» en un servidor que ja no faces servir i després «Trau de la llista». En el servidor nou, tria «Torna a començar».",
  },
  "mirror.standby_removed": {
    en: "The new box asked under the name of a box removed from this venue. Choose No on the new box, then Join again; it picks a new name.",
    es: "El servidor nuevo lo pidió con el nombre de un servidor retirado de este local. Elige No en el servidor nuevo y después Unirse otra vez; tomará otro nombre.",
    "ca-ES":
      "El servidor nou ha demanat incorporar-se amb el nom d’un servidor retirat del local. Al servidor nou, tria «No» i torna a triar «Uneix-te». El servidor triarà un altre nom.",
    "ca-ES-valencia":
      "El servidor nou ha demanat incorporar-se amb el nom d’un servidor retirat del local. En el servidor nou, tria «No» i torna a triar «Unix-te». El servidor triarà un altre nom.",
  },
  "mirror.standby_invalid": {
    en: "The new box's request could not be read, so nothing was sent. Choose Start again on the new box.",
    es: "No se ha podido leer la solicitud del servidor nuevo, así que no se ha enviado nada. Elige Empezar de nuevo en el servidor nuevo.",
    "ca-ES":
      "No s’ha pogut llegir la sol·licitud del servidor nou i no s’ha enviat res. Al servidor nou, tria «Torna a començar».",
    "ca-ES-valencia":
      "No s’ha pogut llegir la sol·licitud del servidor nou i no s’ha enviat res. En el servidor nou, tria «Torna a començar».",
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
    en: "The list of boxes was being changed at the same moment. Try again.",
    es: "La lista de servidores se estaba cambiando en ese mismo momento. Vuelve a intentarlo.",
    "ca-ES": "La llista de servidors s’estava canviant en aquell moment. Torna-ho a provar.",
  },
  "handover.request_invalid": {
    en: "The request to hand the work over to another box was not valid, so nothing was changed. Start the handover again.",
    es: "La solicitud para pasar el trabajo a otro servidor no era válida, así que no se ha cambiado nada. Vuelve a empezar el traspaso.",
    "ca-ES":
      "La sol·licitud de traspàs a un altre servidor no era vàlida i no s’ha canviat res. Torna a iniciar el traspàs.",
  },
  "handover.step_out_of_order": {
    en: "The handover is at a different stage, so this step cannot be taken now. Refresh the page to see where it stands.",
    es: "El traspaso está en otra fase, así que este paso no se puede dar ahora. Actualiza la página para ver en qué punto está.",
    "ca-ES":
      "El traspàs és en una altra fase i ara no es pot fer aquest pas. Actualitza la pàgina per veure en quin punt es troba.",
    "ca-ES-valencia":
      "El traspàs està en una altra fase i ara no es pot fer este pas. Actualitza la pàgina per a vore en quin punt es troba.",
  },
  "handover.operation_conflict": {
    en: "This handover was already started with different details, so nothing was changed. Start a new handover.",
    es: "Este traspaso ya se empezó con otros datos, así que no se ha cambiado nada. Empieza un traspaso nuevo.",
    "ca-ES":
      "Aquest traspàs ja s’havia iniciat amb altres dades i no s’ha canviat res. Inicia un traspàs nou.",
    "ca-ES-valencia":
      "Este traspàs ja s’havia iniciat amb altres dades i no s’ha canviat res. Inicia un traspàs nou.",
  },
  "handover.operation_in_progress": {
    en: "A handover is already in progress. Keep both boxes connected, and wait for it to finish before starting another handover or removing a box.",
    es: "Ya hay un traspaso en curso. Mantén los dos servidores conectados y espera a que termine antes de iniciar otro traspaso o retirar un servidor.",
    "ca-ES":
      "Ja hi ha un traspàs en curs. Mantén els dos servidors connectats i espera que acabi abans d’iniciar-ne un altre o treure un servidor del local.",
    "ca-ES-valencia":
      "Ja hi ha un traspàs en curs. Mantín els dos servidors connectats i espera que acabe abans d’iniciar-ne un altre o traure un servidor del local.",
  },
  "handover.return_outstanding": {
    en: "The last handover is still waiting for the old main box to return its invoice records and working hours. Switch it on, or choose Will not return for it on the Servers page. Will not return stops the wait; invoice records and working hours the old main box recorded after the copy this main box started from stay only on it. Or choose Wipe and remove on its row to wipe it once it is on, accepting that what it has not returned stays set aside on it.",
    es: "El último traspaso sigue esperando a que el servidor principal anterior devuelva sus registros de facturación y horas trabajadas. Enciéndelo, o elige No volverá en su fila de Servidores. No volverá deja de esperar; los registros de facturación y horas trabajadas que el servidor principal anterior hizo después de la copia con la que empezó este servidor principal se quedan solo en él. O elige Borrar y retirar en su fila para borrarlo cuando esté encendido, aceptando que lo que no ha devuelto se quede apartado en él.",
    "ca-ES":
      "L’últim traspàs encara espera que el servidor principal anterior retorni els registres de facturació i les hores treballades. Encén-lo o tria «No tornarà» a la seva fila de «Servidors». «No tornarà» posa fi a l’espera. Els registres i les hores que el servidor anterior va registrar després de la còpia amb què es va iniciar aquest servidor principal només queden al servidor anterior. També pots triar «Esborra i treu del local» a la seva fila per esborrar-lo quan estigui encès. Si ho fas, acceptes que les dades que encara no ha retornat quedin apartades al servidor anterior.",
    "ca-ES-valencia":
      "L’últim traspàs encara espera que el servidor principal anterior retorne els registres de facturació i les hores treballades. Encén-lo o tria «No tornarà» en la seua fila de «Servidors». «No tornarà» posa fi a l’espera. Els registres i les hores que el servidor anterior va registrar després de la còpia amb què es va iniciar este servidor principal només queden en el servidor anterior. També pots triar «Esborra i trau del local» en la seua fila per a esborrar-lo quan estiga encés. Si ho fas, acceptes que les dades que encara no ha retornat queden apartades en el servidor anterior.",
  },
  "handover.reset_loss_unaccepted": {
    en: "The old main box has not returned all its invoice records and working hours, so it was not asked to wipe itself. Keep it switched on and connected while it returns them, then choose Wipe and remove again. Or choose Wipe and remove now and tick that you accept that what it has not returned stays set aside on it.",
    es: "El servidor principal anterior no ha devuelto todos sus registros de facturación y horas trabajadas, así que no se le ha pedido que se borre. Mantenlo encendido y conectado mientras los devuelve y luego vuelve a elegir Borrar y retirar. O elige ahora Borrar y retirar y marca que aceptas que lo que no ha devuelto se quede apartado en él.",
    "ca-ES":
      "El servidor principal anterior encara no ha retornat tots els registres de facturació i totes les hores treballades, i no se li ha demanat que s’esborri. Mantén-lo encès i connectat fins que els retorni i torna a triar «Esborra i treu del local». També pots triar «Esborra i treu del local» ara i marcar que acceptes deixar apartades al servidor anterior les dades que encara no ha retornat.",
    "ca-ES-valencia":
      "El servidor principal anterior encara no ha retornat tots els registres de facturació i totes les hores treballades, i no se li ha demanat que s’esborre. Mantín-lo encés i connectat fins que els retorne i torna a triar «Esborra i trau del local». També pots triar «Esborra i trau del local» ara i marcar que acceptes deixar apartades en el servidor anterior les dades que encara no ha retornat.",
  },
  "handover.reset_not_previous_main": {
    en: "This main box did not take over directly from that old main box, so it cannot send it the wipe, and it was not asked to wipe itself. Choose Remove from venue on its row, then wipe that box from a terminal.",
    es: "Este servidor principal no sustituyó directamente a ese servidor principal anterior, así que no puede enviarle el borrado y no se le ha pedido que se borre. Elige Retirar del local en su fila y luego borra ese servidor desde un terminal.",
    "ca-ES":
      "Aquest servidor principal no va substituir directament el servidor principal anterior, així que no li pot enviar l’ordre d’esborrament i no se li ha demanat que s’esborri. Tria «Treu del local» a la fila del servidor anterior i després esborra’l des d’un terminal.",
    "ca-ES-valencia":
      "Este servidor principal no va substituir directament el servidor principal anterior, així que no li pot enviar l’orde d’esborrament i no se li ha demanat que s’esborre. Tria «Trau del local» en la fila del servidor anterior i després esborra’l des d’un terminal.",
  },
  "handover.old_box_data_unavailable": {
    en: "That box is not listed as the old main box any more, so nothing was downloaded. Refresh the list to see where it stands.",
    es: "Ese servidor ya no figura como el servidor principal anterior, así que no se ha descargado nada. Actualiza la lista para ver en qué punto está.",
    "ca-ES":
      "Aquest servidor ja no figura com a servidor principal anterior i no s’ha descarregat res. Actualitza la llista per veure en quin estat es troba.",
    "ca-ES-valencia":
      "Este servidor ja no figura com a servidor principal anterior i no s’ha descarregat res. Actualitza la llista per a vore en quin estat es troba.",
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
    en: "This box could not reach the old main box, so nothing was downloaded. Download the data from the old main box's own page, at the address above, or switch it on, connect it to the venue's network and try again.",
    es: "Este servidor no ha podido comunicarse con el servidor principal anterior, así que no se ha descargado nada. Descarga los datos desde la propia página del servidor principal anterior, en la dirección de arriba, o enciéndelo, conéctalo a la red del local y vuelve a intentarlo.",
    "ca-ES":
      "Aquest servidor no s’ha pogut comunicar amb el servidor principal anterior i no s’ha descarregat res. Descarrega les dades des de la pàgina del servidor anterior, a l’adreça de dalt, o encén-lo, connecta’l a la xarxa del local i torna-ho a provar.",
    "ca-ES-valencia":
      "Este servidor no s’ha pogut comunicar amb el servidor principal anterior i no s’ha descarregat res. Descarrega les dades des de la pàgina del servidor anterior, en l’adreça de dalt, o encén-lo, connecta’l a la xarxa del local i torna-ho a provar.",
  },
  "handover.old_box_data_refused": {
    en: "The old main box did not send a file this box could check, so nothing was downloaded. Try again in a minute, or download the data from the old main box's own page, at the address above.",
    es: "El servidor principal anterior no ha enviado un archivo que este servidor pueda comprobar, así que no se ha descargado nada. Vuelve a intentarlo dentro de un minuto o descarga los datos desde la propia página del servidor principal anterior, en la dirección de arriba.",
    "ca-ES":
      "El servidor principal anterior no ha enviat cap fitxer que aquest servidor pugui comprovar i no s’ha descarregat res. Torna-ho a provar d’aquí a un minut o descarrega les dades des de la pàgina del servidor anterior, a l’adreça de dalt.",
    "ca-ES-valencia":
      "El servidor principal anterior no ha enviat cap fitxer que este servidor puga comprovar i no s’ha descarregat res. Torna-ho a provar d’ací a un minut o descarrega les dades des de la pàgina del servidor anterior, en l’adreça de dalt.",
  },
  "handover.old_box_data_busy": {
    en: "Another download of the old main box's data is running, so nothing was downloaded this time. Try again in a minute.",
    es: "Ya hay otra descarga de los datos del servidor principal anterior en curso, así que esta vez no se ha descargado nada. Vuelve a intentarlo dentro de un minuto.",
    "ca-ES":
      "Ja hi ha una altra descàrrega de les dades del servidor principal anterior en curs. Aquesta vegada no s’ha descarregat res. Torna-ho a provar d’aquí a un minut.",
    "ca-ES-valencia":
      "Ja hi ha una altra descàrrega de les dades del servidor principal anterior en curs. Esta vegada no s’ha descarregat res. Torna-ho a provar d’ací a un minut.",
  },
  "handover.old_box_data_too_large": {
    en: "The old main box's file is too large to pass on through this box, so nothing was downloaded. Download it from the old main box's own page, at the address above.",
    es: "El archivo del servidor principal anterior es demasiado grande para pasarlo por este servidor, así que no se ha descargado nada. Descárgalo desde la propia página del servidor principal anterior, en la dirección de arriba.",
    "ca-ES":
      "El fitxer del servidor principal anterior és massa gran per enviar-lo a través d’aquest servidor i no s’ha descarregat res. Descarrega’l des de la pàgina del servidor anterior, a l’adreça de dalt.",
    "ca-ES-valencia":
      "El fitxer del servidor principal anterior és massa gran per a enviar-lo a través d’este servidor i no s’ha descarregat res. Descarrega’l des de la pàgina del servidor anterior, en l’adreça de dalt.",
  },
  "membership.node_not_replaced": {
    en: "That box is not listed as a replaced main box any more, so it was not asked to wipe itself. Refresh the list to see where it stands.",
    es: "Ese servidor ya no figura como un servidor principal sustituido, así que no se le ha pedido que se borre. Actualiza la lista para ver en qué punto está.",
    "ca-ES":
      "Aquest servidor ja no figura com a servidor principal substituït. No se li ha demanat que s’esborri. Actualitza la llista per veure en quin estat es troba.",
    "ca-ES-valencia":
      "Este servidor ja no figura com a servidor principal substituït. No se li ha demanat que s’esborre. Actualitza la llista per a vore en quin estat es troba.",
  },
  "handover.return_not_outstanding": {
    en: "No handover here is waiting for that box to return its invoice records and working hours, so nothing was changed. Refresh the list.",
    es: "Ningún traspaso de este servidor está esperando a que ese servidor devuelva sus registros de facturación y horas trabajadas, así que no se ha cambiado nada. Actualiza la lista.",
    "ca-ES":
      "Cap traspàs d’aquest servidor espera que aquell servidor retorni els registres de facturació i les hores treballades. No s’ha canviat res. Actualitza la llista.",
    "ca-ES-valencia":
      "Cap traspàs d’este servidor espera que aquell servidor retorne els registres de facturació i les hores treballades. No s’ha canviat res. Actualitza la llista.",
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
    en: "The database contains changes this version of Waitron does not recognise. Install the same or a newer version of Waitron before trying again.",
    es: "La base de datos contiene cambios que esta versión de Waitron no reconoce. Instala la misma versión de Waitron o una más reciente antes de volver a intentarlo.",
  },
  "box.shutdown_in_progress": {
    en: "This box is paused for shutdown. Open Box status to see its progress.",
    es: "Este servidor está en pausa para apagarse. Abre Estado del servidor para ver el progreso.",
  },
  "box.shutdown_spare_unchecked": {
    en: "Waitron could not confirm that the spare box received the final update.",
    es: "Waitron no pudo confirmar que el servidor de reserva recibió la última actualización.",
  },
  "box.shutdown_bucket_unchecked": {
    en: "Waitron could not confirm that your backup location received the final update. Check the connection and choose Retry check. To restart the continuous copy or change its settings, choose Cancel and resume work, then open Backups.",
    es: "Waitron no pudo confirmar que la ubicación de la copia de seguridad recibió la última actualización. Comprueba la conexión y elige Volver a comprobar. Para reiniciar la copia continua o cambiar sus ajustes, elige Cancelar y reanudar el trabajo y abre Copias de seguridad.",
  },
  "box.shutdown_unavailable": {
    en: "Checked shutdown needs the main box with Cloud off. If this box has a joined spare and a direct continuous copy, open the Servers page to hand over. If the joined spare is offline, reconnect it before trying again. Turn on saved backups with at least one destination, or download a copy with a numbered backup key if there are no saved backup settings.",
    es: "Para apagar con comprobación, usa el servidor principal con Cloud desactivado. Si este servidor tiene uno de reserva vinculado y una copia continua directa, abre Servidores para transferir el servicio. Si el servidor de reserva vinculado está desconectado, vuelve a conectarlo antes de intentarlo de nuevo. Activa las copias guardadas con al menos un destino o descarga una copia con una clave numerada si no hay ajustes de copia guardados.",
  },
  "handover.stepping_down": {
    en: "This box is handing over or has handed over the venue, so it refused this action. Use the main box’s address once that box is taking sales.",
    es: "Este servidor está traspasando el local o ya lo ha traspasado, así que ha rechazado esta acción. Usa la dirección del servidor principal cuando ese servidor acepte ventas.",
    "ca-ES":
      "Aquest servidor està traspassant el servei del local o ja l’ha traspassat. Per això ha rebutjat l’acció. Fes servir l’adreça del servidor principal quan aquell servidor ja accepti vendes.",
    "ca-ES-valencia":
      "Este servidor està traspassant el servici del local o ja l’ha traspassat. Per això ha rebutjat l’acció. Fes servir l’adreça del servidor principal quan eixe servidor ja accepte vendes.",
  },
  "handover.known_handover": {
    en: "This box has already handed over the venue. Open the current main box’s address to continue.",
    es: "Este servidor ya ha traspasado el local. Abre la dirección del servidor principal actual para continuar.",
    "ca-ES":
      "Aquest servidor ja ha traspassat el local. Obre l’adreça del servidor principal actual per continuar.",
    "ca-ES-valencia":
      "Este servidor ja ha traspassat el local. Obri l’adreça del servidor principal actual per a continuar.",
  },
  "handover.peer_unknown": {
    en: "The sending box is not trusted for this request. Check the list of boxes on the current main box before trying again.",
    es: "El servidor que envía la solicitud no está autorizado para hacerla. Revisa la lista de servidores en el servidor principal actual antes de volver a intentarlo.",
    "ca-ES":
      "El servidor que ha enviat la sol·licitud no està autoritzat a fer-la. Revisa la llista de servidors al servidor principal actual abans de tornar-ho a provar.",
    "ca-ES-valencia":
      "El servidor que ha enviat la sol·licitud no està autoritzat a fer-la. Revisa la llista de servidors en el servidor principal actual abans de tornar-ho a provar.",
  },
  "handover.not_stepped_down": {
    en: "The old box has not confirmed that it stopped for this handover. Keep both boxes connected and check the handover’s progress on the old box.",
    es: "El servidor antiguo no ha confirmado que se haya detenido para este traspaso. Mantén ambos servidores conectados y consulta el progreso del traspaso en el servidor antiguo.",
  },
  "handover.operation_unknown": {
    en: "That box has no record of this handover. Open the Servers page on the current main box to check the current handover.",
    es: "Ese servidor no tiene constancia de este traspaso. Abre la página Servidores en el servidor principal actual para consultar el traspaso actual.",
    "ca-ES":
      "Aquest servidor no té constància del traspàs. Obre «Servidors» al servidor principal actual per consultar el traspàs en curs.",
    "ca-ES-valencia":
      "Este servidor no té constància del traspàs. Obri «Servidors» en el servidor principal actual per a consultar el traspàs en curs.",
  },
  "handover.final_copy_changed": {
    en: "The old box’s venue data changed after its final copy was made. Keep both boxes connected while the copy is requested again.",
    es: "Los datos del local en el servidor antiguo han cambiado después de hacer su copia final. Mantén ambos servidores conectados mientras se vuelve a pedir la copia.",
  },
  "handover.source_unreachable": {
    en: "This box could not complete this handover step. It retries by itself. Check both boxes’ power, connections and free disk space, and the old box’s entry in the list of boxes.",
    es: "Este servidor no ha podido completar este paso del traspaso. Lo reintenta solo. Comprueba la alimentación, las conexiones y el espacio libre de ambos servidores, y la entrada del servidor antiguo en la lista de servidores.",
  },
  "handover.not_a_spare": {
    en: "This box is not a spare and cannot accept this handover. Open the Servers page on the main box and choose a joined spare.",
    es: "Este servidor no es de reserva y no puede aceptar este traspaso. Abre la página Servidores en el servidor principal y elige un servidor de reserva que ya se haya unido.",
    "ca-ES":
      "Aquest servidor no és de reserva i no pot acceptar el traspàs. Obre «Servidors» al servidor principal i tria un servidor de reserva que ja s’hagi incorporat.",
    "ca-ES-valencia":
      "Este servidor no és de reserva i no pot acceptar el traspàs. Obri «Servidors» en el servidor principal i tria un servidor de reserva que ja s’haja incorporat.",
  },
  "handover.promotion_running": {
    en: "This box is being made the main box right now, so it did not accept this handover. Nothing was changed. If that does not finish, start the handover again.",
    es: "Este servidor está pasando a ser el servidor principal en este momento, así que no ha aceptado el traspaso. No se ha cambiado nada. Si eso no termina, vuelve a empezar el traspaso.",
    "ca-ES":
      "Aquest servidor està passant a ser el servidor principal i no ha acceptat el traspàs. No s’ha canviat res. Si el canvi no acaba, torna a iniciar el traspàs.",
    "ca-ES-valencia":
      "Este servidor està passant a ser el servidor principal i no ha acceptat el traspàs. No s’ha canviat res. Si el canvi no acaba, torna a iniciar el traspàs.",
  },
  "handover.membership_mismatch": {
    en: "The boxes disagree about the venue or its list of boxes, or the sender is not listed as main. Check the Servers page on the current main box before trying again.",
    es: "Los servidores no coinciden en el local o en su lista de servidores, o el remitente no figura como principal. Revisa la página Servidores en el servidor principal actual antes de volver a intentarlo.",
    "ca-ES":
      "Els servidors no coincideixen sobre quin és el local o quins servidors hi ha a la llista, o bé el servidor que ha enviat la sol·licitud no hi figura com a principal. Revisa «Servidors» al servidor principal actual abans de tornar-ho a provar.",
    "ca-ES-valencia":
      "Els servidors no coincidixen sobre quin és el local o quins servidors hi ha en la llista, o bé el servidor que ha enviat la sol·licitud no hi figura com a principal. Revisa «Servidors» en el servidor principal actual abans de tornar-ho a provar.",
  },
  "handover.not_main_box": {
    en: "This box is not the main box. Open the Servers page at the main box’s address to start a handover.",
    es: "Este servidor no es el principal. Abre la página Servidores en la dirección del servidor principal para iniciar un traspaso.",
    "ca-ES":
      "Aquest servidor no és el principal. Per iniciar un traspàs, obre «Servidors» a l’adreça del servidor principal.",
    "ca-ES-valencia":
      "Este servidor no és el principal. Per a iniciar un traspàs, obri «Servidors» en l’adreça del servidor principal.",
  },
  "handover.venue_not_supported": {
    en: "This venue’s way of filing invoices does not support handover yet. Choose Stop and keep using the main box.",
    es: "La forma de presentar facturas de este local aún no admite el traspaso. Elige Parar y sigue usando el servidor principal.",
    "ca-ES":
      "La manera com aquest local presenta les factures encara no admet el traspàs. Tria «Atura» i continua fent servir el servidor principal.",
    "ca-ES-valencia":
      "La manera com este local presenta les factures encara no admet el traspàs. Tria «Para» i continua fent servir el servidor principal.",
  },
  "handover.destination_not_spare": {
    en: "That box is not listed as a spare. Choose Stop and check the list on the Servers page before choosing a spare.",
    es: "Ese servidor no figura como reserva. Elige Parar y revisa la lista actual de Servidores antes de elegir un servidor de reserva.",
    "ca-ES":
      "El servidor triat no figura com a servidor de reserva. Tria «Atura» i revisa la llista de «Servidors» abans de triar-ne un.",
    "ca-ES-valencia":
      "El servidor triat no figura com a servidor de reserva. Tria «Para» i revisa la llista de «Servidors» abans de triar-ne un.",
  },
  "handover.destination_not_joined": {
    en: "That spare has not finished joining this venue. Choose Stop and finish joining it before handing over.",
    es: "Ese servidor de reserva no ha terminado de unirse a este local. Elige Parar y termina de incorporarlo antes de traspasar el local.",
    "ca-ES":
      "Aquest servidor de reserva encara no s’ha acabat d’incorporar al local. Tria «Atura» i acaba d’incorporar-lo abans de fer el traspàs.",
    "ca-ES-valencia":
      "Este servidor de reserva encara no s’ha acabat d’incorporar al local. Tria «Para» i acaba d’incorporar-lo abans de fer el traspàs.",
  },
  "handover.destination_unaddressable": {
    en: "The spare has no separate address on this box’s list. Choose Stop and finish the spare’s network setup before handing over.",
    es: "El servidor de reserva no tiene una dirección propia en la lista de este servidor. Elige Parar y termina de configurar su red antes de traspasar el local.",
    "ca-ES":
      "El servidor de reserva no té cap adreça pròpia a la llista d’aquest servidor. Tria «Atura» i acaba de configurar la xarxa del servidor de reserva abans de fer el traspàs.",
    "ca-ES-valencia":
      "El servidor de reserva no té cap adreça pròpia en la llista d’este servidor. Tria «Para» i acaba de configurar la xarxa del servidor de reserva abans de fer el traspàs.",
  },
  "handover.destination_unreachable": {
    en: "The spare did not give a verifiable answer. Check its power and network connection, then try the handover again.",
    es: "El servidor de reserva no ha dado una respuesta verificable. Comprueba su alimentación y su conexión de red y vuelve a intentar el traspaso.",
    "ca-ES":
      "El servidor de reserva no ha donat cap resposta que es pugui verificar. Comprova que estigui encès i connectat a la xarxa i torna a provar el traspàs.",
    "ca-ES-valencia":
      "El servidor de reserva no ha donat cap resposta que es puga verificar. Comprova que estiga encés i connectat a la xarxa i torna a provar el traspàs.",
  },
  "handover.restarted_before_stepdown": {
    en: "This handover was cancelled before this box handed over. Check the list on the Servers page, then start a new handover if the spare is still listed.",
    es: "Este traspaso se canceló antes de que este servidor cediera el local. Revisa la lista actual de Servidores e inicia otro traspaso si el servidor de reserva sigue en ella.",
    "ca-ES":
      "El traspàs s’ha cancel·lat abans que aquest servidor traspassés el local. Revisa la llista de «Servidors» i inicia un altre traspàs si el servidor de reserva encara hi és.",
    "ca-ES-valencia":
      "El traspàs s’ha cancel·lat abans que este servidor traspassara el local. Revisa la llista de «Servidors» i inicia un altre traspàs si el servidor de reserva encara hi està.",
  },
  "handover.superseded_during_start": {
    en: "Another box took over or the venue’s list of boxes changed. Open the current main box’s address to continue.",
    es: "Otro servidor ha pasado a llevar el local o ha cambiado la lista de servidores. Abre la dirección del servidor principal actual para continuar.",
    "ca-ES":
      "Un altre servidor ha pres el relleu o la llista de servidors ha canviat. Obre l’adreça del servidor principal actual per continuar.",
    "ca-ES-valencia":
      "Un altre servidor ha pres el relleu o la llista de servidors ha canviat. Obri l’adreça del servidor principal actual per a continuar.",
  },
  "handover.membership_changed": {
    en: "The venue’s details or its list of boxes changed during this handover. Check the Servers page on the current main box before starting a new handover.",
    es: "Los datos del local o su lista de servidores han cambiado durante el traspaso. Revisa la página Servidores en el servidor principal actual antes de iniciar otro.",
    "ca-ES":
      "Durant el traspàs han canviat les dades del local o la llista de servidors. Revisa «Servidors» al servidor principal actual abans d’iniciar un altre traspàs.",
    "ca-ES-valencia":
      "Durant el traspàs han canviat les dades del local o la llista de servidors. Revisa «Servidors» en el servidor principal actual abans d’iniciar un altre traspàs.",
  },
  "handover.backup_settings_differ": {
    en: "The spare does not hold this box's backup settings, so it did not accept the handover. This box keeps selling, and sends the spare its settings by itself. Try again in a minute.",
    es: "El servidor de reserva no tiene los ajustes de copia de seguridad de este servidor, así que no ha aceptado el traspaso. Este servidor sigue vendiendo y le envía sus ajustes solo. Vuelve a intentarlo dentro de un minuto.",
    "ca-ES":
      "El servidor de reserva no té els ajustos de les còpies de seguretat d’aquest servidor i no ha acceptat el traspàs. Aquest servidor continua fent vendes i li envia els ajustos automàticament. Torna-ho a provar d’aquí a un minut.",
    "ca-ES-valencia":
      "El servidor de reserva no té els ajustos de les còpies de seguretat d’este servidor i no ha acceptat el traspàs. Este servidor continua fent vendes i li envia els ajustos automàticament. Torna-ho a provar d’ací a un minut.",
  },
  "handover.modules_differ": {
    en: "The two boxes have different software or enabled modules. Choose Stop and bring both boxes to the same software and module selection before handing over.",
    es: "Los dos servidores tienen programas o módulos activados distintos. Elige Parar y pon en ambos los mismos programas y módulos antes de traspasar el local.",
    "ca-ES":
      "Els dos servidors tenen programari o mòduls activats diferents. Tria «Atura» i configura el mateix programari i els mateixos mòduls als dos servidors abans de traspassar el local.",
    "ca-ES-valencia":
      "Els dos servidors tenen programari o mòduls activats diferents. Tria «Para» i configura el mateix programari i els mateixos mòduls en els dos servidors abans de traspassar el local.",
  },
  "handover.key_ring_mismatch": {
    en: "The spare has a missing or different encryption key needed for this venue. Choose Stop and join the spare again before handing over.",
    es: "Al servidor de reserva le falta una clave de cifrado necesaria para este local o tiene una distinta. Elige Parar y vuelve a unirlo al local antes de traspasarlo.",
    "ca-ES":
      "Al servidor de reserva li falta una clau de xifratge necessària per a aquest local o en té una de diferent. Tria «Atura» i torna a incorporar el servidor de reserva abans de traspassar el local.",
    "ca-ES-valencia":
      "Al servidor de reserva li falta una clau de xifratge necessària per a este local o en té una de diferent. Tria «Para» i torna a incorporar el servidor de reserva abans de traspassar el local.",
  },
  "handover.source_check_failed": {
    en: "This box could not verify the venue data for handover. You can keep selling here. Choose Stop and follow the handover guide before trying again.",
    es: "Este servidor no ha podido verificar los datos del local para el traspaso. Puedes seguir vendiendo aquí. Elige Parar y sigue la guía de traspaso antes de volver a intentarlo.",
    "ca-ES":
      "Aquest servidor no ha pogut verificar les dades del local per al traspàs. Pots continuar fent vendes aquí. Tria «Atura» i segueix la guia del traspàs abans de tornar-ho a provar.",
    "ca-ES-valencia":
      "Este servidor no ha pogut verificar les dades del local per al traspàs. Pots continuar fent vendes ací. Tria «Para» i seguix la guia del traspàs abans de tornar-ho a provar.",
  },
  "handover.settings_unreadable": {
    en: "This box could not read the settings needed for handover. Choose Stop, restart this box and check its start page before trying again.",
    es: "Este servidor no ha podido leer los ajustes necesarios para el traspaso. Elige Parar, reinícialo y revisa su página de inicio antes de volver a intentarlo.",
    "ca-ES":
      "Aquest servidor no ha pogut llegir els ajustos necessaris per al traspàs. Tria «Atura», reinicia el servidor i consulta’n la pàgina d’inici abans de tornar-ho a provar.",
    "ca-ES-valencia":
      "Este servidor no ha pogut llegir els ajustos necessaris per al traspàs. Tria «Para», reinicia el servidor i consulta’n la pàgina d’inici abans de tornar-ho a provar.",
  },
  "handover.destination_settings_unreadable": {
    en: "The spare could not read the settings needed for handover. Choose Stop, restart the spare and check its start page before trying again.",
    es: "El servidor de reserva no ha podido leer los ajustes necesarios para el traspaso. Elige Parar, reinícialo y revisa su página de inicio antes de volver a intentarlo.",
    "ca-ES":
      "El servidor de reserva no ha pogut llegir els ajustos necessaris per al traspàs. Tria «Atura», reinicia el servidor de reserva i consulta’n la pàgina d’inici abans de tornar-ho a provar.",
    "ca-ES-valencia":
      "El servidor de reserva no ha pogut llegir els ajustos necessaris per al traspàs. Tria «Para», reinicia el servidor de reserva i consulta’n la pàgina d’inici abans de tornar-ho a provar.",
  },
  "handover.settings_changed": {
    en: "This box’s settings changed during the handover. Check the Servers page on the current main box before starting a new handover.",
    es: "Los ajustes de este servidor han cambiado durante el traspaso. Revisa la página Servidores en el servidor principal actual antes de iniciar otro.",
    "ca-ES":
      "Els ajustos d’aquest servidor han canviat durant el traspàs. Consulta la pàgina «Servidors» al servidor principal actual abans d’iniciar un altre traspàs.",
    "ca-ES-valencia":
      "Els ajustos d’este servidor han canviat durant el traspàs. Consulta la pàgina «Servidors» en el servidor principal actual abans d’iniciar un altre traspàs.",
  },
  "handover.indicator_untrusted": {
    en: "The final copy’s description could not be verified as coming from the old box. Check the list of boxes on the current main box before trying again.",
    es: "No se ha podido verificar que la descripción de la copia final venga del servidor antiguo. Revisa la lista de servidores en el servidor principal actual antes de volver a intentarlo.",
  },
  "handover.copy_mismatch": {
    en: "This copy has not been confirmed for this handover. A controlled handover fetches it again. After an emergency restart, the switch page checks the copy again; a changed copy cannot start a saved switch.",
    es: "Esta copia no está confirmada para este traspaso. Un traspaso controlado vuelve a pedirla. Tras reiniciar durante una emergencia, la página de cambio vuelve a comprobar la copia; una copia que haya cambiado no puede iniciar un cambio guardado.",
  },
  "handover.copy_damaged": {
    en: "This copy failed its database check. A controlled handover requests another copy, but that cannot repair invalid data on the old box. If the checks keep failing, use the emergency procedure with a working backup.",
    es: "Esta copia no ha superado la comprobación de su base de datos. Un traspaso controlado pide otra copia, pero eso no repara datos inválidos en el servidor antiguo. Si las comprobaciones siguen fallando, usa el procedimiento de emergencia con una copia de seguridad válida.",
  },
  "handover.chain_broken": {
    en: "The records in this copy failed their check, so this box has not taken over. Use the emergency procedure with a backup that passes its checks.",
    es: "Los registros de esta copia no han superado su comprobación, así que este servidor no ha tomado el relevo. Usa el procedimiento de emergencia con una copia de seguridad que supere las comprobaciones.",
  },
  "handover.preparation_state_too_large": {
    en: "The saved module preparations leave too little room to accept this handover. This is a fault in Waitron; retrying the same copy will not make that file smaller.",
    es: "Los preparativos de módulos guardados dejan demasiado poco espacio para aceptar este traspaso. Es un fallo de Waitron; reintentar con la misma copia no reduce ese archivo.",
  },
  "handover.summary_mismatch": {
    en: "The copy’s contents do not match the old box’s description. Repeating the check does not repair that copy. Use the emergency procedure with a working backup.",
    es: "El contenido de la copia no coincide con la descripción del servidor antiguo. Repetir la comprobación no repara esa copia. Usa el procedimiento de emergencia con una copia de seguridad válida.",
  },
  "handover.summary_unreadable": {
    en: "This box could not read the copy’s contents to check them. Keep both boxes connected while it retries. If it keeps failing, use the emergency procedure with a working backup.",
    es: "Este servidor no ha podido leer el contenido de la copia para comprobarlo. Mantén ambos servidores conectados mientras lo reintenta. Si sigue fallando, usa el procedimiento de emergencia con una copia de seguridad válida.",
  },
  "handover.copy_lacks_destination": {
    en: "This copy has no usable record of this spare. Check the list of boxes on the old box; a controlled handover needs a spare that has finished joining.",
    es: "Esta copia no tiene un registro válido de este servidor de reserva. Revisa la lista de servidores en el servidor antiguo; un traspaso controlado necesita un servidor de reserva que haya terminado de unirse.",
  },
  "handover.authoriser_not_permitted": {
    en: "The person who authorised this handover lacks Manage boxes permission in this copy. Check their permissions on the main box before starting another handover.",
    es: "La persona que autorizó este traspaso no tiene permiso de Gestionar servidores en esta copia. Revisa sus permisos en el servidor principal antes de iniciar otro traspaso.",
  },
  "handover.preparation_state_unusable": {
    en: "This box cannot read or add to its module preparation file, so it has not placed the accepted copy. This is a fault in Waitron or this box’s disk. Retry a normal boot only after that file is repaired.",
    es: "Este servidor no puede leer o ampliar su archivo de preparación de módulos, así que no ha colocado la copia aceptada. Es un fallo de Waitron o del disco de este servidor. Reintenta un arranque normal solo después de reparar ese archivo.",
  },
  "handover.placement_failed": {
    en: "This box could not put the copy of the venue it accepted in place. The copy is kept, and Retry tries again.",
    es: "Este servidor no pudo poner en su sitio la copia del local que aceptó. La copia se conserva, y Reintentar lo vuelve a intentar.",
  },
  "handover.placement_no_room": {
    en: "This box's disk has no room for the copy of the venue it accepted: it needs room for one more whole copy. The copy is kept, and Retry tries again.",
    es: "El disco de este servidor no tiene sitio para la copia del local que aceptó: necesita sitio para otra copia entera. La copia se conserva, y Reintentar lo vuelve a intentar.",
  },
  "handover.no_room_at_offer": {
    en: "The spare could not confirm room for two whole copies of the venue plus space kept free so the box can start. This attempt has ended while the main box keeps selling. Choose Stop, make room on the spare, then hand over again.",
    es: "El servidor de reserva no ha podido confirmar sitio para dos copias enteras del local y el espacio que se mantiene libre para que el servidor pueda arrancar. Este intento ha terminado y el servidor principal sigue vendiendo. Elige Parar, haz sitio en el servidor de reserva y vuelve a traspasar el local.",
    "ca-ES":
      "El servidor de reserva no ha pogut confirmar que hi caben dues còpies senceres del local, a més de l’espai que ha de quedar lliure perquè pugui arrencar. Aquest intent s’ha acabat i el servidor principal continua fent vendes. Tria «Atura», fes lloc al servidor de reserva i torna a traspassar el local.",
    "ca-ES-valencia":
      "El servidor de reserva no ha pogut confirmar que hi caben dues còpies senceres del local, a més de l’espai que ha de quedar lliure perquè puga arrancar. Este intent s’ha acabat i el servidor principal continua fent vendes. Tria «Para», fes lloc en el servidor de reserva i torna a traspassar el local.",
  },
  "handover.no_room_to_place": {
    en: "This box's disk has no room to put the accepted copy of the venue in place. It asks the old box to give up filing once there is room. The old box stays stopped.",
    es: "El disco de este servidor no tiene sitio para poner en su sitio la copia aceptada del local. Pedirá al servidor antiguo que ceda el envío de registros cuando haya sitio. El servidor antiguo sigue detenido.",
  },
  "handover.accepted_copy_missing": {
    en: "The accepted copy is no longer on this box’s disk. This is a fault in Waitron or this box’s disk. Retry a normal boot only if that copy has been put back.",
    es: "La copia aceptada ya no está en el disco de este servidor. Es un fallo de Waitron o del disco de este servidor. Reintenta un arranque normal solo si esa copia ha vuelto a su sitio.",
  },
  "handover.source_no_longer_main": {
    en: "This box's list of boxes no longer has the old box as the main box, so this box has not taken over from it. If a newer list names the old box again, a waiting box carries on by itself, and an activation that was refused has to be sent again.",
    es: "La lista de servidores de este servidor ya no tiene al servidor antiguo como servidor principal, así que este servidor no ha asumido sus funciones. Si una lista más reciente vuelve a nombrar al servidor antiguo, un servidor en espera sigue por sí solo, y una activación rechazada hay que enviarla de nuevo.",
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
    en: "The final copy’s description cannot be read or does not match this handover. Check the handover’s progress on both boxes before trying again.",
    es: "La descripción de la copia final no se puede leer o no corresponde a este traspaso. Consulta el progreso del traspaso en ambos servidores antes de volver a intentarlo.",
  },
  "handover.copy_check_failed": {
    en: "This box could not finish checking the copy, so it has not taken over. A controlled handover retries by itself. In an emergency, choose Try again on the switch page, or use a working backup.",
    es: "Este servidor no ha podido terminar de comprobar la copia, así que no ha tomado el relevo. Un traspaso controlado lo reintenta solo. En una emergencia, elige Volver a intentarlo en la página de cambio o usa una copia de seguridad válida.",
  },
  "handover.source_still_answering": {
    en: "The old box still answers. Switch it off before an emergency switch, or use a controlled handover. Before activation, it must be off or confirm that this box replaces it.",
    es: "El servidor antiguo sigue respondiendo. Apágalo antes de un cambio de emergencia o usa un traspaso controlado. Antes de activar, debe estar apagado o confirmar que este servidor lo sustituye.",
  },
  "handover.source_not_established": {
    en: "The old box's status could not be established. Switch it off at the plug, check its address and connection, then try again.",
    es: "No se ha podido determinar el estado del servidor antiguo. Desenchúfalo, comprueba su dirección y conexión y vuelve a intentarlo.",
  },
  "handover.controlled_unresolved": {
    en: "This box has an unfinished handover that an emergency switch cannot replace. Resume that handover before starting another.",
    es: "Este servidor tiene un traspaso sin terminar que un cambio de emergencia no puede sustituir. Reanuda ese traspaso antes de iniciar otro.",
  },
  "alert.not_found": {
    en: "This alert no longer exists. Refresh the list.",
    es: "Este aviso ya no existe. Actualiza la lista.",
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
    en: "Not recorded: the box is waiting for its time to be confirmed. Confirm it on the Box status page, or with “Check the time” on a till.",
    es: "No se ha registrado: el servidor espera a que se confirme su hora. Confírmala en Estado del servidor o con «Comprobar la hora» en una caja.",
  },
  "clock.check_expired": {
    en: "The check took too long. Try again.",
    es: "La comprobación ha tardado demasiado. Vuelve a intentarlo.",
  },
  "clock.set_refused": {
    en: "The box's clock was not set. See the Clock row.",
    es: "No se ha puesto en hora el servidor. Mira la fila Reloj.",
  },
  "clock.set_failed": {
    en: "The box could not set its clock. See the Clock row.",
    es: "El servidor no ha podido poner su reloj en hora. Mira la fila Reloj.",
  },
  "theme.name_taken": {
    en: "A theme with this name already exists.",
    es: "Ya existe un tema con este nombre.",
  },
  "theme.not_found": {
    en: "This theme no longer exists.",
    es: "Este tema ya no existe.",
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

const TAKEAWAY_VAT_WORDS: Readonly<Record<string, { en: string; es: string }>> = {
  changed_to: {
    en: "Its takeaway VAT changed to {rate} while you were editing. Save again to use your choice from today.",
    es: "Su IVA para llevar cambió a {rate} mientras lo editabas. Guarda de nuevo para aplicar tu elección desde hoy.",
  },
  changed_to_product: {
    en: "Its takeaway VAT changed to its product's rate while you were editing. Save again to use your choice from today.",
    es: "Su IVA para llevar pasó a ser el de su producto mientras lo editabas. Guarda de nuevo para aplicar tu elección desde hoy.",
  },
  own_rate_before_today: {
    en: "This variant had a takeaway VAT rate of its own before today, so it keeps one. Choose {rate} to match its product from today; it will not follow the product's later changes.",
    es: "Esta variante tenía un IVA para llevar propio antes de hoy, así que lo conserva. Elige {rate} para igualarlo al de su producto desde hoy; no seguirá los cambios posteriores del producto.",
  },
  change_started: {
    en: "That change has already started, so it can no longer be removed.",
    es: "Ese cambio ya ha empezado, así que ya no se puede quitar.",
  },
  scheduled_changes: {
    en: "This variant has takeaway VAT changes scheduled, so it keeps a rate of its own. Remove them below to have it follow its product.",
    es: "Esta variante tiene cambios de IVA para llevar programados, así que conserva un IVA propio. Quítalos más abajo para que siga a su producto.",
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
        en: "{operation} is still running. Its request expires in about {seconds} seconds; try again then.",
        es: "{operation} sigue en curso. La solicitud vence en unos {seconds} segundos; inténtalo de nuevo entonces.",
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
        en: `${name} has ${count} ${count === 1 ? "problem" : "problems"}. Correct the set-menu draft before publishing this menu.`,
        es: `${name} tiene ${count} ${count === 1 ? "problema" : "problemas"}. Corrige el borrador del menú antes de publicar esta carta.`,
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
  return pickLocale({ en: en[key], es: es[key] }, locale).replace("{count}", String(count));
}
