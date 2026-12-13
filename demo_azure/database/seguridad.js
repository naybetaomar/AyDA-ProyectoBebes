// Seguridad de Turbine: implementa las clases del área 9 del diseño de la Entrega 2
// (diagramas area9_2_patron_proxy_permisos y area9_4_acceso_y_copias).
//
//   ServicioAcceso   -> inicio de sesión, bloqueo A-07 (5 fallos = 15 min) y sesiones (A-06: 30 min sin actividad)
//   ContextoSeguridad-> quién hace la petición (request.solicitante); nunca se fía de cabeceras del navegador
//   ControlAcceso    -> decide si un rol puede ejecutar una OperacionProtegida
//   ProxyPermisos    -> punto único de control: se ejecuta antes de TODAS las rutas /api,
//                       autoriza con ControlAcceso y registra en auditoría los accesos denegados
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const AHORA = "(now() AT TIME ZONE 'UTC')"; // el script guarda TIMESTAMP en UTC

export const MAX_INTENTOS = 5;            // A-07
export const MINUTOS_BLOQUEO = 15;        // A-07
export const MINUTOS_INACTIVIDAD = 30;    // A-06
export const CLAVE_DEMO = 'demo';         // contraseña de las cuentas de demostración

const OP = 'operativo', AD = 'administrador', SA = 'superadministrador';
const TODOS = [OP, AD, SA], ADMIN = [AD, SA], SUPER = [SA];

