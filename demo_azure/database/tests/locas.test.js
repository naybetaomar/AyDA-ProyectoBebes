// Pruebas «locas»: lo que haría un usuario malintencionado, despistado o muy rápido.
// Concurrencia, inyección SQL, HTML malicioso, entradas absurdas, tokens falsos y fuerza bruta.
// Regla general: el servidor puede decir que no (4xx), pero nunca debe romperse (5xx) ni dejar datos incoherentes.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { baseDeDatosNueva, esquemaE2, arrancarApi, clienteHttp, borrarBaseDeDatos } from './entorno.js';

let api, pool, http, SA, AD, OP;
const q = async (sql, p = []) => (await pool.query(sql, p)).rows;
const sin5xx = (r, contexto) => assert.ok(r.status < 500, `${contexto} -> ${r.status} ${JSON.stringify(r.datos)}`);

before(async () => {
  const url = await baseDeDatosNueva('locas');
  pool = await esquemaE2(url, { demo: true });
  api = await arrancarApi(url, 3903);
  http = clienteHttp(api.base);
  SA = await http.entrar('ana@turbine.local'); AD = await http.entrar('carlos@turbine.local'); OP = await http.entrar('laura@turbine.local');
});
after(async () => { await api?.parar(); await pool?.end(); await borrarBaseDeDatos('locas'); });

async function clienteDeLaura() {
  return (await q(`SELECT c.id FROM cliente c JOIN asignacion_cliente a ON a.cliente_id=c.id AND a.usuario_id=3 AND a.hasta IS NULL ORDER BY c.id LIMIT 1`))[0].id;
}
async function borrador(token = OP, precio = 100) {
  const r = await http.llamar(token, 'POST', '/api/invoices', { cliente_id: await clienteDeLaura(), lines: [{ description: 'Prueba', quantity: 1, unit_price: precio, tax_rate: 21 }] });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  return r.datos;
}
async function emitida(precio = 100) {
  const b = await borrador(OP, precio);
  const r = await http.llamar(OP, 'POST', `/api/invoices/${b.id}/emit`);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  return r.datos;
}

