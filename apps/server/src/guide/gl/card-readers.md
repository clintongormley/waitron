# Lectores de tarxetas

Abre **Lectores de tarxetas** en **Equipamento** para ver todos os lectores e se funcionan.
Un punto ámbar na columna **Batería** indica que queda un 20 % ou menos de carga. Pon a cargar
ese lector. Se falta a porcentaxe, comproba a carga no propio lector.

Se as dúas listas perden a conexión co servidor, **Téntao de novo** volve cargar á vez
Lectores de tarxetas e Outros datáfonos.

Preme na fila dun lector para cambiarlle o nome ou activar **Imprime o seu xustificante**.
En **Quen o usa** ves os dispositivos nos que se escolleu o lector e os perfís de dispositivo
que o inclúen. Escolle **Cambia en Perfís de dispositivo** para cambiar os perfís que o usan.

Para editar un lector noutra lapela, mantén premida Ctrl (Cmd nun Mac) e preme na súa fila
ou en **Edita…** no menú **⋮**. Para consultar o estado noutra lapela, mantén premida a mesma
tecla e preme en **Detalles** nese menú.

Para que o persoal poida escanear o lector ao collelo, escolle **Etiqueta QR…** no menú
e pega a etiqueta no lector. En Chrome nun móbil Android, **Adhesivo NFC…** permite gravar
un adhesivo ao que o persoal pode achegar o móbil en vez de escanear a etiqueta.

## Conecta o teu provedor de pagamentos con tarxeta {#connect-provider}

