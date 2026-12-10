// Pruebas unitarias de las reglas de negocio (dominio.js) y de las restricciones del script de la E2.
// Cada prueba trabaja dentro de una transacción que se deshace al final: no se arrastran datos entre pruebas.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { baseDeDatosNueva, esquemaE2, borrarBaseDeDatos } from './entorno.js';
import {
  crearBorrador, emitirFactura, registrarCobro, recalcularCobro, solicitarAprobacion, leerConfiguracion,
  guardarConfiguracion, asignarCliente, cerrarAsignacion, generarRecurrentes, enviarFactura, pdfVerificado, sha256,
  devolverExcedente, SIN_APLICAR_SQL, comprobarCambioRol, cederSuperadministracion, solicitarReasignacion, resolverReasignacion
} from '../dominio.js';
import { crearCanalCorreo, AdaptadorSendGrid, CanalCorreoSimulado, usarCanalCorreo, canalCorreo, conCorreoSimulado } from '../correo.js';

let pool;
const hoy = () => new Date().toISOString().slice(0, 10);
const desplazar = (dias) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };

before(async () => {
  process.env.PDF_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'turbine-unit-'));
  pool = await esquemaE2(await baseDeDatosNueva('unitarias'));
});
after(async () => {
  await pool.end();
  await borrarBaseDeDatos('unitarias');
  await fs.rm(process.env.PDF_DIR, { recursive: true, force: true });
});

// Ejecuta la prueba en una transacción que siempre se deshace.
async function enAislado(prueba) {
  const db = await pool.connect();
  try { await db.query('BEGIN'); await prueba(db); } finally { await db.query('ROLLBACK'); db.release(); }
}

async function clienteDePrueba(db, { pais = 'ES', moneda = 'EUR' } = {}) {
  const sufijo = Math.random().toString(36).slice(2, 8);
  return (await db.query(`INSERT INTO cliente(razon_social,identificador_fiscal,pais,moneda,direccion)
    VALUES ($1,$2,$3,$4,'Calle Prueba 1') RETURNING *`, [`Prueba ${sufijo} SL`, `B${sufijo}`, pais, moneda])).rows[0];
}
async function facturaEmitida(db, importe = 100, opciones = {}) {
  const cliente = await clienteDePrueba(db);
  const b = await crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas: [{ concepto: 'X', cantidad: 1, precio: importe, porcentaje: 21 }] });
  return emitirFactura(db, b.id, 2, opciones);
}

describe('Importes de las facturas', () => {
  test('base, impuestos y total cuadran (ck_factura_total) con 500 combinaciones aleatorias', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    const porcentajes = [0, 4, 10, 21];
    for (let i = 0; i < 500; i++) {
      const lineas = Array.from({ length: 1 + (i % 4) }, () => ({
        concepto: 'L', cantidad: Math.ceil(Math.random() * 50), precio: Math.round(Math.random() * 100000) / 100,
        porcentaje: porcentajes[Math.floor(Math.random() * 4)]
      }));
      const descuento = [0, 5, 12.5, 33][i % 4];
      const f = await crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas, descuento });
      assert.equal(Number(f.total).toFixed(2), (Number(f.base_imponible) + Number(f.impuestos)).toFixed(2));
      assert.ok(Number(f.total) >= 0);
    }
  }));

  test('importes conocidos: 2 × 100,555 € al 21 % y 50 € al 10 %', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    const f = await crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas: [
      { concepto: 'A', cantidad: 2, precio: 100.555, porcentaje: 21 }, { concepto: 'B', cantidad: 1, precio: 50, porcentaje: 10 }] });
    // 100,555 se redondea a 100,56 € (céntimos) -> 201,12 de base; 42,24 + 5,00 de impuestos
    assert.equal(f.base_imponible, '251.12');
    assert.equal(f.impuestos, '47.24');
    assert.equal(f.total, '298.36');
  }));

  test('un impuesto sin configurar se rechaza', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    await assert.rejects(crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas: [{ concepto: 'X', precio: 10, porcentaje: 7 }] }), /impuesto/);
  }));

  test('cantidad cero o negativa se rechaza', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    await assert.rejects(crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas: [{ concepto: 'X', cantidad: 0, precio: 10 }] }), /cantidad/);
    await assert.rejects(crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas: [{ concepto: 'X', cantidad: -2, precio: 10 }] }), /cantidad/);
  }));

  test('el motivo solo se guarda en rectificativas (ck_factura_rectificativa)', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    const f = await crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, motivo: 'no debe guardarse', lineas: [{ concepto: 'X', precio: 10 }] });
    assert.equal(f.motivo, null);
  }));
});

