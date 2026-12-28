# Recupera unha copia de seguridade

Conserva o paquete de recuperación de cada chave mestra que aínda precisen as túas copias de seguridade.

As copias programadas e a copia continua usan cadanseu cartafol, sen engadir outro para o local. Escolle cartafoles distintos para as copias programadas e para a copia continua. Ningún pode estar dentro do outro.

Coas copias programadas activadas, escolle **Fai unha copia agora** en **Copias de seguridade** para facer unha copia nos destinos gardados. Consulta o estado nesa páxina para ver o resultado. Conta como unha das copias gardadas, así que, se o límite é de dúas, dúas copias manuais substitúen as anteriores.

Usa un cartafol para a copia continua que non conteña outra copia continua. Cando Waitron indique que o cartafol contén unha copia que non pode usar, escolle **Cambia a localización** e introduce outro cartafol.

Podes compartir un cartafol de copias programadas entre servidores. Cada servidor elimina só as súas propias copias. Tras restaurar, escolle un cartafol novo se queres conservar para sempre todas as copias anteriores, porque o servidor restaurado pode eliminalas pasados 90 días, ou antes se cambias cantas copias conservar ou que antigüidade máxima poden ter. Waitron deixa intactas as copias doutros servidores e os ficheiros que non recoñece. Xestiona eses ficheiros cando precises máis espazo.

## Desbloquea o teu servidor principal {#disk-unlock}

Se na pantalla do servidor aparece **Waitron necesita la clave maestra para arrancar**, escribe a chave mestra do paquete de recuperación co teclado conectado. Podes separar os grupos con espazos. A pantalla amosa os caracteres mentres escribes. Se a chave é incorrecta, podes volver intentalo decontado.

Se ves **Waitron no puede abrir el disco** e non hai un campo para a chave, recupera unha copia de seguridade.

Se falla a creación dunha chave nova mentres Waitron prepara o disco, conserva as dúas chaves.

## Cando outro servidor se fai cargo do local {#replaced-box}

O servidor de substitución é agora o principal do teu local. Deixa este servidor apagado.

Deixa apagado o servidor anterior mesmo despois de confirmar a substitución en Waitron Cloud. Os dous poden aceptar vendas ata que o anterior saiba que o substituíron e se deteña. Pode que nunca se deteña por si só se segue sen conexión, ten un servidor de reserva, o desvinculas, vinculas o novo cun código ou algún usa unha versión anterior. Se restauras a mesma copia en dous servidores, o primeiro pode seguir aceptando vendas mesmo despois de que confirmes a segunda substitución.

Revisa os pagamentos antes de volver cobrar. Un cliente pode ter pagado co móbil sen que a venda figure no servidor anterior. O datáfono pode ter cobrado sen que se imprima o recibo. Os cobramentos en efectivo posteriores á copia, as facturas sen enviar e as comandas sen imprimir poden estar só no servidor anterior.

Para volver prestar servizo con este servidor, conserva a última copia de seguridade do servidor de substitución e apágao. Neste servidor, detén o servizo de Waitron e executa o comando de restauración da sección sobre os comandos do operador (`bin-restore.js`) da guía de instalación. Usa as credenciais que abren e autorizan a copia seleccionada. Volve iniciar o servizo cando o comando remate correctamente.

Se se interrompe o comando de restauración, volve executalo antes de iniciar o servizo.

Antes de engadir `--confirm-old-box-gone`, comproba que o servidor de substitución está apagado. Se segue en marcha pero non enviou datos recentemente á túa localización das copias de seguridade, pode superar a comprobación da restauración.

Se só tes unha copia anterior ao traspaso, perderás todo o traballo posterior. Se este servidor atopa un rexistro do traspaso, ou non pode comprobar se o hai, a configuración pídeche que confirmes que o servidor de substitución está apagado definitivamente. O rexistro pode quedar despois da restauración, polo que podes ter que confirmalo de novo. Na liña de comandos, precisas unha operación de recuperación autorizada coa chave mestra e a opción `--confirm-successor-gone`. Un disco novo ou restablecido pode carecer do rexistro do traspaso.

