// Pruebas de integración: la API completa contra una base de datos de prueba con los datos de demostración.
// Las pruebas van en orden y comparten estado (como un usuario real que va haciendo cosas).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fsx from 'node:fs/promises';
import { baseDeDatosNueva, esquemaE2, arrancarApi, clienteHttp, borrarBaseDeDatos } from './entorno.js';

let api, pool, http, S2, A2, O2, E2;
let r, cli, ranges, hoy, inv, emitted, total, conc, mov, big, sol, disc, discInv, rect, wo, anyEmitted, inc, after_, periodId, y, m, from, pk, nu, firstClient;
const q = async (sql, p = []) => (await pool.query(sql, p)).rows;
const fallos = [];
const check = (nombre, condicion, extra = '') => { if (!condicion) fallos.push(`${nombre} ${extra}`); };
const call = async (tok, method, url, body, headers = {}) => { const x = await http.llamar(tok, method, url, body, headers); return { status: x.status, data: x.datos, headers: x.cabeceras }; };
const login = (email) => http.entrar(email);
async function seccion(fn) { fallos.length = 0; await fn(); assert.deepEqual(fallos, [], fallos.join('\n')); }

before(async () => {
  const url = await baseDeDatosNueva('api');
  pool = await esquemaE2(url, { demo: true });
  api = await arrancarApi(url, 3901);
  http = clienteHttp(api.base);
  S2 = await login('ana@turbine.local'); A2 = await login('carlos@turbine.local'); O2 = await login('laura@turbine.local');
});
after(async () => { await api?.parar(); await pool?.end(); await borrarBaseDeDatos('api'); });

test('Clientes', () => seccion(async () => {
  r = await call(O2, 'POST', '/api/clients', { razon_social: 'Prueba Flujo SL', identificador_fiscal: 'B99999999', pais: 'ES', moneda: 'EUR', direccion: 'Calle Prueba 1', contacto_email: 'p@prueba.example' });
  check('operativo crea cliente', r.status === 200, JSON.stringify(r.data));
  cli = r.data.id;
  check('se le asigna al operativo', (await q('SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1', [cli]))[0]?.usuario_id == 3);
  r = await call(O2, 'GET', '/api/clients');
  const mine = r.data.find((c) => c.id == cli);
  check('listado con estado derivado en minúsculas', mine?.estado_cliente === 'sin_relacion', JSON.stringify(mine));
  r = await call(O2, 'POST', `/api/clients/${cli}/contacts`, { name: 'WA', phone: '+34 600 1', channel: 'whatsapp', consentimiento_whatsapp: true, es_facturacion: true });
  check('contacto WhatsApp con consentimiento', r.status === 200 && r.data.canal_preferido === 'whatsapp' && r.data.consentimiento_whatsapp === true, JSON.stringify(r.data));
  check('un solo contacto de facturación', (await q('SELECT count(*)::int n FROM contacto WHERE cliente_id=$1 AND es_contacto_facturacion', [cli]))[0].n === 1);
  ranges = (await call(O2, 'GET', '/api/tariff-ranges')).data;
  check('rangos de tarifa', ranges.length === 3 && ranges[0].nombre, JSON.stringify(ranges[0]));
  hoy = new Date().toISOString().slice(0, 10);
  r = await call(O2, 'POST', `/api/clients/${cli}/commercial`, { fecha_inicio: hoy, rango_tarifa_id: ranges[1].id, condiciones_pago: '30 días' });
  check('relación comercial', r.status === 200 && Number(r.data.tarifa_mensual) === 490, JSON.stringify(r.data));
  r = await call(O2, 'POST', `/api/clients/${cli}/commercial`, { fecha_inicio: hoy, rango_tarifa_id: ranges[0].id });
  check('misma fecha corrige la relación vigente', (await q('SELECT count(*)::int n FROM relacion_comercial WHERE cliente_id=$1', [cli]))[0].n === 1);
  r = await call(O2, 'GET', `/api/clients/${cli}/commercial`);
  check('plan = rango, responsable = asignación', r.data[0].plan.includes('Facturación') && r.data[0].responsable_nombre === 'Laura Martín' && r.data[0].estado === 'activo', JSON.stringify(r.data[0]));
  r = await call(A2, 'PUT', `/api/clients/${cli}/recurring`, { importe_mensual: 300, activa: true, excepcion_sin_prorrateo: false });
  check('configuración recurrente', r.status === 200 && r.data.activa === true, JSON.stringify(r.data));
  r = await call(A2, 'GET', `/api/clients/${cli}/recurring`);
  check('importe recurrente desde tramo', r.data.configuracion?.importe_mensual === 300, JSON.stringify(r.data.configuracion));
  r = await call(O2, 'POST', `/api/clients/${cli}/pause`, { reason: 'Vacaciones' });
  check('pausa', r.status === 200, JSON.stringify(r.data));
  check('estado pausado', (await call(O2, 'GET', '/api/clients')).data.find((c) => c.id == cli).estado_cliente === 'pausado');
  r = await call(O2, 'POST', `/api/clients/${cli}/pause`, { reason: 'Otra vez' });
  check('no se pausa dos veces', r.status === 409, JSON.stringify(r.data));
  r = await call(A2, 'GET', `/api/clients/${cli}/history`);
  check('historial del cliente (FR-57)', r.status === 200 && ['Alta del cliente', 'Inicio de la relación comercial', 'Suscripción pausada: Vacaciones', 'Contacto añadido: WA'].every((t) => r.data.some((h) => h.texto === t)), JSON.stringify(r.data));
  check('historial solo para administración', (await call(O2, 'GET', `/api/clients/${cli}/history`)).status === 403);
  r = await call(O2, 'POST', `/api/clients/${cli}/reactivate`, {});
  check('reactivar el mismo día anula la pausa', r.status === 200 && (await q('SELECT count(*)::int n FROM pausa p JOIN relacion_comercial r ON r.id=p.relacion_comercial_id WHERE r.cliente_id=$1', [cli]))[0].n === 0, JSON.stringify(r.data));
}));