describe('Emisión', () => {
  test('numera de forma correlativa y sin huecos dentro de la serie', () => enAislado(async (db) => {
    const numeros = [];
    for (let i = 0; i < 10; i++) numeros.push((await facturaEmitida(db)).numero_factura);
    const secuencia = numeros.map((n) => Number(n.split('-')[2]));
    for (let i = 1; i < secuencia.length; i++) assert.equal(secuencia[i], secuencia[i - 1] + 1);
    assert.match(numeros[0], /^TB-\d{4}-\d{5}$/);
  }));

  test('fija serie, periodo, vencimiento, PDF y hash en el mismo momento', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    assert.equal(f.estado_documental, 'EMITIDA');
    assert.equal(f.estado_cobro, 'PENDIENTE');
    assert.equal(f.estado_envio, 'SIN_ENVIAR');
    assert.ok(f.serie_facturacion_id && f.periodo_contable_id && f.ruta_pdf);
    assert.equal(f.hash_pdf, sha256(await fs.readFile(f.ruta_pdf)));
    assert.equal(f.fecha_vencimiento, desplazar(30));
  }));

  test('no emite dos veces la misma factura', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await assert.rejects(emitirFactura(db, f.id, 2), /ya está emitida/);
  }));

  test('no emite en un periodo contable cerrado', () => enAislado(async (db) => {
    await db.query(`INSERT INTO periodo_contable(tipo,inicio,fin,estado) VALUES ('MES', date_trunc('month', now())::date,
      (date_trunc('month', now()) + INTERVAL '1 month -1 day')::date, 'CERRADO')`);
    const cliente = await clienteDePrueba(db);
    const b = await crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas: [{ concepto: 'X', precio: 10 }] });
    await assert.rejects(emitirFactura(db, b.id, 2), /cerrado/);
  }));

  test('un cliente sin dirección no se puede facturar', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    await db.query(`UPDATE cliente SET direccion='' WHERE id=$1`, [cliente.id]);
    const b = await crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas: [{ concepto: 'X', precio: 10 }] });
    await assert.rejects(emitirFactura(db, b.id, 2), /datos fiscales/);
  }));

  test('el PDF borrado se reproduce idéntico y uno manipulado no pasa la verificación', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await fs.rm(f.ruta_pdf);
    const { hashCalculado } = await pdfVerificado(db, f);
    assert.equal(hashCalculado, f.hash_pdf);
    await fs.writeFile(f.ruta_pdf, 'manipulado');
    assert.notEqual((await pdfVerificado(db, f)).hashCalculado, f.hash_pdf);
  }));

  test('una rectificativa va a la serie TR, no tiene cobro y deja la original RECTIFICADA', () => enAislado(async (db) => {
    const original = await facturaEmitida(db, 1000);
    const r = await crearBorrador(db, { clienteId: original.cliente_id, usuarioId: 2, tipo: 'RECTIFICATIVA', motivo: 'Ajuste',
      facturaRectificadaId: original.id, lineas: [{ concepto: 'R', precio: -210, porcentaje: 0 }] });
    const emitida = await emitirFactura(db, r.id, 2);
    assert.match(emitida.numero_factura, /^TR-/);
    assert.equal(emitida.estado_cobro, null);
    assert.equal((await db.query('SELECT estado_documental FROM factura WHERE id=$1', [original.id])).rows[0].estado_documental, 'RECTIFICADA');
  }));
});

describe('Restricciones del script (triggers)', () => {
  test('una factura emitida no se puede modificar', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await assert.rejects(db.query('UPDATE factura SET total=1, base_imponible=1, impuestos=0 WHERE id=$1', [f.id]), /no se puede modificar/);
  }));
  test('pero sí sus estados de cobro y envío', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await db.query(`UPDATE factura SET estado_cobro='VENCIDA', estado_envio='ENVIADA' WHERE id=$1`, [f.id]);
  }));
  test('una emitida no vuelve a borrador', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await assert.rejects(db.query(`UPDATE factura SET estado_documental='BORRADOR' WHERE id=$1`, [f.id]), /Transición no permitida/);
  }));
  test('solo se borran borradores', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await assert.rejects(db.query('DELETE FROM factura WHERE id=$1', [f.id]), /solo se borran borradores/);
  }));
  test('las líneas de una emitida no se tocan', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await assert.rejects(db.query('UPDATE linea_factura SET precio_unitario=0 WHERE factura_id=$1', [f.id]), /no es un borrador/);
  }));
  test('la auditoría no se modifica, no se borra y no se vacía', () => enAislado(async (db) => {
    await db.query('SAVEPOINT a');
    await assert.rejects(db.query(`UPDATE registro_auditoria SET accion='X'`), /no se modifica/);
    await db.query('ROLLBACK TO SAVEPOINT a');
    await assert.rejects(db.query('DELETE FROM registro_auditoria'), /no se modifica/);
    await db.query('ROLLBACK TO SAVEPOINT a');
    await assert.rejects(db.query('TRUNCATE registro_auditoria'), /no se modifica/);
  }));
  test('una solicitud no la puede aprobar quien la pidió (cuatro ojos)', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    const b = await crearBorrador(db, { clienteId: cliente.id, usuarioId: 3, lineas: [{ concepto: 'X', precio: 9000 }] });
    const s = await solicitarAprobacion(db, b, 'FACTURA_SOBRE_UMBRAL', null, 3);
    await assert.rejects(db.query(`UPDATE solicitud_excepcion SET estado='APROBADA', aprobador_id=3, fecha_resolucion=now() WHERE id=$1`, [s.id]), /FR-74/);
  }));
  test('salvo el Superadministrador: lo que pide queda aprobado por él mismo (Q-11, RB-04)', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    const sa = (await db.query(`SELECT id FROM usuario WHERE rol='SUPERADMINISTRADOR' AND activo`)).rows[0].id;
    const b = await crearBorrador(db, { clienteId: cliente.id, usuarioId: sa, lineas: [{ concepto: 'X', precio: 9000 }] });
    const s = await solicitarAprobacion(db, b, 'FACTURA_SOBRE_UMBRAL', null, sa);
    await db.query(`UPDATE solicitud_excepcion SET estado='APROBADA', aprobador_id=$2, fecha_resolucion=now() WHERE id=$1`, [s.id, sa]);
    assert.equal((await db.query('SELECT estado FROM solicitud_excepcion WHERE id=$1', [s.id])).rows[0].estado, 'APROBADA');
  }));
});