A copia do servidor de substitución deixa fóra as vendas que fixo este servidor desde que o outro se fixo cargo do local ata que este se detivo. Despois de restaurar aquí, esas vendas só quedan na copia da base de datos anterior que Waitron garda á parte. Consérvaa se este servidor puido facer vendas nese intervalo. Se descartas esa copia, perdes esas vendas.

## Se se interrompeu a primeira configuración {#interrupted-setup}

Recarga a pestana na que estabas a configurar o servidor para continuar, sempre que aínda non comezase a activación. Se non podes continuar así, a páxina ofrece **Comeza de novo** e **Recupera unha copia de seguridade**. As dúas opcións borran do mesmo xeito a configuración que quedou a medias. **Recupera unha copia de seguridade** leva despois á restauración que usa un servidor novo. Ningunha pide un contrasinal. Calquera persoa que poida abrir a páxina de reparación pode usalas e ver o que aparece ao premer unha delas. Cando escolles unha, o servidor comproba que borraría e a páxina amósacho.

Se o servidor aínda amosa as pantallas de configuración, antes de chegar á páxina de reparación calquera das dúas opcións pídeche primeiro que deteñas a configuración. **Detén a configuración** remata a configuración para quen a estea facendo e reinicia o servidor sen borrar nada. Esa acción non se pode desfacer. Despois de **Volve conectar**, **Comeza de novo** e **Recupera unha copia de seguridade** amosan o que borrarían. **Cancela** deixa todo como está.

Cando escolles **Comeza de novo**, aparece «A opción Comeza de novo borra os datos que introduciches antes de que se detivese a configuración. Non se enviou ningunha factura á AEAT.» Bórrase todo cando marcas «Borra o intento anterior e comeza de novo.» e volves escoller **Comeza de novo**. Cando escolles **Recupera unha copia de seguridade**, aparece «A opción Recupera unha copia de seguridade borra primeiro os datos que introduciches antes de que se detivese a configuración. Non se enviou ningunha factura á AEAT. Despois poderás escoller a copia de seguridade.» Bórrase todo cando marcas «Borra o intento anterior e recupera unha copia de seguridade.» e volves escoller **Recupera unha copia de seguridade**.

Se a páxina di que falta a base de datos da configuración, as dúas opcións amosan ata onde chegou a configuración segundo o seu propio rexistro. Non aparece «Non se enviou ningunha factura á AEAT.» e bórrase todo cando marcas «Non se enviou nada á AEAT nin se fixo ningunha venda.» e volves premer o mesmo botón. Se non se pode ler parte da base de datos da configuración, a páxina di «A configuración anterior non se completou correctamente.» e omite «Non se enviou ningunha factura á AEAT.», porque o servidor pode non ter comprobado se a base de datos contén facturas. As dúas opcións bórrana de todos os xeitos.

Se a configuración xa rematou ou se a súa base de datos contén unha factura ou outro rexistro que Waitron nunca borra, a páxina omite as dúas opcións e dá o mesmo motivo para ambas. Se o servidor non pode confirmar que é seguro borrar a configuración, a páxina indícao e non ofrece ningunha das dúas opcións. Isto inclúe un rexistro de configuración que non se pode ler, agás se a páxina ofrece a confirmación para rexistros danados que se explica a continuación. As dúas opcións precisan unha conexión segura. Configúraa primeiro.

Se o propio rexistro da configuración está danado, a páxina pode ofrecer **Comeza de novo** ou **Recupera unha copia de seguridade** cun aviso, despois de comprobar que a base de datos non contén vendas nin rexistros fiscais. Waitron non pode saber se esa configuración chegou á AEAT. Calquera das dúas opcións borra a base de datos da configuración, incluídos os datos das cartas e do persoal, cando marcas a confirmación e volves premer o mesmo botón. Escolle **Cancela** para conservalo todo. Despois de **Recupera unha copia de seguridade**, escolle a copia que a vai substituír.

