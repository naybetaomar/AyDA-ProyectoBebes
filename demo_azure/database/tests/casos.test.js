// Casos de uso al completo: cada ruta de la API con su respuesta, el alcance del Usuario operativo,
// los casos límite de cada operación y lo que promete el manual de usuario.
// Complementa a api.test.js (recorrido de un usuario) y permisos.test.js (roles autorizados).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { baseDeDatosNueva, esquemaE2, arrancarApi, clienteHttp, borrarBaseDeDatos } from './entorno.js';

let api, pool, http, S, A, O, E;
const q = async (sql, p = []) => (await pool.query(sql, p)).rows;
const fallos = [];
const check = (nombre, condicion, extra = '') => { if (!condicion) fallos.push(`${nombre} ${extra}`); };
const call = async (tok, method, url, body) => { const x = await http.llamar(tok, method, url, body); return { status: x.status, data: x.datos, headers: x.cabeceras }; };
async function seccion(fn) { fallos.length = 0; await fn(); assert.deepEqual(fallos, [], fallos.join('\n')); }
const hoy = () => new Date().toISOString().slice(0, 10);
const enDias = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const LAURA = 3;
let cartera = [], ajeno, propio, facturaPropia, facturaAjena;

before(async () => {
  const url = await baseDeDatosNueva('casos');
  pool = await esquemaE2(url, { demo: true });
  api = await arrancarApi(url, 3907);
  http = clienteHttp(api.base);
  S = await http.entrar('ana@turbine.local'); A = await http.entrar('carlos@turbine.local');
  O = await http.entrar('laura@turbine.local'); E = await http.entrar('elena@turbine.local');
  cartera = (await q(`SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$1 AND hasta IS NULL`, [LAURA])).map((r) => String(r.cliente_id));
  propio = cartera[0];
  ajeno = (await q(`SELECT id FROM cliente WHERE id <> ALL($1::bigint[]) ORDER BY id LIMIT 1`, [cartera]))[0].id;
  facturaPropia = (await q(`SELECT id FROM factura WHERE cliente_id = ANY($1::bigint[]) AND estado_documental='EMITIDA' ORDER BY id LIMIT 1`, [cartera]))[0].id;
  facturaAjena = (await q(`SELECT id FROM factura WHERE cliente_id <> ALL($1::bigint[]) AND estado_documental='EMITIDA' ORDER BY id LIMIT 1`, [cartera]))[0].id;
});
after(async () => { await api?.parar(); await pool?.end(); await borrarBaseDeDatos('casos'); });

