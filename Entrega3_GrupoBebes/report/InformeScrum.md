# Informe Scrum — Entrega 3
**Equipo:** Bebés · **Periodo:** 04/12/2026 – 14/12/2026 (sprint 5)

> **Versión 1.0** (14/12/2026).

## 1. Identificación del equipo
| Nombre y apellidos | Rol |
|---|---|
| Abdelnaybet Aomar Hamed | Scrum Master |
| Imad El Founti Chaib | Miembro del equipo |
| Luca Fernández Cordeiro | Miembro del equipo |
| Ana Guerrero Martín | Miembro del equipo |
| Guillermo Herrera Lozano | Miembro del equipo |
| Loraine Meijer Arboleda | Miembro del equipo |
| Cristóbal Jesús Subires Macías | Miembro del equipo |

**Organización del trabajo.** La Entrega 3 se ha trabajado en un solo sprint, el quinto del proyecto. Empezó el 04/12, el día que se recibieron los resultados de la Entrega 2, y termina con la entrega del 14/12.

- **Objetivo del sprint:**
  - aplicar el feedback de la Entrega 2;
  - cerrar las cuestiones pendientes con el cliente y llevar sus respuestas al diseño;
  - completar los patrones de diseño;
  - diseñar la interfaz en Figma y documentarla;
  - redactar el manual de usuario.
- **Implementación opcional:** se ha mantenido la demo web (`demo_azure`) al día con esas decisiones.

Herramientas: repositorio Git con la estructura de la plantilla, tablero Trello, Figma para los bocetos (plan Education), PlantUML y VS Code para los diagramas, y Discord y WhatsApp para el día a día. La demo usa además Docker, PostgreSQL, una máquina virtual de Azure y Twilio SendGrid para el correo.

## 2. Reuniones realizadas
| Fecha | Hora de inicio | Hora de fin | Participantes | Temas | Acuerdos |
|---|---|---|---|---|---|
| 09/12 | 10:45 | 12:30 | Todo el grupo | Resultado de la Entrega 2 y cambios que pedía el feedback; patrones de diseño que quedaban por definir y si eran factibles; cuestiones pendientes del cliente; envío de correos; entorno de Figma para los bocetos | Los cambios del feedback son sencillos y se aplican en este sprint. Se revisan los patrones restantes antes de definirlos. Se cierran las cuestiones pendientes del cliente (`cuestiones_pendientes_cliente.md`). Se usará una API de correo (Twilio SendGrid) para enviar correos reales. Los bocetos se hacen en Figma: se presenta el entorno al grupo y cada miembro diseña sus pantallas en escritorio y móvil. |

No hubo más reuniones en este sprint. El resto de dudas y cuestiones se resolvieron en el chat del grupo.

## 3. Estado del Product Backlog y tablero
**Tablero:** https://trello.com/b/kKiiBTri/proyecto-ayda-bebes

### Sprint 5: interfaz, patrones y documentación
- **Fechas:** del 04/12 al 14/12.
- **Objetivo:** el del apartado 1.
- **Completado:**
  - feedback de la Entrega 2;
  - cuestiones del cliente cerradas y aplicadas a los artefactos de la Entrega 2 (`entrega2_updated/`);
  - patrones PD-01 a PD-08;
  - diseño de la interfaz (catálogo, navegación, fichas de pantalla y usabilidad);
  - manual de usuario;
  - demo con las decisiones del cliente, correo real y la nueva interfaz;
  - bocetos de todas las pantallas en el estilo común y con las decisiones del 09/12, incluidas las tres nuevas (UI-17, UI-18 y UI-19).
- **Además:** la presentación para la defensa del 16/12, la documentación de la implementación opcional y este informe.

Las 19 tareas del sprint están completadas en el tablero:

![Lista «Quinto Sprint» del tablero con las tareas completadas (14/12/2026)](evidencias/sprint5_tablero.png)

## 4. Información de las tareas
El tablero recoge cada tarea con su fecha límite. El responsable, el milestone, la prioridad, la etiqueta de tipo y el estado de cada una se detallan en esta tabla:

