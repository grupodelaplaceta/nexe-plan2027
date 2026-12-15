// /api/placetaone con PlacetaOne y Supabase simulados: `node --test test/placetaone-api.test.js`
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import handler from '../api/_rutas/placetaone.js';
import { firmarVistoBueno } from '../api/_placetaone.js';

const SECRET = 'test-session-secret-that-is-long-enough';
const ADMIN = { id: 'uuid-admin', dip: '87654321X', nombre: 'Admin', rol: 'administracion', activo: true };
const PERSONA = { id: 'uuid-ana', dip: '23749931M', nombre: 'Ana', rol: 'aspirante', activo: true };
const UNIDAD = '7c1e9b2a-0005-4a6b-9e8c-000000000005';
const ENV = {
  NEXE_SESSION_SECRET: SECRET, SUPABASE_URL: 'https://supabase.example', SUPABASE_SECRET_KEY: 'k',
  PLACETAONE_URL: 'https://one.example', PLACETAONE_API_KEY: 'clave-one', PLACETAONE_EMPRESA_ID: '9b2c1d3e-0001-4a6b-9e8c-000000000001',
  PLACETAONE_CIP: 'CIP-00000001', PLACETAONE_UNIDAD: UNIDAD,
  PLACETAONE_DIP: '11111111H', NEXE_SIGNING_SECRET: 'f'.repeat(40),
};
const JURIDICO = { id: 'uuid-jur', dip: '11111111H', nombre: 'Jurídico', rol: 'aspirante', activo: true };
const vistoBueno = (aprobado = true) => firmarVistoBueno({ dip: '11111111H', aprobado, at: new Date().toISOString() }, 'f'.repeat(40));
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const cookieFor = dip => {
  const payload = Buffer.from(JSON.stringify({ dip, iat: Date.now() })).toString('base64url');
  return `nexe_session=${payload}.${crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')}`;
};
const responseMock = () => ({
  statusCode: 200, headers: {},
  status(c) { this.statusCode = c; return this; }, setHeader(k, v) { this.headers[k] = v; }, json(v) { this.body = v; return this; },
});

async function scenario({ session, tasks = {}, upstream, juridico = vistoBueno() }, fn) {
  const previous = Object.fromEntries(Object.keys(ENV).map(k => [k, process.env[k]]));
  Object.assign(process.env, ENV);
  const originalFetch = globalThis.fetch;
  const calls = { one: [], rpc: [] };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.href || input.url);
    if (url.hostname === 'one.example') {
      calls.one.push({ url, init });
      return upstream(url, init);
    }
    if (url.pathname === '/rest/v1/nexe_profiles') return json([session]);
    if (url.pathname === '/rest/v1/nexe_documents') {
      const path = url.searchParams.get('collection_path')?.replace(/^eq\./, '');
      const id = url.searchParams.get('document_id')?.replace(/^eq\./, '');
      if (path === 'tasks' && tasks[id]) return json([{ payload: tasks[id] }]);
      if (path === 'placetaone' && id === 'juridico' && juridico) return json([{ payload: juridico }]);
      return json([]);
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const args = JSON.parse(init.body);
      calls.rpc.push(args);
      return json({ document_id: args.p_document_id, payload: args.p_payload });
    }
    throw new Error(`Unexpected ${url.href}`);
  };
  try { await fn(calls); } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(previous)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}
const headers = dip => ({ cookie: cookieFor(dip), host: 'nexe.example', origin: 'https://nexe.example' });

const CONCEPTOS = {
  periodo: '2026-12',
  conceptos: [
    { persona: '23749931M', tipo: 'retribucion', codigo: null, concepto: 'Salario base', importe: 2100, periodo: '2026-12' },
    { persona: '23749931M', tipo: 'complemento', codigo: 'ACT_CAMPO', concepto: 'Complemento de actividad de campo', importe: 150, periodo: '2026-12' },
    { persona: '87654321X', tipo: 'retribucion', codigo: null, concepto: 'Salario base', importe: 1900, periodo: '2026-12' },
  ],
};

