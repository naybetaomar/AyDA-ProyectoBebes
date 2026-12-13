> **Esta carpeta (`demo_azure`) es una versión independiente de la demo de Cristóbal (`demo`)**: funciona sobre el script físico (el de la Entrega 2, actualizado en la Entrega 3 con las decisiones del cliente), con inicio de sesión real y preparada para publicarse en Azure. Detalles en [MIGRACION_E2.md](MIGRACION_E2.md), [CAMBIOS_SEGURIDAD.md](CAMBIOS_SEGURIDAD.md) y [DESPLIEGUE_AZURE.md](DESPLIEGUE_AZURE.md). La carpeta `demo` se mantiene tal como la subió Cristóbal.

## Guía rápida

    Como gran parte del código de la demo ha sido generado con IA y no es 100 % fiable, NO recomiendo lanzar el proyecto en un entorno «personal». Es mejor montarse una máquina virtual con VirtualBox o VMware.

    Esta demo es una reconversión de otro proyecto que tenía con temática de juego online, así que, si veis cosas raras dentro del código que no tienen que ver con el proyecto, ignoradlas. En principio, no tenemos por qué enseñar código fuente en los pósteres.

	No está completo, pero teniendo en cuenta el poco tiempo que tenemos puede ser una base para llegar a la presentación con algo que llame la atención y marque la diferencia con la competencia


## Levantar el proyecto depende de tener


VIDEO DEMO (pasar adelante partes de instalación): [VIDEO DEMO](_assets/demo.mp4)


- Debian 12 o compatible. (No lo he probado en Windows pero también debería funcionar)
- Docker
- Docker Compose
- Node.js 22
- Make
- Git

El siguiente script instala esos programas automaticamente. Por supuesto tiene que tener permisos de ejecución
`./install-and-run.sh`

Una vez instalados los programas necesarios la aplicación se levanta con un `make build` y se "siembra" con más de datos ficticios con `make seed`

Si haceís modificaciones en el código será necesario ir haciendo `make rebuild`. Si veís que algo  modificado en el estilo no se refleja en la web al refrescar es que no se a compilado correctamente y hay que revisar los logs

Si no teneis reglas de cortafuegos raras la web se debería ver en `http://localhost:8080/`

Al final os debe quedar cada contenedor correctamente montado

![](_assets/8.png)

## Contenedores / Servicios
- ✔ Network demo_turbine-net : La red que comunica los contenedores
- ✔ Container turbine-postgres : La base de datos para persistencia
- ✔ Container turbine-api : Simula la API
- ✔ Container turbine-gateway : Es la entrada a la web, que gestiona las llamadas del Frontend
- ✔ Container turbine-nginx : Servidor web


### Makefile

| Target | Comando | ¿Qué hace? |
| --- | --- | --- |
| `all` | `make` | Ejecuta `build` y después `up`. |
| `build` | `docker compose build` | Construye las imágenes Docker. |
| `up` | `docker compose up -d` | Levanta los contenedores en segundo plano. |
| `down` | `docker compose down` | Detiene y elimina los contenedores y redes. |
| `re` | `down up` | Reinicia los contenedores. |
| `rebuild` | `down build up` | Detiene, reconstruye las imágenes y levanta los contenedores. |
| `clean` | `docker compose down -v` | Elimina contenedores, redes y volúmenes. |
| `status` | `docker compose ps -a` | Muestra el estado de todos los contenedores. |
| `seed` | `docker compose exec -T database npm run seed` | Ejecuta el script seed dentro del servicio database para rellenarlo con algunos datos ficticios. |

## Comentarios

- La generación de PDF debería funcionar, aunque el formato de la factura es muy básico.

![](_assets/7.png)

- Hay muchas funcionalidades que están «simuladas», es decir, solo aparece un mensaje indicando que se ha realizado la acción.

![](_assets/6.png)

- **Inicio de sesión real.** Al abrir la web se pide correo y contraseña. Cuentas de demostración (contraseña `demo`): `ana@turbine.local` (Superadministradora), `carlos@turbine.local` (Administrador), `laura@turbine.local`, `miguel@turbine.local` y `elena@turbine.local` (Operativos). Tras 5 intentos fallidos la cuenta se bloquea 15 minutos (A-07) y la sesión caduca a los 30 minutos sin actividad (A-06).
- Para cambiar de usuario está «Cambiar de cuenta» (arriba a la derecha): eliges la cuenta y escribes su contraseña. Al entrar con la nueva, la sesión anterior se cierra en el servidor. Desde ahí también se cierra la sesión.
- Los permisos los decide el servidor (`database/seguridad.js`, `ProxyPermisos`), no el navegador. Más detalle en [CAMBIOS_SEGURIDAD.md](CAMBIOS_SEGURIDAD.md).

![](_assets/5.png)

- La interfaz es bastante mejorable. El profe habló de algo llamado Figma.
El diseño responsive también es bastante mejorable. Podéis probar distintos comportamientos con las herramientas del navegador para ver cómo se adapta a la pantalla.