test('Consultas de la API que no tenían prueba propia', () => seccion(async () => {
  let r = await call(A, 'GET', '/api/approvals');
  check('aprobaciones pendientes (administración)', r.status === 200 && Array.isArray(r.data) && r.data.every((s) => s.estado === 'pendiente'), JSON.stringify(r.data).slice(0, 200));
  check('un operativo no ve las aprobaciones de todos', (await call(O, 'GET', '/api/approvals')).status === 403);
  r = await call(O, 'GET', '/api/my-requests');
  check('mis solicitudes: solo las propias', r.status === 200 && r.data.every((s) => Number(s.solicitante_id) === LAURA), JSON.stringify(r.data).slice(0, 200));
  r = await call(S, 'GET', '/api/audit/export.csv');
  check('auditoría en CSV', r.status === 200 && /text\/csv/.test(r.headers.get('content-type')) && r.data.toString().startsWith('fecha;usuario;accion'));
  check('la exportación de auditoría queda auditada o al menos no la ve un admin', (await call(A, 'GET', '/api/audit/export.csv')).status === 403);
  r = await call(O, 'GET', `/api/clients/${propio}/suspension`);
  check('estado de suspensión', r.status === 200 && ['activa', 'pausada', 'sin_relacion'].includes(r.data.estado), JSON.stringify(r.data));
  check('suspensión de un cliente ajeno', (await call(O, 'GET', `/api/clients/${ajeno}/suspension`)).status === 403);
  r = await call(S, 'GET', '/api/demo/csv-preview');
  check('vista previa del CSV de demostración', r.status === 200 && r.data.headers.length > 0 && r.data.rows.length <= 10 && r.data.total >= r.data.rows.length);
  r = await call(S, 'GET', '/api/demo/emulation-csv');
  check('descarga del CSV de demostración', r.status === 200 && /attachment/.test(r.headers.get('content-disposition') || ''));
  r = await call(S, 'GET', '/api/efficiency');
  check('eficiencia operativa (superadministración)', r.status === 200 && typeof r.data === 'object');
  check('eficiencia: solo superadministración', (await call(A, 'GET', '/api/efficiency')).status === 403);
  r = await call(O, 'GET', '/api/invoice-categories');
  check('categorías de factura', r.status === 200 && Array.isArray(r.data));
  r = await call(O, 'POST', `/api/invoices/${facturaPropia}/send`, {});
  r = await call(O, 'GET', `/api/invoices/${facturaPropia}/messages`);
  check('mensajes de una factura', r.status === 200 && r.data.length >= 1 && r.data.every((m) => String(m.factura_id) === String(facturaPropia)), JSON.stringify(r.data).slice(0, 200));
  check('mensajes de una factura ajena', (await call(O, 'GET', `/api/invoices/${facturaAjena}/messages`)).status === 403);
  r = await call(A, 'GET', '/api/planner');
  check('planificador', r.status === 200 && Array.isArray(r.data.procesos) && typeof r.data.emails_pendientes === 'number');
  check('planificador: no para operativos', (await call(O, 'GET', '/api/planner')).status === 403);
  r = await call(S, 'GET', `/api/reports?from=2000-01-01&to=${hoy()}`);
  check('informe con fechas', r.status === 200 && Array.isArray(r.data.rows) && r.data.summary);
  r = await call(S, 'GET', '/api/reports?from=2999-01-01&to=2999-12-31');
  check('informe de un periodo sin facturas', r.status === 200 && r.data.rows.length === 0);
  r = await call(S, 'GET', '/api/series');
  check('series de facturación', r.status === 200 && r.data.some((s) => s.tipo === 'ordinaria') && r.data.some((s) => s.tipo === 'rectificativa'), JSON.stringify(r.data).slice(0, 200));
  check('series: solo superadministración', (await call(A, 'GET', '/api/series')).status === 403);
  r = await call(A, 'GET', '/api/reminders');
  check('reglas de recordatorio', r.status === 200 && Number(r.data.cadencia_dias) >= 1 && 'plantilla_cuerpo' in r.data, JSON.stringify(r.data));
  check('recordatorios: no para operativos', (await call(O, 'GET', '/api/reminders')).status === 403);
}));

test('Alcance del Usuario operativo: solo su cartera', () => seccion(async () => {
  const dentro = (ids) => ids.every((id) => cartera.includes(String(id)));
  let r = await call(O, 'GET', '/api/clients');
  check('clientes', r.status === 200 && r.data.length === cartera.length && dentro(r.data.map((c) => c.id)), `${r.data.length} de ${cartera.length}`);
  r = await call(O, 'GET', '/api/invoices');
  check('facturas', r.data.length > 0 && dentro(r.data.map((f) => f.cliente_id)));
  r = await call(O, 'GET', '/api/messages');
  check('mensajes', dentro(r.data.map((m) => m.cliente_id ?? cartera[0])));
  r = await call(O, 'GET', '/api/reports');
  const deLaura = (await q(`SELECT id FROM factura WHERE cliente_id = ANY($1::bigint[])`, [cartera])).map((x) => String(x.id));
  check('informes', r.data.rows.every((f) => deLaura.includes(String(f.id))));
  r = await call(O, 'GET', '/api/search?q=Demo');
  check('búsqueda', dentro(r.data.clientes.map((c) => c.id)) && r.data.facturas.every((f) => deLaura.includes(String(f.id))));
  r = await call(O, 'GET', '/api/incidents');
  check('incidencias', r.data.every((i) => !i.cliente_id || cartera.includes(String(i.cliente_id)) || Number(i.responsable_id) === LAURA));
  check('ficha ajena', (await call(O, 'GET', `/api/clients/${ajeno}/contacts`)).status === 403);
  check('relación comercial ajena', (await call(O, 'GET', `/api/clients/${ajeno}/commercial`)).status === 403);
  check('cobrar una factura ajena', (await call(O, 'POST', `/api/invoices/${facturaAjena}/pay`, { amount: 1 })).status === 403);
  check('recordar una factura ajena', (await call(O, 'POST', `/api/invoices/${facturaAjena}/remind`, {})).status === 403);
  check('crear factura a un cliente ajeno', (await call(O, 'POST', '/api/invoices', { cliente_id: ajeno, lines: [{ description: 'x', quantity: 1, unit_price: 10 }] })).status === 403);
  check('pausar un cliente ajeno', (await call(O, 'POST', `/api/clients/${ajeno}/pause`, { reason: 'x' })).status === 403);
  check('dar de baja un cliente ajeno', (await call(O, 'POST', `/api/clients/${ajeno}/cancel`, { reason: 'x' })).status === 403);
  check('historial: solo administración', (await call(O, 'GET', `/api/clients/${propio}/history`)).status === 403);
  r = await call(E, 'GET', '/api/clients');
  check('otro operativo tampoco ve la cartera de Laura', !r.data.some((c) => cartera.includes(String(c.id))));
}));