test('conceptos: llamada autenticada a PlacetaOne y cada persona ve solo lo suyo', async () => {
  await scenario({ session: PERSONA, upstream: () => json(CONCEPTOS) }, async calls => {
    const res = responseMock();
    await handler({ method: 'GET', query: { periodo: '2026-12' }, headers: headers(PERSONA.dip) }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(calls.one[0].url.pathname, '/api/v1/bk/empresas/9b2c1d3e-0001-4a6b-9e8c-000000000001/nomina/conceptos');
    assert.equal(calls.one[0].url.searchParams.get('periodo'), '2026-12');
    assert.equal(calls.one[0].init.headers['x-api-key'], 'clave-one');
    assert.equal(res.body.conceptos.length, 2);
    assert.deepEqual(res.body.totales, [{ persona: '23749931M', retribuciones: 2100, complementos: 150, total: 2250 }]);
    assert.equal(JSON.stringify(res.body).includes('clave-one'), false);
  });
});

test('conceptos: empresa equivocada (422 de PlacetaOne) se explica sin detalles internos', async () => {
  await scenario({ session: ADMIN, upstream: () => json({ error: 'Empresa no encontrada en tu entidad' }, 422) }, async () => {
    const res = responseMock();
    await handler({ method: 'GET', query: { periodo: '2026-12' }, headers: headers(ADMIN.dip) }, res);
    assert.equal(res.statusCode, 422);
    assert.deepEqual(res.body, { error: 'placetaone_unprocessable', mensaje: 'Empresa no encontrada en tu entidad' });
  });
});

test('conceptos: periodo inválido no llega a PlacetaOne', async () => {
  await scenario({ session: PERSONA, upstream: () => json(CONCEPTOS) }, async calls => {
    const res = responseMock();
    await handler({ method: 'GET', query: { periodo: '2026-13' }, headers: headers(PERSONA.dip) }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(calls.one.length, 0);
  });
});

test('registrar tarea aprobada: cuerpo del servidor, referencia estable y estado guardado', async () => {
  const tasks = { t981: { title: 'Locución de programa especial', status: 'approved', assignee: '23749931M', reward: 60, projectId: 'p1' } };
  await scenario({ session: ADMIN, tasks, upstream: () => json({ tarea: '5e0f1a2b-0011-4c8d-9e0f-000000000011' }, 201) }, async calls => {
    const res = responseMock();
    await handler({ method: 'POST', body: { action: 'registrar-tarea', taskId: 't981', importe: 99999 }, headers: headers(ADMIN.dip) }, res);
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.tarea, '5e0f1a2b-0011-4c8d-9e0f-000000000011');
    assert.equal(calls.one[0].url.pathname, '/api/v1/bk/tareas');
    assert.deepEqual(JSON.parse(calls.one[0].init.body), {
      cip: 'CIP-00000001', dip: '23749931M', unidad: UNIDAD,
      concepto: 'Locución de programa especial', importe: 60, referencia_externa: 'NEXE-TAREA-t981',
    });
    assert.equal(calls.rpc[0].p_collection, 'tasks');
    assert.equal(calls.rpc[0].p_merge, true);
    assert.equal(calls.rpc[0].p_payload.placetaone.tarea, '5e0f1a2b-0011-4c8d-9e0f-000000000011');
  });
});

test('registrar tarea: 422 de PlacetaOne se explica y queda anotado en la tarea', async () => {
  const tasks = { t1: { title: 'T', status: 'approved', assignee: '23749931M', reward: 10 } };
  await scenario({ session: ADMIN, tasks, upstream: () => json({ error: 'La persona no tiene puesto o cuenta en la entidad' }, 422) }, async calls => {
    const res = responseMock();
    await handler({ method: 'POST', body: { action: 'registrar-tarea', taskId: 't1' }, headers: headers(ADMIN.dip) }, res);
    assert.equal(res.statusCode, 422);
    assert.deepEqual(res.body, { error: 'placetaone_unprocessable', mensaje: 'La persona no tiene puesto o cuenta en la entidad' });
    assert.equal(calls.rpc[0].p_payload.placetaone.error, 'placetaone_unprocessable');
  });
});

test('registrar tarea: si ya está registrada no se vuelve a llamar; solo administración', async () => {
  const tasks = { t1: { title: 'T', status: 'approved', assignee: '23749931M', reward: 10, placetaone: { tarea: 'ya' } } };
  await scenario({ session: ADMIN, tasks, upstream: () => { throw new Error('no debería llamarse'); } }, async calls => {
    const res = responseMock();
    await handler({ method: 'POST', body: { action: 'registrar-tarea', taskId: 't1' }, headers: headers(ADMIN.dip) }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.yaRegistrada, true);
    assert.equal(calls.one.length, 0);
  });
  await scenario({ session: PERSONA, tasks, upstream: () => json({}) }, async calls => {
    const res = responseMock();
    await handler({ method: 'POST', body: { action: 'registrar-tarea', taskId: 't1' }, headers: headers(PERSONA.dip) }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(calls.one.length, 0);
  });
});

test('sin visto bueno jurídico no se llama a PlacetaOne', async () => {
  const tasks = { t1: { title: 'T', status: 'approved', assignee: '23749931M', reward: 10 } };
  for (const juridico of [null, vistoBueno(false)]) {
    await scenario({ session: ADMIN, tasks, juridico, upstream: () => { throw new Error('no debería llamarse'); } }, async calls => {
      const res = responseMock();
      await handler({ method: 'POST', body: { action: 'registrar-tarea', taskId: 't1' }, headers: headers(ADMIN.dip) }, res);
      assert.equal(res.statusCode, 409);
      assert.equal(res.body.error, 'juridico_pendiente');
      assert.equal(calls.one.length, 0);
      assert.equal(calls.rpc.length, 0);
    });
  }
});

test('solo la persona responsable da el visto bueno, confirmando su DIP', async () => {
  await scenario({ session: ADMIN, juridico: null, upstream: () => json({}) }, async calls => {
    const res = responseMock();
    await handler({ method: 'POST', body: { action: 'visto-bueno', aprobar: true, confirmDip: ADMIN.dip }, headers: headers(ADMIN.dip) }, res);
    assert.equal(res.statusCode, 403, 'administración no puede darlo');
    assert.equal(calls.rpc.length, 0);
  });
  await scenario({ session: JURIDICO, juridico: null, upstream: () => json({}) }, async calls => {
    const wrong = responseMock();
    await handler({ method: 'POST', body: { action: 'visto-bueno', aprobar: true, confirmDip: '12345678Z' }, headers: headers(JURIDICO.dip) }, wrong);
    assert.equal(wrong.statusCode, 400);
    assert.equal(wrong.body.error, 'confirm_dip_mismatch');
    const res = responseMock();
    await handler({ method: 'POST', body: { action: 'visto-bueno', aprobar: true, confirmDip: '11111111-h' }, headers: headers(JURIDICO.dip) }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.aprobado, true);
    assert.equal(calls.rpc.length, 1);
    assert.equal(calls.rpc[0].p_collection, 'placetaone');
    assert.equal(calls.rpc[0].p_document_id, 'juridico');
    assert.equal(calls.rpc[0].p_actor, JURIDICO.id);
    assert.match(calls.rpc[0].p_payload.firma, /^[\w-]{43}$/);
  });
});

test('estado del visto bueno: responsable y administración sí; el resto, no', async () => {
  await scenario({ session: JURIDICO, upstream: () => json({}) }, async () => {
    const res = responseMock();
    await handler({ method: 'GET', query: { estado: 'juridico' }, headers: headers(JURIDICO.dip) }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.aprobado, true);
    assert.equal(res.body.puedeDecidir, true);
    assert.equal(res.body.responsable.includes('11111111'), false, 'DIP enmascarado');
  });
  await scenario({ session: PERSONA, upstream: () => json({}) }, async () => {
    const res = responseMock();
    await handler({ method: 'GET', query: { estado: 'juridico' }, headers: headers(PERSONA.dip) }, res);
    assert.equal(res.statusCode, 403);
  });
});
