import { NO_ACCESS_ROLE_NAMES } from "@waitron/shared";
import type { StringKey } from "../strings.js";

export const catalanUsersAndAccessRoles = {
  "access_roles.reload": "Torna a carregar",
  "access_roles.delete_message_one": "1 persona té el rol {role}. Si l’elimines, el perdrà.",
  "access_roles.title": "Rols d’accés",
  "access_roles.add": "Afegeix un rol d’accés",
  "access_roles.name": "Nom",
  "access_roles.people": "Persones",
  "access_roles.permissions": "Permisos",
  "access_roles.sales": "Vendes",
  "access_roles.reports": "Informes i impostos",
  "access_roles.people_area": "Personal i torns",
  "access_roles.needs": "Necessita {permissions}",
  "access_roles.on_count": "{count} de {total} activats",
  "access_roles.venue": "Local i sistema",
  "access_roles.admin_fixed": "El rol Administrador sempre té tots els permisos.",
  "access_roles.copy": "Copia el rol",
  "access_roles.copy_dialog": "Copia el rol…",
  "access_roles.copy_name": "Nom del rol nou",
  "access_roles.delete": "Elimina el rol",
  "access_roles.delete_question": "Vols eliminar {role}?",
  "access_roles.delete_message": "{count} persones tenen el rol {role}. Si l’elimines, el perdran.",
  "access_roles.load_error": "No s’han pogut carregar els rols d’accés.",
  "access_roles.empty": "No hi ha cap rol d’accés.",
  "access_roles.limited":
    "Només pots canviar o copiar un rol si tens tots els permisos que concedeix.",
  "access_roles.actions": "Accions del rol",
  "permission.payments.providers.manage": "Gestiona els proveïdors de pagament",
  "permission.payments.providers.manage.help":
    "Activa o desactiva un proveïdor de pagaments amb targeta a Mòduls. Per obrir Mòduls també et cal el permís «Gestiona els dispositius i les impressores», que permet connectar i desconnectar els proveïdors.",
  "permission.payment.take": "Cobra pagaments",
  "permission.payment.take.help":
    "Accepta pagaments i retorna’ls a la targeta, cobra els comptes a la caixa, reobre un compte imprès o pagat, o tanca un compte per cobrar-lo més tard. El dispositiu també ha de permetre el mètode de pagament.",
  "permission.sale.void": "Anul·la vendes",
  "permission.sale.void.help":
    "Anul·la una venda registrada o fes servir «Tanca sense cobrar» en un compte: registra el que s’ha servit com a sense pagar o cancel·la el compte si no s’hi ha servit res. Si això corregeix o abona un rebut o una factura impresos, cal el permís «Emet rebuts i factures rectificatius». Altres membres del personal et poden demanar que ho aprovis amb el PIN.",
  "permission.sale.refund": "Fes devolucions en efectiu",
  "permission.sale.refund.help":
    "Efectiu per un pagament amb targeta, devolucions en efectiu d’un pagament cobrat un altre dia i devolucions fetes en un terminal de targetes independent. També cal per registrar una devolució feta fora de Waitron, per retornar el pagament d’una reserva i per consultar o registrar a Comprova els pagaments amb targeta una devolució amb targeta pendent del proveïdor.",
  "permission.sale.rectify": "Emet rebuts i factures rectificatius",
  "permission.sale.rectify.help":
    "Autoritza a emetre un rebut o una factura rectificatius. En un rebut de caixa, pot caldre aquest permís si el retorn per plats o per cortesia supera l’import que correspon als plats cancel·lats. Si la factura és completa i identifica el client, pot caldre per qualsevol retorn per plats o per cortesia. Retornar el pagament requereix un altre permís.",
  "permission.order.custom_item": "Afegeix articles personalitzats",
  "permission.order.custom_item.help":
    "Cobra un article que no és a la carta. Introdueix-ne el nom i el preu a la caixa. Si no tens permís, pots demanar a algú que el tingui que hi introdueixi el seu PIN.",
  "permission.cash.drawer": "Obre els calaixos de la caixa",
  "permission.cash.drawer.help":
    "Obre manualment un calaix des de la caixa o des d’Impressores. Es registra qui n’ha demanat i qui n’ha autoritzat l’obertura. Des d’Impressores també et cal el permís «Gestiona els dispositius i les impressores».",
  "permission.adjustment.apply": "Aplica descomptes",
  "permission.adjustment.apply.help":
    "Aplica descomptes a articles o comptes dins dels límits del motiu seleccionat i del compte. Si els superes, demana el PIN a algú amb el permís «Aprova descomptes».",
  "permission.adjustment.approve": "Aprova descomptes",
  "permission.adjustment.approve.help":
    "Aplica descomptes més enllà dels límits del motiu o del compte, treu el càrrec d’un plat que la cuina ja ha començat o servit i aprova les dues coses per a altres persones amb el teu PIN. El motiu seleccionat continua determinant quines accions pots fer.",
  "permission.report.view": "Consulta els informes",
  "permission.report.view.help":
    "Consulta els informes de vendes, ajustos i diferències de pagament després d’un traspàs al tauler. A Comandes i a Cerca un client pots consultar tot l’historial.",
  "permission.report.export": "Exporta els informes",
  "permission.report.export.help":
    "Descarrega les exportacions per a comptabilitat, les diferències de pagament, les factures i el registre horari de la resta del personal. A Comandes pots enviar factures per correu. Allà i a Cerca un client pots veure les adreces que s’han fet servir. També pots obrir les pàgines de la declaració de l’IVA i d’enviament fiscal.",
  "permission.fiscal.view": "Consulta els registres fiscals",
  "permission.fiscal.view.help":
    "Consulta les dades del certificat fiscal i els avisos fiscals. Per instal·lar o substituir un certificat et calen els permisos «Gestiona les còpies de seguretat, les actualitzacions i els certificats» i «Canvia la configuració del local».",
  "permission.invoice.inspect": "Consulta les factures per a Hisenda",
  "permission.invoice.inspect.help":
    "Cerca, obre, descarrega i imprimeix totes les factures emeses pel local, per a Hisenda. Si és l’únic permís que tens, només veuràs Factures i la configuració del teu compte.",
  "permission.fiscal.remedy": "Corregeix els enviaments fiscals",
  "permission.fiscal.remedy.help":
    "Autoritza les accions correctives de la pàgina d’enviament fiscal. Per obrir-la també et cal el permís «Exporta els informes». També pots acceptar els registres fiscals retornats en un traspàs entre servidors.",
  "permission.personal_data.export": "Exporta les dades personals",
  "permission.personal_data.export.help":
    "Descarrega una còpia de les dades d’una altra persona del personal des d’Usuaris, o les dades d’un client des de Cerca un client.",
  "permission.person.manage": "Gestiona les dades del personal",
  "permission.person.manage.help":
    "Edita noms i dades de contacte a Usuaris. Per canviar el PIN, l’accés, les invitacions o l’estat del compte d’una altra persona també et cal el permís «Gestiona els permisos del personal» i tots els permisos que tingui. Per canviar-li el correu també et cal «Canvia el correu electrònic d’altres persones».",
  "permission.person.admin": "Gestiona els permisos del personal",
  "permission.person.admin.help":
    "Crea i edita rols d’accés. A Usuaris pots assignar-los o retirar-los. Només pots canviar o assignar un rol si tens tots els permisos que concedeix.",
  "permission.person.email": "Canvia el correu electrònic d’altres persones",
  "permission.person.email.help":
    "Canvia el correu d’una altra persona a Usuaris. Et calen «Gestiona les dades del personal», «Gestiona els permisos del personal» i tots els permisos que tingui la persona. El sistema avisa l’adreça anterior.",
  "permission.schedule.manage": "Gestiona els torns",
  "permission.schedule.manage.help":
    "Planifica i publica els torns, gestiona els contractes, els perfils de regles, els rols de personal i qui els té, i tramita els canvis de torn i les absències. També pots canviar les dades de planificació del personal a Usuaris. Consulta les hores i els dies de vacances pendents de cada persona.",
  "permission.workforce.correct": "Corregeix el registre horari",
  "permission.workforce.correct.help":
    "Revisa les incidències d’assistència, proposa canvis o respon-hi i aprova les jornades acabades. Per aprovar les teves hores també et cal el permís «Aprova el teu registre horari».",
  "permission.staff_pay.manage": "Consulta i canvia els salaris i el cost de personal",
  "permission.staff_pay.manage.help":
    "Consulta i canvia els salaris als contractes. També et cal el permís «Gestiona els torns».",
  "permission.workforce.self_approve": "Aprova el teu registre horari",
  "permission.workforce.self_approve.help":
    "Aprova les teves jornades acabades i els canvis a les teves hores. També et cal el permís «Corregeix el registre horari».",
  "permission.menu.manage": "Gestiona les cartes",
  "permission.menu.manage.help":
    "Edita productes, cartes, extres, opcions i imatges dels productes. També pots publicar cartes.",
  "permission.venue.view": "Consulta la configuració del local",
  "permission.venue.view.help":
    "Consulta la configuració del local, l’ordre dels plats, l’aspecte, els rols de personal i els calendaris del personal. Per canviar cada configuració et cal el permís corresponent.",
  "permission.venue.configure": "Canvia la configuració del local",
  "permission.venue.configure.help":
    "Canvia la configuració del local, els departaments, els serveis, els plànols, els perfils de dispositiu i l’aspecte. Autoritza que un servei continuï obert o que s’enviïn plats després que s’acabi el servei.",
  "permission.hardware.manage": "Gestiona els dispositius i les impressores",
  "permission.hardware.manage.help":
    "Dona d’alta dispositius i agents d’impressió. Gestiona impressores i lectors de targetes. Connecta o desconnecta proveïdors de pagaments amb targeta i consulta els mòduls del local a Mòduls.",
  "permission.purchase.manage": "Gestiona les compres",
  "permission.purchase.manage.help":
    "Registra i revisa les factures dels proveïdors a Compres. Si hi has introduït una factura per error, elimina-la des d’allà.",
  "permission.adjustment.manage": "Gestiona els descomptes",
  "permission.adjustment.manage.help":
    "Configura els motius de cancel·lació i els motius i límits dels descomptes a Cancel·lacions i descomptes. Aplicar o aprovar descomptes requereix altres permisos.",
  "permission.booking.manage": "Gestiona les reserves",
  "permission.booking.manage.help":
    "Crea reserves a Reserves i canvia-les allà, a Cerca un client o a Comptes en una caixa. A Comandes pots veure qui va reservar la taula. Acomoda els clients, cancel·la una reserva o marca-la com a completada o com a no presentada. Si marcar-la com a no presentada, cancel·lar-la o retornar-ne el pagament corregeix el pagament de la reserva, cal el permís «Emet rebuts i factures rectificatius».",
  "permission.system.manage":
    "Gestiona les còpies de seguretat, les actualitzacions i els certificats",
  "permission.system.manage.help":
    "Gestiona les còpies de seguretat, les actualitzacions, la connexió al núvol i la Wi-Fi del servidor. Descarrega fitxers de recuperació, reinicia el servidor, consulta els diagnòstics, gestiona els informes de problemes i exporta la configuració. Instal·la certificats fiscals (també et cal «Canvia la configuració del local») i torna a provar els enviaments fiscals. Tria quants dies laborables passen abans del tancament mensual de les hores. Per canviar l’hora o el servidor de correu et cal el permís «Gestiona els servidors».",
  "permission.node.manage": "Gestiona els servidors",
  "permission.node.manage.help":
    "Prepara un servidor de reserva o una rèplica, traspassa el servei, pren el relleu amb un servidor de reserva, o retira, esborra o restableix un servidor. Confirma o corregeix l’hora i canvia el servidor de correu. Per obrir Estat del servidor et cal «Gestiona les còpies de seguretat, les actualitzacions i els certificats». Per obrir Correu electrònic et cal «Gestiona les dades del personal». La secció Servidor de correu també requereix «Gestiona les còpies de seguretat, les actualitzacions i els certificats».",
  "staff.address_unavailable": "Aquesta persona ja no està disponible.",
  "staff.title": "Usuaris",
  "staff.add_user": "Afegeix un usuari",
  "staff.field_display_name": "Nom visible",
  "staff.field_legal_name": "Cognoms, nom",
  "staff.field_role": "Rols d’accés",
  "staff.field_email": "Correu electrònic",
  "staff.field_status": "Estat",
  "staff.field_telephone": "Telèfon",
  "staff.credentials": "Mètodes d’accés",
  "staff.actions": "Accions",
  "staff.empty": "Encara no hi ha cap usuari.",
  "staff.search": "Cerca usuaris",
  "staff.filter_role": "Rols d’accés",
  "staff.filter_status": "Estat",
  "staff.filter_all_roles": "Tots els rols",
  "staff.filter_current": "Actuals",
  "staff.loading": "Carregant usuaris…",
  "staff.load_error": "No s'han pogut carregar els usuaris.",
  "staff.filter_current_help_label": "Què són els usuaris actuals?",
  "staff.filter_current_help":
    "Inclou tots els usuaris que no s’han desactivat: els actius i els pendents, que ja han rebut una invitació però encara no han configurat el compte.",
  "staff.filter_all_statuses": "Qualsevol estat",
  "staff.badge_password": "Contrasenya",
  "staff.badge_totp": "TOTP",
  "staff.invitation_sent": "El correu d’invitació està de camí.",
  "staff.invitation_captured": "La invitació està de camí a la safata del servidor.",
  "staff.invitation_unconfigured":
    "No s’ha enviat cap invitació perquè el correu no està configurat.",
  "staff.invitation_reset_throttled":
    "S’ha restablert l’accés i les invitacions anteriors ja no funcionen. No s’ha enviat una altra invitació perquè ja se n’ha demanat una en l’últim minut.",
  "staff.invitation_throttled":
    "No s’ha enviat una altra invitació perquè ja se n’ha demanat una en l’últim minut.",
  "staff.data_copy_busy": "S’està preparant una còpia de les dades de {name}…",
  "staff.data_copy_not_permitted":
    "Aquest compte ja no té permís d’administrador per descarregar les dades de {name}. En iniciar la sessió com a administrador, primer es tancarà la sessió actual.",
  "staff.data_copy_not_found":
    "{name} surt en aquesta llista, però el servidor no en té cap registre. És un error de Waitron. S’ha tornat a carregar la llista.",
  "staff.data_copy_not_found_unreloaded":
    "{name} surt en aquesta llista, però el servidor no en té cap registre. És un error de Waitron.",
  "staff.reactivate_name_taken":
    "Un altre compte ja fa servir aquest nom i no s’ha reactivat el compte. L’exportació del registre horari inclou les hores de tots dos comptes.",
  "staff.email_missing_needs_admin":
    "Aquest usuari no té adreça electrònica. No s’ha enviat cap invitació ni s’ha canviat res. Per afegir-ne una et cal permís per canviar el correu d’altres persones. Iniciar la sessió com a administrador tanca la sessió actual.",
  "person.new": "Afegeix un usuari",
  "person.name": "Nom",
  "person.first_names": "Nom o noms",
  "person.last_names": "Cognom o cognoms",
  "person.display_name": "Nom visible",
  "person.telephone": "Telèfon",
  "person.reload_job_roles": "Torna a carregar",
  "person.job_roles": "Rols de personal",
  "person.job_roles_hint": "Assignen la persona als torns i als dispositius que admeten el rol",
  "person.tips": "Participa en les propines",
  "person.tip_departments": "Participa en les propines de",
  "person.no_department": "Cap departament",
  "person.access_roles": "Rols d’accés — què pot fer",
  "person.no_access_role": NO_ACCESS_ROLE_NAMES["ca-ES"],
  "person.pin": "PIN",
  "person.email_help":
    "A aquesta adreça arriben la invitació al compte i els correus per restablir la contrasenya.",
  "person.email_help_label": "Per a què es fa servir el correu electrònic?",
  "person.edit": "Edita l’usuari",
  "person.save_role": "Desa el rol",
  "staff.email_settings": "Configuració del correu",
  "person.question_disable": "Vols desactivar {name}?",
  "person.question_reset-pin": "Vols restablir el PIN per a {name}?",
  "person.question_reset-login": "Vols restablir l’accés per a {name}?",
  "person.question_reactivate": "Vols activar {name} i enviar-li una invitació?",
  "person.question_resend-invitation": "Vols enviar una invitació nova a {name}?",
  "person.reset_pin": "Restableix el PIN",
  "person.open_contract": "Obre el contracte…",
  "person.reset_login": "Restableix l’accés",
  "person.disable": "Desactiva",
  "person.enable_and_invite": "Activa i envia una invitació",
  "person.confirm_reset_login":
    "Se suprimiran tots els mètodes d’accés, es tancarà la sessió de l’usuari i se li enviarà una invitació nova.",
  "person.confirm_reset_pin":
    "Se suprimirà el PIN actual. L’usuari no podrà fer servir la caixa fins que en creï un de nou.",
  "staff.disabled_email": "Aquest correu pertany a {name}, que té el compte desactivat.",
  "person.confirm_disable":
    "Es tancarà la sessió de la persona, se suprimiran tots els seus mètodes d’accés i se la traurà de totes les llistes de propines.",
  "person.confirm_enable": "L’usuari passarà a Pendent i rebrà una invitació nova.",
  "person.password": "Contrasenya",
  "person.set_password": "Defineix la contrasenya",
  "person.save_email": "Desa el correu",
  "person.resend_invitation": "Envia una invitació nova",
  "person.download_data": "Descarrega les seves dades",
  "action.delete": "Elimina",
  "action.delete_dialog": "Elimina…",
  "action.edit_dialog": "Edita…",
  "action.remove": "Treu",
  "action.save": "Desa",
  "categories.combobox_search": "Cerca",
  "categories.combobox_no_results": "Cap resultat",
  "table.previous_page": "Pàgina anterior",
  "table.next_page": "Pàgina següent",
  "table.page_range": "{from}–{to} de {total}",
} satisfies Partial<Record<StringKey, string>>;

