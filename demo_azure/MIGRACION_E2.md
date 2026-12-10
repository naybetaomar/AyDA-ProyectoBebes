# La demo sobre el script de la Entrega 2

La base de datos de la demo ya **es** el script físico (`database/script.sql`), copiado tal cual, sin tocar ni una línea. Primero fue el de la E2 (64 tablas); desde el 10/12/2026 es el actualizado en la E3 con las decisiones del cliente (`Entrega3_GrupoBebes/entrega2_updated/`, 67 tablas). La API (`database/index.js`) y los datos de ejemplo se han reescrito para trabajar sobre él.

## Qué ha cambiado

| Fichero | Cambio |
|---|---|
| `database/script.sql` | Es el script físico del repositorio, idéntico byte a byte (ahora, el actualizado en la E3). |
| `database/dominio.js` (nuevo) | Reglas compartidas por la API y los datos de ejemplo: emisión, cobros y conciliación, saldo, configuración con vigencias, facturación recurrente, envíos y paquete contable. |
| `database/datos_base.js` (nuevo) | Datos mínimos al crear la base: los 5 usuarios demo, una entidad emisora **ficticia**, las series TB/TR, los impuestos, los rangos de tarifa, las plantillas, la regla de recordatorio, la configuración y las tareas del Planificador. |
| `database/seed.js` | Reescrito: 50 clientes con relación comercial, contactos, consentimientos y asignación, y facturas en todos los estados. Todo pasa por las mismas reglas que la API. |
| `database/index.js` | Reescrito sobre las tablas de la E2. Mantiene las mismas rutas y las mismas respuestas que espera la interfaz, y añade dos de consulta: `GET /api/tariff-ranges` y `GET /api/invoice-categories`. |
| `database/seguridad.js` | Usa `usuario` y `sesion` de la E2; las horas se guardan en UTC. |
| `frontend/src/main.ts` | El plan comercial y la revisión anual se eligen de una lista de rangos de tarifa. La factura tiene una sola categoría. La delegación caduca en una fecha (sin hora). La lista de facturas muestra los avisos «cobro excesivo» y «en disputa». |

Al arrancar, si el volumen todavía tiene la base antigua de la demo, se borra y se crea con el script de la E2 (solo había datos de prueba). Si queréis empezar de cero a mano: `make clean` y después `make build up seed`.

## Reglas de la E2 que ahora se cumplen de verdad (las comprueba la base de datos)

- **Factura emitida inalterable** (trigger): número, serie, periodo, PDF y hash se fijan en el mismo momento de la emisión. Después solo cambian los estados de cobro y envío, la disputa y el cobro excesivo.
- **Solo se borran borradores** (trigger). Una factura pendiente de aprobación se aprueba o se rechaza, no se borra.
- **Auditoría inalterable** (trigger): ni se modifica ni se borra. Por eso «Restablecer datos» vuelve a crear el esquema entero en lugar de vaciar las tablas.
- **Rectificativas**: van en su propia serie (TR). La original pasa a RECTIFICADA y el saldo se recalcula.
- **Periodo contable**: no se emite con fecha de un mes cerrado. Reabrirlo deja constancia en `reapertura_periodo`.
- **Un único responsable por cliente** en cada momento (EXCLUDE) y delegaciones con fecha de caducidad.
- **Cuatro ojos**: nadie aprueba su propia solicitud, y rechazar exige un comentario.
- **Cobro excesivo (A-28)**: solo se aplica a la factura lo que queda de saldo. El resto queda en el movimiento, marcado para revisión. Los cobros son idempotentes por movimiento.
- **Configuración con vigencias**: cambiar el umbral cierra el valor anterior y abre uno nuevo, de modo que queda el historial.

## Desviaciones y simplificaciones (para el apartado de implementación opcional)

| Tema | En el diseño (E2) | En la demo | Motivo |
|---|---|---|---|
| Token de sesión | `sesion` no fija cómo se identifica la sesión | Se añade la columna `sesion.token_hash` al arrancar (única ampliación del esquema) | Hace falta para localizar la sesión desde el navegador; el script no se edita. |
| Estado del cliente | No es una columna | Se deriva de la relación comercial y sus pausas (activo, pausado, baja solicitada…) | Es lo que dice el modelo. |
| Pausa reactivada el mismo día | `fecha_reactivacion > fecha_inicio` | Se elimina la pausa, porque no llegó a tener efecto | La restricción no admite una pausa de cero días. |
| Pausas a mitad de mes | Prorrateo por días de pausa | Un mes solo se omite si la pausa lo cubre entero | Simplificación de la demo. |
| Excepción sin prorrateo | Requiere una solicitud `EXCEPCION_PRORRATEO` | Se marca directamente desde la configuración recurrente | Simplificación de la demo. |
| Emisiones programadas, acciones masivas, anonimización | — | No crean `ejecucion_proceso` porque el script no tiene ese tipo; quedan en auditoría (las acciones masivas, como `tarea`) | Fidelidad al script. |
| Paquete contable | `ruta_zip` | Es un CSV con su hash; se genera por mes contable | Basta para la demo. |
| Envíos, cobros, copias de seguridad | Integraciones externas | Simulados: se registran como si hubieran ocurrido | Sin servicios externos en la demo. |
| Tablas sin uso en la demo | API externa, calendario laboral, tipos de cambio, informes programados, recuperación de contraseña | Existen, pero están vacías | Fuera del alcance de la demo. |

## Pruebas realizadas

- 118 comprobaciones de los flujos de escritura sobre el esquema de la E2, todas correctas. Cubren clientes, contactos, relación comercial, pausas, asignaciones y delegaciones; las facturas de principio a fin (borrador, emisión, PDF con hash, envío, cobro parcial y cobro excesivo, conciliación y deshacerla); las aprobaciones (por umbral y por descuento, con cuatro ojos), las rectificativas y las bajas contables; el cierre y la reapertura de periodos; el Planificador; los informes, los paquetes, la configuración, la revisión anual, la auditoría y la importación del CSV. También se comprueba que la base de datos rechaza modificar una factura emitida o borrar la auditoría.
- Barrido de los 3 roles por todas las rutas de consulta: mismos permisos que antes de la migración y ningún error 500.
- Recorridos en el navegador: inicio de sesión, cambio de identidad, relación comercial, revisión anual, delegación, crear, emitir, clasificar y cobrar una factura, conciliación, mensajes, configuración, restablecer datos y bloqueo de la cuenta. Sin errores en la consola.