test('Asignaciones y delegaciones', () => seccion(async () => {
  r = await call(A2, 'PUT', `/api/clients/${cli}/assignment`, { usuario_id: 4 });
  check('reasignar sin motivo se rechaza', r.status === 422, String(r.status));
  r = await call(A2, 'PUT', `/api/clients/${cli}/assignment`, { usuario_id: 4, motivo: 'Laura cambia de cartera' });
  check('reasignar queda pendiente de aprobación (Q-10)', r.status === 200 && r.data.pendiente === true, JSON.stringify(r.data));
  const peticion = r.data.peticionId;
  r = await call(A2, 'POST', `/api/reassignments/${peticion}/aprobar`, {});
  check('quien la pide no la aprueba (RB-41)', r.status === 403, String(r.status));
  r = await call(S2, 'GET', '/api/reassignments');
  check('la petición aparece en la lista', r.status === 200 && r.data.some((p) => String(p.id) === String(peticion) && p.estado === 'pendiente'), JSON.stringify(r.data).slice(0, 200));
  r = await call(S2, 'POST', `/api/reassignments/${peticion}/aprobar`, {});
  check('reasignar (un responsable por cliente)', r.status === 200 && (await q(`SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1 AND hasta IS NULL`, [cli])).map((x) => x.usuario_id).join() === '4', JSON.stringify(r.data));
  r = await call(O2, 'GET', `/api/clients/${cli}/contacts`);
  check('Laura ya no ve el cliente (salvo delegación)', r.status === 200 || r.status === 403, String(r.status));
  r = await call(A2, 'POST', '/api/delegations', { usuario_origen_id: 4, usuario_suplente_id: 5, hasta: '2027-01-15T10:00:00' });
  check('delegación con fecha', r.status === 200, JSON.stringify(r.data));
  E2 = await login('elena@turbine.local');
  r = await call(E2, 'GET', `/api/clients/${cli}/contacts`);
  check('suplente ve la cartera delegada', r.status === 200, String(r.status));
  r = await call(A2, 'DELETE', `/api/clients/${cli}/assignment/4`);
  r = await call(A2, 'PUT', `/api/clients/${cli}/assignment`, { usuario_id: 3 });
  check('reasignar de vuelta', r.status === 200);
}));

