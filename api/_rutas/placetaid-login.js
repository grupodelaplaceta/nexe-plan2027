import crypto from 'node:crypto';
import { PLACETAID_SERVICE, clientId, placetaidMissing, placetaidOrigin, redirectUri, sendCallbackMessage } from '../_placetaid.js';

// Inicia el acceso con PlacetaID. Solo redirige si la integración está completa:
// así no se envía a la persona a PlacetaID para que la vuelta falle después.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  const missing = placetaidMissing();
  if (missing.length) {
    console.error('[Nexe PlacetaID login] NOT_CONFIGURED', missing.join(','));
    if (String(req.headers?.accept || '').includes('text/html')) {
      return sendCallbackMessage(res, 503, 'Acceso temporalmente no disponible', 'La integración de Nexe con PlacetaID no está completa. La administración debe revisar la configuración del servidor en /api/estado.', false);
    }
    return res.status(503).json({ error: 'placetaid_not_configured' });
  }
  const secret = process.env.NEXE_SESSION_SECRET;
  const state = crypto.randomBytes(24).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(state).digest('base64url');
  res.setHeader('Set-Cookie', `nexe_oauth_state=${state}.${sig}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`);
  const url = new URL('/', placetaidOrigin());
  // Inicio de sesión v27: client_id, redirect_uri, service y un state nuevo por intento,
  // que el callback compara con la cookie firmada.
  url.searchParams.set('client_id', clientId());
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('service', PLACETAID_SERVICE);
  url.searchParams.set('state', state);
  return res.redirect(url.toString());
}