describe('Devoluciones de lo cobrado de más (Q-12, RB-40)', () => {
  const sinAplicar = async (db, id) => Number((await db.query(`SELECT ${SIN_APLICAR_SQL('mc')} AS s FROM movimiento_cobro mc WHERE mc.id=$1`, [id])).rows[0].s);

  test('devuelve el excedente por el mismo medio y a la misma cuenta, y el movimiento sale de revisión', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100); // total 121
    const c = await registrarCobro(db, f.id, { importe: 200, idExterno: 'dv1', usuarioId: 2, cuentaOrigen: 'ES12 3456 7890' });
    const r = await devolverExcedente(db, c.movimientoId, { motivo: 'Pago duplicado del cliente', usuarioId: 2 });
    assert.equal(r.estado, 'EJECUTADA');
    assert.equal(r.importe, 79);
    assert.equal(r.cuentaDestino, 'ES12 3456 7890');
    assert.equal(r.origen, 'PASARELA');
    assert.equal(await sinAplicar(db, c.movimientoId), 0);
    const m = (await db.query('SELECT en_revision FROM movimiento_cobro WHERE id=$1', [c.movimientoId])).rows[0];
    assert.equal(m.en_revision, false);
    const d = (await db.query('SELECT id_externo, fecha_ejecucion FROM devolucion WHERE id=$1', [r.devolucionId])).rows[0];
    assert.ok(d.id_externo && d.fecha_ejecucion);
  }));

  test('no devuelve más de lo que queda sin aplicar, ni de un cobro sin excedente', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100);
    const c = await registrarCobro(db, f.id, { importe: 200, idExterno: 'dv2', usuarioId: 2 });
    await assert.rejects(devolverExcedente(db, c.movimientoId, { importe: 80, motivo: 'x', usuarioId: 2 }), /supera/);
    await assert.rejects(devolverExcedente(db, c.movimientoId, { importe: 10, motivo: '  ', usuarioId: 2 }), /motivo/);
    const g = await facturaEmitida(db, 100);
    const exacto = await registrarCobro(db, g.id, { importe: 121, idExterno: 'dv3', usuarioId: 2 });
    await assert.rejects(devolverExcedente(db, exacto.movimientoId, { motivo: 'x', usuarioId: 2 }), /sin aplicar/);
  }));

  test('una devolución fallida deja el importe otra vez sin aplicar, avisa y se puede reintentar', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100);
    const c = await registrarCobro(db, f.id, { importe: 200, idExterno: 'dv4', usuarioId: 2 });
    const r = await devolverExcedente(db, c.movimientoId, { motivo: 'x', usuarioId: 2, simularFallo: true });
    assert.equal(r.estado, 'FALLIDA');
    assert.equal(await sinAplicar(db, c.movimientoId), 79);
    assert.equal((await db.query(`SELECT count(*)::int n FROM notificacion WHERE titulo='Devolución fallida'`)).rows[0].n, 1);
    assert.equal((await devolverExcedente(db, c.movimientoId, { motivo: 'reintento', usuarioId: 2 })).estado, 'EJECUTADA');
  }));

  test('la base de datos lo impide aunque se salte la aplicación (moneda y límite)', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100);
    const c = await registrarCobro(db, f.id, { importe: 200, idExterno: 'dv5', usuarioId: 2 });
    await db.query('SAVEPOINT p1');
    await assert.rejects(db.query(`INSERT INTO devolucion(movimiento_cobro_id,importe,moneda,motivo) VALUES ($1,80,'EUR','x')`, [c.movimientoId]), /supera/);
    await db.query('ROLLBACK TO SAVEPOINT p1');
    await assert.rejects(db.query(`INSERT INTO devolucion(movimiento_cobro_id,importe,moneda,motivo) VALUES ($1,10,'USD','x')`, [c.movimientoId]), /moneda/);
    await db.query('ROLLBACK TO SAVEPOINT p1');
  }));
});