| Tarea | Responsable | Milestone | Prioridad | Etiqueta de tipo | Descripción si necesaria | Estado |
|---|---|---|---|---|---|---|
| Ajustes en la Entrega 2 (feedback) | Todo el grupo | Entrega 3 | Alta | Corrección | Puntos 1 a 3; el punto 4 (Scrum) se aplica en este informe | Completado |
| Cerrar cuestiones del cliente | Todo el grupo | Entrega 3 | Alta | Análisis | Q-01, Q-03 a Q-08, Q-10, Q-11, Q-13 y la de la primera versión (CU-12 y CU-53) se cerraron en la reunión del 09/12; Q-12, en la defensa del póster; Q-02 y Q-09 ya estaban resueltas. Naybet las llevó después a requisitos, casos de uso, clases, E-R, script y secuencias (`entrega2_updated/`) | Completado |
| Implementación de nuevos patrones de diseño | Naybet | Entrega 3 | Alta | Diseño | PD-01 a PD-08, con diagramas de PD-06 a PD-08 | Completado |
| Bocetos 01 Inicio de sesión y 02 Panel principal | Naybet | Entrega 3 | Alta | Interfaz | Escritorio y móvil; versión final con el estilo común y las mejoras del 13/12 | Completado |
| Bocetos 04 Ficha del cliente, 05 Relación comercial y 06 Facturas | Imad | Entrega 3 | Alta | Interfaz | Escritorio y móvil; versión final con el estilo común y las mejoras del 13/12 | Completado |
| Bocetos 07 Nueva factura y 08 Detalle de factura | Luca | Entrega 3 | Alta | Interfaz | Escritorio y móvil; versión final con el estilo común y las mejoras del 13/12 | Completado |
| Bocetos 09 Incidencias y 10 Usuarios | Ana | Entrega 3 | Alta | Interfaz | Escritorio y móvil; versión final con el estilo común y las mejoras del 13/12 | Completado |
| Bocetos 03 Clientes, 11 Aprobaciones y 12 Mensajes | Guillermo | Entrega 3 | Alta | Interfaz | Escritorio y móvil; versión final con el estilo común y las mejoras del 13/12 | Completado |
| Bocetos 13 Cobros y 14 Configuración | Loraine | Entrega 3 | Alta | Interfaz | Escritorio y móvil; versión final con el estilo común y las mejoras del 13/12 | Completado |
| Bocetos 15 Cambiar de cuenta y 16 Mi cartera | Cristóbal | Entrega 3 | Alta | Interfaz | Escritorio y móvil; diseñados en un archivo propio (ver apartado 5) y llevados a la versión final con el estilo común y las mejoras del 13/12 | Completado |
| Bocetos UI-17, UI-18 y UI-19 | Naybet | Entrega 3 | Alta | Interfaz | Devolver excedente, ceder el rol (con su confirmación) y pedir reasignación, en escritorio y móvil; la demo se adaptó a ellos | Completado |
| Diseño de interfaz (`DisenoInterfaz.md`) | Naybet | Entrega 3 | Alta | Documentación | Actualizado con los bocetos definitivos | Completado |
| Manual de usuario | Naybet | Entrega 3 | Alta | Documentación | Con capturas de la demo en escritorio y móvil | Completado |
| Mejoras en la demo | Todo el grupo | Entrega 3 | Media | Implementación | Decisiones del cliente (devolución, reasignación con aprobación y cesión del rol), correo real con SendGrid solo a direcciones permitidas, y nueva interfaz con el estilo de la versión 2 de los bocetos, con las pruebas y los comentarios del grupo (botones de pausa, historial del cliente, contactos) | Completado |
| Pruebas unitarias en la aplicación | Naybet | Entrega 3 | Alta | Pruebas | Batería de pruebas automáticas de la demo: unitarias, de integración, de permisos y «locas» (concurrencia, ataques y datos absurdos). Pasó de más de 70 al inicio del sprint a 105 al final, con las pruebas de las funciones nuevas y de todos los casos de cada operación | Completado |
| Testeo de funciones básicas de la demo | Todo el grupo | Entrega 3 | Media | Pruebas | Recorridos a mano por las funciones principales, también con personas ajenas a la asignatura sin conocimientos de informática | Completado |
| Documentar la implementación opcional | Naybet | Entrega 3 | Media | Documentación | El apartado 3 (uso de la IA) se completó con la información del grupo | Completado |
| Informe Scrum | Naybet | Entrega 3 | Alta | Documentación | Markdown y PDF | Completado |
| Terminar presentación | Loraine | Defensa (16/12) | Alta | Presentación | Diapositivas para la defensa de la Entrega 3; terminadas el 14/12, antes del plazo del 15/12 (el día antes de la sesión) | Completado |

