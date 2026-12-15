// Configuración compartida de PlacetaID. Sin dependencias externas.
const DEFAULT_REDIRECT = 'https://nexe.laplaceta.org/auth/callback';
// PlacetaID v27. El client_id es público (va en la URL de acceso); el secreto no.
export const DEFAULT_PLACETAID_URL = 'https://id27.laplaceta.org';
export const DEFAULT_CLIENT_ID = 'plid27_Nd1jBzjhsOFo5Em1';
export const PLACETAID_SERVICE = 'general';

export function clientId(env = process.env) {
  return String(env.PLACETAID_CLIENT_ID || '').trim() || DEFAULT_CLIENT_ID;
}

export function redirectUri(env = process.env) {
  return String(env.PLACETAID_REDIRECT_URI || '').trim() || DEFAULT_REDIRECT;
}

// Origen de PlacetaID. Exige HTTPS salvo en localhost (desarrollo).
export function placetaidOrigin(env = process.env) {
  const configured = String(env.PLACETAID_URL || '').trim() || DEFAULT_PLACETAID_URL;
  const url = new URL(configured.includes('://') ? configured : `https://${configured}`);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('PLACETAID_URL_INVALID');
  }
  return url.origin;
}

// Qué falta para que el acceso con PlacetaID funcione de extremo a extremo.
// Devuelve nombres de variables, nunca sus valores.
export function placetaidMissing(env = process.env) {
  const missing = [];
  try { placetaidOrigin(env); } catch { missing.push('PLACETAID_URL'); }
  if (!String(env.PLACETAID_CLIENT_SECRET || '').trim()) missing.push('PLACETAID_CLIENT_SECRET');
  if (String(env.NEXE_SESSION_SECRET || '').length < 32) missing.push('NEXE_SESSION_SECRET');
  try {
    const uri = new URL(redirectUri(env));
    if (uri.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(uri.hostname)) missing.push('PLACETAID_REDIRECT_URI');
  } catch { missing.push('PLACETAID_REDIRECT_URI'); }
  return missing;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

export function sendCallbackMessage(res, status, title, message, retry = true) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(status).send(`<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#14312D">
    <link rel="icon" type="image/png" href="/nexe-favi.png">
    <title>${title} · Nexe</title>
    <style>
      *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:#f5f3f8;color:#24212b;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
      main{width:min(100%,460px);padding:32px;border:1px solid #e8e3ed;border-radius:20px;background:#fff;box-shadow:0 18px 50px #27143b12}
      .mark{display:grid;place-items:center;width:46px;height:46px;margin-bottom:22px;border-radius:14px;background:#f0eafb;color:#6639a4;font-size:23px}
      h1{margin:0 0 12px;font-size:24px;line-height:1.2;letter-spacing:-.4px}p{margin:0;color:#5f5967}
      .action{display:inline-flex;justify-content:center;margin-top:24px;padding:12px 18px;border-radius:10px;background:#6338a0;color:#fff;font-weight:650;text-decoration:none}
      @media(max-width:480px){main{padding:24px;border-radius:16px}h1{font-size:21px}}
    </style>
  </head>
  <body><main><img class="mark" src="/nexe-favi.png" alt="" width="46" height="46"><h1>${title}</h1><p>${message}</p>${retry ? '<a class="action" href="/api/placetaid-login">Volver a intentarlo</a>' : ''}</main></body>
</html>`);
}