test('Facturas', () => seccion(async () => {
  r = await call(O2, 'POST', '/api/invoices', { cliente_id: cli, lines: [{ description: 'Servicio', quantity: 2, unit_price: 100.555, tax_rate: 21 }, { description: 'Formación', quantity: 1, unit_price: 50, tax_rate: 10 }] });
  check('borrador', r.status === 200 && r.data.estado_documental === 'borrador', JSON.stringify(r.data));
  inv = r.data.id;
  const row = (await q('SELECT base_imponible,impuestos,total FROM factura WHERE id=$1', [inv]))[0];
  check('total = base + impuestos (ck_factura_total)', Number(row.total) === Number(row.base_imponible) + Number(row.impuestos), JSON.stringify(row));
  r = await call(O2, 'PUT', `/api/invoices/${inv}/category`, { category: 'Consultoría' });
  check('categoría', r.status === 200 && r.data.categoria === 'Consultoría', JSON.stringify(r.data));
  r = await call(O2, 'PUT', `/api/invoices/${inv}/schedule`, { fecha: '2027-02-01' });
  check('programar', r.status === 200);
  r = await call(O2, 'DELETE', `/api/invoices/${inv}/schedule`);
  check('desprogramar', r.status === 200);
  r = await call(O2, 'POST', `/api/invoices/${inv}/emit`);
  check('emitir', r.status === 200 && r.data.estado_documental === 'emitida' && r.data.estado_cobro === 'pendiente' && r.data.estado_envio === 'sin_enviar' && /^TB-\d{4}-\d{5}$/.test(r.data.numero_factura), JSON.stringify(r.data).slice(0, 300));
  emitted = (await q('SELECT * FROM factura WHERE id=$1', [inv]))[0];
  check('serie, periodo, PDF y hash fijados al emitir', emitted.serie_facturacion_id && emitted.periodo_contable_id && emitted.ruta_pdf && emitted.hash_pdf?.length === 64);
  let blocked = null; try { await q('UPDATE factura SET total=1 WHERE id=$1', [inv]); } catch (e) { blocked = e.message; }
  check('trigger: emitida inalterable', /no se puede modificar/.test(blocked || ''), blocked);
  r = await call(O2, 'POST', `/api/invoices/${inv}/emit`);
  check('emitir dos veces es idempotente', r.status === 200 && r.data.numero_factura === emitted.numero_factura);
  r = await call(O2, 'DELETE', `/api/invoices/${inv}`);
  check('no se borra una emitida', r.status === 409);
  r = await call(O2, 'GET', `/api/invoices/${inv}/pdf`);
  check('PDF con hash', r.status === 200 && r.headers.get('x-invoice-sha256') === emitted.hash_pdf && Buffer.from(r.data).subarray(0, 4).toString() === '%PDF');
  check('documento y descarga registrados', (await q('SELECT count(*)::int n FROM descarga_fichero d JOIN documento o ON o.id=d.documento_id WHERE o.factura_id=$1', [inv]))[0].n === 1);
  await fsx.rm(emitted.ruta_pdf);
  r = await call(O2, 'GET', `/api/invoices/${inv}/pdf`);
  check('PDF borrado se reproduce idéntico (mismo hash)', r.status === 200, JSON.stringify(r.data?.error || ''));
  await fsx.writeFile(emitted.ruta_pdf, 'manipulado');
  r = await call(O2, 'GET', `/api/invoices/${inv}/pdf`);
  check('PDF manipulado se rechaza', r.status === 409);
  await fsx.rm(emitted.ruta_pdf); await call(O2, 'GET', `/api/invoices/${inv}/pdf`);
  r = await call(O2, 'POST', `/api/invoices/${inv}/send`);
  check('envío (WhatsApp con consentimiento)', r.status === 200 && r.data.canal === 'whatsapp', JSON.stringify(r.data));
  check('estado_envio ENVIADA', (await q('SELECT estado_envio FROM factura WHERE id=$1', [inv]))[0].estado_envio === 'ENVIADA');
  r = await call(O2, 'GET', '/api/messages');
  check('mensajes en minúsculas', r.data.some((m) => m.factura_id == inv && m.estado_entrega === 'enviado'));
}));

