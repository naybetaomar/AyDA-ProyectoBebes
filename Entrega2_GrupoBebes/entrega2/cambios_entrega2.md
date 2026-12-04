# Cambios a partir del feedback de la Entrega 2

Cambios en el diseño de la Entrega 2 hechos a partir de su informe de feedback (nota 9,0). Se atienden los puntos 1, 2 y 3. El punto 4 (etiquetado Scrum) queda para la siguiente revisión.

Todos los cambios están aplicados a las fuentes (`documentacion/` y `diagramas/`). El informe consolidado (`informe-final/entrega2.md` y su PDF) **no** se ha regenerado todavía. Las cuestiones que siguen abiertas están al final.

## Punto 1: vista transversal de relaciones y dependencias entre áreas

| Elemento | Cambio | Motivo | Impacto | Estado |
|---|---|---|---|---|
| `diagramas/modelo_datos/er_0_relaciones_entre_areas.puml` (nuevo) | Diagrama con las 11 áreas como bloques y una flecha por cada clave foránea que cruza de un área a otra, con su nombre. Las claves de «quién lo hizo» hacia el área 9 van en una nota para no tapar el resto | Feedback: el modelo se leía área por área y faltaba una vista de conjunto de los datos | Se ve de un vistazo que el área 3 (facturación) es el centro y qué áreas dependen de cuáles | Aplicado |
| `modelo_datos.md`, apartado «Relaciones entre áreas» (nuevo) | Tabla con cada clave entre áreas (desde, columna, hacia, qué pasa al borrar, para qué) y su lectura: el área 3 como centro y los pares con claves en los dos sentidos (1 ↔ 3, 3 ↔ 4, 8 ↔ 9) | Mismo motivo | Sirve de índice para revisar el E-R de forma conjunta | Aplicado |
| `modelo_datos.md`, ejemplo «De un cobro a su factura» | Recorrido completo de un cobro (área 6) a su factura (área 3) a través de `conciliacion`, con una tabla que dice qué regla se comprueba en la base de datos, cuál en el servicio, por qué ahí y si la demo lo comprueba | Mismo motivo: un ejemplo concreto de relación entre áreas | Explica el reparto de reglas entre BD y lógica | Aplicado |
| `diagrama_clases.md`, apartado «Contratos entre áreas» (nuevo) | La regla de relación entre áreas (llamar al servicio para escribir, leer el dominio compartido sin modificarlo, avisar con eventos), una tabla de lo que ofrece cada servicio a otras áreas y quién lo usa, la tabla de eventos y las únicas lecturas directas de clases de otra área | Feedback: faltaba la vista transversal de **servicios**, no solo de datos | Los contratos se revisan juntos y no área por área | Aplicado |

## Punto 2: contratos y nombres de operaciones entre clases y secuencias

