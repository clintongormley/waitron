# Lectores de tarjetas

Abre **Lectores de tarjetas** en **Hardware** para ver cada lector y si funciona. Un punto ámbar
en la columna **Batería** indica un 20 % o menos: carga ese lector. Si no aparece
el porcentaje de batería de un lector, comprueba su carga en el propio lector.

Si las dos listas pierden la conexión con el servidor, **Reintentar** vuelve a cargar Lectores de tarjetas y Otros datáfonos a la vez.

Haz clic en la fila de un lector para editarlo: cámbiale el nombre o activa **Imprime su propio
justificante**. **Usado por** muestra los dispositivos en los que se eligió en el propio
dispositivo y los perfiles de dispositivo que lo incluyen; elige **Cambiar en Perfiles de
dispositivo** para cambiar qué perfiles lo usan.

Para editar un lector en otra pestaña, haz Ctrl-clic en su fila o en **Editar…**
del menú **⋮** (Cmd-clic en Mac). Para consultar su estado en otra pestaña, haz Ctrl-clic en
**Detalles** en el mismo menú.

Para que el personal recoja un lector al escanearlo, elige **Etiqueta QR…** en su menú y pega la
etiqueta en él. En Chrome en un teléfono Android, **Pegatina NFC…** escribe una pegatina a la que
basta acercar el teléfono.

## Conectar tu proveedor de tarjetas {#connect-provider}

