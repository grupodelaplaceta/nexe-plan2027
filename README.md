# Nexe

Maqueta funcional de convocatorias, banco de pruebas y expedientes.

## Reglas principales

- El registro exige un DIP válido (DNI/NIE) y el nombre.
- La identidad se valida mediante PlacetaID; nunca se debe exponer una clave secreta de Supabase al navegador.
- `23749931M` es el DIP reservado de presidencia. PlacetaID debe verificar esa identidad y el rol se asigna únicamente en el servidor después de registrar la aceptación legal vigente.
- Las pruebas del banco pueden asociarse a varias convocatorias. Una prueba enviada conserva su validez durante seis meses.
- La definición SQL y las políticas RLS están en [`supabase/schema.sql`](supabase/schema.sql).

## Producción

El inicio de sesión de PlacetaID se vincula al perfil de Nexe por DIP. La tabla
`nexe_profiles` no depende de `auth.users`: Nexe valida la cuenta en el servidor
y solo permite el acceso si existe un perfil activo.

1. Ejecuta la versión actual de [`supabase/schema.sql`](supabase/schema.sql) en
   el SQL Editor del proyecto Supabase que utiliza Nexe. Si aplicaste una
   versión anterior, vuelve a ejecutarla para crear `nexe_documents`.
   Para actualizar una instalación que ya tiene `nexe_profiles`, también puedes
   ejecutar la migración específica
   [`supabase/migrations/20261005_placetaid_sessions.sql`](supabase/migrations/20261005_placetaid_sessions.sql).
2. La persona inicia sesión con PlacetaID. Si todavía no tiene perfil, Nexe le
   muestra los [Términos y condiciones](legal/terminos.html) y la [Política de
   privacidad](legal/privacidad.html). Solo después de aceptar los términos y
   confirmar que ha leído la política se crea una cuenta activa. La identidad
   verificada `23749931M` recibe el rol reservado `presidencia`; las cuentas
   desactivadas siguen requiriendo intervención de Administración.
3. Configura `SUPABASE_URL` y `SUPABASE_SECRET_KEY` en las variables de entorno
   de producción de Vercel. El servidor usa esta clave para consultar perfiles
   aunque el inicio de sesión venga de PlacetaID; nunca la expongas al navegador.

Nexe guarda la versión y fecha de aceptación de los términos y la versión y fecha
de lectura de la política. Las rutas API usan una cookie de sesión propia de
Nexe. Las consultas de registros se filtran por el perfil autenticado;
presidencia puede consultar los registros de todas las cuentas.

Los documentos legales de Nexe son textos iniciales preparados para este flujo y
deben revisarse jurídicamente antes de tratarlos como asesoramiento o garantía de
cumplimiento normativo.

## Desarrollo

Nexe no usa `localStorage` como modo de funcionamiento. PlacetaID autentica al
usuario y el servidor valida el perfil en Supabase; si falta, la persona puede
crearlo tras aceptar los términos y confirmar la lectura de privacidad. Los
perfiles desactivados no se reactivan durante el login. La UI consulta
`/api/placetaid-session` y usa las rutas API del servidor para sus documentos.
`SUPABASE_SECRET_KEY` solo debe usarse en el servidor; la clave publishable/anon
no la sustituye en estas rutas.

## Convenio general y firma con DIP

El convenio general (edición 2027) se publica desde la pestaña **Convenio 2027**
(administración) y se firma desde esa misma pestaña por cada cargo designado.

1. **Publicación.** Administración carga el texto (.txt o .md) y los firmantes,
   uno por línea: `cargo; nombre; DIP`. El texto se guarda con su huella SHA-256.
   Cambiar el texto invalida las firmas anteriores. Un convenio aprobado no se
   puede volver a publicar.
2. **Firma.** Cada firmante debe cumplir, en el servidor:
   - sesión PlacetaID activa;
   - DIP/NIE con letra de control correcta;
   - DIP verificado frente al registro oficial (RSP), desde la propia pantalla;
   - aceptación de los textos legales vigentes;
   - estar en la lista de firmantes;
   - volver a escribir su propio DIP (confirmación reforzada).
3. **Recibo.** Cada firma genera un recibo con DIP, cargo, huella del texto, fecha,
   IP y navegador, firmado con `NEXE_SIGNING_SECRET`. Cualquier alteración del
   recibo lo invalida al leerlo. Las firmas quedan en el registro de auditoría.
4. **Aprobación.** Cuando firman todos los firmantes designados, el convenio pasa a
   estado *aprobado* con su fecha.

