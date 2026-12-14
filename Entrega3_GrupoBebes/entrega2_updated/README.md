# Artefactos actualizados de las entregas 1 y 2

Esta carpeta contiene las versiones modificadas de los artefactos de la Entrega 1 actualizada y de la Entrega 2. Los cambios salen de las respuestas del cliente a las cuestiones pendientes: la defensa del póster y la sesión de laboratorio del 09/12/2026.

- **Estructura:** es la misma que en `Entrega2_GrupoBebes/`. Cada archivo de aquí sustituye al de la misma ruta allí.
- **Entrega 2 intacta:** la carpeta `Entrega2_GrupoBebes/` sigue siendo la Entrega 2 tal como se entregó, junto con su feedback.
- **Historial:** se conserva en Git. Para ver qué ha cambiado en un archivo, se compara con su original; por ejemplo, `git diff --no-index Entrega2_GrupoBebes/entrega2/diagramas/modelo_datos/script.sql Entrega3_GrupoBebes/entrega2_updated/entrega2/diagramas/modelo_datos/script.sql`.

## Comprobaciones

- **Script SQL:** `entrega2/diagramas/modelo_datos/script.sql` carga sin errores en PostgreSQL y pasa de 64 a 67 tablas. Las reglas nuevas se han probado directamente en la base de datos:
  - un segundo Superadministrador activo se rechaza, y la cesión en una transacción funciona;
  - nadie aprueba su propia petición de reasignación;
  - una devolución no puede superar lo que queda sin aplicar del cobro, ni ir en otra moneda;
  - una devolución ejecutada exige su identificador externo.
- **Contratos:** el script `revision_contratos.py` (en el repositorio, `Entrega2_GrupoBebes/entrega2/trabajo_interno/`), ejecutado sobre los diagramas actualizados, revisa 218 mensajes de 22 secuencias y no encuentra discrepancias (también tras añadir los patrones de la Entrega 3).
- **Diagramas:** todos se han vuelto a generar en PNG.

## Decisiones del cliente

| Cuestión | Decisión | Regla |
|---|---|---|
| Q-01 Umbral de aprobación | Importe máximo del total **o** porcentaje máximo de descuento, lo que se supere antes; los dos son configurables | RB-04 |
| Q-03 Envío masivo fallido | Reintento automático limitado, con esperas crecientes; cada intento queda registrado y, al agotarse, salta la alerta | RB-43 |
| Q-04 Permisos del suplente | Mientras dura la delegación, tiene las mismas capacidades que el titular | RB-44 |
| Q-05 Correo y WhatsApp | Envío real de correo con Twilio SendGrid, como un adaptador más; WhatsApp sigue simulado | — |
| Q-06 Plazos de conservación | Legislación española: 6 años para documentos contables y fiscales; los datos personales se bloquean y después se anonimizan | RB-45 |
| Q-07 Cambios de configuración | Solo afectan a lo nuevo; no se avisa a los usuarios | RB-46 |
| Q-08 Políticas de automatización | Son la programación de las tareas y las reglas de recordatorio; no hay nada más | — |
| Q-10 Reasignar clientes | La pide un Administrador y la aprueba otro Administrador o el Superadministrador; queda registrada | RB-41 |
| Q-11 Superadministrador único | Solo hay uno y sus solicitudes no necesitan aprobación | RB-04, RB-39 |
| Q-12 Importe cobrado de más | Se devuelve por el mismo medio de pago y a la misma cuenta (evita que el sistema sirva para blanquear dinero) | RB-40 |
| Q-13 Cambio de rol | Antes hay que cerrar o reasignar lo pendiente; el Superadministrador cede su rol y elige qué hace después | RB-42 |
| Primera versión | CU-12 (baja de cliente) y CU-53 (copias) pasan al núcleo | Apartado 1.4 |

## Registro de cambios