// OperacionProtegida -> roles autorizados. Cada ruta de la API se asocia a una operación.
// Una ruta que no aparezca aquí se rechaza (el proxy falla cerrado) y se avisa al arrancar.
export const OPERACIONES = {
  'GET /api/auth/me': ['CONSULTAR_SESION', TODOS],
  'POST /api/auth/logout': ['CERRAR_SESION', TODOS],

  'GET /api/incidents': ['CONSULTAR_INCIDENCIAS', TODOS],
  'POST /api/incidents': ['CREAR_INCIDENCIA', TODOS],
  'POST /api/incidents/:id/close': ['CERRAR_INCIDENCIA', ADMIN],
  'GET /api/comments': ['CONSULTAR_COMENTARIOS', TODOS],
  'POST /api/comments': ['CREAR_COMENTARIO', TODOS],

  'GET /api/clients': ['CONSULTAR_CLIENTES', TODOS],
  'POST /api/clients': ['CREAR_CLIENTE', TODOS],
  'GET /api/clients/:id/contacts': ['CONSULTAR_CONTACTOS', TODOS],
  'POST /api/clients/:id/contacts': ['CREAR_CONTACTO', TODOS],
  'PUT /api/contacts/:id': ['ACTUALIZAR_CONTACTO', TODOS],
  'GET /api/clients/:id/commercial': ['CONSULTAR_RELACION_COMERCIAL', TODOS],
  'GET /api/clients/:id/history': ['CONSULTAR_HISTORIAL_CLIENTE', ADMIN],
  'POST /api/clients/:id/commercial': ['ACTUALIZAR_RELACION_COMERCIAL', TODOS],
  'GET /api/clients/:id/suspension': ['CONSULTAR_SUSPENSION', TODOS],
  'POST /api/clients/:id/pause': ['PAUSAR_SUSCRIPCION', TODOS],
  'POST /api/clients/:id/reactivate': ['REACTIVAR_SUSCRIPCION', TODOS],
  'POST /api/clients/:id/cancel': ['SOLICITAR_BAJA_CLIENTE', TODOS],
  'GET /api/clients/:id/recurring': ['CONSULTAR_FACTURACION_RECURRENTE', TODOS],
  'PUT /api/clients/:id/recurring': ['CONFIGURAR_FACTURACION_RECURRENTE', ADMIN],
  'POST /api/clients/:id/annual-review': ['REVISION_ANUAL_PLAN', ADMIN],
  'GET /api/annual-reviews': ['CONSULTAR_REVISIONES_ANUALES', ADMIN],
  'GET /api/tags': ['CONSULTAR_ETIQUETAS', TODOS],
  'POST /api/tags': ['CREAR_ETIQUETA', TODOS],
  'PUT /api/clients/:id/tags': ['ACTUALIZAR_ETIQUETAS_CLIENTE', TODOS],

  'GET /api/invoices': ['CONSULTAR_FACTURAS', TODOS],
  'POST /api/invoices': ['CREAR_FACTURA', TODOS],
  'PUT /api/invoices/:id/schedule': ['PROGRAMAR_EMISION_FACTURA', TODOS],
  'DELETE /api/invoices/:id/schedule': ['CANCELAR_PROGRAMACION_FACTURA', TODOS],
  'POST /api/invoices/:id/emit': ['EMITIR_FACTURA', TODOS],
  'DELETE /api/invoices/:id': ['BORRAR_BORRADOR', TODOS],
  'GET /api/invoices/:id/pdf': ['DESCARGAR_PDF_FACTURA', TODOS],
  'POST /api/invoices/:id/send': ['ENVIAR_FACTURA', TODOS],
  'POST /api/invoices/:id/remind': ['ENVIAR_RECORDATORIO', TODOS],
  'GET /api/notifications': ['CONSULTAR_AVISOS', TODOS],
  'POST /api/notifications/:id/:action': ['GESTIONAR_AVISO', TODOS],
  'POST /api/invoices/:id/pay': ['REGISTRAR_COBRO', TODOS],
  'PUT /api/invoices/:id/category': ['CLASIFICAR_FACTURA', TODOS],
  'POST /api/invoices/:id/dispute': ['MARCAR_FACTURA_EN_DISPUTA', ADMIN],
  'POST /api/invoices/:id/resolve-dispute': ['RESOLVER_DISPUTA_FACTURA', ADMIN],
  'POST /api/invoices/:id/write-off': ['SOLICITAR_BAJA_CONTABLE', ADMIN],
  'POST /api/invoices/:id/rectify': ['EMITIR_RECTIFICATIVA', ADMIN],
  'GET /api/invoices/:id/messages': ['CONSULTAR_MENSAJES_FACTURA', TODOS],
  'GET /api/balance/:invoiceId': ['CONSULTAR_SALDO', TODOS],

  'GET /api/reconciliation': ['CONSULTAR_CONCILIACION', ADMIN],
  'POST /api/reconciliation/:movementId/apply': ['CONCILIAR_COBRO', ADMIN],
  'POST /api/reconciliation/:conciliationId/undo': ['DESHACER_CONCILIACION', ADMIN],
  'POST /api/reconciliation/:movementId/refund': ['DEVOLVER_EXCEDENTE', ADMIN],   // CU-35 FA-3, Q-12, RB-40

  'GET /api/my-requests': ['CONSULTAR_MIS_SOLICITUDES', TODOS],
  'GET /api/approvals': ['CONSULTAR_APROBACIONES', ADMIN],
  'POST /api/approvals/:id/:decision': ['RESOLVER_SOLICITUD', ADMIN],

  'GET /api/messages': ['CONSULTAR_MENSAJES', TODOS],
  'GET /api/reminders': ['CONSULTAR_RECORDATORIOS', ADMIN],
  'PUT /api/reminders': ['ACTUALIZAR_RECORDATORIOS', SUPER],

  'GET /api/dashboard': ['CONSULTAR_PANEL', TODOS],
  'GET /api/workboard': ['CONSULTAR_TAREAS', TODOS],
  'GET /api/search': ['BUSCAR', TODOS],
  'GET /api/efficiency': ['CONSULTAR_EFICIENCIA', SUPER],
  'GET /api/reports': ['CONSULTAR_INFORMES', TODOS],
  'GET /api/reports/export.csv': ['EXPORTAR_INFORME_CSV', TODOS],
  'GET /api/reports/export.pdf': ['EXPORTAR_INFORME_PDF', TODOS],
  'GET /api/goals': ['CONSULTAR_OBJETIVOS', ADMIN],
  'PUT /api/goals': ['ACTUALIZAR_OBJETIVO_FACTURACION', ADMIN],
  'GET /api/accounting-periods': ['CONSULTAR_PERIODOS_CONTABLES', ADMIN],
  'POST /api/accounting-periods/:year/:month/close': ['CERRAR_PERIODO_CONTABLE', ADMIN],
  'POST /api/accounting-periods/:id/reopen': ['REABRIR_PERIODO_CONTABLE', SUPER],
  'GET /api/accounting-packages': ['CONSULTAR_PAQUETES_CONTABLES', ADMIN],
  'POST /api/accounting-packages': ['GENERAR_PAQUETE_CONTABLE', ADMIN],
  'GET /api/accounting-packages/:id.csv': ['DESCARGAR_PAQUETE_CONTABLE', ADMIN],

  'GET /api/users': ['CONSULTAR_USUARIOS', ADMIN],
  'POST /api/users': ['INVITAR_USUARIO', ADMIN],
  'PUT /api/users/:id/role': ['CAMBIAR_ROL', ADMIN],
  'POST /api/users/:id/deactivate': ['DESACTIVAR_USUARIO', ADMIN],
  'POST /api/users/cede-superadmin': ['CEDER_SUPERADMINISTRACION', SUPER],   // CU-49 FA-2, Q-13, RB-42
  'GET /api/assignments': ['CONSULTAR_ASIGNACIONES', TODOS],
  'GET /api/tariff-ranges': ['CONSULTAR_RANGOS_TARIFA', TODOS],
  'GET /api/invoice-categories': ['CONSULTAR_CATEGORIAS_FACTURA', TODOS],
  'PUT /api/clients/:id/assignment': ['ASIGNAR_CLIENTE', ADMIN],
  'DELETE /api/clients/:id/assignment/:usuarioId': ['DESASIGNAR_CLIENTE', ADMIN],
  'GET /api/reassignments': ['CONSULTAR_REASIGNACIONES', ADMIN],
  'POST /api/reassignments': ['SOLICITAR_REASIGNACION', ADMIN],                   // CU-50 FA-1, Q-10, RB-41
  'POST /api/reassignments/:id/:decision': ['RESOLVER_REASIGNACION', ADMIN],
  'GET /api/delegations': ['CONSULTAR_DELEGACIONES', TODOS],
  'POST /api/delegations': ['DELEGAR_CLIENTES', ADMIN],

  'GET /api/planner': ['CONSULTAR_PLANIFICADOR', ADMIN],
  'POST /api/planner/:task/run': ['LANZAR_TAREA', ADMIN],
  'GET /api/series': ['CONSULTAR_SERIES', SUPER],
  'PUT /api/series/:id': ['ACTUALIZAR_SERIE_FACTURACION', SUPER],
  'GET /api/config': ['CONSULTAR_CONFIGURACION', SUPER],
  'PUT /api/config/:key': ['ACTUALIZAR_CONFIGURACION', SUPER],
  'GET /api/alert-config': ['CONSULTAR_ALERTAS', SUPER],
  'PUT /api/alert-config': ['ACTUALIZAR_ALERTAS', SUPER],
  'GET /api/audit': ['CONSULTAR_AUDITORIA', SUPER],
  'GET /api/audit/export.csv': ['EXPORTAR_AUDITORIA_CSV', SUPER],

  // Herramientas de la demostración (no forman parte del diseño)
  'GET /api/demo/emulation-csv': ['DEMO_DESCARGAR_CSV', SUPER],
  'GET /api/demo/csv-preview': ['DEMO_PREVISUALIZAR_CSV', SUPER],
  'POST /api/demo/import-csv': ['DEMO_IMPORTAR_CSV', SUPER],
  'POST /api/demo/reset': ['DEMO_RESTABLECER_DATOS', SUPER]
};

