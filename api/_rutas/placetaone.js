// Puente con PlacetaOne. La clave de PlacetaOne nunca llega al navegador.
//   GET  /api/placetaone?periodo=AAAA-MM          → conceptos de nómina del periodo
//        (cada persona ve sus líneas; administración y presidencia, todas)
//   POST /api/placetaone {action:'registrar-tarea', taskId}
//        → registra en PlacetaOne el complemento de una tarea aprobada (solo administración).
//          Idempotente: la referencia externa es NEXE-TAREA-<id>. Exige el visto bueno jurídico.
//   GET  /api/placetaone?estado=juridico   → estado del visto bueno (administración y responsable)
//   POST /api/placetaone {action:'visto-bueno', aprobar, confirmDip}
//        → solo la persona de PLACETAONE_DIP da o retira el visto bueno jurídico.
import { requireUser, requireSameOrigin, sendAuthError } from '../_supabase.js';
import { maskDip } from '../_convenio.js';
import { isAdminRole, rolesOf } from '../_roles.js';
import {
  PERIODO, placetaoneConfig, placetaoneMissing, conceptosUrl, conceptosVisibles,
  totalesPorPersona, tareaPeticion, referenciaTarea,
  JURIDICO_PATH, JURIDICO_ID, firmarVistoBueno, vistoBuenoValido,
} from '../_placetaone.js';
import { isDip, normalizeDip, usableSecret } from '../_security.js';

const signingSecret = () => process.env.NEXE_SIGNING_SECRET || process.env.NEXE_SESSION_SECRET || '';

async function vistoBueno(sb, config) {
  const record = await getDoc(sb, JURIDICO_PATH, JURIDICO_ID);
  return { record, valido: vistoBuenoValido(record, { juridicoDip: config.juridicoDip, secret: signingSecret() }) };
}

async function estadoJuridico(req, res, sb, user) {
  const config = placetaoneConfig();
  const responsable = isDip(config.juridicoDip);
  const esResponsable = responsable && user.dip === config.juridicoDip;
  if (!esResponsable && !isAdminRole(rolesOf(user))) return fail(res, 403, 'forbidden');
  const { record, valido } = await vistoBueno(sb, config);
  return res.status(200).json({
    configurado: responsable,
    responsable: responsable ? maskDip(config.juridicoDip) : null,
    puedeDecidir: esResponsable,
    aprobado: valido,
    at: record?.dip === config.juridicoDip ? record?.at ?? null : null,
  });
}

async function decidirVistoBueno(req, res, sb, user, ip) {
  const config = placetaoneConfig();
  if (!isDip(config.juridicoDip)) return fail(res, 503, 'juridico_not_configured');
  if (user.dip !== config.juridicoDip) return fail(res, 403, 'forbidden');
  // Confirmación reforzada: la persona vuelve a escribir su DIP.
  if (normalizeDip(req.body?.confirmDip) !== user.dip) return fail(res, 400, 'confirm_dip_mismatch');
  if (typeof req.body?.aprobar !== 'boolean') return fail(res, 400, 'invalid_decision');
  const secret = signingSecret();
  if (!usableSecret(secret)) return fail(res, 503, 'signing_not_configured');
  const record = firmarVistoBueno({ dip: user.dip, aprobado: req.body.aprobar, at: new Date().toISOString() }, secret);
  const { error } = await sb.rpc('nexe_save_document', {
    p_collection: JURIDICO_PATH,
    p_document_id: JURIDICO_ID,
    p_owner: user.id,
    p_actor: user.id,
    p_payload: record,
    p_merge: false,
    p_ip: ip,
  });
  if (error) throw error;
  return res.status(200).json({ aprobado: record.aprobado, at: record.at });
}

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,160}$/;
const TIMEOUT_MS = 10_000;

function fail(res, status, error, extra = {}) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ error, ...extra });
}

async function callPlacetaone(config, url, init = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        accept: 'application/json',
        // PlacetaOne autentica con la cabecera X-API-Key (comprobado contra one.laplaceta.org).
        'x-api-key': config.apiKey,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    console.error('[Nexe PlacetaOne] UNREACHABLE', error?.name || 'FETCH_FAILED');
    return { status: 0, body: null };
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) console.error('[Nexe PlacetaOne] UPSTREAM_REJECTED', response.status);
  return { status: response.status, body };
}

// Traduce la respuesta de PlacetaOne a un error de Nexe sin reenviar detalles internos.
function upstreamError(res, status, body) {
  if (status === 0) return fail(res, 502, 'placetaone_unreachable');
  if (status === 401) return fail(res, 502, 'placetaone_rejected');
  if (status === 403) return fail(res, 502, 'placetaone_forbidden');
  if (status === 404) return fail(res, 502, 'placetaone_not_found');
  if (status === 422) {
    const mensaje = typeof body?.error === 'string' ? body.error.slice(0, 200)
      : typeof body?.message === 'string' ? body.message.slice(0, 200) : null;
    return fail(res, 422, 'placetaone_unprocessable', mensaje ? { mensaje } : {});
  }
  return fail(res, 502, 'placetaone_error');
}