![](_assets/4.png)

### Pruebas automáticas

105 pruebas (unitarias, de integración, de casos, de permisos y «locas»: concurrencia, inyección SQL, XSS, entradas absurdas…). Se lanzan con `docker compose exec -T database npm test`. Detalle y fallos que encontraron: [PRUEBAS.md](PRUEBAS.md).

### Publicar la demo en internet

Guía paso a paso para dejarla accesible a cualquiera (Azure for Students, HTTPS, aviso de demostración y reinicio diario de los datos): [DESPLIEGUE_AZURE.md](DESPLIEGUE_AZURE.md).

### Base de datos

La base de datos es el **script físico actualizado en la Entrega 3** (`database/script.sql`, 67 tablas; es el mismo de `Entrega3_GrupoBebes/entrega2_updated/`). Al arrancar, si la base de datos todavía tiene el esquema antiguo (sin la tabla `devolucion`), se vuelve a crear sola con los datos de demostración.

**Devolver lo cobrado de más (Q-12, RB-40, CU-35 FA-3).** En *Cobros*, los cobros con dinero sin aplicar a ninguna factura muestran el botón **Devolver** (solo Administrador y Superadministrador). El dinero vuelve por el mismo medio y a la misma cuenta de la que vino (reembolso en la pasarela o transferencia al ordenante); no se puede elegir otra cuenta, para que la aplicación no sirva para mover dinero de un sitio a otro. El motivo es obligatorio, no se puede devolver más de lo que sobra y queda auditado. En el diálogo se puede simular que el proveedor rechace la devolución: queda como fallida, se avisa a los administradores y el importe sigue disponible para reintentar.

**Usuarios: cambio de rol, cesión y reasignación (Q-10, Q-11, Q-13; RB-39, RB-41, RB-42).**
- *Usuarios* muestra lo que cada uno tiene a su nombre (clientes, tareas e incidencias abiertas). No se cambia el rol de quien tiene tareas o incidencias abiertas, ni sube de Usuario operativo quien tiene clientes: el aviso dice qué falta.
- **Reasignar cartera** (o *Gestionar asignación* en un cliente que ya tiene responsable) crea una petición con motivo. La aprueba o rechaza otro Administrador o el Superadministrador en *Aprobaciones*; quien la pide no puede aprobarla. Al aprobarse pasan los clientes con sus tareas e incidencias abiertas, y se avisa al nuevo responsable, al anterior y a quien la pidió. Lo que pide el Superadministrador se aplica sin aprobación.
- El Superadministrador ya no es una cuenta protegida: deja de serlo con **Ceder mi rol**, eligiendo a un Administrador y qué hace él después (Administrador, Usuario operativo o dejar la aplicación, que desactiva su cuenta). Siempre queda exactamente uno; lo garantiza también la base de datos.
- En los datos de demostración hay una reasignación pendiente (Carlos pide pasar un cliente de Elena a Miguel) para aprobarla entrando como Ana.

**Correo real con SendGrid (Q-05, PD-03).** `database/correo.js` es el adaptador del canal de correo: sin configuración simula los envíos; con `SENDGRID_API_KEY`, `CORREO_REMITENTE` y `CORREO_DESTINO_DEMO` en el `.env` envía de verdad por SendGrid, con la factura en PDF adjunta, a la dirección de pruebas, o directamente al contacto si está en `CORREO_DESTINOS_PERMITIDOS` (por ejemplo, los correos del equipo). Los datos de demostración nunca envían correos y hay un máximo diario. Un rechazo de SendGrid deja la factura en «fallo de envío» y abre una incidencia (CU-28). Pasos en [DESPLIEGUE_AZURE.md](DESPLIEGUE_AZURE.md#5-bis-correo-real-con-sendgrid-opcional). Qué cambió en la API para usarlo y qué se ha simplificado: [MIGRACION_E2.md](MIGRACION_E2.md). Los estados se guardan en MAYÚSCULAS, como en el script (`EMITIDA`, `PAGADA`…).

Una vez rellenada con datos falsos, si queréis echar un ojo al contenido de las tablas, podéis usar: `docker compose exec postgres psql -U turbine -d turbine_billing`

![](_assets/3.png)

Después, podéis ver las tablas públicas disponibles con: `\dt public.*`

![](_assets/2.png)

Y podeís ir haciendo consultas o lo que queraís

`SELECT * FROM cliente LIMIT 10;`

![](_assets/1.png)

Estuve mirando la forma de subirlo online, pero es mucho lío. Al menos en los servicios gratuitos de publicación de webs dinámicas que he visto, no dejan montar el servidor como un servicio. Por lo tanto, hay que configurar un montón de variables de entorno. Lo mismo ocurre con la base de datos contenerizada.

Por no hablar de que cualquier modificación que no esté automatizada lleva un tiempo del que no disponemos.

De todas formas, sería un riesgo montarlo así, ya que los servicios Free suelen tener limitaciones de tráfico y demás que podrían darse en el momento de la presentación... o incluso podría fallar Internet.