| Elemento | Cambio | Motivo | Impacto | Estado |
|---|---|---|---|---|
| `Especificacion Requisitos.md` | Apartado 1.4: CU-12 y CU-53 pasan al núcleo (de 27 a 29 casos). RB-04 y RB-39 reescritas; reglas nuevas RB-40 a RB-46. A-27, A-28 y el glosario («cobro excesivo») ya no dejan el sobrante pendiente. Las cuestiones Q-01, Q-03 a Q-08 y Q-10 a Q-13 quedan resueltas | Respuestas del cliente | Todas las cuestiones del cliente quedan cerradas | Aplicado |
| `Especificacion_casos_de_uso.md` | CU-35 FA-3 «Devolver el importe cobrado de más». CU-49 FA-2 «Ceder el rol de Superadministrador» y FE-4 «Pendientes sin cerrar». CU-50 FA-1 «Reasignar clientes con aprobación» y capacidades del suplente | Q-12, Q-13, Q-10, Q-04 | Nuevos flujos para el diseño de la interfaz y el manual | Aplicado |
| `Matriz_permisos.md` | La reasignación la pide un Administrador y la aprueba otro | Q-10 | — | Aplicado |
| Área 6, clases (`area6_1`, `area6_2`) | Clase nueva `Devolucion` y enumerado `EstadoDevolucion`; `MovimientoCobro.cuentaOrigen` y `solicitarDevolucion()`. Interfaz `EjecutorDevoluciones`, que implementan `AdaptadorStripe` y `AdaptadorBanco`. `ServicioCobros.devolverExcedente()`. `ResumenSaldo.saldoAFavor` pasa a `pendienteDevolver` | Q-12 | La devolución no guarda cuenta propia: toma el origen y la cuenta del movimiento, así que no se puede devolver a otra | Aplicado |
| Área 6, E-R y script | Tabla `devolucion` con disparador (misma moneda; no supera lo que queda sin aplicar) y columna `movimiento_cobro.cuenta_origen` | Q-12 | +1 tabla | Aplicado |
| Secuencias de CU-35 | Nueva `cu35_3_devolver_excedente`. Se actualizan las notas de `cu35_1`, `cu34` y `cu19_2` | Q-12 | Primera secuencia de la Entrega 3 | Aplicado |
| Área 4 (`area4_1`, `area4_2`, `er_area4`, script) | La solicitud del Superadministrador queda aprobada al crearla. El CHECK de cuatro ojos pasa a ser un disparador que exceptúa al Superadministrador | Q-11 | FR-74 se mantiene para los demás roles | Aplicado |
| Área 9, clases (`area9_1`, `area9_2`, `area9_3`) | Clase nueva `PeticionReasignacion` y enumerados `EstadoPeticion` y `DestinoTrasCesion`. `reasignarCliente()` se sustituye por `solicitarReasignacion()` y `resolverReasignacion()`. Operación nueva `cederSuperadministracion()`. Reglas de `cambiarRol()` y nota de la delegación | Q-10, Q-11, Q-13, Q-04 | El área 1 cambia la llamada de su acción masiva (`area1_2`) | Aplicado |
| Área 9, E-R y script | Tablas `peticion_reasignacion` y `peticion_reasignacion_cliente`. Exclusión diferible «un solo Superadministrador activo». Disparador que impide subir de rol a un Usuario operativo con clientes | Q-10, Q-11, Q-13 | +2 tablas | Aplicado |
| Área 3 (`area3_1`) y secuencias `cu15_1`, `cu15_2`, `cu19_1` | DTO nuevo `UmbralAprobacion` (importe y porcentaje de descuento). `requiereAprobacion()` y `superaUmbral()` lo reciben; las secuencias leen las dos claves de configuración | Q-01 | — | Aplicado |
| Área 5 (`area5_1`, `area5_2`, `er_area5`, script) | `AdaptadorSendGrid` (Adapter). `ServicioEnvio.reintentarEnviosFallidos()`. `Mensaje.proximoReintento` | Q-05, Q-03 | Cambiar de proveedor de correo no toca `ServicioEnvio` | Aplicado |
| Área 10 (`area10_1`, `area10_2`, script) | Claves nuevas de configuración. Tareas programadas `REINTENTO_ENVIOS` y `CONSERVACION_DATOS`. Un cambio de configuración no afecta a lo anterior | Q-03, Q-06, Q-07 | — | Aplicado |
| Área 1 (`area1_2`) | `aplicarPlazosConservacion()`, que lanza el planificador | Q-06 | — | Aplicado |
| `documentacion/*.md` | Textos y tablas de trazabilidad actualizados: devolución, cuatro ojos, reasignación, cesión y la secuencia nueva | Coherencia | — | Aplicado |
| Área 7 (`area7_2`) y secuencias `cu22`, `cu23_1`, `cu23_2` | Patrón Observer: `PublicadorEventos`, `EventoDominio`, `TipoEvento` y `ManejadorCambiosRol`. Nueva firma `alOcurrirEvento(evento : EventoDominio)` | PD-06 (`report/PatronesDiseno.md`) | Las notas de `area3_2`, `area5_2` y `area6_2` indican qué servicios escuchan | Aplicado |
| Área 3 (`area3_1` y nuevo `area3_3_patron_state`) | Patrón State del estado documental: `EstadoFactura` y sus cuatro estados; `Factura.estado()` | PD-07 | La tabla `factura` no cambia | Aplicado |
| Área 10 (`area10_2`) | Patrón Command: `Planificador.registrar()` y nota de los roles; las tareas concretas están en `sources/pd08_command_clases.puml` | PD-08 | — | Aplicado |
| `documentacion/diagrama_clases.md` y `diagramas_secuencia.md` | Apartado de patrones, eventos nuevos y significado de la flecha verde | PD-06 a PD-08 | — | Aplicado |

## Pendiente

- **Demo (`demo_azure`):** todavía no tiene la devolución, la cesión, la reasignación con aprobación ni SendGrid. Su script sigue siendo el de la Entrega 2.
- **Informe final de la Entrega 2:** no se regenera; estos cambios se documentan aquí, dentro de la Entrega 3.
