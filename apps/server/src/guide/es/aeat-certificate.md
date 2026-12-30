# Elige un certificado que la configuración pueda usar

En **Empezar un restaurante nuevo**, para un local español, elige tu archivo de certificado `.pfx` o `.p12` e introduce la
contraseña que usaste al exportarlo. La configuración no lo pide en Demo ni en Preparación.

## Revisa los datos del local {#venue-details}

Si en **Empezar un restaurante nuevo** eliges **Empezar desde cero** para un local de España, elige el certificado antes de introducir los
datos del local. Revisa el nombre legal porque aparece en los recibos. Completa los datos que falten.

Con un certificado personal, revisa el nombre y el NIF sugeridos. Si son los de tu asesor,
sustituye ambos por los de tu negocio. Con un certificado de empresa, puedes corregir el nombre.
Para cambiar un NIF de solo lectura, vuelve atrás y elige el certificado correcto.

## Corrige un archivo rechazado {#refusals}

La configuración comprueba el archivo antes de ejecutar la prueba fiscal o crear el local. Una
contraseña incorrecta se explica bajo **Contraseña del certificado**. Si el archivo no se puede
abrir, usa un cifrado antiguo, no incluye la clave privada, ha caducado, aún no es válido o es de
otro NIF, la explicación aparece bajo **Archivo del certificado**.

Corrige la contraseña o elige otro archivo y pulsa **Siguiente**. Si falta
la clave privada o el cifrado es antiguo, exporta de nuevo el certificado con su clave privada y un
cifrado moderno. Las instrucciones de exportación están en la pantalla del certificado.
Si un archivo exportado desde un Mac sigue rechazado y el certificado también está instalado en Firefox, expórtalo desde Firefox.

La prueba fiscal se ejecuta al configurar el servidor. Si la AEAT rechaza el certificado, pulsa **Editar** junto al certificado en la página de revisión y elige otro archivo.

Si el archivo es de otro NIF, elige el certificado del local. Si el NIF del local es el incorrecto,
pulsa **Volver** y corrígelo. Si la configuración dice que los datos están fijados, pulsa
**Abandonar este intento** y después **Introducir nuevos datos**; si no aparece, usa **Empezar de
nuevo**.

Si se rechaza el certificado al terminar una configuración interrumpida, corrígelo primero. Después
se te pedirá que confirmes de nuevo que eres quien inició la configuración antes de continuar.

Si el servidor no pudo comprobar el certificado, pulsa **Siguiente** de nuevo en la configuración o **Validar de nuevo** en la ventana del certificado. Si la comprobación no consigue terminar tras varios intentos, exporta de nuevo el certificado con cifrado moderno o elige otro archivo.

Si la configuración se detiene durante la activación, sigue [los pasos de recuperación](backup-recovery.md#interrupted-setup).

## Repite una comprobación en Ajustes del local {#dashboard-check}

Abre **Ajustes del local → Negocio** para instalar o sustituir el certificado. Si se te pide al instalarlo, [confirma tu identidad](staff.md#account-access).

Elige el archivo, introduce la contraseña y pulsa **Continuar**. Revisa la razón social y el NIF y pulsa **Validar certificado**. La ventana sigue abierta mientras Waitron consulta a la AEAT. Cuando veas **Válido**, pulsa **Guardar** para instalar el certificado.

En un servidor de preparación puedes instalarlo cuando quieras; las ventas de práctica nunca se envían a la AEAT.

En un servidor de preparación, **Cambiar** y **Sustituir certificado**, en la [página Pasar a En vivo](going-live.md#before-you-start), abren la misma ventana.

Si no se cargan los datos del certificado tras instalarlo, pulsa **Reintentar** para consultar el certificado guardado sin volver a instalarlo.

Si al sustituir un certificado la AEAT responde con un error o la comprobación falla de forma
inesperada, el certificado actual sigue instalado. Pulsa **Validar de nuevo** para repetir la comprobación o **Volver** para elegir otro archivo o salir con **Cancelar**.

Una vez En vivo, si la ficha del certificado dice que la AEAT no aceptó el certificado, los registros fiscales
esperan. Instala un certificado nuevo.

## Valida el certificado instalado {#validate}

Cuando hay un certificado instalado, su ficha en **Ajustes del local → Negocio** tiene
**Validar certificado**. Púlsalo y después pulsa **Validar**. Waitron comprueba las fechas y el NIF del
certificado. Si son correctos, pregunta a la AEAT.

Recibes una de estas tres respuestas:

- **Válido**: la AEAT ha aceptado el certificado.
- **No válido**: el certificado ha caducado, aún no es válido, es de otro NIF, la AEAT no lo ha
  aceptado o no permite enviar registros para tu NIF. Pulsa **Sustituir certificado** para instalar
  otro.
- **No se ha podido comprobar**: Waitron no ha podido leer el archivo del certificado, no ha podido
  contactar con la AEAT o ha recibido un error de la AEAT.
  También puede ocurrir que la AEAT no responda.

La ventana indica cuál es el motivo. Si aparece **Validar de nuevo**, púlsalo para
repetir la comprobación.

Si puedes leer la ficha pero no tienes **Gestionar copias de seguridad, actualizaciones y certificados**, pulsa
**Iniciar sesión como encargado**. Esto puede cambiar la cuenta del panel.

**Válido** describe el certificado en ese momento y no garantiza que una presentación posterior vaya a
funcionar. [Estado del servidor explica los registros pendientes](box-status.md#retry-now).
