import { galicianSignInAndShell } from "./sign-in-shell-gl.js";

export const galicianServers = {
  "servers.title": galicianSignInAndShell["nav.servers"],
  "servers.hand_over": "Traspasa o local",
  "servers.switch_label": "Imprime o código QR",
  "servers.switch_label_title": "Código QR de {name}",
  "servers.switch_label_qr_alt":
    "Código QR que abre a páxina de traspaso de emerxencia deste servidor",
  "servers.switch_label_words":
    "Se falla o servidor principal, escanea este código cun punto de venda ou cun móbil conectado á rede do local",
  "servers.handover_intro":
    "As vendas detéñense neste servidor mentres se transfire a copia final. No servidor de reserva, volve iniciar sesión, confirma os datos e pon en marcha o local. Os pagamentos xa rexistrados quedan na copia. Mantén os dous servidores conectados.",
  "servers.handover_no_password":
    "Esta conta non ten o contrasinal necesario para iniciar sesión no servidor de reserva.",
  "servers.handover_password":
    "No servidor de reserva precisarás o teu contrasinal de administración e o código actual da aplicación de autenticación, se a tes configurada. As chaves de acceso e os códigos de recuperación non permiten completar o traspaso.",
  "servers.handover_reconnect": "Non se puido consultar o progreso do traspaso.",
  "servers.handover_check": "Comproba o progreso",
  "servers.handover_stop": "Detén",
  "servers.handover_sent":
    "Enviouse a solicitude. Pechar esta xanela non a cancela. Comproba o progreso antes de iniciar outro traspaso.",
  "servers.intro": "Os servidores que fan funcionar este local.",
  "servers.server": "Servidor",
  "servers.actions": "Accións",
  "servers.loading": "Cargando os servidores…",
  "servers.load_failed": "Non se puideron cargar os servidores.",
  "servers.empty": "Este servidor non ten unha lista dos servidores do local.",
  "servers.joins_heading": "Solicitudes de incorporación",
  "servers.join_asking": "Un servidor en {address} solicita incorporarse",
  "servers.join_started_again": "Este servidor reiniciouse. Compara só o código que mostra agora.",
  "servers.join_check": "Comproba",
  "servers.join_check_again": "Comproba de novo",
  "servers.join_dismiss": "Descarta",
  "servers.join_dialog_title": "Engade este servidor como reserva",
  "servers.join_checking": "Comprobando a solicitude…",
  "servers.join_match_prompt": "O novo servidor mostra este código?",
  "servers.join_no": "Non",
  "servers.join_add": "Engade como reserva",
  "servers.join_waiting": "Agora escolle «Incorpórate» no novo servidor.",
  "servers.join_approved":
    "Engadido. O novo servidor rematará de incorporarse mentres a súa páxina de incorporación estea aberta.",
  "servers.join_recovery_key_missing":
    "Este servidor carece da chave das copias de seguridade que precisa o servidor de reserva.",
  "servers.join_module_config_invalid":
    "Non se puido ler a configuración dun módulo neste servidor. Non se preparou a copia do novo servidor nin se enviou nada.",
  "servers.no_address": "Sen enderezo",
  "servers.not_primary": "Só o servidor principal pode retirar servidores ou quitalos da lista.",
  "servers.this_server": "Este servidor",
  "servers.standing.primary": "Servidor principal",
  "servers.standing.standby": "Servidor de reserva",
  "servers.standing.sell_only": "Substituído, sen vender",
  "servers.replaced_note":
    "Manteno acendido mentres devolve os rexistros de facturación e as horas traballadas.",
  "servers.standing.removed": "Retirado",
  "servers.remove": "Retira do local",
  "servers.remove_title": "Queres retirar este servidor do local?",
  "servers.remove_explanation":
    "Retira este servidor do local. Os datos e a configuración do propio servidor seguen igual.",
  "servers.declare_explanation":
    "Confirma que este servidor de reserva está apagado e que agora mesmo ninguén está a restaurar o local desde unha copia de seguridade nin a cambialo a outro servidor.",
  "servers.declare_switched_off": "Este servidor de reserva está apagado",
  "servers.declare_no_recovery":
    "Agora mesmo ninguén está a restaurar o local desde unha copia de seguridade nin a cambialo a outro servidor",
  "servers.remove_former_title": "Queres retirar este servidor do local?",
  "servers.reset_warning":
    "O servidor principal anterior aínda non devolveu os rexistros de facturación nin as horas traballadas. Se o acendes de novo cos seus datos, podería vender ao mesmo tempo ca este. Se volve funcionar, borra os seus datos e nunca escollas «Continúa como servidor principal» nel.",
  "servers.reset_statement":
    "Borrouse o servidor principal anterior ou non se volverá acender nunca",
  "servers.return_waiting":
    "Agardando a que o servidor principal anterior devolva os rexistros de facturación e as horas traballadas",
  "servers.abandon": "Non volverá",
  "servers.abandon_title":
    "Queres deixar de agardar polos rexistros de facturación e as horas traballadas do servidor principal anterior?",
  "servers.abandon_explanation":
    "Escolle esta opción só se non se vai volver acender o servidor principal anterior cos seus datos, por exemplo, se xa se borraron. O último traspaso deixa de agardar polos seus rexistros de facturación e as horas traballadas. Os datos que rexistrou despois da copia da que arrancou este servidor quedan só nel. Se o acendes antes de retiralo, aínda os enviará. Nun traspaso planificado non quedan datos pendentes, pois a copia fíxose despois de que deixase de vender.",
  "servers.abandon_confirm":
    "Deixa de agardar polos seus rexistros de facturación e as horas traballadas",
  "servers.self_reset": "Restablece este servidor",
  "servers.self_reset_loss":
    "Isto borra os datos do local, as copias de seguridade locais e a conexión con Waitron Cloud.",
  "servers.self_reset_keeps":
    "O servidor conserva o certificado e os correos capturados na Demostración. Reiníciase e abre a configuración inicial.",
  "servers.self_reset_export": "Exporta primeiro a configuración desde",
  "servers.self_reset_word": "restablecer",
  "servers.self_reset_confirm": "Escribe «{word}» para confirmar",
  "servers.self_reset_sign_in":
    "Se se che pide, volve iniciar sesión para autorizar o restablecemento.",
  "servers.self_reset_environment":
    "Aquí só se poden restablecer servidores de Demostración ou Preparación.",
  "servers.self_reset_local": "O servidor non se pode restablecer desde este enderezo.",
  "servers.self_reset_joined": "Este servidor incorporouse a outro e non se pode restablecer aquí.",
  "servers.self_reset_other_boxes":
    "O servidor non se pode restablecer na súa función actual nin mentres estea ligado a outros servidores.",
  "servers.self_reset_pending": "Xa hai un restablecemento en curso.",
  "servers.self_reset_wait":
    "O servidor está a reiniciarse. A configuración inicial abrirase cando estea lista.",
  "servers.self_reset_open": "Abre a configuración inicial",
  "servers.self_reset_timeout":
    "O servidor está a tardar máis do previsto. Abre a configuración inicial para comprobar se está lista.",
  "servers.reset_spare": "Borra e retira",
  "servers.reset_asked":
    "Solicitouse o borrado. A próxima vez que o servidor principal anterior estea acendido e poida contactar con este, borrará os seus datos e sairá do local. Logo poderás engadilo de novo como reserva. Se xa o borraches á man, escolle «Retira do local».",
  "servers.reset_spare_title": "Queres borrar e retirar o servidor principal anterior?",
  "servers.reset_spare_explanation":
    "Ao borrar este servidor, retírase do local. Despois poderás engadilo de novo como reserva.",
  "servers.reset_download":
    "O servidor principal anterior pode ter datos que este non ten. Descárgaos de {address} antes de borralo e reutilizalo.",
  "servers.reset_download_no_address":
    "O servidor principal anterior pode ter datos que este non ten. Descárgaos da propia páxina do servidor principal anterior antes de borralo e reutilizalo.",
  "servers.reset_download_button": "Descarga os datos do servidor principal anterior",
  "servers.reset_loss_warning":
    "O servidor principal anterior aínda non devolveu todos os rexistros de facturación nin todas as horas traballadas. Antes de borrarse, tentará envialos unha vez máis. As súas bases de datos quedarán apartadas no propio servidor e deixarán de usarse.",
  "servers.reset_loss_confirm":
    "Descarguei os datos do servidor principal anterior ou acepto que os datos que non devolveu queden apartados nel e deixen de usarse.",
  "servers.reset_caution_label": "ATENCIÓN:",
  "servers.reset_caution_awaiting":
    "Os rexistros recuperados do servidor principal anterior quedarán só no novo servidor principal ata que se faga outra copia de seguridade.",
  "servers.reset_caution_no_backups":
    "Non hai copias de seguridade configuradas. Os rexistros recuperados do servidor principal anterior quedarán só no novo servidor principal.",
  "servers.clear": "Quita da lista",
  "servers.clear_title": "Queres quitar da lista este servidor retirado?",
  "servers.clear_explanation":
    "Ao quitalo, queda libre o seu sitio na lista de servidores. Se tenta volver coa mesma identidade, este servidor principal rexeitarao. Para volver usalo, restabléceo e engádeo como un novo servidor de reserva.",
};