Cando se borra a configuración, o servidor reiníciase. Despois de **Recupera unha copia de seguridade**, **Volve conectar** abre «Incorpórate a un restaurante existente ou recupérao». Escolle **Restaura desde a miña localización das copias de seguridade** ou **Restaura desde unha copia de seguridade**, como nun servidor novo. Para restaurar, precisas a chave mestra da copia e, se restauras desde a localización das copias de seguridade, os datos de almacenamento e as chaves de acceso. Despois de **Comeza de novo**, **Volve conectar** abre «Configura este servidor», onde escolles como configuralo. Se recargas a páxina antes de premer **Volve conectar**, a páxina esquece a opción que escolliches e abre a primeira pantalla. Se esa pantalla pregunta «É segura esta páxina?», escolle **Incorpórate ou recupera** para restaurar.

Se a páxina indica «Borrado interrompido» despois de **Comeza de novo** ou de **Recupera unha copia de seguridade**, recárgaa para continuar.

Se se interrompe **Comeza de novo** e despois o servidor atopa ficheiros que esa operación non creou, como os dun local restaurado desde unha copia, o servidor non arranca. Se a páxina enumera os ficheiros, tamén che pide, pola conexión segura do servidor, o contrasinal da conta de Administrador que escolliches durante a configuración. **Consérvao todo e detén** deixa os ficheiros como están e a páxina segue aí ata que se reinstale Waitron. **Aparta estes ficheiros e remata Comeza de novo** move os ficheiros, sen modificalos, a un cartafol novo do servidor e remata a operación. Despois comeza unha configuración inicial nova. O servidor tamén garda unha copia do seu ficheiro de chaves no cartafol apartado. Quen copie ese cartafol fóra do servidor poderá abrir os datos secretos gardados neses ficheiros. Se se engaden, retiran ou modifican ficheiros despois de abrir a páxina, o servidor rexeita a elección e non cambia nada. Preme **Volve tentar un arranque normal** para velos de novo. A partir do sexto contrasinal incorrecto, a páxina faiche esperar antes do seguinte intento, como máximo 15 minutos. Cada 15 minutos sen outro contrasinal incorrecto, descóntase un intento errado. Se a páxina di que **Comeza de novo** aínda estaba a apartar os ficheiros e quedou a medias, preme **Volve tentar un arranque normal** para acabar de movelos. Despois o servidor comeza unha configuración inicial nova.

Usa a conexión segura do servidor. Se o teu navegador non confía nela, escolle primeiro **Configura a conexión segura** na páxina de reparación. **Comproba de novo** volve comprobar a conexión sen reparala. **Detén** remata este intento e podes pechar a pestana ou volver comprobar a conexión. Se a reparación segue a fallar, para aquí. Esta páxina só pode reparar certas configuracións de certificados gardados. Se instalaches un certificado por separado, comproba o enderezo HTTPS do servidor e para se aparece un aviso. A páxina non pode substituír ese certificado. Se o teu dispositivo impide instalar certificados, usa un dispositivo do local que o permita. Antes de retirar un certificado, compara o seu nome e a súa pegada cos que amosa este servidor.

Apaga o servidor anterior e coordínate cos demais locais. Só unha persoa debe facer a recuperación deste contribuínte á vez.

## Escolle a túa copia {#source}

Nun servidor novo podes aceptar o aviso do navegador e escoller **Incorpórate ou recupera** na primeira pantalla, sen instalar o certificado. En «Incorpórate a un restaurante existente ou recupérao», escolle **Restaura desde a miña localización das copias de seguridade** para restaurar unha copia programada ou a copia continua no teu propio almacenamento, ou **Restaura desde unha copia de seguridade** para restaurar un ficheiro local. Para unha copia de Waitron Cloud, escolle **Restaura desde unha copia de seguridade** e despois **Restaura desde Waitron Cloud**.