describe('Concurrencia', () => {
  test('25 pagos simultáneos con la misma clave de idempotencia cobran una sola vez', async () => {
    const f = await emitida(100);
    const respuestas = await Promise.all(Array.from({ length: 25 }, () =>
      http.llamar(OP, 'POST', `/api/invoices/${f.id}/pay`, { amount: 50, idempotency_key: 'carrera' }, { 'Idempotency-Key': 'carrera' })));
    respuestas.forEach((r, i) => sin5xx(r, `pago ${i}`));
    assert.ok(respuestas.every((r) => r.status === 200), respuestas.map((r) => r.status).join(','));
    assert.equal((await q(`SELECT count(*)::int n FROM movimiento_cobro WHERE id_externo='carrera'`))[0].n, 1);
    assert.equal(Number((await q('SELECT SUM(importe_aplicado) s FROM conciliacion WHERE factura_id=$1', [f.id]))[0].s), 50);
  });

  test('20 pagos simultáneos distintos nunca aplican más que el total de la factura', async () => {
    const f = await emitida(100); // total 121
    const respuestas = await Promise.all(Array.from({ length: 20 }, (_, i) =>
      http.llamar(OP, 'POST', `/api/invoices/${f.id}/pay`, { amount: 10, idempotency_key: `multi-${i}` }, { 'Idempotency-Key': `multi-${i}` })));
    respuestas.forEach((r, i) => sin5xx(r, `pago ${i}`));
    const aplicado = Number((await q('SELECT COALESCE(SUM(importe_aplicado),0) s FROM conciliacion WHERE factura_id=$1 AND fecha_deshecho IS NULL', [f.id]))[0].s);
    assert.ok(aplicado <= 121, `aplicado ${aplicado}`);
    assert.equal((await q('SELECT estado_cobro FROM factura WHERE id=$1', [f.id]))[0].estado_cobro, 'PAGADA');
  });

  test('10 devoluciones simultáneas del mismo excedente devuelven una sola vez (RB-40)', async () => {
    const f = await emitida(100); // total 121
    const pago = await http.llamar(OP, 'POST', `/api/invoices/${f.id}/pay`, { amount: 200, idempotency_key: 'exceso-dv' }, { 'Idempotency-Key': 'exceso-dv' });
    assert.equal(pago.status, 200, JSON.stringify(pago.datos));
    const mov = (await q(`SELECT id FROM movimiento_cobro WHERE id_externo LIKE '%exceso-dv%'`))[0].id;
    const respuestas = await Promise.all(Array.from({ length: 10 }, () =>
      http.llamar(AD, 'POST', `/api/reconciliation/${mov}/refund`, { motivo: 'Pago de más' })));
    respuestas.forEach((r, i) => sin5xx(r, `devolución ${i}`));
    assert.equal(respuestas.filter((r) => r.status === 200).length, 1);
    const devuelto = Number((await q(`SELECT COALESCE(SUM(importe),0) s FROM devolucion WHERE movimiento_cobro_id=$1 AND estado<>'FALLIDA'`, [mov]))[0].s);
    assert.equal(devuelto, 79);
  });

  test('10 aprobaciones simultáneas de la misma reasignación la aplican una sola vez (RB-41)', async () => {
    const cliente = (await q(`SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=3 AND hasta IS NULL ORDER BY cliente_id DESC LIMIT 1`))[0].cliente_id;
    const pedida = await http.llamar(AD, 'PUT', `/api/clients/${cliente}/assignment`, { usuario_id: 5, motivo: 'Prueba de concurrencia' });
    assert.equal(pedida.status, 200, JSON.stringify(pedida.datos));
    assert.equal(pedida.datos.pendiente, true);
    const respuestas = await Promise.all(Array.from({ length: 10 }, () =>
      http.llamar(SA, 'POST', `/api/reassignments/${pedida.datos.peticionId}/aprobar`, {})));
    respuestas.forEach((r, i) => sin5xx(r, `aprobación ${i}`));
    assert.equal(respuestas.filter((r) => r.status === 200).length, 1);
    assert.equal((await q('SELECT count(*)::int n FROM asignacion_cliente WHERE cliente_id=$1 AND hasta IS NULL', [cliente]))[0].n, 1);
    assert.equal((await q('SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1 AND hasta IS NULL', [cliente]))[0].usuario_id, '5');
  });

  test('5 cesiones simultáneas del Superadministrador dejan exactamente uno (RB-39)', async () => {
    const respuestas = await Promise.all(Array.from({ length: 5 }, () =>
      http.llamar(SA, 'POST', '/api/users/cede-superadmin', { nuevo_superadministrador_id: 2, destino: 'administrador' })));
    respuestas.forEach((r, i) => sin5xx(r, `cesión ${i}`));
    assert.equal(respuestas.filter((r) => r.status === 200).length, 1);
    assert.deepEqual((await q("SELECT id FROM usuario WHERE rol='SUPERADMINISTRADOR' AND activo")).map((u) => u.id), ['2']);
    // Se devuelve el rol para no afectar a las demás pruebas.
    const vuelta = await http.llamar(AD, 'POST', '/api/users/cede-superadmin', { nuevo_superadministrador_id: 1, destino: 'administrador' });
    assert.equal(vuelta.status, 200, JSON.stringify(vuelta.datos));
  });

  test('20 emisiones simultáneas dan números correlativos, únicos y sin huecos', async () => {
    const borradores = [];
    for (let i = 0; i < 20; i++) borradores.push(await borrador());
    const respuestas = await Promise.all(borradores.map((b) => http.llamar(OP, 'POST', `/api/invoices/${b.id}/emit`)));
    respuestas.forEach((r, i) => sin5xx(r, `emisión ${i}`));
    const numeros = respuestas.map((r) => Number(r.datos.numero_factura.split('-')[2])).sort((a, b) => a - b);
    assert.equal(new Set(numeros).size, 20);
    assert.equal(numeros[19] - numeros[0], 19, `hay huecos: ${numeros.join(',')}`);
  });

  test('10 emisiones simultáneas de la misma factura le dan un solo número', async () => {
    const b = await borrador();
    const respuestas = await Promise.all(Array.from({ length: 10 }, () => http.llamar(OP, 'POST', `/api/invoices/${b.id}/emit`)));
    respuestas.forEach((r, i) => sin5xx(r, `emisión ${i}`));
    const numeros = new Set(respuestas.filter((r) => r.status === 200).map((r) => r.datos.numero_factura));
    assert.equal(numeros.size, 1);
    const enSerie = (await q(`SELECT count(*)::int n FROM factura WHERE numero_factura=$1`, [[...numeros][0]]))[0].n;
    assert.equal(enSerie, 1);
  });

  test('dos responsables aprobando y rechazando la misma solicitud a la vez: solo cuenta una decisión', async () => {
    const b = await borrador(OP, 6000); // sobre el umbral -> pendiente de aprobación
    const s = (await q('SELECT id FROM solicitud_excepcion WHERE factura_id=$1', [b.id]))[0].id;
    const respuestas = await Promise.all([
      http.llamar(SA, 'POST', `/api/approvals/${s}/aprobar`, { comment: 'sí' }),
      http.llamar(SA, 'POST', `/api/approvals/${s}/rechazar`, { comment: 'no' }),
      http.llamar(SA, 'POST', `/api/approvals/${s}/aprobar`, { comment: 'sí otra vez' })
    ]);
    respuestas.forEach((r, i) => sin5xx(r, `decisión ${i}`));
    assert.equal(respuestas.filter((r) => r.status === 200).length, 1, respuestas.map((r) => r.status).join(','));
    const fila = (await q('SELECT s.estado, f.estado_documental FROM solicitud_excepcion s JOIN factura f ON f.id=s.factura_id WHERE s.id=$1', [s]))[0];
    assert.ok((fila.estado === 'APROBADA' && fila.estado_documental === 'EMITIDA') || (fila.estado === 'RECHAZADA' && fila.estado_documental === 'BORRADOR'), JSON.stringify(fila));
  });
});