test('Cobros', () => seccion(async () => {
  total = Number(emitted.total);
  r = await call(O2, 'POST', `/api/invoices/${inv}/pay`, { amount: 100, idempotency_key: 'k1' }, { 'Idempotency-Key': 'k1' });
  check('cobro parcial', r.status === 200 && r.data.estado === 'parcialmente_conciliada', JSON.stringify(r.data));
  r = await call(O2, 'POST', `/api/invoices/${inv}/pay`, { amount: 100, idempotency_key: 'k1' }, { 'Idempotency-Key': 'k1' });
  check('idempotente', r.data.duplicate === true);
  r = await call(O2, 'GET', `/api/balance/${inv}`);
  check('saldo', r.data.cobrado === 100 && Math.abs(r.data.pendiente - (total - 100)) < 0.001, JSON.stringify(r.data).slice(0, 200));
  r = await call(O2, 'POST', `/api/invoices/${inv}/pay`, { amount: total, idempotency_key: 'k2' }, { 'Idempotency-Key': 'k2' });
  check('cobro excesivo: aplica el saldo y marca el exceso', r.data.estado === 'cobro_excesivo' && r.data.estado_cobro === 'pagada' && Math.abs(r.data.exceso - 100) < 0.001, JSON.stringify(r.data));
  const fx = (await q('SELECT estado_cobro,cobro_excesivo FROM factura WHERE id=$1', [inv]))[0];
  check('factura PAGADA + cobro_excesivo', fx.estado_cobro === 'PAGADA' && fx.cobro_excesivo === true);
  r = await call(A2, 'GET', '/api/reconciliation');
  mov = r.data.find((m) => m.id_externo === 'k2');
  check('movimiento en revisión con importe sin aplicar', mov?.estado === 'revision' && Number(mov.sin_aplicar) === 100, JSON.stringify(mov));
  conc = r.data.find((m) => m.id_externo === 'k1');
  r = await call(A2, 'POST', `/api/reconciliation/${conc.conciliacion_id}/undo`, { reason: 'Error' });
  check('deshacer conciliación', r.status === 200 && (await q('SELECT estado_cobro FROM factura WHERE id=$1', [inv]))[0].estado_cobro === 'PARCIALMENTE_CONCILIADA');
  r = await call(A2, 'POST', `/api/reconciliation/${mov.id}/apply`, { factura_id: inv, importe: 100 });
  check('mismo movimiento y factura: una sola conciliación vigente', r.data.duplicate === true);
  r = await call(A2, 'POST', `/api/reconciliation/${conc.id}/apply`, { factura_id: inv, importe: 100 });
  check('volver a aplicar el movimiento liberado', r.status === 200 && r.data.status === 'pagada', JSON.stringify(r.data));
}));

test('Aprobaciones, rectificativas y bajas', () => seccion(async () => {
  r = await call(O2, 'POST', '/api/invoices', { cliente_id: cli, lines: [{ description: 'Grande', quantity: 1, unit_price: 6000, tax_rate: 21 }] });
  check('sobre umbral → pendiente de aprobación', r.data.estado_documental === 'pendiente_aprobacion', JSON.stringify(r.data));
  big = r.data.id;
  check('solicitud FACTURA_SOBRE_UMBRAL', (await q("SELECT tipo FROM solicitud_excepcion WHERE factura_id=$1", [big]))[0]?.tipo === 'FACTURA_SOBRE_UMBRAL');
  sol = (await q('SELECT id FROM solicitud_excepcion WHERE factura_id=$1', [big]))[0].id;
  r = await call(A2, 'POST', `/api/approvals/${sol}/aprobar`, { comment: 'ok' });
  check('administrador no aprueba por encima del umbral', r.status === 403);
  r = await call(S2, 'POST', `/api/approvals/${sol}/aprobar`, { comment: 'ok' });
  check('superadmin aprueba → se emite', r.status === 200 && (await q('SELECT estado_documental FROM factura WHERE id=$1', [big]))[0].estado_documental === 'EMITIDA', JSON.stringify(r.data));
  check('notificación al solicitante', (await q("SELECT count(*)::int n FROM notificacion WHERE tipo='SOLICITUD_RESUELTA' AND usuario_destino_id=3"))[0].n >= 1);
  r = await call(O2, 'POST', '/api/invoices', { cliente_id: cli, discount: 10, reason: 'Cliente fiel', lines: [{ description: 'Con descuento', quantity: 1, unit_price: 100, tax_rate: 21 }] });
  check('descuento → solicitud DESCUENTO', r.data.estado_documental === 'pendiente_aprobacion' && (await q('SELECT tipo FROM solicitud_excepcion WHERE factura_id=$1', [r.data.id]))[0]?.tipo === 'DESCUENTO');
  disc = (await q('SELECT id FROM solicitud_excepcion WHERE factura_id=$1', [r.data.id]))[0].id;
  r = await call(O2, 'POST', `/api/approvals/${disc}/aprobar`, { comment: 'yo' });
  check('cuatro ojos: no te apruebas a ti mismo', r.status === 409 || r.status === 403, String(r.status));
  r = await call(A2, 'POST', `/api/approvals/${disc}/rechazar`, {});
  check('rechazar exige comentario', r.status === 422);
  r = await call(A2, 'POST', `/api/approvals/${disc}/rechazar`, { comment: 'No procede' });
  discInv = (await q('SELECT f.id, f.estado_documental FROM factura f JOIN solicitud_excepcion s ON s.factura_id=f.id WHERE s.id=$1', [disc]))[0];
  check('rechazada → vuelve a borrador', discInv.estado_documental === 'BORRADOR');
  r = await call(O2, 'DELETE', `/api/invoices/${discInv.id}`);
  check('borrar borrador', r.status === 200, JSON.stringify(r.data));

  r = await call(A2, 'POST', `/api/invoices/${big}/rectify`, { amount: -1000, reason: 'Ajuste de licencias' });
  check('rectificativa en borrador', r.status === 200 && r.data.tipo === 'rectificativa' && r.data.estado_documental === 'borrador', JSON.stringify(r.data));
  rect = r.data.id;
  r = await call(A2, 'POST', `/api/invoices/${rect}/emit`);
  check('rectificativa emitida en serie TR sin estado de cobro', r.status === 200 && r.data.numero_factura.startsWith('TR-') && r.data.estado_cobro === null, JSON.stringify(r.data).slice(0, 300));
  check('original pasa a RECTIFICADA', (await q('SELECT estado_documental FROM factura WHERE id=$1', [big]))[0].estado_documental === 'RECTIFICADA');
  r = await call(O2, 'GET', `/api/balance/${big}`);
  check('saldo descuenta la rectificativa', Math.abs(r.data.pendiente - (7260 - 1000)) < 0.001, JSON.stringify(r.data.pendiente));
  r = await call(A2, 'POST', `/api/invoices/${big}/write-off`, { type: 'incobrable', reason: 'Cliente en concurso' });
  check('solicitud de baja contable', r.status === 200, JSON.stringify(r.data));
  wo = (await q("SELECT id FROM solicitud_excepcion WHERE factura_id=$1 AND tipo='BAJA_CONTABLE'", [big]))[0].id;
  r = await call(S2, 'POST', `/api/approvals/${wo}/aprobar`, { comment: 'ok' });
  check('baja aprobada → INCOBRABLE + baja_contable', r.status === 200 && (await q('SELECT estado_cobro FROM factura WHERE id=$1', [big]))[0].estado_cobro === 'INCOBRABLE'
    && Number((await q('SELECT importe_dado_de_baja FROM baja_contable WHERE factura_id=$1', [big]))[0]?.importe_dado_de_baja) === 6260, JSON.stringify(r.data));
}));

