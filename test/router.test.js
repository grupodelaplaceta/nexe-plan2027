import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import router, { RUTAS } from '../api/router.js';

function fakeRes() {
  return {
    statusCode: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('el despliegue cabe en el plan Hobby de Vercel (máximo 12 funciones)', () => {
  const funciones = readdirSync('api').filter(f => f.endsWith('.js') && !f.startsWith('_'));
  assert.ok(funciones.length <= 12, `hay ${funciones.length} funciones: ${funciones.join(', ')}`);
});

test('cada archivo de api/_rutas tiene su ruta en el enrutador', () => {
  const archivos = readdirSync('api/_rutas').filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)).sort();
  assert.deepEqual(Object.keys(RUTAS).sort(), archivos);
});

test('vercel.json envía /api/<ruta> y /auth/callback al enrutador', () => {
  const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.ok(rewrites.some(r => r.source === '/api/:ruta' && r.destination === '/api/router?__ruta=:ruta'));
  assert.ok(rewrites.some(r => r.source === '/auth/callback' && r.destination === '/api/router?__ruta=placetaid-callback'));
});

test('una ruta desconocida da 404 sin tocar nada', async () => {
  for (const ruta of ['no-existe', '__proto__', 'constructor', undefined]) {
    const res = fakeRes();
    await router({ method: 'GET', headers: {}, query: { __ruta: ruta } }, res);
    assert.equal(res.statusCode, 404);
  }
});

test('el enrutador pasa la petición al manejador sin el parámetro interno', async () => {
  const res = fakeRes();
  const req = { method: 'DELETE', headers: {}, query: { __ruta: 'estado', x: '1' } };
  await router(req, res);
  assert.deepEqual(req.query, { x: '1' });
  assert.equal(res.statusCode, 405);
});
