// Integración con PlacetaOne (API de backend /api/v1/bk). Sin dependencias: testeable sola.
//   GET  /api/v1/bk/empresas/{id}/nomina/conceptos?periodo=AAAA-MM  (permiso nominas:read)
//   POST /api/v1/bk/tareas                                          (permiso tareas:gestionar)
import { isDip } from './_security.js';

export const PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CIP = /^CIP-\d{8}$/;

// Servicio oficial de PlacetaOne. PLACETAONE_URL solo hace falta para apuntar a otro (pruebas).
export const DEFAULT_PLACETAONE_URL = 'https://one.laplaceta.org';

export function placetaoneConfig(env = process.env) {
  const raw = String(env.PLACETAONE_URL || '').trim() || DEFAULT_PLACETAONE_URL;
  let origin = null;
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (raw && (url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname))) origin = url.origin;
  } catch { origin = null; }
  return {
    origin,
    apiKey: String(env.PLACETAONE_API_KEY || '').trim(),
    empresa: String(env.PLACETAONE_EMPRESA_ID || '').trim(),
    cip: String(env.PLACETAONE_CIP || '').trim().toUpperCase(),
    unidad: String(env.PLACETAONE_UNIDAD || '').trim(),
  };
}

// Variables pendientes para cada función (nombres, nunca valores).
export function placetaoneMissing(env = process.env) {
  const c = placetaoneConfig(env);
  const base = [];
  if (!c.origin) base.push('PLACETAONE_URL');
  if (!c.apiKey) base.push('PLACETAONE_API_KEY');
  return {
    // El id de empresa de PlacetaOne es un UUID.
    conceptos: [...base, ...(UUID.test(c.empresa) ? [] : ['PLACETAONE_EMPRESA_ID'])],
    // CIP de la entidad, con el formato CIP-00000000.
    tareas: [...base, ...(CIP.test(c.cip) ? [] : ['PLACETAONE_CIP'])],
  };
}

export function conceptosUrl(config, periodo) {
  const url = new URL(`/api/v1/bk/empresas/${encodeURIComponent(config.empresa)}/nomina/conceptos`, config.origin);
  url.searchParams.set('periodo', periodo);
  return url;
}

// Cada persona ve solo sus líneas; administración y presidencia, todas.
// Se valida la forma de cada línea para no pintar datos inesperados.
export function conceptosVisibles(body, { dip, admin }) {
  const lineas = Array.isArray(body?.conceptos) ? body.conceptos : [];
  return lineas
    .filter(l => l && typeof l === 'object' && isDip(String(l.persona || '')))
    .filter(l => admin || l.persona === dip)
    .map(l => ({
      persona: l.persona,
      tipo: l.tipo === 'complemento' ? 'complemento' : 'retribucion',
      codigo: l.codigo == null ? null : String(l.codigo).slice(0, 60),
      concepto: String(l.concepto ?? '').slice(0, 200),
      importe: Number.isFinite(Number(l.importe)) ? Number(l.importe) : 0,
      periodo: String(l.periodo ?? body.periodo ?? ''),
    }));
}

// Totales por persona: retribuciones, complementos y total.
export function totalesPorPersona(lineas) {
  const out = new Map();
  for (const l of lineas) {
    const t = out.get(l.persona) || { persona: l.persona, retribuciones: 0, complementos: 0, total: 0 };
    if (l.tipo === 'complemento') t.complementos += l.importe; else t.retribuciones += l.importe;
    t.total += l.importe;
    out.set(l.persona, t);
  }
  return [...out.values()].map(t => ({
    ...t,
    retribuciones: Math.round(t.retribuciones * 100) / 100,
    complementos: Math.round(t.complementos * 100) / 100,
    total: Math.round(t.total * 100) / 100,
  }));
}

export const referenciaTarea = taskId => `NEXE-TAREA-${taskId}`;

// Cuerpo de POST /api/v1/bk/tareas a partir de la tarea guardada en Nexe.
// El importe y la persona salen del servidor, nunca del navegador.
// Devuelve { error } si la tarea no puede generar complemento.
export function tareaPeticion({ taskId, task, project, config }) {
  if (!task) return { error: 'task_not_found' };
  if (task.status !== 'approved') return { error: 'task_not_approved' };
  const dip = String(task.assignee || '').toUpperCase();
  if (!isDip(dip)) return { error: 'task_without_assignee' };
  const importe = Number(task.reward);
  if (!Number.isFinite(importe) || importe <= 0) return { error: 'task_without_amount' };
  const unidad = String(project?.placetaoneUnidad || config.unidad || '').trim();
  if (!UUID.test(unidad)) return { error: 'unidad_not_configured' };
  const concepto = String(task.title || '').trim().slice(0, 200);
  if (!concepto) return { error: 'task_without_title' };
  return {
    body: {
      cip: config.cip,
      dip,
      unidad,
      concepto,
      importe: Math.round(importe * 100) / 100,
      referencia_externa: referenciaTarea(taskId),
    },
  };
}
