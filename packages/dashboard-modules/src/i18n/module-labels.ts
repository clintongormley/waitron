import { registerCatalogue } from "@waitron/dashboard-kit";
export const MODULE_LABEL_KEYS: Readonly<Record<string, string>> = {
  workforce: "modules.workforce",
  "workforce-es": "modules.workforce_es",
  payments: "modules.payments",
  bookings: "modules.bookings",
  staffing: "modules.staffing",
};
export const MODULE_LABELS = {
  en: {
    "modules.loading": "Loading modules…",
    "modules.retry": "Try again",
    "nav.modules": "Modules",
    "modules.workforce": "Workforce",
    "modules.workforce_es": "Spanish workforce rules",
    "modules.bookings": "Bookings",
    "modules.payments": "Card payments",
    "modules.staffing": "Staffing",
    "modules.add": "Add a module",
    "modules.category": "Category",
    "modules.all_categories": "All categories",
    "modules.providers": "Card providers",
    "modules.state": "State",
    "modules.enabled": "Enabled",
    "modules.disabled": "Disabled",
    "modules.all": "All",
    "modules.name": "Module",
    "modules.search": "Search modules",
    "modules.configuration": "Configuration",
    "modules.configuration_unavailable": "Configuration unavailable",
    "modules.configured": "Configured",
    "modules.needs_setup": "Needs setup",
    "modules.configure": "Configure",
    "modules.provider_link_unavailable": "This card provider’s settings are no longer available.",
    "modules.turn_on": "Turn on",
    "modules.turn_off": "Turn off",
    "modules.off_explanation":
      "Stop adding readers for this provider. Saved credentials stay available for earlier payments and refunds.",
    "modules.on_explanation":
      "Allow readers to be added for this provider. Configure its credentials separately if needed.",
    "modules.remove_readers": "These card readers are still switched on:",
    "modules.open_readers": "Open Card readers",
    "modules.restart_pending": "Waiting for restart",
    "modules.bookings_explanation":
      "Save this change, then open Box status in System and choose Restart the box when service can pause. Bookings stay saved. The tills reconnect; a station send during restart may need resending.",
    "modules.payments_explanation":
      "Turn every card provider off first. Save this change, then open Box status in System and restart when service can pause. Earlier payments and refunds remain available; connected card collection is off after restart. The tills reconnect; a station send during restart may need resending.",
    "modules.workforce_es_explanation":
      "Save this change, then open Box status in System and restart when service can pause. While off, Spanish workforce checks and the Spain time-record export are unavailable. Ordinary rotas and clock records stay available. Personal-data downloads keep clock records as JSON, but omit the Spanish-format time-record PDF and Excel files while off. The tills reconnect; a station send during restart may need resending.",
    "modules.guide": "How to set up modules",
  },
  "ca-ES": {
    "modules.loading": "S’estan carregant els mòduls…",
    "modules.retry": "Torna-ho a provar",
    "nav.modules": "Mòduls",
    "modules.workforce": "Control horari",
    "modules.workforce_es": "Normativa laboral espanyola",
    "modules.bookings": "Reserves",
    "modules.payments": "Pagaments amb targeta",
    "modules.staffing": "Planificació de personal",
    "modules.add": "Afegeix un mòdul",
    "modules.category": "Categoria",
    "modules.all_categories": "Totes les categories",
    "modules.providers": "Proveïdors de targetes",
    "modules.state": "Estat",
    "modules.enabled": "Activat",
    "modules.disabled": "Desactivat",
    "modules.all": "Tots",
    "modules.name": "Mòdul",
    "modules.search": "Cerca mòduls",
    "modules.configuration": "Configuració",
    "modules.configuration_unavailable": "Configuració no disponible",
    "modules.configured": "Configurat",
    "modules.needs_setup": "Pendent de configurar",
    "modules.configure": "Configura",
    "modules.provider_link_unavailable":
      "La configuració d’aquest proveïdor de targetes ja no està disponible.",
    "modules.turn_on": "Activa",
    "modules.turn_off": "Desactiva",
    "modules.off_explanation":
      "Impedeix afegir lectors d’aquest proveïdor. Les credencials desades continuen disponibles per als pagaments anteriors i els reemborsaments.",
    "modules.on_explanation":
      "Permet afegir lectors d’aquest proveïdor. Si cal, configura les credencials per separat.",
    "modules.remove_readers": "Aquests lectors de targetes encara estan activats:",
    "modules.open_readers": "Obre Lectors de targetes",
    "modules.restart_pending": "Pendent de reinici",
    "modules.bookings_explanation":
      "Desa el canvi i obre Estat del servidor a Sistema. Quan puguis interrompre el servei, tria Reinicia el servidor. Les reserves es conserven. Els terminals es tornen a connectar. Si envies plats a una estació durant el reinici, potser els hauràs de tornar a enviar.",
    "modules.payments_explanation":
      "Primer desactiva tots els proveïdors de targetes. Desa el canvi i obre Estat del servidor a Sistema. Reinicia el servidor quan puguis interrompre el servei. Els pagaments anteriors i els reemborsaments continuen disponibles. Després del reinici es desactiva el cobrament amb lectors connectats. Els terminals es tornen a connectar. Si envies plats a una estació durant el reinici, potser els hauràs de tornar a enviar.",
    "modules.workforce_es_explanation":
      "Desa el canvi i obre Estat del servidor a Sistema. Reinicia el servidor quan puguis interrompre el servei. Amb el mòdul desactivat, no es poden fer les comprovacions de la normativa laboral espanyola ni exportar el registre horari en format espanyol. Els torns i els fitxatges continuen disponibles. La descàrrega de dades personals inclou els fitxatges en JSON, però no els fitxers PDF i Excel del registre horari en format espanyol. Els terminals es tornen a connectar. Si envies plats a una estació durant el reinici, potser els hauràs de tornar a enviar.",
    "modules.guide": "Com es configuren els mòduls",
  },
  "ca-ES-valencia": {
    "modules.add": "Afig un mòdul",
    "modules.search": "Busca mòduls",
    "modules.provider_link_unavailable":
      "La configuració d’este proveïdor de targetes ja no està disponible.",
    "modules.off_explanation":
      "Impedix afegir lectors d’este proveïdor. Les credencials guardades continuen disponibles per als pagaments anteriors i els reemborsaments.",
    "modules.on_explanation":
      "Permet afegir lectors d’este proveïdor. Si cal, configura les credencials per separat.",
    "modules.remove_readers": "Estos lectors de targetes encara estan activats:",
    "modules.open_readers": "Obri Lectors de targetes",
    "modules.bookings_explanation":
      "Guarda el canvi i obri Estat del servidor en Sistema. Quan pugues interrompre el servici, tria Reinicia el servidor. Les reserves es conserven. Els terminals es tornen a connectar. Si envies plats a una estació durant el reinici, potser els hauràs de tornar a enviar.",
    "modules.payments_explanation":
      "Primer desactiva tots els proveïdors de targetes. Guarda el canvi i obri Estat del servidor en Sistema. Reinicia el servidor quan pugues interrompre el servici. Els pagaments anteriors i els reemborsaments continuen disponibles. Després del reinici es desactiva el cobrament amb lectors connectats. Els terminals es tornen a connectar. Si envies plats a una estació durant el reinici, potser els hauràs de tornar a enviar.",
    "modules.workforce_es_explanation":
      "Guarda el canvi i obri Estat del servidor en Sistema. Reinicia el servidor quan pugues interrompre el servici. Amb el mòdul desactivat, no es poden fer les comprovacions de la normativa laboral espanyola ni exportar el registre horari en format espanyol. Els torns i els fitxatges continuen disponibles. La descàrrega de dades personals inclou els fitxatges en JSON, però no els fitxers PDF i Excel del registre horari en format espanyol. Els terminals es tornen a connectar. Si envies plats a una estació durant el reinici, potser els hauràs de tornar a enviar.",
  },
  "gl-ES": {
    "modules.loading": "Cargando módulos…",
    "modules.retry": "Téntao de novo",
    "nav.modules": "Módulos",
    "modules.workforce": "Control horario",
    "modules.workforce_es": "Normativa laboral española",
    "modules.bookings": "Reservas",
    "modules.payments": "Pagamentos con tarxeta",
    "modules.staffing": "Quendas de persoal",
    "modules.add": "Engade un módulo",
    "modules.category": "Categoría",
    "modules.all_categories": "Todas as categorías",
    "modules.providers": "Provedores de tarxetas",
    "modules.state": "Estado",
    "modules.enabled": "Activado",
    "modules.disabled": "Desactivado",
    "modules.all": "Todos",
    "modules.name": "Módulo",
    "modules.search": "Busca módulos",
    "modules.configuration": "Configuración",
    "modules.configuration_unavailable": "Configuración non dispoñible",
    "modules.configured": "Configurado",
    "modules.needs_setup": "Pendente de configurar",
    "modules.configure": "Configura",
    "modules.provider_link_unavailable":
      "Os axustes deste provedor de tarxetas xa non están dispoñibles.",
    "modules.turn_on": "Activa",
    "modules.turn_off": "Desactiva",
    "modules.off_explanation":
      "Impide engadir lectores deste provedor. As credenciais gardadas seguen dispoñibles para os pagamentos anteriores e os seus reembolsos.",
    "modules.on_explanation":
      "Permite engadir lectores deste provedor. Se cómpre, configura as credenciais por separado.",
    "modules.remove_readers": "Estes lectores de tarxetas seguen activados:",
    "modules.open_readers": "Abre Lectores de tarxetas",
    "modules.restart_pending": "Á espera do reinicio",
    "modules.bookings_explanation":
      "Garda o cambio e abre Estado do servidor en Sistema. Cando poidas interromper o servizo, escolle Reinicia o servidor. As reservas consérvanse. Os puntos de venda volven conectarse. Se envías pratos a unha estación durante o reinicio, pode que teñas que envialos de novo.",
    "modules.payments_explanation":
      "Desactiva primeiro todos os provedores de tarxetas. Garda o cambio e abre Estado do servidor en Sistema para reiniciar cando poidas interromper o servizo. Os pagamentos anteriores e os seus reembolsos seguen dispoñibles. Tras o reinicio desactívase o cobro con lectores conectados. Os puntos de venda volven conectarse. Se envías pratos a unha estación durante o reinicio, pode que teñas que envialos de novo.",
    "modules.workforce_es_explanation":
      "Garda o cambio e abre Estado do servidor en Sistema para reiniciar cando poidas interromper o servizo. Mentres o módulo estea desactivado non estarán dispoñibles as comprobacións laborais españolas nin a exportación española do rexistro horario. As quendas e as fichaxes seguen dispoñibles. A descarga de datos persoais conserva as fichaxes en JSON, pero omite os ficheiros PDF e Excel do rexistro horario en formato español. Os puntos de venda volven conectarse. Se envías pratos a unha estación durante o reinicio, pode que teñas que envialos de novo.",
    "modules.guide": "Como configurar os módulos",
  },
  es: {
    "modules.loading": "Cargando módulos…",
    "modules.retry": "Intentar de nuevo",
    "nav.modules": "Módulos",
    "modules.workforce": "Control horario",
    "modules.workforce_es": "Normativa laboral española",
    "modules.bookings": "Reservas",
    "modules.payments": "Pagos con tarjeta",
    "modules.staffing": "Planificación de personal",
    "modules.add": "Añadir un módulo",
    "modules.category": "Categoría",
    "modules.all_categories": "Todas las categorías",
    "modules.providers": "Proveedores de tarjetas",
    "modules.state": "Estado",
    "modules.enabled": "Habilitado",
    "modules.disabled": "Deshabilitado",
    "modules.all": "Todos",
    "modules.name": "Módulo",
    "modules.search": "Buscar módulos",
    "modules.configuration": "Configuración",
    "modules.configuration_unavailable": "Configuración no disponible",
    "modules.configured": "Configurado",
    "modules.needs_setup": "Necesita configuración",
    "modules.configure": "Configurar",
    "modules.provider_link_unavailable":
      "La configuración de este proveedor de tarjetas ya no está disponible.",
    "modules.turn_on": "Activar",
    "modules.turn_off": "Desactivar",
    "modules.off_explanation":
      "Deja de añadir lectores de este proveedor. Las credenciales guardadas siguen disponibles para pagos anteriores y reembolsos.",
    "modules.on_explanation":
      "Permite añadir lectores de este proveedor. Configura sus credenciales por separado si hace falta.",
    "modules.remove_readers": "Estos lectores de tarjetas siguen activados:",
    "modules.open_readers": "Abrir Lectores de tarjetas",
    "modules.restart_pending": "Pendiente de reinicio",
    "modules.bookings_explanation":
      "Guarda el cambio y abre Estado del servidor en Sistema; elige Reiniciar el servidor cuando puedas pausar el servicio. Las reservas se conservan. Las cajas se reconectan; puede que debas repetir un envío a una estación durante el reinicio.",
    "modules.payments_explanation":
      "Desactiva primero todos los proveedores de tarjeta. Guarda el cambio y abre Estado del servidor en Sistema para reiniciar cuando puedas pausar el servicio. Los pagos anteriores y sus reembolsos siguen disponibles; el cobro con tarjeta conectada queda desactivado tras reiniciar. Las cajas se reconectan; puede que debas repetir un envío a una estación.",
    "modules.workforce_es_explanation":
      "Guarda el cambio y abre Estado del servidor en Sistema para reiniciar cuando puedas pausar el servicio. Mientras está desactivado, no están disponibles las comprobaciones laborales españolas ni la exportación española del registro horario. Los turnos y fichajes siguen disponibles. La descarga de datos personales conserva los fichajes en JSON, pero omite los archivos PDF y Excel del registro horario en formato español mientras está desactivado. Las cajas se reconectan; puede que debas repetir un envío a una estación.",
    "modules.guide": "Cómo configurar los módulos",
  },
};
registerCatalogue(MODULE_LABELS);
