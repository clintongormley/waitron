# Recupera unha copia de seguridade

Conserva o paquete de recuperación de cada chave mestra que aínda precisen as túas copias de seguridade.

As copias programadas e a copia en directo usan cadanseu cartafol, sen engadir outro para o local. Escolle cartafoles distintos para as copias programadas e para a copia en directo. Ningún pode estar dentro do outro.

Coas copias programadas activadas, escolle **Fai unha copia agora** en **Copias de seguridade** para facer unha copia nos destinos gardados. Consulta o estado nesa páxina para ver o resultado. Conta como unha das copias gardadas, así que, se o límite é de dúas, dúas copias manuais substitúen as anteriores.

Usa un cartafol para a copia en directo que non conteña outra copia en directo. Cando Waitron indique que o cartafol contén unha copia que non pode usar, escolle **Cambia a localización** e introduce outro cartafol.

Podes compartir un cartafol de copias programadas entre servidores. Cada servidor elimina só as súas propias copias. Tras restaurar, escolle un cartafol novo se queres conservar para sempre todas as copias anteriores, porque o servidor restaurado pode eliminalas pasados 90 días, ou antes se cambias cantas copias conservar ou que antigüidade máxima poden ter. Waitron deixa intactas as copias doutros servidores e os ficheiros que non recoñece. Xestiona eses ficheiros cando precises máis espazo.

## Desbloquea o teu servidor principal {#disk-unlock}

Se na pantalla do servidor aparece **Waitron necesita la clave maestra para arrancar**, escribe a chave mestra do paquete de recuperación co teclado conectado. Podes separar os grupos con espazos. A pantalla amosa os caracteres mentres escribes. Se a chave é incorrecta, podes volver intentalo decontado.

Se ves **Waitron no puede abrir el disco** e non hai un campo para a chave, recupera unha copia de seguridade.

Se falla a creación dunha chave nova mentres Waitron prepara o disco, conserva as dúas chaves.

## Cando outro servidor se fai cargo do local {#replaced-box}

O servidor de substitución é agora o principal do teu local. Deixa este servidor apagado.

Deixa apagado o servidor anterior mesmo despois de confirmar a substitución en Waitron Cloud. Os dous poden aceptar vendas ata que o anterior saiba que o substituíron e se deteña. Pode que nunca se deteña por si só se segue sen conexión, ten un servidor de reserva, o desvinculas, vinculas o novo cun código ou algún usa unha versión anterior. Se restauras a mesma copia en dous servidores, o primeiro pode seguir aceptando vendas mesmo despois de que confirmes a segunda substitución.

Revisa os pagamentos antes de volver cobrar. Un cliente pode ter pagado co móbil sen que a venda figure no servidor anterior. O datáfono pode ter cobrado sen que se imprima o recibo. Os cobramentos en efectivo posteriores á copia, as facturas sen enviar e as comandas sen imprimir poden estar só no servidor anterior.

Para volver prestar servizo con este servidor, conserva a última copia de seguridade do servidor de substitución e apágao. Se aparece **Recupera unha copia de seguridade**, escolle esa opción, volve iniciar sesión e introduce a chave mestra. Este servidor enche os datos gardados da localización das copias de seguridade. Nun servidor novo, ten tamén á man os datos de almacenamento.

Para restaurar desde a liña de comandos, detén o servizo de Waitron e executa o comando de restauración da sección sobre os comandos do operador (`bin-restore.js`) da guía de instalación. Usa as credenciais que abren e autorizan a copia seleccionada. Volve iniciar o servizo cando o comando remate correctamente.

Se se interrompe o comando de restauración, volve executalo antes de iniciar o servizo.

Antes de engadir `--confirm-old-box-gone`, comproba que o servidor de substitución está apagado. Se segue en marcha pero non enviou datos recentemente á túa localización das copias de seguridade, pode superar a comprobación da restauración.

Se só tes unha copia anterior ao traspaso, perderás todo o traballo posterior. Antes de restaurar, a configuración pregunta se este é o servidor principal ou un de reserva. Se este servidor conserva un rexistro do traspaso, a páxina indica o número do servidor que o substituíu. Na liña de comandos, precisas unha operación de recuperación autorizada coa chave mestra e a opción `--confirm-successor-gone`. Un disco novo ou restablecido pode carecer do rexistro do traspaso.