// Rutas que no pasan por el proxy: todavía no hay solicitante (igual que en el diseño, el login va antes).
const RUTAS_PUBLICAS = new Set(['GET /api/health', 'POST /api/auth/login']);

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

export async function hashCredencial(clave) {
  const sal = crypto.randomBytes(16);
  const derivada = await scrypt(clave, sal, 32);
  return `scrypt$${sal.toString('hex')}$${derivada.toString('hex')}`;
}

async function verificarCredencial(clave, almacenada) {
  const [, salHex, hashHex] = String(almacenada || '').split('$');
  if (!salHex || !hashHex) return false;
  const derivada = await scrypt(clave, Buffer.from(salHex, 'hex'), 32);
  return crypto.timingSafeEqual(derivada, Buffer.from(hashHex, 'hex'));
}

class AccesoDenegado extends Error {
  constructor(message, statusCode = 403) { super(message); this.statusCode = statusCode; }
}

export class ServicioAcceso {
  constructor(pool, auditar) { this.pool = pool; this.auditar = auditar; }

  // El script de la E2 ya trae usuario.credencial_hash, intentos_fallidos, bloqueado_hasta y la tabla sesion.
  // Única ampliación de la demo: sesion.token_hash, para localizar la sesión a partir del token del navegador
  // (el diseño deja al ContextoSeguridad resolver el token; el script no fija cómo se guarda).
  async preparar(db = this.pool) {
    await db.query('ALTER TABLE sesion ADD COLUMN IF NOT EXISTS token_hash CHAR(64) UNIQUE');
  }