describe('Usuarios: cambio de rol, cesión y reasignación (Q-10, Q-11, Q-13)', () => {
  // Usuarios base: 1 Ana (Superadministrador), 2 Carlos (Administrador), 3 Laura, 4 Miguel y 5 Elena (operativos).
  const usuario = async (db, id) => (await db.query('SELECT id,nombre,rol,activo FROM usuario WHERE id=$1', [id])).rows[0];
  const superadmins = async (db) => (await db.query("SELECT id FROM usuario WHERE rol='SUPERADMINISTRADOR' AND activo")).rows.map((u) => Number(u.id));

  test('un operativo con clientes o con incidencias abiertas no cambia de rol (RB-42), y el script también lo impide', () => enAislado(async (db) => {
    const c = await clienteDePrueba(db);
    await asignarCliente(db, c.id, 3, 2);
    await assert.rejects(comprobarCambioRol(db, await usuario(db, 3), 'ADMINISTRADOR'), /1 cliente\(s\) asignado\(s\).*RB-42/);
    await comprobarCambioRol(db, await usuario(db, 3), 'OPERATIVO'); // seguir igual no es subir de rol
    await db.query('SAVEPOINT p1');
    await assert.rejects(db.query("UPDATE usuario SET rol='ADMINISTRADOR' WHERE id=3"), /RB-42/);
    await db.query('ROLLBACK TO SAVEPOINT p1');
    await db.query(`INSERT INTO incidencia(tipo,prioridad,descripcion,cliente_id,responsable_id) VALUES ('COBRO','MEDIA','Prueba',$1,2)`, [c.id]);
    await assert.rejects(comprobarCambioRol(db, await usuario(db, 2), 'OPERATIVO'), /1 incidencia\(s\) abierta\(s\)/);
  }));

  test('el Superadministrador cede su rol a un Administrador y elige su destino; siempre queda uno', () => enAislado(async (db) => {
    const r = await cederSuperadministracion(db, 1, 2, 'USUARIO_OPERATIVO');
    assert.equal(r.nuevo.nombre, 'Carlos Vega');
    assert.equal((await usuario(db, 1)).rol, 'OPERATIVO');
    assert.equal((await usuario(db, 2)).rol, 'SUPERADMINISTRADOR');
    assert.deepEqual(await superadmins(db), [2]);
    const aviso = (await db.query("SELECT titulo FROM notificacion WHERE usuario_destino_id=2 AND tipo='SOLICITUD_RESUELTA'")).rows;
    assert.equal(aviso.length, 1);
  }));

  test('al dejar la aplicación su cuenta se desactiva, no se borra, y se cierran sus sesiones', () => enAislado(async (db) => {
    await db.query("INSERT INTO sesion(usuario_id,inicio,ultima_actividad) VALUES (1,now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC')");
    await cederSuperadministracion(db, 1, 2, 'DEJAR_APLICACION');
    const ana = await usuario(db, 1);
    assert.equal(ana.activo, false);
    assert.deepEqual(await superadmins(db), [2]);
    assert.equal((await db.query('SELECT count(*)::int n FROM sesion WHERE usuario_id=1 AND cerrada_en IS NULL')).rows[0].n, 0);
  }));

  test('solo se cede a un Administrador activo, y solo lo hace el Superadministrador', () => enAislado(async (db) => {
    await assert.rejects(cederSuperadministracion(db, 1, 3, 'ADMINISTRADOR'), /Administrador activo/);
    await assert.rejects(cederSuperadministracion(db, 2, 2, 'ADMINISTRADOR'), /otro usuario/);
    await assert.rejects(cederSuperadministracion(db, 2, 1, 'ADMINISTRADOR'), /Solo el Superadministrador/);
    await assert.rejects(cederSuperadministracion(db, 1, 2, 'JUBILARSE'), /Elige qué haces/);
    assert.deepEqual(await superadmins(db), [1]);
  }));

  test('el script impide dos Superadministradores activos aunque se salte la lógica (RB-39)', () => enAislado(async (db) => {
    await db.query('SAVEPOINT p1');
    await db.query("UPDATE usuario SET rol='SUPERADMINISTRADOR' WHERE id=2");
    await assert.rejects(db.query('SET CONSTRAINTS ex_un_superadministrador IMMEDIATE'), /ex_un_superadministrador/);
    await db.query('ROLLBACK TO SAVEPOINT p1');
  }));

  test('un Administrador pide la reasignación y otro la aprueba: pasan los clientes, sus tareas e incidencias, y se avisa', () => enAislado(async (db) => {
    const c1 = await clienteDePrueba(db), c2 = await clienteDePrueba(db);
    await asignarCliente(db, c1.id, 3, 2); await asignarCliente(db, c2.id, 3, 2);
    await db.query(`INSERT INTO tarea(tipo,prioridad,descripcion,origen,cliente_id,responsable_id) VALUES ('INCIDENCIA_COBRO','MEDIA','Prueba','prueba',$1,3)`, [c1.id]);
    await db.query(`INSERT INTO incidencia(tipo,prioridad,descripcion,cliente_id,responsable_id) VALUES ('COBRO','MEDIA','Prueba',$1,3)`, [c2.id]);
    const p = await solicitarReasignacion(db, { solicitanteId: 2, clientes: [c1.id, c2.id], nuevoResponsableId: 4, motivo: 'Laura cambia de puesto' });
    assert.equal(p.estado, 'PENDIENTE');
    // Mientras está pendiente, nada cambia.
    assert.equal((await db.query(`SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1 AND hasta IS NULL`, [c1.id])).rows[0].usuario_id, '3');
    await assert.rejects(resolverReasignacion(db, p.peticionId, { aprobadorId: 2, aprobar: true }), /RB-41/);
    await resolverReasignacion(db, p.peticionId, { aprobadorId: 1, aprobar: true });
    const responsables = (await db.query(`SELECT DISTINCT usuario_id FROM asignacion_cliente WHERE cliente_id = ANY($1::bigint[]) AND hasta IS NULL`, [[c1.id, c2.id]])).rows;
    assert.deepEqual(responsables.map((r) => r.usuario_id), ['4']);
    assert.equal((await db.query('SELECT responsable_id FROM tarea WHERE cliente_id=$1', [c1.id])).rows[0].responsable_id, '4');
    assert.equal((await db.query('SELECT responsable_id FROM incidencia WHERE cliente_id=$1', [c2.id])).rows[0].responsable_id, '4');
    const avisos = (await db.query("SELECT usuario_destino_id, titulo FROM notificacion WHERE titulo IN ('Clientes reasignados','Tus clientes cambian de responsable','Reasignación aprobada') ORDER BY titulo")).rows;
    assert.deepEqual(avisos.map((a) => [a.usuario_destino_id, a.titulo]), [['4', 'Clientes reasignados'], ['2', 'Reasignación aprobada'], ['3', 'Tus clientes cambian de responsable']]);
    await assert.rejects(resolverReasignacion(db, p.peticionId, { aprobadorId: 1, aprobar: false, comentario: 'tarde' }), /ya está resuelta/);
  }));

  test('rechazar exige comentario y no cambia nada; no se piden dos reasignaciones del mismo cliente a la vez', () => enAislado(async (db) => {
    const c = await clienteDePrueba(db);
    await asignarCliente(db, c.id, 3, 2);
    const p = await solicitarReasignacion(db, { solicitanteId: 2, clientes: [c.id], nuevoResponsableId: 4, motivo: 'Prueba' });
    await assert.rejects(solicitarReasignacion(db, { solicitanteId: 2, clientes: [c.id], nuevoResponsableId: 5, motivo: 'Otra' }), /Ya hay una reasignación pendiente/);
    await assert.rejects(resolverReasignacion(db, p.peticionId, { aprobadorId: 1, aprobar: false }), /comentario es obligatorio/);
    await resolverReasignacion(db, p.peticionId, { aprobadorId: 1, aprobar: false, comentario: 'Laura sigue con él' });
    assert.equal((await db.query(`SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1 AND hasta IS NULL`, [c.id])).rows[0].usuario_id, '3');
    await assert.rejects(solicitarReasignacion(db, { solicitanteId: 2, clientes: [c.id], nuevoResponsableId: 4, motivo: '' }), /motivo/);
    await assert.rejects(solicitarReasignacion(db, { solicitanteId: 2, clientes: [c.id], nuevoResponsableId: 2, motivo: 'x' }), /Usuario operativo activo/);
  }));

  test('lo que pide el Superadministrador no necesita aprobación (Q-11); el script impide que alguien apruebe lo suyo', () => enAislado(async (db) => {
    const c = await clienteDePrueba(db);
    await asignarCliente(db, c.id, 3, 2);
    const r = await solicitarReasignacion(db, { solicitanteId: 1, clientes: [c.id], nuevoResponsableId: 5, motivo: 'Ajuste de carga' });
    assert.equal(r.estado, 'APLICADA');
    assert.equal((await db.query(`SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1 AND hasta IS NULL`, [c.id])).rows[0].usuario_id, '5');
    assert.equal((await db.query('SELECT count(*)::int n FROM peticion_reasignacion')).rows[0].n, 0);
    const p = (await db.query("INSERT INTO peticion_reasignacion(solicitante_id,nuevo_responsable_id,motivo) VALUES (2,4,'x') RETURNING id")).rows[0];
    await db.query('SAVEPOINT p1');
    await assert.rejects(db.query(`UPDATE peticion_reasignacion SET estado='APROBADA', aprobador_id=2, fecha_resolucion=now() WHERE id=$1`, [p.id]), /ck_peticion_cuatro_ojos/);
    await db.query('ROLLBACK TO SAVEPOINT p1');
  }));
});