describe('Inyección SQL', () => {
  const ataques = ["' OR '1'='1", "'; DROP TABLE cliente; --", "1; DELETE FROM factura", "\\'; SELECT pg_sleep(5); --", '%_%', "' UNION SELECT credencial_hash FROM usuario --"];
  test('la búsqueda, los filtros y los formularios tratan el texto como texto', async () => {
    const antes = (await q('SELECT (SELECT count(*) FROM cliente)::int c, (SELECT count(*) FROM factura)::int f'))[0];
    for (const ataque of ataques) {
      const inicio = Date.now();
      sin5xx(await http.llamar(OP, 'GET', `/api/search?q=${encodeURIComponent(ataque)}`), `búsqueda ${ataque}`);
      sin5xx(await http.llamar(SA, 'GET', `/api/audit?q=${encodeURIComponent(ataque)}&action=${encodeURIComponent(ataque)}&user=${encodeURIComponent(ataque)}`), `auditoría ${ataque}`);
      sin5xx(await http.llamar(OP, 'POST', '/api/comments', { cliente_id: await clienteDeLaura(), text: ataque }), `comentario ${ataque}`);
      sin5xx(await http.llamar(OP, 'POST', '/api/tags', { name: ataque }), `etiqueta ${ataque}`);
      assert.ok(Date.now() - inicio < 4000, `posible inyección con pg_sleep: ${ataque}`);
    }
    const despues = (await q('SELECT (SELECT count(*) FROM cliente)::int c, (SELECT count(*) FROM factura)::int f'))[0];
    assert.equal(despues.c, antes.c);
    assert.ok(despues.f >= antes.f);
    const r = await http.llamar(OP, 'GET', `/api/search?q=${encodeURIComponent("' UNION SELECT credencial_hash FROM usuario --")}`);
    assert.ok(!JSON.stringify(r.datos).includes('scrypt$'), 'la búsqueda filtró hashes de contraseñas');
  });

  test('los identificadores raros en la URL no rompen nada', async () => {
    for (const id of ["1'", 'abc', '-1', '0', '99999999999999999999999', '1;DROP TABLE factura', '..%2F..%2Fetc%2Fpasswd', '1e400', 'NaN']) {
      sin5xx(await http.llamar(OP, 'GET', `/api/invoices/${id}/pdf`), `pdf ${id}`);
      sin5xx(await http.llamar(OP, 'GET', `/api/balance/${id}`), `saldo ${id}`);
      sin5xx(await http.llamar(AD, 'POST', `/api/incidents/${id}/close`, {}), `cerrar incidencia ${id}`);
    }
  });
});

