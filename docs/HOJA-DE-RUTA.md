# Nexe · Estado frente al documento de diseño y al convenio 2027

Fecha de referencia: 14 de diciembre de 2026.

## Modelo de roles (confirmado)

- Toda persona activa es **aspirante**.
- Una **plaza** adjudicada en una convocatoria concede el rol que esa convocatoria indica en `rolConcedido` (por defecto, colaborador). Quitar la plaza retira el rol en la siguiente petición.
- Una persona puede tener **varios roles a la vez** (multirol). El rol principal para mostrar es el de mayor jerarquía.
- **Presidencia** no se concede por plaza: la identifica el DIP reservado y exige haber aceptado los textos legales vigentes. Una convocatoria no puede conceder presidencia (el servidor lo rechaza).
- Los roles se calculan en el servidor en cada sesión. La interfaz solo dibuja lo que el servidor envía.

## Hecho y verificado

| Área | Qué hay | Cómo se verifica |
|---|---|---|
| Roles multirol | Cálculo desde plazas, capacidades combinadas, revocación inmediata | `test/roles.test.js` |
| Permisos por persona | Lectura y escritura filtradas por DIP, tablero por proyecto | `test/permisos.test.js` |
| Firma del convenio | DIP con letra de control, RSP, legal aceptado, confirmación del DIP, recibo firmado | `test/convenio.test.js`, `test/convenio-api.test.js` |
| CSV (código seguro de verificación) | Código por firma y por convenio aprobado, unido al recibo firmado; verificación pública sin sesión | `test/verificacion.test.js`; página `/verificar` |
| Calendario y descansos | 30 festivos, 10 días individuales, antelación de 7 días, incompatibilidades | `test/calendario.test.js`, `test/calendario-api.test.js` |
| Auditoría | Registro de solo lectura (trigger), vista para presidencia | `test/auditoria.test.js`; migración **no** ejecutada |
| Archivo de presidencia | Lista de todas las personas con roles, plazas y firmas; ficha por persona | `test/verificacion.test.js` (formato); captura en Chromium |
| Seguridad web | CSP con huella del script, HSTS, X-Frame-Options, aislamiento de origen, API sin caché | `test/headers.test.js`; CSP ejecutada en Chromium |
| PlacetaID | Login solo si la integración está completa, DNI y NIE, cookie de sesión común, registro con aceptación legal | `test/placetaid.test.js`, `test/placetaid-registration.test.js` |
| Diagnóstico | `/api/estado`: servicios listos y, para administración, qué falta | `test/estado.test.js` |
| Convocatorias de administración | Solo presidencia crea o cambia convocatorias que conceden administración | `test/permisos.test.js`; selector comprobado en Chromium |
| Motor de datos | Sondeo compartido, sin redibujar si nada cambia, pausa con pestaña oculta, estado de la interfaz conservado | Chromium: 12 peticiones en 17 s visible, 0 oculta; texto y desplegables conservados |
| Pruebas de selección | Corrección en el servidor, intentos solo de alta, fecha del servidor, micrófono permitido | `test/pruebas.test.js`, `test/records-api.test.js`; prueba hecha en Chromium con micrófono simulado |
| PlacetaOne | Conceptos de nómina por periodo; complemento al aprobar una tarea, idempotente | `test/placetaone.test.js`, `test/placetaone-api.test.js`; Chromium con PlacetaOne simulado |
| Visto bueno jurídico | Sin visto bueno del DIP de `PLACETAONE_DIP` no se registran complementos; firmado y auditado | `test/placetaone.test.js`, `test/placetaone-api.test.js`; Chromium |
| Experiencia móvil | Barra inferior, barra de aplicación, hoja «Más» con roles y cuenta | Capturas a 390 px y 1280 px |

## Pendiente

- **Ejecutar la migración** `20261116_seguridad_auditoria.sql` en Supabase de pruebas y comprobar el trigger de solo lectura y las funciones SQL. En este entorno no hay Postgres.
- **Probar con base de datos real** el cálculo de roles (`plazaRolesOf`), el archivo y la verificación. Hoy solo están probadas las funciones puras y los endpoints con base simulada.
- **Ejecutar la migración** `20261214_auditoria_lecturas.sql` para que las consultas al archivo queden en el registro. Hasta entonces el archivo funciona y el fallo de auditoría solo aparece en los logs.
- **Límite global en Vercel.** `/api/verificar` ya tiene un límite por instancia (30/min por IP); para un límite global hay que añadir una regla en el firewall de Vercel.
- **Configurar** `PLACETAID_CLIENT_SECRET`, `RSP_VERIFY_URL`, `RSP_API_KEY` y `NEXE_SIGNING_SECRET` en Vercel y comprobarlo en `/api/estado`. Sin RSP nadie puede firmar.
- **Probar el acceso real con PlacetaID** en el despliegue: aquí solo se ha probado con PlacetaID simulado.
- **Configurar PlacetaOne** en Vercel: `PLACETAONE_API_KEY`, `PLACETAONE_EMPRESA_ID` (`f9eca436-1a93-45b9-a78e-8836e86479f8`; a 15 de diciembre PlacetaOne sigue respondiendo «La empresa todavía no tiene entidad institucional: añade una cuenta de empresa», aunque la entidad ya tiene cuenta en el Banco: hay que revisar en PlacetaOne que esa cuenta esté asociada a la empresa como cuenta de empresa), `PLACETAONE_CIP` (`CIP-00000003`), `PLACETAONE_DIP` y, solo si PlacetaOne la exige, `PLACETAONE_UNIDAD` (responsable jurídico, que debe dar su visto bueno en Nexe). La autenticación por `X-API-Key` está comprobada contra one.laplaceta.org. Falta confirmar la moneda de los importes.
- **Revisar las plazas adjudicadas antes de este cambio**: quedaron a nombre de quien las adjudicó. Nóminas ya no depende de eso, pero conviene corregir `owner_id` en `nexe_documents` para `notas/%/res`.
- **Juntas y mandatos** (dos años, renovaciones anuales, avisos). No construido.
- **Departamentos y proyectos** con paneles propios y presupuestos. Solo tablas base.
- **Reuniones, convocatorias y actas.** No construido. El rol de secretaría ya tiene capacidad reservada para redactar actas.
- **Documentación y certificados.** No construido.
- **Recursos digitales.** No construido.
- **Economía interna y quema de Placetas.** Los complementos de tareas ya se registran en PlacetaOne; la quema de Placetas sigue sin construir. El artículo 29 del convenio exige revisión jurídica antes de activar cualquier complemento.
- **Formación e informes.** No construido.
- **Convenios anteriores.** Las aceptaciones sin recibo no pasan la validación nueva.
- **Revisión jurídica** del convenio (artículos 29, 41, 42 y 60).

## Decisiones que conviene revisar

- **El DIP de presidencia `23749931M` no pasa la comprobación de letra de control** (le correspondería la Q). La firma del convenio exige esa letra, así que presidencia no podría firmar. Hay que confirmar si los DIP siguen el algoritmo del DNI o corregir el DIP.

- **Administración concedida por plaza.** Resuelto: solo presidencia puede crear o cambiar convocatorias que conceden administración.
- **Administración lee todos los registros** a través de la API de documentos, igual que presidencia. El archivo de presidencia añade la vista ordenada por persona.
- **La firma del convenio es una firma electrónica interna**, no cualificada eIDAS. El CSV permite verificar que un documento es auténtico, pero no equivale a la firma manuscrita en registros públicos.
- **El CSV es público.** La verificación muestra nombre, cargo y fecha del firmante, nunca el DIP completo, la IP ni el navegador.