**Engade un servidor de reserva** incorpora este servidor ao principal e garda unha copia dos datos do restaurante. Cando remata de incorporarse, pode substituílo. Consulta [Traspasa o local a un servidor de reserva](servers.md#hand-over) e [Comeza aquí se fallou o servidor principal](servers.md#emergency). Un servidor novo non pode incorporarse a un principal que xa non está dispoñible. Nese caso, escolle unha opción de restauración.

Para restaurar un ficheiro, escolle **Sube un ficheiro** e busca o ficheiro no móbil ou ordenador que estás a usar. Non peches a páxina ata que o ficheiro apareza como **Subido**, o primeiro da lista de **Ficheiro de copia de seguridade**. Tamén podes conectar ao servidor unha memoria USB ou unha unidade que conteña o ficheiro, premer **Busca de novo** e escollelo na mesma lista. Un ficheiro local de máis de 4 GB necesita unha memoria USB ou unha unidade. Despois, escribe a chave mestra do ficheiro en **Chave mestra** ou escolle o paquete de recuperación que a contén.

Se gardas copias en Waitron Cloud, tamén podes descargar unha como ficheiro. Inicia sesión en Waitron Cloud coa conta propietaria do local, abre o local e, en **Copias de seguridad** (en inglés, **Backups**), escolle **Descargar** (en inglés, **Download**) a carón da copia que queiras, se pode ser unha marcada como **Verificada** (en inglés, **Verified**). Se Cloud cho pide, verifica a túa identidade. Non cambies o nome do ficheiro: o servidor recoñece polo nome os ficheiros dunha memoria USB. No servidor novo, escolle **Sube un ficheiro** ou conecta a memoria, como se explica arriba. O ficheiro ábrese coa chave mestra desa copia.

Despois de [conectar o servidor novo ao local co que practicaches](going-live.md#connect-cloud), Cloud conserva as copias de práctica 30 días en **Copias de preparación** (en inglés, **Preparation backups**). A configuración non as ofrece desde Cloud, e un servidor con vendas reais non se pode restablecer. Para abrir unha, descárgaa a tempo e restaura o ficheiro noutro servidor baleiro.

Para restaurar desde a localización das copias de seguridade, cubre **Nome do depósito**, **Rexión**, **Cartafol**, **Identificador da chave de acceso** e **Chave de acceso secreta** cos datos do teu provedor. Se o provedor é distinto de Amazon S3, introduce tamén o **Enderezo de almacenamento**. Escolle **Busca copias**. Comproba a data e, se hai copias de varios servidores, o número do servidor. Escolle a copia e introduce a súa **Chave mestra** ou selecciona o seu paquete de recuperación. Mantén a páxina aberta mentres o servidor descarga o ficheiro.

Para Waitron Cloud, escolle **Inicia a recuperación desde Cloud**, introduce o código que amosa a páxina na túa conta de Waitron Cloud (**Abre Waitron Cloud**) e aproba alí a solicitude. De volta no servidor, escolle **Comproba a aprobación**. O servidor selecciona a copia indicada na aprobación de Cloud ou a copia comprobada máis recente se a aprobación non indica ningunha. Se hai máis de cinco copias, escolle **Amosa máis** para ver copias anteriores. Comproba a data e a hora da copia seleccionada. Introduce a súa **Chave mestra** ou escolle o seu paquete de recuperación. Tamén podes escoller outra copia despois de premer **Revisa a copia**. Se a páxina mostra «Restaurar esta copia de seguridade?», escolle antes **Volve**. Selecciona a outra copia, introduce a súa chave mestra e volve premer **Revisa a copia**. Se Waitron Cloud aínda non ten unha copia comprobada, volve escoller **Comproba a aprobación** cando haxa unha dispoñible.

Escolle un servidor con espazo libre suficiente para a base de datos recuperada e para as copias temporais necesarias para abrir a copia de seguridade.

Cando restaures desde unha memoria USB ou unha unidade, mantén aberta esta páxina mentres o servidor copia o ficheiro. Se pechas a páxina antes de que remate, o servidor deixa de copiar e non restaura nada. Abre a páxina e volve restaurar.

Despois escolle **Revisa a copia**. A páxina amosa o local, a empresa, a data da copia e o seu **Modo**, **En vivo** ou **Preparación ou demostración**. **Máis sobre esta copia** amosa o resto. O servidor restaurado funciona nese modo. Comproba eses datos antes de continuar. Mantén separados os contornos de produción e preprodución. Se o manifesto está danado ou incompleto, escolle outra copia completa. Se o formato non é compatible, instala unha versión de Waitron que o admita antes de volver intentalo.

En «Restaurar esta copia de seguridade?», comproba de cando é a copia. Para a localización das copias de seguridade, **Descoñecida** significa que o servidor non ten a data da última escritura nesa localización. Poden faltar vendas e cambios recentes. A restauración substitúe a base de datos deste servidor. Perderás as vendas e os cambios posteriores á copia.

Se Waitron Cloud ofrece unha copia continua máis recente, escolle **Usa a copia continua** para revisala coa mesma aprobación. **Volve** lévate de novo á lista.

Para un ficheiro, se a páxina amosa **Copia continua**, a copia da túa localización das copias de seguridade actualizouse despois de crear o ficheiro que escolliches. Escolle **Usa a copia continua** para revisala, coa localización e a chave mestra xa cubertas. **Volve** lévate de novo ao ficheiro. Se o servidor non pode consultar esa localización, a páxina non indica nada.

En **Antes de restaurar**, marca cada afirmación só cando saibas que se cumpre.

- Ningún outro servidor activo ten vendas máis recentes.
- O servidor anterior e os de reserva están apagados.
- Ninguén máis está configurando nin restaurando un servidor desta empresa.

Escolle **Restaura a copia**. Se ves «É posible que o servidor anterior siga funcionando», comproba que está apagado definitivamente antes de marcar a caixa adicional, se aparece. Se ves este aviso ao revisar unha copia continua de Cloud, non hai ningunha caixa que marcar. Mantén apagado o servidor anterior, agarda 11 minutos desde a última subida e volve escoller **Revisa a copia**. Se usas a localización das copias de seguridade, esta pregunta pode aparecer xa ao escoller **Revisa a copia**.

Se ves «Este servidor non pode restaurar esta copia», **Escolle outra copia** lévate de volta a «Incorpórate a un restaurante existente ou recupérao». Para Waitron Cloud, lévate de volta á lista de copias.

Conserva os paquetes de recuperación anteriores. Pode que precises unha das súas chaves mestras para abrir unha copia.

Nun servidor restaurado desde Waitron Cloud, se **Servizos na nube** indica que non pode ler a solicitude de reconexión gardada, escolle **Obtén unha nova solicitude** e pídelle á persoa propietaria da conta de Cloud que aprobe alí a solicitude nova.

## Acredita o acceso á copia seleccionada {#proof}

Ao rematar a Preparación, o paso **Paquete de recuperación** amosa a chave mestra unha soa vez. Escolle **Descarga**, **Imprime** ou **Copia**, garda o paquete ou a chave copiada fóra do servidor e escolle **Continúa**. Abre **Copias de seguridade** desde o aviso do panel para configurar as túas copias.

O servidor usa a chave mestra que introduciches para revisar a copia. Para un ficheiro ou para a localización das copias de seguridade, «Restaurar esta copia de seguridade?» pode pedirche outra chave mestra. Escolle o PDF do paquete de recuperación desa chave, escanea o seu código QR ou escribe a chave. Se Waitron Cloud rexeita unha chave, o servidor lévate de volta ao campo **Chave mestra** da páxina de Cloud.

Se **Copias de seguridade** non pode confirmar a chave gardada, conserva tanto a anterior coma a que acabas de gardar. Se estabas cambiando a chave, aínda podes copiar ou descargar as dúas chaves que aparecen despois do rexeitamento. Deixa de cambiar chaves e sae da páxina sen volver enviar o formulario. Esta páxina non pode diagnosticar conflitos na configuración das chaves nin confirmar cal abre unha copia concreta. Conserva os dous rexistros de chaves se só tes esta mensaxe.

Se as copias programadas están desactivadas porque non se pode usar a súa configuración gardada, abre **Copia programada** en **Copias de seguridade**. Volve escoller os destinos e o horario, e indica cantas copias queres conservar e que antigüidade máxima poden ter: a páxina deixa baleiros os dous límites porque o servidor non pode ler os que gardaches. **Activa as copias de seguridade** substitúe a configuración gardada. Para conservala, sae sen aplicar os cambios. Escolle un cartafol de copias fóra do cartafol de traballo temporal do servidor, que se baleira en cada arranque para retirar as copias temporais. Se se rexeita un cartafol, corríxeo antes de volver aplicar os cambios. A configuración pode gardarse aínda que o servidor non a poida cargar: le a mensaxe por riba dos botóns antes de contar cunha copia nova.

Se **Copias de seguridade** indica que non se pode usar a configuración gardada, abre **Copia programada** e escolle **O que rexistrou o servidor**. O panel enumera ata cinco ocasións nas que o servidor non puido usar a configuración gardada desde o último arranque, da máis recente á máis antiga. En cada unha indica que fallou, por exemplo, o número da chave coa que se cifrou a configuración e os números das chaves que ten este servidor. Despois describe o rexistro gardado agora. Indica cando se escribiu por última vez e, se se pode ler, os cartafoles e o almacenamento fóra do servidor que figuran nel e se existe cada cartafol. Indica se o servidor ten unha chave de cifrado das copias de seguridade que se poida usar. Amosa o identificador da chave de acceso ao almacenamento sen revelar o seu segredo e identifica a chave de cifrado das copias só pola súa pegada. O panel é de só lectura. **Volve ler** actualiza os datos sen activar as copias e **Detén** pecha o panel. Para substituír a configuración gardada, volve escoller os destinos e aplícaos. Conserva as chaves de cifrado das copias e os ficheiros de copia que xa tes.

Se a copia continua indica que non se puido usar a súa configuración de forma segura, abre **Copia continua** en **Copias de seguridade** e escolle **Cambia a localización**. Corrixe os campos marcados. **Proba** comproba o acceso, a escritura segura e o cifrado sen cambiar a configuración. Le un ficheiro de proba coa chave correcta e comproba que non se poida ler cunha chave incorrecta nin sen chave. Se o provedor permite ler o ficheiro sen a chave correcta, escolle outro provedor. **Proba** tamén indica se a configuración do provedor bloquea as chaves de cifrado propias. **Garda e activa** pode habilitar esas chaves e repite as comprobacións. O cambio na configuración do provedor mantense se falla unha comprobación posterior. **Cancela** conserva a configuración gardada. Este formulario non pode diagnosticar un fallo na configuración do propio servidor. Se persiste o rexeitamento, conserva as chaves de cifrado e as copias existentes.

Se a copia continua se detén ou se rexeita, abre [Copias de seguridade](backups.md#bucket-copy) para ver o motivo e os pasos dispoñibles.

Se a campá ou **Estado do servidor** avisa de que non se están a limpar as copias antigas da localización das copias de seguridade ou do servidor de reserva, esas copias consérvanse. Waitron volve intentalo cada día mentres a copia funcione con normalidade e retira o aviso cando atopa o marcador. Para pedir antes un marcador novo, unha persoa co rol de Responsable ou Administrador pode abrir **Estado do servidor** e escoller **Reinicia o servidor** cando o local non estea atendendo. Isto inicia unha copia completa cun marcador novo. Os puntos de venda deixan de vender durante o reinicio.

Se outro servidor substituíu este, apágao para que só un servidor atenda o local.

## Despois de escoller Restaura a copia {#series}

Se este navegador gardou observacións de facturas do contribuínte e do contorno seleccionados, a páxina de recuperación amosa **Facturas vistas neste dispositivo** en **Máis sobre esta copia**. Compara o número, a data de emisión e a pegada de cada factura cos teus rexistros. A lista pode estar incompleta e desaparece se borras os datos do navegador. Podes recuperar desde un dispositivo novo ou cando o almacenamento do navegador non estea dispoñible. As observacións quedan neste navegador e non se envían coa solicitude de recuperación. O informe le o almacenamento dispoñible neste enderezo de Waitron e só amosa as observacións que atopa nel.

Mantén aberta «Preparando a restauración». O servidor comproba o seu reloxo e a restauración comeza soa ao rematar a conta atrás. **Cancela** lévate de volta a «Restaurar esta copia de seguridade?» coas caixas marcadas. Se volves escoller **Restaura a copia**, comeza outra espera.

Se o servidor non pode comprobar a hora por internet, ábrese **Comproba a hora**. Compara os dous reloxos. Escolle **Si** só se os dous marcan a hora correcta. Se coinciden pero a hora é incorrecta, escolle **Non**.

Se non coinciden, escolle **Este dispositivo** para poñer o servidor en hora con este dispositivo. A páxina continúa soa. Se escolles **O servidor**, **Ningunha das dúas horas é correcta** ou **Non**, corrixe a hora deste dispositivo, volve conectar co servidor e escolle **Volve comprobar a hora**.

O servidor comproba o historial e a hora aínda que a chave abra a copia. Se a comprobación da hora impide a restauración, resolve a causa e escolle **Volve comprobar** a carón de **Cancela**.

Se, despois de premer o botón de restaurar, o servidor precisa que volvas confirmar a súa hora, a páxina onde premiches amosa a hora do servidor e a deste dispositivo. Se as dúas son correctas, escolle **Confirma a hora**. Se a do servidor está mal, escolle **Este dispositivo**. Se pechaches esa páxina, abre calquera páxina do servidor nun móbil, ordenador ou punto de venda da rede do local. **Comproba a hora** amosa os dous reloxos. Escolle **Si** se coinciden e son correctos, ou **Este dispositivo** se só ese reloxo está ben. Cando se abra **Chave mestra**, introduce a chave da copia seleccionada e escolle **Continúa**. A restauración continúa soa. Se o servidor non pode rematar de arrancar e ofrece outro intento, escolle **Volve tentar un arranque normal**. Se a páxina ofrece **Descarta esta restauración**, podes escollela e volver restaurar.
Tras tres intentos de arranque fallidos, o servidor volve intentalo automaticamente se pasan cinco minutos sen que ninguén abra a páxina de recuperación nin envíe un formulario nela.

Se a páxina non atopa o servidor despois de restaurar, amosa **Panel** e **Punto de venda**. Abre un dos dous. O navegador pode volver avisarte sobre o certificado do servidor, porque a restauración o cambia: acepta o aviso. Se a páxina segue sen cargar, volve tentalo nuns minutos.

Se a copia non ten ningunha conta activa co rol de Administrador e con contrasinal, escolle outra copia de seguridade.

## Se se interrompe unha recuperación {#resume}

Se a copia descargada non superou as comprobacións, volve intentalo ou escolle outra copia de seguridade.

Se segue gardada unha restauración anterior, executarase cando arranque o servidor. Escolle outra restauración para substituíla.

Ata que premes o botón de restaurar, a páxina só conserva o que introduciches mentres siga aberta. Se cambias o ficheiro, os datos da localización das copias de seguridade ou a chave, descártase o que xa se comprobou. Ao recargar ábrese a primeira pantalla. Desde alí escolle **Incorpórate ou recupera**, ou **Incorpórate a un restaurante ou recupérao** en «Configura este servidor» (**Recupera un restaurante** se esa páxina atopou outro servidor Waitron), e comeza a restauración de novo. Se o servidor rexeita a restauración, a páxina volve ao formulario ou a «Restaurar esta copia de seguridade?». A páxina conserva a chave que usaches para abrir o ficheiro de copia ou a copia continua. Introdúcea de novo cando cha pidan os datos da recuperación.

Cando comeza a restauración, a páxina di «Configurando este servidor» e pídeche que a manteñas aberta. O servidor garda a solicitude e reiníciase. Se se detén despois de gardar a solicitude, execútaa no seguinte arranque. Se se detén mentres está a escribir a copia no seu sitio, cada arranque posterior volve executala.

Mantén aberta a configuración ata que che indique que o servidor está listo ou que tes que facer, ou ata que se abra **Panel** ou **Punto de venda**.

## Despois dunha recuperación {#after-recovery}

Mantén o servidor anterior apagado e desconectado da rede. Se volve arrancar antes de poder verificar o servidor de substitución, aínda pode vender e emitir facturas.

As vendas posteriores á copia non están no servidor. Se non chegaron á AEAT, tampouco poden aparecer en **Envío á AEAT**. Conserva os tíckets en papel e o diñeiro do caixón.

Abre **Vendas e impostos → Envío á AEAT** e consulta [Posibles lagoas no historial](fiscal-filing.md#missing-history). En **Cambios de identidade sen traspaso** figura a restauración coa última factura que contén a copia, se a hai. O servidor anterior puido emitir facturas posteriores que non están na copia. No punto de venda, se unha conta estaba aberta na copia, aparece a pregunta [**Pagou esta mesa?**](table-service.md#copied-bill) antes de que o persoal poida cobrala. Esas contas aparecen en [**Contas anteriores a un traspaso ou a unha restauración**](servers.md#reconciliation), en **Intervalos do traspaso**.

Cando o servidor teña conexión, comprobará os rexistros da AEAT. As facturas que a AEAT ten e que este servidor non emitiu aparecen en **Facturas que ten a AEAT e que non emitiu este servidor**. Escolle **Exporta estes casos para a asesoría fiscal** e entrégalle o ficheiro. Non volvas rexistrar esas vendas, porque a AEAT xa as ten.

Se o local usa Waitron Cloud, volve conectar o servidor recuperado en **Sistema → Servizos na nube**.

- Se aparece **Solicita a reconexión**, escolle esa opción e despois **Abre Cloud**. Pídelle á persoa propietaria en Cloud que aprobe alí a solicitude co código que amosa o servidor. De volta no servidor, escolle **Comproba a reconexión**.
- Se a solicitude caducou ou non ves ese botón, escolle **Conecta con Cloud** ou **Inicia sesión en Waitron Cloud**, a opción que apareza.
- Se o servidor amosa un código, escolle **Abre Cloud** e pídelle á persoa propietaria en Cloud que aprobe alí a solicitude. De volta no servidor, escolle **Comproba a conexión** e despois **Conecta este local**.
- Se o acceso remoto está desactivado, escolle **Activa** a carón de **Acceso remoto**.

## Un conflito de facturación nun servidor en marcha {#invoice-conflict}

Se o servidor conserva os teus pedidos e pagamentos pero deixa de emitir facturas por un conflito de identidade, segue [Recupera unha identidade de facturación](box-status.md#invoice-conflict) coa chave mestra actual do local. Ese procedemento cambia a identidade activa sen restaurar unha copia. Conserva o rexistro rexeitado e a súa incidencia aberta. Desconecta calquera servidor antigo ou copiado antes de continuar.