describe('Contenido HTML malicioso (XSS)', () => {
  const carga = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';
  test('se guarda tal cual como texto y la API no lo interpreta', async () => {
    const r = await http.llamar(OP, 'POST', '/api/clients', { razon_social: `${carga} SL`, identificador_fiscal: 'BXSS0001', pais: 'ES', moneda: 'EUR', direccion: carga, contacto_email: 'x@x.example', contacto_nombre: carga });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    const lista = (await http.llamar(OP, 'GET', '/api/clients')).datos;
    assert.ok(lista.some((c) => c.razon_social === `${carga} SL`));
  });
});

describe('Entradas absurdas', () => {
  test('importes y cantidades sin sentido', async () => {
    const cliente = await clienteDeLaura();
    const casos = [
      { quantity: 'abc', unit_price: 10 }, { quantity: 1, unit_price: 'diez' }, { quantity: 1e300, unit_price: 1e300 },
      { quantity: -5, unit_price: 10 }, { quantity: 0, unit_price: 10 }, { quantity: 1, unit_price: 99999999999 },
      { quantity: 1, unit_price: 10, tax_rate: 999 }, { quantity: null, unit_price: null, tax_rate: null }, { quantity: 1.5e-10, unit_price: 3 }
    ];
    for (const linea of casos) sin5xx(await http.llamar(OP, 'POST', '/api/invoices', { cliente_id: cliente, lines: [{ description: 'X', ...linea }] }), `línea ${JSON.stringify(linea)}`);
    sin5xx(await http.llamar(OP, 'POST', '/api/invoices', { cliente_id: cliente, lines: 'no es una lista' }), 'líneas como texto');
    sin5xx(await http.llamar(OP, 'POST', '/api/invoices', { cliente_id: cliente, lines: Array.from({ length: 500 }, () => ({ description: 'X', quantity: 1, unit_price: 1 })) }), '500 líneas');
    sin5xx(await http.llamar(OP, 'POST', '/api/invoices', { cliente_id: 'todos', lines: [{ description: 'X', quantity: 1, unit_price: 1 }] }), 'cliente texto');
    const f = await emitida(10);
    for (const amount of ['mucho', -50, 1e308, 'Infinity', null, 0.001])
      sin5xx(await http.llamar(OP, 'POST', `/api/invoices/${f.id}/pay`, { amount, idempotency_key: `abs-${amount}` }, { 'Idempotency-Key': `abs-${amount}` }), `pago ${amount}`);
  });

  test('textos enormes, emojis y caracteres nulos', async () => {
    const enorme = 'A'.repeat(20000);
    sin5xx(await http.llamar(OP, 'POST', '/api/clients', { razon_social: enorme, identificador_fiscal: 'BENORME1', direccion: 'x' }), 'razón social de 20.000 caracteres');
    sin5xx(await http.llamar(OP, 'POST', '/api/clients', { razon_social: 'Cliente 🚀🔥 Ñandú ÄÖÜ 中文 SL', identificador_fiscal: 'BEMOJI01', direccion: 'Calle 🌍' }), 'emojis');
    sin5xx(await http.llamar(OP, 'POST', '/api/clients', { razon_social: 'Nulo\u0000SL', identificador_fiscal: 'BNULO\u00001', direccion: 'x' }), 'carácter nulo');
    sin5xx(await http.llamar(OP, 'POST', '/api/comments', { cliente_id: await clienteDeLaura(), text: enorme.repeat(5) }), 'comentario de 100.000 caracteres');
    sin5xx(await http.llamar(OP, 'POST', '/api/clients', { razon_social: 'País raro SL', identificador_fiscal: 'BPAIS001', pais: 'ESPAÑA', moneda: 'EUROS', direccion: 'x' }), 'país y moneda largos');
    sin5xx(await http.llamar(OP, 'POST', '/api/clients', { razon_social: 123, identificador_fiscal: ['a'], direccion: { x: 1 } }), 'tipos equivocados');
  });

  test('fechas imposibles', async () => {
    const b = await borrador();
    for (const fecha of ['2026-02-30', '2026-13-01', '0000-00-00', '9999-99-99', 'mañana', '2026-1-1'])
      sin5xx(await http.llamar(OP, 'PUT', `/api/invoices/${b.id}/schedule`, { fecha }), `programar ${fecha}`);
    sin5xx(await http.llamar(OP, 'POST', `/api/clients/${await clienteDeLaura()}/commercial`, { fecha_inicio: '2026-02-30', rango_tarifa_id: 1 }), 'relación 30 de febrero');
    sin5xx(await http.llamar(AD, 'POST', '/api/delegations', { usuario_origen_id: 3, usuario_suplente_id: 4, hasta: '2027-02-30' }), 'delegación 30 de febrero');
    sin5xx(await http.llamar(AD, 'POST', '/api/accounting-periods/99999/77/close', {}), 'cerrar mes 77');
    sin5xx(await http.llamar(AD, 'PUT', '/api/goals', { type: 'mensual', period: '2026-13', billed: 1, collected: 1 }), 'objetivo mes 13');
    sin5xx(await http.llamar(SA, 'GET', '/api/audit?from=2026-02-30&to=nunca'), 'auditoría con fechas raras');
  });

  test('cuerpos rotos, vacíos o gigantes', async () => {
    sin5xx(await http.llamar(OP, 'POST', '/api/invoices', '{"cliente_id": 1, "lines": [ROTO'), 'JSON roto');
    sin5xx(await http.llamar(OP, 'POST', '/api/invoices', ''), 'cuerpo vacío');
    sin5xx(await http.llamar(OP, 'POST', '/api/invoices', 'null'), 'cuerpo null');
    sin5xx(await http.llamar(OP, 'POST', '/api/invoices', '[]'), 'cuerpo lista');
    // 3 MB: el servidor lo corta (413) o cierra la conexión; en ambos casos sigue vivo después.
    try { assert.equal((await http.llamar(OP, 'POST', '/api/comments', { cliente_id: 1, text: 'x'.repeat(3 * 1024 * 1024) })).status, 413); }
    catch (error) { assert.match(String(error.cause?.code || error.message), /ECONNRESET|EPIPE|fetch failed|UND_ERR/); }
    assert.equal((await http.llamar(null, 'GET', '/api/health')).status, 200);
  });
});