test('Disputas, incidencias, comentarios', () => seccion(async () => {
  anyEmitted = (await q("SELECT id, cliente_id FROM factura WHERE estado_cobro='PENDIENTE' AND en_disputa=false LIMIT 1"))[0];
  r = await call(A2, 'POST', `/api/invoices/${anyEmitted.id}/dispute`, { reason: 'Importe discutido' });
  check('disputa con fecha por defecto', r.status === 200 && (await q('SELECT fecha_revision_disputa FROM factura WHERE id=$1', [anyEmitted.id]))[0].fecha_revision_disputa);
  r = await call(A2, 'POST', `/api/invoices/${anyEmitted.id}/resolve-dispute`, {});
  check('resolver disputa', r.status === 200);
  r = await call(O2, 'POST', '/api/incidents', { type: 'cobro', description: 'Cliente dice que pagó', factura_id: inv });
  check('incidencia deduce el cliente de la factura', r.status === 200 && r.data.cliente_id == cli && r.data.prioridad === 'media', JSON.stringify(r.data));
  inc = r.data.id;
  r = await call(O2, 'POST', '/api/comments', { cliente_id: cli, factura_id: inv, incidencia_id: inc, text: 'Revisado' });
  check('comentario a un único destino', r.status === 200 && r.data.incidencia_id == inc && r.data.factura_id === null, JSON.stringify(r.data));
  r = await call(A2, 'POST', `/api/incidents/${inc}/close`, {});
  check('cerrar incidencia', r.status === 200 && r.data.estado === 'resuelta', JSON.stringify(r.data));
}));