describe('Cobros', () => {
  test('cobro total -> PAGADA', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100);
    const r = await registrarCobro(db, f.id, { importe: 121, idExterno: 'u1', usuarioId: 2 });
    assert.equal(r.estado, 'PAGADA');
    assert.equal(r.exceso, 0);
  }));
  test('cobros parciales acumulan hasta PAGADA', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100);
    assert.equal((await registrarCobro(db, f.id, { importe: 21, idExterno: 'p1', usuarioId: 2 })).estado, 'PARCIALMENTE_CONCILIADA');
    assert.equal((await registrarCobro(db, f.id, { importe: 100, idExterno: 'p2', usuarioId: 2 })).estado, 'PAGADA');
  }));
  test('el mismo movimiento dos veces no cobra dos veces (idempotencia)', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100);
    await registrarCobro(db, f.id, { importe: 50, idExterno: 'dup', usuarioId: 2 });
    const segundo = await registrarCobro(db, f.id, { importe: 50, idExterno: 'dup', usuarioId: 2 });
    assert.equal(segundo.duplicado, true);
    assert.equal(Number((await db.query('SELECT SUM(importe_aplicado) s FROM conciliacion WHERE factura_id=$1', [f.id])).rows[0].s), 50);
  }));
  test('cobro excesivo: aplica el saldo y deja el resto en revisión (A-28)', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100);
    const r = await registrarCobro(db, f.id, { importe: 200, idExterno: 'ex', usuarioId: 2 });
    assert.equal(r.aplicado, 121);
    assert.equal(r.exceso, 79);
    const fila = (await db.query('SELECT cobro_excesivo, estado_cobro FROM factura WHERE id=$1', [f.id])).rows[0];
    assert.deepEqual(fila, { cobro_excesivo: true, estado_cobro: 'PAGADA' });
    assert.equal((await db.query(`SELECT en_revision FROM movimiento_cobro WHERE id_externo='ex'`)).rows[0].en_revision, true);
  }));
  test('no se cobra un borrador ni una factura sin saldo', () => enAislado(async (db) => {
    const cliente = await clienteDePrueba(db);
    const b = await crearBorrador(db, { clienteId: cliente.id, usuarioId: 2, lineas: [{ concepto: 'X', precio: 10 }] });
    await assert.rejects(registrarCobro(db, b.id, { importe: 10, idExterno: 'b', usuarioId: 2 }), /emitida/);
    const f = await facturaEmitida(db, 100);
    await registrarCobro(db, f.id, { importe: 121, idExterno: 'todo', usuarioId: 2 });
    await assert.rejects(registrarCobro(db, f.id, { importe: 0, idExterno: 'nada', usuarioId: 2 }), /saldo/);
  }));
  test('una factura vencida sin cobros pasa a VENCIDA', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100, { fechaEmision: desplazar(-45) });
    assert.equal(await recalcularCobro(db, f.id, 2), 'VENCIDA');
  }));
  test('deshacer una conciliación devuelve el saldo', () => enAislado(async (db) => {
    const f = await facturaEmitida(db, 100);
    await registrarCobro(db, f.id, { importe: 121, idExterno: 'des', usuarioId: 2 });
    await db.query(`UPDATE conciliacion SET fecha_deshecho=now(), motivo_deshacer='x', deshecho_por_id=2 WHERE factura_id=$1`, [f.id]);
    assert.equal(await recalcularCobro(db, f.id, 2), 'PENDIENTE');
  }));
});