Os lectores cobran a través da túa conta de SumUp ou Stripe. Conéctaa antes de engadir
lectores. Mentres non haxa ningún provedor conectado, en **Lectores de tarxetas** verás
**Conecta un provedor de pagamentos con tarxeta** no canto de **Engade un lector de tarxetas**.
Escolle esa opción, selecciona a fila do provedor, introduce as credenciais e preme **Garda**.
Para SumUp, introduce a **Clave de API**. Se serve para varios comercios, escolle un en
**Comercio**. Ao gardar, volves a **Lectores de tarxetas**. Consulta
[Configura un provedor de pagamentos con tarxeta](modules.md#set-up).

## Practica un pagamento con tarxeta {#demo-card-reader}

Nun servidor de demostración ou preparación, inicia un pagamento con tarxeta no punto de venda.
No **Lector de tarxetas de demostración**, escolle **Aproba**, **Rexeita** ou **Sen resposta**.
O servidor simula o pagamento. Escolle **Cancela o pagamento** para volver a **Cobra** antes de
enviar nada.

Para practicar como comprobar un pagamento sen resposta, escolle **Sen resposta**. En
**Pagamentos** no panel, escolle **Comproba co provedor** e confirma. Así remata a práctica
sen rexistrar ningún cobramento.

## Proba un lector SumUp {#test-sumup}

Nun servidor de preparación, escolle **Probar…** no menú **⋮** do lector. **Cobrar 1,00 €** fai
un cobro real ao achegar a tarxeta. Deseguido, Waitron solicita a devolución. SumUp pode quedar
cunha comisión.

A proba continúa se pechas a ventá. Volve escoller **Probar…** para ver o resultado. Agarda a
que che devolvan os cartos antes de reiniciar o servidor. O reinicio borra o resultado e pode
interromper a devolución. Se dubidas do cobro ou da devolución, comproba a túa conta de SumUp
antes de repetir a proba.

## Engade un lector {#add-reader}

Escolle **Engade un lector de tarxetas** xunto ao título. Se hai varios provedores conectados,
escolle primeiro un. Na lista verás os lectores da túa conta co provedor.

- Se o lector **aínda non está en Waitron**, cámbialle o nome se queres e escolle **Engade**.
- Se indica **Eliminado ou desactivado**, escolle **Engade** para recuperalo.

Se o lector non aparece, escolle **Emparella un lector novo**. Para un SumUp Solo, segue os pasos
de [Emparella un SumUp Solo novo](card-readers.md#pair-sumup). Con Stripe, **Emparella un lector novo**
pídeche o **ID do lector** de Stripe, que comeza por `tmr_`.

Ao engadir ou recuperar un lector, Waitron pregunta que perfís de dispositivo cobran con tarxeta
nese lector. Nun novo aparecen marcados todos os perfís que poden cobrar con el. Nun recuperado
non aparece ningún marcado. Marca os que queiras e escolle **Feito** ou **Engade outro lector**
para gardar e volver á lista. Desmárcaos todos para deixalo sen asignar. Podes marcar os perfís
que teñan activado **Cobra con tarxeta nun lector conectado**.

Para escoller un lector nun dispositivo concreto, abre **Dispositivos** en **Equipamento**,
preme na fila do dispositivo e escolle o **Lector de tarxetas**.

## Emparella un SumUp Solo novo {#pair-sumup}

Se o Solo aínda non figura na túa conta de SumUp, emparéllao cun código que amosa o lector.
Ao emparellalo, desactívase o uso autónomo.

En **Engade un lector de tarxetas**, escolle **Emparella un lector novo**. No Solo, pecha a sesión
e abre **Connections**, logo **Cloud API** e despois **Connect**. Verás un código.
En **Emparella un lector novo de SumUp**, escribe un **Nome** e o código en **Código de emparellamento**.
Escolle **Emparella**. Cando o Solo confirme, Waitron preguntarache que perfís de dispositivo cobran
con tarxeta nese lector, como en [Engade un lector](card-readers.md#add-reader).

## Sen conexión ou descoñecido {#offline-unknown}

En **Estado** verás **En liña** cun punto verde se o provedor indica que o lector está conectado
ou **Sen conexión** cun punto ámbar se indica que non o está. **Descoñecido**, cun aro gris,
significa que Waitron non puido obter o estado do lector do provedor. Os estados actualízanse
cada minuto.

Se aparece **Sen conexión**, comproba que o lector estea aceso, cargado e conectado.
En **Detalles** no menú do lector podes ver cando o detectou o provedor por última vez,
como se conecta e quen o leva, se hai datos. **Comproba de novo** volve consultar o provedor.

Un lector **Non dispoñible** ou **Sen emparellar** está desactivado e non cobra.
Consulta [Elimina un lector](card-readers.md#remove).

## Elimina un lector {#remove}

Busca o lector e escolle **Elimina…** no seu menú. A confirmación indica que cambia na conta
do provedor e que dispositivos e perfís deixan de usar o lector. Escolle **Elimina**.
Se SumUp está conectado, o lector tamén se elimina da túa conta de SumUp. Un lector de Stripe
ou un de SumUp con SumUp desconectado segue rexistrado no provedor.

Se o lector está a cobrar, aínda non podes eliminalo.

Se o provedor non confirma a eliminación, o lector segue na lista como **Non dispoñible** e non cobra.

Para volver usar un lector eliminado, escolle **Engade un lector de tarxetas**. Se segue na conta
do provedor, aparece como **Eliminado ou desactivado**. Escolle **Engade** e volve marcar os perfís.
Se o escolleras nun dispositivo, volve escollelo en **Dispositivos**. Se o lector se eliminou da
conta de SumUp, tes que [emparellalo de novo](card-readers.md#pair-sumup).

## Outros datáfonos {#other-card-machines}

En **Outros datáfonos**, en **Lectores de tarxetas**, engade cada datáfono que non se conecte
a Waitron para que o persoal poida rexistrar os pagamentos á man no punto de venda.
Escolle **Engade un datáfono**, ponlle un nome e escolle en **Onde se ingresan os pagamentos**
entre **Conta de SumUp** e **Outro banco**. Preme **Garda**. Para retirar un datáfono da lista,
escolle **Retira** ao seu carón e logo **Garda**. No punto de venda, o persoal rexistra estes
pagamentos como se explica en [Usa outro datáfono](table-service.md#outside-card).