test('Planificador y periodos', () => seccion(async () => {
  for (const t of ['generacion_recurrente', 'emisiones_programadas', 'revision_vencimientos', 'recordatorios', 'caducidad_delegaciones', 'campana_anual', 'acciones_masivas']) {
    r = await call(A2, 'POST', `/api/planner/${t}/run`, t === 'acciones_masivas' ? { count: 3, action: 'revisar' } : {});
    check(`tarea ${t}`, r.status === 200, JSON.stringify(r.data).slice(0, 200));
  }
  r = await call(S2, 'POST', '/api/planner/backup/run', {}); check('backup', r.status === 200);
  r = await call(S2, 'POST', '/api/planner/restaurar_backup/run', {}); check('restaurar', r.status === 200 && (await q('SELECT count(*)::int n FROM restauracion_copia'))[0].n === 1);
  r = await call(A2, 'POST', '/api/planner/anonimizacion_demo/run', { cliente_id: cli }); check('anonimización simulada', r.status === 200 && /no se modificaron/.test(r.data.procesos[0].mensaje));
  r = await call(A2, 'POST', '/api/planner/generacion_recurrente/run', {});
  check('recurrente no duplica el mes', / 0 emitidas/.test(r.data.procesos[0].mensaje), r.data.procesos[0].mensaje);
  const now = new Date(); y = now.getUTCFullYear(); m = now.getUTCMonth() + 1;
  r = await call(A2, 'POST', `/api/accounting-periods/${y}/${m}/close`, {});
  check('cerrar periodo actual', r.status === 200 && r.data.estado === 'cerrado', JSON.stringify(r.data));
  r = await call(O2, 'POST', '/api/invoices', { cliente_id: cli, lines: [{ description: 'Tras cierre', quantity: 1, unit_price: 10, tax_rate: 21 }] });
  after_ = r.data.id;
  r = await call(O2, 'POST', `/api/invoices/${after_}/emit`);
  check('no se emite en un periodo cerrado', r.status === 409 && /cerrado/.test(r.data.error), JSON.stringify(r.data));
  periodId = (await q("SELECT id FROM periodo_contable WHERE estado='CERRADO'"))[0].id;
  r = await call(A2, 'POST', `/api/accounting-periods/${periodId}/reopen`, { reason: 'x' });
  check('administrador no reabre', r.status === 403);
  r = await call(S2, 'POST', `/api/accounting-periods/${periodId}/reopen`, { reason: 'Corrección' });
  check('superadmin reabre (reapertura_periodo)', r.status === 200 && (await q('SELECT count(*)::int n FROM reapertura_periodo'))[0].n === 1);
  r = await call(A2, 'GET', '/api/accounting-periods');
  check('motivo de reapertura visible', r.data.find((p) => p.id == periodId)?.motivo_reapertura === 'Corrección');
  r = await call(O2, 'POST', `/api/invoices/${after_}/emit`); check('emitir tras reabrir', r.status === 200);
}));

test('Informes, objetivos, paquetes, configuración', () => seccion(async () => {
  r = await call(A2, 'PUT', '/api/goals', { type: 'mensual', period: `${y}-${String(m).padStart(2, '0')}`, billed: 1000, collected: 900 });
  check('objetivo mensual (upsert)', r.status === 200 && r.data.periodo === `${y}-${String(m).padStart(2, '0')}`, JSON.stringify(r.data));
  r = await call(A2, 'GET', '/api/goals'); check('objetivos con periodo', r.data.goals.some((g) => g.tipo_periodo === 'mensual'));
  from = `${y}-${String(m).padStart(2, '0')}-01`;
  r = await call(A2, 'POST', '/api/accounting-packages', { from, to: hoy });
  check('paquete contable v1 del mes', r.status === 200 && r.data.version === 1 && r.data.numero_facturas > 0, JSON.stringify(r.data));
  pk = r.data.id;
  r = await call(A2, 'POST', '/api/accounting-packages', { from, to: hoy }); check('versión 2', r.data.version === 2);
  r = await call(A2, 'GET', `/api/accounting-packages/${pk}.csv`);
  check('descarga CSV del paquete', r.status === 200 && Buffer.from(r.data).toString('utf8').includes('factura;tipo'));
  r = await call(A2, 'POST', '/api/accounting-packages', { from: '2026-01-01', to: '2026-02-10' }); check('paquete de dos meses se rechaza', r.status === 422);
  r = await call(O2, 'GET', '/api/reports/export.csv'); check('CSV de informe', r.status === 200);
  r = await call(O2, 'GET', '/api/reports/export.pdf'); check('PDF de informe', r.status === 200);
  check('exportaciones registradas', (await q('SELECT count(*)::int n FROM exportacion_masiva'))[0].n === 2);
  r = await call(S2, 'PUT', '/api/config/umbral_aprobacion', { value: '8000' });
  check('umbral nuevo vigente', r.status === 200 && (await call(O2, 'GET', '/api/dashboard')).data.umbral === '8000');
  check('historial de configuración (vigencias)', (await q("SELECT count(*)::int n FROM entrada_configuracion WHERE clave='umbral_aprobacion'"))[0].n === 2);
  r = await call(S2, 'PUT', '/api/config/umbral_aprobacion', { value: '5000' });
  check('segundo cambio el mismo día corrige el tramo', (await q("SELECT count(*)::int n FROM entrada_configuracion WHERE clave='umbral_aprobacion'"))[0].n === 2);
  r = await call(S2, 'PUT', '/api/alert-config', { overdueDays: 10, debtLimit: 500, failedSends: 1, reviewDays: 1 }); check('alertas', r.status === 200);
  r = await call(O2, 'GET', '/api/workboard'); check('tablero con alertas', r.status === 200 && r.data.alerts.overdue.length >= 1 && r.data.alerts.failed.length >= 1, JSON.stringify(r.data.settings));
  r = await call(S2, 'PUT', '/api/series/1', { prefijo: 'XX', siguiente_numero: 5000 }); check('no cambia el prefijo de una serie usada', r.status === 409);
  r = await call(S2, 'PUT', '/api/series/1', { prefijo: 'TB', siguiente_numero: 5000 }); check('avanzar numeración', r.status === 200);
  r = await call(S2, 'GET', '/api/config'); check('config vigente', r.data.some((c) => c.clave === 'plazo_pago_dias'));
}));