| Elemento | Cambio | Motivo | Impacto | Estado |
|---|---|---|---|---|
| `trabajo_interno/revision_contratos.py` (nuevo) | Script que recorre los 208 mensajes con forma de operación de las 21 secuencias y comprueba que la operación existe en la clase del participante, con el mismo número y tipo de argumentos. También compara cada interfaz de proxy con su servicio y las clases `<<referencia área N>>` con el área dueña | Feedback: revisar nombres y parámetros entre diagramas. Hacerlo a mano es poco fiable | Resultado final: 0 discrepancias. Se puede volver a ejecutar tras cada cambio | Aplicado |
| Escritura del estado de cobro (CU-19, CU-34, CU-35, tarea de vencimientos) | `ServicioCobros` ya no llama a `Factura.registrarEstadoCobro()` ni a `marcarCobroExcesivo()`: pide el cambio a `ServicioFacturacion`, que lo aplica y guarda el historial. Nuevas operaciones en `ServicioFacturacion` (área 3) y su referencia en el área 6. Cambian 5 secuencias | El área 5 ya lo hacía así con el estado de envío, y la arquitectura decía «ServicioCobros → ServicioFacturacion». Las secuencias contradecían la regla «una factura solo la modifica su área» | Un único punto de escritura de la factura | Aplicado |
| `ReceptorWebhooks` (área 6, nuevo) | Clase del componente que recibe el aviso de la pasarela, con `webhook()`. La secuencia de CU-34 la usa por su nombre | Era el único participante de las secuencias sin clase | La arquitectura y las clases nombran igual el receptor | Aplicado |
| Cifras del área 8 | Nuevas `ServicioFacturacion.consultarFacturasPeriodo()` y `ServicioCobros.consultarCobrosPeriodo()`, que devuelven DTO (`ResumenFactura`, nuevo `ResumenCobro`). `GeneradorPaqueteContable` recibe esos DTO en lugar de entidades de otras áreas | El área 8 «pedía datos» a las áreas 3 y 6 sin ninguna operación con nombre | Contrato explícito, coherente con «el área 8 no lee la BD de otras áreas» | Aplicado |
| `generarRecurrentes()` (CU-17) | Devuelve `ResultadoGeneracion` (facturas y fallos) en vez de solo las facturas. La secuencia muestra una transacción por configuración y `registrarFallo()` por cada fallo | Un fallo en una configuración no tenía cómo llegar a la `EjecucionProceso` (CU-56) | Contrato completo entre las áreas 3 y 10. También sirve al punto 3 | Aplicado |
| `diagrama_clases.md`, «Clases del dominio y mecanismos técnicos» | Tabla por área que separa las clases del dominio (con tabla), los mecanismos técnicos y patrones, y los DTO | Feedback: distinguir el modelo del negocio de la forma de coordinarlo | — | Aplicado |
| `diagramas_secuencia.md` | Tabla de CU-48 (condición, respuesta, efecto en los intentos y auditoría, en orden de comprobación) y tabla de las variantes de cada caso de uso con su situación de partida y su punto de decisión. Se actualizan los textos de CU-17, CU-34/35, CU-58, la tabla de trazabilidad y el apartado de consistencia | Feedback: hacer explícitas las condiciones de cada variante | — | Aplicado |

## Punto 3: escenarios de calidad observables

| Elemento | Cambio | Motivo | Impacto | Estado |
|---|---|---|---|---|
| `arquitectura.md`, «Escenarios de calidad verificables» (nuevo) | 19 escenarios (EC-01 a EC-19) de disponibilidad y recuperación, idempotencia, seguridad e integridad, y rendimiento. Cada uno tiene estímulo, respuesta, medida observable, responsable y estado: **diseñado** o **comprobado** (con el nombre de la prueba automática de la demo) | Feedback: los atributos de calidad decían cómo se logran, pero no cuándo se cumplen ni qué está verificado | 12 comprobados por pruebas que pasan; 1 medido a mano (rendimiento); 6 solo diseñados, con el motivo | Aplicado |
| `diagramas_secuencia.md`, «Repetir sin duplicar (idempotencia)» (nuevo) | Tabla de cada situación repetible, el mensaje o nota de la secuencia que lo muestra y qué lo garantiza | Mismo motivo, desde las secuencias | — | Aplicado |
| `cu58_enviar_solicitud_api.puml` | Si un sistema externo repite una solicitud de baja, la fachada encuentra la solicitud abierta y responde con ella sin crear otra tarea | Era la única entrada repetible sin protección frente a duplicados | EC-11 | Aplicado |
| `cu35_1_conciliar_manualmente.puml` | Nota sobre el índice único parcial que impide conciliar dos veces lo mismo | Hacer visible en la secuencia lo que ya garantizaba el E-R | EC-09 | Aplicado |
| Demo (`demo_azure`), pruebas nuevas | *Si una cuota falla, se deshace solo esa…* (EC-02), *una sesión caduca tras 30 minutos sin actividad…* (EC-14) y *el bloqueo por fuerza bruta se levanta solo al pasar los 15 minutos* (EC-13). Total: 73 pruebas, todas pasan | Convertir escenarios diseñados en comprobados | — | Aplicado |

## Cuestiones abiertas

- **Escenarios solo diseñados (EC-01, EC-04, EC-05, EC-09, EC-10, EC-11).** Para comprobarlos haría falta simular una caída del servidor, la API externa, el reenvío con el mismo mensaje y copias reales. Propuesta: añadir a la demo, en la Entrega 3, al menos la recuperación tras una caída (EC-01) y la doble conciliación (EC-09).
- **`GestorDocumentos`** se declara igual en los diagramas de las áreas 1 y 5. Es infraestructura compartida. ¿Se mueve a un diagrama propio?
- **Informe consolidado.** Hay que regenerar `informe-final/entrega2.md` y el PDF con estos cambios, o entregarlos como anexo.
