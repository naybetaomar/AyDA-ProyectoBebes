# Pruebas automáticas

105 pruebas en 5 ficheros, sin dependencias nuevas: usan el ejecutor de pruebas que trae Node (`node:test`). Cada fichero crea su **propia base de datos de prueba** (`turbine_test_…`) en el mismo PostgreSQL y la borra al terminar, así que **no tocan los datos de la demo**. Tardan unos 30 segundos.

## Cómo lanzarlas

Con la demo levantada (en WSL o en el servidor):

```bash
docker compose exec -T database npm test
```

Si todo va bien, al final verás `# fail 0`.

## Qué se prueba

| Fichero | Tipo | Qué comprueba |
|---|---|---|
| `database/tests/unitarias.test.js` | Unitarias (58) | Reglas de negocio una a una sobre el script físico actualizado en la E3: totales (500 facturas aleatorias que siempre cuadran), numeración correlativa, periodo cerrado, PDF y hash, rectificativas, los triggers (factura emitida inalterable, solo se borran borradores, auditoría inalterable, cuatro ojos, con la excepción del Superadministrador), cobros (parciales, idempotencia, cobro excesivo A-28, vencidas, deshacer), devoluciones de lo cobrado de más (misma cuenta de origen, límites, fallo del proveedor y reintento, y que la base de datos impida devolver de más o en otra moneda), usuarios (cambio de rol con pendientes, cesión del Superadministrador con sus tres destinos, nunca dos Superadministradores, reasignación pedida por un Administrador y aprobada o rechazada por otro, traslado de tareas e incidencias y avisos), correo con SendGrid (sin salir a internet: a quién se envía y quién lo recibe directamente, remitente, adjunto, rechazos, límite diario y que los datos de demostración no envíen nada), configuración con vigencias, un responsable por cliente, facturación recurrente (mes completo, prorrateo, excepción, pausa) y envíos. |
| `database/tests/api.test.js` | Integración (10) | La API completa como la usaría alguien de verdad, paso a paso: clientes, relación comercial, pausas, asignaciones (la reasignación pasa por aprobación) y delegaciones, facturas, cobros y conciliación, aprobaciones, rectificativas y bajas, incidencias, Planificador, periodos, informes, paquetes, configuración, usuarios, revisión anual, auditoría e importación del CSV, y lo que promete el manual de usuario: historial del cliente, recordatorio manual, baja con fecha, importe atípico y avisos. |
| `database/tests/casos.test.js` | Casos (9) | Todos los casos de cada operación: las rutas que no tenían prueba propia (aprobaciones, mis solicitudes, exportación de auditoría, suspensión, CSV de demostración, eficiencia, categorías, mensajes de una factura, Planificador, informes por fechas, series, recordatorios, edición de contactos, restablecer la demo) con su respuesta; **el alcance del Usuario operativo** pantalla a pantalla (solo ve y toca su cartera); los límites de clientes, contactos (varios por cliente; eliminar uno, pero nunca el de facturación ni uno con comunicaciones enviadas), pausas y bajas (duplicados, WhatsApp sin consentimiento, reactivar sin pausa, baja con fecha pasada…); el historial con sus cinco tipos y en orden; importe atípico (con y sin aviso), recordatorio manual (borrador, disputa, recordatorios pausados), emisión idempotente; reglas de recordatorio y avisos (generales, personales, resueltos); **recuperar la contraseña** (misma respuesta exista o no el correo, solo se guarda el SHA-256, 24 horas, máximo 3 enlaces por hora, enlace inventado, caducado o reutilizado, 5 usos simultáneos del mismo enlace, se cierran las sesiones y se desbloquea la cuenta, cuenta desactivada). |
| `database/tests/permisos.test.js` | Seguridad (5) | Todas las rutas con los 3 roles a partir de la matriz `OPERACIONES`: los roles no autorizados reciben 403 (y se audita); sin sesión, 401; ninguna consulta permitida da error 500; un operativo no puede ver ni tocar clientes fuera de su cartera. |
| `database/tests/locas.test.js` | «Locas» (23) | **Concurrencia**: 25 pagos simultáneos con la misma clave, 20 pagos distintos a la vez, 10 devoluciones simultáneas del mismo excedente (solo se devuelve una vez), 10 aprobaciones simultáneas de la misma reasignación (se aplica una vez), 5 cesiones simultáneas del Superadministrador (queda exactamente uno), 20 emisiones a la vez, 10 emisiones de la misma factura, aprobar y rechazar a la vez. **Ataques**: inyección SQL, identificadores raros en la URL, HTML malicioso. **Entradas absurdas**: importes no numéricos o gigantes, textos de 20.000 caracteres, emojis, caracteres nulos, fechas imposibles, JSON roto, cuerpos de 3 MB. **Sesiones**: tokens falsos, token tras cerrar sesión, cabeceras de rol falsas, fuerza bruta y que no se filtren hashes ni se revele qué correos existen. |

La regla de las pruebas locas: el servidor puede decir que no (4xx), pero **nunca debe romperse (5xx) ni dejar datos incoherentes**.

## Fallos que encontraron (y ya están corregidos)

| Fallo | Gravedad | Corrección |
|---|---|---|
| **Cobro por encima del total en pagos simultáneos**: con 20 pagos de 10 € a la vez, una factura de 121 € recibió 200 € aplicados. El saldo se calculaba en la misma consulta que bloqueaba la factura, con una «foto» anterior a los pagos que estaban entrando. | Alta | `dominio.js`: primero se bloquea la factura y después se calcula el saldo. Lo mismo en la conciliación manual. |
| **Pagos repetidos a la vez**: con la misma clave de idempotencia, algunos devolvían 409 en lugar de «duplicado». | Media | `index.js`: el choque con `uq_movimiento_externo` se trata como duplicado. |
| **Errores 500 con datos no válidos**: texto más largo que la columna, 30 de febrero, números desbordados, carácter nulo o un ID como `1'`. | Media | `index.js`: los errores de datos de PostgreSQL (código 22xxx) responden 422 con el motivo. |
| **XSS: HTML de los datos ejecutado en el navegador**: un cliente llamado `<img src=x onerror=…>` ejecutaba código al abrir el listado. En la demo pública podía robar la sesión de otros visitantes. | Alta | `frontend/src/main.ts`: todo texto que llega de la API se escapa en un único punto (`api()`), antes de pintarse. Comprobado en el navegador: el código ya no se ejecuta y se ve como texto. |
| **Un operativo veía todas las aprobaciones pendientes**: `GET /api/approvals` estaba abierta a todos los roles, aunque la interfaz solo la pide para la administración. | Media | `seguridad.js`: la ruta pasa a ser de Administrador (la del operativo es `GET /api/my-requests`, que solo devuelve las suyas). |

## Lo que no cubren

- **La interfaz en el navegador**: se ha probado con Playwright aparte (inicio de sesión, cambio de cuenta, flujos de facturas, XSS), pero esas pruebas no están en el repositorio porque necesitan un navegador instalado.
- **Carga sostenida** (cientos de usuarios a la vez durante minutos): no se ha medido. Para una demo académica no hace falta.