A copia do servidor de substitución deixa fóra as vendas que fixo este servidor desde que o outro tomou o relevo ata que este se detivo. Despois de restaurar aquí, esas vendas só quedan na copia da base de datos anterior que Waitron garda á parte. Consérvaa se este servidor puido facer vendas nese intervalo. Se descartas esa copia, perdes esas vendas.

## Se se interrompe a configuración ou Waitron non pode abrir os datos do teu local {#interrupted-setup}

Se a páxina ofrece **Restaurar a configuración**, conservas a carta, as facturas e todas as vendas, mesmo as posteriores á última copia de seguridade. Introduce a chave mestra do paquete de recuperación co que se protexeu a configuración. Comproba que ningún outro servidor rexistra vendas deste local, marca a caixa e escolle **Restaurar a configuración**.

Se Waitron non se iniciou e ves **Abre a configuración**, escolle esta opción para ver as dúas opcións de recuperación. Se cho pide, introduce o correo e o contrasinal dun administrador ou a chave mestra. **Volve** lévate á páxina anterior sen mover ningún ficheiro.

Se a páxina ofrece **Recupera unha copia de seguridade** e **Configurar de novo**, escolle **Recupera unha copia de seguridade** e ten á man a chave mestra da copia. Podes perder as vendas posteriores á copia. Se non tes copia, escolle **Configurar de novo** para introducir os datos desde cero.

Ambas as opcións apartan os ficheiros anteriores no servidor. Se o servidor está configurado para practicar pero contén vendas reais, ou ao revés, introduce o correo e o contrasinal dun administrador ou a chave mestra. Se a páxina indica que se interrompeu a configuración inicial ou que Waitron non pode abrir os datos deste local, non precisas contrasinal. Se escolles **Recupera unha copia de seguridade**, verás as opcións de recuperación cando se reinicie o servidor. Se hai outro servidor con Waitron en marcha, escolle **Engadir este servidor como reserva** para abrir a páxina de incorporación tras o reinicio. Escolle **Configurar este como servidor Waitron principal** só se o servidor de substitución, de habelo, está apagado definitivamente.

Volve cargar a pestana que usaches para a configuración. Se ves **Detén a configuración**, escolle **Cancela** para que a outra persoa poida continuar. Se a detés, remata a súa configuración e o servidor reiníciase. Escolle **Volve conectar** cando arranque.

Se a configuración se detivo antes de rematar, escolle **Comeza de novo**. Tras o reinicio poderás configurar un local novo ou restaurar unha copia.

Se a páxina di **A nova configuración deste servidor non rematou**, escolle **Recupera unha copia de seguridade**. Escolle **Configurar de novo** só se non tes copia. Introduce o correo e o contrasinal do administrador que iniciou a configuración. **Detén** lévate de volta ás dúas opcións sen cambiar os ficheiros.

Ao confirmar calquera das opcións, o servidor move os ficheiros sen cambios a un cartafol novo e reinicia a configuración. Protexe o cartafol. Contén unha copia do ficheiro de chaves do servidor e quen o copie poderá ler os datos secretos gardados neses ficheiros. Se se engaden, retiran ou modifican ficheiros despois de abrir a páxina, o servidor rexeita a elección e non cambia nada. Apaga e volve acender o servidor para volver comprobalos. A partir do sexto contrasinal incorrecto, a páxina faiche esperar antes do seguinte intento, como máximo 15 minutos. Cada 15 minutos sen outro contrasinal incorrecto, descóntase un intento errado. Se o servidor non pode acabar de mover os ficheiros, a súa páxina ofrece **Téntao de novo**, que acaba de movelos. Despois o servidor comeza unha configuración inicial nova.

Usa a conexión segura do servidor. Se o teu navegador non confía nela, escolle primeiro **Configura a conexión segura** se aparece esa ligazón. **Comproba de novo** volve comprobar a conexión sen reparala. **Detén** remata este intento e podes pechar a pestana ou volver comprobar a conexión. Se a reparación segue a fallar, para aquí. Esta páxina só pode reparar certas configuracións de certificados gardados. Se instalaches un certificado por separado, comproba o enderezo HTTPS do servidor e para se aparece un aviso. A páxina non pode substituír ese certificado. Se o teu dispositivo impide instalar certificados, usa un dispositivo do local que o permita. Antes de retirar un certificado, compara o seu nome e a súa pegada cos que amosa este servidor.

