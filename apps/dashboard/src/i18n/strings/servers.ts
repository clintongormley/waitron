import type { StringKey } from "../strings.js";

export const catalanServers = {
  "servers.title": "Servidors",
  "servers.hand_over": "Traspassa el local",
  "servers.switch_label": "Imprimeix el codi QR",
  "servers.switch_label_title": "Codi QR: {name}",
  "servers.switch_label_qr_alt": "Codi QR que obre la pàgina de canvi d’aquest servidor",
  "servers.switch_label_words":
    "Si el servidor principal falla, escaneja aquest codi amb qualsevol caixa o mòbil connectat a la xarxa del local",
  "servers.handover_intro":
    "Les vendes s’aturen en aquest servidor mentre es transfereix la còpia final. Al servidor de reserva, torna a iniciar sessió, confirma les dades i posa el local en marxa. La còpia conserva els pagaments que ja s’han registrat. Mantén els dos servidors connectats.",
  "servers.handover_no_password":
    "Aquest compte no té contrasenya. La necessitaràs per iniciar sessió al servidor de reserva.",
  "servers.handover_password":
    "Al servidor de reserva necessitaràs la contrasenya d’administrador i el codi actual de l’autenticador, si l’has configurat. Tingues-los a mà. Amb una clau d’accés o un codi de recuperació no pots completar el traspàs.",
  "servers.handover_reconnect":
    "No s’ha pogut consultar el progrés del traspàs. Mantén els dos servidors connectats i torna a consultar-lo.",
  "servers.handover_check": "Consulta el progrés del traspàs",
  "servers.handover_stop": "Atura",
  "servers.handover_sent":
    "La sol·licitud s’ha enviat. Tancar aquesta finestra no la cancel·la. Consulta el progrés abans d’iniciar un altre traspàs.",
  "servers.intro": "Els servidors que fan funcionar aquest local.",
  "servers.server": "Servidor",
  "servers.actions": "Accions",
  "servers.loading": "S’estan carregant els servidors…",
  "servers.load_failed": "No s’han pogut carregar els servidors.",
  "servers.empty": "Aquest servidor no té la llista de servidors del local.",
  "servers.joins_heading": "Servidors que demanen incorporar-se",
  "servers.join_asking": "El servidor de {address} demana incorporar-se",
  "servers.join_started_again":
    "Aquest servidor s’ha reiniciat. Compara només el codi que mostra ara.",
  "servers.join_check": "Comprova",
  "servers.join_check_again": "Torna a comprovar",
  "servers.join_dismiss": "Descarta",
  "servers.join_dialog_title": "Afegeix aquest servidor com a reserva",
  "servers.join_checking": "S’està comprovant la sol·licitud…",
  "servers.join_match_prompt": "El servidor nou mostra aquest codi?",
  "servers.join_no": "No",
  "servers.join_add": "Afegeix com a servidor de reserva",
  "servers.join_waiting": "Ara tria «Uneix-te» al servidor nou.",
  "servers.join_approved":
    "Afegit. El servidor nou acaba d’incorporar-se mentre la seva pàgina d’incorporació és oberta.",
  "servers.join_recovery_key_missing":
    "Aquest servidor no té la clau de les còpies de seguretat que necessita el servidor de reserva. Tria «Canvia la clau de les còpies» a la targeta «Paquet de recuperació» de «Còpies de seguretat». Si la targeta només ofereix «Crea una clau mestra nova», tria aquesta opció. Després tria «Torna a comprovar».",
  "servers.join_module_config_invalid":
    "No s’ha pogut llegir la configuració d’un mòdul d’aquest servidor. No s’ha preparat la còpia del servidor nou i no s’ha enviat res.",
  "servers.no_address": "Sense adreça",
  "servers.not_primary":
    "Només el servidor principal pot treure servidors del local o de la llista. Obre aquesta pantalla al servidor principal.",
  "servers.this_server": "Aquest servidor",
  "servers.standing.primary": "Servidor principal",
  "servers.standing.standby": "Servidor de reserva",
  "servers.standing.sell_only": "Substituït. No fa vendes",
  "servers.replaced_note":
    "Mantén-lo encès mentre retorna els seus registres de facturació i les hores treballades.",
  "servers.standing.removed": "Retirat",
  "servers.remove": "Treu del local",
  "servers.remove_title": "Vols treure aquest servidor del local?",
  "servers.remove_explanation": "Treu aquest servidor del local. No canvia res al servidor mateix.",
  "servers.declare_explanation":
    "Confirma que aquest servidor de reserva està apagat i que ara mateix ningú no està restaurant el local des d’una còpia de seguretat ni passant-lo a un altre servidor.",
  "servers.declare_switched_off": "Aquest servidor de reserva està apagat",
  "servers.declare_no_recovery":
    "Ara mateix ningú no està restaurant el local des d’una còpia de seguretat ni passant-lo a un altre servidor",
  "servers.remove_former_title": "Vols treure aquest servidor del local?",
  "servers.reset_warning":
    "El servidor principal anterior no ha retornat els seus registres de facturació ni les hores treballades. Si es torna a encendre amb les seves dades, podria fer vendes alhora que aquest servidor principal. Si torna, esborra’l i no hi triïs mai «Continua com a servidor principal».",
  "servers.reset_statement":
    "S’ha esborrat el servidor principal anterior o no es tornarà a encendre mai",
  "servers.return_waiting":
    "S’està esperant que el servidor principal anterior retorni els seus registres de facturació i les hores treballades",
  "servers.abandon": "No tornarà",
  "servers.abandon_title":
    "Vols deixar d’esperar els registres de facturació i les hores treballades del servidor principal anterior?",
  "servers.abandon_explanation":
    "Tria aquesta opció només si el servidor principal anterior no es tornarà a encendre amb les seves dades, per exemple perquè ja s’ha esborrat. El darrer traspàs deixa d’esperar els seus registres de facturació i les hores treballades. Els que va registrar després de la còpia amb què es va posar en marxa aquest servidor principal només són al servidor anterior. Si es torna a encendre abans que el treguis del local, encara els enviarà. Després d’un traspàs planificat no n’hi ha cap, perquè la còpia es va fer després que deixés de fer vendes.",
  "servers.abandon_confirm":
    "Deixa d’esperar els seus registres de facturació i les hores treballades",
  "servers.self_reset": "Restableix aquest servidor",
  "servers.self_reset_loss":
    "S’esborraran les dades del local, les còpies de seguretat locals i la connexió amb Waitron Cloud.",
  "servers.self_reset_keeps":
    "El servidor conserva el certificat i les adreces electròniques recollides en mode Demostració. Es reinicia i obre la configuració inicial.",
  "servers.self_reset_export": "Exporta primer la configuració des de",
  "servers.self_reset_word": "restablir",
  "servers.self_reset_confirm": "Escriu «{word}» per confirmar-ho",
  "servers.self_reset_sign_in":
    "Si se’t demana, torna a iniciar sessió per autoritzar el restabliment.",
  "servers.self_reset_environment":
    "Aquí pots restablir un servidor en mode Demostració o Preparació.",
  "servers.self_reset_local":
    "Obre la pàgina Servidors des de l’adreça d’aquest servidor per restablir-lo.",
  "servers.self_reset_joined":
    "Aquest servidor es va incorporar a un altre. El pots restablir des del seu terminal.",
  "servers.self_reset_other_boxes": "Treu primer els altres servidors del local.",
  "servers.self_reset_pending":
    "Ja hi ha un restabliment en curs. Espera que s’obri la configuració inicial.",
  "servers.self_reset_wait":
    "El servidor s’està reiniciant. La configuració inicial s’obrirà quan el servidor estigui a punt.",
  "servers.self_reset_open": "Obre la configuració inicial",
  "servers.self_reset_timeout":
    "El servidor triga més del previst. Obre la configuració inicial per comprovar si ja està a punt.",
  "servers.reset_spare": "Esborra i treu del local",
  "servers.reset_asked":
    "S’ha sol·licitat l’esborrament. El servidor principal anterior s’esborrarà i sortirà del local quan es torni a encendre i es pugui connectar a aquest servidor. Després el podràs tornar a afegir com a servidor de reserva. Si ja s’ha esborrat manualment, tria «Treu del local».",
  "servers.reset_spare_title": "Vols esborrar el servidor principal anterior i treure’l del local?",
  "servers.reset_spare_explanation":
    "Si esborres aquest servidor, es retirarà del local. Després el podràs tornar a afegir com a servidor de reserva.",
  "servers.reset_download":
    "El servidor principal anterior pot tenir dades que aquest servidor no té. Descarrega-les des de {address} abans d’esborrar-lo i tornar-lo a fer servir.",
  "servers.reset_download_no_address":
    "El servidor principal anterior pot tenir dades que aquest servidor no té. Descarrega-les des de la pàgina del servidor principal anterior abans d’esborrar-lo i tornar-lo a fer servir.",
  "servers.reset_download_button": "Descarrega les dades del servidor principal anterior",
  "servers.reset_loss_warning":
    "El servidor principal anterior no ha retornat tots els seus registres de facturació ni totes les hores treballades. Abans d’esborrar-se, provarà d’enviar-los un cop més. Les seves bases de dades es conservaran apartades al servidor anterior, sense que es tornin a fer servir.",
  "servers.reset_loss_confirm":
    "He descarregat les dades del servidor principal anterior o accepto que les dades que no ha retornat es quedin apartades en aquell servidor i es deixin de fer servir.",
  "servers.reset_caution_label": "ATENCIÓ:",
  "servers.reset_caution_awaiting":
    "Els registres recuperats del servidor principal anterior només seran al servidor principal nou fins que es faci la pròxima còpia de seguretat.",
  "servers.reset_caution_no_backups":
    "No hi ha còpies de seguretat configurades. Els registres recuperats del servidor principal anterior només seran al servidor principal nou.",
  "servers.clear": "Treu de la llista",
  "servers.clear_title": "Vols treure de la llista aquest servidor retirat?",
  "servers.clear_explanation":
    "En treure’l, alliberes el lloc que ocupa a la llista de servidors. Si intenta tornar amb la identitat anterior, aquest servidor principal el rebutjarà. Per tornar-lo a fer servir, restableix-lo i afegeix-lo com a servidor de reserva nou.",
  "equipment.print": "Imprimeix",
  "action.delete_warning": "Això no es pot desfer.",
  "fresh_sign_in.retry": "Torna-ho a provar",
  "profile.password_recovery":
    "Per definir una contrasenya, tanca la sessió i tria «He oblidat la contrasenya» quan tornis a iniciar sessió.",
} satisfies Partial<Record<StringKey, string>>;