test('Clientes, contactos y suscripción: casos límite', () => seccion(async () => {
  check('alta sin razón social', (await call(O, 'POST', '/api/clients', { identificador_fiscal: 'B1' })).status === 422);
  let r = await call(O, 'POST', '/api/clients', { razon_social: 'Casos Límite SL', identificador_fiscal: 'B55555555', pais: 'es', moneda: 'eur', contacto_email: 'fact@casos.example' });
  check('alta normaliza país y moneda', r.status === 200 && r.data.pais === 'ES' && r.data.moneda === 'EUR', JSON.stringify(r.data));
  const cli = r.data.id;
  check('sin dirección queda con datos pendientes', r.data.datos_pendientes === true);
  r = await call(O, 'POST', '/api/clients', { razon_social: 'casos límite sl', identificador_fiscal: 'B00000001' });
  check('posible duplicado por nombre', r.status === 409 && /Posible duplicado/.test(r.data.error || r.data.message || ''), JSON.stringify(r.data));
  check('posible duplicado por NIF', (await call(O, 'POST', '/api/clients', { razon_social: 'Otra SL', identificador_fiscal: 'B55555555' })).status === 409);
  const contactos = (await call(O, 'GET', `/api/clients/${cli}/contacts`)).data;
  check('el correo del alta es el contacto de facturación', contactos.length === 1 && contactos[0].es_facturacion === true);
  check('contacto sin correo ni teléfono', (await call(O, 'POST', `/api/clients/${cli}/contacts`, { name: 'Nadie' })).status === 422);
  check('WhatsApp sin consentimiento', (await call(O, 'POST', `/api/clients/${cli}/contacts`, { name: 'WA', phone: '600', channel: 'whatsapp' })).status === 422);
  check('canal no válido', (await call(O, 'POST', `/api/clients/${cli}/contacts`, { name: 'X', email: 'x@x.example', channel: 'paloma' })).status === 422);
  r = await call(O, 'POST', `/api/clients/${cli}/contacts`, { name: 'Segunda', email: 'segunda@casos.example', es_facturacion: true });
  check('nuevo contacto de facturación', r.status === 200);
  check('sigue habiendo un solo contacto de facturación', (await q('SELECT count(*)::int n FROM contacto WHERE cliente_id=$1 AND es_contacto_facturacion', [cli]))[0].n === 1);
  r = await call(O, 'PUT', `/api/contacts/${contactos[0].id}`, { name: 'Renombrado', language: 'en' });
  check('editar un contacto', r.status === 200 && r.data.nombre === 'Renombrado' && r.data.idioma === 'en', JSON.stringify(r.data));
  check('editar un contacto que no existe', (await call(O, 'PUT', '/api/contacts/999999', { name: 'x' })).status === 404);
  const ajenoContacto = (await q('SELECT id FROM contacto WHERE cliente_id=$1 LIMIT 1', [ajeno]))[0];
  if (ajenoContacto) check('editar un contacto ajeno', (await call(O, 'PUT', `/api/contacts/${ajenoContacto.id}`, { name: 'x' })).status === 403);
  check('pausar sin relación comercial', (await call(O, 'POST', `/api/clients/${cli}/pause`, { reason: 'x' })).status >= 400);
  const rangos = (await call(O, 'GET', '/api/tariff-ranges')).data;
  await call(O, 'POST', `/api/clients/${cli}/commercial`, { fecha_inicio: hoy(), rango_tarifa_id: rangos[0].id, condiciones_pago: '30 días' });
  check('reactivar sin pausa', (await call(O, 'POST', `/api/clients/${cli}/reactivate`, {})).status === 409);
  check('pausar sin motivo', (await call(O, 'POST', `/api/clients/${cli}/pause`, {})).status === 422);
  check('pausar', (await call(O, 'POST', `/api/clients/${cli}/pause`, { reason: 'Vacaciones' })).status === 200);
  check('suspensión: pausada', (await call(O, 'GET', `/api/clients/${cli}/suspension`)).data.estado === 'pausada');
  check('pausar dos veces', (await call(O, 'POST', `/api/clients/${cli}/pause`, { reason: 'Otra' })).status === 409);
  check('reactivar', (await call(O, 'POST', `/api/clients/${cli}/reactivate`, {})).status === 200);
  check('suspensión: activa', (await call(O, 'GET', `/api/clients/${cli}/suspension`)).data.estado === 'activa');
  check('baja sin motivo', (await call(O, 'POST', `/api/clients/${cli}/cancel`, {})).status === 422);
  check('baja con fecha pasada', (await call(O, 'POST', `/api/clients/${cli}/cancel`, { reason: 'x', date: '2001-01-01' })).status === 422);
  check('baja con fecha mal escrita = hoy', (await call(O, 'POST', `/api/clients/${cli}/cancel`, { reason: 'Cierra', date: 'mañana' })).status === 200);
  check('la baja queda con fecha de hoy', (await q('SELECT fecha_baja::text f FROM relacion_comercial WHERE cliente_id=$1', [cli]))[0].f === hoy());
  check('estado baja solicitada', (await call(O, 'GET', '/api/clients')).data.find((c) => c.id == cli)?.estado_cliente.startsWith('baja'));
}));