  async iniciarSesion(email, clave) {
    const correo = String(email || '').trim().toLowerCase();
    const resultado = await this.pool.query(`SELECT *, lower(rol) AS rol, (bloqueado_hasta IS NOT NULL AND bloqueado_hasta > ${AHORA}) AS bloqueado
      FROM usuario WHERE lower(email)=$1`, [correo]);
    const usuario = resultado.rows[0];
    // Mismo mensaje si el correo no existe o la clave es incorrecta: no se revela qué cuentas existen.
    if (!usuario || !usuario.activo) throw new AccesoDenegado('Correo o contraseña incorrectos', 401);

    if (usuario.bloqueado) {
      await this.auditar(usuario.id, 'ACCESO_CUENTA_BLOQUEADA', 'usuario');
      throw new AccesoDenegado(`Cuenta bloqueada por ${MAX_INTENTOS} intentos fallidos. Inténtalo de nuevo a las ${new Date(usuario.bloqueado_hasta).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })}.`, 423);
    }

    const correcta = await verificarCredencial(String(clave || ''), usuario.credencial_hash);
    if (!correcta) {
      const intentos = Number(usuario.intentos_fallidos || 0) + 1;
      if (intentos >= MAX_INTENTOS) {
        await this.pool.query(`UPDATE usuario SET intentos_fallidos=0, bloqueado_hasta=${AHORA} + make_interval(mins => $2) WHERE id=$1`, [usuario.id, MINUTOS_BLOQUEO]);
        await this.auditar(usuario.id, 'CUENTA_BLOQUEADA', 'usuario', null, { minutos: MINUTOS_BLOQUEO });
        throw new AccesoDenegado(`Cuenta bloqueada durante ${MINUTOS_BLOQUEO} minutos por ${MAX_INTENTOS} intentos fallidos.`, 423);
      }
      await this.pool.query('UPDATE usuario SET intentos_fallidos=$2, bloqueado_hasta=NULL WHERE id=$1', [usuario.id, intentos]);
      await this.auditar(usuario.id, 'INICIO_SESION_FALLIDO', 'usuario', null, { intento: intentos });
      // Mismo mensaje que para un correo inexistente, para no revelar qué cuentas existen.
      throw new AccesoDenegado('Correo o contraseña incorrectos', 401);
    }

    await this.pool.query('UPDATE usuario SET intentos_fallidos=0, bloqueado_hasta=NULL WHERE id=$1', [usuario.id]);
    const token = crypto.randomBytes(32).toString('hex');
    await this.pool.query(`INSERT INTO sesion(usuario_id, inicio, ultima_actividad, token_hash) VALUES ($1, ${AHORA}, ${AHORA}, $2)`, [usuario.id, hashToken(token)]);
    await this.auditar(usuario.id, 'INICIO_SESION', 'usuario');
    return { token, usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email, rol: usuario.rol } };
  }

  // Devuelve el solicitante de una sesión válida y renueva su actividad, o null.
  async validarSesion(token) {
    if (!token) return null;
    const resultado = await this.pool.query(`UPDATE sesion s SET ultima_actividad=${AHORA}
      FROM usuario u
      WHERE s.token_hash=$1 AND s.usuario_id=u.id AND s.cerrada_en IS NULL AND u.activo=true
        AND s.ultima_actividad > ${AHORA} - make_interval(mins => $2)
      RETURNING s.id AS sesion_id, u.id, u.nombre, u.email, lower(u.rol) AS rol`, [hashToken(token), MINUTOS_INACTIVIDAD]);
    return resultado.rows[0] || null;
  }

  async cerrarSesion(sesionId) {
    await this.pool.query(`UPDATE sesion SET cerrada_en=${AHORA} WHERE id=$1 AND cerrada_en IS NULL`, [sesionId]);
  }
}