describe('Configuración con vigencias', () => {
  test('cambiar un valor conserva el anterior como historial', () => enAislado(async (db) => {
    assert.equal(await leerConfiguracion(db, 'umbral_aprobacion'), '5000');
    await guardarConfiguracion(db, 'umbral_aprobacion', '7000', 1);
    assert.equal(await leerConfiguracion(db, 'umbral_aprobacion'), '7000');
    const filas = (await db.query(`SELECT valor, fecha_vigencia_hasta FROM entrada_configuracion WHERE clave='umbral_aprobacion' ORDER BY fecha_vigencia_desde`)).rows;
    assert.equal(filas.length, 2);
    assert.equal(filas[0].valor, '5000');
    assert.equal(filas[0].fecha_vigencia_hasta, hoy());
  }));
  test('dos cambios el mismo día no crean tramos vacíos', () => enAislado(async (db) => {
    await guardarConfiguracion(db, 'plazo_pago_dias', '45', 1);
    await guardarConfiguracion(db, 'plazo_pago_dias', '60', 1);
    assert.equal(await leerConfiguracion(db, 'plazo_pago_dias'), '60');
    assert.equal(Number((await db.query(`SELECT count(*) n FROM entrada_configuracion WHERE clave='plazo_pago_dias'`)).rows[0].n), 2);
  }));
  test('una clave inexistente se rechaza', () => enAislado(async (db) => {
    await assert.rejects(guardarConfiguracion(db, 'no_existe', '1', 1), /no existe/);
  }));
});

describe('Asignaciones', () => {
  test('un cliente tiene un único responsable a la vez', () => enAislado(async (db) => {
    const c = await clienteDePrueba(db);
    await asignarCliente(db, c.id, 3, 2);
    await asignarCliente(db, c.id, 4, 2);
    const vigentes = (await db.query('SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1 AND hasta IS NULL', [c.id])).rows;
    assert.deepEqual(vigentes.map((v) => Number(v.usuario_id)), [4]);
  }));
  test('el script impide dos responsables solapados aunque se salte la lógica', () => enAislado(async (db) => {
    const c = await clienteDePrueba(db);
    await asignarCliente(db, c.id, 3, 2);
    await assert.rejects(db.query(`INSERT INTO asignacion_cliente(usuario_id,cliente_id,desde) VALUES (4,$1,CURRENT_DATE)`, [c.id]), /ex_asignacion_solape/);
  }));
  test('cerrar una asignación de hoy la elimina (no deja rangos vacíos)', () => enAislado(async (db) => {
    const c = await clienteDePrueba(db);
    await asignarCliente(db, c.id, 3, 2);
    const a = (await db.query('SELECT id FROM asignacion_cliente WHERE cliente_id=$1', [c.id])).rows[0];
    await cerrarAsignacion(db, a.id);
    assert.equal((await db.query('SELECT count(*)::int n FROM asignacion_cliente WHERE cliente_id=$1', [c.id])).rows[0].n, 0);
  }));
});