**Alcance jurídico.** Esta firma es una firma electrónica interna basada en
identidad verificada y recibo firmado por el servidor. No es una firma electrónica
cualificada (eIDAS) ni equivale a la firma manuscrita en registros públicos. Si se
necesita esa equivalencia, hay que añadir DNIe, Cl@ve o un proveedor cualificado.
El texto del convenio requiere revisión jurídica antes de aprobarse, en especial
los artículos sobre complementos en Pz y sobre la naturaleza de la colaboración.

**Variables nuevas.** `NEXE_SIGNING_SECRET` (mínimo 32 caracteres) y, opcionalmente,
`NEXE_PRESIDENT_DIP`.

**Migraciones.** No hay tablas nuevas para el convenio: usa `nexe_documents` y el
registro de auditoría de la migración `20261116_seguridad_auditoria.sql`.

## Estado de la instalación

`GET /api/estado` dice si cada servicio está listo: PlacetaID, Supabase (incluidas las
tablas), RSP, firma del convenio y Banco. Responde 200 si se puede entrar y 503 si no.
La respuesta pública no nombra variables; con una sesión de administración o presidencia
añade qué variables y tablas faltan. Nunca devuelve valores.

El acceso usa **PlacetaID v27** (servicio `general`). `/api/placetaid-login` redirige a
`https://id27.laplaceta.org/?client_id=…&redirect_uri=https://nexe.laplaceta.org/auth/callback&service=general&state=…`.
Cada intento lleva un `state` aleatorio nuevo, guardado en una cookie firmada. El callback
comprueba que vuelve sin cambios y después canjea el código **solo desde el servidor**:
hace `POST https://id27.laplaceta.org/api/public/exchange` con `client_id`, `client_secret`,
`code` y `redirect_uri`. El secreto nunca llega al navegador.

`PLACETAID_URL`, `PLACETAID_CLIENT_ID` y `PLACETAID_REDIRECT_URI` vienen ya con esos valores
por defecto. Hacen falta `PLACETAID_CLIENT_SECRET`, `NEXE_SESSION_SECRET` (32 caracteres o
más), `SUPABASE_URL` y `SUPABASE_SECRET_KEY`. Si falta alguna, `/api/placetaid-login`
no redirige a PlacetaID: muestra un aviso en lugar de dejar que la vuelta falle.

## Pruebas

```
npm run check       # sintaxis de todas las rutas API
npm run test:unit   # seguridad, firma, permisos, roles, PlacetaID y estado (sin red)
npm run test:api    # endpoints con base de datos simulada (convenio, calendario, PlacetaID, nóminas)
npm test            # todo
```

## Navegación por roles y experiencia móvil

La navegación la calcula el servidor (`capacidadesFor` en `api/_permissions.js`) y se envía
en la sesión. La interfaz solo dibuja lo que recibe: escritorio muestra la barra superior y
móvil, una barra inferior con las cuatro secciones principales y el botón **Más**, que abre
una hoja con el resto y la cuenta. Cada endpoint vuelve a comprobar los permisos, así que
ocultar un botón nunca es la única protección.

## Calendario y descansos

`/api/calendario` aplica las reglas del convenio: 30 festivos de 2027, 10 días individuales
por persona, siete días naturales de antelación (en la zona horaria de Madrid), sin solicitar
festivos ni días con actividad aceptada, y sin aceptar actividades en días con descanso aprobado.
Administración publica actividades y revisa solicitudes; al aprobar, vuelve a comprobar conflictos.

## Auditoría

`/api/auditoria` (solo presidencia) muestra las últimas operaciones con DIP enmascarados.
Ningún rol puede modificar el registro. Cada consulta al archivo de presidencia queda
registrada como «Consulta» tras ejecutar
[`supabase/migrations/20261214_auditoria_lecturas.sql`](supabase/migrations/20261214_auditoria_lecturas.sql).

## Límites de peticiones

`/api/verificar` admite 30 consultas por minuto e IP y `/api/estado`, 20. El contador vive
en memoria de cada instancia de Vercel: frena ráfagas, pero para un límite global conviene
añadir una regla en el firewall de Vercel.

## Cabeceras y CSP

La interfaz está en `maqueta.html` (estructura), `app.css` (estilos) y `app.js` (lógica).
Ninguna página tiene scripts en línea, ni siquiera las que genera el servidor (la página de
alta tras PlacetaID carga `registro.js`). Por eso la CSP solo permite `script-src 'self'` y no
hay huellas que recalcular. `npm run csp` regenera las cabeceras de `vercel.json` y
`npm run check` falla si hay un script en línea o si `vercel.json` no está al día.

`Permissions-Policy` permite el micrófono solo a Nexe (`microphone=(self)`): las pruebas de
selección lo necesitan para detectar voz. Fuentes e imágenes se guardan una semana en caché.
`manifest.webmanifest` permite instalar Nexe como aplicación en el móvil.