async function getDoc(sb, collection, id) {
  const { data, error } = await sb.from('nexe_documents')
    .select('payload')
    .eq('collection_path', collection)
    .eq('document_id', id)
    .maybeSingle();
  if (error) throw error;
  return data?.payload ?? null;
}

async function conceptos(req, res, user) {
  const periodo = String(req.query?.periodo || '');
  if (!PERIODO.test(periodo)) return fail(res, 400, 'invalid_period');
  const missing = placetaoneMissing().conceptos;
  if (missing.length) {
    console.error('[Nexe PlacetaOne] NOT_CONFIGURED', missing.join(','));
    return fail(res, 503, 'placetaone_not_configured');
  }
  const config = placetaoneConfig();
  const { status, body } = await callPlacetaone(config, conceptosUrl(config, periodo));
  if (status !== 200) return upstreamError(res, status, body);
  const admin = isAdminRole(rolesOf(user));
  const lineas = conceptosVisibles(body, { dip: user.dip, admin });
  return res.status(200).json({ periodo: body?.periodo || periodo, conceptos: lineas, totales: totalesPorPersona(lineas) });
}

async function registrarTarea(req, res, sb, user, ip) {
  if (!isAdminRole(rolesOf(user))) return fail(res, 403, 'forbidden');
  const taskId = String(req.body?.taskId || '');
  if (!ID_PATTERN.test(taskId)) return fail(res, 400, 'invalid_task');
  const missing = placetaoneMissing().tareas;
  if (missing.length) {
    console.error('[Nexe PlacetaOne] NOT_CONFIGURED', missing.join(','));
    return fail(res, 503, 'placetaone_not_configured');
  }
  const config = placetaoneConfig();
  // Artículo 29: sin visto bueno jurídico vigente no sale nada hacia PlacetaOne.
  if (!(await vistoBueno(sb, config)).valido) return fail(res, 409, 'juridico_pendiente');
  const task = await getDoc(sb, 'tasks', taskId);
  if (task?.placetaone?.tarea) return res.status(200).json({ tarea: task.placetaone.tarea, yaRegistrada: true });
  const project = task?.projectId ? await getDoc(sb, 'projects', String(task.projectId)) : null;
  const peticion = tareaPeticion({ taskId, task, project, config });
  if (peticion.error) return fail(res, peticion.error === 'task_not_found' ? 404 : 409, peticion.error);

  const { status, body } = await callPlacetaone(config, new URL('/api/v1/bk/tareas', config.origin), {
    method: 'POST',
    body: JSON.stringify(peticion.body),
  });

  const ok = (status === 201 || status === 200) && typeof body?.tarea === 'string';
  const estado = ok
    ? { tarea: body.tarea, referencia: referenciaTarea(taskId), registradaAt: new Date().toISOString(), error: null }
    : { referencia: referenciaTarea(taskId), error: status === 422 ? 'placetaone_unprocessable' : 'placetaone_error', intentoAt: new Date().toISOString() };
  // Se guarda el resultado en la tarea (fusionando) para que la interfaz lo muestre.
  const { error: saveError } = await sb.rpc('nexe_save_document', {
    p_collection: 'tasks',
    p_document_id: taskId,
    p_owner: user.id,
    p_actor: user.id,
    p_payload: { placetaone: estado },
    p_merge: true,
    p_ip: ip,
  });
  if (saveError) console.error('[Nexe PlacetaOne] TASK_STATE_NOT_SAVED', saveError.code || 'SAVE_FAILED');
  if (!ok) return upstreamError(res, status, body);
  return res.status(201).json({ tarea: body.tarea });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) return fail(res, 405, 'method_not_allowed');
  let session;
  try {
    session = await requireUser(req);
    if (req.method === 'POST') requireSameOrigin(req);
  } catch (error) {
    if (error?.status === 403) return fail(res, 403, 'forbidden_origin');
    if (sendAuthError(res, error)) return;
    return fail(res, 503, 'session_unavailable');
  }
  try {
    if (req.method === 'GET' && req.query?.estado === 'juridico') return await estadoJuridico(req, res, session.sb, session.user);
    if (req.method === 'GET') return await conceptos(req, res, session.user);
    if (req.body?.action === 'registrar-tarea') return await registrarTarea(req, res, session.sb, session.user, session.ip);
    if (req.body?.action === 'visto-bueno') return await decidirVistoBueno(req, res, session.sb, session.user, session.ip);
    return fail(res, 400, 'unsupported_action');
  } catch (error) {
    console.error('[Nexe PlacetaOne] REQUEST_FAILED', error?.code || 'REQUEST_FAILED');
    return fail(res, 503, 'placetaone_unavailable');
  }
}
