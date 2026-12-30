# Escolle un certificado que poidas usar na configuración

Para un local con vendas reais en España, escolle o ficheiro `.pfx` ou `.p12` do certificado
e introduce o contrasinal que usaches ao exportalo. A configuración non o pide nos modos
Demostración e Preparación.

## Comproba os datos do local {#venue-details}

Se configuras desde cero un local con vendas reais en España, escolle o certificado antes de
introducir os datos do local. Revisa o nome legal porque aparece nos tíckets. Completa os datos que falten.

Cun certificado persoal, revisa o nome e o NIF suxeridos. Se son os do teu asesor,
substitúeos polos do teu negocio. Cun certificado de empresa, podes corrixir o nome.
Para cambiar un NIF de só lectura, volve atrás e escolle o certificado correcto.

## Corrixe un rexeitamento do ficheiro {#refusals}

Waitron comproba o ficheiro antes de executar a proba fiscal ou de configurar o local.
Se o contrasinal é incorrecto, verás a explicación baixo **Contrasinal do certificado**.
Mira baixo **Ficheiro do certificado** se non se pode abrir, usa un cifrado antigo, carece de
chave privada, caducou, aínda non é válido ou corresponde a outro NIF.

Corrixe o contrasinal ou escolle outro ficheiro e preme **Seguinte**. Executa a proba fiscal
cando chegues a ese paso. Se falta a chave privada ou o cifrado é antigo, exporta de novo o
certificado coa súa chave privada e cun cifrado moderno. Tes as instrucións na pantalla do
certificado. Se Waitron segue a rexeitar un ficheiro exportado desde un Mac e tamén tes o
certificado instalado en Firefox, expórtao desde Firefox.

Se a proba fiscal indica que a AEAT non aceptou o certificado, preme **Volve**, escolle outro
certificado e repite a proba.

Se o ficheiro corresponde a outro NIF, escolle o certificado do local. Se o erro está no NIF do
local, preme **Volve** e corríxeo. Se xa non podes modificar os datos, escolle **Abandona este intento**
e despois **Introduce os novos datos de configuración**. Se non ves esa opción, usa **Comeza de novo**.

Se se rexeita o certificado ao rematar unha configuración interrompida, corríxeo primeiro.
Antes de continuar, Waitron pedirache que volvas confirmar que o local é teu.

Se o servidor non puido comprobar o certificado, preme outra vez **Seguinte** na configuración
ou **Valida de novo** na xanela do certificado. Se a comprobación segue sen rematar, exporta de novo
o certificado cun cifrado moderno ou escolle outro ficheiro.

Se a configuración se detén durante a activación, segue [os pasos de recuperación](backup-recovery.md#interrupted-setup).

## Repite a comprobación en Axustes do local {#dashboard-check}

Abre **Axustes do local → Negocio** para instalar ou substituír o certificado. Se se che pide ao
instalalo, [confirma o inicio de sesión](staff.md#account-access).

Escolle o ficheiro, introduce o contrasinal e preme **Continúa**. Revisa o nome ou razón social e o NIF e preme **Valida o certificado**. A xanela segue aberta mentres Waitron consulta a AEAT. Cando vexas **Válido**, preme **Garda** para instalar o certificado.

Nun servidor de preparación podes instalalo cando queiras. As vendas de práctica nunca se envían
á AEAT.

Nun servidor de preparación, **Cambia** e **Substitúe o certificado**, na [páxina Pasa a En servizo](going-live.md#before-you-start), abren a mesma xanela.

Se os datos do certificado non se cargan despois de instalalo, preme **Téntao de novo**
para ler o certificado gardado sen volver instalalo.

Se ao substituír o certificado a AEAT responde cun erro ou a comprobación falla de xeito
inesperado, o certificado actual segue instalado. Preme **Valida de novo** para repetir a comprobación ou **Atrás** para escoller outro ficheiro ou saír con **Cancela**.

Unha vez En servizo, se a ficha indica que a AEAT non aceptou o certificado, os rexistros fiscais quedan á espera.
Instala un certificado novo.

## Valida o certificado instalado {#validate}

Cando hai un certificado instalado, a súa ficha en **Axustes do local → Negocio** ten
**Valida o certificado**. Prémeo e despois preme **Valida**. Waitron comproba as datas e o NIF do
certificado. Se son correctos, consulta a AEAT.

Recibes unha destas tres respostas:

- **Válido**: a AEAT aceptou o certificado.
- **Non válido**: o certificado caducou, aínda non é válido, corresponde a outro NIF, a AEAT non o
  aceptou ou non permite enviar rexistros para o teu NIF. Preme **Substitúe o certificado** para
  instalar outro.
- **Non se puido comprobar**: Waitron non puido ler o ficheiro do certificado, non puido contactar coa
  AEAT ou recibiu un erro da AEAT.
  Tamén pode ocorrer que a AEAT non responda.

A xanela indica cal é o motivo. Se aparece **Valida de novo**, prémeo para repetir a
comprobación.

Se podes ler a ficha pero non tes **Xestiona as copias de seguridade, as actualizacións e os certificados**, preme
**Inicia sesión como responsable**. Isto pode cambiar a conta do Panel.

**Válido** describe o certificado nese momento e non garante que un envío posterior vaia saír ben.
[Estado do servidor explica que rexistros quedan á espera](box-status.md#retry-now).