export const valencianUsersAndAccessRoles = {
  "permission.personal_data.export.help":
    "Descarrega una còpia de les dades d’una altra persona del personal des d’Usuaris, o les dades d’un client des de Busca un client.",
  "staff.address_unavailable": "Esta persona ja no està disponible.",
  "access_roles.add": "Afig un rol d’accés",
  "access_roles.limited":
    "Només pots canviar o copiar un rol si tens tots els permisos que concedix.",
  "permission.payments.providers.manage.help":
    "Activa o desactiva un proveïdor de pagaments amb targeta en Mòduls. Per a obrir Mòduls també et cal el permís «Gestiona els dispositius i les impressores», que permet connectar i desconnectar els proveïdors.",
  "permission.payment.take.help":
    "Accepta pagaments i retorna’ls a la targeta, cobra els comptes a la caixa, reobri un compte imprés o pagat, o tanca un compte per a cobrar-lo més tard. El dispositiu també ha de permetre el mètode de pagament.",
  "permission.sale.void.help":
    "Anul·la una venda registrada o utilitza «Tanca sense cobrar» en un compte: registra el que s’ha servit com a sense pagar o cancel·la el compte si no s’hi ha servit res. Si això corregix o abona un rebut o una factura impresos, cal el permís «Emet rebuts i factures rectificatius». Altres membres del personal et poden demanar que ho aproves amb el PIN.",
  "permission.sale.refund.help":
    "Efectiu per un pagament amb targeta, devolucions en efectiu d’un pagament cobrat un altre dia i devolucions fetes en un terminal de targetes independent. També cal per a registrar una devolució feta fora de Waitron, per a retornar el pagament d’una reserva i per a consultar o registrar en Comprova els pagaments amb targeta una devolució amb targeta pendent del proveïdor.",
  "permission.sale.rectify.help":
    "Autoritza a emetre un rebut o una factura rectificatius. En un rebut de caixa, pot caldre este permís si el retorn per plats o per cortesia supera l’import que correspon als plats cancel·lats. Si la factura és completa i identifica el client, pot caldre per qualsevol retorn per plats o per cortesia. Retornar el pagament requerix un altre permís.",
  "permission.order.custom_item": "Afig articles personalitzats",
  "permission.order.custom_item.help":
    "Cobra un article que no està en la carta. Introduïx el nom i el preu a la caixa. Si no tens permís, pots demanar a algú que el tinga que introduïsca el seu PIN.",
  "permission.adjustment.approve.help":
    "Aplica descomptes més enllà dels límits del motiu o del compte, trau el càrrec d’un plat que la cuina ja ha començat o servit i aprova les dues coses per a altres persones amb el teu PIN. El motiu seleccionat continua determinant quines accions pots fer.",
  "permission.fiscal.remedy": "Corregix els enviaments fiscals",
  "permission.fiscal.view.help":
    "Consulta les dades del certificat fiscal i els avisos fiscals. Per a instal·lar o substituir un certificat et calen els permisos «Gestiona les còpies de seguretat, les actualitzacions i els certificats» i «Canvia la configuració del local».",
  "permission.invoice.inspect.help":
    "Busca, obri, descarrega i imprimix totes les factures emeses pel local, per a Hisenda. Si és l’únic permís que tens, només voràs Factures i la configuració del teu compte.",
  "permission.fiscal.remedy.help":
    "Autoritza les accions correctives de la pàgina d’enviament fiscal. Per a obrir-la també et cal el permís «Exporta els informes». També pots acceptar els registres fiscals retornats en un traspàs entre servidors.",
  "permission.person.manage.help":
    "Edita noms i dades de contacte en Usuaris. Per a canviar el PIN, l’accés, les invitacions o l’estat del compte d’una altra persona també et cal el permís «Gestiona els permisos del personal» i tots els permisos que tinga. Per a canviar-li el correu també et cal «Canvia el correu electrònic d’altres persones».",
  "permission.person.admin.help":
    "Crea i edita rols d’accés. En Usuaris pots assignar-los o retirar-los. Només pots canviar o assignar un rol si tens tots els permisos que concedix.",
  "permission.person.email.help":
    "Canvia el correu d’una altra persona en Usuaris. Et calen «Gestiona les dades del personal», «Gestiona els permisos del personal» i tots els permisos que tinga la persona. El sistema avisa l’adreça anterior.",
  "permission.workforce.correct": "Corregix el registre horari",
  "permission.workforce.correct.help":
    "Revisa les incidències d’assistència, proposa canvis o respon-hi i aprova les jornades acabades. Per a aprovar les teues hores també et cal el permís «Aprova el teu registre horari».",
  "permission.staff_pay.manage.help":
    "Consulta i canvia els salaris en els contractes. També et cal el permís «Gestiona els torns».",
  "permission.workforce.self_approve.help":
    "Aprova les teues jornades acabades i els canvis a les teues hores. També et cal el permís «Corregix el registre horari».",
  "permission.venue.view.help":
    "Consulta la configuració del local, l’ordre dels plats, l’aspecte, els rols de personal i els calendaris del personal. Per a canviar cada configuració et cal el permís corresponent.",
  "permission.venue.configure.help":
    "Canvia la configuració del local, els departaments, els serveis, els plànols, els perfils de dispositiu i l’aspecte. Autoritza que un servei continue obert o que s’envien plats després que s’acabe el servei.",
  "permission.purchase.manage.help":
    "Registra i revisa les factures dels proveïdors en Compres. Si hi has introduït una factura per error, elimina-la des d’allí.",
  "permission.report.view.help":
    "Consulta els informes de vendes, ajustos i diferències de pagament després d’un traspàs al tauler. En Comandes i en Busca un client pots consultar tot l’historial.",
  "permission.report.export.help":
    "Descarrega les exportacions per a comptabilitat, les diferències de pagament, les factures i el registre horari de la resta del personal. En Comandes pots enviar factures per correu. Allí i en Busca un client pots veure les adreces que s’han utilitzat. També pots obrir les pàgines de la declaració de l’IVA i d’enviament fiscal.",
  "permission.booking.manage.help":
    "Crea reserves en Reserves i canvia-les allí, en Busca un client o en Comptes en una caixa. En Comandes pots veure qui va reservar la taula. Acomoda els clients, cancel·la una reserva o marca-la com a completada o com a no presentada. Si marcar-la com a no presentada, cancel·lar-la o retornar-ne el pagament corregix el pagament de la reserva, cal el permís «Emet rebuts i factures rectificatius».",
  "permission.adjustment.manage.help":
    "Configura els motius de cancel·lació i els motius i límits dels descomptes en Cancel·lacions i descomptes. Aplicar o aprovar descomptes requerix altres permisos.",
  "permission.system.manage.help":
    "Gestiona les còpies de seguretat, les actualitzacions, la connexió al núvol i la Wi-Fi del servidor. Descarrega fitxers de recuperació, reinicia el servidor, consulta els diagnòstics, gestiona els informes de problemes i exporta la configuració. Instal·la certificats fiscals (també et cal «Canvia la configuració del local») i torna a provar els enviaments fiscals. Tria quants dies laborables passen abans del tancament mensual de les hores. Per a canviar l’hora o el servidor de correu et cal el permís «Gestiona els servidors».",
  "permission.node.manage.help":
    "Prepara un servidor de reserva o una rèplica, traspassa el servei, pren el relleu amb un servidor de reserva, o retira, esborra o restablix un servidor. Confirma o corregix l’hora i canvia el servidor de correu. Per a obrir Estat del servidor et cal «Gestiona les còpies de seguretat, les actualitzacions i els certificats». Per a obrir Correu electrònic et cal «Gestiona les dades del personal». La secció Servidor de correu també requerix «Gestiona les còpies de seguretat, les actualitzacions i els certificats».",
  "staff.add_user": "Afig un usuari",
  "staff.disabled_email": "Este correu pertany a {name}, que té el compte desactivat.",
  "staff.search": "Busca usuaris",
  "staff.filter_current_help":
    "Inclou tots els usuaris que no s’han desactivat: els actius i els pendents, que han rebut una invitació però encara no han acabat de configurar el compte.",
  "staff.invitation_sent": "El correu d’invitació està de camí.",
  "staff.invitation_captured": "La invitació està de camí a la safata del servidor.",
  "staff.invitation_unconfigured":
    "No s’ha enviat cap invitació perquè el correu no està configurat.",
  "staff.invitation_reset_throttled":
    "S’ha restablit l’accés i les invitacions anteriors ja no funcionen. No s’ha enviat una altra invitació perquè ja se n’ha demanat una en l’últim minut.",
  "staff.data_copy_not_permitted":
    "Este compte ja no té permís d’administrador per a descarregar les dades de {name}. En iniciar la sessió com a administrador, primer es tancarà la sessió actual.",
  "staff.data_copy_not_found":
    "{name} apareix en esta llista, però el servidor no en té cap registre. És un error de Waitron. S’ha tornat a carregar la llista.",
  "staff.data_copy_not_found_unreloaded":
    "{name} apareix en esta llista, però el servidor no en té cap registre. És un error de Waitron.",
  "staff.reactivate_name_taken":
    "Un altre compte ja usa este nom i no s’ha reactivat el compte. L’exportació del registre horari inclou les hores dels dos comptes.",
  "staff.email_missing_needs_admin":
    "Este usuari no té adreça electrònica. No s’ha enviat cap invitació ni s’ha canviat res. Per a afegir-ne una et cal permís per a canviar el correu d’altres persones. Iniciar la sessió com a administrador tanca la sessió actual.",
  "person.new": "Afig un usuari",
  "person.email_help":
    "A esta adreça arriben la invitació al compte i els correus per a restablir la contrasenya.",
  "person.email_help_label": "Per a què s’usa el correu electrònic?",
  "person.save_role": "Guarda el rol",
  "person.reset_pin": "Restablix el PIN",
  "person.open_contract": "Obri el contracte…",
  "person.reset_login": "Restablix l’accés",
  "person.set_password": "Definix la contrasenya",
  "person.confirm_reset_pin":
    "Se suprimirà el PIN actual. L’usuari no podrà usar la caixa fins que en cree un de nou.",
  "person.save_email": "Guarda el correu",
  "person.download_data": "Descarrega les seues dades",
  "action.remove": "Trau",
  "action.save": "Guarda",
  "categories.combobox_search": "Busca",
} satisfies Partial<Record<keyof typeof catalanUsersAndAccessRoles, string>>;
