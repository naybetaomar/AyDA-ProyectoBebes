// Barrido de permisos: cada ruta de la API con cada rol, a partir de la matriz OPERACIONES de seguridad.js.
// Un rol no autorizado siempre recibe 403 (y no se ejecuta nada); sin sesión, siempre 401.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { baseDeDatosNueva, esquemaE2, arrancarApi, clienteHttp, borrarBaseDeDatos } from './entorno.js';
import { OPERACIONES } from '../seguridad.js';

let api, pool, http;
const tokens = {};
const ROLES = { superadministrador: 'ana@turbine.local', administrador: 'carlos@turbine.local', operativo: 'laura@turbine.local' };
const rellenar = (ruta) => ruta.replace(':id.csv', '1.csv').replace(/:[A-Za-z]+/g, '1');

before(async () => {
  const url = await baseDeDatosNueva('permisos');
  pool = await esquemaE2(url, { demo: true });
  api = await arrancarApi(url, 3902);
  http = clienteHttp(api.base);
  for (const [rol, email] of Object.entries(ROLES)) tokens[rol] = await http.entrar(email);
});
after(async () => { await api?.parar(); await pool?.end(); await borrarBaseDeDatos('permisos'); });

test('cada ruta protegida rechaza a los roles no autorizados con 403', async () => {
  const errores = [];
  for (const [clave, [operacion, roles]] of Object.entries(OPERACIONES)) {
    const [metodo, ruta] = clave.split(' ');
    for (const rol of Object.keys(ROLES).filter((r) => !roles.includes(r))) {
      const r = await http.llamar(tokens[rol], metodo, rellenar(ruta), metodo === 'GET' || metodo === 'DELETE' ? undefined : {});
      if (r.status !== 403) errores.push(`${rol} ${clave} (${operacion}) -> ${r.status}`);
    }
  }
  assert.deepEqual(errores, []);
});

test('los accesos denegados quedan en la auditoría', async () => {
  const n = (await pool.query(`SELECT count(*)::int n FROM registro_auditoria WHERE accion='ACCESO_DENEGADO'`)).rows[0].n;
  assert.ok(n > 50, `solo ${n} accesos denegados auditados`);
});

test('sin sesión, cualquier ruta protegida devuelve 401', async () => {
  const errores = [];
  for (const clave of Object.keys(OPERACIONES)) {
    const [metodo, ruta] = clave.split(' ');
    const r = await http.llamar(null, metodo, rellenar(ruta), metodo === 'GET' || metodo === 'DELETE' ? undefined : {});
    if (r.status !== 401) errores.push(`${clave} -> ${r.status}`);
  }
  assert.deepEqual(errores, []);
});

test('las consultas permitidas responden sin errores internos para cada rol', async () => {
  const errores = [];
  for (const [clave, [, roles]] of Object.entries(OPERACIONES)) {
    const [metodo, ruta] = clave.split(' ');
    if (metodo !== 'GET') continue;
    for (const rol of roles) {
      const r = await http.llamar(tokens[rol], metodo, rellenar(ruta));
      if (r.status >= 500) errores.push(`${rol} ${clave} -> ${r.status} ${JSON.stringify(r.datos)}`);
    }
  }
  assert.deepEqual(errores, []);
});

test('un operativo no ve clientes ni facturas fuera de su cartera', async () => {
  const ajeno = (await pool.query(`SELECT c.id FROM cliente c WHERE NOT EXISTS (SELECT 1 FROM asignacion_cliente a WHERE a.cliente_id=c.id AND a.usuario_id=3)
    AND NOT EXISTS (SELECT 1 FROM delegacion d JOIN asignacion_cliente a ON a.usuario_id=d.origen_id WHERE d.suplente_id=3 AND a.cliente_id=c.id) LIMIT 1`)).rows[0].id;
  const factura = (await pool.query(`SELECT id FROM factura WHERE cliente_id=$1 LIMIT 1`, [ajeno])).rows[0];
  assert.equal((await http.llamar(tokens.operativo, 'GET', `/api/clients/${ajeno}/contacts`)).status, 403);
  assert.equal((await http.llamar(tokens.operativo, 'POST', `/api/clients/${ajeno}/pause`, { reason: 'x' })).status, 403);
  if (factura) {
    assert.equal((await http.llamar(tokens.operativo, 'GET', `/api/invoices/${factura.id}/pdf`)).status, 403);
    assert.equal((await http.llamar(tokens.operativo, 'POST', `/api/invoices/${factura.id}/pay`, { amount: 1 })).status, 403);
  }
  const lista = (await http.llamar(tokens.operativo, 'GET', '/api/clients')).datos;
  assert.ok(!lista.some((c) => Number(c.id) === Number(ajeno)), 'el listado incluye un cliente ajeno');
});
