// Estado de la configuración de Nexe. Sin dependencias externas: testeable sola.
// Devuelve qué servicios están listos y, para administración, qué variables faltan.
// Nunca devuelve valores de variables.
import { placetaidMissing } from './_placetaid.js';
import { usableSecret } from './_security.js';
import { placetaoneMissing } from './_placetaone.js';

export function configuracion(env = process.env) {
  const placetaid = placetaidMissing(env);
  const supabase = [];
  if (!String(env.SUPABASE_URL || '').trim()) supabase.push('SUPABASE_URL');
  if (!String(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_KEY || '').trim()) supabase.push('SUPABASE_SECRET_KEY');
  const rsp = [];
  if (!String(env.RSP_VERIFY_URL || '').trim()) rsp.push('RSP_VERIFY_URL');
  if (!String(env.RSP_API_KEY || '').trim()) rsp.push('RSP_API_KEY');
  const firma = usableSecret(env.NEXE_SIGNING_SECRET) ? [] : ['NEXE_SIGNING_SECRET'];
  const banco = (env.BANCO_CRM_KEY || env.CRM_READ_KEY || env.BANK_CRM_KEY) ? [] : ['BANCO_CRM_KEY'];
  const one = placetaoneMissing(env);
  const placetaone = [...new Set([...one.conceptos, ...one.tareas])];
  return { placetaid, supabase, rsp, firma, banco, placetaone };
}

// Mensajes para cada servicio. `aviso` indica un servicio que funciona con limitaciones.
export function resumen(faltan, tablas = null) {
  const servicios = {
    placetaid: { listo: !faltan.placetaid.length, para: 'Iniciar sesión y crear cuentas' },
    supabase: { listo: !faltan.supabase.length && (tablas === null || tablas.every(t => t.ok)), para: 'Perfiles, expedientes y documentos' },
    rsp: { listo: !faltan.rsp.length, para: 'Verificar el DIP para firmar el convenio' },
    firma: {
      listo: !faltan.firma.length,
      para: 'Recibos y CSV del convenio con un secreto propio',
    },
    banco: { listo: !faltan.banco.length, para: 'Nóminas a través del Banco' },
    placetaone: { listo: !faltan.placetaone.length, para: 'Conceptos de nómina y complementos de tareas en PlacetaOne' },
  };
  // Acceso básico: sin PlacetaID y Supabase nadie puede entrar.
  const acceso = servicios.placetaid.listo && servicios.supabase.listo;
  return { acceso, servicios };
}