Los lectores cobran a través de la cuenta de tu proveedor de tarjetas, SumUp o Stripe, así que
conéctala antes de añadir lectores. Mientras no haya ninguno conectado, **Lectores de tarjetas**
ofrece **Conectar un proveedor de tarjetas** en lugar de **Añadir un lector de tarjetas**. Elígelo,
selecciona la fila de tu proveedor, introduce sus credenciales y pulsa **Guardar**. Con SumUp,
introduce tu **Clave de API**; si abarca más de un comercio, elige uno en **Comercio**. Al guardar,
vuelves a **Lectores de tarjetas**. Más información en
[Configurar un proveedor de tarjeta](modules.md#set-up).

## Practicar un cobro con tarjeta {#demo-card-reader}

En un servidor en modo Demostración o Preparación, inicia un cobro con tarjeta en la caja. En el
**Lector de tarjetas de demostración**, elige **Aprobar**, **Rechazar** o **Sin respuesta**. El
servidor simula el cobro. Pulsa **Cancelar cobro** para volver a la pantalla de cobro antes de
que se envíe nada.

Para practicar la comprobación de un cobro sin respuesta, elige **Sin respuesta**. En **Pagos**
del panel, elige **Consultar al proveedor** y confirma. Así termina el intento de práctica sin
registrar un cobro.

## Probar un lector SumUp {#test-sumup}

En un servidor en modo Preparación, elige **Probar…** en el menú **⋮** del lector. **Cobrar 1,00 €**
hace un cobro real al acercar la tarjeta. Waitron solicita la devolución a continuación. SumUp
puede quedarse con una comisión.

La prueba continúa si cierras la ventana. Vuelve a elegir **Probar…** para ver el resultado.
Espera a que se devuelva el dinero antes de reiniciar el servidor. El reinicio borra el resultado
y puede interrumpir la devolución. Si dudas del cobro o de la devolución, comprueba tu cuenta de
SumUp antes de repetir la prueba.

## Añadir un lector {#add-reader}

Elige **Añadir un lector de tarjetas** junto al título. Si hay más de un proveedor conectado, elige
uno antes. La lista muestra los lectores de la cuenta de tu proveedor:

- Un lector que **aún no está en Waitron**: cámbiale el nombre si quieres y elige **Añadir**.
- Un lector marcado **Eliminado o desactivado**: elige **Añadir** para recuperarlo.

Si tu lector no aparece, elige **Emparejar un lector nuevo**. Para un SumUp Solo, sigue
[Emparejar un SumUp Solo nuevo](card-readers.md#pair-sumup). Con Stripe, **Emparejar un lector
nuevo** pide el **ID del lector** en Stripe, que empieza por `tmr_`.

Después de añadir un lector nuevo o recuperar uno eliminado, Waitron pregunta qué perfiles de
dispositivo cobran con tarjeta en él. Un lector nuevo empieza con marcados todos los perfiles que
pueden cobrar con él; uno recuperado, con ninguno. Marca los que quieras y elige **Listo**, o
**Añadir otro lector** para guardar y volver a la lista; desmárcalos todos para dejarlo sin
ninguno. Puedes marcar los perfiles que tengan activado **Cobra con tarjeta en un lector
conectado**.

Para elegir un lector en un solo dispositivo, abre **Dispositivos** en **Hardware**, haz clic en la
fila del dispositivo y elige su **Lector de tarjetas**.

## Emparejar un SumUp Solo nuevo {#pair-sumup}

Un Solo que aún no está en tu cuenta de SumUp se empareja con un código que muestra el propio
lector. El emparejamiento desactiva su uso autónomo.

En **Añadir un lector de tarjetas**, elige **Emparejar un lector nuevo**. En el Solo, cierra la
sesión, abre **Connections**, luego **Cloud API** y luego **Connect**, y muestra un código. En
**Emparejar un lector SumUp nuevo**, escribe un **Nombre** y el código en **Código de
emparejamiento**, y elige **Emparejar**. Cuando el Solo confirma,
Waitron pregunta qué perfiles de dispositivo cobran con tarjeta en él, como en
[Añadir un lector](card-readers.md#add-reader).

## Sin conexión o Desconocido {#offline-unknown}

**Estado** muestra **En línea**, con un punto verde, cuando tu proveedor de tarjetas indica que el
lector está conectado, y **Sin conexión**, con un punto ámbar, cuando indica que no lo está.
**Desconocido**, con un círculo gris, significa que Waitron no ha podido obtener del proveedor el
estado del lector. Los estados se actualizan cada minuto.

Si un lector está **Sin conexión**, comprueba que está encendido, cargado y conectado.
**Detalles**, en el menú del lector, muestra cuándo lo vio el proveedor por última vez, cómo se
conecta y quién lo lleva, si se sabe, y **Volver a comprobar** vuelve a preguntar al proveedor.

Un lector **No disponible** o **Sin emparejar** está desactivado y no cobra; consulta [Eliminar](card-readers.md#remove).

## Eliminar {#remove}

Busca el lector y elige **Eliminar…** en su menú. La confirmación muestra qué pasa en tu proveedor
y qué dispositivos y perfiles dejan de usar el lector; elige **Eliminar**. Con SumUp conectado,
también se quita el lector de tu cuenta de SumUp. Un lector de Stripe, o uno de SumUp mientras
SumUp no está conectado, sigue registrado en el proveedor.

Si el lector está haciendo un cobro, aún no se puede eliminar.

Si el proveedor no confirma la eliminación, el lector sigue en la lista como **No disponible** y no
cobra.

Para volver a usar un lector eliminado, elige **Añadir un lector de tarjetas**. Un lector que sigue
en la cuenta de tu proveedor aparece como **Eliminado o desactivado**: elige **Añadir** y vuelve a
marcar sus perfiles. Un dispositivo que lo tenía elegido necesita que lo elijas de nuevo en
**Dispositivos**. Un lector SumUp que se quitó de tu cuenta de SumUp necesita
[emparejarse de nuevo](card-readers.md#pair-sumup).

## Otros datáfonos {#other-card-machines}

En **Otros datáfonos**, en **Lectores de tarjetas**, añade cada datáfono que no se conecta a
Waitron, para que el personal registre sus cobros a mano en la caja. Elige **Añadir un datáfono**,
ponle un nombre y elige **Adónde van sus pagos**: **Cuenta de SumUp** u **Otro banco**. Después
elige **Guardar**. Para quitar un datáfono de la lista, elige **Eliminar** junto a él y después
**Guardar**. En la caja, el personal registra estos cobros como en
[Usar otro datáfono](table-service.md#outside-card).