test('Varios contactos por cliente y eliminar contactos (CU-03)', () => seccion(async () => {
  const cli = (await call(O, 'POST', '/api/clients', { razon_social: 'Muchos Contactos SL', identificador_fiscal: 'B77777777', direccion: 'Calle 2', contacto_email: 'fact@muchos.example' })).data.id;
  for (const n of ['Compras', 'Dirección', 'Soporte']) await call(O, 'POST', `/api/clients/${cli}/contacts`, { name: n, email: `${n.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}@muchos.example` });
  let lista = (await call(O, 'GET', `/api/clients/${cli}/contacts`)).data;
  check('un cliente puede tener varios contactos', lista.length === 4, lista.length);
  check('el de facturación sale primero', lista[0].es_facturacion === true && lista.filter((c) => c.es_facturacion).length === 1);
  const fact = lista[0], soporte = lista.find((c) => c.nombre === 'Soporte');
  check('no se elimina el contacto de facturación (FE-1, RB-27)', (await call(O, 'DELETE', `/api/contacts/${fact.id}`)).status === 409);
  check('quitar la marca de facturación no la quita', (await call(O, 'PUT', `/api/contacts/${fact.id}`, { es_facturacion: false })).data.es_facturacion === true);
  check('eliminar otro contacto', (await call(O, 'DELETE', `/api/contacts/${soporte.id}`)).status === 200);
  lista = (await call(O, 'GET', `/api/clients/${cli}/contacts`)).data;
  check('ya no aparece', lista.length === 3 && !lista.some((c) => c.id === soporte.id));
  check('sus consentimientos se borran con él', (await q('SELECT count(*)::int n FROM consentimiento_canal WHERE contacto_id=$1', [soporte.id]))[0].n === 0);
  check('eliminar dos veces', (await call(O, 'DELETE', `/api/contacts/${soporte.id}`)).status === 404);
  const hist = (await call(A, 'GET', `/api/clients/${cli}/history`)).data;
  check('queda en el historial', hist.some((h) => h.texto === 'Contacto eliminado: Soporte'), JSON.stringify(hist.map((h) => h.texto)));
  // Cambiar el de facturación y entonces sí se puede eliminar el anterior.
  const compras = lista.find((c) => c.nombre === 'Compras');
  await call(O, 'PUT', `/api/contacts/${compras.id}`, { es_facturacion: true });
  check('después de marcar otro, el anterior se elimina', (await call(O, 'DELETE', `/api/contacts/${fact.id}`)).status === 200);
  check('sigue habiendo un contacto de facturación', (await call(O, 'GET', `/api/clients/${cli}/contacts`)).data.filter((c) => c.es_facturacion).length === 1);
  // Un contacto al que ya se le escribió se conserva para el historial.
  const usado = (await q(`SELECT m.contacto_id, co.cliente_id FROM mensaje m JOIN contacto co ON co.id=m.contacto_id LIMIT 1`))[0];
  const otro = (await call(S, 'POST', `/api/clients/${usado.cliente_id}/contacts`, { name: 'Nuevo de facturación', email: 'nuevo@demo.example', es_facturacion: true })).data;
  const r = await call(S, 'DELETE', `/api/contacts/${usado.contacto_id}`);
  check('con comunicaciones enviadas no se elimina', r.status === 409 && /historial/.test(r.data.error || ''), JSON.stringify(r.data));
  check('el nuevo, que ahora es el de facturación, tampoco', (await call(S, 'DELETE', `/api/contacts/${otro.id}`)).status === 409);
  check('contacto de un cliente ajeno', (await call(O, 'DELETE', `/api/contacts/${(await q('SELECT id FROM contacto WHERE cliente_id=$1 LIMIT 1', [ajeno]))[0].id}`)).status === 403);
  check('contacto que no existe', (await call(O, 'DELETE', '/api/contacts/999999')).status === 404);
}));

