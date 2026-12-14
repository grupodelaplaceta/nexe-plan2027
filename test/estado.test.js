// Diagnóstico de configuración: `node --test test/estado.test.js`
import assert from 'node:assert/strict';
import test from 'node:test';
import { configuracion, resumen } from '../api/_estado.js';

const COMPLETO = {
  PLACETAID_URL: 'https://id.laplaceta.org', PLACETAID_CLIENT_ID: 'nexe', PLACETAID_CLIENT_SECRET: 's',
  NEXE_SESSION_SECRET: 'x'.repeat(32), NEXE_SIGNING_SECRET: 'y'.repeat(32),
  SUPABASE_URL: 'https://db.example', SUPABASE_SECRET_KEY: 'k',
  RSP_VERIFY_URL: 'https://rsp.example', RSP_API_KEY: 'r', BANCO_CRM_KEY: 'b',
  PLACETAONE_URL: 'https://one.example', PLACETAONE_API_KEY: 'p', PLACETAONE_EMPRESA_ID: '9b2c1d3e-0001-4a6b-9e8c-000000000001', PLACETAONE_CIP: 'CIP-00000001', PLACETAONE_DIP: '11111111H',
};

test('instalación completa: todos los servicios listos', () => {
  const r = resumen(configuracion(COMPLETO), [{ tabla: 'nexe_profiles', ok: true }]);
  assert.equal(r.acceso, true);
  assert.ok(Object.values(r.servicios).every(s => s.listo));
});

test('sin PlacetaID nadie puede entrar y se indica qué falta', () => {
  const faltan = configuracion({ ...COMPLETO, PLACETAID_CLIENT_SECRET: '' });
  assert.deepEqual(faltan.placetaid, ['PLACETAID_CLIENT_SECRET']);
  const r = resumen(faltan);
  assert.equal(r.acceso, false);
  assert.equal(r.servicios.placetaid.listo, false);
  assert.equal(JSON.stringify(r).includes('PLACETAID_CLIENT_SECRET'), false, 'el resumen público no nombra variables');
});

test('una tabla ausente deja Supabase como no listo', () => {
  const r = resumen(configuracion(COMPLETO), [{ tabla: 'nexe_documents', ok: false, motivo: 'falta_tabla' }]);
  assert.equal(r.servicios.supabase.listo, false);
  assert.equal(r.acceso, false);
});