export class ControlAcceso {
  operacionDe(metodo, ruta) {
    const entrada = OPERACIONES[`${metodo} ${ruta}`];
    return entrada ? { nombre: entrada[0], roles: entrada[1] } : null;
  }

  autorizar(solicitante, operacion) {
    if (!operacion) throw new AccesoDenegado('Operación no registrada en el control de acceso');
    if (!operacion.roles.includes(solicitante.rol)) throw new AccesoDenegado('Tu rol no permite realizar esta acción');
  }
}

export class ProxyPermisos {
  constructor(fastify, servicioAcceso, controlAcceso, auditar) {
    this.fastify = fastify; this.servicioAcceso = servicioAcceso; this.controlAcceso = controlAcceso; this.auditar = auditar;
  }

  instalar() {
    const { fastify } = this;
    fastify.decorateRequest('solicitante', null);

    // Comprobación al arrancar: toda ruta de la API debe tener su OperacionProtegida.
    fastify.addHook('onRoute', (opciones) => {
      const metodos = [].concat(opciones.method);
      for (const metodo of metodos) {
        const clave = `${metodo} ${opciones.url}`;
        if (metodo === 'HEAD' || !opciones.url.startsWith('/api/') || RUTAS_PUBLICAS.has(clave)) continue;
        if (!OPERACIONES[clave]) fastify.log.warn(`[ProxyPermisos] Ruta sin operación protegida (se rechazará): ${clave}`);
      }
    });

    // Punto único de control: se ejecuta antes de cualquier ruta /api.
    fastify.addHook('preHandler', async (request) => {
      const ruta = request.routeOptions?.url || request.url;
      const metodo = request.method === 'HEAD' ? 'GET' : request.method;
      if (!ruta.startsWith('/api/') || RUTAS_PUBLICAS.has(`${metodo} ${ruta}`)) return;

      const cabecera = String(request.headers.authorization || '');
      const token = cabecera.startsWith('Bearer ') ? cabecera.slice(7).trim() : '';
      const solicitante = await this.servicioAcceso.validarSesion(token);
      if (!solicitante) throw new AccesoDenegado('Sesión no iniciada o caducada. Vuelve a iniciar sesión.', 401);
      request.solicitante = solicitante; // ContextoSeguridad

      const operacion = this.controlAcceso.operacionDe(metodo, ruta);
      try {
        this.controlAcceso.autorizar(solicitante, operacion);
      } catch (error) {
        await this.auditar(solicitante.id, 'ACCESO_DENEGADO', 'operacion', null, { operacion: operacion?.nombre || `${metodo} ${ruta}`, rol: solicitante.rol });
        throw error;
      }
    });

    fastify.post('/api/auth/login', async (request) => this.servicioAcceso.iniciarSesion(request.body?.email, request.body?.password));
    fastify.get('/api/auth/me', async (request) => ({ usuario: { id: request.solicitante.id, nombre: request.solicitante.nombre, email: request.solicitante.email, rol: request.solicitante.rol } }));
    fastify.post('/api/auth/logout', async (request) => {
      await this.servicioAcceso.cerrarSesion(request.solicitante.sesion_id);
      await this.auditar(request.solicitante.id, 'CIERRE_SESION', 'usuario');
      return { ok: true };
    });
  }
}
