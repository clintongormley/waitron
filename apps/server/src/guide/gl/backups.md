# Copias de seguridade

Abre **Copias de seguridade** no panel para escoller onde gardar as copias e preparar o que precisas se falla o servidor. Garda unha copia fóra do servidor para que, se o perdes, non perdas tamén a única copia.

## Paquete de recuperación {#recovery-pack}

Se ves un código na pantalla do servidor, escanéao cun teléfono conectado á mesma rede. Inicia sesión no teléfono. Escanear o código non crea ningún paquete nin unha chave mestra nova.

Se ninguén gardou o paquete de recuperación, inicia sesión como administrador no panel do restaurante real. En **Resumo**, en **Pendente de facer**, escolle **Descarga un novo paquete de recuperación**. Garda tamén o paquete anterior se o tes. Necesítalo para abrir as copias de seguridade anteriores.

En **Copias de seguridade**, abre **Paquete de recuperación** e escolle **Imprime**. Escribe a túa chave mestra, volve escoller **Imprime o paquete de recuperación** e volve identificarte se se che pide. Usa **Descarga o PDF** ou **Abre para imprimir** e imprime o paquete dúas veces. Garda cada un baixo chave nun lugar distinto, fóra do servidor: se perdes o servidor e un dos paquetes, o outro segue abrindo as túas copias.

A primeira páxina ten a chave mestra, cinco pasos breves para cando o servidor falle ou se perda, e onde estaba cada unha das túas copias o día que fixeches o paquete. Se o servidor non puido ler ou imprimir esas localizacións, a páxina dío. Nunca leva o contrasinal nin as chaves de acceso do teu almacenamento, así que gárdaos tamén nun lugar seguro, lonxe do servidor.

O paquete da primeira configuración non pode nomear ningunha copia, porque as copias de seguridade configúranse despois. Imprime un paquete novo cando as teñas configuradas e cada vez que cambies onde se gardan. Mentres non o fagas, ou se a páxina non puido mostrar esas localizacións, **Paquete de recuperación**, en **Copias de seguridade**, indica que o paquete non está ao día.

Se perdiches a chave mestra ou puido vela alguén que non debía, abre **Máis** en **Copias de seguridade**, entra en **Chaves e comprobación** e escolle **Crea unha chave mestra nova**. Descarga o paquete novo ou imprímeo dúas veces e escolle **Continúa**. Garda un en cada lugar: os paquetes anteriores non abren as copias feitas coa chave nova. Conserva o paquete antigo e todos os anteriores mentres gardes algunha copia que poida precisar unha desas chaves.

