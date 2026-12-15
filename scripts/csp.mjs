// Genera las cabeceras de seguridad y caché de vercel.json.
// La interfaz no tiene scripts en línea: todo el JavaScript se sirve desde
// archivos propios (app.js, registro.js, verificar.js…), así que la CSP solo
// permite 'self' y no hay huellas que mantener.
//   node scripts/csp.mjs           → reescribe las cabeceras de vercel.json
//   node scripts/csp.mjs --check   → falla si vercel.json no coincide o hay scripts en línea
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Scripts en línea (cualquier <script> sin src). Deben ser cero.
export function inlineScripts(html) {
  return [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
}

export const HTML_FILES = ['maqueta.html', 'index.html', 'verificar.html', 'legal/privacidad.html', 'legal/terminos.html'];

export function buildCsp() {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function securityHeaders(csp) {
  return [
    { key: 'Content-Security-Policy', value: csp },
    { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), payment=(), microphone=(self), usb=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  ];
}

// Fuentes e imágenes cambian muy poco: una semana en caché y revalidación en segundo
// plano. HTML, JS y CSS usan la política por defecto de Vercel (revalidar siempre).
export const LONG_CACHE = ['/nexe-logo.png', '/nexe-favi.png', '/baruta-black.ttf', '/plus-jakarta-sans.ttf', '/plus-jakarta-sans.woff2'];

export function buildVercelConfig(base, csp) {
  return {
    ...base,
    headers: [
      { source: '/(.*)', headers: securityHeaders(csp) },
      { source: '/api/(.*)', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      ...LONG_CACHE.map(source => ({
        source,
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      })),
    ],
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const inline = HTML_FILES.filter(f => inlineScripts(fs.readFileSync(path.join(root, f), 'utf8')).length);
  if (inline.length) {
    console.error(`Hay scripts en línea en: ${inline.join(', ')}. Muévelos a un archivo .js propio.`);
    process.exit(1);
  }
  const csp = buildCsp();
  const file = path.join(root, 'vercel.json');
  const current = JSON.parse(fs.readFileSync(file, 'utf8'));
  const next = buildVercelConfig({ cleanUrls: current.cleanUrls, rewrites: current.rewrites }, csp);
  if (process.argv.includes('--check')) {
    const same = JSON.stringify(next.headers) === JSON.stringify(current.headers);
    if (!same) { console.error('vercel.json no está al día. Ejecuta: node scripts/csp.mjs'); process.exit(1); }
    console.log('CSP al día.');
  } else {
    fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
    console.log('vercel.json actualizado.');
  }
}
