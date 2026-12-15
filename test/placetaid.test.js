// Configuración de PlacetaID y cookie de sesión: `node --test test/placetaid.test.js`
import assert from 'node:assert/strict';
import test from 'node:test';
import { placetaidMissing, placetaidOrigin, redirectUri } from '../api/_placetaid.js';
import { sessionCookie, verifySession, normalizeDip, rateLimit, isDip } from '../api/_security.js';

const SECRET = 'secreto-de-sesion-de-prueba-de-32-caracteres';
const COMPLETE = {
  PLACETAID_URL: 'https://id.laplaceta.org',
  PLACETAID_CLIENT_ID: 'nexe',
  PLACETAID_CLIENT_SECRET: 'secreto',
  NEXE_SESSION_SECRET: SECRET,
};

test('PlacetaID completo no informa de nada pendiente', () => {
  assert.deepEqual(placetaidMissing(COMPLETE), []);
  assert.equal(placetaidOrigin(COMPLETE), 'https://id.laplaceta.org');
  assert.equal(redirectUri({}), 'https://nexe.laplaceta.org/auth/callback');
});

test('PlacetaID detecta cada variable que falta o no es válida', () => {
  assert.deepEqual(placetaidMissing({}), ['PLACETAID_CLIENT_SECRET', 'NEXE_SESSION_SECRET']);
  assert.deepEqual(placetaidMissing({ ...COMPLETE, PLACETAID_URL: 'http://id.example.org' }), ['PLACETAID_URL']);
  assert.deepEqual(placetaidMissing({ ...COMPLETE, NEXE_SESSION_SECRET: 'corto' }), ['NEXE_SESSION_SECRET']);
  assert.deepEqual(placetaidMissing({ ...COMPLETE, PLACETAID_REDIRECT_URI: 'http://nexe.example/auth/callback' }), ['PLACETAID_REDIRECT_URI']);
});

test('la cookie de sesión es HttpOnly, Secure y verificable', () => {
  const now = Date.parse('2027-01-10T10:00:00Z');
  const header = sessionCookie('X1234567L', SECRET, now);
  assert.match(header, /^nexe_session=[^;]+; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=28800$/);
  const value = header.split(';')[0].slice('nexe_session='.length);
  assert.deepEqual(verifySession(value, SECRET, now), { dip: 'X1234567L', iat: now });
});

test('el DIP de PlacetaID se normaliza y admite NIE', () => {
  assert.equal(normalizeDip(' x-1234567 l '), 'X1234567L');
  assert.equal(isDip(normalizeDip('12345678-z')), true);
});

test('el límite de peticiones corta las ráfagas y se reinicia con la ventana', () => {
  const opts = { limit: 3, windowMs: 1000, now: 0 };
  for (let i = 0; i < 3; i += 1) assert.equal(rateLimit('t', opts).allowed, true);
  const blocked = rateLimit('t', opts);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfter, 1);
  assert.equal(rateLimit('t', { ...opts, now: 1000 }).allowed, true);
  assert.equal(rateLimit('otra-ip', opts).allowed, true);
});

test('sin variables, se usa PlacetaID v27 con el client_id público de Nexe', async () => {
  const { placetaidOrigin, clientId } = await import('../api/_placetaid.js');
  assert.equal(placetaidOrigin({}), 'https://id27.laplaceta.org');
  assert.equal(clientId({}), 'plid27_Nd1jBzjhsOFo5Em1');
});

test('el acceso redirige con el formato v27 y un state nuevo en cada intento', async () => {
  const { default: login } = await import('../api/_rutas/placetaid-login.js');
  const saved = { ...process.env };
  Object.assign(process.env, { PLACETAID_CLIENT_SECRET: 'x', NEXE_SESSION_SECRET: 'z'.repeat(40) });
  delete process.env.PLACETAID_URL; delete process.env.PLACETAID_CLIENT_ID; delete process.env.PLACETAID_REDIRECT_URI;
  try {
    const urls = [];
    for (let i = 0; i < 2; i++) {
      const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, redirect(u) { this.location = u; } };
      login({ method: 'GET', headers: {} }, res);
      urls.push(new URL(res.location));
      const state = urls[i].searchParams.get('state');
      assert.match(res.headers['set-cookie'], new RegExp(`^nexe_oauth_state=${state}\\.`));
    }
    const u = urls[0];
    assert.equal(u.origin, 'https://id27.laplaceta.org');
    assert.equal(u.searchParams.get('client_id'), 'plid27_Nd1jBzjhsOFo5Em1');
    assert.equal(u.searchParams.get('redirect_uri'), 'https://nexe.laplaceta.org/auth/callback');
    assert.equal(u.searchParams.get('service'), 'general');
    assert.equal(u.searchParams.has('from'), false);
    assert.notEqual(urls[0].searchParams.get('state'), urls[1].searchParams.get('state'));
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});