Revisa **Paquete de recuperación** en **Copias de seguridade** despois de cambiar onde se gardan as túas copias, de abrir o arranque de emerxencia en Cloud ou de crear unha chave mestra nova. Imprime un paquete novo se o teu non está ao día. Garda os paquetes que abren as túas copias anteriores. Se perdes un paquete ou queda exposto, consulta [Perdas habituais](data-protection.md#breach-losses). Para o arranque de emerxencia, consulta [Comproba o arranque de emerxencia en Cloud](servers.md#cloud-emergency).

## Comproba unha copia de seguridade {#check-a-backup}

Comproba que tes a chave que precisas antes de que falle o servidor. En **Copias de seguridade**, abre **Máis** e entra en **Chaves e comprobación**. Escolle **Comproba unha copia de seguridade**, introduce a chave mestra e escolle **Comproba a copia de seguridade**. O servidor comproba a copia programada máis recente do cartafol ou do almacenamento fóra do servidor que configuraches. A páxina amosa a data da última comprobación correcta se se fixo coa chave mestra actual nos últimos 30 días.

Se a copia precisa unha chave anterior, usa o paquete coa chave indicada na mensaxe. Se non se puideron abrir os datos secretos da copia, escolle **Crea unha chave mestra nova** e volve facer a comprobación despois da seguinte copia, ou escolle **Informa dun problema**.

## Exportación da configuración {#configuration-export}

Para reutilizar a configuración nun local novo, abre **Máis** en **Copias de seguridade** e entra en **Exportación da configuración**. Introduce e confirma unha frase de acceso para a exportación de polo menos 12 caracteres e escolle **Descarga a configuración**. Garda o ficheiro descargado e a frase de acceso nun lugar seguro. Para recuperar este local a partir dunha copia, segue [Recupera unha copia de seguridade](backup-recovery.md#source).

Se non tes permiso para ver os salarios, a exportación da configuración non os inclúe.

Ao importar a configuración, verás as estacións que quedan sen impresora nin pantalla e as impresoras que tiñan.

Se usas o modo Preparación cunha conexión activa con Cloud, só podes exportar cando cada carta publicada coincide co seu borrador. Abre **Revisa e publica** para ver os cambios. Podes publicalos ou editar o borrador para que coincida coa carta publicada.

Para abrir o restaurante de verdade coa configuración coa que practicaches, segue [Pasa a vendas reais](going-live.md).

## Copias programadas {#archives}

En **Copias de seguridade**, abre a páxina **Copia programada** para escoller onde e cando se fan as copias. Nun servidor novo, a páxina propón **Un cartafol neste servidor** con `/var/lib/waitron/backups`, o cartafol de copias do propio servidor. Para usar outro cartafol, introduce a súa ruta completa. Se falla o disco do servidor, perderás a copia gardada nel. Escolle almacenamento fóra do servidor ou Waitron Cloud para gardar unha copia fóra do servidor.

Para usar **Almacenamento compatible con S3**, cubre os campos **Nome do depósito**, **Rexión**, **Identificador da chave de acceso** e **Chave de acceso secreta** cos datos do teu provedor. Indica o **Enderezo (en branco para Amazon S3)** ou o **Cartafol (opcional)** se cómpre. Podes escoller só o almacenamento ou gardar as copias tanto no cartafol coma no almacenamento.

Escolle os días e a hora, cantas copias queres conservar e que antigüidade máxima poden ter. Deixa seleccionada a opción **Tras o peche** se queres facer as copias despois do peche e dos informes do día. Despois escolle **Activa as copias de seguridade**.

Se a mensaxe por riba dos botóns indica que o servidor non puido cargar a configuración nova e **Activa as copias de seguridade** está dispoñible, volve escoller esa opción.

Se podes escoller **Waitron Cloud**, esa opción usa a conexión do servidor con Cloud. Waitron Cloud pode ler as vendas, os datos do persoal e dos clientes, as reservas e as notas de alerxias destas copias, porque garda a chave da súa base de datos. En **Días**, selecciona **Todos os días** para activar as copias en Cloud, aínda que Cloud reciba unha por semana. Waitron Cloud decide cando caducan as súas copias antigas.

Se ves **Waitron Cloud · semanal**, Waitron escolle o día da copia en Cloud. Consulta cada destino por separado. A primeira data indica cando recibiu a última copia e **Próxima copia** indica cando está prevista a seguinte. Se perdes o servidor e tamén o de reserva, se o tes, e tes que restaurar a copia semanal, podes perder as vendas dunha semana ou máis se fallaron os envíos.

Coas copias activadas, cambia o que precises na páxina **Copia programada** e escolle **Garda os cambios**, ou escolle **Cancela** para volver á configuración gardada. A parte superior da páxina amosa cando se gardou a última copia en cada destino e, debaixo, calquera fallo e o seu motivo. En **Copias de seguridade**, comproba a primeira liña de cada parte e a hora de cada fila, e atende os fallos que aparezan.

Se Cloud deixa de estar dispoñible e non está desactivado en modo seguro, abre a páxina **Copia programada** en **Copias de seguridade** e escolle **Retira Waitron Cloud**. Mantén seleccionado un cartafol ou o almacenamento fóra do servidor e garda os cambios.

## Descarga unha copia de seguridade {#download}

Un administrador pode descargar unha copia completa do restaurante nun só ficheiro de ata 4 GB, aínda que as copias programadas estean desactivadas. Pode facelo no panel do servidor principal, tamén desde fóra do local se están activados [Acceso remoto e Panel fóra do restaurante](servers.md#remote-access).

En **Copias de seguridade**, escolle **Descarga** e volve iniciar sesión se se che pide. O ficheiro descargarase automaticamente cando estea listo. Mentres tanto podes usar outras páxinas do panel, pero déixao aberto. Se a descarga non comeza, un aviso ofrécecha.

O servidor conserva o ficheiro durante unha hora. Nesa hora, o botón amosa o tamaño do ficheiro e, se o premes, descarga outra vez o mesmo. Para crear un novo, escolle antes **Elimina o ficheiro da copia**.

O ficheiro contén os datos de vendas e persoal e só se abre coa túa chave mestra, así que conserva o [paquete de recuperación](backups.md#recovery-pack) que a contén. Cando alguén descarga un ficheiro, o servidor envía un correo co nome desa persoa a todos os administradores que teñan enderezo electrónico, se pode enviar correos.

## Garda as túas chaves {#keys}

A chave mestra, na primeira páxina do paquete de recuperación, abre os ficheiros de copia de seguridade e as copias en directo e autoriza a súa restauración. Tamén a precisas para restaurar unha copia de Waitron Cloud. Conserva o paquete coa chave mestra que precisa cada copia.

Para cambiar a chave das copias, abre **Máis** en **Copias de seguridade** e entra en **Chaves e comprobación**. Escolle **Cambia a chave das copias de seguridade** e escribe a chave mestra. As copias novas, agás as de Waitron Cloud, usan a seguinte chave, que un servidor que retiraches non pode ler.

Conserva as chaves e os paquetes anteriores das copias que aínda gardas. Consulta [Acredita o acceso á copia seleccionada](backup-recovery.md#proof) para saber que precisas ao restaurar.

## Copia en directo na túa localización das copias de seguridade {#bucket-copy}

O modo Demostración non ofrece esta copia.

En **Copias de seguridade**, escolle **Configura** baixo **Copia en directo sen configurar** e introduce os datos de conexión da localización das copias de seguridade. Escolle **Proba** e despois **Garda e activa**. Revisa **Última copia confirmada** e **Cambios por copiar** para saber ata que punto está ao día a túa copia. Se perdes o servidor, perdes as vendas posteriores a esa copia. **Última copia confirmada** indica canto tempo pasou desde que se fixo.

Usa **Cambia a localización** para actualizar a conexión. Se precisas restaurar a copia noutro servidor, segue [Escolle a túa copia](backup-recovery.md#source).

Se a copia se detén, le o motivo na primeira parte de **Copias de seguridade**. Se aparece **Volve iniciar a copia**, esa opción volve intentalo coa configuración gardada. Se o cartafol contén unha copia que Waitron non pode usar, escolle un cartafol sen usar en **Cambia a localización**.

Se a túa localización das copias de seguridade indica que outro servidor pode estar a gardar a copia, usa **Cambia a localización** só se sabes que este servidor atende o local. Se indica que outro servidor puido facerse cargo da copia, reiniciar este servidor non a reanudará. Escolle un cartafol novo só se sabes que este servidor atende o local. Se outro servidor substituíu este, apágao.
