// Entorno aislado para las pruebas: cada fichero de pruebas usa su propia base de datos
// (turbine_test_<nombre>) en el mismo servidor PostgreSQL, y si lo necesita arranca su propia API
// en otro puerto. Nunca toca la base de datos de la demo.
import pg from 'pg';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const URL_BASE = process.env.DATABASE_URL || 'postgres://turbine:turbine@127.0.0.1:5432/turbine_billing';

export function urlDe(nombreBd) {
  const url = new URL(URL_BASE);
  url.pathname = `/${nombreBd}`;
  return url.toString();
}

// Crea (o recrea) una base de datos vacía para las pruebas.
export async function baseDeDatosNueva(nombre) {
  const nombreBd = `turbine_test_${nombre}`;
  const admin = new pg.Client({ connectionString: urlDe('postgres') });
  await admin.connect();
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()`, [nombreBd]);
  await admin.query(`DROP DATABASE IF EXISTS ${nombreBd}`);
  await admin.query(`CREATE DATABASE ${nombreBd}`);
  await admin.end();
  return urlDe(nombreBd);
}

export async function borrarBaseDeDatos(nombre) {
  const admin = new pg.Client({ connectionString: urlDe('postgres') });
  await admin.connect();
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()`, [`turbine_test_${nombre}`]);
  await admin.query(`DROP DATABASE IF EXISTS turbine_test_${nombre}`);
  await admin.end();
}

// Esquema de la E2 + datos base (+ datos de demostración si se piden), sin pasar por la API.
export async function esquemaE2(url, { demo = false } = {}) {
  const { ServicioAcceso } = await import('../seguridad.js');
  const { cargarDatosBase } = await import('../datos_base.js');
  const { cargarDatosDemo } = await import('../seed.js');
  const pool = new pg.Pool({ connectionString: url });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(await fs.readFile(path.join(raiz, 'database', 'script.sql'), 'utf8'));
    await new ServicioAcceso(pool, async () => {}).preparar(db);
    await cargarDatosBase(db);
    if (demo) await cargarDatosDemo(db);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
  return pool;
}

// Arranca una API de pruebas contra la base de datos indicada y espera a que responda.
export async function arrancarApi(url, puerto, extraEnv = {}) {
  const pdfDir = await fs.mkdtemp(path.join(os.tmpdir(), 'turbine-pdf-'));
  const hijo = spawn(process.execPath, [path.join(raiz, 'database', 'index.js')], {
    env: { ...process.env, DATABASE_URL: url, PORT: String(puerto), PDF_DIR: pdfDir, DEMO_PUBLICA: '', DEMO_REINICIO_DIARIO: '',
      // Las pruebas nunca envían correos reales, aunque el servidor tenga SendGrid configurado en su .env.
      SENDGRID_API_KEY: '', ...extraEnv },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let errores = '';
  hijo.stderr.on('data', (d) => { errores += d; });
  const base = `http://127.0.0.1:${puerto}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* aún arrancando */ }
    if (hijo.exitCode !== null) throw new Error(`La API de pruebas no arrancó:\n${errores}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  return { base, pdfDir, parar: async () => { hijo.kill(); await fs.rm(pdfDir, { recursive: true, force: true }); } };
}

// Cliente HTTP mínimo para las pruebas.
export function clienteHttp(base) {
  async function llamar(token, metodo, ruta, cuerpo, cabeceras = {}) {
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...cabeceras },
      body: cuerpo === undefined ? undefined : (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo))
    });
    const tipo = r.headers.get('content-type') || '';
    const datos = tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
    return { status: r.status, datos, cabeceras: r.headers };
  }
  async function entrar(email, password = 'demo') {
    const r = await llamar(null, 'POST', '/api/auth/login', { email, password });
    if (r.status !== 200) throw new Error(`Login de ${email}: ${r.status} ${JSON.stringify(r.datos)}`);
    return r.datos.token;
  }
  return { llamar, entrar };
}
