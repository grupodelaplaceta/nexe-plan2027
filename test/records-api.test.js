// API de documentos con Supabase simulado: corrección automática, lectura agrupada
// y propietaria de los documentos del expediente.
//   node --test test/records-api.test.js
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import records from '../api/_rutas/nexe-records.js';

const SECRET = 'test-session-secret-that-is-long-enough';
const ASPIRANTE = { id: 'uuid-ana', dip: '12345678Z', nombre: 'Ana', rol: 'aspirante', activo: true };
const ADMIN = { id: 'uuid-admin', dip: '87654321X', nombre: 'Admin', rol: 'administracion', activo: true };

function cookieFor(dip) {
  const payload = Buffer.from(JSON.stringify({ dip, iat: Date.now() })).toString('base64url');
  return `nexe_session=${payload}.${crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')}`;
}
function responseMock() {
  return {
    statusCode: 200, headers: {},
    status(c) { this.statusCode = c; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    json(v) { this.body = v; return this; },
  };
}
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

async function withSupabase({ session, documents = {}, profiles = [] }, fn) {
  const env = { NEXE_SESSION_SECRET: SECRET, SUPABASE_URL: 'https://supabase.example', SUPABASE_SECRET_KEY: 'k' };
  const previous = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  const originalFetch = globalThis.fetch;
  const rpc = [];
  const likes = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.href || input.url);
    if (url.pathname === '/rest/v1/nexe_profiles') {
      const dip = url.searchParams.get('dip')?.replace(/^eq\./, '');
      const all = [session, ...profiles];
      return json(all.filter(p => p.dip === dip));
    }
    if (url.pathname === '/rest/v1/nexe_documents') {
      const like = url.searchParams.get('collection_path');
      if (like?.startsWith('like.')) {
        likes.push(like);
        return json(documents[like] || []);
      }
      const path = like?.replace(/^eq\./, '');
      return json(documents[path] || []);
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const args = JSON.parse(init.body);
      rpc.push({ fn: url.pathname.split('/').pop(), args });
      return json({ document_id: args.p_document_id, payload: args.p_payload });
    }
    throw new Error(`Unexpected ${init.method || 'GET'} ${url.href}`);
  };
  try {
    await fn({ rpc, likes });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(previous)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

const headers = dip => ({ cookie: cookieFor(dip), host: 'nexe.example', origin: 'https://nexe.example' });

test('un intento enviado se corrige en el servidor y la fecha la pone el servidor', async () => {
  await withSupabase({
    session: ASPIRANTE,
    documents: {
      keys: [{ document_id: 'q1', payload: { resp: '1' } }, { document_id: 'q2', payload: { resp: 'Cádiz' } }],
      questions: [{ document_id: 'q1', payload: { opciones: ['a', 'b'] } }, { document_id: 'q2', payload: {} }],
    },
  }, async ({ rpc }) => {
    const res = responseMock();
    await records({
      method: 'PUT',
      query: { path: `aspirantes/${ASPIRANTE.dip}/intentos`, id: 'int-1' },
      headers: headers(ASPIRANTE.dip),
      body: { data: { convId: 'c1', amb: 'a1', estado: 'enviado', respuestas: { q1: '1', q2: 'cadiz' }, at: '2099-01-01' } },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.nota, { nota: 2, max: 2 });
    const [save, nota] = rpc;
    assert.equal(save.args.p_collection, `aspirantes/${ASPIRANTE.dip}/intentos`);
    assert.notEqual(save.args.p_payload.at, '2099-01-01', 'la fecha del cliente se descarta');
    assert.equal(nota.args.p_collection, `notas/${ASPIRANTE.dip}/r`);
    assert.equal(nota.args.p_document_id, 'int-1');
    assert.equal(nota.args.p_owner, ASPIRANTE.id);
    assert.deepEqual([nota.args.p_payload.nota, nota.args.p_payload.max, nota.args.p_payload.auto], [2, 2, true]);
    assert.equal(JSON.stringify(res.body).includes('Cádiz'), false, 'las respuestas correctas no salen del servidor');
  });
});

test('un intento ya registrado no se puede sobrescribir', async () => {
  await withSupabase({
    session: ASPIRANTE,
    documents: { [`aspirantes/${ASPIRANTE.dip}/intentos`]: [{ owner_id: ASPIRANTE.id, payload: { estado: 'invalidado' } }] },
  }, async ({ rpc }) => {
    const res = responseMock();
    await records({
      method: 'PUT',
      query: { path: `aspirantes/${ASPIRANTE.dip}/intentos`, id: 'int-1' },
      headers: headers(ASPIRANTE.dip),
      body: { data: { estado: 'enviado', respuestas: {} } },
    }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(rpc.length, 0);
  });
});

test('una plaza adjudicada por administración queda a nombre de la persona', async () => {
  await withSupabase({ session: ADMIN, profiles: [ASPIRANTE] }, async ({ rpc }) => {
    const res = responseMock();
    await records({
      method: 'PUT',
      query: { path: `notas/${ASPIRANTE.dip}/res`, id: 'conv-1' },
      headers: headers(ADMIN.dip),
      body: { data: { estado: 'plaza' } },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(rpc[0].args.p_owner, ASPIRANTE.id);
    assert.equal(rpc[0].args.p_actor, ADMIN.id);
  });
});

test('lectura agrupada: una consulta para todos los intentos, solo administración', async () => {
  await withSupabase({
    session: ADMIN,
    documents: { 'like.aspirantes/%/intentos': [{ collection_path: `aspirantes/${ASPIRANTE.dip}/intentos`, document_id: 'i1', payload: { estado: 'enviado' } }] },
  }, async ({ likes }) => {
    const res = responseMock();
    await records({ method: 'GET', query: { group: 'intentos' }, headers: headers(ADMIN.dip) }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.data, [{ dip: ASPIRANTE.dip, document_id: 'i1', payload: { estado: 'enviado' } }]);
    assert.deepEqual(likes, ['like.aspirantes/%/intentos']);
    const bad = responseMock();
    await records({ method: 'GET', query: { group: 'keys' }, headers: headers(ADMIN.dip) }, bad);
    assert.equal(bad.statusCode, 400);
  });
  await withSupabase({ session: ASPIRANTE }, async () => {
    const res = responseMock();
    await records({ method: 'GET', query: { group: 'intentos' }, headers: headers(ASPIRANTE.dip) }, res);
    assert.equal(res.statusCode, 403);
  });
});