test('Historial del cliente con todos sus tipos', () => seccion(async () => {
  const f = (await q(`SELECT f.id, f.cliente_id, f.total FROM factura f WHERE f.estado_documental='EMITIDA' AND f.estado_cobro='PENDIENTE' ORDER BY f.id LIMIT 1`))[0];
  await call(S, 'POST', `/api/invoices/${f.id}/send`, {});
  await call(S, 'POST', `/api/invoices/${f.id}/pay`, { amount: Number(f.total) + 10 });
  const mov = (await q('SELECT movimiento_cobro_id m FROM conciliacion WHERE factura_id=$1 ORDER BY id DESC LIMIT 1', [f.id]))[0];
  if (mov) await call(S, 'POST', `/api/reconciliation/${mov.m}/refund`, { importe: 10, motivo: "Pagó de más" });
  await call(S, 'POST', '/api/incidents', { type: 'cobro', description: 'Revisar el cobro', cliente_id: f.cliente_id });
  const r = await call(A, 'GET', `/api/clients/${f.cliente_id}/history`);
  const tipos = new Set(r.data.map((h) => h.tipo));
  for (const t of ['cambio', 'factura', 'cobro', 'comunicacion', 'incidencia']) check(`historial con «${t}»`, tipos.has(t), JSON.stringify([...tipos]));
  const fechas = r.data.map((h) => new Date(h.fecha).getTime());
  check('historial ordenado del más reciente al más antiguo', fechas.every((x, i) => i === 0 || fechas[i - 1] >= x));
  check('historial de un cliente que no existe', (await call(A, 'GET', '/api/clients/999999/history')).status === 404);
}));

test('Facturas: importe atípico, recordatorio manual y emisión', () => seccion(async () => {
  const habitual = (await q(`SELECT cliente_id, AVG(total)::numeric media FROM factura WHERE estado_documental='EMITIDA' AND tipo<>'RECTIFICATIVA' GROUP BY cliente_id HAVING count(*) >= 2 LIMIT 1`))[0];
  const precio = (total) => Math.round(Number(total) / 1.21 * 100) / 100;
  let r = await call(S, 'POST', '/api/invoices', { cliente_id: habitual.cliente_id, lines: [{ description: 'Normal', quantity: 1, unit_price: precio(habitual.media), tax_rate: 21 }] });
  check('importe habitual: sin aviso', r.status === 200 && r.data.aviso_atipico === null, JSON.stringify(r.data.aviso_atipico));
  r = await call(S, 'POST', '/api/invoices', { cliente_id: habitual.cliente_id, lines: [{ description: 'Mínima', quantity: 1, unit_price: 1, tax_rate: 21 }] });
  check('importe muy bajo: aviso', r.data.aviso_atipico !== null);
  const nuevo = (await call(O, 'POST', '/api/clients', { razon_social: 'Sin Historia SL', identificador_fiscal: 'B66666666', direccion: 'Calle 1' })).data.id;
  const rangos = (await call(O, 'GET', '/api/tariff-ranges')).data;
  await call(O, 'POST', `/api/clients/${nuevo}/commercial`, { fecha_inicio: hoy(), rango_tarifa_id: rangos[0].id });
  r = await call(O, 'POST', '/api/invoices', { cliente_id: nuevo, lines: [{ description: 'Primera', quantity: 1, unit_price: 99999, tax_rate: 21 }] });
  check('cliente sin facturas previas: sin aviso', r.status === 200 && r.data.aviso_atipico === null);
  check('factura sin líneas', (await call(O, 'POST', '/api/invoices', { cliente_id: nuevo, lines: [] })).status === 422);
  const borrador = (await q(`SELECT id FROM factura WHERE estado_documental='BORRADOR' ORDER BY id LIMIT 1`))[0].id;
  check('no se recuerda un borrador', (await call(S, 'POST', `/api/invoices/${borrador}/remind`, {})).status === 409);
  check('no se recuerda una factura que no existe', (await call(S, 'POST', '/api/invoices/999999/remind', {})).status >= 400);
  const pendiente = (await q(`SELECT id FROM factura WHERE estado_documental='EMITIDA' AND estado_cobro IN ('PENDIENTE','VENCIDA') AND NOT en_disputa ORDER BY id DESC LIMIT 1`))[0].id;
  await call(S, 'POST', `/api/invoices/${pendiente}/dispute`, { reason: 'No reconoce el servicio' });
  check('no se recuerda una factura en disputa', (await call(S, 'POST', `/api/invoices/${pendiente}/remind`, {})).status === 409);
  const otra = (await q(`SELECT f.id, f.cliente_id FROM factura f WHERE f.estado_documental='EMITIDA' AND f.estado_cobro IN ('PENDIENTE','VENCIDA') AND NOT f.en_disputa ORDER BY f.id LIMIT 1`))[0];
  await q(`INSERT INTO incidencia(tipo,estado,prioridad,descripcion,cliente_id,factura_id,pausa_recordatorios,creado_por) VALUES ('COBRO','ABIERTA','MEDIA','Negociando',$1,$2,true,1)`, [otra.cliente_id, otra.id]);
  check('no se recuerda con los recordatorios pausados', (await call(S, 'POST', `/api/invoices/${otra.id}/remind`, {})).status === 409);
  const antes = (await q('SELECT numero_factura FROM factura WHERE id=$1', [facturaPropia]))[0].numero_factura;
  r = await call(S, 'POST', `/api/invoices/${facturaPropia}/emit`, {});
  check('emitir dos veces es idempotente: mismo número', r.status === 200 && r.data.numero_factura === antes, JSON.stringify(r.data).slice(0, 120));
  const enAprobacion = (await q(`SELECT id FROM factura WHERE estado_documental='PENDIENTE_APROBACION' LIMIT 1`))[0];
  if (enAprobacion) check('una factura pendiente de aprobación no se emite', (await call(S, 'POST', `/api/invoices/${enAprobacion.id}/emit`, {})).status === 409);
}));