describe('Facturación recurrente', () => {
  async function relacionConRecurrencia(db, inicio, { excepcion = false } = {}) {
    const c = await clienteDePrueba(db);
    const r = (await db.query(`INSERT INTO relacion_comercial(cliente_id,rango_tarifa_id,fecha_inicio,condiciones_pago)
      VALUES ($1,(SELECT id FROM rango_tarifa ORDER BY facturacion_desde LIMIT 1),$2,'30 días') RETURNING id`, [c.id, inicio])).rows[0];
    const cr = (await db.query(`INSERT INTO configuracion_recurrente(relacion_comercial_id,excepcion_sin_prorrateo,fecha_activacion)
      VALUES ($1,$2,$3) RETURNING id`, [r.id, excepcion, inicio])).rows[0];
    return { cliente: c, configuracionId: cr.id };
  }
  const mesSiguiente = () => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + 1, 1); return d.toISOString().slice(0, 7); };

  test('el mes completo factura la tarifa del rango y no se duplica', () => enAislado(async (db) => {
    const { configuracionId } = await relacionConRecurrencia(db, '2026-01-01');
    const periodo = mesSiguiente();
    const primera = await generarRecurrentes(db, periodo, 2);
    assert.ok(primera.creadas >= 1);
    const f = (await db.query('SELECT * FROM factura WHERE configuracion_recurrente_id=$1', [configuracionId])).rows[0];
    assert.equal(f.base_imponible, '250.00');
    assert.equal(f.prorrateada, false);
    await generarRecurrentes(db, periodo, 2);
    assert.equal((await db.query('SELECT count(*)::int n FROM factura WHERE configuracion_recurrente_id=$1', [configuracionId])).rows[0].n, 1);
  }));
  test('el primer mes se prorratea por días', () => enAislado(async (db) => {
    const periodo = mesSiguiente();
    const { configuracionId } = await relacionConRecurrencia(db, `${periodo}-16`);
    await generarRecurrentes(db, periodo, 2);
    const f = (await db.query('SELECT * FROM factura WHERE configuracion_recurrente_id=$1', [configuracionId])).rows[0];
    const dias = new Date(Date.UTC(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)), 0)).getUTCDate();
    assert.equal(f.prorrateada, true);
    assert.equal(Number(f.base_imponible), Math.round(250 * (dias - 15) / dias * 100) / 100);
  }));
  test('con excepción sin prorrateo, el primer mes parcial no se factura', () => enAislado(async (db) => {
    const periodo = mesSiguiente();
    const { configuracionId } = await relacionConRecurrencia(db, `${periodo}-16`, { excepcion: true });
    await generarRecurrentes(db, periodo, 2);
    assert.equal((await db.query('SELECT count(*)::int n FROM factura WHERE configuracion_recurrente_id=$1', [configuracionId])).rows[0].n, 0);
  }));
  test('si una cuota falla, se deshace solo esa, se anota el fallo y las demás se generan', () => enAislado(async (db) => {
    const buena = await relacionConRecurrencia(db, '2026-01-01');
    const mala = await relacionConRecurrencia(db, '2026-01-01');
    await db.query(`UPDATE cliente SET direccion='' WHERE id=$1`, [mala.cliente.id]); // sin datos fiscales: no se puede emitir
    const r = await generarRecurrentes(db, mesSiguiente(), 2);
    assert.equal(r.fallos, 1);
    assert.match(r.detalles[0].motivo, /datos fiscales/);
    assert.equal((await db.query('SELECT count(*)::int n FROM factura WHERE configuracion_recurrente_id=$1', [buena.configuracionId])).rows[0].n, 1);
    assert.equal((await db.query('SELECT count(*)::int n FROM factura WHERE configuracion_recurrente_id=$1', [mala.configuracionId])).rows[0].n, 0);
    const serie = (await db.query(`SELECT siguiente_numero FROM serie_facturacion WHERE tipo='ORDINARIA'`)).rows[0].siguiente_numero;
    const ultima = (await db.query(`SELECT max(numero_factura) n FROM factura WHERE numero_factura LIKE 'TB-%'`)).rows[0].n;
    assert.equal(Number(ultima.split('-')[2]) + 1, Number(serie), 'la cuota fallida no debe consumir número');
  }));
  test('un mes entero en pausa no se factura', () => enAislado(async (db) => {
    const { configuracionId } = await relacionConRecurrencia(db, '2026-01-01');
    await db.query(`INSERT INTO periodo_pausa(configuracion_recurrente_id,desde) VALUES ($1,'2026-01-01')`, [configuracionId]);
    await generarRecurrentes(db, mesSiguiente(), 2);
    assert.equal((await db.query('SELECT count(*)::int n FROM factura WHERE configuracion_recurrente_id=$1', [configuracionId])).rows[0].n, 0);
  }));
});