## 5. Problemas y riesgos
| Sprint | Problema o riesgo | Impacto | Solución aplicada | Estado |
|---|---|---|---|---|
| 5 | La fecha de entrega se movió del 11/12 al 14/12 | Hubo que replanificar el sprint | Se ajustó el plan a la nueva fecha | Cerrado |
| 5 | Varias cuestiones del cliente seguían abiertas al empezar el sprint | Bloqueaban parte del diseño y de los bocetos | Se cerraron en la reunión del 09/12 y se aplicaron enseguida a los artefactos | Cerrado |
| 5 | Cristóbal no puede editar el archivo de Figma: su verificación de estudiante lleva días sin confirmarse | Retrasa sus pantallas | Diseña en un archivo propio con el tablero exportado como referencia, y se incorporan sus SVG al tablero común; el 13/12 sus pantallas quedaron en la versión 2 con el estilo común | Cerrado |
| 5 | Los bocetos aún no recogen las decisiones del 09/12 y las tres pantallas nuevas (UI-17 a UI-19) no tenían boceto | Diferencias entre los documentos y los bocetos | UI-17 a UI-19 se dibujaron el 13/12, y ese mismo día se incorporaron las versiones definitivas de UI-03 y UI-10 a UI-13 y la versión 2 del resto, con lo que todos los bocetos tienen el mismo estilo. Esa tarde el grupo añadió a los bocetos todo lo que faltaba de las decisiones del 09/12; los valores de ejemplo que no fija ningún documento están señalados en `DisenoInterfaz.md` (apartado 7) | Cerrado |
| 5 | Al actualizar el esquema, la demo publicada en Azure se quedó sin datos de demostración | La demo estuvo vacía unos minutos | Se recargaron los datos y se corrigió el arranque para que los recargue solo | Cerrado |
| 5 | La demo y los bocetos difieren en algunas pantallas | Confusión al compararlos | Se adaptó la demo a la versión 2 de los bocetos y las diferencias que quedan están documentadas en `ImplementacionOpcional.md` | Cerrado |

## 6. Revisión y retrospectiva
- **Resultados conseguidos:** el feedback de la Entrega 2 está aplicado. Las cuestiones del cliente están cerradas y llevadas al diseño. Los patrones, el diseño de la interfaz y el manual están redactados. Los bocetos definitivos de las 19 pantallas, en escritorio y móvil, recogen todas las decisiones del cliente y están en Figma con su archivo editable, y la demo pública incluye esas decisiones y el estilo de los bocetos.
- **Problemas encontrados:** dependencia de las respuestas del cliente hasta mitad del sprint y el acceso a Figma de un miembro debido a que no le habilitaban la versión de estudiantes.
- **Qué ha funcionado bien:** cerrar las cuestiones pendientes del cliente en una sola reunión con todo el grupo. Probar la demo con personas ajenas a la asignatura y sin conocimientos de informática, que miran la aplicación como lo haría un usuario real. Repartir los bocetos por pantallas con escritorio y móvil para cada persona. Revisar los documentos contra los bocetos y la demo, lo que encontró incoherencias antes de entregar.
- **Qué debería mejorarse:** comprobar al principio del sprint que todos tienen acceso a las herramientas. Asignar desde el reparto las pantallas que nacen de decisiones nuevas. Fijar una fecha intermedia para tener los bocetos definitivos antes de redactar la documentación que depende de ellos.
- **Acciones de mejora y trabajo pendiente:** preparar la defensa del 16/12. En próximos trabajos, comprobar los accesos a las herramientas el primer día y fijar desde el principio la fecha de los bocetos definitivos.