test('Recordatorios de cobro y avisos', () => seccion(async () => {
  check('cadencia cero', (await call(S, 'PUT', '/api/reminders', { cadencia_dias: 0, dias_tras_vencimiento: 7 })).status === 422);
  check('días negativos', (await call(S, 'PUT', '/api/reminders', { cadencia_dias: 7, dias_tras_vencimiento: -1 })).status === 422);
  check('un administrador no cambia los recordatorios', (await call(A, 'PUT', '/api/reminders', { cadencia_dias: 3 })).status === 403);
  let r = await call(S, 'PUT', '/api/reminders', { activa: true, cadencia_dias: 3, dias_tras_vencimiento: 1, plantilla_asunto: 'Aviso {numero_factura}', plantilla_cuerpo: 'Le recordamos {numero_factura}.' });
  check('guardar recordatorios', r.status === 200 && r.data.cadencia_dias === 3);
  r = await call(S, 'GET', '/api/reminders');
  check('se leen como se guardaron', r.data.cadencia_dias === 3 && r.data.dias_tras_vencimiento === 1 && r.data.activa === true && r.data.plantilla_asunto === 'Aviso {numero_factura}', JSON.stringify(r.data));
  r = await call(S, 'PUT', '/api/reminders', { activa: false, cadencia_dias: 3, dias_tras_vencimiento: 1, plantilla_asunto: '', plantilla_cuerpo: '' });
  check('texto vacío conserva la plantilla', (await call(S, 'GET', '/api/reminders')).data.plantilla_asunto === 'Aviso {numero_factura}');
  check('desactivar recordatorios', (await call(S, 'GET', '/api/reminders')).data.activa === false);
  const [general] = await q(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje) VALUES ('REVISION_PENDIENTE','ALTA','Para todos','Aviso general') RETURNING id`);
  const [deAna] = await q(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id) VALUES ('TAREA_ASIGNADA','BAJA','Solo Ana','x',1) RETURNING id`);
  check('el aviso general lo ve un operativo', (await call(O, 'GET', '/api/notifications')).data.some((n) => n.id == general.id));
  check('el aviso de Ana no lo ve un operativo', !(await call(O, 'GET', '/api/notifications')).data.some((n) => n.id == deAna.id));
  r = await call(S, 'GET', '/api/notifications');
  check('avisos: nuevos y de prioridad alta primero', r.data[0].estado === 'nueva');
  check('acción no válida', (await call(S, 'POST', `/api/notifications/${deAna.id}/borrar`, {})).status === 404);
  check('resolver sin leer antes', (await call(S, 'POST', `/api/notifications/${deAna.id}/resolve`, {})).data.estado === 'resuelta');
  check('un aviso resuelto ya no se marca como leído', (await call(S, 'POST', `/api/notifications/${deAna.id}/read`, {})).status === 404);
  check('fechas coherentes con el estado', (await q('SELECT fecha_lectura IS NOT NULL l, fecha_resolucion IS NOT NULL r FROM notificacion WHERE id=$1', [deAna.id]))[0].r === true);
}));