Apaga o servidor anterior e coordínate cos demais locais. Só unha persoa debe facer a recuperación deste contribuínte á vez.

## Escolle a túa copia {#source}

Nun servidor novo podes aceptar o aviso do navegador e escoller **Incorpórate ou recupera** na primeira pantalla, sen instalar o certificado. En «Incorpórate a un local existente ou recupérao», escolle **Restaura desde a miña localización das copias de seguridade** para restaurar unha copia programada ou a copia en directo no teu propio almacenamento, ou **Restaura desde unha copia de seguridade** para restaurar un ficheiro local. Para unha copia de Waitron Cloud, escolle **Restaura desde unha copia de seguridade** e despois **Restaura desde Waitron Cloud**.

**Engade un servidor de reserva** incorpora este servidor ao principal e garda unha copia dos datos do local. Cando remata de incorporarse, pode substituílo. Consulta [Traspasa o local a un servidor de reserva](servers.md#hand-over) e [Comeza aquí se fallou o servidor principal](servers.md#emergency). Un servidor novo non pode incorporarse a un principal que xa non está dispoñible. Nese caso, escolle unha opción de restauración.

Para restaurar un ficheiro, escolle **Sube un ficheiro** e busca o ficheiro no móbil ou ordenador que estás a usar. Non peches a páxina ata que o ficheiro apareza como **Subido**, o primeiro da lista de **Ficheiro de copia de seguridade**. Tamén podes conectar ao servidor unha memoria USB ou unha unidade que conteña o ficheiro, premer **Busca de novo** e escollelo na mesma lista. Un ficheiro local de máis de 4 GB necesita unha memoria USB ou unha unidade. Despois, escribe a chave mestra do ficheiro en **Chave mestra** ou escolle o paquete de recuperación que a contén.

Se gardas copias en Waitron Cloud, tamén podes descargar unha como ficheiro. Inicia sesión en Waitron Cloud coa conta propietaria do local, abre o local e, en **Copias de seguridad** (en inglés, **Backups**), escolle **Descargar** (en inglés, **Download**) a carón da copia que queiras, se pode ser unha marcada como **Verificada** (en inglés, **Verified**). Se Cloud cho pide, verifica a túa identidade. Non cambies o nome do ficheiro: o servidor recoñece polo nome os ficheiros dunha memoria USB. No servidor novo, escolle **Sube un ficheiro** ou conecta a memoria, como se explica arriba. O ficheiro ábrese coa chave mestra desa copia.

Despois de [conectar o servidor novo ao local co que practicaches](going-live.md#connect-cloud), Cloud conserva as copias de práctica 30 días en **Copias de preparación** (en inglés, **Preparation backups**). A configuración non as ofrece desde Cloud, e un servidor con vendas reais non se pode restablecer. Para abrir unha, descárgaa a tempo e restaura o ficheiro noutro servidor baleiro.

Para restaurar desde a localización das copias de seguridade, cubre **Nome do depósito**, **Rexión**, **Cartafol**, **Identificador da chave de acceso** e **Chave de acceso secreta** cos datos do teu provedor. Se o provedor é distinto de Amazon S3, introduce tamén o **Enderezo de almacenamento**. Escolle **Busca copias**. Comproba a data e, se hai copias de varios servidores, o número do servidor. Escolle a copia e introduce a súa **Chave mestra** ou selecciona o seu paquete de recuperación. Mantén a páxina aberta mentres o servidor descarga o ficheiro.

Para Waitron Cloud, escolle **Inicia a recuperación desde Cloud**, introduce o código que amosa a páxina na túa conta de Waitron Cloud (**Abre Waitron Cloud**) e aproba alí a solicitude. De volta no servidor, escolle **Comproba a aprobación**. Se hai copias comprobadas, o servidor selecciona a copia indicada na aprobación de Cloud ou a copia comprobada máis recente se a aprobación non indica ningunha. Se hai máis de cinco copias, escolle **Amosa máis** para ver copias anteriores.

Para usar unha copia mensual sen comprobar, escolle o mes que queiras. Cloud comproba esa copia. Se supera a comprobación, volve escoller esa copia. Se non aparece ningunha copia, volve escoller **Comproba a aprobación** cando haxa unha dispoñible.

Comproba a data e a hora da copia seleccionada. Introduce a súa **Chave mestra** ou escolle o seu paquete de recuperación. Tamén podes escoller outra copia despois de premer **Revisa a copia**. Se a páxina mostra «Restaurar esta copia de seguridade?», escolle **Volve** ata que vexas a lista. Selecciona a outra copia, introduce a súa chave mestra e volve premer **Revisa a copia**.

Escolle un servidor con espazo libre suficiente para a base de datos recuperada e para as copias temporais necesarias para abrir a copia de seguridade.

Cando restaures desde unha memoria USB ou unha unidade, mantén aberta esta páxina mentres o servidor copia o ficheiro. Se pechas a páxina antes de que remate, o servidor deixa de copiar e non restaura nada. Abre a páxina e volve restaurar.

Despois escolle **Revisa a copia**. Se cho pregunta, escolle **Configurar este como servidor Waitron principal** só se o servidor anterior, o que o substituíu e os de reserva están apagados definitivamente. Se outro servidor segue a xestionar o local, escolle **Engadir este servidor como reserva** para unirte a el. Se a páxina indica que un servidor seguía en marcha, comproba de novo que servidor segue en marcha antes de escoller.

A páxina amosa o local, a empresa, a data da copia e o seu **Modo**, **En servizo** ou **Preparación ou demostración**. **Máis sobre esta copia** amosa o resto. O servidor restaurado funciona nese modo. Comproba eses datos antes de continuar. Mantén separados os contornos de produción e preprodución. Se o manifesto está danado ou incompleto, escolle outra copia completa. Se o formato non é compatible, instala unha versión de Waitron que o admita antes de volver intentalo.

En «Restaurar esta copia de seguridade?», comproba de cando é a copia. Para a localización das copias de seguridade, **Descoñecida** significa que o servidor non ten a data da última escritura nesa localización. Poden faltar vendas e cambios recentes. A restauración substitúe a base de datos deste servidor. Perderás as vendas e os cambios posteriores á copia.

Se Waitron Cloud ofrece unha copia en directo máis recente, escolle **Usa a copia en directo** para revisala coa mesma aprobación. **Volve** lévate de novo á lista.

Para un ficheiro, se a páxina amosa **Copia en directo**, a copia da túa localización das copias de seguridade actualizouse despois de crear o ficheiro que escolliches. Escolle **Usa a copia en directo** para revisala, coa localización e a chave mestra xa cubertas. **Volve** lévate de novo ao ficheiro. Se o servidor non pode consultar esa localización, a páxina non indica nada.

En **Antes de restaurar**, marca cada afirmación só cando saibas que se cumpre.

- Ningún outro servidor activo ten vendas máis recentes.
- Ninguén máis está configurando nin restaurando un servidor desta empresa.

Escolle **Restaura a copia**.

Se ves «O servidor anterior estivo activo hai pouco e pode que siga funcionando» ao revisar unha copia en directo de Cloud, asegúrate de que o servidor anterior estea apagado, agarda 11 minutos e volve escoller **Revisa a copia**.

Se ves «Este servidor non pode restaurar esta copia», **Escolle outra copia** lévate de volta a «Incorpórate a un local existente ou recupérao». Para Waitron Cloud, lévate de volta á lista de copias.

Conserva os paquetes de recuperación anteriores. Pode que precises unha das súas chaves mestras para abrir unha copia.

Nun servidor restaurado desde Waitron Cloud, se **Servizos na nube** indica que non pode ler a solicitude de reconexión gardada, escolle **Obtén unha nova solicitude** e pídelle á persoa propietaria da conta de Cloud que aprobe alí a solicitude nova.

## Acredita o acceso á copia seleccionada {#proof}

Ao rematar a Preparación, o paso **Paquete de recuperación** amosa a chave mestra unha soa vez. Escolle **Descarga**, **Imprime** ou **Copia**, garda o paquete ou a chave copiada fóra do servidor e escolle **Continúa**. Abre **Copias de seguridade** desde o aviso do panel para configurar as túas copias.

O servidor usa a chave mestra que introduciches para revisar a copia. Para un ficheiro ou para a localización das copias de seguridade, «Restaurar esta copia de seguridade?» pode pedirche outra chave mestra. Escolle o PDF do paquete de recuperación desa chave, escanea o seu código QR ou escribe a chave. Se Waitron Cloud rexeita unha chave, o servidor lévate de volta ao campo **Chave mestra** da páxina de Cloud.

Se **Copias de seguridade** non pode confirmar a chave gardada, conserva tanto a anterior coma a que acabas de gardar. Se estabas cambiando a chave, aínda podes copiar ou descargar as dúas chaves que aparecen despois do rexeitamento. Deixa de cambiar chaves e sae da páxina sen volver enviar o formulario. Esta páxina non pode diagnosticar conflitos na configuración das chaves nin confirmar cal abre unha copia concreta. Conserva os dous rexistros de chaves se só tes esta mensaxe.

Se as copias programadas están desactivadas porque non se pode usar a súa configuración gardada, abre **Copia programada** en **Copias de seguridade**. Volve escoller os destinos e o horario, e indica cantas copias queres conservar e que antigüidade máxima poden ter: a páxina deixa baleiros os dous límites porque o servidor non pode ler os que gardaches. **Activa as copias de seguridade** substitúe a configuración gardada. Para conservala, sae sen aplicar os cambios. Escolle un cartafol de copias fóra do cartafol de traballo temporal do servidor, que se baleira en cada arranque para retirar as copias temporais. Se se rexeita un cartafol, corríxeo antes de volver aplicar os cambios. A configuración pode gardarse aínda que o servidor non a poida cargar: le a mensaxe por riba dos botóns antes de contar cunha copia nova.

Se **Copias de seguridade** indica que non se pode usar a configuración gardada, abre **Copia programada** e escolle **O que rexistrou o servidor**. O panel enumera ata cinco ocasións nas que o servidor non puido usar a configuración gardada desde o último arranque, da máis recente á máis antiga. En cada unha indica que fallou, por exemplo, o número da chave coa que se cifrou a configuración e os números das chaves que ten este servidor. Despois describe o rexistro gardado agora. Indica cando se escribiu por última vez e, se se pode ler, os cartafoles e o almacenamento fóra do servidor que figuran nel e se existe cada cartafol. Indica se o servidor ten unha chave de cifrado das copias de seguridade que se poida usar. Amosa o identificador da chave de acceso ao almacenamento sen revelar o seu segredo e identifica a chave de cifrado das copias só pola súa pegada. O panel é de só lectura. **Volve ler** actualiza os datos sen activar as copias e **Detén** pecha o panel. Para substituír a configuración gardada, volve escoller os destinos e aplícaos. Conserva as chaves de cifrado das copias e os ficheiros de copia que xa tes.

Se a copia en directo indica que o servidor non puido usar os axustes gardados, abre **Copia en directo** en **Copias de seguridade** e escolle **Cambia a localización**. Corrixe os campos marcados. **Proba** comproba o acceso, a escritura segura e o cifrado sen cambiar a configuración. Le un ficheiro de proba coa chave correcta e comproba que non se poida ler cunha chave incorrecta nin sen chave. Se o provedor permite ler o ficheiro sen a chave correcta, escolle outro provedor. **Proba** tamén indica se a configuración do provedor bloquea as chaves de cifrado propias. **Garda e activa** pode habilitar esas chaves e repite as comprobacións. O cambio na configuración do provedor mantense se falla unha comprobación posterior. **Cancela** conserva a configuración gardada. Este formulario non pode diagnosticar un fallo na configuración do propio servidor. Se persiste o rexeitamento, conserva as chaves de cifrado e as copias existentes.

Se a copia en directo se detén ou se rexeita, abre [Copias de seguridade](backups.md#bucket-copy) para ver o motivo e os pasos dispoñibles.

Se a campá ou **Estado do servidor** avisa de que non se puideron borrar as copias antigas da localización das copias de seguridade, de Waitron Cloud ou do servidor de reserva, podes seguir facendo copias e as que xa tes están a salvo. O servidor volve tentalo cada día mentres a copia estea en marcha. Se o aviso persiste, unha persoa co rol de Responsable ou Administrador pode abrir **Estado do servidor → Servidor** e escoller **Reinicia o servidor** cando o local non estea atendendo. Isto inicia unha copia completa cun marcador novo. Os puntos de venda deixan de vender durante o reinicio.

Se outro servidor substituíu este, apágao para que só un servidor atenda o local.

## Despois de escoller Restaura a copia {#series}

Se este navegador gardou observacións de facturas do contribuínte e do contorno seleccionados, a páxina de recuperación amosa **Facturas vistas neste dispositivo** en **Máis sobre esta copia**. Compara o número, a data de emisión e a pegada de cada factura cos teus rexistros. A lista pode estar incompleta e desaparece se borras os datos do navegador. Podes recuperar desde un dispositivo novo ou cando o almacenamento do navegador non estea dispoñible. As observacións quedan neste navegador e non se envían coa solicitude de recuperación. O informe le o almacenamento dispoñible neste enderezo de Waitron e só amosa as observacións que atopa nel.

Mantén aberta «Preparando a restauración». O servidor comproba o seu reloxo e a restauración comeza soa ao rematar a conta atrás. **Cancela** lévate de volta a «Restaurar esta copia de seguridade?» coas caixas marcadas. Se volves escoller **Restaura a copia**, comeza outra espera.

Se o servidor non pode comprobar a hora por internet, ábrese **Comproba a hora**. Compara os dous reloxos. Escolle **Si** só se os dous marcan a hora correcta. Se coinciden pero a hora é incorrecta, escolle **Non**.

Se non coinciden, escolle **Este dispositivo** para poñer o servidor en hora con este dispositivo. A páxina continúa soa. Se escolles **O servidor**, **Ningunha das dúas horas é correcta** ou **Non**, corrixe a hora deste dispositivo, volve conectar co servidor e escolle **Volve comprobar a hora**.

O servidor comproba o historial e a hora aínda que a chave abra a copia. Se a comprobación da hora impide a restauración, resolve a causa e escolle **Volve comprobar** a carón de **Cancela**.

Se, despois de premer o botón de restaurar, o servidor precisa que volvas confirmar a súa hora, a páxina onde premiches amosa a hora do servidor e a deste dispositivo. Se as dúas son correctas, escolle **Confirma a hora**. Se a do servidor está mal, escolle **Este dispositivo**. Se pechaches esa páxina, abre calquera páxina do servidor nun móbil, ordenador ou punto de venda da rede do local. **Comproba a hora** amosa os dous reloxos. Escolle **Si** se coinciden e son correctos, ou **Este dispositivo** se só ese reloxo está ben. Cando se abra **Chave mestra**, introduce a chave da copia seleccionada e escolle **Continúa**. A restauración continúa soa. Se Waitron non se inicia, escolle **Téntao de novo** se a páxina o ofrece, ou **Descarta esta recuperación** e volve restaurar.
Tras tres intentos de arranque fallidos, o servidor volve intentalo automaticamente se pasan cinco minutos sen que ninguén abra a páxina de recuperación, descargue o seu informe nin envíe un formulario nela.
Se a causa é a propia versión instalada, o servidor agarda a que se instale outra e só fai outro intento cada vez que o apagas e o volves acender.
Se escolles **Téntao de novo** e Waitron segue sen arrancar, a páxina de recuperación volve aparecer tras ese único intento.

Se a páxina non atopa o servidor despois de restaurar, amosa **Panel** e **Punto de venda**. Abre un dos dous. O navegador pode volver avisarte sobre o certificado do servidor, porque a restauración o cambia: acepta o aviso. Se a páxina segue sen cargar, volve tentalo nuns minutos.

Se a copia non ten ningunha conta activa co rol de Administrador e con contrasinal, escolle outra copia de seguridade.

## Se se interrompe unha recuperación {#resume}

Se a copia descargada non superou as comprobacións, volve intentalo ou escolle outra copia de seguridade.

Se segue gardada unha restauración anterior, executarase cando arranque o servidor. Escolle outra restauración para substituíla.

Ata que premes o botón de restaurar, a páxina só conserva o que introduciches mentres siga aberta. Se cambias o ficheiro, os datos da localización das copias de seguridade ou a chave, descártase o que xa se comprobou. Ao recargar ábrese a primeira pantalla. Desde alí escolle **Incorpórate ou recupera**, ou **Incorpórate a un local ou recupérao** en «Configura este servidor» (**Recupera un local** se esa páxina atopou outro servidor Waitron), e comeza a restauración de novo. Se o servidor rexeita a restauración, a páxina volve ao formulario ou a «Restaurar esta copia de seguridade?». A páxina conserva a chave que usaches para abrir o ficheiro de copia ou a copia en directo. Introdúcea de novo cando cha pidan os datos da recuperación.

Cando comeza a restauración, a páxina di «Configurando este servidor» e pídeche que a manteñas aberta. O servidor garda a solicitude e reiníciase. Se se detén despois de gardar a solicitude, execútaa no seguinte arranque. Se se detén mentres está a escribir a copia no seu sitio, cada arranque posterior volve executala.

Mantén aberta a configuración ata que che indique que o servidor está listo ou que tes que facer, ou ata que se abra **Panel** ou **Punto de venda**.

## Despois dunha recuperación {#after-recovery}

Mantén o servidor anterior apagado e desconectado da rede. Se volve arrancar antes de poder verificar o servidor de substitución, aínda pode vender e emitir facturas.

As vendas posteriores á copia non están no servidor. Se non chegaron á AEAT, tampouco poden aparecer en **Envío á AEAT**. Conserva os tíckets en papel e o diñeiro do caixón.

Abre **Vendas e impostos → Envío á AEAT** e consulta [Posibles lagoas no historial](fiscal-filing.md#missing-history). En **Cambios de identidade sen traspaso** figura a restauración coa última factura que contén a copia, se a hai. O servidor anterior puido emitir facturas posteriores que non están na copia.

Unha conta pagada despois de facer a copia pode volver estar aberta no punto de venda. Mira os tíckets en papel e pregúntalle á clientela antes de cobrala. Se unha conta estaba aberta na copia, aparece a pregunta [**Pagou esta mesa?**](table-service.md#copied-bill) antes de que o persoal poida cobrala. Esas contas aparecen en [**Contas anteriores a un traspaso ou a unha restauración**](servers.md#reconciliation), en **Intervalos do traspaso**.

Cando o servidor teña conexión, comprobará os rexistros da AEAT. As facturas que a AEAT ten e que este servidor non emitiu aparecen en **Facturas que ten a AEAT e que non emitiu este servidor**. Escolle **Exporta estes casos para a asesoría fiscal** e entrégalle o ficheiro. Non volvas rexistrar esas vendas, porque a AEAT xa as ten.

Se o local usa Waitron Cloud, volve conectar o servidor recuperado en **Sistema → Servizos na nube**.

- Se aparece **Solicita a reconexión**, escolle esa opción e despois **Abre Cloud**. Pídelle á persoa propietaria en Cloud que aprobe alí a solicitude co código que amosa o servidor. De volta no servidor, escolle **Comproba a reconexión**.
- Se a solicitude caducou ou non ves ese botón, escolle **Conecta con Cloud** ou **Inicia sesión en Waitron Cloud**, a opción que apareza.
- Se o servidor amosa un código, escolle **Abre Cloud** e pídelle á persoa propietaria en Cloud que aprobe alí a solicitude. De volta no servidor, escolle **Comproba a conexión** e despois **Conecta este local**.
- Se o acceso remoto está desactivado, activa **Acceso remoto**.

## Volve conectar os dispositivos despois dunha recuperación {#reconnect-devices}

Os puntos de venda e as pantallas de estación que se emparellaron antes de facer a copia e se abriron en `https://waitron.local` volven conectarse automaticamente. Volve emparellar os dispositivos que engadiches despois da copia.

Se abriches un dispositivo nun enderezo IP e o enderezo do servidor cambiou, abre nese dispositivo `/app/` no enderezo novo, por exemplo `https://192.168.1.20/app/`, e [volve emparellalo](devices.md#add-a-device).

Se o servidor está conectado por cable, o seu enderezo está en **Rede**, en [Estado do servidor](box-status.md#network).

O axente de impresión do servidor volve conectarse automaticamente. Se un axente doutro ordenador non o fai, abre `http://localhost:9110` nese ordenador. Se aparece **Conecta a outra rede**, escolle esa opción, agarda cinco minutos e volve cargar a páxina. Escribe o enderezo do servidor en **Enderezo do servidor**, comezando por `https://`, por exemplo `https://192.168.1.20`, escolle **Garda** e [volve emparellar o axente](printers.md#print-agents).

Se é outro servidor, conecta a el as impresoras USB do anterior e [volve emparellar as súas impresoras Bluetooth](printers.md#after-import).

## Un conflito de facturación nun servidor en marcha {#invoice-conflict}

Se o servidor conserva os teus pedidos e pagamentos pero deixa de emitir facturas por un conflito de identidade, segue [Recupera unha identidade de facturación](box-status.md#invoice-conflict) coa chave mestra actual do local. Ese procedemento cambia a identidade activa sen restaurar unha copia. Conserva o rexistro rexeitado e a súa incidencia aberta. Desconecta calquera servidor antigo ou copiado antes de continuar.
