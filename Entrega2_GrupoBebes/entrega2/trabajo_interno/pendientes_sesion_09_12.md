# Pendientes para la sesión del 09/12

Orden del día para hablar y decidir en la sesión de laboratorio. Las preguntas al cliente están aparte, en `cuestiones_pendientes_cliente.md`.

## Fechas de la Entrega 3

| Hito | Fecha |
|---|---|
| Sesión de laboratorio (decidir y repartir) | Miércoles 09/12 |
| **Entrega** | **Lunes 14/12 a las 23:59** (fecha definitiva) |
| Defensa | Miércoles 16/12 |

Entre la sesión y la entrega hay **5 días**, y la defensa es solo dos días después de entregar.

## 1. Cierre de la Entrega 2

Ya hecho (04/12), a falta de que lo revise el grupo:

- Feedback de la Entrega 2, puntos 1, 2 y 3, aplicados en `documentacion/` y en los diagramas. Resumen en `entrega2/cambios_entrega2.md`.
- Informe final regenerado (`informe-final/entrega2.md` y `.pdf`, 139 páginas) con un apartado 9 nuevo: «Cambios tras el feedback».
- Demo (`demo_azure`): 3 pruebas nuevas, 73 en total, todas pasan.

**A decidir:**

- [ ] ¿Alguien revisa el PDF regenerado antes de dar la Entrega 2 por cerrada?
- [ ] El punto 4 del feedback (Scrum) pasa a la Entrega 3 (ver apartado 3).

## 2. Cuestiones del cliente

Ver `cuestiones_pendientes_cliente.md`. Resumen:

- **Cerrada:** Q-12. El dinero cobrado de más se devuelve por el mismo medio de pago. **Falta aplicarla** a requisitos, diseño (área 6, nueva `Devolucion`) y demo.
- **Por cerrar:** Q-07 (alcance de un cambio de configuración), Q-10 (aprobar reasignaciones), Q-13 (cambio de rol), CU-12/CU-53 al núcleo, Q-01 (umbral), Q-03 (envío masivo fallido), Q-04 (permisos del suplente), Q-05 (datos de demo), Q-06 (plazos de conservación), Q-08 (políticas de automatización) y Q-11 (Superadministrador único).

**A decidir:**

- [ ] Qué respuestas sacamos de la defensa del póster y cuáles decide el equipo como supuesto.
- [ ] Quién pregunta al cliente o al profesorado las que no podamos decidir.

## 3. Entrega 3: diseño de la interfaz y documentación

Lo que pide la guía (apartado 8), con lo que ya tenemos y lo que falta.

| Artefacto | Lo que tenemos | Lo que falta | A decidir |
|---|---|---|---|
| **Informe Scrum** | Formato de las entregas 1 y 2 | El de este sprint, y el punto 4 del feedback de la E2 (etiquetado Scrum) | Quién lo lleva; cómo etiquetamos las tareas en el tablero |
| **Diseño o boceto de la interfaz** | La demo `demo_azure` funcionando (pantallas reales por rol) y capturas en Figma | Mapa de pantallas y navegación; relación pantalla ↔ caso de uso; decisiones de diseño (roles, permisos visibles, errores) | Herramienta (Figma, capturas de la demo o ambas); qué pantallas entran; esperar las instrucciones específicas |
| **Patrones de diseño** | Documentados en la E2: Factory Method, Adapter, Proxy y Facade. Comprometidos para la E3: Observer, State, Command y Strategy | Justificar y diagramar los cuatro nuevos (clases y, al menos, una secuencia de Observer); revisar si los de la E2 necesitan más justificación | Si van los cuatro o elegimos; un responsable por patrón |
| **Manual de usuario** | La demo como base para las capturas; pruebas automáticas con los errores que ve el usuario | Todo el manual: por rol y por operación principal (emitir, enviar, cobrar y conciliar, aprobar…) | Formato (documento con capturas, ¿vídeo?); reparto por áreas o por roles |
| **Implementación opcional con IA** | La demo: hecha con IA, desplegada en Azure y con 73 pruebas automáticas | Presentarla según las condiciones que fije el profesorado | Cómo la documentamos y la defendemos; qué ampliamos (por ejemplo, Q-12) |
| **Evaluación interna** | — | Método de las bolas | Cuándo la hacemos |

## 4. Pendientes técnicos (opcionales)

- **Escenarios de calidad solo diseñados** (EC-01, EC-04, EC-05, EC-09, EC-10, EC-11). Propuesta: comprobar en la demo EC-01 (recuperación tras una caída) y EC-09 (doble conciliación).
- **`GestorDocumentos`:** está repetido en los diagramas de las áreas 1 y 5. ¿Lo pasamos a un diagrama propio de infraestructura?
- **Azure:** activo hasta final de mes (crédito de estudiante), así que cubre la defensa del 16/12. Conviene comprobar el crédito que queda unos días antes.

## 5. Organización

- [ ] Reparto de tareas de la Entrega 3.
- [ ] Fechas internas. Propuesta: borrador de cada parte el sábado 12/12; revisión conjunta el domingo 13/12; montaje del PDF y entrega el lunes 14/12.
- [ ] Preparación de la defensa del 16/12: quién presenta cada parte y si se enseña la demo en directo.
- [ ] Próxima reunión.