describe('Sesiones y tokens', () => {
  test('tokens falsos, vacíos, larguísimos o ajenos no sirven', async () => {
    for (const token of ['abc', '0'.repeat(64), 'x'.repeat(10000), "' OR 1=1 --", '../../etc/passwd'])
      assert.equal((await http.llamar(token, 'GET', '/api/clients')).status, 401, `token ${token.slice(0, 20)}`);
    const r = await fetch(`${api.base}/api/clients`, { headers: { authorization: 'Basic YW5hOmRlbW8=' } });
    assert.equal(r.status, 401);
  });

  test('un token deja de valer al cerrar sesión', async () => {
    const t = await http.entrar('miguel@turbine.local');
    assert.equal((await http.llamar(t, 'GET', '/api/clients')).status, 200);
    await http.llamar(t, 'POST', '/api/auth/logout', {});
    assert.equal((await http.llamar(t, 'GET', '/api/clients')).status, 401);
  });

  // El script guarda los instantes como TIMESTAMP en UTC: «ahora» es now() AT TIME ZONE 'UTC'.
  test('una sesión caduca tras 30 minutos sin actividad y la actividad la renueva (A-06)', async () => {
    const t = await http.entrar('miguel@turbine.local');
    await q(`UPDATE sesion SET inicio = (now() AT TIME ZONE 'UTC') - interval '1 hour', ultima_actividad = (now() AT TIME ZONE 'UTC') - interval '29 minutes' WHERE usuario_id=(SELECT id FROM usuario WHERE email='miguel@turbine.local') AND cerrada_en IS NULL`);
    assert.equal((await http.llamar(t, 'GET', '/api/clients')).status, 200, 'a los 29 min aún vale, y se renueva');
    await q(`UPDATE sesion SET inicio = (now() AT TIME ZONE 'UTC') - interval '1 hour', ultima_actividad = (now() AT TIME ZONE 'UTC') - interval '31 minutes' WHERE usuario_id=(SELECT id FROM usuario WHERE email='miguel@turbine.local') AND cerrada_en IS NULL`);
    assert.equal((await http.llamar(t, 'GET', '/api/clients')).status, 401, 'a los 31 min ya no');
  });

  test('el bloqueo por fuerza bruta se levanta solo al pasar los 15 minutos (A-07)', async () => {
    for (let i = 0; i < 5; i++) await http.llamar(null, 'POST', '/api/auth/login', { email: 'elena@turbine.local', password: `mala${i}` });
    assert.equal((await http.llamar(null, 'POST', '/api/auth/login', { email: 'elena@turbine.local', password: 'demo' })).status, 423);
    const [{ minutos }] = await q(`SELECT round(extract(epoch FROM bloqueado_hasta - (now() AT TIME ZONE 'UTC')) / 60) AS minutos FROM usuario WHERE email='elena@turbine.local'`);
    assert.equal(Number(minutos), 15);
    await q(`UPDATE usuario SET bloqueado_hasta = (now() AT TIME ZONE 'UTC') - interval '1 second' WHERE email='elena@turbine.local'`);
    assert.equal((await http.llamar(null, 'POST', '/api/auth/login', { email: 'elena@turbine.local', password: 'demo' })).status, 200);
  });

  test('las cabeceras de rol del navegador se ignoran', async () => {
    const r = await http.llamar(OP, 'GET', '/api/audit', undefined, { 'x-user-role': 'superadministrador', 'x-user-id': '1' });
    assert.equal(r.status, 403);
  });

  test('fuerza bruta: 5 fallos bloquean la cuenta, aunque luego se acierte; las demás cuentas siguen funcionando', async () => {
    for (let i = 0; i < 5; i++) await http.llamar(null, 'POST', '/api/auth/login', { email: 'elena@turbine.local', password: `mala${i}` });
    const conLaBuena = await http.llamar(null, 'POST', '/api/auth/login', { email: 'elena@turbine.local', password: 'demo' });
    assert.equal(conLaBuena.status, 423);
    assert.equal((await http.llamar(null, 'POST', '/api/auth/login', { email: 'miguel@turbine.local', password: 'demo' })).status, 200);
  });

  test('los errores de inicio de sesión no revelan qué correos existen', async () => {
    const existe = await http.llamar(null, 'POST', '/api/auth/login', { email: 'carlos@turbine.local', password: 'mala' });
    const noExiste = await http.llamar(null, 'POST', '/api/auth/login', { email: 'nadie@turbine.local', password: 'mala' });
    assert.equal(existe.status, noExiste.status);
    assert.deepEqual(existe.datos, noExiste.datos);
  });

  test('ningún listado devuelve hashes de contraseñas ni tokens', async () => {
    for (const ruta of ['/api/users', '/api/clients', '/api/audit', '/api/assignments', '/api/delegations', '/api/auth/me']) {
      const texto = JSON.stringify((await http.llamar(SA, 'GET', ruta)).datos);
      assert.ok(!texto.includes('scrypt$') && !texto.includes('"credencial_hash"') && !texto.includes('"token_hash"'), ruta);
    }
  });
});