## Motor de datos de la interfaz

- Una sola consulta periódica por colección (cada 8 s), compartida por todas las vistas.
- La interfaz solo se redibuja si los datos han cambiado, y al redibujar conserva los
  desplegables abiertos, el texto que se está escribiendo y el foco.
- Con la pestaña oculta no se hace ninguna petición; al volver se refresca todo al momento.
- Tras guardar, la colección afectada se vuelve a leer en el acto.
- Tras un error, la espera se duplica hasta un máximo de 60 s.
- Si la sesión caduca, aparece un aviso con el enlace para volver a entrar; sin conexión,
  otro aviso, y los datos se refrescan al recuperarla.
- El panel de selección lee inscripciones, intentos y notas de todas las personas con seis
  consultas (`/api/nexe-records?group=…`, solo administración) en lugar de 1 + 5 por persona.

## Pruebas de selección

Las pruebas se corrigen en el servidor al enviarlas: la nota se guarda en
`notas/<dip>/r/<intento>` y las respuestas correctas nunca salen del servidor. La fecha del
intento la fija el servidor (de ella depende la vigencia de seis meses) y un intento solo se
puede crear, nunca sobrescribir: así nadie borra una invalidación. Administración conserva
el botón para corregir intentos antiguos.

## PlacetaOne

`/api/placetaone` conecta Nexe con la API de backend de PlacetaOne. La clave nunca llega al
navegador.

- **Conceptos de nómina** (`GET /api/v1/bk/empresas/{id}/nomina/conceptos`, permiso
  `nominas:read`). La pestaña Nóminas muestra una línea por retribución y por complemento
  del periodo, con totales. Cada persona ve solo sus líneas; administración y presidencia, todas.
  Es solo lectura: no emite nada.
- **Complementos de tareas** (`POST /api/v1/bk/tareas`, permiso `tareas:gestionar`). Al aprobar
  una tarea, Nexe registra su complemento con la persona asignada, el título y el importe de
  la tarea, que siempre se leen del servidor. La referencia externa es `NEXE-TAREA-<id>`, así
  que repetir el registro no lo duplica. El resultado queda en la tarea: «Complemento en
  PlacetaOne» o, si PlacetaOne responde 422 (la persona no tiene puesto o cuenta, o la unidad
  está cerrada), el motivo y un botón para reintentar.

Variables: `PLACETAONE_API_KEY` (se envía en la cabecera `X-API-Key`), `PLACETAONE_URL` (opcional,
por defecto `https://one.laplaceta.org`),
`PLACETAONE_EMPRESA_ID` (UUID de la empresa), `PLACETAONE_CIP` y, opcional, `PLACETAONE_UNIDAD` (UUID;
si no se configura, la petición se envía sin unidad). Un proyecto puede tener su propia unidad en el
campo `placetaoneUnidad`. Para registrar complementos hace falta
además `PLACETAONE_DIP` (ver abajo). `/api/estado` indica si falta algo.

### Visto bueno jurídico (artículo 29)

El artículo 29 del convenio exige revisión jurídica antes de activar complementos.
`PLACETAONE_DIP` es el DIP de la persona responsable jurídica. Mientras esa persona no dé su
visto bueno, aprobar una tarea **no** registra nada en PlacetaOne (la API responde
`juridico_pendiente` y no se hace ninguna llamada).

- Lo da o lo retira solo esa persona, con su sesión de PlacetaID, desde la pestaña del
  convenio: marca la casilla de revisión del artículo 29 y vuelve a escribir su DIP.
  Administración ve el estado, pero no puede cambiarlo.
- El visto bueno se guarda en `placetaone/juridico`, firmado con `NEXE_SIGNING_SECRET`, y queda
  en el registro de auditoría. Ni administración puede leerlo o escribirlo por la API genérica.
- Deja de valer si cambia `PLACETAONE_DIP` o si alguien altera el registro en la base de datos.

## Funciones de Vercel (plan Hobby)

El plan Hobby admite como máximo 12 funciones por despliegue. Por eso Nexe publica
**una sola función**, `api/router.js`. Los manejadores viven en `api/_rutas/`, y Vercel
no convierte en función nada que empiece por `_`. `vercel.json` reescribe
`/api/<ruta>` a `/api/router?__ruta=<ruta>`, así que las URL públicas no cambian.
Para añadir un endpoint, crea `api/_rutas/<ruta>.js` y regístralo en `RUTAS`
dentro de `api/router.js`. La prueba `test/router.test.js` falla si alguno queda sin registrar.
