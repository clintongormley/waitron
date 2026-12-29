# Remisión a la AEAT

**Remisión a la AEAT** muestra cómo se envían a la AEAT, la agencia tributaria, los registros de
facturación de este servidor, cuáles necesitan una decisión y cuáles tienen una advertencia. Un
administrador puede enviar una subsanación desde un caso que la ofrezca.

## Abre la página {#open}

Abre **Ventas e impuestos → Remisión a la AEAT**. La ven los encargados y los administradores.

La página lee el servidor al abrirla. Para actualizar las cifras, elige **Actualizar**.
Si falla la actualización, sigues viendo las cifras anteriores. Antes de compararlas,
fíjate en **Leído**. Muestra el día y la hora, por ejemplo, **Hoy 13:09**.

## Un conflicto de identidad {#conflict}

Cuando este servidor ha dejado de emitir facturas por un conflicto de identidad, un recuadro rojo
arriba lo indica y muestra cada factura afectada con lo que la AEAT tiene de ella. Selecciona un
número de factura enlazado para abrir su caso de remisión. Las palabras de la AEAT, su huella y el
nombre de la instalación están en **Detalles técnicos**. Elige **Abrir la
recuperación del conflicto** y sigue
[Recupera una identidad de facturación en conflicto](box-status.md#invoice-conflict). Necesitas la
clave maestra.

## Estado de los envíos {#progress}

**Estado de los envíos** cuenta los registros del servidor según dónde están: pendientes,
enviándose, aceptados, aceptados con errores, rechazados o apartados. **Pendiente más
antiguo** y **Última aceptación** muestran si los registros siguen saliendo. **Rechazados** no
incluye las facturas ya corregidas o enviadas de nuevo. Para volver a intentar los registros que
esperan sin aguardar la pausa del servidor, usa **Reintentar ahora** en
[Estado del servidor](box-status.md#retry-now).

En Demostración y Preparación, las ventas de práctica nunca se envían a la AEAT. El informe las cuenta como aceptadas y **Última aceptación** muestra la hora del registro más reciente. Una factura con advertencia puede decir **Práctica: se muestra como aceptado.**

Si la página dice que no se puede enviar nada hasta que se instale el certificado de la AEAT,
instálalo en **Ajustes del local → Negocio**.

## Casos de remisión {#cases}

Cada fila es un registro que aún necesita una decisión; **Motivo** dice por qué. Selecciona la fila
o la flecha › al final para ver el registro, su estado, la respuesta de la AEAT y **Qué pasa
ahora**. Para abrir un caso en otra pestaña, mantén pulsada la tecla Ctrl o Cmd mientras haces clic
en la fila. También puedes usar el menú de enlaces del navegador. Los códigos y las huellas que
puede pedirte tu asesor fiscal están en **Detalles técnicos**.

Si un aviso enlaza a un caso, ya sea en la ventana emergente, en la campana o en las pestañas
**Abiertos** o **Resueltos** de **Avisos**, selecciona **caso** para abrirlo aquí. En
[Estado del servidor](box-status.md#rows), el mismo enlace aparece cuando el resumen o el motivo
corresponde a un solo caso abierto.
Puedes abrirlo en otra pestaña con Ctrl o Cmd al hacer clic, o con el menú de enlaces del navegador.
El mensaje del aviso emergente abre la campana. Si un aviso o motivo abarca varios registros,
**Ir a Remisión a la AEAT** abre la lista desde la campana, Avisos y Estado del servidor.

Cuando la AEAT rechazó un registro por su descripción de la operación, el caso muestra el mensaje de
la AEAT junto a la descripción: corrígela ahí y elige **Enviar la subsanación**. Cuando la AEAT
rechazó una factura simplificada porque su fecha era futura, indica el día en que se hizo de
verdad la venta y elige **Enviar el rectificativo**: Waitron emite una corrección de ticket que la
sustituye, con fecha de hoy. Si es una factura completa, elige **Enviar la factura
rectificativa**: Waitron emite una corrección de factura que la sustituye, a nombre del mismo
cliente, con fecha de hoy. Solo un administrador puede hacer cualquiera de estos envíos;
cualquier otra persona puede iniciar sesión como administrador desde el caso. Después, el
servidor envía por correo o imprime la sustitución por sí solo. **Avisos** muestra la que no se pudo
enviar, aquella cuyo correo o impresión falló y la que espera en una impresora desactivada. Para
imprimir una sustitución o enviarla por correo desde una caja, ábrela en **Cuentas**, donde la de
una factura completa también puede ir a la impresora de oficina.

Cuando la AEAT rechazó una rectificación porque su fecha era futura, el caso no pide ningún día:
**Enviar el rectificativo** o, si corrige una factura completa, **Enviar la factura rectificativa**
emite de nuevo la rectificación, con fecha de hoy.

Cuando la hora del servidor es correcta y la AEAT tiene la factura original, Waitron lo hace por sí
solo y lo indica en **Avisos**. Si la cuenta se ha reabierto, espera a que vuelva a cerrarse.
Waitron espera a que lo hagas tú si la AEAT rechaza también la nueva o si, después de emitirse la
rectificación rechazada, este servidor se ha restaurado desde una copia de seguridad o ha sustituido
a otro servidor.

Cuando la factura simplificada
rechazada es el abono emitido al pasar un ticket a factura completa, Remisión a la AEAT solo
ofrece su rectificativo cuando la AEAT ya tiene ese ticket y esa factura completa. Si la AEAT
también rechazó la factura completa, el abono solo puede sustituirse cuando la factura completa
esté corregida; si Waitron no puede corregirla, tu asesor fiscal decide qué emitir.

Cuando la AEAT rechazó una factura o una rectificación por cualquier otro motivo, el caso muestra el
mensaje de la AEAT y un solo botón, **Enviar de nuevo**. Lo pulsa un administrador y el servidor
vuelve a enviar la misma factura, con el mismo número, la misma fecha y los mismos importes. El caso
se cierra en ese momento. Si la AEAT vuelve a rechazar la factura, se abre un caso nuevo. Si el
mensaje dice que un NIF «no está identificado en el censo», enviar de nuevo solo sirve cuando la
AEAT ya tiene ese número; si el NIF del cliente es incorrecto, la AEAT vuelve a rechazar la factura.
Usa **Cambiar cliente** en la caja.

Si la AEAT responde con un error técnico propio, no se abre ningún caso y no hay que hacer nada: el
servidor vuelve a enviar el registro por sí solo.

Cuando la AEAT rechaza todo lo que envía el servidor por cualquier otro motivo, **Avisos** suele mostrar el
código y el mensaje de la AEAT. Las ventas continúan y el servidor lo vuelve a intentar al menos cada
hora. La solución depende de la causa:

- **La AEAT no reconoce el NIF (4104 o 4107):** comprueba **Razón social** en **Ajustes del local →
  Negocio**. Si no es el nombre que tiene la AEAT, elige **Cambiar** junto a ese dato y corrígelo.
  Si lo es, solo la AEAT puede resolverlo.
- **El certificado no permite enviar en nombre de este negocio (4112):** instala otro en **Ajustes
  del local → Negocio** o registra en la AEAT el apoderamiento de su titular.
- **La AEAT ha suspendido el acceso del negocio (4141):** solo la AEAT puede resolverlo.
  Escribe a la dirección de correo que aparece en su mensaje.
- **Cualquier otro código:** normalmente nadie del local puede resolverlo. Lo tiene que corregir
  Waitron. Usa **Informar de un problema** y después **Enviar a Waitron Cloud** para avisar a
  Waitron.

Después, los registros salen en el siguiente intento, o antes con **Reintentar ahora** en
[Estado del servidor](box-status.md#retry-now).

Cuando dos o más facturas que ofrecen **Enviar de nuevo** se rechazaron con el mismo código, una
línea encima de la lista dice cuántas son, con un solo botón, por ejemplo **Enviar 200 de nuevo**. Un
administrador lo pulsa, y otra vez en la ventana, para enviarlas todas.

Si la AEAT rechaza un ticket ya anulado en Waitron, su caso sigue abierto junto a un caso
**Anulación apartada**, y Remisión a la AEAT no ofrece ninguna corrección para ninguno de los dos.

La tabla muestra los 200 casos más recientes. Si hay más, indica cuántos; expórtalos para verlos
todos.

## Advertencias {#warnings}

**Advertencias** muestra los avisos abiertos sobre registros que conviene revisar. Nada aquí cambia
un registro.

- **Respuestas de la AEAT que no cuadran con lo enviado**: la AEAT respondió a un grupo de registros
  con otro número de líneas, así que Waitron no usó su respuesta: volvió a dejar cada registro
  pendiente de enviar. **Detalles técnicos** muestra cada registro enviado, en qué punto está ahora
  y las líneas de la AEAT.
- En **Facturas con una advertencia de la comprobación de Waitron** ves incidencias que la AEAT
  puede señalar y totales que no cuadran con las líneas de impuestos. Cuando se conoce el estado
  del registro, aparece debajo de la advertencia. **Detalles técnicos** muestra los campos y códigos
  de la comprobación. Si la advertencia es sobre los totales, revisa los precios de esa venta.

Una advertencia sale de la lista cuando su aviso se marca como resuelto en la campana o en la página
**Avisos**. La exportación incluye todas las advertencias abiertas, no solo las de la pantalla.

## Exporta los casos {#export}

En una exportación de práctica, los totales cuentan los registros como aceptados. Cada caso y aviso conserva el estado de envío guardado.

**Exportar estos casos para tu asesor fiscal** vuelve a leer el servidor y descarga un archivo con
todos los casos abiertos, no solo los 200 de la pantalla, junto con el resto de la página.

## Historial que puede faltar {#missing-history}

**Historial que puede faltar** muestra dónde la AEAT puede tener facturas que este servidor no tiene.
Ninguna de las dos listas dice que falte una factura.

- **Facturas que la AEAT tiene y este servidor no emitió**.
- **Cambios de identidad sin traspaso**: por ejemplo tras una restauración, cada uno con la última
  factura que el servidor tiene bajo la identidad anterior, si tiene alguna.

Si alguna de las dos listas tiene una línea, elige **Exportar estos casos para tu asesor fiscal**: el
archivo incluye las dos listas.

La comprobación con la AEAT empieza en el mes más antiguo de las facturas que tiene este servidor.
Antes de dar por buenos los meses anteriores, pide a tu asesor fiscal que revise los registros de
la AEAT de esos meses.
