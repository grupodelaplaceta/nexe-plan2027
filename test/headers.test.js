// Cabeceras y CSP: `node --test test/headers.test.js`
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inlineScripts, buildCsp, HTML_FILES } from '../scripts/csp.mjs';
import { sendCallbackMessage } from '../api/_placetaid.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const vercel = JSON.parse(read('vercel.json'));
const headers = Object.fromEntries(vercel.headers[0].headers.map(h => [h.key, h.value]));

test('ninguna página tiene scripts en línea y la CSP solo permite los propios', () => {
  for (const f of HTML_FILES) assert.deepEqual(inlineScripts(read(f)), [], `${f} tiene un script en línea`);
  assert.equal(headers['Content-Security-Policy'], buildCsp(), 'ejecuta: node scripts/csp.mjs');
  const scriptSrc = headers['Content-Security-Policy'].split(';').find(d => d.trim().startsWith('script-src'));
  assert.equal(scriptSrc.trim(), "script-src 'self'");
});

test('las páginas que genera el servidor tampoco tienen scripts en línea', async () => {
  const callbackSource = read('api/_rutas/placetaid-callback.js');
  assert.equal(/<script>/.test(callbackSource), false, 'la página de alta debe cargar /registro.js');
  assert.match(callbackSource, /<script src="\/registro\.js"><\/script>/);
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, send(b) { this.body = b; return this; } };
  sendCallbackMessage(res, 403, 'Título', 'Mensaje');
  assert.deepEqual(inlineScripts(res.body), []);
});

test('fuentes e imágenes con caché larga; la API nunca', () => {
  const font = vercel.headers.find(h => h.source === '/plus-jakarta-sans.ttf');
  assert.match(font.headers[0].value, /max-age=604800/);
});

test('la política no permite scripts en línea genéricos ni eval', () => {
  const csp = headers['Content-Security-Policy'];
  const scriptSrc = csp.split(';').find(d => d.trim().startsWith('script-src'));
  assert.equal(scriptSrc.includes("'unsafe-inline'"), false);
  assert.equal(scriptSrc.includes("'unsafe-eval'"), false);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /default-src 'self'/);
});

test('no hay fuentes externas ni hosts de terceros en la política', () => {
  const csp = headers['Content-Security-Policy'];
  assert.equal(/googleapis|gstatic|cdn\.|jsdelivr|unpkg/.test(csp), false);
});

test('cabeceras de transporte y aislamiento', () => {
  assert.match(headers['Strict-Transport-Security'], /max-age=\d{8,}/);
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(headers['Cross-Origin-Resource-Policy'], 'same-origin');
  assert.match(headers['Permissions-Policy'], /camera=\(\)/);
  // Las pruebas de selección necesitan el micrófono (detección de voz), solo en Nexe.
  assert.match(headers['Permissions-Policy'], /microphone=\(self\)/);
});

test('la API nunca se guarda en caché', () => {
  const api = vercel.headers.find(h => h.source === '/api/(.*)');
  assert.ok(api);
  assert.deepEqual(api.headers, [{ key: 'Cache-Control', value: 'no-store' }]);
});

test('ningún HTML usa manejadores de eventos en línea', () => {
  for (const f of HTML_FILES) {
    const html = read(f);
    assert.equal(/\son[a-z]+\s*=\s*["']/i.test(html), false, `${f} tiene atributos on*`);
  }
});

test('las fuentes son autohospedadas', () => {
  const html = read('maqueta.html');
  assert.equal(/fonts\.googleapis|fonts\.gstatic/.test(html), false);
});