test('Recuperar la contraseña (CU-48 FA-1)', () => seccion(async () => {
  const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
  const enlace = async (usuarioId, { horasAtras = 0 } = {}) => {
    const token = crypto.randomBytes(32).toString('hex');
    await q(`INSERT INTO token_recuperacion(usuario_id, token_hash, emitido_en, caduca_en)
      VALUES ($1, $2, date_trunc('second', now() AT TIME ZONE 'UTC') - make_interval(hours => $3), date_trunc('second', now() AT TIME ZONE 'UTC') - make_interval(hours => $3) + INTERVAL '24 hours')`, [usuarioId, sha(token), horasAtras]);
    return token;
  };
  const entra = async (email, password) => (await call(null, 'POST', '/api/auth/login', { email, password })).status;
  const u = (await call(A, 'POST', '/api/users', { name: 'Prueba Recuperación', email: 'recupera@turbine.local', role: 'operativo' })).data;
  const tokens = async () => (await q('SELECT * FROM token_recuperacion WHERE usuario_id=$1 ORDER BY id', [u.id]));

  // Paso 2: pedir el enlace. Misma respuesta exista o no la cuenta.
  const si = await call(null, 'POST', '/api/auth/forgot', { email: '  RECUPERA@turbine.local ' });
  const no = await call(null, 'POST', '/api/auth/forgot', { email: 'nadie@turbine.local' });
  check('pedir el enlace no necesita sesión', si.status === 200, si.status);
  check('misma respuesta si el correo no existe', no.status === 200 && JSON.stringify(no.data) === JSON.stringify(si.data), JSON.stringify(no.data));
  check('la respuesta no lleva el enlace', !/[0-9a-f]{64}/.test(JSON.stringify(si.data)));
  let t = await tokens();
  check('se guarda un enlace, solo su SHA-256', t.length === 1 && /^[0-9a-f]{64}$/.test(t[0].token_hash));
  check('caduca a las 24 horas (A-18)', new Date(t[0].caduca_en) - new Date(t[0].emitido_en) === 24 * 3600e3);
  check('sin correo no pasa nada', (await call(null, 'POST', '/api/auth/forgot', {})).status === 200);
  check('correo absurdo', (await call(null, 'POST', '/api/auth/forgot', { email: 'x'.repeat(5000) })).status === 200);
  await call(null, 'POST', '/api/auth/forgot', { email: 'recupera@turbine.local' });
  await call(null, 'POST', '/api/auth/forgot', { email: 'recupera@turbine.local' });
  await call(null, 'POST', '/api/auth/forgot', { email: 'recupera@turbine.local' });
  check('como mucho 3 enlaces por hora', (await tokens()).length === 3, (await tokens()).length);
  // El correo se envía sin esperar a la respuesta, y la auditoría se escribe al terminar el envío: se espera hasta 10 s.
  const auditadas = async () => (await q(`SELECT count(*)::int n FROM registro_auditoria WHERE usuario_id=$1 AND accion='SOLICITAR_RECUPERACION'`, [u.id]))[0].n;
  for (let i = 0; i < 100 && (await auditadas()) < 3; i++) await new Promise((r) => setTimeout(r, 100));
  check('la petición queda auditada', (await auditadas()) === 3);
  check('y el límite también', (await q(`SELECT count(*)::int n FROM registro_auditoria WHERE usuario_id=$1 AND accion='RECUPERACION_LIMITADA'`, [u.id]))[0].n === 1);

  // Paso 3: fijar la contraseña nueva.
  const bueno = await enlace(u.id);
  check('enlace inventado', (await call(null, 'POST', '/api/auth/reset', { token: 'a'.repeat(64), password: 'NuevaClave1' })).status === 400);
  check('enlace con formato raro', (await call(null, 'POST', '/api/auth/reset', { token: "1' OR '1'='1", password: 'NuevaClave1' })).status === 400);
  check('sin enlace', (await call(null, 'POST', '/api/auth/reset', { password: 'NuevaClave1' })).status === 400);
  check('contraseña corta', (await call(null, 'POST', '/api/auth/reset', { token: bueno, password: 'corta' })).status === 422);
  check('contraseña enorme', (await call(null, 'POST', '/api/auth/reset', { token: bueno, password: 'x'.repeat(5000) })).status === 422);
  check('un error de validación no gasta el enlace', (await q('SELECT usado_en FROM token_recuperacion WHERE token_hash=$1', [sha(bueno)]))[0].usado_en === null);
  const caducado = await enlace(u.id, { horasAtras: 25 });
  check('enlace caducado', (await call(null, 'POST', '/api/auth/reset', { token: caducado, password: 'NuevaClave1' })).status === 400);
  // Cuenta bloqueada por fuerza bruta y una sesión abierta antes del cambio.
  const sesionVieja = await http.entrar('recupera@turbine.local');
  for (let i = 0; i < 5; i++) await entra('recupera@turbine.local', 'mal');
  check('la cuenta queda bloqueada', (await entra('recupera@turbine.local', 'demo')) === 423);
  // Cinco peticiones a la vez con el mismo enlace: solo una cambia la contraseña.
  const a_la_vez = await Promise.all(Array.from({ length: 5 }, (_, i) => call(null, 'POST', '/api/auth/reset', { token: bueno, password: `NuevaClave${i}` })));
  const ganadoras = a_la_vez.filter((r) => r.status === 200);
  check('el enlace sirve una sola vez aunque se use a la vez', ganadoras.length === 1 && a_la_vez.every((r) => r.status === 200 || r.status === 400), a_la_vez.map((r) => r.status).join(','));
  const clave = `NuevaClave${a_la_vez.findIndex((r) => r.status === 200)}`;
  check('reutilizar el enlace', (await call(null, 'POST', '/api/auth/reset', { token: bueno, password: 'OtraClave99' })).status === 400);
  check('la contraseña anterior ya no sirve', (await entra('recupera@turbine.local', 'demo')) === 401);
  check('la nueva sí (y la cuenta se desbloquea)', (await entra('recupera@turbine.local', clave)) === 200);
  check('las sesiones abiertas se cierran', (await call(sesionVieja, 'GET', '/api/auth/me')).status === 401);
  t = await tokens();
  check('los demás enlaces pendientes quedan anulados', t.filter((x) => x.usado_en === null && new Date(x.caduca_en) > new Date()).length === 0, JSON.stringify(t.map((x) => x.usado_en)));
  check('el cambio queda auditado', (await q(`SELECT count(*)::int n FROM registro_auditoria WHERE usuario_id=$1 AND accion='RESTABLECER_CONTRASENA'`, [u.id]))[0].n === 1);
  check('la auditoría no guarda la contraseña', !(await q(`SELECT valor_nuevo FROM registro_auditoria WHERE usuario_id=$1`, [u.id])).some((r) => String(r.valor_nuevo).includes(clave)));

  // Una cuenta desactivada no recibe enlace ni puede usar uno anterior.
  const pendiente = await enlace(u.id);
  await call(A, 'POST', `/api/users/${u.id}/deactivate`, {});
  const antes = (await tokens()).length;
  await call(null, 'POST', '/api/auth/forgot', { email: 'recupera@turbine.local' });
  check('cuenta desactivada: no se crea enlace', (await tokens()).length === antes);
  check('cuenta desactivada: el enlace no sirve', (await call(null, 'POST', '/api/auth/reset', { token: pendiente, password: 'NuevaClave1' })).status === 400);
}));

test('Datos de demostración', () => seccion(async () => {
  check('restablecer: solo superadministración', (await call(A, 'POST', '/api/demo/reset', {})).status === 403);
  const r = await call(S, 'POST', '/api/demo/reset', {});
  check('restablecer los datos', r.status === 200 && r.data.ok === true);
  check('no quedan enlaces de recuperación', (await q('SELECT count(*)::int n FROM token_recuperacion'))[0].n === 0);
  check('las contraseñas vuelven a ser las de la demo', (await call(null, 'POST', '/api/auth/login', { email: 'laura@turbine.local', password: 'demo' })).status === 200);
  check('vuelven los 50 clientes', (await q('SELECT count(*)::int n FROM cliente'))[0].n === 50);
  check('el Superadministrador sigue siendo Ana', (await q("SELECT email FROM usuario WHERE rol='SUPERADMINISTRADOR'"))[0].email === 'ana@turbine.local');
}));
