# Servidores

Abre o enderezo do servidor para entrar no panel ou engádelle `/app/` para abrir o punto de venda. Actualiza os marcadores do punto de venda e volve engadir o acceso directo á pantalla de inicio desde o enderezo novo. O navegador que xa rexistraches conserva o seu acceso como dispositivo.

Nun móbil ou nunha tableta Android, a páxina pode indicar primeiro que non se atopa. Cando Chrome pregunte se pode acceder aos dispositivos da túa rede local, permítello. Unha VPN activa no dispositivo, como Google VPN, pode impedir que abra `waitron.local`. Desactiva a VPN nos dispositivos nos que usas o punto de venda.

## Cando abres o servidor de reserva {#spare}

Se ves **Este é o servidor de reserva do local**, abre o servidor principal para acceder ás pantallas e aos datos do restaurante. Usa **Abre o servidor principal** cando apareza na páxina. O servidor de reserva non fai vendas nin ofrece acceso ao panel.

Na páxina do servidor de reserva tamén podes ver se este pode contactar co principal. Se o principal deixou de responder, a páxina indica canto tempo leva sen responder e enlaza á [páxina de cambio](servers.md#emergency). Se indica que o servidor de reserva non pode contactar co principal, revisa o cable de rede de cada servidor. Ata que poida contactar con el, o de reserva non podería substituílo se o principal fallase.

## Engade un servidor de reserva {#adding-a-spare}

Mentres un servidor de reserva que xa se incorporou estea apagado, o servidor principal agarda en cada arranque ata que unha persoa co rol de Administrador [lle permita tomar o relevo](servers.md#carry-on) ou [a retire](servers.md#remove-a-spare).

Antes de comezar, comproba dúas cousas no servidor principal.

- Ten unha chave das copias de seguridade, que o servidor de reserva precisa. Se non a ten, abre **Máis** en **Copias de seguridade**, entra en **Chaves e comprobación** e escolle **Cambia a chave das copias de seguridade**.
- A copia en directo, en **Copias de seguridade**, está desactivada. O local copia os cambios nun só sitio á vez e o servidor de reserva ocupa ese sitio. Para engadilo igualmente, abre a páxina **Copia en directo** e escolle **Desactiva**. A localización das copias de seguridade deixará de recibir os cambios do local e, nesta versión, non poderá volver recibilos mentres o servidor de reserva siga incorporado.

Tamén precisas un dispositivo cunha sesión aberta no servidor principal cunha conta que poida abrir **Sistema → Servidores**.

O servidor novo precisa a mesma versión de Waitron que o servidor principal, ou unha máis recente.

Conecta o servidor novo á rede do local e acéndeo. Non precisa conexión a internet. Como `waitron.local` leva ao servidor principal, abre o URL co enderezo IP que ves na pantalla do servidor novo, por exemplo `http://192.168.1.20/setup/trust`. Podes aceptar o aviso do navegador sen instalar o certificado do servidor novo. Escolle **Incorpórate ou recupera** na primeira pantalla e despois **Engade un servidor de reserva**. Se escolles **Continúa coa configuración**, «Configura este servidor» avísache se atopa na rede outro servidor Waitron cun restaurante en marcha. Nese caso ofrece primeiro **Engade como reserva**, que abre a mesma páxina de incorporación.

Introduce o enderezo do servidor principal polo seu nome, `https://waitron.local`, e escolle **Incorpórate**. Non se acepta o seu enderezo IP, como `https://192.168.1.10`. O servidor novo amosa un código de seis cifras e un enlace a Servidores no servidor principal.

No servidor principal, abre **Sistema → Servidores** (o enlace abre esa páxina) e escolle **Comproba** xunto á solicitude. Se os dous servidores amosan o mesmo código, escolle **Incorpórate** no novo e **Engade como reserva** no principal, en calquera orde. Se os códigos non coinciden, escolle **Non**.

Se o servidor novo indica que a lista de servidores do principal está chea, abre **Sistema → Servidores** no principal e inicia sesión. Se xa hai un servidor retirado, escolle **Quita da lista** na súa fila. Se non, escolle **Retira do local** nun servidor que xa non uses e despois **Quita da lista**. Escolle **Comeza de novo** no servidor novo para obter outro código.

Deixa aberta a páxina de incorporación do servidor novo. O servidor recibe a primeira copia pola rede do local e reiníciase como reserva. A súa páxina pídeche que imprimas o seu [código QR](servers.md#switch-label) e o pegues no servidor.

Se o servidor novo indica **O servidor principal retirou este servidor**, abre **Sistema → Servidores** no principal e inicia sesión. Se na súa fila aínda pon **Retirado**, escolle **Quita da lista**. No servidor novo, escolle **Comeza de novo** e confirma. Cando se reinicie, abre a súa páxina de configuración para pedir outro código.

Se o servidor novo indica **Este servidor non se pode incorporar**, apágao. No principal, abre **Sistema → Servidores**, escolle **Retira do local** na fila do servidor novo e marca as dúas afirmacións. Despois escolle **Quita da lista**. [Instala Waitron](another-box.md#install) outra vez no servidor novo e segue esta sección desde o principio.

No servidor principal, abre **Sistema → Servidores** e busca as filas **Servidor principal** e **Servidor de reserva**. Na fila da reserva, comproba o atraso en segundos e a **Última copia recibida**. Mantén os dous servidores acendidos. Se a copia leva máis dun minuto de atraso ou segue aparecendo **O servidor non pode saber cando se fixo a copia**, comproba que o servidor de reserva estea conectado á rede do restaurante. Se ves **Reconstruíndo a copia**, deixa os dous servidores acendidos mentres se restaura a copia.

Ao cambiar, primeiro ponse ao día a copia deste servidor de reserva. Comproba a copia que ofrece a páxina de traspaso antes de cambiar. A campá e **Estado do servidor** avisan cando se atrasa o envío ou a aplicación dos cambios, ou cando non se pode contactar co servidor de reserva durante dous minutos.

Se o servidor de reserva ofrece **Restablece este servidor** despois dunha incorporación interrompida, abre esa opción e usa o enderezo que amosa para atopar a fila correspondente na páxina **Servidores** do principal. Segue as indicacións da páxina de restablecemento para usar **Retira do local** e **Quita da lista**.

## Imprime un código QR para cada servidor {#switch-label}

O servidor dun restaurante novo ofrece o seu código QR en **Configuración completada** e o servidor de reserva ofréceo na súa propia páxina. Escolle **Imprime o código QR** e pégao nese servidor. Para volver imprimilo, abre **Sistema → Servidores** no principal, abre o menú da fila do servidor, escolle **Imprime o código QR** e despois **Imprime**. Se falla o principal, escanea o código QR do servidor de reserva con calquera punto de venda ou móbil da rede do local para abrir a súa [páxina de cambio](servers.md#emergency).

## Retira un servidor de reserva {#remove-a-spare}

No servidor principal, abre **Sistema → Servidores**, abre o menú da fila do servidor de reserva e escolle **Retira do local**. Se a reserva xa rematou de incorporarse, apágaa primeiro e comproba que ninguén está a restaurar o local desde unha copia nin a pasalo a outro servidor. Despois marca as dúas afirmacións. Cando retiras a reserva, o servidor principal deixa de agardar por ela en cada arranque e podes gardar a localización das copias de seguridade ou engadir outra reserva. Para volver usar esa máquina, restablécea desde un terminal e engádea como nova reserva. Para borrar o servidor principal anterior que este substituíu, usa a fila do anterior ([máis información](servers.md#old-box-returns)).

Se a lista non se volve cargar despois de **Retira do local** ou **Quita da lista**, escolle **Téntao de novo** para ver a lista actual antes de facer outro cambio.

## Inicia en modo seguro {#safe-mode}

Se o servidor principal falla varias veces ao arrancar, abre o seu enderezo seguro. Se aparece
**Inicia en modo seguro**, escolle esa opción, introduce o correo e o contrasinal dun administrador ou a chave mestra e confirma.

Podes seguir tomando pedidos, envialos á cociña, imprimir e cobrar en efectivo. Para cobrar con
tarxeta, usa un datáfono independente. As reservas consérvanse, pero non se ven. Desactívanse
os pedidos en liña e os servizos de Waitron Cloud, incluídas as copias de seguridade e os correos.

Se o Panel indica **Desactivado en modo seguro**, deixa os axustes como están. Podes seguir enviando correos co teu propio servidor de correo.

Mentres as reservas estean desactivadas, non podes descontar o sinal dunha reserva da conta. Podes devolvelo despois en **Reservas**.
Se só gardas copias de seguridade en Waitron Cloud, as novas versións non se instalan automaticamente mentres Cloud estea desactivado.

O modo seguro segue activo aínda que reinicies o servidor. Cando poidas interromper o servizo, preme **Escolle que activar** no Panel. Se cho pide, inicia sesión como administrador. Activa unha ou varias opcións. Ao activar os pedidos en liña tamén se activa Waitron Cloud.

Preme **Activa e reinicia**. Ningún punto de venda pode vender mentres se reinicia Waitron. Se non arranca, Waitron volve tentalo cos axustes anteriores. O aviso indica que segue desactivado. O modo seguro remata cando non queda nada por activar.

## Restablece un servidor de Demostración ou Preparación {#reset-this-box}

Abre **Servidores** no enderezo do propio servidor e escolle **Restablece este servidor** no menú da fila **Este servidor**. Precisas o permiso **Xestiona servidores**. Se o servidor de reserva aínda forma parte do local, segue [Retira un servidor de reserva](servers.md#remove-a-spare).

Se o teu servidor independente non arranca e a páxina de recuperación ofrece **Restablece este servidor**, podes escollelo sen iniciar sesión.

Nun servidor en modo Preparación, descarga antes unha [exportación da configuración](backups.md#configuration-export) se queres reutilizala. O restablecemento borra os datos do local, as copias de seguridade locais e a conexión con Waitron Cloud. Garda a exportación nun lugar ao que poidas acceder despois do restablecemento.

Para abrir o restaurante de verdade coa configuración coa que practicaches, segue [Pasa a vendas reais](going-live.md).

Escribe a palabra que aparece, escolle **Restablece este servidor** e volve iniciar sesión se se che pide. O servidor conserva o certificado. Agarda a que se abra a configuración inicial e escolle como queres configuralo.

## Comeza aquí se fallou o servidor principal {#emergency}

Se non tes servidor de reserva e o servidor non arranca, abre o seu enderezo HTTPS noutro dispositivo. Se ves **Gardar unha copia de seguridade**, escolle esa opción e introduce a clave mestra. Deixa a páxina aberta e comproba o ficheiro en Descargas. Antes de restauralo coa clave mestra, apaga o servidor anterior e déixao apagado. O ficheiro non incluirá as vendas posteriores. Se a páxina avisa de que outro servidor non pode arrancar con esta copia, usa unha copia anterior.

Usa un servidor de reserva que rematase de incorporarse a este local. Apaga o servidor principal anterior e manteno apagado, porque dous servidores principais en marcha poderían cobrar e enviar facturas por separado. O cambio non se pode desfacer.

Se a pantalla do punto de venda se pon vermella, déixaa aberta. Cando o servidor principal volva responder, poderás continuar coa túa cesta. Se responde o servidor de reserva, escolle **Cambia ao servidor de reserva**. Inicia sesión no servidor de reserva cunha conta co permiso **Xestiona servidores** para facer o cambio. Cando o principal leva arredor de medio minuto sen responder, un punto de venda, un móbil ou o panel que recargue o enderezo habitual do local tamén chega a esta páxina. Se o principal tarda máis duns 20 segundos en reiniciar, por exemplo durante unha actualización, tamén pode levar aquí un dispositivo que recargue a páxina. Se non querías facer o cambio, agarda a que o principal volva estar dispoñible e recarga. Desde calquera outro dispositivo, abre o enderezo HTTPS do servidor de reserva con `/handover/emergency` ao final, por exemplo `https://spare.example/handover/emergency`, ou escanea o seu [código QR](servers.md#switch-label).

A páxina comproba primeiro se o servidor principal responde ao teu dispositivo. Se responde, aparece **O servidor principal responde**. Escolle **Volve a Punto de venda** (**Volve** se non chegaches desde un punto de venda) e continúa. Se aínda precisas trasladar o local, abre a sección **Aun así necesito pasar o local a este servidor** para ver o enlace a Servidores no principal e [facer o traspaso](servers.md#hand-over) desde alí. Se o principal está avariado, apágao e escolle **Comproba de novo**.

Se o principal non responde, a páxina explica que fai o cambio e, cando a reserva o sabe, canto tempo leva o principal sen responder. Comproba que o principal estea enchufado e co cable de rede conectado. Se volve funcionar, segue a usalo. Ata que escollas **Cambia a este servidor**, podes saír sen facer o cambio con **Volve a Punto de venda** (**Volve** se non chegaches desde un punto de venda).

Escolle **Comeza o cambio**. Introduce o correo electrónico dunha conta co rol de Administrador e escolle **Continúa**, ou escolle unha clave de acceso gardada que apareza no campo de correo. Se escribiches o correo, escolle **Usa a túa clave de acceso**, ou introduce o contrasinal e, se está configurado, o código actual do autenticador e escolle **Inicia sesión co contrasinal**. Escribe o contrasinal con coidado. Se é incorrecto, o servidor de reserva reiníciase e pon a copia ao día antes de deixarche volver intentalo.

**Preparando o local** aplica os cambios que a reserva xa recibiu do principal e despois comproba a copia. A reserva pode reiniciarse. Mantén a páxina aberta. Se tarda máis dun minuto ou non se pode facer, **Usa a copia que garda este servidor de reserva** ofrece a copia que xa ten, normalmente a do momento da incorporación, sen os cambios posteriores. Cando se comprobe a copia, le **Última venda ou pedido nesta copia** no fuso horario do local. Pode faltar todo o que sexa posterior. Despois escolle **Continúa**.

Se falla a preparación automática, podes usar unha copia de seguridade cifrada. En **Preparando o local**, escolle **Usa un ficheiro de copia de seguridade en seu lugar**. Conecta ao servidor de reserva a memoria USB ou a unidade que contén a copia, preme **Busca de novo**, escolle o ficheiro en **Ficheiro de copia de seguridade** e selecciona **Usa esta copia**. Se a chave do propio servidor de reserva non a abre, a páxina di «Esta copia necesita a chave mestra do …». Escribe esa chave ou escolle o seu paquete de recuperación e volve seleccionar **Usa esta copia**, ou escolle **Escolle outro ficheiro**. Mantén a páxina aberta mentres a reserva reinicia. Revisa **Copia de seguridade seleccionada** e a súa última venda ou pedido antes de escoller **Continúa**. Escolle unha copia feita despois de que esta reserva se incorporase ao seu servidor principal actual.

Se a páxina indica «O disco deste servidor está cheo», ou que o servidor non pode copiar ou abrir a copia dentro dos límites de tamaño e espazo libre, libera espazo no disco da reserva antes de volver escollela.

En **Listo para cambiar**, marca as tres afirmacións e indica por que fas o cambio. Escolle **Cambia a este servidor**. **Cambiando a este servidor** comproba a hora deste servidor e inicia o local automaticamente. Mantén a páxina aberta mentres se reinicia. Só se o servidor non pode comprobar a súa hora por internet aparece **Comproba a hora** coa hora do servidor e a deste dispositivo. Se as dúas son correctas, escolle **Confirma a hora**. Se só é correcta a do dispositivo, escolle **O teu dispositivo ten a hora correcta**. Noutro caso, corrixe a hora deste dispositivo e escolle **Volve comprobar**. Introduces o contrasinal e o código unha vez. Se o código caduca, introduce o código actual cando se che pida e volve intentar ese paso. Se usas unha clave de acceso, a páxina pídecha cando escolles un paso que a precisa, normalmente unha vez, e vólvecha pedir se agarda 15 minutos a que escollas un paso. Se indica que hai que volver comprobar a túa clave de acceso, volve escoller o paso (despois de **Cambia a este servidor**, escolle **Téntao de novo** ou usa o contrasinal). Consérvanse o motivo e as afirmacións que marcaches.

Se a copia cambia antes de facer o cambio, a páxina volve a **Preparando o local**. Comproba a última venda ou pedido, escolle **Continúa** e volve marcar as tres afirmacións. Se a copia non supera a comprobación ao escolleres **Cambia a este servidor**, tamén volves a esa páxina. Escolle **Téntao de novo** ou **Usa un ficheiro de copia de seguridade en seu lugar**.

Unha vez que escolles **Cambia a este servidor**, podes atopar o cambio recargando a páxina ou abrindo o enderezo noutro dispositivo. Inicia sesión e escolle **Téntao de novo**. Se hai un traspaso controlado sen rematar, ofrece a súa propia páxina de progreso. Se a copia non se pode verificar co cambio gardado, para e conserva intactos os datos dos dous servidores.

Cando o local arranca, **Este servidor leva agora o local** avísache de que non restablezas o servidor principal anterior, pois pode ter datos que este non ten. Cando volvas acendelo, enviará por si mesmo os rexistros de facturación e as horas traballadas e deixará de atender o local. Despois escolle [**Borra e retira**](servers.md#old-box-returns) na súa fila da páxina Servidores do panel deste servidor. No punto de venda, se unha conta estaba aberta na copia, aparece [**Pagou esta mesa?**](table-service.md#copied-bill) antes de que o persoal poida cobrala.

Se o teu local ten aloxamento de emerxencia dispoñible, a pantalla vermella tamén ofrece **Inicia o local na nube**, mesmo sen servidor de reserva. A opción aparece na pantalla de inicio de sesión e pode vela todo o persoal. [Comproba o que precisas](servers.md#cloud-emergency) antes de abrila.

## Conserva os datos do servidor que fallou {#old-box-returns}

Usa o novo servidor principal cando arranque. Conserva o que fallou e os seus datos para a devolución. Ao novo principal poden volver os rexistros de facturación, cos datos de pagamento rexistrados, e as horas traballadas. A devolución non reproduce pedidos, cambios de existencias, impresións nin aperturas do caixón. Agarda a que xa non precises os datos do servidor anterior antes de borralo.

Acende o servidor anterior e manteno conectado. Devolve automaticamente os rexistros de facturación e as horas traballadas. Tamén envía rexistros de facturación de servidores principais anteriores que o novo principal aínda non ten. Ata que cheguen os seus propios rexistros, na súa fila en **Sistema → Servidores** no novo principal aparece **Agardando a que o servidor principal anterior devolva os rexistros de facturación e as horas traballadas**. Mentres tanto non se pode volver traspasar o local nin retirar ese servidor. A propia páxina do servidor anterior pode seguir indicando que está a enviar datos despois de que a fila deixe de indicar que agarda. Déixao acendido.

As vendas e os pagamentos que devolve contan en **Vendas e cobramentos** o día en que chegan, porque os totais dun día xa non cambian unha vez escrito o seu informe. Se o servidor anterior vendeu 123,45 € o día 23 e os devolve o 24, o informe do 24 inclúe eses 123,45 € e indícao debaixo do diñeiro recibido e debaixo de **Total bruto**. O efectivo que amosa o 24 inclúe entón diñeiro que entrou nun caixón, ou foi ao banco, o 23, así que non esperes atopalo no caixón o 24. Cada factura conserva a súa data, e a declaración do IVE cóntaa no período en que se emitiu.

Se se engadiu unha persoa no servidor anterior despois da copia, a súa conta volve desactivada, coas súas horas pero sen enderezo de correo. Engade o seu nome, apelidos e correo electrónico con **Edita…** e [volve activar a súa conta](staff.md#account-access). Se xa engadiches esa persoa outra vez, deixa desactivada a conta devolta. Waitron impide activala mentres outra conta teña o mesmo nome. A exportación das horas traballadas enumera as horas das dúas contas baixo ese nome.

Se alguén fichou a entrada ou a saída nos dous servidores arredor do cambio, comproba as súas horas dese día e corríxeas ([como facelo](staff.md#hours)).

Se o servidor anterior non vai volver cos seus datos, escolle **Non volverá** no menú da súa fila.

Mentres se agarda polos seus rexistros de facturación e polas horas traballadas, ou despois de **Non volverá**, o menú da súa fila tamén ofrece **Borra e retira**. A xanela avisa de que o servidor anterior aínda non devolveu todos os rexistros de facturación e as horas traballadas. Antes de borrarse, tenta envialos unha vez máis. Despois, deixa as bases de datos apartadas no propio servidor, sen borralas, e deixa de usalas. Antes de confirmar, marca que descargaches os seus datos ou que aceptas o que indica o aviso. O botón **Descarga os datos do servidor principal anterior**, que aparece máis abaixo, tamén funciona aquí.

Cando os rexistros de facturación e as horas traballadas xa volveron, **Borra e retira** pódese escoller sen marcar ningunha caixa. A xanela indica que o servidor anterior pode ter datos que este non ten e dá o seu enderezo se figura na fila. Ábreo e [descarga eses datos](servers.md#handed-over) antes de confirmar, porque deixarán de estar dispoñibles para descargar en canto comece o borrado. Tamén podes escoller **Descarga os datos do servidor principal anterior** debaixo desa liña para que este servidor os recolla do anterior. Se non pode contactar co anterior, usa a páxina do propio servidor anterior. Unha liña de **ATENCIÓN:** indica que os rexistros recuperados só existen neste servidor ata que se faga unha copia. Ao confirmar, a fila indica **Solicitouse o borrado**. O servidor principal anterior bórrase e sae da lista a próxima vez que estea acendido e poida contactar con este. Despois reiníciase na primeira páxina da configuración. Desde alí podes [engadilo de novo como reserva](servers.md#adding-a-spare), comparando o código que amosa co deste servidor. Se xa o borraches á man, escolle **Retira do local**. Se substitúes este servidor principal antes de que o anterior se borre, o anterior non recibirá a orde de borrado. Escolle **Retira do local** no novo servidor principal e borra o anterior desde un terminal.

**Retira do local** e **Quita da lista** non cancelan un borrado xa solicitado. Unha vez retirado o servidor anterior, o servidor principal xa non acepta os seus rexistros, nin sequera no último intento antes do borrado. Se o servidor retirado non recibiu a confirmación da entrega dos rexistros e o borrado a esixía, restabléceo desde un terminal. Se aínda figura como retirado, escolle **Quita da lista**.

Se non solicitaches o borrado, podes retirar o servidor principal anterior sen borrar os datos. Escolle **Retira do local** no menú da súa fila.

Solicitases ou non o borrado, se o servidor anterior aínda non devolveu os rexistros de facturación e as horas traballadas, marca que xa o borraches ou que non volverás acendelo. Se chega a volver, bórralle os datos desde un terminal e nunca escollas **Toma o relevo como servidor principal** nel.

## Traspasa o local a un servidor de reserva {#hand-over}

Usa este procedemento só cun servidor de reserva que rematase de incorporarse ao local.

No servidor principal, abre **Sistema → Servidores**. Abre o menú da fila da reserva e escolle **Traspasa o local**. Le a explicación. Escolle **Detén** para manter o local neste servidor ou **Traspasa o local** para deter aquí as vendas e trasladar a copia final. Se se che pide, [confirma a túa identidade](staff.md#account-access). Pódese reutilizar unha confirmación recente. Se confirmaches cun código de recuperación, confirma agora co código actual do autenticador. Para iniciar sesión na reserva, precisas unha conta con contrasinal e ter á man ese contrasinal e o código actual do autenticador, se está configurado. Ese paso non admite claves de acceso.

Se ao traspasar o local a reserva indica que non hai bastante espazo no disco, escolle **Detén**, libera espazo na reserva e volve facer o traspaso. O principal segue vendendo. Se falta unha chave de cifrado ou se é distinta, escolle **Detén** e volve incorporar a reserva antes do traspaso.

Antes de que paren as vendas, este servidor comproba os datos do seu local. Se a comprobación rexeita o traspaso, escolle **Detén** e segue vendendo aquí. Conserva este servidor e os seus datos. Podes volver intentar o traspaso máis tarde. Se segue a rexeitalo, mantén o local neste servidor. Para un cambio urxente, segue o [procedemento de emerxencia](servers.md#emergency) cunha copia de seguridade que funcione.

Mantén conectados os dous servidores. A páxina de traspaso ábrese na reserva e amosa o progreso. Cando a copia estea lista, introduce os datos da mesma conta de Administrador e escolle **Continúa á comprobación do reloxo**. Marca **Estes datos son correctos.** e escolle **Continúa**. Agarda mentres a páxina compara os reloxos. Se a reserva non pode comprobar a súa hora por internet, a páxina amosa primeiro a hora da reserva e a deste dispositivo, ambas no fuso horario do local. Comproba que as dúas son correctas e escolle **Confirma a hora**. Se os reloxos non coinciden, a páxina pregunta cal é a hora correcta. **Este dispositivo** pon a reserva en hora co dispositivo que estás a usar e a páxina continúa. Se escolles **O servidor** ou **Ningunha das dúas horas é correcta**, corrixe a hora deste dispositivo e volve conectar. Escolle **Continúa** para iniciar o local na reserva. Un código do autenticador dura menos dun minuto. Se caduca antes de que a páxina o use, pídeche que comprobes o contrasinal e o código. Introduce un código novo e escolle **Téntao de novo** para continuar. Antes de premer **Continúa** na comprobación do reloxo, **Edita estes datos** volve ao inicio de sesión. Se a páxina indica que este servidor está a reiniciarse, déixaa aberta ata que apareza **Continúa neste servidor**. Os pagamentos xa rexistrados quedan na copia trasladada.

Se se perde unha resposta na páxina Servidores, mantén aberta a xanela e escolle **Comproba o progreso**. Podes recargar a páxina de traspaso na reserva para ver o progreso. Non comeces outro traspaso. Se aparece unha mensaxe de espera, indica o que ocorreu no último intento. Mantén os dous servidores conectados mentres volven intentalo. Se segue a fallar a comprobación da copia, consulta [como cambiar a un servidor de reserva](servers.md#emergency).

## Despois do traspaso {#after-hand-over}

Usa o enderezo do servidor novo. Se a páxina do servidor anterior ofrece **Progreso**, ábreo para continuar o traspaso na reserva. Conserva o servidor anterior e os datos, co servidor acendido e conectado. Devolve automaticamente os seus rexistros de facturación e as horas traballadas ao novo servidor. Ata que cheguen, non podes volver traspasar o local ([máis información](servers.md#old-box-returns)).

No punto de venda, mantén aberta a pantalla. Pasará ao servidor principal cando este comece a vender.

## Cando un servidor xa non leva o local {#handed-over}

Se, ao abrir o enderezo dun servidor, o seu punto de venda ou o seu panel, ves unha páxina titulada **Este servidor xa non leva o local**, ese servidor deixou de atender o local. Non fai vendas nin envía nada á Axencia Tributaria. Usa **Abre o panel no novo servidor principal.** cando apareza na páxina, para ir ao servidor que leva o local.

Cando fai falta que interveñas, a páxina tamén indica que facer. Mentres un [traspaso](servers.md#hand-over) estea sen rematar, tamén pode ofrecer **Progreso**. Úsao para rematar o traspaso na reserva.

Mantén este servidor acendido mentres lle devolve ao principal os rexistros de facturación e as horas traballadas. O servidor principal segue enviando os rexistros á Axencia Tributaria.

Antes de que o principal borre este servidor, descarga os seus datos en **Descarga os datos deste servidor**. Introduce o correo electrónico e o contrasinal dunha conta de Administrador ou dunha conta co permiso **Xestiona servidores**, tal como eran a última vez que este servidor levou o local, e o código do autenticador se a conta o usa. Escolle **Descarga**. Tamén podes escoller **Inicia sesión cunha clave de acceso** e usar unha clave de acceso que a conta tivese daquela. O ficheiro descárgase de inmediato. Aquí non funciona o inicio de sesión con Google. A pestana **Facturas** do ficheiro enumera os rexistros de facturación. A primeira liña indica se só inclúe os que o principal non tiña ou todos os que ten este servidor. Despois dun [cambio de emerxencia](servers.md#emergency), o ficheiro tamén ten as pestanas **Pedidos**, **Pagamentos e caixa**, **Horas traballadas** e **Actividade**. A primeira liña de cada pestana indica que datos inclúe, normalmente desde pouco antes da última venda ou pedido da copia da que arrancou o novo principal.

Cando alguén escolle **Borra e retira** no principal, este servidor bórrase. A páxina indícao e pouco despois o servidor reiníciase na primeira páxina da configuración, listo para [volver incorporarse como reserva](servers.md#adding-a-spare). O borrado retira os datos do local que garda este servidor, incluídas as liñas de venda e as copias de seguridade locais, que non se devolven. Conserva os datos do servidor anterior se os precisas. Se se escolleu **Borra e retira** antes de que volvesen todos os rexistros de facturación e as horas traballadas, ou se ao principal lle faltan rexistros ou horas que este servidor ten, este garda as súas bases de datos á parte sen borralas.

Se a devolución se detén porque un rexistro de facturación entra en conflito cun do principal, segue usando o principal e conserva os datos do anterior se aínda os precisas. A devolución queda sen confirmar. Cando descargues os datos deste servidor, aínda podes escoller **Borra e retira** no principal. Este servidor deixará as súas bases de datos á parte, incluídos os rexistros que non puido devolver.

Se a páxina indica que o principal non puido gardar parte das horas traballadas deste servidor, os rexistros de facturación xa volveron. Descarga os datos deste servidor antes de que alguén escolla **Borra e retira** no principal. Despois dun cambio de emerxencia, a pestana **Horas traballadas** do ficheiro enumera as horas deste servidor, desde a hora da primeira liña se indica unha. Reiniciar este servidor non resolve o problema. O borrado deixa á parte as bases de datos deste servidor, polo que as horas anteriores tamén quedan gardadas nelas.

Tras un traspaso de emerxencia, se os servidores discrepan sobre un pagamento da mesma factura e a devolución de datos pode rematar, o servidor novo conserva as súas cifras. En **Intervalos do traspaso**, abre **Diferenzas de pagamento** para comparar os rexistros ou descargar a folla de cálculo. Se o servidor anterior aínda estaba a devolver parte dese pagamento, os importes aparecen en **Avisos**. Se ambos os servidores pediron abrir o caixón pola mesma devolución en efectivo, verás os dous apuntamentos, pero a devolución conta unha soa vez.

O aviso **Diñeiro que non consta neste servidor** enumera o que o servidor anterior cobrou ou devolveu. Se se emitiu un tícket, revisa o tícket e as devolucións. Conta só o que o cliente pagou da conta, sen incluír as propinas. Non volvas rexistrar nin cobrar ese importe, aínda que este servidor o siga amosando como pendente de pagamento. Se un pagamento non ten tícket e o seu pedido está aberto neste servidor, rexístrao en **Cobra** con **Efectivo** ou **Outro datáfono**, sen volver cobrarlle ao cliente. Indica a propina como propina. Se o servidor anterior tamén devolveu parte dese pagamento, rexistra só o que queda. As devolucións que a lista dá por feitas xa están completas. Non escollas **Devolve** para elas, porque o cliente recibiría o diñeiro dúas veces. Se este servidor xa tiña o pagamento, a súa conta segue contando como pagado o diñeiro devolto. A comprobación de pagamentos da noite seguinte corríxeo se o pagamento non ten tícket e a devolución se fixo a través de SumUp. Se podes abrir **Pedidos** e un pedido non ten botón, non está neste servidor.

Se a lista di **Non se sabe se se completou**, busca ese cobramento ou esa devolución na conta do teu provedor de tarxetas, pola hora e o importe. Se se cobrou, trátao como os demais da lista. Se non, o cliente non pagou ese importe. Se a devolución se fixo, non a repitas. Se non, o cliente non recibiu ese diñeiro.

Tras confirmar o borrado, a comparación conserva só os datos do informe, sen referencias do provedor nin os datos orixinais asinados polo servidor anterior. Se o servidor principal non pode confirmar a devolución de datos, o envío automático detense. Podes descargar os datos no servidor detido.

Se a páxina avisa dunha diferenza de hora, comproba os reloxos dos dous servidores e mantén ambos acendidos mentres se volve intentar a devolución. Non borres o servidor anterior.

A páxina usa o idioma que prefira o navegador entre inglés, castelán, catalán e valenciano. Se non prefire ningún deles, úsase o inglés.

## Comproba os intervalos do traspaso {#reconciliation}

Despois dun cambio de emerxencia, abre **Intervalos do traspaso** en **Sistema** para comprobar o período do que podería faltar actividade. Precisas permiso para ver informes. A lista amosa o servidor principal anterior e o novo, a hora da última venda ou pedido da copia, as horas da declaración e da activación e o motivo indicado ao facerse cargo do local. Todas as horas usan o fuso horario do local. **Descoñecida** significa que a copia non contiña ningunha venda nin pedido con data. Pode faltar diñeiro igualmente.

**Vendas e cobramentos**, o arqueo, os informes por categorías e o IVE amosan un aviso de traspaso cun enlace a esta lista. Comproba as datas do traspaso antes de decidir se as cifras cobren o período que precisas. Usa **Actualiza o estado do traspaso** para volver comprobalo. O aviso permanece despois de recibir un inventario.

Usa **Actualiza os intervalos** para comprobar a recepción do inventario. **Recepción do inventario confirmada** significa que o novo servidor contabilizou todos os lotes dun inventario anunciado polo anterior. Isto deixa pendentes a comprobación da actividade e dos importes que poidan faltar, así como a reconstrución dos arqueos. Para confirmar a recepción, fai falta unha devolución completa. Se o servidor anterior xa deixou de enviar, reiníciao mentres siga restrinxido para que volva enviar os datos. Se a súa páxina indica que o principal non puido gardar parte das horas traballadas, reiniciar non resolve o problema. Descarga os seus datos ([como facelo](servers.md#handed-over)).

Debaixo dos intervalos, **Facturas devoltas** amosa cada factura recibida por primeira vez co servidor de orixe, a instalación que a emitiu, a data de emisión orixinal e os importes rexistrados. Na fila de cada factura aparece o tipo en palabras xunto ao código orixinal. As correccións e as facturas anuladas aparecen por separado. **Sen rexistrar** indica que ese importe non figura no rexistro. Usa o buscador para atopar facturas devoltas, ordénaas por **Primeira recepción** e usa os botóns de páxina para seguir lendo. **Actualiza as facturas** volve á primeira páxina.

O seguimento comeza con esta función. Non se engaden as facturas que xa estaban nunha copia. Aínda que a lista estea baleira, pode haber devolucións anteriores. Para atopar unha conta facturada nos dous servidores, usa **Contas anteriores a un traspaso ou a unha restauración**, máis abaixo.

**Contas anteriores a un traspaso ou a unha restauración** amosa cada conta que estaba aberta ou impresa na copia da que arrancou este servidor e como rematou. **Sen resposta aínda** significa que o punto de venda aínda pregunta [**Pagou esta mesa?**](table-service.md#copied-bill) para esa conta. Respóndea na súa mesa ou no Mostrador. **Dúas facturas** significa que se cobrou a conta no servidor anterior e que este tamén emitiu unha factura por ela. Se a clientela pagou nos dous servidores, devolve o pagamento rexistrado neste servidor ([como facelo](table-service.md#give-money-back)). Se podes exportar informes, **Descarga a folla de cálculo** garda a mesma lista para a túa asesoría.

Responde polos [pedidos en liña para recoller](table-service.md#copied-collection) en **Contas**.

O aviso dos informes tamén indica se hai facturas devoltas rexistradas, independentemente das datas que selecciones. Segue o enlace **Comproba os intervalos do traspaso** do aviso. **Facturas devoltas** está debaixo dos intervalos. Comproba as datas de emisión orixinais das facturas. Usa as cifras que amosa cada informe sen engadir os importes da lista aos totais.

## Este servidor non pode conectar co servidor de reserva {#waiting}

Se ao arrancar o servidor principal non pode conectar co servidor de reserva, agarda porque o outro pode ter tomado o relevo. Mentres agarda, non acepta vendas nin envía rexistros á Axencia Tributaria.

Se **O outro servidor respondeu** mostra un enderezo e unha descarga sen o formulario para tomar o relevo, este servidor non pode confirmar cal é o principal. Podes gardar os seus datos, pero non pode tomar o relevo mentres o outro responda.

Se ves **Outro servidor principal segue activo**, compara a hora da última venda deste servidor coas vendas das túas caixas. Para usar este servidor, apaga o outro ou desconéctao da rede. Cando o outro deixe de responder, se este servidor xa o substituíra, comezará a aceptar vendas automaticamente. En caso contrario, aparecerá o formulario para tomar o relevo.

## Comprobando o servidor principal {#waiting-for-bucket}

Tras un corte de luz ou un fallo, o servidor principal pode mostrar **Comprobando o servidor principal** ata un minuto. Consulta a localización das copias de seguridade e, se é un restaurante real conectado, tamén Waitron Cloud para saber se outro servidor o substituíu. Se algunha resposta o confirma, o servidor segue parado e indícao. Se falta algunha resposta válida, arranca pasado o minuto e avisa os responsables por correo. Se xa trasladaches o servizo, usa o servidor novo e deixa apagado o anterior.

## Toma o relevo como servidor principal {#carry-on}

Se sabes que o outro servidor está apagado, este servidor pode tomar o relevo. Abre o servidor no seu enderezo `https://`, inicia sesión cunha conta de Administrador en **Toma o relevo como servidor principal** e marca as dúas afirmacións. Este servidor segue consultando o outro. Se comproba que o outro tomou o relevo, deixa de aceptar vendas. Se o outro é unha reserva que xa non precisas, [retíraa](servers.md#remove-a-spare) cando este servidor xa estea en marcha para que non volva agardar por ela en cada arranque.

Antes de borrar o servidor que non vaias usar, descarga os seus datos para conservar unha copia das vendas. Déixao apagado ata que o borres.

Se o outro servidor responde, este segue parado. Se o servidor de reserva falla tras un [cambio de emerxencia](servers.md#emergency), apágao e volve abrir a páxina do servidor anterior. Cando apareza o formulario, podes volver tentar tomar o relevo. Un traspaso planificado xa rematado é definitivo.

Debaixo do formulario, a páxina tamén ofrece **Descarga os datos deste servidor**, a mesma descarga que ofrece [un servidor que xa non leva o local](servers.md#handed-over).

Se a copia confirma que outro servidor tomou o relevo, este servidor non pode tomalo. Se o outro servidor funciona, preme **Abre o outro servidor**. Se fallou e está apagado, escolle **Recupera unha copia de seguridade** se aparece. Volve iniciar sesión e ten á man a chave mestra. Se a confirmación chega despois de que este servidor tome o relevo, este servidor deixa de vender. Usa o novo principal. Os servidores anteriores poden compartir enderezo. Comproba cal abriste.

Mantén este servidor acendido e conserva os seus datos mentres devolve os rexistros. Podes restablecelo desde un terminal, pero iso borra os datos do local que garda, mesmo se a devolución se detivo ou quedou a medias.

Cando un servidor pase a ser o principal, abre a páxina **Copia programada** en **Copias de seguridade** e comproba que cada cartafol de copias estea nese servidor.

## Conecta con Waitron Cloud durante a configuración {#setup-cloud-sign-in}

Abre a configuración no enderezo propio do servidor, normalmente `https://waitron.local`, non no seu enderezo IP. Escolle **Prepara o teu restaurante** e introduce os datos de Administrador. Se aparece **Inicia sesión en Waitron Cloud**, escolle esa opción e inicia sesión ou crea unha conta. A configuración reanúdase no formulario do local na mesma pestana. O servidor conecta o local con Cloud despois de que o gardes e se reinicie. A última páxina da configuración di se o servidor se conectou; tamén podes comprobalo en **Sistema → Servizos na nube**.

O formulario do local mostra a conta de Waitron Cloud coa que iniciaches sesión. Se non é a correcta, escolle **Usa outra conta** e volve iniciar sesión. A configuración conserva os datos de Administrador.

Ata que gardes o local, podes comezar de novo o inicio de sesión se caduca ou se cambias de dispositivo. Noutro dispositivo, abre a configuración no mesmo enderezo e introduce de novo os datos de Administrador. Ao comezar de novo, o inicio de sesión anterior deixa de funcionar.

Se na túa conta de probas de Cloud hai un só negocio español sen NIF nin locais, escribe o nome en **Nome do local** ou a rúa e o número en **Enderezo (liña 1)**. Escolle unha suxestión, comproba o enderezo e completa os campos que falten. Se o domicilio fiscal é distinto, desactiva **Usa o enderezo do local** e escribe tamén no seu campo **Enderezo (liña 1)**. Waitron pode enviar a Google Maps o que escribas neses campos de busca para obter suxestións. Tamén podes escribir os enderezos á man.

Coa sesión iniciada, podes deixar en branco o servidor de correo no paso do correo e [Cloud envía os teus correos](email.md#set-up). Se non, indica o teu servidor de correo. Se non podes rematar de iniciar sesión, escolle **Omite** e conéctate máis tarde desde **Servizos na nube**. Se omites este paso ou importas unha configuración, escribe os enderezos á man e indica o teu servidor de correo.

Se a túa sesión en Cloud caduca ou a pechas antes de que se rexistre o local, remata de gardar o local. Despois abre **Sistema → Servizos na nube**, escolle **Inicia sesión en Waitron Cloud** e usa a mesma conta de Cloud para rematar de rexistralo.

## Activa ou desactiva o acceso remoto do persoal {#remote-access}

Para abrir o panel desde fóra, inicia sesión como administrador no servidor principal. En **Sistema → Servizos na nube**, activa **Acceso remoto** e despois **Panel fóra do restaurante**. Comproba se o servidor pode enviar códigos de acceso por correo e escolle **Activa**. Abre o enderezo que aparece baixo o interruptor para iniciar sesión.

Se desactivas **Panel fóra do restaurante**, péchanse as sesións externas e a carta en liña segue dispoñible. Se desactivas **Acceso remoto**, desactívanse ambos. Cando volvas activar o acceso remoto, activa o panel por separado.

Nun servidor en modo Preparación, abre **Sistema → Servizos na nube** e escolle **Inicia sesión en Waitron Cloud**. Inicia sesión coa conta de Cloud que xa tes. A mesma pestana volve ao servidor para conectar o teu local. Déixaa aberta. Se se interrompe a conexión, volve escoller **Inicia sesión en Waitron Cloud** na mesma pestana. Se a pechaches e Waitron indica que a solicitude anterior segue activa, agarda a que caduque antes de volver intentalo.

Se Waitron che pide que comprobes os datos da conexión, abre **Axustes do local**. Revisa o nome e o enderezo gardados en **Local** e os datos fiscais en **Negocio**. Despois volve intentalo.

Inicia a proba gratuíta do local en **Facturación** para usar o acceso remoto. **Servizos na nube** avisa cando o acceso remoto precisa a proba. Despois de iniciala, escolle **Actualiza o estado** para volver comprobar a conexión.

Se se che pide ao activar o acceso remoto, [confirma a túa identidade](staff.md#account-access). Podes desactivalo sen volver confirmar a identidade.

Se **Servizos na nube** di que unha carta importada está sen publicar, escolle **Revisa e publica**, despois **Publica agora**, e volve conectar. Se hai unha versión programada, cancélaa antes en **Versións programadas**. Despois do paso a vendas reais, o enderezo impreso da carta abre a versión que publicaches. Se as ligazóns e os códigos QR impresos dunha carta importada van deixar de funcionar porque a eliminaches ou cambiaches o seu enderezo, **Servizos na nube** avísate antes de conectar, e nomea a carta despois do paso. Para volver usar o seu enderezo impreso, escríbeo en **Carta para a clientela** dunha carta publicada, activa **En liña** e garda. Se se perde a resposta ao paso, escolle **Comproba a conexión**.

Despois de restaurar unha copia, [conecta o servidor con Cloud](backup-recovery.md#after-recovery), aínda que a copia se fixese co local conectado.

Se alguén detén o acceso a Cloud no servidor ou elimina o local en Waitron Cloud, **Servizos na nube** indica que o acceso rematou. Se indica **Este restaurante xa vende noutro servidor**, [apaga o servidor de preparación](going-live.md#switch-off). Se outro servidor substituíu este, a páxina indícao, e **Volve conectar** pregunta antes, porque o outro servidor perderá o seu acceso a Cloud cando este servidor quede conectado. Cando aparece **Volve conectar** no principal, esa opción pide a Waitron Cloud o mesmo local. Escolle **Abre Cloud** e pídelle á persoa propietaria en Cloud que aprobe alí a solicitude. De volta no servidor, escolle **Comproba a conexión** e despois **Conecta este local**. Se a páxina indica entón que o local pertence a un negocio distinto do escollido, a persoa propietaria en Cloud pode volver abrir a mesma solicitude e escoller o negocio correcto. En cambio, **Volve conectar** engade o local a Waitron Cloud como un local novo, e os códigos QR xa impresos non abrirán a súa carta. Se o código caducou, escolle antes **Comeza de novo**. Se o acceso remoto está desactivado, activa **Acceso remoto**. Nun servidor en modo Demostración ou Preparación, **Volve conectar** engade o local a Waitron Cloud como un local novo. Se despois aparece **Inicia sesión en Waitron Cloud**, escolle esa opción para rematar.

Se **Servizos na nube** indica **Caducou a demostración de Cloud**, podes seguir usando a demostración no servidor.

Se Cloud indica que outro servidor tomou o relevo e este non puido confirmalo, comproba cal está a prestar servizo antes de volver conectar.

Mantén **Acceso remoto** activado se a clientela usa a carta en liña. Se o desactivas,
xa non se poderán facer pedidos a través da carta e os códigos QR impresos deixarán de abrila.
Se abriches o panel desde fóra, tamén se pechará aquí. Ten á man o enderezo local do servidor.

No servidor principal, abre **Sistema → Servizos na nube**, desactiva **Acceso remoto**
e confirma con **Desactiva**. Escolle **Cancela** para mantelo activado.
Os demais servizos de Cloud seguen conectados.

O interruptor **Acceso remoto** mostra a opción que gardaches. Se falla un cambio, comproba a opción gardada e escolle **Actualiza o estado** para volver tentar a conexión. **Máis → Detén o acceso a Cloud** é a opción que detén todos os servizos de Cloud.

Se durante cinco minutos o servidor detecta que é posible que a clientela non poida abrir a túa carta en liña, a campá avísate e **Vai a Servizos na nube** abre esta páxina.

## Envía informes automáticos de erros {#error-reports}

O envío automático de informes de erros está activado de maneira predeterminada, agás na demo. Podes desactivalo en **Revisa e configura** durante a configuración ou en **Sistema → Servizos na nube**. Ao conectar por primeira vez con Cloud, o servidor tamén pode enviar erros anteriores. Se desactivas o envío antes de conectar, non envía ningún. Ao restaurar unha copia de seguridade, volve a opción gardada nesa copia. En **Servizos na nube**, abre **Máis** se o servidor está conectado. Escolle **Que se envía** a carón de **Informes automáticos de erros**
para ver que comparte o servidor e, se está dispoñible, un exemplo de informe.
A lista `logs` do exemplo sempre está baleira, porque os informes automáticos de erros non levan liñas de rexistro.

Cando se conecta a Waitron Cloud, o servidor envía os códigos de erro, as súas orixes, a versión de Waitron, as datas e horas e o número de incidencias baixo o rexistro deste servidor en Cloud. Se se repite a mesma incidencia aberta, conta unha soa vez. O servidor garda os informes mentres non poida contactar con Cloud. Escolle **Desactiva** para descartar os que aínda estean pendentes de envío.

O servidor tamén informa cando Waitron non se inicia. Este informe contén os mesmos datos e, se o erro é descoñecido, pode incluír o nome da función de Waitron onde se detivo. Desactívase coa mesma opción.

## Aproba a recuperación da conta propietaria de Cloud {#cloud-owner-recovery}

Se estás a recuperar unha conta propietaria de Cloud, verifica primeiro o teu correo na páxina de recuperación de Cloud. No local, abre **Sistema → Servizos na nube** no servidor principal vinculado e escolle **Máis → Recupera a conta da persoa propietaria en Cloud**. Debe haber unha sesión aberta cunha conta de Administrador do servidor. Usa **Inicia sesión como administrador** se se che pide.

Comproba o correo e a conta. **Aproba a recuperación** permíteche rematar na mesma páxina de recuperación de Cloud e volver configurar o inicio de sesión. **Rexeita a recuperación** remata esa solicitude definitivamente. **Cancela** non envía ningunha decisión. Cando se rexistre a aprobación, volve á mesma páxina de recuperación de Cloud para rematar.

## Comproba o arranque de emerxencia en Cloud {#cloud-emergency}

Abre **Sistema → Servizos na nube** no servidor principal e escolle **Arranque de emerxencia en Cloud**. A xanela indica se Cloud informa de que o arranque de emerxencia está dispoñible. Tamén amosa o **Enderezo de Cloud** do local e cando se comprobaron os datos por última vez. Se Cloud non ofrece o arranque de emerxencia, a fila non aparece.

Se o arranque está desactivado, o plan Conectado non está activo ou falta un método de pagamento, escolle **Máis → Abre a conta de Cloud** para corrixilo. **Cloud aínda non pode arrancar este local.** indica que o aloxamento non está dispoñible para este local. Os datos anteriores indícanse como tales. O prezo diario é aproximado e non inclúe o IVE.

Co permiso para xestionar servidores, a xanela tamén amosa as persoas autorizadas e as que aínda precisan configurar a verificación en dous pasos no seu perfil. A xanela non inicia o local.

Se o servidor principal deixa de responder, mantén o punto de venda aberto. Cando a pantalla vermella ofreza **Inicia o local na nube**, escolle esa opción para ver un código QR do enderezo de Cloud. Escanéao co móbil ou escolle **Abre aquí** para saír do punto de venda e abrilo neste navegador. **Pecha** volve ao punto de venda.

Ten á man a chave mestra (no paquete de recuperación), o contrasinal de Waitron e un código do autenticador ou de recuperación. Alí non funcionan as claves de acceso. A opción permanece oculta ata que Cloud habilite o aloxamento de emerxencia para o teu local.

Cando o arranque de emerxencia en Cloud está dispoñible, a primeira páxina do paquete de recuperación tamén leva un código QR do enderezo de Cloud, co enderezo impreso debaixo. Garda o paquete baixo chave fóra do servidor. Se **Copias de seguridade** indica que un paquete non ten o código QR de Waitron Cloud, [imprime un paquete novo](backups.md#recovery-pack) antes de precisalo. **Imprime o paquete de recuperación** na xanela de Cloud abre **Copias de seguridade**.

Na copia bloqueada, inicia sesión co teu correo de Waitron, o contrasinal e o código do autenticador, ou escolle **Usa un código de recuperación**. Ao entrar, comproba o teu nome, a hora en que se detivo a copia e cando foi o último contacto de Cloud co servidor anterior. Se o estado de Cloud non está dispoñible, escolle **Téntao de novo**. Esta páxina aínda non permite facer a declaración nin iniciar o local.
