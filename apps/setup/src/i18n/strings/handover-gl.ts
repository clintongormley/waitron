import type { handoverEn } from "./handover.js";

export const handoverGl: Record<keyof typeof handoverEn, string> = {
  "handover.heading": "Traspasar o local",
  "handover.loading": "Consultando o progreso do traspaso…",
  "handover.copy":
    "Obtendo a copia máis recente do servidor principal. Mantén os dous servidores conectados. As vendas seguirán detidas ata que o novo servidor estea listo.",
  "handover.read_failed": "Non se puido consultar o progreso do traspaso.",
  "handover.wait":
    "O último intento non puido continuar. Esta páxina volve comprobalo automaticamente.",
  "handover.check_failed":
    "A comprobación da copia fallou. Este servidor non tomou o relevo. Volverá intentalo automaticamente.",
  "handover.check_help": "Se segue fallando, consulta como cambiar ao servidor de reserva",
  "handover.space":
    "O último intento detectou pouco espazo neste servidor. Esta páxina volve comprobalo automaticamente.",
  "handover.source": "O último intento non puido completar este paso do traspaso.",
  "handover.done": "Este servidor pasou a levar o local.",
  "handover.restarting": "O local iniciouse aquí; este servidor estase a reiniciar.",
  "handover.continue": "Continúa neste servidor",
  "handover.closed": "Este traspaso rematou sen activar este servidor.",
  "handover.sign_in":
    "Identifícate como administrador para confirmar os datos e iniciar o local aquí. Usa un código novo do autenticador.",
  "handover.preparation_mismatch":
    "O traspaso preparado xa non coincide co teu inicio de sesión ou cos datos actuais.",
  "handover.email": "Correo electrónico do administrador",
  "handover.password": "Contrasinal",
  "handover.code": "Código do autenticador, se está configurado",
  "handover.compare": "Continúa á comprobación do reloxo",
  "handover.starting": "Iniciando o local neste servidor…",
  "handover.try_again": "Téntao de novo",
  "handover.required": "Completa este campo.",
  "handover.email_invalid": "Introduce un correo electrónico válido.",
  "handover.zone": "As horas de abaixo están no fuso horario do local.",
  "handover.emergency.sign_in_heading": "Identifícate para cambiar",
  "handover.emergency.sign_in": "Un administrador ten que identificarse.",
  "handover.emergency.change_email": "Cambia",
  "handover.emergency.change_email_label": "Cambiar correo electrónico",
  "handover.emergency.sign_in_with": "Identificarse con",
  "handover.emergency.use_password": "Usa o teu contrasinal",
  "handover.emergency.use_passkey": "Usa a túa chave de acceso",
  "handover.emergency.sign_in_password": "Inicia sesión co contrasinal",
  "handover.emergency.passkey_failed": "A túa chave de acceso non te identificou.",
  "handover.emergency.passkey_wrong_address":
    "As chaves de acceso do servidor en {address} non se poden usar neste enderezo.",
  "handover.emergency.passkey_again": "Hai que volver comprobar a túa chave de acceso.",
  "handover.emergency.passkey_lapsed":
    "A túa identificación con chave de acceso no servidor de reserva caducou.",
  "handover.emergency.held_passkey_refused":
    "A copia deste servidor de reserva non aceptou a túa chave de acceso.",
  "handover.emergency.copy": "Copia gardada neste servidor de reserva",
  "handover.emergency.selected_backup": "Copia de seguridade seleccionada",
  "handover.emergency.followed": "Última copia do servidor principal",
  "handover.emergency.still_catching_up":
    "Pode tardar. Segue esperando, usa a copia que garda este servidor de reserva ou escolle unha copia de seguridade.",
  "handover.emergency.followed_restarting":
    "Actualizando a copia. Mantén esta páxina aberta mentres se reinicia o servidor.",
  "handover.emergency.followed_not_admitted":
    "A última copia do servidor principal non admite este servidor de reserva.",
  "handover.emergency.followed_ahead":
    "A última copia do servidor principal precisa unha versión máis nova que a deste servidor de reserva.",
  "handover.emergency.followed_failed":
    "A última copia do servidor principal non superou as comprobacións neste servidor de reserva.",
  "handover.emergency.use_held": "Usa a copia que garda este servidor de reserva",
  "handover.emergency.held_waiting":
    "Este servidor de reserva se está reiniciando. Mantén esta páxina aberta.",
  "handover.emergency.held_joined":
    "É a copia de cando se incorporou este servidor de reserva, o {joined}. Non ten nada posterior.",
  "handover.emergency.held_undated":
    "É a copia de cando se incorporou este servidor de reserva. Non ten nada posterior.",
  "handover.emergency.spare_joined": "Este servidor de reserva incorporouse o {joined}.",
  "handover.emergency.backup_intro":
    "Conecta a este servidor de reserva a memoria USB ou o disco coa copia e escolle o ficheiro. Substitúe a copia deste servidor de reserva, que se reinicia antes de continuar.",
  "handover.emergency.use_backup": "Usa esta copia",
  "handover.emergency.choose_another_file": "Escolle outro ficheiro",
  "handover.emergency.backup_needs_master_key": "Esta copia necesita a chave mestra do {name}.",
  "handover.emergency.backup_restarting":
    "Aplicando a copia seleccionada. Mantén esta páxina aberta mentres se reinicia o servidor.",
  "handover.emergency.backup_too_old":
    "Esta copia non admite este servidor de reserva baixo o seu servidor principal actual.",
  "handover.emergency.backup_invalid": "Non se puido abrir a copia.",
  "handover.emergency.copy_changed": "A copia cambiou mentres a leías.",
  "handover.emergency.latest_activity": "Última venda ou pedido nesta copia",
  "handover.emergency.no_date": "Esta copia non ten ningunha venda nin pedido con data.",
  "handover.emergency.servers": "Abre a páxina Sistema → Servidores no servidor principal anterior",
  "handover.emergency.sourceSwitchedOff": "O servidor principal anterior está apagado.",
  "handover.emergency.noParallelRecovery":
    "Ninguén máis está intentando pasar o local a un novo servidor principal neste momento.",
  "handover.emergency.missingTailAccepted": "Acepto que podería faltar a actividade máis recente.",
  "handover.emergency.reason": "Por que fas o cambio?",
  "handover.emergency.reason_long": "Non uses máis de 500 caracteres.",
  "handover.emergency.continue": "Continúa",
  "handover.emergency.declare": "Cambia a este servidor",
  "handover.emergency.leave": "Volve",
  "handover.emergency.leave_till": "Volve a Punto de venda",
  "handover.emergency.progress": "Abrir o progreso do traspaso",
  "handover.emergency.controlled_link": "Abrir o traspaso pendente",
  "handover.emergency.code_expired": "Pode que o teu código de autenticador caducara.",
  "handover.emergency.sign_in_failed": "Non se puido confirmar a túa identidade.",
  "handover.emergency.connection":
    "Esta operación precisa unha conexión cifrada dende a páxina do propio servidor.",
  "handover.emergency.permission": "Esta conta non pode iniciar o local.",
  "handover.emergency.throttled": "Demasiados intentos de acceso.",
  "handover.emergency.source_answered": "O servidor principal anterior respondeu.",
  "handover.emergency.controlled": "Hai un traspaso controlado pendente.",
  "handover.emergency.copy_failed":
    "Non se puido verificar esta copia co cambio gardado. Calquera dos dous servidores pode ter datos que o outro non ten.",
  "handover.emergency.copy_unchecked": "Non se puido comprobar esta copia.",
  "handover.emergency.copy_unchecked_only": "Non se puido comprobar esta copia.",
  "handover.emergency.changed": "O local ou o traspaso cambiou.",
  "handover.emergency.trust":
    "Non se puido comprobar a identidade ou enderezo do servidor principal anterior.",
  "handover.emergency.failed": "Non se puido completar a solicitude. Téntao de novo.",
  "handover.emergency.checking_heading": "Comprobando o servidor principal",
  "handover.emergency.spare_intro":
    "Este é o servidor de reserva do local. Garda unha copia do local e pode tomar o relevo se o servidor principal fallou.",
  "handover.emergency.main_checking": "Comprobando se o servidor principal responde…",
  "handover.emergency.main_answering": "O servidor principal responde",
  "handover.emergency.main_answering_body":
    "Respondeu a este dispositivo, polo que non é necesario cambiar. Volve e segue traballando.",
  "handover.emergency.still_move": "Aun así necesito pasar o local a este servidor",
  "handover.emergency.still_move_body":
    "Abre a páxina Servidores do servidor principal para facer o traspaso. Se está averiado, apágao e volve comprobar.",
  "handover.emergency.main_servers": "Abre a páxina Servidores do servidor principal",
  "handover.emergency.main_check_again": "Comproba de novo",
  "handover.emergency.silent_heading": "O servidor principal non responde",
  "handover.emergency.silent_for": "Non responde dende hai {duration}.",
  "handover.emergency.silent_copy":
    "Este servidor de reserva garda unha copia do local e pode tomar o relevo do servidor antigo.",
  "handover.emergency.before_heading": "Antes de cambiar",
  "handover.emergency.before_body":
    "Comproba que o servidor principal está enchufado e que o cable de rede está conectado. Se volve funcionar, segue usándoo como servidor principal.",
  "handover.emergency.what_heading": "Que fai o cambio",
  "handover.emergency.what_body":
    "Este servidor de reserva pasará a ser o novo servidor principal. O servidor principal antigo debe estar apagado antes de facer o cambio. Non se pode desfacer.",
  "handover.emergency.start": "Comeza o cambio",
  "handover.emergency.preparing_heading": "Preparando o local",
  "handover.emergency.step_follow":
    "Aplicando os cambios que este servidor xa recibiu do servidor principal",
  "handover.emergency.step_check": "Comprobando a copia",
  "handover.emergency.step_done": "Feito:",
  "handover.emergency.step_working": "En curso:",
  "handover.emergency.step_waiting": "Pendente:",
  "handover.emergency.proceed": "Continúa",
  "handover.emergency.use_backup_file": "Usa un ficheiro de copia de seguridade en seu lugar",
  "handover.emergency.keep_open":
    "Mantén esta páxina aberta. Este servidor pode reiniciarse. A páxina continúa automaticamente.",
  "handover.emergency.ready_heading": "Listo para cambiar",
  "handover.emergency.switching_heading": "Este servidor está pasando de reserva a principal",
  "handover.emergency.switching_body":
    "O cambio quedou rexistrado, pero non rematou. Identifícate para finalizalo.",
  "handover.emergency.switching_to": "Cambiando a este servidor",
  "handover.emergency.step_switch": "Cambio rexistrado: este servidor pasa a levar o local",
  "handover.emergency.step_clock": "Comprobando a hora do servidor",
  "handover.emergency.step_clock_internet": "Reloxo do servidor sincronizado coa hora de internet",
  "handover.emergency.step_clock_confirmed": "Hora do servidor confirmada",
  "handover.emergency.keep_open_restart":
    "Mantén esta páxina aberta mentres se reinicia o servidor.",
  "handover.emergency.done_heading": "Este servidor leva agora o local",
  "handover.emergency.done_warning": "Non restablezas o servidor principal antigo!",
  "handover.emergency.done_old_box":
    "Pode ter datos que este servidor aínda necesita. Cando se volva acender, enviará os seus rexistros de facturación e as súas horas traballadas a este servidor e despois retirarase.",
  "handover.emergency.done_afterwards": "Despois, podes escoller {action} na {page} do panel.",
  "handover.emergency.done_action": "Borra e retira",
  "handover.emergency.done_servers": "páxina Servidores",
  "handover.emergency.open_till": "Abre o Punto de venda",
};
