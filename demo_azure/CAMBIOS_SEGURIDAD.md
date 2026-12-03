# Cambios: inicio de sesión real y proxy de permisos

Objetivo: acercar la demo al diseño de la Entrega 2 (área 9, decisión «un único proxy decide quién puede hacer qué»). Antes, el navegador enviaba su rol en la cabecera `x-user-role` y, si no la enviaba, el servidor asumía **superadministrador**.

## Qué hace ahora

| Clase del diseño (E2) | Dónde está | Qué hace |
|---|---|---|
| `ServicioAcceso` | `database/seguridad.js` | Login con contraseña cifrada (scrypt). **A-07:** 5 fallos → cuenta bloqueada 15 min. **A-06:** la sesión caduca tras 30 min sin actividad. Cierre de sesión. |
| `ContextoSeguridad` | `request.solicitante` | El rol y el usuario salen de la sesión validada en el servidor, nunca de cabeceras del navegador. |
| `ControlAcceso` | `database/seguridad.js` | Tabla `OPERACIONES`: cada ruta de la API es una operación protegida con sus roles autorizados. |
| `ProxyPermisos` | `database/seguridad.js` | Se ejecuta **antes de todas las rutas `/api`**: valida la sesión, autoriza con `ControlAcceso` y deja en auditoría los accesos denegados (`ACCESO_DENEGADO`). Si una ruta no está en la tabla, se rechaza y se avisa al arrancar. |

Datos: se añaden a `usuario` las columnas `credencial_hash`, `intentos_fallidos` y `bloqueado_hasta`, y la tabla `sesion`, igual que en `er_area9` de la E2 (más `token_hash` para poder buscar la sesión). Se crean solas al arrancar.

Auditoría nueva: `INICIO_SESION`, `INICIO_SESION_FALLIDO`, `CUENTA_BLOQUEADA`, `ACCESO_CUENTA_BLOQUEADA`, `CIERRE_SESION`, `ACCESO_DENEGADO`.

## Permisos que antes no se comprobaban

Al pasar todas las rutas por la tabla de operaciones aparecieron huecos. Ahora:

| Operación | Antes | Ahora |
|---|---|---|
| Aprobar o rechazar solicitudes | Cualquier rol (un operativo podía aprobar por debajo del umbral) | Administrador y Superadministrador |
| Asignar / desasignar clientes | Cualquier rol | Administrador y Superadministrador |
| Crear delegaciones | Cualquier rol | Administrador y Superadministrador |
| Herramientas de demo (restaurar datos, importar CSV) | Cualquier rol | Superadministrador |

El resto de rutas mantiene exactamente los mismos permisos: se comprobaron las 38 consultas GET con los tres roles antes y después del cambio (114 combinaciones, sin diferencias).

## Archivos modificados

- `database/seguridad.js` (nuevo): las cuatro clases y la tabla de operaciones.
- `database/index.js`: instala el proxy al arrancar; `role()` y `userId()` leen la sesión en lugar de las cabeceras.
- `frontend/src/main.ts`: pantalla de login contra el servidor; el token va en la cabecera `Authorization`; «Cambiar identidad» inicia sesión con la cuenta elegida; botón de cerrar sesión; las descargas (PDF, CSV) envían la sesión; sin sesión no se muestran datos.
- `frontend/styles.css`: estilo del mensaje de error del login.
- `gateway/index.js` y `nginx/00-nginx.conf`: reenvían `Authorization` en lugar de `x-user-role` / `x-user-id`.
- `nginx/Dockerfile` y `.dockerignore`: el TypeScript se compila dentro de la imagen. Antes la imagen copiaba `frontend/dist/main.js`, que está en `.gitignore`, así que en un clon limpio del repositorio `make build` fallaba.
- `README.md`: cuentas de demostración y funcionamiento del login.

## Cómo se ha probado

Sin Docker (no disponible en el entorno de prueba): PostgreSQL 16, la API, el gateway y un servidor web en lugar de nginx.

- Login correcto e incorrecto; bloqueo al 5.º fallo; desbloqueo al pasar los 15 min; caducidad por inactividad.
- Sin sesión o con la cabecera `x-user-role` falsificada → 401.
- Las 38 consultas GET con los tres roles: mismos resultados que antes.
- Operaciones nuevas restringidas → 403 y registro `ACCESO_DENEGADO`.
- Navegador (Playwright): login, error, cambio de identidad, pestañas por rol, PDF de factura, CSV de auditoría, recarga con sesión, cierre de sesión, bloqueo y «Restaurar datos base».
- Pago repetido con la misma `Idempotency-Key` a través del gateway → `duplicate: true`.

**Pendiente:** `make rebuild` con Docker para confirmar las imágenes (sobre todo la nueva compilación del frontend en `nginx/Dockerfile`).

## Contraseña de demostración

Todas las cuentas de demostración usan `demo`. Las cuentas que no tienen contraseña (las del seed, las de «Restaurar datos base» o las creadas desde Usuarios) la reciben la primera vez que inician sesión. Es una facilidad de la demo, no del diseño.