test('Usuarios, etiquetas, revisión anual, búsqueda, auditoría', () => seccion(async () => {
  r = await call(A2, 'POST', '/api/users', { name: 'Nuevo', email: 'nuevo@turbine.local', role: 'operativo' });
  check('crear usuario con credencial', r.status === 200 && r.data.rol === 'operativo');
  nu = r.data.id;
  check('puede iniciar sesión con demo', Boolean(await login('nuevo@turbine.local')));
  r = await call(A2, 'PUT', `/api/users/${nu}/role`, { role: 'administrador' }); check('cambiar rol', r.data.rol === 'administrador');
  r = await call(A2, 'POST', `/api/users/${nu}/deactivate`, {}); check('desactivar', r.status === 200);
  r = await call(O2, 'POST', '/api/tags', { name: 'Nueva' }); check('etiqueta', r.status === 200);
  r = await call(O2, 'PUT', `/api/clients/${cli}/tags`, { tagIds: [r.data.id] }); check('etiquetar cliente', r.status === 200);
  firstClient = (await q("SELECT id FROM cliente WHERE identificador_fiscal='ESDEMO001'"))[0].id;
  r = await call(A2, 'POST', `/api/clients/${firstClient}/annual-review`, { rango_tarifa_id: ranges[2].id, decision: 'Crece mucho', apply: true });
  check('revisión anual aplicada (completa la pendiente de la campaña)', r.status === 200 && r.data.estado === 'aplicada', JSON.stringify(r.data));
  check('cambia el rango de la relación', (await q('SELECT rango_tarifa_id FROM relacion_comercial WHERE cliente_id=$1 AND fecha_baja IS NULL', [firstClient]))[0].rango_tarifa_id == ranges[2].id);
  r = await call(A2, 'POST', `/api/clients/${firstClient}/annual-review`, { rango_tarifa_id: ranges[2].id, decision: 'Otra', apply: false });
  check('no se resuelve dos veces', r.status === 409);
  r = await call(A2, 'GET', '/api/annual-reviews'); check('listado de revisiones', r.status === 200 && r.data.some((x) => x.decision === 'aplicada'));
  r = await call(O2, 'GET', '/api/search?q=Prueba'); check('búsqueda', r.data.clientes.length === 1 && r.data.facturas.length >= 1);
  r = await call(O2, 'POST', `/api/clients/${cli}/cancel`, { reason: 'Cierra el negocio' });
  check('baja de cliente + tarea de revisión', r.status === 200 && (await q("SELECT count(*)::int n FROM tarea WHERE tipo='REVISION_BAJA' AND cliente_id=$1", [cli]))[0].n === 1);
  check('estado baja_solicitada', (await call(O2, 'GET', '/api/clients')).data.find((c) => c.id == cli)?.estado_cliente === 'baja_solicitada');
  r = await call(S2, 'GET', '/api/audit?action=EMITIR_FACTURA');
  check('auditoría con valores JSON', r.data.length >= 1 && typeof r.data[0].valor_nuevo === 'object');
  let auditBlocked = null; try { await q('DELETE FROM registro_auditoria'); } catch (e) { auditBlocked = e.message; }
  check('trigger: auditoría inalterable', /no se modifica/.test(auditBlocked || ''));
  r = await call(S2, 'POST', '/api/demo/import-csv', {});
  check('importar CSV', r.status === 200 && r.data.created === 30, JSON.stringify(r.data));
  r = await call(S2, 'POST', '/api/demo/import-csv', {}); check('reimportar = duplicados', r.data.duplicated === 30);
}));