describe('Envíos', () => {
  test('sin contacto de facturación no se envía', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await assert.rejects(enviarFactura(db, f.id, 2), /contacto de facturación/);
  }));
  test('un envío fallido marca FALLO_ENVIO y guarda el motivo', () => enAislado(async (db) => {
    const f = await facturaEmitida(db);
    await db.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,idioma,canal_preferido,es_contacto_facturacion)
      VALUES ($1,'C','c@x.example','','es','EMAIL',true)`, [f.cliente_id]);
    const m = await enviarFactura(db, f.id, 2, { fallo: true });
    assert.equal(m.estado_entrega, 'FALLIDO');
    assert.ok(m.motivo_fallo);
    assert.equal((await db.query('SELECT estado_envio FROM factura WHERE id=$1', [f.id])).rows[0].estado_envio, 'FALLO_ENVIO');
    // CU-28: abre una incidencia de envío y avisa.
    assert.equal((await db.query("SELECT count(*)::int n FROM incidencia WHERE factura_id=$1 AND tipo='ENVIO'", [f.id])).rows[0].n, 1);
    assert.equal((await db.query("SELECT count(*)::int n FROM notificacion WHERE factura_id=$1 AND tipo='ALERTA_INCIDENCIA_ENVIO'", [f.id])).rows[0].n, 1);
  }));
});

describe('Correo real con SendGrid (Q-05, PD-03)', () => {
  // fetch falso: guarda la petición y responde lo que se le diga. Nunca sale a internet.
  const fetchFalso = (status, cuerpo = null) => {
    const llamadas = [];
    const f = async (url, opciones) => { llamadas.push({ url, opciones, cuerpo: JSON.parse(opciones.body) });
      return { status, headers: { get: (k) => (k === 'x-message-id' ? 'sg-123' : null) }, json: async () => cuerpo }; };
    f.llamadas = llamadas;
    return f;
  };
  const env = { SENDGRID_API_KEY: 'SG.clave-secreta', CORREO_REMITENTE: 'remitente@example.com', CORREO_DESTINO_DEMO: 'pruebas@example.com' };

  test('sin clave, o con la configuración incompleta, el envío se simula', () => {
    assert.ok(crearCanalCorreo({}) instanceof CanalCorreoSimulado);
    const incompleto = crearCanalCorreo({ SENDGRID_API_KEY: 'x' });
    assert.ok(incompleto instanceof CanalCorreoSimulado);
    assert.match(incompleto.nota, /CORREO_REMITENTE y CORREO_DESTINO_DEMO/);
    assert.ok(crearCanalCorreo(env) instanceof AdaptadorSendGrid);
  });

  test('todo va a la dirección de pruebas, desde el remitente verificado, con la factura adjunta', async () => {
    const fetch = fetchFalso(202);
    const canal = crearCanalCorreo({ ...env, SENDGRID_API_URL: 'https://api.eu.sendgrid.com/' }, fetch);
    const r = await canal.enviar({ para: 'cliente@demo.example', nombre: 'Cliente', asunto: 'Factura TB-1', texto: 'Hola', adjunto: { nombre: 'TB-1.pdf', contenido: Buffer.from('%PDF') } });
    assert.deepEqual(r, { ok: true, real: true, idExterno: 'sg-123', destino: 'pruebas@example.com' });
    const [{ url, opciones, cuerpo }] = fetch.llamadas;
    assert.equal(url, 'https://api.eu.sendgrid.com/v3/mail/send');
    assert.equal(opciones.headers.Authorization, 'Bearer SG.clave-secreta');
    assert.deepEqual(cuerpo.personalizations[0].to, [{ email: 'pruebas@example.com' }]);
    assert.equal(cuerpo.from.email, 'remitente@example.com');
    assert.match(cuerpo.content[0].value, /cliente@demo\.example/);
    assert.equal(cuerpo.attachments[0].filename, 'TB-1.pdf');
  });

  test('solo las direcciones permitidas (el equipo) reciben el correo directamente; el resto va a la de pruebas', async () => {
    const fetch = fetchFalso(202);
    const canal = crearCanalCorreo({ ...env, CORREO_DESTINOS_PERMITIDOS: ' Ana@Equipo.example , luis@equipo.example' }, fetch);
    const directo = await canal.enviar({ para: 'ana@equipo.example', nombre: 'Ana', asunto: 'x', texto: 'y' });
    const desviado = await canal.enviar({ para: 'otra@persona.example', nombre: 'Otra', asunto: 'x', texto: 'y' });
    assert.equal(directo.destino, 'ana@equipo.example');
    assert.equal(desviado.destino, 'pruebas@example.com');
    assert.deepEqual(fetch.llamadas.map((l) => l.cuerpo.personalizations[0].to[0].email), ['ana@equipo.example', 'pruebas@example.com']);
    assert.doesNotMatch(fetch.llamadas[0].cuerpo.content[0].value, /Destinatario real/);
    assert.match(fetch.llamadas[1].cuerpo.content[0].value, /Destinatario real en la demo: Otra <otra@persona\.example>/);
  });

  test('un rechazo de SendGrid se devuelve como fallo con el motivo, sin la clave', async () => {
    const canal = crearCanalCorreo(env, fetchFalso(401, { errors: [{ message: 'The provided authorization grant is invalid' }] }));
    const r = await canal.enviar({ para: 'a@b.example', asunto: 'x', texto: 'y' });
    assert.equal(r.ok, false);
    assert.match(r.motivo, /401: The provided authorization grant is invalid/);
    assert.doesNotMatch(r.motivo, /clave-secreta/);
    const caido = crearCanalCorreo(env, async () => { throw new Error('getaddrinfo ENOTFOUND'); });
    assert.match((await caido.enviar({ para: 'a@b.example', asunto: 'x', texto: 'y' })).motivo, /No se pudo contactar con SendGrid/);
  });

  test('al pasar el límite diario deja de gastar envíos reales', async () => {
    const fetch = fetchFalso(202);
    const canal = crearCanalCorreo({ ...env, CORREO_LIMITE_DIARIO: '2' }, fetch);
    const rs = [];
    for (let i = 0; i < 3; i++) rs.push(await canal.enviar({ para: 'a@b.example', asunto: 'x', texto: 'y' }));
    assert.deepEqual(rs.map((r) => r.real), [true, true, false]);
    assert.equal(fetch.llamadas.length, 2);
  });

  test('enviar una factura usa el canal: si SendGrid falla, queda FALLIDO con incidencia; los datos de demo nunca envían', () => enAislado(async (db) => {
    const previo = canalCorreo();
    try {
      const f = await facturaEmitida(db);
      await db.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,idioma,canal_preferido,es_contacto_facturacion)
        VALUES ($1,'Contacto','c@x.example','','es','EMAIL',true)`, [f.cliente_id]);
      const ok = fetchFalso(202);
      usarCanalCorreo(crearCanalCorreo(env, ok));
      const m = await enviarFactura(db, f.id, 2);
      assert.equal(m.estado_entrega, 'ENVIADO');
      assert.equal(m.real, true);
      assert.match(ok.llamadas[0].cuerpo.subject, /^\[Demo\] Factura TB-/);
      assert.match(ok.llamadas[0].cuerpo.content[0].value, /Hola Contacto: adjuntamos la factura TB-/);

      usarCanalCorreo(crearCanalCorreo(env, fetchFalso(500)));
      const fallido = await enviarFactura(db, f.id, 2);
      assert.equal(fallido.estado_entrega, 'FALLIDO');
      assert.match(fallido.motivo_fallo, /SendGrid respondió 500/);
      assert.equal((await db.query("SELECT count(*)::int n FROM incidencia WHERE factura_id=$1 AND tipo='ENVIO'", [f.id])).rows[0].n, 1);

      const espia = fetchFalso(202);
      usarCanalCorreo(crearCanalCorreo(env, espia));
      const dentro = await conCorreoSimulado(async () => enviarFactura(db, f.id, 2));
      assert.equal(dentro.real, false);
      assert.equal(espia.llamadas.length, 0);
      assert.ok(canalCorreo().real, 'después vuelve el canal real');
    } finally {
      usarCanalCorreo(previo);
    }
  }));
});
