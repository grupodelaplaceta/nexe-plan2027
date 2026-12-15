// Diagnóstico de la instalación de Nexe.
//   GET /api/estado → qué servicios están listos (público, sin valores ni nombres de variables)
// Con sesión de administración o presidencia añade las variables y tablas pendientes.
import { requireUser, serverSupabase, isSchemaMissing } from '../_supabase.js';
import { isAdminRole, rolesOf } from '../_roles.js';
import { clientIp, rateLimit } from '../_security.js';
import { configuracion, resumen } from '../_estado.js';

const TABLAS = ['nexe_profiles', 'nexe_documents', 'nexe_audit_log'];

async function comprobarTablas() {
  const sb = serverSupabase();
  return Promise.all(TABLAS.map(async tabla => {
    try {
      const { error } = await sb.from(tabla).select('id', { head: true, count: 'exact' }).limit(1);
      if (error) throw error;
      return { tabla, ok: true };
    } catch (error) {
      return { tabla, ok: false, motivo: isSchemaMissing(error) ? 'falta_tabla' : 'no_disponible' };
    }
  }));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  const limit = rateLimit(`estado:${clientIp(req)}`, { limit: 20, windowMs: 60_000 });
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfter));
    return res.status(429).json({ error: 'too_many_requests' });
  }

  const faltan = configuracion();
  const tablas = faltan.supabase.length ? null : await comprobarTablas();
  const estado = resumen(faltan, tablas);

  let admin = false;
  if (!faltan.supabase.length) {
    try {
      const { user } = await requireUser(req);
      admin = isAdminRole(rolesOf(user));
    } catch {
      admin = false;
    }
  }
  if (admin) {
    estado.pendiente = { variables: faltan, tablas };
  }
  return res.status(estado.acceso ? 200 : 503).json(estado);
}