export const valencianServers = {
  "equipment.print": "Imprimix",
  "servers.switch_label": "Imprimix el codi QR",
  "servers.switch_label_qr_alt": "Codi QR que obri la pàgina de canvi d’este servidor",
  "servers.switch_label_words":
    "Si el servidor principal falla, escaneja este codi amb qualsevol caixa o mòbil connectat a la xarxa del local",
  "servers.handover_intro":
    "Les vendes es paren en este servidor mentre es transferix la còpia final. En el servidor de reserva, torna a iniciar sessió, confirma les dades i posa el local en marxa. La còpia conserva els pagaments que ja s’han registrat. Mantín els dos servidors connectats.",
  "servers.handover_no_password":
    "Este compte no té contrasenya. La necessitaràs per a iniciar sessió en el servidor de reserva.",
  "servers.handover_password":
    "En el servidor de reserva necessitaràs la contrasenya d’administrador i el codi actual de l’autenticador, si l’has configurat. Tin-los a mà. Amb una clau d’accés o un codi de recuperació no pots completar el traspàs.",
  "servers.handover_reconnect":
    "No s’ha pogut consultar el progrés del traspàs. Mantín els dos servidors connectats i torna a consultar-lo.",
  "servers.handover_stop": "Para",
  "servers.handover_sent":
    "La sol·licitud s’ha enviat. Tancar esta finestra no la cancel·la. Consulta el progrés abans d’iniciar un altre traspàs.",
  "servers.intro": "Els servidors que fan funcionar este local.",
  "servers.empty": "Este servidor no té la llista de servidors del local.",
  "servers.join_started_again":
    "Este servidor s’ha reiniciat. Compara només el codi que mostra ara.",
  "servers.join_dialog_title": "Afig este servidor com a reserva",
  "servers.join_match_prompt": "El servidor nou mostra este codi?",
  "servers.join_add": "Afig com a servidor de reserva",
  "servers.join_waiting": "Ara tria «Unix-te» en el servidor nou.",
  "servers.join_approved":
    "Afegit. El servidor nou acaba d’incorporar-se mentre la seua pàgina d’incorporació està oberta.",
  "servers.join_recovery_key_missing":
    "Este servidor no té la clau de les còpies de seguretat que necessita el servidor de reserva. Tria «Canvia la clau de les còpies» en la targeta «Paquet de recuperació» de «Còpies de seguretat». Si la targeta només oferix «Crea una clau mestra nova», tria esta opció. Després tria «Torna a comprovar».",
  "servers.join_module_config_invalid":
    "No s’ha pogut llegir la configuració d’un mòdul d’este servidor. No s’ha preparat la còpia del servidor nou i no s’ha enviat res.",
  "servers.not_primary":
    "Només el servidor principal pot traure servidors del local o de la llista. Obri esta pantalla en el servidor principal.",
  "servers.this_server": "Este servidor",
  "servers.replaced_note":
    "Mantín-lo encés mentre retorna els seus registres de facturació i les hores treballades.",
  "servers.remove": "Trau del local",
  "servers.remove_title": "Vols traure este servidor del local?",
  "servers.remove_explanation":
    "Trau este servidor del local. No canvia res en el servidor mateix.",
  "servers.declare_explanation":
    "Confirma que este servidor de reserva està apagat i que ara mateix ningú no està restaurant el local des d’una còpia de seguretat ni passant-lo a un altre servidor.",
  "servers.declare_switched_off": "Este servidor de reserva està apagat",
  "servers.remove_former_title": "Vols traure este servidor del local?",
  "servers.reset_warning":
    "El servidor principal anterior no ha retornat els seus registres de facturació ni les hores treballades. Si es torna a encendre amb les seues dades, podria fer vendes alhora que este servidor principal. Si torna, esborra’l i no tries mai «Continua com a servidor principal».",
  "servers.return_waiting":
    "S’està esperant que el servidor principal anterior retorne els seus registres de facturació i les hores treballades",
  "servers.abandon_explanation":
    "Tria esta opció només si el servidor principal anterior no es tornarà a encendre amb les seues dades, per exemple perquè ja s’ha esborrat. El darrer traspàs deixa d’esperar els seus registres de facturació i les hores treballades. Els que va registrar després de la còpia amb què es va posar en marxa este servidor principal només estan en el servidor anterior. Si es torna a encendre abans que el tragues del local, encara els enviarà. Després d’un traspàs planificat no n’hi ha cap, perquè la còpia es va fer després que deixara de fer vendes.",
  "servers.self_reset": "Restablix este servidor",
  "servers.self_reset_keeps":
    "El servidor conserva el certificat i les adreces electròniques recollides en mode Demostració. Es reinicia i obri la configuració inicial.",
  "servers.self_reset_environment":
    "Ací pots restablir un servidor en mode Demostració o Preparació.",
  "servers.self_reset_confirm": "Escriu «{word}» per a confirmar-ho",
  "servers.self_reset_sign_in":
    "Si se’t demana, torna a iniciar sessió per a autoritzar el restabliment.",
  "servers.self_reset_local":
    "Obri la pàgina Servidors des de l’adreça d’este servidor per a restablir-lo.",
  "servers.self_reset_joined":
    "Este servidor es va incorporar a un altre. El pots restablir des del seu terminal.",
  "servers.self_reset_other_boxes": "Trau primer els altres servidors del local.",
  "servers.self_reset_pending":
    "Ja hi ha un restabliment en curs. Espera que s’òbriga la configuració inicial.",
  "servers.self_reset_wait":
    "El servidor s’està reiniciant. La configuració inicial s’obrirà quan el servidor estiga a punt.",
  "servers.self_reset_open": "Obri la configuració inicial",
  "servers.self_reset_timeout":
    "El servidor tarda més del previst. Obri la configuració inicial per a comprovar si ja està a punt.",
  "servers.reset_spare": "Esborra i trau del local",
  "servers.reset_asked":
    "S’ha sol·licitat l’esborrament. El servidor principal anterior s’esborrarà i eixirà del local quan es torne a encendre i es puga connectar a este servidor. Després el podràs tornar a afegir com a servidor de reserva. Si ja s’ha esborrat manualment, tria «Trau del local».",
  "servers.reset_spare_title": "Vols esborrar el servidor principal anterior i traure’l del local?",
  "servers.reset_spare_explanation":
    "Si esborres este servidor, es retirarà del local. Després el podràs tornar a afegir com a servidor de reserva.",
  "servers.reset_download":
    "El servidor principal anterior pot tindre dades que este servidor no té. Descarrega-les des de {address} abans d’esborrar-lo i tornar-lo a fer servir.",
  "servers.reset_download_no_address":
    "El servidor principal anterior pot tindre dades que este servidor no té. Descarrega-les des de la pàgina del servidor principal anterior abans d’esborrar-lo i tornar-lo a fer servir.",
  "servers.reset_loss_warning":
    "El servidor principal anterior no ha retornat tots els seus registres de facturació ni totes les hores treballades. Abans d’esborrar-se, provarà d’enviar-los una vegada més. Les seues bases de dades es conservaran apartades en el servidor anterior, sense que es tornen a fer servir.",
  "servers.reset_loss_confirm":
    "He descarregat les dades del servidor principal anterior o accepte que les dades que no ha retornat es queden apartades en aquell servidor i es deixen de fer servir.",
  "servers.reset_caution_awaiting":
    "Els registres recuperats del servidor principal anterior només estaran en el servidor principal nou fins que es faça la pròxima còpia de seguretat.",
  "servers.reset_caution_no_backups":
    "No hi ha còpies de seguretat configurades. Els registres recuperats del servidor principal anterior només estaran en el servidor principal nou.",
  "servers.clear": "Trau de la llista",
  "servers.clear_title": "Vols traure de la llista este servidor retirat?",
  "servers.clear_explanation":
    "En traure’l, alliberes el lloc que ocupa en la llista de servidors. Si intenta tornar amb la identitat anterior, este servidor principal el rebutjarà. Per a tornar-lo a fer servir, restablix-lo i afig-lo com a servidor de reserva nou.",
  "profile.password_recovery":
    "Per a definir una contrasenya, tanca la sessió i tria «He oblidat la contrasenya» quan tornes a iniciar sessió.",
} satisfies Partial<Record<StringKey, string>>;