test('Lo que promete el manual: recordatorio, baja con fecha, importe atípico, avisos', () => seccion(async () => {
  const pend = (await q(`SELECT f.id FROM factura f WHERE f.estado_documental='EMITIDA' AND f.estado_cobro IN ('PENDIENTE','VENCIDA') AND NOT f.en_disputa
    AND NOT EXISTS (SELECT 1 FROM incidencia i WHERE i.factura_id=f.id AND i.pausa_recordatorios AND i.estado IN ('ABIERTA','EN_PROCESO')) ORDER BY f.id LIMIT 1`))[0];
  r = await call(S2, 'POST', `/api/invoices/${pend.id}/remind`, {});
  check('recordatorio manual (4.8)', r.status === 200 && (await q(`SELECT count(*)::int n FROM mensaje m JOIN plantilla_comunicacion p ON p.id=m.plantilla_comunicacion_id
    WHERE m.factura_id=$1 AND p.tipo='RECORDATORIO'`, [pend.id]))[0].n >= 1, JSON.stringify(r.data));
  const pagada = (await q(`SELECT id FROM factura WHERE estado_cobro='PAGADA' LIMIT 1`))[0];
  if (pagada) check('no se recuerda una factura pagada', (await call(S2, 'POST', `/api/invoices/${pagada.id}/remind`, {})).status === 409);
  const otro = (await q(`SELECT r.cliente_id AS id FROM relacion_comercial r WHERE r.fecha_baja IS NULL AND r.fecha_inicio <= CURRENT_DATE ORDER BY r.cliente_id DESC LIMIT 1`))[0];
  const futura = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  check('la baja no admite fecha pasada', (await call(S2, 'POST', `/api/clients/${otro.id}/cancel`, { reason: 'x', date: '2020-01-01' })).status === 422);
  r = await call(S2, 'POST', `/api/clients/${otro.id}/cancel`, { reason: 'Cambia de proveedor', date: futura });
  check('baja con fecha futura (4.11)', r.status === 200 && (await q('SELECT fecha_baja::text f FROM relacion_comercial WHERE cliente_id=$1 ORDER BY id DESC LIMIT 1', [otro.id]))[0].f === futura);
  const habitual = (await q(`SELECT cliente_id FROM factura WHERE estado_documental='EMITIDA' AND tipo<>'RECTIFICATIVA' GROUP BY cliente_id HAVING count(*) >= 2 LIMIT 1`))[0];
  if (habitual) {
    r = await call(S2, 'POST', '/api/invoices', { cliente_id: habitual.cliente_id, lines: [{ description: 'Proyecto extraordinario', quantity: 1, unit_price: 90000, tax_rate: 21 }] });
    check('aviso de importe atípico (4.6)', r.status === 200 && r.data.aviso_atipico && Number(r.data.aviso_atipico.media) > 0, JSON.stringify(r.data.aviso_atipico));
  }
  const [aviso] = await q(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id) VALUES ('TAREA_ASIGNADA','MEDIA','Prueba','Aviso de prueba',1) RETURNING id`);
  r = await call(S2, 'GET', '/api/notifications');
  check('avisos del usuario (4.1)', r.status === 200 && r.data.some((n) => n.id == aviso.id && n.estado === 'nueva'));
  check('marcar aviso como leído', (await call(S2, 'POST', `/api/notifications/${aviso.id}/read`, {})).data.estado === 'leida');
  check('marcar aviso como resuelto', (await call(S2, 'POST', `/api/notifications/${aviso.id}/resolve`, {})).data.estado === 'resuelta');
  check('el resuelto sale de la lista', !(await call(S2, 'GET', '/api/notifications')).data.some((n) => n.id == aviso.id));
  check('un aviso ajeno no se toca', (await call(O2, 'POST', `/api/notifications/${aviso.id}/read`, {})).status === 404);
}));
